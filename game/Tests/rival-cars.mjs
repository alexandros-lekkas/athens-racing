// Rival cars (Tools/rival-cars.js) in a real browser with drawing on: the
// #rivalcars=N debug fleet parks N rival Z4s in two columns ahead of the grid.
// For Potato, Low and High, with 0 and 7 cars: load, start a run, step frames
// by hand and read the main pass (draws, triangles) and both shadow passes
// from window.perf; the fleet keeps within 14 draws and Potato never draws
// the near level. Saves 960x540 JPEGs to .scratch/rivals/: the cars by day and
// at night in the chase view per tier, one car close up (High) and the field
// 100-300 m away at night (High).
// Usage: node Tests/rival-cars.mjs [page] [tiers=potato,low,high]
//   (default dist/index.html; GPU=1 uses ANGLE D3D11, otherwise SwiftShader)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';

const args=process.argv.slice(2);
const page=args.find(a=>!a.includes('='))||'dist/index.html';
const tiers=(args.find(a=>a.startsWith('tiers='))?.slice(6)??'potato,low,high').split(',');
const gpu=process.env.GPU==='1';
const out='.scratch/rivals';
fs.mkdirSync(out,{recursive:true});
const flags=gpu?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist','--no-sandbox']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:flags});
const rows=[];
try{
 for(const tier of tiers)for(const n of [0,7]){
  const p=await browser.newPage({viewport:{width:960,height:540}});
  p.setDefaultTimeout(900000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
  // Manual animation frames (Tests/flow.mjs): advance(seconds, hz) runs the game's frames.
  await p.addInitScript(()=>{
   let fn,t=0;
   window.requestAnimationFrame=f=>{fn=f;return 1;};
   // The loader's own frame is `tick`; the bundle's names are minified.
   window.animating=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#trial-clock'));
   window.advance=(seconds,hz=20)=>{for(let i=0;i<Math.max(1,Math.round(seconds*hz));i++){if(!t)t=performance.now();fn(t+=1000/hz);}return document.body.dataset.trial;};
  });
  const started=Date.now();
  await p.goto('file://'+process.cwd()+'/'+page+`#debug&stats&chase&gate=1&titlewait=900000&quality=${tier}&rivalcars=${n}`);
  await p.waitForFunction(()=>window.animating?.(),null,{polling:200});
  const renderer=await p.evaluate(()=>{const g=document.createElement('canvas').getContext('webgl2'),e=g.getExtension('WEBGL_debug_renderer_info');return g.getParameter(e.UNMASKED_RENDERER_WEBGL);});
  // The first frames dismiss the loader; the fleet builds its levels meanwhile.
  await p.evaluate(()=>advance(.2));
  if(n)await p.waitForFunction(()=>window.__fleet,null,{polling:200});
  await p.evaluate(async()=>{await window.__fleet?.ready;});
  console.log(`${tier} ${n}: loaded on ${renderer} in ${Math.round((Date.now()-started)/1000)} s`);
  await p.keyboard.press('Enter');
  let state='';
  for(let i=0;i<40&&state!=='running';i++)state=await p.evaluate(()=>advance(.5));
  assert.equal(state,'running',`${tier} ${n}: the run started`);
  const step=s=>p.evaluate(s=>advance(s),s);
  console.log(`${tier} ${n}: running after ${Math.round((Date.now()-started)/1000)} s`);
  // Chase view, settled.
  await p.evaluate(()=>{__debug.game.mode(0);__debug.game.light('day');});
  await step(1.5);
  const read=()=>p.evaluate(()=>{advance(.05);const s=perf.snapshot(true).passes;return {main:s.main,shadow:s.shadow,far:s.far,mirror:s.mirror,fleet:window.__fleet?{...window.__fleet.info}:null,tier:quality.tier,tris:window.__fleet?.triangles??null};});
  const day=await read();
  assert.equal(day.tier,tier);
  if(n){
   assert.ok(day.fleet.draws<=14,`${tier}: ${day.fleet.draws} fleet draws`);
   assert.equal(day.fleet.shown,7,`${tier}: all seven cars shown`);
   if(tier==='potato')assert.equal(day.fleet.near,0,'Potato never draws the near level');
   if(tier==='low')assert.ok(day.fleet.near<=1,'Low draws at most one near car');
   await p.screenshot({path:`${out}/fleet-day-${tier}.jpg`,type:'jpeg',quality:88});
  }
  await p.evaluate(()=>__debug.game.light('night'));
  await step(1);
  const night=await read();
  if(n)await p.screenshot({path:`${out}/fleet-night-${tier}.jpg`,type:'jpeg',quality:88});
  if(n&&tier==='high'){
   // One car close: beside the player's car, 3 m ahead in the next lane; the chase camera is about 9 m behind it.
   await p.evaluate(()=>{
    const d=__debug.drive,s=d.s+3,f=d.at(s),c=d.axleChord(s),u=d.laneAt(s)-3.5,car=__fleet.cars[0];
    Object.assign(car,{x:f.x-Math.sin(f.yaw)*u,y:f.y+Math.cos(f.yaw)*u,z:c.z,yaw:f.yaw,pitch:c.pitch,steer:.3,brake:true});
    __debug.game.light('day');
   });
   await step(1.5);
   const close=await read();
   console.log('close',JSON.stringify(close.fleet));
   await p.screenshot({path:`${out}/fleet-close-high.jpg`,type:'jpeg',quality:90});
   // The field 100-300 m up the road at night: four going away (tail lamps), three coming (head lamps).
   await p.evaluate(()=>{
    const d=__debug.drive,cars=__fleet.cars;
    [100,135,170,210,250,280,300].forEach((ahead,i)=>{
     const s=d.s+ahead,f=d.at(s),c=d.axleChord(s),coming=i>=4,u=coming?-d.laneAt(s):d.laneAt(s)-(i&1?3.5:0);
     Object.assign(cars[i],{visible:true,x:f.x-Math.sin(f.yaw)*u,y:f.y+Math.cos(f.yaw)*u,z:c.z,yaw:f.yaw+(coming?Math.PI:0),pitch:coming?-c.pitch:c.pitch,steer:0,brake:i===1,lights:true});
    });
    __debug.game.light('night');
   });
   await step(1.5);
   const far=await read();
   console.log('far night',JSON.stringify(far.fleet));
   await p.screenshot({path:`${out}/fleet-far-night.jpg`,type:'jpeg',quality:90});
  }
  assert.deepEqual(errors,[],`${tier} ${n}: no page errors`);
  rows.push({tier,n,renderer,seconds:Math.round((Date.now()-started)/1000),day,night});
  console.log(`${tier} ${n} cars (${renderer.slice(0,60)}, ${Math.round((Date.now()-started)/1000)} s): main ${day.main.calls} draws ${day.main.triangles} tris; shadow ${day.shadow.calls}/${day.shadow.triangles}, far ${day.far.calls}/${day.far.triangles}; night main ${night.main.calls}/${night.main.triangles}; fleet ${JSON.stringify(day.fleet)} levels ${JSON.stringify(day.tris)}`);
  await p.close();
 }
}finally{await browser.close();}
console.log('\ntier     cars  main draws  main tris  shadow draws  shadow tris  far draws  far tris  (day; night main)');
for(const r of rows)console.log(`${r.tier.padEnd(8)} ${String(r.n).padStart(4)}  ${String(r.day.main.calls).padStart(10)}  ${String(r.day.main.triangles).padStart(9)}  ${String(r.day.shadow.calls).padStart(12)}  ${String(r.day.shadow.triangles).padStart(11)}  ${String(r.day.far.calls).padStart(9)}  ${String(r.day.far.triangles).padStart(8)}  (${r.night.main.calls}/${r.night.main.triangles})`);
for(const tier of tiers){
 const [a,b]=[0,7].map(n=>rows.find(r=>r.tier===tier&&r.n===n));
 if(a&&b)console.log(`${tier}: 7 cars add ${b.day.main.calls-a.day.main.calls} main draws, ${b.day.main.triangles-a.day.main.triangles} main triangles, ${b.day.shadow.calls-a.day.shadow.calls}+${b.day.far.calls-a.day.far.calls} shadow draws, ${b.day.shadow.triangles+b.day.far.triangles-a.day.shadow.triangles-a.day.far.triangles} shadow triangles`);
}
fs.writeFileSync(`${out}/numbers.json`,JSON.stringify(rows,null,1));
