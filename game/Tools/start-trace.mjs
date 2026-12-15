// Every frame of the start, with what each long one was doing.
//   node Tools/start-trace.mjs page.html out-prefix [play|title] [key=value ...]
// Options: gpu=1 (a real GPU through ANGLE/D3D11; default software GL), throttle=4 (CPU),
//   profile=1 (CDP sampling profiler and a trace: GPU process, GC), width, height,
//   wait=<ms on the title before Start>, shots=<prefix> (eight stills across the count and <prefix>-strip.jpg),
//   hash=chase (the page's own options: here, a run that starts in the chase camera).
// The page is served at /play (which skips the title) and at / (title, then Start), each from
// a fresh browser so no program is cached. Writes <out>-<path>.json: frames from page ready
// to 3 s after GO ([t, interval, callback ms, state, beat, GL calls this frame...]), long tasks
// with their scripts, GL program links, texture and buffer uploads per frame, audio and worker
// events, and for each frame over 34 ms the top functions and GPU-process slices inside it.
// Tests/clean-start.mjs imports traceStart() and asserts on its summary.
import fs from 'node:fs';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

let opt={},width=1920,height=1080,origin='';
// One traced start of `file` by `path` ('play' or 'title'): {summary, frames, keys}.
export async function traceStart(file,path,options={}){
 opt={...options};width=+(opt.width??1920);height=+(opt.height??1080);
 const html=fs.readFileSync(file);
 const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});r.end(html);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 origin='http://127.0.0.1:'+server.address().port;
 try{
  const result=await run(path);
  return {summary:analyse(result),frames:result.data.frames,keys:result.data.keys,marks:result.data.marks,out:opt.out};
 }finally{server.close();}
}

