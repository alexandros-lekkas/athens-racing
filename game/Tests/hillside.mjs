// A car on a hillside beside the road stands on the ground: put there, or
// driven up a cut however steep. The quick half of flow.mjs's hillside case.
import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld} from '../Tools/contact.js';
const points=Array.from({length:90},(_,i)=>[i*10,0,4,4.5]);
// Flat for 17 m from the middle of the road, then the cut.
const hill=degrees=>{
  const w=new ContactWorld(points,{urban:()=>false}),slope=Math.tan(degrees*Math.PI/180);
  w.terrain=(x,y)=>4+Math.max(0,-y-17)*slope;w.shore=points.map(()=>1e3);w.finish();
  const d=new Drive(points);d.attachWorld(w);d.reset();d.s=300;
  return {d,gap:()=>{const p=d.pose();return p.z-w.terrain(p.x,p.y);}};
};
{
  const {d,gap}=hill(35);
  d.offset=-24;d.relativeYaw=Math.PI/2;d.speed=d.wheelSpeed=-11;
  let least=Infinity;
  for(let i=0;i<60;i++){d.tick(1/120,{});least=Math.min(least,gap());}
  assert.ok(d.offset<-25,'reverses up the hill');
  assert.ok(least>-.1,`put on the hill it is ${(-least).toFixed(2)} m under it`);
}
for(const degrees of [25,45,65])for(const speed of [10,20,30]){
  const {d,gap}=hill(degrees);
  d.offset=-3;d.relativeYaw=-.9;d.speed=d.wheelSpeed=speed;
  let least=Infinity,out=0;
  for(let i=0;i<360;i++){d.tick(1/120,{throttle:.5});if(!d.coast)continue;out=Math.min(out,d.offset);least=Math.min(least,gap());}
  assert.ok(out<-20,'reached the cut');
  assert.ok(least>-.3,`${degrees} degrees at ${speed} m/s: ${(-least).toFixed(2)} m under the hill`);
}
// Climbing costs the height gained, on a steep hill as on a gentle one.
for(const degrees of [20,40,60]){
  const {d}=hill(degrees);
  d.offset=-24;d.relativeYaw=-Math.PI/2;d.speed=d.wheelSpeed=36;d.tick(1/120,{});
  const z=d.pose().z,v=d.speed;
  for(let i=0;i<60;i++)d.tick(1/120,{});
  const paid=(v*v-d.speed*d.speed)/2/(9.81*(d.pose().z-z));
  assert.ok(paid>.85&&paid<1.6,`${degrees} degrees: ${paid.toFixed(2)} of the climb paid for`);
}
console.log('PASS a car on a hillside stands on the ground');
