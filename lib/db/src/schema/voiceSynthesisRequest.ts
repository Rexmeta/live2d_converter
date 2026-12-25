import {
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const voiceSynthesisRequestsTable = pgTable(
  "voice_synthesis_requests",
  {
    userId: text("user_id").notNull(),
    requestId: text("request_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    status: text("status").notNull(),
    responseStatus: integer("response_status"),
    responseWav: text("response_wav"),
    responseMessage: text("response_message"),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.requestId] }),
    index("voice_synthesis_requests_expires_at_idx").on(table.expiresAt),
  ],
);

export type VoiceSynthesisRequest =
  typeof voiceSynthesisRequestsTable.$inferSelect;
