// Inverse deformation of a single immutable RGBA field. No accumulated drift:
// every frame is sampled from the approved image, in its original coordinates.
function expressionField(rig, source) {
  const [w, h] = rig.size;
  const [lx, ly, rx, ry, mx, my, cx, chin, r, mr] = rig.anchors;
  const gap = rx - lx,
    mid = (lx + rx) / 2;
  const left = Math.max(0, Math.floor(Math.min(lx - 1.45 * r, mx - 2 * mr)));
  const top = Math.max(0, Math.floor(Math.min(ly, ry) - 2.3 * r));
  const right = Math.min(w, Math.ceil(Math.max(rx + 1.45 * r, mx + 2 * mr)));
  const bottom = Math.min(
    h,
    Math.ceil(Math.max(my + 1.5 * mr, ly + 1.4 * r, ry + 1.4 * r)),
  );
  const frame = new ImageData(source.data.slice(), w, h);
  const src = source.data,
    dst = frame.data;
  function sample(k, x, y) {
    x = clamp(x, 0, w - 1.001);
    y = clamp(y, 0, h - 1.001);
    const i = x | 0,
      j = y | 0,
      a = x - i,
      b = y - j,
      t = (j * w + i) * 4,
      u = t + w * 4;
    for (let n = 0; n < 4; n++)
      dst[k + n] =
        (src[t + n] * (1 - a) + src[t + n + 4] * a) * (1 - b) +
        (src[u + n] * (1 - a) + src[u + n + 4] * a) * b;
  }
  const falloff = (t) => (t <= 0 ? 1 : t >= 1 ? 0 : 1 - t * t * (3 - 2 * t));
  function apply(p) {
    const open = clamp(p.jaw),
      width = mr * (1 + 0.17 * p.smile - 0.29 * p.round + 0.07 * open);
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const k = (y * w + x) * 4;
        let sx = x,
          sy = y,
          ink = 0,
          tongue = 0;
        const l = x < mid,
          ex = l ? lx : rx,
          ey = l ? ly : ry;
        const u = (x - ex) / r,
          v = (y - ey) / r;
        if (Math.abs(u) < 1.45 && v > -2.3 && v < 1.4) {
          const edge = falloff((Math.abs(u) - 0.82) / 0.63);
          const lid = clamp(p.lid + (l ? p.wink : 0));
          const line = 0.14 - 0.23 * u * u;
          const dv = v - line,
            dist = Math.abs(dv);
          const gaze = falloff((u * u + v * v - 0.15) / 0.63);
          sx -= p.lookX * 0.14 * r * gaze * (1 - lid);
          sy -= p.lookY * 0.095 * r * gaze * (1 - lid);
          sy += p.brow * r * 0.19 * edge * falloff(Math.abs(v + 1.42) / 0.82);
          sy -= p.wide * r * 0.13 * v * edge * falloff(Math.abs(v) / 1.25);
          // Compress towards the lid curve, drawing adjacent skin into the gap.
          const reach =
            (dv < 0 ? 1.19 : 1.07) * Math.sqrt(Math.max(0, 1 - 0.49 * u * u));
          if (dist < reach && lid > 0) {
            const thickness = Math.max(0.002, 1 - lid);
            const q = dist / reach;
            const mapped =
              q < thickness * 0.73
                ? q / thickness
                : 0.73 +
                  (0.27 * (q - 0.73 * thickness)) / (1 - 0.73 * thickness);
            sy += Math.sign(dv) * r * reach * (mapped - q) * edge;
            ink =
              falloff((dist - 0.023) / 0.052) *
              edge *
              clamp((lid - 0.72) * 4) *
              falloff((Math.abs(u) - 0.72) / 0.28);
          }
        }
        const a = (x - mx) / width,
          b = (y - my) / mr;
        if (Math.abs(a) < 1.65 && Math.abs(b) < 1.45) {
          const weight =
            falloff((Math.abs(a) - 0.72) / 0.93) *
            falloff((Math.abs(b) - 0.14) / 1.31);
          const bend = p.smile * (0.08 - 0.31 * a * a);
          const t = b - bend,
            span = Math.max(0, 1 - a * a);
          const radius = open * 0.63 * Math.sqrt(span);
          sy -= mr * bend * weight;
          sx += (mr - width) * a * weight;
          if (radius > 0) {
            sy -= mr * Math.sign(t) * Math.min(Math.abs(t), radius) * weight;
            ink = clamp((radius - Math.abs(t)) * mr + 0.45) * clamp(open * 12);
            tongue = clamp((t / radius - 0.42 - a * a) * 4) * open;
          }
        }
        sample(k, sx, sy);
        if (ink > 0) {
          dst[k] += (57 + 118 * tongue - dst[k]) * ink;
          dst[k + 1] += (30 + 52 * tongue - dst[k + 1]) * ink;
          dst[k + 2] += (42 + 55 * tongue - dst[k + 2]) * ink;
        }
      }
    return frame;
  }
  return { apply, left, top, width: right - left, height: bottom - top };
}

async function renderer(canvas, rig) {
  const [w, h] = rig.size;
  const flat = document.createElement("canvas");
  flat.width = rig.volume ? w * 2 : w;
  flat.height = h;
  const ctx = flat.getContext("2d");
  async function load(png, x) {
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    ctx.drawImage(image, x, 0, w, h);
  }
  await load(rig.texture, 0);
  if (rig.volume) await load(rig.volume.rear, w);
  const field = expressionField(rig, ctx.getImageData(0, 0, w, h));
  const project = sceneSurface(canvas, rig);
  return (p, camera) => {
    ctx.putImageData(
      field.apply(p),
      0,
      0,
      field.left,
      field.top,
      field.width,
      field.height,
    );
    project(flat, p, camera);
  };
}
