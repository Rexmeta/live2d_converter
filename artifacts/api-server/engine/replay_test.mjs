// Compare live and extracted source on the same poses, including both LODs.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const dir = process.argv[2];
const rig = JSON.parse(fs.readFileSync(dir + "/rig.json", "utf8"));
const files = [
  "motion",
  "design",
  "surface",
  "volume",
  ...(rig.head ? ["head"] : []),
];
function engine(base) {
  const code = files
    .map((f) => fs.readFileSync(base + "/" + f + ".js", "utf8"))
    .join("\n");
  return vm.runInNewContext(
    code +
      ';({blank,Director,design,makeMesh,volumeMesh,headMesh:typeof headMesh==="function"?headMesh:null})',
  );
}
const live = engine(new URL("./motion", import.meta.url).pathname),
  saved = engine(dir);
const poses = [live.blank()];
for (const state of ["idle", "listening", "thinking", "speaking"]) {
  const d = new live.Director();
  d.state = state;
  d.auto = false;
  let p;
  for (let i = 0; i < 30; i++)
    p = d.step(1 / 30, {
      rms: state === "speaking" ? 0.18 : 0,
      pitch: 170,
      brightness: 0.4,
    });
  poses.push(p);
}
assert(poses.at(-1).jaw > 0.4);
for (const k of ["lid", "lookX", "lookY", "jaw", "turn", "shoulder"])
  poses.push({ ...live.blank(), [k]: 1 });
for (const compact of rig.head ? [false, true] : [false]) {
  const build = (e) =>
    rig.head
      ? e.headMesh(rig, compact)
      : rig.volume
        ? e.volumeMesh(rig)
        : e.makeMesh(rig);
  const m = build(live),
    s = build(saved);
  const project = (mesh, p, yaw = 0, light = -0.53) =>
    mesh.project(p, { yaw, roll: 0, zoom: 1, x: 0, y: 0, light }, 0.82).slice();
  const rest = project(m, poses[0]);
  assert(
    m.indices.every((i) => i < rest.length / (rig.head || rig.volume ? 6 : 4)),
  );
  for (const p of poses) {
    const frame = project(m, p),
      projected = project(s, p);
    assert(frame.every(Number.isFinite));
    assert(frame.every((v, i) => v === projected[i]));
    if (!rig.head) {
      const a = JSON.stringify(live.design(rig, p));
      assert(!a.includes("NaN"));
      assert.equal(a, JSON.stringify(saved.design(rig, p)));
    }
  }
  if (rig.head) {
    for (const yaw of [-45, 45])
      assert(
        project(m, poses[0], yaw).some(
          (v, i) => i % 6 === 4 && Math.abs(rest[i] - v) > 0.08,
        ),
      );
    for (const key of ["jaw", "lid", "lookX", "lookY", "turn"])
      assert(
        project(m, { ...poses[0], [key]: 1 }).some(
          (v, i) => i % 6 === 4 && Math.abs(v - rest[i]) > 0.001,
        ),
        key,
      );
    assert(
      project(m, poses[0], 0, 1).some(
        (v, i) => i % 6 === 2 && Math.abs(v - rest[i]) > 0.1,
      ),
    );
  }
  if (rig.profile.scope === "full") {
    const wave = project(m, poses.at(-1)),
      stride = rig.volume ? 6 : 4;
    let hem = 0,
      wrist = 0;
    for (let i = 0; i < rest.length; i += stride) {
      const x =
        (((rig.volume ? (rest[i + 2] * 2) % 1 : rest[i + 2]) - 0.5) * 1024) /
        rig.scale /
        rig.profile.build;
      const y =
        ((rest[i + 3] * 1200 - rig.eye) / rig.scale - 164) /
          rig.profile.stature +
        164;
      if (y > 540 && y < 644 && x > 85 && x < 135) {
        assert(Math.abs(wave[i] - rest[i]) < 0.002);
        hem++;
      }
      if (y > 540 && y < 590 && x > 192 && x < 222) {
        assert(wave[i] > rest[i] + 0.025);
        wrist++;
      }
    }
    assert(hem && wrist);
  }
}
