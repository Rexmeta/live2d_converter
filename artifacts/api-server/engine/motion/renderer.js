// Composite independently registered cels, then deform the assembled mesh continuously
// from the crown through the neck. A shared deformation keeps adjacent edges together.
async function renderer(canvas, rig) {
  const [w, h] = rig.size,
    [lx, ly, rx, ry, mx, my, cx, chin, r, mr] = rig.anchors;
  const eye = (ly + ry) / 2,
    gap = rx - lx;
  const scale = Math.min(1, 1024 / w),
    W = Math.round(w * scale),
    H = Math.round(h * scale);
  const plane = () => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    return c;
  };
  const flat = plane(),
    ctx = flat.getContext("2d"),
    project = sceneSurface(canvas, rig);
  const cells = {};
  if (rig.volume) {
    flat.width = 2 * W;
    const back = new Image();
    back.src = "data:image/png;base64," + rig.volume.rear;
    await back.decode();
    ctx.drawImage(back, W, 0, W, H);
  }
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
    if (open < 0.045) {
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
    // Deform both corners along a curved aperture, with independent tongue
    // placement. A wide vowel should not be a scaled round mouth.
    pivot(mx, my, 0, sx, 0.052 + open * 1.38, () => {
      ctx.save();
      ctx.beginPath();
      const top = mr * (0.48 - 0.15 * smile + 0.11 * round),
        bottom = mr * (0.56 + 0.11 * smile),
        corner = my - mr * 0.16 * smile;
      ctx.moveTo(mx - mr, corner);
      ctx.bezierCurveTo(
        mx - mr * 0.52,
        my - top * 1.25,
        mx + mr * 0.52,
        my - top * 1.25,
        mx + mr,
        corner,
      );
      ctx.bezierCurveTo(
        mx + mr * 0.66,
        my + bottom * 1.16,
        mx - mr * 0.66,
        my + bottom * 1.16,
        mx - mr,
        corner,
      );
      ctx.closePath();
      ctx.clip();
      cell(2);
      cell(26, 0, -mr * 0.07 * open);
      cell(27);
      if (smile > 0.14 && open > 0.18) {
        ctx.fillStyle = "rgba(255,240,227,.89)";
        ctx.fillRect(mx - mr, my - top, 2 * mr, mr * (0.08 + 0.22 * smile));
      }
      ctx.restore();
    });
  }
  return function draw(p, camera) {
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
    if (rig.volume) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-over";
      ctx.drawImage(flat, W, 0, W, H, 0, 0, W, H);
      ctx.restore();
    }
    project(flat, p, camera);
  };
}
