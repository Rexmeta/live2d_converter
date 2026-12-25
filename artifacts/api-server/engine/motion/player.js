const rig = JSON.parse(document.getElementById("rig").textContent),
  director = new Director();
const $ = (id) => document.getElementById(id),
  canvas = document.querySelector("canvas"),
  audio = document.querySelector("audio");
const originalPage = rig.neutral
  ? document.documentElement.cloneNode(true)
  : null;
document.querySelector("h1").textContent = rig.name;
document.title = rig.name + " · Iru Scene";
const status = (text) => {
  $("status").textContent = text;
};
const stage = document.querySelector("section");
const bgOptions = {
  studio: ["스튜디오", ""],
  sky: ["하늘", "#b3d8ff"],
  mint: ["민트", "#a0e4cf"],
  green: ["그린", "#00c749"],
  transparent: ["투명", "none"],
};
let callOutput, movie;
function background(key, custom) {
  stage.dataset.scene = key;
  stage.style.background = custom
    ? `center/cover no-repeat url("${custom}")`
    : bgOptions[key][1];
  movie?.background(custom);
  callOutput?.configure();
  for (const btn of $("backgrounds").children)
    btn.setAttribute("aria-pressed", String(btn.dataset.bg === key));
}
for (const [key, [label]] of Object.entries(bgOptions)) {
  const b = document.createElement("button");
  b.textContent = label;
  b.dataset.bg = key;
  b.onclick = () => background(key);
  $("backgrounds").append(b);
}
$("resetBg").onclick = () =>
  background(
    rig.background,
    rig.scenery ? "data:image/jpeg;base64," + rig.scenery : null,
  );
$("resetBg").click();
$("replaceBg").onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  e.target.value = "";
  if (
    file.size > 8 * 1024 * 1024 ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type)
  )
    return status("8MB 이하 JPG, PNG, WebP 이미지를 선택하세요.");
  const r = new FileReader();
  r.onload = async () => {
    const im = new Image();
    im.src = r.result;
    try {
      await im.decode();
      background("custom", r.result);
      status("");
    } catch {
      status("배경 이미지를 읽을 수 없습니다.");
    }
  };
  r.readAsDataURL(file);
};
if (rig.volume) document.querySelector("header span").textContent = "IRU · 3D";
let paused = false,
  demo = false,
  render,
  source = null,
  actx = null,
  analyser = null,
  wave,
  bins,
  media = null,
  mic = null,
  resource = "",
  requestId = 0,
  recording = false,
  replaying = false,
  frames = [],
  clock = 0,
  index = 0;
const lens = cameraControls(canvas, rig);
if (rig.head) {
  document.querySelector("header span").textContent = "IRU · 실사 실험";
  const tools = document.createElement("div");
  tools.className = "row";
  for (const yaw of [-45, 0, 45]) {
    const b = document.createElement("button");
    b.textContent = yaw ? yaw + "°" : "정면";
    b.onclick = () => lens.set({ yaw });
    tools.append(b);
  }
  $("motion").prepend(tools);
  const hint = document.createElement("p");
  hint.textContent =
    "얼굴 깊이·가려진 부분은 추정입니다. 카메라 탭에서 조명을 조절하세요.";
  tools.after(hint);
}
let lastPose;
const names = {
  nod: "끄덕임",
  present: "손짓",
  shake: "도리도리",
  wink: "윙크",
  laugh: "웃음",
  bow: "인사",
  surprise: "놀람",
  listen: "갸웃",
  blink: "눈 깜빡임",
};
const pressed = (id, value) =>
  $(id).setAttribute("aria-pressed", String(value));
const tabs = document.querySelectorAll("[data-tab]");
for (const b of tabs)
  b.onclick = () => {
    if (!movie?.select(b.dataset.tab)) return;
    for (const x of tabs) x.setAttribute("aria-pressed", String(x === b));
    for (const panel of document.querySelectorAll(".panel"))
      panel.hidden = panel.id !== b.dataset.tab;
    $("hint").textContent = lens.active()
      ? "드래그로 구도 이동 · 휠 또는 핀치로 확대"
      : "드래그로 시선 이동 · 탭으로 윙크";
    director.gaze = [0, 0];
  };
