import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const script = readFileSync(
  new URL("motion/movie-mix.js", import.meta.url),
  "utf8",
);
const env = {
  window: {},
  HTMLCanvasElement: { prototype: { captureStream() {} } },
};
const { filmBox, movieFormat, movieMix } = runInNewContext(
  script + ";({filmBox,movieFormat,movieMix})",
  env,
);
assert.equal(movieFormat(), "");
env.MediaRecorder = env.window.MediaRecorder = {
  isTypeSupported: (m) => m === "video/mp4",
};
assert.equal(movieFormat(), "video/mp4");
for (const [w, h] of [
  [720, 1280],
  [1280, 720],
])
  for (const size of [15, 50, 100])
    for (const pos of [0, 0.5, 1]) {
      const [x, y, width, height] = filmBox(w, h, size, pos, 1, 1024 / 1200);
      assert(x >= 0 && y >= 0 && x + width <= w && y + height === h);
      assert(Math.abs(width / height - 1024 / 1200) < 1e-6);
      if (pos === 1) assert.equal(x + width, w);
    }
const node = () => ({
  edges: [],
  connect(t) {
    this.edges.push(t);
  },
  disconnect() {
    this.edges = [];
  },
});
const gains = [],
  starts = [],
  input = node(),
  bg = node(),
  meter = node(),
  comp = node(),
  track = {
    stop() {
      this.stopped = true;
    },
  },
  audio = { getTracks: () => [track], getAudioTracks: () => [track] };
const ctx = {
  destination: node(),
  currentTime: 0,
  createGain() {
    const g = { ...node(), gain: {} };
    gains.push(g);
    return g;
  },
  createDynamicsCompressor: () => comp,
  createAnalyser: () => meter,
  createMediaStreamSource: () => input,
  createMediaStreamDestination: () => ({ ...node(), stream: audio }),
  createBufferSource: () => ({
    ...node(),
    playbackRate: {},
    start(_, offset) {
      starts.push(offset);
    },
    stop() {},
  }),
};
const mix = movieMix(ctx, { node: bg }, null, 1, audio);
mix.levels(30, 65);
assert.deepEqual(
  gains.map((g) => g.gain.value),
  [0.3, 0.65],
);
assert.deepEqual(input.edges, [gains[1], meter]);
assert.deepEqual(bg.edges, [gains[0]]);
assert(gains.every((g) => g.edges.length === 1 && g.edges[0] === comp));
assert.equal(comp.edges.length, 1);
mix.pause();
assert(!track.enabled);
mix.play();
assert(track.enabled);
mix.close();
assert(track.stopped);
assert(!input.edges.length && !bg.edges.length);
const narration = movieMix(ctx, null, { duration: 3 }, 1.25, null, false);
narration.play();
ctx.currentTime = 1;
narration.pause();
ctx.currentTime = 9;
narration.play();
assert.deepEqual(starts, [0, 1.25]);
assert(!gains.at(-1).edges.includes(ctx.destination));
narration.close();
console.log(
  "Movie framing, codec negotiation, input isolation, gain, pause offsets and cleanup passed",
);
