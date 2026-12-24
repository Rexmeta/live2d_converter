import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const {features,Director,curves,channels}=runInNewContext(readFileSync(new URL('motion/motion.js',import.meta.url),'utf8')+';({features,Director,curves,channels})');
function tone(hz,amplitude=.22){
 const samples=Float32Array.from({length:2048},(_,i)=>amplitude*Math.sin(Math.PI*2*hz*i/48000));
 const spectrum=new Uint8Array(1024);spectrum[Math.round(hz*2048/48000)]=212;
 return features(samples,spectrum,48000);
}
const d=new Director();d.auto=false;
const base=tone(162),high=tone(270),quiet=tone(100,0);
assert(Math.abs(base.pitch-162)<3&&Math.abs(high.pitch-270)<5);
let p=d.step(.03,quiet);assert.equal(p.jaw,0);
for(let n=0;n<5;n++)p=d.step(.03,base);
assert(p.jaw>.8&&p.brow>.2&&p.shoulder>.2&&p.lean>.04&&Math.abs(p.pitch)>.1);
for(let n=0;n<5;n++)p=d.step(.03,high);assert(d.intonation>.25);
for(let n=0;n<40;n++)p=d.step(.03,quiet);assert(p.jaw<.001);
for(const [gesture,keys] of Object.entries(curves)){
 const actor=new Director();actor.auto=false;actor.trigger(gesture);
 let max=0;for(let i=0;i<160;i++){
  const pose=actor.step(1/60);assert(Object.values(pose).every(v=>Number.isFinite(v)&&Math.abs(v)<=1));max=Math.max(max,...Object.values(pose).map(Math.abs));
 }assert(max>.45,gesture);
}
const solo=new Director();solo.auto=solo.gestures=false;for(let n=0;n<10;n++)p=solo.step(.03,base);assert(p.jaw>.5&&p.shoulder===0&&p.brow===0);
solo.manual.tilt=-1;solo.gaze=[1,-1];for(let i=0;i<60;i++)p=solo.step(.02);assert(p.lookX>.8&&p.lookY<-.8&&p.tilt<-.7);
console.log('voice pitch',base.pitch,high.pitch,'gestures',Object.keys(curves).length,'channels',channels.length);