function play(key) {
  if (replaying) endReplay();
  if (paused) pause(false);
  director.trigger(key);
  $("hint").textContent = names[key] || "사용자 동작";
}
for (const [k, text] of Object.entries(names)) {
  const b = document.createElement("button");
  b.textContent = text;
  b.onclick = () => play(k);
  $("actions").append(b);
}
const reset = document.createElement("button");
reset.textContent = "기본 자세";
reset.onclick = () => resetAll();
$("actions").append(reset);
$("mood").onchange = (e) => (director.mood = e.target.value);
for (const key of ["strength", "sensitivity"])
  $(key).oninput = (e) => (director[key] = +e.target.value);
for (const key of ["auto", "follow"])
  $(key).onclick = () => {
    director[key] = !director[key];
    pressed(key, director[key]);
    if (!director.follow) director.gaze = [0, 0];
  };
$("gestures").onchange = () => (director.gestures = $("gestures").checked);
const bind = { accent: "nod", rise: "listen", pause: "auto" };
for (const [key, title] of Object.entries({
  accent: "강한 발음",
  rise: "높아진 음",
  pause: "문장 사이 쉼",
})) {
  const label = document.createElement("label"),
    select = document.createElement("select");
  label.append(title, select);
  select.add(new Option("동작 없음", "none"));
  if (key === "pause") select.add(new Option("자동", "auto"));
  for (const [k, text] of Object.entries(names))
    select.add(new Option(text, k));
  const custom = new Option("내 기록 동작", "custom");
  custom.disabled = true;
  select.add(custom);
  select.value = bind[key];
  select.onchange = () => {
    bind[key] = select.value;
    if (key === "pause") director.pauseGesture = select.value;
  };
  $("bindings").append(label);
}
const sliders = {};
const controls = [
  "회전",
  "끄덕임",
  "기울기",
  "눈 좌우",
  "눈 상하",
  "눈썹",
  "눈 감기",
  "윙크",
  "미소",
  "입 열기",
  "입 모양",
  "눈 크기",
  "앞뒤",
  "어깨",
  "호흡",
  "상체",
];
for (const [i, key] of channels.entries()) {
  const label = document.createElement("label"),
    txt = document.createElement("span"),
    input = document.createElement("input");
  txt.textContent = controls[i];
  input.type = "range";
  input.min = ["lid", "wink", "jaw"].includes(key) ? 0 : -1;
  input.max = 1;
  input.step = 0.01;
  input.value = 0;
  input.oninput = () => (director.manual[key] = +input.value);
  label.append(txt, input);
  $("pose").append(label);
  sliders[key] = input;
}
function resetAll() {
  stopAudio();
  endReplay();
  director.pose = blank();
  director.hair = director.hairSpeed = 0;
  director.manual = blank();
  director.events = [];
  director.gaze = [0, 0];
  director.mood = $("mood").value = "neutral";
  for (const s of Object.values(sliders)) s.value = 0;
  director.strength = 1;
  $("strength").value = 1;
}
$("reset").onclick = resetAll;
let setArtStyle;
if (rig.neutral) {
  const paints = new Map([
    ["atelier", "일러스트"],
    ["anime", "일본 애니"],
    ["cel", "수채 애니"],
    ["romance", "순정만화"],
    ["caricature", "캐리커처"],
    ["cat", "고양이"],
  ]);
  const chooser = document.createElement("div");
  chooser.id = "artStyles";
  chooser.setAttribute("role", "group");
  chooser.setAttribute("aria-label", "화풍");
  function chooseStyle(style) {
    if (!paints.has(style)) return false;
    rig.neutral.artStyle = style;
    for (const chip of chooser.children)
      chip.setAttribute("aria-pressed", String(chip.dataset.paint === style));
    return true;
  }
  for (const [key, label] of paints) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.dataset.paint = key;
    chip.onclick = () => chooseStyle(key);
    // Draw a small portrait from the same geometry. No image URLs or network.
    const portrait = document.createElement("canvas");
    portrait.width = 132;
    portrait.height = 102;
    portrait.setAttribute("aria-hidden", "true");
    const view = {
      ...rig,
      neutral: { ...rig.neutral, artStyle: key },
      size: [132, 102],
      scale: 0.32,
      eye: 65,
    };
    drawDesign(portrait.getContext("2d"), view, blank());
    chip.append(portrait, label);
    chooser.append(chip);
  }
  chooseStyle(rig.neutral.artStyle || "atelier");
  $("motion").prepend(chooser);
  setArtStyle = chooseStyle;
  document.querySelector("header span").textContent = "IRU · 정자세";
  const adjustments = (rig.neutral.adjustments ??= {});
  const panel = document.createElement("div");
  panel.id = "character";
  const inputs = [];
  for (const [id, title] of [
    ["eyes", "눈 크기"],
    ["iris", "홍채"],
    ["lips", "입 위치"],
    ["bangs", "앞머리"],
    ["shoulder", "어깨 폭"],
    ["length", "머리 길이"],
  ]) {
    const label = document.createElement("label"),
      text = document.createElement("span"),
      input = document.createElement("input");
    text.textContent = title;
    input.type = "range";
    input.min = -1;
    input.max = 1;
    input.step = 0.02;
    input.value = adjustments[id] ?? 0;
    input.oninput = () => (adjustments[id] = +input.value);
    label.append(text, input);
    panel.append(label);
    inputs.push(input);
  }
  const reset = document.createElement("button"),
    save = document.createElement("button"),
    tools = document.createElement("div"),
    title = document.createElement("b");
  title.textContent = "외형 보정";
  tools.className = "row";
  reset.textContent = "외형 초기화";
  reset.onclick = () => {
    for (const input of inputs) {
      input.value = 0;
      input.oninput();
    }
  };
  save.textContent = "보정본 HTML 저장";
  save.onclick = () => {
    // Export the pristine template. Never serialize live forms, keys, or media.
    const copy = originalPage.cloneNode(true);
    const data = JSON.parse(copy.querySelector("#rig").textContent);
    data.neutral.adjustments = adjustments;
    data.neutral.artStyle = rig.neutral.artStyle;
    if (rig.useThree) {
      const { depth, light, spring } = lens.read();
      data.threeSettings = {
        depth,
        light,
        spring,
        mode: render?.mode?.() || "three",
      };
    }
    copy.querySelector("#rig").textContent = JSON.stringify(data).replaceAll(
      "<",
      "\\u003c",
    );
    const url = URL.createObjectURL(
      new Blob(["<!doctype html>", copy.outerHTML], {
        type: "text/html;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "Iru-Custom.html";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  tools.append(reset, save);
  $("tune").prepend(title, panel, tools);
}

$("still").onclick = () => {
  stopAudio();
  director.auto = director.follow = false;
  director.events = [];
  pressed("auto", false);
  pressed("follow", false);
};
let down;
function track(e) {
  if (lens.active() || !director.follow) return;
  const b = canvas.getBoundingClientRect();
  director.gaze = [
    clamp((2 * (e.clientX - b.left)) / b.width - 1, -1, 1),
    clamp((2 * (e.clientY - b.top)) / b.height - 1, -1, 1),
  ];
}
canvas.onpointermove = track;
canvas.onpointerdown = (e) => {
  if (lens.active()) return;
  down = [e.clientX, e.clientY];
  canvas.setPointerCapture(e.pointerId);
  track(e);
};
canvas.onpointerup = (e) => {
  if (
    !lens.active() &&
    down &&
    Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8
  )
    play("wink");
  down = null;
};
canvas.onpointerleave = () => {
  director.gaze = [0, 0];
};
function pause(value) {
  paused = value;
  $("pause").textContent = paused ? "재생" : "일시 정지";
  if (paused) {
    movie?.interrupt();
    lens.stop();
    audio.pause();
    stopAudio();
  }
}
$("pause").onclick = () => pause(!paused);
function stopAudio() {
  window.dispatchEvent(new Event("iru-audio-stop"));
  window.IruAgent?.state("idle");
  requestId++;
  demo = false;
  pressed("demo", false);
  audio.pause();
  if (mic) {
    mic.getTracks().forEach((t) => t.stop());
    mic = null;
  }
  if (source) {
    if (source.buffer) {
      source.onended = null;
      source.stop();
    }
    source.disconnect();
  }
  source = null;
  director.resetVoice();
  callOutput?.update();
  $("mic").textContent = "마이크 켜기";
  $("hint").textContent = "드래그로 시선 이동 · 탭으로 윙크";
  $("meter").value = 0;
  status("");
}
// Reserve the audio input on a user gesture, before the async voice response.
async function prepareSpeech() {
  stopAudio();
  endReplay();
  pause(false);
  audio.hidden = true;
  const ticket = requestId;
  await setup();
  if (ticket !== requestId) return;
  IruAgent.state("thinking");
  return async (bytes, speed) => {
    const decoded = await actx.decodeAudioData(bytes);
    if (ticket !== requestId) return;
    movie?.speech(decoded, speed);
    const node = actx.createBufferSource();
    node.buffer = decoded;
    node.playbackRate.value = speed;
    node.connect(analyser);
    node.connect(actx.destination);
    node.onended = () => {
      if (ticket === requestId) stopAudio();
    };
    node.start();
    source = node;
    IruAgent.state("speaking");
    $("hint").textContent = "AI 음성 재생 중";
  };
}
async function setup() {
  if (!actx) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw Error("Web Audio 미지원");
    actx = new Audio();
    analyser = actx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.36;
    wave = new Float32Array(analyser.fftSize);
    bins = new Uint8Array(analyser.frequencyBinCount);
  }
  await actx.resume();
  if (actx.state !== "running") throw Error("오디오를 재생할 수 없습니다.");
}
$("mic").onclick = async () => {
  const active = !!mic;
  stopAudio();
  if (active) return;
  endReplay();
  pause(false);
  const id = requestId;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Error();
    status("마이크 권한 확인 중…");
    await setup();
    if (id !== requestId) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    if (id !== requestId) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    mic = stream;
    source = actx.createMediaStreamSource(stream);
    source.connect(analyser);
    IruAgent.state("speaking");
    callOutput?.update();
    $("mic").textContent = "마이크 끄기";
    $("hint").textContent = "마이크 입력 중";
    status("말소리에 맞춰 움직입니다.");
    mic.getAudioTracks()[0].onended = stopAudio;
  } catch {
    if (id === requestId) {
      stopAudio();
      status(
        "마이크를 열지 못했습니다. 브라우저에서 권한을 허용하거나 음성 파일을 선택하세요.",
      );
    }
  }
};
function connectFile() {
  if (!media) media = actx.createMediaElementSource(audio);
  if (source !== media) {
    if (source) source.disconnect();
    source = media;
    source.connect(actx.destination);
    source.connect(analyser);
  }
}
$("file").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  stopAudio();
  endReplay();
  pause(false);
  if (resource) URL.revokeObjectURL(resource);
  audio.src = resource = URL.createObjectURL(file);
  audio.hidden = false;
  e.target.value = "";
  const ticket = requestId;
  try {
    await setup();
    if (ticket !== requestId) return;
    connectFile();
    await audio.play();
  } catch {
    status("파일의 재생 버튼을 눌러 주세요. 지원 형식: MP3, WAV 등");
  }
};
audio.onplay = async () => {
  if (mic || demo) {
    stopAudio();
    await audio.play();
    return;
  }
  endReplay();
  pause(false);
  try {
    await setup();
    if (!audio.paused) {
      connectFile();
      IruAgent.state("speaking");
      $("hint").textContent = "음성 파일 재생 중";
      status("");
    }
  } catch {
    status("브라우저에서 오디오 사용을 허용하세요.");
  }
};
audio.onended = () => {
  if (source === media) stopAudio();
};
audio.onpause = () => {
  if (audio.paused && source === media) IruAgent.state("idle");
  if (source === media && !demo && !mic) $("hint").textContent = "음성 정지";
};
audio.onerror = () =>
  status("이 파일은 재생할 수 없습니다. MP3 또는 WAV로 시도하세요.");
