import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld,CAR} from '../Tools/contact.js';
import {Document} from '@gltf-transform/core';
import {buriedTerrain} from '../Tools/buried-terrain.mjs';
import {WorldSound} from '../Tools/world-sound.js';

const points=Array.from({length:201},(_,i)=>[2*i,0,0,2]);
function coast(side,offset,yaw,setup){
  const w=new ContactWorld(points,{urban:()=>false,limit:8});
  const d=new Drive(points);
  setup?.(w,side>0?1:0);
  d.attachWorld(w);
  d.s=60;d.offset=side*offset;d.relativeYaw=side*yaw;d.speed=d.wheelSpeed=18;
  for(let i=0;i<180;i++)d.tick(1/120,{throttle:.12});
  return d;
}
for(const side of [-1,1]){
  const taper=coast(side,9,0,(w,k)=>{
    w.limit[k].fill(8,40);
    w.smoothBanks();
  });
  assert.ok(taper.s>82&&taper.speed>12&&!taper.endFace,'follow a narrowing bank without hitting an invisible end');
  assert.ok(taper.relativeYaw*side<0,'deflect towards the road on both sides');
  const out=coast(side,5,.14);
  assert.ok(out.ride.zone.every(z=>z===2)&&out.kerbs===4);
  const back=coast(side,9,-.14);
  assert.ok(back.ride.zone.every(z=>z===0)&&back.speed>14);
  const rail=coast(side,5,.14,(w,k)=>{w.limitKind[k].fill(1);w.limit[k].fill(7);});
  assert.ok(Math.abs(rail.offset)<=7-CAR.half+.001&&rail.speed>12,'slide along a solid rail');
}
console.log('PASS both shoulders, narrowing banks, re-entry and solid rails');

// Observe the actual sample choices and gain envelopes without an audio device.
const node=()=>({connect(){},disconnect(){},gain:{},frequency:{},pan:{}});
const ctx={createGain:node,createBiquadFilter:node,createBufferSource:node,createStereoPanner:node};
const buses=Object.fromEntries(['tyres','wind','turbo','crackle'].map(k=>[k,node()]));
const motor={ctx,buses,target:[],slot:()=>motor.target.push(0)-1,now:1,volume:1,v:50,load:0,gas:0,boost:0};
const sound=new WorldSound(motor);
const shots=[];
sound.playSample=(name,bus,gain,rate,pan)=>shots.push({name,gain,pan});
let id=0;
function hit(kind,material,dv,edge=''){
  shots.length=0;
  sound.reset();
  const p={speed:50,offset:4,x:0,y:4,yaw:0,edge,scrape:.7,impact:{id:++id,x:0,y:3,kind,material,dv,age:0}};
  sound.update(false,p,0);
  const count=shots.length;
  sound.update(false,p,0);
  assert.equal(shots.length,count);
  assert.ok(shots.every(s=>s.pan<0&&s.gain>0));
  return shots.map(s=>s.name);
}
assert.deepEqual(hit('wall','bank',4,'bank'),['kerbHit','pulse']);
assert.equal(motor.target[sound.voices.scrape.level],0);
assert.deepEqual(hit('wall','rail',.5,'rail'),['post']);
assert.ok(motor.target[sound.voices.scrape.level]>0);
assert.deepEqual(hit('car','car',9),['crunch','pulse']);
assert.deepEqual(hit('bollard','cone',.1),['plastic']);
assert.deepEqual(hit('kerb','kerb',1),['kerbHit']);
console.log('PASS impact material, pan, scrape, gain and duplicate suppression');

