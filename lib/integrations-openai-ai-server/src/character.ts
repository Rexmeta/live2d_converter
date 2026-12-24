import { toFile } from "openai";
import { openai } from "./client";

export function characterPrompt(
  scope: string,
  style: string,
  description: string,
) {
  const framing =
    scope === "full"
      ? "A complete standing character, BOTH shoes and both hands visible with clear space under the feet. Natural proportions, arms slightly away from the torso."
      : scope === "upper"
        ? "Waist up portrait, both shoulders and arms completely inside frame."
        : scope === "face"
          ? "Head and neck including all hair and a little shoulder."
          : "Relaxed front-facing portrait.";
  const treatment =
    style === "cartoon"
      ? "Clean cel-shaded cartoon with expressive linework."
      : style === "illustration"
        ? "Detailed hand-painted editorial illustration."
        : "A realistic portrait illustration.";
  return `Prepare a SINGLE fully clothed character for animation. Use the reference only for character traits, proportions and color design. Do not copy pose, expression, framing, background or perspective. Reconstruct in a symmetric rest stance for a conversational agent. Shoulders level, chin horizontal, gaze directly at camera. Clear the eyelids and lips of hair and hands. Extend unseen clothing consistently and modestly. ${framing} ${treatment} Centered upright front view, head completely visible with 8% margins. Open eyes, relaxed closed lips, neutral pose. Plain solid contrasting background, no shadows, text, labels, frames or props. Keep the pose instructions above. Optional styling preferences: ${description.slice(0, 450)}`;
}

export async function completeCharacter(
  png: string,
  scope: string,
  style: string,
  description: string,
) {
  const file = await toFile(Buffer.from(png, "base64"), "subject.png", {
    type: "image/png",
  });
  const response = await openai.images.edit(
    {
      model: "gpt-image-2",
      image: [file],
      n: 1,
      size: scope === "face" ? "1024x1024" : "1024x1536",
      quality: "medium",
      prompt: characterPrompt(scope, style, description),
    },
    { maxRetries: 0, timeout: 170000 },
  );
  const result = response.data?.[0]?.b64_json;
  if (!result) throw Error("empty character");
  return result;
}
