// Showcase stills and short clips of the lane "modes" features for the owner:
// the mode screen, a stage, sector splits and the results' sector table, and
// the day's challenge. Real input (keys, and a pad stub steered by the
// autopilot); 1280x720, High graphics. Clips come from the page's screencast,
// encoded with Playwright's own ffmpeg (VP8 .webm, 25 fps).
// Usage (from game/, Windows with a GPU): node Tests/modes-showcase.mjs OUT
import {chromium} from 'playwright';
import {mkdirSync,readdirSync,existsSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {join} from 'node:path';
const out=process.argv[2]||'.scratch/modes/showcase';mkdirSync(out,{recursive:true});
const t0=Date.now(),log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(0)+'s',...a);
const root=join(process.env.LOCALAPPDATA??process.env.HOME??'.','ms-playwright');
const ffmpeg=(()=>{try{for(const d of readdirSync(root).filter(n=>n.startsWith('ffmpeg')))for(const f of readdirSync(join(root,d)))if(/^ffmpeg/.test(f))return join(root,d,f);}catch{}return null;})();
log('ffmpeg',ffmpeg);
const b=await chromium.launch({headless:true,args:process.platform==='win32'?['--use-angle=gl','--enable-gpu','--ignore-gpu-blocklist']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const ctx=await b.newContext({viewport:{width:1280,height:720}});
const p=await ctx.newPage();p.setDefaultTimeout(180000);
p.on('pageerror',e=>log('pageerror',e.message));
const cdp=await ctx.newCDPSession(p);
const still=async n=>{await p.waitForTimeout(300);await p.screenshot({path:`${out}/${n}.jpg`,quality:88,type:'jpeg'});log('still',n);};
// Record `seconds` of the page while `act` runs, as `${name}.webm`.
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
  // Hold each frame until the next one so the clip keeps real time.
  const fps=25,t1=frames[0].t,n=Math.min(Math.round((frames.at(-1).t-t1)*fps),seconds*fps);
  // The arguments Playwright's own video recorder gives this ffmpeg build.
  const ff=spawn(ffmpeg,['-loglevel','error','-f','image2pipe','-avoid_negative_ts','make_zero','-i','pipe:0','-y','-an','-r',String(fps),'-c:v','vp8','-qmin','0','-qmax','50','-crf','8','-deadline','realtime','-speed','8','-b:v','2M','-threads','1',`${out}/${name}.webm`]);
  ff.stderr.on('data',d=>log('ffmpeg',String(d).trim()));
  ff.stdin.on('error',e=>log('ffmpeg stdin',e.message));
  let k=0;
  for(let i=0;i<n;i++){
    const t=t1+i/fps;while(k+1<frames.length&&frames[k+1].t<=t)k++;
    if(ff.exitCode!=null)break;
    if(!ff.stdin.write(frames[k].data))await new Promise(r=>{ff.stdin.once('drain',r);ff.once('close',r);});
  }
  ff.stdin.end();
  await new Promise(r=>ff.on('close',r));
  log('encoded',name);
}
// The pad stub, steered every animation frame by Tools/lap.js's autopilot on the live drive.
await p.addInitScript(()=>{
  const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,axes:[0,0,0,0],buttons};window.padOn=false;window.cruise=24;
  navigator.getGamepads=()=>window.padOn?[window.pad]:[];
  const raf=window.requestAnimationFrame.bind(window);
  const pilot=()=>{
    if(window.padOn&&window.__debug&&document.body.dataset.trial==='running'){
      const d=__debug.drive,p=d.pose(),look=11,target=d.at(p.s+look),lane=d.laneAt(p.s+look),cruise=window.cruise;
      const error=Math.atan2(target.y+Math.cos(target.yaw)*lane-p.y,target.x-Math.sin(target.yaw)*lane-p.x)-p.yaw;
      const e=Math.atan2(Math.sin(error),Math.cos(error));
      const lock=Math.min(.55,Math.atan(12.5*2.47/(1+p.speed*p.speed)));
      const resistance=cruise*(.013+.00031*cruise)+.16+9.81*d.at(p.s).grade;
      const throttle=Math.max(0,Math.min(1,(resistance+3*(cruise-p.speed))/6.85));
      const steer=Math.max(-1,Math.min(1,Math.atan(2*2.47*Math.sin(e)/look)/lock));
      const raw=u=>Math.abs(u)<1e-4?0:Math.sign(u)*(.12+.88*Math.abs(u));
      pad.axes[0]=raw(steer);buttons[7].value=raw(throttle);buttons[7].pressed=throttle>.05;
    }
    raf(pilot);
  };
  raf(pilot);
});
const url='file://'+process.cwd().replace(/\\/g,'/')+'/dist/index.html#debug&quality=high&chase';
const open=async()=>{await p.goto(url);await p.reload();await p.waitForFunction(()=>document.body.dataset.ready==='1');await p.waitForTimeout(1500);};
const running=()=>p.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:120000});
// A believable history: a full-course best with its landmark splits, a silver Varkiza stage.
await open();
await p.evaluate(()=>{
  const s=localStorage;
  s.setItem('vouliagmeni.lomvarda.v1.10307',JSON.stringify([112.4,226.9,341.2]));
  s.setItem('vouliagmeni.splits.v1.10307',JSON.stringify([84.9,171.6,240.8,341.2]));
  s.setItem('vouliagmeni.sectors.v2.10307',JSON.stringify([84.1,86.0,69.2,100.4]));
  s.setItem('vouliagmeni.best.stage-varkiza.v1',JSON.stringify([88.42]));
  s.setItem('vouliagmeni.intro.v1','1');
});
await open();
const key=k=>p.keyboard.press(k);

