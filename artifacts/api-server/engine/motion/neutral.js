// The same drawing program drives the offline SVG proof and the live canvas.
// All distances are in upright eye-space. No source image paths are painted.
function neutralDesign(rig, p) {
  const { face: f, hair: h, outfit: o, skeleton: b } = rig.neutral;
  const adj = rig.neutral.adjustments || {};
  const eyes = f.eyes.map((e) => ({
    ...e,
    h: e.h * (1 + 0.18 * (adj.eyes || 0)),
    radius: e.radius * (1 + 0.22 * (adj.iris || 0)),
  }));
  const length = (i) => Math.max(22, h.lengths[i] + (adj.length || 0) * 85);
  const output = [];
  const blend = (a, b, t) =>
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(
          parseInt(a.slice(i, i + 2), 16) * (1 - t) +
            parseInt(b.slice(i, i + 2), 16) * t,
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  const shadow = (a, t) => blend(a, "#231b37", t),
    light = (a, t) => blend(a, "#fff6db", t);
  const gradient = (from, to, ...colors) => ({ from, to, colors });
  let mirror = 1,
    group = "backHair";
  const sides = (fn) => {
    for (mirror of [-1, 1]) fn(mirror);
    mirror = 1;
  };
  const path = (d, fill, stroke = "none", width = 1, alpha = 1, clip = "") =>
    output.push({ d, fill, stroke, width, alpha, mirror, clip, group });
  const line = (d, c, w = 1, a = 1, clip = "") =>
    path(d, "none", c, w, a, clip);
  const oval = (x, y, w, h) =>
    `M${x - w} ${y}a${w} ${h} 0 1 0 ${2 * w} 0a${w} ${h} 0 1 0 ${-2 * w} 0Z`;
  function curve(points) {
    let d = "M" + points[0].join(" ");
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i],
        [u, v] = points[i + 1];
      d += `Q${x} ${y} ${(x + u) / 2} ${(y + v) / 2}`;
    }
    return d + "L" + points.at(-1).join(" ");
  }
  const hair = h.color,
    ink = shadow(hair, 0.63),
    skin = f.skin,
    neck = b.neck,
    chin = f.chin,
    edge = blend(skin, "#883953", 0.47),
    blush = blend(skin, "#fd6f75", 0.61),
    silk = gradient(
      -165,
      182,
      shadow(hair, 0.25),
      light(hair, 0.31),
      hair,
      shadow(hair, 0.25),
      light(hair, 0.14),
      hair,
    ),
    sway = (p.hair || 0) * 14,
    w = f.width;
  // Reach and garment construction share the same shoulder and elbow anchors.
  sides((s) => {
    const i = +(s > 0),
      len = length(i),
      span = h.widths[i],
      tied = h.tied[i],
      drift = sway * s;
    const end = len + drift * 0.26,
      outer = tied ? Math.max(w + 25, span - 43) : span;
    path(
      `M-2 -136Q${w + 32} -151 ${outer} 0 Q${outer - 12} ${end * 0.65} ${outer + drift} ${end} Q${w * 0.46} ${end - 20} -2 ${end - 5}Z`,
      shadow(hair, 0.39),
    );
    if (tied && len > 47) {
      const x = Math.max(span, w + 57),
        tip = x - 19 + drift;
      const tail = `M${w - 17} -114C${x + 11} -132 ${x - 33} 40 ${x + drift} ${end * 0.55}Q${x + 26 + drift} ${end * 0.85} ${tip - 17} ${end}Q${tip + 3} ${end - 32} ${tip - 32} ${end - 60}C${x - 75} ${end * 0.52} ${x - 9} -36 ${w - 17} -83Z`;
      path(tail, silk, ink, 1.4);
      line(
        `M${w + 13} -100C${x - 0.5} -24 ${x - 50 + drift} ${end * 0.58} ${tip + 11} ${end - 66}Q${tip + 25} ${end - 29} ${tip - 7} ${end + 6}`,
        shadow(hair, 0.35),
        1.2,
      );
      line(
        `M${x - 35} ${end * 0.52}q14 23 57 4`,
        light(hair, 0.56),
        7,
        0.58,
        tail,
      );
    }
  });
  if (rig.profile.scope === "full") {
    group = "legs";
    output.push(...design(rig, p, false, "legs").map((v) => ({ ...v, group })));
  }
  group = "neck";
  path(
    `M-32 ${chin - 35}L-36 ${neck}L-72 ${neck + 30}Q0 ${neck + 99} 72 ${neck + 30}L36 ${neck}L32 ${chin - 35}Z`,
    gradient(chin - 12, neck + 28, edge, skin, skin),
    edge,
    1,
  );
  const cloth = o.cloth,
    rim = shadow(cloth, 0.37),
    panel = o.shoulder * (1 + 0.12 * (adj.shoulder || 0)),
    hem = rig.profile.scope === "full" ? 557 : chin + 398;
  group = "sleeves";
  sides((s) => {
    const x = panel - 6,
      y = b.shoulder,
      ex = panel + 15 + p.shoulder * (s > 0 ? 28 : -3),
      ey = b.elbow,
      wrist = ex + 17 + p.shoulder * (s > 0 ? 42 : 0),
      wy = b.wrist - Math.max(p.shoulder, 0) * (s > 0 ? 43 : 0);
    if (rig.profile.scope === "full") {
      for (let j = 0; j < 4; j++)
        path(
          oval(wrist - 12 + 8 * j, wy + 44 - Math.abs(j - 1) * 3, 5, 21),
          skin,
          edge,
          0.9,
        );
      path(
        `M${wrist - 17} ${wy - 14} q-6 17 -16 40q-2 14 7 9l8 -10q5 23 33 15l2 -54Z`,
        skin,
        edge,
        1,
      );
    }
    path(
      `M${x - 26} ${y - 28} Q${x + 28} ${y - 28} ${x + 31} ${y + 19} L${ex + 29} ${ey} Q${wrist + 30} ${wy - 80} ${wrist + 21} ${wy} Q${wrist} ${wy + 6} ${wrist - 22} ${wy} L${ex - 25} ${ey}L${x - 28} ${y + 38}Z`,
      gradient(
        y,
        wy,
        o.sleeve,
        light(o.sleeve, 0.39),
        shadow(o.sleeve, 0.15),
        o.sleeve,
      ),
      rim,
      1.3,
    );
    path(
      `M${ex + 9} ${ey - 22}l-27 37 37 -13 -40 31 26 -29Z`,
      rim,
      "none",
      0,
      0.48,
    );
    line(`M${wrist - 21} ${wy - 17}q27 8 44 0`, rim, 1.4);
  });
  group = "torso";
  const top = neck - 10;
  const body = `M-33 ${top} L${-panel + 9} ${neck + 18}Q${-panel - 16} ${neck + 40} ${-panel} ${chin + 155}L${-panel + 12} ${chin + 257}L${-panel - 3} ${hem}Q0 ${hem + 14} ${panel + 3} ${hem} L${panel - 12} ${chin + 257} L${panel} ${chin + 155}Q${panel + 16} ${neck + 40} ${panel - 9} ${neck + 18}L33 ${top}Q0 ${neck + 31} -33 ${top}Z`;
  path(
    body,
    gradient(
      neck,
      hem,
      shadow(cloth, 0.11),
      light(cloth, 0.21),
      cloth,
      shadow(cloth, 0.13),
    ),
    rim,
    1.4,
  );
  sides(() => {
    path(
      `M${panel} ${chin + 90}q-4 62 -37 93l21 -8 -36 64 38 -35 11 92Z`,
      rim,
      "none",
      0,
      0.25,
      body,
    );
    line(`M${panel - 8} ${neck + 20}q-28 54 7 98`, rim, 1.2, 0.58);
  });
  if (o.choker) line(`M-34 ${neck - 7}q34 10 68 0`, o.choker, 5);
  group = "collar";
  const tie = neck + 101,
    collar = o.collar,
    trim = light(collar, 0.77);
  if (o.tie) {
    path(
      `M-42 ${top}L0 ${tie + 126}L42 ${top}Q0 ${neck + 41} -42 ${top}Z`,
      light(cloth, 0.63),
      rim,
    );
    path(
      `M-14 ${neck + 35}h28l-8 19 9 116-15 29-15-29 9-116Z`,
      o.accent,
      shadow(o.accent, 0.33),
    );
    sides(() => {
      path(
        `M38 ${top}L${panel * 0.68} ${neck + 17}l-18 28 15 12L0 ${tie + 126}Z`,
        light(cloth, 0.27),
        rim,
        1.5,
      );
      for (let y = tie + 144; y < hem - 16; y += 57)
        path(oval(6, y, 5, 5), shadow(cloth, 0.21), rim);
    });
  } else if (o.contrast) {
    path(
      `M-63 ${neck + 19}Q0 ${neck - 3} 63 ${neck + 19}L0 ${tie + 92}Z`,
      light(collar, 0.86),
      rim,
    );
    path(
      `M-58 ${neck + 13}Q0 ${neck + 1} 58 ${neck + 13}L0 ${tie + 6}Z`,
      collar,
    );
    for (const y of [19, 24]) line(`M-44 ${neck + y}q45 -6 88 0`, trim, 1.4);
    sides(() => {
      const a = panel * 0.94;
      path(
        `M0 ${tie + 4}L31 ${neck - 22}L${a} ${neck + 15}Q${a - 10} ${tie - 27} 0 ${tie + 4}Z`,
        gradient(neck, tie, shadow(collar, 0.17), collar, shadow(collar, 0.21)),
        shadow(collar, 0.61),
        1.6,
      );
      for (const z of [0, 6])
        line(
          `M${a - 7 - z} ${neck + 12 - z}Q${a - 24} ${tie - 39 - z} 4 ${tie - 6 - z}`,
          trim,
          1.6,
          0.94,
        );
      line(`M30 ${tie + 4}L0 ${tie + 152}V${hem}`, rim, 1.05, 0.69);
    });
    for (let y = tie + 154; y < hem - 10; y += 58)
      path(oval(7, y, 5, 5), light(cloth, 0.7), rim, 1.2);
  } else
    line(
      `M-34 ${top + 1}Q0 ${neck + 35} 34 ${top + 1}`,
      shadow(cloth, 0.23),
      4,
    );
  if (o.bow) {
    group = "ribbon";
    sides((s) => {
      const dx = s * sway * 0.45,
        col = o.accent,
        seam = shadow(col, 0.46),
        y = tie + 3;
      path(
        `M1 ${y}Q25 ${y - 6} 40 ${y + 32}L29 ${y + 41}Q23 ${y + 24} 2 ${y + 10}Z`,
        gradient(y, y + 40, light(col, 0.51), col, shadow(col, 0.13)),
        seam,
        1.1,
      );
      path(
        `M5 ${y + 1}Q16 ${y + 41} ${33 + dx} ${y + 106}l-11 3Q6 ${y + 57} 1 ${y + 8}Z`,
        gradient(y, y + 88, shadow(col, 0.38), light(col, 0.25), col),
        seam,
      );
    });
    path(oval(0, tie + 5, 8, 6), shadow(o.accent, 0.2), ink);
  }
  group = "face";
  const j = f.jaw * w;
  sides(() => {
    path(oval(w - 1, 25, 13, 20), skin, edge);
    line(`M${w + 6} 19q-9 -10 -12 17`, edge, 2);
  });
  const cheek = `M0 -125Q${w + 13} -133 ${w} 4C${w - 5} ${chin * 0.63} ${j} ${chin * 0.82} 13 ${chin - 3}Q0 ${chin + 3} -13 ${chin - 3}C${-j} ${chin * 0.82} ${-w + 5} ${chin * 0.63} ${-w} 4Q${-w - 13} -133 0 -125Z`;
  path(
    cheek,
    gradient(-66, chin, blend(skin, edge, 0.31), skin, light(skin, 0.14), skin),
    edge,
    1.4,
  );
  sides(() => {
    for (let i = 0; i < 9; i++)
      path(
        oval(60, 34, 30 - i * 2.5, 16 - i * 1.45),
        blush,
        "none",
        0,
        0.047,
        cheek,
      );
    for (let x = 51; x < 71; x += 7) line(`M${x} 32l4 5`, blush, 1.4, 0.64);
  });
  group = "nose";
  const nose = p.turn * 5;
  path(`M${nose - 2} ${f.nose}q2 -3 4 0l-3 5Z`, edge, "none", 0, 0.59);
  for (const eye of eyes) {
    const { x, y, w: r, h: t, tilt, iris, radius } = eye,
      s = Math.sign(x);
    group = s < 0 ? "eyeLeft" : "eyeRight";
    const openness = Math.max(0, 1 - Math.max(p.lid, s < 0 ? p.wink : 0));
    const gap = t * openness * (1 + p.wide * 0.12);
    const level = y + t * 0.27 * (1 - openness),
      curve = t * (0.34 - 0.78 * p.smile) * (1 - openness);
    const left = level - s * tilt * 0.48,
      right = level + s * tilt * 0.48;
    const arc = (v) =>
      `M${x - r} ${left}C${x - r * 0.83} ${level + curve + v - s * tilt} ${x + r * 0.83} ${level + curve + v + s * tilt} ${x + r} ${right}`;
    const lid = arc(-1.51 * gap);
    const opening =
      lid +
      `C${x + r * 0.83} ${level + curve + 1.27 * gap + s * tilt} ${x - r * 0.83} ${level + curve + 1.27 * gap - s * tilt} ${x - r} ${left}Z`;
    const ix = x + p.lookX * r * 0.29 + p.turn * 1.6,
      iy = y + p.lookY * t * 0.34;
    const lash = shadow(hair, 0.84);
    if (gap > 0.25) {
      path(opening, gradient(y - t, y + t, "#c6bfd0", "#ffffff", "#fffdff"));
      const ir = radius * 1.04,
        ih = Math.max(t * 1.06, ir);
      // The ball never squashes. Only the lid aperture clips it.
      path(
        oval(ix, iy, ir, ih),
        gradient(
          iy - ih,
          iy + ih,
          shadow(iris, 0.58),
          iris,
          eye.light,
          light(eye.light, 0.48),
        ),
        shadow(iris, 0.55),
        1.1,
        1,
        opening,
      );
      path(
        oval(ix, iy - 1, ir * 0.35, ih * 0.49),
        shadow(iris, 0.64),
        "none",
        0,
        0.91,
        opening,
      );
      for (let i = 0; i < 6; i++) {
        const a = 0.57 + i * 0.39;
        path(
          oval(
            ix + Math.cos(a) * ir * 0.72,
            iy + Math.sin(a) * ih * 0.73,
            1.7,
            2.5,
          ),
          light(eye.light, 0.75),
          "none",
          0,
          0.5,
          opening,
        );
      }
      path(
        oval(ix - ir * 0.44, iy - ih * 0.4, ir * 0.27, ir * 0.24),
        "#fff",
        "none",
        0,
        0.97,
        opening,
      );
      path(
        oval(ix + ir * 0.44, iy + ih * 0.36, ir * 0.16, ir * 0.14),
        "#fff",
        "none",
        0,
        0.9,
        opening,
      );
      path(
        oval(ix + ir * 0.28, iy - ih * 0.49, ir * 0.1, ir * 0.1),
        "#ffe4f2",
        "none",
        0,
        0.91,
        opening,
      );
      line(arc(gap * 1.27), ink, 0.95, 0.61);
    }
    line(lid, lash, 2.9);
    line(arc(-1.51 * gap - 2), lash, 1.3, 0.86);
    const corner = x + s * r;
    path(
      `M${corner} ${s < 0 ? left : right}q${s * 2} -6 ${s * 6} -9l${-s * 10} 3Z`,
      lash,
    );
    group = "brows";
    const by = -eye.brow - p.brow * 7;
    line(
      `M${x - s * r * 0.83} ${by + p.brow * -4} Q${x} ${by - 7} ${x + s * r} ${by + 7}`,
      ink,
      2,
      0.84,
    );
  }
  group = "mouth";
  const mx = p.turn * 3,
    my = Math.max(
      f.nose + 13,
      Math.min(chin - 22, f.mouth.y + (adj.lips || 0) * 12),
    ),
    rx =
      Math.min(f.mouth.w, 23) *
      (1 + 0.37 * p.smile - 0.27 * p.round + 0.19 * p.wide),
    lift = -rx * (0.08 + 0.42 * p.smile),
    gap = p.jaw * Math.min(20, rx * 1.53, chin - my - 3);
  const lip = `M${mx - rx} ${my + lift}Q${mx} ${my - lift - gap} ${mx + rx} ${my + lift}`;
  const aperture =
    lip + `Q${mx} ${my - lift + gap * 1.85} ${mx - rx} ${my + lift}Z`;
  if (gap > 0.25) {
    path(aperture, gradient(my - gap, my + gap, "#622d43", "#af535f"), edge, 1);
    path(
      oval(mx, my + gap * 0.86, rx * 0.85, gap * 0.61),
      "#fa9c9a",
      "none",
      0,
      1,
      aperture,
    );
    if (p.jaw > 0.34)
      path(
        oval(mx, my - gap * 0.63, rx * 0.91, gap * 0.37),
        "#fff7eb",
        "none",
        0,
        0.95,
        aperture,
      );
  }
  line(lip, blend(edge, "#783d41", 0.78), 1.7);
  group = "sideLocks";
  sides((s) => {
    const i = +(s > 0),
      a = h.width,
      end = Math.min(length(i), chin + 142),
      dx = s * sway;
    if (end < 47) {
      path(
        `M${a - 17} -108 Q${a + 21} -58 ${a - 3} ${end - 11} Q${a - 22} -18 ${a - 34} -72Z`,
        silk,
        ink,
        1,
      );
      return;
    }
    const inner = Math.max(a - 12, 55 + eyes[i].w + 9);
    const lock = `M${a - 18} -127 Q${a + 51} -66 ${a + 8} ${end * 0.68} Q${a - 2 + dx} ${end * 0.91} ${a - 24 + dx} ${end} Q${inner + dx} ${end * 0.74} ${inner} 32 Q${inner + 9} -32 ${a - 25} -74Z`;
    path(lock, silk, ink, 1.2);
    line(
      `M${a + 2} -75Q${a + 15} 11 ${a - 14 + dx} ${end - 12}`,
      light(hair, 0.51),
      1.6,
      0.59,
    );
  });
  group = "tufts";
  for (const strand of h.tufts) {
    const pts = strand.map(([x, y], i) => [
      x + (sway * 0.19 * i) / strand.length,
      y,
    ]);
    const [x, y] = pts[0];
    const start = [x * 0.64, Math.max(y + 10, Math.min(...h.crown) + 21)];
    line(curve([start, ...pts]), light(hair, 0.22), 3.2);
    line(curve([start, ...pts.map(([u, v]) => [u, v + 2])]), ink, 1, 0.61);
  }
  group = "fringe";
  const steps = h.crown.length - 1,
    ax = (i) => ((2 * i) / steps - 1) * h.width;
  const topPts = h.crown.map((y, i) => [ax(i), y]);
  const bottom = h.fringe.map((y, i) => {
    const x = ax(i) + sway * 0.085,
      e = eyes[+(x > 0)];
    const safe =
      Math.abs(x - e.x) < e.w + 10 ? -1.3 * e.h - Math.abs(e.tilt) - 4 : -10;
    return [x, Math.min(safe, y + (adj.bangs || 0) * 26)];
  });
  const cap =
    curve([
      [-h.width - 3, 5],
      [-h.width - 24, -72],
      ...topPts,
      [h.width + 23, -67],
      [h.width + 3, 5],
      ...bottom.slice().reverse(),
    ]) + "Z";
  path(cap, silk, ink, 1.3);
  for (let i = 3; i < steps; i += 3) {
    const [x, y] = bottom[i],
      dx = x * 0.34 + rig.profile.sweep * 28;
    const root = ax(i) - dx;
    const d = `M${root} ${h.crown[i] + 9} Q${x - dx * 0.71} ${y - 24} ${x} ${y}`;
    line(
      d,
      i % 2 ? shadow(hair, 0.31) : light(hair, 0.38),
      i % 2 ? 1.15 : 2.5,
      0.56,
      cap,
    );
    if (h.fringe[i] > h.fringe[i - 1])
      path(
        d + `q-19 -11 ${-dx} ${h.crown[i] + 9 - y}Z`,
        ink,
        "none",
        0,
        0.12,
        cap,
      );
  }
  for (const gem of h.glints)
    path(curve(gem.points) + "Z", gem.fill, "none", 0, 0.81, cap);
  group = "ornaments";
  for (const gem of h.pins)
    path(
      curve(
        gem.points.map(([x, y]) => [
          Math.sign(x) * Math.max(Math.abs(x), 55 + eyes[+(x > 0)].w + 9),
          y,
        ]),
      ) + "Z",
      gem.fill,
      shadow(gem.fill, 0.51),
      1,
    );
  return output;
}
