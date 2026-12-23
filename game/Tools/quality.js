import {framePace} from './pace.js';
import {capStartTier} from './device-class.js';
import * as T from 'three';
import {PROP_BANDS} from './props.js';
import {bareSky} from './bare-sky.js';
import {recoverChange,guardChanges,failedTiers,show} from './change-guard.js';

// Per-pass renderer accounting and the #stats overlay.
// Passes are told apart by their render target: none is the main view,
// a cube target is the environment probe, anything else is a mirror.
// Shadow-map draws happen inside the main render call; they are counted
// separately by wrapping the shadow renderer, per light: `shadow` is the
// near sun cascade, `far` the far cascade (Tools/daylight.js).
const PASSES=['main','shadow','far','mirror','probe'];
export function monitorFrames(renderer,scene,overlay=false){
 const info=renderer.info.render;
 const blank=()=>Object.fromEntries(PASSES.map(k=>[k,{passes:0,calls:0,triangles:0}]));
 let current=blank(),last=blank();
 const frames=new Float32Array(300),sorted=new Float32Array(300);
 let count=0,head=0,lastTime=0,shown=0;
 // Since the last mark(): every frame, not just the last 300.
 const run={frames:0,total:0,worst:0,at:0,over50:0};
 const seen=new Set(),cameras={},views=new Map();
 const before=scene.onBeforeRender,after=scene.onAfterRender;
 let pass='main';
 let paused=false;
 scene.onBeforeRender=function(r,s,camera,target){
  pass=paused?'warm':!target?'main':target.isWebGLCubeRenderTarget?'probe':'mirror';
  if(pass==='mirror')seen.add(target);
  cameras[pass]=camera;
  if(target)views.set(target,camera);
  before.call(this,r,s,camera,target);
 };
 scene.onAfterRender=function(r,s,camera){
  const p=current[pass];
  if(p){p.passes++;p.calls+=info.calls;p.triangles+=info.triangles;}
  after.call(this,r,s,camera);
 };
 // The shadow renderer draws every due light in one call. cullWorld()
 // splits it into one call per light (shadowLight below names it).
 const shadowRender=renderer.shadowMap.render;
 let shadowName='shadow';
 renderer.shadowMap.render=function(lights,s,camera){
  const calls=info.calls,triangles=info.triangles;
  const enabled=this.enabled&&lights.length&&(this.autoUpdate||this.needsUpdate)&&lights.some(l=>l.shadow&&(l.shadow.autoUpdate||l.shadow.needsUpdate));
  timer.shadow=shadowName;
  try{shadowRender.call(this,lights,s,camera);}finally{timer.shadow='';}
  if(!enabled||paused)return;
  const p=current[shadowName];
  p.passes++;p.calls+=info.calls-calls;p.triangles+=info.triangles-triangles;
 };
 const timer=passTimer(renderer,{get paused(){return paused;},mirrors:seen});
 let statsText=null,overlayVisible=false;
 if(overlay){
  const box=document.createElement('pre');
  box.id='stats';
  box.style.cssText='position:fixed;left:8px;top:10px;z-index:7;margin:0;padding:6px 8px;background:#000a;color:#dfe;font:11px/1.35 ui-monospace,monospace;pointer-events:none;white-space:pre';
  statsText=box.appendChild(document.createTextNode(''));
  document.body.append(box);
  // Hidden diagnostics still collect counters. Observe display changes
  // without reading geometry or replacing children under body:has().
  new IntersectionObserver(entries=>{overlayVisible=entries.at(-1).isIntersecting;}).observe(box);
 }
 const stats={
  // Call once at the start of each animation frame with the rAF timestamp.
  frame(t){
   timer.frame(t);
   const swap=last;last=current;current=swap;
   for(const k of PASSES){const p=current[k];p.passes=p.calls=p.triangles=0;}
   if(lastTime&&t>lastTime){
    const d=t-lastTime;
    frames[head]=d;head=(head+1)%frames.length;count=Math.min(count+1,frames.length);
    run.frames++;run.total+=d;if(d>run.worst){run.worst=d;run.at=run.frames;}if(d>50)run.over50++;
   }
   lastTime=t;
   if(overlayVisible&&t-shown>250){shown=t;statsText.data=stats.text();}
  },
  set shadowLight(name){shadowName=name;},
  // Background warm-up draws (quality.js warmer) are not counted as passes.
  set paused(on){paused=on;},
  // Frame time over the last 300 frames: average, 99th percentile, worst.
  times(){
   if(!count)return {average:0,p99:0,worst:0,frames:0};
   sorted.set(frames);
   const view=sorted.subarray(0,count);
   view.sort();
   let sum=0;for(let i=0;i<count;i++)sum+=view[i];
   return {average:sum/count,p99:view[Math.min(count-1,Math.ceil(count*.99)-1)],worst:view[count-1],frames:count};
  },
  get last(){return last;},
  // GPU milliseconds per pass (passTimer below): gpu.start(), gpu.summary().
  gpu:timer,
  // Programs by material and key, to name any created after loading.
  programs(){return (renderer.info.programs??[]).map(p=>(p.name||p.cacheKey.slice(0,200).replace(/,/g,' '))+' #'+p.id+' '+p.cacheKey.length+':'+[...p.cacheKey].reduce((h,c)=>(h*31+c.charCodeAt(0))|0,0));},
  mark(){run.frames=run.total=run.worst=run.at=run.over50=0;},
  get run(){return {...run};},
  get mirrorTargets(){return seen;},
  // For inspection from the console or tests: the last camera of each pass.
  cameras,views,scene,
  // Between frames (tests stepping rAF by hand) pass `latest` to read the
  // frame that just finished rather than the one before it.
  snapshot(latest=false){
   const m=renderer.info.memory;
   return {passes:JSON.parse(JSON.stringify(latest?current:last)),programs:renderer.info.programs?.length??0,
    textures:m.textures,geometries:m.geometries,times:stats.times()};
  },
  text(){
   const s=stats.snapshot(),f=s.times,k=n=>n>=1e6?(n/1e6).toFixed(2)+'M':n>=1e3?(n/1e3).toFixed(0)+'k':String(n);
   const row=n=>{const p=s.passes[n];return n.padEnd(7)+String(p.calls).padStart(5)+k(p.triangles).padStart(8)+(p.passes>1?'  ×'+p.passes:'');};
   return 'pass   draws    tris\n'+PASSES.map(row).join('\n')+
    `\nprograms ${s.programs}  textures ${s.textures}  geometries ${s.geometries}`+
    `\nframe ${f.average.toFixed(1)} ms avg  ${f.p99.toFixed(1)} p99  ${f.worst.toFixed(1)} worst  (${f.frames})`+
    (timer.active?'\n'+timer.text():'')+
    (stats.extra?'\n'+stats.extra():'');
  }
 };
 return stats;
}

