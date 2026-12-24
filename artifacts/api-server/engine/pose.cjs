const { Resvg } = require("@resvg/resvg-js");
const fs = require("node:fs");
const rig = JSON.parse(fs.readFileSync(0, "utf8"));
const data = fs.readFileSync(__dirname + "/motion/design.js", "utf8");
const design = require("node:vm").runInNewContext(data + ";design");
const neutral = Object.fromEntries(
  "jaw lid turn pitch smile round wink wide brow lookX lookY shoulder hair"
    .split(" ")
    .map((k) => [k, 0]),
);
function render(back) {
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${rig.size[0]}" height="${rig.size[1]}"><g transform="translate(${rig.size[0] / 2} ${rig.eye}) scale(${rig.scale})" stroke-linejoin="round" stroke-linecap="round">`;
  for (const [i, o] of design(rig, neutral, back).entries()) {
    let fill = o.fill;
    if (typeof fill === "object") {
      svg += `<defs><linearGradient id="g${i}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${fill.from}" y2="${fill.to}">${fill.colors.map((c, j) => `<stop offset="${j / (fill.colors.length - 1)}" stop-color="${c}"/>`).join("")}</linearGradient></defs>`;
      fill = `url(#g${i})`;
    }
    if (o.clip)
      svg += `<defs><clipPath id="c${i}"><path d="${o.clip}"/></clipPath></defs>`;
    svg += `<path transform="scale(${o.mirror} 1)${o.body ? ` translate(0 164) scale(${rig.profile.build} ${rig.profile.stature}) translate(0 -164)` : ""}" d="${o.d}" opacity="${o.alpha}" fill="${fill}" stroke="${o.stroke}" stroke-width="${o.width}" ${o.clip ? `clip-path="url(#c${i})"` : ""}/>`;
  }
  return new Resvg(svg + "</g></svg>").render().asPng().toString("base64");
}
console.log(JSON.stringify([render(false), rig.solid ? render(true) : null]));
