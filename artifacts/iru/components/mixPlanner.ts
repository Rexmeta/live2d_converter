import type {
  PartLibrary200PacksItem as Pack,
  Mix,
} from "@workspace/api-client-react";
export const groups = ["얼굴·머리", "눈", "입", "의상"];
export const tints: Record<Mix["color"], string> = {
  original: "원색",
  mint: "민트",
  violet: "보라",
  rose: "핑크",
  ocean: "파랑",
};
export const palettes = Object.keys(tints) as Mix["color"][];
export function distance(a: Pack, b: Pack) {
  return a.shape.reduce((sum, n, i) => sum + Math.abs(n - b.shape[i]), 0);
}
export function recommend(
  packs: Pack[],
  draft: Mix,
  locks: boolean[],
  condition: string,
  round: number,
) {
  const q = condition.trim().toLowerCase();
  const tags = [
    /밝|화사/.test(q) ? "밝은" : /차분|어둡/.test(q) ? "차분한" : "",
    /따뜻|웜/.test(q) ? "따뜻한" : /시원|쿨/.test(q) ? "시원한" : "",
    /큰\s*눈/.test(q) ? "큰 눈" : /작은\s*눈/.test(q) ? "작은 눈" : "",
  ].filter(Boolean);
  const tint =
    palettes.find((key) => q.includes(tints[key])) ??
    (/블루|파란/.test(q) ? "ocean" : /장미|분홍/.test(q) ? "rose" : undefined);
  const sources = [...draft.sources];
  const matched = new Set<string>();
  let face = packs.find((p) => p.id === sources[0]) || packs[0];
  groups.forEach((group, i) => {
    if (locks[i]) return;
    const ordered = packs
      .map((p) => {
        const hits = tags.filter(
          (t) => p.tags.includes(t) && (t.endsWith("눈") ? i === 1 : i === 3),
        );
        const byName = p.name.trim() && q.includes(p.name.trim().toLowerCase());
        if (byName) hits.push(p.name);
        const score =
          hits.length * 2 +
          (byName ? 4 : 0) -
          (i ? distance(face, p) : 0) -
          (i && p.id === face.id ? 0.8 : 0);
        return { p, score, hits };
      })
      .sort((a, b) => b.score - a.score);
    const top = ordered.filter((x) => x.score >= ordered[0].score - 0.7);
    const chosen = top[(round + (round ? i : 0)) % top.length];
    chosen.hits.forEach((tag) => matched.add(tag));
    sources[i] = chosen.p.id;
    if (!i) face = chosen.p;
  });
  const color = locks[3]
    ? draft.color
    : (tint ??
      (round || packs.length === 1 ? palettes[1 + (round % 4)] : draft.color));
  if (tint && !locks[3]) matched.add(tints[tint]);
  const reason = matched.size
    ? `반영한 조건 · ${[...matched].join(" / ")}`
    : q
      ? "일치하는 조건이 없어 얼굴 비율이 가까운 파츠를 우선했어요."
      : "얼굴 비율이 가까운 세트를 우선하고 눈과 의상에 변화를 줬어요.";
  return { mix: { ...draft, sources, color }, reason };
}
