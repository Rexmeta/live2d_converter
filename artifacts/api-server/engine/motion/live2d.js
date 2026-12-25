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
  const [base, mouthArt, bangs] = await Promise.all(
    [puppet.base, puppet.mouth.art, puppet.bangs].map(load),
  );
  const brows = await Promise.all(puppet.brows.map(load));
  const eyes = await Promise.all(
    puppet.eyes.map(async (eye) => ({
      ...eye,
      art: await load(eye.art),
      iris: await load(eye.iris),
      lash: await load(eye.lash),
    })),
  );
  const limit = (v, n = 1) => Math.max(-n, Math.min(n, v || 0));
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
    const dx = limit(p.turn) * 0.045 * u,
      dy = limit(p.pitch) * 0.035 * u;
    const draw = (part, x = 0, y = 0) =>
      part && ctx.drawImage(part.image, part.x + x, part.y + y);
    draw(base);
    eyes.forEach((eye, i) => {
      const lid = Math.max(p.lid || 0, i === 0 ? p.wink || 0 : 0);
      const open = Math.min(1.12, (1 - lid) * (1 + 0.08 * (p.wide || 0)));
      const anchor = eye.cy + eye.h * 0.28;
      ctx.save();
      ctx.translate(dx, dy);
      if (open > 0.12) {
        ctx.translate(0, anchor);
        ctx.scale(1, open);
        ctx.translate(0, -anchor);
        draw(eye.art);
        ctx.save();
        ctx.beginPath();
        eye.clip.forEach(([x, y], j) => ctx[j ? "lineTo" : "moveTo"](x, y));
        ctx.closePath();
        ctx.clip();
        draw(eye.iris, limit(p.lookX) * eye.w * 0.055, limit(p.lookY) * eye.h * 0.055);
        ctx.restore();
        draw(eye.lash);
      } else {
        const half = eye.w * 0.55,
          curve = eye.h * (0.35 - 0.75 * limit(p.smile));
        ctx.strokeStyle = eye.ink;
        ctx.lineCap = "round";
        ctx.lineWidth = Math.max(2, u * 0.032);
        ctx.beginPath();
        ctx.moveTo(eye.cx - half, anchor);
        ctx.quadraticCurveTo(eye.cx, anchor + curve, eye.cx + half, anchor);
        ctx.stroke();
      }
      ctx.restore();
    });
    const raise = limit((p.brow || 0) + 0.5 * (p.wide || 0)) * 0.07 * u;
    brows.forEach((brow) => draw(brow, dx * 1.1, dy - raise));
    const mouth = puppet.mouth,
      jaw = limit(p.jaw),
      smile = limit(p.smile);
    ctx.save();
    ctx.translate(mouth.cx + dx, mouth.cy + dy);
    const wide = mouth.rx * (1 + 0.15 * smile - 0.25 * (p.round || 0));
    if (jaw < 0.07) {
      // The original lips, stretched for a smile.
      ctx.scale(wide / mouth.rx, 1);
      ctx.translate(-mouth.cx, -mouth.cy - Math.max(0, smile) * 0.012 * u);
      draw(mouthArt);
    } else {
      const w = wide * 0.82,
        h = jaw * Math.min(0.3 * u, 1.5 * mouth.rx),
        lift = -w * 0.3 * smile;
      ctx.beginPath();
      ctx.moveTo(-w, lift);
      ctx.quadraticCurveTo(0, -h * 0.3 - lift, w, lift);
      ctx.quadraticCurveTo(0, 1.7 * h - lift, -w, lift);
      ctx.closePath();
      ctx.fillStyle = "#793944";
      ctx.fill();
      ctx.strokeStyle = mouth.ink;
      ctx.lineWidth = Math.max(1.5, u * 0.018);
      ctx.stroke();
    }
    ctx.restore();
    if (bangs) {
      // Shear pinned at the root: the top never moves, the tips trail.
      const shear = (sway * 0.05 * u) / bangs.height;
      ctx.save();
      ctx.transform(1, 0, shear, 1, dx * 0.6 - shear * bangs.top, 0);
      draw(bangs);
      ctx.restore();
    }
  };
}
