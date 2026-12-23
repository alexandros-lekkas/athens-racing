// Rival cars (Tools/rival-cars.js) in a real browser with drawing on: the
// #rivalcars=N debug fleet parks N rival Z4s in two columns ahead of the grid.
// For Potato, Low and High, with 0 and 7 cars: load, start a run, step frames
// by hand and read the main pass (draws, triangles) and both shadow passes
// from window.perf; the fleet keeps within 14 draws and Potato never draws
// the near level. Saves 960x540 JPEGs to .scratch/rivals/: the cars by day and
// at night in the chase view per tier, one car close up (High) and the field
// 100-300 m away by day and at night (High).
// Usage: node Tests/rival-cars.mjs [page] [tiers=potato,low,high]
//   (default dist/index.html; GPU=1 uses ANGLE D3D11, otherwise SwiftShader)
//        node Tests/rival-cars.mjs unit
//   (no browser: builds the levels from Generated/car.glb in Node and checks
//   the budgets, level choice per tier, culling, lamps and the probe pass)
import assert from 'node:assert/strict';
import fs from 'node:fs';

const args=process.argv.slice(2);
if(args.includes('unit')){await unit();process.exit(0);}
const {chromium}=await import('playwright');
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
  // Chase view, settled, with only the picture showing (no HUD or stats over the cars).
  await p.evaluate(()=>{
   __debug.game.mode(0);__debug.game.light('day');
   const canvas=__debug.renderer.domElement;
   for(let e=canvas;e.parentElement;e=e.parentElement)for(const other of e.parentElement.children)if(other!==e&&!other.contains(canvas))other.style.visibility='hidden';
  });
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
   // The field 100-300 m up the road, by day and at night: four going away, three coming.
   await p.evaluate(()=>{
    const d=__debug.drive,cars=__fleet.cars;
    [100,135,170,210,250,280,300].forEach((ahead,i)=>{
     const s=d.s+ahead,f=d.at(s),c=d.axleChord(s),coming=i>=4,u=coming?-d.laneAt(s):d.laneAt(s)-(i&1?3.5:0);
     Object.assign(cars[i],{visible:true,x:f.x-Math.sin(f.yaw)*u,y:f.y+Math.cos(f.yaw)*u,z:c.z,yaw:f.yaw+(coming?Math.PI:0),pitch:coming?-c.pitch:c.pitch,steer:0,brake:i===1,lights:true});
    });
   });
   await step(1);
   console.log('far day',JSON.stringify((await read()).fleet));
   await p.screenshot({path:`${out}/fleet-far-day.jpg`,type:'jpeg',quality:90});
   await p.evaluate(()=>__debug.game.light('night'));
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

