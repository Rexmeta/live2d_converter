function movieStudio() {
  const board = $("filmCanvas"),
    ctx = board.getContext("2d"),
    note = $("filmNote"),
    voice = $("filmVoice"),
    layout = $("filmAspect"),
    size = $("filmSize"),
    level = $("filmLevel"),
    original = $("filmOriginal"),
    preview = $("filmPreview"),
    format = movieFormat();
  const native = !!window.ReactNativeWebView;
  const bg = document.createElement("video");
  bg.playsInline = true;
  bg.preload = "auto";
  const cameraOk = !!navigator.mediaDevices?.getUserMedia,
    screenOk = !!navigator.mediaDevices?.getDisplayMedia;
  let visible = false,
    x = 0.5,
    y = 1,
    drag,
    photo,
    kind = "avatar",
    videoURL,
    live,
    bgAudio,
    generation = 0,
    fileVoice,
    aiVoice,
    aiRate,
    clip,
    clipURL,
    job;
  const support =
    "이 환경은 영상 녹화를 지원하지 않습니다. ZIP의 index.html을 PC Chrome에서 열어 주세요.";
  function backgroundPhoto(url) {
    photo = null;
    if (url) {
      photo = new Image();
      photo.src = url;
    }
  }
  if (rig.scenery) backgroundPhoto("data:image/jpeg;base64," + rig.scenery);
  const sources = [...$("filmSources").children];
  const message = (text) => (note.textContent = text);
  const busy = () => !!job;
  const screenLive = () => visible && kind === "screen" && !!live && !!job;
  function formatTime(ms) {
    return [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
      .map((v) => String(v).padStart(2, "0"))
      .join(":");
  }
  function levels() {
    for (const e of [original, level])
      e.nextElementSibling.value = e.value + "%";
    job?.mix?.levels(+original.value, +level.value);
  }
  original.oninput = level.oninput = levels;
  function positioning() {
    for (const b of $("place").children)
      b.setAttribute("aria-pressed", String(+b.dataset.place === x));
    $("filmPercent").value = size.value + "%";
  }
  for (const b of $("place").children)
    b.onclick = () => {
      x = +b.dataset.place;
      y = 1;
      positioning();
    };
  size.oninput = positioning;
  function frameBox() {
    return filmBox(
      board.width,
      board.height,
      +size.value,
      x,
      y,
      canvas.width / canvas.height,
    );
  }
  board.onpointerdown = (e) => {
    const rect = board.getBoundingClientRect(),
      [, , w, h] = frameBox();
    drag = {
      startX: e.clientX,
      startY: e.clientY,
      x,
      y,
      dx: rect.width * (1 - w / board.width),
      dy: rect.height * (1 - h / board.height),
    };
    board.setPointerCapture(e.pointerId);
  };
  board.onpointermove = (e) => {
    if (!drag) return;
    if (drag.dx > 1) x = clamp(drag.x + (e.clientX - drag.startX) / drag.dx);
    if (drag.dy > 1) y = clamp(drag.y + (e.clientY - drag.startY) / drag.dy);
    positioning();
  };
  board.onlostpointercapture =
    board.onpointercancel =
    board.onpointerup =
      () => (drag = null);
  function fit() {
    if (!visible) return;
    const tall = layout.value === "tall",
      w = tall ? 720 : 1280,
      h = tall ? 1280 : 720;
    if (board.width !== w) {
      board.width = w;
      board.height = h;
    }
    board.style.width =
      Math.min(stage.clientWidth, (stage.clientHeight * w) / h) + "px";
  }
  layout.onchange = fit;
  window.addEventListener("resize", fit);
  if (window.ResizeObserver) new ResizeObserver(fit).observe(stage);
  function paint() {
    if (!visible || job?.phase === "paused") return;
    const { width: w, height: h } = board;
    const bgType = $("filmBg").value;
    let color = bgType === "scene" ? stage.dataset.scene : bgType;
    ctx.fillStyle =
      { green: "#00c749", light: "#ffffff", sky: "#b3d8ff", mint: "#a0e4cf" }[
        color
      ] || "#10101b";
    if (color === "studio") {
      const g = ctx.createRadialGradient(
        w / 2,
        h / 2,
        0,
        w / 2,
        h / 2,
        Math.max(w, h) * 0.63,
      );
      g.addColorStop(0, "#68548e");
      g.addColorStop(1, "#201d35");
      ctx.fillStyle = g;
    }
    ctx.fillRect(0, 0, w, h);
    if (color === "custom" && photo?.naturalWidth) {
      const k = Math.max(w / photo.width, h / photo.height);
      ctx.drawImage(
        photo,
        (w - k * photo.width) / 2,
        (h - k * photo.height) / 2,
        k * photo.width,
        k * photo.height,
      );
    }
    if (kind !== "avatar" && bg.readyState >= 2 && bg.videoWidth) {
      const k = Math.min(w / bg.videoWidth, h / bg.videoHeight),
        dw = k * bg.videoWidth,
        dh = k * bg.videoHeight;
      ctx.drawImage(bg, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }
    ctx.drawImage(canvas, ...frameBox());
  }
  function resetVideo() {
    generation++;
    const old = live;
    live = null;
    old?.getTracks().forEach((t) => t.stop());
    bg.onended = bg.onerror = bg.onloadeddata = null;
    bg.pause();
    bg.srcObject = null;
    bg.removeAttribute("src");
    bg.load();
    if (videoURL) URL.revokeObjectURL(videoURL);
    videoURL = null;
    kind = "avatar";
    sourceUI();
  }
  function sourceUI() {
    for (const b of sources)
      b.setAttribute("aria-pressed", String(b.dataset.src === kind));
    original.disabled = kind !== "video" && !live?.getAudioTracks().length;
    $("filmSourceInfo").textContent = {
      avatar: "화면 녹화본도 영상 파일로 가져올 수 있어요.",
      video:
        "녹화가 시작되면 처음부터 재생합니다. 마지막 장면은 종료까지 유지됩니다.",
      camera: "카메라 영상 포함 · 소리는 내레이션에서 선택하세요.",
      screen: original.disabled
        ? "화면 공유 중 · 공유 오디오 없음"
        : "화면과 공유 오디오 포함",
    }[kind];
  }
  async function choose(type, file) {
    if (job) return;
    pause(false);
    resetVideo();
    const ticket = generation;
    if (type === "avatar") {
      size.value = 90;
      x = 0.5;
      y = 1;
      positioning();
      message("아바타 단독 · 배경 탭에서 사진을 선택할 수 있어요.");
      return;
    }
    if (type === "screen" && !screenOk) {
      message(
        "화면 공유 미지원 · 기기에서 화면 녹화 후 영상 파일로 가져오세요.",
      );
      return;
    }
    if (type === "camera" && !cameraOk) {
      message("카메라 미지원 · 촬영한 영상을 파일로 가져오세요.");
      return;
    }
    try {
      if (file) {
        kind = "video";
        bg.muted = false;
        bg.onerror = () => {
          if (ticket === generation) {
            interrupt();
            resetVideo();
            message("재생할 수 없습니다. MP4 또는 WebM을 선택하세요.");
          }
        };
        bg.src = videoURL = URL.createObjectURL(file);
        message("영상 불러오는 중…");
        bg.onloadeddata = () =>
          message("영상 준비 완료 · 위치와 크기를 확인하세요.");
      } else {
        message(
          type === "screen"
            ? "이루가 아닌 다른 탭이나 창을 선택하세요."
            : "카메라 권한을 확인하세요.",
        );
        const stream = await (type === "screen"
          ? navigator.mediaDevices.getDisplayMedia({
              video: true,
              audio: true,
              selfBrowserSurface: "exclude",
              systemAudio: "include",
            })
          : navigator.mediaDevices.getUserMedia({
              video: { facingMode: "user" },
              audio: false,
            }));
        if (ticket !== generation || !visible || job) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        kind = type;
        live = stream;
        bg.muted = true;
        bg.srcObject = stream;
        stream.getVideoTracks()[0].onended = () => {
          if (ticket === generation) {
            interrupt();
            resetVideo();
            message("영상 입력이 종료되었습니다.");
          }
        };
        await bg.play();
        if (ticket !== generation) return;
        message("녹화할 화면을 확인하세요. 알림과 민감한 정보는 가려 주세요.");
      }
      size.value = 38;
      x = 1;
      y = 1;
      positioning();
      sourceUI();
    } catch {
      if (ticket === generation) {
        resetVideo();
        message(
          "공유가 취소되었거나 권한이 없습니다. 권한을 확인하거나 영상 파일을 선택하세요.",
        );
      }
    }
  }
  for (const b of sources)
    b.onclick = () =>
      b.dataset.src === "video" ? $("filmFile").click() : choose(b.dataset.src);
  $("filmFile").onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) choose("video", file);
  };
  function voiceUI() {
    const v = voice.value;
    level.disabled = v === "off";
    $("pickSound").hidden = v !== "file";
    $("filmSpeech").hidden = v !== "ai";
    $("filmHelp").hidden = !!$("readText");
    $("soundInfo").textContent = {
      mic: "녹화 시작 시 마이크 권한을 요청합니다.",
      file: fileVoice
        ? `음성 준비 · ${fileVoice.duration.toFixed(1)}초`
        : "녹화할 음성 파일을 선택하세요.",
      ai: aiVoice
        ? `마지막 합성 사용 · ${(aiVoice.duration / aiRate).toFixed(1)}초 · 재합성 없음`
        : "말하기로 대본을 합성하면 마지막 음성이 녹화에 사용됩니다.",
      off: "",
    }[v];
  }
  voice.onchange = voiceUI;
  $("pickSound").onclick = () => $("filmSound").click();
  let audioToken = 0;
  $("filmSound").onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const token = ++audioToken;
    fileVoice = null;
    voiceUI();
    message("음성 파일 분석 중…");
    try {
      await setup();
      const decoded = await actx.decodeAudioData(await f.arrayBuffer());
      if (token !== audioToken) return;
      fileVoice = decoded;
      voiceUI();
      message("음성 파일을 준비했습니다.");
    } catch {
      message("음성 파일을 열지 못했습니다. MP3 또는 WAV를 사용하세요.");
    }
  };
  function select(key) {
    if (job) {
      message("녹화를 종료하거나 취소한 뒤 탭을 바꾸세요.");
      return false;
    }
    const next = key === "movie";
    if (next === visible) return true;
    visible = next;
    stage.classList.toggle("filming", visible);
    board.hidden = !visible;
    const speech = $("iruSpeechPanel");
    if (speech) (visible ? $("speechDock") : $("voice")).prepend(speech);
    if (visible) {
      if (callOutput?.active()) {
        callOutput.end();
        message("통화 출력을 종료하고 제작 화면으로 전환했습니다.");
      }
      if (!screenOk)
        $("filmSourceInfo").title =
          "기기의 화면 녹화본을 영상 파일로 선택하세요.";
      lens.stop();
      stopAudio();
      endReplay();
      if (recording) finish();
      pause(false);
      fit();
      voiceUI();
      sourceUI();
      positioning();
      if (!format) message(support);
    } else {
      preview.pause();
      stopAudio();
      resetVideo();
    }
    return true;
  }
  function refresh() {
    const phase = job?.phase;
    $("filmConfig").disabled = !!job;
    $("filmStart").hidden = !!job;
    $("filmStart").disabled = !format || !!clip;
    $("filmPause").hidden = $("filmStop").hidden = !["live", "paused"].includes(
      phase,
    );
    $("filmPause").textContent = phase === "paused" ? "재개" : "일시정지";
    $("filmCancel").hidden = !job || phase === "encoding";
    $("filmTime").classList.toggle("live", !!job);
    $("filmBadge").hidden = phase !== "count";
    for (const b of tabs) b.disabled = !!job && b.dataset.tab !== "movie";
    if (!job) $("filmTime").textContent = clip ? "녹화 완료" : "준비";
  }
  function release(j) {
    clearInterval(j.timer);
    clearInterval(j.keep);
    clearTimeout(j.count);
    j.mix?.close();
    j.capture?.getTracks().forEach((t) => t.stop());
    if (j.mic) j.mic.getTracks().forEach((t) => t.stop());
    if (kind === "video") {
      bg.pause();
      bg.currentTime = 0;
    } else if (live) resetVideo();
    director.resetVoice();
    IruAgent.state("idle");
  }
  function finishMovie(discard = false, why = "") {
    const j = job;
    if (!j || j.phase === "encoding") return;
    j.discard = discard || !["live", "paused"].includes(j.phase);
    j.why = why;
    j.phase = "encoding";
    refresh();
    $("filmTime").textContent = "저장 준비 중";
    if (j.recorder && j.recorder.state !== "inactive") j.recorder.stop();
    else {
      job = null;
      refresh();
      message(why || "녹화를 취소했습니다.");
    }
    release(j);
  }
  function interrupt() {
    preview.pause();
    if (job) finishMovie(false);
    else if (live) resetVideo();
  }
  function setClock(j) {
    if (job === j && j.phase === "live")
      $("filmTime").textContent =
        "● REC  " + formatTime(performance.now() - j.start + j.elapsed);
  }
  async function resume(j) {
    if (kind === "video") await bg.play();
    if (job !== j || j.phase === "encoding") {
      bg.pause();
      return;
    }
    if (j.phase === "paused") j.recorder.resume();
    else j.recorder.start(1000);
    j.mix?.play();
    j.phase = "live";
    j.start = performance.now();
    refresh();
    setClock(j);
    message("녹화 중 · 종료하면 영상을 확인할 수 있습니다.");
  }
  function startCapture(j) {
    if (job !== j) return;
    try {
      paint();
      j.capture = board.captureStream(30);
      for (const t of j.mix?.stream.getAudioTracks() || [])
        j.capture.addTrack(t);
      const chunks = [],
        rec = (j.recorder = new MediaRecorder(j.capture, {
          mimeType: format,
          videoBitsPerSecond: 4000000,
        }));
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onerror = () => {
        if (job === j) {
          j.discard = true;
          j.why = "인코딩 실패 · 다른 브라우저에서 다시 시도하세요.";
          finishMovie(true, j.why);
        }
      };
      rec.onstop = () => {
        if (job !== j) return;
        if (j.phase !== "encoding") release(j);
        job = null;
        if (!j.discard && chunks.length) {
          const mime = (chunks[0].type || rec.mimeType || format).split(";")[0];
          clip = new File(
            chunks,
            `Iru-${Date.now()}.${mime.includes("mp4") ? "mp4" : "webm"}`,
            { type: mime },
          );
          preview.src = clipURL = URL.createObjectURL(clip);
          $("filmResult").hidden = false;
          message(
            `${clip.name.split(".").pop().toUpperCase()} · ${(clip.size / 1048576).toFixed(1)} MB · 저장 후 삭제하면 다시 녹화할 수 있습니다.`,
          );
        } else
          message(
            j.why ||
              (j.discard
                ? "녹화를 취소했습니다."
                : "녹화 데이터가 없습니다. 조금 더 길게 녹화하세요."),
          );
        refresh();
      };
      resume(j).catch(() => {
        if (job === j) finishMovie(true, "영상 재생을 시작하지 못했습니다.");
      });
      j.timer = setInterval(() => setClock(j), 250);
      if (kind === "screen")
        j.keep = setInterval(() => {
          if (document.hidden && job === j && render)
            advance(performance.now());
        }, 50);
    } catch {
      finishMovie(
        true,
        "녹화를 시작하지 못했습니다. 브라우저 녹화 권한과 지원 형식을 확인하세요.",
      );
    }
  }
  async function start() {
    if (job || clip || !format || !visible) return;
    if (voice.value === "mic" && !cameraOk)
      return message("마이크 미지원 · 녹음한 음성 파일을 선택하세요.");
    if (!render) return message("아바타를 불러온 뒤 다시 시도하세요.");
    if (kind !== "avatar" && bg.readyState < 2)
      return message("영상 준비가 끝날 때까지 기다려 주세요.");
    const mode = voice.value,
      buffer = mode === "file" ? fileVoice : mode === "ai" ? aiVoice : null;
    if (["ai", "file"].includes(mode) && !buffer)
      return message("먼저 음성 파일이나 AI 대본 음성을 준비하세요.");
    stopAudio();
    pause(false);
    const j = (job = { phase: "prepare", elapsed: 0 });
    refresh();
    $("filmTime").textContent = "입력 준비 중";
    try {
      if (mode !== "off" || kind === "video" || live?.getAudioTracks().length) {
        await setup();
        if (job !== j) return;
        if (mode === "mic") {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true },
            video: false,
          });
          if (job !== j) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          j.mic = stream;
          stream.getAudioTracks()[0].onended = () => {
            if (job === j) finishMovie();
          };
        }
        let track;
        if (kind === "video") {
          bgAudio ??= actx.createMediaElementSource(bg);
          track = { node: bgAudio, monitor: true };
        } else if (live?.getAudioTracks().length)
          track = { node: actx.createMediaStreamSource(live) };
        j.mix = movieMix(
          actx,
          track,
          buffer,
          mode === "ai" ? aiRate : 1,
          j.mic,
          kind !== "screen" || !live?.getAudioTracks().length,
        );
        levels();
      }
      j.phase = "count";
      refresh();
      let n = 3;
      function tick() {
        if (job !== j) return;
        if (!n) return startCapture(j);
        $("filmTime").textContent = "녹화 준비";
        $("filmBadge").textContent = n--;
        j.count = setTimeout(tick, 1000);
      }
      tick();
    } catch {
      if (job === j)
        finishMovie(
          true,
          "오디오 연결에 실패했습니다. 마이크 권한을 확인하거나 내레이션 없음을 선택하세요.",
        );
    }
  }
  $("filmStart").onclick = start;
  $("filmCancel").onclick = () => finishMovie(true);
  $("filmStop").onclick = () => finishMovie();
  $("filmPause").onclick = async () => {
    const j = job;
    if (!j) return;
    try {
      if (j.phase === "live") {
        j.recorder.pause();
        j.elapsed += performance.now() - j.start;
        j.phase = "paused";
        j.mix?.pause();
        if (kind === "video") bg.pause();
        $("filmTime").textContent = "일시정지 " + formatTime(j.elapsed);
        refresh();
        message(
          "녹화가 멈췄습니다. 라이브 입력은 재개 시 현재 시점부터 이어집니다.",
        );
      } else if (j.phase === "paused" && !j.resuming) {
        j.resuming = true;
        try {
          await resume(j);
        } finally {
          j.resuming = false;
        }
      }
    } catch {
      if (job === j)
        finishMovie(false, "일시정지를 지원하지 않아 녹화를 종료했습니다.");
    }
  };
  function clearClip() {
    preview.pause();
    preview.removeAttribute("src");
    preview.load();
    if (clipURL) URL.revokeObjectURL(clipURL);
    clipURL = clip = null;
    $("filmResult").hidden = true;
    refresh();
  }
  $("filmClear").onclick = () => {
    if (
      !window.confirm(
        "이 녹화본을 지울까요? 저장하지 않은 영상은 복구할 수 없습니다.",
      )
    )
      return;
    clearClip();
    message("녹화본을 지웠습니다.");
  };
  async function save(share) {
    if (!clip) return;
    try {
      if (native) {
        const pendingClip = clip;
        const reader = new FileReader();
        reader.onload = () =>
          clip === pendingClip &&
          window.ReactNativeWebView.postMessage(
            JSON.stringify({
              type: "iru-movie",
              mime: clip.type,
              data: reader.result.split(",")[1],
            }),
          );
        reader.onerror = () => message("공유 파일을 읽지 못했습니다.");
        if (clip.size > 24 * 1024 * 1024)
          return message(
            "앱 공유 한도는 24MB입니다. 짧게 나누거나 PC 실행판을 사용하세요.",
          );
        reader.readAsDataURL(clip);
        return;
      }
      if (share) {
        if (!navigator.canShare?.({ files: [clip] }))
          return message(
            "이 환경에서는 파일 공유를 지원하지 않습니다. 저장 후 공유하세요.",
          );
        await navigator.share({ files: [clip] });
        return;
      }
      const link = document.createElement("a");
      link.href = clipURL;
      link.download = clip.name;
      document.body.append(link);
      link.click();
      link.remove();
      message("다운로드 목록을 확인하세요. 실패하면 공유를 선택하세요.");
    } catch (e) {
      message(
        e.name === "AbortError"
          ? "공유를 취소했습니다."
          : "저장하지 못했습니다. 공간과 권한을 확인하세요. 녹화본은 유지됩니다.",
      );
    }
  }
  $("filmSave").onclick = () => save(false);
  $("filmShare").onclick = () => save(true);
  preview.onerror = () => {
    if (clip)
      message(
        "미리보기를 재생할 수 없습니다. 파일을 저장한 후 다른 플레이어에서 확인하세요.",
      );
  };
  window.addEventListener("beforeunload", (e) => {
    if (job || clip) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  window.addEventListener("pagehide", () => {
    finishMovie(true);
    resetVideo();
    clearClip();
    audioToken++;
  });
  document.addEventListener("visibilitychange", () => {
    if (visible && !document.hidden && !job) pause(false);
  });
  refresh();
  return {
    select,
    paint,
    busy,
    screenLive,
    interrupt,
    background: backgroundPhoto,
    speech(buffer, speed) {
      aiVoice = buffer;
      aiRate = speed;
      voiceUI();
    },
    input: () => (job?.phase === "live" ? job.mix?.input() : undefined),
  };
}
