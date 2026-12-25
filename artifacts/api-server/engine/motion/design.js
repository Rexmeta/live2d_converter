// One parametric drawing program, shared by the offline pose compiler and live canvas.
function design(rig, p, back = false, subset = "all") {
  const a = rig.profile,
    f = a.fit,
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
    suit = gradient(163, 500, light(cloth, a.sheen), cloth, dark(cloth, 0.37));
  let mirror = 1,
    body = false;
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
      body,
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
  const len = a.long ? a.length : 102,
    swing = (p.hair || 0) * 16,
    faceWidth = 121 * a.width;
  const cropped = !a.long && !a.fringe;
  const silhouette = cropped
    ? `M-109 44Q-178 -164 -12 -173Q162 -180 119 49L87 21L-95 14Z`
    : `M0 -172 C112 -182 158 -105 152 5 Q150 ${len * 0.65} 182 ${len} Q105 ${len - 22} 86 ${len - 46} L92 ${len + 4} Q0 ${len - 33} -97 ${len + 2} L-91 ${len - 39} Q-120 ${len - 10} -178 ${len - 7} C-127 ${len * 0.52} -195 -70 -99 -139 Q-58 -173 0 -172Z`;
  path(silhouette, dark(hair, 0.4), ink, 2);
  // The neck seam is invariant. All garment and limb coordinates share it.
  if (subset === "legs") commands.length = 0;
  const waist = 136 * a.waist,
    cuff = 211 + 10 * (a.legs - 1);
  const suitEdge = dark(cloth, 0.58),
    glint = light(cloth, a.sheen + 0.13);
  body = true;
  if (a.scope === "full")
    sides(() => {
      const shoe = a.shoes,
        pants = a.pants,
        k = 39 * a.legs,
        ankle = 26 * a.legs;
      const boot = gradient(
        910,
        994,
        light(shoe, 0.33),
        shoe,
        dark(shoe, 0.39),
      );
      path(
        `M${66 - ankle} 908 L${66 + ankle} 908 Q95 945 115 958 Q141 977 119 990 Q82 1000 34 984Z`,
        boot,
        ink,
        2,
      );
      path(
        "M35 976 Q94 996 126 977 L123 989 Q83 1002 34 985Z",
        light(shoe, 0.37),
        ink,
        1.2,
      );
      if (a.denim) {
        path(
          "M36 967Q65 980 85 955L94 961Q79 981 37 977Z",
          light(shoe, 0.66),
          dark(shoe, 0.29),
          1.5,
        );
        line("M36 982Q91 998 124 985", light(shoe, 0.8), 5);
      } else {
        path("M51 948Q70 964 91 944L95 954Q66 970 51 948Z", dark(shoe, 0.33));
        line("M86 965q13 -8 27 -2", light(shoe, 0.65), 2);
      }
      for (let j = 0; j < (a.denim ? 4 : 2); j++)
        line(`M${60 + j * 4} ${940 + j * 7}l31 -5`, light(shoe, 0.58), 2);
      line("M85 965Q106 957 118 966", light(shoe, 0.4), 2);
      const edge = dark(pants, 0.6),
        seam = light(pants, a.denim ? 0.52 : 0.2);
      path(
        `M-2 427L111 421Q${136 + k * 0.3} 486 ${66 + k} 671 Q${67 + k} 706 ${70 + k} 742 L${66 + ankle + 4} 922 Q66 936 ${62 - ankle} 922 L${63 - k} 725 Q${69 - k} 691 ${62 - k} 667 Q-2 519 -2 504Z`,
        gradient(
          442,
          927,
          dark(pants, 0.36),
          light(pants, a.denim ? 0.2 : 0.08),
          pants,
          light(pants, 0.1),
          dark(pants, 0.25),
        ),
        edge,
        2,
      );
      path(
        `M${57 - k} 635 L${62 - k} 718 L${62 - ankle} 922 L${75 - ankle} 919 Q48 775 ${57 - k} 635`,
        edge,
        "none",
        0,
        0.5,
      );
      line(
        `M112 495Q${57 + k} 662 ${65 + k} 749L${63 + ankle} 919M${62 - ankle} 912Q69 922 ${70 + ankle} 912`,
        seam,
        1.5,
      );
      if (!a.denim) line("M65 516L62 675M64 722L68 908", edge, 1.4, 0.57);
      line(
        `M${65 - k} 697l45 -11 M${68 - k} 708l27 -10 M${71 + ankle} 903l-34 -12`,
        edge,
        2,
        0.6,
      );
    });
  if (a.skirt && a.scope === "full") {
    path(
      f?.lower.length === 16
        ? curve([
            [-110, 410],
            [110, 410],
            ...f.lower.slice(0, 9).map((w, i) => [w, 450 + i * 23]),
            [0, 657],
            ...f.lower
              .slice(0, 9)
              .map((w, i) => [-w, 450 + i * 23])
              .reverse(),
          ])
        : "M-110 410Q-117 534 -134 635 Q0 665 134 635 Q117 534 110 410Z",
      gradient(410, 654, cloth, a.pants, dark(a.pants, 0.29)),
      ink,
      2,
    );
    for (let i = -4; i <= 4; i++)
      path(
        `M${i * 22} 473L${i * 28} ${651 - i * i * 0.69}l-12 -2Z`,
        dark(a.pants, 0.48),
      );
  }
  if (subset === "legs") return commands;
  sides(() => {
    const x = cuff,
      e = 201 + 9 * (a.legs - 1);
    // Tapered wrist, separate thumb and four overlapping rounded digits.
    for (let j = 3; j >= 0; j--) {
      const fx = x - 15 + j * 9,
        tip = [608, 615, 610, 599][j];
      path(
        `M${fx} 562 Q${fx + 2} ${tip + 7} ${fx + 8} ${tip} Q${fx + 13} ${tip - 1} ${fx + 10} 557Z`,
        skin,
        dark(rose, 0.2),
        1.2,
      );
    }
    path(
      `M${x - 16} 523 q0 22 -13 45 q-6 27 6 13 l9 -17 q18 13 38 7 l-6 -48Z`,
      gradient(527, 575, rose, skin),
      dark(rose, 0.2),
      1.5,
    );
    line(`M${x - 14} 564q8 -6 9 -14`, rose, 1.2);
    path(
      `M110 188Q170 185 191 233L${e + 36} 369Q${e + 39} 383 ${x + 27} 539L${x - 25} 546 Q${e - 34} 418 ${e - 35} 369L118 247Z`,
      suit,
      suitEdge,
      2,
    );
    path(
      `M${e - 32} 342l42 44 -26 -7 25 29 -30 -12Z`,
      suitEdge,
      "none",
      0,
      0.62,
    );
    line(`M${e - 18} 393l35 13 M${x - 26} 520l51 -7`, glint, 2);
    line(`M${x - 24} 530l49 -7`, suitEdge, 2);
    oval(x + 13, 532, 3, 3, glint);
  });
  body = false;
  path(
    "M-44 80L-50 152Q-62 168 -137 191Q-96 305 0 305Q96 305 137 191Q62 168 50 152L44 80Z",
    gradient(104, 210, dark(rose, 0.18), skin),
    rose,
    1,
  );
  path("M-46 98L46 98L48 137Q-3 169 -48 131Z", rose, "none", 0, 0.53);
  path(
    `M-50 158L${-95 * a.build} 184L0 248L${95 * a.build} 184L50 158Q0 181 -50 158`,
    skin,
  );
  if (a.choker && !back) {
    line("M-49 145Q0 161 49 145", "#251e2c", 6);
    if (a.rings !== 1) line("M-50 160Q0 182 50 160", "#251e2c", 4);
  }
  body = true;
  const torso = `M-73 164Q0 239 73 164L138 191Q157 226 ${waist} 360L132 476Q0 501 -132 476L${-waist} 360Q-157 226 -138 191Z`;
  function curve(points) {
    let d = `M${points[0].join(" ")}`;
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i],
        [u, v] = points[i + 1];
      d += `Q${x} ${y} ${(x + u) / 2} ${(y + v) / 2}`;
    }
    return d + `L${points.at(-1).join(" ")}Z`;
  }
  if (f?.garment.length === 17) {
    const seam = (side) =>
      f.garment.map((r, i) => [side * r[+(side > 0)], 190 + 18 * i]);
    path(
      curve([
        [0, 210],
        [78, 163],
        ...seam(1),
        [0, 495],
        ...seam(-1).reverse(),
        [-78, 163],
      ]),
      gradient(190, 478, ...f.trim),
      suitEdge,
      2,
    );
  } else path(torso, suit, dark(cloth, 0.55), 2);
  if (!back) {
    if (a.openCoat && a.jacket && !a.hood) {
      path("M-52 185Q0 220 52 185L62 481Q0 490 -62 481Z", a.bib, suitEdge, 2);
      sides(() => {
        path("M49 157L114 187L72 237L50 174Z", glint, suitEdge, 1.5);
        path("M73 256H121L117 303L95 313L75 304Z", cloth, glint, 2);
        line("M73 268H120 M66 235L71 472", glint, 2);
        for (let y = 256; y < 470; y += 52) oval(65, y, 3, 3, "#e1d6be");
      });
    } else if (a.jacket && !a.hood) {
      path("M-66 168Q0 222 66 168L0 364Z", light(a.bib, 0.58));
      path(
        "M-14 201L14 201L7 219L18 301L0 351L-18 301L-7 219Z",
        dark(cloth, 0.36),
      );
    }
    sides(() => {
      if (a.hood) {
        path(
          "M0 227C73 146 62 141 123 154Q174 184 119 220L10 256Z",
          light(cloth, 0.2),
          dark(cloth, 0.59),
          2,
        );
        line("M18 246L22 320", "#ede4d9", 3);
      } else if (a.jacket && !a.openCoat) {
        path(
          "M60 152L113 177L88 209L110 221L0 367L63 182Z",
          light(cloth, 0.26),
          dark(cloth, 0.48),
          1.5,
        );
        line("M100 222L23 325", light(cloth, 0.6), 1.4);
      }
      path(
        `M135 250Q${waist - 18} 330 ${waist - 21} 373L${waist} 347L127 468L95 477L130 470Z`,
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
    if (!a.hood && a.jacket && !a.openCoat) {
      for (const y of [382, 422, 462]) oval(0, y, 5, 5, "#e6c58b");
      line("M0 367V488", ink, 1.3);
      line("M52 300L111 291", light(cloth, 0.6), 3);
    }
  }
  body = false;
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
  const cheek = faceWidth * (0.56 + a.jawWidth * 0.72),
    point = 5 + 32 * (a.jawWidth - 0.34);
  const chin = 132 + 5 * p.jaw;
  path(
    f
      ? curve([
          [0, -101],
          [faceWidth, -104],
          ...f.jaw[1].map((x, i) => [
            x,
            (i * 0.96 * (f.chin + 6 * p.jaw)) / 18,
          ]),
          [0, f.chin + 7 * p.jaw],
          ...f.jaw[0]
            .map((x, i) => [-x, (i * 0.96 * (f.chin + 6 * p.jaw)) / 18])
            .reverse(),
          [-faceWidth, -104],
        ])
      : `M0 -145 C${faceWidth} -155 ${faceWidth + 24} -67 ${faceWidth - 5} 45 Q${cheek} 81 ${point} ${chin - 4} Q0 ${chin + 3} ${-point} ${chin - 4} Q${-cheek} 81 ${5 - faceWidth} 45 C${-faceWidth - 24} -67 ${-faceWidth} -155 0 -145Z`,
    flesh,
    dark(rose, 0.38),
    1.8,
  );
  sides((side) => {
    const eye = f?.eyes[+(side > 0)],
      x = eye ? eye[0] : rig.span * 0.5,
      open =
        Math.max(0, 1 - p.lid - (side < 0 ? p.wink : 0)) * (1 + 0.17 * p.wide),
      s = eye ? eye[2] / 32 : a.eyeSize * (real ? 0.69 : cartoon ? 1.09 : 1);
    const dx = side * p.lookX * 8,
      dy = p.lookY * 5,
      h = eye ? eye[3] * open : 24 * s * open * a.eyeAspect,
      y = (eye ? eye[1] : 3) + p.lid * 3,
      shade = dark(a.iris, 0.62);
    for (let k = 4; k > 0; k--)
      oval(x + 15, 36, 12 + k * 4, 4 + k * 2, "#ef777a", 0.055);
    for (let i = 0; i < 3; i++)
      line(`M${x + 13 + 6 * i} 31l-3 6`, rose, 1.4, 0.58);
    const brow = -42 - 10 * p.brow;
    if (f) {
      const linePoints = f.brow[+(side > 0)].map((v, i) => [
        x - 28 + i * 7,
        v - (real ? 2 : 12) - p.brow * 10,
      ]);
      path(
        curve([
          ...linePoints,
          ...linePoints.map(([x, y], i) => [x, y + 5 - i * 0.4]).reverse(),
        ]),
        rim,
        ink,
        0.8,
      );
    } else
      path(
        `M${x - 32} ${brow + 4 + 6 * p.brow} Q${x} ${brow - 12} ${x + 35} ${brow + 1}Q${x} ${brow - 6} ${x - 32} ${brow + 8 + 6 * p.brow}`,
        rim,
        ink,
        0.8,
      );
    const left = x - 32 * s,
      right = x + 33 * s;
    const top = `M${left} ${y + 4} C${x - 18 * s} ${y - h * 1.43 + 1} ${x + 19 * s} ${y - h * 1.35} ${right} ${y - 3 - (eye ? eye[4] : a.tilt)}`;
    const lid = top + `Q${x + 4} ${y + h * 1.93} ${left} ${y + 4}Z`;
    if (open > 0.095) {
      path(lid, gradient(-20, 14, "#baaac2", "#fffbf7", "#ffffff"));
      const px = x + dx,
        py = y + dy - 1,
        r = eye && real ? Math.min(12, eye[2] * 0.52) : 21 * s;
      oval(
        px,
        py,
        r,
        r * 1.12,
        gradient(
          -17,
          21,
          shade,
          a.iris,
          mix(a.iris, light(a.iris, 0.47), 0.64),
        ),
        1,
        lid,
      );
      oval(
        px,
        py - 2,
        r * (real ? 0.43 : 0.2),
        r * (real ? 0.6 : 0.21),
        shade,
        0.95,
        lid,
      );
      oval(px, py + 14, r * 0.55, 3.6, mix(a.iris, "#ffbdd6", 0.74), 0.58, lid);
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
      if (!real)
        for (let j = 0; j < 4; j++)
          line(
            `M${right - 4 * j} ${y - 6 - h * j * 0.12 - a.tilt}q${9 + j} -3 ${14 - j} ${-8 - j * 3}`,
            ink,
            1.4,
          );
      oval(
        px + side * r * 0.36,
        py - r * 0.31,
        r * 0.16,
        r * 0.16,
        "#fff9f7",
        0.89,
        lid,
      );
      line(`M${right - 8} ${y - h * 0.55}l8 -9`, ink, 2);
    } else
      line(
        `M${left} ${eye ? y : 5}Q${x} ${(eye ? y + 8 : 13) - 16 * p.smile} ${right} ${eye ? y - eye[4] : -1}l5 -4`,
        ink,
        4,
      );
    if (a.glasses) {
      line(`M0 1L${x - 40} 1`, ink, 3);
      line(`M${x - 40} -15q40 -8 82 0q0 47 -41 45q-41 1 -41 -45Z`, ink, 3);
    }
  });
  if (f) {
    const n = f.nose,
      r = f.nr;
    line(
      `M${-r * 0.28} ${n * 0.35}Q${-r * 0.36} ${n * 0.75} ${-r} ${n}Q0 ${n + r * 0.38} ${r} ${n - 1}`,
      dark(rose, 0.3),
      1.7,
      0.71,
    );
    sides(() => oval(0.56 * r, n, r * 0.22, 1.7, dark(rose, 0.51), 0.65));
  } else {
    oval(p.turn * 6, 43, 5, 3.4, rose, 0.58);
    line(`M${p.turn * 6} 40l1 3`, dark(rose, 0.23), 1.5);
  }
  const base = f ? f.mouth : 78;
  const mw =
      ((f ? f.lip : a.mouth) + 6 * p.jaw) *
      (1 + 0.33 * p.smile - 0.39 * p.round + 0.12 * p.jaw),
    cy = base - 7 * p.smile,
    ap = Math.max(0, p.jaw) * 24;
  const mouth = `M${-mw} ${cy}Q0 ${base + 4 * p.smile - ap * 0.7} ${mw} ${cy}Q0 ${base + 4 * p.smile + ap * 1.52} ${-mw} ${cy}Z`;
  if (f && !real) oval(0, base, mw, 2, f.lipColor, 0.65);
  if (real) oval(0, base + 1, mw, 4, f ? f.lipColor : rose, 0.62);
  path(mouth, "#622d41", "#663338", 1.8);
  if (ap > 1) {
    oval(0, base + ap * 0.63, mw * 0.84, ap * 0.36, "#e7818c", 1, mouth);
    oval(0, base - 5 - ap * 0.21, mw * 0.97, 5, "#fff5e7", 1, mouth);
  }
  line(`M-5 ${base + 10}q5 2 10 0`, light(skin, 0.8), 2, 0.7);
  const cut = a.long ? len * 0.9 : 65 + 24 * a.width;
  sides((side) => {
    if (cropped) {
      path(
        `M${faceWidth - 10} 9Q${faceWidth + 45} -94 70 -132L${faceWidth - 25} -65Z`,
        silk,
        rim,
        1.2,
      );
    }
    const tip = faceWidth + side * swing,
      ear = faceWidth - 3;
    const expose =
      a.earrings && (a.studs[side < 0 ? 0 : 1] || !a.studs.some(Boolean));
    const inner = expose ? ear + 16 : faceWidth - 19;
    if (!cropped) {
      path(
        `M81 -128 C169 -89 142 60 ${tip + 41} ${cut} Q${tip + 11} ${cut - 14} ${tip + 4} ${cut - 62} L${tip + 10} ${cut + 11} Q${inner - 12} ${cut * 0.57} ${inner} 10 Q115 -32 78 -75Z`,
        silk,
        rim,
        1.5,
      );
      for (let i = 1; i < 4; i++)
        line(
          `M${113 + i * 7} -65 Q${inner + i * 6} ${cut * 0.38} ${tip + i * 7} ${cut - 36 + i * 5}`,
          i === 2 ? light(hair, 0.46) : rim,
          i === 2 ? 2 : 1,
          0.7,
        );
    }
    if (expose) {
      path(`M${ear - 6} 58q45 -21 25 -62q-10 -9 -18 9`, skin, rim, 1.4);
      line(`M${ear + 4} 36q18 -10 15 -28l-10 8`, rose, 2);
      const silver = gradient(
        34,
        78,
        "#fff9ed",
        "#99949c",
        "#eee9dc",
        "#605a69",
      );
      for (let j = 0; j < Math.min(4, a.studs[side < 0 ? 0 : 1]); j++) {
        oval(ear + 6 + 5 * j, 46 - j * 5, 3.6, 3.6, ink);
        oval(ear + 6 + 5 * j, 45 - j * 5, 2.9, 2.9, silver);
      }
      path(
        `M${ear - 3} 54q-1 -5 3 -3l${4 + swing * 0.19 * side} 20q-2 10 -5 2Z`,
        silver,
        ink,
        1,
      );
    }
  });
  const sweep = 36 * a.sweep + swing * 0.28;
  const crown = `M-144 10 C-166 -215 154 -238 145 0 Q94 -82 ${-sweep} -101 Q-100 -63 -144 10Z`;
  if (f) {
    const top = f.crown.map((y, i) => [
        6 * i - 120,
        y + 25 * Math.pow((i - 20) / 20, 4),
      ]),
      bottom = f.fringe.map((y, i) => [6 * i - 120 + swing * 0.26, y]);
    path(
      curve([
        [-139, -6],
        [-143, -102],
        ...top,
        [143, -102],
        [139, -6],
        ...bottom.reverse(),
      ]),
      silk,
      rim,
      1.5,
    );
    for (let i = 1; i < 40; i += 2)
      line(
        `M${6 * i - 120} ${top[i][1] + 8}q${sweep * 0.45} 26 ${swing * 0.26} ${f.fringe[i] - top[i][1] - 12}`,
        i % 4 === 1 ? rim : light(hair, 0.53),
        1.5,
        0.48,
      );
    for (const [x, y, w, h, c] of f.gems) {
      oval(x, y, w, h, c);
      oval(x - w * 0.28, y - h * 0.29, w * 0.32, h * 0.23, light(c, 0.74));
    }
    return commands;
  }
  path(crown, silk, rim, 1.5);
  if (!a.fringe) {
    path(
      `M-134 -14Q-160 -130 ${sweep} -159Q104 -201 137 -37Q84 -107 ${sweep} -95Q-98 -71 -134 -14`,
      silk,
      rim,
      2,
    );
    for (let i = 0; i < 7; i++)
      line(
        `M${sweep + 8 * i} ${-155 + 6 * i}Q${-81 + i * 4} ${-147 + 8 * i} -122 ${-45 + 3 * i}`,
        i % 2 ? rim : light(hair, 0.38),
        1.8,
        0.51,
      );
  } else
    for (let i = -3; i <= 3; i++) {
      const root = i * 25 - sweep * 0.6,
        end = i * 32 + sweep * 0.8 + 9;
      const start = -132 + Math.abs(i) * 13,
        tip = a.fringe
          ? -49 + 60 * a.tips[i + 3] - Math.abs(i) * 4
          : -88 + Math.abs(i) * 14;
      path(
        `M${root - 26} ${start + 8} Q${root - 17} -81 ${end - 18} ${tip - 9} Q${end + 11} ${tip - 23} ${root + 25} ${start}Z`,
        silk,
      );
      path(
        `M${root + 19} ${start + 2} Q${root + 12} -65 ${end - 18} ${tip - 9} Q${end + 14} ${tip - 29} ${root + 19} ${start + 2}`,
        rim,
        "none",
        0,
        0.39,
      );
      line(
        `M${root + 26} ${start + 16} Q${root + 14} -68 ${end - 18} ${tip - 9} Q${end - 4} ${tip - 38} ${root - 14} ${start + 19}`,
        rim,
        1.1,
        0.87,
      );
      line(
        `M${root} ${start + 14}Q${root + 2} -102 ${end - 10} ${tip - 32}`,
        light(hair, 0.5),
        2,
        0.58,
      );
    }
  return commands;
}
if (typeof module !== "undefined") module.exports = design;
