export const labels = ["왼쪽 눈", "오른쪽 눈", "입", "턱 중심"];
export function issue(p: number[]) {
  if (p.length !== 11)
    return "기준점이 부족합니다. 뒤로 가서 이미지를 다시 분석하세요.";
  const i = p.findIndex((n) => !Number.isFinite(n) || n < 0.005 || n > 0.995);
  if (i >= 0)
    return `${i < 8 ? labels[Math.floor(i / 2)] : ["눈 크기", "입 크기", "얼굴 크기"][i - 8]} 값이 잘못됐습니다. 초기화 후 다시 조정하세요.`;
  if (p[0] >= p[2])
    return "화면 기준으로 왼쪽 눈을 오른쪽 눈보다 왼쪽에 놓으세요.";
  if (p[5] <= Math.max(p[1], p[3]))
    return "입 중심을 양쪽 눈보다 아래에 놓으세요.";
  if (p[7] <= p[5]) return "턱 중심을 입 아래, 얼굴의 맨 아래쪽에 놓으세요.";
  return "";
}
export function reviewPoint(message: string) {
  if (message.includes("왼쪽 눈")) return 0;
  if (message.includes("오른쪽 눈")) return 1;
  return message.includes("입 위치") ? 2 : 0;
}
export function dragStart(
  points: number[],
  active: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  let index = active,
    nearest = 19,
    dx = 0,
    dy = 0;
  for (let i = 0; i < 4; i++) {
    const a = points[2 * i] - x,
      b = points[2 * i + 1] - y,
      d = Math.hypot(a * w, b * h);
    if (d < nearest) {
      nearest = d;
      index = i;
      dx = a;
      dy = b;
    }
  }
  return { index, dx, dy };
}
export function move(
  points: number[],
  drag: NonNullable<ReturnType<typeof dragStart>>,
  x: number,
  y: number,
) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return points;
  const p = points.slice();
  const bound = (n: number) => Math.min(0.995, Math.max(0.005, n));
  p[2 * drag.index] = bound(x + drag.dx);
  p[2 * drag.index + 1] = bound(y + drag.dy);
  return p;
}
