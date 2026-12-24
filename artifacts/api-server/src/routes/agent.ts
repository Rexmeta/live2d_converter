import { Router } from "express";
import { eq } from "drizzle-orm";
import { AskAgentBody, AskAgentResponse } from "@workspace/api-zod";
import { db, userSettingsTable } from "@workspace/db";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";

const instructions = `이루 스마트폰 도우미. 사용자의 마지막 요청에 JSON 객체 한 개로 답한다. previous는 직전 문맥, localTime은 기기 현지 시각이다. 실행 권한은 없으며 완료를 주장하지 않는다. 지정한 키 외에 다른 키를 넣지 않는다.
일반 대화, 불명확한 대상/시간, 복수 작업, 미지원 요청은 {"kind":"reply","target":"짧은 한국어 답변 또는 구체적인 질문"}. 결제, 삭제, 예약, 직접 전송은 불가. 연결 테스트에는 reply로 응답한다.
앱 찾기/열기: {"kind":"open","target":"youtube|naver|google|maps|calendar|kakao|web 중 하나 또는 실제 검색할 앱 이름"}. web은 검색 앱, maps는 지도 앱. URL 생성 금지.
길찾기: {"kind":"directions","target":"명시한 목적지"}.
문자 초안: {"kind":"sms","target":"사용자가 제공한 전화번호(숫자 및 맨 앞 +만)","body":"문자 내용"}. 번호를 추측하지 말고 없으면 질문한다.
일정 등록: {"kind":"event","target":"제목","start":"YYYY-MM-DDTHH:mm","end":"YYYY-MM-DDTHH:mm"}. 현지 시각, 종료 미지정 시 1시간. 시작 날짜/시각과 제목 필수. 모든 문자열은 제어 문자나 줄바꿈 없이 한 줄, 500자 이하.`;
const router = Router();
const usage = new Map<string, number>();
const pending = new Set<string>();
async function ask(provider: string, model: string, prompt: string, signal: AbortSignal) {
  if (provider === "gemini") {
    const { ai } = await import("@workspace/integrations-gemini-ai");
    const response = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { responseMimeType: "application/json", maxOutputTokens: 8192 },
    });
    return response.text ?? "";
  }
  if (provider === "anthropic") {
    const { anthropic } = await import("@workspace/integrations-anthropic-ai");
    const response = await anthropic.messages.create(
      {
        model,
        max_tokens: 8192,
        system: instructions,
        messages: [{ role: "user", content: prompt }],
      },
      { timeout: 30000, maxRetries: 0, signal },
    );
    return response.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("");
  }
  if (provider === "openai") {
    const { openai } = await import("@workspace/integrations-openai-ai-server");
    const response = await openai.chat.completions.create(
      {
        model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: prompt },
        ],
      },
      { timeout: 30000, maxRetries: 0, signal },
    );
    return response.choices[0]?.message.content ?? "";
  }
  throw new Error("Unsupported provider");
}
router.post("/agent", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const input = AskAgentBody.strict().safeParse(req.body);
  if (
    !req.is("application/json") ||
    !input.success ||
    !input.data.confirmed ||
    !input.data.text.trim()
  ) {
    res.status(400).json({ message: "전송할 요청을 확인하세요." });
    return;
  }
  const id = (req as AuthedRequest).userId;
  const used = usage.get(id) ?? 0;
  if (pending.has(id) || used >= 5) {
    res.status(429).json({ message: "잠시 후 다시 시도하세요." });
    return;
  }
  if (!used) setTimeout(() => usage.delete(id), 60_000).unref();
  usage.set(id, used + 1);
  pending.add(id);
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  try {
    const [settings] = await db
      .select({
        provider: userSettingsTable.agentProvider,
        model: userSettingsTable.agentModel,
      })
      .from(userSettingsTable)
      .where(eq(userSettingsTable.userId, id));
    const provider = settings?.provider ?? "gemini";
    const model = settings?.model ?? "gemini-4-neon";
    const envAvailable =
      provider === "gemini"
        ? !!(
            process.env.AI_INTEGRATIONS_GEMINI_BASE_URL &&
            process.env.AI_INTEGRATIONS_GEMINI_API_KEY
          )
        : provider === "anthropic"
          ? !!(
              process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL &&
              process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY
            )
          : !!(
              process.env.AI_INTEGRATIONS_OPENAI_BASE_URL &&
              process.env.AI_INTEGRATIONS_OPENAI_API_KEY
            );
    if (!envAvailable) {
      if (!res.destroyed)
        res.status(503).json({
          message: "선택한 AI 공급자 연결을 사용할 수 없습니다. 설정에서 변경하세요.",
        });
      return;
    }
    const raw = await ask(
      provider,
      model,
      JSON.stringify(input.data),
      controller.signal,
    );
    res.json(
      AskAgentResponse.strict().parse(
        JSON.parse(raw),
      ),
    );
  } catch {
    if (!res.destroyed)
      res.status(502).json({
        message: "응답을 확인할 수 없습니다. 연결과 크레딧을 확인하세요.",
      });
  } finally {
    pending.delete(id);
  }
});
export default router;
