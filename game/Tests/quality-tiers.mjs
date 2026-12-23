// Exercise tier selection and live render budgets without a WebGL context.
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import * as T from 'three';
import {carDetail} from '../Tools/car-detail.js';
import {qualityControl,cullWorld,carShadowBatches,TIERS,startupAntialias} from '../Tools/quality.js';
import {loadSettings,SETTINGS} from '../Tools/settings.js';
import {BUDGETS,overBudget} from '../Tools/perf-budgets.js';

const storage=new Map();
Object.assign(globalThis,{
 window:{},document:{body:{dataset:{}}},location:{hash:''},devicePixelRatio:3,
 localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
});
const nav={userAgent:'iPhone'};
Object.defineProperty(globalThis,'navigator',{value:nav,configurable:true});
function start(gpu='Apple GPU'){
 return qualityControl({getContext:()=>({getExtension:()=>null,getParameter:()=>gpu})},false);
}
for(const [ua,mobile] of [['iPhone',undefined],['Android 15 Mobile',undefined],['',true]]){
 nav.userAgent=ua;
 nav.userAgentData={mobile};
 const q=start();
 assert.equal(q.tier,'low');
 assert.equal(q.auto,true);
 assert.equal(q.pixelRatio(844,390),1);
}
// Ultra was removed (owner, 16 December): a saved Ultra or #quality=ultra is High.
assert.equal(TIERS.ultra,undefined);
assert.deepEqual(SETTINGS.find(r=>r.id==='quality').values,['auto','potato','low','medium','high']);
assert.equal(loadSettings({getItem:()=>JSON.stringify({quality:'ultra'})}).quality,'high');
storage.set('vouliagmeni.settings.v1',JSON.stringify({quality:'ultra',resolution:'native'}));
const saved=start();
assert.equal(saved.auto,false);
assert.equal(saved.tier,'high');
assert.equal(saved.pixelRatio(844,390),3);
saved.reset();
assert.equal(saved.tier,'low');
assert.equal(saved.pixelRatio(844,390),3);
location.hash='#quality=ultra';
assert.equal(start().tier,'high');
storage.set('vouliagmeni.quality','ultra');
assert.equal(start().tier,'high');
storage.delete('vouliagmeni.quality');
location.hash='#quality=high&resolution=720';
const forced=start();
assert.equal(forced.tier,'high');
assert.equal(forced.pixelRatio(844,390),720/390);
storage.clear();
location.hash='';
nav.userAgentData={mobile:false};
nav.userAgent='Macintosh';
globalThis.devicePixelRatio=2;
const control=start('Apple M4 Pro');
assert.equal(control.tier,'high');
assert.equal(start().tier,'high');
assert.equal(control.pixelRatio(1512,839),Math.sqrt(2.1e6/(1512*839)));

