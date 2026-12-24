import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const { features, Director, curves, channels } = runInNewContext(
  readFileSync(new URL("motion/motion.js", import.meta.url), "utf8") +
    ";({features,Director,curves,channels})",
);
function tone(hz, amplitude = 0.22) {
  const samples = Float32Array.from(
    { length: 2048 },
    (_, i) => amplitude * Math.sin((Math.PI * 2 * hz * i) / 48000),
  );
  const spectrum = new Uint8Array(1024);
  spectrum[Math.round((hz * 2048) / 48000)] = 212;
  return features(samples, spectrum, 48000);
}
const d = new Director();
d.auto = false;
const base = tone(162),
  high = tone(270),
  quiet = tone(100, 0);
assert(Math.abs(base.pitch - 162) < 3 && Math.abs(high.pitch - 270) < 5);
let p = d.step(0.03, quiet);
assert.equal(p.jaw, 0);
for (let n = 0; n < 5; n++) p = d.step(0.03, base);
assert(
  p.jaw > 0.8 &&
    p.brow > 0.2 &&
    p.shoulder > 0.2 &&
    p.lean > 0.04 &&
    Math.abs(p.pitch) > 0.1,
);
for (let n = 0; n < 5; n++) p = d.step(0.03, high);
assert(d.intonation > 0.25);
for (let n = 0; n < 40; n++) p = d.step(0.03, quiet);
assert(p.jaw < 0.001);
for (const [gesture, keys] of Object.entries(curves)) {
  const actor = new Director();
  actor.auto = false;
  actor.trigger(gesture);
  let max = 0;
  for (let i = 0; i < 160; i++) {
    const pose = actor.step(1 / 60);
    assert(
      Object.values(pose).every((v) => Number.isFinite(v) && Math.abs(v) <= 1),
    );
    max = Math.max(max, ...Object.values(pose).map(Math.abs));
  }
  assert(max > 0.45, gesture);
}
const solo = new Director();
solo.auto = solo.gestures = false;
for (let n = 0; n < 10; n++) p = solo.step(0.03, base);
assert(p.jaw > 0.5 && p.shoulder === 0 && p.brow === 0);
solo.manual.tilt = -1;
solo.gaze = [1, -1];
for (let i = 0; i < 60; i++) p = solo.step(0.02);
assert(p.lookX > 0.8 && p.lookY < -0.8 && p.tilt < -0.7);
console.log(
  "voice pitch",
  base.pitch,
  high.pitch,
  "gestures",
  Object.keys(curves).length,
  "channels",
  channels.length,
);
const { matchPatch, makeMesh } = runInNewContext(
  ["motion", "surface", "camera"]
    .map((k) =>
      readFileSync(new URL("motion/" + k + ".js", import.meta.url), "utf8"),
    )
    .join("\n") + ";({matchPatch,makeMesh})",
);
const patch = (x, y) =>
  Uint8Array.from({ length: 96 * 72 * 4 }, (_, i) => {
    const a = ((i >> 2) % 96) - x,
      b = Math.floor(i / 384) - y;
    return (a * 137 + b * a * 23 + b * 39) % 256;
  });
const target = matchPatch(patch(0, 0));
const moved = matchPatch(patch(10, 4), target.patch);
assert(
  Math.abs(moved.coords[0] * 96 - 58) < 1 &&
    Math.abs(moved.coords[1] * 72 - 40) < 1,
);
assert(!matchPatch(new Uint8Array(96 * 72 * 4)));
const grid = makeMesh({
  size: [1024, 1200],
  anchors: [345, 450, 650, 450, 510, 673, 512, 799],
});
for (const yaw of [-32, 0, 32]) {
  const xy = grid.project(p, { x: 0, y: 0, zoom: 1.4, yaw, roll: 16 }, 0.73);
  assert(xy.every(Number.isFinite));
  for (let i = 0; i < grid.indices.length; i += 3) {
    const [a, b, c] = Array.from(grid.indices.slice(i, i + 3), (k) => k * 4);
    assert(
      (xy[b] - xy[a]) * (xy[c + 1] - xy[a + 1]) -
        (xy[c] - xy[a]) * (xy[b + 1] - xy[a + 1]) >
        0,
      "mesh flipped",
    );
  }
}
function articulation(hz) {
  const spectrum = new Uint8Array(1024);
  spectrum[Math.round((hz * 2048) / 48000)] = 245;
  return features(
    Float32Array.from({ length: 2048 }, (_, i) => Math.sin(i * 0.1) * 0.13),
    spectrum,
    48000,
  ).articulation;
}
assert(
  articulation(650).open > articulation(290).open &&
    articulation(2400).round < articulation(290).round &&
    articulation(4800).open < 0.4,
);
console.log("Tracking, camera mesh orientation and lip articulation passed");

// A series of control changes must not alter the source or accumulate drift.
const { expressionField, blank } = runInNewContext(
  ["motion", "renderer"]
    .map((n) =>
      readFileSync(new URL(`motion/${n}.js`, import.meta.url), "utf8"),
    )
    .join("\n") + ";({expressionField,blank})",
  {
    ImageData: class {
      constructor(data) {
        this.data = data;
      }
    },
  },
);
const source = {
  data: Uint8ClampedArray.from({ length: 160 * 160 * 4 }, (_, i) =>
    i % 4 === 3 ? 255 : i % 233,
  ),
};
const reference = source.data.slice();
const field = expressionField(
  { size: [160, 160], anchors: [45, 60, 115, 60, 80, 102, 80, 126, 17, 11] },
  source,
);
for (const channel of [
  "lid",
  "wink",
  "jaw",
  "lookX",
  "lookY",
  "smile",
  "round",
  "brow",
  "wide",
]) {
  const pose = blank();
  pose[channel] = 1;
  assert.notDeepEqual(field.apply(pose).data, reference, channel);
  assert.deepEqual(field.apply(blank()).data, reference, channel);
}
assert.deepEqual(source.data, reference);
console.log(
  "Nine continuous expression controls and exact neutral reset passed",
);
