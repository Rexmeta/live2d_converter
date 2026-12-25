const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const actions = require("../components/floating/actions.ts");
const { options, parseAction, endpoint } = actions;
function device({ unlocked = true, available = true, denied = false } = {}) {
  const calls = [];
  const imports = {
    "react-native": {
      AppState: { currentState: "active" },
      Platform: { OS: "android" },
      Linking: { openURL: async (url) => calls.push(url) },
    },
    "./actions": actions,
    "./device": { overlay: { unlocked: () => unlocked } },
    "expo-sms": {
      isAvailableAsync: async () => available,
      sendSMSAsync: async (...args) => {
        calls.push(args);
        return { result: "unknown" };
      },
    },
    "expo-calendar/legacy": {
      createEventInCalendarAsync: async (data) => {
        if (denied) throw Error("permission");
        calls.push(data);
        return { action: "canceled" };
      },
    },
  };
  const src = fs.readFileSync(
    require.resolve("../components/floating/agent.ts"),
    "utf8",
  );
  const js = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const api = {};
  new Function("exports", "require", js)(api, (key) => imports[key]);
  return { ...api, calls };
}
const sms = { kind: "sms", target: "01000000000", body: "도착했어요" };
const event = {
  kind: "event",
  target: "회의",
  start: "2027-02-03T10:00",
  end: "2027-02-03T11:00",
};
const map = { kind: "directions", target: "서울역&origin=foo" };
test("rejects invalid actions, substituted numbers, malformed dates and credentials", () => {
  for (const a of [
    sms,
    { ...event, start: "2027-02-30T01:00" },
    { ...event, end: event.start },
    { ...map, url: "tel:1" },
    { kind: "delete", target: "일정" },
    { kind: "directions", target: " " },
  ])
    assert.throws(() => parseAction(a, ""));
  assert.deepEqual(parseAction(sms, "010-0000-0000 에게 문자"), sms);
  for (const url of [
    "http://example.com",
    "https://a:b@example.com",
    "https://example.com/?key=x",
  ])
    assert.throws(() => endpoint(url));
  assert.equal(
    endpoint("https://example.com"),
    "https://example.com/iru-agent",
  );
});
test("clarifications never launch; app and web fallbacks stay on approved hosts", () => {
  assert.deepEqual(
    options({ kind: "reply", target: "어디로 갈까요?" }, "ios"),
    [],
  );
  assert.equal(options(map, "ios").length, 2);
  assert.equal(options(sms, "web").length, 0);
  assert.equal(
    new URL(
      options({ kind: "open", target: "javascript:foo" }, "android")[0].url,
    ).hostname,
    "play.google.com",
  );
});
test("screen lock, expired confirmation, missing apps and denied permission prevent execution", async () => {
  for (const [config, a, valid] of [
    [{ unlocked: false }, map, true],
    [{}, sms, false],
    [{ available: false }, sms, true],
    [{ denied: true }, event, true],
  ]) {
    const d = device(config);
    await assert.rejects(d.execute(a, 0, () => valid));
    assert.deepEqual(d.calls, []);
  }
  const d = device();
  let current = true;
  const pending = d.execute(sms, 0, () => current);
  current = false;
  await assert.rejects(pending);
  assert.equal(d.calls.length, 0);
});
test("exact target handed off; cancellation and unknown results are not completion", async () => {
  const d = device();
  assert.match(await d.execute(map, 0, () => true), /열기/);
  const params = new URL(d.calls[0]).searchParams;
  assert.equal(params.get("destination"), map.target);
  assert.equal(params.has("origin"), false);
  assert.match(await d.execute(event, 0, () => true), /취소/);
  assert.match(await d.execute(sms, 0, () => true), /확인하세요/);
  assert.deepEqual(d.calls[2], [sms.target, sms.body]);
  assert.match(actions.outcome("saved"), /저장/);
});

