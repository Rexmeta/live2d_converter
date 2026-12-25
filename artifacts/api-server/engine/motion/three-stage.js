// Exported as one offline IIFE. Each surface receives only freshly drawn paths,
// never the uploaded pixels. All lengths use the rig's eye-space coordinates.
import {
  WebGLRenderer,
  Scene,
  OrthographicCamera,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  CanvasTexture,
  LinearFilter,
  DoubleSide,
  Vector2,
  Vector3,
  REVISION,
} from "three";

const vertexShader = `
uniform vec2 size;
uniform float scale, eye, radius, chin, hairLength;
uniform vec3 head, body;
uniform vec2 cameraAngles;
uniform float depthGain, lag, jaw;
varying vec2 tex;
varying vec3 normalView;
varying float strand;
mat2 spin(float a) {
  float c=cos(a), s=sin(a);
  return mat2(c,s,-s,c);
}
void main(){
  tex=uv;
  float x=position.x/scale;
  float y=(size.y*.5-position.y-eye)/scale;
  float pitch=head.y;
  float turn=head.x;
  float tilt=head.z;
  float nod=body.x, sway=body.y, breath=body.z;
  float neck=chin+.18*radius;
  float shoulders=exp(-pow(abs(y-neck-45.)/100.,2.));
  float soft=1.-smoothstep(240.,810.,y);
  float u=x/radius;
  float v=(y+18.)/(chin+44.);
  float onFace=exp(-1.13*u*u-.68*v*v);
  float nose=exp(-16.*u*u-.5*pow(abs(y-26.)/21.,2.));
  float weight=smoothstep(4.,max(55.,hairLength),y);
  float angle=cameraAngles.x;
  // Limit foreshortening when a gesture and the camera turn the same way.
  #if PART != 1
    float combined=angle+turn;
    if(abs(combined)>.5)turn=sign(combined)*(.5+.19*(1.-exp(-5.*(abs(combined)-.5))))-angle;
  #endif
  float z;
  vec3 n;
  strand=0.;
  #if PART == 1
    // Body pivots at the waist while shoulder action follows the sleeve paths.
    float chest=exp(-.48*u*u-.000032*pow(abs(y-neck-113.),2.));
    z=radius*(.51*chest-.21);
    n=vec3(u*.53,(y-neck-92.)*.002,1.);
    turn*=.14*soft;
    pitch=0.;
    tilt=(nod*.051-head.z*.12)*shoulders;
    x*=1.+breath*shoulders*.018;
    y-=(breath*3.4+nod*7.4)*shoulders;
    x+=sway*8.*soft;
    angle*=.72;
  #else
    float cheek=exp(-.55*u*u-.52*v*v);
    z=radius*(.36*onFace+.29*cheek+.072*nose+.105);
    n=vec3(u*.78+u*1.84*nose,v*.64,1.);
    #if PART == 0
      float root=1.-smoothstep(-90.,42.,y);
      z=mix(-radius*(.32+.12*onFace),z+radius*.11,root);
      // Roots follow the scalp. Spring lag increases toward the tips.
      strand=weight;
      x+=lag*(4.+weight*24.)*smoothstep(-95.,50.,y);
      turn*=1.-weight*.42;
      tilt*=1.-weight*.66;
      pitch*=.45+.55*root;
    #elif PART == 3
      strand=smoothstep(.55,1.,abs(u))*weight;
      // The face and its fringe share a support surface across the eyes.
      // Lateral locks lift away from the cheek below the jaw.
      z+=radius*(.022+.12*smoothstep(.83,1.24,abs(u))+.13*strand);
      x+=lag*(1.5+strand*15.);
      tilt*=1.-strand*.34;
      n=vec3(u*.68,v*.48,1.);
    #else
      y+=jaw*2.7*exp(-u*u*3.-.001*pow(abs(y-chin),2.));
    #endif
    x+=turn*9.;
  #endif
  // Rotate local 3D vertices around the neck, then apply the camera orbit.
  vec3 q=vec3(x,y-neck,z*depthGain);
  q.yz=spin(-pitch)*q.yz;
  q.xz=spin(-turn)*q.xz;
  q.xy=spin(tilt)*q.xy;
  q.y+=neck+(eye-size.y*.5)/scale;
  q.xz=spin(-angle)*q.xz;
  q.xy=spin(cameraAngles.y)*q.xy;
  n.yz=spin(-pitch)*n.yz;
  n.xz=spin(-turn-angle)*n.xz;
  n.xy=spin(tilt+cameraAngles.y)*n.xy;
  normalView=normalize(n);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(q.x*scale,-q.y*scale,q.z*scale,1.);
}`;