location.pathname='/play/embed';
assert.equal(start().pixelRatio(800,450),1.6);
assert.equal(start().pixelRatio(1920,1080),720/1080);
assert.equal(start().pixelRatio(450,800),1.6);
assert.equal(start().pixelRatio(2560,1080),.5);
storage.set('vouliagmeni.settings.v1',JSON.stringify({quality:'ultra',resolution:'native'}));
assert.equal(start().pixelRatio(800,450),2);
storage.clear();
location.pathname='/play';
nav.deviceMemory=2;
assert.equal(start().tier,'low');
assert.equal(start().pixelRatio(1920,1080),720/1080);
delete nav.deviceMemory;
assert.equal(start().pixelRatio(1512,839),Math.sqrt(2.1e6/(1512*839)));
location.hash='#quality=potato&resolution=auto';
const potato=start();
assert.equal(potato.tier,'potato');
assert.equal(potato.pixelRatio(1920,1080),.5);
assert.equal(potato.pixelRatio(2560,1080),960/2560);
for(const height of [360,480,540]){
 location.hash='#quality=potato&resolution='+height;
 assert.equal(start().pixelRatio(1440,900),height/900);
}
assert.ok(potato.settings.shadowSize<TIERS.low.shadowSize);
assert.equal(potato.settings.probeEvery,0);
assert.equal(potato.settings.dynamicShadows,false);
assert.equal(startupAntialias(),false);
const detail=new T.Mesh(new T.SphereGeometry(1,96,64));
detail.name='Interior_6';
const full=detail.geometry.index;
// Run the real browser worker entry against Node's message port.
document.getElementById=()=>({textContent:''});
globalThis.Worker=class extends Worker{
 constructor(){
  super(new URL('data:text/javascript,'+encodeURIComponent(`
   import {parentPort} from 'node:worker_threads';
   globalThis.self={postMessage:(data,transfer)=>parentPort.postMessage(data,transfer)};
   await import('${new URL('../Tools/car-detail-worker.js',import.meta.url)}');
   parentPort.on('message',data=>self.onmessage({data}));
  `)));
  this.on('message',data=>this.onmessage({data}));
  this.on('error',e=>this.onerror(e));
 }
};
await carDetail(detail,potato);
// Low swaps the car's lists by the camera's distance: reduced trim is one draw
// beyond it, a dented body keeps more, and the lists are made once.
{
 const car=new T.Group(),body=new T.Group(),hash=location.hash;body.name='Body';car.add(body);
 const part=(name,material)=>{const m=new T.Mesh(new T.SphereGeometry(1,96,64),new T.MeshPhysicalMaterial({name:material}));m.name=name;body.add(m);return m;};
 const paint=part('Body_1','Z4_CarbonBlack'),trim=[part('Body_2','Z4_Recess'),part('Body_3','Z4_Graphite')];
 location.hash='#quality=low';
 const low=start(),plain=new T.MeshPhysicalMaterial(),whole=paint.geometry.index,eye=new T.PerspectiveCamera(),damage={reset:0,serial:0};
 const kept=await carDetail(car,low,{plain});
 const at=(x,serial=0)=>{eye.position.set(x,0,0);damage.serial=serial;kept.frame(eye,damage);return paint.geometry.index;};
 assert.equal(at(7),whole);// Low does not wait
 for(let i=0;i<200&&at(7)===whole;i++)await new Promise(r=>setTimeout(r,20));
 const far=at(7),one=body.getObjectByName('Body far');
 assert.ok(far.count<whole.count&&one.visible&&one.material===plain&&one.geometry.index.count>0);
 const shade=paint.geometry.userData.shadowIndex;assert.equal(shade,far);assert.ok(!one.castShadow);
 for(const m of trim){assert.equal(m.geometry.index.count,0);assert.ok(m.geometry.userData.shadowIndex.count>0);}
 assert.equal(at(3.8),far);// the gap between on and off
 const close=at(3);assert.ok(close!==far&&close!==whole&&!one.visible);
 for(const m of trim)assert.ok(m.geometry.index.count>0);
 assert.equal(at(3.8),close);assert.equal(at(7),far);
 assert.equal(at(7,1),close);assert.ok(!one.visible);assert.equal(paint.geometry.userData.shadowIndex,shade);// dented
 damage.reset=1;assert.equal(at(7,1),far);
 // Another driver's copy follows the same lists by its own distance, undented and pale when told.
 const copy=car.clone(true),[theirs,t1,t2]=copy.getObjectByName('Body').children,full=theirs.geometry,peer=kept.dress(copy);
 copy.getObjectByName('Body far').removeFromParent(); // the game copies the car before that is made
 copy.position.x=20;at(7,1);
 assert.equal(theirs.geometry.index,far);assert.equal(theirs.geometry.attributes.position,full.attributes.position);
 const shell=copy.getObjectByName('Body far');
 assert.ok(shell.visible&&shell.geometry===one.geometry&&!t1.visible&&!t2.visible);
 const pale=new T.MeshBasicMaterial(),solid=t1.material;for(const m of [theirs,t1,t2])m.material=pale;
 at(7,1);assert.equal(shell.material,pale);t1.material=solid;at(7,1);assert.equal(shell.material,plain);
 at(18,1);assert.ok(theirs.geometry.index===close&&t1.visible&&!shell.visible);at(7,1);
 low.set('high',{save:false});kept.frame(eye,damage);
 assert.equal(paint.geometry.index,whole);assert.ok(!one.visible);assert.equal(paint.geometry.userData.shadowIndex,undefined);
 assert.ok(theirs.geometry===full&&t1.visible&&!shell.visible);
 let gone=0;full.addEventListener('dispose',()=>gone++);peer.dispose();
 assert.equal(gone,0);assert.ok(full.attributes.position&&full.index);
 location.hash=hash;
}
delete globalThis.Worker;
delete document.getElementById;
const reduced=detail.geometry.index;
assert.ok(reduced.count>0&&reduced.count<full.count/2);
potato.set('high',{save:false});
assert.equal(detail.geometry.index,full);
potato.set('potato',{save:false});
assert.equal(detail.geometry.index,reduced);
// The car's merged shadow caster follows the lists its parts are given, keeps
// one merged list for each set, and still draws once when a list is empty.
{
 const root=new T.Group(),body=new T.Group();body.name='Body';root.add(body);
 const boxes=[0,1,2].map(()=>{const m=new T.Mesh(new T.BoxGeometry());m.userData.steadyDepth=true;m.castShadow=true;body.add(m);return m;});
 const [batch]=carShadowBatches(root),all=boxes.map(m=>m.geometry.index),some=[3,6,0].map((n,i)=>new T.BufferAttribute(all[i].array.slice(0,n),1));
 const merged=()=>{const own=boxes[0].geometry;batch.begin();const g=boxes[0].geometry;assert.notEqual(g,own);assert.deepEqual(boxes.map(m=>m.castShadow),[true,false,false]);const index=g.index;batch.end();assert.equal(boxes[0].geometry,own);assert.ok(boxes.every(m=>m.castShadow));return index;};
 const first=merged();assert.equal(first.count,108);
 boxes.forEach((m,i)=>m.geometry.setIndex(some[i]));
 const light=merged();assert.deepEqual([...light.array],[...some[0].array,...[...some[1].array].map(v=>v+24)]);
 boxes.forEach((m,i)=>m.geometry.setIndex(all[i]));
 assert.equal(merged(),first);
 // A list for the shadow alone wins over the drawn one, whatever the view does to that;
 // an empty one adds nothing to the one draw, and without it the part casts whole again.
 boxes.forEach((m,i)=>m.geometry.userData.shadowIndex=some[i]);
 assert.equal(merged(),light);
 boxes[0].geometry.setIndex(some[2]);assert.equal(merged(),light);boxes[0].geometry.setIndex(all[0]);
 boxes[2].geometry.userData.shadowIndex=undefined;assert.equal(merged().count,3+6+36);
 for(const m of boxes)m.geometry.userData.shadowIndex=undefined;
 assert.equal(merged(),first);
}
location.hash='';
storage.clear();
assert.equal(startupAntialias(),true);
location.pathname='/';
const scene=new T.Scene(),road=new T.Group(),sea=new T.Mesh(new T.PlaneGeometry(252,252,252,252));
sea.material.name='Aegean';
scene.add(road);
road.add(sea);
const mirror=new T.WebGLRenderTarget(400,200);
const world=cullWorld({scene,road,control,renderer:{shadowMap:{}},stats:{mirrorTargets:new Set([mirror])},
 probe:{width:256,setSize(size){this.width=size;}},refreshProbe(){}});
