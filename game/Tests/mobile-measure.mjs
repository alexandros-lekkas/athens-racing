// Measure a cold visit and a short drive on emulated phones.
//   node Tests/mobile-measure.mjs [label] [--base URL] [--devices android,iphone] [--network 4g|slow4g|none]
//        [--hash quality=potato] [--drive 12] [--visits 2] [--gpu] [--out dir]
// Without --base it serves the packaged pages itself (npm run build first) with the local Worker
// on port 9658 and stops it afterwards. --visits 2 reloads in the same browser profile to time a
// second visit. --gpu drops the software-rendering flags so Chromium uses the machine's GPU (on Georgie's PC an RTX 3060 Ti:
// frame times then say nothing about a phone's GPU, but CPU-throttled load and script times do).
// Emulated in Chromium: viewport, device pixel ratio, user agent, touch, CPU throttling, cores,
// device memory and (by default) a 4G link. The GPU is this machine's software rasteriser, so
// frame intervals say nothing about a phone's GPU. The time each frame's script takes under the
// CPU throttle does carry over, and so do the download, the load steps and the memory figures.
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import {startWorker} from './local-worker.mjs';

const args=process.argv.slice(2),flag=(name,fallback)=>{const i=args.indexOf('--'+name);return i<0?fallback:args[i+1];};
const label=args[0]&&!args[0].startsWith('--')?args[0]:'run';
const serve=!args.includes('--base'),base=flag('base','http://127.0.0.1:9658'),visits=Number(flag('visits',1)),gpu=args.includes('--gpu'),network=flag('network','4g'),hash=flag('hash',''),driveFor=Number(flag('drive',12));
const out=flag('out','.scratch/mobile/measure');
mkdirSync(out,{recursive:true});