const fragmentShader = `
uniform sampler2D paint;
uniform sampler2D occluder;
uniform float keyLight,depthGain,scale;
uniform vec2 size;
varying vec2 tex;
varying vec3 normalView;
varying float strand;
void main(){
  vec4 color=texture2D(paint,tex);
  if(color.a<.002)discard;
  vec3 n=normalize(normalView);
  vec3 lamp=normalize(vec3(keyLight*1.35,-.46,.84));
  float lit=dot(n,lamp);
  float cel=smoothstep(.18,.52,lit);
  #if PART == 2
    cel=mix(.5,1.,cel);
  #endif
  vec3 mult=mix(vec3(.81,.79,.89),vec3(1.015,.996,.983),cel);
  float shade=0.;
  #if PART == 1 || PART == 2
    // Hair casts onto skin and the chin casts onto the collar.
    vec2 delta=vec2(keyLight,1.)*scale/size;
    shade=.68*texture2D(occluder,tex+delta*5.).a+.32*texture2D(occluder,tex+delta*8.).a;
  #endif
  float shine=0.;
  #if PART == 0 || PART == 3
    shine=.13*pow(max(0.,dot(n,normalize(lamp+vec3(0.,0.,1.)))),19.);
    shine+=.09*strand*smoothstep(.35,.76,abs(n.x));
  #endif
  vec3 litColor=color.rgb*mult*(1.-shade*vec3(.13,.18,.15))+shine*vec3(1.,.91,.79);
  gl_FragColor=vec4(mix(color.rgb,litColor,depthGain),color.a);
}`;

function layerFor(group) {
  switch (group) {
    case "backHair":
    case "ears":
      return 0;
    case "legs":
    case "neck":
    case "sleeves":
    case "torso":
    case "collar":
    case "ribbon":
      return 1;
    case "face":
    case "nose":
    case "eyeLeft":
    case "eyeRight":
    case "mouth":
    case "brows":
      return 2;
    default:
      return 3;
  }
}