async function unit(){
 const T=await import('three');
 const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
 const {MeshoptDecoder}=await import('three/addons/libs/meshopt_decoder.module.js');
 const {rivalCars}=await import('../Tools/rival-cars.js');
 const bytes=fs.readFileSync('Generated/car.glb');
 const car=(await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')).scene;
 // Tools/play.js unquantize: positions to metres, the node transform without the quantization.
 const q=new T.Matrix4(),v=new T.Vector3(),done=new Set();
 car.traverse(o=>{
  const m=o.userData.unquantize;if(!m)return;q.fromArray(m);
  for(const mesh of o.isMesh?[o]:o.children.filter(c=>c.isMesh&&!c.userData.unquantize)){
   const g=mesh.geometry;if(done.has(g))continue;done.add(g);
   const p=g.attributes.position,f=new Float32Array(3*p.count);
   for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).applyMatrix4(q);f.set([v.x,v.y,v.z],3*i);}
   g.setAttribute('position',new T.BufferAttribute(f,3));
  }
  o.updateMatrix();o.matrix.multiply(q.invert());o.matrix.decompose(o.position,o.quaternion,o.scale);
 });
 // The player's car as play.js arranges it: Body, Interior and Windshield in a shell; the exterior clone.
 const scene=new T.Scene(),shell=new T.Group();
 scene.add(car);car.add(shell);
 for(const n of ['Body','Interior','Steering','Windshield'])shell.add(car.getObjectByName(n));
 const exterior=new T.Group();
 for(const n of ['Body','Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR'])exterior.add(car.getObjectByName(n).clone(true));
 const listeners=[],quality={tier:'high',settings:{dynamicShadows:true},onChange:f=>listeners.push(f)};
 const before=scene.children.length;
 const fleet=rivalCars({scene,exterior,quality,T});
 await fleet.ready;
 assert.equal(fleet.max,16);assert.equal(fleet.cars.length,16);
 // Every near tyre turns about its hub and stands on the road: round, not a wheel off its centre.
 {
  const {position:p,tag}=fleet.root.getObjectByName('Rival cars near').geometry.attributes;
  const low=[9,9,9,9],high=[0,0,0,0];
  for(let i=0;i<p.count;i++){const w=Math.round(tag.getY(i))-1;if(w<0)continue;low[w]=Math.min(low[w],p.getY(i));high[w]=Math.max(high[w],p.getY(i));}
  for(let w=0;w<4;w++){assert(Math.abs(low[w])<.003,`tyre ${w} stands on the road: ${low[w]}`);assert(Math.abs(high[w]+low[w]-.67)<.004,`tyre ${w} is centred on its hub`);}
 }
 const [near,mid,far]=fleet.triangles;
 console.log('levels (triangles per car)',fleet.triangles);
 assert.ok(near>=18000&&near<=26000,'near '+near);
 assert.ok(mid>=4500&&mid<=6500,'mid '+mid);
 assert.ok(far>=900&&far<=1600,'far '+far);
 // Nothing the mirror ghost batching or the solo tests look for.
 assert.equal(scene.children.length,before+1);
 fleet.root.traverse(o=>assert.ok(!/^(Body|Wheel_..|Steering|Interior)$/.test(o.name),o.name));
 const camera=new T.PerspectiveCamera(56,16/9,.1,8000);
 camera.position.set(-6,1.8,0);camera.lookAt(10,.7,0);camera.updateMatrixWorld();
 // Cars straight ahead of the camera, 6 m to 706 m from it.
 const place=list=>{fleet.hide();list.forEach((x,i)=>Object.assign(fleet.cars[i],{visible:true,x,y:0,z:0,yaw:0,pitch:0,roll:0,brake:i%2===1,paint:'portimao-blue',lights:true}));};
 const field=[0,4,9,30,60,100,200,400,700];
 for(const [tier,expect] of [['high',{near:3,mid:2,far:3,shown:8}],['low',{near:1,mid:4,far:2,shown:7}],['potato',{near:0,mid:2,far:5,shown:7}]]){
  quality.tier=tier;
  place(field);
  fleet.update(camera,'day');
  const {near,mid,far,shown}=fleet.info;
  assert.deepEqual({near,mid,far,shown},expect,tier);
  assert.ok(fleet.info.draws<=6,tier+' draws '+fleet.info.draws);
  const caster=fleet.root.getObjectByName('Rival cars shadow');
  assert.equal(caster.count>0,tier==='high',tier+': shadow casters only on Medium and up');
  assert.equal(caster.visible,false,'casters draw only inside shadow passes');
 }
 // Lamps: nothing by day; heads, tails and pools at night.
 // Levels hold a little past their boundary (no flicker): mid at 66 m stays mid at 76 m; a new car there is far.
 quality.tier='high';
 place([60]);fleet.update(camera,'day');assert.equal(fleet.info.mid,1);
 fleet.cars[0].x=70;fleet.update(camera,'day');assert.equal(fleet.info.mid,1,'hysteresis');
 place([70]);fleet.update(camera,'day');assert.equal(fleet.info.far,1);
 quality.tier='high';place(field);
 const lamps=fleet.root.getObjectByName('Rival cars lamps');
 fleet.update(camera,'day');assert.equal(lamps.count,0,'no glow by day');
 fleet.update(camera,'golden');assert.equal(lamps.count,0,'no glow at golden hour');
 fleet.update(camera,'night');assert.ok(lamps.count>=8,'glows at night: '+lamps.count);
 // Behind the camera: not drawn; an explicit level wins.
 place([-60]);fleet.update(camera,'day');
 assert.equal(fleet.info.shown,1);assert.equal(fleet.info.draws,0,'culled behind the camera');
 place([40]);fleet.cars[0].lod=2;fleet.update(camera,'day');assert.equal(fleet.info.far,1);fleet.cars[0].lod=-1;
 // Probe cube faces skip the fleet; mirror passes draw it again.
 place([10]);fleet.update(camera,'day');
 const renderer={shadowMap:{render(){}}};
 scene.onBeforeRender(renderer,scene,camera,{isWebGLCubeRenderTarget:true});
 assert.equal(fleet.root.visible,false,'hidden from the sky probe');
 const mirror=camera.clone();mirror.position.set(16,1.2,0);mirror.lookAt(0,.7,0);mirror.updateMatrixWorld();
 scene.onBeforeRender(renderer,scene,mirror,{isWebGLRenderTarget:true});
 assert.equal(fleet.root.visible,true,'drawn in mirrors');
 const midMesh=fleet.root.getObjectByName('Rival cars mid');
 assert.equal(midMesh.count,1,'a near car is drawn at the mid level in mirrors');
 // The caster draws only inside the shadow pass (a renderer is hooked on its first pass).
 fleet.dispose();
 assert.equal(scene.children.length,before,'dispose removes the fleet');
 const again=rivalCars({scene,exterior,quality,T});await again.ready;
 const caster=again.root.getObjectByName('Rival cars shadow');
 let during=null;
 const fresh={shadowMap:{render(){during=caster.visible&&caster.castShadow;}}};
 Object.assign(again.cars[0],{visible:true,x:10,y:0,z:0,yaw:0});
 scene.onBeforeRender(fresh,scene,camera,null);
 again.update(camera,'day');
 scene.onBeforeRender(fresh,scene,camera,null);
 fresh.shadowMap.render([],scene,camera);
 assert.equal(during,true,'the far level casts inside the shadow pass');
 assert.equal(caster.visible,false,'and not in the main pass');
 again.dispose();
 console.log('rival cars unit: ok');
}
