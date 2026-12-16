// Run in game after packing. Count actual colour-pass submissions on the
// player car, excluding probes, reflected views, the ghost and shadow maps.
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {WHEEL_OPTIONS} from '../Tools/car-look.js';
const showcase=process.argv.includes('--showcase');
// Point this option at a previously packed Garage for a like-for-like
// comparison. The same colour-pass filter and camera apply to both.
const before=process.argv.indexOf('--baseline');
const out=process.argv[2]??'.scratch/wheels';
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({args:process.platform==='win32'?
 ['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const p=await browser.newPage({viewport:{width:1280,height:720}});
p.setDefaultTimeout(240000);
const errors=[];
p.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,600));});
const shot=name=>p.screenshot({path:out+'/'+name+'.jpg',quality:92});
async function open(){
 await p.waitForSelector('body[data-ready="1"]',{state:'attached'});
 console.log(await p.evaluate(()=>quality.gpu));
 await p.evaluate(()=>window.__debug.game.garage.open());
 await p.locator('.gx-tab',{hasText:'Wheels'}).click();
 await p.evaluate(()=>window.__debug.game.garage.spin(.32));
 await p.waitForTimeout(2400);
}
async function measure(){
 const result=await p.evaluate(async()=>{
  const {scene,renderer,camera}=window.__debug;
  const car=scene.children.find(o=>o.getObjectByName('Steering'));
  const byWheel={},parts=new Map();
  for(const name of ['FL','FR','RL','RR']){
   const w=car.getObjectByName('Wheel_'+name);
   const row=byWheel[name]={calls:0,tris:0};
   w.traverse(o=>parts.set(o,row));
  }
  const draw=renderer.renderBufferDirect;
  renderer.renderBufferDirect=function(c,s,g,m,o,group){
   const row=parts.get(o),before=this.info.render;
   const {calls,triangles}=before;
   draw.call(this,c,s,g,m,o,group);
   // The start rehearsal uses this same camera for a 1px scissored draw.
   if(row&&c===camera&&!this.getRenderTarget()&&!this.getScissorTest()){
    row.calls+=before.calls-calls;row.tris+=before.triangles-triangles;
   }
  };
  try{
   for(let i=0;i<20&&!byWheel.FL.calls;i++)await new Promise(requestAnimationFrame);
  }finally{renderer.renderBufferDirect=draw;}
  return {tier:quality.tier,byWheel};
 });
 console.log(JSON.stringify(result));
 return result;
}
const selected=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('athens.profile.v1')).look);
const mounted=()=>p.evaluate(()=>window.__debug.scene.children.find(o=>o.getObjectByName('Steering'))
 .getObjectByName('Wheel_FL').children[0].geometry.name);
