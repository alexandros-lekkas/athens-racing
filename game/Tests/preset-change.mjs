// node Tests/preset-change.mjs [dist/index.html] [measure] [capture]
// Start on Potato so the first move has to acquire shadow-enabled programs.
// Trace real renderer main-thread tasks, including work outside the game loop.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {hostLoad} from '../Tools/bench-load.mjs';
import http from 'node:http';
import {chromium} from 'playwright';

const html=fs.readFileSync(process.argv[2]||'dist/index.html');
const measure=process.argv.includes('measure'),capture=process.argv.includes('capture');
const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/html'});r.end(html);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--use-angle=gl','--ignore-gpu-blocklist','--enable-gpu']});

// Account for the live GL allocations, including offscreen passes. Approximate
// uncompressed formats, plus the default colour/depth buffer. Driver caches,
// compositor surfaces, shader binaries and transient staging copies are unknown.
function instrument(){
 const g=WebGL2RenderingContext.prototype;
 const wrap=(key,f)=>{
  const fn=g[key];
  g[key]=function(...a){const v=fn.apply(this,a);f(this,v,...a);return v;};
 };
 const sizes=new WeakMap(),bound=new Map();
 let live=0,peak=0;
 function track(o,n){
  if(!o)return;
  live+=n-(sizes.get(o)||0);sizes.set(o,n);
  peak=Math.max(peak,live);
 }
 const bytes=f=>f===g.RGBA16F?8:f===g.RGBA32F?16:f===g.R8?1:f===g.RG8||f===g.DEPTH_COMPONENT16||f===g.R16F?2:4;
 const textures=new Set(),buffers=new Set(),attachments=new Set();
 let active=false,programs=0,targets=0,storage=0,sub=0;
 for(const k of ['Texture','Buffer','Renderbuffer']){
  wrap('bind'+k,(gl,_,t,o)=>bound.set(t,o));
  wrap('delete'+k,(gl,_,o)=>track(o,0));
 }
 wrap('bufferData',(gl,_,t,d)=>{track(bound.get(t),d.byteLength??d);if(active)buffers.add(bound.get(t));});
 wrap('linkProgram',()=>{if(active)programs++;});
 wrap('framebufferTexture2D',(gl,_,t,a,face,o)=>{if(active&&a===gl.COLOR_ATTACHMENT0&&o)attachments.add(o);});
 wrap('createFramebuffer',()=>{if(active)targets++;});
 wrap('texStorage2D',(gl,_,t,l,f,w,h)=>{
  track(bound.get(t),w*h*bytes(f)*(l>1?4/3:1)*(t===gl.TEXTURE_CUBE_MAP?6:1));
  if(active)storage++;
 });
 for(const key of ['texImage2D','texSubImage2D'])wrap(key,(gl,_,t,l,...a)=>{
  const cube=t>=gl.TEXTURE_CUBE_MAP_POSITIVE_X&&t<=gl.TEXTURE_CUBE_MAP_NEGATIVE_Z;
  const obj=bound.get(cube?gl.TEXTURE_CUBE_MAP:t);
  if(key==='texImage2D'&&!l)track(obj,(a.length>=7?a[1]*a[2]:a.at(-1)?.width*a.at(-1)?.height||0)*bytes(a[0])*(cube?6:1));
  if(active&&a.at(-1)!=null){textures.add(obj);sub++;}
 });
 wrap('renderbufferStorage',(gl,_,t,f,w,h)=>track(bound.get(t),bytes(f)*w*h));
 wrap('renderbufferStorageMultisample',(gl,_,t,s,f,w,h)=>track(bound.get(t),bytes(f)*w*h*s));
 window.startChange=()=>{
  active=true;peak=live;programs=targets=storage=sub=0;buffers.clear();textures.clear();attachments.clear();
 };
 window.endChange=()=>{
  active=false;
  const r=window.__debug.renderer;
  return {programs,targets:attachments.size,framebuffers:targets,storage,uploads:sub,textures:textures.size,buffers:buffers.size,
   peakMiB:Math.round((peak+r.domElement.width*r.domElement.height*8)/1048576)};
 };
}

