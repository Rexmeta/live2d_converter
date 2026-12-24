import { type GeminiAccess, GeminiError } from "./gemini";
import { measure, inspect, isolate, label, type Layout } from "./identity";
type Item = [number, number, string];
export type Session = {
  reference: string;
  plan: Layout;
  boxes: Record<number, number[]>;
  base: number[];
  protected: Record<number, string>;
  items: Record<number, Item>;
  thumbs: string[];
};
type Step = (
  input: Record<string, unknown>,
) => Promise<{ error?: number; message: string; [key: string]: unknown }>;
type Log = (t: string, warn?: boolean, img?: string) => void;
export async function analyze(
  access: GeminiAccess,
  reference: string,
  step: Step,
  log: Log,
): Promise<Session> {
  const plan = await measure(access, reference, log);
  log(plan.identity);
  log("원본 영역 분할 · 겹치는 앞쪽 요소 제거 및 경계 보정");
  const layout = await step({ mode: "prepare", plan, reference });
  if (layout.error) throw new GeminiError(422, layout.message);
  const protectedArt = layout.protected as Session["protected"];
  log(
    `원본 보존 영역 ${Object.keys(protectedArt).length}개 · 나머지는 원본 참조 작화`,
    false,
    Object.values(layout.proof as Record<string, string>)[0],
  );
  const items: Session["items"] = {},
    thumbs = Array(28).fill("");
  for (const [key, cell] of Object.entries(
    layout.local as Record<string, { item: Item; thumb: string }>,
  )) {
    items[+key] = cell.item;
    thumbs[+key] = cell.thumb;
    log(
      `${label(+key)} · 원본에서 윤곽 복원 · 이미지 호출 없음`,
      false,
      cell.thumb,
    );
  }
  return {
    plan,
    reference,
    boxes: layout.boxes as Session["boxes"],
    base: layout.points as number[],
    protected: protectedArt,
    items,
    thumbs,
  };
}
export async function paintSession(
  access: GeminiAccess,
  prior: Session,
  requested: number[],
  step: Step,
  log: Log,
  redrawOnly = false,
) {
  const state = {
    ...prior,
    items: { ...prior.items },
    thumbs: [...prior.thumbs],
  };
  const { plan, reference, items, thumbs } = state;
  const queue = Array.from(new Set(requested)).filter((i) =>
    plan.slots.includes(i),
  );
  const count = queue.length,
    errors: number[] = [];
  let stop = false,
    done = 0;
  const pairs: Record<number, number> = {
    7: 6,
    9: 8,
    12: 11,
    13: 1,
    15: 14,
    17: 16,
    20: 19,
    23: 22,
    25: 24,
  };
  async function worker() {
    while (queue.length && !stop) {
      const i = queue.shift()!,
        title = label(i);
      const common = {
        slot: i,
        plan,
        box: state.boxes[i],
        protected: redrawOnly ? undefined : state.protected[i],
      };
      log(
        `${title} · ${common.protected ? "보존 영역 인페인팅 및 외곽 확장" : "원본 참조로 독립 작화"} (${access.model})`,
      );
      try {
        const guide = await step({ ...common, mode: "guide" });
        if (!guide.guide)
          throw new GeminiError(422, "원본 영역을 준비하지 못했습니다.");
        const raw = await isolate(
          access,
          reference,
          plan,
          i,
          String(guide.guide),
          items[pairs[i]]?.[2],
        );
        const merged = await step({
          ...common,
          mode: "merge",
          raw: raw.toString("base64"),
        });
        if (merged.error) throw new GeminiError(422, merged.message);
        items[i] = merged.item as Item;
        thumbs[i] = String(merged.thumb);
        log(
          `${++done}/${count} · ${title} ${merged.retained ? "원본 내부 복원" : "참조 작화"} 완료`,
          false,
          thumbs[i],
        );
      } catch (e) {
        errors.push(i);
        const reason =
          e instanceof GeminiError
            ? e.message
            : "응답 지연 또는 파일 처리 실패";
        log(
          `${++done}/${count} · ${title}: ${reason} · ${items[i] ? "기존 파츠 유지" : "해당 파츠를 다시 선택하세요."}`,
          true,
        );
        if (
          e instanceof GeminiError &&
          (e.status === 429 || /키를|모델을 이 키/.test(reason))
        )
          stop = true;
      }
    }
  }
  await Promise.all([worker(), worker()]);
  if (queue.length)
    log(`API 요청 중단 · 남은 ${queue.length}개는 요청하지 않았습니다.`, true);
  const missing = plan.slots.filter((i) => !items[i]);
  const view = await step({ mode: "preview", items, plan });
  if (view.error) throw new GeminiError(422, view.message);
  let message = missing.length
    ? `미완성 ${missing.length}개 · ${missing.map(label).join(", ")}`
    : "원본과 합성본을 비교하고 승인하세요.";
  if (!missing.length && count) {
    log("원본·합성본·레이어별 이미지 대조 검사");
    try {
      const review = await inspect(
        access,
        reference,
        plan,
        String(view.preview),
        String(view.sheet),
      );
      message =
        review.feedback +
        (review.redo.length
          ? ` · 다시 그리기 권장: ${review.redo.map(label).join(", ")}`
          : "");
      log(message, !!review.redo.length);
    } catch {
      message =
        "자동 대조 검사를 완료하지 못했습니다. 눈매·앞머리·장식·경계를 직접 확인하세요.";
      log(message, true);
    }
  }
  if (errors.length)
    message = `실패: ${errors.map(label).join(", ")}. ${message}`;
  if (!count)
    message = `원본 분석 완료 · 먼저 얼굴 일부를 그려 비교한 후 나머지를 선택하세요.`;
  return {
    state,
    art: missing.length
      ? undefined
      : {
          plan: { ...plan, sourceAligned: true },
          items: view.items,
          base: state.base,
        },
    result: {
      message,
      identity: plan.identity,
      availableSlots: plan.slots,
      missingSlots: missing,
      partThumbs: thumbs,
      review: true,
      points: state.base,
      width: view.width,
      height: view.height,
      preview: view.preview,
      zip: "",
      model: "",
    },
  };
}