// ---------------------------------------------------------------------------
// GPU time per pass, from EXT_disjoint_timer_query_webgl2 (Chrome on
// Windows, Mac and Linux with a real GPU). One TIME_ELAPSED query is open at
// a time; it is switched whenever the work changes kind, so the segments of
// a frame are sequential and add up to the GPU time of its passes:
//  shadow near, shadow far   the two sun cascades (Tools/daylight.js)
//  probe, pmrem              cube faces of the environment probe and the
//                            prefilter Three runs when a capture completes
//  mirror rear, mirror doors the cockpit's three lenses
//  main opaque, main transparent, warm (the
//  background warm-up), offscreen (anything else), and
//  upload canvas, upload other   texImage2D/texSubImage2D from the page
//                            (the cabin screens are canvases), with CPU ms.
// Each segment also counts its draw calls per frame (`draws`).
// Segments open at a clear or draw and close at every render-target change
// and at the end of each render call, so idle GPU time between passes is
// not counted. Start with #passes (continuous, shown in #stats) or
// stats.gpu.start(); summary() gives ms per frame per segment. Outside
// automation the page also samples 180 running frames once a minute and
// sends them to the server log as report('passes').
export function passTimer(renderer,{paused,mirrors}){
 const gl=renderer.getContext();
 const ext=gl.getExtension?.('EXT_disjoint_timer_query_webgl2');
 const software=/swiftshader|llvmpipe|software/i.test(gpuName(renderer));
 const pool=[],pending=[],done=[],LIMIT=1200;
 let active=false,limit=0,frameId=0,open=null,name='',depth=0,camera=null,disjoint=0,installed=false;
 let autoAt=0,cpu={},frameCpu=null,detail=false,whole=false;
 const timer={
  shadow:'',
  get supported(){return !!ext&&!software;},
  get active(){return active;},
  get frames(){return done.length;},
  get disjoint(){return disjoint;},
  // Count `frames` frames (0: until stop) from the next animation frame.
  // detail: one segment per draw, named by object and material, for the
  // main pass and both cascades (a profiling aid: about 300 queries a frame).
  start(frames=0,{detail:perDraw=false,wholeFrame=false}={}){
   if(!timer.supported)return false;
   reset();whole=wholeFrame;
   if(!whole)install();
   disjoint=0;active=true;limit=frames;detail=perDraw;return true;
  },
  stop(){switchTo('');active=false;},
  reset,
  frame(t){
   if(!ext)return;
   poll();
   if(active){
    frameId++;
    frameCpu=cpu[frameId]={};
    if(limit&&done.length>=limit){timer.stop();if(timer.onDone)timer.onDone(timer.summary());}
   }
   autoSample(t);
   // A tiled driver can charge a command buffer to several subqueries.
   // One interval per rAF avoids summing overlapping driver measurements.
   // Close before presentation or idle time, even on early returns.
   if(active&&whole&&frameCpu){
    switchTo('frame');
    const q=open;
    queueMicrotask(()=>{if(open===q)switchTo('');});
   }
  },
  // ms per frame per segment over the frames measured: mean (what a frame
  // rate pays), p50 and p99 of the per-frame totals, how often it ran, and
  // p10 of the frames it ran in: the steadiest figure on a shared card.
  summary(){
   const n=done.length,names=new Set();
   for(const f of done)for(const k in f.ms)names.add(k);
   const stat=values=>{
    const v=Float64Array.from(values).sort(),sum=v.reduce((a,b)=>a+b,0);
    const r=x=>+x.toFixed(3);
    return {mean:r(sum/Math.max(1,v.length)),p10:r(v[Math.floor(v.length*.1)]??0),p50:r(v[v.length>>1]??0),p99:r(v[Math.min(v.length-1,Math.ceil(v.length*.99)-1)]??0)};
   };
   const passes={};
   for(const k of [...names].sort())passes[k]={...stat(done.map(f=>f.ms[k]??0)),p10:stat(done.filter(f=>k in f.ms).map(f=>f.ms[k])).p10,share:+(done.filter(f=>k in f.ms).length/Math.max(1,n)).toFixed(3),
    draws:+(done.reduce((a,f)=>a+(f.cpu[k]??0),0)/Math.max(1,n)).toFixed(1)};
   const uploads=done.map(f=>f.cpu.upload??0);
   return {frames:n,disjoint,total:stat(done.map(f=>Object.values(f.ms).reduce((a,b)=>a+b,0))),passes,
    uploadCpu:stat(uploads),uploads:+(done.reduce((a,f)=>a+(f.cpu.count??0),0)/Math.max(1,n)).toFixed(2)};
  },
  text(){
   const s=timer.summary();
   return 'gpu ms/frame  mean   p99  ('+s.frames+' frames)\n'+Object.entries(s.passes).map(([k,v])=>k.padEnd(16)+v.mean.toFixed(2).padStart(5)+v.p99.toFixed(2).padStart(6)).join('\n')+
    '\ntotal'.padEnd(17)+s.total.mean.toFixed(2).padStart(5)+s.total.p99.toFixed(2).padStart(6);
  }
 };
 function reset(){
  switchTo('');
  for(const p of pending)gl.deleteQuery(p.query);
  pending.length=done.length=0;cpu={};frameCpu=null;
 }
 function switchTo(next){
  if(next===name)return;
  if(open){gl.endQuery(ext.TIME_ELAPSED_EXT);open=null;}
  name=next;
  if(!next)return;
  const query=pool.pop()??gl.createQuery();
  gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
  open=query;
  pending.push({query,frame:frameId,name:next});
 }
 function poll(){
  let ready=0;
  while(ready<pending.length&&pending[ready].query!==open&&
        gl.getQueryParameter(pending[ready].query,gl.QUERY_RESULT_AVAILABLE))ready++;
  if(!ready)return;
  // A disjoint event (clock change, context switch) voids every result in flight.
  if(gl.getParameter(ext.GPU_DISJOINT_EXT)){
   disjoint++;
   for(const p of pending.splice(0,ready))pool.push(p.query);
   return;
  }
  const finished=pending.splice(0,ready);
  for(const p of finished){
   const ns=gl.getQueryParameter(p.query,gl.QUERY_RESULT);
   pool.push(p.query);
   if(!p.frame)continue;
   let f=done.at(-1);
   if(f?.id!==p.frame){
    if(done.length>=LIMIT)done.shift();
    f={id:p.frame,ms:{},cpu:cpu[p.frame]??{}};
    delete cpu[p.frame];
    done.push(f);
   }
   f.ms[p.name]=(f.ms[p.name]??0)+ns/1e6;
  }
 }
 function classify(material){
  if(paused.paused)return 'warm';
  if(timer.shadow)return timer.shadow==='far'?'shadow far':'shadow near';
  const target=renderer.getRenderTarget();
  if(target?.isWebGLCubeRenderTarget)return 'probe';
  if(target?.texture?.mapping===T.CubeUVReflectionMapping)return 'pmrem';
  if(target&&mirrors.has(target))return target.width>=target.height*3?'mirror rear':'mirror doors';
  return material?.transparent?'main transparent':'main opaque';
 }
 function install(){
  if(installed)return;
  installed=true;
  const {render,setRenderTarget,clear,renderBufferDirect}=renderer;
  renderer.render=function(scene,cam){
   if(!active||whole)return render.apply(this,arguments);
   const outer=camera;camera=cam;depth++;
   try{return render.apply(this,arguments);}
   finally{depth--;camera=outer;switchTo('');}
  };
  renderer.setRenderTarget=function(){
   if(active&&!whole)switchTo('');
   return setRenderTarget.apply(this,arguments);
  };
  renderer.clear=function(){
   if(active&&!whole&&depth)switchTo(classify(null));
   return clear.apply(this,arguments);
  };
  renderer.renderBufferDirect=function(cam,scene,geometry,material,object){
   if(active&&!whole){
    const kind=classify(material);
    switchTo(detail&&/^(main|shadow|mirror)/.test(kind)?kind+': '+(object?.name||object?.parent?.name||'?')+' / '+(material?.name||material?.type):kind);
    if(frameCpu)frameCpu[kind]=(frameCpu[kind]??0)+1;
   }
   return renderBufferDirect.apply(this,arguments);
  };
  // Uploads from the page (canvases, images) inside or between passes.
  for(const fn of ['texImage2D','texSubImage2D']){
   const upload=gl[fn];
   gl[fn]=function(){
    if(!active||whole)return upload.apply(this,arguments);
    const source=arguments[arguments.length-1];
    const kind=typeof HTMLCanvasElement!=='undefined'&&source instanceof HTMLCanvasElement||
     typeof OffscreenCanvas!=='undefined'&&source instanceof OffscreenCanvas?'upload canvas':'upload other';
    const resume=name;
    switchTo(kind);
    const t0=performance.now();
    try{return upload.apply(this,arguments);}
    finally{
     if(frameCpu){frameCpu.upload=(frameCpu.upload??0)+performance.now()-t0;frameCpu.count=(frameCpu.count??0)+1;}
     switchTo(resume);
    }
   };
  }
 }
 // Once a minute while driving, 180 frames to the server log (not under
 // automation, which starts the timer itself).
 function autoSample(t){
  if(!timer.supported||globalThis.navigator?.webdriver||!globalThis.report||active)return;
  if(document.body.dataset.trial!=='running'||document.hidden){autoAt=0;return;}
  if(!autoAt){autoAt=t+6000;return;}
  if(t<autoAt)return;
  autoAt=t+60000;
  timer.onDone=summary=>{
   timer.onDone=null;
   timer.latest=summary.total;
   const c=renderer.domElement;
   try{globalThis.report('passes',{...summary,method:'frame',quality:document.body.dataset.quality,camera:document.body.dataset.camera,buffer:[c.width,c.height]});}catch{}
  };
  globalThis.report('passStart',{});
  timer.start(180,{wholeFrame:true});
 }
 if(/(^|[#&])passes\b/.test(globalThis.location?.hash??''))timer.start();
 // For Tools/gpu-passes.mjs and the console.
 globalThis.__passTimer=timer;
 return timer;
}

// ---------------------------------------------------------------------------
// Quality tiers.
//  pixelRatio, pixels   cap on devicePixelRatio and on drawing-buffer megapixels
//  shadowSize, shadowRange      near sun cascade: map size, half-width in metres
//  farShadowSize, farShadowHalf, farShadowEvery   far cascade: map size,
//                       half-width, refresh every Nth frame (daylight.js);
//  farShadowPeriod      the same in ms, for screens faster than 60 Hz
//  mirrorScale, mirrorPeriod    mirror resolution factor and refresh in ms
//  sea                  stride through the 252² sea grid (1 = every vertex)
//  probe                environment cube size
//  particles            tyre smoke drawn at once (of a 400 pool)
//  flora.density        share of shrubs and grass kept (a fixed hash of
//                       position, so the same plants in every band and run;
//                       trees are always kept)
//  flora.reach          factor on every vegetation band distance (≤ 1)
//  view, town, dressing, small, ghost   main-pass draw distance in metres
//                       from the camera to an object's bounds, for terrain
//                       and road, town cells, land dressing chunks, road
//                       furniture and small props, and the ghost car
//  land                 the same for the hills (Mainland pieces): whole, or
//                       parts of a headland go missing across the bay
//  townShadowDetail     town cells farther than this from the near
//                       cascade's centre cast it from their massing level
//  floraFarShadow       near-band vegetation casts into the far cascade
//  cabinShadow          the car's cabin (seats, dash, wheel) casts at all
//  mirror, probeCull    the same distances for mirror and probe passes,
//                       plus `flora` (whole vegetation chunks) there
//  probeEvery           metres between rolling refreshes of the sky probe
//                       (Tools/daylight.js; one face a frame)
// Each step down must be worth taking (owner, 14 December: "there is not
// much of a performance difference between the rendering in the modes").
// These are work budgets. Actual frame times depend on the view and device
// (see docs/reviews/perf-gpu-1.md).
//  - render resolution under Auto: High about 1080p of pixels, Medium
//    1.5 MP (0.85 of the linear size), Low 1 MP (0.7);
//  - near cascade 2048 / 1536 / 1024 over 29 / 24 / 18 m; far cascade
//    1536 / 1024 / 512 refreshed every 3rd / 4th / 6th frame; only High
//    lets vegetation cast into the far cascade, only Low drops the cabin;
//  - mirrors: 1.25 / 0.9 / 0.6 of their size, refreshed at 15 / 11 / 6 Hz,
//    with shorter mirror draw distances;
//  - sky probe 256 / 128 / 64, refreshed every 120 / 200 / 400 m;
//  - vegetation: all, 70% or 40% of shrubs and grass, bands at 100%, 80% or
//    60% of their distances; main-pass reach for terrain, town, dressing
//    and small things shorter on each step;
//  - sea grid stride 2 / 2 / 3; tyre smoke 400 / 250 / 100.
// High is the top preset (owner, 16 December: Ultra removed, "high looks
// fantastic"). Low through High share shader keys. Potato changes the
// shadow defines and the sea shader, so it needs a separate warm-up.
const MIRROR={view:450,town:450,dressing:250,small:120,ghost:80,flora:120};
const PROBE={view:2000,town:900,dressing:400,small:150,ghost:0,flora:250};
export const TIERS={
 low:{pixelRatio:1,pixels:1,shadowSize:1024,shadowRange:18,farShadowSize:512,farShadowHalf:70,farShadowEvery:6,farShadowPeriod:100,
  mirrorScale:.6,mirrorPeriod:160,sea:3,probe:64,probeEvery:400,particles:100,flora:{density:.4,reach:.6},
  view:1800,coverReach:1200,town:700,dressing:450,small:300,ghost:150,townShadowDetail:40,floraFarShadow:false,cabinShadow:false,
  mirror:{...MIRROR,view:200,town:150,dressing:80,small:40,ghost:60,flora:40},probeCull:{...PROBE,view:700,town:300,dressing:150,small:60,flora:80}},
 medium:{pixelRatio:1.5,pixels:1.5,shadowSize:1536,shadowRange:24,farShadowSize:1024,farShadowHalf:90,farShadowEvery:4,farShadowPeriod:67,
  mirrorScale:.9,mirrorPeriod:145,sea:2,probe:128,probeEvery:200,particles:250,flora:{density:.7,reach:.8},
  view:3000,land:Infinity,town:1200,dressing:900,small:650,ghost:300,townShadowDetail:120,floraFarShadow:false,cabinShadow:true,
  mirror:{...MIRROR,view:350,town:300,dressing:150,small:80,flora:80},probeCull:{...PROBE,view:1300,town:600,dressing:300,small:100,flora:160}},
 high:{pixelRatio:2,pixels:Infinity,shadowSize:2048,shadowRange:29,farShadowSize:1536,farShadowHalf:105,farShadowEvery:3,farShadowPeriod:50,
  mirrorScale:1.25,mirrorPeriod:132,sea:2,probe:256,probeEvery:120,particles:400,flora:{density:1,reach:1},
  view:Infinity,town:Infinity,dressing:Infinity,small:1400,ghost:400,townShadowDetail:Infinity,floraFarShadow:true,cabinShadow:true,
  mirror:MIRROR,probeCull:PROBE}
};
// Opt-in for laptops struggling on Low. Keep the road and barriers visible
// well beyond stopping distance, trim decorative and secondary passes first.
TIERS.potato={...TIERS.low,pixels:.52,dynamicShadows:false,shadowSize:512,shadowRange:14,
 farShadowSize:256,farShadowHalf:48,farShadowEvery:12,farShadowPeriod:200,mirrorScale:.4,mirrorPeriod:240,
 sea:6,simpleSea:true,probe:32,probeEvery:0,particles:18,flora:{density:.04,reach:.24,limit:90},farCover:false,
 view:650,town:220,dressing:135,small:110,townShadowDetail:20,street:165,rockDetail:100,coarseTown:true,
 mirror:{...TIERS.low.mirror,view:140,town:90,dressing:50,small:25,flora:20},
 probeCull:{...TIERS.low.probeCull,view:400,town:180,dressing:90,small:35,flora:40}};
const NAMES=['potato','low','medium','high'];
// Ultra was removed: a saved choice or a #quality=ultra link means High.
export const tierName=name=>name==='ultra'?'high':name;
// The start-up guess and the warm-up only ever pick from these.
const AUTO=['low','medium','high'];
const STORE='vouliagmeni.quality';
// Tools/settings.js keeps the Graphics row here; it wins over our own key.
const SETTINGS='vouliagmeni.settings.v1';

export function gpuName(renderer){
 const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
 return String(ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER));
}

function isPhone(nav){
 return nav?.userAgentData?.mobile||/iPhone|iPod|Android.*Mobile/i.test(nav?.userAgent??'');
}

// A first guess from the GPU string and display, refined by a warm-up.
export function gpuFamily(gpu){
 if(/swiftshader|llvmpipe|software/i.test(gpu))return 'software';
 const m=gpu.match(/Apple M([1-9])|RTX ([2-5])0|GTX (10|16)|RX ([5-9])\d{3}|Adreno\D*([5-9])\d{2}/i);
 if(m)return m[1]?'Apple M'+m[1]:m[2]?'RTX '+m[2]+'0':m[3]?'GTX '+m[3]:m[4]?'RX '+m[4]+'000':'Adreno '+m[5]+'00';
 return ['Apple','Intel','Mali','GeForce','Radeon','PowerVR','Adreno','NVIDIA'].find(n=>gpu.toLowerCase().includes(n.toLowerCase()))??'unknown';
}
// Mobile lane: phones and tablets start no higher than their cap (Tools/device-class.js).
export function guessTier(gpu,software,dpr=globalThis.devicePixelRatio??1){
 return capStartTier(guessFromGpu(gpu,software,dpr));
}
function guessFromGpu(gpu,software,dpr){
 if(software)return ['low','software renderer'];
 // iPhones can report the same Apple GPU string as a Mac.
 const nav=globalThis.navigator;
 if(isPhone(nav))return ['low','mobile device'];
 if((nav?.deviceMemory>0&&nav.deviceMemory<=2)||(nav?.hardwareConcurrency>0&&nav.hardwareConcurrency<=2))return ['low','limited device resources'];
 if(/GTX (?:[4-9]\d{2}|10[35]0)|GeForce (?:MX|GT )|Radeon (?:Vega|Graphics)|Intel.*Arc.*Graphics/i.test(gpu))return ['medium','entry-level graphics'];
 if(/Apple M\d+ (Pro|Max|Ultra)|Apple M[2-9]|Apple GPU|NVIDIA|GeForce|Radeon RX|Radeon Pro|Arc\b/i.test(gpu))return ['high','discrete or Apple silicon GPU'];
 // A base M1 measured 15 fps on Medium in the live telemetry (16 December);
 // Low, then the low-FPS offer of Potato, keeps it playable from the start.
 if(/Apple M1/i.test(gpu))return ['low','Apple M1'];
 if(/Intel.*(UHD|HD Graphics|Iris)|Mali|Adreno|PowerVR|Mesa|SwiftShader|llvmpipe/i.test(gpu))return ['low','integrated GPU'];
 if(dpr>2.5)return ['low','dense mobile display'];
 return ['medium','unknown GPU'];
}

// Render resolutions (Settings › Resolution) and Auto's pixel cap in
// megapixels: 1920×1080 is 2.07.
export const RESOLUTIONS=['auto','360','480','540','720','900','1080','1440','native'];
export const AUTO_PIXELS=2.1;
// Any Resolution, Native included: at most about 1440p of a 16:9 screen's
// worth of pixels (a 4x multisampled canvas is ~44 bytes a pixel, ~185 MB
// here; a 16-inch Retina panel at native would be 7.7 MP, ~340 MB), and
// never past what the GPU can bind as one buffer.
export const MAX_PIXELS=4.2;
function storedResolution(){
 try{const r=JSON.parse(localStorage.getItem(SETTINGS)??'null')?.resolution;return RESOLUTIONS.includes(String(r))?String(r):'auto';}catch{return 'auto';}
}
function storedChoice(){
 let saved=null;
 try{
  const settings=JSON.parse(localStorage.getItem(SETTINGS)??'null');
  if(settings&&'quality' in settings)return NAMES.includes(tierName(settings.quality))?[tierName(settings.quality),'Settings']:[null,'Settings: auto'];
  saved=tierName(localStorage.getItem(STORE));
 }catch{}
 return NAMES.includes(saved)?[saved,'saved setting']:[null,''];
}

// WebGL multisampling is fixed when the context is created.
export function startupAntialias(){
 // A change the last visit died in is undone before multisampling is fixed.
 recoverChange();
 const hash=tierName(new URLSearchParams(location.hash.slice(1)).get('quality'));
 return (NAMES.includes(hash)?hash:storedChoice()[0])!=='potato';
}

// window.quality, as Tools/settings.js reads and sets it:
//  quality.tier            'potato' | 'low' | 'medium' | 'high'
//  quality.set(name)       a tier, saved; 'auto' (or 'recommended') returns to the start-up guess
//  quality.reset()         the same as set('auto')
//  quality.auto            true while the tier is the automatic choice
//  quality.tiers, settings, gpu, reason, onChange(f)
export function qualityControl(renderer,software){
 const gpu=gpuName(renderer);
 const hash=tierName(new URLSearchParams(location.hash.slice(1)).get('quality'));
 // A change the page died in is undone before anything is read (Tools/change-guard.js).
 const recovered=recoverChange();
 let [guess,why]=guessTier(gpu,software);
 // Auto never starts on a tier that failed on this browser.
 const failed=failedTiers();
 while(failed.includes(guess)&&AUTO.indexOf(guess)>0){guess=AUTO[AUTO.indexOf(guess)-1];why='a higher tier failed here before';}
 const [saved,source]=storedChoice();
 const preview=location.pathname==='/play/embed',phone=isPhone(globalThis.navigator);
 let tier=NAMES.includes(hash)?hash:saved??guess;
 let reason=NAMES.includes(hash)?'#quality':saved?source:why;
 // Only an automatic choice is revised by the warm-up.
 let auto=!NAMES.includes(hash)&&!saved;
 let world=null,resolution=storedResolution(),pendingDrop=null;
 if(RESOLUTIONS.includes(new URLSearchParams(location.hash.slice(1)).get('resolution')))resolution=new URLSearchParams(location.hash.slice(1)).get('resolution');
 const listeners=[];
 // The largest renderbuffer and viewport the GPU takes (Infinity when unknown).
 const maxBuffer=(()=>{try{const gl=renderer.getContext(),v=gl.getParameter(gl.MAX_VIEWPORT_DIMS),n=Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),v?.[0]??Infinity,v?.[1]??Infinity);return n>0?n:Infinity;}catch{return Infinity;}})();
 // Warm-up: skip the first frames, then time one second. A median above
 // 22 ms drops one tier, once. Nothing new is compiled by the change.
 const warm=new Float32Array(240);
 let warmCount=auto&&!software?0:warm.length,warmSkip=30,warmStart=0,lastT=0;
 const control={
  get tier(){return tier;},
  get tiers(){return NAMES.slice();},
  get settings(){return TIERS[tier];},
  get gpu(){return gpu;},
  family:gpuFamily(gpu),
  get reason(){return reason;},
  get auto(){return auto;},
  set(name,{save=true}={}){
   // Settings calls the automatic choice Recommended.
   if(name==='auto'||name==='recommended')return control.reset();
   name=tierName(name);
   if(!NAMES.includes(name))throw new Error('quality must be auto, '+NAMES.join(', '));
   if(save)try{localStorage.setItem(STORE,name);}catch{}
   auto=false;warmCount=warm.length;reason=save?'saved setting':'set';
   return control.apply(name,true);
  },
  // Forget a saved choice and return to the start-up guess.
  reset(){
   try{localStorage.removeItem(STORE);}catch{}
   if(auto)return;
   auto=true;reason=why;settled=false;dropped=0;
   return control.apply(guess,true);
  },
  onChange(f){listeners.push(f);},
  // chosen: the player's change (set, reset), not Auto's own drop.
  apply(name,chosen=false,automatic=false){
   if(chosen)pendingDrop=null;
   // Auto can decide to drop while driving. Defer actual GPU work until
   // the next pause or menu, without unexpectedly stopping a run.
   if(automatic&&control.transition&&['running','countdown'].includes(document.body.dataset.trial)){
    pendingDrop=name;return;
   }
   if(name===tier&&document.body.dataset.quality===name)return;
   const from=tier;
   tier=name;
   document.body.dataset.quality=name;
   control.guard?.tierChanged(name,chosen);
   const configure=frame=>Promise.all(listeners.map(f=>f(TIERS[name],name,chosen,frame)));
   if((chosen||automatic)&&control.transition&&document.body.dataset.ready)
    return control.transition(from,name,configure,chosen);
   return configure();
  },
  // Resolution (Settings › Resolution; owner, 13 December): the render
  // buffer's height, the CSS size unchanged. 'auto' (the default) keeps the
  // tier's caps and never more than AUTO_PIXELS (about 1080p of pixels) on
  // any tier; '720' to '1440' set the buffer height (never above the
  // display's own pixels); 'native' is the display's full resolution, opt-in.
  get resolution(){return resolution;},
  get auto720(){return tier!=='potato'&&(preview||location.pathname==='/play'&&(phone||tier==='low'));},
  get resolutions(){return RESOLUTIONS.slice();},
  setResolution(value,{save=false}={}){
   value=String(value);
   if(!RESOLUTIONS.includes(value))throw new Error('resolution must be '+RESOLUTIONS.join(', '));
   if(save)try{const k=JSON.parse(localStorage.getItem(SETTINGS)??'{}')??{};k.resolution=value;localStorage.setItem(SETTINGS,JSON.stringify(k));}catch{}
   if(value===resolution)return;
   resolution=value;
   // play.js resizes the canvas on window resize; applied live.
   dispatchEvent(new Event('resize'));
  },
  pixelRatio(width,height){
   const budget=Math.min(Math.sqrt(MAX_PIXELS*1e6/(width*height)),maxBuffer/width,maxBuffer/height);
   if(software&&resolution==='auto')return Math.min(devicePixelRatio,800/width,500/height);
   if(resolution==='native')return Math.min(devicePixelRatio,budget);
   if(resolution!=='auto')return Math.min(devicePixelRatio,Number(resolution)/height,budget);
   const s=TIERS[tier];
   // Bound the long edge too, including portrait and ultrawide previews.
   const cap=tier==='potato'?Math.min(960/Math.max(width,height),540/Math.min(width,height)):control.auto720?Math.min(1280/Math.max(width,height),720/Math.min(width,height)):Infinity;
   return Math.min(cap,devicePixelRatio,s.pixelRatio,Math.sqrt(Math.min(s.pixels,AUTO_PIXELS)*1e6/(width*height)))*governor.scale;
  },
  // Even rhythm on fast screens, then Auto's render size (Tools/pace.js).
  // On unless #governor=off or a script drives the page.
  get governor(){return governor;},
  // The graphics card's last measured frames, {p50} in ms (play.js, passTimer).
  gpuTime:()=>null,
  // Once per animation frame, outside any render pass.
  frame(t){
   if(pendingDrop&&!['running','countdown'].includes(document.body.dataset.trial)){
    const next=pendingDrop;pendingDrop=null;
    control.apply(next,false,true);
    return;
   }
   if(world)world.frame();
   const doc=globalThis.document;
   governor.frame(t,doc?.body?.dataset.trial==='running'&&!doc.hidden);
   if(auto&&lastT&&warmCount<warm.length){
    if(warmSkip>0)warmSkip--;
    else{
     if(!warmStart)warmStart=t;
     warm[warmCount++]=t-lastT;
     if(t-warmStart>=1000){
      const view=warm.subarray(0,warmCount).sort(),median=view[warmCount>>1];
      warmCount=warm.length;
      const i=AUTO.indexOf(tier);
      if(median>22&&i>0){
       reason=`warm-up median ${median.toFixed(1)} ms on ${tier}`;
       control.apply(AUTO[i-1],false,true);
      }
     }
    }
   }
   sustained(t);
   lastT=t;
  },
  attach(w){world=w;},
  get world(){return world;}
 };
 // While driving on an automatic tier, once a smaller render size has been
 // tried (Tools/pace.js): two windows of 240 frames (about 5 s each at
 // 50 fps) with a median frame over 20 ms (under 50 fps), or more than one
 // frame in ten over 26 ms, drop one tier. Never up, so it cannot oscillate; if a drop has not shortened
 // the median frame by 10% within the next window, the frame is not bound
 // by what the tiers change and it stops dropping for this page.
 const held=new Float32Array(240);
 let heldCount=0,slowWindows=0,settled=false,dropped=0,droppedAt=0;
 function sustained(t){
  const doc=globalThis.document;
  const dt=lastT?t-lastT:0;
  if(!auto||pendingDrop||settled||software||!governor.spent&&!dropped||doc?.body?.dataset.trial!=='running'||doc.hidden||!(dt>0&&dt<250)){heldCount=0;return;}
  held[heldCount++]=dt;
  if(heldCount<held.length)return;
  heldCount=0;
  const sorted=held.slice().sort(),median=sorted[held.length>>1],uneven=sorted[Math.floor(held.length*.9)]>26;
  if(dropped){
   if(t-droppedAt<1000)return;
   if(!(median<dropped*.9))settled=true;
   dropped=0;return;
  }
  if(median<=20&&!uneven){slowWindows=0;return;}
  if(++slowWindows<2)return;
  slowWindows=0;
  const i=AUTO.indexOf(tier);
  if(i<=0){settled=true;return;}
  reason=`median ${median.toFixed(1)} ms${uneven?', uneven,':''} while driving on ${tier}`;
  dropped=median;droppedAt=t;
  control.apply(AUTO[i-1],false,true);
  try{globalThis.report?.('quality',{tier:AUTO[i-1],from:AUTO[i],median:+median.toFixed(1),why:'sustained'});}catch{}
 }
 const asked=new URLSearchParams(globalThis.location?.hash?.slice(1)??'').get('governor');
 const governor=framePace({allowed:()=>resolution==='auto'&&!software&&!control.auto720,gpu:()=>control.gpuTime(),
  off:software||asked==='off'||asked===null&&!!globalThis.navigator?.webdriver,
  // play.js applies the size on its next frame, through its resize path.
  resized:()=>globalThis.dispatchEvent?.(new Event('resize')),
  report:r=>{try{globalThis.report?.('governor',{...r,tier});}catch{}}});
 control.onChange((s,name,chosen)=>governor.reset(!!chosen));
 document.body.dataset.quality=tier;
 window.quality=control;
 if(renderer.domElement)control.guard=guardChanges({control,renderer});
 show(recovered);
 return control;
}

