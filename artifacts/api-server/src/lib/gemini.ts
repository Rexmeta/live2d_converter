export const IMAGE_MODELS = [
  { id: "gemini-2.5-flash-image", label: "Nano Banana (빠르고 저렴)" },
  { id: "gemini-3-pro-image-preview", label: "Nano Banana Pro (고품질)" },
] as const;
export const DEFAULT_MODEL = IMAGE_MODELS[0].id;
export const isModel = (id: string) => IMAGE_MODELS.some((m) => m.id === id);

const API = "https://generativelanguage.googleapis.com/v1beta";

export class GeminiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export type GeminiAccess = { key: string; model: string };

function explain(status: number, detail: string): GeminiError {
  if (status === 400 && /API key|API_KEY/i.test(detail))
    return new GeminiError(
      422,
      "Gemini API 키가 올바르지 않습니다. 설정에서 키를 다시 입력하세요.",
    );
  if (status === 401 || status === 403)
    return new GeminiError(
      422,
      "Gemini API 키를 사용할 수 없습니다. 키 권한과 결제 설정을 확인하세요.",
    );
  if (status === 404)
    return new GeminiError(
      422,
      "선택한 이미지 모델을 이 키로 사용할 수 없습니다. 다른 모델을 선택하세요.",
    );
  if (status === 429)
    return new GeminiError(
      429,
      "Gemini 사용 한도를 초과했습니다. 잠시 후 다시 시도하거나 결제 설정을 확인하세요.",
    );
  return new GeminiError(
    502,
    "Gemini 이미지 생성에 실패했습니다. 잠시 후 다시 시도하세요.",
  );
}

export async function checkKey(key: string): Promise<void> {
  const res = await fetch(`${API}/models?pageSize=1`, {
    headers: { "x-goog-api-key": key },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw explain(res.status, await res.text());
}

type Part = { text?: string; inlineData?: { data?: string } };

export async function editImage(
  access: GeminiAccess,
  prompt: string,
  images: Buffer[],
  retry: (message: string) => void,
): Promise<Buffer> {
  const body = {
    contents: [
      {
        parts: [
          { text: prompt },
          ...images.map((b) => ({
            inline_data: { mime_type: "image/png", data: b.toString("base64") },
          })),
        ],
      },
    ],
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
      imageConfig: { aspectRatio: "1:1" },
    },
  };
  let failure: GeminiError | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) retry(`${failure?.message} API 재시도 ${attempt}/2`);
    if (attempt) await new Promise((r) => setTimeout(r, 2500 * attempt));
    const res = await fetch(`${API}/models/${access.model}:generateContent`, {
      method: "POST",
      headers: {
        "x-goog-api-key": access.key,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      failure = explain(res.status, await res.text());
      if (res.status === 429 || res.status >= 500) continue;
      throw failure;
    }
    const json = (await res.json()) as {
      promptFeedback?: { blockReason?: string };
      candidates?: { finishReason?: string; content?: { parts?: Part[] } }[];
    };
    const reason =
      json.promptFeedback?.blockReason ?? json.candidates?.[0]?.finishReason;
    if (reason && /SAFETY|BLOCK|PROHIBITED|RECITATION/.test(reason))
      throw new GeminiError(
        422,
        "Gemini가 안전 또는 콘텐츠 정책에 따라 이미지 생성을 거절했습니다. 사용 권한이 있는 다른 캐릭터를 선택하세요.",
      );
    const part = json.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data,
    );
    if (part?.inlineData?.data)
      return Buffer.from(part.inlineData.data, "base64");
    failure = new GeminiError(
      502,
      "Gemini가 이미지를 돌려주지 않았습니다. 다시 시도하세요.",
    );
  }
  throw failure!;
}
