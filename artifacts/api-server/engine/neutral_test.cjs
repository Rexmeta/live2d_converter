// Render the facial features and the overlying hair separately, then measure
// actual pixel intersections. Run on every test input, including extreme poses.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const { Resvg } = require("@resvg/resvg-js");
const rig = JSON.parse(fs.readFileSync(0, "utf8"));
const render = vm.runInNewContext(
  ["motion", "design", "anime", "neutral"]
    .map((name) =>
      fs.readFileSync(__dirname + "/motion/" + name + ".js", "utf8"),
    )
    .join("\n") + ";({blank,neutralDesign})",
);
function raster(paths) {
  const svg = paths
    .map(
      (o) =>
        `<path transform="scale(${o.mirror} 1)" d="${o.d}" stroke="${o.stroke === "none" ? "none" : "black"}" stroke-width="${o.width}" fill="${o.fill === "none" ? "none" : "black"}"/>`,
    )
    .join("");
  return new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-160 -120 320 280" width="320" height="280">${svg}</svg>`,
  ).render().pixels;
}
const looks = new Set();
for (const style of [
  "atelier",
  "anime",
  "cel",
  "romance",
  "caricature",
  "cat",
]) {
  rig.neutral.artStyle = style;
  for (const sign of [-1, 0, 1]) {
    rig.neutral.adjustments = {
      eyes: 1,
      iris: 1,
      lips: sign,
      bangs: 1,
      length: sign,
    };
    const design = (pose) =>
      render.neutralDesign(rig, { ...render.blank(), ...pose });
    const paths = design({
      hair: sign,
      jaw: 1,
      turn: sign,
      wide: 1,
      lookX: sign,
      smile: 1,
    });
    assert(!/NaN|undefined|Infinity/.test(JSON.stringify(paths)));
    if (!sign) looks.add(JSON.stringify(paths));
    const groups = new Set(paths.map((o) => o.group));
    for (const group of [
      "eyeLeft",
      "eyeRight",
      "nose",
      "mouth",
      "face",
      "sideLocks",
      "fringe",
      "sleeves",
      "torso",
    ])
      assert(groups.has(group), group);
    assert.equal(groups.has("ears"), style === "cat");
    assert.equal(groups.has("legs"), rig.profile.scope === "full");
    const fringe = raster(
      paths.filter(
        (o) =>
          ["ornaments", "fringe", "sideLocks"].includes(o.group) && !o.clip,
      ),
    );
    const face = raster(
      paths.filter(
        (o) => ["mouth", "eyeLeft", "eyeRight"].includes(o.group) && !o.clip,
      ),
    );
    let overlap = 0;
    for (let i = 3; i < face.length; i += 4)
      if (face[i] > 120 && fringe[i] > 120) overlap++;
    assert.equal(overlap, 0, "hair intersects eyelid or lips");
    const closed = design({ lid: 1 }).filter((o) => o.group.startsWith("eye"));
    assert(
      closed.every((o) => !o.clip),
      "iris still visible when eyes closed",
    );
    assert(
      paths.filter((o) => o.group.startsWith("eye") && o.clip).length >= 8,
    );
  }
}
assert.equal(looks.size, 6);
