import { loadModelFromDisk } from "../../../.cache/puppet/mochi.mjs";
const m = await loadModelFromDisk(process.argv[2]);
for (const e of ["idle", "eyeBlink", "breath", "physics"])
  m.setEffect(e, false);
m.update(0);
for (let k of [
  "ParamEyeLOpen",
  "ParamEyeROpen",
  "ParamMouthOpenY",
  "ParamAngleZ",
  "ParamBreath",
]) {
  const evalAt = (v) => {
    m.setParameter(k, v);
    m.update(0);
    return m.instance.drawableVertices.map((a) => [...a]);
  };
  const a = evalAt(0),
    b = evalAt(k === "ParamAngleZ" ? 20 : 1);
  if (!a.some((ar, i) => ar.some((x, j) => Math.abs(x - b[i][j]) > 0.00001)))
    throw Error(k);
  console.log(
    k,
    a
      .map((ar, i) =>
        Math.round(
          10000 * Math.max(...ar.map((x, j) => Math.abs(x - b[i][j]))),
        ),
      )
      .join(","),
  );
}
// Validate actual independent hair deformation, not just the parameter list.
const { readFileSync } = await import("node:fs");
const { join, dirname } = await import("node:path");
const path = process.argv[2];
const model = JSON.parse(readFileSync(path, "utf8"));
const physics = JSON.parse(
  readFileSync(join(dirname(path), model.FileReferences.Physics), "utf8"),
);
const targets = physics.PhysicsSettings.flatMap((s) =>
  s.Output.map((o) => o.Destination.Id),
).filter((id) => id.startsWith("ParamHair"));
const moving = new Set();
for (const key of targets) {
  m.setParameter(key, 0);
  m.update(0);
  const before = m.instance.drawableVertices.map((v) => [...v]);
  m.setParameter(key, 1);
  m.update(0);
  m.instance.drawableVertices.forEach((v, i) => {
    if (v.some((x, j) => Math.abs(x - before[i][j]) > 0.00001)) moving.add(i);
  });
  m.setParameter(key, 0);
}
console.log("hair physics", targets.length, "moving meshes", moving.size);
if (process.env.IRU_LONG_LOCKS === "1" && moving.size < 2)
  throw Error("Independent hair motion missing");