$("demo").onclick = () => {
  const next = !demo;
  stopAudio();
  endReplay();
  pause(false);
  demo = next;
  pressed("demo", demo);
  if (demo) {
    IruAgent.state("speaking");
    $("hint").textContent = "음성 리듬 시연 · 무음";
    status("다시 누르면 시연이 끝납니다.");
  }
};
function input() {
  if (movie?.busy()) return movie.input();
  if (demo) {
    const t = director.time,
      b = t % 3.5;
    return {
      rms:
        b < 2.6
          ? 0.16 *
            Math.max(0, Math.sin(t * 15.5)) *
            (0.68 + 0.32 * Math.cos(t * 5))
          : 0,
      pitch: 180 + 61 * Math.sin(4 * t),
      brightness: 0.32 + 0.24 * Math.cos(t * 9),
    };
  }
  if (!source || (source === media && audio.paused)) return;
  analyser.getFloatTimeDomainData(wave);
  analyser.getByteFrequencyData(bins);
  return features(wave, bins, actx.sampleRate);
}
function finish() {
  if (frames.length > 1) {
    // Save as an accent gesture without overriding microphone lip movement.
    curves.custom = [
      [0, {}],
      ...frames.map(([t, p]) => [
        t + 0.08,
        Object.fromEntries(
          channels
            .filter((k) => !["jaw", "round"].includes(k))
            .map((k) => [k, p[k]]),
        ),
      ]),
      [frames.at(-1)[0] + 0.33, {}],
    ];
    for (const opt of document.querySelectorAll('option[value="custom"]'))
      opt.disabled = false;
  }
  recording = false;
  $("hint").textContent = "동작 기록 완료";
  $("record").textContent = "동작 기록";
  $("save").disabled = $("replay").disabled = !frames.length;
  status(
    `${clock.toFixed(1)}초 기록 · ${frames.length} 프레임 · 음성 탭에서 내 기록 동작을 연결할 수 있어요.`,
  );
}
function endReplay() {
  if (replaying) {
    replaying = false;
    $("replay").textContent = "다시 재생";
    status("재생 종료");
  }
}
$("record").onclick = () => {
  if (recording) {
    finish();
    return;
  }
  endReplay();
  frames = [];
  recording = true;
  clock = 0;
  pause(false);
  $("record").textContent = "기록 종료";
  $("save").disabled = $("replay").disabled = true;
};
$("replay").onclick = () => {
  if (replaying) return endReplay();
  stopAudio();
  pause(false);
  clock = 0;
  index = 0;
  lens.stop();
  replaying = true;
  $("replay").textContent = "재생 종료";
};
$("save").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify({ version: 1, frames })], {
      type: "application/json",
    }),
  );
  link.download = "iru-motion.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
};
$("load").onchange = async (e) => {
  try {
    const f = e.target.files[0];
    if (!f || f.size > 4e6) throw Error();
    const data = JSON.parse(await f.text());
    if (
      data.version !== 1 ||
      !Array.isArray(data.frames) ||
      !data.frames.length ||
      data.frames.length > 4000 ||
      !data.frames.every(
        ([t, p, view], i) =>
          (view === undefined ||
            Object.entries(cameraLimits).every(
              ([key, [a, b]]) =>
                (rig.useThree &&
                  ["light", "depth", "spring"].includes(key) &&
                  view?.[key] === undefined) ||
                (Number.isFinite(view?.[key]) &&
                  view[key] >= a - 0.9 &&
                  view[key] <= b + 1.1 &&
                  (key !== "zoom" || view[key] > 0.25)),
            )) &&
          Number.isFinite(t) &&
          t >= 0 &&
          t <= 60.1 &&
          (!i || t > data.frames[i - 1][0]) &&
          [...channels, "hair"].every(
            (k) => Number.isFinite(p[k]) && Math.abs(p[k]) <= 1,
          ),
      )
    )
      throw Error();
    endReplay();
    frames = data.frames;
    clock = frames.at(-1)[0];
    finish();
  } catch {
    status("유효한 Iru Scene JSON 파일이 아닙니다.");
  } finally {
    e.target.value = "";
  }
};
let sampleStart = 0,
  drawCount = 0;
