// Frame pacing and the automatic render size (Tools/pace.js) on made-up screens and machines.
//   node Tests/pace.mjs
import assert from 'node:assert/strict';
import {framePace,STEPS} from '../Tools/pace.js';

// A screen of `hz`, and a machine whose picture number i takes cost(i,scale) ms.
function play({hz,cost,seconds=60,allowed=true,gpu,running=()=>true}){
 const log=[];let resized=0;
 const g=framePace({allowed:()=>allowed,gpu:gpu?()=>({p50:gpu(g.scale)}):undefined,resized:()=>resized++,report:r=>log.push(r)});
 const beat=1000/hz,shown=[];let ready=0,i=0,last=0;
 for(let k=1;k*beat<seconds*1000;k++){
  const t=k*beat;
  if(t<ready-1e-6)continue;                       // still busy: this refresh is missed
  if(g.skip(t))continue;
  g.frame(t,running(t));
  if(last)shown.push([t,t-last]);last=t;
  ready=t+cost(i++,g.scale);
 }
 const end=shown.filter(([t])=>t>seconds*1000-10000).map(([,d])=>d).sort((a,b)=>a-b);
 return {g,log,resized,median:end[end.length>>1],p95:end[Math.floor(end.length*.95)],p5:end[Math.floor(end.length*.05)]};
}
const near=(a,b,why)=>assert.ok(Math.abs(a-b)<.5,why+': '+a+' against '+b);

// Fast enough for 120: left alone.
let r=play({hz:120,cost:()=>6});
assert.equal(r.g.every,1);assert.equal(r.log.length,0);near(r.median,8.33,'120 kept');
// The MacBook's swing: light frames in one refresh, heavy ones in two: a steady 60.
r=play({hz:120,cost:i=>[7,15,7,12][i%4]});
assert.equal(r.g.every,2);assert.equal(r.g.step,0);near(r.p5,16.67,'even');near(r.p95,16.67,'even');
assert.deepEqual(r.log.map(x=>x.why),['rhythm']);
// Heavier: every fourth over 16.7 ms too, in proportion to the pixels: a little size as well.
r=play({hz:120,cost:(i,s)=>(i%4?13:19)*s*s});
near(r.p95,16.67,'even at a smaller size');assert.ok(r.g.step>=1&&r.g.step<=2,'step '+r.g.step);
assert.ok(!r.g.spent);
// The same on a 60 Hz screen: only the size.
r=play({hz:60,cost:(i,s)=>(i%4?13:19)*s*s});
assert.equal(r.g.every,1);near(r.p95,16.67,'60 held');assert.ok(r.g.step>=1&&r.g.step<=2);
// Slow for another reason: three steps are tried once, taken back, and the level is next.
r=play({hz:60,cost:()=>25,seconds:120});
assert.equal(r.g.step,0);assert.ok(r.g.spent);assert.equal(r.log.filter(x=>x.why==='down').length,1);assert.equal(r.resized,2);
// The graphics card is known to be idle most of the time: the size is not touched at all.
r=play({hz:60,cost:()=>25,gpu:()=>5});
assert.ok(r.g.spent);assert.equal(r.resized,0);
// Never enough: down to the smallest size, then the level.
r=play({hz:60,cost:(i,s)=>40*s*s,seconds:120});
assert.equal(r.g.scale,STEPS.at(-1));assert.ok(r.g.spent);
// Never up and down: over ten minutes the size only ever falls.
r=play({hz:120,cost:(i,s)=>(9+8*Math.sin(i/900)**2+(i%3?0:4))*s*s,seconds:600});
const steps=r.log.map(x=>x.step);assert.deepEqual(steps,[...steps].sort((a,b)=>a-b));assert.ok(r.log.length<=6);
// One pause of half a second, or a rare slow frame, changes nothing.
r=play({hz:120,cost:i=>i%600===599?200:i%50===49?20:6});
assert.equal(r.log.length,0);
// A chosen resolution is never touched; the rhythm still is.
r=play({hz:120,cost:(i,s)=>(i%4?13:19)*s*s,allowed:false});
assert.equal(r.g.step,0);assert.equal(r.resized,0);assert.ok(r.g.spent);
r=play({hz:120,cost:i=>[7,15,7,12][i%4],allowed:false});assert.equal(r.g.every,2);assert.equal(r.resized,0);
// Not while waiting at the start, and 90 Hz and unlocked test browsers are left alone.
r=play({hz:120,cost:i=>[7,15][i%2],running:()=>false});assert.equal(r.g.every,1);
r=play({hz:90,cost:i=>[7,15][i%2],seconds:30});assert.equal(r.g.every,1);
r=play({hz:1000,cost:i=>[2,5][i%2],seconds:20});assert.equal(r.g.every,1);
console.log('PASS even rhythm on fast screens, render size before level, never back up, chosen resolution untouched');
