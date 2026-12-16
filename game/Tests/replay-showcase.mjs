// Showcase stills and a clip of the full-run replay for the owner: a real
// stretch of road driven in real time by the pad-stub autopilot, the results
// with Replay, then the replay with real keys (cameras, slow motion, scrub,
// pause). 1280x720, High graphics. The clip comes from the page's screencast,
// encoded with Playwright's own ffmpeg (VP9 .webm, 25 fps: its only video encoder), as in
// Tests/modes-showcase.mjs on the modes lane.
// Usage (from game/, Windows with a GPU): node Tests/replay-showcase.mjs OUT [page]
import {chromium} from 'playwright';
import {mkdirSync,readdirSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {join} from 'node:path';
const out=process.argv[2]||'.scratch/replay/showcase',page=process.argv[3]||'dist/index.html';
mkdirSync(out,{recursive:true});
const t0=Date.now(),log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(0)+'s',...a);
const root=join(process.env.LOCALAPPDATA??process.env.HOME??'.','ms-playwright');
const ffmpeg=(()=>{try{for(const d of readdirSync(root).filter(n=>n.startsWith('ffmpeg')))for(const f of readdirSync(join(root,d)))if(/^ffmpeg/.test(f))return join(root,d,f);}catch{}return null;})();
const b=await chromium.launch({headless:true,args:process.platform==='win32'?['--use-angle=gl','--enable-gpu','--ignore-gpu-blocklist']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const ctx=await b.newContext({viewport:{width:1280,height:720}});
const p=await ctx.newPage();p.setDefaultTimeout(240000);
p.on('pageerror',e=>log('pageerror',e.message));
const cdp=await ctx.newCDPSession(p);
const still=async n=>{await p.waitForTimeout(400);await p.screenshot({path:`${out}/${n}.jpg`,quality:88,type:'jpeg'});log('still',n);};
async function clip(name,seconds,act){
  const frames=[];
  const onFrame=f=>{frames.push({t:f.metadata.timestamp,data:Buffer.from(f.data,'base64')});cdp.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{});};
  cdp.on('Page.screencastFrame',onFrame);
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:80,maxWidth:1280,maxHeight:720,everyNthFrame:1});
  const start=Date.now();
  await Promise.all([act().catch(e=>log('clip act',name,e.message)),p.waitForTimeout(seconds*1000)]);
  while(Date.now()-start<seconds*1000)await p.waitForTimeout(100);
  await cdp.send('Page.stopScreencast');cdp.off('Page.screencastFrame',onFrame);
  log('clip',name,frames.length,'frames');
  if(!ffmpeg||frames.length<2)return;
  const fps=25,t1=frames[0].t,n=Math.min(Math.round((frames.at(-1).t-t1)*fps),seconds*fps);
  const ff=spawn(ffmpeg,['-loglevel','error','-f','image2pipe','-c:v','mjpeg','-r',String(fps),'-i','pipe:0','-y','-an','-c:v','libvpx-vp9','-b:v','2M','-deadline','realtime','-cpu-used','8','-row-mt','1',`${out}/${name}.webm`]);
  ff.stderr.on('data',d=>process.stderr.write(d));ff.stdin.on('error',e=>console.log('ffmpeg pipe',e.message));
  let k=0;
  for(let i=0;i<n;i++){
    const t=t1+i/fps;while(k+1<frames.length&&frames[k+1].t<=t)k++;
    if(!ff.stdin.write(frames[k].data))await new Promise(r=>ff.stdin.once('drain',r));
  }
  ff.stdin.end();
  await new Promise(r=>ff.on('close',r));
  log('encoded',name);
}
// The pad stub, steered every animation frame by Tools/lap.js's autopilot on the live drive.
await p.addInitScript(()=>{
  try{const k='vouliagmeni.settings.v1',s=JSON.parse(localStorage.getItem(k)||'{}');s.padReady=true;localStorage.setItem(k,JSON.stringify(s));}catch{}
  const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,axes:[0,0,0,0],buttons};window.padOn=false;window.cruise=26;
  navigator.getGamepads=()=>window.padOn?[window.pad]:[];
  const raf=window.requestAnimationFrame.bind(window);
  const pilot=()=>{
    if(window.padOn&&window.__debug&&document.body.dataset.trial==='running'){
      const d=__debug.drive,q=d.pose(),look=11,target=d.at(q.s+look),lane=d.laneAt(q.s+look),cruise=window.cruise;
      const error=Math.atan2(target.y+Math.cos(target.yaw)*lane-q.y,target.x-Math.sin(target.yaw)*lane-q.x)-q.yaw;
      const e=Math.atan2(Math.sin(error),Math.cos(error));
      const lock=Math.min(.55,Math.atan(12.5*2.47/(1+q.speed*q.speed)));
      const resistance=cruise*(.013+.00031*cruise)+.16+9.81*d.at(q.s).grade;
      const throttle=Math.max(0,Math.min(1,(resistance+3*(cruise-q.speed))/6.85));
      const steer=Math.max(-1,Math.min(1,Math.atan(2*2.47*Math.sin(e)/look)/lock));
      const r=u=>Math.abs(u)<1e-4?0:Math.sign(u)*(.12+.88*Math.abs(u));
      window.pad.axes[0]=r(steer);buttons[7].value=r(throttle);buttons[7].pressed=throttle>.05;
    }
    raf(pilot);
  };
  raf(pilot);
});
try{
  // About 1 km to the line, driven in real time (a practice run: no board, but a replay).
  await p.goto('file://'+process.cwd()+'/'+page+'#debug&quality=high&m=9500');
  await p.waitForFunction(()=>document.body.dataset.ready==='1',null,{polling:500});
  log('ready');
  await p.waitForTimeout(1500);
  await p.keyboard.press('Enter');
  await p.evaluate(()=>{window.padOn=true;});
  await p.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:180000,polling:500});
  await p.evaluate(()=>{window.padOn=false;});
  log('finished');
  await p.waitForTimeout(9000); // the finish replay and the results' orbit settle
  await still('replay-results');
  await p.click('#trial-replay');
  await p.waitForFunction(()=>window.game.theatre.replay.active);
  // 18 s: Auto, then Trackside in slow motion, Drone, a scrub back, pause.
  await clip('replay',18,async()=>{
    await p.waitForTimeout(5000);
    await p.keyboard.press('KeyC');await p.keyboard.press('KeyC');await p.keyboard.press('KeyC'); // auto → chase → cockpit → trackside
    await p.keyboard.press('KeyS');await p.keyboard.press('KeyS'); // 1 → 2 → ¼
    await p.waitForTimeout(4500);
    await p.keyboard.press('KeyS');await p.keyboard.press('KeyS'); // ¼ → ½ → 1
    await p.keyboard.press('KeyC'); // drone
    await p.waitForTimeout(3500);
    for(let i=0;i<3;i++){await p.keyboard.press('ArrowLeft');await p.waitForTimeout(250);}
    await p.waitForTimeout(1500);
    await p.keyboard.press('Space');
  });
  await still('replay-drone');
  await p.evaluate(()=>{const R=window.game.theatre.replay;R.setCamera('trackside');R.seek(R.duration*.55);R.play();});
  await p.waitForTimeout(1200);
  await p.mouse.move(640,300);
  await still('replay-trackside');
  console.log('replay-showcase done');
}finally{await b.close();}
