// ABS off (car.absOff, rear-drive.js): what it costs. Full brake from
// 100 km/h on a flat straight, ABS on and off: stopping distance, and the
// heading a full steering input gains in the first second of the stop.
// cd game && node Tests/abs.mjs
import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';

const straight=Array.from({length:801},(_,i)=>[2*i,0,0,2]);
function stop(absOff,steer=0){
  const d=new Drive(straight);
  d.courseWidth=()=>60;d.startS=20;d.startOffset=0;d.reset();
  if(absOff!==undefined)d.absOff=absOff;
  d.speed=d.wheelSpeed=100/3.6;
  const s0=d.s;let t=0,yaw=0,lock=0,abs=0;
  while(d.speed>.05&&t<10){
    d.tick(1/120,{brake:1,steer});
    t+=1/120;lock=Math.max(lock,d.lockup);abs+=d.pt.abs/120;
    if(Math.abs(t-1)<1e-6)yaw=d.relativeYaw;
  }
  return {dist:Math.hypot(d.s-s0,d.offset),t,yaw,lock,abs};
}
const on=stop(),off=stop(true),unset=stop(false);
assert.deepEqual(unset,on,'absOff false is the car as built');
const turnOn=stop(undefined,1),turnOff=stop(true,1);
const deg=r=>(r*180/Math.PI).toFixed(1);
// Locked tyres stop longer and barely steer. (The tyre curve past its peak,
// rear-drive.js `shape`, keeps 91% of the peak force at full slip, so the
// distance cost is small; the steering is what goes.)
assert.ok(off.dist>on.dist*1.02,'longer without ABS');
assert.ok(off.lock>.9&&on.lock<.2,'wheels lock only without ABS');
assert.ok(on.abs>.5&&off.abs===0,'ABS works only with ABS');
assert.ok(Math.abs(turnOff.yaw)<.3*Math.abs(turnOn.yaw),'no steering on locked fronts');
console.log(`PASS abs: 100-0 km/h full brake ${on.dist.toFixed(1)} m in ${on.t.toFixed(2)} s with ABS, `+
  `${off.dist.toFixed(1)} m in ${off.t.toFixed(2)} s without (+${(100*(off.dist/on.dist-1)).toFixed(0)}%); `+
  `full steer while braking turns ${deg(turnOn.yaw)}° in the first second with ABS, ${deg(turnOff.yaw)}° without: passed`);
