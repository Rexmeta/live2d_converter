// Eye-centred anatomical surface. Parametric patches share the same depth buffer.
function headMesh(rig, compact = false) {
  const a = rig.profile,
    f = a.fit,
    tri = [],
    nodes = [];
  const rgb = (h) =>
      [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255),
    skin = rgb(a.skin),
    hair = rgb(a.hair),
    iris = rgb(a.iris),
    lip = rgb(f.lipColor),
    ink = [0.08, 0.043, 0.039];
  const g = (t) => Math.exp(-t * t),
    sat = (t) => Math.max(0, Math.min(1, t)),
    at = (arr, t) => {
      const k = sat(t) * (arr.length - 1),
        i = k | 0;
      return arr[i] + (arr[Math.min(i + 1, arr.length - 1)] - arr[i]) * (k - i);
    },
    blend = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);
  function grid(w, h, point) {
    for (let j = 0; j <= h; j++)
      for (let i = 0; i <= w; i++) {
        const k = nodes.length;
        if (i && j) tri.push(k - w - 2, k - w - 1, k, k - w - 2, k, k - 1);
        nodes.push(point((i / w) * 2 - 1, j / h));
      }
  }
  const radius = (s, y) =>
    y < 0
      ? f.jaw[s][0] * Math.sqrt(Math.max(0.001, 1 - (y / 171) ** 2))
      : at(f.jaw[s], y / f.chin / 0.96) *
        Math.sqrt(sat((1 - y / f.chin) / 0.04));
  function relief(x, y) {
    const u = Math.abs(x),
      e = f.eyes[+(x > 0)],
      dx = (u - e[0]) / e[2];
    return (
      f.depth *
        (0.57 * g(x / 14) * g((y - f.nose * 0.49) / 43) +
          0.87 * g(x / (f.nr * 0.72)) * g((y - f.nose + 6) / 14)) +
      12 * g((u - f.nr * 0.74) / 9) * g((y - f.nose) / 8) -
      14 * g(dx * 0.84) * g((y - e[1]) / 21) +
      8 * g(dx * 0.74) * g((y + 23) / 14) +
      8 * g((u - 63) / 33) * g((y - 36) / 27) +
      10 * g(x / 55) * g((y - f.mouth) / 24) +
      18 * g(x / 42) * g((y - f.chin + 18) / 21)
    );
  }
  function surface(x, y) {
    const r = radius(+(x > 0), y),
      q = x / Math.max(0.01, r);
    const base =
      107 *
      Math.sqrt(sat(1 - q * q)) *
      Math.sqrt(sat(1 - (y / (y < 0 ? 171 : f.chin * 1.16)) ** 2));
    return base + relief(x, y) * sat((r - Math.abs(x)) / 18);
  }
  // Vertex stores albedo, normal, gloss and expression weights; no frame texture.
  function vertex(x, y, z, c, gloss = 0.08, nx = 0, ny = 0, nz = 1) {
    const d = Math.hypot(nx, ny, nz) || 1;
    return {
      x,
      y,
      z,
      c,
      gloss,
      nx: nx / d,
      ny: ny / d,
      nz: nz / d,
      jaw: sat((y - f.mouth + 6) / 39) * g(x / 86),
      smile: 0,
      lid: 0,

      brow: 0,
      round: 0,
    };
  }
  function facePoint(x, y, c, dz = 0) {
    return vertex(
      x,
      y,
      surface(x, y) + dz,
      c,
      0.13 * (1 - f.rough),
      surface(x - 1, y) - surface(x + 1, y),
      surface(x, y - 1) - surface(x, y + 1),
      2,
    );
  }
  grid(compact ? 80 : 128, compact ? 96 : 148, (u, v) => {
    const y = -170 + v * (f.chin + 170),
      x = radius(+(u > 0), y) * Math.sin((u * Math.PI) / 2),
      e = f.eyes[+(u > 0)],
      shadow =
        0.19 * g((Math.abs(x) - e[0]) / 33) * g((y + 6) / 18) +
        0.48 * g((Math.abs(x) - f.nr * 0.57) / 5) * g((y - f.nose - 2) / 3);
    const cheek = g((Math.abs(x) - 67) / 31) * g((y - 40) / 21);
    const noise = Math.sin(127 * x + 61 * y) * 0.5 + 0.5;
    const stubble =
      g((y - f.mouth - 25) / 42) * f.beard * (0.68 + 0.48 * noise);
    const absX = Math.abs(x),
      t = (absX - e[0]) / e[2],
      fold = y - e[1] + e[4] * t;
    const lids =
      g(t * 0.94) *
      (0.28 * g((fold + 14 - 5 * t * t) / 3) +
        0.14 * g((fold - 14 + 5 * t * t) / 4));
    const crease =
      0.18 *
      g((absX - f.nr - 0.42 * (y - f.nose)) / 4) *
      g((y - f.nose - 11) / 22);
    const philtrum = 0.09 * g(x / 5) * g((y - f.mouth + 13) / 9);
    return facePoint(
      x,
      y,
      blend(
        blend(skin, lip, 0.2 * cheek),
        ink,
        sat(shadow + stubble + lids + crease + philtrum + noise * 0.032),
      ),
    );
  });
  // Occiput and hair cap extend around the temples, not a mirrored front.
  grid(56, compact ? 96 : 148, (u, v) => {
    const y = -170 + v * (f.chin + 170),
      t = (u * Math.PI) / 2;
    return vertex(
      radius(+(u > 0), y) * Math.sin(t),
      y,
      -122 * Math.cos(t) * Math.sin(v * Math.PI),
      blend(skin, hair, sat((28 - y) / 32)),
      0.09,
      Math.sin(t),
      v - 0.5,
      -Math.cos(t),
    );
  });
  grid(compact ? 84 : 148, 38, (u, v) => {
    const t = u * Math.PI,
      s = Math.sin(t),
      co = Math.cos(t),
      top = Math.min(-182, at(f.crown, (s + 1) / 2)),
      end =
        at(f.fringe, (s + 1) / 2) +
        4 * Math.sin(t * 17) +
        1.5 * Math.sin(t * 43) +
        Math.pow(Math.abs(s), 10) * 60 +
        Math.max(0, -co) * 137,
      y = top + (end - top) * v,
      r = Math.pow(sat(1 - (Math.min(0, y) / top) ** 2), 0.35),
      x = s * 128 * r;
    const k =
      1 + 0.25 * Math.sin(t * 98 + v * 5) + 0.055 * Math.sin(t * 178 - v * 7);
    return vertex(
      x,
      y,
      co * r * 134 + 2 * Math.cos(t * 32 + 3 * v),
      hair.map((c) => c * k),
      0.115,
      s + 0.08 * Math.sin(t * 73 + v * 4),
      y / 158,
      co * r,
    );
  });
  for (const side of [-1, 1]) {
    const [ex, ey, w, h, tilt] = f.eyes[+(side > 0)];
    grid(32, 8, (u, v) => {
      const x = side * (ex + u * w * 1.23),
        y =
          at(f.brow[+(side > 0)], (u + 1) / 2) -
          3 +
          v * (8 - 4 * u) * (1 - u * u) +
          Math.sin(37 * u);
      const n = facePoint(x, y, hair, 2);
      n.brow = 1;
      return n;
    });
    grid(22, 18, (u, v) => {
      const t = Math.PI * v;
      return vertex(
        side * (105 + 18 * Math.sin(t) * Math.cos(Math.PI * u)),
        22 - 32 * Math.cos(t),
        22 + 19 * Math.sin(t) * Math.sin(Math.PI * u),
        skin,
        0.06,
        side * Math.cos(Math.PI * u),
        -Math.cos(t),
        Math.sin(Math.PI * u),
      );
    });
    // Convex cornea with gaze-dependent bulge; eyelids slide across the eye.
    grid(compact ? 32 : 52, 22, (u, v) => {
      const x = side * (ex + w * u),
        a = Math.sqrt(1 - u * u),
        dy = (2 * v - 1) * h * a * (v < 0.5 ? 1 : 0.83),
        y = ey - tilt * u + dy;
      const n = facePoint(
        x,
        y,
        blend([0.89, 0.86, 0.82], lip, 0.32 * u * u + 0.24 * (1 - v)),
        2 + 8 * a * (1 - (2 * v - 1) ** 2),
      );
      n.side = side;
      n.eye = side;
      n.u = u * w * side;
      n.v = dy;
      n.size = Math.min(12, w * 0.48);

      return n;
    });
    for (const sign of [-1, 1])
      grid(36, 9, (u, v) => {
        const x = side * (ex + w * u),
          b = Math.sqrt(1 - u * u),
          y = ey - tilt * u + sign * h * b * (sign > 0 ? 0.83 : 1) * (1 + v);
        const n = facePoint(
          x,
          y,
          v < 0.08 ? (sign < 0 ? ink : lip) : blend(skin, lip, 0.24 * (1 - v)),
          (1 - v) * 3 + 2 * Math.sin(Math.PI * v),
        );
        n.lid = -sign * h * b * (sign > 0 ? 0.83 : 1) * (1 - v);
        n.side = side;
        return n;
      });
  }
  for (const sign of [-1, 0, 1])
    grid(50, 12, (u, v) => {
      const x = f.lip * u,
        b = 1 - u * u,
        y =
          f.mouth +
          2 * g(u / 0.24) -
          2 * u * u +
          (sign
            ? sign *
              v *
              b *
              (sign > 0 ? 11 : 8 + 2 * g((Math.abs(u) - 0.28) / 0.2))
            : v * b);
      const n = facePoint(
        x,
        y,
        sign
          ? blend(lip, skin, v * v * 0.64)
          : v < 0.24
            ? [0.94, 0.88, 0.8]
            : [0.21, 0.055, 0.067],
        sign ? 3 + 5 * b * (1 - v) : 2,
      );
      n.jaw = 0;
      n.open = (sign === 1 ? 1 : sign === 0 ? v : 0) * b;
      n.smile = u * u;
      n.round = 1;
      return n;
    });
  // Neck recedes behind the chin.
  grid(48, 18, (u, v) => {
    const t = u * Math.PI,
      r = 61 + 14 * v;
    const n = vertex(
      r * Math.sin(t),
      f.chin * 0.53 + v * 148,
      64 * Math.cos(t) - 21,
      blend(skin, ink, 0.49 - 0.28 * v),
      0.04,
      Math.sin(t),
      0.25,
      Math.cos(t),
    );
    n.jaw = 0;
    return n;
  });
  const data = new Float32Array(nodes.length * 6);
  function project(p, cam, aspect) {
    const angle = (cam.yaw * Math.PI) / 180 + p.turn * 0.23,
      ca = Math.cos(angle),
      sa = Math.sin(angle),
      roll = (cam.roll * Math.PI) / 180 + p.tilt * 0.14,
      cr = Math.cos(roll),
      sr = Math.sin(roll),
      pitch = p.pitch * 0.19,
      cp = Math.cos(pitch),
      sp = Math.sin(pitch),
      mag = Math.min(aspect / 420, 1 / 488) * cam.zoom * (1 + 0.05 * p.lean),
      light = cam.light ?? -0.53;
    let i = 0;
    for (const n of nodes) {
      const lid = sat(p.lid + (n.side < 0 ? p.wink : 0) - p.wide * 0.12),
        slide = n.eye ? -n.v * lid : n.lid * lid;
      const x = n.x * (1 + n.round * (p.smile * 0.09 - p.round * 0.24)),
        y =
          n.y +
          slide -
          8 * n.brow * p.brow +
          ((n.open || 0) * 22 + n.jaw * 13) * p.jaw -
          8 * n.smile * p.smile;
      let z =
          n.z +
          n.round * p.round * 6 -
          5 * n.jaw * p.jaw +
          Math.abs(slide) * 0.88,
        c = n.c,
        gloss = n.gloss;
      if (n.eye) {
        const dx = (n.u - 7 * p.lookX) / n.size,
          dy = (n.v - 4 * p.lookY) / n.size,
          d = dx * dx + dy * dy;
        if (d < 1) {
          c = d < 0.16 || d > 0.84 ? ink : iris;
          z += 2 * (1 - d);
        }
        if ((dx - light * 0.42) ** 2 + (dy + 0.33) ** 2 < 0.041) c = [1, 1, 1];
        gloss = 0.19;
      }
      const Z = z * cp - y * sp,
        X = x * ca + Z * sa,
        Y = y * cp + z * sp,
        depth = Z * ca - x * sa;
      const nx = n.nx * ca + n.nz * sa,
        nz = n.nz * ca - n.nx * sa;
      const diffuse = Math.max(0, (nx * light - n.ny * 0.52 + nz) * 0.76),
        spec =
          gloss *
          Math.pow(
            sat((nx * light * 0.5 - n.ny * 0.26 + nz) * 0.925),
            n.eye ? 42 : 16,
          );
      const shade = 0.63 + 0.46 * diffuse;
      data[i++] = 0.5 + cam.x + ((X * cr - Y * sr) * mag) / aspect;
      data[i++] = 0.5 + cam.y + (X * sr + Y * cr) * mag;
      data[i++] = sat(c[0] * shade + spec);
      data[i++] = sat(c[1] * shade + spec);
      data[i++] = depth / 320;
      data[i++] = sat(c[2] * shade + spec);
    }
    return data;
  }
  return { indices: new Uint16Array(tri), project };
}
