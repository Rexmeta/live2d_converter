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
