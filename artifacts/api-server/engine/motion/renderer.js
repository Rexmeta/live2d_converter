// All paths and shading are regenerated from parameters, including the rest pose.
function drawDesign(ctx, rig, pose, back = false, layer = "all", cache = null) {
  const paths = rig.neutral
    ? neutralDesign(rig, pose)
    : rig.identity
      ? identityDesign(rig, pose, layer)
      : design(rig, pose, back);
  paintPaths(ctx, rig, paths, back, cache);
}
function paintPaths(ctx, rig, paths, back = false, cache = null) {
  const [w, h] = rig.size;
  ctx.save();
  ctx.translate(w * (back ? 1.5 : 0.5), rig.eye);
  ctx.scale(rig.scale, rig.scale);
  const clips = new Map();
  for (const o of paths) {
    ctx.save();
    if (o.matrix) ctx.transform(...o.matrix);
    else ctx.scale(o.mirror, 1);
    if (o.body) {
      ctx.translate(0, 164);
      ctx.scale(rig.profile.build, rig.profile.stature);
      ctx.translate(0, -164);
    }
    ctx.globalAlpha = o.alpha;
    if (o.clip) {
      if (!clips.has(o.clip)) clips.set(o.clip, new Path2D(o.clip));
      ctx.clip(clips.get(o.clip));
    }
    // Cache the finite set of traced curves, never the procedural mouth
    // or blink paths whose coordinates change continuously.
    let path = cache?.get(o.d);
    if (!path) {
      path = new Path2D(o.d);
      if (cache && o.traced) cache.set(o.d, path);
    }
    if (o.fill !== "none") {
      let color = o.fill;
      if (typeof color === "object") {
        const g = ctx.createLinearGradient(0, color.from, 0, color.to);
        color.colors.forEach((c, i) =>
          g.addColorStop(i / (color.colors.length - 1), c),
        );
        color = g;
      }
      ctx.fillStyle = color;
      ctx.fill(path);
    }
    if (o.stroke !== "none") {
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.strokeStyle = o.stroke;
      ctx.lineWidth = o.width;
      ctx.stroke(path);
    }
    ctx.restore();
  }
  ctx.restore();
}
async function renderer(canvas, rig) {
  if (rig.useThree && rig.neutral) {
    return IruThree.createPlayer(canvas, rig, {
      paths: neutralDesign,
      paintPaths,
      drawDesign,
      sceneSurface,
      output: (frame) => callOutput?.draw(frame),
      setCamera: lens.set,
    });
  }
  const [w, h] = rig.size,
    flat = document.createElement("canvas");
  flat.width = rig.volume ? 2 * w : w;
  flat.height = h;
  const ctx = flat.getContext("2d"),
    project = sceneSurface(canvas, rig);
  const puppet = rig.live2d ? await live2dPainter(rig) : null;
  // Trace once per avatar. Only the moving parts are redrawn each frame.
  const base = rig.identity ? document.createElement("canvas") : null;
  const cache = base ? new Map() : null;
  if (base) {
    base.width = w;
    base.height = h;
    drawDesign(base.getContext("2d"), rig, blank(), false, "base");
  }
  if (rig.volume) drawDesign(ctx, rig, blank(), true);
  return (pose, camera) => {
    if (!rig.head) {
      ctx.clearRect(0, 0, w, h);
      if (puppet) puppet(ctx, pose);
      else {
        if (base) ctx.drawImage(base, 0, 0);
        drawDesign(ctx, rig, pose, false, "features", cache);
      }
    }
    project(flat, pose, camera);
    callOutput?.draw(flat, pose, camera);
  };
}
