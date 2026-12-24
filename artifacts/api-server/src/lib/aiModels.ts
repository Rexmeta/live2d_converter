import { eq } from "drizzle-orm";
import { db, userSettingsTable } from "@workspace/db";

// First model of each provider is its default.
export const aiModels = {
  gemini: ["gemini-4-neon", "gemini-4-hydrogen", "gemini-3.8-flash"],
  openai: ["gpt-6.1-sol", "gpt-6-luna", "gpt-6-astra"],
  anthropic: ["claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-6"],
} as const;
export type Provider = keyof typeof aiModels;

export const providerReady = (provider: Provider) => {
  const prefix = `AI_INTEGRATIONS_${provider.toUpperCase()}`;
  return !!(
    process.env[`${prefix}_BASE_URL`] && process.env[`${prefix}_API_KEY`]
  );
};

export async function accountModel(userId: string) {
  const [row] = await db
    .select({
      provider: userSettingsTable.agentProvider,
      model: userSettingsTable.agentModel,
    })
    .from(userSettingsTable)
    .where(eq(userSettingsTable.userId, userId));
  const provider: Provider =
    row && Object.hasOwn(aiModels, row.provider)
      ? (row.provider as Provider)
      : "gemini";
  const models: readonly string[] = aiModels[provider];
  return {
    provider,
    model: row && models.includes(row.model) ? row.model : models[0],
  };
}
