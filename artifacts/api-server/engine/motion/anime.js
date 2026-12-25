// Japanese animation ink, highlights and two-tone shadows. The paths run
// in the same upright face coordinates for the SVG preview and live canvas.
function animeBrush({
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
  profile,
  path,
  line,
  oval,
  curve,
  sides,
  blend,
  shadow,
  light,
  gradient,
}) {
  const a = h.width,
    top = crownY;
  const outline = blend(hair, "#35223e", 0.69),
    shade = blend(hair, "#403359", 0.44);
  const mid = blend(hair, "#efa391", 0.13),
    bounce = blend(hair, "#a49ae9", 0.36);
  const rim = light(hair, 0.78),
    flash = light(hair, 0.91);
  const silk = gradient(
    top,
    46,
    light(hair, 0.35),
    mid,
    light(hair, 0.17),
    hair,
    blend(shade, hair, 0.46),
  );
  const lower = gradient(
    -100,
    chin + 136,
    light(hair, 0.22),
    hair,
    shade,
    bounce,
    light(hair, 0.16),
  );
  const eyeLine = blend(outline, "#230f28", 0.77);

  function eye(e, open) {
    const { x, y, w: r, h: t, iris } = e,
      s = Math.sign(x);
    const v = t * open * (1 + 0.11 * p.wide);
    const low = y + t * 0.24 * (1 - open),
      smile = t * (0.42 - 0.92 * p.smile) * (1 - open);
    const tilt = (e.tilt * 0.57 - 2.6) * open,
      left = low - s * tilt,
      right = low + s * tilt;
    // Both cubics share corners. As the lid closes the thickness of the
    // aperture goes to zero without changing the shape of the pupil.
    const high = low + smile - v * 1.41;
    const u = x - r,
      z = x + r;
    const arc = (off) =>
      `M${u} ${left}C${x - r * 0.8} ${high + off - s * tilt} ${x + r * 0.8} ${high + off + s * tilt} ${z} ${right}`;
    const lid = arc(0),
      base = low + smile + v * 1.32;
    const aperture =
      lid +
      `C${x + r * 0.81} ${base + s * tilt} ${x - r * 0.81} ${base - s * tilt} ${u} ${left}Z`;
    if (v > 0.22) {
      path(
        aperture,
        gradient(y - t, y + t, "#baa5be", "#f4edf9", "#fff", "#fff8f3"),
      );
      const ix = x + p.lookX * r * 0.29 + p.turn * 1.4,
        iy = y + p.lookY * t * 0.3;
      const ir = Math.min(e.radius * 1.09, r * 0.88),
        ih = Math.max(ir * 1.04, t * 1.06);
      const dark = shadow(iris, 0.84),
        hue = blend(iris, e.light, 0.45);
      const cool = blend(hue, "#6284fa", 0.52),
        lowerLight = blend(e.light, "#aaf8ff", 0.64);
      const pearl = blend(e.light, "#ffd3e9", 0.76);
      function dot(dx, dy, rx, ry, col, alpha = 1) {
        path(
          oval(ix + dx * ir, iy + dy * ih, ir * rx, ih * ry),
          col,
          "none",
          0,
          alpha,
          aperture,
        );
      }
      path(
        oval(ix, iy, ir, ih),
        gradient(
          iy - ih,
          iy + ih,
          dark,
          shadow(iris, 0.75),
          iris,
          cool,
          lowerLight,
          pearl,
        ),
        dark,
        1.3,
        1,
        aperture,
      );
      // Iris crescents follow the gaze. The lid shadow stays on the face.
      path(
        `M${ix - ir * 0.88} ${iy} Q${ix} ${iy + ih * 0.47} ${ix + ir * 0.88} ${iy}
       C${ix + ir * 0.73} ${iy + ih * 1.04} ${ix - ir * 0.73} ${iy + ih * 1.04} ${ix - ir * 0.88} ${iy}Z`,
        lowerLight,
        "none",
        0,
        0.6,
        aperture,
      );
      for (let i = 0; i < 12; i++) {
        const theta = 0.25 + i * 0.24,
          dx = ir * Math.cos(theta),
          dy = ih * Math.sin(theta),
          q = 0.47 + 0.09 * Math.cos(i * 4);
        line(
          `M${ix + q * dx} ${iy + q * dy}L${ix + 0.88 * dx} ${iy + 0.88 * dy}`,
          i % 3 ? pearl : iris,
          0.81,
          0.67,
          aperture,
        );
      }
      dot(
        0,
        -0.09,
        0.43,
        0.58,
        gradient(
          iy - ih * 0.7,
          iy + ih * 0.5,
          dark,
          iris,
          blend(iris, cool, 0.5),
        ),
      );
      dot(0, -0.12, 0.26, 0.39, dark, 0.79);
      dot(0.03, 0.63, 0.45, 0.21, "#fff1e7", 0.57);
      line(arc(8), dark, 11, 0.23, aperture);
      dot(-0.46, -0.43, 0.4, 0.31, "#e2eeff", 0.23);
      dot(-0.47, -0.43, 0.26, 0.21, "#fff");
      dot(0.38, -0.59, 0.128, 0.105, "#fff");
      dot(0.51, 0.31, 0.13, 0.105, "#fff");
      dot(-0.61, 0.41, 0.084, 0.072, "#f7ffff");
      dot(-0.41, 0.54, 0.062, 0.054, "#fff");
      line(
        `M${x + s * r * 0.94} ${low + tilt} Q${x + s * r * 0.87} ${base * 0.85 + tilt} ${x + s * r * 0.28} ${low + v * 0.96}`,
        blend(iris, "#97394d", 0.45),
        0.96,
        0.8,
      );
    }
    const corner = x + s * r,
      cy = low + tilt;
    const thick = 2.6 + open * 3.5;
    const inner = x - s * r;
    path(
      `M${inner} ${low - tilt} C${x - s * r * 0.78} ${high - tilt} ${x + s * r * 0.79} ${high + tilt} ${corner} ${cy}
        L${corner + s * 4} ${cy - 3} C${x + s * r * 0.91} ${high + tilt - thick - 3} ${x - s * r * 0.76} ${high - tilt - thick} ${inner} ${low - tilt}Z`,
      eyeLine,
      eyeLine,
      0.68,
    );
    line(lid, eyeLine, 1.05);
    for (let k = 0; k < 2; k++) {
      const px = corner - s * (1 + k * 3),
        py = cy - open * (4 + 5 * k);
      path(
        `M${px - s * 4} ${py - 4}q${s * 6} 1 ${s * (10 - k)} ${-4 - k}Q${px + s * 4} ${py + 1} ${px} ${py + 2}Z`,
        eyeLine,
      );
    }
    if (open > 0.45) line(arc(-9), blend(edge, ink, 0.3), 0.83, 0.63);
  }

  function back() {
    sides((s) => {
      const i = +(s > 0),
        end = length(i),
        drift = s * sway;
      const span = h.widths[i],
        tied = h.tied[i] && end > 47;
      const outer = tied ? Math.max(w + 8, span - 57) : span;
      const bg = `M-3 -127 Q${w + 20} -159 ${outer} 0 C${outer - 14} ${end * 0.53} ${outer + drift + 6} ${end * 0.77} ${outer + drift - 14} ${end} Q${w * 0.45} ${end - 22} -3 ${end - 11}Z`;
      path(
        bg,
        gradient(top, end, hair, shade, shadow(hair, 0.56), bounce),
        outline,
        1,
      );
      if (end < 47) return;
      const x = tied ? Math.max(span, w + 54) : outer;
      const n = tied ? 4 : 3;
      for (let k = 0; k < n; k++) {
        const root = tied ? w - 3 : w * 0.75,
          u = x - 10 * k + Math.sin(k * 4.7 + s) * 3,
          bend = drift * (1.21 - k * 0.15);
        const tip = u + bend - 15 + 13 * Math.sin(k * 2.5 + s),
          y = end * (0.98 + 0.13 * Math.sin(k * 2.2 + 0.74));
        const bow = tied ? 22 : 8;
        const cut = `M${root} -117 C${u + bow} -116 ${u - 32} ${y * 0.17} ${u + bend} ${y * 0.52}
          C${u + bow + bend} ${y * 0.78} ${tip - 15} ${y * 0.88} ${tip} ${y}
          C${tip - 34} ${y * 0.76} ${u - 17 + bend} ${y * 0.72} ${u - 27 + bend} ${y * 0.58}
          C${u - 56} ${y * 0.24} ${u - 7} -60 ${root - 14} -89Z`;
        path(cut, lower, outline, 1);
        path(
          `M${u - 4} -89 Q${u - 5} 25 ${u - 20 + bend} ${y * 0.5}Q${u + 7 + bend} ${y * 0.71} ${tip} ${y} L${tip - 72} ${y} L${u - 67} -110Z`,
          shade,
          "none",
          0,
          0.79,
          cut,
        );
        line(
          `M${root} -114 C${u + 16} -115 ${u - 31} ${y * 0.19} ${u + bend - 2} ${y * 0.53}`,
          rim,
          1.52,
          0.53,
          cut,
        );
        path(
          `M${u + bend - 23} ${y * 0.58}q14 1 25 -8l2 5 -7 1 -3 5 -2 -4 -12 6Z`,
          flash,
          "none",
          0,
          0.4,
          cut,
        );
        line(
          `M${u + bend - 17} ${y * 0.48} C${u + 17 + bend} ${y * 0.8} ${tip - 28} ${y * 0.87} ${tip + 3} ${y + 3}`,
          outline,
          0.76,
          0.88,
        );
      }
      line(
        `M${w} -111 C${x + 36} -102 ${x - 36} ${end * 0.19} ${x + drift + 4} ${end * 0.53} Q${x + drift + 26} ${end * 0.84} ${x + drift - 21} ${end * 0.94}`,
        outline,
        0.89,
      );
    });
  }

  function sideLocks() {
    sides((s) => {
      const i = +(s > 0),
        end = Math.min(length(i), chin + 145),
        d = s * sway;
      const inner = Math.max(eyes[i].w + eyes[i].x * s + 12, a - 14);
      if (end < 48) {
        path(
          `M${a - 26} -110 Q${a + 33} -35 ${inner} ${end - 14} Q${inner + 2} -35 ${a - 41} -74Z`,
          silk,
          outline,
          1,
        );
        return;
      }
      for (let k = 0; k < 3; k++) {
        const u = inner + 18 - 8 * k,
          x = u + d * (0.8 + 0.13 * k) - 16 + k * 2,
          y = end * (0.71 + 0.14 * k);
        const lock = `M${a - 31} -131 Q${u + 33} -66 ${u + 9} ${y * 0.47} Q${u + 3 + d} ${y * 0.87} ${x} ${y}
          Q${u + 1 + d * 0.7} ${y * 0.62} ${u} ${y * 0.32} Q${u - 4} -44 ${a - 37} -69Z`;
        path(lock, lower, outline, 0.89);
        path(
          `M${u - 6} -62 L${u + 16} -15 Q${u + 6} ${y * 0.54} ${x} ${y} L${x - 31} ${y}Z`,
          shade,
          "none",
          0,
          0.49,
          lock,
        );
        line(
          `M${u + 6} -57 Q${u + 24} ${y * 0.32} ${x} ${y}`,
          rim,
          1.64,
          0.58,
          lock,
        );
      }
      line(
        `M${inner + 4} -34 C${inner + 23} ${end * 0.55} ${inner - 35 + d} ${end * 0.68} ${inner - 13 + d} ${end + 4}`,
        outline,
        0.8,
      );
    });
  }

  // Each lock ends on the extracted fringe, with the lash envelope taking
  // priority over the original pose. The scalp behind it is a continuous fill.
  function fringe(cheek, topPts, bottom) {
    const sweep = profile.sweep || 0;
    const part = bottom.reduce(
      (best, pt) => (Math.abs(pt[0]) < a * 0.64 && pt[1] < best[1] ? pt : best),
      bottom[22],
    )[0];
    const root = part * 0.8 - sweep * 3;
    const backing = bottom.map(([x, y]) => [x, Math.max(top + 15, y - 14)]);
    const shell =
      curve([
        [-a - 2, 3],
        [-a - 23, -75],
        ...topPts,
        [a + 21, -70],
        [a + 2, 3],
        ...backing.slice().reverse(),
      ]) + "Z";
    path(shell, silk, outline, 1.2);
    const stripe = gradient(
      top,
      -23,
      light(hair, 0.41),
      mid,
      light(hair, 0.23),
      hair,
      blend(hair, shade, 0.34),
    );
    const locks = [];
    const count = 9;
    for (let i = 0; i < count; i++) {
      const k = Math.round(((i + 0.5) * (bottom.length - 1)) / count);
      const [x, y] = bottom[k],
        side = x < part ? -1 : 1;
      const u = root + (x - root) * 0.17,
        dx = x - u;
      const first = u + dx * (0.39 + 0.15 * Math.sin(i * 2)) - sweep * 15;
      const bend =
        x -
        side * (14 + 7 * Math.sin(i * 2.4)) -
        sweep * 15 +
        Math.sin(i * 2.2) * 4;
      const start = top + 7 + Math.abs(x / a) * 13;
      const end = y - Math.sin(i * 1.7) ** 2 * 6;
      const m = start + (end - start) * 0.56;
      const b = 15 + 5 * Math.sin(i * 2.46);
      const lock = `M${u} ${start}
        C${first - b} ${start + 14} ${bend - b - 5} ${m + 12} ${x} ${end}
        C${bend + b + 5} ${m + 10} ${first + b} ${start + 7} ${u} ${start}Z`;
      const edgePath = `M${u} ${start} C${first - b} ${start + 14} ${bend - b - 5} ${m + 12} ${x} ${end}`;
      locks.push({ x, u, first, bend, start, end, m, b, lock, edgePath, side });
    }
    // The soft cast shadow sits on skin, below every colored lock.
    for (const { lock } of locks)
      line(lock, blend(edge, "#994766", 0.34), 7, 0.19, cheek);
    for (const {
      x,
      u,
      first,
      bend,
      start,
      end,
      m,
      b,
      lock,
      edgePath,
      side,
    } of locks) {
      path(lock, stripe);
      path(
        `M${x} ${end} Q${bend - 10} ${m} ${u} ${start} L${x - 98} ${start} L${x - 96} ${end}Z`,
        shade,
        "none",
        0,
        0.33,
        lock,
      );
      line(edgePath, outline, 0.82, 0.7);
      line(
        `M${x} ${end} Q${bend + 13} ${m + 12} ${first + 7} ${start + 11}`,
        outline,
        0.75,
        0.63,
        lock,
      );
      line(
        `M${u} ${start} C${first + 1} ${start + 21} ${bend + 9} ${m} ${x} ${end}`,
        rim,
        1.25,
        0.65,
        lock,
      );
      const q = 0.22 * u + 0.78 * bend;
      const yy = top * 0.59 + 0.0014 * q * q + 5 * Math.sin(x * 1.65);
      path(
        `M${q - 9} ${yy + 2}l7 -5 5 2 8 -4 6 1 -1 6 -4 2 -3 -2 -2 5 -5 -2 -4 3Z`,
        flash,
        "none",
        0,
        0.69,
        lock,
      );
      if (Math.abs(x) < a * 0.86)
        line(
          `M${first} ${start + 25} Q${bend - 5 * side} ${m + 16} ${x + 4 * side} ${end - 2}`,
          outline,
          0.59,
          0.68,
        );
    }
    // Blend the roots into the crown and follow its arc with a rim light.
    const dome =
      curve(topPts) +
      `L${a + 9} ${top + 57} Q${root} ${top + 12} ${-a - 10} ${top + 62}Z`;
    path(
      dome,
      gradient(top, top + 60, light(hair, 0.36), mid, hair),
      "none",
      0,
      0.23,
      shell,
    );
    for (const { u, first, bend, start, x } of locks) {
      line(
        `M${u} ${start + 2} Q${first} ${top + 15} ${bend} ${top + 70}`,
        outline,
        0.7,
        0.39,
        shell,
      );
      if (x > 0)
        line(
          `M${u + 4} ${start + 1} Q${first + 9} ${top + 11} ${bend + 6} ${top + 65}`,
          rim,
          1.2,
          0.56,
          shell,
        );
    }
    line(curve(topPts.map(([x, y]) => [x, y + 2.4])), flash, 2.4, 0.94, shell);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const xx = a * s,
          yy = top + 48 + 13 * k;
        line(
          `M${root} ${top + 8}Q${root * 0.37 + xx * 0.96} ${top + 8 + k * 5} ${xx * (1 - k * 0.061)} ${yy}`,
          k === 2 ? rim : outline,
          k === 2 ? 1.26 : 0.8,
          0.65,
          shell,
        );
      }
    }
    for (const side of [-1, 1]) {
      const xx = a * side;
      const arc = `M${root} ${top + 6} Q${xx * 0.98} ${top + 17} ${xx * 0.95} -12 Q${xx * 1.43} ${top + 16} ${root} ${top + 6}Z`;
      path(arc, shade, "none", 0, 0.43, shell);
      line(
        `M${root} ${top + 12}Q${xx * 0.95} ${top + 24} ${xx * 0.97} -12`,
        outline,
        0.91,
        0.8,
        shell,
      );
      path(
        `M${xx * 0.75} ${top + 63}l${side * 11} -8 0 7 ${side * 5} -1 -2 10 ${-side * 9} 6Z`,
        flash,
        "none",
        0,
        0.68,
        shell,
      );
    }
    for (const gem of h.glints) {
      path(curve(gem.points) + "Z", flash, "none", 0, 0.26, shell);
    }
  }
  return { eye, back, sideLocks, fringe };
}
