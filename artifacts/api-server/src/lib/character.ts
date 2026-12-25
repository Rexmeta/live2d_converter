import {
  characterPrompt,
  completeCharacter,
} from "@workspace/integrations-openai-ai-server";

// With the account's own key, Google bills it directly; otherwise Replit credits.
async function geminiClient(apiKey?: string) {
  if (!apiKey) return (await import("@workspace/integrations-gemini-ai")).ai;
  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI({ apiKey });
}

const neutralPrompt = (scope: string) =>
  [
    "Redraw this exact character as a neutral reference portrait for a Live2D rig.",
    "Keep the identity, art style, linework, colours, eye shape and iris colours, hairstyle, accessories and outfit.",
    "Pose: facing the viewer straight on, head upright with no tilt or turn, shoulders level, arms relaxed down, neutral expression, mouth fully closed, both eyes open looking forward.",
    "IMPORTANT, this overrides keeping the hairstyle: change the bangs so they are short or swept aside and END CLEARLY ABOVE both eyebrows. There must be a visible band of bare forehead skin between the lowest hair tips and each eyebrow, along its whole length. Never draw eyebrows on top of hair or showing through hair. No strand, hand, hat, glasses glare or accessory may cross or touch any eyebrow or eye. Keep the same hair colour and overall style.",
    "If an eye or eyebrow is hidden in the source, draw it to match the visible one.",
    scope === "face"
      ? "Framing: head and top of shoulders, face large."
      : scope === "full"
        ? "Framing: the whole body from hair to shoes, standing."
        : "Framing: from above the hair down to the waist.",
    "Keep empty margin around the whole character. Exactly one character, no text.",
    "Background: one perfectly flat solid colour, pure green #00FF00, with no shadow, gradient or outline glow. Use pure magenta #FF00FF instead only if the character itself contains green.",
  ].join(" ");

const checks = {
  eyes: "both eyes are open and completely uncovered",
  brows: "both eyebrows are completely visible, with no hair or object over them",
  front: "the head faces straight forward and is upright",
  mouth: "the mouth is closed",
} as const;

// Upright, unobstructed portrait used as the source of the Live2D layers.
// A failed visual check is redrawn once, so at most two paid image edits.
export async function neutralPortrait(
  png: string,
  scope: string,
  onRetry: () => void,
  apiKey?: string,
) {
  const ai = await geminiClient(apiKey);
  let failed: string[] = [];
  // A retry edits the first drawing, which is already upright and keyed.
  let previous: { mimeType: string; data: string } | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) onRetry();
    const fix = failed.length
      ? ` The previous attempt failed these requirements, so satisfy them strictly: ${failed.join("; ")}.`
      : "";
    const response = await ai.models.generateContent({
      model: "gemini-nano-banana-3",
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: previous ?? { mimeType: "image/png", data: png } },
            { text: neutralPrompt(scope) + fix },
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
    const part = response.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData,
    )?.inlineData;
    if (!part?.data) throw Error("empty character");
    previous = { mimeType: part.mimeType ?? "image/png", data: part.data };
    const review = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: part.mimeType ?? "image/png",
                data: part.data,
              },
            },
            {
              text: `Inspect this character illustration strictly. Reply with JSON booleans for these keys: ${Object.entries(
                checks,
              )
                .map(([key, rule]) => `"${key}" (${rule})`)
                .join(", ")}.`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
        abortSignal: AbortSignal.timeout(60000),
      },
    });
    const verdict = JSON.parse(review.text ?? "{}") as Record<string, unknown>;
    failed = Object.entries(checks)
      .filter(([key]) => verdict[key] !== true)
      .map(([, rule]) => rule);
    if (!failed.length) return { image: part.data, failed };
  }
  return { image: "", failed };
}

// The account's AI choice decides the image editor. Claude cannot draw images,
// so it falls back to the Gemini default.
export async function designCharacter(
  provider: "gemini" | "openai",
  png: string,
  scope: string,
  style: string,
  description: string,
  apiKey?: string,
) {
  if (provider === "openai")
    return completeCharacter(png, scope, style, description);
  const ai = await geminiClient(apiKey);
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
