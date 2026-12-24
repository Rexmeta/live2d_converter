import { toFile } from "openai";
import { openai } from "./client";

export async function completeCharacter(
  png: string,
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
          : "Keep the input framing, repair any cropped features.";
  const treatment =
    style === "cartoon"
      ? "Clean cel-shaded cartoon with expressive linework."
      : style === "illustration"
        ? "Detailed hand-painted editorial illustration."
        : "Keep the original rendering style. Keep a photo photographic and a drawing illustrated.";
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
      prompt: `Prepare a SINGLE fully clothed character for animation. Preserve the reference identity, eye shape, hairstyle, proportions, age, colors, accessories and existing clothes. Extend unseen clothing consistently and modestly. ${framing} ${treatment} Centered upright front view, head completely visible with 8% margins. Open eyes, relaxed closed lips, neutral pose. Plain solid contrasting background, no shadows, text, labels, frames or props. Optional outfit details only: ${description.slice(0, 450)}`,
    },
    { maxRetries: 0, timeout: 170000 },
  );
  const result = response.data?.[0]?.b64_json;
  if (!result) throw Error("empty character");
  return result;
}
