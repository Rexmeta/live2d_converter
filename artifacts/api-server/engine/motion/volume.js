// The back and front share a perimeter but use separate UV islands. Depth
// testing hides the far side as the camera orbits the animated silhouette.
function volumeMesh(rig) {
  const { vertices, faces } = rig.volume,
    [w, h] = rig.size,
    cx = w / 2,
    chin = rig.eye + 132 * rig.scale,
    g = rig.span * rig.scale;
  const positions = new Float32Array(vertices.length * 12),
    indices = [];
  for (const [a, b, c] of faces)
    indices.push(a * 2, b * 2, c * 2, c * 2 + 1, b * 2 + 1, a * 2 + 1);
  for (const wall of rig.volume.walls) indices.push(...wall);
  const points = vertices.map(([x, y, front, back]) => ({
    x,
    y,
    ...armWeights(rig, x, y),
    front,
    back,
    head: 1 - ease((y - chin + 0.35 * g) / (0.85 * g)),
    shoulder: Math.exp(-(((y - chin) / g - 0.57) ** 2)),
    jaw: Math.exp(-3 * ((x - cx) / g) ** 2 - ((y - chin) / (0.4 * g)) ** 2),
  }));
  function project(p, cam, aspect) {
    const mag =
        Math.min(aspect / w, 1 / h) * cam.zoom * (0.97 + p.lean * 0.045),
      angle = (cam.yaw * Math.PI) / 180,
      roll = (cam.roll * Math.PI) / 180;
    const co = Math.cos(roll),
      si = Math.sin(roll);
    let j = 0;
    for (const {
      x,
      y,
      front,
      back,
      head,
      shoulder,
      jaw,
      reach,
      balance,
    } of points) {
      const r =
        (p.tilt * 0.15 + p.sway * 0.025) * head +
        shoulder * (p.shoulder * 0.062 - p.tilt * 0.024);
      const a = angle + p.turn * head * 0.34,
        ca = Math.cos(a),
        sa = Math.sin(a),
        nod = p.pitch * 0.21 * head;
      const dx = (x - cx) * (1 + p.breath * 0.02 * shoulder),
        dy = y - chin + g * p.jaw * 0.026 * jaw;
      const X =
        reach * Math.max(-0.07, p.shoulder) * rig.scale * 84 +
        (p.hair || 0) *
          g *
          0.047 *
          ease((Math.abs(x - cx) / g - 0.48) / 0.6) *
          head +
        dx * Math.cos(r) -
        dy * Math.sin(r) +
        cx -
        w * 0.5 +
        g * p.sway * balance * 0.09 * (1 - head);
      const Y =
        -reach * Math.max(0, p.shoulder) * rig.scale * 44 +
        dx * Math.sin(r) +
        dy * Math.cos(r) -
        g * (p.breath * 0.028 + p.shoulder * 0.085) * shoulder;
      for (let side = 0; side < 2; side++) {
        const z = side ? back : front,
          localZ = z * Math.cos(nod) - Y * Math.sin(nod);
        const tx = X * ca + sa * localZ,
          ty = Y * Math.cos(nod) + z * Math.sin(nod) + chin - h * 0.5;
        const depth = localZ * ca - X * sa,
          scale = mag / (1 - (0.22 * depth) / w);
        positions[j++] = 0.5 + cam.x + ((co * tx - si * ty) * scale) / aspect;
        positions[j++] = 0.5 + cam.y + (si * tx + co * ty) * scale;
        positions[j++] = (side + x / w) * 0.5;
        positions[j++] = y / h;
        positions[j++] = depth / (w * 1.6);
        positions[j++] =
          0.83 +
          0.17 * Math.min(1, Math.abs(z) / (0.48 * g)) +
          (0.065 * Math.sin(a) * (x - cx)) / w;
      }
    }
    return positions;
  }
  return { indices: new Uint16Array(indices), project };
}
