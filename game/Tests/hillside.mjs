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
// Across the slope: standing, the tyres hold it at 25 degrees and not at 55.
// (At 55 degrees a car that slides on its tyres goes 1.3 to 5 m in 1.5 s; one in free fall would go further.)
for(const [degrees,controls,low,high] of [[25,{},0,.3],[25,{brake:1},0,.1],[55,{},1.3,5],[55,{brake:1},1.3,5]]){
  const {d}=hill(degrees);
  d.offset=-40;d.relativeYaw=0;d.speed=d.wheelSpeed=0;
  for(let i=0;i<180;i++)d.tick(1/120,controls);
  const down=d.offset+40;
  assert.ok(down>=low-.01&&down<=high,`${degrees} degrees, ${JSON.stringify(controls)}: slid ${down.toFixed(2)} m`);
}
// Over the edge of a bank the car falls, it is not pulled down.
{
  const {d}=hill(0);
  d.world.terrain=(x,y)=>4-Math.min(8,Math.max(0,-y-17)*1.73);
  d.offset=-6;d.relativeYaw=-1.3;d.speed=d.wheelSpeed=17;
  let last=d.pose().z,was=0,pull=0;
  for(let i=0;i<240;i++){d.tick(1/120,{});const z=d.pose().z,v=(z-last)*120;pull=Math.min(pull,v-was);was=v;last=z;}
  assert.ok(last<0&&pull>-.2,`dropped by ${(-pull).toFixed(2)} m/s in one step`);
}
console.log('PASS a car on a hillside stands on the ground');
// Off its wheels a car still meets what stands there: a wall in a short hop, a house however high it
// flies. A low wall it clears.
// The drop is how far the ground falls away 2.5 m before the thing; h its height, where it is known;
// `up` how high the car is when it gets there.
for(const [name,kind,drop,stops,h] of [['a wall in a hop','wall',.35,true],['a low wall 3 m down','wall',3,false],
  ['a 1.75 m wall from 1.2 m up','wall',1.25,true,1.75],['a 0.8 m wall from 1.2 m up','wall',1.25,false,.8],
  ['a house in a hop','building',.35,true],['a house 3 m down','building',3,true],['a rock face 6 m down','rock',6,true]]){
  const points=Array.from({length:90},(_,i)=>[i*10,0,4,4.5]),w=new ContactWorld(points,{urban:()=>false});
  w.terrain=(x,y)=>14-(y<-20?drop:0);w.shore=points.map(()=>1e3);
  for(let x=250;x<350;x+=4)w.add(kind,x,-22.5,{hl:2,hw:.15,s:x,h,run:true});
  w.finish();
  const d=new Drive(points);d.attachWorld(w);d.reset();d.s=300;d.offset=-15;d.relativeYaw=-Math.PI/2;d.speed=d.wheelSpeed=17;
  let air=false,up=0;
  for(let i=0;i<60;i++){d.tick(1/120,{});if(d.offset<-20&&d.offset>-22.5&&d.coast?.airborne&&d.impact.strength<.3){air=true;up=d.pose().z-(14-drop);}}
  assert.ok(air,name+': in the air before it');
  if(h)assert.ok(up>1&&up<1.3,`${name}: ${up.toFixed(2)} m up`);
  assert.equal(d.offset>-22.5,stops,`${name}: at ${d.offset.toFixed(1)} m`);
}
console.log('PASS off its wheels a car clears a low wall and nothing taller');