// In the page, before anything else runs.
function instrument(){
 const T={frames:[],gl:{},long:[],loaf:[],audio:[],workers:[],marks:[],links:[],blocked:[]};
 window.__trace=T;
 const now=()=>performance.now();
 // GL: calls and time on the main thread, per frame. Draws are only counted.
 const TIMED=['compileShader','linkProgram','getProgramParameter','getShaderParameter','getProgramInfoLog','getShaderInfoLog','getUniformLocation','getActiveUniform','getActiveAttrib',
  'texImage2D','texSubImage2D','texStorage2D','texImage3D','texSubImage3D','texStorage3D','compressedTexImage2D','compressedTexSubImage2D','generateMipmap','bufferData','bufferSubData',
  'readPixels','getError','clientWaitSync','finish','flush','getBufferSubData','checkFramebufferStatus','renderbufferStorageMultisample','blitFramebuffer','getSyncParameter','getQueryParameter'];
 const COUNTED=['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','drawRangeElements','useProgram','bindFramebuffer','clear'];
 const c=T.counts={};
 for(const k of [...TIMED,...COUNTED])c[k]=0;
 c.ms=0;c.linkMs=0;c.texMs=0;c.bufMs=0;c.bufBytes=0;c.texels=0;c.statusMs=0;
 for(const proto of [globalThis.WebGL2RenderingContext?.prototype,globalThis.WebGLRenderingContext?.prototype]){
  if(!proto)continue;
  for(const k of TIMED){
   const f=proto[k];if(typeof f!=='function')continue;
   proto[k]=function(...a){
    const t=now();
    try{return f.apply(this,a);}
    finally{
     const d=now()-t;c[k]++;c.ms+=d;
     if(k==='linkProgram'||k==='compileShader'){c.linkMs+=d;if(k==='linkProgram'){T.links.push(Math.round(t));try{a[0].__linked=t;}catch{}}}
     else if(k.startsWith('getProgram')||k.startsWith('getShader')||k==='getUniformLocation'||k.startsWith('getActive')){c.statusMs+=d;
      // A query that waited for the driver: which program, and how long after its link was requested.
      if(d>4&&k==='getProgramParameter'){let name='?';try{const src=this.getShaderSource(this.getAttachedShaders(a[0])[1])??'';
        name=(src.match(/#define SHADER_NAME (\S+)/)?.[1]??'?')+(/#define USE_ENVMAP/.test(src)?' env':'')+(/#define USE_SHADOWMAP/.test(src)?' shadow':'')+(/#define USE_INSTANCING/.test(src)?' inst':'')+(/#define USE_BATCHING/.test(src)?' batch':'')+(/#define USE_FOG/.test(src)?'':' nofog');}catch{}
       T.blocked.push([Math.round(t),+d.toFixed(1),name,a[0].__linked?Math.round(t-a[0].__linked):-1,a[1]]);}}
     else if(k.startsWith('tex')||k.startsWith('compressedTex')||k==='generateMipmap'){c.texMs+=d;
      // texImage2D(target, level, internal, w, h, ...) or (target, level, internal, format, type, source)
      if(k==='texImage2D'||k==='texStorage2D'){const w=k==='texStorage2D'?a[3]:a.length>=9?a[3]:(a[5]?.width??0),h=k==='texStorage2D'?a[4]:a.length>=9?a[4]:(a[5]?.height??0);c.texels+=(w*h)||0;}
      else if(k==='texSubImage2D'){const w=a.length>=9?a[4]:(a[6]?.width??0),h=a.length>=9?a[5]:(a[6]?.height??0);c.texels+=(w*h)||0;}
      else if(k==='texImage3D'||k==='texStorage3D'||k==='texSubImage3D')c.texels+=((k==='texSubImage3D'?a[5]*a[6]*a[7]:a[3]*a[4]*a[5]))||0;}
     else if(k.startsWith('buffer')){c.bufMs+=d;const x=a[1];c.bufBytes+=typeof x==='number'?x:(x?.byteLength??0);}
    }
   };
  }
  for(const k of COUNTED){const f=proto[k];if(typeof f!=='function')continue;proto[k]=function(...a){c[k]++;return f.apply(this,a);};}
 }
 // Audio: context start, resume, decodes.
 for(const name of ['AudioContext','webkitAudioContext']){
  const A=globalThis[name];if(!A)continue;
  const W=function(...a){const t=now(),x=new A(...a);T.audio.push(['context',Math.round(t),+(now()-t).toFixed(1),x.state]);
   x.addEventListener('statechange',()=>T.audio.push(['state '+x.state,Math.round(now()),0]));return x;};
  W.prototype=A.prototype;globalThis[name]=W;
  const dec=A.prototype.decodeAudioData;
  A.prototype.decodeAudioData=function(buf,...a){const t=now(),n=buf?.byteLength??0;const p=dec.call(this,buf,...a);
   Promise.resolve(p).then(()=>T.audio.push(['decoded',Math.round(t),+(now()-t).toFixed(1),n]),()=>{});return p;};
  const res=A.prototype.resume;
  A.prototype.resume=function(){const t=now();T.audio.push(['resume',Math.round(t),0,this.state]);return res.call(this);};
 }
 // Workers: every message back to the page.
 const RealWorker=globalThis.Worker;
 if(RealWorker)globalThis.Worker=class extends RealWorker{constructor(...a){super(...a);const born=now();T.workers.push(['start',Math.round(born),0]);
  this.addEventListener('message',e=>{const d=e.data;let bytes=0;try{for(const v of Object.values(d??{}))bytes+=v?.byteLength??v?.buffer?.byteLength??0;}catch{}
   T.workers.push(['message',Math.round(now()),bytes,Object.keys(d??{}).join(',')]);});}};
 try{new PerformanceObserver(l=>{for(const e of l.getEntries())T.long.push([Math.round(e.startTime),Math.round(e.duration)]);}).observe({type:'longtask',buffered:true});}catch{}
 try{new PerformanceObserver(l=>{for(const e of l.getEntries())T.loaf.push({start:Math.round(e.startTime),duration:Math.round(e.duration),render:Math.round(e.renderStart),style:Math.round(e.styleAndLayoutStart),blocking:Math.round(e.blockingDuration),
  scripts:(e.scripts??[]).map(s=>({name:(s.sourceFunctionName||s.invoker||'').slice(0,80),at:Math.round(s.startTime),ms:Math.round(s.duration),layout:Math.round(s.forcedStyleAndLayoutDuration)}))});}).observe({type:'long-animation-frame',buffered:true});}catch{}
 // Frames: the callback's own time and what the page was showing.
 const raf=window.requestAnimationFrame.bind(window);
 let last=0;const before={};
 const KEYS=['linkProgram','compileShader','texImage2D','texSubImage2D','texStorage2D','texStorage3D','texSubImage3D','generateMipmap','bufferData','bufferSubData','drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','bindFramebuffer','getProgramParameter','readPixels','clientWaitSync'];
 T.keys=['t','interval','callbackMs','late','state','beat','numeral','glMs','linkMs','texMs','bufMs','statusMs','bufBytes','texels',...KEYS,'heapMB','view'];
 // Several callbacks can share one frame (the game, a menu animation): one record per frame.
 let row=null;
 window.requestAnimationFrame=cb=>raf(t=>{
  const a=now();
  for(const k in c)before[k]=c[k];
  try{cb(t);}finally{
   const b=now(),d=k=>+(c[k]-before[k]).toFixed(2);
   let view=null;try{view=window.game?.trace?.().map(v=>+v.toFixed(5))??null;}catch{}
   const add=[d('ms'),d('linkMs'),d('texMs'),d('bufMs'),d('statusMs'),d('bufBytes'),d('texels'),...KEYS.map(d)];
   if(row&&row[0]===+t.toFixed(2)){row[2]=+(row[2]+b-a).toFixed(2);for(let i=0;i<add.length;i++)row[7+i]=+(row[7+i]+add[i]).toFixed(2);}
   else{T.frames.push(row=[+t.toFixed(2),last?+(t-last).toFixed(2):0,+(b-a).toFixed(2),+(a-t).toFixed(2),'',0,'',...add,0,null]);last=t;}
   const n=row.length;
   row[4]=document.body.dataset.trial??'';row[5]=window.game?.startBeat??0;row[6]=document.querySelector('#trial-lights:not(.off)')?.dataset.n??'';
   row[n-2]=performance.memory?+(performance.memory.usedJSHeapSize/1e6).toFixed(1):0;if(view)row[n-1]=view;
  }
 });
}

async function run(path){
 const args=opt.gpu?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']:
  ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--autoplay-policy=no-user-gesture-required'];
 const executablePath=process.env.CHROMIUM;
 // cache=<folder>: a profile kept between runs, so the second run finds the GPU program cache warm (no trace then).
 const kept=opt.cache?await chromium.launchPersistentContext(opt.cache,{executablePath,args,viewport:{width,height}}):null;
 const browser=kept?{close:()=>kept.close(),newBrowserCDPSession:null}:await chromium.launch({executablePath,args});
 if(kept)opt.profile='';
 try{
  const p=kept?await kept.newPage():await browser.newPage({viewport:{width,height}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-300));});
  p.setDefaultTimeout(+(opt.timeout??240000));
  await p.addInitScript(instrument);
  if(opt.settings)await p.addInitScript(s=>localStorage.setItem('vouliagmeni.settings.v1',s),opt.settings);
  const cdp=await p.context().newCDPSession(p);
  if(opt.throttle)await cdp.send('Emulation.setCPUThrottlingRate',{rate:+opt.throttle});
  const hash=opt.hash?'#'+opt.hash:'';
  let trace=null,profile=null;
  const startProfile=async()=>{
   if(!opt.profile)return;
   await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:500});await cdp.send('Profiler.start');
   const tracing=await browser.newBrowserCDPSession();
   const chunks=[];tracing.on('Tracing.dataCollected',e=>chunks.push(...e.value));
   await tracing.send('Tracing.start',{transferMode:'ReportEvents',traceConfig:{includedCategories:['gpu','gpu.angle','viz','v8','v8.gc','blink.user_timing','devtools.timeline','toplevel','disabled-by-default-devtools.timeline'],recordMode:'recordUntilFull'}});
   // The trace started after navigation: a mark gives its clock against performance.now().
   await p.evaluate(()=>{window.__trace.sync=performance.now();performance.mark('start-trace-sync');});
   trace={stop:async()=>{const done=new Promise(r=>tracing.once('Tracing.tracingComplete',r));await tracing.send('Tracing.end');await done;return chunks;}};
  };
  await p.goto(origin+(path==='play'?'/play':'/')+hash);
  if(path==='play'){
   // The profiler cannot start before the page exists; the load itself is not what is traced.
   await startProfile();
  }else{
   await p.waitForFunction(()=>document.body.dataset.ready==='1');
   await p.waitForTimeout(+(opt.wait??300));
   await startProfile();
   await p.evaluate(()=>{window.__trace.marks.push(['start pressed',Math.round(performance.now())]);});
   await p.keyboard.press('Enter');
  }
  if(opt.shots){
   // Eight stills across the count, taken as its clock passes each moment (the clock waits for a slow frame).
   const names=[];
   for(const left of [2.97,2.55,2.15,1.75,1.35,.95,.55,.1]){
    await p.waitForFunction(x=>{const c=window.game.count;return c.state!=='countdown'||c.open&&c.remaining<=x;},left,{polling:'raf'});
    const name=`${opt.shots}-${(3-left).toFixed(2)}.jpg`;
    await p.screenshot({path:name,type:'jpeg',quality:88});
    names.push(name);
   }
   // One strip, four across.
   const sheet=await p.context().newPage();
   const data=names.map(n=>'data:image/jpeg;base64,'+fs.readFileSync(n).toString('base64'));
   const strip=await sheet.evaluate(async({data,w,h})=>{
    const c=document.createElement('canvas'),k=.5;c.width=4*w*k;c.height=2*h*k;const x=c.getContext('2d');
    for(let i=0;i<data.length;i++){const img=new Image();img.src=data[i];await img.decode();x.drawImage(img,(i%4)*w*k,Math.floor(i/4)*h*k,w*k,h*k);}
    return c.toDataURL('image/jpeg',.9).split(',')[1];
   },{data,w:width,h:height});
   fs.writeFileSync(`${opt.shots}-strip.jpg`,Buffer.from(strip,'base64'));
   await sheet.close();
  }
  await p.waitForFunction(()=>document.body.dataset.trial==='running');
  await p.evaluate(()=>{window.__trace.marks.push(['go',Math.round(performance.now())]);window.__trace.cameraAtGo=document.body.dataset.camera;});
  // Drive off on GO, as a player does.
  await p.keyboard.down('w');
  await p.waitForTimeout(3200);
  await p.keyboard.up('w');
  let chunks=null,cpu=null;
  if(opt.profile){cpu=(await cdp.send('Profiler.stop')).profile;chunks=await trace.stop();}
  const data=await p.evaluate(()=>({...window.__trace,ready:window.loadTimes?.(),load:window.loadReport?.(),now:performance.now(),origin:performance.timeOrigin,
   gpu:(()=>{try{const g=document.createElement('canvas').getContext('webgl2'),e=g.getExtension('WEBGL_debug_renderer_info');return g.getParameter(e.UNMASKED_RENDERER_WEBGL);}catch{return '';}})(),
   tier:window.quality?.tier,programs:window.loadTimes?.().programs}));
  if(opt.raw&&cpu&&opt.out)fs.writeFileSync(`${opt.out}-${path}-cpu.json`,JSON.stringify(cpu));
  data.errors=errors;data.path=path;data.options=opt;data.size=[width,height];
  return {data,chunks,cpu};
 }finally{await browser.close();}
}