let last = 0,
  lastBeat = -2,
  high = false;
function frame(ms) {
  if (!document.hidden) advance(ms);
  requestAnimationFrame(frame);
}
function advance(ms) {
  const dt = Math.min(0.05, (ms - last) / 1000);
  last = ms;
  if (!paused) {
    const sample = input();
    let p = director.step(dt, sample),
      view = lens.read();
    if (sample && director.gestures) {
      const t = director.time;
      const rise = director.intonation > 0.32 && director.level > 0.2;
      const k =
        rise && !high ? "rise" : director.accent > 0.52 ? "accent" : null;
      high = rise;
      if (k && bind[k] !== "none" && t - lastBeat > 0.84) {
        if (
          bind[k] !== "custom" ||
          !director.events.some((e) => e.keys === curves.custom)
        )
          director.trigger(bind[k], 0.72);
        lastBeat = t;
      }
    }
    $("meter").value = director.level;
    if (recording) {
      clock += dt;
      if (!frames.length || clock - frames.at(-1)[0] >= 0.025)
        frames.push([clock, p, view]);
      $("hint").textContent = `기록 중 ${clock.toFixed(1)} / 60초`;
      if (clock >= 60) finish();
    }
    if (replaying) {
      clock += dt;
      while (index < frames.length - 1 && frames[index + 1][0] <= clock)
        index++;
      p = frames[index][1];
      view = frames[index][2] ?? view;
      if (frames[index][2]) lens.set(view);
      if (clock > frames.at(-1)[0] + 0.08) endReplay();
    }
    lastPose = p;
    render(p, view);
    if (demo && !document.hidden) {
      if (!sampleStart) sampleStart = ms;
      else if (++drawCount && ms - sampleStart >= 2000) {
        $("hint").textContent =
          `무음 시연 · ${((drawCount * 1000) / (ms - sampleStart)).toFixed(1)} fps`;
        sampleStart = ms;
        drawCount = 0;
      }
    } else {
      sampleStart = 0;
      drawCount = 0;
    }
  } else if (lastPose) render(lastPose, lens.read());
  movie?.paint();
}
window.IruMotion = {
  set(values) {
    for (const [k, v] of Object.entries(values))
      if (sliders[k] && Number.isFinite(v)) {
        sliders[k].value = v;
        director.manual[k] = +sliders[k].value;
      }
  },
  ...(setArtStyle ? { style: setArtStyle } : {}),
  camera: lens.set,
  ...(rig.useThree ? { renderer: (mode) => render?.mode?.(mode) } : {}),
  gesture: play,
  expression(key) {
    if (Object.hasOwn(moods, key)) director.mood = $("mood").value = key;
  },
  look(x, y) {
    if (Number.isFinite(x) && Number.isFinite(y))
      director.gaze = [clamp(x, -1, 1), clamp(y, -1, 1)];
  },
  reset: resetAll,
  pause,
  channels: [...channels],
};
window.addEventListener("message", (e) => {
  if (e.source === parent && e.data === "iru-stop-inputs") {
    callOutput?.end();
    pause(true);
  }
});
window.addEventListener("pagehide", (event) => {
  if (!event.persisted) render?.dispose?.();
  lens.stop();
  stopAudio();
  if (resource) URL.revokeObjectURL(resource);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && !callOutput?.active() && !movie?.screenLive())
    pause(true);
});
movie = movieStudio();
callOutput = callControls();
window.IruAgent = agentBridge();
renderer(canvas, rig)
  .then((draw) => {
    render = draw;
    $("err").hidden = true;
    requestAnimationFrame(frame);
  })
  .catch(() => {
    $("err").textContent =
      "아바타를 열지 못했습니다. 브라우저에서 다시 열어 주세요.";
  });
