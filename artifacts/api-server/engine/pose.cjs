const { Resvg } = require("@resvg/resvg-js");
const fs = require("node:fs");
const rig = JSON.parse(fs.readFileSync(0, "utf8"));
const data = fs.readFileSync(
  __dirname + (rig.identity ? "/motion/identity.js" : "/motion/design.js"),
  "utf8",
);
const design = require("node:vm").runInNewContext(
  rig.neutral
    ? data +
        "\n" +
        fs.readFileSync(__dirname + "/motion/anime.js", "utf8") +
        "\n" +
        fs.readFileSync(__dirname + "/motion/neutral.js", "utf8") +
        ";neutralDesign"
    : data + (rig.identity ? ";identityDesign" : ";design"),
);
const neutral = Object.fromEntries(
  "jaw lid turn pitch smile round wink wide brow lookX lookY shoulder hair"
    .split(" ")
    .map((k) => [k, 0]),
);
function render(back) {
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${rig.size[0]}" height="${rig.size[1]}"><g transform="translate(${rig.size[0] / 2} ${rig.eye}) scale(${rig.scale})" stroke-linejoin="round" stroke-linecap="round">`;
  for (const [i, o] of design(
    rig,
    neutral,
    rig.identity ? "all" : back,
  ).entries()) {
    let fill = o.fill;
    if (typeof fill === "object") {
      svg += `<defs><linearGradient id="g${i}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${fill.from}" y2="${fill.to}">${fill.colors.map((c, j) => `<stop offset="${j / (fill.colors.length - 1)}" stop-color="${c}"/>`).join("")}</linearGradient></defs>`;
      fill = `url(#g${i})`;
    }
    if (o.clip)
      svg += `<defs><clipPath id="c${i}"><path d="${o.clip}"/></clipPath></defs>`;
    const transform = o.matrix
      ? `matrix(${o.matrix.join(" ")})`
      : `scale(${o.mirror} 1)${o.body ? ` translate(0 164) scale(${rig.profile.build} ${rig.profile.stature}) translate(0 -164)` : ""}`;
    svg += `<path transform="${transform}" d="${o.d}" opacity="${o.alpha}" fill="${fill}" stroke="${o.stroke}" stroke-width="${o.width}" ${o.clip ? `clip-path="url(#c${i})"` : ""}/>`;
  }
  return new Resvg(svg + "</g></svg>").render().asPng().toString("base64");
}
Object.assign(neutral, rig.sample);
if (rig.head) {
  const { headMesh, softwareSurface } = require("node:vm").runInNewContext(
    ["head", "surface"]
      .map((n) => fs.readFileSync(__dirname + "/motion/" + n + ".js", "utf8"))
      .join("\n") + ";({headMesh,softwareSurface})",
  );
  const mesh = headMesh(rig, true),
    width = 420,
    height = 488;
  const ctx = {
    createImageData: () => ({
      width,
      height,
      data: Buffer.alloc(width * height * 4),
    }),
    putImageData: (frame) => process.stdout.write(frame.data),
  };
  const cam = { yaw: 0, zoom: 1, roll: 0, x: 0, y: 0, ...rig.camera };
  softwareSurface(
    { width, height, getContext: () => ctx },
    mesh.indices,
    true,
    true,
  )(
    null,
    mesh.project(
      { ...neutral, tilt: 0, lean: 0, ...rig.sample },
      cam,
      width / height,
    ),
  );
} else
  console.log(JSON.stringify([render(false), rig.solid ? render(true) : null]));
