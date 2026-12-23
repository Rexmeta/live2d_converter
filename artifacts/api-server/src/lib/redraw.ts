import { editImage, type GeminiAccess } from "./gemini";

export type Sheets = {
  base: Buffer;
  hair: Buffer;
  parts: Buffer;
};
export type SheetName = keyof Sheets;

const style =
  "Keep the character's exact art style, line work, shading and colours. " +
  "Flat pure chroma-key green (#00FF00) background, no text, no watermark, no cast shadows on the background. ";

const prompts: Record<SheetName, string> = {
  base:
    "Redraw the character from image 1 as a clean base layer for a Live2D rig. " +
    "Front view, centred, symmetrical, neutral pose, arms relaxed at the sides, cropped at the waist. " +
    "Keep the exact outfit, body, skin tone and ears. " +
    "REMOVE ALL HAIR: the head is a smooth bald egg shape. " +
    "REMOVE eyebrows, eyes, nose, mouth and any glasses or face accessories: the face is blank smooth skin with only soft blush. " +
    "The head top sits at about 13% of the image height and the head is centred horizontally. " +
    style,
  hair:
    "Image 1 is the original character. Image 2 is the same character as a bald base. " +
    "Edit image 2: add this character's complete hair to the bald head (bangs, side locks, back hair, tails and hair accessories), " +
    "exactly as the hair looks in image 1. " +
    "Change NOTHING else: the head, face, body, clothes, pose, size and position must stay identical to image 2. " +
    "Do not add eyes, eyebrows, a nose or a mouth; the face stays blank. " +
    style,
  parts:
    "Draw a sprite sheet of this character's facial parts on green, every item separated by wide empty green gaps, never touching or overlapping. " +
    "Exactly 4 horizontal rows, top to bottom: " +
    "Row 1: the left eyebrow and the right eyebrow, each as a thin separate item. " +
    "Row 2: two large OPEN eyes facing forward (left eye then right eye), drawn WITHOUT eyebrows. " +
    "Row 3: the same two eyes CLOSED (a curved lash line each, left then right). " +
    "Row 4: three mouths from left to right: small closed neutral mouth, open round 'o' mouth, open smiling mouth. " +
    "Left and right are from the viewer's view. Use the exact eyebrow, eye and mouth style of the character. " +
    style,
};

const draw = (access: GeminiAccess, name: SheetName, refs: Buffer[]) =>
  editImage(access, prompts[name], refs);

export async function redrawSheets(
  access: GeminiAccess,
  original: Buffer,
  onStage: (stage: string) => void = () => {},
): Promise<Sheets> {
  onStage("base");
  const partsJob = draw(access, "parts", [original]);
  partsJob.catch(() => {}); // surfaced when awaited below
  const base = await draw(access, "base", [original]);
  onStage("hair");
  const hair = await draw(access, "hair", [original, base]);
  onStage("parts");
  return { base, hair, parts: await partsJob };
}

export const redrawSheet = (
  access: GeminiAccess,
  name: SheetName,
  original: Buffer,
  base: Buffer,
): Promise<Buffer> =>
  draw(access, name, name === "hair" ? [original, base] : [original]);
