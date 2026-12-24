// One parametric drawing program, shared by the offline pose compiler and live canvas.
function design(rig, p, back = false) {
  const a = rig.profile,
    commands = [],
    cartoon = a.style === "cartoon",
    real = a.style === "portrait";
  const mix = (c, d, t) =>
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(
          parseInt(c.slice(i, i + 2), 16) * (1 - t) +
            parseInt(d.slice(i, i + 2), 16) * t,
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  const light = (c, t) => mix(c, "#fff2dd", t),
    dark = (c, t) => mix(c, "#1b1229", t);
  const hair = a.hair,
    ink = dark(hair, 0.76),
    rim = dark(hair, 0.48),
    skin = light(a.skin, 0.17),
    rose = mix(a.skin, "#cc5d68", 0.35),
    cloth = a.cloth;
  const gradient = (from, to, ...colors) => ({ from, to, colors });
  const silk = gradient(
    -167,
    140,
    light(hair, 0.08),
    light(hair, 0.37),
    hair,
    dark(hair, 0.27),
    hair,
  );
  const flesh = gradient(-83, 142, rose, skin, light(skin, 0.28), skin),
    suit = gradient(163, 500, light(cloth, 0.17), cloth, dark(cloth, 0.37));
  let mirror = 1;
  function path(
    d,
    fill = "none",
    stroke = "none",
    width = 1,
    alpha = 1,
    clip = "",
  ) {
    commands.push({
      d,
      fill,
      stroke,
      width: width * (cartoon ? 1.42 : 1),
      alpha,
      mirror,
      clip,
    });
  }
  function oval(x, y, r, h, c, alpha = 1, clip = "") {
    path(
      `M${x - r} ${y}a${r} ${h} 0 1 0 ${2 * r} 0a${r} ${h} 0 1 0 ${-2 * r} 0`,
      c,
      "none",
      0,
      alpha,
      clip,
    );
  }
  function line(d, c, w = 1, alpha = 1) {
    path(d, "none", c, w, alpha);
  }
  function sides(fn) {
    for (mirror of [-1, 1]) fn(mirror);
    mirror = 1;
  }
  const len = a.long ? 416 : 115,
    swing = (p.hair || 0) * 16,
    faceWidth = 121 * a.width;
  const silhouette = `M0 -172 C112 -182 158 -105 152 5 Q150 ${len * 0.65} 182 ${len} Q105 ${len - 22} 86 ${len - 46} L92 ${len + 4} Q0 ${len - 33} -97 ${len + 2} L-91 ${len - 39} Q-120 ${len - 10} -178 ${len - 7} C-127 ${len * 0.52} -195 -70 -99 -139 Q-58 -173 0 -172Z`;
  path(silhouette, dark(hair, 0.4), ink, 2);
  if (a.scope === "full") {
    sides(() => {
      path(
        "M-4 453L108 444Q128 515 103 683L93 932L39 932L27 717Q-3 531 -4 453Z",
        gradient(483, 930, "#232339", "#4c485c", "#242034"),
        ink,
        2,
      );
      path(
        "M39 915Q68 928 94 911L102 949Q139 979 117 991Q84 1002 36 984Z",
        "#242033",
        ink,
        3,
      );
      line("M41 979Q96 997 121 980", "#b4a6ab", 4);
      line("M37 709L70 696M48 720L86 700", "#1a152c", 2, 0.4);
    });
  }
  if (a.scope !== "face")
    sides((side) => {
      const beat = side * (p.shoulder || 0) * 8;
      if (a.scope === "full") {
        path(
          "M185 524Q183 556 179 575Q180 594 187 569L188 561L190 613Q204 628 220 601Q229 568 215 527Z",
          flesh,
          rose,
          2,
        );
        line("M199 610L201 585M208 608L211 586", rose, 1.6);
      }
      path(
        `M112 195Q168 193 181 241Q${204 + beat} 331 229 536L173 545L117 351Z`,
        suit,
        dark(cloth, 0.63),
        2,
      );
      line(
        "M157 385Q194 409 206 396M167 401L191 418M172 518L224 510",
        dark(cloth, 0.44),
        3,
      );
      line("M172 526L222 519", light(cloth, 0.4), 2);
    });
  path(
    "M-44 80L-50 152Q-62 168 -137 191Q-96 305 0 305Q96 305 137 191Q62 168 50 152L44 80Z",
    gradient(104, 210, dark(rose, 0.18), skin),
    rose,
    1,
  );
  path("M-46 98L46 98L48 137Q-3 169 -48 131Z", rose, "none", 0, 0.53);
  if (a.choker) {
    line("M-49 145Q0 161 49 145", "#251e2c", 6);
    line("M-50 154Q0 185 50 154", "#251e2c", 3);
    oval(0, 170, 4, 5, "#f2c783");
  }
  path(
    "M-73 164Q0 239 73 164L138 191Q166 226 125 360L132 498Q0 537 -132 498L-125 360Q-166 226 -138 191Z",
    suit,
    dark(cloth, 0.55),
    2,
  );
  if (!back) {
    sides(() => {
      if (a.hood) {
        path(
          "M0 227C73 146 62 141 123 154Q174 184 119 220L10 256Z",
          light(cloth, 0.2),
          dark(cloth, 0.59),
          2,
        );
        line("M18 246L22 320", "#ede4d9", 3);
      } else if (a.jacket) {
        path(
          "M60 152L113 177L88 209L110 221L0 367L63 182Z",
          light(cloth, 0.26),
          dark(cloth, 0.48),
          1.5,
        );
        line("M100 222L23 325", light(cloth, 0.6), 1.4);
      }
      path(
        "M135 250Q121 330 101 373L124 347L117 470L95 494L130 483Z",
        dark(cloth, 0.4),
        "none",
        0,
        0.56,
      );
    });
    if (!a.hood && !a.jacket) {
      line("M-72 170Q0 246 72 170", dark(cloth, 0.25), 10);
      line("M-72 172Q0 247 72 172", light(cloth, 0.35), 2);
      path(
        "M65 249l4 12 12 4-12 4-4 13-4-13-12-4 12-4Z",
        light(a.accent || a.iris, 0.56),
      );
      line(
        "M-114 437Q-43 463 85 441M-92 453Q8 474 46 451",
        dark(cloth, 0.25),
        2,
        0.56,
      );
    }
    if (!a.hood && a.jacket) {
      for (const y of [382, 430, 478]) oval(0, y, 5, 5, "#e6c58b");
      line("M0 367V505", ink, 1.3);
      line("M52 300L111 291", light(cloth, 0.6), 3);
    }
  }
  if (back) {
    path(silhouette, silk, ink, 2);
    for (let i = -4; i <= 4; i++)
      line(
        `M${i * 12} -154Q${i * 43} -40 ${i * 35} ${len - 45}`,
        rim,
        1.3,
        0.48,
      );
    return commands;
  }
  sides(() => {
    oval(faceWidth - 2, 21, 21, 32, rose);
    oval(faceWidth, 20, 17, 26, skin);
    line(`M${faceWidth + 10} 12q-9 -15 -12 17`, rose, 2);
  });
  const chin = 132 + 5 * p.jaw;
  path(
    `M0 -145 C${faceWidth} -155 ${faceWidth + 24} -67 ${faceWidth - 5} 45 Q${faceWidth - 12} 86 14 ${chin - 4} Q0 ${chin + 3} -14 ${chin - 4} Q${12 - faceWidth} 86 ${5 - faceWidth} 45 C${-faceWidth - 24} -67 ${-faceWidth} -155 0 -145Z`,
    flesh,
    dark(rose, 0.38),
    1.8,
  );
  sides((side) => {
    const x = rig.span * 0.5,
      open = Math.max(0, 1 - p.lid - (side < 0 ? p.wink : 0) + 0.2 * p.wide),
      s = a.eyeSize * (real ? 0.69 : cartoon ? 1.09 : 1);
    const dx = side * p.lookX * 8,
      dy = p.lookY * 5,
      h = 22 * s * open,
      y = 3 + p.lid * 3,
      shade = dark(a.iris, 0.62);
    for (let k = 4; k > 0; k--)
      oval(x + 15, 36, 12 + k * 4, 4 + k * 2, "#ef777a", 0.055);
    for (let i = 0; i < 3; i++)
      line(`M${x + 13 + 6 * i} 31l-3 6`, rose, 1.4, 0.58);
    const brow = -42 - 10 * p.brow;
    path(
      `M${x - 32} ${brow + 4 + 6 * p.brow} Q${x} ${brow - 12} ${x + 35} ${brow + 1}Q${x} ${brow - 6} ${x - 32} ${brow + 8 + 6 * p.brow}`,
      rim,
      ink,
      0.8,
    );
    const left = x - 32 * s,
      right = x + 33 * s;
    const top = `M${left} ${y + 4} C${x - 18 * s} ${y - h * 1.43 + 1} ${x + 19 * s} ${y - h * 1.35} ${right} ${y - 5}`;
    const lid = top + `Q${x + 4} ${y + h * 1.93} ${left} ${y + 4}Z`;
    if (open > 0.095) {
      path(lid, gradient(-20, 14, "#baaac2", "#fffbf7", "#ffffff"));
      const px = x + dx,
        py = y + dy - 1,
        r = 19 * s;
      oval(
        px,
        py,
        r,
        r * 1.12,
        gradient(-17, 21, shade, a.iris, light(a.iris, 0.54)),
        1,
        lid,
      );
      oval(px, py - 2, r * 0.53, r * 0.75, shade, 0.95, lid);
      oval(px, py + 14, r * 0.55, 3.6, light(a.iris, 0.76), 0.58, lid);
      oval(px - side * r * 0.42, py - 9, r * 0.25, r * 0.21, "#fff", 0.98, lid);
      oval(px + side * r * 0.5, py + 6, 2.8, 2.8, "#fff", 0.9, lid);
      line(
        `M${x - 15} ${y + h * 0.85} Q${x + 10} ${y + h * 1.17} ${right - 6} ${y + 5}`,
        shade,
        1.1,
        0.74,
      );
      path(
        top + `l8 -9 -10 4 Q${x + 4} ${y - h * 1.73 - 8} ${left} ${y + 4}Z`,
        ink,
      );
      line(top, ink, 2.5);
      line(`M${right - 8} ${y - h * 0.55}l8 -9`, ink, 2);
    } else
      line(`M${left} 5Q${x} ${13 - 16 * p.smile} ${right} -1l5 -4`, ink, 4);
    if (a.glasses) {
      line(`M0 1L${x - 40} 1`, ink, 3);
      line(`M${x - 40} -15q40 -8 82 0q0 47 -41 45q-41 1 -41 -45Z`, ink, 3);
    }
  });
  oval(p.turn * 6, 43, 5, 3.4, rose, 0.58);
  line(`M${p.turn * 6} 40l1 3`, dark(rose, 0.23), 1.5);
  const mw =
      (real ? 25 : 19) * (1 + 0.33 * p.smile - 0.39 * p.round + 0.12 * p.jaw),
    cy = 78 - 7 * p.smile,
    ap = Math.max(0, p.jaw) * 24;
  const mouth = `M${-mw} ${cy}Q0 ${78 + 4 * p.smile - ap * 0.7} ${mw} ${cy}Q0 ${78 + 4 * p.smile + ap * 1.52} ${-mw} ${cy}Z`;
  path(mouth, "#622d41", "#663338", 1.8);
  if (ap > 1) {
    oval(0, 78 + ap * 0.63, mw * 0.84, ap * 0.36, "#e7818c", 1, mouth);
    oval(0, 73 - ap * 0.21, mw * 0.97, 5, "#fff5e7", 1, mouth);
  }
  line("M-5 88q5 2 10 0", light(skin, 0.8), 2, 0.7);
  const cut = a.long ? 358 : 95;
  sides((side) => {
    const tip = 122 + side * swing;
    path(
      `M89 -120 C169 -89 142 60 ${tip + 41} ${cut} Q${tip + 11} ${cut - 14} ${tip + 4} ${cut - 62} L${tip + 10} ${cut + 11} Q95 ${cut - 46} 109 10 Q115 -32 78 -75Z`,
      silk,
      rim,
      1.5,
    );
    line(`M128 -45Q118 123 ${tip + 11} ${cut - 25}`, rim, 1, 0.63);
    line(`M134 -57Q139 15 137 ${cut * 0.6}`, light(hair, 0.55), 2, 0.5);
    if (a.earrings) {
      oval(118, 47, 5, 5, "#f5d58a");
      line(`M118 50L${118 + swing * 0.26 * side} 76`, "#fce2a4", 2);
      oval(118 + swing * 0.26 * side, 78, 4, 8, "#ffe1ab");
    }
  });
  const sweep = 12 * a.sweep + swing * 0.35;
  const crown = a.fringe
    ? `M-144 -8 C-172 -217 150 -236 145 0 Q101 -29 83 -99 Q87 -61 106 -28 Q56 -48 45 -103 Q47 -57 65 -36 Q29 -42 25 -98 Q19 -36 ${-13 + sweep} -18 Q-4 -42 -13 -90 Q-21 -41 -60 -27 Q-45 -46 -48 -95 Q-61 -49 -103 -26 L-91 -72 Q-119 -28 -144 -8Z`
    : `M-144 12 C-167 -190 2 -188 32 -161 C121 -169 158 -85 145 -2 Q98 -73 39 -103 Q-42 -43 -105 -53Z`;
  path(crown, silk, rim, 1.8);
  for (let i = -4; i <= 4; i++) {
    const x = 27 * i;
    line(
      `M${x * 0.44 + 12} ${-160 + Math.abs(i) * 4} Q${x * 0.95} -139 ${x * 1.09} ${-86 + Math.abs(i) * 4}`,
      rim,
      1.2,
      0.48,
    );
    path(
      `M${x - 8} ${-113 + Math.abs(i) * 4}l18 -6 -7 10 -16 4Z`,
      "#fff8ea",
      "none",
      0,
      0.24,
    );
  }
  return commands;
}
if (typeof module !== "undefined") module.exports = design;