// ---------------------------------------------------------------------------
// Per-pass culling. Hooks scene.onBeforeRender, so the main view, the rear
// view, both door mirrors and the six probe faces each cull against their
// own camera, and wraps the shadow renderer so each sun cascade draws only
// what can cast into it.
//
// Objects are sorted into kinds by name: terrain and road (`view`), the
// town's THREE.LOD cells (`town`), land dressing chunks (`dressing`),
// vegetation (each FloraLOD, `flora`), the ghost (`ghost`) and everything
// else on the road group, furniture and props (`small`). The sea and the
// hazy islands are never culled. Offscreen passes draw town cells at their
// massing level, the coarse sea grid and no car cabin.
const GROUND=/^(Mainland|Shore_|Course asphalt|Course kerbs|Course markings|Course mouths|Parking|Poseidonos|Rolled|Worn|Compacted|Thermoplastic|Median|Galvanised_steel|Apron)/;
const NEVER=/^(Hazy|Aegean)/;
export function cullWorld({scene,road,stats,control,probe,refreshProbe,ghost=null,movers=[],renderer}){
 // The fitted course stays in world space, just like the culling boxes
 // below. LODs change visibility, breakables and plants change instance
 // data, and the sea moves in its shader. Bake both matrices once so a
 // forced scene update on every render pass skips their arithmetic.
 // Movers (including debris) live outside road. Late additions retain
 // Three's normal updates, even under a baked parent.
 road.updateMatrixWorld(true);
 // Three r170 still descends through every frozen mesh on each forced
 // scene update. Only revisit branches with late additions (e.g. relief).
 // childadded doesn't bubble, so listen on the baked parents too. Once
 // promoted, the entire branch gets normal recursion, including removals
 // and further additions below the new child.
 const liveBranches=new Set();
 function addedToRoad({child}){
  let branch=child;
  while(branch.parent&&branch.parent!==road)branch=branch.parent;
  if(branch.parent===road)liveBranches.add(branch);
 }
 road.addEventListener('childremoved',({child})=>liveBranches.delete(child));
 road.updateMatrixWorld=function(){
  this.updateWorldMatrix(false,false);
  this.matrixWorldNeedsUpdate=false;
  for(const branch of liveBranches)branch.updateMatrixWorld(true);
 };
 const items=[],towns=[],floras=[],smoke=[],props=[],nets=[],box=new T.Box3();
 const push=(o,kind)=>{
  if(o.isInstancedMesh){if(!o.boundingBox)o.computeBoundingBox();box.copy(o.boundingBox).applyMatrix4(o.matrixWorld);}
  else if(o.isLOD||!o.geometry){box.setFromObject(o.isLOD?o.levels[0].object:o);}
  else if(o.isBatchedMesh){if(!o.boundingBox)o.computeBoundingBox();box.copy(o.boundingBox).applyMatrix4(o.matrixWorld);}
  else{if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);}
  const it={object:o,kind,x0:box.min.x,y0:box.min.y,z0:box.min.z,x1:box.max.x,y1:box.max.y,z1:box.max.z,shown:true};
  items.push(it);
  return it;
 };
 road.traverse(o=>{
  o.addEventListener('childadded',addedToRoad);
  if(o===road)return;
  o.matrixAutoUpdate=false;
  o.matrixWorldAutoUpdate=false;
  if(o.isLOD&&o.chunks&&o.chunks[0]?.band){floras.push({lod:o,base:o.chunks.map(c=>c.band.slice())});return;}
  // Town cells are real THREE.LODs.
  if(o.isLOD&&o.levels?.length){towns.push(push(o,'town'));return;}
  // Props (Tools/props.js PropsLOD: near and far batches switched by route
  // chunk) and the rock-fall netting (NetLOD) switch themselves; the tier and
  // each pass add limits below.
  if(o.isLOD&&o.near?.isBatchedMesh&&o.far?.isBatchedMesh){props.push(o);return;}
  if(o.isLOD&&o.mesh&&o.box){nets.push(o);return;}
  if(o.isLOD)return;
  if(o.parent?.isLOD)return;
  if(!(o.isMesh||o.isLine)||o.userData.cull===false||o.frustumCulled===false)return;
  const name=o.material?.name??'';
  if(NEVER.test(name))return;
  push(o,o.name==='Mainland'?'land':/^Dressing/.test(o.name)?'dressing':GROUND.test(o.name)||GROUND.test(name)?'view':'small');
 });
 if(ghost)push(ghost,'ghost').moving=true;
 // The hills' far maquis cover (Tools/course-relief.js) spans the route in
 // one batch with its own reach; offscreen passes draw it only where their
 // ground reaches a kilometre (the probe on medium and high).
 const cover=[];road.traverse(o=>{if(o.isBatchedMesh&&o.name==='Relief far cover')cover.push(o);});
 // Street lamp heads and halos (Tools/night-light.js): one instanced draw
 // each for the route; the probe never shows them.
 const glow=[];scene.traverse(o=>{if(o.name==='Street lamp glow')glow.push(o);});
 scene.traverse(o=>{if(o.isMesh&&o.material?.uniforms?.sprite&&o.geometry.isInstancedBufferGeometry)smoke.push(o);});
 // Sea: precomputed index buffers through the shared camera-centred grid.
 let sea=null;
 road.traverse(o=>{if(o.isMesh&&o.material?.name==='Aegean')sea=o;});
 const grids=new Map();
 function seaIndex(stride){
  const g=sea?.geometry,n=g?.parameters?.widthSegments;
  if(!n||n!==g.parameters.heightSegments||n%stride)return null;
  if(grids.has(stride))return grids.get(stride);
  const row=n+1,quads=(n/stride)**2,index=new Uint32Array(quads*6);
  let k=0;
  for(let y=0;y<n;y+=stride)for(let x=0;x<n;x+=stride){
   const a=y*row+x,b=(y+stride)*row+x,c=(y+stride)*row+x+stride,d=y*row+x+stride;
   index[k++]=a;index[k++]=b;index[k++]=d;index[k++]=b;index[k++]=c;index[k++]=d;
  }
  const attribute=new T.BufferAttribute(index,1);
  grids.set(stride,attribute);
  return attribute;
 }
 if(sea)grids.set(1,sea.geometry.index);
 // Vegetation: band distances live in each flora material's uniforms.
 // Catch them as the programs are built and scale them for the tier.
 // Shader variants can share vectors. Keep one unscaled copy per vector.
 const bands=new Map();
 const flora=new Set();
 for(const {lod} of floras)for(const c of lod.chunks)flora.add(c.mesh.material);
 for(const m of flora){
  const build=m.onBeforeCompile;
  m.onBeforeCompile=function(s,r){
   build.call(this,s,r);
   for(const v of s.uniforms.floraBand?.value??[]){
    if(bands.has(v)||v.x>=1e5)continue; // Already scaled or a "never" band.
    const base=v.clone();
    bands.set(v,base);
    scaleBand(v,base,settings.flora.reach);
   }
  };
 }
 function scaleBand(v,o,k){
  v.set(o.x*k,o.y*k,o.z>=1e5?o.z:o.z*k,o.w>=1e5?o.w:o.w*k);
 }
 function scaleBands(){
  const k=settings.flora.reach;
  for(const [v,base] of bands)scaleBand(v,base,k);
  for(const {lod,base} of floras)lod.chunks.forEach((c,i)=>{c.band[0]=base[i][0]<0?base[i][0]:base[i][0]*k;c.band[1]=base[i][1]*k;});
 }
 // Density: hide a fixed share of shrubs and grass (never trees, which
 // carry the long dusk shadows) by a hash of their position, so a plant is
 // either in all of its bands or in none. The class is the one the flora
 // shader reads from each geometry's `sway` attribute (Tools/course-flora.js).
 const matrix=new T.Matrix4();
 let density=1;
 function plantClass(mesh,id){
  const range=mesh.getGeometryRangeAt(mesh.getGeometryIdAt(id)),sway=mesh.geometry.attributes.sway;
  if(!sway)return 0;
  let top=0;
  for(let v=range.vertexStart;v<range.vertexStart+range.vertexCount;v++)top=Math.max(top,Math.floor(sway.getX(v)*.5+.001));
  return top;
 }
 // Chunks share the same template geometry. Classify each species once,
 // then remember the density sample per instance on the first downgrade.
 // Leave trees and plants hidden by settleFlora out of every tier change.
 const classes=new WeakMap(),samples=new WeakMap();
 function densitySamples(mesh){
  let kinds=classes.get(mesh.geometry);
  if(!kinds)classes.set(mesh.geometry,kinds=[]);
  const values=new Float64Array(mesh.instanceCount).fill(-1);
  for(let i=0;i<values.length;i++){
   if(!mesh.getVisibleAt(i))continue;
   const g=mesh.getGeometryIdAt(i);
   if((kinds[g]??=plantClass(mesh,i))===0)continue;
   mesh.getMatrixAt(i,matrix);
   const e=matrix.elements,h=Math.sin(e[12]*12.9898+e[14]*78.233)*43758.5453;
   values[i]=h-Math.floor(h);
  }
  samples.set(mesh,values);
  return values;
 }
 async function thin(keep,frame){
  let start=performance.now();
  if(keep===density)return;
  // Mark incomplete while yielding. Rollback must restore partially
  // updated chunks too if a context is lost between slices.
  const previous=density;
  density=null;
  for(const {lod} of floras)for(const {mesh} of lod.chunks){
   if(frame&&performance.now()-start>4){await frame();start=performance.now();}
   const values=samples.get(mesh)??densitySamples(mesh);
   for(let i=0;i<values.length;i++){
    const v=values[i];
    if(v>=0&&(previous===null?mesh.getVisibleAt(i):v<previous)!==(v<keep))mesh.setVisibleAt(i,v<keep);
   }
  }
  density=keep;
 }
 // Mirror render targets are discovered as they are first used.
 const base=new WeakMap();
 let settings=control.settings,pending=true,sizedCount=0,mainSea=null;
 const limits={main:null,mirror:null,probe:null};
 function configure(s,frame){
  settings=s;
  limits.main={view:s.view,land:s.land??s.view,town:s.town,dressing:s.dressing,small:s.small,ghost:s.ghost,flora:s.flora.limit??Infinity};
  limits.mirror={...s.mirror,land:s.mirror.view};limits.probe={...s.probeCull,land:s.probeCull.view};
  if(sea?.material.isShaderMaterial&&!!sea.material.defines.SIMPLE_SEA!==!!s.simpleSea){
   if(s.simpleSea)sea.material.defines.SIMPLE_SEA=1;
   else delete sea.material.defines.SIMPLE_SEA;
   sea.material.needsUpdate=true;
  }
  mainSea=seaIndex(s.sea)??sea?.geometry.index;
  if(mainSea&&sea.geometry.index!==mainSea)sea.geometry.setIndex(mainSea);
  if(probe&&probe.width!==s.probe){probe.setSize(s.probe,s.probe);refreshProbe();}
  const cycle=scene.userData.lightCycle;
  if(cycle?.probe)cycle.probe.every=s.probeEvery;
  scaleBands();
  const plants=thin(s.flora.density,frame);
  // Props switch to their far band out to the tier's reach for small things.
  if(props.length){PROP_BANDS.far=Math.min(900,s.small);for(const l of props)l.last.set(Infinity,0,0);}
  for(const m of smoke)m.userData.particles=s.particles;
  pending=true;
  return plants;
 }
 configure(settings);
 control.onChange((s,name,chosen,frame)=>configure(s,frame));
 // Smoke: draw at most the tier's share of the live particles.
 for(const m of smoke){
  const before=m.onBeforeRender;
  m.onBeforeRender=function(...a){
   const g=this.geometry,cap=this.userData.particles??Infinity;
   if(g.instanceCount>cap)g.instanceCount=cap;
   return before.apply(this,a);
  };
 }
 // Objects marked userData.mirror=false (the car's cabin, which the door
 // mirrors' frusta include but the glass never shows) skip offscreen passes.
 const cabin=[];
 scene.traverse(o=>{if(o.userData.mirror===false)cabin.push(o);});
 const coarseSea=seaIndex(3)??seaIndex(2);
 const glowWas=[];
 const ghostBox=new T.Box3();
 const before=scene.onBeforeRender;
 let suspended=false;
 scene.onBeforeRender=function(r,s,camera,target){
  if(!suspended)select(camera,target);
  before.call(this,r,s,camera,target);
 };
 function select(camera,target){
  const offscreen=!!target;
  const limit=!target?limits.main:target.isWebGLCubeRenderTarget?limits.probe:limits.mirror;
  for(let i=0;i<cabin.length;i++)cabin[i].visible=!offscreen;
  // Small offscreen views get the coarse sea grid.
  if(sea&&coarseSea){
   const index=offscreen?coarseSea:mainSea;
   if(sea.geometry.index!==index)sea.geometry.setIndex(index);
  }
  const e=camera.matrixWorld.elements,cx=e[12],cy=e[13],cz=e[14];
  for(let i=0;i<items.length;i++){
   const it=items[i];
   if(it.moving){
    // The ghost moves: measure to its current bounds.
    if(!it.object.visible&&!it.shown)continue;
    ghostBox.setFromObject(it.object);
    it.x0=ghostBox.min.x;it.y0=ghostBox.min.y;it.z0=ghostBox.min.z;it.x1=ghostBox.max.x;it.y1=ghostBox.max.y;it.z1=ghostBox.max.z;
    if(!it.shown){it.shown=true;it.object.visible=true;}
    if(!isFinite(it.x0))continue;
   }
   const dx=cx<it.x0?it.x0-cx:cx>it.x1?cx-it.x1:0;
   const dy=cy<it.y0?it.y0-cy:cy>it.y1?cy-it.y1:0;
   const dz=cz<it.z0?it.z0-cz:cz>it.z1?cz-it.z1:0;
   const d=Math.sqrt(dx*dx+dy*dy+dz*dz);
   const shown=d<limit[it.kind];
   if(it.moving){if(!shown){it.object.visible=false;it.shown=false;}continue;}
   it.object.visible=shown;
  }
  // merge-perf: on main the far cover is built after the load (Tools/course-relief.js
  // defer), so it is picked up here once it exists rather than at attach time.
  if(!cover.length&&road.userData.relief?.meshes?.[1])cover.push(road.userData.relief.meshes[1]);
  for(let i=0;i<cover.length;i++)cover[i].visible=settings.farCover!==false&&(!offscreen||limit.view>=1000);
  const probePass=!!target?.isWebGLCubeRenderTarget;
  for(let i=0;i<glow.length;i++){if(probePass){glowWas[i]??=glow[i].visible;glow[i].visible=false;}else if(glowWas[i]!=null){glow[i].visible=glowWas[i];glowWas[i]=null;}}
  // Props: offscreen passes draw only the near band (within 90 m).
  for(let i=0;i<props.length;i++)props[i].far.visible=!offscreen;
  // Netting: its own 800 m switch, then this pass's limit for small things.
  for(let i=0;i<nets.length;i++){
   const n=nets[i],b=n.box;n.autoUpdate=false;n.update(camera);
   const ddx=Math.max(b.min.x-cx,0,cx-b.max.x),ddz=Math.max(b.min.z-cz,0,cz-b.max.z);
   if(ddx*ddx+ddz*ddz>limit.small*limit.small)n.mesh.visible=false;
  }
  // Town cells: offscreen passes take the massing level.
  for(let i=0;i<towns.length;i++){
   const lod=towns[i].object;
   const coarse=offscreen||settings.coarseTown;
   lod.autoUpdate=!coarse;
   if(coarse){const L=lod.levels;for(let j=0;j<L.length;j++)L[j].object.visible=j===L.length-1;}
  }
  // Vegetation chunks: the FloraLOD picks bands for this camera; offscreen
  // passes also drop whole chunks beyond their limit.
  for(let i=0;i<floras.length;i++){
   const lod=floras[i].lod;
   lod.autoUpdate=false;
   lod.update(camera);
   const reach=limit.flora;
   if(reach<Infinity)for(const k of lod.chunks){
    if(!k.mesh.visible)continue;
    const b=k.box,ddx=Math.max(b.min.x-cx,0,cx-b.max.x),ddz=Math.max(b.min.z-cz,0,cz-b.max.z);
    if(ddx*ddx+ddz*ddz>reach*reach)k.mesh.visible=false;
   }
  }
 }
 // mirrors.js temporarily substitutes merged horizon geometry during
 // target discovery. The road is hidden then, so Three never uploads it.
 // Observe it before guardGlass restores the original strip after the pass.
 const ridge=road.getObjectByName('Distant_ridge'),original=ridge?.geometry;
 let mirrorRidge=null;
 if(original){
  const after=scene.onAfterRender;
  scene.onAfterRender=function(r,s,camera){
   if(!mirrorRidge&&ridge.geometry!==original)mirrorRidge=ridge.geometry;
   after.call(this,r,s,camera);
  };
 }
 const canReuseIndex=courseBlocks(renderer,scene,road,control);
 // Shadow programs that do not depend on draw order. Three draws opaque
 // casters with one shared depth material and copies each caster's map
 // and side onto it without a version change, so which depth program a
 // frame needs depends on what was drawn just before: a new view order can
 // ask for a variant the loading warm-up never built (an instanced
 // scenery box with a grain map after a plain mesh, at 1200 m). Give each
 // opaque caster a depth material for its face side and drop the
 // irrelevant map before each depth draw.
 steadyShadows(scene);
 road.traverse(o=>{
  if(o.isMesh&&o.geometry.index&&/^(Street furniture |Riviera buildings |Mainland$|Course kerbs |Course edges )/.test(o.name))shadowBlocks(o);
 });
 // Shadow casters, per cascade. A caster matters only if some part of it
 // lies in front of the farthest receiver the cascade's window can hold:
 // ground under a window of half-width h, lit at elevation e, spans h/tan(e)
 // in depth either side of the fitted centre, plus a margin for relief.
 // Draw the cascades one light at a time so each gets its own set.
 const casters=[];
 for(const it of items)if(it.object.castShadow&&!it.moving)casters.push(it);
 // Town cells cast from their detail level; the far cascade takes massing.
 for(const it of towns){const L=it.object.levels;if(L[0].object.castShadow)casters.push({...it,town:{detail:L[0].object,massing:L[L.length-1].object}});}
 // Bodies that move (the car) are boxed once per far-cascade refresh.
 const bodies=[];
 for(const o of movers)bodies.push({object:o,box:new T.Box3()});
 for(const {lod} of floras)for(const k of lod.chunks)if(k.mesh.castShadow)casters.push({object:k.mesh,flora:k,x0:k.box.min.x,y0:k.box.min.y,z0:k.box.min.z,x1:k.box.max.x,y1:k.box.max.y,z1:k.box.max.z});
 const batches=movers.flatMap(carShadowBatches);
 const RELIEF=40;
 const hidden=[],one=[null],swapped=[];
 const toLight=new T.Vector3(),lightX=new T.Vector3(),lightY=new T.Vector3(),nearZ=new T.Vector3(),nearX=new T.Vector3(),nearY=new T.Vector3(),UP=new T.Vector3(0,1,0);
 // The near cascade's fully weighted window: Tools/daylight.js samples the
 // far map only where the near map's weight is below one, outside the
 // inner 72% of its window (cascadeEdge margin .14). Both lights share one
 // direction, so a caster whose light-space footprint lies inside that
 // window only ever shadows receivers the near map covers.
 const inside=(near,inner,x0,y0,z0,x1,y1,z1)=>{
  const t=near.target.position;
  const mx=(x0+x1)/2-t.x,my=(y0+y1)/2-t.y,mz=(z0+z1)/2-t.z,ex=(x1-x0)/2,ey=(y1-y0)/2,ez=(z1-z0)/2;
  const u=mx*nearX.x+my*nearX.y+mz*nearX.z,v=mx*nearY.x+my*nearY.y+mz*nearY.z;
  const eu=Math.abs(nearX.x)*ex+Math.abs(nearX.y)*ey+Math.abs(nearX.z)*ez,ev=Math.abs(nearY.x)*ex+Math.abs(nearY.y)*ey+Math.abs(nearY.z)*ez;
  return Math.abs(u)+eu<=inner&&Math.abs(v)+ev<=inner;
 };
 const shadowMap=renderer.shadowMap,shadowRender=shadowMap.render;
 shadowMap.render=function(lights,s,camera){
  if(suspended||!this.enabled||!(this.autoUpdate||this.needsUpdate)||lights.length===0)return shadowRender.call(this,lights,s,camera);
  const wanted=this.needsUpdate;
  for(let l=0;l<lights.length;l++){
   const light=lights[l],shadow=light.shadow;
   if(!shadow||!(shadow.autoUpdate||shadow.needsUpdate))continue;
   // Reject a collapsed light before hiding any casters or dividing by its distance.
   if(light.isDirectionalLight){
    const d2=light.position.distanceToSquared(light.target.position);
    if(!(d2>1e-12&&Number.isFinite(d2)))continue;
   }
   const far=light.intensity===0;
   if(stats)stats.shadowLight=far?'far':'shadow';
   let near=null,inner=0;
   if(far)for(const n of lights)if(n!==light&&n.isDirectionalLight&&n.castShadow&&n.intensity>0)near=n;
   if(!settings.cabinShadow)for(const o of cabin)if(o.visible){o.visible=false;hidden.push(o);}
   if(near){
    nearZ.subVectors(near.position,near.target.position).normalize();
    nearX.crossVectors(UP,nearZ).normalize();nearY.crossVectors(nearZ,nearX);
    inner=.72*Math.min(near.shadow.camera.right,near.shadow.camera.top);
    for(const b of bodies){
     if(!b.object.visible)continue;
     b.box.setFromObject(b.object);
     if(inside(near,inner,b.box.min.x,b.box.min.y,b.box.min.z,b.box.max.x,b.box.max.y,b.box.max.z)){b.object.visible=false;hidden.push(b.object);}
    }
   }
   if(light.isDirectionalLight){
    toLight.subVectors(light.position,light.target.position);
    const back=toLight.length();toLight.multiplyScalar(1/back);
    const half=Math.max(shadow.camera.right,shadow.camera.top);
    const reach=back+half/Math.max(.05,Math.tan(Math.asin(Math.min(1,Math.max(.01,toLight.y)))))+RELIEF;
    const lx=light.position.x,ly=light.position.y,lz=light.position.z,ax=Math.abs(toLight.x),ay=Math.abs(toLight.y),az=Math.abs(toLight.z);
    // This light's window, for a box test tighter than three's bounding spheres.
    lightX.crossVectors(UP,toLight).normalize();lightY.crossVectors(toLight,lightX);
    const tx=light.target.position.x,ty=light.target.position.y,tz=light.target.position.z;
    const wx=Math.abs(lightX.x),wy=Math.abs(lightX.y),wz=Math.abs(lightX.z),hx=Math.abs(lightY.x),hy=Math.abs(lightY.y),hz=Math.abs(lightY.z);
    for(let i=0;i<casters.length;i++){
     const c=casters[i],o=c.object;
     if(!o.visible)continue;
     const mx=(c.x0+c.x1)/2,my=(c.y0+c.y1)/2,mz=(c.z0+c.z1)/2;
     const depth=(lx-mx)*toLight.x+(ly-my)*toLight.y+(lz-mz)*toLight.z;
     const radius=ax*(c.x1-c.x0)/2+ay*(c.y1-c.y0)/2+az*(c.z1-c.z0)/2;
     const ex=(c.x1-c.x0)/2,ey=(c.y1-c.y0)/2,ez=(c.z1-c.z0)/2,px=mx-tx,py=my-ty,pz=mz-tz;
     const out=Math.abs(px*lightX.x+py*lightX.y+pz*lightX.z)-(wx*ex+wy*ey+wz*ez)>half||Math.abs(px*lightY.x+py*lightY.y+pz*lightY.z)-(hx*ex+hy*ey+hz*ez)>half;
     if(out||depth-radius>reach||near&&inside(near,inner,c.x0,c.y0,c.z0,c.x1,c.y1,c.z1)){o.visible=false;hidden.push(o);continue;}
     if(far&&c.flora&&!settings.floraFarShadow){o.visible=false;hidden.push(o);continue;}
     const coarse=far||c.town&&Math.max(Math.abs(px),Math.abs(pz))-Math.max(ex,ez)>settings.townShadowDetail;
     if(coarse&&c.town&&c.town.detail.visible){
      const {detail,massing}=c.town;
      detail.visible=false;massing.visible=true;massing.castShadow=true;swapped.push(c.town);
     }
    }
   }
   this.needsUpdate=wanted;
   one[0]=light;
   try{
    for(const batch of batches)batch.begin();
    shadowRender.call(this,one,s,camera);
   }finally{
    for(const batch of batches)batch.end();
    for(let i=0;i<hidden.length;i++)hidden[i].visible=true;
    hidden.length=0;
    for(const {detail,massing} of swapped){detail.visible=true;massing.visible=false;massing.castShadow=false;}
    swapped.length=0;
   }
  }
  if(stats)stats.shadowLight='shadow';
  this.needsUpdate=false;
 };
 const driving=()=>globalThis.document?.body?.dataset.trial==='running';
 return {
  items,towns,floras,props,nets,cover,glow,canReuseIndex,select,
  // play.js passes the player car as the mover. daylight.capture
  // hides it in every cube face, but door mirrors can see its body.
  probeHidden:movers,
  get mirrorRidge(){return mirrorRidge;},
  get density(){return density;},
  // Shadow casters built after this was made (the hills' deferred rock-cut
  // skin, bank scrub and bank flora, street furniture chunks): each is
  // registered with its box so both sun cascades cull it by their own
  // window, like everything else (performance round 4: unregistered, the
  // 562k-triangle cut-bank skin drew into both cascades every refresh).
  // Returns how many were added.
  adopt(){
   // Their depth materials too, before the warm-up builds the shadow programs.
   steadyShadows(scene);
   const known=new Set(casters.map(c=>c.object));
   const box=new T.Box3();let added=0;
   scene.traverse(o=>{
    if(!(o.isMesh||o.isBatchedMesh)||!o.castShadow||known.has(o)||o.isSkinnedMesh)return;
    for(let p=o;p;p=p.parent)if(movers.includes(p)||p===ghost)return;
    if(o.parent?.isLOD||/^Debris/.test(o.name))return;
    o.updateWorldMatrix(true,false);
    try{
     if(o.isBatchedMesh||o.isInstancedMesh){if(!o.boundingBox)o.computeBoundingBox();box.copy(o.boundingBox).applyMatrix4(o.matrixWorld);}
     else{if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);}
    }catch{return;}
    if(box.isEmpty()||!isFinite(box.min.x)||!isFinite(box.max.x))return;
    casters.push({object:o,x0:box.min.x,y0:box.min.y,z0:box.min.z,x1:box.max.x,y1:box.max.y,z1:box.max.z,late:true});
    known.add(o);added++;
   });
   return added;
  },
  // warmUp() draws everything once; culling must not interfere.
  suspend(on){
   suspended=on;
   renderer.skipEmpty=!on&&driving();
   if(!on)for(const t of towns)t.object.autoUpdate=true;
  },
  frame(){
   // Nothing left to prepare: parts with nothing in view cost no draw (Tools/instanced-fallback.mjs).
   renderer.skipEmpty=!suspended&&driving();
   // Resize mirror targets between passes, never during one.
   if(!pending&&stats.mirrorTargets.size===sizedCount)return;
   pending=false;
   let n=0;
   for(const target of stats.mirrorTargets){
    n++;
    if(!base.has(target))base.set(target,[target.width,target.height]);
    const [w,h]=base.get(target);
    const W=Math.round(w*settings.mirrorScale),H=Math.round(h*settings.mirrorScale);
    if(target.width!==W||target.height!==H)target.setSize(W,H);
   }
   sizedCount=n;
  }
 };
}

