// Standalone runtime contract. The projection must receive only the avatar
// drawing, never the DOM containing the local camera and the controls.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const nodes = {};
const element = () => ({
  style: {},
  dataset: {},
  events: {},
  setAttribute(k, v) {
    this[k] = v;
  },
  addEventListener(k, fn) {
    this.events[k] = fn;
  },
});
const $ = (id) => (nodes[id] ??= element());
let popup,
  watch,
  frames = [],
  micStops = 0,
  cameraStops = 0;
const window = element();
function open() {
  const body = {
    style: {},
    append(node) {
      node.isConnected = true;
      this.child = node;
    },
  };
  const document = {
    body,
    createElement(kind) {
      assert.equal(kind, "canvas");
      return element();
    },
  };
  popup = {
    ...element(),
    document,
    requestAnimationFrame() {},
    close() {
      this.closed = true;
      this.events.pagehide?.();
    },
    focus() {},
  };
  return popup;
}
const env = {
  $,
  window,
  top: window,
  mic: null,
  pause() {},
  rig: {},
  stage: element(),
  lens: {
    stop() {
      cameraStops++;
    },
  },
  stopAudio() {
    micStops++;
    env.mic = null;
  },
  setInterval(fn) {
    watch = fn;
  },
  clearInterval() {
    watch = null;
  },
  sceneSurface:
    () =>
    (...v) =>
      frames.push(v),
  background() {},
};
const controls = runInNewContext(
  readFileSync(new URL("motion/call.js", import.meta.url), "utf8") +
    ";callControls()",
  env,
);
window.open = () => null;
$("callOpen").onclick();
assert.match($("callInfo").textContent, /팝업/);
assert(!controls.active());
window.open = open;
$("callOpen").onclick();
const screen = popup.document.body.child;
assert(controls.active());
assert.equal(screen.style.aspectRatio, "16 / 9");
const flat = {},
  pose = { jaw: 0.8 },
  camera = { yaw: 13 };
controls.draw(flat, pose, camera);
assert.deepEqual(frames, [[flat, pose, camera]]);
$("callRatio").value = "portrait";
$("callMirror").checked = true;
env.stage.style.background = "green";
controls.configure();
assert.equal(screen.style.aspectRatio, "9 / 16");
assert.equal(screen.style.background, "green");
assert.equal(screen.style.transform, "scaleX(-1)");
popup.events.keydown({ key: "Escape", preventDefault() {} });
assert.equal(screen.style.visibility, "hidden");
assert($("mic").disabled);
assert.equal(micStops, 1);
assert.equal(cameraStops, 1);
controls.draw(flat, pose, camera);
assert.equal(frames.length, 1);
$("callShield").onclick();
assert.equal(screen.style.visibility, "visible");
assert(!$("mic").disabled);
$("callMute").onclick();
assert.equal(micStops, 2);
assert(controls.active());
popup.close();
assert(!controls.active());
assert.equal(cameraStops, 2);
assert.equal(micStops, 3);
assert.equal(watch, null);
$("callOpen").onclick();
popup.closed = true;
watch();
assert(!controls.active());
assert.equal(cameraStops, 3);
assert.equal(micStops, 4);
$("callOpen").onclick();
$("callEnd").onclick();
assert(popup.closed);
assert.equal(cameraStops, 4);
assert.equal(micStops, 5);
console.log(
  "Passed: popup denial, projection, framing, privacy, mute, close, lost window and explicit end",
);
