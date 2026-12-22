import React from "react";
import { Platform } from "react-native";
import { WebView } from "react-native-webview";
import colors from "@/constants/colors";
export const Puppet = React.memo(function Puppet({ model }: { model: string }) {
  const server =
    Platform.OS === "web" ? "" : `https://${process.env.EXPO_PUBLIC_DOMAIN}`;
  const html = `<!doctype html>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0;color:${colors.light.ink};font:14px sans-serif;text-align:center}
canvas{width:100%;height:calc(100vh - 54px);display:block}
footer{display:flex;gap:4px;align-items:center;justify-content:center;padding:5px}
button,select{cursor:pointer;min-width:0;font:13px sans-serif;color:inherit;border:1px solid ${colors.light.soft};background:${colors.light.base};padding:9px 5px;border-radius:10px}
button:active,button.on{background:${colors.light.lavender};color:${colors.light.night}}
</style>
<canvas></canvas><footer>모델 여는 중…</footer>
<script src="${server}/api/puppet/view.js"></script><script>
const bar=document.querySelector('footer');
async function openModel(){
  if(!window.Mochi){bar.textContent='재생 파일을 불러오지 못했습니다. 네트워크를 확인하세요.';return}
  const view=new Mochi.MochiView(document.querySelector('canvas'));
  const bytes=Uint8Array.from(atob('${model}'),c=>c.charCodeAt(0));
  const m=await view.load(new File([bytes],'avatar.zip',{type:'application/zip'}));
  bar.replaceChildren();
  for(const [key,label] of Object.entries({Blink:'깜빡임',Talk:'말하기',Nod:'끄덕임',Shake:'도리도리'})){
    const btn=document.createElement('button');btn.textContent=label;
    btn.onclick=async()=>{
      try{
        if(!await m.startMotion(key,0,{priority:3}))throw Error();
        btn.className='on';
      }catch{btn.textContent='재시도'}
      setTimeout(()=>{btn.className='';btn.textContent=label},700);
    };
    bar.append(btn);
  }
  const select=document.createElement('select');select.setAttribute('aria-label','표정');
  for(const [key,label] of Object.entries({'':'표정',Smile:'미소',Sad:'슬픔',Angry:'화남',Surprised:'놀람',Shy:'수줍음',Sleepy:'졸림',Gloomy:'우울'}))select.add(new Option(label,key));
  select.onchange=async()=>{
    try{if(select.value)await m.setExpression(select.value);else m.clearExpression()}
    catch{select.value='';select.options[0].textContent='오류'}
  };
  bar.append(select);
}
openModel().catch(()=>bar.textContent='미리보기를 열 수 없습니다. WebGL 2 지원 기기에서 확인하세요.');
</script>`;
  return Platform.OS === "web" ? (
    <iframe
      title="모델 미리보기"
      style={{ width: "100%", height: "100%", border: 0 }}
      srcDoc={html}
    />
  ) : (
    <WebView
      originWhitelist={["*"]}
      source={{ html }}
      style={{ flex: 1, backgroundColor: "transparent" }}
    />
  );
});
