import {
  characterPrompt,
  completeCharacter,
} from "@workspace/integrations-openai-ai-server";

// The account's AI choice decides the image editor. Claude cannot draw images,
// so it falls back to the Gemini default.
export async function designCharacter(
  provider: "gemini" | "openai",
  png: string,
  scope: string,
  style: string,
  description: string,
) {
  if (provider === "openai")
    return completeCharacter(png, scope, style, description);
  const { ai } = await import("@workspace/integrations-gemini-ai");
  const response = await ai.models.generateContent({
    model: "gemini-nano-banana-3",
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: "image/png", data: png } },
          { text: characterPrompt(scope, style, description) },
        ],
      },
    ],
    config: {
      responseModalities: ["TEXT", "IMAGE"],
      imageConfig: { aspectRatio: scope === "face" ? "1:1" : "2:3" },
      httpOptions: { retryOptions: { attempts: 1 } },
      abortSignal: AbortSignal.timeout(170000),
    },
  });
  const image = response.candidates?.[0]?.content?.parts?.find(
    (part) => part.inlineData,
  )?.inlineData?.data;
  if (!image) throw Error("empty character");
  return image;
}
