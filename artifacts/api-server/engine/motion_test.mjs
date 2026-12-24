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
  span: 112,
  scale: 1.7,
  eye: 360,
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

const { design, blank } = runInNewContext(
  ["motion", "design"]
    .map((n) =>
      readFileSync(new URL(`motion/${n}.js`, import.meta.url), "utf8"),
    )
    .join("\n") + ";({design,blank})",
);
const model = {
  span: 112,
  profile: {
    skin: "#fddaba",
    hair: "#987245",
    iris: "#766ac4",
    cloth: "#605183",
    width: 1,
    eyeSize: 1,
    long: true,
    fringe: true,
    tips: [0.3, 0.4, 0.6, 0.8, 0.9, 0.8, 0.5],
    length: 389,
    sweep: -0.5,
    mouth: 15,
    tilt: 3,
    jawWidth: 0.55,
    eyeAspect: 0.92,
    scope: "full",
    legs: 1,
    waist: 0.88,
    build: 1,
    stature: 1.3,
    sheen: 0.19,
    pants: "#48487a",
    shoes: "#202030",
  },
};
const rest = JSON.stringify(design(model, blank()));
for (const k of [
  "lid",
  "wink",
  "jaw",
  "lookX",
  "lookY",
  "smile",
  "round",
  "brow",
  "wide",
  "hair",
]) {
  const pose = blank();
  pose[k] = 1;
  const drawing = JSON.stringify(design(model, pose));
  assert.notEqual(drawing, rest, k);
  assert(!drawing.includes("NaN"));
  assert.equal(JSON.stringify(design(model, blank())), rest);
}
console.log("Procedural expression and rest pose checks passed");

// Gesture motion lives on the shared mesh, not the drawing perimeter.
const camera = { yaw: 0, roll: 0, x: 0, y: 0, zoom: 1 };
const full = makeMesh({ ...model, size: [1024, 1200], eye: 167, scale: 0.79 });
const restGrid = full.project(blank(), camera, 1).slice();
const wave = full.project({ ...blank(), shoulder: 1 }, camera, 1);
assert(wave.some((v, i) => i % 4 === 0 && v - restGrid[i] > 0.05));
assert.equal(wave.at(-4), restGrid.at(-4));
// A gesture must not pull a pleated hem along with the wrist, even for a
// short body or one with broad shoulders. Exercise both projections.
const { armWeights, volumeMesh } = runInNewContext(
  ["motion", "surface", "volume"]
    .map((n) =>
      readFileSync(new URL(`motion/${n}.js`, import.meta.url), "utf8"),
    )
    .join("\n") + ";({armWeights,volumeMesh})",
);
for (const build of [0.84, 1, 1.28])
  for (const stature of [1.24, 1.94]) {
    const rig = {
      profile: { build, stature },
      size: [1024, 1200],
      span: 112,
      eye: 140,
      scale: 0.7,
    };
    const at = (x, y) => [
      512 + x * build * 0.7,
      140 + 0.7 * (164 + stature * (y - 164)),
      16,
      -16,
    ];
    const vertices = [at(134, 635), at(211, 580), at(90, 980)];
    assert.equal(armWeights(rig, ...vertices[0]).reach, 0);
    assert.equal(armWeights(rig, ...vertices[1]).reach, 1);
    const surface = volumeMesh({
      ...rig,
      volume: { vertices, faces: [], walls: [] },
    });
    const idle = surface.project(blank(), camera, 1).slice();
    const gesture = surface.project({ ...blank(), shoulder: 1 }, camera, 1);
    assert(gesture.every(Number.isFinite));
    assert(gesture[12] > idle[12] + 0.04 && gesture[13] < idle[13]);
    assert(
      Math.abs(gesture[0] - idle[0]) < 0.001 &&
        Math.abs(gesture[24] - idle[24]) < 0.001,
    );
  }