// ---- The mode screen, then a stage ----
await p.evaluate(()=>document.querySelector('#trial-modes-open').click());await p.waitForTimeout(800);
await key('ArrowDown');await key('ArrowDown');
await still('modes-1');
await p.evaluate(()=>document.querySelector('#trial-modes-back').click());await p.waitForTimeout(600);
await clip('modes',14,async()=>{
  await p.waitForTimeout(800);
  await p.evaluate(()=>document.querySelector('#trial-modes-open').click());
  for(let i=0;i<5;i++){await p.waitForTimeout(900);await key('ArrowDown');}
  await p.waitForTimeout(700);await key('ArrowUp');await key('ArrowUp');await key('ArrowUp');
  await p.waitForTimeout(900);await key('Enter');   // Varkiza
});
await running();
await p.evaluate(()=>{window.padOn=true;});
await clip('stages',16,async()=>{});
await still('stages-1');
await p.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:300000});
await p.evaluate(()=>{window.padOn=false;});
await p.waitForTimeout(2600);await still('stages-2');
await p.evaluate(()=>document.querySelector('#trial-menu-button').click());await p.waitForTimeout(1500);
await still('stages-3');

// ---- Sector splits on the full course ----
await p.evaluate(()=>__debug.game.useRun('full'));
await p.evaluate(()=>document.querySelector('#trial-start').click());
await running();await p.evaluate(()=>{window.padOn=true;});await p.waitForTimeout(1500);
const gates=await p.evaluate(()=>__debug.game.gates);
// Move on to just before the Varkiza crossroads with a clock a little ahead of the best.
const jump=(s,clock)=>p.evaluate(([s,clock])=>{const d=__debug.drive;d.clock=clock;d.s=s;d.offset=d.laneAt(s);d.relativeYaw=0;d.speed=d.wheelSpeed=27;},[s,clock]);
await jump(gates[1]-260,171.6-1.1-260/27);
await p.waitForTimeout(1500);
await clip('sectors',15,async()=>{
  await p.waitForFunction(()=>!document.querySelector('#trial-banner').classList.contains('off'),null,{timeout:30000});
  await still('sectors-1');
});
await jump(gates[2]-200,240.8+.7-200/27);
await p.waitForFunction(()=>!document.querySelector('#trial-banner').classList.contains('off'),null,{timeout:30000});
await still('sectors-2');
await jump(await p.evaluate(()=>course.finish-120),341.2-.8-120/27);
await p.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:60000});
await p.evaluate(()=>{window.padOn=false;});
await p.waitForTimeout(2600);
await p.evaluate(()=>document.querySelector('#trial-details').click());await p.waitForTimeout(800);
await still('sectors-3');
await p.evaluate(()=>{document.querySelector('#trial-details').click();document.querySelector('#trial-menu-button').click();});await p.waitForTimeout(1500);

// ---- The day's challenge ----
await clip('daily',14,async()=>{
  await p.waitForTimeout(600);
  await p.evaluate(()=>document.querySelector('#trial-modes-open').click());
  await p.waitForTimeout(1200);
  await p.evaluate(()=>document.querySelector('[data-run="daily"]').focus());
  await p.waitForTimeout(1200);await key('Enter');
  await running();await p.evaluate(()=>{window.padOn=true;});
});
await still('daily-1');
await p.evaluate(()=>{window.padOn=false;});
await b.close();
log('done',out);