// Landscape, as the game is played. CPU rates follow Lighthouse's guidance for a desktop host:
// 4x for a mid-range Android phone, 2x for a recent iPhone.
const DEVICES={
 android:{name:'Mid-range Android (Galaxy A54 class)',width:851,height:393,dpr:2.75,cpu:4,cores:8,memory:4,
  ua:'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36'},
 iphone:{name:'iPhone 14',width:844,height:390,dpr:3,cpu:2,cores:6,memory:undefined,
  ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'},
 ipad:{name:'iPad (10th generation)',width:1180,height:820,dpr:2,cpu:2,cores:6,memory:undefined,
  ua:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'},
};
const LINKS={'4g':{downloadThroughput:9e6/8,uploadThroughput:1.5e6/8,latency:100},'slow4g':{downloadThroughput:1.6e6/8,uploadThroughput:.75e6/8,latency:150}};

// Runs in the page before anything else: marks, long tasks, frame intervals and the time spent
// inside each animation-frame callback.
function probe(memory){
 if(memory!==null)Object.defineProperty(navigator,'deviceMemory',{get:()=>memory,configurable:true});
 const m=window.__m={marks:{},long:[],frames:[],script:[],recording:false};
 const mark=name=>{m.marks[name]??=Math.round(performance.now());};
 new MutationObserver(()=>{
  const d=document.body?.dataset;if(!d)return;
  if(d.ready)mark('ready');
  if(d.trial)mark(d.trial);
  if(d.gate)mark('gate');
 }).observe(document,{attributes:true,subtree:true,attributeFilter:['data-ready','data-trial','data-gate']});
 try{new PerformanceObserver(list=>{for(const e of list.getEntries())m.long.push([Math.round(e.startTime),Math.round(e.duration)]);}).observe({type:'longtask',buffered:true});}catch{}
 const raf=window.requestAnimationFrame.bind(window);let last=0;
 window.requestAnimationFrame=callback=>raf(t=>{
  const start=performance.now();
  try{callback(t);}finally{
   if(m.recording){if(last)m.frames.push(t-last);m.script.push(performance.now()-start);}
   last=t;
  }
 });
}
// An estimate of what the page asks the GPU to hold: vertex and index buffers, textures with
// their mip chains, shadow maps, the sky probe and the canvas. Drivers add their own overhead.
function gpuEstimate(){
 const scene=window.perf?.scene,q=window.quality;if(!scene)return null;
 const buffers=new Set(),textures=new Set(),list=[];let geometry=0,texture=0,largest=0;
 const add=a=>{const data=a?.isInterleavedBufferAttribute?a.data:a;const array=data?.array;if(array&&!buffers.has(array)){buffers.add(array);geometry+=array.byteLength;}};
 const tex=t=>{
  if(!t?.isTexture||textures.has(t))return;textures.add(t);
  const i=t.image,one=Array.isArray(i)?i[0]:i;const w=one?.width??0,h=one?.height??0,faces=t.isCubeTexture?6:1,depth=one?.depth??1;
  const half=t.type===1016||t.type===1015,single=t.format===1028||t.format===1029||t.format===1021;
  const bytes=w*h*depth*faces*(single?1:4)*(half?2:1)*(t.generateMipmaps||t.mipmaps?.length>1?4/3:1);
  texture+=bytes;largest=Math.max(largest,w,h);
  list.push({name:t.name||'',kind:t.isDataTexture?'data':t.isCanvasTexture||one instanceof HTMLCanvasElement?'canvas':t.isCubeTexture?'cube':t.isRenderTargetTexture?'target':'image',w,h,mb:Math.round(bytes/104857.6)/10,users:0});
 };
 const walk=v=>{if(!v||typeof v!=='object')return;if(v.isTexture)tex(v);else if(v.isWebGLRenderTarget)tex(v.texture);};
 scene.traverse(o=>{
  const g=o.geometry;
  if(g){for(const k in g.attributes)add(g.attributes[k]);add(g.index);}
  add(o.instanceMatrix);add(o.instanceColor);
  for(const k of ['_matricesTexture','_indirectTexture','_colorsTexture'])tex(o[k]);
  for(const mat of [].concat(o.material??[])){
   for(const k in mat)walk(mat[k]);
   for(const k in mat.uniforms??{})walk(mat.uniforms[k]?.value);
  }
 });
 tex(scene.environment);tex(scene.background);
 const s=q.settings,c=document.querySelector('canvas'),samples=c.getContext('webgl2')?.getContextAttributes()?.antialias?4:1;
 const shadows=s.dynamicShadows===false?0:(s.shadowSize**2+s.farShadowSize**2)*4;
 const probe=6*s.probe**2*8*4/3;
 const canvas=c.width*c.height*(4*samples+4*samples+(samples>1?4:0));
 const mb=n=>Math.round(n/1048576*10)/10;
 return {geometryMB:mb(geometry),textureMB:mb(texture),shadowMB:mb(shadows),probeMB:mb(probe),canvasMB:mb(canvas),
  totalMB:mb(geometry+texture+shadows+probe+canvas),textures:textures.size,largestTexture:largest,buffers:buffers.size,
  topTextures:list.sort((a,b)=>b.mb-a.mb).slice(0,12)};
}
const stat=list=>{if(!list.length)return null;const a=[...list].sort((x,y)=>x-y),at=p=>a[Math.min(a.length-1,Math.floor(a.length*p))];
 return {n:a.length,mean:+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(1),median:+at(.5).toFixed(1),p95:+at(.95).toFixed(1),worst:+a.at(-1).toFixed(1)};};

async function measure(browser,id){
 const d=DEVICES[id];
 const context=await browser.newContext({viewport:{width:d.width,height:d.height},deviceScaleFactor:d.dpr,userAgent:d.ua,hasTouch:true,isMobile:true});
 const page=await context.newPage(),cdp=await context.newCDPSession(page);
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log(id,'page error:',e.message);});
 page.on('console',m=>{const t=m.text();if(m.type()==='error'||m.type()==='warning'&&!/toNonIndexed|GPU stall/.test(t)||/^load:|render buffer|title view ready|^warm/.test(t))console.log(id,m.type()+':',t.slice(0,1500));});
 // Progress every 15 s, so a stall says where it stopped.
 const progress=setInterval(()=>page.evaluate(()=>[document.getElementById('load-stage')?.textContent,document.getElementById('load-pct')?.textContent,document.body.dataset.ready,document.body.dataset.trial,document.body.dataset.gate,JSON.stringify(window.game?.count??null),window.perf?.times?.().average?.toFixed(0)+' ms/frame',Math.round(performance.now()/1000)+' s'].join(' | ')).then(x=>console.log(id,'progress',x),()=>{}),15000);
 await page.addInitScript(probe,d.memory??null);
 await cdp.send('Emulation.setHardwareConcurrencyOverride',{hardwareConcurrency:d.cores});
 await cdp.send('Emulation.setCPUThrottlingRate',{rate:d.cpu});
 await cdp.send('Network.enable');
 if(LINKS[network])await cdp.send('Network.emulateNetworkConditions',{offline:false,...LINKS[network]});
 const requests=new Map();
 cdp.on('Network.responseReceived',e=>requests.has(e.response.url)||requests.set(e.response.url,{url:e.response.url,status:e.response.status,encoding:e.response.headers['content-encoding']??e.response.headers['Content-Encoding']??'',cache:e.response.fromDiskCache||e.response.fromServiceWorker}));
 // Keyed by URL: the page's own requests arrive both here and through Playwright below.
 const ids=new Map();cdp.on('Network.requestWillBeSent',e=>ids.set(e.requestId,e.request.url));
 cdp.on('Network.loadingFinished',e=>{const r=requests.get(ids.get(e.requestId));if(r&&r.bytes==null)r.bytes=e.encodedDataLength;});
 // Dedicated workers fetch the models and the terrain; the page's CDP session does not see them.
 context.on('requestfinished',async req=>{try{const sz=await req.sizes();const res=await req.response();
  requests.set(req.url(),{url:req.url(),status:res?.status(),encoding:(await res?.allHeaders())?.['content-encoding']??'',bytes:sz.responseBodySize+sz.responseHeadersSize});}catch{}});
 // The page's heap plus the array buffers it holds (models, terrain, typed arrays), sampled twice a second.
 let peakHeap=0,peakBuffers=0,sampling=true;
 const sampler=(async()=>{while(sampling){try{const h=await cdp.send('Runtime.getHeapUsage');peakHeap=Math.max(peakHeap,h.usedSize);peakBuffers=Math.max(peakBuffers,h.backingStorageSize??0);}catch{}await new Promise(r=>setTimeout(r,500));}})();
 const runs=[];
 for(let visit=1;visit<=visits;visit++){
 requests.clear();peakHeap=peakBuffers=0;
 await page.evaluate(()=>{}).catch(()=>{});
 const started=Date.now();
 const target=base+'/play#stats'+(hash?'&'+hash:'');
 if(visit>1){await page.goto('about:blank');}
 await page.goto(target,{timeout:300000,waitUntil:'commit'});
 await page.waitForFunction(()=>window.__m?.marks.ready,null,{timeout:600000,polling:250}).catch(async e=>{await page.screenshot({path:`${out}/${label}-${id}-stalled.jpg`,quality:70}).catch(()=>{});throw e;});
 await page.screenshot({path:`${out}/${label}-${id}-v${visit}-ready.jpg`,quality:80}).catch(()=>{});
 await page.waitForFunction(()=>window.__m.marks.running,null,{timeout:300000,polling:250});
 const load=await page.evaluate(()=>({marks:window.__m.marks,times:window.loadTimes?.(),steps:window.loadReport?.(),long:window.__m.long,
  tier:window.quality.tier,reason:window.quality.reason,resolution:window.quality.resolution,gpu:window.quality.gpu,
  canvas:[document.querySelector('canvas').width,document.querySelector('canvas').height],touch:document.documentElement.hasAttribute('data-touch')}));
 // Drive: full throttle from the grid.
 await page.evaluate(()=>{window.__m.recording=true;});
 await page.keyboard.down('ArrowUp');
 await page.waitForTimeout(driveFor*1000);
 const drive=await page.evaluate(estimate=>{
  const m=window.__m;m.recording=false;
  return {frames:m.frames,script:m.script,passes:window.perf.snapshot().passes,programs:window.perf.snapshot().programs,
   info:{textures:window.perf.snapshot().textures,geometries:window.perf.snapshot().geometries},gpu:(0,eval)('('+estimate+')')()};
 },gpuEstimate.toString());
 await page.keyboard.up('ArrowUp');
 await page.screenshot({path:`${out}/${label}-${id}-v${visit}-drive.jpg`,quality:80}).catch(()=>{});
 const settled=await cdp.send('Runtime.getHeapUsage').catch(()=>null);
 const files=[...requests.values()].filter(r=>r.bytes!=null&&r.url.startsWith(base));
 const longBefore=load.long.filter(([at])=>at<load.marks.running);
 const draws=Object.values(drive.passes).reduce((a,p)=>a+p.calls,0),triangles=Object.values(drive.passes).reduce((a,p)=>a+p.triangles,0);
 runs.push({visit,
  wallSeconds:Math.round((Date.now()-started)/1000),tier:load.tier,reason:load.reason,resolution:load.resolution,canvas:load.canvas,renderer:load.gpu,touch:load.touch,
  download:{bytes:files.reduce((a,r)=>a+r.bytes,0),requests:files.length,files:files.map(r=>({file:r.url.slice(base.length).replace(/-[a-f0-9]{24}/,''),bytes:r.bytes,encoding:r.encoding})).sort((a,b)=>b.bytes-a.bytes)},
  ms:{firstFrame:load.marks.ready,countdown:load.marks.countdown,firstDrive:load.marks.running,title:load.times?.title,gateWaited:load.times?.gate?.waited},
  longTasks:{count:longBefore.length,totalMs:longBefore.reduce((a,l)=>a+l[1],0),worstMs:Math.max(0,...longBefore.map(l=>l[1]))},
  memory:{peakHeapMB:+(peakHeap/1048576).toFixed(1),peakBuffersMB:+(peakBuffers/1048576).toFixed(1),
   drivingHeapMB:settled&&+(settled.usedSize/1048576).toFixed(1),drivingBuffersMB:settled&&+((settled.backingStorageSize??0)/1048576).toFixed(1),gpu:drive.gpu},
  frame:{intervalMs:stat(drive.frames),scriptMs:stat(drive.script),draws,triangles,passes:drive.passes,programs:drive.programs,info:drive.info},
  steps:load.steps,errors:errors.splice(0)});
 }
 sampling=false;await sampler;clearInterval(progress);
 await context.close();
 return {device:d.name,emulated:{viewport:[d.width,d.height],dpr:d.dpr,cpuThrottle:d.cpu,cores:d.cores,deviceMemory:d.memory??null,network,userAgent:d.ua},runs};
}

