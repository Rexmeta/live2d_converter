// The same drawing program drives the offline SVG proof and the live canvas.
// All distances are in upright eye-space. No source image paths are painted.
function neutralDesign(rig, p) {
  const { face: f, hair: h, outfit: o, skeleton: b } = rig.neutral;
  const kind = rig.neutral.artStyle || "atelier",
    anime = kind === "anime",
    cel = kind === "cel",
    comic = kind === "romance",
    bold = kind === "caricature",
    cat = kind === "cat";
  const adj = rig.neutral.adjustments || {};
  const eyes = f.eyes.map((e) => ({
    ...e,
    h:
      e.h *
      (anime ? 1.08 : comic ? 1.16 : bold ? 1.22 : cel ? 0.84 : 1.04) *
      (1 + 0.18 * (adj.eyes || 0)),
    radius:
      e.radius *
      (comic ? 1.16 : bold ? 1.2 : cel ? 0.8 : 1) *
      (1 + 0.22 * (adj.iris || 0)),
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
  const hair = cel
      ? blend(h.color, "#9a6b46", 0.16)
      : comic
        ? blend(h.color, "#cf85a3", 0.22)
        : h.color,
    ink = shadow(hair, 0.63),
    skin = anime
      ? blend(f.skin, "#ffdedc", 0.22)
      : cel
        ? blend(f.skin, "#ffb678", 0.25)
        : f.skin,
    neck = b.neck,
    chin = f.chin * (bold ? 0.9 : 1),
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

  // Closed Bézier blades have a root, a curved body and a tapered tip.
  // Offsets differ from lock to lock but are stable across animation frames.
  function blade(
    x,
    y,
    a,
    b,
    c,
    d,
    u,
    v,
    wa,
    wc,
    fill,
    alpha = 1,
    clip = "",
    rim = "none",
    width = 0.7,
  ) {
    path(
      `M${x} ${y}C${a - wa} ${b} ${c - wc} ${d} ${u} ${v} C${c + wc} ${d} ${a + wa} ${b} ${x} ${y}Z`,
      fill,
      rim,
      width,
      alpha,
      clip,
    );
  }
  function star(x, y, r, fill, clip = "") {
    path(
      `M${x} ${y - r}q0 ${r} ${r * 0.78} ${r}q${-r * 0.78} 0 ${-r * 0.78} ${r}q0 ${-r} ${-r * 0.78} ${-r}q${r * 0.78} 0 ${r * 0.78} ${-r}Z`,
      fill,
      "none",
      0,
      0.95,
      clip,
    );
  }
  const crownY = Math.min(...h.crown),
    lineWidth = bold ? 2.35 : cel ? 1.4 : 0.9;
  const inkHair = shadow(hair, cel ? 0.57 : 0.48),
    sun = light(hair, 0.8);
  const hairPaint = cel ? light(hair, 0.07) : silk;
  const brush = anime
    ? animeBrush({
        h,
        eyes,
        w,
        chin,
        p,
        sway,
        hair,
        ink,
        edge,
        crownY,
        length,
        profile: rig.profile,
        path,
        line,
        oval,
        curve,
        sides,
        blend,
        shadow,
        light,
        gradient,
      })
    : null;
  if (cat) {
    group = "ears";
    sides((s) => {
      const tip = h.width + 25 + s * (p.tilt || 0) * 5,
        y = crownY - 16 + Math.max(0, p.lid) * 6;
      const a = h.width;
      path(
        `M${a * 0.23} ${crownY + 52}Q${a * 0.58} ${y + 11} ${tip - 4} ${y}Q${tip + 9} ${y - 7} ${a + 29} ${crownY + 90}Z`,
        gradient(y, crownY + 74, inkHair, hair, light(hair, 0.33)),
        ink,
        1.8,
      );
      path(
        `M${a * 0.4} ${crownY + 49}Q${a * 0.73} ${y + 24} ${tip - 3} ${y + 12}L${a + 20} ${crownY + 74}Z`,
        gradient(y, crownY + 55, "#8f5259", "#f69e9e", "#ffdfc0"),
      );
      for (let k = 0; k < 3; k++)
        blade(
          a + 7 + k * 5,
          crownY + 65,
          a + 8,
          crownY + 46,
          a + 12 - k * 5,
          crownY + 42,
          a + 7 - k * 7,
          crownY + 18 + k * 4,
          9,
          4,
          light(hair, 0.68),
        );
    });
  }
  group = "backHair";
  if (brush) brush.back();
  else
    sides((s) => {
      const i = +(s > 0),
        len = length(i),
        span = h.widths[i],
        tied = h.tied[i] && len > 47,
        drift = sway * s;
      const end = len + drift * 0.24,
        outer = tied ? Math.max(w + 8, span - 68) : span;
      const back = `M-2 -126 Q${w + 26} -151 ${outer} 0 C${outer - 9} ${end * 0.48} ${outer + drift + 3} ${end * 0.78} ${outer + drift - 11} ${end} Q${w * 0.46} ${end - 30} -2 ${end - 10}Z`;
      path(
        back,
        cel
          ? shadow(hair, 0.29)
          : gradient(
              -120,
              end,
              shadow(hair, 0.12),
              shadow(hair, 0.55),
              shadow(hair, 0.23),
            ),
        inkHair,
        lineWidth,
      );
      if (len < 47) return;
      for (let k = 0; k < (cel ? 3 : 6); k++) {
        const x = outer - k * 8,
          curl = Math.sin(k * 2 + s) * 10;
        blade(
          w - 21,
          -120,
          x + 16,
          -23,
          x - 9 + curl,
          end * 0.57,
          x + drift + curl - 7,
          end + 8 - k * 6,
          13,
          10,
          k % 2 ? inkHair : hair,
          0.46,
        );
        if (!cel)
          line(
            `M${x - 10} -80 Q${x + 13} 34 ${x - 10 + drift} ${end - 16}`,
            light(hair, 0.21),
            0.74,
            0.39,
            back,
          );
      }
      if (!tied) {
        // Break the silhouette of a loose cut into longer wind-swept tips.
        for (let k = 0; k < 4; k++) {
          const u = outer - k * 8,
            y = end + Math.sin(k * 2.2) * 12;
          const z = u + drift * (1.12 - k * 0.08);
          blade(
            w - 13,
            -119,
            u + 19,
            -41,
            z - 16,
            end * 0.76,
            z - 4,
            y,
            6,
            14,
            k % 2 ? hairPaint : shadow(hair, 0.18),
            0.84,
            "",
            inkHair,
            0.63,
          );
          if (!cel)
            line(
              `M${w - 12} -114C${u + 27} -51 ${z - 37} ${end * 0.8} ${z + 6} ${y + 4}`,
              inkHair,
              0.71,
              0.78,
            );
        }
        return;
      }
      const x = Math.max(span, w + 55),
        base = w + 4,
        tip = x - 24 + drift;
      const tail = `M${base - 13} -114 C${x + 15} -139 ${x - 25} ${end * 0.25} ${x + drift} ${end * 0.54} Q${x + 19 + drift} ${end * 0.8} ${tip - 16} ${end} Q${tip + 5} ${end - 23} ${tip - 32} ${end - 62} C${x - 80} ${end * 0.5} ${x - 4} -30 ${base - 17} -88Z`;
      path(tail, hairPaint, inkHair, lineWidth);
      for (let k = 0; k < (cel ? 4 : 8); k++) {
        const t = k / 7,
          z = x - 2 - 4.8 * k + Math.sin(k * 7.8) * 3.7,
          swing = drift * (1.2 - 0.41 * t),
          wave = Math.sin(k * 1.9 + s);
        const y = end * (0.91 + 0.13 * Math.sin(1.3 * k + 0.5)) + k * 1.75;
        const u = tip - 6 - 2.7 * k + wave * 7,
          v = z + 28 + swing + wave * 6;
        const lock = `M${base - 4} -105 C${z + 33} -111 ${z - 14} ${end * 0.21} ${z + swing + 3} ${end * 0.51}
      C${v + 3} ${y * 0.79} ${u - 8} ${y * 0.86} ${u + wave * 9} ${y}
      C${u - 26} ${y * 0.81} ${v - 20} ${y * 0.78} ${z + swing - 14} ${end * 0.54}
      C${z - 24} ${end * 0.29} ${z + 9} -68 ${base - 4} -90Z`;
        const dark = k % 3 === 1;
        path(
          lock,
          dark
            ? shadow(hair, 0.22)
            : cel
              ? light(hair, 0.12)
              : gradient(
                  -90,
                  y,
                  light(hair, 0.32),
                  shadow(hair, 0.21),
                  hair,
                  light(hair, 0.28),
                  shadow(hair, 0.3),
                  hair,
                ),
          inkHair,
          cel ? 0.95 : 0.48,
          cel ? 0.77 : 0.77,
        );
        if (!cel) {
          blade(
            base + 5,
            -100,
            z + 24,
            -83,
            z - 16,
            end * 0.18,
            z + swing,
            end * 0.61,
            1.2,
            1.7,
            sun,
            0.28 + 0.17 * wave,
            lock,
          );
          line(
            `M${z - 3 + swing} ${end * 0.47} C${v} ${y * 0.76} ${u - 20} ${y * 0.85} ${u + wave * 9} ${y}`,
            light(hair, 0.64),
            0.94,
            0.64,
            lock,
          );
          path(
            `M${z - 15 + swing} ${end * 0.53}l16 -6 3 6-5 -1-1 5-16 3Z`,
            sun,
            "none",
            0,
            0.33 + wave * 0.18,
            lock,
          );
        }
      }
      for (let k = 0; k < (cel ? 1 : 3); k++) {
        const xx = x + drift + k * 4,
          y = end + 8 * k;
        line(
          `M${base} -103C${x + 37 + k * 3} -94 ${x - 33} ${end * 0.21} ${xx} ${end * 0.52}S${tip - 46} ${y - 34} ${tip - 15 + k * 4} ${y}`,
          k === 1 ? light(hair, 0.5) : inkHair,
          1.05 - k * 0.18,
          0.86,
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
  const cloth = comic ? blend(o.cloth, "#f8c3d9", 0.18) : o.cloth,
    rim = shadow(cloth, 0.37),
    panel = o.shoulder * (bold ? 0.83 : 1) * (1 + 0.12 * (adj.shoulder || 0)),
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
    line(
      `M${x + 5} ${y - 15}Q${x + 23} ${y - 8} ${x + 21} ${y + 33}`,
      light(o.sleeve, 0.82),
      2.2,
      0.82,
    );
    path(
      `M${ex + 9} ${ey - 22}q-10 28 -27 37l37 -13 -40 31 26 -29Z`,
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
    if (!bold) {
      path(
        `M${panel - 12} ${chin + 137}q-16 56 -54 76q30 -7 61 -28Z`,
        rim,
        "none",
        0,
        0.13,
        body,
      );
      line(
        `M${panel - 21} ${chin + 175}q-1 18 -27 38`,
        light(cloth, 0.88),
        2.2,
        0.81,
        body,
      );
    }
    line(`M${panel - 8} ${neck + 20}q-28 54 7 98`, rim, 1.2, 0.58);
  });
  if (o.choker) line(`M-34 ${neck - 7}q34 10 68 0`, o.choker, 5);
  if (anime) {
    sides(() => {
      path(
        `M${panel - 8} ${neck + 19}Q${panel - 20} ${neck + 106} ${panel - 47} ${neck + 125}Q${panel - 26} ${neck + 123} ${panel - 19} ${neck + 112}L${panel + 2} ${neck + 142}Z`,
        shadow(cloth, 0.42),
        "none",
        0,
        0.38,
        body,
      );
      line(
        `M${panel - 17} ${neck + 30}Q${panel - 30} ${neck + 71} ${panel - 22} ${neck + 88}`,
        light(cloth, 0.78),
        2.5,
        0.88,
        body,
      );
    });
  }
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
      if (anime) {
        path(
          `M31 ${neck - 22} L${a} ${neck + 15}Q${a - 13} ${neck + 25} 41 ${neck + 19}Z`,
          shadow(collar, 0.46),
          "none",
          0,
          0.58,
        );
        line(
          `M33 ${neck - 19}L${a - 3} ${neck + 15}`,
          light(collar, 0.64),
          1.7,
          0.95,
        );
      }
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
    sides((s) => {
      const col = o.accent,
        y = tie + 5;
      path(
        `M6 ${y + 6} Q24 ${y + 7} 34 ${y + 30} L30 ${y + 33} Q21 ${y + 16} 6 ${y + 12}Z`,
        shadow(col, 0.51),
      );
      line(`M7 ${y + 1}Q28 ${y + 5} 39 ${y + 30}`, light(col, 0.65), 1.6);
      line(
        `M6 ${y + 11}Q13 ${y + 57} ${30 + s * sway * 0.44} ${y + 102}`,
        light(col, 0.58),
        1.45,
        0.76,
      );
    });
    path(
      oval(0, tie + 5, 8, 6),
      gradient(
        tie - 1,
        tie + 11,
        light(o.accent, 0.58),
        o.accent,
        shadow(o.accent, 0.46),
      ),
      ink,
    );
    path(oval(-2, tie + 3, 2, 1), "#fff");
  }
  group = "face";
  const j = (bold ? 1.11 : comic ? f.jaw * 0.8 : f.jaw) * w;
  sides(() => {
    path(oval(w - 1, 25, 13, 20), skin, edge);
    line(`M${w + 6} 19q-9 -10 -12 17`, edge, 2);
  });
  const cheek = anime
    ? `M0 -125 Q${w + 13} -131 ${w} 4 C${w - 6} ${chin * 0.62} ${j} ${chin * 0.66} 6 ${chin - 2} Q0 ${chin + 1} -6 ${chin - 2} C${-j} ${chin * 0.66} ${-w + 6} ${chin * 0.62} ${-w} 4 Q${-w - 13} -131 0 -125Z`
    : `M0 -125Q${w + 13} -133 ${w} 4C${w - 5} ${chin * 0.63} ${j} ${chin * 0.82} 13 ${chin - 3}Q0 ${chin + 3} -13 ${chin - 3}C${-j} ${chin * 0.82} ${-w + 5} ${chin * 0.63} ${-w} 4Q${-w - 13} -133 0 -125Z`;
  path(
    cheek,
    cel
      ? skin
      : gradient(
          -66,
          chin,
          blend(skin, edge, 0.31),
          skin,
          light(skin, 0.14),
          skin,
        ),
    anime ? blend(ink, edge, 0.69) : bold ? ink : edge,
    anime ? 1.1 : bold ? 2.6 : 1.28,
  );
  sides(() => {
    for (let i = 0; i < 9; i++)
      path(
        oval(60, 34, 30 - i * 2.5, 16 - i * 1.45),
        blush,
        "none",
        0,
        anime ? 0.062 : 0.047,
        cheek,
      );
    if (bold) path(oval(65, 41, 18, 8), blush, "none", 0, 0.61, cheek);
    for (let x = 46; x < 76; x += comic ? 4 : 7)
      line(`M${x} 34l-3 5`, blush, comic ? 1.26 : 0.98, 0.67, cheek);
    if (!cel && !bold)
      path(oval(55, 33, 3.2, 1.2), "#ffffff", "none", 0, 0.8, cheek);
  });
  group = "nose";
  const nose = p.turn * 5;

  if (cat) {
    sides(() => {
      for (let k = 0; k < 3; k++) {
        const y = Math.min(chin * 0.52, eyes[+(mirror > 0)].h + 17) + k * 5;
        line(`M66 ${y}q18 -2 38 ${(k - 1) * 8}`, inkHair, 1.29, 0.79);
        path(oval(53 + k * 4, y, 1.35, 1.35), inkHair);
      }
    });
    path(
      `M${nose - 7} ${f.nose}q7 -3 14 0 q-7 14 -14 0Z`,
      blend(blush, "#a0465d", 0.64),
      inkHair,
      0.9,
    );
    path(oval(nose - 2, f.nose + 1, 1.9, 0.86), "#fff");
  } else if (anime) {
    path(oval(nose, f.nose - 4, 3.5, 5.4), "#fff", "none", 0, 0.95);
    path(oval(nose - 0.4, f.nose + 2, 1.1, 1.1), edge);
  } else if (bold) {
    path(oval(nose, f.nose + 3, 6.5, 5.1), blush, "none", 0, 0.58);
    line(`M${nose - 5} ${f.nose + 4}q6 6 11 0`, edge, 1.7);
  } else {
    path(`M${nose - 2} ${f.nose}q2 -3 4 0l-3 5Z`, edge, "none", 0, 0.59);
    line(`M${nose + 1} ${f.nose - 5}l.8 2`, "#fff", 1.8);
  }

  for (const eye of eyes) {
    const { x, y, w: r, h: t, tilt, iris, radius } = eye,
      s = Math.sign(x);
    group = s < 0 ? "eyeLeft" : "eyeRight";
    const openness = Math.max(0, 1 - Math.max(p.lid, s < 0 ? p.wink : 0));
    if (brush) brush.eye(eye, openness);
    else {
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
      const lash = shadow(hair, cel ? 0.79 : 0.91);
      if (gap > 0.25) {
        path(opening, gradient(y - t, y + t, "#c6bfd0", "#ffffff", "#fffdff"));
        const ir = radius * 1.04,
          ih = Math.max(t * 1.06, ir);
        // The ball never squashes. Only the lid aperture clips it.
        path(
          oval(ix, iy, ir, ih),
          cel
            ? iris
            : gradient(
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
          oval(ix, iy - 1, ir * (cat ? 0.18 : 0.38), ih * (cat ? 0.85 : 0.48)),
          shadow(iris, 0.64),
          "none",
          0,
          0.91,
          opening,
        );
        for (let i = 0; i < (cel ? 0 : 4); i++) {
          const a = 0.68 + i * 0.57;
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
          oval(ix + ir * 0.44, iy + ih * 0.36, ir * 0.12, ir * 0.11),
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

      if (!cel) {
        const highlight = comic ? "#fffafd" : "#ffeac2";
        const rim = blend(eye.light, comic ? "#b792ff" : "#80cef4", 0.31);
        if (gap > 0.25) {
          const ir = radius * 1.04,
            ih = Math.max(t * 1.06, ir);
          path(
            `M${ix - ir * 0.83} ${iy + ih * 0.21} Q${ix} ${iy + ih * 1.18} ${ix + ir * 0.84} ${iy + ih * 0.2} Q${ix} ${iy + ih * 1.55} ${ix - ir * 0.83} ${iy + ih * 0.21}Z`,
            light(rim, 0.69),
            "none",
            0,
            0.84,
            opening,
          );
          for (let i = 0; i < 11; i++) {
            const a = 0.28 + i * 0.257,
              rt = 0.56 + 0.14 * Math.sin(i * 3.64);
            line(
              `M${ix + Math.cos(a) * ir * rt} ${iy + Math.sin(a) * ih * rt}L${ix + Math.cos(a) * ir * 0.89} ${iy + Math.sin(a) * ih * 0.89}`,
              i % 2 ? rim : highlight,
              i % 2 ? 0.77 : 0.52,
              0.63,
              opening,
            );
          }
          path(
            oval(ix - ir * 0.45, iy - ih * 0.44, ir * 0.39, ih * 0.33),
            highlight,
            "none",
            0,
            0.18,
            opening,
          );
          if (comic || cat) {
            star(
              ix + ir * 0.47,
              iy + ih * 0.26,
              comic ? 6 : 3,
              "#ffffff",
              opening,
            );
            star(
              ix - ir * 0.29,
              iy - ih * 0.39,
              comic ? 9 : 4,
              "#ffffff",
              opening,
            );
          }
        }
      }
      const lw = bold ? 4.6 : cel ? 2.05 : comic ? 3.7 : 2.8;
      line(lid, lash, lw);
      if (!cel) line(arc(-1.51 * gap - 2.2), lash, 1.15, 0.89);
      if (openness > 0.53 && !bold)
        line(arc(-1.51 * gap - 8), blend(edge, ink, 0.26), 0.81, 0.82);
      const corner = x + s * r,
        ly = s < 0 ? left : right;
      for (let k = 0; k < (comic ? 5 : cel ? 1 : 3); k++) {
        const z = corner - s * (k * 2.2),
          y = ly - (k * 3.6 + 2) * openness;
        const long = (comic ? 8.25 : 6.5) - k * 0.78;
        path(
          `M${z} ${y + 2} q${s * 3} -4 ${s * long} ${-long - 1 - k * 0.9} Q${z + s * 1.9} ${y - 2} ${z - s * 3} ${y - 2}Z`,
          lash,
        );
      }
      if (comic) {
        for (let k = 0; k < 3; k++)
          line(
            `M${corner - s * (k * 3 + 3)} ${ly + gap * (0.41 + 0.115 * k)}l${s * 2} 2.4`,
            lash,
            0.81,
            0.73,
          );
        star(x + s * (r - 4), t + 16, 4.6, "#fff");
        star(x + s * (r - 11), t + 21, 2.4, "#fff");
      }
    }
    group = "brows";
    const by = -Math.min(eye.brow, t + 24) - p.brow * 7 + (bold ? 6 * s : 0);
    const begin = x - s * r * 0.83;
    path(
      `M${begin} ${by - p.brow * 4} Q${x} ${by - (bold ? 14 : 8)} ${x + s * r} ${by + 7} Q${x} ${by - (bold ? 3 : 4)} ${begin} ${by - p.brow * 4 + 2}Z`,
      ink,
      "none",
      0,
      0.92,
    );
  }

  group = "mouth";
  const mx = p.turn * 3,
    my = Math.max(
      f.nose + 13,
      Math.min(chin - 22, f.mouth.y + (adj.lips || 0) * 12),
    ),
    rx =
      Math.min(f.mouth.w * (anime ? 1.31 : bold ? 1.67 : cel ? 1.25 : 1), 23) *
      (1 + 0.37 * p.smile - 0.27 * p.round + 0.19 * p.wide),
    lift = -rx * ((anime ? 0.16 : bold ? 0.32 : 0.08) + 0.42 * p.smile),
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
  if (cat && gap <= 0.25)
    line(
      `M${mx - rx} ${my}q${rx * 0.5} 5 ${rx} -1q${rx * 0.5} 6 ${rx} 1`,
      ink,
      1.9,
    );
  else line(lip, blend(edge, "#783d41", 0.78), bold ? 3 : 1.65);
  if (!cel && !bold) {
    path(
      oval(mx, my + gap * 0.91 + 4, rx * 0.58, 1.9),
      blend(blush, skin, 0.28),
      "none",
      0,
      0.32,
    );
    line(`M${mx - 3} ${my + gap * 0.91 + 4}h4`, "#fff", 1.1);
  }

  group = "sideLocks";
  if (brush) brush.sideLocks();
  else
    sides((s) => {
      const i = +(s > 0),
        a = h.width,
        end = Math.min(length(i), chin + 146),
        dx = s * sway;
      const inner = Math.max(a - 10, 55 + eyes[i].w + 13);
      if (end < 47) {
        const earTip = Math.max(a - 4, inner);
        path(
          `M${a - 17} -110 Q${a + 20} -53 ${earTip} ${end - 13} Q${inner - 2} -27 ${a - 34} -72Z`,
          hairPaint,
          inkHair,
          lineWidth,
        );
        return;
      }
      const tip = a - 27 + dx;
      const lock = `M${a - 20} -126 C${a + 44} -87 ${a + 16} ${end * 0.69} ${tip} ${end} C${a - 5 + dx} ${end * 0.57} ${inner} 38 ${inner} 2 Q${inner} -39 ${a - 31} -77Z`;
      path(lock, hairPaint, inkHair, lineWidth);
      for (let k = 0; k < (cel ? 3 : 6); k++) {
        const t = k / 5,
          x = inner + 4 + t * 22,
          y = end * (0.84 + 0.14 * Math.cos(k * 2.9)) + (k % 2) * 10;
        const u = tip + 22 * t + Math.sin(k * 1.89 + s) * 10;
        const mid = x + 14 + dx * 0.36;
        const curl = `M${a - 19} -106 C${x + 21} -74 ${x - 3} 24 ${mid - 8} ${y * 0.46} Q${mid - 4} ${y * 0.78} ${u} ${y} Q${mid - 22} ${y * 0.68} ${mid - 23} ${y * 0.45} C${x - 9} 7 ${x + 1} -65 ${a - 21} -100Z`;
        path(curl, k % 3 ? hairPaint : shadow(hair, 0.22), inkHair, 0.65, 0.83);
        if (!cel)
          line(
            `M${x} -69 C${x + 10} 26 ${mid - 4} ${y * 0.48} ${u} ${y}`,
            sun,
            1,
            0.53,
            curl,
          );
      }
      if (!cel) {
        for (let k = 0; k < 3; k++)
          line(
            `M${inner + 4 + k * 6} -30 C${inner + 12 + k * 5} 57 ${inner - 17 + dx} ${end * 0.65} ${tip - 7 + k * 6} ${end + 9 - k * 8}`,
            k === 1 ? sun : inkHair,
            0.79,
            0.77,
          );
      }
    });
  group = "tufts";
  for (const strand of h.tufts) {
    const [x, y] = strand[0],
      [tx, ty] = strand.at(-1);
    const bend = Math.max(11, Math.abs(x - tx) * 0.44) * Math.sign(x);
    const swirl = `M${x * 0.56} ${Math.max(y + 10, crownY + 20)} C${x} ${y + 13} ${tx + bend + sway * 0.27} ${y + 8} ${tx + sway * 0.34} ${ty} Q${tx - bend * 0.3} ${ty - 6} ${tx - bend * 0.8} ${ty - 4} Q${tx + bend * 0.68} ${ty - 5} ${tx - 2} ${ty + 14} Q${x + 12} ${y + 14} ${x * 0.56} ${crownY + 22}Z`;
    path(swirl, hair, inkHair, 0.62);
  }
  group = "fringe";
  const steps = h.crown.length - 1,
    ax = (i) => ((2 * i) / steps - 1) * h.width;
  const topPts = h.crown.map((y, i) => [ax(i), y]);
  const bottom = h.fringe.map((y, i) => {
    const x = ax(i) + sway * 0.085,
      e = eyes[+(x > 0)];
    const safe =
      Math.abs(x - e.x) < e.w + 11 ? -1.32 * e.h - Math.abs(e.tilt) - 5 : -12;
    return [x, Math.min(safe, y + (adj.bangs || 0) * 26)];
  });
  if (brush) brush.fringe(cheek, topPts, bottom);
  else {
    const cap =
      curve([
        [-h.width - 3, 5],
        [-h.width - 20, -75],
        ...topPts,
        [h.width + 21, -69],
        [h.width + 3, 5],
        ...bottom.slice().reverse(),
      ]) + "Z";
    const shade = curve(bottom);
    line(shade, edge, 6, 0.24, cheek);
    path(cap, hairPaint, inkHair, lineWidth);
    // A small number of larger locks defines the fringe. Fine glazes and
    // reflected brush strokes run along the same curves, never the screen grid.
    const part = bottom.reduce(
      (best, pt) =>
        Math.abs(pt[0]) < h.width * 0.65 && pt[1] < best[1] ? pt : best,
      bottom[22],
    )[0];
    const dir = rig.profile.sweep || 0;
    const rootX = part * 0.73 - dir * 5;
    const crown = gradient(
      crownY,
      -20,
      light(hair, 0.18),
      shadow(hair, 0.26),
      hair,
      light(hair, 0.29),
      hair,
      shadow(hair, 0.15),
    );
    const luster = gradient(
      crownY,
      -25,
      hair,
      light(hair, 0.37),
      sun,
      hair,
      hair,
    );

    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const u = s * (h.width + 5 - i * 5),
          v = -16 - i * 6;
        const root = rootX + (u - rootX) * 0.19;
        const a = root + (u - root) * 0.6,
          b = u + 18 * s;
        const d = `M${root} ${crownY + 1} C${a} ${crownY + 4} ${b} ${crownY * 0.56} ${u} ${v}`;
        blade(
          root,
          crownY + 1,
          a,
          crownY + 4,
          b,
          crownY * 0.56,
          u,
          v,
          6,
          13,
          i % 2 ? light(hair, 0.27) : shadow(hair, 0.24),
          0.47,
          cap,
        );
        line(d, inkHair, cel ? 1.1 : 0.88, 0.55, cap);
        if (!cel)
          line(
            `M${root} ${crownY + 2}C${a + 6 * s} ${crownY + 10} ${b + 2 * s} ${crownY * 0.54} ${u - 2 * s} ${v}`,
            sun,
            0.93,
            0.62,
            cap,
          );
      }
    }

    for (let k = 0; k < 13; k++) {
      const i = Math.round(((k + 0.38) * steps) / 13),
        [x, y] = bottom[i];
      const seed = Math.sin(k * 5.47 + dir);
      const side = x < part ? -1 : 1;
      const root = rootX + (x - rootX) * 0.22;
      const arc = x - root;
      const a = root + arc * 0.23 - dir * 12,
        c = x - side * (8 + seed * 6) - dir * 11;
      const deep = crownY + Math.max(34, (y - crownY) * 0.59);
      const width = 11 + Math.abs(arc) * 0.061;
      const strand = `M${root} ${crownY - 2} C${a - width} ${crownY + 25} ${c - width} ${deep} ${x} ${y} C${c + width} ${deep - 6} ${a + width} ${crownY + 18} ${root} ${crownY - 2}Z`;
      path(
        strand,
        cel ? (k % 3 ? hair : shadow(hair, 0.21)) : k % 3 ? crown : luster,
        "none",
        0,
        cel ? 0.35 : 0.42,
        cap,
      );
      const d = `M${root} ${crownY + 6} C${a} ${crownY + 29} ${c - 6} ${deep} ${x} ${y}`;
      line(d, inkHair, cel ? 1.05 : 0.76, 0.47, cap);
      if (!cel) {
        blade(
          root,
          crownY + 6,
          a + 6,
          crownY + 28,
          c - 1,
          deep,
          x,
          y,
          1.6,
          1.2,
          light(hair, 0.65),
          0.38,
          cap,
        );
        blade(
          root,
          crownY + 10,
          a - 6,
          crownY + 36,
          c - 10,
          deep,
          x,
          y,
          2.5,
          4,
          shadow(hair, 0.52),
          0.27,
          cap,
        );
        for (let j = 0; j < 2; j++)
          line(
            `M${root + seed * 4} ${crownY + 5} C${a + seed * 12} ${crownY + 27} ${c + j * 12} ${deep} ${x + seed * 5} ${y - 4}`,
            j ? inkHair : sun,
            0.48,
            0.39,
            cap,
          );
      }
      // Detached fine points break up the solid edge above the eyebrows.
      if (k > 0 && k < 12) {
        const eye = eyes[+(x > 0)],
          floor = -1.32 * eye.h - Math.abs(eye.tilt) - 5;
        const v = Math.min(
          y + 11 + seed * 6,
          Math.abs(x - eye.x) < eye.w + 13 ? floor : -12,
        );
        const u = x + side * 7 + sway * 0.12;
        if (v > y + 1)
          blade(
            c,
            deep,
            c - 3,
            (deep + y) * 0.5,
            x - side * 8,
            y,
            u,
            v,
            4,
            4,
            hair,
            0.98,
            "",
            inkHair,
            0.55,
          );
      }
    }
    if (!cel) {
      // Broken specular band follows the crown and is interrupted at partings.
      for (let k = 0; k < 19; k++) {
        const x = -h.width * 0.91 + (2 * h.width * 0.91 * k) / 18;
        const n = Math.sin(k * 1.73),
          y = crownY * 0.62 + 0.0016 * x * x + n * 4;
        const a = 3 + Math.sin(k * 3.8) * 2;
        path(
          `M${x - a} ${y}l${a * 2} -2 3 ${4 + n * 2} -3 -1 -1 3 -3 -1 -3 3Z`,
          sun,
          "none",
          0,
          0.38 + n * 0.27,
          cap,
        );
      }
      line(curve(topPts.map(([x, y]) => [x, y + 2.8])), sun, 2, 0.64, cap);
      for (const gem of h.glints)
        path(curve(gem.points) + "Z", gem.fill, "none", 0, 0.61, cap);
    } else {
      path(
        `M${-h.width - 12} -65Q${part} ${crownY - 52} ${h.width + 18} -85 L${h.width + 10} -64Q${part} ${crownY - 20} ${-h.width - 12} -35Z`,
        light(hair, 0.43),
        "none",
        0,
        0.31,
        cap,
      );
    }
  }
  group = "ornaments";
  for (const gem of h.pins) {
    const pts = gem.points.map(([x, y]) => [
      Math.sign(x) * Math.max(Math.abs(x), 55 + eyes[+(x > 0)].w + 11),
      y,
    ]);
    const pin = curve(pts) + "Z",
      col = gem.fill;
    const ys = pts.map((q) => q[1]),
      lo = Math.min(...ys),
      hi = Math.max(...ys);
    path(
      pin,
      gradient(
        lo,
        hi,
        light(col, 0.37),
        col,
        shadow(col, 0.31),
        col,
        light(col, 0.13),
      ),
      shadow(col, 0.49),
      lineWidth,
    );
    line(
      curve(pts.map(([x, y]) => [x + 2, y + 2])),
      light(col, 0.56),
      2,
      0.7,
      pin,
    );
    if (comic) {
      const center = pts.reduce((a, b) =>
        Math.abs(b[1] - (lo + (hi - lo) * 0.34)) <
        Math.abs(a[1] - (lo + (hi - lo) * 0.34))
          ? b
          : a,
      );
      const [x, y] = center;
      for (let k = 0; k < 5; k++) {
        const r = (k * 2 * Math.PI) / 5;
        path(
          oval(x + 5 * Math.cos(r), y + 5 * Math.sin(r), 4.4, 4.4),
          light(col, 0.65),
          col,
          0.45,
        );
      }
      path(oval(x, y, 3, 3), "#f1c675", light(col, 0.89));
      star(x + 6, y - 8, 4, "#fff");
      star(x - 6, y + 9, 3, "#fff");
    }
  }
  if (comic) {
    sides(() => {
      star(w + 46, 60, 7, "#fff7d6");
      star(w + 38, 68, 3, "#fff");
      star(w + 26, -43, 4, "#fff7dc");
      star(38, neck + 54, 5, "#fff4da");
    });
  }
  for (const item of output) {
    if (bold && item.stroke !== "none" && item.width >= 0.8) {
      item.width *= 1.36;
      item.stroke = shadow(item.stroke, 0.51);
    }
    if (
      cel &&
      typeof item.fill === "object" &&
      item.group !== "mouth" &&
      item.group !== "ornaments"
    ) {
      const shades = item.fill.colors;
      item.fill = shades[Math.floor((shades.length - 1) / 2)];
    }
  }
  return output;
}
