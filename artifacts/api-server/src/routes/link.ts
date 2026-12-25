import { Router, type Request, type Response } from "express";
import { and, eq } from "drizzle-orm";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { db, avatarKeysTable } from "@workspace/db";
import { CreateLinkKeyBody, SendLinkReplyBody } from "@workspace/api-zod";
import {
  addMessage,
  agents,
  device,
  deviceOnline,
  findKey,
  issueKey,
  recent,
  since,
  type Agent,
} from "../lib/avatarLink";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";

const router = Router();
router.use("/link", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// ---- Signed-in owner (the app) ----

async function view(userId: string) {
  const keys = await db
    .select({ agent: avatarKeysTable.agent, lastUsedAt: avatarKeysTable.lastUsedAt })
    .from(avatarKeysTable)
    .where(eq(avatarKeysTable.userId, userId));
  return {
    agents: agents.map((agent) => {
      const key = keys.find((k) => k.agent === agent);
      return {
        agent,
        connected: !!key,
        lastUsedAt: key?.lastUsedAt?.toISOString() ?? null,
      };
    }),
    widgetOnline: await deviceOnline(userId),
    messages: (await recent(userId)).map((m) => ({
      ...m,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}
const owner = (req: Request) => (req as AuthedRequest).userId;

router.get("/link", requireAuth, async (req, res) => {
  res.json(await view(owner(req)));
});
router.post("/link/keys", requireAuth, async (req, res) => {
  const body = CreateLinkKeyBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ message: "연결할 에이전트를 선택하세요." });
    return;
  }
  res.json({ key: await issueKey(owner(req), body.data.agent) });
});
router.delete("/link/keys/:agent", requireAuth, async (req, res) => {
  await db
    .delete(avatarKeysTable)
    .where(
      and(
        eq(avatarKeysTable.userId, owner(req)),
        eq(avatarKeysTable.agent, String(req.params.agent)),
      ),
    );
  res.json(await view(owner(req)));
});
router.post("/link/device", requireAuth, async (req, res) => {
  res.json({ key: await issueKey(owner(req), device) });
});
router.post("/link/replies", requireAuth, async (req, res) => {
  const body = SendLinkReplyBody.safeParse(req.body);
  const text = body.success ? body.data.text.trim() : "";
  if (!body.success || !text) {
    res.status(400).json({ message: "보낼 내용을 입력하세요." });
    return;
  }
  if (!(await addMessage(owner(req), body.data.agent, true, text))) {
    res.status(429).json({ message: "잠시 후 다시 보내세요." });
    return;
  }
  res.json(await view(owner(req)));
});

// ---- Connection keys (widget and external agents) ----

async function keyed(req: Request, res: Response, kind: "device" | "agent") {
  const fromPath = typeof req.params.key === "string" ? req.params.key : "";
  const found = await findKey(
    fromPath || (req.get("authorization") ?? "").replace(/^Bearer\s+/i, ""),
  );
  if (!found || (found.agent === device) !== (kind === "device")) {
    res.status(401).json({ message: "연결 키가 올바르지 않거나 해제되었습니다." });
    return;
  }
  return found as { userId: string; agent: Agent };
}
const cursorOf = (value: unknown) => {
  const n = Number(value);
  return typeof value === "string" && value && Number.isSafeInteger(n) && n >= 0
    ? n
    : undefined;
};

router.get("/link/device/messages", async (req, res) => {
  const who = await keyed(req, res, "device");
  if (!who) return;
  res.json(await since(who.userId, cursorOf(req.query.after), { fromUser: false }));
});

const sayText = z.string().trim().min(1).max(300);
async function say(who: { userId: string; agent: Agent }, text: string) {
  const id = await addMessage(who.userId, who.agent, false, text);
  return id === undefined
    ? undefined
    : { id, widgetOnline: await deviceOnline(who.userId) };
}
async function replies(who: { userId: string; agent: Agent }, after?: number) {
  // Agents start from zero so a first call returns the latest replies.
  const result = await since(who.userId, after ?? 0, {
    fromUser: true,
    agent: who.agent,
  });
  return {
    cursor: result.cursor,
    replies: result.messages.map((m) => ({
      id: m.id,
      text: m.text,
      at: m.createdAt.toISOString(),
    })),
  };
}

router.post("/link/say", async (req, res) => {
  const who = await keyed(req, res, "agent");
  if (!who) return;
  const text = sayText.safeParse(req.body?.text);
  if (!text.success) {
    res.status(400).json({ message: "text는 1~300자 문자열이어야 합니다." });
    return;
  }
  const sent = await say(who, text.data);
  if (!sent) res.status(429).json({ message: "1분에 20개까지 보낼 수 있습니다." });
  else res.json(sent);
});
router.get("/link/replies", async (req, res) => {
  const who = await keyed(req, res, "agent");
  if (who) res.json(await replies(who, cursorOf(req.query.after)));
});

// Stateless MCP (Streamable HTTP). The key is a Bearer header, or the last path
// segment for clients that only accept a URL.
const result = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
  isError,
});
router.post(["/link/mcp", "/link/mcp/:key"], async (req, res) => {
  const who = await keyed(req, res, "agent");
  if (!who) return;
  const server = new McpServer({ name: "iru-avatar", version: "1.0.0" });
  server.registerTool(
    "avatar_say",
    {
      description:
        "Show and speak a short message (Korean or English, max 300 characters) through the user's avatar on their Android phone. widgetOnline=false means the avatar is not on screen right now; the message waits for it.",
      inputSchema: { text: sayText },
    },
    async ({ text }) => {
      const sent = await say(who, text);
      return sent
        ? result(sent)
        : result({ message: "Rate limit: 20 messages per minute." }, true);
    },
  );
  server.registerTool(
    "avatar_get_replies",
    {
      description:
        "Read the replies the user typed for you in the Iru app. Pass the previous cursor as `after` to get only newer ones.",
      inputSchema: { after: z.number().int().min(0).optional() },
    },
    async ({ after }) => result(await replies(who, after)),
  );
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on("close", () => void server.close());
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
router.all(["/link/mcp", "/link/mcp/:key"], (_req, res) => {
  res.set("Allow", "POST").status(405).end();
});

export default router;
