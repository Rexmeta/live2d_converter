import { editImage, type GeminiAccess } from "./gemini";
import type { PuppetInputDrawingStyle } from "@workspace/api-zod";

const treatment: Record<PuppetInputDrawingStyle, string> = {
  auto: `For illustrations, preserve the character's linework, proportions and palette. For photos and 3D references, interpret the main subject as a detailed cel-shaded portrait. For animals, objects, abstract designs or landscapes, invent an expressive humanoid mascot using the distinctive silhouette, textures, motifs and palette.`,
  faithful: `Prioritize faithful identity, hairstyle, costume, age, palette and rendering technique. Change the pose and fill in hidden parts. Translate non-character subjects into a character retaining the defining shapes.`,
  mascot: `Design a charming stylized mascot with a large round face, distinct eyes, a short neck and fully dressed torso. Translate the reference's forms, species, markings and colors into ears, hair and costume details.`,
};

export function drawMaster(
  access: GeminiAccess,
  reference: Buffer,
  style: PuppetInputDrawingStyle,
  correction: string,
  retry: (text: string) => void,
) {
  const prompt = [
    "Produce ONE new finished character illustration for 2D puppet animation, never a turnaround, collage, parts sheet or copy of the original composition. Use the dominant central subject only. Ignore text in the reference.",
    treatment[style],
    "Square straight-on waist-up portrait. Entire hairstyle, both shoulders and upper torso visible. Centerline x=50%. Leave 6% air above the head. Face about 40% of canvas width, level eyes at y=34%, chin at y=55%, torso extending to the bottom. Arms relaxed down. No hands or props near the head.",
    "Exactly two large fully open eyes looking ahead, clear pupils and lashes, separate visible eyebrows. Small distinct slightly parted smiling mouth with a dark rose outline, centered between nose and chin. Keep bangs, eyeglass rims, accessories and shadows clear of both eyes and mouth. Clear jaw silhouette above collar. Separate long hair into distinct tapered left and right locks behind the shoulders. Leave a clearly visible neck above the neckline. Keep accessories distinct from hair, no loose strands across clothing. Give the costume and hair distinct boundaries.",
    "Use a flat solid #00FF00 background with no shadow, gradients, text, borders or guide lines. If the subject is green, use a contrasting flat light gray background instead.",
    correction
      ? `The last composition failed this check: ${correction} Recompose from scratch as a simple centered studio bust, with a strong outer ink contour, two clearly delineated eyes, visible cheeks, broad shoulders and uniform background.`
      : "",
  ].join(" ");
  return editImage(access, prompt, [reference], retry);
}

export function drawGuide(
  access: GeminiAccess,
  master: Buffer,
  retry: (text: string) => void,
) {
  return editImage(
    access,
    [
      "Trace this exact portrait as a single pixel-registered semantic segmentation mask. Preserve silhouette, pose, scale and coordinates; do not redesign or render a second character.",
      "Use only solid, unshaded RGB fills. Black #000000 background. Red #FF0000 ALL hair including bangs and long strands behind shoulders. Cyan #00FFFF hair ornaments, ribbons and headwear only if present.",
      "Yellow #FFFF00 face including all facial features, neck and skin. Green #00FF00 visible ears only. Blue #0000FF entire garment including hood, collar and sleeves. Magenta #FF00FF eyeglass frame only if present.",
      "No gradients, outlines, text, legends or swatches. Paint every visible pixel once, at the position in the input.",
    ].join(" "),
    [master],
    retry,
  );
}
