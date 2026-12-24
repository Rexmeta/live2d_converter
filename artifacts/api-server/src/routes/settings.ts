import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, userSettingsTable } from "@workspace/db";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
import { isNotNull, and } from "drizzle-orm";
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
  return { configured: !!row };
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

export default router;