function createScene(rig, viewport, api, lost) {
  const surface = document.createElement("canvas");
  const gl = surface.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
  });
  if (!gl) return null;
  const gpu = new WebGLRenderer({
    canvas: surface,
    context: gl,
    alpha: true,
    antialias: true,
  });
  let failed = false;
  gpu.debug.onShaderError = () => {
    failed = true;
  };
  surface.addEventListener("webglcontextlost", lost);
  gpu.setClearColor(0, 0);
  const scene = new Scene(),
    camera = new OrthographicCamera(-1, 1, 1, -1, 1, 6000);
  camera.position.z = 3000;
  const [w, h] = rig.size;
  const density =
    viewport.clientWidth > 0 && viewport.clientWidth < 540 ? 0.75 : 1;
  const params = {
    size: { value: new Vector2(w, h) },
    scale: { value: rig.scale },
    eye: { value: rig.eye },
    radius: { value: rig.neutral.face.width },
    chin: { value: rig.neutral.face.chin },
    hairLength: { value: 0 },
    head: { value: new Vector3() },
    body: { value: new Vector3() },
    cameraAngles: { value: new Vector2() },
    depthGain: { value: 1 },
    lag: { value: 0 },
    keyLight: { value: 0 },
    jaw: { value: 0 },
  };
  const geometry = new PlaneGeometry(
    w,
    h,
    72,
    rig.profile.scope === "full" ? 136 : 88,
  );
  const layers = Array.from({ length: 4 }, () => {
    const canvas = document.createElement("canvas");
    canvas.width = w * density;
    canvas.height = h * density;
    const ctx = canvas.getContext("2d");
    ctx.scale(density, density);
    const texture = new CanvasTexture(canvas);
    texture.minFilter = texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    return { ctx, texture };
  });
  const materials = layers.map(({ texture }, i) => {
    const mat = new ShaderMaterial({
      defines: { PART: i },
      vertexShader,
      fragmentShader,
      uniforms: {
        ...params,
        paint: { value: texture },
        occluder: { value: layers[Math.min(i + 1, 3)].texture },
      },
      transparent: true,
      side: DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    mat.forceSinglePass = true;
    const mesh = new Mesh(geometry, mat);
    mesh.name = ["Back hair", "Clothing", "Face", "Fringe"][i];
    mesh.renderOrder = i;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mat;
  });
  let stamp,
    previous = [];
  function update(p, cam) {
    if (gl.isContextLost()) throw Error("WebGL context lost");
    const { artStyle, adjustments, hair } = rig.neutral;
    const key = JSON.stringify([artStyle, adjustments]);
    const changed = stamp !== key;
    stamp = key;
    const next = [
      artStyle === "cat" ? [p.tilt, p.lid].join() : 0,
      p.shoulder,
      [
        p.turn,
        p.lookX,
        p.lookY,
        p.lid,
        p.wink,
        p.brow,
        p.jaw,
        p.round,
        p.smile,
        p.wide,
      ].join(),
      0,
    ];
    const dirty = next.map((v, i) => changed || v !== previous[i]);
    // Draw at most once per pose, and only upload surfaces that changed.
    // Spring motion is applied to vertices so it never accumulates twice.
    if (dirty.some(Boolean)) {
      const batch = layers.map(() => []);
      for (const path of api.paths(rig, { ...p, hair: 0 }))
        batch[layerFor(path.group)].push(path);
      layers.forEach(({ ctx, texture }, i) => {
        if (!dirty[i]) return;
        ctx.clearRect(0, 0, w, h);
        api.paintPaths(ctx, rig, batch[i]);
        texture.needsUpdate = true;
      });
      previous = next;
    }
    const depth = cam.depth ?? 0.82;
    params.depthGain.value = depth;
    params.head.value.set(
      p.turn * 0.36,
      p.pitch * 0.245,
      p.tilt * 0.18 + p.sway * 0.024,
    );
    params.body.value.set(p.shoulder, p.sway, p.breath);
    params.jaw.value = p.jaw;
    params.lag.value = (p.hair || 0) * (cam.spring ?? 0.72);
    params.hairLength.value =
      Math.max(...hair.lengths) + (adjustments?.length || 0) * 85;
    params.cameraAngles.value.set(
      (cam.yaw * Math.PI) / 180,
      (cam.roll * Math.PI) / 180,
    );
    params.keyLight.value = cam.light ?? -0.55;
  }
  function draw(width, height, pose, cam) {
    if (surface.width !== width || surface.height !== height)
      gpu.setSize(width, height, false);
    const aspect = width / height;
    const heightUnits =
      1 / (Math.min(aspect / w, 1 / h) * cam.zoom * (0.97 + pose.lean * 0.045));
    const widthUnits = heightUnits * aspect;
    camera.left = (-0.5 - cam.x) * widthUnits;
    camera.right = (0.5 - cam.x) * widthUnits;
    camera.top = (0.5 + cam.y) * heightUnits;
    camera.bottom = (-0.5 + cam.y) * heightUnits;
    camera.updateProjectionMatrix();
    gpu.render(scene, camera);
    if (failed || gl.isContextLost()) throw Error("WebGL program unavailable");
    return surface;
  }
  function dispose() {
    surface.removeEventListener("webglcontextlost", lost);
    for (const { texture } of layers) texture.dispose();
    for (const material of materials) material.dispose();
    geometry.dispose();
    gpu.dispose();
    if (!gl.isContextLost()) gpu.forceContextLoss();
  }
  return { update, draw, dispose };
}

export function createPlayer(canvas, rig, api) {
  let scene,
    mode = "flat",
    dead = false;
  const doc = canvas.ownerDocument;
  const panel = doc.createElement("div"),
    buttons = doc.createElement("div"),
    note = doc.createElement("p");
  buttons.className = "row";
  panel.append(buttons, note);
  doc.getElementById("camera").prepend(panel);
  function button(row, id, text, action) {
    const b = doc.createElement("button");
    b.id = id;
    b.textContent = text;
    b.onclick = action;
    row.append(b);
    return b;
  }
  const flat = button(buttons, "renderFlat", "2D", () => render.mode("flat"));
  const three = button(buttons, "renderThree", "Three.js 2.5D", () =>
    render.mode("three"),
  );
  const angles = doc.createElement("div");
  angles.className = "row";
  panel.append(angles);
  for (const [name, yaw] of [
    ["왼쪽", -24],
    ["정면", 0],
    ["오른쪽", 24],
  ]) {
    button(angles, "view" + yaw, name, () => api.setCamera({ yaw }));
  }
  function refresh() {
    canvas.dataset.renderer = mode;
    const active = mode === "three";
    doc.querySelector("header span").textContent = active
      ? "IRU · 2.5D"
      : "IRU · 2D";
    flat.setAttribute("aria-pressed", String(!active));
    three.setAttribute("aria-pressed", String(active));
    three.disabled = !scene;
    note.textContent = !scene
      ? "WebGL 2를 사용할 수 없어 2D로 재생합니다."
      : active
        ? "Three.js r" +
          REVISION +
          " · 시점을 바꾸고 조명과 입체감을 조절해 보세요."
        : "2D · 기존 정자세 렌더링";
    for (const label of doc.querySelectorAll("#lens [data-three]"))
      label.style.display = active ? "" : "none";
  }
  function fail(e) {
    console.warn("Three.js unavailable", e);
    mode = "flat";
    const previous = scene;
    scene = null;
    refresh();
    previous?.dispose();
  }
  try {
    scene = createScene(rig, canvas, api, fail);
  } catch (e) {
    fail(e);
  }
  if (scene && rig.threeSettings?.mode !== "flat") mode = "three";
  refresh();
  let raw, project, texture;
  const viewport = {};
  function render(p, cam) {
    if (dead) return;
    if (mode === "three")
      try {
        scene.update(p, cam);
      } catch (e) {
        fail(e);
      }
    let painted = false;
    function present(target) {
      let src;
      const w = target.clientWidth || 360,
        h = target.clientHeight || 300;
      if (mode === "three")
        try {
          const factor = Math.min(devicePixelRatio || 1, 1280 / Math.max(w, h));
          src = scene.draw(
            Math.max(1, Math.round(w * factor)),
            Math.max(1, Math.round(h * factor)),
            p,
            cam,
          );
        } catch (e) {
          fail(e);
        }
      if (!src) {
        if (!project) {
          raw = doc.createElement("canvas");
          project = api.sceneSurface(raw, rig, viewport);
          texture = doc.createElement("canvas");
          [texture.width, texture.height] = rig.size;
        }
        if (!painted) {
          const ctx = texture.getContext("2d");
          ctx.clearRect(0, 0, ...rig.size);
          api.drawDesign(ctx, rig, p);
          painted = true;
        }
        viewport.clientWidth = w;
        viewport.clientHeight = h;
        project(texture, p, cam);
        src = raw;
      }
      if (target.width !== src.width) target.width = src.width;
      if (target.height !== src.height) target.height = src.height;
      const g = target.getContext("2d");
      g.clearRect(0, 0, target.width, target.height);
      g.drawImage(src, 0, 0);
    }
    present(canvas);
    api.output(present);
  }
  render.mode = (which) => {
    if (which === undefined) return mode;
    if (dead || (which !== "flat" && (which !== "three" || !scene)))
      return false;
    mode = which;
    refresh();
    return true;
  };
  render.dispose = () => {
    dead = true;
    scene?.dispose();
    scene = null;
  };
  return render;
}
