import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, lt } from "drizzle-orm";
import { db, avatarKeysTable, avatarMessagesTable } from "@workspace/db";

export const agents = ["pickle", "dots", "muse", "other"] as const;
export type Agent = (typeof agents)[number];
export const device = "device";

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

// Issuing again replaces the earlier key, which stops working at once.
export async function issueKey(userId: string, agent: Agent | typeof device) {
  const key = "iru_" + randomBytes(32).toString("base64url");
  const values = { keyHash: hash(key), lastUsedAt: null };
  await db
    .insert(avatarKeysTable)
    .values({ userId, agent, ...values })
    .onConflictDoUpdate({
      target: [avatarKeysTable.userId, avatarKeysTable.agent],
      set: values,
    });
  return key;
}

export async function findKey(key: string) {
  if (!/^iru_[A-Za-z0-9_-]{43}$/.test(key)) return;
  const [row] = await db
    .update(avatarKeysTable)
    .set({ lastUsedAt: new Date() })
    .where(eq(avatarKeysTable.keyHash, hash(key)))
    .returning({ userId: avatarKeysTable.userId, agent: avatarKeysTable.agent });
  return row;
}

const columns = {
  id: avatarMessagesTable.id,
  agent: avatarMessagesTable.agent,
  fromUser: avatarMessagesTable.fromUser,
  text: avatarMessagesTable.text,
  createdAt: avatarMessagesTable.createdAt,
};

export async function recent(userId: string) {
  return db
    .select(columns)
    .from(avatarMessagesTable)
    .where(eq(avatarMessagesTable.userId, userId))
    .orderBy(desc(avatarMessagesTable.id))
    .limit(30);
}

export async function addMessage(
  userId: string,
  agent: string,
  fromUser: boolean,
  text: string,
) {
  const mine = and(
    eq(avatarMessagesTable.userId, userId),
    eq(avatarMessagesTable.agent, agent),
    eq(avatarMessagesTable.fromUser, fromUser),
  );
  const lately = await db
    .select({ id: avatarMessagesTable.id })
    .from(avatarMessagesTable)
    .where(and(mine, gt(avatarMessagesTable.createdAt, new Date(Date.now() - 60_000))))
    .limit(20);
  if (lately.length >= 20) return;
  const [row] = await db
    .insert(avatarMessagesTable)
    .values({ userId, agent, fromUser, text })
    .returning({ id: avatarMessagesTable.id });
  // Messages are a short-lived relay, not an archive.
  await db
    .delete(avatarMessagesTable)
    .where(
      and(
        eq(avatarMessagesTable.userId, userId),
        lt(avatarMessagesTable.createdAt, new Date(Date.now() - 7 * 86_400_000)),
      ),
    );
  return row.id;
}

/** Messages newer than `after`, oldest first. Without `after`, only the cursor. */
export async function since(
  userId: string,
  after: number | undefined,
  filter: { fromUser: boolean; agent?: string },
) {
  const where = and(
    eq(avatarMessagesTable.userId, userId),
    eq(avatarMessagesTable.fromUser, filter.fromUser),
    filter.agent ? eq(avatarMessagesTable.agent, filter.agent) : undefined,
    after === undefined ? undefined : gt(avatarMessagesTable.id, after),
  );
  const rows = await db
    .select(columns)
    .from(avatarMessagesTable)
    .where(where)
    .orderBy(desc(avatarMessagesTable.id))
    .limit(after === undefined ? 1 : 5);
  const cursor = rows[0]?.id ?? after ?? 0;
  return { cursor, messages: after === undefined ? [] : rows.reverse() };
}

export async function deviceOnline(userId: string) {
  const [row] = await db
    .select({ at: avatarKeysTable.lastUsedAt })
    .from(avatarKeysTable)
    .where(and(eq(avatarKeysTable.userId, userId), eq(avatarKeysTable.agent, device)));
  return !!row?.at && Date.now() - row.at.getTime() < 30_000;
}
