import React from "react";
import { Platform } from "react-native";
import { WebView } from "react-native-webview";
import colors from "@/constants/colors";
export const Puppet = React.memo(function Puppet({ model }: { model: string }) {
  const server =
    Platform.OS === "web" ? "" : `https://${process.env.EXPO_PUBLIC_DOMAIN}`;
  const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;color:${colors.light.ink};font:14px sans-serif;text-align:center}canvas{width:100%;height:calc(100vh - 50px);display:block}button{font:13px sans-serif;color:inherit;border:1px solid ${colors.light.soft};background:${colors.light.base};padding:8px;border-radius:12px;margin:3px}</style><canvas></canvas><footer>모델 여는 중…</footer><script src="${server}/api/puppet/view.js"></script><script>
 const bar=document.querySelector('footer');(async()=>{const view=new Mochi.MochiView(document.querySelector('canvas'));const m=await view.load(new File([Uint8Array.from(atob('${model}'),c=>c.charCodeAt(0))],'avatar.zip',{type:'application/zip'}));bar.innerHTML='';for(let [k,label] of Object.entries({Blink:'눈 깜빡임',Talk:'말하기',Nod:'끄덕임',Shake:'도리도리'})){let btn=document.createElement('button');btn.textContent=label;btn.onclick=()=>m.startMotion(k,0,{priority:3});bar.append(btn)}})().catch(()=>bar.textContent='미리보기를 열 수 없습니다. WebGL 2 지원 기기를 사용하세요.');</script>`;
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
