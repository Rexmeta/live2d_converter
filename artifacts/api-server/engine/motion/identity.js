// Vector parts share the same coordinate system in the SVG proof and live Canvas.
function identityDesign(rig, p, layer = "all") {
  const { cx, cy, unit, base, eyes, mouth } = rig.identity;
  const commands = [];
  function path(d, fill, stroke, width, x, y, sy = 1, traced = false) {
    commands.push({
      d,
      fill,
      stroke,
      width,
      traced,
      alpha: 1,
      mirror: 1,
      matrix: [1 / unit, 0, 0, sy / unit, (x - cx) / unit, (y - cy) / unit],
    });
  }
  function paint(part, anchor = 0, sy = 1, dx = 0, dy = 0) {
    for (const [fill, d] of part.paths) {
      path(
        d,
        fill,
        fill,
        1.3,
        part.x + dx,
        anchor + (part.y - anchor + dy) * sy,
        sy,
        true,
      );
    }
  }
  if (layer !== "features") paint(base);
  if (layer === "base") return commands;

  for (const [i, eye] of eyes.entries()) {
    const { cx: x, cy: y, rx, ry, ink } = eye;
    const lid = Math.max(p.lid, i === 0 ? p.wink : 0);
    const open = (1 - lid) * (1 + 0.1 * p.wide + 0.06 * p.brow);
    const anchor = y + ry * 0.28;
    if (open > 0.1) {
      paint(eye.rim, anchor, open);
      paint(eye.iris, anchor, open, p.lookX * rx * 0.14, p.lookY * ry * 0.085);
    } else {
      const length = rx * 0.76;
      const curve = ry * (0.53 - 1.3 * p.smile);
      path(
        `M${-length} 0Q0 ${curve} ${length} 0Q0 ${curve + ry * 0.23} ${-length} 0`,
        ink,
        ink,
        unit * 1.55,
        x,
        anchor,
      );
    }
  }
  const { cx: x, cy: y, rx, ink, tint } = mouth;
  const width = rx * (1 + p.smile * 0.35 - p.round * 0.24 + p.wide * 0.14);
  const lift = -width * (0.08 + 0.37 * p.smile);
  const h = p.jaw * Math.min(17 * unit, 1.35 * rx);
  if (h < unit * 0.65) {
    path(
      `M${-width} ${lift}Q0 ${-lift} ${width} ${lift}`,
      "none",
      ink,
      1.9 * unit,
      x,
      y,
    );
  } else {
    path(
      `M${-width} ${lift}Q0 ${-h - lift} ${width} ${lift}Q0 ${1.7 * h - lift} ${-width} ${lift}Z`,
      "#793944",
      ink,
      1.3 * unit,
      x,
      y,
    );
    path(
      `M${-0.62 * width} ${0.42 * h}Q0 ${-0.12 * h} ${0.62 * width} ${0.42 * h}Q0 ${1.1 * h} ${-0.62 * width} ${0.42 * h}`,
      tint,
      "none",
      0,
      x,
      y,
    );
  }
  return commands;
}
