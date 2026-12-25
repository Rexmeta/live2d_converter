import type { VoiceChoice } from "@workspace/api-client-react";
import colors from "@/constants/colors";
const c = colors.light;
export const sample =
  "안녕하세요! 저는 이루예요. 오늘은 어떤 이야기를 나눠 볼까요?";

// This panel exists only in the app. The offline archive has no API bridge.
export function speechPanel(html: string, selection?: VoiceChoice) {
  const preview = !html;
  const markup = preview
    ? `<meta name="viewport" content="width=device-width, initial-scale=1"><style>
  body{margin:0;font:13px/1.5 system-ui;color:${c.soft};background:${c.base}}
  button{font:600 15px system-ui;width:100%;padding:12px;border:1px solid ${c.line};border-radius:14px;background:${c.surface};color:${c.ink}}
  </style><div id="voice"></div><script>
  let context,node;
  function stopAudio(){
    if(node){node.onended=null;node.stop();node.disconnect();node=null;}
    window.dispatchEvent(new Event('iru-audio-stop'));
  }
  async function prepareSpeech(){
    stopAudio();
    context ??= new (window.AudioContext || window.webkitAudioContext)();
    await context.resume();
    if(context.state!=='running') throw Error();
    return async (bytes,speed,active)=>{
      const buffer=await context.decodeAudioData(bytes);
      if(!active())return;
      node=context.createBufferSource(); node.buffer=buffer; node.playbackRate.value=speed;
      node.connect(context.destination); node.onended=()=>{node=null;window.dispatchEvent(new Event('iru-audio-ended'));stopAudio()}; node.start();
    };
  }
  window.addEventListener('message',e=>{if(e.data==='iru-stop-inputs')stopAudio()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopAudio()});
  </script>`
    : html;
  const controls = !selection
    ? "<p>AI 음성은 설정 → 음성 모델에서 연결하세요.</p>"
    : `
  ${
    preview
      ? ""
      : `<b>${selection.provider === "gemini" ? "Gemini" : "OpenAI"} · ${selection.model} · ${selection.voice} · ${selection.speed}×</b>
  <p>AI 합성 음성 · 입력 문장은 ${selection.provider === "gemini" ? "Gemini로 전송되며 Google 계정에 사용량이 반영됩니다." : "OpenAI로 전송되며 Replit 크레딧이 차감됩니다."}</p>
  <textarea aria-label="테스트 문장 또는 에이전트 답변" id="speechText" rows="2" maxlength="300" style="margin-top:8px;width:100%;resize:vertical;border-radius:10px;background:${c.night};color:${c.ink};font:16px system-ui;padding:9px;border:1px solid ${c.glow}" placeholder="문장 또는 에이전트 답변 (300자 이내)">${sample}</textarea>`
  }
  <div class="row"><button class="primary" id="readText">${preview ? "미리듣기" : "말하기"} · ${selection.provider === "gemini" ? "Google 사용량 발생" : "유료"}</button><button hidden id="endSpeech">중지</button>${preview ? "" : '<button id="example">한국어 예문</button>'}</div>
  <div role="status" id="speechNote"></div>`;
  const script = `<script>(()=>{
    const panel=document.createElement('div');
    panel.id='iruSpeechPanel';panel.innerHTML=${JSON.stringify(controls)};
    document.getElementById('voice').prepend(panel);
    const start=document.getElementById('readText'); if(!start)return;
    const input=document.getElementById('speechText'), stop=document.getElementById('endSpeech'), note=document.getElementById('speechNote');
    const initial=start.textContent;
    function send(data){
      const message={type:'iru-speech',...data};
      if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify(message));
      else parent.postMessage(message,window.origin);
    }
    let serial=0, current=0, playAudio, timer, retryRequestId=null, retryText='';
    function makeRequestId(){return crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2);}
    window.addEventListener('iru-audio-ended',()=>{retryRequestId=null;retryText='';});
    window.addEventListener('iru-audio-stop',()=>{
      if(current)send({cancel:current});
      clearTimeout(timer);current=0;playAudio=null;
      start.hidden=false;stop.hidden=true;start.textContent=initial;note.textContent='';
    });
    function fail(message){stopAudio(); note.textContent=message;start.textContent='재시도 · 유료';}
    if(input){
      const setText=text=>{
        stopAudio(); input.value=text;
        if(text.length>300)note.textContent='300자 이내로 줄여 주세요.';
      };
      document.getElementById('example').onclick=()=>setText(${JSON.stringify(sample)});
      window.addEventListener('iru-reply',e=>{
        document.querySelector('[data-tab="voice"]').click();setText(e.detail);
      });
    }
    stop.onclick=()=>stopAudio();
    start.onclick=async e=>{
      if(!e.isTrusted || current)return;
      const text=input?input.value.trim():${JSON.stringify(sample)};
      if(!text || text.length>300){note.textContent='1~300자의 문장을 입력하세요.';return;}
      if(retryText!==text){retryText=text;retryRequestId=null;}
      retryRequestId??=makeRequestId();
      const ready=prepareSpeech();
      const id=current=++serial;
      start.hidden=true;stop.hidden=false;note.textContent='음성 준비 중…';
      timer=setTimeout(()=>{if(id===current)fail('응답이 없습니다. 연결과 오디오 권한을 확인하세요.');},55000);
      try{
        const play=await ready;
        if(id!==current || !play)return;
        playAudio=play;send({id,text,requestId:retryRequestId});
      }catch{if(id===current)fail('오디오 재생 권한을 확인하세요.');}
    };
    window.receiveSpeech=async ({id,wav,error,retryable})=>{
      if(id!==current || !playAudio)return;
      if(error){if(retryable)retryRequestId=null;return fail(error);}
      try{
        await playAudio(Uint8Array.from(atob(wav),x=>x.charCodeAt(0)).buffer,${selection?.speed ?? 1},()=>id===current);
        if(id===current){clearTimeout(timer);note.textContent='AI 음성 재생 중';}
      }catch{if(id===current)fail('음성을 재생할 수 없습니다.');}
    };
    window.addEventListener('message',e=>{
      if(e.source===parent && e.origin===window.origin && e.data?.type==='iru-speech-result')window.receiveSpeech(e.data);
    });
  })()</script>`;
  return preview
    ? markup + script
    : markup.replace("</body>", () => script + "</body>");
}