function blockTests(frustum){
 // A group of up to 32 blocks fits one mask. Whole groups usually lie
 // inside or outside the view, so descend only across a frustum plane.
 function classify(box){
  const {min,max}=box;
  const x=(min.x+max.x)*.5,y=(min.y+max.y)*.5,z=(min.z+max.z)*.5;
  const dx=max.x-x,dy=max.y-y,dz=max.z-z;
  let crossings=0;
  for(let i=0;i<6;i++){
   const plane=frustum.planes[i],v=plane.normal;
   const d=v.x*x+v.y*y+v.z*z+plane.constant;
   const r=Math.abs(v.x)*dx+Math.abs(v.y)*dy+Math.abs(v.z)*dz;
   if(d < -r)return -1;
   if(d<r)crossings|=1<<i;
  }
  return crossings;
 }
 // Only the planes cutting the parent can exclude a child.
 function intersects(box,mask){
  const {min,max}=box;
  while(mask){
   const i=31-Math.clz32(mask),plane=frustum.planes[i],v=plane.normal;
   mask^=1<<i;
   if(v.x*(v.x>=0?max.x:min.x)+v.y*(v.y>=0?max.y:min.y)+
      v.z*(v.z>=0?max.z:min.z)+plane.constant<0)return false;
  }
  return true;
 }
 return {classify,intersects};
}

