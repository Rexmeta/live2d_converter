import { z } from "zod";
const line = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .regex(/^[^\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+$/u);
export function localTime(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
const time = z
  .string()
  .refine(
    (s) =>
      /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      localTime(new Date(s)) === s,
  );
const action = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("reply"), target: line }).strict(),
  z.object({ kind: z.literal("directions"), target: line.max(150) }).strict(),
  z.object({ kind: z.literal("open"), target: line.max(80) }).strict(),
  z
    .object({
      kind: z.literal("sms"),
      target: z.string().regex(/^\+?\d{7,15}$/),
      body: line,
    })
    .strict(),
  z
    .object({
      kind: z.literal("event"),
      target: line.max(150),
      start: time,
      end: time,
    })
    .strict(),
]);
export type Action = z.infer<typeof action>;
export function parseAction(data: unknown, request: string): Action {
  const a = action.parse(data);
  if (a.kind === "event" && a.end <= a.start) throw Error("time");
  if (a.kind === "sms") {
    // Consume entire phone tokens, not the time or quantity in the message.
    const numbers = request.match(
      /\+?\d+(?:[()-]+ *\d+| +\(?\d{2,4}(?!\d)(?!시|분|초|일|월|년|명|개))*/g,
    );
    if (!numbers?.some((token) => token.replace(/[ ()-]/g, "") === a.target))
      throw Error("number");
  }
  return a;
}
export function endpoint(value: string) {
  if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/?$/i.test(value))
    throw Error("https");
  return new URL(value).origin + "/iru-agent";
}
export type Choice = { label: string; url?: string };
export function options(a: Action, os: string): Choice[] {
  const google = { label: "Google 지도", url: "https://www.google.com/maps" };
  const apple = { label: "Apple 지도", url: "https://maps.apple.com/" };
  const calendar = {
    label: "Google 캘린더",
    url: "https://calendar.google.com/calendar/",
  };
  const q = encodeURIComponent(a.target);
  switch (a.kind) {
    case "reply":
      return [];
    case "sms":
      return os === "web" ? [] : [{ label: "기본 메시지" }];
    case "event": {
      const stamp = (s: string) =>
        new Date(s).toISOString().replace(/[-:]/g, "").replace(".000", "");
      return [
        ...(os === "web" ? [] : [{ label: "기기 캘린더" }]),
        {
          ...calendar,
          url:
            calendar.url +
            `render?action=TEMPLATE&text=${q}&dates=${stamp(a.start)}/${stamp(a.end)}`,
        },
      ];
    }
    case "directions":
      return [
        { ...google, url: google.url + "/dir/?api=1&destination=" + q },
        ...(os === "android"
          ? []
          : [{ ...apple, url: apple.url + "?daddr=" + q }]),
      ];
    case "open": {
      const web = [
        { label: "네이버", url: "https://www.naver.com/" },
        { label: "Google", url: "https://www.google.com/" },
      ];
      switch (a.target.toLowerCase()) {
        case "naver":
        case "네이버":
          return [web[0]];
        case "google":
        case "구글":
          return [web[1]];
        case "web":
          return web;
        case "maps":
        case "지도":
          return os === "android" ? [google] : [google, apple];
        case "youtube":
        case "유튜브":
          return [{ label: "YouTube", url: "https://www.youtube.com/" }];
        case "calendar":
        case "캘린더":
          return [calendar];
        case "kakao":
        case "카카오톡":
          if (os !== "web")
            return [{ label: "카카오톡", url: "kakaotalk://launch" }];
      }
      return os === "ios"
        ? [
            {
              label: "App Store에서 검색",
              url: "https://apps.apple.com/kr/search?term=" + q,
            },
          ]
        : [
            {
              label: "Google Play에서 검색",
              url: "https://play.google.com/store/search?c=apps&q=" + q,
            },
          ];
    }
  }
}
export function describe(a: Action) {
  switch (a.kind) {
    case "sms":
      return `문자 초안 · ${a.target}\n${a.body}\n전송은 메시지 앱에서 직접 확인하세요.`;
    case "event":
      return `일정 추가 · ${a.target}\n${a.start.replace("T", " ")} ~ ${a.end.replace("T", " ")} (현지 시간)\n캘린더에서 저장해야 등록됩니다.`;
    case "directions":
      return `길찾기 · ${a.target}`;
    case "open":
      return `앱 찾기 · ${a.target}`;
    case "reply":
      return a.target;
  }
}
export function outcome(result: string) {
  switch (result) {
    case "saved":
      return "기기 캘린더에서 저장을 확인했습니다.";
    case "sent":
      return "메시지 앱에서 전송을 요청했습니다. 수신 여부는 알 수 없습니다.";
    case "cancelled":
    case "canceled":
      return "기기에서 취소했습니다.";
    default:
      return "앱에 전달했습니다. 저장·발송 여부는 해당 앱에서 확인하세요.";
  }
}
