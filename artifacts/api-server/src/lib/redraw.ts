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
    "Image 2 is a schematic placement guide only. Replace every symbol with the corresponding detailed feature from image 1. Do not copy the guide style. " +
    "Draw a sprite sheet of this character's facial parts on green, every item separated by wide empty green gaps, never touching or overlapping. " +
    "Exactly 4 horizontal rows, top to bottom: " +
    "Row 1: the left eyebrow and the right eyebrow, each as a thin separate item. " +
    "Row 2: two large OPEN eyes facing forward (left eye then right eye), drawn WITHOUT eyebrows. " +
    "Row 3: the same two eyes CLOSED (a curved lash line each, left then right). " +
    "Row 4: three mouths from left to right: small closed neutral mouth, open round 'o' mouth, open smiling mouth. " +
    "Left and right are from the viewer's view. Use the exact eyebrow, eye and mouth style of the character. " +
    style,
};

export const titles = {
  base: "몸체",
  hair: "머리카락",
  parts: "얼굴 파츠",
  portrait: "정면 보정본",
};
export type Drawing = keyof typeof titles;
export const guidance: Record<Drawing, string> = {
  portrait:
    "한 명의 얼굴 전체가 보이는 이미지를 사용하세요. 보정이 반복되면 자동 보정을 끄고 눈·입·턱을 직접 지정하세요.",
  base: "몸체 그림에서 머리와 어깨 사이에 목이 보이는지 확인하세요. 높은 옷깃이나 손이 턱을 가리면 정면 보정을 사용하세요.",
  hair: "몸체와 머리카락 그림의 옷·어깨 위치를 비교하세요. 자세가 다르면 정면 보정을 켜거나 다른 Gemini 이미지 모델로 시도하세요.",
  parts:
    "눈썹 2개, 뜬 눈 2개, 감은 눈 2개, 입 3개가 떨어져 있어야 합니다. 눈을 가리는 장식을 줄이거나 정면 보정 또는 다른 이미지 모델을 사용하세요.",
};
const corrections = {
  base: "Leave a clearly visible narrow neck between chin and shoulders. No hair, hands or high collar over the neck.",
  hair: "Edit only the scalp and locks in image 2. Preserve every clothing detail and shoulder position pixel for pixel. Do not resize.",
  parts:
    "Exactly nine separate sprites, no labels or dividers. Row centers at 13%, 37%, 62%, 87%. Pair centers at 31%, 69%; mouths at 22%, 50%, 78%. Leave solid green gutters.",
};
export function draw(
  access: GeminiAccess,
  name: Drawing,
  refs: Buffer[],
  previous: string,
  retry: (text: string) => void,
) {
  const prompt =
    name === "portrait"
      ? "Redraw the same single character as a centered, front-facing, waist-up model reference on solid light gray. Preserve their identity, style, hair, colors, proportions, accessories and outfit. Show the entire head, open eyes, eyebrows, visible mouth, chin, neck and shoulders. Level gaze. Move obstructions away from the face. Face width about 40% of canvas. No text."
      : prompts[name] +
        (name === "parts" ? corrections.parts : "") +
        (previous
          ? ` Previous output failed validation: ${previous} Correct this: ${corrections[name]} Pure #00FF00 background without shadows.`
          : "");
  return editImage(access, prompt, refs, retry);
}
