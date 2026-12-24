import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const userSettingsTable = pgTable("user_settings", {
  userId: text("user_id").primaryKey(),
  voice: jsonb("voice"),
  voiceMinute: integer("voice_minute"),
  voiceCount: integer("voice_count").notNull().default(0),
  geminiKey: text("gemini_key"),
  imageModel: text("image_model").notNull().default("gemini-2.5-flash-image"),
  agentProvider: text("agent_provider").notNull().default("gemini"),
  agentModel: text("agent_model").notNull().default("gemini-4-neon"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type UserSettings = typeof userSettingsTable.$inferSelect;
