// Frame cost at fixed spots on a real GPU, per graphics preset and camera.
//   node Tools/perf-bench.mjs [page=dist/index.html] [out=.scratch/perf/bench] [tiers=potato,low]
//     [spots=start,hill,town] [throttle=4] [detail=1: GPU ms per draw, object / material]
//     [profile=1: CDP sampling profile of the main thread over the hold, top self time by function]
//     [heap=1: read performance.memory around each frame for allocation and collections; it costs
//      about 5% of the main thread and headless Chrome quantises it, so it is off by default] [width=1440] [height=900] [scale=2] [shots=1] [hold=3000]
// Each preset and spot is a fresh page (/play#quality=..&m=..), started, then measured standing
// still in the chase and cockpit cameras. Frames are uncapped (no vsync, no frame-rate limit), so
// the frame interval is what the frame costs. Per camera: frame interval median and p95, JS time
// in the rAF callback, draw calls and triangles per pass, programs, textures, geometries, JS heap
// allocated per frame and collections seen (drops in the used heap), and GPU ms per frame when
// EXT_disjoint_timer_query_webgl2 works. The GPU goes through ANGLE OpenGL on Windows and through
// ANGLE on EGL on Linux (headless, no display server; needs full Chromium rather than the headless
// shell: set CHROMIUM if Playwright's own is missing). The run stops when the renderer turns out to
// be software, unless [software=1] asks for SwiftShader (numbers then only compare within one
// machine). [gpu=text] also requires that text in the renderer string, e.g. gpu=3060.
// Writes <out>.json and prints a table.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {chromium} from 'playwright';

const opt=Object.fromEntries(process.argv.slice(2).filter(a=>a.includes('=')).map(a=>a.split(/=(.*)/s).slice(0,2)));
const file=opt.page??'dist/index.html',out=opt.out??'.scratch/perf/bench';
const tiers=(opt.tiers??'potato,low').split(','),spotNames=(opt.spots??'start,hill,town').split(',');
const width=+(opt.width??1440),height=+(opt.height??900),scale=+(opt.scale??2),hold=+(opt.hold??3000);
// Metres from the start line: grid, the climb near 1 km, Varkiza town, open coast, last stretch.
const SPOTS={start:0,hill:1000,town:3700,coast:6500,finish:-150};
const software=opt.software==='1',backend=process.platform==='win32'?'gl':process.platform==='darwin'?'metal':'gl-egl';
const args=(software?['--use-angle=swiftshader','--enable-unsafe-swiftshader']
 :['--use-angle='+backend,'--ignore-gpu-blocklist','--enable-gpu','--autoplay-policy=no-user-gesture-required'])
 .concat('--disable-gpu-vsync','--disable-frame-rate-limit',process.platform==='linux'?'--no-sandbox':[]);

const html=fs.readFileSync(file);
const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});r.end(html);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
fs.mkdirSync(path.dirname(out),{recursive:true});

// In the page before anything runs: time each rAF callback and the heap around it.
function instrument(heap){
 const raf=window.requestAnimationFrame.bind(window);
 const B=window.__bench={on:false,t:[],js:[],heap:[],gc:0,alloc:0,last:0};
 window.requestAnimationFrame=f=>raf(t=>{
  const a=performance.now(),h0=heap?performance.memory?.usedJSHeapSize??0:0;
  try{f(t);}finally{
   if(B.on){
    const h1=heap?performance.memory?.usedJSHeapSize??0:0;
    if(B.last)B.t.push(t-B.last);
    B.last=t;B.js.push(performance.now()-a);
    if(B.prevHeap&&h0<B.prevHeap-1e5)B.gc++;
    if(h1>=h0)B.alloc+=h1-h0;
    B.prevHeap=h1;
   }
  }
 });
}
const q=(xs,p)=>{if(!xs.length)return null;const s=[...xs].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.floor(p*s.length))];};
const r1=x=>x==null?null:Math.round(x*100)/100;