test("times after phone numbers stay separate without accepting partial numbers", () => {
  const draft = { ...sms, target: "01012345678" };
  for (const text of [
    "010-1234-5678 3시에 도착한다고 문자",
    "010 1234 5678 5분 늦는다고",
    "01012345678 3시에",
  ]) {
    assert.deepEqual(parseAction(draft, text), draft);
    for (const target of [
      "0101234567",
      "01012345679",
      "12345678",
      "010123456783",
    ])
      assert.throws(() => parseAction({ ...draft, target }, text));
  }
});
test("widget connection, selection, refusal, explicit confirmation and disconnect", async () => {
  const hooks = [];
  let index = 0,
    saved = "",
    launched = 0,
    listener;
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useMemo: (f) => f(),
    useState: (v) => {
      const i = index++;
      if (!(i in hooks)) hooks[i] = typeof v === "function" ? v() : v;
      return [hooks[i], (next) => (hooks[i] = next)];
    },
    useRef: (v) => (hooks[index++] ??= { current: v }),
    useEffect: (fn) => {
      if (!listener) fn();
    },
  };
  const imports = {
    react: { __esModule: true, default: react, ...react },
    "react-native": {
      StyleSheet: { create: (v) => v },
      Platform: { OS: "ios" },
      Keyboard: { dismiss() {} },
      AppState: { addEventListener: (_, fn) => (listener = fn) },
    },
    "react-native-keyboard-controller": {},
    "expo-speech": { stop: async () => {}, speak() {} },
    "@workspace/api-client-react": { useGetSettings: () => ({}) },
    "react-native-safe-area-context": {
      useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
    },
    "../ui": { ui: {} },
    "@/constants/colors": { __esModule: true, default: { light: {} } },
    "./actions": actions,
    "./device": {
      storage: () => ({
        read: () => saved,
        write: (s) => (saved = s),
        remove: () => (saved = ""),
      }),
    },
    "./agent": {
      active: () => true,
      candidates: (a) => options(a, "ios"),
      propose: async (_, text) =>
        text === "연결 테스트" ? { kind: "reply", target: "ok" } : map,
      execute: async () => {
        launched++;
        return "열기 요청";
      },
    },
  };
  const src = fs.readFileSync(
    require.resolve("../components/floating/AgentPanel.tsx"),
    "utf8",
  );
  const js = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
  const api = {};
  new Function("exports", "require", js)(api, (key) => imports[key]);
  function render() {
    index = 0;
    const controls = {};
    function walk(n) {
      if (typeof n === "string") controls[n] = true;
      if (n?.props?.title) controls[n.props.title] = n.props.onPress;
      if (n?.props?.testID) controls[n.props.testID] = n.props.onChangeText;
      n?.children?.flat().forEach(walk);
    }
    walk(api.AgentPanel({ user: "test" }));
    return controls;
  }
  await render()["동의하고 테스트 후 연결"]();
  assert.equal(saved, "builtin");
  render()["연결 변경 · 다시 테스트"]();
  render()["직접 지정"]();
  render()["agent-host"]("https://agent.example.com");
  await render()["동의하고 테스트 후 연결"]();
  assert.equal(saved, "https://agent.example.com");
  for (const mode of ["cancel", "lock", "confirm"]) {
    render()["agent-text"]("서울역 길찾기");
    await render()["요청 보내기"]();
    assert.equal(render()["확인하고 열기"], undefined);
    render()["Apple 지도"]();
    assert.equal(launched, 0);
    if (mode === "cancel") render()["거부 · 취소"]();
    else if (mode === "lock") listener("background");
    else await render()["확인하고 열기"]();
    assert.equal(render()["확인하고 열기"], undefined);
  }
  assert.equal(launched, 1);
  listener("inactive");
  listener("background");
  listener("active");
  assert.equal(render()["열기 요청"], true);
  assert.equal(render()["확인하고 열기"], undefined);
  render()["연결 해제 · 권한 철회"]();
  assert.equal(saved, "");
  assert.ok(render()["동의하고 테스트 후 연결"]);
});
