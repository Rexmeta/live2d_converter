// Transfer shoulder rotation through elbow and cuff; feet stay planted.
function armWeights(rig, x, y) {
  if (rig.neutral || rig.live2d)
    return {
      reach: 0,
      balance: 1 - ease(((y - rig.eye) / rig.scale - 285) / 510),
    };
  const { build = 1, stature = 1 } = rig.profile || {};
  const height = ((y - rig.eye) / rig.scale - 164) / stature;
  const lateral = (x - rig.size[0] / 2) / (rig.scale * build);
  return {
    reach:
      ease((height - 55) / 342) *
      ease((lateral - 136) / 20) *
      (1 - ease((height - 460) / 165)),
    balance: 1 - ease((height - 195) / 568),
  };
}
// Project the rest pose in rig coordinates.
function makeMesh(rig) {
  const [w, h] = rig.size,
    eye = rig.eye,
    g = rig.span * rig.scale,
    cx = w / 2,
    mid = cx,
    chin = eye + (rig.neutral?.face.chin ?? rig.live2d?.chin ?? 132) * rig.scale;
  const cols = rig.profile?.scope === "full" ? 192 : 92,
    rows = 56,
    verts = [],
    indices = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        v = j / rows,
        x = u * w,
        y = v * h,
        dx = (x - mid) / g,
        dy = (y - eye) / g;
      const head = 1 - ease((y - chin + 0.35 * g) / (0.85 * g));
      const shoulder = Math.exp(-(((y - chin) / g - 0.57) ** 2));
      const depth =
        g *
        (0.52 * Math.exp(-0.84 * dx * dx - 0.51 * dy * dy) +
          0.12 * Math.exp(-11 * dx * dx - 7 * (dy - 0.34) ** 2));
      const jaw = Math.exp(-3 * dx * dx - ((y - chin) / (0.4 * g)) ** 2);
      const n = verts.length;
      verts.push({
        u,
        v,
        x,
        y,
        head,
        shoulder,
        depth,
        jaw,
        ...armWeights(rig, x, y),
      });
      if (i && j)
        indices.push(n - cols - 2, n - cols - 1, n, n - cols - 2, n, n - 1);
    }
  const xy = new Float32Array(verts.length * 4);
  function project(p, cam, aspect) {
    const mag =
      Math.min(aspect / w, 1 / h) * cam.zoom * (0.97 + p.lean * 0.045);
    const yaw = (cam.yaw * Math.PI) / 180,
      tilt = (cam.roll * Math.PI) / 180;
    const sy = Math.sin(yaw),
      cy = Math.cos(yaw),
      sr = Math.sin(tilt),
      cr = Math.cos(tilt);
    let idx = 0;
    for (const {
      u,
      v,
      x,
      y,
      head,
      shoulder,
      depth,
      jaw,
      reach,
      balance,
    } of verts) {
      const a =
        (p.tilt * 0.155 + p.sway * 0.021) * head +
        shoulder * (p.shoulder * 0.058 - p.tilt * 0.022);
      const co = Math.cos(a),
        si = Math.sin(a),
        turn = p.turn * 0.235 * head;
      const px =
        (x - cx) * (1 + 0.022 * p.breath * shoulder) * Math.cos(turn) +
        depth * Math.sin(turn);
      const py = y - chin + depth * p.pitch * 0.15 + jaw * p.jaw * g * 0.023;
      const X =
        reach * Math.max(-0.07, p.shoulder) * rig.scale * 84 +
        (rig.neutral ? 0 : p.hair || 0) *
          g *
          0.047 *
          ease((Math.abs(x - cx) / g - 0.48) / 0.6) *
          head +
        px * co -
        py * si +
        cx -
        w / 2 +
        g * (0.076 * p.sway * balance * (1 - head) + 0.036 * p.turn * head);
      const Y =
        -reach * Math.max(0, p.shoulder) * rig.scale * 44 +
        py * co +
        px * si +
        chin -
        h / 2 -
        g * (p.breath * 0.029 + p.shoulder * 0.072) * shoulder;
      const z = depth * cy - X * sy,
        scale = mag / (1 - ((z - depth) * 0.42) / w),
        tx = cy * X + sy * depth;
      xy[idx++] = 0.5 + cam.x + ((cr * tx - sr * Y) * scale) / aspect;
      xy[idx++] = 0.5 + cam.y + (sr * tx + cr * Y) * scale;
      xy[idx++] = u;
      xy[idx++] = v;
    }
    return xy;
  }
  return { project, indices: new Uint16Array(indices) };
}
function gpuSurface(gl, indices, solid, head) {
  const prog = gl.createProgram();
  for (const [type, src] of [
    [
      gl.VERTEX_SHADER,
      `attribute vec4 point; attribute vec2 depthLight; varying vec2 uv; varying float light; void main(){light=depthLight.y;uv=point.zw;gl_Position=vec4(point.x*2.-1.,1.-point.y*2.,-depthLight.x,1.);}`,
    ],
    [
      gl.FRAGMENT_SHADER,
      head
        ? `precision mediump float; varying vec2 uv; varying float light; void main(){gl_FragColor=vec4(uv,light,1.);}`
        : `precision mediump float;uniform sampler2D image;varying vec2 uv;varying float light;void main(){gl_FragColor=texture2D(image,uv)*vec4(light,light,light,1.);if(gl_FragColor.a<.01)discard;}`,
    ],
  ]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  const pos = gl.getAttribLocation(prog, "point");
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 4, gl.FLOAT, false, solid ? 24 : 0, 0);
  const dz = gl.getAttribLocation(prog, "depthLight");
  if (solid) {
    gl.enableVertexAttribArray(dz);
    gl.vertexAttribPointer(dz, 2, gl.FLOAT, false, 24, 16);
    gl.enable(gl.DEPTH_TEST);
  } else gl.vertexAttrib2f(dz, 0, 1);
  const T = gl.TEXTURE_2D;
  gl.bindTexture(T, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(T, key, gl.CLAMP_TO_EDGE);
  gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return (image, xy) => {
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bufferData(gl.ARRAY_BUFFER, xy, gl.DYNAMIC_DRAW);
    if (!head) gl.texImage2D(T, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
  };
}
// Same projected triangles on devices without WebGL. Rasterize into one buffer
// instead of clipping each triangle separately (which leaves antialias seams).
function softwareSurface(canvas, indices, solid, head) {
  const ctx = canvas.getContext("2d");
  let frame, zbuffer;
  const stride = solid ? 6 : 4;
  return (image, xy) => {
    const { width: w, height: h } = canvas;
    if (!frame || frame.width !== w || frame.height !== h)
      frame = ctx.createImageData(w, h);
    const dst = new Uint32Array(frame.data.buffer);
    dst.fill(0);
    if (solid) {
      if (zbuffer?.length !== dst.length)
        zbuffer = new Float32Array(dst.length);
      zbuffer.fill(-Infinity);
    }
    const W = image?.width,
      H = image?.height,
      src = head
        ? null
        : new Uint32Array(
            image.getContext("2d").getImageData(0, 0, W, H).data.buffer,
          );
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * stride,
        b = indices[i + 1] * stride,
        c = indices[i + 2] * stride;
      const x = xy[a] * w,
        y = xy[a + 1] * h,
        dx = xy[b] * w - x,
        dy = xy[b + 1] * h - y,
        ex = xy[c] * w - x,
        ey = xy[c + 1] * h - y;
      const det = dx * ey - dy * ex;
      if ((solid ? Math.abs(det) : det) < 0.00001) continue;
      const left = Math.max(0, Math.floor(x + Math.min(0, dx, ex))),
        right = Math.min(w, Math.ceil(x + Math.max(0, dx, ex))),
        bottom = Math.min(h, Math.ceil(y + Math.max(0, dy, ey)));
      for (
        let j = Math.max(0, Math.floor(y + Math.min(0, dy, ey)));
        j < bottom;
        j++
      )
        for (let k = left; k < right; k++) {
          const q = k + 0.5 - x,
            r = j + 0.5 - y,
            f = (q * ey - r * ex) / det,
            l = (dx * r - dy * q) / det;
          if (f < -0.00001 || l < -0.00001 || f + l > 1.00001) continue;
          const u = xy[a + 2] * (1 - f - l) + xy[b + 2] * f + xy[c + 2] * l,
            v = xy[a + 3] * (1 - f - l) + xy[b + 3] * f + xy[c + 3] * l;
          if (solid) {
            const d = xy[a + 4] * (1 - f - l) + xy[b + 4] * f + xy[c + 4] * l;
            if (d <= zbuffer[j * w + k]) continue;
            if (head) {
              const blue =
                xy[a + 5] * (1 - f - l) + xy[b + 5] * f + xy[c + 5] * l;
              zbuffer[j * w + k] = d;
              dst[j * w + k] =
                0xff000000 |
                ((blue * 255) << 16) |
                ((v * 255) << 8) |
                ((u * 255) | 0);
              continue;
            }
            const pixel =
              src[
                Math.min(H - 1, (v * H) | 0) * W + Math.min(W - 1, (u * W) | 0)
              ];
            if (!(pixel >>> 24)) continue;
            zbuffer[j * w + k] = d;
            dst[j * w + k] = pixel;
            continue;
          }
          dst[j * w + k] =
            src[
              Math.min(H - 1, (v * H) | 0) * W + Math.min(W - 1, (u * W) | 0)
            ];
        }
    }
    ctx.putImageData(frame, 0, 0);
  };
}
function sceneSurface(canvas, rig, viewport = canvas) {
  const solid = !!(rig.head || rig.volume);
  const mesh = rig.head
      ? headMesh(rig, canvas.clientWidth < 650)
      : rig.volume
        ? volumeMesh(rig)
        : makeMesh(rig),
    gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
  let paint = gl
    ? gpuSurface(gl, mesh.indices, solid, rig.head)
    : softwareSurface(canvas, mesh.indices, solid, rig.head);
  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
  canvas.addEventListener("webglcontextrestored", () => {
    paint = gpuSurface(gl, mesh.indices, solid, rig.head);
  });
  return (image, p, cam) => {
    const width = viewport.clientWidth || 360,
      height = viewport.clientHeight || 300;
    const factor = Math.min(
      devicePixelRatio || 1,
      (gl ? 1280 : 680) / Math.max(width, height),
    );
    const W = Math.round(width * factor),
      H = Math.round(height * factor);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    paint(image, mesh.project(p, cam, W / H));
  };
}