// Three tests a whole mesh against a sphere. On a bend even a kilometre
// of street furniture behind the camera can pass. Refine only the opaque
// colour draw, after LOD selection and the object's own render callbacks.
// Never change scene visibility (off-camera casters still matter).
const COURSE_SOLID=/^(Mainland$|Course (asphalt|kerbs|edges|markings|mouths|signs) |Street (furniture|paint) |Riviera buildings |Shore_Limestone_Rocks$|Shore_Terrain_Ground$|Slice limestone beds$|Galvanised_steel$|Parking_aprons$|Rolled_margins$|Median_limestone$|Worn_asphalt$|Poseidonos$|Thermoplastic$)/;
export function courseBlocks(renderer,scene,road,control){
 const solids=new WeakSet(),cache=new WeakMap();
 const clip=new T.Matrix4(),view=new T.Matrix4(),frustum=new T.Frustum(),point=new T.Vector3();
 const stride=3*32;
 const {classify,intersects}=blockTests(frustum);
 // The view just tested, a fifth wider and 6 m larger all round.
 const wider=new T.Matrix4().makeScale(1/1.2,1/1.2,1);
 function beside(){
  frustum.setFromProjectionMatrix(clip.premultiply(wider));
  for(const plane of frustum.planes)plane.constant+=6;
 }
 // Index identity matters: street furniture has separate near/far lists.
 function build(index,p){
  const boxes=[];
  for(let i=0;i<index.count;i+=stride){
   const b=triangleBounds(new T.Box3(),p,index,i,Math.min(i+stride,index.count));
   boxes.push(b.expandByScalar(.05)); // float rounding at course scale
  }
  const groups=[];
  for(let i=0;i<boxes.length;i+=16){
   const box=new T.Box3();
   for(let j=i;j<Math.min(i+16,boxes.length);j++)box.union(boxes[j]);
   groups.push(box);
  }
  const blocks={p,version:p.version,revision:index.version,boxes,groups,originalDrawn:false,
   masks:new Uint16Array(groups.length),sent:new Uint16Array(groups.length),need:0,compact:cache.get(index)?.compact};
  cache.set(index,blocks);
  return blocks;
 }
 road.traverse(o=>{
  if(!o.isMesh||o.isInstancedMesh||o.isBatchedMesh||!COURSE_SOLID.test(o.name))return;
  const g=o.geometry;
  if(!g.index||g.index.count<stride||o.material.transparent)return;
  solids.add(o);
  build(g.index,g.attributes.position);
  if(g.streetLOD)build(g.streetLOD.far,g.attributes.position);
 });
 const draw=renderer.renderBufferDirect;
 renderer.renderBufferDirect=function(camera,s,g,material,o,group){
  const index=g.index;
  // The upload pass disables frustum culling to prime the full geometry.
  if(!solids.has(o)||!o.frustumCulled||s!==scene||material!==o.material||material.transparent||
     group||!index||g.drawRange.start!==0||g.drawRange.count!==Infinity)
   return draw.apply(this,arguments);
  // Keep mirrors, probes and other offscreen draws on their original indices.
  if(this.getRenderTarget())return draw.apply(this,arguments);
  const p=g.attributes.position;
  let b=cache.get(index);
  // Damage and resets can move vertices without replacing the attribute.
  if(!b||b.p!==p||b.version!==p.version||b.revision!==index.version)b=build(index,p);
  view.multiplyMatrices(camera.matrixWorldInverse,o.matrixWorld);
  // A single street mesh spans 1.2 km. Trim its blocks in camera space
  // without moving the real far plane or clipping the terrain and sky.
  const street=control?.settings.street;
  const far=street&&(/^Street /.test(o.name)?street:o.name==='Shore_Limestone_Rocks'?control.settings.rockDetail:0);
  if(far&&camera.isPerspectiveCamera){
   const e=clip.copy(camera.projectionMatrix).elements,n=camera.near;
   e[10]=-(far+n)/(far-n);e[14]=-2*far*n/(far-n);
   frustum.setFromProjectionMatrix(clip.multiply(view));
  }else frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,view));
  let first=-1,last=-1,n=0,missing=false;
  for(let k=0;k<b.groups.length;k++){
   const start=k*16,end=Math.min(start+16,b.boxes.length);
   const side=classify(b.groups[k]);
   let mask=0;
   if(side===0){
    mask=(1<<(end-start))-1;
    if(first<0)first=start;
    last=end-1;n+=end-start;
   }else if(side>0){
    for(let i=start;i<end;i++){
     if(!intersects(b.boxes[i],side))continue;
     mask|=1<<(i-start);
     if(first<0)first=i;
     last=i;n++;
    }
   }
   b.masks[k]=mask;
   if(mask&~b.sent[k])missing=true;
  }
  if(!n)return;
  // Contiguous runs need no new buffer. For separated runs preserve
  // triangle order and a single draw. The list also takes in the blocks
  // beside those in view, so it is sent again only when one is missing or
  // too many have gone out of view, not in nearly every frame.
  if(last-first+1===n){
   g.setDrawRange(first*stride,Math.min((last+1)*stride,index.count)-first*stride);
  }else{
   if(missing||n<b.need*.7-4){
    const dst=b.compact??=new T.BufferAttribute(new index.array.constructor(index.count),1).setUsage(T.DynamicDrawUsage);
    let count=0;
    beside();
    for(let k=0;k<b.groups.length;k++){
     const start=k*16,end=Math.min(start+16,b.boxes.length),side=classify(b.groups[k]);
     let mask=side===0?(1<<(end-start))-1:b.masks[k];
     if(side>0)for(let i=start;i<end;i++)if(intersects(b.boxes[i],side))mask|=1<<(i-start);
     b.sent[k]=mask;
    }
    for(let i=0;i<b.boxes.length;i++){
     if(!(b.sent[i>>4] & (1<<(i&15))))continue;
     const start=i*stride;
     while(i+1<b.boxes.length&&(b.sent[(i+1)>>4] & (1<<((i+1)&15))))i++;
     const end=Math.min((i+1)*stride,index.count);
     if(end-start>=stride*4){
      dst.array.set(index.array.subarray(start,end),count);
      count+=end-start;
     }else for(let j=start;j<end;j++)dst.array[count++]=index.array[j];
    }
    dst.clearUpdateRanges();
    dst.addUpdateRange(0,count);
    dst.needsUpdate=true;
    b.count=count;b.need=n;
   }
   g.setIndex(b.compact);
   g.setDrawRange(0,b.count);
  }
  try{
   const result=draw.apply(this,arguments);
   if(g.index===index)b.originalDrawn=true;
   return result;
  }finally{g.setIndex(index);g.setDrawRange(0,Infinity);}
 };
 // A compact draw restores g.index before the warmer reads the render list.
 // Only a contiguous run proves that this particular source index was bound.
 return (o,index)=>!solids.has(o)||cache.get(index)?.originalDrawn===true;
}

// Street and town batches span hundreds of metres. Keep the original index
// order (street damage addresses it directly), gathering only blocks that
// intersect the actual shadow camera. This includes offscreen casters and
// the full cascade overlap even when the far map is reused.
// The box round the vertices that index entries from..to name. Reads plain float positions
// straight from their arrays: the course has millions, and the box is the same.
const corner=new T.Vector3();
export function triangleBounds(box,p,index,from,to){
 box.makeEmpty();
 const a=p.array,list=index.array;
 if(p.isInterleavedBufferAttribute||p.normalized||!(a instanceof Float32Array)){
  for(let j=from;j<to;j++)box.expandByPoint(corner.fromBufferAttribute(p,index.getX(j)));
  return box;
 }
 const w=p.itemSize;
 let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
 for(let j=from;j<to;j++){
  const k=list[j]*w,x=a[k],y=a[k+1],z=a[k+2];
  if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;if(z<z0)z0=z;if(z>z1)z1=z;
 }
 box.min.set(x0,y0,z0);box.max.set(x1,y1,z1);
 return box;
}
const SLACK=3; // metres
function shadowBlocks(mesh){
 const g=mesh.geometry,p=g.attributes.position,sources=new WeakMap();
 const stride=3*16,point=new T.Vector3(),clip=new T.Matrix4(),planes=new T.Frustum();
 const {classify,intersects}=blockTests(planes);
 // StreetLOD can switch indices during projection. Block offsets, bounds
 // and each light's compact triangles all belong to that source index.
 function bounds(index){
  let source=sources.get(index);
  if(!source){
   source={boxes:[],groups:[],maps:new WeakMap(),version:-1};
   sources.set(index,source);
  }
  if(source.version===p.version)return source;
  const {boxes,groups}=source;
  for(let i=0;i<index.count;i+=stride){
   const b=boxes[i/stride]??=new T.Box3();
   triangleBounds(b,p,index,i,Math.min(i+stride,index.count));
   b.expandByScalar(.01);
   // One enclosing box per 32 consecutive blocks. Refit on damage too.
   const block=i/stride,group=groups[block>>>5]??=new T.Box3();
   if(!(block&31))group.makeEmpty();
   group.union(b);
  }
  source.version=p.version; // refit each LOD on first use after damage or reset
  return source;
 }
 bounds(g.index);
 // Reuse each light's compact index while the same blocks are in view.
 // Keep the original buffers for colour, mirrors, probes and collision.
 let current,start,count;
 const a=new T.Vector3(),ab=new T.Vector3(),ac=new T.Vector3();
 const direction=new T.Vector3(),view=new T.Matrix4();
 const before=mesh.onBeforeShadow,after=mesh.onAfterShadow;
 mesh.onBeforeShadow=function(renderer,object,camera,light,g,material,group){
  before.call(this,renderer,object,camera,light,g,material,group);
  current=g.index;
  start=g.drawRange.start;count=g.drawRange.count;
  const index=current,{boxes,groups,maps,version}=bounds(index);
  view.multiplyMatrices(light.matrixWorldInverse,mesh.matrixWorld);
  planes.setFromProjectionMatrix(clip.multiplyMatrices(light.projectionMatrix,view));
  let map=maps.get(light);
  if(!map){
   map={visible:new Int32Array(groups.length),direction:new T.Vector3(),count:0};
   maps.set(light,map);
  }
  // With orthographic light rays, WebGL rejects the same winding everywhere.
  // Only strip front faces on BackSide depth draws. Leave a centimetre of
  // projected altitude for rounding at grazing angles and keep thin faces.
  const e=view.elements;
  if(light.isOrthographicCamera&&material.side===T.BackSide)direction.set(e[2],e[6],e[10]);
  else direction.set(0,0,0);
  let changed=map.version!==version||map.direction.distanceToSquared(direction)>1e-16;
  // The near map moves a little every frame. Gather blocks up to SLACK
  // outside the light's window (the card clips them), and keep the list
  // until the window has moved that far.
  const c=clip.elements,slack=light.isOrthographicCamera&&!changed?map.clip:null;
  let same=!!slack;
  for(let row=0;row<3&&same;row++){
   if(Math.abs(c[row]-slack[row])+Math.abs(c[row+4]-slack[row+4])+Math.abs(c[row+8]-slack[row+8])>1e-9)same=false;
   else if(Math.abs(c[row+12]-slack[row+12])>SLACK*Math.hypot(c[row],c[row+4],c[row+8]))same=false;
  }
  if(light.isOrthographicCamera&&!same){
   (map.clip??=new Float64Array(16)).set(c);
   for(const plane of planes.planes)plane.constant+=SLACK;
  }
  // An outside group rejects every child. Inside it, retain the exact
  // block test and store the result in one bit per block, per cascade.
  if(!same)for(let k=0;k<groups.length;k++){
   const side=classify(groups[k]);
   let mask=0;
   if(side>=0){
    const start=k*32,end=Math.min(start+32,boxes.length);
    // Int32 masks use the sign bit for the last block of a full group.
    if(side===0)mask=-1>>>(32-(end-start))|0;
    else for(let i=start;i<end;i++)if(intersects(boxes[i],side))mask|=1<<(i-start);
   }
   if(map.visible[k]!==mask){map.visible[k]=mask;changed=true;}
  }
  if(changed){
   // Translation changes block visibility but not winding. Cache lazily
   // per shadow camera: 0 unseen, 1 keep, 2 reject. Even a sub-threshold
   // rotation matters when a visibility change forces a fresh index.
   if(map.version!==version||!map.direction.equals(direction))map.facing?.fill(0);
   const facing=light.isOrthographicCamera&&material.side===T.BackSide
    ?(map.facing??=new Uint8Array(index.count/3)):null;
   map.direction.copy(direction);
   map.version=version;
   const P=p.array,plain=P instanceof Float32Array&&!p.isInterleavedBufferAttribute;
   let n=0;
   for(let k=0;k<groups.length;k++)for(let bits=map.visible[k];bits;bits&=bits-1){
    // Visit the lowest remaining bit first to preserve index order.
    const i=k*32+31-Math.clz32(bits&-bits);
    const start=i*stride,end=Math.min(start+stride,index.count);
    const dst=map.index??=new T.BufferAttribute(new index.array.constructor(index.count),1).setUsage(T.DynamicDrawUsage);
    for(let j=start;j<end;j+=3){
     const x=index.array[j],y=index.array[j+1],z=index.array[j+2];
     if(facing){
      const triangle=j/3;
      if(!facing[triangle]){
       if(plain){
        a.set(P[3*x],P[3*x+1],P[3*x+2]);
        ab.set(P[3*y]-a.x,P[3*y+1]-a.y,P[3*y+2]-a.z);
        ac.set(P[3*z]-a.x,P[3*z+1]-a.y,P[3*z+2]-a.z);
       }else{
        a.fromBufferAttribute(p,x);
        ab.fromBufferAttribute(p,y).sub(a);
        ac.fromBufferAttribute(p,z).sub(a);
       }
       const margin=.01*(ab.length()+ac.length());
       facing[triangle]=ab.cross(ac).dot(direction)>margin?2:1;
      }
      if(facing[triangle]===2)continue;
     }
     dst.array[n++]=x;dst.array[n++]=y;dst.array[n++]=z;
    }
   }
   map.count=n;
   if(n){
    map.index.clearUpdateRanges();
    map.index.addUpdateRange(0,n);
    map.index.needsUpdate=true;
   }
  }
  if(map.count)g.setIndex(map.index);
  g.setDrawRange(0,map.count);
 };
 mesh.onAfterShadow=function(...args){
  g.setIndex(current);
  g.setDrawRange(start,count);
  after.apply(this,args);
 };
}

// The car GLB has one primitive per paint/trim material. Opaque depth
// needs only position and winding. Batch siblings under each moving pivot
// separately, keeping their exact vertices and triangle order. No scene
// additions (the ghost, mirrors and main render retain the original meshes).
export function carShadowBatches(root){
 const batches=[];
 // Tools/car-detail.js may give a part a simpler list for its shadow alone.
 const cast=g=>g.userData.shadowIndex??g.index;
 root.traverse(parent=>{
  // The steering wheel's parts sit in an unnamed group under Steering.
  if(!/^(Body|Interior|Steering|Wheel_[FR][LR]|Paddle_[LR])$/.test(parent.name||parent.parent?.name||''))return;
  const groups=new Map();
  for(const o of parent.children){
   if(!o.userData.steadyDepth||o.isSkinnedMesh||o.isInstancedMesh||o.isBatchedMesh||o.morphTargetInfluences)continue;
   const g=o.geometry,p=g.attributes.position;
   if(!g.index||g.drawRange.start||g.drawRange.count!==Infinity||p.itemSize!==3||
      p.isInterleavedBufferAttribute||!(p.array instanceof Float32Array))continue;
   const key=o.customDepthMaterial;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(o);
  }
  for(const parts of groups.values()){
   if(parts.length<2)continue;
   const first=parts[0],geometry=new T.BufferGeometry();
   const vertices=parts.reduce((n,o)=>n+o.geometry.attributes.position.count,0);
   const position=new T.BufferAttribute(new Float32Array(vertices*3),3);
   let offset=0;
   const sources=parts.map(o=>{
    const g=o.geometry,p=g.attributes.position;
    const source={o,g,p,offset,version:p.version};
    position.array.set(p.array,offset*3);
    offset+=p.count;
    return source;
   });
   geometry.setAttribute('position',position);
   // One merged list for each set of lists the parts have been given: Tools/car-detail.js
   // swaps them with the level and the view. Each is kept, as a view can change often.
   const lists=[];let list=null;
   const fits=l=>sources.every(({g},i)=>l.of[i]===cast(g)&&l.versions[i]===cast(g).version);
   function merged(){
    if(list&&fits(list))return;
    list=lists.find(fits);
    if(!list){
     const count=sources.reduce((n,{g})=>n+cast(g).count,0);
     const indices=vertices>65535?new Uint32Array(count):new Uint16Array(count);
     let k=0;
     for(const {g,offset} of sources)for(let i=0,a=cast(g).array,n=cast(g).count;i<n;i++)indices[k++]=a[i]+offset;
     list={of:sources.map(({g})=>cast(g)),versions:sources.map(({g})=>cast(g).version),index:new T.BufferAttribute(indices,1)};
     // An edited list replaces its older copy.
     const old=lists.findIndex(l=>l.of.every((x,i)=>x===list.of[i]));
     if(old<0)lists.push(list);
     else{lists[old]=list;geometry.dispose();}
    }
    geometry.setIndex(list.index);
   }
   merged();
   let active=false;
   batches.push({
    begin(){
     // A hidden/moved part or changed topology falls back to normal
     // submission. Damage and retry update positions in place.
     if(!root.visible||!parent.visible)return;
     for(const {o,g,p} of sources){
      if(!o.visible||!o.castShadow||!o.material.visible||o.geometry!==g||g.attributes.position!==p||
         !g.index||o.layers.mask!==first.layers.mask||
         o.material.side!==first.material.side||o.material.shadowSide!==first.material.shadowSide||
         !o.matrixWorld.equals(first.matrixWorld))return;
     }
     for(const src of sources){
      if(src.version===src.p.version)continue;
      src.version=src.p.version;
      position.array.set(src.p.array,src.offset*3);
      position.addUpdateRange(src.offset*3,src.p.array.length);
      position.needsUpdate=true;
      geometry.boundingSphere=null;
     }
     merged();
     active=true;
     first.geometry=geometry;
     for(let i=1;i<parts.length;i++)parts[i].castShadow=false;
    },
    end(){
     if(!active)return;
     first.geometry=sources[0].g;
     for(let i=1;i<parts.length;i++)parts[i].castShadow=true;
     active=false;
    }
   });
  }
 });
 return batches;
}

function steadyShadows(scene){
 const depth=new Map();
 const material=side=>{
  if(!depth.has(side))depth.set(side,new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking}));
  return depth.get(side);
 };
 const clear=function(r,object,camera,shadowCamera,geometry,depthMaterial){
  if(depthMaterial===object.customDepthMaterial&&!(depthMaterial.alphaTest>0)){depthMaterial.map=null;depthMaterial.alphaMap=null;}
 };
 scene.traverse(o=>{
  const m=o.material;
  if(!o.isMesh||!o.castShadow||o.customDepthMaterial||!m||Array.isArray(m))return;
  if(m.alphaTest>0||m.displacementMap||m.clippingPlanes?.length)return;
  o.customDepthMaterial=material(m.side);o.userData.steadyDepth=true;
  const before=o.onBeforeShadow;
  o.onBeforeShadow=function(...a){clear(...a);return before.apply(this,a);};
 });
 return depth.size;
}

