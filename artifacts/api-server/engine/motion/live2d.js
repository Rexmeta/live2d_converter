// 원본 유지: Live2D-style layers cut from the neutral artwork. Each part moves on
// its own; the shared surface mesh then turns, tilts and breathes the whole.
async function live2dPainter(rig) {
  const puppet = rig.live2d,
    u = puppet.unit;
  async function load(part) {
    if (!part) return null;
    const image = new Image();
    image.src = part.src;
    await image.decode();
    return { ...part, image };
  }
  const [base, upper, lower, bangs] = await Promise.all(
    [puppet.base, puppet.mouth.upper, puppet.mouth.lower, puppet.bangs].map(load),
  );
  const brows = await Promise.all(puppet.brows.map(load));
  const eyes = await Promise.all(
    puppet.eyes.map(async (eye) => ({
      ...eye,
      art: await load(eye.art),
      iris: await load(eye.iris),
    })),
  );
  const limit = (v, n = 1) => Math.max(-n, Math.min(n, v || 0));
  // Lip seam from the left corner to the right one.
  const seam = puppet.mouth.seam,
    mx = (seam[0][0] + seam.at(-1)[0]) / 2,
    half = (seam.at(-1)[0] - seam[0][0]) / 2;
  function seamY(x) {
    let i = 1;
    while (i < seam.length - 1 && x > seam[i][0]) i++;
    const [ax, ay] = seam[i - 1],
      [bx, by] = seam[i];
    return ay + (by - ay) * limit((x - ax) / (bx - ax || 1));
  }
  // Damped spring so the bangs lag behind the head and settle.
  let sway = 0,
    speed = 0,
    before = 0;
  return (ctx, p) => {
    const now = performance.now(),
      dt = Math.min(0.033, (now - (before || now)) / 1000);
    before = now;
    const target = limit(-0.7 * p.turn - 0.5 * p.sway - 0.3 * p.tilt + (p.hair || 0));
    speed += (70 * (target - sway) - 9 * speed) * dt;
    sway = limit(sway + speed * dt);
    // Features slide further than the face outline to suggest head depth.
    const dx = limit(p.turn) * 0.035 * u,
      dy = limit(p.pitch) * 0.025 * u;
    const draw = (part, x = 0, y = 0) =>
      part && ctx.drawImage(part.image, part.x + x, part.y + y);
    draw(base);
    eyes.forEach((eye, i) => {
      const lid = Math.max(p.lid || 0, i === 0 ? p.wink || 0 : 0);
      const open = Math.min(1.06, (1 - lid) * (1 + 0.05 * (p.wide || 0)));
      const anchor = eye.cy + eye.h * 0.2;
      ctx.save();
      ctx.translate(dx, dy);
      if (open > 0.12) {
        ctx.translate(0, anchor);
        ctx.scale(1, open);
        ctx.translate(0, -anchor);
        draw(eye.art);
        ctx.beginPath();
        eye.clip.forEach(([x, y], j) => ctx[j ? "lineTo" : "moveTo"](x, y));
        ctx.closePath();
        ctx.clip();
        draw(eye.iris, limit(p.lookX) * eye.w * 0.045, limit(p.lookY) * eye.h * 0.045);
      } else {
        const inset = eye.w * 0.04,
          curve = eye.h * (0.3 - 0.6 * limit(p.smile));
        ctx.strokeStyle = eye.ink;
        ctx.lineCap = "round";
        ctx.lineWidth = Math.max(2, u * 0.022);
        ctx.beginPath();
        ctx.moveTo(eye.left[0] + inset, anchor);
        ctx.quadraticCurveTo(eye.cx, anchor + curve, eye.right[0] - inset, anchor);
        ctx.stroke();
      }
      ctx.restore();
    });
    const raise = limit((p.brow || 0) + 0.5 * (p.wide || 0)) * 0.05 * u;
    brows.forEach((brow) => draw(brow, dx, dy - raise));
    // The original lips part along the seam; nothing is outlined or recoloured.
    const jaw = Math.max(0, limit(p.jaw)),
      smile = limit(p.smile),
      gape = jaw < 0.03 ? 0 : jaw * Math.min(0.2 * u, 0.9 * half);
    // Offset of each lip at x: none at the corners, most in the middle.
    const bend = (x) => {
      const n = limit((x - mx) / half),
        middle = 1 - n * n,
        corner = -smile * 0.03 * u * n * n;
      return [corner - gape * 0.14 * middle, corner + gape * 0.86 * middle];
    };
    ctx.save();
    ctx.translate(mx + dx, dy);
    ctx.scale(1 + 0.05 * smile - 0.12 * Math.max(0, p.round || 0), 1);
    ctx.translate(-mx, 0);
    if (gape > 0.5) {
      const xs = Array.from({ length: 25 }, (_, i) => mx - half + (i * half) / 12);
      ctx.beginPath();
      xs.forEach((x, i) =>
        ctx[i ? "lineTo" : "moveTo"](x, seamY(x) + bend(x)[0] - 1),
      );
      for (const x of xs.toReversed()) ctx.lineTo(x, seamY(x) + bend(x)[1] + 1);
      ctx.closePath();
      const middle = seamY(mx),
        shade = ctx.createLinearGradient(0, middle - gape * 0.15, 0, middle + gape);
      shade.addColorStop(0, "#2f1015");
      shade.addColorStop(1, "#8a414b");
      ctx.fillStyle = shade;
      ctx.fill();
    }
    [lower, upper].forEach((part) => {
      const side = part === upper ? 0 : 1;
      if (!gape && Math.abs(smile) < 0.02) return draw(part);
      for (let x = 0; x < part.image.width; x += 2) {
        const width = Math.min(2, part.image.width - x);
        ctx.drawImage(
          part.image,
          x, 0, width, part.image.height,
          part.x + x, part.y + bend(part.x + x + 1)[side], width + 0.3, part.image.height,
        );
      }
    });
    ctx.restore();
    if (bangs) {
      // Shear pinned at the root: the top never moves, the tips trail.
      const shear = (sway * 0.04 * u) / bangs.height;
      ctx.save();
      ctx.transform(1, 0, shear, 1, dx * 0.5 - shear * bangs.top, 0);
      draw(bangs);
      ctx.restore();
    }
  };
}
