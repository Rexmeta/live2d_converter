const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");
const path = require("node:path");
function load(file, imports) {
  const src = fs.readFileSync(
    path.join(__dirname, "../components/floating/", file),
    "utf8",
  );
  const output = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
  const exports = {};
  new Function("exports", "require", output)(exports, (key) => imports[key]);
  return exports;
}
const state = load("state.ts", {});
test("drag stays bounded and docks on release; orientation-independent coordinates survive restart", () => {
  const p = { ...state.initial, dock: true, size: 168 };
  const drag = state.move(p, -70, 200, 100, 100, false);
  assert.equal(drag.y, 1);
  assert.ok(drag.x > 0 && drag.x < 0.5);
  const released = state.move(p, -70, 200, 100, 100, true);
  assert.equal(released.x, 0);
  assert.deepEqual(state.restore(JSON.stringify(released)), released);
  assert.equal(state.move(released, 999, -999, 0, 0, true).x, 1);
});
test("mini frame sends the rendered canvas once, not the input photograph", () => {
  const template = fs.readFileSync(
    path.join(__dirname, "../../api-server/engine/motion/player.html"),
    "utf8",
  );
  const html = state.miniPage(template, true);
  const script = html.match(/<script>([\s\S]+?)<\/script>/)[1];
  let drew = false;
  const sent = [];
  const window = {
    requestAnimationFrame: (fn) => fn(1),
    ReactNativeWebView: { postMessage: (v) => sent.push(v) },
  };
  const canvas = { width: 24 };
  vm.runInNewContext(script, {
    window,
    setTimeout: (fn) => fn(),
    document: {
      addEventListener() {},
      getElementById: () => ({ hidden: true }),
      querySelector: () => canvas,
      createElement: () => ({
        getContext: () => ({
          drawImage(src) {
            assert.ok(drew);
            assert.equal(src, canvas);
          },
        }),
        toDataURL: () => "png",
      }),
    },
  });
  window.requestAnimationFrame(() => {
    drew = true;
  });
  window.requestAnimationFrame(() => {});
  assert.deepEqual(sent, ["png"]);
});
function harness(ios = false) {
  const files = new Map();
  const calls = [];
  let event,
    cleanup,
    granted = false,
    notice = "denied";
  const native = {
    allowed: () => granted,
    settings: () => calls.push("settings"),
    start: (owner, scene) => {
      native.account = owner;
      native.scene = scene;
      calls.push("start");
    },
    owner: () => native.account ?? null,
    running: () => false,
    stop: () => calls.push("stop"),
    publish: (id) => calls.push(id),
    clear: () => calls.push("clear"),
  };
  const rn = {
    Platform: { OS: ios ? "ios" : "android", Version: 34 },
    AppState: {
      currentState: "active",
      addEventListener: (_, fn) => {
        event = fn;
        return { remove() {} };
      },
    },
    PermissionsAndroid: { PERMISSIONS: {}, request: async () => notice },
  };
  class File {
    constructor(_, key) {
      this.key = key;
    }
    get exists() {
      return files.has(this.key);
    }
    write(s) {
      files.set(this.key, s);
    }
    textSync() {
      return files.get(this.key);
    }
    delete() {
      files.delete(this.key);
    }
  }
  const device = load("device.ts", {
    "expo-file-system": { File, Paths: {} },
    expo: { requireOptionalNativeModule: () => native },
    "react-native": rn,
    "./state": state,
  });
  let hooks = [],
    idx = 0,
    count = 0;
  const react = {
    createContext: () => ({ Provider: "provider" }),
    useMemo: (fn) => fn(),
    useRef: (v) => (hooks[idx++] ??= { current: v }),
    useState: (v) => {
      const i = idx++;
      hooks[i] ??= v;
      return [hooks[i], (n) => (hooks[i] = n)];
    },
    useEffect: (fn) => {
      if (!cleanup) cleanup = fn();
    },
    createElement: (type, props, ...children) => ({ type, props, children }),
  };
  const { Floating } = load("Floating.tsx", {
    react: { ...react, default: react },
    "react-native": rn,
    "./device": device,
    "./state": state,
    "@/constants/colors": { __esModule: true, default: { light: {} } },
    "./Mini": { Mini: "mini" },
    "../ui": { ui: {} },
    "@workspace/api-client-react": {
      createDeviceKey: async () => ({ key: "device-key" }),
    },
    "expo-crypto": { randomUUID: () => String(++count) },
  });
  function render(user = "a", ready = true) {
    idx = 0;
    const tree = Floating({ user, ready });
    const buttons = {};
    function visit(n) {
      if (n?.props?.title) buttons[n.props.title] = n.props.onPress;
      n?.children?.flat().forEach(visit);
    }
    visit(tree);
    return { ...tree.props.value, mini: tree.children[1], buttons };
  }
  return {
    render,
    calls,
    native,
    close() {
      cleanup();
      cleanup = null;
      hooks = [];
    },
    restart(user, ready) {
      cleanup();
      cleanup = null;
      hooks = [];
      render(user, ready);
      return render(user, ready);
    },
    grant(g, n) {
      granted = g;
      notice = n;
      event("active");
    },
    event: (s) => event(s),
  };
}
test("denial, notification refusal, grant, revocation and exit", async () => {
  const h = harness();
  h.render().select("html", "Iru");
  const start = () => h.render().buttons["다른 앱 위에 표시 시작"]();
  await start();
  assert.equal(h.calls.at(-1), "settings");
  h.grant(true, "denied");
  await start();
  assert.ok(!h.calls.includes("start"));
  h.grant(true, "granted");
  await start();
  assert.equal(h.calls.at(-1), "start");
  assert.equal(h.render().layout.mode, "hidden");
  h.grant(false);
  assert.equal(h.calls.at(-1), "stop");
  h.render().buttons["모든 표시 종료"]();
  assert.ok(!h.restart("a").mini);
});
test("account switch, foreground return, replacement, stale frames, deletion and restoration", () => {
  const h = harness(true);
  h.render().select("html", "Iru");
  const a = h.render();
  a.mini.props.onPreview("data:image/png;base64,AAAA");
  assert.equal(h.calls.at(-1), "1");
  a.change({ ...a.layout, x: 0.4 });
  h.event("background");
  assert.ok(!h.render().mini);
  h.event("active");
  assert.ok(h.render().mini);
  assert.equal(h.restart("b").avatar, null);
  assert.equal(h.calls.at(-1), "clear");
  const restored = h.restart("a");
  assert.equal(restored.layout.x, 0.4);
  assert.ok(restored.avatar.preview);
  restored.buttons["모든 표시 종료"]();
  h.render().select("new", "new");
  a.mini.props.onPreview("data:image/png;base64,AAAA");
  assert.equal(h.calls.at(-1), "clear");
  h.render().buttons["저장한 아바타 삭제"]();
  h.render().buttons["이 기기에서 삭제 확인"]();
  assert.equal(h.restart("a").avatar, null);
});
test("the Android avatar outlives the app and is removed for another account", async () => {
  const h = harness();
  h.render().select("html", "Iru");
  h.grant(true, "granted");
  await h.render().buttons["다른 앱 위에 표시 시작"]();
  assert.equal(h.native.scene.key, "device-key");
  const before = h.calls.length;
  h.close();
  assert.equal(h.calls.length, before);
  h.render("a", false);
  assert.equal(h.calls.length, before);
  h.restart(null, true);
  assert.ok(h.calls.slice(before).includes("clear"));
});
test("widget signing uses only the host identity and preserves existing groups", () => {
  const plugin = require("../plugins/withIruWidget");
  const config = plugin({
    ios: {
      bundleIdentifier: "example.test.host",
      entitlements: {
        "com.apple.security.application-groups": ["group.other"],
      },
    },
  });
  const [ext] = config.extra.eas.build.experimental.ios.appExtensions;
  assert.equal(ext.bundleIdentifier, "example.test.host.IruWidget");
  assert.deepEqual(
    config.ios.entitlements["com.apple.security.application-groups"],
    ["group.other", "group.example.test.host"],
  );
});
