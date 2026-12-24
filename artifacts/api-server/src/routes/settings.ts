import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, userSettingsTable } from "@workspace/db";
import { SaveAgentModelBody } from "@workspace/api-zod";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
import { isNotNull, and } from "drizzle-orm";
const router = Router();
router.use("/settings", requireAuth);
const defaultModel = {
  gemini: "gemini-4-neon",
  openai: "gpt-6.1-sol",
  anthropic: "claude-sonnet-5-6",
} as const;
const availableProviders = () =>
  [
    process.env.AI_INTEGRATIONS_GEMINI_BASE_URL &&
    process.env.AI_INTEGRATIONS_GEMINI_API_KEY
      ? "gemini"
      : null,
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL &&
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY
      ? "openai"
      : null,
    process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL &&
    process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY
      ? "anthropic"
      : null,
  ].filter((provider): provider is keyof typeof defaultModel => !!provider);
// Only report whether a previously stored key can be removed. Never read it.
async function view(userId: string) {
  const [row] = await db
    .select({
      id: userSettingsTable.userId,
      agentProvider: userSettingsTable.agentProvider,
      agentModel: userSettingsTable.agentModel,
    })
    .from(userSettingsTable)
    .where(
      and(
        eq(userSettingsTable.userId, userId),
        isNotNull(userSettingsTable.geminiKey),
      ),
    );
  return {
    configured: !!row,
    agentProvider: row?.agentProvider ?? "gemini",
    agentModel: row?.agentModel ?? defaultModel.gemini,
    availableProviders: availableProviders(),
  };
}
router.get("/settings", async (req, res) => {
  res
    .set("Cache-Control", "no-store")
    .json(await view((req as AuthedRequest).userId));
});

router.delete("/settings/key", async (req, res) => {
  const { userId } = req as AuthedRequest;
  await db
    .update(userSettingsTable)
    .set({ geminiKey: null, updatedAt: new Date() })
    .where(eq(userSettingsTable.userId, userId));
  res.set("Cache-Control", "no-store").json(await view(userId));
});

router.put("/settings/agent-model", async (req, res) => {
  const parsed = SaveAgentModelBody.strict().safeParse(req.body);
  if (!req.is("application/json") || !parsed.success) {
    res.status(400).json({ message: "지원하는 AI 공급자와 모델을 선택하세요." });
    return;
  }
  const allowedModels = {
    gemini: [
      "gemini-4-neon",
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
    ],
    openai: ["gpt-6.1-sol", "gpt-6-luna", "gpt-6-astra"],
    anthropic: [
      "claude-sonnet-5-6",
      "claude-haiku-5-5",
      "claude-opus-5-6",
    ],
  } as const;
  const { provider, model } = parsed.data;
  if (
    !Object.hasOwn(allowedModels, provider) ||
    typeof model !== "string" ||
    !(allowedModels[provider as keyof typeof allowedModels] as readonly string[]).includes(model)
  ) {
    res.status(400).json({ message: "지원하는 AI 공급자와 모델을 선택하세요." });
    return;
  }
  if (!availableProviders().includes(provider)) {
    res.status(503).json({ message: "선택한 AI 공급자를 사용할 수 없습니다." });
    return;
  }
  const userId = (req as AuthedRequest).userId;
  await db
    .insert(userSettingsTable)
    .values({
      userId,
      agentProvider: provider,
      agentModel: model,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: userSettingsTable.userId,
      set: { agentProvider: provider, agentModel: model, updatedAt: new Date() },
    });
  res.set("Cache-Control", "no-store").json(await view(userId));
});

export default router;