// Top self-time functions of the CPU profile in [from,to] (profile clock, µs).
function hot(cpu,from,to,n=6){
 const nodes=new Map(cpu.nodes.map(x=>[x.id,x]));
 const self=new Map();let t=cpu.startTime,total=0;
 for(let i=0;i<cpu.samples.length;i++){
  t+=cpu.timeDeltas[i];
  if(t<from||t>to)continue;
  const f=nodes.get(cpu.samples[i]).callFrame;
  if(f.functionName==='(idle)')continue;
  const dt=cpu.timeDeltas[i+1]??500;
  const key=(f.functionName||'(anonymous)')+':'+(f.lineNumber+1);
  self.set(key,(self.get(key)??0)+dt);total+=dt;
 }
 return {busyMs:+(total/1000).toFixed(1),top:[...self].sort((a,b)=>b[1]-a[1]).slice(0,n).map(([k,v])=>[k,+(v/1000).toFixed(1)])};
}
// Inclusive time per function a few levels below the frame callback, so a cause has a name.
function callers(cpu,from,to,n=8){
 const nodes=new Map(cpu.nodes.map(x=>[x.id,x])),parent=new Map();
 for(const x of cpu.nodes)for(const c of x.children??[])parent.set(c,x.id);
 const incl=new Map();let t=cpu.startTime;
 for(let i=0;i<cpu.samples.length;i++){
  t+=cpu.timeDeltas[i];
  if(t<from||t>to)continue;
  const dt=cpu.timeDeltas[i+1]??500,seen=new Set();
  for(let id=cpu.samples[i];id!=null;id=parent.get(id)){
   const f=nodes.get(id).callFrame;if(!f.functionName||f.functionName.startsWith('('))continue;
   const key=f.functionName+':'+(f.lineNumber+1);
   if(seen.has(key))continue;seen.add(key);incl.set(key,(incl.get(key)??0)+dt);
  }
 }
 return [...incl].sort((a,b)=>b[1]-a[1]).slice(0,n).map(([k,v])=>[k,+(v/1000).toFixed(1)]);
}

