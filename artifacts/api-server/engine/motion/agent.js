// Public integration boundary. Accept structured actions, never executable agent text.
function agentBridge() {
  const states = {
    idle: "대기",
    listening: "경청",
    thinking: "생각",
    speaking: "응답",
  };
  function state(next) {
    if (!Object.hasOwn(states, next)) throw new TypeError("지원하지 않는 상태");
    if (next !== director.state) {
      director.state = next;
      director.since = director.time;
      if (next === "listening") director.trigger("nod", 0.48);
      if (next === "thinking") director.trigger("listen", 0.6);
      if (next === "speaking") director.trigger("nod", 0.37);
      window.dispatchEvent(new CustomEvent("iru-state", { detail: next }));
    }
    for (const b of $("states").children)
      b.setAttribute("aria-pressed", String(b.dataset.mode === next));
  }
  function command(cmd) {
    if (!cmd || typeof cmd !== "object")
      throw new TypeError("동작 메시지가 필요합니다.");
    if (cmd.gesture && !Object.hasOwn(names, cmd.gesture))
      throw new TypeError("지원하지 않는 제스처");
    if (cmd.emotion && !Object.hasOwn(moods, cmd.emotion))
      throw new TypeError("지원하지 않는 표정");
    if (cmd.state) state(cmd.state);
    if (cmd.emotion) IruMotion.expression(cmd.emotion);
    if (cmd.gesture) play(cmd.gesture);
    if (Array.isArray(cmd.gaze)) IruMotion.look(...cmd.gaze);
    if (cmd.pose) IruMotion.set(cmd.pose);
    if (cmd.camera) lens.set(cmd.camera);
    // Queue text for review only. Agent commands never authorize paid audio.
    if (typeof cmd.reply === "string")
      window.dispatchEvent(new CustomEvent("iru-reply", { detail: cmd.reply }));
  }
  async function speak(value) {
    if (movie?.busy())
      throw Error("영상 녹화 중에는 음성 입력을 변경할 수 없습니다.");
    const stream =
      typeof MediaStream !== "undefined" && value instanceof MediaStream;
    if (stream ? !value.getAudioTracks().length : !(value instanceof Blob))
      throw new TypeError("음성 Blob 또는 MediaStream이 필요합니다.");
    stopAudio();
    endReplay();
    pause(false);
    const ticket = requestId;
    try {
      await setup();
      if (requestId !== ticket) return;
      if (stream) {
        source = actx.createMediaStreamSource(value);
        source.connect(analyser);
        source.connect(actx.destination);
        const finish = () => {
          if (ticket === requestId) stopAudio();
        };
        value
          .getAudioTracks()[0]
          .addEventListener("ended", finish, { once: true });
        audio.hidden = true;
      } else {
        if (resource) URL.revokeObjectURL(resource);
        audio.src = resource = URL.createObjectURL(value);
        audio.hidden = false;
        connectFile();
        await audio.play();
      }
      if (requestId === ticket) {
        state("speaking");
        $("hint").textContent = "에이전트 음성 연결됨";
      }
    } catch (e) {
      if (requestId === ticket) {
        stopAudio();
        status("음성 형식과 브라우저 재생 권한을 확인하세요.");
      }
      throw e;
    }
  }
  for (const [mode, label] of Object.entries(states)) {
    const b = document.createElement("button");
    b.dataset.mode = mode;
    b.textContent = label;
    b.onclick = () => {
      stopAudio();
      endReplay();
      pause(false);
      state(mode);
    };
    $("states").append(b);
  }
  state("idle");
  window.addEventListener("message", (e) => {
    if (
      e.origin === "null" ||
      e.source !== parent ||
      e.origin !== window.origin ||
      e.data?.type !== "iru-agent"
    )
      return;
    try {
      command(e.data.action);
    } catch (err) {
      status(err.message);
    }
  });
  return Object.freeze({
    command,
    state,
    speak,
    stop: stopAudio,
    get current() {
      return director.state;
    },
  });
}