for(const name of ['high','medium','high']){
 control.set(name,{save:false});
 world.frame();
 const high=name==='high';
 assert.equal(sea.geometry.index.count/3,31752);
 assert.deepEqual([mirror.width,mirror.height],high?[500,250]:[360,180]);
}
assert.throws(()=>control.set('cinema',{save:false}));

// Each step down costs clearly less (owner, 14 December; measured ratios in
// docs/reviews/perf-gpu-1.md). Every GPU-side setting is at least as cheap
// on the lower tier, and these differ outright.
const [L,M,H]=['low','medium','high'].map(n=>TIERS[n]);
const cheaper=(a,b,keys,dir=1)=>{for(const k of keys){const x=k.split('.').reduce((o,p)=>o[p],a),y=k.split('.').reduce((o,p)=>o[p],b);assert.ok(dir>0?x<y:x>y,k+' '+x+' vs '+y);}};
for(const [lo,hi] of [[L,M],[M,H]]){
 cheaper(lo,hi,['shadowSize','shadowRange','farShadowSize','farShadowHalf','mirrorScale','probe','particles','flora.density','flora.reach','view','town','dressing','small','townShadowDetail','mirror.view','mirror.flora','probeCull.view']);
 cheaper(lo,hi,['farShadowEvery','mirrorPeriod','probeEvery'],-1);
 assert.ok(lo.sea>=hi.sea);
}
assert.ok(L.sea>H.sea&&!L.cabinShadow&&!L.floraFarShadow&&!M.floraFarShadow&&H.floraFarShadow);
// Render resolution under Auto on the owner's MacBook window: High about
// 1080p of pixels, Medium 1.5 MP, Low 1 MP.
storage.clear();location.hash='';location.pathname='/';
const mac=start('Apple M4 Pro'),pixels=()=>{const r=mac.pixelRatio(1512,839);return Math.floor(1512*r)*Math.floor(839*r)/1e6;};
const mp={};
for(const n of ['low','medium','high']){mac.set(n,{save:false});mp[n]=pixels();}
assert.ok(Math.abs(mp.high-2.1)<.01,JSON.stringify(mp));
assert.ok(Math.abs(mp.medium-1.5)<.01&&Math.abs(mp.low-1)<.01,JSON.stringify(mp));

