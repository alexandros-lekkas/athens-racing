import {graphicsChanges} from './apply-graphics.js';
import {carDetail} from './car-detail.js';
import {installRooms} from './rooms.js';
import {touchDrive} from "./touch-drive.js";
import {contextGuard} from './context-guard.js';
import {registerOffline} from './offline.js';
import {titleScene} from './title.js';
import {roadDiagnostic} from './finite.js';
import {effects,warmEffects} from './effects.js';
import {feelRumble} from './rumble.js';
import {carShade} from './car-shade.js';
import {hubHeight} from './car-lean.js';
import {chaseCamera} from './chase-camera.js';
import {lookAround} from './look.js';
import {startCamera} from './start-camera.js';
import {DriverInput,pedals} from './driver-input.js';
import {surfaces} from './surfaces.js';
import {daylight} from './daylight.js';
import {gamepadControls,rimAngle} from './gamepad.js';
import {sideMirrors} from './mirrors.js';
import {frameTurn} from './frame-turns.js';
import {createDriver} from './driver.js';
import {lamps} from './lamps.js';
import {night} from './night-light.js';
import * as T from 'three';
import {bareSky} from './bare-sky.js';
import {aegean,shoreFieldSteps} from './aegean.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Drive} from './browser-drive.js';
import {reverseDrive} from './reverse.js';
import {instruments} from './instruments.js';
import {autopilot,Benchmark,benchLine,benchPanel,BENCH} from './lap.js';
import {Motor} from './motor.js';
import {ambience,surroundings} from './ambience.js';
import {standPrint} from './map-9600.js';
import townData from '../Content/Town.json' with {type:'json'};
import terrainData from '../Content/Terrain.json' with {type:'json'};
import driftData from '../Content/RoadDrift.json' with {type:'json'};
import {useBakes,fingerprint,provide,textPrint} from './bake.js';
import {fillLate} from './late-json.js';
import {courseRoadSteps,setStartLights} from './course-road.js';
import {trialMenu} from './trial.js';
import {safeStorage} from './settings.js';
import {Ghosts} from './ghosts.js';
import {FinishReplay} from './finish-replay.js';
import {theatre as makeTheatre} from './theatre.js';
import {replayScreen} from './replay-screen.js';
import {Practice} from './practice.js';
import {courseTerrain} from './course-terrain.js';
import {courseScenerySteps} from './course-scenery.js';
import {settleFloraSteps} from './course-flora.js';
import {courseDressingSteps} from './course-dressing.js';
import {courseStreetSteps,warmStreet} from './course-street.js';
import {animatePaddles} from './paddles.js';
import {holdManual} from './gearbox.js';
import {drivingAids} from './driving-aids.js';
import {racingLineView} from './racing-line.js';
import {installKeyboard} from './bindings.js';
import {installControls} from './controls.js';
import {throttleToggle,access} from './access.js';
// Rebound keys become the game's own before any listener below sees them.
installKeyboard();
// Settings › Accessibility › Throttle: Toggle latches the accelerator key.
throttleToggle(globalThis,()=>access.throttle==='toggle');
import {sliceFitSteps} from './slice-fit.js';
import {courseColliderSteps} from './colliders.js';
import {debris,colliderView} from './debris.js';
import {monitorFrames,qualityControl,startupAntialias,cullWorld,gpuName,warmer,loadProfile,warmBar,probeDoctor} from './quality.js';
import {wheelBatches} from './wheel-batch.js';
import {drawOrder} from './draw-order.js';
import {carDamage} from './damage.js';
import {puffs} from './puffs.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {highOutput} from './high-output.js';
import {weather} from './weather.js';
// Weather lane: cloud, wet road, rain and sea (Tools/weather-look.js, Tools/rain.js).
import {weatherLook} from './weather-look.js';
import {rainOnDemand} from './rain.js';
import {puddleZones} from './wet-grip.js';
// Garage lane: the driver's look, profile and garage screen.
import {carLook} from './car-look.js';
import {driverProfile} from './profile.js';
import {garageScreen} from './garage.js';
import {rude} from './leaderboard/worker.js';
import {setText} from './set-text.js';
const $=s=>document.querySelector(s), V=T.Vector3;
// The HUD's fixed elements, looked up once (again only if one was replaced).
const hudElements=new Map();
const hud=s=>{let el=hudElements.get(s);if(!el?.isConnected){el=$(s);hudElements.set(s,el);}return el;};
let mainCleared=false;
// Loading (performance round 4). Every binary payload is a gzip+base64
// block in an inert <script type="application/octet-stream"> (Tools/pack.mjs).
// The main thread only hands each block's text to a worker and drops it from
// the document: base64 decoding, inflating and (for the terrain JSON)
// parsing all happen off the main thread, and the results come back as
// transferred buffers. Meshopt decoding is WebAssembly on this thread: its
// worker mode does not survive esbuild minification, and it takes
// milliseconds.
// A yield that lets the page paint and handle input, without setTimeout's
// 4 ms clamp once nested: scheduler.yield() where there is one (Chromium),
// else a message to ourselves.
const channel=new MessageChannel(),resumes=[];
channel.port1.onmessage=()=>resumes.shift()?.();
const yieldToPage=()=>globalThis.scheduler?.yield?globalThis.scheduler.yield():new Promise(r=>{resumes.push(r);channel.port2.postMessage(0);});
// Runs a build step. A plain function runs as one task. A generator
// (Tools/course-*.js steps written as `function*`, which yield between
// pieces of work) runs in slices: pieces until about 8 ms have passed, then
// the page gets the thread back. A generator may yield a number in 0..1
// as its progress. Its return value is the step's value.
async function runSliced(value,progress=()=>{},budget=8){
 if(!value||typeof value.next!=='function'||typeof value.throw!=='function')return value;
 let t=performance.now();
 for(;;){
  const {done,value:v}=value.next();
  if(done)return v;
  if(typeof v==='number')progress(v);
  if(performance.now()-t>budget){await yieldToPage();t=performance.now();}
 }
}
const UNPACK=`self.onmessage=async({data:{id,text}})=>{try{
 const source=typeof text!=='string'?(text.bytes?new Response(text.bytes):await fetch(text.url)).body:typeof Uint8Array.fromBase64==='function'?new Blob([Uint8Array.fromBase64(text)]).stream():(await fetch('data:application/octet-stream;base64,'+text)).body;
 text=null;
 const reader=source.pipeThrough(new DecompressionStream('gzip')).getReader();
 const parts=[];let size=0,sent=0;
 for(;;){const {done,value}=await reader.read();if(done)break;parts.push(value);size+=value.length;if(size-sent>=1<<18){self.postMessage({id,progress:size-sent});sent=size;}}
 self.postMessage({id,progress:size-sent});
 const out=new Uint8Array(size);let at=0;for(const p of parts){out.set(p,at);at+=p.length;}
 self.postMessage({id,buffer:out.buffer},[out.buffer]);
}catch(e){self.postMessage({id,error:String(e&&e.message||e)});}};`;
// Text of an inert block, removed from the document as it is taken.
function take(id){
 const block=document.getElementById(id);
 if(!block)return null;
 const text=block.dataset.src?{url:new URL(block.dataset.src,location.href).href}:block.textContent;block.remove();
 return text;
}
// A block's text as a worker takes it. The hosted page starts fetching the first files before this
// script has loaded (Tools/leaderboard/package.py window.early): hand over those bytes if they came.
async function early(text){
 const bytes=text?.url&&await globalThis.early?.[text.url];
 return bytes?[{bytes},[bytes]]:[text,[]];
}
function unpacker(){
 const url=URL.createObjectURL(new Blob([UNPACK],{type:'text/javascript'}));
 const worker=new Worker(url),waiting=new Map();let next=0;
 worker.onmessage=({data})=>{
  const job=waiting.get(data.id);
  if(data.progress!==undefined){job.progress(data.progress);return;}
  waiting.delete(data.id);
  if(data.error)job.reject(new Error('unpacking '+job.name+': '+data.error));else job.resolve(data.buffer);
  if(!waiting.size){worker.terminate();URL.revokeObjectURL(url);}
 };
 return {get({id},progress=()=>{}){
  const text=take(id);
  if(text==null)return Promise.reject(new Error('missing block '+id));
  return new Promise((resolve,reject)=>{const n=++next;waiting.set(n,{resolve,reject,progress,name:id});early(text).then(([text,move])=>worker.postMessage({id:n,text},move));});
 }};
}
// Quantised meshes carry a scale and offset on their node. Bake it back
// into float positions so car parts keep their pivots and later code can
// edit vertices in metres (see `unquantize` extras in Tools/pack.mjs).
// Normals come back as floats too: slice-fit.js, road-joins.js and the
// course modules edit geometry and call computeVertexNormals, which would
// overflow 8-bit normals.
function unquantize(root){
 const q=new T.Matrix4(),v=new V(),seen=new Map();
 const floats=a=>{
  if(!a||a.array instanceof Float32Array)return a;
  if(!seen.has(a)){
   const f=new Float32Array(a.count*a.itemSize);
   for(let i=0;i<a.count;i++)for(let k=0;k<a.itemSize;k++)f[i*a.itemSize+k]=a.getComponent(i,k);
   seen.set(a,new T.BufferAttribute(f,a.itemSize));
  }
  return seen.get(a);
 };
 root.traverse(o=>{
  if(o.isMesh&&!seen.has(o.geometry)&&o.geometry.attributes.normal)o.geometry.setAttribute('normal',floats(o.geometry.attributes.normal));
  const m=o.userData.unquantize;
  if(!m)return;
  q.fromArray(m);
  for(const mesh of o.isMesh?[o]:o.children.filter(c=>c.isMesh&&!c.userData.unquantize)){
   const g=mesh.geometry;
   if(seen.has(g))continue;
   seen.set(g,true);
   const p=g.attributes.position;
   if(!seen.has(p)){
    const f=new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).applyMatrix4(q);f[i*3]=v.x;f[i*3+1]=v.y;f[i*3+2]=v.z;}
    seen.set(p,new T.BufferAttribute(f,3));
   }
   g.setAttribute('position',seen.get(p));
   if(g.attributes.normal)g.setAttribute('normal',floats(g.attributes.normal));
   g.computeBoundingBox();g.computeBoundingSphere();
  }
  o.updateMatrix();
  o.matrix.multiply(q.invert());
  o.matrix.decompose(o.position,o.quaternion,o.scale);
  delete o.userData.unquantize;
 });
 return root;
}
// The pack-time bakes, inflated and reordered in their own worker (Tools/bake-worker.js).
function bakedPlans({id}){
 const url=URL.createObjectURL(new Blob([take('bake-worker')],{type:'text/javascript'})),worker=new Worker(url);
 return new Promise((resolve,reject)=>{
  worker.onmessage=({data})=>data.error?reject(new Error('unpacking bakes: '+data.error)):resolve(data.buffer);
  worker.onerror=e=>reject(new Error('unpacking bakes: '+e.message));
  worker.postMessage(take(id));
 }).finally(()=>{worker.terminate();URL.revokeObjectURL(url);});
}
// The road and the ground come first, since the build starts from them. The bakes,
// the car and everything else arrive while the world is built.
async function load(models,show,profile,terrain){
 const total=models.reduce((a,m)=>a+m.bytes,0)+(window.bakes?.bytes??0);
 let done=0;
 const count=n=>{done+=n;show(.04+.24*done/total);};
 const first=unpacker().get(models[0],count);
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
 // One model per task, made float again in its own task.
 async function parse(bytes){
  const scene=(await loader.parseAsync(bytes,'')).scene;
  await yieldToPage();
  unquantize(scene);
  await yieldToPage();
  return scene;
 }
 const buffer=await first;
 profile.step('unpack the road (worker)');
 // The terrain (Content/Terrain.json) comes from the world worker, which
 // decodes and parses it; the placeholder the modules hold is filled here.
 fillLate('Terrain',await terrain);
 profile.step('terrain data (worker)');
 // Both started here, before the build: its slices go ahead of worker messages, so nothing
 // that waits for one would start until much later. Awaited below: a failure must not count
 // as unhandled until then.
 const plans=window.bakes?bakedPlans(window.bakes).then(b=>{count(window.bakes.bytes);return b;}):null;
 const unpack=unpacker(),others=Promise.all([Promise.all(models.slice(1).map(m=>unpack.get(m,count))),unpack.get({id:'tyre'})]);
 plans?.catch(()=>{});others.catch(()=>{});
 // Taken now: the build moves some ground vertices.
 // merge-perf: the print also covers Content/RoadDrift.json and the town plan, which main's flora plan reads (must match Tools/pack.mjs contentPrint).
 const course=window.course;
 const print=plans&&fingerprint(course.points,course.shore,terrainData.vertices.filter((_,i)=>i%97===0),[terrainData.vertices.length,townData.buildings.length,townData.stops.length],driftData.drift,[driftData.from,driftData.step],townData.buildings,townData.stops,standPrint(),textPrint(JSON.stringify(course.street??[])));
 show(.28,'Reading the coast road');
 await yieldToPage();
 const road=await parse(buffer);
 profile.step('parse the road');
 return {road,
  // The world plans baked at pack time (Tools/bake.js), before the first step that reads one.
  async bakes(){
   if(!plans)return;
   useBakes(new Uint8Array(await plans),()=>print,window.bakes.world);
   profile.step('bakes');
  },
  async rest(){
   const [buffers,tyre]=await others,scenes=[];
   for(const b of buffers)scenes.push(await parse(b));
   profile.step('parse the other models');
   return {scenes,tyre:new Uint8Array(tyre)};
  }};
}
// Loading work that runs in a worker meanwhile (Tools/world-worker.js): it
// decodes and parses the terrain (sent back at once, transferred) and then
// computes the hills' relief field from it.
function worldWorker(course){
 const source=take('world-worker'),text=take('late-Terrain');
 if(!source||typeof Worker==='undefined')return {terrain:Promise.reject(new Error('no world worker')),cape:Promise.resolve(null),relief:Promise.resolve(null)};
 const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
 let terrainDone,terrainFailed,capeDone;
 const terrain=new Promise((r,f)=>{terrainDone=r;terrainFailed=f;});
 const cape=new Promise(r=>{capeDone=r;});
 const relief=new Promise(resolve=>{
  const worker=new Worker(url);
  const done=value=>{resolve(value);worker.terminate();URL.revokeObjectURL(url);};
  const created=performance.timeOrigin+performance.now();
  worker.onmessage=e=>{const d=e.data,t=performance.timeOrigin+performance.now();
   if(d.terrain){terrainDone(d.terrain);return;}
   if(d.cape){capeDone(d);return;}
   if(d.error){terrainFailed(new Error('world worker: '+d.error));capeDone(null);done(null);return;}
   d.timeline=`worker: script evaluated ${Math.round(d.evaluated-created)} ms after start, terrain ${Math.round(d.terrainMs)} ms, field ${Math.round(d.ms)} ms, back on the main thread ${Math.round(t-created)} ms after start`;
   done(d);};
  worker.onerror=e=>{console.warn('world worker: '+e.message);terrainFailed(new Error('world worker: '+e.message));capeDone(null);done(null);};
  early(text).then(([terrain,move])=>worker.postMessage({terrain,course:{points:course.points,shore:course.shore,start:course.start,finish:course.finish,length:course.length,slice:[840,1340]}},move));
 });
 return {terrain,cape,relief};
}
// Only the local development server receives frame samples. Keep the five
// screen references in their original order, plus projected right-lane points
// 22, 27 and 32 m ahead (v2). The old 16 m tap hit the car and HUD at speed.
function roadBrightness(renderer,scene,camera,drive){
 const gl=renderer.getContext(),pack=gl.PIXEL_PACK_BUFFER;
 const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
 const refs=[[.5,.32],[.3,.4],[.7,.4],[.5,.9],[.1,.6]];
 if(!local||!window.report)return null;
 let count=0,last=-Infinity,previous,view,moved=false,slow=false,failed=false,lastSize;
 const pending=[];
 let tail,timer,polls=0;
 function clearFence(){
  clearTimeout(timer);
  if(tail)gl.deleteSync(tail);
  tail=null;
 }
 function discard(error){
  clearFence();
  for(const item of pending)gl.deleteBuffer(item.buffer);
  pending.length=0;
  if(!failed)window.report('frameError',{sample:count,error});
  failed=true;
 }
 // A signalled sample fence alone is insufficient. getBufferSubData can
 // block on any later queued draw. Fence the latest frame as a whole,
 // then check before submitting more work and on a timer if drawing stops.
 function endFrame(){
  if(!pending.length)return;
  clearFence();
  // Only time out a single stuck fence. A busy renderer may replace it
  // for many frames before there is an idle window to drain the queue.
  polls=0;
  tail=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if(!tail)return discard('sync');
  timer=setTimeout(poll,16);
 }
 function poll(){
  if(!tail)return;
  try{
   const status=gl.clientWaitSync(tail,0,0);
   if(status===gl.TIMEOUT_EXPIRED){
    if(++polls>=600)return discard('fence timeout');
    clearTimeout(timer);
    timer=setTimeout(poll,50);
    return;
   }
   if(status!==gl.CONDITION_SATISFIED&&status!==gl.ALREADY_SIGNALED)return discard('fence');
   clearFence();
   for(const {buffer,points,data} of pending){
    const bytes=new Uint8Array(points.length*4);
    gl.bindBuffer(pack,buffer);
    try{gl.getBufferSubData(pack,0,bytes);}finally{gl.bindBuffer(pack,null);}
    const values=points.map((point,i)=>{
     const j=i*4;
     return point&&Math.round(.2126*bytes[j]+.7152*bytes[j+1]+.0722*bytes[j+2]);
    });
    window.report('frame',{...data,lum:values.slice(0,refs.length),road:values.slice(refs.length)});
    gl.deleteBuffer(buffer);
   }
   pending.length=0;
  }catch{discard('readback');}
 }
 function read(points,data){
  try{
   const buffer=gl.createBuffer();
   if(!buffer)return discard('buffer');
   pending.push({buffer,points,data});
   gl.bindBuffer(pack,buffer);
   try{
    gl.bufferData(pack,points.length*4,gl.STREAM_READ);
    points.forEach((point,i)=>{
     if(point)gl.readPixels(...point,1,1,gl.RGBA,gl.UNSIGNED_BYTE,i*4);
    });
   }finally{gl.bindBuffer(pack,null);}
  }catch{discard('submit');}
 }
 function sample(t,elapsed,state,mode,pose,ready,tier,intro,sizeKey){
  if(failed||count>=160)return;
  const resized=lastSize!==undefined&&sizeKey!==lastSize;
  // Leave space for the first draw after resize even under backpressure.
  // If those slots fill too, retain the newest resize over the oldest.
  if(pending.length>=4&&!resized)return;
  if(pending.length>=8){
   const index=pending.findIndex(item=>item.data.reason==='resize');
   gl.deleteBuffer(pending.splice(index,1)[0].buffer);
  }
  const running=state==='running',moving=running&&Math.abs(pose.speed)>.1;
  if(!running)moved=slow=false;
  // A slow launch or camera sample already covers the first long frame.
  // Steady low fps must not cause another readback on every draw.
  const long=moving&&elapsed>50;
  const reason=!count?'first':resized?'resize':count===1?'ready':
   moving&&!moved?'moving':
   (running||state==='countdown')&&previous!==state?state:
   (running||state==='countdown')&&view!==mode?'camera':
   long&&!slow?'slow':
   running&&t-last>=5000?'interval':null;
  if(!reason||gl.isContextLost())return;
  const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
  if(!w||!h)return;
  const points=refs.map(([x,y])=>[Math.floor(x*w),Math.floor(y*h)]);
  for(const distance of [22,27,32]){
   const s=pose.s+distance,f=drive.at(s),offset=drive.laneAt(s);
   const v=new T.Vector3(f.x-Math.sin(f.yaw)*offset,f.z,f.y+Math.cos(f.yaw)*offset).project(camera);
   points.push(Math.abs(v.x)<1&&Math.abs(v.y)<1&&Math.abs(v.z)<=1?
    [Math.floor((1+v.x)*w/2),Math.floor((1+v.y)*h/2)]:null);
  }
  lastSize=sizeKey;
  last=t;previous=state;view=mode;moved||=moving;slow||=long;
  read(points,{sample:++count,v:2,reason,ready,state,mode,intro:intro.active,
   crane:state==='countdown'&&intro.active&&intro.outside,tier,light:scene.userData.daylight,
   ...(resized?{view:document.body.dataset.view,viewport:sizeKey}:{}),
   shadows:renderer.shadowMap.enabled,size:w+'x'+h,atMs:Math.round(t),frameMs:Math.round(elapsed),
   station:Math.round(pose.s),kmh:Math.round(Math.abs(pose.speed)*36)/10});
 }
 return Object.assign(sample,{poll,endFrame});
}

