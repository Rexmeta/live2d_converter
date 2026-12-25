import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { eq } from "drizzle-orm";
import { db, userSettingsTable } from "@workspace/db";

// The account's own Gemini key, encrypted at rest and never sent back.
// Values without the version prefix come from an older feature and stay unused.
const PREFIX = "v1:";
const secret = () => {
  const value = process.env.SESSION_SECRET;
  if (!value) throw Error("SESSION_SECRET is required");
  return createHash("sha256").update("gemini-key:" + value).digest();
};

export function sealKey(apiKey: string, userId: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret(), iv);
  cipher.setAAD(Buffer.from(userId));
  const body = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function openKey(stored: string | null | undefined, userId: string) {
  if (!stored?.startsWith(PREFIX)) return undefined;
  try {
    const raw = Buffer.from(stored.slice(PREFIX.length), "base64");
    const decipher = createDecipheriv("aes-256-gcm", secret(), raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(userId));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([
      decipher.update(raw.subarray(28)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    // A rotated server secret makes old values unreadable: ask for the key again.
    return undefined;
  }
}

export async function userGeminiKey(userId: string) {
  const [row] = await db
    .select({ key: userSettingsTable.geminiKey })
    .from(userSettingsTable)
    .where(eq(userSettingsTable.userId, userId));
  return openKey(row?.key, userId);
}
