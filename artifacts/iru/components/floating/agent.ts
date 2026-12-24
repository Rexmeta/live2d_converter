import { AppState, Linking, Platform } from "react-native";
import { askAgent, type AgentRequest } from "@workspace/api-client-react";
import { overlay } from "./device";
import {
  endpoint,
  localTime,
  options,
  outcome,
  parseAction,
  type Action,
} from "./actions";

export function active() {
  return AppState.currentState === "active" && (overlay?.unlocked?.() ?? true);
}
export async function propose(
  provider: string,
  text: string,
  previous: { question: string; answer: string },
  signal: AbortSignal,
) {
  const input: AgentRequest = {
    text,
    previous: (previous.question + "\n" + previous.answer)
      .trim()
      .slice(0, 1200),
    localTime: localTime(),
    confirmed: true,
  };
  let data: unknown;
  if (provider === "builtin") data = await askAgent(input, { signal });
  else {
    // Never use the authenticated API client for third-party URLs.
    const response = await fetch(endpoint(provider), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal,
      body: JSON.stringify(input),
    });
    if (!response.ok) throw Error("connection");
    const json = await response.text();
    if (json.length > 4096) throw Error("size");
    data = JSON.parse(json);
  }
  return parseAction(data, previous.question + "\n" + text);
}
export function candidates(a: Action) {
  const platform =
    a.kind === "event" &&
    Platform.OS === "ios" &&
    parseInt(String(Platform.Version), 10) < 17
      ? "web"
      : Platform.OS;
  return options(a, platform);
}
export async function execute(a: Action, index: number, valid: () => boolean) {
  const choice = candidates(a)[index];
  const check = () => {
    if (!valid() || !active()) throw Error("locked");
  };
  check();
  if (!choice) throw Error("unsupported");
  if (choice.url) {
    if (Platform.OS === "web") {
      const tab = window.open("about:blank", "_blank");
      if (!tab) throw Error("blocked");
      tab.opener = null;
      tab.location.replace(choice.url);
    } else await Linking.openURL(choice.url);
    return `${choice.label} 열기를 요청했습니다. 앱 또는 웹에서 확인하세요. 작업 완료 여부는 알 수 없습니다.`;
  }
  if (a.kind === "event") {
    const calendar = await import("expo-calendar/legacy");
    check();
    const result = await calendar.createEventInCalendarAsync({
      title: a.target,
      startDate: new Date(a.start),
      endDate: new Date(a.end),
    });
    return outcome(result.action);
  }
  if (a.kind === "sms") {
    const sms = await import("expo-sms");
    if (!(await sms.isAvailableAsync())) throw Error("missing");
    check();
    return outcome((await sms.sendSMSAsync(a.target, a.body)).result);
  }
  throw Error("unsupported");
}