function analyse({data,chunks,cpu}){
 const F=data.frames,K=data.keys,ix=Object.fromEntries(K.map((k,i)=>[k,i]));
 // The gate (countdown state, clock not started), the count (first numeral to GO) and the first three seconds.
 const pressed=data.marks.find(m=>m[0]==='start pressed')?.[1]??0;
 const gateAt=F.findIndex(f=>f[0]>=pressed&&f[ix.state]==='countdown');
 const countAt=F.findIndex((f,i)=>i>=gateAt&&gateAt>=0&&f[ix.state]==='countdown'&&f[ix.numeral]);
 const goAt=F.findIndex((f,i)=>i>countAt&&countAt>=0&&f[ix.state]==='running');
 const countT=countAt>=0?F[countAt][0]:Infinity,goT=goAt>=0?F[goAt][0]:Infinity;
 const window_=F.filter(f=>f[0]>countT&&f[0]<=goT+3000);
 const gateFrames=gateAt>=0?F.filter(f=>f[0]>F[gateAt][0]&&f[0]<=countT):[];
 const worst=a=>a.reduce((m,f)=>Math.max(m,f[1]),0);
 const median=a=>a.map(f=>f[1]).sort((x,y)=>x-y)[a.length>>1]??0;
 const count=window_.filter(f=>f[0]<=goT),drive=window_.filter(f=>f[0]>goT);
 // Trace clock against performance.now(), from a mark made after the trace began.
 let nav=null,gcs=[],gpuSlices=[],mainSlices=[];
 if(chunks){
  const sync=chunks.find(e=>e.name==='start-trace-sync');
  console.log(`trace: ${chunks.length} events, sync mark ${sync?'found':'missing'}, page sync ${data.sync}`);
  nav=sync&&data.sync!=null?sync.ts-data.sync*1000:null;
  const threads=new Map();
  for(const e of chunks)if(e.name==='thread_name'&&e.ph==='M')threads.set(e.pid+':'+e.tid,e.args.name);
  for(const e of chunks){
   if(e.ph!=='X'||!(e.dur>=1000))continue;
   const th=threads.get(e.pid+':'+e.tid)??'';
   if(/GC|Scavenge|MarkCompact/i.test(e.name)&&th==='CrRendererMain')gcs.push([e.ts,e.dur,e.name]);
   else if(th==='CrGpuMain'||/^(Gpu|ANGLE|Compile)/.test(th))gpuSlices.push([e.ts,e.dur,e.name,th]);
   else if(th==='CrRendererMain'&&e.dur>=4000)mainSlices.push([e.ts,e.dur,e.name]);
  }
 }
 // Every frame over 34 ms from the start of the gate to three seconds after GO, with what ran in it.
 const slow=[];
 for(const f of F){
  if(f[1]<=34||gateAt<0||f[0]<=F[gateAt][0]||f[0]>goT+3000)continue;
  // What made this frame late ran after the previous frame's rAF time: that frame's callback, and any task up to this one.
  const from=f[0]-f[1],to=f[0],g=F[F.indexOf(f)-1]??f;
  const entry={t:f[0],interval:f[1],callbackMs:g[2],late:f[3],part:f[0]<=countT?'gate':f[0]<=goT?'count':'drive',state:f[ix.state],numeral:f[ix.numeral],
   gl:Object.fromEntries(K.slice(7,-2).map((k,i)=>[k,g[7+i]]).filter(([,v])=>v)),
   longTasks:data.long.filter(([s,d])=>s<to&&s+d>from),
   scripts:data.loaf.filter(l=>l.start<to&&l.start+l.duration>from).flatMap(l=>l.scripts.map(s=>[s.name,s.ms,s.layout])),
   audio:data.audio.filter(a=>a[1]>=from&&a[1]<=to),workers:data.workers.filter(a=>a[1]>=from&&a[1]<=to)};
  {const by=new Map();for(const [t,d,name,age] of data.blocked){if(t>=from&&t<=to){const e=by.get(name)??[0,0,age];e[0]++;e[1]=+(e[1]+d).toFixed(1);by.set(name,e);}}
   entry.blocked=[...by].sort((x,y)=>y[1][1]-x[1][1]).slice(0,14).map(([n,[count,ms,age]])=>[n,count,ms,age]);}
  if(nav!=null){
   const a=nav+from*1000,b=nav+to*1000;
   entry.gc=gcs.filter(([ts,d])=>ts<b&&ts+d>a).map(([ts,d,n])=>[n,+(d/1000).toFixed(1)]);
   const by=new Map();
   for(const [ts,d,n,th] of gpuSlices){if(ts<b&&ts+d>a){const k=th+' '+n;by.set(k,(by.get(k)??0)+Math.min(ts+d,b)-Math.max(ts,a));}}
   entry.gpuProcess=[...by].sort((x,y)=>y[1]-x[1]).slice(0,8).map(([k,v])=>[k,+(v/1000).toFixed(1)]);
   const mb=new Map();
   for(const [ts,d,n] of mainSlices){if(ts<b&&ts+d>a)mb.set(n,(mb.get(n)??0)+Math.min(ts+d,b)-Math.max(ts,a));}
   entry.mainThread=[...mb].sort((x,y)=>y[1]-x[1]).slice(0,6).map(([k,v])=>[k,+(v/1000).toFixed(1)]);
   if(cpu){entry.cpu=hot(cpu,a,b);entry.inclusive=callers(cpu,a,b);}
  }
  slow.push(entry);
 }
 // Camera and body continuity. view: camera x y z, quaternion, fov, car y, body pitch, road pitch, axle lift, speed, view, intro, car x, car z.
 // The camera's step is taken against the car's own (after GO it rides with the car), and its
 // rates against the countdown's clock, which counts a slow frame as 50 ms at most.
 const dir=q=>{const [x,y,z,w]=q;return [-2*(x*z+w*y),-2*(y*z-w*x),-(1-2*(x*x+y*y))];};
 const rollOf=q=>{const [x,y,z,w]=q;return Math.asin(Math.max(-1,Math.min(1,2*(x*y+w*z))))*180/Math.PI;};
 const steps=(from,to)=>{
  let prev=null;const m={posStep:0,dirStepDeg:0,fovStep:0,speed:0,turnRate:0,fovRate:0,bodyPitchStepDeg:0,axleStep:0,rollDeg:0,at:{}};
  for(const f of F){
   const v=f[ix.view];
   if(f[0]>to)break;
   if(!v||f[0]<from){prev=v&&f[0]>=from-40?v:null;continue;}
   if(prev){
    const car=v.length>16?[v[15]-prev[15],v[8]-prev[8],v[16]-prev[16]]:[0,0,0];
    const d=Math.hypot(v[0]-prev[0]-car[0],v[1]-prev[1]-car[1],v[2]-prev[2]-car[2]);
    const a=dir(v.slice(3,7)),b=dir(prev.slice(3,7));
    const ang=Math.acos(Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])))*180/Math.PI;
    const dt=Math.max(.004,Math.min(f[1],f[0]<=goT?50:100)/1000),fov=Math.abs(v[7]-prev[7]);
    if(d>m.posStep){m.posStep=d;m.at.pos=Math.round(f[0]-goT);}
    if(ang>m.dirStepDeg){m.dirStepDeg=ang;m.at.dir=Math.round(f[0]-goT);}
    m.fovStep=Math.max(m.fovStep,fov);
    m.speed=Math.max(m.speed,d/dt);m.turnRate=Math.max(m.turnRate,ang/dt);m.fovRate=Math.max(m.fovRate,fov/dt);
    m.bodyPitchStepDeg=Math.max(m.bodyPitchStepDeg,Math.abs(v[9]-prev[9])*180/Math.PI);
    m.axleStep=Math.max(m.axleStep,Math.abs(v[11]-prev[11]));
   }
   m.rollDeg=Math.max(m.rollDeg,Math.abs(rollOf(v.slice(3,7))));
   prev=v;
  }
  for(const k in m)if(typeof m[k]==='number')m[k]=+m[k].toFixed(4);
  return m;
 };
 const numerals={};
 for(const f of count){const n=f[ix.numeral];if(n&&f[ix.state]==='countdown'){const e=numerals[n]??={frames:0,ms:0,first:f[0]-f[1]};e.frames++;e.ms=+(f[0]-e.first).toFixed(0);}}
 const viewAt=i=>F[i]?.[ix.view]??null;
 return {path:data.path,gpu:data.gpu,size:data.size,options:data.options,errors:data.errors,ready:data.ready,load:data.load,marks:data.marks,
  gateStart:gateAt>=0?F[gateAt][0]:null,countStart:countT,go:goT,gateMs:gateAt>=0?+(countT-F[gateAt][0]).toFixed(0):null,
  frames:{gate:gateFrames.length,countdown:count.length,drive:drive.length,worstGate:worst(gateFrames),worstCountdown:worst(count),worstDrive:worst(drive),worst:worst(window_),
   median:median(window_),over34:window_.filter(f=>f[1]>34).length,over50:window_.filter(f=>f[1]>50).length,over100:window_.filter(f=>f[1]>100).length},
  numerals,slow,
  // The view the run starts in (1 the driver's eye, 0 chase) and whether the start sequence still held the camera then.
  start:goAt>=0&&viewAt(goAt+1)?{view:viewAt(goAt+1)[13],intro:viewAt(goAt+1)[14],camera:data.cameraAtGo??null}:null,
  continuity:goAt>=0?{count:steps(countT,goT),handover:steps(goT-100,goT+1500),aroundGo:steps(goT-500,goT+1500)}:null,
  longTasks:data.long.filter(([s])=>s>=countT-50&&s<=goT+3000),audio:data.audio.slice(0,6),audioEvents:data.audio.length,
  // Program links: before the gate, in the gate, and (there should be none) in the count and the first seconds.
  links:{load:data.links.filter(t=>gateAt<0||t<F[gateAt][0]).length,gate:data.links.filter(t=>gateAt>=0&&t>=F[gateAt][0]&&t<countT).length,count:data.links.filter(t=>t>=countT&&t<goT).length,drive:data.links.filter(t=>t>=goT&&t<=goT+3000).length},
  uploads:{countMB:+(count.reduce((a,f)=>a+f[ix.bufBytes],0)/1e6).toFixed(2),driveMB:+(drive.reduce((a,f)=>a+f[ix.bufBytes],0)/1e6).toFixed(2)},
  gate:data.ready?.gate??null,rehearsal:data.ready?.rehearsal??null};
}

