// At most one extra redraw a frame, and none is starved (Tools/frame-turns.js).
import assert from 'node:assert/strict';
import {frameTurn} from '../Tools/frame-turns.js';
assert.equal(frameTurn({rear:.9,doors:0}),'','nothing is due');
assert.equal(frameTurn({shadow:1,rear:1}),'shadow','a tie goes to the first');
assert.equal(frameTurn({shadow:1.2,rear:1.5,doors:1}),'rear','the longest wait first');
assert.equal(frameTurn({probe:0,shadow:Infinity,screens:Infinity,rear:Infinity}),'shadow','a cut to a new view: one after another');
// The periods of Low in ms, at steady frames of 60, 40 and 20 a second.
const period={shadow:100,dial:1000/15,centre:250,rear:160,doors:160};
for(const fps of [60,40,20]){
 const last={},count={},worst={};
 for(const k in period){last[k]=0;count[k]=worst[k]=0;}
 for(let i=1;i<=fps*20;i++){
  const t=i*1000/fps,waits={};
  for(const k in period)waits[k]=(t-last[k])/period[k];
  const k=frameTurn(waits);
  if(k){worst[k]=Math.max(worst[k],t-last[k]);last[k]=t;count[k]++;}
 }
 for(const k in period)assert.ok(worst[k]<=2.2*period[k]*Math.max(1,60/fps/1.5),`${k} at ${fps} frames a second waited ${worst[k].toFixed(0)} ms`);
 console.log(`${fps} frames a second: `+Object.entries(count).map(([k,n])=>`${k} ${(n/20).toFixed(1)}`).join(', ')+' a second');
}
console.log('PASS one extra redraw a frame, none left waiting');
