import { Router, json } from "express";
import { eq } from "drizzle-orm";
import { db, userSettingsTable } from "@workspace/db";
import { SaveSettingsBody } from "@workspace/api-zod";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
import { seal, unseal } from "../lib/secret";
import { IMAGE_MODELS, DEFAULT_MODEL, isModel, checkKey, GeminiError } from "../lib/gemini";

const router = Router();
router.use("/settings", requireAuth, json({ limit: "8kb" }));

export async function loadAccess(userId: string) {
  const [row] = await db.select().from(userSettingsTable).where(eq(userSettingsTable.userId, userId));
  return row?.geminiKey ? { key: unseal(row.geminiKey), model: row.imageModel } : null;
}

async function view(userId: string) {
  const [row] = await db.select().from(userSettingsTable).where(eq(userSettingsTable.userId, userId));
  let keyHint = "";
  if (row?.geminiKey) {
    const key = unseal(row.geminiKey);
    keyHint = `${key.slice(0, 4)}••••${key.slice(-4)}`;
  }
  return {
    configured: Boolean(row?.geminiKey),
    keyHint,
    model: row?.imageModel ?? DEFAULT_MODEL,
    models: IMAGE_MODELS.map((m) => ({ ...m })),
  };
}

router.get("/settings", async (req, res) => {
  res.set("Cache-Control", "no-store").json(await view((req as AuthedRequest).userId));
});

router.put("/settings", async (req, res) => {
  const { userId } = req as AuthedRequest;
  const parsed = SaveSettingsBody.safeParse(req.body);
  const fail = (message: string) => res.status(422).json({ message });
  if (!parsed.success || !isModel(parsed.data.model)) return void fail("모델 선택을 확인하세요.");
  const key = parsed.data.geminiKey?.trim().replace(/^["']|["']$/g, "");
  if (key !== undefined && key !== "") {
    if (!/^[\x21-\x7e]{20,400}$/.test(key)) return void fail("Gemini API 키 형식이 올바르지 않습니다.");
    try {
      await checkKey(key);
    } catch (err) {
      if (err instanceof GeminiError) return void res.status(err.status === 502 ? 502 : 422).json({ message: err.message });
      throw err;
    }
  }
  const values = {
    userId,
    imageModel: parsed.data.model,
    updatedAt: new Date(),
    ...(key ? { geminiKey: seal(key) } : {}),
  };
  await db
    .insert(userSettingsTable)
    .values(values)
    .onConflictDoUpdate({ target: userSettingsTable.userId, set: values });
  res.set("Cache-Control", "no-store").json(await view(userId));
});

router.delete("/settings/key", async (req, res) => {
  const { userId } = req as AuthedRequest;
  await db.update(userSettingsTable).set({ geminiKey: null, updatedAt: new Date() }).where(eq(userSettingsTable.userId, userId));
  res.set("Cache-Control", "no-store").json(await view(userId));
});

router.post("/settings/test", async (req, res) => {
  const access = await loadAccess((req as AuthedRequest).userId);
  if (!access) return void res.json({ ok: false, message: "저장된 Gemini API 키가 없습니다." });
  try {
    await checkKey(access.key);
    res.json({ ok: true, message: "Gemini API 키가 정상적으로 연결됩니다." });
  } catch (err) {
    if (err instanceof GeminiError) return void res.json({ ok: false, message: err.message });
    throw err;
  }
});

export default router;