try{
 const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2});
 p.setDefaultTimeout(180000);
 const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
 await p.addInitScript(instrument);
 const cdp=await p.context().newCDPSession(p);
 await p.goto(origin+'/play#quality=potato&debug&chase&stats');
 p.on('console',m=>{if(m.text().startsWith('slow GL')||m.type()==='warning'&&m.text().includes('Applying graphics'))console.log(m.text());});
 await p.waitForFunction(()=>document.body.dataset.ready==='1');
 console.log('ready');await p.keyboard.press('Enter');
 await p.waitForFunction(()=>document.body.dataset.trial==='running');
 console.log('running');
 await p.addStyleTag({content:'#stats{display:none!important}'});
 await p.keyboard.press('Escape');
 await p.waitForFunction(()=>document.body.dataset.trial==='paused');
 await p.waitForFunction(()=>window.perf.warm.done);
 console.log('route ready');
 await p.waitForTimeout(1000);
 await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
 await p.waitForTimeout(600);
 if(capture){
  await p.locator('#trial-psettings').click();
  await p.locator('#trial-settings [data-id=quality]').focus();
  await p.keyboard.press('ArrowRight');
  await p.locator('#applying-graphics').waitFor({timeout:10000});
  const bounds=await p.locator('body > canvas').boundingBox();
  assert.equal(bounds.x,0,'hidden settings panel must not offset the frozen frame');
  await p.screenshot({path:'.scratch/applying.jpg',type:'jpeg',quality:86,scale:'css'});
  await p.keyboard.press('Escape');
  await p.waitForFunction(()=>!window.quality.changing);
  assert.equal(await p.evaluate(()=>document.body.dataset.view),'paused');
  assert.equal(await p.evaluate(()=>window.quality.tier),'low');
  await p.evaluate(()=>window.quality.set('potato'));
 }
 if(process.argv.includes('diagnose'))await p.evaluate(()=>{
  const gl=window.__debug.renderer.getContext();
  for(const k of ['getError','getProgramParameter','getShaderInfoLog','getProgramInfoLog','linkProgram','getActiveUniform','getUniformLocation','compileShader','getAttribLocation','getActiveAttrib']){
   const f=gl[k];
   gl[k]=function(){
    const t=performance.now(),v=f.apply(this,arguments),ms=performance.now()-t;
    if(ms>=15)console.log('slow GL',k,Math.round(ms));
    return v;
   };
  }
  console.log('slow GL parallel',!!gl.getExtension('KHR_parallel_shader_compile'));
 });
 const rows=[],events=[];
 cdp.on('Tracing.dataCollected',({value})=>events.push(...value));
 const sequence=['low','medium','high','medium','low','potato','high','potato'];
 for(const to of sequence){
  const loadBefore=await hostLoad();
  events.length=0;
  await cdp.send('Tracing.start',{categories:'-*,disabled-by-default-devtools.timeline,blink.user_timing',transferMode:'ReportEvents'});
  const row=await p.evaluate(async to=>{
   const r=window.__debug.renderer,from=window.quality.tier,geo=r.info.memory.geometries;
   const render=r.render,log=[];
   r.render=function(scene,camera){
    const start=performance.now(),n=this.info.programs.length,target=this.getRenderTarget();
    const result=render.apply(this,arguments);
    const ms=performance.now()-start;
    if(ms>30||this.info.programs.length!==n)log.push([target?.isWebGLCubeRenderTarget?'cube':target?'off':'screen',Math.round(ms),this.info.programs.slice(n).map(p=>p.name||p.cacheKey.slice(0,12))]);
    return result;
   };
   let shown=false,progress=false;
   const seen=()=>{
    const box=document.querySelector('#applying-graphics');
    if(box&&box.getClientRects().length){shown=true;progress||=/\d+\s*\/\s*\d+/.test(box.textContent);}
   };
   const watch=new MutationObserver(seen);
   watch.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
   window.startChange();
   performance.mark('begin-change');
   const start=performance.now();
   await window.quality.set(to,{save:false});
   // Require eight consecutive even frames without new programs or geometry,
   // allowing at least 300 ms for any deferred work in the old build. On a
   // busy machine every frame can take over 80 ms: compare with the usual one.
   let stable=0,last='',t=start;const recent=[];
   while(stable<8||performance.now()-start<300){
    await new Promise(requestAnimationFrame);
    const now=performance.now(),key=r.info.programs.length+'/'+r.info.memory.geometries;
    recent.push(now-t);if(recent.length>15)recent.shift();
    const usual=[...recent].sort((a,b)=>a-b)[recent.length>>1];
    stable=key===last&&now-t<Math.max(80,1.6*usual)?stable+1:0;
    last=key;t=now;
    if(now-start>120000)throw Error('did not settle on '+to);
   }
   performance.mark('end-change');
   watch.disconnect();
   r.render=render;
   return {from,to,slowDraws:log.sort((a,b)=>b[1]-a[1]).slice(0,4),wall:Math.round(t-start),...window.endChange(),geometries:r.info.memory.geometries-geo,
    shown,progress,paused:document.body.dataset.trial==='paused',cleared:!document.querySelector('#applying-graphics')?.getClientRects().length,tier:window.quality.tier};
  },to);
  const done=new Promise(r=>cdp.once('Tracing.tracingComplete',r));
  await cdp.send('Tracing.end');await done;
  const a=events.find(e=>e.name==='begin-change'),b=events.find(e=>e.name==='end-change');
  const tasks=events.filter(e=>e.pid===a.pid&&e.tid===a.tid&&e.name==='RunTask'&&e.ts+e.dur>a.ts&&e.ts<b.ts);
  assert.ok(tasks.length,'no renderer tasks in trace');
  row.longest=Math.max(...tasks.map(e=>e.dur))/1000;
  row.busy=Math.round(tasks.reduce((s,e)=>s+Math.min(b.ts,e.ts+e.dur)-Math.max(a.ts,e.ts),0)/1000);
  row.loadBefore=loadBefore;row.loadAfter=await hostLoad();
  console.log(JSON.stringify(row));rows.push(row);
 }
 fs.mkdirSync('.scratch',{recursive:true});
 fs.writeFileSync('.scratch/preset.json',JSON.stringify(rows,null,2));
 assert.deepEqual(errors,[]);
 if(!measure){
  assert.ok(rows.some(r=>r.shown&&r.progress),'progress never visible');
  for(const row of rows){
   assert.ok(row.cleared&&row.paused&&row.tier===row.to,JSON.stringify(row));
   assert.ok(row.longest<=100,'main-thread task over 100 ms: '+JSON.stringify(row));
  }
 }
}finally{await browser.close();server.close();}