// Auto steps down while driving when the frame rate stays under 50, after a
// smaller render size has not helped (Tools/pace.js), once per two slow
// windows, never up, and stops when a step did not help.
storage.clear();location.hash='';
const reports=[];globalThis.report=(k,d)=>reports.push([k,d]);
const auto=start('Apple M4 Pro');
assert.equal(auto.tier,'high');assert.equal(auto.auto,true);
document.body.dataset.trial='running';
let clock=1000;
const drive=(ms,frame)=>{for(const end=clock+ms;clock<end;clock+=frame)auto.frame(clock);};
drive(3000,16);                      // start-up warm-up: fast, keeps High
assert.equal(auto.tier,'high');
drive(4000,25);                      // one slow window is not enough
assert.equal(auto.governor.scale,1);
drive(5000,25);                      // two: a smaller render size
assert.ok(auto.governor.scale<1);assert.equal(auto.tier,'high');
drive(18000,25);                     // which did not help: one tier down, at full size
assert.equal(auto.governor.scale,1);
assert.equal(auto.tier,'medium');
drive(30000,25);                     // the drop did not help: stop there
assert.equal(auto.tier,'medium');
assert.deepEqual(reports.filter(([k])=>k==='quality').map(([,d])=>[d.from,d.tier]),[['high','medium']]);
const fixed=start('Apple M4 Pro');fixed.set('high',{save:false});
for(let t=1000;t<40000;t+=25)fixed.frame(t);
assert.equal(fixed.tier,'high','a chosen tier is never changed');
const helped=start('Apple M4 Pro');clock=1000;
for(const [ms,frame] of [[3000,16],[24500,25],[6000,19],[32000,30]])for(const end=clock+ms;clock<end;clock+=frame)helped.frame(clock);
assert.equal(helped.tier,'low','a drop that helped allows the next');
// The interactive game queues that decision until a safe stop.
const interactive=start('Apple M4 Pro');
let changes=0;
interactive.transition=()=>{changes++;};
document.body.dataset.ready='1';
for(let t=1000;t<45000;t+=25)interactive.frame(t);
assert.equal(interactive.tier,'high');
assert.equal(changes,0);
document.body.dataset.trial='paused';
interactive.frame(45000);
assert.equal(interactive.tier,'medium');
assert.equal(changes,1);
document.body.dataset.trial='';
delete globalThis.report;
// Render budgets (Tools/perf-budgets.js): Potato's are below Low's, and a run over one fails.
for(const k of ['calls','triangles','programs'])assert.ok(BUDGETS.potato[k]<=BUDGETS.low[k],k);
assert.ok(BUDGETS.potato.calls<BUDGETS.low.calls&&BUDGETS.potato.triangles<BUDGETS.low.triangles);
const cam=(calls,triangles,programs)=>({calls,triangles,programs});
assert.deepEqual(overBudget({results:[{tier:'potato',spot:'town',cams:{chase:cam(200,5e5,250)}},{tier:'high',spot:'town',cams:{chase:cam(900,4e6,300)}}]}),[]);
assert.deepEqual(overBudget({results:[{tier:'low',spot:'hill',cams:{cockpit:cam(331,1e6,250)}},{tier:'potato',spot:'start',failed:'timeout'}]}),
 ['low hill cockpit: calls 331 over 330','potato start: not measured (timeout)']);
console.log('PASS phone Auto, overrides, Mac resolution, sea and mirror switches, probe and shadow budgets, tier steps, sustained Auto');
