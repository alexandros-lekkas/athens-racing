import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld,CAR} from '../Tools/contact.js';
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