async function choose(i){
 const w=WHEEL_OPTIONS[i];
 await p.locator('#trial-garage .gx-chip[data-i="'+i+'"]').evaluate(o=>o.click());
 await p.waitForTimeout(500);
 const saved=await selected();
 assert.equal(saved.design,w.design);
 assert.equal(saved.wheels,w.id);
 assert.equal(await mounted(),[w.design,w.id,'F',await p.evaluate(()=>quality.tier==='potato')].join('/'));
}
async function video(){
 await choose(0);
 await p.locator('#trial-garage-strip').focus();
 await p.screencast.start({path:out+'/wheels.webm',size:{width:1280,height:720}});
 const start=Date.now(),until=ms=>p.waitForTimeout(Math.max(0,start+ms-Date.now()));
 try{
  await until(1100);
  for(let i=0;i<6;i++){
   await p.keyboard.press('ArrowRight');
   await until(2100+i*2100);
   console.log('video',i+1,await mounted());
   const x=i%2?470:690;
   await p.mouse.move(x,250);await p.mouse.down();
   for(let j=1;j<=15;j++){
    await p.mouse.move(x+(i%2?1:-1)*j*12,250+10*Math.sin(j/4));
    await until(2100+i*2100+j*45);
   }
   await p.mouse.up();
   await until(3200+i*2100);
  }
  await until(15000);
 }finally{await p.screencast.stop();}
 const last=await selected();
 assert.deepEqual([last.design,last.wheels],[WHEEL_OPTIONS[6].design,WHEEL_OPTIONS[6].id]);
}
// Drive the real finish replay from the samples just recorded. Step its
// clock explicitly because the run has not reached the finish gate.
async function replayAndDamage(){
 const result=await p.evaluate(async()=>{
  const {scene,drive,game:{replay,ghost}}=window.__debug;
  const hub=scene.children.find(o=>o.getObjectByName('Steering')).getObjectByName('Wheel_FL');
  const name=()=>hub.children[0].geometry.name.split('/').slice(0,2).join('/');
  const frame=()=>new Promise(requestAnimationFrame);
  const before=name();
  replay.start(ghost.camera.run);
  await frame();
  const start=hub.rotation.z;
  replay.elapsed=replay.duration*.8;
  await frame();
  const replayed=replay.active&&name()===before&&start!==hub.rotation.z;
  replay.reset();
  await frame();
  // Exercise both wheel damage paths after the clean in-motion photo.
  const d=drive.damage;
  d.wobble[0]=1;
  await frame();
  const wobble=Math.abs(hub.rotation.x)>1e-6||Math.abs(hub.rotation.y+drive.wheels[0].steer)>1e-6;
  d.loose|=1;
  await frame();
  const loose=scene.getObjectByName('Loose Wheel_FL');
  const detached=!hub.visible&&loose?.children[0].geometry===hub.children[0].geometry;
  d.wobble[0]=0;d.loose=0;d.reset++;
  await frame();
  return {replayed,wobble,detached,repaired:hub.visible&&!scene.getObjectByName('Loose Wheel_FL')};
 });
 console.log('replay and damage',result);
 assert.deepEqual(result,{replayed:true,wobble:true,detached:true,repaired:true});
}
// The same moving game car, with a camera tracking the front wheel for
// the still. Leave the scene, physics and HUD alone.
async function drive(i){
 const w=WHEEL_OPTIONS[i];
 await choose(i);
 await p.keyboard.press('Escape');
 await p.locator('#trial-start').click();
 await p.waitForFunction(()=>document.body.dataset.trial==='running');
 await p.keyboard.down('w');
 await p.waitForFunction(()=>game.trace()[12]>6);
 await p.waitForSelector('#trial-help',{state:'hidden'});
 await p.evaluate(()=>{
  const {scene,renderer,camera}=window.__debug;
  const car=scene.children.find(o=>o.getObjectByName('Steering'));
  const draw=renderer.render;
  window.flank=-1;
  window.trackOff=()=>{renderer.render=draw;};
  renderer.render=function(s,c){
   if(c===camera&&s===scene){
    const local=(x,y,z)=>car.position.clone().set(x,y,z).applyQuaternion(car.quaternion).add(car.position);
    const side=window.flank;
    c.position.copy(local(3.2,.93,side*3.95));
    c.lookAt(local(.68,.6,side*.78));c.fov=31;c.updateProjectionMatrix();
   }
   return draw.apply(this,arguments);
  };
 });
 await p.waitForTimeout(180);
 await shot(w.design+'-2');
 await p.evaluate(()=>{window.flank=1;});
 await p.waitForTimeout(180);
 await shot(w.design+'-sun');
 const a=await p.evaluate(()=>{
  window.trackOff();
  const car=window.__debug.scene.children.find(o=>o.getObjectByName('Steering'));
  return [game.trace()[12],car.getObjectByName('Wheel_FL').rotation.z];
 });
 await p.keyboard.up('w');await p.keyboard.down('a');await p.keyboard.down('s');
 await p.waitForTimeout(180);
 const b=await p.evaluate(()=>{
  const car=window.__debug.scene.children.find(o=>o.getObjectByName('Steering'));
  const hub=car.getObjectByName('Wheel_FL');
  let brake=0;
  car.traverse(o=>{if(o.material?.name==='Z4_TailCore')brake=o.material.emissiveIntensity;});
  return [hub.rotation.z,hub.rotation.y,brake];
 });
 await p.keyboard.up('a');await p.keyboard.up('s');
 console.log('drive',w.design,a,b,await mounted());
 assert.ok(a[0]>0&&a[1]!==b[0]&&b[1]!==0,'roll and steer');
 assert.ok(b[2]>1,'brake glow');
 assert.equal(await mounted(),[w.design,w.id,'F',false].join('/'));
 await replayAndDamage();
 await p.keyboard.press('Escape');
 await p.locator('#trial-quit').click();await p.locator('#trial-erase').click();
 await open();
}
async function inspect(){
 await p.locator('.gx-tab',{hasText:'Wheels'}).click();
 await p.evaluate(()=>window.__debug.game.garage.spin(.32));
 for(const tier of ['high','potato']){
  await p.evaluate(t=>quality.set(t),tier);await p.waitForTimeout(2300);
  for(const [i,w] of WHEEL_OPTIONS.entries()){
   if(tier==='potato'&&i>=4)break;
   await choose(i);
   const name=tier==='high'&&i<4?w.design+'-1':tier+'-'+w.design+'-'+w.id;
   console.log(name,await mounted());await shot(name);
   const {byWheel}=await measure();
   assert.equal(byWheel.FL.calls,1);
   assert.ok(byWheel.FL.tris>0&&byWheel.FL.tris<=(tier==='potato'?3100:15530));
  }
 }
 await p.evaluate(()=>quality.set('high'));await p.waitForTimeout(1200);
 await choose(6);
 const saved=await selected();
 await p.reload();await open();
 assert.deepEqual(await selected(),saved);
 assert.equal(await mounted(),[saved.design,saved.wheels,'F',false].join('/'));
 console.log('reload OK',saved.design,saved.wheels);
 if(showcase){
  await video();
  for(const i of [1,2,3,0])await drive(i);
 }
}
try{
 await p.addInitScript(()=>{
  if(!localStorage.getItem('athens.profile.v1'))localStorage.setItem('athens.profile.v1',JSON.stringify({
   v:1,seeded:true,totals:{distance:258000,runs:28,clean:14},best:312.5,
   medals:{bronze:1,silver:1,gold:1,author:1},seen:['first','bronze','clean3','km50','silver','clean10','km200','gold','author'],
   look:{paint:'san-francisco-red',calipers:'blue',design:'standard',wheels:'ferric-grey'}}));
  localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({quality:'high',light:'day',padReady:true}));
 });
 const page=before<0?'dist/index.html':process.argv[before+1];
 await p.goto(pathToFileURL(page).href+'#debug&titlewait=60000&chase');
 await p.waitForSelector('body[data-ready="1"]',{state:'attached'});
 console.log('wide view',page,await p.evaluate(()=>quality.gpu));
 await p.evaluate(()=>window.__debug.game.garage.open());
 await p.evaluate(()=>window.__debug.game.garage.spin(.62));
 for(const tier of ['high','low','potato']){
  await p.evaluate(t=>quality.set(t),tier);
  // The original Potato implementation reduces one wheel at a time.
  if(before>=0&&tier==='potato')await p.waitForFunction(()=>{
   const car=window.__debug.scene.children.find(o=>o.getObjectByName('Steering'));
   return car.getObjectByName('Wheel_RR finishes').geometry.index.count/3<15510;
  });
  await p.waitForTimeout(2400);
  const {byWheel}=await measure();
  for(const row of Object.values(byWheel))assert.equal(row.calls,before>=0&&tier==='high'?12:1);
  if(before>=0)await shot(tier);
 }
 if(before<0)await inspect();
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
