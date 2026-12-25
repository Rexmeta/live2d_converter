import { boolean, index, pgTable, primaryKey, serial, text, timestamp } from "drizzle-orm/pg-core";

// One revocable key per account and connection ("device" is the Android widget).
// Only the SHA-256 of a key is stored.
export const avatarKeysTable = pgTable(
  "avatar_keys",
  {
    userId: text("user_id").notNull(),
    agent: text("agent").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    lastUsedAt: timestamp("last_used_at"),
  },
  (table) => [primaryKey({ columns: [table.userId, table.agent] })],
);

export const avatarMessagesTable = pgTable(
  "avatar_messages",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    agent: text("agent").notNull(),
    fromUser: boolean("from_user").notNull(),
    text: text("text").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("avatar_messages_user_idx").on(table.userId, table.id)],
);