const results=[];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,channel:process.env.CHROMIUM||software?undefined:'chromium',args});
let renderer='';
try{
 {
  const p=await browser.newPage();
  renderer=await p.evaluate(()=>{const gl=document.createElement('canvas').getContext('webgl2'),e=gl?.getExtension('WEBGL_debug_renderer_info');
   return gl?String(gl.getParameter(e?e.UNMASKED_RENDERER_WEBGL:gl.RENDERER)):'no WebGL 2';});
  await p.close();
  console.log('renderer: '+renderer);
  if(!software&&/swiftshader|llvmpipe|software|no WebGL/i.test(renderer)||opt.gpu&&!renderer.includes(opt.gpu))
   throw Error('wrong renderer: '+renderer);
 }
 for(const tier of tiers)for(const spot of spotNames)try{
  const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:scale});
  const p=await ctx.newPage();p.setDefaultTimeout(240000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(instrument,opt.heap==='1');
  const cdp=opt.throttle||opt.profile?await ctx.newCDPSession(p):null;
  if(opt.throttle)await cdp.send('Emulation.setCPUThrottlingRate',{rate:+opt.throttle});
  if(opt.profile){await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:200});}
  const t0=Date.now();
  // Content/Course.json: start 241, finish 10548 (metres along the route).
  const offset=SPOTS[spot]??+spot,m=Math.round(offset<0?10548+offset:241+offset);
  await p.goto(origin+'/play#quality='+tier+'&resolution=auto&debug&stats'+(m>245?'&m='+m:''));
  await p.waitForFunction(()=>window.course&&document.body.dataset.ready==='1');
  const ready=Date.now()-t0;
  await p.keyboard.press('Enter');
  await p.waitForFunction(()=>document.body.dataset.trial==='running');
  const running=Date.now()-t0;
  await p.waitForTimeout(2500);
  const row={tier,spot,m,ready,running,errors,cams:{}};
  for(const [cam,mode] of [['chase',0],['cockpit',1]]){
   await p.evaluate(v=>window.game.mode(v),mode);
   await p.waitForTimeout(1500);
   await p.evaluate(detail=>{const B=window.__bench;Object.assign(B,{on:true,t:[],js:[],gc:0,alloc:0,last:0,prevHeap:0});window.perf.gpu?.start?.(90,{detail});},opt.detail==='1');
   if(opt.profile)await cdp.send('Profiler.start');
   await p.waitForTimeout(hold);
   let top=null;
   if(opt.profile){
    const {profile}=await cdp.send('Profiler.stop');
    // Self time per function (name, file, line), from sample counts and time deltas.
    const byId=new Map(profile.nodes.map(n=>[n.id,n])),self=new Map();
    const dts=profile.timeDeltas;let total=0;
    profile.samples.forEach((id,i)=>{const n=byId.get(id),f=n.callFrame,k=(f.functionName||'(anon)')+' '+(f.url.split('/').pop()||f.url)+':'+(f.lineNumber+1);
     const dt=(dts[i+1]??0)/1000;total+=dt;self.set(k,(self.get(k)??0)+dt);});
    top=[...self].sort((a,b)=>b[1]-a[1]).slice(0,25).map(([k,ms])=>[k,+(ms/Math.max(1,hold/1000)).toFixed(2)]);
    console.log('   '+cam+' JS self ms per second ('+(total/(hold/1000)).toFixed(0)+' sampled): '+top.slice(0,15).map(([k,ms])=>k+' '+ms).join(' | '));
   }
   const s=await p.evaluate(()=>{const B=window.__bench;B.on=false;const r=window.__debug.renderer;
    let gpu=null,gpuPasses=null;try{const g=window.perf.gpu.summary();if(g.frames){gpu=g.total.mean;gpuPasses=Object.fromEntries(Object.entries(g.passes).map(([k,v])=>[k,+v.mean.toFixed(2)]));}}catch{}
    return {t:B.t,js:B.js,gc:B.gc,alloc:B.alloc,snap:window.perf.snapshot(),gpu,gpuPasses,
     canvas:[r.domElement.width,r.domElement.height],info:{...r.info.memory}};});
   const passes=s.snap.passes,sum=k=>Object.values(passes).reduce((a,p)=>a+p[k],0);
   row.cams[cam]={frames:s.t.length,median:r1(q(s.t,.5)),p95:r1(q(s.t,.95)),jsMedian:r1(q(s.js,.5)),jsP95:r1(q(s.js,.95)),
    gpu:r1(s.gpu),gpuPasses:s.gpuPasses,calls:sum('calls'),triangles:sum('triangles'),mainCalls:passes.main.calls,mainTris:passes.main.triangles,
    passes,programs:s.snap.programs,textures:s.snap.textures,geometries:s.snap.geometries,
    profile:top,allocKBPerFrame:r1(s.alloc/1024/Math.max(1,s.t.length)),gcPerSec:r1(s.gc/(hold/1000)),canvas:s.canvas};
   if(opt.shots!=='0'){const shot=`${out}-${tier}-${spot}-${cam}.jpg`;await p.addStyleTag({content:'#stats{display:none!important}'});await p.screenshot({path:shot,type:'jpeg',quality:72});}
  }
  results.push(row);
  const c=row.cams;
  console.log(`${tier.padEnd(7)}${spot.padEnd(7)} ready ${(ready/1000).toFixed(0)}s run ${(running/1000).toFixed(0)}s`+
   Object.entries(c).map(([k,v])=>`  ${k} ${v.median}/${v.p95} ms js ${v.jsMedian} gpu ${v.gpu} calls ${v.calls} tris ${(v.triangles/1e3).toFixed(0)}k prog ${v.programs} tex ${v.textures} alloc ${v.allocKBPerFrame}KB gc ${v.gcPerSec}/s ${v.canvas.join('x')}`).join(''));
  for(const [k,v] of Object.entries(c))if(v.gpuPasses)console.log('   '+k+' gpu '+Object.entries(v.gpuPasses).sort((a,b)=>b[1]-a[1]).slice(0,opt.detail==='1'?25:8).map(([n,ms])=>n+' '+ms).join(', '));
  if(errors.length)console.log('  errors: '+errors.slice(0,3).join(' | '));
  await ctx.close();
 }catch(e){console.log(tier+' '+spot+' failed: '+e.message.split('\n')[0]);results.push({tier,spot,failed:e.message.slice(0,300)});}
}finally{await browser.close();server.close();}
fs.writeFileSync(out+'.json',JSON.stringify({opt,platform:process.platform,renderer,width,height,scale,results},null,1));
console.log('wrote '+out+'.json');
