// Composite independently registered cels, then deform the assembled mesh continuously
// from the crown through the neck. A shared deformation keeps adjacent edges together.
async function renderer(canvas, rig) {
  const [w, h] = rig.size,
    [lx, ly, rx, ry, mx, my, cx, chin, r, mr] = rig.anchors;
  const eye = (ly + ry) / 2,
    gap = rx - lx;
  const scale = Math.min(1, 820 / w),
    W = Math.round(w * scale),
    H = Math.round(h * scale);
  const plane = () => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    return c;
  };
  const final = plane(),
    composite = final.getContext("2d");
  const flat = plane(),
    bent = plane(),
    ctx = flat.getContext("2d"),
    warp = bent.getContext("2d");
  canvas.width = W;
  canvas.height = H;
  const dest = canvas.getContext("2d");
  const cells = {};
  await Promise.all(
    Object.entries(rig.items).map(async ([id, [x, y, png]]) => {
      const img = new Image();
      img.src = "data:image/png;base64," + png;
      await img.decode();
      cells[id] = { x, y, img };
    }),
  );
  const cell = (i, dx = 0, dy = 0) => {
    const a = cells[i];
    if (a) ctx.drawImage(a.img, a.x + dx, a.y + dy);
  };
  const pivot = (x, y, rotate, sx, sy, fn) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotate);
    ctx.scale(sx, sy);
    ctx.translate(-x, -y);
    fn();
    ctx.restore();
  };
  const unit = gap / 225;
  function eyes(j, p) {
    const x = j ? rx : lx,
      y = j ? ry : ly,
      side = j ? 1 : -1;
    const opening = clamp(
      1 - p.lid - (j ? 0 : p.wink) + 0.13 * p.wide,
      0,
      1.13,
    );
    const dx = clamp(p.lookX, -1, 1) * r * 0.135,
      dy = clamp(p.lookY, -1, 1) * r * 0.09;
    if (opening > 0.09) {
      ctx.save();
      ctx.globalAlpha = clamp(opening * 4);
      pivot(x, y, 0, 1, opening, () => {
        cell(j ? 13 : 1);
        cell(14 + j, dx, dy);
        cell(24 + j, dx * 0.78, dy * 0.76);
      });
      ctx.restore();
    }
    if (opening < 0.28) {
      ctx.save();
      ctx.globalAlpha = clamp((0.28 - opening) * 6);
      cell(16 + j);
      ctx.restore();
    }
    pivot(x, y - r, side * p.brow * 0.19, 1, 1, () =>
      cell(11 + j, 0, -p.brow * r * 0.23),
    );
  }
  function mouth(p) {
    const open = clamp(p.jaw),
      round = clamp(p.round, -1, 1),
      smile = p.smile;
    const sx = clamp(1 + 0.17 * smile - 0.32 * round + 0.08 * open, 0.62, 1.4);
    if (open < 0.075) {
      ctx.beginPath();
      ctx.moveTo(mx - mr * 0.82 * sx, my - smile * mr * 0.28);
      ctx.quadraticCurveTo(
        mx,
        my + mr * (0.09 + 0.36 * smile),
        mx + mr * 0.82 * sx,
        my - smile * mr * 0.28,
      );
      ctx.strokeStyle = rig.ink;
      ctx.lineWidth = Math.max(1.9, mr * 0.081);
      ctx.lineCap = "round";
      ctx.stroke();
      return;
    }
    pivot(mx, my, 0, sx, 0.1 + open * 1.32, () => {
      cell(2);
      cell(26, 0, -mr * 0.07 * open);
      cell(27);
    });
  }
  return function draw(p) {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (const id of rig.order) {
      if (!cells[id]) continue;
      if (id === 1 || id === 13) {
        eyes(id === 13 ? 1 : 0, p);
        continue;
      }
      if (id === 2) {
        mouth(p);
        continue;
      }
      if ([11, 12, 14, 15, 16, 17, 24, 25, 26, 27].includes(id)) continue;
      if ([5, 6, 7, 8, 9, 10].includes(id)) {
        const a = cells[id],
          side = id === 6 || id === 8 ? -1 : 1;
        const primary = id === 5 || id === 10;
        const angle =
          p.hair * (primary ? 0.015 : 0.048) +
          side * p.breath * (primary ? 0.001 : 0.004);
        pivot(a.x + a.img.width / 2, a.y, angle, 1, 1, () => cell(id));
        continue;
      }
      if (id === 18) cell(id, p.turn * unit * 4, p.pitch * unit * 2);
      else cell(id);
    }
    warp.clearRect(0, 0, W, H);
    // Continuous scanline skinning; the same interval boundaries are used by both rows.
    // Factor rotation into horizontal and vertical shear. The head tracks tilt,
    // shoulders counterbalance it, and the lower edge stays anchored.
    const tilt = p.tilt * 0.14 + p.sway * 0.022;
    let previous;
    for (let y = 0; y <= H + 2; y += 3) {
      const v = Math.min(y, H),
        local = v / scale;
      const head = 1 - ease((local - chin + gap * 0.52) / (gap * 0.89));
      const mid = Math.exp(-(((local - eye) / (gap * 0.9)) ** 2)),
        shoulders = Math.exp(-(((local - chin - gap * 0.55) / gap) ** 2));
      const shift =
        unit *
          scale *
          (p.turn * (12 * head + 8 * mid) + p.sway * 11 * (1 - head)) -
        (local - chin) * scale * tilt * head;
      const widen =
        1 +
        p.lean * 0.032 * head -
        0.018 * p.turn * p.turn * mid +
        0.017 * p.breath * shoulders;
      const y2 =
        v +
        scale *
          unit *
          (p.pitch * (17 * head + 5 * mid) -
            p.breath * (3 + 5 * shoulders) -
            p.shoulder * 14 * shoulders +
            p.jaw * 4 * Math.exp(-(((local - chin) / (0.36 * gap)) ** 2)));
      if (previous) {
        const top = Math.round(previous.y),
          bottom = Math.round(y2);
        if (bottom > top)
          warp.drawImage(
            flat,
            0,
            previous.v,
            W,
            v - previous.v,
            ((1 - widen) * W) / 2 + shift,
            top,
            W * widen,
            bottom - top,
          );
      }
      previous = { y: y2, v };
      if (v === H) break;
    }
    dest.clearRect(0, 0, W, H);
    const zoom = 0.937 + p.lean * 0.046;
    const neck = Math.round(chin * scale),
      center = cx * scale;
    const shoulder = Math.round(Math.min(H - 1, neck + gap * 0.55 * scale));
    const bend = clamp(
      p.shoulder * 0.065 - p.tilt * 0.035 + p.sway * 0.03,
      -0.09,
      0.09,
    );
    dest.save();
    dest.translate(center, neck);
    dest.scale(zoom, zoom);
    dest.translate(-center, -neck);
    const pivotY = Math.max(1, Math.round((chin - gap * 0.35) * scale));
    composite.clearRect(0, 0, W, H);
    for (let x = 0; x < W; x += 3) {
      const width = Math.min(3, W - x),
        dx = x - center,
        headDy = Math.round(tilt * dx);
      const bodyDy = Math.round(bend * dx * Math.min(1, (H - shoulder) / 70));
      const lo = pivotY + headDy,
        hi = shoulder + bodyDy;
      composite.drawImage(bent, x, 0, width, pivotY, x, headDy, width, pivotY);
      composite.drawImage(
        bent,
        x,
        pivotY,
        width,
        shoulder - pivotY,
        x,
        lo,
        width,
        hi - lo,
      );
      composite.drawImage(
        bent,
        x,
        shoulder,
        width,
        H - shoulder,
        x,
        hi,
        width,
        H - hi,
      );
    }
    dest.drawImage(final, 0, 0);
    dest.restore();
  };
}
