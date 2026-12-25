const cameraLimits = {
  zoom: [0.55, 4, 1, "확대"],
  x: [-0.85, 0.85, 0, "좌우"],
  y: [-1.4, 1.4, 0, "상하"],
  yaw: [-32, 32, 0, "시점"],
  roll: [-25, 25, 0, "회전"],
};
function cameraControls(canvas, rig) {
  if (rig.useThree) {
    cameraLimits.light = [-1, 1, -0.55, "조명"];
    cameraLimits.depth = [0, 1, 0.82, "입체감"];
    cameraLimits.spring = [0, 1, 0.72, "머릿결"];
  }
  if (rig.head) {
    cameraLimits.yaw = [-45, 45, 0, "회전각"];
    cameraLimits.light = [-1, 1, -0.53, "조명 방향"];
  }
  if (rig.volume) cameraLimits.yaw = [-180, 180, 0, "회전각"];
  const config = {},
    inputs = {},
    pointers = new Map(),
    video = $("tracking");
  let stream = null,
    tracker = null,
    serial = 0,
    timer,
    baseline = null,
    offset = [0, 0, 0],
    goal = [0, 0, 0];
  function set(values = {}) {
    for (const [key, [min, max, init]] of Object.entries(cameraLimits)) {
      const value = values[key];
      if (Number.isFinite(value)) config[key] = clamp(value, min, max);
      else config[key] ??= init;
      inputs[key].value = config[key];
      inputs[key].nextElementSibling.value =
        key === "zoom"
          ? `${Math.round(config[key] * 100)}%`
          : key === "yaw" || key === "roll"
            ? `${Math.round(config[key])}°`
            : Math.round(config[key] * 100);
    }
  }
  for (const [key, [min, max, init, text]] of Object.entries(cameraLimits)) {
    const label = document.createElement("label"),
      input = document.createElement("input"),
      title = document.createElement("span");
    title.textContent = text;
    Object.assign(input, {
      type: "range",
      min,
      max,
      step: max > 5 ? 1 : 0.005,
      value: init,
    });
    if (rig.useThree && ["light", "spring", "depth"].includes(key))
      label.dataset.three = "";
    inputs[key] = input;
    input.oninput = () => set({ [key]: +input.value });
    label.append(title, input, document.createElement("output"));
    $("lens").append(label);
  }
  function center(zoom) {
    const eye = rig.eye,
      [w, h] = rig.size,
      a = canvas.clientWidth / canvas.clientHeight;
    const m = Math.min(a / w, 1 / h) * zoom * 0.97;
    set({
      zoom,
      x: 0,
      y: zoom === 1 ? 0 : ((h - 2 * eye) * m) / 2 - 0.08,
      yaw: 0,
      roll: 0,
    });
  }
  set(rig.threeSettings || {});
  $("wide").onclick = () => center(1);
  $("close").onclick = () =>
    center(clamp((0.36 * rig.size[0]) / (rig.scale * rig.span), 1.25, 3.65));
  $("medium").onclick = () => center(1.22);
  const active = () => !$("camera").hidden;
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (active()) {
        e.preventDefault();
        set({ zoom: config.zoom * Math.exp(-e.deltaY * 0.0015) });
      }
    },
    { passive: false },
  );
  canvas.addEventListener("pointerdown", (e) => {
    if (active()) {
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      canvas.setPointerCapture(e.pointerId);
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const old = pointers.get(e.pointerId);
    if (!old || !active()) return;
    const x = e.clientX,
      y = e.clientY,
      other = Array.from(pointers.entries()).find(
        ([id]) => id !== e.pointerId,
      )?.[1];
    if (other) {
      const dist = (a, b) =>
        Math.max(8, Math.hypot(a - other[0], b - other[1]));
      set({ zoom: (config.zoom * dist(x, y)) / dist(...old) });
    } else
      set({
        x: config.x + (x - old[0]) / canvas.clientWidth,
        y: config.y + (y - old[1]) / canvas.clientHeight,
      });
    pointers.set(e.pointerId, [x, y]);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(type, (e) => pointers.delete(e.pointerId));
  function stop() {
    serial++;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
    video.hidden = true;
    baseline = null;
    tracker = null;
    goal = offset = [0, 0, 0];
    $("webcam").textContent = "기기 카메라 켜기";
    $("calibrate").disabled = true;
    $("trackingInfo").textContent =
      "기기 카메라는 선택 사항이며 영상은 전송하지 않습니다.";
  }
  const surface = document.createElement("canvas");
  surface.width = 96;
  surface.height = 72;
  const ctx = surface.getContext("2d", { willReadFrequently: true });
  async function measure(token) {
    if (token !== serial || !stream) return;
    let x, y, size;
    try {
      if (tracker) {
        const [face] = await tracker.detect(video);
        if (token !== serial) return;
        if (face) {
          const b = face.boundingBox;
          x = (b.x + b.width / 2) / video.videoWidth;
          y = (b.y + b.height / 2) / video.videoHeight;
          size = b.width / video.videoWidth;
        }
      } else {
        ctx.drawImage(video, 0, 0, 96, 72);
        const data = ctx.getImageData(0, 0, 96, 72).data;
        const result = matchPatch(data, baseline?.patch);
        if (result) {
          [x, y, size] = result.coords;
          if (!baseline) baseline = { x, y, size, patch: result.patch };
        }
      }
      if (x !== undefined) {
        baseline ??= { x, y, size };
        goal = [
          clamp((baseline.x - x) * 0.8, -0.25, 0.25),
          clamp((y - baseline.y) * 0.65, -0.2, 0.2),
          clamp(size / baseline.size - 1, -0.28, 0.35),
        ];
        $("trackingInfo").textContent = tracker
          ? "얼굴 위치와 거리에 맞춰 구도를 조절합니다."
          : "중앙 영역을 추적합니다. 얼굴을 중앙에 두고 기준을 잡으세요.";
      } else {
        goal = [0, 0, 0];
        $("trackingInfo").textContent =
          "추적 대상을 찾지 못했습니다. 밝은 곳에서 기준을 다시 잡으세요.";
      }
    } catch {
      if (token !== serial) return;
      tracker = null;
      baseline = null;
    }
    if (token === serial) timer = setTimeout(() => measure(token), 82);
  }
  $("calibrate").onclick = () => {
    baseline = null;
    goal = [0, 0, 0];
  };
  $("webcam").onclick = async () => {
    if (stream) {
      stop();
      return;
    }
    pause(false);
    const token = ++serial;
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 320 },
          height: { ideal: 240 },
        },
        audio: false,
      });
      if (token !== serial) {
        acquired.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = acquired;
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (token !== serial) return;
      stream.getVideoTracks()[0].onended = stop;
      if (window.FaceDetector)
        try {
          tracker = new FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
        } catch {}
      $("webcam").textContent = "카메라 끄기";
      $("calibrate").disabled = false;
      measure(token);
    } catch {
      if (token === serial) {
        stop();
        $("trackingInfo").textContent =
          "기기 카메라를 열 수 없습니다. HTTPS에서 권한을 허용하거나 수동으로 조정하세요.";
      }
    }
  };
  return {
    active,
    set,
    stop,
    read() {
      offset = offset.map((v, i) => smooth(v, goal[i], 0.16));
      return {
        ...config,
        x: config.x + offset[0],
        y: config.y + offset[1],
        zoom: config.zoom * (1 + offset[2]),
      };
    },
  };
}
// Zero-mean normalized correlation for browsers without a face detector.
function matchPatch(data, patch) {
  const gray = new Float32Array(96 * 72);
  for (let i = 0; i < gray.length; i++) gray[i] = data[4 * i + 1];
  const sample = (x, y, s, k) =>
    gray[
      Math.round(y + (((k / 10) | 0) - 5) * s * 2.6) * 96 +
        Math.round(x + ((k % 10) - 5) * s * 2)
    ];
  if (!patch) {
    patch = Float32Array.from({ length: 100 }, (_, k) => sample(48, 36, 1, k));
    const mean = patch.reduce((a, b) => a + b) / 100;
    patch = patch.map((v) => v - mean);
    const norm = Math.hypot(...patch);
    if (norm < 95) return null;
    return { patch: patch.map((v) => v / norm), coords: [0.5, 0.5, 1] };
  }
  let best = 0.62,
    coords;
  for (const s of [1, 0.85, 1.15, 0.7, 1.3])
    for (let y = 18; y <= 54; y += 2)
      for (let x = 16; x <= 80; x += 2) {
        let sum = 0,
          power = 0,
          cross = 0;
        for (let k = 0; k < 100; k++) {
          const v = sample(x, y, s, k);
          sum += v;
          power += v * v;
          cross += patch[k] * v;
        }
        const score = cross / Math.sqrt(Math.max(1, power - (sum * sum) / 100));
        if (score > best) {
          best = score;
          coords = [x / 96, y / 72, s];
        }
      }
  return coords ? { coords } : null;
}