async function play(){
 // Shop signs, road signs and the car's screens are painted to canvases at start-up: have the faces ready first.
 await Promise.all(['600 16px Inter','500 16px "Barlow Condensed"','600 16px "Barlow Condensed"','italic 600 16px "Barlow Condensed"'].map(f=>document.fonts.load(f))).catch(()=>{});
 // Load steps, from navigation start, in #stats and the console.
 const profile=loadProfile();
 profile.step('page and scripts');
 const offThread=worldWorker(window.course);
 const boot=$('#boot'),stageLine=$('#load-stage'),pct=$('#load-pct');
 let percent=-1;
 // The last 14% of the bar are the start's own work (`gated`, 0 to 1), done behind the loading screen.
 let gated=0;
 const total=()=>percent>=100?100:Math.floor(percent*.86+14*gated);
 const showTotal=()=>{boot.setAttribute('aria-valuenow',total());pct.textContent=total()+'%';};
 const showGate=share=>{gated=share;boot.style.setProperty('--gate',String(share));showTotal();};
 const show=(fraction,label=stageLine.textContent)=>{
  const next=Math.max(percent,Math.min(100,Math.floor(fraction*100)));
  if(next!==percent){
   percent=next;
   boot.style.setProperty('--load',String(next/100));
   if(next===100)showGate(1);else showTotal();
  }
  if(stageLine.textContent!==label){
   stageLine.textContent=label;
   window.report?.('loading',{stage:label,percent});
  }
 };
 show(.02,'Unpacking the car and the coast road');
 const renderer=new T.WebGLRenderer({antialias:startupAntialias(),powerPreference:'high-performance'});
 renderer.toneMapping=T.ACESFilmicToneMapping;
 // No synchronous shader status queries (getShaderInfoLog, LINK_STATUS) on
 // first use unless debugging: with parallel compile they would block.
 renderer.debug.checkShaderErrors=location.hash.includes('debug');
 renderer.toneMappingExposure=1.05;
 renderer.shadowMap.enabled=true;
 renderer.shadowMap.type=T.PCFSoftShadowMap;
 document.body.append(renderer.domElement);
 // Logic tests in a software-rendered browser skip drawing: add #norender.
 if(location.hash.includes('norender'))renderer.render=()=>{};
 const software=/swiftshader|llvmpipe/i.test(gpuName(renderer));
 const quality=qualityControl(renderer,software);
 // Capture before the menu's own keyboard handlers, including Resume.
 addEventListener('keydown',e=>{if(quality.changing){e.preventDefault();e.stopImmediatePropagation();}},true);
 const updateOutput=highOutput(renderer,quality);
 // Share one map between the mirror passes and all six probe faces.
 renderer.shadowMap.autoUpdate=false;
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(56,1,.055,8800);
 const stats=monitorFrames(renderer,scene,location.hash.includes('stats'));
 quality.gpuTime=()=>stats.gpu.latest??null;
 if(location.hash.includes('stats'))window.perf=stats;
 // Keep the last frame stretched by CSS throughout a drag. Apply the
 // settled size in animate, so clearing the buffer and drawing its replacement
 // happen in the same frame, even when the GPU is several frames behind.
 let settle=0,scale=devicePixelRatio,displayRatio=1,sized='';
 function scheduleResize(){scale=devicePixelRatio;settle=performance.now()+150;}
 function checkScale(){if(devicePixelRatio!==scale)scheduleResize();}
 function resize(){
  settle=0;
  if(!innerWidth||!innerHeight)return;
  scale=devicePixelRatio;
  let ratio=quality.pixelRatio(innerWidth,innerHeight);
  // Three floors both products. At fixed 720p, (720/447)*596 falls just
  // below 960 and resets the buffer on an otherwise identical 4:3 resize.
  // Multiply before dividing to get the intended whole-pixel width.
  const height=Number(quality.resolution);
  if(ratio===height/innerHeight&&
     (ratio*innerHeight<height||ratio*innerWidth<Math.floor(innerWidth*height/innerHeight)))
   ratio=Math.min(devicePixelRatio,ratio*(1+Number.EPSILON));
  const key=innerWidth+'x'+innerHeight+'@'+ratio;
  if(sized===key)return;
  displayRatio=ratio;
  // Three resets both canvas attributes even for identical dimensions.
  // A fixed resolution at the same aspect only changes the CSS scale.
  const c=renderer.domElement;
  if(!sized||c.width!==Math.floor(innerWidth*ratio)||c.height!==Math.floor(innerHeight*ratio))
   renderer.setDrawingBufferSize(innerWidth,innerHeight,ratio);
  updateOutput();
  camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
  // The effective buffer, in the console and the server log (Settings ›
  // Resolution, a tier change or a window resize).
  sized=key;
  const line={width:c.width,height:c.height,megapixels:+(c.width*c.height/1e6).toFixed(2),css:[innerWidth,innerHeight],
   devicePixelRatio,ratio:+ratio.toFixed(3),resolution:quality.resolution,tier:quality.tier};
  console.info(`render buffer ${c.width}×${c.height} (${line.megapixels} MP; window ${innerWidth}×${innerHeight} at ×${devicePixelRatio}, resolution ${quality.resolution}, ${quality.tier})`);
  try{window.report?.('resolution',line);}catch{}
 }
 window.onresize=scheduleResize;
 resize();
 // Keep the deadline current even while animation frames are suspended.
 setInterval(checkScale,500);
 const {road,...arriving}=await load(window.models,show,profile,offThread.terrain);
 // The world build, one step per task with the page painted in between.
 // Progress is weighted by each step's measured share of the build (this VM,
 // 13 December); steps that are generators (`function*`) are run in slices
 // of about 8 ms at their yields (runSliced).
 const course=window.course;
 // Course stations covered by the hand-modelled slice, which shares the course origin.
 course.slice=[840,1340];
 const STEPS=[['road','Laying the road and the cape',1.5],['terrain','Shaping the ground',.2],['scenery, flora and town','Planting the hills and building Varkiza',2.3],
  ['relief','Waiting for the hills',.05],['dressing','Dressing the roadside',2.7],['street','Signals, crossings and signs',.75],['slice fit','Fitting the hand-modelled coast',.55],
  ['colliders','Kerbs, rails and everything solid',.45],['settle plants','Clearing plants out of walls and kerbs',1.2],['shore bake','The shoreline and the sea',1.05],['car','The car and the cockpit',.6]];
 const weight=STEPS.reduce((a,s)=>a+s[2],0);
 let built=0;
 async function step(name,fn){
  const i=STEPS.findIndex(s=>s[0]===name),[,label,w]=STEPS[i];
  show(.32+.5*built/weight,label);
  await yieldToPage();
  const value=await runSliced(fn(),f=>show(.32+.5*(built+w*f)/weight));
  built+=w;
  profile.step(name);
  return value;
 }
 // The cape rock's field from the worker (else the road computes it).
 const caped=await offThread.cape;
 if(caped?.cape){provide('cape-field',caped.cape);caped.cape=null;}
 profile.step('wait for the worker (cape field '+(caped?Math.round(caped.capeMs)+' ms there':'not used')+')');
 await step('road',()=>courseRoadSteps(road,course));
 await step('terrain',()=>courseTerrain(road,course));
 await arriving.bakes();
 await step('scenery, flora and town',()=>courseScenerySteps(road,course));
 // The relief field (dressing's hills) comes from the worker.
 const worked=await offThread.relief;
 if(worked?.relief)provide('relief-field',worked.relief);
 profile.step('wait for the worker (relief field '+(worked?Math.round(worked.ms)+' ms there':'not used')+')');
 if(worked?.timeline)console.info(worked.timeline);
 // The car and the rest have arrived by now on most connections. The dressing moors the boats.
 const {scenes:[car,...extras],tyre}=await arriving.rest();
 // The wheel library follows the optional hands and the boats.
 const wheelLibrary=extras.pop();
 const hands=extras.find(m=>!m.getObjectByName('sloopNear'));
 window.course.boatModels=extras.find(m=>m.getObjectByName('sloopNear'));
 window.models=null;
 await step('dressing',()=>courseDressingSteps(road,course));
 // Audited street furniture (signals, crossings, medians, signs) from the Street View survey: Content/street/*.json.
 await step('street',()=>courseStreetSteps(road,course,course.street??[]));
 // The hand-modelled stretch takes the course's ground, road and plants.
 await step('slice fit',()=>sliceFitSteps(road,course));
 // Contact lane: kerbs, rails, banks and everything standing, from what was just placed.
 const world=await step('colliders',()=>courseColliderSteps(road,course));
 // The plants against everything built after them (Tools/course-flora.js
 // settleFlora), here rather than inside the first frame's render.
 await step('settle plants',()=>settleFloraSteps(road));
 scene.add(road,car);
 const probe=new T.WebGLCubeRenderTarget(quality.settings.probe,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
 const cube=new T.CubeCamera(.3,8000,probe);
 // The probe and main-view check (Tools/quality.js probeDoctor): once at the
 // first frame and once when the warm-up is done, reported to the server
 // log; #probe shows the faces and repeats every 5 s.
 const doctor=probeDoctor({renderer,probe,show:/(^|[#&])probe\b/.test(location.hash)});
 let checkProbe='',probeEvery=/(^|[#&])probe\b/.test(location.hash)?5000:0,probeAt=0;
 const sun=new T.DirectionalLight(0xffd1aa,3.55);
 sun.castShadow=true;
 // The near cascade reaches 600 m sunward so low-sun hill shadows agree with
 // the far cascade (Tools/daylight.js). Bias is in depth units of that range.
 sun.shadow.camera.near=1;sun.shadow.camera.far=1200;
 sun.shadow.bias=-.0000093;
 // Map size and reach of both cascades follow the tier (Tools/quality.js).
 // The near map keeps its normal offset at the same fraction of a texel as
 // the original 2048² over ±29 m.
 let switchLight=null,sky=null;
 function shadows(s){
  // Keep the local car contact patch. Removing both casting lights also
  // removes shadow lookups from the main and mirror shaders.
  sun.castShadow=renderer.shadowMap.enabled=s.dynamicShadows!==false;
  const size=software?Math.min(1024,s.shadowSize):s.shadowSize,range=s.shadowRange;
  // A tier change reallocates a shadow map only when its size changes.
  if(sun.shadow.map&&sun.shadow.mapSize.x!==size){sun.shadow.map.dispose();sun.shadow.map=null;}
  sun.shadow.mapSize.set(size,size);
  Object.assign(sun.shadow.camera,{left:-range,right:range,top:range,bottom:-range});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=(software?.024*1024/58:.014*2048/58)*2*range/size;
  // Contact shade along kerbs and rails (Tools/contact-shade.js): Medium and High.
  for(const m of switchLight?.contact??[])m.visible=s.shadowSize>1024;
  const cascade=switchLight?.cascade;
  if(cascade){
   const far=cascade.far,farSize=software?Math.min(1024,s.farShadowSize):s.farShadowSize;
   far.castShadow=sun.castShadow;
   cascade.near.half=range;
   if(far.shadow.map&&far.shadow.mapSize.x!==farSize){far.shadow.map.dispose();far.shadow.map=null;}
   far.shadow.mapSize.set(farSize,farSize);
   const half=cascade.reach.half=s.farShadowHalf;
   cascade.reach.ahead=Math.max(range+half*.6,half*.88);
   Object.assign(far.shadow.camera,{left:-half,right:half,top:half,bottom:-half});
   far.shadow.camera.updateProjectionMatrix();
   // .32 m of normal offset at 210 m over 2048 texels; keep it per texel.
   far.shadow.normalBias=.32*(2*half/farSize)/(210/2048);
   cascade.every=s.farShadowEvery;cascade.period=software?0:s.farShadowPeriod??s.farShadowEvery*1000/60;
   cascade.dirty=true;
  }
  renderer.shadowMap.needsUpdate=true;
 }
 shadows(quality.settings);
 scene.add(sun,sun.target);
 // The shore bake runs sliced first (Tools/aegean.js shoreFieldSteps), then the sea is made from it.
 const shoreMap=await step('shore bake',()=>shoreFieldSteps(course,road));
 const updateSea=aegean(scene,road,sun,course,{shoreMap});
 const pixels=new Uint8Array(256*256);
 for(let i=0;i<pixels.length;i++)pixels[i]=128+Math.random()*126;
 const grain=new T.DataTexture(pixels,256,256,T.RedFormat);
 grain.wrapS=grain.wrapT=T.RepeatWrapping;grain.magFilter=T.LinearFilter;
 grain.minFilter=T.LinearMipmapLinearFilter;grain.generateMipmaps=true;grain.needsUpdate=true;
 road.traverse(o=>{
  if(!o.isMesh||o.userData.ownShading)return;
  const m=o.material,n=m.name;
  o.receiveShadow=true;
  // The two flat gravel layers are centimetres apart. Both receive shadows,
  // but casting either produces shadow-map stripes at low sun angles.
  const flatGravel=n==='Attica_CrushedStone'||n==='Attica_ParkingGravel';
  o.castShadow=!flatGravel && (n.startsWith('Attica_')||/steel|Galvanised|Utility timber|Signal casing|Median limestone|Weathered board|Bin enamel/.test(n));
  const roadway=n==='Attica asphalt'||n==='Resurfaced asphalt';
  if(roadway){
   m.roughness=n==='Attica asphalt' ? .8 : .81;
   m.onBeforeCompile=s=>{
    s.uniforms.grain={value:grain};
    // Art/scene.py shares Road UVs across the bed and the outer-lane repair.
    // The approach has its own UV origin and a full-width median up to the gate.
    s.vertexShader='varying vec4 pavement;\n'+s.vertexShader.replace('#include <begin_vertex>',`
     #include <begin_vertex>
     vec2 ground=(modelMatrix*vec4(position,1.)).xz;
     float station=ground.x<3. && uv.x>.1 ? 0. : uv.x*500.;
     float medianWidth=max(0.,1.-station/54.);
     pavement=vec4(ground,(uv.y-.5)*(13.48+2.*medianWidth),medianWidth);
    `);
    s.fragmentShader='uniform sampler2D grain;varying vec4 pavement;\n'+s.fragmentShader.replace('#include <color_fragment>',`
     #include <color_fragment>
     vec2 surfaceXZ=pavement.xy;
     float across=sign(pavement.z)*max(0.,abs(pavement.z)-pavement.w);
     float stone=texture2D(grain,surfaceXZ*.39).r-.75;
     float grit=texture2D(grain,surfaceXZ*.125).r-.75;
     float streak=texture2D(grain,vec2(surfaceXZ.x*.0018,across*.026)).r-.75;
     float laneOffset=mod(across+.12*streak,3.25)-1.625;
     float wear=1.-smoothstep(.025,.46,abs(abs(laneOffset)-.80));
     diffuseColor.rgb*=.92+.96*stone+.38*grit+.085*streak-wear*(.105+.11*streak);
    `).replace('#include <roughnessmap_fragment>',`
     #include <roughnessmap_fragment>
     roughnessFactor+=.07*stone-.055*wear;
    `);
   };
  }else if(n.startsWith('Attica_')){
   m.onBeforeCompile=s=>{
    s.uniforms.grain={value:grain};
    s.vertexShader='varying vec3 wp;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nwp=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader='uniform sampler2D grain;varying vec3 wp;\n'+s.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb *= (texture2D(grain,wp.xz*.47).r*.92+.22)*(texture2D(grain,wp.xz*.011).r*.72+.44);');
   };
  }
 });
 surfaces(road,grain);
 // The game opens at golden hour: low warm sun along the sea.
 switchLight=daylight(renderer,scene,road,sun,updateSea,'golden');
 // Weather lane: Clear, Overcast, Rain, Storm (Tools/weather.js).
 sky=weather({switchLight,quality});
 shadows(quality.settings);
 quality.onChange((s,name,chosen,frame)=>{shadows(s);if(!frame)resize();});
 let isDay=false;
 function toggleLight(){isDay=switchLight().day;}
 profile.step('materials and light');
 show(.32+.5*built/weight,'The car and the cockpit');
 await yieldToPage();
 car.traverse(o=>{
  if(!o.isMesh)return;
  const m=o.material;
  // The dash and header lining only stripe themselves with their own shadow.
  o.castShadow=!m.transparent&&!/^Z4_(DashPad|Headliner|Stitch|Key|WheelKey|KeySatin)$/.test(m.name);
  o.receiveShadow=true;
  // Black enamel over a slightly diffuse base keeps the shoulder readable
  // below the clearcoat highlight. Leave the rubber and recesses dark.
  if(m.name==='Z4_Nappa'){
   m.color.setRGB(.021,.022,.026);
   m.roughness=.43;
   // Sample the existing mipmapped grain in part-local metres. A world
   // projection would slide over the seats as the car and wheel move.
   m.onBeforeCompile=shader=>{
    shader.uniforms.hideGrain={value:grain};
    shader.vertexShader='varying vec3 hidePoint;\n'+shader.vertexShader.replace(
     '#include <begin_vertex>', '#include <begin_vertex>\n hidePoint=position;');
    shader.fragmentShader='uniform sampler2D hideGrain; varying vec3 hidePoint;\n'+
     shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      vec2 hideUV=hidePoint.xy+vec2(.58,-.83)*hidePoint.z;
      float pore=texture2D(hideGrain,hideUV*2.7).r-.75;
      diffuseColor.rgb*=1.+.52*pore;
      roughnessFactor=clamp(roughnessFactor+.38*pore,.28,.6);`);
   };
  }else if(m.name==='Z4_CarbonBlack'){
   // Solid black: a dark, non-metallic base under a full clearcoat. A metallic
   // base reflects the whole sky and reads grey by day (Z4 review 1).
   m.color.setRGB(.006,.007,.009);
   m.metalness=0;
   m.roughness=.5;
   // Nearly all the gloss comes from the clearcoat; a strong base lobe turns the body grey-brown in sun.
   m.specularIntensity=.12;
   m.clearcoat=1;
   m.clearcoatRoughness=.045;
   m.envMap=probe.texture;
   m.envMapIntensity=1.05;
  }else if(m.name==='Z4_RearValance'){
   // Satin graphite catches a wider reflection on the rolled lower edge.
   // Three uses the scene intensity unless this material binds the probe.
   m.color.setRGB(.012,.013,.015);
   m.metalness=.14;
   m.roughness=.42;
   m.envMap=probe.texture;
   m.envMapIntensity=1.45;
  }
 });
 const steering=car.getObjectByName('Steering');
 const column=new V(1,-.2,0).normalize();
 const wheels=['FL','FR','RL','RR'].map(n=>car.getObjectByName('Wheel_'+n));
 const axles=new T.Group();
 car.add(axles);axles.add(...wheels);
 const sprung=new T.Group(),shell=new T.Group();
 car.add(sprung);sprung.add(shell);shell.position.y=-.42;
 for(const name of ['Body','Interior','Steering','Windshield'])shell.add(car.getObjectByName(name));
 // The door mirrors look back along the flanks; the cabin is never in their glass.
 for(const name of ['Interior','Steering'])shell.getObjectByName(name).userData.mirror=false;
 const windscreen=shell.getObjectByName('Windshield').material;
 const exteriorOpacity=windscreen.opacity;
 const updateLamps=lamps(shell);
 const updateMirrors=sideMirrors(shell,renderer,scene,software);
 const person=createDriver(car,{mirrors:updateMirrors,model:hands});
 // Yields between the larger pieces, so none of them holds the page for long.
 await yieldToPage();
 // Garage lane: the saved paint, wheels, calipers, tint and plate, before the ghost and damage copy the car.
 const driverFile=driverProfile(safeStorage(),{rude});
 const carStyle=carLook(shell,{windscreen});
 carStyle.apply(driverFile.look);
 await yieldToPage();
 // The dark under the car, on the ground whatever the car does (Tools/car-shade.js).
 const shade=carShade();car.add(shade.mesh);
 const half=s=>{
  const [,,,lanes,div]=course.points[Math.max(0,Math.min(course.points.length-1,Math.round(s/2)))];
  return {lanes,div,width:Math.max(3.5,lanes*3.25+div)};
 };
 // Lane modes: #reverse drives Lomvarda to Vouliagmeni on the reversed route
 // (Tools/reverse.js). `route` is the course the car and the timing follow;
 // `along(s)` turns its station into the forward one the world is indexed by.
 const reversed=new URLSearchParams(location.hash.slice(1)).has('reverse');
 switchLight.dress(car); // soft tree shade on the car and cabin (Tools/daylight.js)
 // On the hosted page the engine loops arrive in their own time (Tools/leaderboard/package.py).
 await globalThis.soundLoaded;
 const drive=reversed?reverseDrive(course,world):new Drive(course.points),motor=new Motor();
 const route=reversed?{...drive.route,mainland:course.mainland,finishName:'Vouliagmeni'}:course;
 const along=s=>reversed?drive.length-s:s;
 const amb=ambience(()=>motor.ctx),around=surroundings(course,townData);
 if(!reversed){
 drive.courseWidth=s=>half(s).width;
 drive.attachWorld(world);
 // Centre of the outermost right-hand lane, clear of the lane lines.
 drive.laneAt=s=>half(s).width-(course.points[Math.max(0,Math.min(course.points.length-1,Math.round(s/2)))][5]||0)-1.75;
 drive.startS=course.start-4;
 drive.finishS=course.finish; // weather lane: puddles stay in the timed range (wet-grip.js)
 drive.startOffset=drive.laneAt(drive.startS);
 drive.reset();
 }
 // Small, horizontally flipped rear view. Refresh independently of steering.
 const rear=new T.PerspectiveCamera(23,4,.15,8000);
 const view=new T.WebGLRenderTarget(384,96);
 view.texture.repeat.x=-1;view.texture.offset.x=1;
 // Match the tapered mirror in Art/roadster.py. Keep UVs linear so the
 // rear scene does not bend into the corners of the glass.
 const lens=new T.CircleGeometry(1,48);
 const corner=t=>Math.sign(t)*Math.abs(t)**.4;
 for(let i=0;i<=48;i++){
  const a=i*2*Math.PI/48,v=corner(Math.sin(a)),u=(.104-.004*v)*corner(Math.cos(a));
  lens.attributes.position.setXY(i+1,u,.028*v);
  lens.attributes.uv.setXY(i+1,.5+u/.216,.5+.5*v);
 }
 const mirror=new T.Mesh(lens,new T.MeshBasicMaterial({map:view.texture}));
 mirror.position.set(-.162,1.141,0);mirror.rotation.y=-Math.PI/2-Math.PI/12;
 shell.add(mirror);
 const updateScreens=instruments(shell,drive.knots,route.finish,{course:route,drive,scene,renderer,low:()=>/^(low|potato)$/.test(quality.tier)});
 // A fixed inspection view (Tools/town-shots.mjs inspect: views).
 // Heading is clockwise from north, local +X points south and +Z west.
 const params=new URLSearchParams(location.hash.slice(1));
 const diagnostic=roadDiagnostic(renderer,scene,camera,probe,switchLight,params.has('diag'));
 // Review tools read the live scene through this when the page is opened with #debug.
 if(location.hash.includes('debug'))window.__debug={renderer,scene,camera,drive,world,weather:sky};
 const lane=params.get("lane");
 const heading=Number(params.get('heading')), horizontal=Number(params.get('fov'));
 let inspecting=params.has('heading') && Number.isFinite(heading) && horizontal>=20 && horizontal<=110;
 if(inspecting)isDay=switchLight('day').day;
 const driver=new DriverInput();
 // Keys physically down, tracked ahead of the menus (capture phase, registered
 // before Tools/trial.js), so a key held through a restart or a pause drives
 // the car again after driver.clear() and on resume.
 const physical=new Set();
 const blockedBinding=e=>(e.code==='KeyT'||e.code==='KeyV'||e.code==='Backspace')&&
  (e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.isComposing||e.target?.isContentEditable||
   e.target?.matches?.('input,textarea,select'));
 addEventListener('keydown',e=>{if(document.body.dataset.view==='rooms')return;if(e.code!=='KeyV'&&!e.repeat)physical.add(e.code);},true);
 addEventListener('keyup',e=>physical.delete(e.code),true);
 addEventListener('blur',()=>physical.clear());
 const rehold=(now=performance.now())=>{for(const code of physical)driver.edge(code,true,now);};
 let bench=null;
 let lastMirror=-Infinity,lastSide=-Infinity,lastLights=0;
 const waits={probe:0,shadow:0,screens:0,rear:0,doors:0}; // what may take this frame's one extra redraw (Tools/frame-turns.js)
 await yieldToPage();
 const fx=effects(scene,{software}),follow=chaseCamera(camera,{world});
 // Weather lane: lightning in the deck, the sea state, falling rain.
 const weatherFx=weatherLook({weather:sky,atmosphere:updateSea.atmosphere,rain:rainOnDemand(scene,quality,renderer),drive,puddleZones});
 // Effects lane: the pad's rumble (Gamepad API; Chrome and Edge). dt 0 in menus and the pause stops it.
 const rumble=feelRumble();
 // Move the mouse, drag, pinch, wheel or right stick to look around (Tools/look.js). Drags
 // start on the canvas or a menu screen's background, never on its panel.
 const look=lookAround(renderer.domElement,{contacts:world,ground:world.terrain,storage:safeStorage(),canStart:el=>{
  const v=document.body.dataset.view;
  if(v&&!['drive','menu','paused','finished'].includes(v)||!el?.closest)return false;
  return !el.closest('button,a,input,textarea,select,label,[tabindex],.item,.sheet,#trial-help')&&!!el.closest('#trial');
 }});
 look.world(road,car);
 // The 3 2 1 start sequence from the title (Tools/start-camera.js); not on practice starts (#m=).
 const intro=startCamera(road,look.obstacles);
 let lookState=null;
 const live=s=>s==='running'||s==='countdown';
 // Contact lane: what the car knocks down, and #colliders over the scene.
 const sparkle=puffs(scene),wreck=debris(scene,world,{road,puffs:sparkle}),colliders=location.hash.includes('colliders')?colliderView(scene,world):null;
 wreck.warm(renderer,camera);
 await yieldToPage();
 warmEffects(renderer,scene,camera);
 // A fall into the sea (Tools/splash.js): its programs are built here and drawn once in the start's rehearsal.
 const swim=updateSea.splash;
 swim.attach(shell,camera);
 if(!location.hash.includes('norender'))swim.warm(renderer,camera);
 await yieldToPage();
 warmStreet(renderer,scene,camera);
 const patches=wheels.map(()=>new V());
 const spot=new V(),spin=new V();
 const OFFSETS=[[-6.55,1.82,.19],[-.765,1.095,-.362],[5.8,1.31,-3.6],[-5.7,1.35,-3.15]];
 // One line for the owner to read out, shown over the game and copied to
 // the clipboard (Tools/lap.js).
 const panel=benchPanel();
 function report(run){
  const c=renderer.domElement;
  panel.show(benchLine(run.summary(),{tier:quality.tier,width:c.width,height:c.height,ratio:displayRatio,
   view:['chase','cockpit','side','rear side'][mode],gpu:quality.gpu}));
 }
 // The start gate. A countdown does not begin until the start is ready and has been seen to draw
 // smoothly (owner, 14 December: "the start of the game is not clean ... it freezes on 3"):
 //  warm     the engine sounds are decoded, everything within a kilometre is compiled and uploaded
 //           (quality.js warmer), the full sky probe is in and the start has been rehearsed (below);
 //           the picture stays on the chase view at the grid, which the title already drew
 //  settle   the start camera's first pose is drawn until two frames in a row took under 34 ms
 //           (or, on a machine that runs slower than that, under 1.6 times its own usual frame),
 //           or thirty frames of it have been drawn: by then there is nothing left to prepare
 // then the trial's clock starts and the 3 appears. The rest of the route's warm-up is given
 // 2.5 s more to finish first, and is paused through the count and the first three seconds. On /play the loading screen stays up until then
 // (body[data-gate], Tools/player.html); from the title the red strip shows the wait.
 // It waits 30 s at most: shaders still being built after GO stop the picture for up to seconds at a time, on a phone
 // as on a computer. One that is ready sooner starts sooner, and a second visit has them already. Potato waits 12 s.
 const gateLimit=()=>Number(params.get('gate'))||(software?8000:quality.tier==='potato'?12000:30000),publicEntry=location.pathname==='/play'||location.pathname==='/play/embed';
 const grid={open:true,phase:'',from:0,good:0,drawn:false,waited:0,covering:false,readyAt:0,settled:0,most:0,share:0,recent:[],
  // The usual frame on this machine: the median of the last frames that were not hitches.
  note(elapsed){if(elapsed>0&&elapsed<250){grid.recent.push(elapsed);if(grid.recent.length>24)grid.recent.shift();}},
  usual(){const a=[...grid.recent].sort((x,y)=>x-y);return a.length?a[a.length>>1]:16.7;},
  // Logic tests that draw nothing (#norender) have nothing to wait for.
  arm(){grid.open=location.hash.includes('norender');grid.phase=grid.open?'':'warm';grid.from=0;grid.good=0;grid.drawn=false;grid.readyAt=0;grid.settled=0;grid.most=0;grid.share=0;},
  // The share of the start's work that is done, on the loading bar. It never goes back.
  progress(){
   const left=(warm.left?.(1000)??0)+(rehearsal.done?0:REHEARSE.length+9-rehearsal.step);
   grid.most=Math.max(grid.most,left);
   const share=grid.most?Math.floor(100*(1-left/grid.most))/100:1;
   if(share>grid.share)showGate(grid.share=share);
  },
  // Once per countdown frame before the count has begun; `elapsed` is how long the previous frame took.
  frame(t,elapsed,ready){
   if(!grid.from)grid.from=t;
   grid.waited=t-grid.from;
   if(grid.phase==='warm'){
    if(grid.waited<gateLimit()){
     if(grid.covering)grid.progress();
     hills();
     if(!ready)return;
     // The start is ready: let the rest of the route finish warming if that is close.
     if(!grid.readyAt)grid.readyAt=t;
     if(!warm.done&&t-grid.readyAt<2500)return;
    }
    // This frame is the first drawn from the start camera.
    grid.phase='settle';grid.good=0;grid.settled=0;grid.drawn=true;
    return;
   }
   // The frame before this one was drawn from the start camera.
   if(grid.drawn){grid.settled++;grid.good=elapsed>0&&(software||elapsed<Math.max(34,1.6*grid.usual()))?grid.good+1:0;}
   grid.drawn=true;
   if(grid.good>=2||grid.settled>=30||grid.waited>gateLimit()+3000){
    grid.open=true;grid.phase='';
    warm.report.gate={waited:Math.round(grid.waited),at:Math.round(performance.now()),by:grid.readyAt?'ready':'limit',left:Math.round(100*(1-warm.progress))};
    window.report?.('gate',warm.report.gate);
    if(grid.covering){grid.covering=false;show(1,'Ready');delete document.body.dataset.gate;}
   }
  }};
 // The hills' last parts (Tools/course-relief.js) are built in the time between two frames while a start
 // waits, and no longer between the pictures of the drive.
 let hilling=false;
 async function hills(){
  const relief=road.userData.relief;
  if(hilling||software||!relief?.step)return;
  hilling=true;
  const rest=()=>globalThis.scheduler?.yield?.()??new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=()=>{c.port1.close();r();};c.port2.postMessage(0);});
  while(grid.phase==='warm'&&!relief.step(8))await rest();
  hilling=false;
 }
 // The two cameras a run can start in, at the grid: for the rehearsal, and the driver's eye for every cockpit frame.
 function cockpitFovAt(aspect){
  const framing=T.MathUtils.smoothstep(aspect,.75,16/9);
  return (touch?18*(1-T.MathUtils.smoothstep(aspect,.45,1)):0)+2*Math.atan(.5/T.MathUtils.lerp(.87,1.12,framing))*180/Math.PI;
 }
 function seat(view,head){
  const framing=T.MathUtils.smoothstep(view.aspect,.75,16/9),fov=cockpitFovAt(view.aspect);
  if(view.fov!==fov){view.fov=fov;view.updateProjectionMatrix();}
  view.position.copy(shell.localToWorld(spot.fromArray(OFFSETS[1]).add(head)));
  view.lookAt(place(12,T.MathUtils.lerp(-1.00,-.38,framing),-.05));
 }
 const place=(x,y,z)=>spot.set(x,y,z).applyQuaternion(car.quaternion).add(car.position);
 // The door mirrors show the road only from the seat; the rear view is one small pass.
 function rearView(t){
  rear.position.copy(place(-1.17,1.18,0));rear.lookAt(place(-12,.52,0));
  car.visible=false;
  renderer.setRenderTarget(view);renderer.render(scene,rear);renderer.setRenderTarget(null);
  car.visible=true;lastMirror=t;
 }
 // The rehearsal: every view the countdown and the first seconds show is drawn once before the count,
 // one a frame, into a single pixel of the canvas (the frame's own draw follows and covers it): the
 // start camera along its path, the chase camera and the driver's eye with the cabin as it is seen
 // from there, then the rear view, both door mirrors and the cabin's screens. Whatever these need
 // that the warm-up did not prepare (a program variant, a buffer, a driver's pipeline for a
 // render target) is made here, behind the loading bar, and not on a countdown frame.
 const rehearsal={step:0,done:false,ms:0,worst:0};
 const zero=new V(),savedView={position:new V(),quaternion:new T.Quaternion(),fov:0};
 function tiny(draw){
  const scissor=renderer.getScissorTest(),area=renderer.getScissor(new T.Vector4());
  const shadow=renderer.shadowMap.needsUpdate;
  stats.paused=true;renderer.shadowMap.needsUpdate=false;
  renderer.setScissorTest(true);renderer.setScissor(0,0,1,1);
  try{draw();}finally{renderer.setScissorTest(scissor);renderer.setScissor(area);renderer.shadowMap.needsUpdate=shadow;stats.paused=false;}
 }
 function rehearseView(u,cockpit){
  const yaw=-car.rotation.y,glass=windscreen.opacity,glassShown=mirror.visible;
  savedView.position.copy(camera.position);savedView.quaternion.copy(camera.quaternion);savedView.fov=camera.fov;
  if(cockpit)seat(camera,zero);
  else{camera.position.copy(place(-6.55,1.82,0));camera.lookAt(place(3.5,.72,0));if(camera.fov!==56){camera.fov=56;camera.updateProjectionMatrix();}}
  const at=intro.rehearse(camera,car,yaw,u,cockpit?1:0);
  // The cabin as the start camera sees it on the way in.
  const figure=person.fade(cockpit?at.figure:1);
  mirror.visible=cockpit;
  windscreen.opacity=T.MathUtils.lerp(carStyle.exteriorOpacity??exteriorOpacity,.10,at.enter);
  try{tiny(()=>renderer.render(scene,camera));}
  finally{
   person.fade(figure);
   windscreen.opacity=glass;mirror.visible=glassShown;
   camera.position.copy(savedView.position);camera.quaternion.copy(savedView.quaternion);
   if(camera.fov!==savedView.fov){camera.fov=savedView.fov;camera.updateProjectionMatrix();}
  }
 }
 const REHEARSE=[0,.12,.25,.38,.5,.6,.67,.74,.8,.85,.9,.94,1];
 function rehearse(t,p){
  const start=performance.now(),k=rehearsal.step++,n=REHEARSE.length;
  if(k<n)rehearseView(REHEARSE[k],true);
  else if(k<n+3)rehearseView([.55,.8,1][k-n],false);
  else if(k===n+3)rearView(-Infinity);
  // Both doors on entry, as the first cockpit frame draws them.
  else if(k===n+4||k===n+5){
   savedView.position.copy(camera.position);savedView.quaternion.copy(camera.quaternion);savedView.fov=camera.fov;
   seat(camera,zero);
   // One door a call on entry; leaving the seat again resets the mirrors for the frames that follow.
   try{updateMirrors(1,true,camera,false,16);}
   finally{
    updateMirrors(0,false,camera);
    camera.position.copy(savedView.position);camera.quaternion.copy(savedView.quaternion);
    if(camera.fov!==savedView.fov){camera.fov=savedView.fov;camera.updateProjectionMatrix();}
   }
  }
  else if(k===n+6)updateScreens(t,p,motor);
  else if(k===n+7)swim.warm(renderer,camera,()=>tiny(()=>renderer.render(scene,camera)));
  else{rehearsal.done=true;warm.report.rehearsal={steps:k,ms:Math.round(rehearsal.ms),worst:Math.round(rehearsal.worst),at:Math.round(performance.now())};}
  const ms=performance.now()-start;
  rehearsal.ms+=ms;rehearsal.worst=Math.max(rehearsal.worst,ms);
 }
 // The engine's loops are decoded (or there is no sound to wait for).
 const soundReady=()=>!motor.ctx||!motor.data||motor.playing||motor.ctx.state!=='running';
 // What the rehearsal draws with is in: the first kilometre, the mirrors' programs and the full sky probe.
 const startWarm=()=>warm.ready(1000)&&(warm.offReady?.(300)??true)&&!probeDue&&!!scene.environment&&!warm.recapture;
 const startReady=()=>norender||soundReady()&&startWarm()&&rehearsal.done;
 function reset(){
  fx.reset();
  swim.reset();
  follow.reset();
  look.reset();
  intro.restart();
  driver.clear();
  rehold();
  bench=null;
  panel.hide();
  motor.reset();
  drive.reset();
  const start=Number(new URLSearchParams(location.hash.slice(1)).get('m'));
  if(location.hash.includes('m=') && Number.isFinite(start)){
   drive.s=Math.max(0,Math.min(drive.length-.05,start));
   drive.offset=drive.laneAt(drive.s);
  }
  lastMirror=-Infinity;
  grid.arm();
 }
 reset();
 const ghost=new Ghosts(drive,safeStorage()),practice=new Practice(route),replay=new FinishReplay(drive);
 // The clock ghosts use: a stage's starts at its first timed metre (-1 before).
 const runClock=()=>practice.sector?(practice.zero==null?-1:drive.clock-practice.zero):drive.clock;
 // The owner's benchmark: B from any screen, or Settings › Benchmark. A fixed
 // 60 s autopilot segment through the heaviest stretch (Tools/lap.js) in the
 // player's camera, with the title screens out of the way.
 function startBench(){
  const view=trial.state==='menu'||trial.state==='finished'?(trial.settings.camera==='cockpit'?1:0):mode;
  trial.menu();
  inspecting=false;motor.start();
  mode=view;started=true;
  drive.s=BENCH.start;drive.offset=drive.laneAt(drive.s);
  bench=new Benchmark();last=0;
  $('#trial').hidden=true;
  panel.running(BENCH.seconds);
 }
 // Settings shows its Benchmark row when this exists.
 window.benchmark=startBench;
 function stopBench(){
  if(!bench)return;
  trial.menu();
  $('#trial').hidden=false;
 }
 // Registered in the capture phase before trial.js, whose menu filter would
 // otherwise swallow B. While it runs, Esc or any driving key stops it.
 addEventListener('keydown',e=>{if(document.body.dataset.view==='rooms')return;
  if(e.target.closest?.('input,textarea'))return;
  if(bench&&(e.code==='Escape'||keys.includes(e.code))){e.preventDefault();e.stopImmediatePropagation();stopBench();return;}
  if(e.code!=='KeyB'||e.repeat)return;
  // Only from the title or the results: B never throws a run away.
  if(trial.state!=='menu'&&trial.state!=='finished')return;
  // Feel lane: never from a sub-screen (Settings, a key being rebound).
  if(trial.view!=='menu'&&trial.view!=='finished')return;
  e.preventDefault();e.stopImmediatePropagation();
  startBench();
 },true);
 const touch=matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0&&matchMedia('(hover: none)').matches;
 if(touch)document.documentElement.dataset.touch='';
 let race=null; // rivals lane: race (#race; Tools/race.js)
 // Replays, photo mode and the share card (Tools/theatre.js), made below.
 let stage=null;
 await yieldToPage();
 const trial=trialMenu(route,why=>{
  stage?.reset();
  reset();
  race?.reset(); // rivals lane: race
  // Lane modes: a chosen stage stays chosen through the menu (Tools/modes.js).
  if(practice.sector&&why!=='menu')practice.reset(drive);
  ghost.disabled=params.has('m')||params.has('race'); // rivals lane: no ghost in a race
  ghost.begin();
  replay.reset();
  if(why==='run')panel.clear();
 },{
  // rivals lane: a race (#race) counts as practice: never the leaderboard, best, ghost or history.
  practice:()=>location.hash.includes('m=')||params.has('race'),
  // A stage, the daily, drift or the reverse course (lane modes) is not a whole forward run: its
  // tape can be replayed but is neither the best replay nor a ghost to share (Tools/theatre.js).
  finish:(time,record,walls,date,total)=>{ghost.complete(time,drive.pose(),record,walls,date);stage?.finish(total??time,date,record,trial.game.run?.()?.id!=='full',time);},
  replay:()=>stage?.screen?.open(),share:()=>stage?.share?.(),photo:from=>stage?.openPhoto?.(from),
  race:id=>stage?.race(id),ghost:ms=>stage?.ghostFor(ms),
  delta:(time,s)=>ghost.delta(time,s),
  resume:rehold,
  sound:name=>{motor.start();amb.ui(name);},
  // Live handles for settings, the title camera and the pause menu.
  game:{motor,drive,ghost,ghosts:ghost,session:practice,runClock,replay,look,follow,rumble,ambience:amb,isDay:()=>isDay,lightName:()=>scene.userData.daylight,mute:v=>{motor.mute(muted=v);amb.mute(v);},mode:v=>v==null?mode:(mode=pin>=0&&v<2?pin:v),get startBeat(){return intro.beat;},
   light:name=>{if(scene.userData.daylight!==name){isDay=switchLight(name).day;lastMirror=-Infinity;}},bench:startBench,
   weather:name=>{if(sky.name!==name||!sky.state.applied){sky.set(name);drive.weather=sky.preset;lastMirror=-Infinity;}},weatherName:()=>sky.name,condition:()=>sky.condition}
 });
 if(window.__debug)Object.assign(window.__debug,{game:trial.game,settings:trial.settings});
 const touchPad=touchDrive(driver,trial);
 // Feel lane: racing line, automatic braking and keyboard steering help.
 drive.points=course.points;
 const aids=trial.game.aids=drivingAids(drive,trial.settings);
 // A saved assist builds the line while the title shows, not on the first frame of a run.
 if(trial.settings.line!=='off'||trial.settings.autobrake||trial.settings.steerhelp)(globalThis.requestIdleCallback??setTimeout)(()=>aids.line);
 const lineView=racingLineView(scene,{aids,drive,world,settings:trial.settings,quality});
 installControls(trial); // feel lane: Settings › Controls › Buttons
 // Mobile lane: a lost WebGL context pauses the run and recovers (Tools/context-guard.js).
 contextGuard({canvas:renderer.domElement,trial,refresh:()=>{probeDue=true;lastMirror=lastSide=-Infinity;renderer.shadowMap.needsUpdate=true;}});
 // Mobile lane: the second visit starts from disk and solo play works offline (Tools/offline.js).
 registerOffline({delay:Number(params.get('swdelay'))||15000});
 // The selected run, drawn as a pale shell of the same car.
 const phantom=new T.Group(),exterior=new T.Group();
 const pale=new T.MeshBasicMaterial({color:0xcfe6ff,transparent:true,opacity:.2,depthWrite:false});
 for(const part of [shell.getObjectByName('Body'),...wheels]){
  const copy=part.clone(true);
  // Keep pristine geometry and material groups separate from the batched solo ghost.
  exterior.add(copy.clone(true));
  copy.traverse(o=>{if(o.isMesh){o.material=pale;o.castShadow=o.receiveShadow=false;}});
  phantom.add(copy);
 }
 phantom.visible=false;
 scene.add(phantom);
 const ghostWheels=phantom.children.filter(o=>o.name.startsWith('Wheel_'));
 const rooms=trial.game.rooms=installRooms({trial,scene,exterior,T,look:carStyle,profile:driverFile});
 // rivals lane: race. Off unless the hash says #race.
 if(params.has('race')){race=(await import('./race.js')).installRace({course,drive,scene,exterior,quality,T,hud:$('#trial-hud'),paint:driverFile.look.paint});race?.reset();if(window.__debug)window.__race=race;}
 // Garage lane: finished runs and distance feed the profile; the garage screen over the title.
 trial.onRun(r=>driverFile.record(r));
 const garage=trial.game.garage=garageScreen({trial,look:carStyle,profile:driverFile,touch});
 // Contact lane: the Z4 shows what it hit (after the ghost has its own copy of the body). #damage=full|cosmetic|off.
 let sinceReplay=0,cutIn=0;
 const dents=carDamage(shell,wheels,drive,{puffs:sparkle,scene});
 const rims=wheelBatches(wheels,quality,wheelLibrary,phantom,tyre);
 carStyle.wheels=rims;
 const detail=await carDetail(car,quality,{phantom,plain:rims.far.material});
 carStyle.detail=detail; // other drivers' cars take its lists too (Tools/car-look.js dress)
 // Main-pass draw order, parts the cabin hides, depth-first vegetation (Tools/draw-order.js).
 let cabinView=false;
 const ordered=drawOrder({renderer,camera,car,cockpit:()=>cabinView,small:()=>/^(low|potato)$/.test(quality.tier)?stats.mirrorTargets:null,off:(params.get('nodraw')??'').split(',')});
 const presentTitle=titleScene(shell);
 if(params.get('damage'))drive.damageSetting=params.get('damage');
 if(window.__debug)Object.assign(window.__debug,{dents,wreck,puffs:sparkle});
 $('progress').max=route.finish-route.start;
 // C and the pad's Y toggle chase and cockpit. The side (2) and rear-side (3)
 // views are for tools only: #view=side|rear, or game.mode(n) from a script.
 const pin={side:2,rear:3}[params.get('view')]??-1;
 // merge-perf hunk 3: main's mode/pin/window.game/keys, plus performance round 3's probeDue and viewReady.
 // The run starts in the driver's seat (owner, 14 December); #chase, or the camera key in an earlier run, starts it in the chase camera.
 let mode=pin>=0?pin:params.has('chase')?0:1,started=false,muted=false,last=0,probeDue=false,viewReady=true,heldFor=0,benchFor=0;
 // trace(): the drawn camera and the car body this frame, for Tests/clean-start.mjs and start traces:
 // camera position, quaternion and field of view; the car's height; body pitch, road pitch and axle lift; speed; view; whether the start sequence holds the camera; the car's x and z.
 let lastPose=null;
 window.game={mode:v=>v==null?mode:(mode=v),look,get startBeat(){return intro.beat;},intro,
  // The count's clock and the start gate, for tests and stills.
  get count(){return {state:trial.state,remaining:trial.remaining,open:grid.open,phase:grid.phase,waited:Math.round(grid.waited),rehearsed:rehearsal.done};},
  trace(){const c=camera,q=c.quaternion,p=lastPose??drive.pose();return [c.position.x,c.position.y,c.position.z,q.x,q.y,q.z,q.w,c.fov,car.position.y,p.bodyPitch,p.pitch+p.groundPitch,p.axleUp,p.speed,mode,intro.active?1:0,car.position.x,car.position.z];}};
 {
  // The BMW paint as drawn (the garage's, or a room's), by id (Tools/car-look.js setPaint).
  let paint=null;
  shell.traverse(o=>{for(const m of [o.material].flat())if(!paint&&m?.name==='Z4_CarbonBlack')paint=m;});
  stage=makeTheatre({T,drive,trial,camera,course,store:safeStorage(),ghosts:ghost,mode:v=>v==null?mode:(mode=v),
   paint:()=>paint?.userData.paint??'',light:()=>scene.userData.daylight,
   jumped:soft=>{follow.reset();if(!soft){fx.reset();swim.reset();look.reset();probeDue=true;}},
   // Photo mode: the renderer, and one frame drawn at another size (the PNG), then the screen's size again.
   studio:{renderer,scene,camera,get film(){return film;},light:name=>trial.game.light(name),lightName:()=>scene.userData.daylight,
    still(width,height,draw){
     const c=renderer.domElement;
     renderer.setDrawingBufferSize(width,height,1);updateOutput();
     camera.aspect=width/height;camera.updateProjectionMatrix();
     let blob;
     try{(draw??(()=>film.active?film.render(scene,camera,{dt:0,mode:0,cockpit:false,speed:0,still:true}):renderer.render(scene,camera)))();
      blob=new Promise(done=>c.toBlob(done,'image/png'));}
     finally{sized='';resize();}
     return blob;
    }}});
  stage.screen=replayScreen({trial,theatre:stage});
  // Pause › Photo only when photo mode is installed (Tools/photo-mode.js sets stage.openPhoto).
  document.getElementById('trial-pphoto').hidden=typeof stage.openPhoto!=='function';
  window.game.theatre=stage;
 }
 const keys=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyW','KeyS','KeyA','KeyD','Space','KeyQ','KeyE','KeyG','KeyX','KeyV'];
 addEventListener('keydown',e=>{if(document.body.dataset.view==='rooms')return;
  if(blockedBinding(e))return;
  if(e.code==='KeyV'&&!e.repeat)physical.add(e.code);
  if(e.code==='KeyT'||e.code==='Backspace'){
   if(trial.state!=='running'||trial.view||bench||document.hidden)return;
   e.preventDefault();
   if(e.repeat)return;
   if(e.code==='Backspace')drive.recover();
   else if(drive.tow()){
    driver.clear();
    // Consume switch presses until keyup and a new keydown, including
    // across pause/resume. A held V must not start another DSC gesture.
    for(const code of ['KeyG','KeyE','KeyQ','KeyV'])physical.delete(code);
    // Restore pedals and steering on the first physics tick. A one-tick
    // brake release at rest would turn a held S into a reverse request.
    rehold(0);
    follow.reset();
    fx.reset();
    lastMirror=lastSide=-Infinity;
   }else trial.towBlocked();
   return;
  }
  if(keys.includes(e.code))e.preventDefault();
  if(e.repeat)return;
  if(e.code==='KeyL'){toggleLight();lastMirror=-Infinity;updateMirrors(0,false,camera);return;}
  // Main beam on and off (lights only at dusk and night, Tools/night-light.js).
  if(e.code==='KeyH'){switchLight.lamps.toggleMain();return;}
  if(keys.includes(e.code)||['KeyC','KeyR'].includes(e.code))inspecting=false;
  driver.edge(e.code,true,e.timeStamp);
  motor.start();
  if(e.code==='KeyM'){motor.mute(muted=!muted);amb.mute(muted);}
  if(e.code==='KeyC')mode=mode===0?1:0;
  if(e.code==='KeyR'){trial.retry();return;}
  if(keys.includes(e.code))bench=null;
 });
 addEventListener('keyup',e=>{driver.edge(e.code,false,e.timeStamp);});
 addEventListener('blur',()=>{driver.clear();motor.mute(true);amb.mute(true);});
 addEventListener('focus',()=>{motor.mute(muted);amb.mute(muted);});
 // Keyboard edges are applied separately at each physics tick.
 const readControls=gamepadControls(new Set(),trial.settings);
 // The next rAF interval includes time outside this callback. Record wall
 // time here so a slow draw can be distinguished from a scheduling gap.
 let previousCallbackMs;
 function animate(t){
  // A fast screen that can't be held: every second refresh is left out (Tools/pace.js).
  if(quality.governor.skip(t,!!bench)){requestAnimationFrame(animate);return;}
  if(quality.changing){last=t;requestAnimationFrame(animate);return;}
  const start=performance.now();
  animateFrame(t);
  previousCallbackMs=performance.now()-start;
 }
 function renderSample(){
  const {width,height}=renderer.domElement;
  return {width,height,resolution:quality.resolution,mode:inspecting?-1:mode,
   station:Math.round(drive.s),kmh:Math.round(Math.abs(drive.speed)*3.6),light:scene.userData.daylight};
 }
 // What this frame redraws beside the picture, one bit each, for the performance log: Tools/leaderboard/diagnose.mjs WORK.
 let work=0,recoveries=0;
 function animateFrame(t){
  brightness?.poll();
  // Moving between displays can change DPR without a window resize. Sample
  // before frame writes and debounce it with any simultaneous window event.
  checkScale();
  window.reportFrame?.(t,renderer.info,switchLight.probe,previousCallbackMs,renderSample,
   inspecting?-1:mode,renderer.domElement.width,renderer.domElement.height,scene.userData.daylight,work);
  work=0;
  stats.frame(t);
  quality.frame(t);
  if(!quality.changing&&!bench)trial.performanceFrame(t,quality,renderer.domElement.height);
  if(quality.changing){last=t;requestAnimationFrame(animate);return;}
  if(settle&&performance.now()>=settle)resize();
  const elapsed=last?t-last:0;last=t;
  grid.note(elapsed);
  const dt=Math.min(.1,elapsed/1000);
  let {throttle,brake,steer,keySteer,handbrake,shiftUp,shiftDown,gearLever,modeButton,dscButton,camera:cycle,restart,active}=readControls();
  // Touch lane: analog steer, pedals and handbrake from the touch controls (Tools/touch-drive.js).
  if(touchPad){const p=touchPad.read(t);if(p.steering)steer=p.steer;throttle=Math.max(throttle,p.throttle);brake=Math.max(brake,p.brake);handbrake=handbrake||p.handbrake;active=active||p.active;}
  if(cycle&&!trial.view)mode=mode===0?1:0;
  if(restart&&!stage.active)trial.retry();
  if(active){motor.start();stopBench();}
  // The benchmark waits at its start for its first kilometre to warm.
  if(!bench)benchFor=0;
  const benchHeld=!!bench&&!warm.ready(1000)&&benchFor<8;
  if(benchHeld)benchFor+=elapsed/1000;
  if(benchHeld){steer=throttle=keySteer=0;brake=1;}
  else if(bench){
   ({steer,throttle}=autopilot(drive));
   keySteer=0;
   if(bench.sample(elapsed)){
    // Back to the title screen with the line on top.
    report(bench);
    stopBench();
   }else if(elapsed>0&&bench.count%20===0)panel.running(BENCH.seconds-bench.total/1000);
  }
  const state=trial.state;
  // The loading screen covers only a count that is waiting: a pause (the window lost focus while loading) shows its menu.
  if(grid.covering&&state!=='countdown'){grid.covering=false;show(1,'Ready');delete document.body.dataset.gate;}
  // Start lights come from the trial, which draws the same five on the HUD.
  const lights=trial.lights;
  if(lights!==lastLights)setStartLights(lastLights=lights);
  started=state==='running'||state==='finished'||!!bench;
  // A replay or photo mode holds the car: no physics, its own time.
  const staged=stage.tick(dt);
  // The full replay replaces the short one at the line.
  if(staged&&replay.active)replay.reset();
  if(state!=='paused'&&!replay.active&&!staged){
   let raw={throttle,brake,steer,keySteer,handbrake,shiftUp,shiftDown,gearLever,modeButton:false,dscButton}; // owner: always Sport, no mode key
   // Feel lane: a manual gearbox keeps the selector in M (no lever, no return to D).
   if(trial.settings.gearbox==='manual')holdManual(drive,raw);
   // Hold the car on the grid, and bring it to rest past the finish line.
   // The reverse run-off has a bend 80 m past the line: follow the road while braking there.
   if(state==='finished')raw={throttle:0,brake:drive.speed>.5?.8:0,steer:reversed&&drive.speed>2?autopilot(drive).steer:0,keySteer:0,handbrake:drive.speed<=.5};
   // On the grid the foot brake holds the car and the player's accelerator
   // and switches (G, V, X, paddles) go through, so launch control
   // (TRACTION, S, brake and W) can arm. A brake held since the reset never
   // asks for reverse (handling round 8).
   else if(state==='countdown'&&!bench)raw={...driver.sample(t,raw,0,dt),throttle:trial.rev(throttle),brake:1,steer:0,keySteer:0,handbrake:false};
   // merge-perf: benchHeld holds the benchmark at its start while it warms.
   else if(state!=='running'&&!bench||benchHeld)raw={throttle:0,brake:1,steer:0,keySteer:0,handbrake:true};
   // The count (and a rolling sector start) waits at the start gate.
   if(state==='countdown'&&!grid.open)grid.frame(t,elapsed,startReady());
   const held=state==='countdown'&&!grid.open;
   if(practice.sector&&!practice.standing&&state==='countdown'){
    if(!held)raw=practice.roll(drive,dt);
   }else if(bench||state!=='running'&&!(race&&!practice.sector))drive.tick(dt,raw);
   else{
    // Manual gearbox: the selector key (G) is ignored too, not only the pad's lever.
    const controls=(remaining,step)=>{const c=driver.sample(t-remaining*1000,raw,drive.speed,step);if(trial.settings.gearbox==='manual')c.gearLever=false;return aids.apply(c,step);};
    if(race&&!practice.sector)race.tick(dt,state,state==='running'?controls:raw); // rivals lane: race
    else drive.tick(dt,controls);
   }
   if((drive.recovered??0)!==recoveries){if(drive.recovered>recoveries)window.report?.('recover',{});recoveries=drive.recovered??0;}
   const current=bench||state!=='running'?raw:driver.merge(raw);
   trial.game.controls=current; // feel lane: the lesson reads what the player is doing
   // The engine free-revs on the grid while the car is held.
   throttle=state==='countdown'&&!(practice.sector&&!practice.standing)?trial.rev(throttle):pedals(current,drive.speed).throttle;
   brake=current.brake;
   const gate=practice.sector?practice.exit:route.finish;
   // A stage's recordings and ghosts run from its first timed metre.
   ghost.offset=practice.sector?practice.zero??0:0;
   if(state==='running'&&drive.s>=gate)ghost.cross(gate);
   // The count runs on drawn frames: a slow one counts for a twentieth of a second at most, so no
   // numeral is ever cut short (3, 2 and 1 each stay their full beat of smooth picture).
   trial.tick(held?0:state==='countdown'?Math.min(dt,.05):dt,drive);
   if(state==='countdown'&&trial.state==='running')warm.report.release=performance.now();
   bar.hold(held||benchHeld);
  }else{throttle=brake=0;if(race&&replay.active&&state!=='paused')race.idle(dt);} // rivals lane: the field races on through the finish replay
  if(staged){brake=stage.brake;throttle=stage.throttle;stage.view();}
  // While the start gate waits for the warm-up, the picture is the chase view at the grid (which the title drew), whatever the player's camera.
  const waiting=state==='countdown'&&!grid.open&&grid.phase==='warm',own=mode;
  {const mode=waiting&&pin<0?0:own;
  updateLamps(brake>0||aids.braking>0);
  const p=lastPose=drive.pose(),a=car.position;
  if(state==='running'&&trial.state==='finished'){
   race?.results($('#trial-results')); // rivals lane: race
   if(ghost.disabled)ghost.finish(drive.clock,p,false);
   replay.start(ghost.camera.run);
  }
  replay.frame(p,state==='finished'?dt:0);
  stage.pose(p);
  if(staged||replay.active)p.air=p.entry=null; // a recording's car, not the one being driven
  p.lift=drive.lift;p.offset=drive.offset;p.brake=brake;
  // The physics advances in 1/120 s steps, so a frame falls between two of them. Draw the car where
  // it is at the frame's own time: drawn at the last step it hopped 28 cm at 120 km/h.
  // Recordings keep the step's own pose.
  p.ahead=staged||replay.active||drive.stuckTime>0?0:race&&!practice.sector?race.ahead:drive.remainder;
  const nose=p.yaw+(p.air?0:p.ahead*p.yawRate),go=Math.cos(p.yaw),turn=Math.sin(p.yaw);
  a.set(p.x+p.ahead*(p.speed*go-p.lateral*turn),p.z+p.groundLift+p.ahead*(p.air?p.air.climb:p.speed*Math.sin(p.pitch)),p.y+p.ahead*(p.speed*turn+p.lateral*go));
  car.rotation.set(p.groundRoll,-nose,p.pitch+p.groundPitch,'YXZ');
  // Off its wheels it turns about any axis (Tools/flight.js).
  if(p.air&&p.ahead){const [x,y,z]=p.air.spin,w=Math.hypot(x,y,z);if(w>.01)car.rotateOnWorldAxis(spin.set(x/w,y/w,z/w),w*p.ahead);}
  // Contact lane: each wheel on its own ground (a kerb, the verge).
  for(let i=0;i<4;i++)wheels[i].position.y=hubHeight(wheels[i])+(p.wheelLift?.[i]??0);
  // In the sea: the splash, and the way it goes under. Back on the road it is a cut, out of black in a third of a second.
  if(p.submerged||swim.age>=0){
   const wet=swim.age>=0;
   swim.update(p,staged?stage.motionDt:started&&state!=='paused'?dt:0,{simple:software||/^(low|potato)$/.test(quality.tier),
    beams:Math.min(1,switchLight.lamps.level.beams/5200),seat:mode===1&&!inspecting&&!replay.active});
   if(wet&&swim.age<0){cutIn=.34;follow.reset();lastMirror=lastSide=-Infinity;}
  }
  if(cutIn>0){cutIn=Math.max(0,cutIn-dt);renderer.domElement.style.opacity=cutIn>0?String(1-cutIn/.34):'';}
  wreck.update(staged?stage.motionDt:started&&state!=='paused'?dt:0,reversed?{...p,s:along(p.s)}:p);colliders?.update(along(p.s));
  axles.position.set(p.axleForward,p.axleUp,0);
  axles.rotation.z=p.axlePitch;
  sprung.position.y=.42; // The car root already includes suspended road motion.
  sprung.rotation.set(p.bodyRoll,0,p.bodyPitch,'ZXY');
  steering.quaternion.setFromAxisAngle(column,rimAngle(p.steer));
  // The raised hand waits for the finish replay to end and the wheel to settle, so the results open on it.
  sinceReplay=replay.active?0:sinceReplay+dt;
  // The pose's own `finished` is the end of the road, past the finish line, so the run's state says it.
  const ended=p.finished;p.finished=state==='finished'&&sinceReplay>.3;
  person.update(p,dt,{view:inspecting?-1:mode,steer:keySteer||steer,mode:drive.mode,road:drive.at(p.s+6+1.2*Math.abs(p.speed)).yaw});
  p.finished=ended;
  wheels.forEach((w,i)=>{const r=stage.replay.active?stage.wheel(i):null;
   w.rotation.set(0,r?-r.steer:replay.active?0:-drive.wheels[i].steer,r?-r.roll:replay.active?-p.roll:-drive.wheels[i].roll-p.ahead*(i<2?drive.speed:drive.wheelSpeed)/.335,'YXZ');});
  dents.update(staged?stage.motionDt:started&&state!=='paused'?dt:0,p);
  const motionDt=staged?stage.motionDt:started && state!=='paused' ? dt : 0;
  animatePaddles(car,p,motionDt);
  axles.updateWorldMatrix(true,false);
  for(let i=0;i<4;i++){
   const hub=wheels[i].position;
   patches[i].set(hub.x,0,hub.z).applyMatrix4(axles.matrixWorld);
  }
  const land=drive.world,road=drive.at(p.s),edge=land.frame(p.s),aside=Math.abs((a.z-edge.y)*edge.tx-(a.x-edge.x)*edge.ty)-edge.w;
  shade.update(car,axles,p.wheelLift,{loose:aside>.5||a.y>road.z+.15||Math.abs(p.groundRoll)>.3,wet:p.submerged,ground:(x,z)=>{
   // As the car's own ground (Tools/coast.js): the road's height, then the land's from half a metre past its edge.
   const h=land.terrain?.(x,z)??-1,k=Math.max(0,Math.min(1,(aside-.5)/2));
   return h===-1?road.z:Math.max(0,road.z+(h-road.z)*k);
  }});
  // Effects lane: the contact world's boundary kind (rail, wall, seawall, bank) picks sparks, dust or earth.
  p.edgeKind=drive.edgeKind;
  fx.update(p,patches,motionDt,isDay);
  rumble.update(p,replay.active||staged?0:motionDt); // no rumble through the finish replay or a full replay
  lineView.update(p,motionDt,state);
  const clock=runClock();
  if(trial.state==='running'&&clock>=0)ghost.record(clock,p);
  if(trial.state==='running')driverFile.drive(Math.abs(p.speed)*dt);
  stage.record(p,brake,throttle);
  garage.frame(dt);
  rooms.frame(t,p);
  race?.frame(t,trial.state); // rivals lane: race
  const lead=state==='running'&&!rooms.active?ghost.at(Math.max(0,clock+p.ahead)):null;
  // Hide it while the two cars overlap on the grid.
  phantom.visible=!!lead&&Math.hypot(lead.x-p.x,lead.y-p.y)>5;
  if(lead){
   phantom.position.set(lead.x,lead.z,lead.y);phantom.rotation.set(0,-lead.yaw,0);
   for(const hub of ghostWheels)hub.rotation.z=-lead.s/.335;
  }
  updateSea(t,a);
  sky.update(motionDt,p,camera);
  // Capture the sky probe after a jump or state change, and refresh it face by face along the route.
  // The warm-up asks for a full capture once its programs are ready.
  if(viewReady&&!norender){
   // A full capture draws six sides at once: only when their programs have linked (the old picture stays until then).
   if(probeDue&&(!scene.environment||(warm.probeReady?.(reversed?Math.max(0,along(drive.s)-1000):drive.s)??true))){probeDue=false;scene.environment=null;}
   if(!scene.environment)renderer.shadowMap.needsUpdate=true;
  }
  // Mirrors wait for their offscreen programs (warm.offReady), so a mirror never compiles on demand.
  const offWarm=!norender&&(warm.offReady?.(300)??true),mirrorsWarm=offWarm&&!params.has('nomirrors');
  // On the start camera's way down they wait until it is close enough to see them: rear view first, a door the frame after.
  const cabin=mode===1&&(!intro.active||intro.close);
  // One mirror, far shadow or side of the sky probe a frame, never two. On Low and Potato a copy of the
  // screens counts too: a phone waits for each, a computer does not.
  const sharing=!software&&viewReady&&!norender,smallTier=/^(low|potato)$/.test(quality.tier),period=quality.settings.mirrorPeriod;
  const frozen=params.has('freezescreens')&&state==='running';
  let extra='';
  switchLight.cascade.now=t;
  if(sharing){
   waits.probe=offWarm||!scene.environment?switchLight.probe.waited(a):0;waits.shadow=switchLight.cascade.waited;
   waits.screens=smallTier&&mode===1&&!frozen?updateScreens.waited(t):0;
   waits.rear=cabin&&mirrorsWarm?(t-lastMirror)/period:0;waits.doors=cabin&&mirrorsWarm?(t-lastSide)/period:0;
   extra=frameTurn(waits);
  }
  switchLight.probe.hold=sharing&&extra!=='probe';switchLight.cascade.hold=sharing&&extra!=='shadow';
  if(viewReady&&!norender){if(switchLight.capture(cube,a,car))work|=32;else if(extra==='probe')work|=16;}
  const place=(x,y,z)=>spot.set(x,y,z).applyQuaternion(car.quaternion).add(a);
  const offset=OFFSETS[mode];
  if(active||cycle||restart)inspecting=false;
  car.visible=!inspecting;
  // Match the portrait driver photo without cropping the gauges on wide displays.
  // Ease the aim towards the horizon as the vertical field of view narrows.
  const framing=T.MathUtils.smoothstep(camera.aspect,.75,16/9);
  const cockpitFov=(touch?18*(1-T.MathUtils.smoothstep(camera.aspect,.45,1)):0)+2*Math.atan(.5/T.MathUtils.lerp(.87,1.12,framing))*180/Math.PI;
  // A new run, the title or the results cut back to the game's camera; a pause keeps the view.
  if(state!==lookState){
   if(!(lookState==='paused'&&live(state)||state==='paused'&&live(lookState)))look.reset();
   lookState=state;
  }
  look.muted=intro.active;
  look.frame(dt,inspecting?-1:mode,live(state)||!!bench,!bench&&(state==='menu'||state==='paused'||state==='finished'),!bench&&state==='menu',p.speed);
  follow.update(p,car,motionDt,{mode:inspecting?-1:mode,aspect:camera.aspect,touch});
  // Called every frame so its filters stay primed across view changes.
  const head=follow.cockpitOffset(p,motionDt);
  if(mode!==0 || inspecting){
   const fov=inspecting?2*Math.atan(Math.tan(horizontal*Math.PI/360)/camera.aspect)*180/Math.PI:mode===1?cockpitFov+(follow.cockpitWide??0):56;
   if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
   camera.position.copy(mode===1?shell.localToWorld(spot.fromArray(offset).add(head)):place(...offset));
   if(mode===1)follow.upright(p,car,motionDt);
   camera.lookAt(mode===1?place(12,T.MathUtils.lerp(-1.00,-.38,framing),-.05):place(mode===0?3.5:0,.72,0));
   camera.up.set(0,1,0);
   if(mode===1&&!inspecting)look.head(camera,car);
  }
  if(p.submerged&&!inspecting&&!(mode===1&&swim.seated&&camera.position.y>swim.level+.35)){
   // Watch the car disappear from above the waterline, even in cockpit view.
   follow.outside(p,car,motionDt,mode!==0);
  }else if(mode===1&&!inspecting&&follow.tumbling(p,car,motionDt))follow.outside(p,car,motionDt,true);
  if(inspecting){
   const bearing=heading*Math.PI/180;
   // Keep the original centreline view available for matching dated panoramas.
   const station=drive.knots[Math.round(p.s/2)] ?? drive.at(p.s);
   const side=lane==='out' ? 1 : lane==='back' ? -1 : 0;
   const lateral=side*(4.875+Math.max(0,1-Math.round(p.s/2)*2/54));
   camera.position.set(station.x-Math.sin(station.yaw)*lateral,
                       station.z+(side?1.13:2.46),station.y+Math.cos(station.yaw)*lateral);
   const eye=camera.position;
   camera.lookAt(eye.x-Math.cos(bearing),eye.y,eye.z-Math.sin(bearing));
  }
  // Contact lane: a shake after an impact or a kerb (pose().shake, 0 to 1).
  if(p.shake>0&&!inspecting){
   const k=p.shake*p.shake*(mode===1?.02:.06)*follow.shake;
   camera.position.x+=k*Math.sin(t*.083);camera.position.y+=k*Math.sin(t*.071+1);camera.position.z+=k*Math.sin(t*.097+2);
  }
  p.brake=brake;
  // Inside the car only once the start sequence has pushed into the cabin.
  const inside=mode===1&&!intro.outside;
  cabinView=inside&&!inspecting&&!replay.active;
  p.environment={...around.at(along(p.s),reversed?-drive.offset:drive.offset),cockpit:inside,daylight:isDay,
   paused:staged?!stage.audible:state==='paused'||(!bench&&!replay.active&&(state==='menu'||state==='finished')),
   throttle:p.finished||p.submerged?0:throttle,seaSide:Math.cos(p.yaw-drive.at(p.s).yaw)*(reversed?-1:1),weather:sky.state};
  p.wheelSpeed=drive.wheelSpeed;p.accel=drive.accel;
  motor.update(p.speed,p.environment.throttle,dt,p.slip,inside,p);
  if(!motor.data)amb.update(p,dt,p.environment); // #synth comparison only. UI stays on amb.ui.
  // Stepped previews only advance the simulation by up to 100 ms per frame.
  // A 500 ms wall-clock gate leaves fast-moving scenery several car lengths behind.
  const movingPreview=software && Math.abs(p.speed)>.1;
  // At the driver's horizon the sloped glass transmits about 80% of
  // linear light. Approximate this in the canvas's sRGB blend space.
  windscreen.opacity=T.MathUtils.lerp(carStyle.exteriorOpacity??exteriorOpacity,.10,mode===1?(intro.active?intro.enter:1):0);
  mirror.visible=mode===1;
  // From outside the dials still show over the seats: the needles only, a few times a second.
  // Debug: #freezescreens stops the dash, centre screen and head-up display once the run is on, #nomirrors leaves the mirrors undrawn.
  const sent=!norender&&!frozen&&updateScreens(t,p,motor,mode!==1,sharing&&smallTier&&extra!=='screens');
  // The screens' turn, but nothing on them had changed: a mirror may have it.
  if(extra==='screens'&&!sent)extra=waits.rear>=1&&waits.rear>=waits.doors?'rear':waits.doors>=1?'doors':'';
  if(sent)work|=8;
  if(extra==='rear')rearView(t);
  // Software drawing: both on their own clocks.
  if(cabin&&viewReady&&mirrorsWarm&&!sharing&&t-lastMirror>=(movingPreview?100:500))rearView(t);
  if(!cabin)lastSide=-Infinity;
  if(viewReady&&mirrorsWarm&&(software||!cabin||extra==='doors')){
   updateMirrors(t,cabin,camera,movingPreview,elapsed);
   if(cabin)lastSide=t;
  }
  if(cabin)work|=(lastMirror===t?2:0)|(lastSide===t?4:0);
  // HUD: written only when its value changes (no per-frame DOM writes or lookups).
  setText(hud('aside b'),String(Math.round(Math.abs(p.speed)*3.6)));
  setText(hud('#gear'),p.speed<-.01?'R':String(motor.gear+1));
  const done=p.s-route.start,progress=hud('progress');
  if(progress.value!==Math.min(progress.max,Math.max(0,done)))progress.value=done;
  if(!mainCleared&&hud('main').textContent)hud('main').textContent='';
  mainCleared=true;
  const hideSpeed=inspecting||mode===1;
  if(hud('aside').hidden!==hideSpeed)hud('aside').hidden=hideSpeed;
  if(!replay.active&&replay.eye){camera.position.copy(replay.eye);replay.reset();}
  trial.frame(dt,p,camera,inspecting||!!bench||look.holding||replay.active||staged);
  if(!inspecting&&!replay.active){
   look.chase(camera,car,nose,dt);
   if(mode===0&&(state==='running'||state==='paused'))follow.clearParked(car,dt,look.obstacles);
  }
  presentTitle(camera,car,trial.state==="menu"&&!bench&&!inspecting&&!replay.active&&!params.has("m")&&!params.has("heading"),look,scene.userData.daylight,trial.view);
  if(!inspecting)replay.camera(camera,p);
  if(!inspecting&&replay.active)trial.frameFinish(camera,p);
  if(!inspecting)stage.camera(camera,p,dt);
  if(!inspecting&&!waiting)intro.frame(camera,car,p.yaw,dt,state,trial.remaining,mode,active,!bench&&!ghost.disabled,state==='countdown'&&!grid.open);
  // Multiplayer lane: watching another driver after the finish moves the camera to their car.
  if(!inspecting)rooms.camera(camera,dt);
  // Wheels lane: near or distance wheel models from the final camera.
  // Tread motion: the drive's own wheel speed, or the car's speed while a finish or full replay owns the pose.
  rims.frame(camera,dt,p.speed,replay.active||staged?p.speed:drive.wheelSpeed,trial.view==='garage'?'garage':cabinView?'seat':'');
  detail.frame(camera,drive.damage);
  if(mode===1&&!inspecting&&intro.active)person.fade(intro.figure);
  // Use the final camera owner and post-tick state, including the finish cut.
  fx.protectChase(trial.state==='running'&&mode===0&&!inspecting&&!bench&&
   !intro.active&&!replay.active&&!look.free?camera:null);
  look.cursor(state==='running'||state==='countdown');
  // Render with the car present, even after a car-free mirror or probe pass.
  // Fit the near and far sun cascades to this view first.
  // Background warm-up: a few programs and uploads, outside any pass.
  if(!profile.menu)profile.menu=profile.step('menu');
  // Keep Boot visible until the first real draw, including on slow compilers.
  if(!viewReady){brightness?.endFrame();requestAnimationFrame(animate);return;}
  // Don't queue a background compile and scissored upload ahead of the
  // first visible draw. The title programs have their own preparation below.
  // Nothing is compiled or uploaded in the background through the count and the first three seconds of a run.
  const quiet=!bench&&(state==='countdown'&&grid.open||state==='running'&&drive.clock<3);
  const warmed=warm.report.compile;
  if(profile.first&&!quiet)warm.frame(reversed?Math.max(0,along(p.s)-1000):p.s,state==='countdown'?'gate':state==='running'||bench&&!benchHeld?'drive':'title');
  // The start's rehearsal, one view a frame, as soon as its programs are in: on the title too, so Start finds it done.
  if(!rehearsal.done&&!norender&&profile.first&&!document.hidden&&(state==='menu'||state==='countdown'&&!grid.open)&&!bench&&!inspecting&&startWarm())rehearse(t,p);
  bar.set(warm.done?1:warm.progress);
  weatherFx.update(motionDt,camera);
  if(warm.report.compile-warmed>1)work|=64;
  if(!norender){switchLight.update(camera,car,brake>0);if(switchLight.cascade.frame===0)work|=1;}
  if(swim.age>=0){night[0].w*=swim.lamps;night[3].w*=swim.lamps;night[1].w*=swim.tails;}
  debugFleet?.update(camera,scene.userData.daylight); // rivals lane: debug fleet
  race?.fleet.update(camera,scene.userData.daylight); // rivals lane: race
  renderer.shadowMap.needsUpdate=true;
  diagnostic.before();
  if(!norender)ordered.frame(t);
  renderer.render(scene,camera);
  if(!bench)brightness?.(t,elapsed,trial.state,inspecting?-1:mode,p,!!profile.first,quality.tier,intro,sized);
  diagnostic.after();
  // The check reads 6 MB back on High and goes through it: not in the 3-2-1 or while driving.
  if(checkProbe&&!(state==='running'||state==='countdown'&&grid.open)||probeEvery&&t-probeAt>probeEvery){doctor.check(checkProbe||'#probe',{mainDrawn:true});checkProbe='';probeAt=t;}
  if(!profile.first){
   warm.floraVariants?.();
   document.body.dataset.ready='1';
   // Sound starts with the first key, click or touch, whatever it does. A browser that blocks one kind of input
   // (an iPhone allows a finger's lift, not its press) gets the next: these go only once the sound runs.
   const inputs=['pointerdown','pointerup','touchend','click','keydown'],wake=()=>{motor.start();if(motor.ctx?.state==='running')for(const type of inputs)removeEventListener(type,wake,true);};
   for(const type of inputs)addEventListener(type,wake,{capture:true,passive:true});
   // An input made while the page loaded counts too, where the browser remembers it.
   if(navigator.userActivation?.hasBeenActive)wake();
   // The title was display:none while loading. Accept the first arrow key
   // immediately, even when the next software-rendered frame takes seconds.
   if(trial.view==='menu'&&publicEntry&&!rooms.invited){
    // The public entry skips Start: the loading screen stays up until the count can begin (the start gate).
    trial.retry();
    if(norender||trial.state!=='countdown')show(1,'Ready');else{grid.covering=true;document.body.dataset.gate='1';show(.97,'Warming up the start');}
   }
   else{
    show(1,'Ready');
    if(rooms.invited&&!reversed)rooms.open();
    else if(trial.view==='menu'&&document.activeElement===document.body)$('#trial-start').focus({preventScroll:true});
   }
   checkProbe='first frame';
   profile.first=profile.step('first frame');
   console.info('load: '+profile.text());
   profile.ready({tier:quality.tier,gpu:quality.gpu,canvas:[renderer.domElement.width,renderer.domElement.height],programs:renderer.info.programs?.length??0,
    parallelCompile:renderer.extensions.has('KHR_parallel_shader_compile'),titleFallback:!!warm.report.view,warm:warm.report});
   setTimeout(function log(){if(warm.done){console.info(warm.text());checkProbe='warm-up done';profile.report('warm',{text:warm.text(),report:warm.report,programs:renderer.info.programs?.length??0,longTasks:profile.longTasks.length});}else setTimeout(log,1000);},1000);
  }
  brightness?.endFrame();
  requestAnimationFrame(animate);
  }
 }
 // Per-pass culling, and sea, mirror, probe, vegetation and smoke for the tier.
 await yieldToPage();
 quality.attach(cullWorld({scene,road,stats,control:quality,probe,renderer,ghost:phantom,movers:[car],refreshProbe:()=>{scene.environment=null;}}));
 await yieldToPage();
 // A new tier draws with other targets and programs: rehearse the start again.
 quality.onChange(()=>{rehearsal.done=false;rehearsal.step=0;});
 stats.load=profile;
 // Tests/load.mjs reads the load steps.
 window.loadReport=()=>profile.text();
 profile.step('car, cockpit and game');
 show(.82,'Placing the car on the grid');
 await yieldToPage();
 // Only what the title view at the grid draws is compiled before the first
 // frame; everything else warms in the background on the title screen and
 // during the countdown, ordered by what the drive needs first
 // (quality.js warmer). The countdown and the benchmark hold at the lights
 // until the first kilometre is ready, so no frame after the car is
 // released compiles a program, uploads a buffer or binds a new target.
 const start=drive.pose();
 car.position.set(start.x,start.z,start.y);car.rotation.set(0,-start.yaw,start.pitch,'YXZ');
 // Sample the start sequence at the grid and lift it clear of trees, gantry and buildings.
 intro.prepare(car,start.yaw);
 profile.step('start camera');
 renderer.initRenderTarget(probe);
 // The rear view is known here. Discover both door targets in one prime
 // (sideMirrors draws both on entry), then allocate at the tier size.
 // No second empty render or throwaway rear buffer at the default size.
 {
  stats.mirrorTargets.add(view);
  const shown=scene.children.filter(o=>o.visible&&!o.isLight);
  for(const o of shown)o.visible=false;
  updateMirrors(1,true,camera,false,16);
  updateMirrors(0,false,camera);
  quality.world.frame();
  for(const target of stats.mirrorTargets)renderer.initRenderTarget(target);
  for(const o of shown)o.visible=true;
  profile.step('mirror and probe targets');
 }
 const norender=location.hash.includes('norender');
 const brightness=norender?null:roadBrightness(renderer,scene,camera,drive);
 const warm=norender?{ready:()=>true,frame(){},done:true,progress:1,report:{},created:{programs:0,geometries:0,textures:0},text:()=>''}:
  warmer({renderer,scene,camera,road,course,control:quality,lights:switchLight,environment:()=>probe.texture,target:view,stats,world:quality.world,
   refresh:()=>{probeDue=true;},cockpit:()=>mode===1});
 stats.warm=warm;
 if(!norender)graphicsChanges({quality,trial,renderer,warm,probe,
  capture(face){
   if(!face){probeDue=false;renderer.shadowMap.needsUpdate=true;}
   switchLight.capture(cube,car.position,car,face);
  },
  draw(){
   resize();
   switchLight.update(camera,car,false);
   renderer.shadowMap.needsUpdate=true;
   ordered.frame(performance.now());
   renderer.render(scene,camera);
   lastMirror=lastSide=-Infinity;
  }
 });
 // Load times for Tests/load.mjs and the server log, all from navigation
 // start: the page's bytes in (navigation timing), the title drawn, the
 // scene playable (everything within 1 km of the grid compiled and
 // uploaded, so Start does not wait at the lights), and the time spent
 // compiling shaders on the main thread before and after the title.
 window.loadTimes=()=>{const n=performance.getEntriesByType('navigation')[0];
  return {transfer:Math.round(n?.responseEnd??0),parsed:Math.round(n?.domInteractive??0),title:Math.round(profile.first??0),
   playable:Math.round(warm.report.first??0),titleCompile:Math.round(warm.report.title??0),compileMainThread:Math.round(warm.report.compile??0),
   warmDone:Math.round(warm.report.all??0),programs:renderer.info.programs?.length??0,
   // The start gate (how long the last count waited) and the start's rehearsal.
   gate:warm.report.gate??null,rehearsal:warm.report.rehearsal??null};};
 const capture=()=>{
  const shadow=renderer.shadowMap.needsUpdate;renderer.shadowMap.needsUpdate=false;
  car.visible=false;cube.position.copy(car.position).y+=3;scene.environment=bareSky(renderer,probe.width);cube.update(renderer,scene);car.visible=true;
  renderer.shadowMap.needsUpdate=shadow;
  scene.environment=probe.texture;
  // The rolling refresh in daylight.js starts from here, not at once.
  switchLight.probe.at.copy(car.position);switchLight.probe.face=-1;
 };
 if(!norender){
  profile.step('plan warm-up');
  show(.85,'Preparing the shaders for the title');
  // The title orbit around the car at the grid (Tools/trial.js orbit()):
  // its range of angles, radii and heights, with a wider lens for margin.
  const p0=drive.pose(),poses=[],c=Math.cos(p0.yaw),sn=Math.sin(p0.yaw);
  const placeCamera=()=>{camera.position.set(...poses[12][0]);camera.lookAt(...poses[12][1]);};
  // merge-perf: main's orbit (angle 2.6 ± 0.08 rad over the left shoulder, radius 6.1 ± 0.5, height 2.4 ± 0.15).
  for(let k=0;k<=12;k++)for(const [radius,height] of [[5.6,2.25],[6.6,2.55]]){
   const angle=2.52+.16*k/12,dx=Math.cos(angle),dl=Math.sin(angle);
   const x=p0.x+radius*(dx*c+dl*sn),z=p0.y+radius*(dx*sn-dl*c),y=p0.z+height;
   const vx=p0.x-x,vz=p0.y-z,len=Math.hypot(vx,vz)||1,shift=radius*(innerWidth/innerHeight<1.5?.3:.2);
   poses.push([[x,y,z],[p0.x+vz/len*shift,p0.z+.55,p0.y-vx/len*shift]]);
  }
  // The orbit eases in from wherever the camera is: start it on the orbit.
  // Saved settings (light state, tier, camera) apply before anything compiles.
  placeCamera();trial.frame(0,p0,camera,inspecting);
  // The sea hooks the wet shore into the ground materials on its first update.
  updateSea(0,car.position);
  // On slow compilers begin polling inputs while Boot stays up.
  // Reveal Start with the first draw, without a fade from an empty canvas.
  const wait=Number(params.get('titlewait')??2500);
  const title=warm.title(reversed?Math.max(0,along(drive.s)-1000):drive.s,{capture,progress:f=>show(.85+.11*f),poses,fov:46,aspect:innerWidth/innerHeight,hidden:[car,phantom],later:[phantom,mirror,rims.far]});
  if(await Promise.race([title.then(()=>true),new Promise(r=>setTimeout(r,wait,false))]))profile.step('compile (title view)');
  else{
   viewReady=false;
   profile.step('compile (title view, first '+(wait/1000).toFixed(1)+' s; still preparing the title)');
   title.then(()=>{
    viewReady=true;warm.report.view=performance.now();
    show(.97,'Drawing the first frame');
    console.info(`title view ready ${(performance.now()/1000).toFixed(1)} s from navigation`);
   });
  }
 }else{renderer.shadowMap.needsUpdate=true;capture();}
 profile.step('probe');
 // merge-perf: the hills build their rock-cut face, cut-bank skin, bank flora
 // and far cover after the load (Tools/course-relief.js defer); the warmer
 // adopts them when they are in and holds the countdown until then.
 if(road.userData.relief?.ready){road.userData.relief.hidden=!norender&&!software;warm.expect?.(road.userData.relief.ready);}
 // Casters built after cullWorld (the hills' deferred meshes, street furniture) join the per-cascade culling.
 quality.world?.adopt?.();
 if(road.userData.relief?.ready)Promise.resolve(road.userData.relief.ready).then(()=>quality.world?.adopt?.(),()=>{});
 // rivals lane: debug fleet. #rivalcars=N parks N rival Z4s in two columns ahead of the grid (Tests/rival-cars.mjs).
 let debugFleet=null;
 if(params.has('rivalcars'))Promise.all([import('./rival-cars.js'),import('./z4-paints.js')]).then(async([{rivalCars},{GRID}])=>{
  const fleet=rivalCars({scene,exterior,quality,T}),n=Math.min(fleet.max,Number(params.get('rivalcars'))||0);
  await fleet.ready;
  for(let i=0;i<n;i++){
   const s=course.start+12+8*(i>>1),u=drive.laneAt(s)-(i&1?3.5:0),f=drive.at(s),c=drive.axleChord(s);
   Object.assign(fleet.cars[i],{visible:true,x:f.x-Math.sin(f.yaw)*u,y:f.y+Math.cos(f.yaw)*u,z:c.z,yaw:f.yaw,pitch:c.pitch,roll:0,
    steer:i?0:.3,spin:0,brake:i%2===1,paint:GRID[i%GRID.length].id});
  }
  debugFleet=fleet;
  if(window.__debug)window.__fleet=fleet;
 });
 const bar=warmBar();
 stats.extra=()=>`${quality.tier} (${quality.reason}) ${renderer.domElement.width}×${renderer.domElement.height}\n${quality.gpu}\nload ${profile.text()}\n${warm.text()}`;
 // 100% only with the first drawn frame (animate).
 if(norender)show(1,'Ready');else if(viewReady)show(.97,'Drawing the first frame');
 requestAnimationFrame(animate);
}
play().catch(err=>{$('main').textContent=err.message;console.error(err);});