// ---------------------------------------------------------------------------
// Load profile: named steps in milliseconds, from navigation start.
export function loadProfile(){
 let last=0;
 const steps=[];
 // Main-thread tasks over 50 ms, as the browser reports them (all
 // Chromium-based browsers and Safari Technology Preview; empty elsewhere).
 const longTasks=[];
 try{new PerformanceObserver(list=>{for(const e of list.getEntries())longTasks.push([Math.round(e.startTime),Math.round(e.duration)]);}).observe({type:'longtask',buffered:true});}catch{}
 const report=(kind,data)=>{try{globalThis.report?.(kind,data);}catch{}};
 const profile={
  steps,longTasks,
  // Each step is also a performance.measure, so a trace (Tests/load.mjs)
  // can name the step a long main-thread task fell in, and is reported to
  // the local server's client.log (window.report, Tools/player.html) so
  // real timelines come back from the owner's machine.
  step(name){
   const now=performance.now();steps.push([name,now-last]);
   try{performance.measure(name,{start:last,end:now});}catch{}
   report('stage',{name,ms:Math.round(now-last),at:Math.round(now)});
   last=now;return now;
  },
  get total(){return last;},
  // The step a moment fell in (for long tasks).
  stepAt(t){let at=0;for(const [n,ms] of steps){if(t<at+ms)return n;at+=ms;}return 'after the load';},
  text(){return steps.map(([n,ms])=>`${n} ${(ms/1e3).toFixed(2)}`).join(' · ')+` = ${(last/1e3).toFixed(2)} s`;},
  // One summary for the server log when the title is up.
  ready(extra={}){
   const worst=longTasks.reduce((a,t)=>Math.max(a,t[1]),0);
   report('ready',{ms:Math.round(last),steps:steps.map(([n,ms])=>[n,Math.round(ms)]),
    longTasks:{count:longTasks.length,worst,total:longTasks.reduce((a,t)=>a+t[1],0),list:longTasks.filter(t=>t[1]>=50).slice(0,60).map(([s,d])=>[s,d,profile.stepAt(s)])},
    heapMB:performance.memory?Math.round(performance.memory.usedJSHeapSize/1e6):null,
    cores:navigator.hardwareConcurrency,dpr:devicePixelRatio,screen:[innerWidth,innerHeight],...extra});
  },
  report
 };
 return profile;
}

