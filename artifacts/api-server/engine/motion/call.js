// The output document owns only a projection of the vector drawing. Neither
// the controller document nor the tracking video is used as a frame source.
function callControls() {
  let session = null,
    covered = false;
  const open = $("callOpen"),
    shield = $("callShield"),
    bar = $("callBar"),
    ratio = $("callRatio"),
    mirror = $("callMirror"),
    info = $("callInfo");
  function update() {
    open.textContent = session ? "출력창 앞으로" : "아바타 출력창 열기";
    bar.hidden = !session;
    shield.textContent = covered ? "다시 표시" : "긴급 가리기";
    shield.setAttribute("aria-pressed", String(covered));
    $("callState").textContent = covered ? "가림" : "출력 중";
    $("callState").dataset.cover = String(covered);
    $("callMic").textContent = mic ? "마이크 끄기" : "마이크 켜기";
    $("callMic").setAttribute("aria-pressed", String(!!mic));
    $("callMic").disabled = covered;
    $("mic").disabled = $("webcam").disabled = covered;
  }
  function connected(s) {
    try {
      return !s.win.closed && s.win.document === s.doc && s.screen.isConnected;
    } catch {
      return false;
    }
  }
  function end(message = "출력 종료 · 이루의 마이크와 카메라를 껐습니다.") {
    if (!session) return;
    const old = session;
    session = null;
    covered = false;
    clearInterval(old.watch);
    try {
      old.screen.style.visibility = "hidden";
      old.screen.width = 1;
      if (connected(old)) old.win.close();
    } catch {}
    lens.stop();
    stopAudio();
    update();
    info.textContent = message;
  }
  function configure() {
    if (!session) return;
    const { screen } = session,
      portrait = ratio.value === "portrait";
    screen.style.width = portrait
      ? "min(100vw,56.25vh)"
      : "min(100vw,177.77778vh)";
    screen.style.aspectRatio = portrait ? "9 / 16" : "16 / 9";
    screen.style.transform = mirror.checked ? "scaleX(-1)" : "none";
    screen.style.background =
      stage.dataset.scene === "studio"
        ? "radial-gradient(#faf7ff40 .75px, transparent 1px) 0 0/23px 23px, radial-gradient(ellipse at 50% 52%,#68548e,#352e56 59%,#201d35)"
        : stage.style.background;
    // A window capture has no alpha channel. Transparent becomes black.
    screen.style.visibility = covered ? "hidden" : "visible";
  }
  function protect() {
    if (!session) return;
    covered = !covered;
    configure();
    if (covered) {
      lens.stop();
      stopAudio();
    }
    update();
    info.textContent = covered
      ? "검은 화면으로 전환했습니다. 회의 앱의 마이크는 별도로 끄세요."
      : "출력 재개 · 마이크와 카메라는 직접 다시 켜세요.";
  }
  function hotkey(e) {
    if (session && e.key === "Escape" && !e.repeat) {
      e.preventDefault();
      if (!covered) protect();
    }
  }
  function start() {
    if (session && connected(session)) {
      session.win.focus();
      return;
    }
    if (session) end();
    if (window.ReactNativeWebView) {
      info.textContent =
        "앱 안에서는 별도 출력창을 지원하지 않습니다. 실행 파일 ZIP을 PC로 옮겨 index.html을 여세요.";
      return;
    }
    let win;
    try {
      const portrait = ratio.value === "portrait";
      win = window.open(
        "about:blank",
        "_blank",
        `popup=yes,width=${portrait ? 450 : 960},height=${portrait ? 800 : 540}`,
      );
      if (!win || win.closed || win === window || win === top) throw Error();
      const doc = win.document;
      doc.title = "Iru • Avatar Output";
      doc.body.style.cssText =
        "margin:0;background:#000;display:grid;place-items:center;height:100vh;overflow:hidden;cursor:none";
      const screen = doc.createElement("canvas");
      screen.style.display = "block";
      screen.style.height = "auto";
      doc.body.append(screen);
      // Reuse the active Three scene and textures with the output window's aspect.
      const project = rig.useThree
        ? (frame) => frame(screen)
        : sceneSurface(screen, rig);
      const s = { win, doc, screen, project };
      session = s;
      const disconnect = () => {
        if (session === s)
          end("출력창 연결 종료 · 이루의 마이크와 카메라를 껐습니다.");
      };
      win.addEventListener("pagehide", disconnect, { once: true });
      win.addEventListener("keydown", hotkey);
      screen.addEventListener("webglcontextlost", disconnect, { once: true });
      s.watch = setInterval(() => {
        if (!connected(s)) disconnect();
      }, 350);
      // A background tab can lose its animation clock while the popup is visible.
      const tick = () => {
        if (session !== s) return;
        if (!connected(s)) return disconnect();
        if (document.hidden && render) advance(performance.now());
        win.requestAnimationFrame(tick);
      };
      win.requestAnimationFrame(tick);
      configure();
      update();
      pause(false);
      info.textContent =
        "OBS에서 Iru • Avatar Output 창만 선택하세요. 두 창 모두 최소화하지 마세요.";
    } catch {
      if (session) end();
      else if (win && win !== window && win !== top) win.close();
      info.textContent =
        "출력창을 열 수 없습니다. 팝업을 허용하거나 ZIP을 풀고 PC 브라우저에서 index.html을 여세요.";
    }
  }
  open.onclick = start;
  shield.onclick = protect;
  $("callEnd").onclick = () => end();
  $("callMute").onclick = () => {
    stopAudio();
    update();
    info.textContent =
      "이루의 음성 입력과 재생을 중지했습니다. 회의 앱의 마이크는 별도로 끄세요.";
  };
  $("callMic").onclick = () => {
    if (!covered) $("mic").click();
  };
  ratio.onchange = mirror.onchange = configure;
  $("callGreen").onclick = () => {
    background("green");
    info.textContent =
      "OBS의 크로마 키 필터에서 녹색을 선택하세요. 기존 배경은 배경 탭에서 다시 선택할 수 있습니다.";
  };
  window.addEventListener("keydown", hotkey);
  window.addEventListener("pagehide", () => end());
  update();
  return {
    configure,
    update,
    end,
    active: () => !!session,
    draw(flat, p, cam) {
      if (!session) return;
      if (!connected(session)) return end();
      if (covered) return;
      try {
        session.project(flat, p, cam);
      } catch {
        end("출력 오류 · 입력을 껐습니다. 출력창을 다시 여세요.");
      }
    },
  };
}
