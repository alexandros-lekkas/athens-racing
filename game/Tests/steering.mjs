// Steering feel on keys and stick: how a turn builds and how it ends.
// Usage: node Tests/steering.mjs
import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';
const plane=Array.from({length:2001},(_,i)=>[5*i,0,0]);
// Hold a full input for 1.3 s, let go: ms to 90% of the turn rate, and the
// swing back past straight as a share of it.
const turn=(kmh,input)=>{
  const car=new Drive(plane),rates=[];
  car.courseWidth=()=>1e6;car.s=3000;car.speed=car.wheelSpeed=kmh/3.6;
  for(let i=0;i<480;i++){car.fixedStep({throttle:.35,...(i>=36&&i<192?input:{})});rates.push(car.yawRate);}
  const held=rates.slice(140,190).reduce((a,x)=>a+x,0)/50;
  return {ms:(rates.findIndex(x=>x/held>=.9)-35)/.12,back:Math.max(0,...rates.slice(192).map(x=>-x/held))};
};
const out=[];
for(const [kmh,keyBack,stickBack,keyMs] of [[50,.02,.02,400],[100,.03,.03,310],[150,.18,.14,350],[200,.42,.42,370]]){
  const key=turn(kmh,{keySteer:1}),stick=turn(kmh,{steer:1});
  out.push(`${kmh}: key ${key.ms.toFixed(0)} ms, back ${(100*key.back).toFixed(0)}%, stick ${stick.ms.toFixed(0)} ms, back ${(100*stick.back).toFixed(0)}%`);
  assert.ok(key.back<keyBack,`${kmh} km/h: a released key swings back ${(100*key.back).toFixed(0)}%`);
  assert.ok(key.ms<keyMs,`${kmh} km/h: a key takes ${key.ms.toFixed(0)} ms to 90% of the turn rate`);
  assert.ok(stick.back<stickBack,`${kmh} km/h: a released stick swings back ${(100*stick.back).toFixed(0)}%`);
}
// A 20 deg slide at 120 km/h with DSC off: seen 0.25 s late, countersteered on
// keys by what the driver saw 0.15 s ago. Straight again, no spin the other way.
let slide=0,settled=0;
{
  const car=new Drive(plane),v=120/3.6,seen=[],deg=Math.PI/180;
  car.courseWidth=()=>1e6;car.stability=0;car.s=3000;
  car.speed=car.wheelSpeed=v*Math.cos(20*deg);car.lateral=-v*Math.sin(20*deg);car.yawRate=24*deg;car.relativeYaw=20*deg;
  for(let i=0;i<600;i++){
    const slip=Math.atan2(-car.lateral,Math.max(1,car.speed))/deg;
    seen.push(slip+.1*car.yawRate/deg);if(i>12)slide=Math.max(slide,-slip);
    if(Math.abs(slip)>3)settled=(i+1)/120;
    const s=i<30?0:seen[i-18];
    car.fixedStep({keySteer:s>4?-1:s<-4?1:0,throttle:.25});
  }
  assert.ok(slide<20&&settled<3,`the slide ends: ${settled.toFixed(2)} s, ${slide.toFixed(0)}° the other way`);
}
console.log('PASS steering, to 90% of the turn rate and back past straight on release: '+out.join('; ')+`; 20° slide caught in ${settled.toFixed(2)} s`);