export function describe(summary){
 const f=summary.frames,lines=[];
 lines.push(`${summary.path}${summary.options.throttle?' (CPU x'+summary.options.throttle+')':''}: ready ${summary.ready?.title} ms, gate ${summary.gateMs} ms (worst frame ${f.worstGate}), count from ${Math.round(summary.countStart)} ms, GO ${Math.round(summary.go)} ms; worst frame in the count ${f.worstCountdown} ms, first 3 s ${f.worstDrive} ms, median ${f.median}; over 34/50/100 ms: ${f.over34}/${f.over50}/${f.over100}; numerals ${JSON.stringify(summary.numerals)}; links ${JSON.stringify(summary.links)}; start ${JSON.stringify(summary.start)}; errors ${summary.errors.length}`);
 lines.push(`  continuity ${JSON.stringify(summary.continuity)}`);
 for(const s of summary.slow.slice(0,14))lines.push(`  ${s.part} ${Math.round(s.t)} ms "${s.numeral}" interval ${s.interval} callback ${s.callbackMs} gl ${JSON.stringify(s.gl).slice(0,260)}${s.blocked?.length?' blocked '+JSON.stringify(s.blocked.slice(0,6)):''}${s.inclusive?' in '+JSON.stringify(s.inclusive.slice(0,6)):''}${s.gpuProcess?.length?' gpu '+JSON.stringify(s.gpuProcess.slice(0,4)):''}${s.gc?.length?' gc '+JSON.stringify(s.gc):''}`);
 return lines.join('\n');
}

// node Tools/start-trace.mjs page.html out-prefix [play|title|both] [key=value ...]
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,out,which='play',...rest]=process.argv.slice(2);
 const options=Object.fromEntries(rest.map(a=>a.split('=')));
 for(const path of which==='both'?['play','title']:[which]){
  const {summary,frames,keys,marks}=await traceStart(file,path,{...options,out});
  fs.writeFileSync(`${out}-${path}.json`,JSON.stringify(summary,null,1));
  fs.writeFileSync(`${out}-${path}-frames.json`,JSON.stringify({keys,frames,marks}));
  console.log(describe(summary));
 }
}