// The packaged pages behind the local Worker, torn down at the end.
const worker=serve?await startWorker(9658):null;
const stopServer=()=>worker?.stop();
const browser=await chromium.launch(gpu?{args:['--ignore-gpu-blocklist','--enable-precise-memory-info',...(process.platform==='win32'?['--use-angle=gl']:[])]}:
 {args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-precise-memory-info']});
const results={label,base,hash,at:new Date().toISOString()};
try{
 for(const id of flag('devices','android,iphone').split(',')){
  if(!DEVICES[id])throw new Error('unknown device '+id);
  const all=results[id]=await measure(browser,id);
  for(const r of all.runs){
  console.log(`${all.device} visit ${r.visit}: ${r.tier} ${r.canvas.join('×')}, download ${(r.download.bytes/1e6).toFixed(2)} MB in ${r.download.requests} requests, first frame ${(r.ms.firstFrame/1000).toFixed(1)} s, first drive ${(r.ms.firstDrive/1000).toFixed(1)} s, `+
   `long tasks ${r.longTasks.count} (${r.longTasks.totalMs} ms, worst ${r.longTasks.worstMs}), heap ${r.memory.peakHeapMB} MB + buffers ${r.memory.peakBuffersMB} MB, GPU ~${r.memory.gpu?.totalMB} MB, `+
   `driving heap ${r.memory.drivingHeapMB} MB + buffers ${r.memory.drivingBuffersMB} MB, ${r.frame.draws} draws ${Math.round(r.frame.triangles/1000)}k triangles, script ${r.frame.scriptMs?.median} ms median (${r.frame.scriptMs?.p95} p95) per frame`);
  if(r.errors.length)console.log('page errors:',r.errors);
  }
 }
}finally{
 await browser.close();stopServer();
 writeFileSync(`${out}/${label}.json`,JSON.stringify(results,null,1));
 console.log('wrote',`${out}/${label}.json`);
}