// ---------------------------------------------------------------------------
// Shader warm-up in the background.
//
// Every program the drive can need is compiled, and every buffer and texture
// uploaded, before it is first drawn, but not all before the title screen:
// ANGLE on Direct3D translates each of the ~160 programs slowly, and doing
// them all up front kept the menu away for 52 s on a 3060 Ti.
//
//  title()   before the first frame: the programs the title orbit at the
//            grid draws (everything within main-pass reach of the car), the
//            probe's offscreen programs for the grid capture, and the shadow
//            depth programs (one caster per depth variant). compileAsync, so
//            the driver compiles in parallel where KHR_parallel_shader_compile
//            exists.
//  frame()   once per frame from then on, outside any render pass: a few
//            more programs (compileAsync; a batch is only counted done when
//            the driver reports it linked, never with a blocking status
//            query) and the uploads for objects whose programs are ready
//            (one draw into a 1×1 scissor with only those objects shown).
//            Order: what the drive from the car's station needs, by the
//            distance along the route at which each object first comes
//            within main, mirror or probe reach in the current light state
//            and camera; then the rest of the route; then the probe's
//            variant under a black sky (a full capture after a jump or a light
//            change).
//  ready(m)  true once everything within m metres ahead of the car is done
//            in the current light state. play.js holds the countdown lights
//            and the benchmark until ready(1000).
//  created   programs, geometries and textures the warmer itself created,
//            so tests can tell them from anything a render created on demand.
// Objects are warmed as units: each LOD-like switcher (town cell, flora,
// props, netting) whole, every other mesh on its own. Flora chunks also
// upload one by one.
const VARIANTS=['screen','offscreen','probe'];
// Batches queued in the driver at once, and title-set group size (jobs).
const MAX_INFLIGHT=3,TITLE_GROUP=12;
export function warmer({renderer,scene,camera,road,course,control,environment,target,stats,world,refresh,cockpit=()=>false}){
 const units=[],uploads=[],box=new T.Box3();
 const tops=new Set();
 const ancestors=o=>{const a=[];for(let p=o.parent;p&&p!==scene;p=p.parent)a.push(p);return a;};
 const meshesOf=o=>{const m=[];o.traverse(x=>{if(x.isMesh||x.isLine||x.isPoints||x.isSprite)m.push(x);});return m;};
 const bounds=o=>{
  box.makeEmpty();
  try{box.setFromObject(o);}catch{box.makeEmpty();}
  return box.isEmpty()||!isFinite(box.min.x)||!isFinite(box.max.x)?null:[box.min.x,box.min.y,box.min.z,box.max.x,box.max.y,box.max.z];
 };
 function kindOf(o){
  if(o.chunks&&o.chunks[0]?.band)return 'flora';
  if(o.isLOD&&o.levels?.length)return 'town';
  if(o.name==='Mainland')return 'land';
  if(/^Dressing/.test(o.name))return 'dressing';
  const n=o.material?.name??'';
  if(NEVER.test(n))return 'always';
  return GROUND.test(o.name)||GROUND.test(n)?'view':'small';
 }
 function manageFlora(o){
  // The route warmer owns uploads and variants. Skip FloraLOD's empty
  // first draw and its standalone whole-scene compile microtask.
  o.autoWarm=true;
  o.warming=false;
 }
 // Relief can attach bank plants during a render, before its ready
 // promise and the subsequent rescan. Claim them before their first draw.
 if(road.userData.relief?.ready){
  const added=({child})=>{if(kindOf(child)==='flora')manageFlora(child);};
  road.addEventListener('childadded',added);
  const remove=()=>road.removeEventListener('childadded',added);
  road.userData.relief.ready.then(remove,remove);
 }
 function add(o,inRoad){
  const meshes=meshesOf(o);
  if(!meshes.length)return;
  const kind=inRoad?kindOf(o):'always';
  const u={object:o,meshes,kind,box:kind==='always'?null:bounds(o),up:ancestors(o),need:[0,0],screen:null};
  units.push(u);
  // Share the strip's program but give the mirror geometry its own upload.
  // A separate mesh keeps the original title index eligible for reuse.
  if(o.name==='Distant_ridge'&&world?.mirrorRidge){
   const standIn=new T.Mesh(world.mirrorRidge,o.material);
   uploads.push({unit:u,meshes:[standIn],standIn,box:null});
  }
  // Uploads: flora chunk by chunk (each has its own instance tables), the rest whole.
  if(kind==='flora'){
   manageFlora(o);
   // Chunks share the same BatchedMesh layout and material per band.
   // Compile one representative per material but upload each instance table.
   u.compileMeshes=[...new Map(meshes.map(m=>[m.material,m])).values()];
   const parts=new Set(meshes);
   for(const k of o.chunks){parts.delete(k.mesh);uploads.push({unit:u,meshes:[k.mesh],flora:k.mesh,box:[k.box.min.x,k.box.min.y,k.box.min.z,k.box.max.x,k.box.max.y,k.box.max.z],up:[o,...u.up]});}
   if(parts.size)uploads.push({unit:u,meshes:[...parts],box:null,up:[o,...u.up]});
  }else uploads.push({unit:u,meshes,box:u.box,up:u.up});
 }
 function walk(o,inRoad){
  for(const c of o.children){
   if(c.isLight||c.isCamera)continue;
   if(c===road){walk(c,true);continue;}
   if(c.isLOD||c.chunks||c.isMesh||c.isLine||c.isPoints||c.isSprite)add(c,inRoad);
   else walk(c,inRoad);
  }
 }
 walk(scene,false);
 for(const c of scene.children)if(!c.isLight)tops.add(c);
 for(const c of road.children)tops.add(c);
 // Route samples every 10 m (Three position = x, height, plan y), eye height.
 const P=course.points,S=[];
 for(let i=0;i<P.length;i+=5)S.push([P[i][0],P[i][2]+1.4,P[i][1]]);
 const limitOf=(pass,kind,s)=>{
  if(kind==='always')return Infinity;
  if(kind==='land')return pass==='main'?s.land??s.view:pass==='mirror'?s.mirror.view:s.probeCull.view;
  if(pass==='main')return kind==='flora'?Infinity:s[kind]??Infinity;
  const l=pass==='mirror'?s.mirror:s.probeCull;
  return kind==='flora'?l.flora:l[kind]??Infinity;
 };
 // [first, last] sample from which a box is within reach, or null.
 function span(b,limit){
  if(!b||limit>=1e9)return [0,S.length-1];
  // 20 m of margin: samples are 10 m apart, and the probe sits 3 m up.
  const l2=(limit+20)**2;let first=-1,last=-1;
  for(let i=0;i<S.length;i++){
   const [x,y,z]=S[i];
   const dx=x<b[0]?b[0]-x:x>b[3]?x-b[3]:0,dy=y<b[1]?b[1]-y:y>b[4]?y-b[4]:0,dz=z<b[2]?b[2]-z:z>b[5]?z-b[5]:0;
   if(dx*dx+dy*dy+dz*dz<l2){if(first<0)first=i;last=i;}
  }
  return first<0?null:[first,last];
 }
 const s0=control.settings;
 const unitSpans=u=>{
  u.main=span(u.box,limitOf('main',u.kind,s0));
  // cullWorld hides these subtrees in both mirrors and cube faces.
  if(u.object.userData.mirror===false||u.up.some(a=>a.userData.mirror===false)){
   u.off=u.probe=u.mirror=null;
   return;
  }
  const hidden=world?.probeHidden?.some(o=>o===u.object||u.up.includes(o));
  const p=hidden?null:span(u.box,limitOf('probe',u.kind,s0)),m=span(u.box,limitOf('mirror',u.kind,s0));
  u.off=p&&m?[Math.min(p[0],m[0]),Math.max(p[1],m[1])]:p??m;u.probe=p;u.mirror=m;
 };
 const uploadSpan=up=>{
  if(up.flora){const r=up.flora.parent?.chunks?.find(k=>k.mesh===up.flora)?.band?.[1]??Infinity;up.main=span(up.box,r);}
  else up.main=up.box===up.unit.box?up.unit.main:span(up.box,Infinity);
  const o=up.flora?span(up.box,limitOf('probe','flora',s0)):up.unit.off;
  up.span=up.main&&o?[Math.min(up.main[0],o[0]),Math.max(up.main[1],o[1])]:up.main??o;
 };
 for(const u of units)unitSpans(u);
 for(const up of uploads)uploadSpan(up);
 // Distance along the route (m) from sample c until a span is in reach.
 const BEHIND=1e6,NEVER_SEEN=2e6;
 const ahead=(sp,c)=>!sp?NEVER_SEEN:c<sp[0]?(sp[0]-c)*10:c<=sp[1]?0:BEHIND+(c-sp[1])*10;
 // All four daylight presets use the same lights, FogExp2 and shader
 // defines. They change uniforms and mesh visibility only. walk()
 // includes hidden meshes, so each target variant covers all presets.
 // Switching presets here also dirtied the far shadow cascade.
 const jobs=[];
 const jobsOf=list=>{const out=[];for(let v=0;v<VARIANTS.length;v++)for(const u of list){
  if(v===0&&!u.main||v===1&&!u.off||v===2&&!u.probe)continue;
  out.push({unit:u,variant:v,need:0,stage:0,state:0});
 }return out;};
 jobs.push(...jobsOf(units));
 let at=-1,pending=jobs.slice(),queue=uploads.filter(u=>u.span).map(u=>({...u,need:0,state:0}));
 function plan(c){
  at=c;
  const cam=cockpit();
  for(const j of pending){
   const u=j.unit;
   const sp=j.variant===0?u.main:j.variant===1?(cam?u.off:u.probe??u.off):u.probe;
   j.need=ahead(sp,c);
   j.stage=j.variant===2?1:0;
  }
  pending.sort((a,b)=>a.stage-b.stage||a.need-b.need||a.variant-b.variant);
  for(const q of queue)q.need=ahead(q.span,c);
  queue.sort((a,b)=>a.need-b.need);
 }
 const created={programs:0,geometries:0,textures:0};
 const parallel=renderer.extensions.has('KHR_parallel_shader_compile');
 const info=renderer.info,memory=info.memory;
 const count=()=>[info.programs?.length??0,memory.geometries,memory.textures];
 const mine=new Set();
 function tally(before){const n=count();for(const p of (info.programs??[]).slice(before[0]))mine.add(p.id);created.programs+=n[0]-before[0];created.geometries+=n[1]-before[1];created.textures+=n[2]-before[2];return n[0]-before[0];}
 let inflight=0,issued=0,finished=0,recapture=false;
 let total=jobs.length+queue.length;
 // mirrors.js guardGlass already compiles the shared lens preview at
 // target discovery. Calling its scene hooks here would change lens state.
 // Resolves once every program of these meshes' materials has linked. compileAsync alone (r170) asks
 // each material's current program, and the next picture sets that back to the screen's: a mirror's or
 // the probe's program then counts as ready while it links, and its first draw stops the page.
 const linked=meshes=>new Promise(done=>{
  const left=new Set();
  for(const m of meshes)for(const mat of [m.material,m.customDepthMaterial].flat())if(mat)
   for(const p of renderer.properties?.get(mat).programs?.values()??[])left.add(p);
  const poll=()=>{
   for(const p of left)if(!info.programs?.includes(p)||p.isReady())left.delete(p);
   left.size?setTimeout(poll,10):done();
  };
  poll();
 });
 // Parts that arrive after the title (the hills' cut banks on Low) are held out of every picture until their
 // programs, shadow ones included, have linked and their buffers are in. Drawn at once they stopped the page for seconds.
 const held=[];
 function hold(unit){
  const h={unit,masks:unit.meshes.map(m=>[m,m.layers.mask||1]),depth:false};
  for(const m of unit.meshes)m.layers.mask=0;
  held.push(h);
  const done=()=>{h.depth=true;};
  shadowJobs(target,unit.object).done.then(done,done);
 }
 function release(){
  for(let i=held.length;i--;){
   const h=held[i];
   if(!h.depth||pending.some(j=>j.unit===h.unit&&j.variant<2&&j.state<2)||queue.some(q=>q.unit===h.unit&&q.state<2))continue;
   for(const [m,mask] of h.masks)m.layers.mask=mask;
   held.splice(i,1);
  }
 }
 // Compile a batch of jobs that share a target variant.
 function compile(batch){
  const {variant}=batch[0];
  const before=count(),env=scene.environment,previous=renderer.getRenderTarget();
  renderer.setRenderTarget(variant?target:null);
  scene.environment=variant===2?bareSky(renderer,control.settings.probe):environment();
  const root={traverse(f){for(const j of batch)for(const m of j.unit.compileMeshes??j.unit.meshes)f(m);},traverseVisible(){}};
  let promise;
  try{
   if(parallel)promise=renderer.compileAsync(root,camera,scene);
   else renderer.compile(root,camera,scene);
   // High and Medium, whose start waits long enough for it. On Low and Potato the mirrors would stay empty for
   // some 12 s more after a start that ran out of time: there only for the probe's six sides and for held parts.
   if(promise&&(variant===2||/^(high|medium)$/.test(control.tier)||batch.some(j=>held.some(h=>h.unit===j.unit))))promise=Promise.all([promise,linked(batch.flatMap(j=>j.unit.compileMeshes??j.unit.meshes))]);
  }
  finally{
   renderer.setRenderTarget(previous);
   scene.environment=env;
  }
  for(const j of batch)j.state=1;
  inflight++;issued+=batch.length;
  const settle=()=>{for(const j of batch){j.state=2;if(j.variant===0)j.unit.screen=true;}if(variant)firstDraws(batch);finished+=batch.length;inflight--;};
  // Without KHR_parallel_shader_compile there is nothing to wait for: the
  // driver links on first use either way (and compileAsync would only
  // resolve between tasks, which stepped test frames do not give it).
  if(!parallel)settle();else promise.then(settle);
  return tally(before);
 }
 // The mirrors and the probe draw most shaders for the first time while
 // driving, and a phone's driver finishes a shader only then. Draw each once
 // beforehand like an upload, one triangle with the same vertex layout, into
 // a pixel of the same kind as the mirrors' or the probe's.
 const drawnOnce=new Set(),pixels=[];
 function pixel(variant){
  const type=variant===2?T.HalfFloatType:target.texture.type,samples=variant===2?0:target.samples;
  const old=pixels[variant];
  if(old&&old.texture.type===type&&old.samples===samples)return old;
  old?.dispose();
  return pixels[variant]=new T.WebGLRenderTarget(1,1,{type,samples,colorSpace:target.texture.colorSpace});
 }
 function firstDraws(batch){
  for(const {unit,variant,need} of batch)for(const m of unit.compileMeshes??unit.meshes){
   const g=m.geometry,all=Object.entries(g?.attributes??{});
   if(!m.isMesh||m.isBatchedMesh||m.isInstancedMesh||m.isSkinnedMesh||Array.isArray(m.material)||g.isInstancedBufferGeometry||
      !g.attributes.position||all.some(([,a])=>!a.array||a.isInterleavedBufferAttribute||a.count<3))continue;
   const key=[variant,m.material.uuid,!!g.index,...all.map(([k,a])=>k+a.itemSize+a.normalized+a.array.constructor.name)].join();
   if(drawnOnce.has(key))continue;
   drawnOnce.add(key);
   const tiny=new T.BufferGeometry();
   for(const [k,a] of all){
    const b=new T.BufferAttribute(new a.array.constructor(a.itemSize*3),a.itemSize,a.normalized);
    b.gpuType=a.gpuType;tiny.setAttribute(k,b);
   }
   if(g.index)tiny.setIndex(new T.BufferAttribute(new g.index.array.constructor([0,1,2]),1));
   const standIn=new T.Mesh(tiny,m.material);
   standIn.receiveShadow=m.receiveShadow;
   queue.push({unit:{object:standIn,meshes:[standIn],kind:'first',up:[],screen:true},meshes:[standIn],standIn,to:variant,box:null,
    span:variant===1?unit.off:unit.probe,need,state:0});
   total++;
  }
  queue.sort((a,b)=>a.need-b.need);
 }
 // Upload: one draw of only these objects into a 1×1 pixel of the canvas,
 // no shadow pass, culling suspended. Flora batches draw no instances.
 const textures=new Set();
 function upload(list){
  const before=count(),to=list[0].to;
  const saved=[];
  const keep=(o,k,v)=>{saved.push(o,k,o[k]);o[k]=v;};
  // Expose only paths to the requested meshes. Re-enabling a car or
  // road group with its other children still visible used to submit
  // those siblings again for every individual upload under the group.
  const paths=new Set([scene]);
  for(const q of list)for(const m of q.meshes){
   for(let p=m.parent;p&&!paths.has(p);p=p.parent)paths.add(p);
  }
  for(const p of paths){
   if(p.isLOD)keep(p,'autoUpdate',false);
   for(const c of p.children)if(!c.isLight)keep(c,'visible',paths.has(c));
  }
  for(const q of list){
   if(q.flora)keep(q.flora.userData,'warm',true);
   for(const m of q.meshes){
    keep(m,'visible',true);keep(m,'frustumCulled',false);
    if(!m.layers.mask)keep(m.layers,'mask',1);
    // Scissoring saves fragments, not vertices. Three uploads whole
    // buffers independently of drawRange. Exercise the binding with
    // one primitive and one instance, preserving multi-material groups.
    const g=m.geometry;
    if(g&&!m.isBatchedMesh&&!Array.isArray(m.material)){
     keep(g.drawRange,'start',0);
     keep(g.drawRange,'count',m.isPoints?1:m.isLine?2:3);
    }
    if(m.isInstancedMesh)keep(m,'count',Math.min(1,m.count));
    if(g?.isInstancedBufferGeometry)keep(g,'instanceCount',1);
    // A batch's instance tables upload on its first real draw (version 0
    // until then): upload them now as they are.
    if(m.isBatchedMesh)for(const k of ['_matricesTexture','_indirectTexture','_colorsTexture']){
     const t=m[k];
     if(t&&!textures.has(t)){textures.add(t);if(t.version===0)t.needsUpdate=true;renderer.initTexture(t);}
    }
    // Textures on the material and in its compiled uniforms (custom
    // uniforms added in onBeforeCompile, such as relief and town maps).
    for(const mat of [].concat(m.material??[],m.customDepthMaterial??[])){
     const uniforms=renderer.properties.get(mat).uniforms??{};
     for(const v of [...Object.values(mat),...Object.values(uniforms).flatMap(u=>[].concat(u?.value))]){
      if(v?.isTexture&&!v.isRenderTargetTexture&&!textures.has(v)){textures.add(v);renderer.initTexture(v);}
     }
    }
   }
  }
  const shadow=renderer.shadowMap,auto=shadow.autoUpdate,needs=shadow.needsUpdate;
  const scissor=renderer.getScissorTest(),area=renderer.getScissor(new T.Vector4()),previous=renderer.getRenderTarget();
  if(to===2)keep(scene,'environment',bareSky(renderer,control.settings.probe));
  world?.suspend(true);stats&&(stats.paused=true);
  try{
   shadow.autoUpdate=false;shadow.needsUpdate=false;
   for(const q of list)if(q.standIn)scene.add(q.standIn);
   renderer.setRenderTarget(to?pixel(to):null);renderer.setScissorTest(true);renderer.setScissor(0,0,1,1);
   renderer.render(scene,camera);
  }finally{
   for(const q of list)if(q.standIn){scene.remove(q.standIn);if(to)q.standIn.geometry.dispose();}
   renderer.setScissorTest(scissor);renderer.setScissor(area);renderer.setRenderTarget(previous);
   shadow.autoUpdate=auto;shadow.needsUpdate=needs;
   world?.suspend(false);stats&&(stats.paused=false);
   for(let i=saved.length-3;i>=0;i-=3)saved[i][saved[i+1]]=saved[i+2];
  }
  for(const q of list)q.state=2;
  finished+=list.length;
  tally(before);
 }
 const station=s=>Math.max(0,Math.min(S.length-1,Math.round(s/10)));
 // Keep completed and in-flight jobs on tier changes. In Three r170
 // CubeRenderTarget.setSize resizes the capture, but PMREMGenerator reads
 // texture.image[0].width, fixed at construction, and reuses its atlas.
 // envMapCubeUVHeight therefore stays constant. configure() still requests
 // a fresh capture. Revisit this if replacing the probe texture itself.
 const scheduling={titleUploads:0,batches:0,uploads:0,compileMs:0,uploadMs:0,focusYields:0};
 let focus,interactiveUntil=0;
 const report={title:0,titlePrograms:0,first:0,all:0,compile:0,queue:scheduling};
 // Three r170 retains the completed top-level render list. Course culling
 // can skip a listed mesh or substitute a compact index after listing.
 // Keep explicit warm draws for these, partial groups, LODs, instance
 // tables, empty ranges and objects with separate depth textures.
 function reuseTitleUploads(){
  const list=renderer.renderLists?.get(scene,0);
  if(!list||renderer.getRenderTarget())return;
  const drawn=new Set();
  for(const items of [list.opaque,list.transmissive,list.transparent]){
   for(const {object:o,geometry:g,material:m} of items){
    if(world?.canReuseIndex&&!world.canReuseIndex(o,g.index))continue;
    if(o.isMesh&&!o.isBatchedMesh&&!o.isInstancedMesh&&!g.isInstancedBufferGeometry&&
       g.drawRange.count>0&&o.material===m&&(!o.customDepthMaterial||o.userData.steadyDepth))drawn.add(o);
   }
  }
  queue=queue.filter(q=>{
   if(q.meshes.length!==1||q.unit.object!==q.meshes[0]||!drawn.has(q.unit.object))return true;
   scheduling.titleUploads++;
   finished++;
   return false;
  });
 }
 const t0=performance.now();
 let done=false,expecting=0;
 const warm={
  created,report,units,
  // merge-perf: objects main builds after the load (the hills' rock-cut
  // face, cut-bank skin, bank flora and far cover, Tools/course-relief.js
  // defer) are not in the scene when the warmer is made. rescan() adds
  // every scene object it does not know yet; expect(promise) keeps ready()
  // false until the promise settles, so the countdown waits for them.
  rescan(){
   const known=new Set(units.map(u=>u.object)),before=units.length,uploadsBefore=uploads.length;
   const inside=o=>{for(let p=o;p;p=p.parent)if(known.has(p))return true;return false;};
   const fresh=(o,inRoad)=>{
    for(const c of o.children){
     if(c.isLight||c.isCamera||inside(c))continue;
     if(c===road){fresh(c,true);continue;}
     if(c.isLOD||c.chunks||c.isMesh||c.isLine||c.isPoints||c.isSprite)add(c,inRoad);
     else fresh(c,inRoad);
    }
   };
   fresh(scene,false);
   for(const c of road.children)tops.add(c);
   const added=units.slice(before);
   for(const u of added)unitSpans(u);
   const ups=uploads.slice(uploadsBefore);
   for(const up of ups)uploadSpan(up);
   const more=jobsOf(added),q=ups.filter(u=>u.span).map(u=>({...u,need:0,state:0}));
   jobs.push(...more);pending.push(...more);queue.push(...q);
   total+=more.length+q.length;
   if(more.length||q.length){done=false;at=-1;report.all=0;}
   if(report.title)added.forEach(hold);
   else for(const u of added)for(const m of u.meshes)m.layers.mask||=1;
   return added.length;
  },
  expect(promise){
   expecting++;
   const settle=()=>{expecting--;world?.adopt?.();warm.rescan();};
   Promise.resolve(promise).then(settle,settle);
  },
  get jobs(){return jobs;},
  // Only crossing the Potato boundary changes program keys. Compile one
  // representative of each material/layout for the screen, mirrors and
  // environment-free cube faces. The regular route queue remains valid.
  presetSteps(probe){
   const steps=[];
   if(control.settings.dynamicShadows!==false)steps.push(async frame=>{
    const first=info.programs.length;
    await shadowJobs(probe).done;
    await reflect(first,frame);
   });
   async function reflect(first,frame){
    // Three defers uniform/attribute reflection to first use. Read it
    // only after linking, in small slices, before the first real draw.
    let start=performance.now();
    for(const program of info.programs.slice(first)){
     while(!program.isReady())await frame();
     program.getUniforms();
     if(performance.now()-start>4){await frame();start=performance.now();}
    }
   }
   for(const variant of [2,1,0]){
    steps.push(async frame=>{
     // Listed only now, with the new level's meshes and materials in place (the wheels change theirs).
     const seen=new Set(),list=[];
     for(const u of units){
      if(variant&&(u.object.userData.mirror===false||u.up.some(o=>o.userData.mirror===false)))continue;
      if(variant===2&&world.probeHidden.some(o=>o===u.object||u.up.includes(o)))continue;
      for(const m of u.compileMeshes??u.meshes){
       const key=[Array.isArray(m.material)?m.material.map(x=>x.id).join():m.material.id,
        m.type,!!m.isBatchedMesh,!!m._colorsTexture,!!m.isInstancedMesh,!!m.instanceColor,
        !!m.isSkinnedMesh,!!m.geometry.attributes.color,!!m.geometry.attributes.tangent].join('/');
       if(!seen.has(key)){seen.add(key);list.push(m);}
      }
     }
     const first=info.programs.length;
     let start=performance.now();
     const waits=[];
     for(let i=0;i<list.length;i+=6){
      const batch=list.slice(i,i+6),env=scene.environment;
      const root={traverse(f){for(const m of batch)f(m);},traverseVisible(){}};
      // The cube is already allocated and linear, just like the mirror
      // target. Leave mirrors unallocated until cockpit actually uses them.
      renderer.setRenderTarget(variant?probe:null);
      scene.environment=variant===2?bareSky(renderer,probe.width):environment();
      try{waits.push(renderer.compileAsync(root,camera,scene));}
      finally{renderer.setRenderTarget(null);scene.environment=env;}
      if(waits.length>=8)await waits.shift();
      if(performance.now()-start>4){await frame();start=performance.now();}
     }
     await Promise.all(waits);
     await reflect(first,frame);
    });
   }
   return steps;
  },
  // compileAsync links shaders but does not bind their vertex layouts.
  // Cube faces miss the car and use linear-output programs for scenery.
  // Prepare only the display bindings in the paused camera's frustum.
  async presetView(frame){
   const sample=new T.Scene(),meshes=[];
   sample.matrixWorldAutoUpdate=false;
   sample.environment=scene.environment;
   sample.environmentIntensity=scene.environmentIntensity;
   sample.fog=scene.fog;
   await frame();
   world.select(camera,null);
   const frustum=new T.Frustum().setFromProjectionMatrix(
    new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
   scene.traverseVisible(o=>{
    if(o.isLight)sample.children.push(o);
    if(o.isMesh&&o.layers.test(camera.layers)&&(!o.frustumCulled||frustum.intersectsObject(o)))meshes.push(o);
   });
   const lights=sample.children.length;
   // The same r170 display-target path as finite.js. A normal offscreen
   // target would prepare mirror programs and touch the wrong bindings.
   const pixel=new T.WebGLRenderTarget(1,1,{colorSpace:renderer.outputColorSpace});
   pixel.isXRRenderTarget=true;
   try{
    for(let i=0;i<meshes.length;i+=16){
     await frame();
     sample.children.length=lights;
     sample.children.push(...meshes.slice(i,i+16));
     const shadow=renderer.shadowMap,needs=shadow.needsUpdate;
     const previous=renderer.getRenderTarget();
     shadow.needsUpdate=false;
     try{renderer.setRenderTarget(pixel);renderer.render(sample,camera);}
     finally{renderer.setRenderTarget(previous);shadow.needsUpdate=needs;}
    }
   }finally{pixel.dispose();}
  },
  // Programs created on demand (not by the warmer) since `from` (a count).
  strangers(from=0){return (info.programs??[]).slice(from).filter(p=>!mine.has(p.id)).map(p=>p.name||p.cacheKey.slice(0,60));},
  get done(){return done;},
  // The full sky probe is still to be captured (play.js start gate).
  get recapture(){return recapture;},
  get progress(){return total?finished/total:1;},
  // Everything within `metres` ahead of the car, this light state and camera.
  ready(metres=1000){
   if(expecting)return false;
   if(done)return true;
   for(const j of pending)if(j.stage===0&&j.need<=metres&&j.state<2)return false;
   for(const q of queue)if(q.need<=metres&&q.state<2)return false;
   return true;
  },
  // The mirrors' and probe's offscreen programs (variant 1) for everything
  // within `metres` of the car, in this light state: play.js holds the
  // mirror refreshes until then, so a mirror never compiles on demand.
  offReady(metres=300){
   if(done)return true;
   // A part still held back is in no mirror either.
   for(const j of pending)if(j.variant===1&&j.need<=metres&&j.state<2&&!held.some(h=>h.unit===j.unit))return false;
   return true;
  },
  get held(){return held.length;},
  // How much of what ready() waits for is still to do: the loading bar's last stretch.
  left(metres=1000){
   if(done&&!expecting)return 0;
   let n=expecting*20;
   for(const j of pending)if(j.stage===0&&j.need<=metres&&j.state<2)n++;
   for(const q of queue)if(q.need<=metres&&q.state<2)n++;
   return n;
  },
  // The programs a full capture of the sky probe draws with at station s: play.js holds the capture until then.
  probeReady(s){
   if(done)return true;
   const c=station(s);
   // A restart from less than 200 m away keeps the old plan, where the start area is behind the car: ask again.
   if(at<0||Math.abs(c-at)>20||pending.some(j=>j.stage===1&&j.state<2&&j.need>0&&ahead(j.unit.probe,c)===0))plan(c);
   return !pending.some(j=>j.stage===1&&j.need===0&&j.state<2);
  },
  // Before the first frame: what the title view at the grid draws.
  // Before the first frame. `capture` draws the sky probe at the grid;
  // `poses` are the title orbit's camera positions and aims at the grid.
  async title(s,{capture,progress,poses=[],fov=38,aspect=16/9,hidden=[],later=[]}={}){
   plan(station(s));
   const t=performance.now(),before=info.programs?.length??0;
   const wait=batch=>new Promise(r=>{const poll=()=>batch.every(j=>j.state===2)?r():setTimeout(poll,10);poll();});
   // 1. A first sky probe from the sky, sea and ground alone (their
   //    no-environment programs), so the screen programs below are built
   //    with the probe bound as they will be drawn. The full capture
   //    follows once the rest of its programs are ready.
   const shown=u=>u.object.visible&&u.up.every(a=>a.visible)&&!hidden.some(o=>u.object===o||u.up.includes(o));
   const cheap=new Set(units.filter(u=>shown(u)&&(u.kind==='always'||u.object.name==='Mainland')));
   const probeBatch=pending.filter(j=>j.stage===1&&j.need===0&&cheap.has(j.unit));
   if(probeBatch.length)report.titleProbe=compile(probeBatch);
   // A slow frame makes the outcrop render callback build all remaining
   // relief synchronously. Finish while the probe links instead, before
   // choosing title programs, so bank plants join the same warm pass.
   const relief=road.userData.relief;
   if(control.tier==='high'&&relief?.finish&&!relief.meshes[1]){
    const start=performance.now();
    relief.finish();
    if(warm.rescan())plan(station(s));
    scheduling.reliefMs=performance.now()-start;
   }
   if(probeBatch.length)await wait(probeBatch);
   only([...cheap],()=>capture());
   recapture=true;
   // 2. What the title orbit can see: every unit inside one of its view
   //    frusta and within main-pass reach (Tools/trial.js orbit()).
   const cam=new T.PerspectiveCamera(fov,aspect,camera.near,camera.far),frustum=new T.Frustum(),m=new T.Matrix4(),b3=new T.Box3();
   const frusta=poses.map(([from,to])=>{cam.position.set(...from);cam.lookAt(...to);cam.updateMatrixWorld();
    return new T.Frustum().setFromProjectionMatrix(m.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));});
   const s0=control.settings,eye=new T.Vector3();
   const seen=u=>{
    if(later.some(o=>u.object===o||u.up.includes(o)))return false;
    if(!u.box||u.kind==='flora'||u.meshes.some(x=>x.frustumCulled===false))return true;
    b3.min.set(u.box[0],u.box[1],u.box[2]);b3.max.set(u.box[3],u.box[4],u.box[5]);
    const reach=limitOf('main',u.kind,s0);
    return poses.some(([from],k)=>frusta[k].intersectsBox(b3)&&b3.distanceToPoint(eye.set(...from))<reach);
   };
   const screenBatch=pending.filter(j=>j.stage===0&&j.variant===0&&j.need===0&&(!poses.length||seen(j.unit)));
   // Pipeline a bounded number of groups. Waiting for each group in
   // turn serialised independent links and incurred a poll per group.
   // Yield even without parallel compile so Boot can paint its progress.
   report.titleScreen=0;
   const groups=[];
   let slice=performance.now();
   for(let k=0;k<screenBatch.length;k+=TITLE_GROUP){
    const group=screenBatch.slice(k,k+TITLE_GROUP);
    report.titleScreen+=compile(group);
    if(parallel){
     groups.push(group);
     if(groups.length===MAX_INFLIGHT)await wait(groups.shift());
    }
    progress?.((k+group.length)/screenBatch.length);
    if(performance.now()-slice>16){
     await (globalThis.scheduler?.yield?.()??new Promise(r=>setTimeout(r,0)));
     slice=performance.now();
    }
   }
   await wait(screenBatch);
   // Parts can arrive (rescan) during the waits above and clear `at`.
   const here=S[station(s)];
   report.titleNames=[...new Set(screenBatch.flatMap(j=>j.unit.meshes.flatMap(x=>[].concat(x.material).map(m=>m.name+'|'+j.unit.kind+'|'+(j.unit.box?Math.round(Math.hypot((j.unit.box[0]+j.unit.box[3])/2-here[0],(j.unit.box[2]+j.unit.box[5])/2-here[2])):'-')))))];
   // 3. Shadow-depth programs for every caster kind.
   const depth=shadowJobs();
   report.titleShadow=depth.made;
   await depth.done;
   report.titlePrograms=(info.programs?.length??0)-before;
   report.title=performance.now()-t;
   report.compile+=report.title;
  },
  // The first plant draw binds the renderer used in flora's MSAA key.
  // Prime just its shared materials for mirrors and probes.
  // No second scene draw or shadow pass. Keep the queue's accounting.
  floraVariants(){
   const t=performance.now(),before=count();
   reuseTitleUploads();
   focus=globalThis.document?.activeElement;
   const flora=pending.filter(j=>j.state===0&&j.unit.kind==='flora');
   for(let variant=0;variant<VARIANTS.length;variant++){
    const batch=flora.filter(j=>j.variant===variant);
    if(batch.length)compile(batch);
   }
   report.floraPrograms=count()[0]-before[0];
   report.flora=performance.now()-t;
   report.compile+=report.flora;
  },
  // Once per frame outside any render pass. `phase` 'title' on the menu,
  // 'gate' while a countdown waits for the start to be ready (play.js start
  // gate: nothing on screen moves, on /play the loading screen is still up,
  // so the warm-up takes most of the frame), 'drive' otherwise, the count
  // itself included.
  frame(s,phase='title'){
   if(held.length)release();
   if(done)return;
   // Performance round 4: strictly budgeted. Nothing while the tab is
   // hidden; nothing on a frame after one that took over 20 ms (back off
   // while the machine is busy); without KHR_parallel_shader_compile (D3D
   // in some setups, software GL) one program per frame, since each link
   // blocks the GPU process; with it, at most MAX_INFLIGHT batches queued
   // in the driver at once, so its compiler threads do not take the whole
   // machine.
   if(typeof document!=='undefined'&&document.hidden)return;
   const now=performance.now(),gap=now-(warm.lastFrame??now);warm.lastFrame=now;
   // Some renderers take seconds per draw but report an ordinary GPU
   // name. At one link and one upload per draw the grid never warms.
   // Batch on persistently slow menus only, never on a single bad frame
   // or after release. Keep a time limit even when links are synchronous.
   // Leave the frame showing a menu selection free of background GL
   // submissions. Focus also covers pad navigation. Countdown and drive
   // never inherit this budget, even on a quick Start.
   const menu=phase==='title'&&control.tier==='high'&&globalThis.document?.body?.dataset.trial==='menu';
   const next=menu?document.activeElement:null;
   const changed=menu&&focus&&next!==focus;
   focus=next;
   if(changed){
    interactiveUntil=now+2000;
    scheduling.focusYields++;
    warm.slow=false;
    return;
   }
   const interactive=menu&&now<interactiveUntil;
   const slow=phase==='title'&&!interactive&&gap>250;
   const batchSlow=slow&&warm.slow;
   warm.slow=slow;
   const gate=phase==='gate';
   if(!gate&&!batchSlow&&gap>20&&gap<1000&&!warm.backedOff){warm.backedOff=true;warm.skipped=(warm.skipped??0)+1;return;}
   warm.backedOff=false;
   const c=station(s);
   if(at<0||Math.abs(c-at)>20)plan(c);
   const t=performance.now(),budget=interactive?2:batchSlow?16:gate?14:phase==='drive'?2.5:6;
   const cap=batchSlow?8:parallel?(gate?16:phase==='drive'?2:6):gate?3:1,size=parallel?8:1,queued=gate?MAX_INFLIGHT*2:MAX_INFLIGHT;
   // A program-count cap alone allows hundreds of cache hits. Each
   // still traverses the scene for lights and changes render targets.
   const batchLimit=interactive?8:Infinity;
   // Link limits depend on parallel compilation. Buffer uploads do
   // not. Amortise the scene traversal over small units even without
   // KHR, but leave a large mesh or a whole LOD its own frame.
   const uploadLimit=interactive?1:batchSlow?32:gate?24:6;
   let made=0;
   pending=pending.filter(j=>j.state===0||j.state===1);
   for(let i=0,n=0;i<pending.length&&n<batchLimit&&made<cap&&inflight<queued&&performance.now()-t<budget;){
    if(pending[i].state!==0){i++;continue;}
    const head=pending[i],batch=[];
    for(;i<pending.length&&batch.length<size;i++){
     const j=pending[i];
     if(j.state!==0)continue;
     if(j.variant!==head.variant)break;
     batch.push(j);
    }
    made+=compile(batch);
    scheduling.batches++;n++;
   }
   const compiled=performance.now();
   scheduling.compileMs+=compiled-t;
   queue=queue.filter(q=>q.state===0);
   const ready=[],deadline=(batchSlow?performance.now():t+budget)+(interactive?0:4);
   let vertices=0;
   for(const q of queue){
    if(ready.length>=uploadLimit||performance.now()>deadline||ready.length&&(ready[0].to!==q.to||q.to&&phase==='drive'))break;
    if(!q.unit.screen){
     if(q.need>0)break;
     continue;
    }
    // sharedBatch reuses one geometry per band. Flora uploads
    // submit no instances, so count tables against the unit cap,
    // not the template's vertex count on every single chunk.
    if(!batchSlow&&!gate&&!q.flora){
     for(const m of q.meshes)vertices+=m.geometry?.attributes.position?.count??0;
     if(ready.length&&(vertices>16000||q.meshes.length>1))break;
    }
    ready.push(q);
    if(!batchSlow&&!gate&&(vertices>16000||q.meshes.length>1))break;
   }
   if(ready.length)upload(ready);
   scheduling.uploads+=ready.length;
   scheduling.uploadMs+=performance.now()-compiled;
   report.compile+=performance.now()-t;
   report.worst=Math.max(report.worst??0,performance.now()-t);
   if(!report.first&&warm.ready(1000))report.first=performance.now();
   // The full sky probe, once every program it draws with is ready.
   if(recapture&&!pending.some(j=>j.stage===1&&j.need===0&&j.state<2)){recapture=false;refresh?.();}
   if(!pending.length&&!queue.length&&!inflight){done=true;report.all=performance.now();report.compileAll=performance.now()-t0;}
  },
  text(){
   const n=info.programs?.length??0;
   return `warm-up (${parallel?'parallel compile':'no parallel compile'}): title ${report.titlePrograms} programs in ${(report.title/1e3).toFixed(2)} s; background compile and upload calls ${((report.compile-report.title)/1e3).toFixed(2)} s on the main thread (worst frame ${(report.worst??0).toFixed(0)} ms); first km ${report.first?(report.first/1e3).toFixed(1)+' s':'pending'}; all ${report.all?(report.all/1e3).toFixed(1)+' s':Math.round(100*warm.progress)+'%'}; ${n} programs, ${created.programs} by the warmer`;
  }
 };
 // Shadow-depth programs, compiled like the rest (compileAsync) on stand-ins:
 // each caster kind with its depth material set up as three's shadow map
 // sets it before a depth draw (side, alpha map and test, map; quality.js
 // steadyShadows clears the map of opaque casters), drawn into a target.
 const FLIP={[T.FrontSide]:T.BackSide,[T.BackSide]:T.FrontSide,[T.DoubleSide]:T.DoubleSide};
 // Three draws depth with an empty scene (no fog, no environment) but the
 // real scene's lights.
 const bare={isScene:true,fog:null,environment:null,traverseVisible:f=>scene.traverseVisible(f)};
 function shadowJobs(offscreen=target,root=scene){
  const stand=[],seen=new Set();
  root.traverse(o=>{
   if(!o.isMesh||!o.castShadow||!o.customDepthMaterial)return;
   const m=Array.isArray(o.material)?o.material[0]:o.material,D=o.customDepthMaterial;
   const side=m.shadowSide??FLIP[m.side],clear=o.userData.steadyDepth&&!(m.alphaTest>0);
   const key=[D.uuid,side,clear?0:!!m.map,!!m.alphaMap,m.alphaTest>0,!!o.isInstancedMesh,!!o.isBatchedMesh,!!o.instanceColor,!!o._colorsTexture,!!o.isSkinnedMesh,!!o.geometry.morphAttributes?.position].join();
   if(seen.has(key))return;
   seen.add(key);
   stand.push({o,m,D,side,clear});
  });
  const before=count(),previous=renderer.getRenderTarget(),env=scene.environment;
  const groups=new Map();
  for(const x of stand){if(!groups.has(x.D))groups.set(x.D,[]);groups.get(x.D).push(x);}
  const waits=[];
  renderer.setRenderTarget(offscreen);
  try{
   // One depth material takes one state per compile call.
   for(const list of groups.values())for(const x of list){
    const {o,m,D}=x;
    D.side=x.side;D.alphaMap=x.clear?null:m.alphaMap;D.alphaTest=m.alphaTest;D.map=x.clear?null:m.map;
    const f=Object.create(o);f.material=D;
    waits.push(renderer.compileAsync({traverse(cb){cb(f);},traverseVisible(){}},camera,bare));
    if(root!==scene&&parallel)waits.push(linked([{material:D}]));
   }
  }finally{renderer.setRenderTarget(previous);scene.environment=env;}
  const made=tally(before);
  return {made,done:Promise.all(waits)};
 }
 // Show only these units (and the lights) for one call.
 function only(list,fn){
  const saved=[];
  const keep=(o,k,v)=>{saved.push(o,k,o[k]);o[k]=v;};
  for(const t of tops)keep(t,'visible',false);
  for(const u of list){for(const a of u.up)keep(a,'visible',true);keep(u.object,'visible',true);}
  world?.suspend(true);
  try{fn();}finally{world?.suspend(false);for(let i=saved.length-3;i>=0;i-=3)saved[i][saved[i+1]]=saved[i+2];}
 }
 return warm;
}

