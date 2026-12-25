import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, userSettingsTable } from "@workspace/db";
import { SaveAgentModelBody, SaveGeminiKeyBody } from "@workspace/api-zod";
import { openKey, sealKey } from "../lib/geminiKey";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
import { isNotNull, and } from "drizzle-orm";
import {
  accountModel,
  aiModels,
  providerReady,
  type Provider,
} from "../lib/aiModels";
const router = Router();
router.use("/settings", requireAuth);
// Only report whether a key is stored and usable. It is never sent back.
async function view(userId: string) {
  const [row] = await db
    .select({ key: userSettingsTable.geminiKey })
    .from(userSettingsTable)
    .where(
      and(
        eq(userSettingsTable.userId, userId),
        isNotNull(userSettingsTable.geminiKey),
      ),
    );
  const { provider, model } = await accountModel(userId);
  return {
    configured: !!row,
    keyReady: !!openKey(row?.key, userId),
    agentProvider: provider,
    agentModel: model,
    availableProviders: (Object.keys(aiModels) as Provider[]).filter(
      providerReady,
    ),
  };
}
router.get("/settings", async (req, res) => {
  res
    .set("Cache-Control", "no-store")
    .json(await view((req as AuthedRequest).userId));
});

router.put("/settings/key", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const parsed = SaveGeminiKeyBody.strict().safeParse(req.body);
  const apiKey = parsed.success ? parsed.data.apiKey.trim() : "";
  if (!req.is("application/json") || !/^[A-Za-z0-9._-]{20,256}$/.test(apiKey)) {
    res.status(400).json({ message: "Gemini API 키 형식이 올바르지 않습니다." });
    return;
  }
  // A free model listing confirms the key works before it is stored.
  let status: number;
  try {
    const check = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
      { headers: { "x-goog-api-key": apiKey }, signal: AbortSignal.timeout(10_000) },
    );
    status = check.status;
  } catch {
    status = 0;
  }
  if (status !== 200) {
    res.status([400, 401, 403].includes(status) ? 400 : 502).json({
      message: [400, 401, 403].includes(status)
        ? "Google에서 이 키를 확인하지 못했습니다. 키를 다시 확인하세요."
        : "지금은 Google에서 키를 확인할 수 없습니다. 잠시 후 다시 시도하세요.",
    });
    return;
  }
  const { userId } = req as AuthedRequest;
  const values = { geminiKey: sealKey(apiKey, userId), updatedAt: new Date() };
  await db
    .insert(userSettingsTable)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userSettingsTable.userId, set: values });
  res.json(await view(userId));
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
  const models: readonly string[] = parsed.success
    ? aiModels[parsed.data.provider]
    : [];
  if (
    !req.is("application/json") ||
    !parsed.success ||
    !models.includes(parsed.data.model)
  ) {
    res
      .status(400)
      .json({ message: "지원하는 AI 공급자와 모델을 선택하세요." });
    return;
  }
  const { provider, model } = parsed.data;
  if (!providerReady(provider)) {
    res.status(503).json({ message: "선택한 AI 공급자를 사용할 수 없습니다." });
    return;
  }
  const { userId } = req as AuthedRequest;
  const values = {
    agentProvider: provider,
    agentModel: model,
    updatedAt: new Date(),
  };
  await db
    .insert(userSettingsTable)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userSettingsTable.userId, set: values });
  res.set("Cache-Control", "no-store").json(await view(userId));
});

export default router;
