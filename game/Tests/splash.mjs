// The fall into the sea (Tools/splash.js): nothing while dry, a fan or a crown by how it goes in, everything gone at the recovery.
import assert from 'node:assert/strict';
import * as T from 'three';
import {seaSplash,SEAT} from '../Tools/splash.js';

const scene=new T.Scene(),camera=new T.PerspectiveCamera(),sea=new T.Mesh(),uniforms={};
const w=seaSplash(scene,sea,uniforms,{common:'',lighting:'',surface:''},()=>.1);
const car=new T.Group(),body=new T.Group(),skin=new T.Mesh(new T.BoxGeometry(4,1,2),new T.MeshStandardMaterial({name:'Z4_CarbonBlack',color:0x336699}));
const glass=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial());
body.name='Body';glass.name='Windshield';body.add(skin);car.add(body,glass);scene.add(car);
w.attach(car,camera);
const drops=scene.getObjectByName('Splash water'),data=drops.geometry.attributes.born.data;
const shown=()=>w.objects.filter(o=>o.visible).length;
const pose=(t,o={})=>{const p={x:10,y:20,z:-.3*t,yaw:.4,pitch:-.1*t,speed:12*Math.exp(-2.6*t),lateral:0,submerged:t,entry:{speed:12,down:4,x:10,y:20,yaw:.4},...o};car.position.set(p.x,p.z,p.y);car.rotation.set(0,-p.yaw,p.pitch,'YXZ');return p;};

// Dry: no draw, no upload, no number touched.
const before=data.version;
for(let i=0;i<100;i++)w.update({submerged:0,x:0,y:0,z:0},1/60);
assert.deepEqual([shown(),data.version,w.age,w.lamps,w.live],[0,before,-1,1,0],'nothing while dry');
const probe=new T.PerspectiveCamera();
for(const o of w.objects)assert.ok(!o.layers.test(probe.layers)&&o.layers.test(camera.layers),`${o.name}: only the main camera draws it`);

// How high and how wide the water goes: the arcs the card flies, on the crown of each entry.
function thrown(entry,simple=false){
  w.reset();w.update(pose(.008,{entry,speed:entry.speed}),1/60,{simple});
  const D=data.array,up=[],out=[];let n=0;
  for(let i=0;i<drops.geometry.instanceCount;i++){const k=i*12;if(!D[k+7]||D[k+10]>1.5)continue;n++;up.push(D[k+5]**2/19.62);out.push(Math.hypot(D[k+4],D[k+6]));}
  const top=a=>a.sort((x,y)=>x-y)[Math.floor(a.length*.9)];
  return {n,high:top(up),wide:top(out)};
}
const skim=thrown({speed:40,down:1.5}),drop=thrown({speed:6,down:11}),slow=thrown({speed:8,down:2});
console.log('skims in',skim,'drops in',drop,'slowly',slow);
assert.ok(drop.high>2.5*skim.high,'dropping in throws a taller crown');
assert.ok(skim.wide>1.5*drop.wide,'skimming in throws a wider fan');
assert.ok(slow.high<drop.high/2&&slow.n<drop.n,'a slow fall is a small one');
const low=thrown({speed:6,down:11},true);
assert.ok(low.n<drop.n/2&&shown()===2,'Low: fewer drops, two draws');

// A whole fall at 60 and at 30 frames a second: only new drops are sent, never past the ring, and all is gone after it.
for(const dt of [1/60,1/30])for(const mode of [false,true]){
  w.reset();let most=0,total=0;
  for(let t=dt;t<4.5;t+=dt){
    w.update(pose(t),dt,{beams:1,seat:true,simple:mode});
    const sent=data.updateRanges.reduce((a,r)=>a+r.count,0)/12;
    for(const r of data.updateRanges)assert.ok(r.start>=0&&r.start+r.count<=data.array.length,'inside the ring');
    if(t>dt)most=Math.max(most,sent);total+=sent;data.clearUpdateRanges();
    assert.equal(w.objects.find(o=>o.name==='Splash wash').visible,w.age<SEAT,'the wash is brief');
    for(const u of Object.values(uniforms))for(const v of [u.value].flat())assert.ok(v.toArray?v.toArray().every(Number.isFinite):Number.isFinite(v));
  }
  assert.ok(most<=60,`${most} drops in one frame`);
  assert.ok(w.lamps<.01&&w.tails<.01,'the lamps are out');
  assert.equal(sea.renderOrder,-2);
  w.update({submerged:0},dt);
  assert.deepEqual([shown(),w.age,w.lamps,w.tails,sea.renderOrder],[0,-1,1,1,0],'all gone back on the road');
}
// Upside down it is still seen where it stands out, and the water shuts over it once.
w.update(pose(.1),1/60);car.rotation.x=Math.PI;car.position.y=1;w.update({...pose(.2),z:1},1/60);
assert.ok(Object.values(uniforms).every(u=>!u.value.toArray||u.value.toArray().every(Number.isFinite)));w.reset();
// A replay says only that the car is in the water.
w.update(pose(1,{submerged:1,entry:undefined}),1/60);w.update(pose(1,{submerged:1,entry:undefined}),0);
assert.ok(w.age===0&&shown()>=4);w.reset();
console.log('PASS the splash: dry is free, the entry decides its shape, and the recovery clears it');