// The loading bar carries on over the title as a thin red strip along the
// bottom edge while the background warm-up runs (Tools/player.html
// #load-strip, in the loading screen's block); it stays lit, a little
// taller, while the countdown (or the benchmark) waits for the first
// kilometre, and fades out when the warm-up is done. Monotonic.
export function warmBar(){
 let line=document.getElementById('load-strip');
 if(!line){
  line=document.createElement('div');line.id='load-strip';
  line.style.cssText='position:fixed;left:0;bottom:0;height:2px;width:100%;transform-origin:0 50%;transform:scaleX(0);background:#ff3b2f;z-index:6;pointer-events:none;transition:transform .5s linear,opacity .6s';
  document.body.append(line);
 }
 let shown=-1,held=false;
 return {
  set(fraction){
   const k=Math.max(shown,Math.round(fraction*200)/200);
   if(k===shown)return;
   shown=k;
   line.style.transform=`scaleX(${k})`;
   line.style.opacity=k>=1?'0':'1';
  },
  hold(on){
   if(on===held)return;
   held=on;line.style.height=on?'3px':'2px';
  }
 };
}

// ---------------------------------------------------------------------------
// Sky-probe and main-view check (performance round 4: the owner's Mac drew
// the road and ground pure black while a PC drew them right). check(label)
// reads the probe's six faces back as RGBA floats and counts NaN, Inf
// and negative components, and samples three rows of the main
// view (just drawn, same task) for pure-black pixels; the result goes to
// window.report('probe', ...) and the console. With #probe the faces are
// also shown, tone-mapped, in a strip at the top left, refreshed every 5 s.
export function probeDoctor({renderer,probe,show=false}){
 const gl=renderer.getContext();
 let strip=null;
 if(show){
  strip=document.createElement('div');
  strip.style.cssText='position:fixed;left:8px;top:8px;z-index:9;display:flex;gap:4px;pointer-events:none;font:11px monospace;color:#fff;align-items:flex-end';
  document.body.append(strip);
 }
 // Each face read as RGBA/FLOAT, the pair WebGL2 guarantees for float
 // colour buffers (EXT_color_buffer_float), from three's framebuffer for it.
 function face(buf,n){
  let nonFinite=0,negative=0,sum=0;
  for(let k=0;k<buf.length;k++){
   const v=buf[k];
   if(!Number.isFinite(v))nonFinite++;
   else if(v<0)negative++;
   else if((k&3)!==3)sum+=v;
  }
  return {nonFinite,negative,mean:+(sum/(n*n*3)).toFixed(4),buf,n};
 }
 function preview(f,i){
  const c=document.createElement('canvas'),n=64;c.width=c.height=n;
  const x=c.getContext('2d'),img=x.createImageData(n,n),step=f.n/n;
  for(let j=0;j<n;j++)for(let i2=0;i2<n;i2++){
   const k=((Math.floor((n-1-j)*step))*f.n+Math.floor(i2*step))*4,o=(j*n+i2)*4;
   for(let ch=0;ch<3;ch++){const v=f.buf[k+ch];img.data[o+ch]=Number.isFinite(v)?255*Math.pow(Math.max(0,v)/(1+Math.max(0,v)),1/2.2):(ch===0?255:0);}
   img.data[o+3]=255;
  }
  x.putImageData(img,0,0);
  const w=document.createElement('div');w.append(c,document.createTextNode(` ${i}:${f.nonFinite}/${f.negative}`));w.style.cssText='display:flex;flex-direction:column';
  return w;
 }
 // Pure-black share of three rows across the lower half of the canvas.
 function blackRows(bytes){
  let black=0;
  for(let i=0;i<bytes.length;i+=4)if(bytes[i]+bytes[i+1]+bytes[i+2]===0)black++;
  return +(black*4/bytes.length).toFixed(3);
 }
 // Called after the final render with the canvas bound and no pack buffer.
 // Capture all nine regions now, before presentation or a tier change.
 // Only copy to JS after a single fence signals in a later task.
 const gpu=gpuName(renderer);
 return {
  check(label,{mainDrawn=false}={}){
   const n=probe.width,w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
   const faceBytes=n*n*16,rows=mainDrawn?3*w*4:0;
   const pack=gl.PIXEL_PACK_BUFFER,buffer=gl.createBuffer();
   let fence,polls=0;
   function finish(error){
    if(fence)gl.deleteSync(fence);
    if(buffer)gl.deleteBuffer(buffer);
    if(error){
     console.warn('probe readback failed',label,error);
     globalThis.report?.('probeError',{label,error:String(error)});
    }
   }
   function poll(){
    try{
     const status=gl.clientWaitSync(fence,0,0);
     if(status===gl.TIMEOUT_EXPIRED&&++polls<300)return setTimeout(poll,50);
     if(status!==gl.CONDITION_SATISFIED&&status!==gl.ALREADY_SIGNALED)return finish('fence');
     const bytes=new Uint8Array(6*faceBytes+rows);
     gl.bindBuffer(pack,buffer);
     try{gl.getBufferSubData(pack,0,bytes);}finally{gl.bindBuffer(pack,null);}
     const err=gl.getError();
     if(err)return finish('GL error 0x'+err.toString(16));
     const faces=Array.from({length:6},(_,i)=>face(new Float32Array(bytes.buffer,i*faceBytes,n*n*4),n));
     const result={label,size:n,nonFinite:faces.reduce((a,f)=>a+f.nonFinite,0),negative:faces.reduce((a,f)=>a+f.negative,0),
      faces:faces.map(({nonFinite,negative,mean})=>({nonFinite,negative,mean})),
      blackShareOfMainRows:rows?blackRows(bytes.subarray(6*faceBytes)):null,gpu};
     try{globalThis.report?.('probe',result);}catch{}
     console[result.nonFinite||result.negative?'warn':'info']('probe check ('+label+'): '+JSON.stringify(result));
     if(strip)strip.replaceChildren(...faces.map(preview),document.createTextNode(`main rows black ${result.blackShareOfMainRows}`));
    }catch(e){return finish(e);}
    finish();
   }
   try{
    if(!buffer)return finish('buffer');
    gl.getExtension('EXT_color_buffer_float');
    if(!renderer.properties.get(probe).__webglFramebuffer)renderer.initRenderTarget(probe);
    const fb=renderer.properties.get(probe).__webglFramebuffer;
    gl.bindBuffer(pack,buffer);
    try{
     gl.bufferData(pack,6*faceBytes+rows,gl.STREAM_READ);
     if(rows)for(const [i,f] of [.15,.3,.42].entries()){
      gl.readPixels(0,Math.floor(h*f),w,1,gl.RGBA,gl.UNSIGNED_BYTE,6*faceBytes+i*w*4);
     }
     for(let i=0;i<6;i++){
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb[i]);
      gl.readPixels(0,0,n,n,gl.RGBA,gl.FLOAT,i*faceBytes);
     }
    }finally{
     gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
     gl.bindBuffer(pack,null);
    }
    fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(!fence)return finish('sync');
    setTimeout(poll,16);
   }catch(e){finish(e);}
  }
 };
}
