export type Avatar = {
  id: string;
  name: string;
  model: string;
  preview?: string;
};
export const initial = {
  x: 1,
  y: 0.65,
  size: 120,
  dock: false,
  mode: "open" as "open" | "hidden" | "off",
};
export type Layout = typeof initial;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
export function move(
  layout: Layout,
  dx: number,
  dy: number,
  w: number,
  h: number,
  release: boolean,
) {
  const x = clamp(layout.x + dx / Math.max(w, 1));
  return {
    ...layout,
    x: release && layout.dock ? Math.round(x) : x,
    y: clamp(layout.y + dy / Math.max(1, h)),
  };
}
export function restore(raw: string | null) {
  if (!raw) return initial;
  const value = JSON.parse(raw);
  if (
    !["open", "hidden", "off"].includes(value.mode) ||
    typeof value.dock !== "boolean" ||
    ![96, 120, 144, 168].includes(value.size) ||
    ![value.x, value.y].every(
      (n: number) => Number.isFinite(n) && clamp(n) === n,
    )
  )
    return initial;
  return value as Layout;
}
export function miniPage(model: string, capture: boolean) {
  // Capture immediately after drawing (WebGL may discard the buffer before the next frame).
  const extra = `<style>body,main,section{display:block!important;width:100%!important;height:100vh!important;min-height:0!important;padding:0!important;overflow:hidden}aside,header,footer,video{display:none!important}#err{font-size:11px}</style><script>
 (()=>{const raf=window.requestAnimationFrame.bind(window);let saved=${!capture};
 window.requestAnimationFrame=fn=>setTimeout(()=>raf(t=>{fn(t);
 if(saved||!document.getElementById('err')?.hidden)return;
 const canvas=document.querySelector('canvas'); if(!canvas?.width)return;
 const out=document.createElement('canvas');out.width=320;out.height=400;
 out.getContext('2d').drawImage(canvas,0,0,320,400);
 const png=out.toDataURL('image/png');saved=true;
 if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(png);else parent.postMessage(png,'*');
 }),48);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)window.IruMotion?.pause(false)});
 })()</script>`;
  return model.replace("</head>", () => extra + "</head>");
}
