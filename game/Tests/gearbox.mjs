import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';
import {holdManual} from '../Tools/gearbox.js';
import {PRESETS} from '../Tools/weather.js';
// Manual sequential (Settings › Driving › Gearbox): the selector held in M.
// The car holds the gear on the limiter, shifts only on a paddle, and drops
// back down by itself only when the engine would labour.
const straight=Array.from({length:801},(_,i)=>[5*i,0,0]);
const drive=new Drive(straight);
const manual=()=>holdManual(drive);
let pose,limited=0;
for(let i=0;i<6*60;i++){manual();drive.tick(1/60,{throttle:1});pose=drive.pose();if(pose.limiter)limited++;}
assert.equal(pose.gear,1,'held in first');
assert.ok(limited>30,'bounces on the limiter in first ('+limited+' frames)');
assert.ok(pose.shiftLights>=.99,'shift light full on the limiter');
const pull=k=>{for(const on of [true,false])for(let i=0;i<6;i++){manual();drive.tick(1/60,{throttle:1,[k]:on});}};
pull('shiftUp');for(let i=0;i<30;i++){manual();drive.tick(1/60,{throttle:1});}
assert.equal(drive.pose().gear,2,'one paddle pull, one gear');
pull('shiftUp');pull('shiftUp');for(let i=0;i<30;i++){manual();drive.tick(1/60,{throttle:1});}
assert.equal(drive.pose().gear,4);
// Downshift that would over-rev is refused.
const before=drive.pose().gear;
for(let i=0;i<4;i++)pull('shiftDown');
for(let i=0;i<30;i++){manual();drive.tick(1/60,{throttle:1});}
assert.ok(drive.pose().gear>=2&&drive.pose().gear<=before,'downshifts stop short of the limiter');
assert.ok(drive.pose().rpm<=7100);
// Braking to a stop drops to first by itself.
for(let i=0;i<12*60;i++){manual();drive.tick(1/60,{brake:1});}
assert.equal(drive.speed,0);
assert.equal(drive.pose().gear,1,'first at rest');
assert.equal(drive.pose().selector,'M');
// Automatic is untouched: the same throttle upshifts by itself.
const auto=new Drive(straight);
for(let i=0;i<6*60;i++)auto.tick(1/60,{throttle:1});
assert.ok(auto.pose().gear>=3&&auto.pose().selector==='D');
// An on-off throttle (the W key) at a steady speed keeps its gear. It used to
// kick down and shift back up at every tap: 12 to 14 changes in 4 s.
const cruise=kmh=>{
  const car=new Drive(Array.from({length:801},(_,i)=>[5*i,0,0]));
  car.s=500;car.speed=car.wheelSpeed=kmh/3.6;
  return car;
};
for(const kmh of [60,97,140])for(const band of [1,2,4])for(const weather of ['clear','rain']){
  const car=cruise(kmh),at=[];car.weather=PRESETS[weather];
  let on=false,gear=0;
  for(let i=0;i<16*120;i++){
    const v=car.speed*3.6;
    if(v<kmh-band)on=true;else if(v>kmh+band)on=false;
    car.fixedStep({throttle:on?1:0});
    if(i>=4*120&&gear&&car.pose().gear!==gear)at.push(i/120);
    gear=car.pose().gear;
  }
  const most=Math.max(0,...at.map(t=>at.filter(x=>x>=t&&x<t+4).length));
  assert.ok(most<=2,`${kmh} km/h ±${band}, tapped, ${weather}: ${most} gear changes in 4 s`);
}
// Flooring it from a cruise still kicks down at once.
{
  const car=cruise(97);let wait=0;
  for(let i=0;i<5*120;i++)car.fixedStep({throttle:.12});
  const from=car.pose().gear;
  while(!car.pose().shifting&&wait<120){car.fixedStep({throttle:1});wait++;}
  assert.ok(wait<=12,'kickdown starts within 0.1 s ('+wait+' steps)');
  for(let i=0;i<60;i++)car.fixedStep({throttle:1});
  assert.ok(car.pose().gear<=from-2,'kickdown from '+from+' to '+car.pose().gear);
}
// Braking only shifts down (it used to change 18 times from 100 km/h).
{
  const car=cruise(140);car.pt.selector='D';
  for(let i=0;i<60;i++)car.fixedStep({throttle:1});
  let gear=car.pose().gear;
  while(car.speed>0){car.fixedStep({brake:.4});const g=car.pose().gear;assert.ok(g<=gear,'no upshift under the brakes');gear=g;}
}
console.log('Manual gearbox: limiter hold, paddle shifts, refused over-rev, first at rest, automatic unchanged, no hunting on a tapped throttle or the brakes, kickdown at once: passed');