// A straight coastal road with a drop into the sea. A high tangential
// speed mustn't tear the rail, and a retry must restore its original seams.
const coastPoints=points.map(([x,y])=>[x,y,4,2]);
function shoreline(speed,angle,rail=true){
  const w=new ContactWorld(coastPoints,{urban:()=>false});
  w.terrain=(x,y)=>y<12?4:-1;
  w.shore=coastPoints.map(()=>12);
  if(rail)for(let i=0;i<240;i+=2)w.addRail(i,i+2,[i,4,8],[i+2,4,8]);
  w.finish();
  const d=new Drive(coastPoints);
  d.attachWorld(w);
  d.s=61;d.offset=4;d.relativeYaw=angle;d.speed=d.wheelSpeed=speed;d.timing=true;
  return d;
}
const skim=shoreline(40,.14);
for(let i=0;i<180;i++)skim.tick(1/120);
assert.ok(skim.speed>30&&skim.offset<7.1&&!skim.world.bodies.some(b=>b.down));
for(const rail of [true,false]){
  const d=shoreline(rail?28:14,Math.PI/2,rail);
  const seams=d.world.bodies.map(b=>b.seam);
  let falling=false,depth=0;
  for(let i=0;i<950&&!d.recovered;i++){
    d.tick(1/120,{throttle:1});
    if(d.coast?.airborne&&d.pose().z>1&&d.offset>12)falling=true;
    if(d.coast?.wet)depth=Math.max(depth,-d.pose().z);
  }
  assert.ok(falling&&depth>2);
  assert.equal(d.recovered,1);
  assert.ok(!d.coast&&d.offset<6);
  assert.equal(d.world.bodies.some(b=>b.down),rail);
  d.reset();
  assert.ok(d.world.bodies.every((b,i)=>!b.down&&b.seam===seams[i]));
}
// A dented rail stays one beam. Its spans used to shift apart and let a
// 50 km/h hit through a rail that never broke.
for(const [speed,angle] of [[14,.52],[28,.52],[28,.26],[41,.26]]){
  const d=shoreline(speed,angle);
  d.offset=8-1.4-2.1*Math.sin(angle)-.1*speed*Math.sin(angle);
  for(let i=0;i<360;i++)d.tick(1/120,{throttle:.6});
  assert.ok(d.offset<7.3&&!d.knocked&&Math.abs(d.relativeYaw)<.1,'held by a dented rail: '+speed+' m/s, '+d.offset.toFixed(2)+' m');
  d.reset();
  assert.ok(d.world.bodies.every(b=>b.yaw===b.yaw0&&b.y===b.y0),'a retry straightens the rail');
}
console.log('PASS glancing rail, breach, open cliff, fall, sinking, recovery and retry');

// A sliver at the edge, a crest piercing the cover, and water must survive.
// The covered triangle straddles the shared diagonal of the two top faces.
{
  const doc=new Document(),buffer=doc.createBuffer();
  const positions=doc.createAccessor().setBuffer(buffer).setType('VEC3')
    .setArray(new Float32Array([0,3,0, 0,3,10, 10,3,10, 10,3,0]));
  const index=doc.createAccessor().setBuffer(buffer).setType('SCALAR')
    .setArray(new Uint16Array([0,1,2,0,2,3]));
  const mesh=doc.createMesh().addPrimitive(doc.createPrimitive().setAttribute('POSITION',positions).setIndices(index));
  doc.createNode('Shore_Terrain_Cut').setMesh(mesh);
  const vertices=[[2,1,2],[8,1,3],[3,1,8],[-.01,1,2],[3,4,8],[3,0,8]]
    .flatMap(([x,y,z])=>[100*x,100*y,100*z,0,0]);
  const batches=[[0,1,2, 3,1,2, 0,1,4, 0,1,5]];
  assert.deepEqual(buriedTerrain(doc,{vertices,batches}),[[0]]);
}

// A half metre ledge off the road on a 6% hill: the car rides up it on its
// springs and neither jumps in height or tilt, nor on leaving or rejoining the road.
{
  const hill=points.map(([x,y])=>[x,y,4+x*.06,2]);
  const w=new ContactWorld(hill,{urban:()=>false});
  w.terrain=x=>4+x*.06+(x>90?.5:0);w.shore=hill.map(()=>1e3);w.finish();
  const d=new Drive(hill);d.attachWorld(w);
  d.s=61;d.offset=3;d.relativeYaw=.2;d.speed=d.wheelSpeed=16;
  let last=d.pose(),rise=0,tilt=0,off=0;
  for(let i=0;i<720;i++){
    if(i===300)d.relativeYaw=-.2;
    d.tick(1/120,{throttle:.3});
    const p=d.pose();
    rise=Math.max(rise,Math.abs(p.z-last.z));tilt=Math.max(tilt,Math.abs(p.pitch-last.pitch),Math.abs(p.groundRoll-last.groundRoll));
    off=Math.max(off,p.z-(4+p.x*.06));last=p;
  }
  assert.ok(off>.45,'climbed the ledge');
  assert.ok(!d.coast,'back on the road');
  assert.ok(rise<.05&&tilt<.02,`largest step ${rise} m, ${tilt} rad`);
  console.log('PASS ledge and hillside without a step');
}
