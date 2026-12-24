import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, userSettingsTable } from "@workspace/db";
import { SaveAgentModelBody } from "@workspace/api-zod";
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
// Only report whether a previously stored key can be removed. Never read it.
async function view(userId: string) {
  const [row] = await db
    .select({ id: userSettingsTable.userId })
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
