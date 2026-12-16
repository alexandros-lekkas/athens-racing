// Showcase captures for the multiplayer lane: 1280x720, High graphics, real input.
//   node Tests/rooms-showcase.mjs http://127.0.0.1:9652 <out dir>
// Writes contact-1.jpg, contact-2.jpg, contact.webm, spectate-1.jpg, spectate.webm,
// reactions-1.jpg, results-1.jpg and results.webm. Clips are screencast frames encoded to
// VP8 by the ffmpeg that Playwright installs. Windows draws through ANGLE GL (lane brief).
import {chromium} from 'playwright';
import {mkdirSync,readdirSync,existsSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {spawn} from 'node:child_process';
const base=process.argv[2]||'http://127.0.0.1:9652',out=process.argv[3]||'.scratch/showcase';
mkdirSync(out,{recursive:true});
const angle=process.platform==='win32'?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'];
const browser=await chromium.launch({args:[...angle,'--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
const t0=Date.now(),log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(1).padStart(6),...a);
const size={width:1280,height:720};
// Playwright's own ffmpeg (it records videos with it): mjpeg in, VP8 webm out.
function ffmpegPath(){
  const roots=[process.env.PLAYWRIGHT_BROWSERS_PATH,join(homedir(),'AppData/Local/ms-playwright'),join(homedir(),'.cache/ms-playwright')].filter(Boolean);
  for(const r of roots){if(!existsSync(r))continue;for(const d of readdirSync(r).filter(d=>d.startsWith('ffmpeg')))for(const f of readdirSync(join(r,d)))if(/^ffmpeg/.test(f))return join(r,d,f);}
  return null;
}
const ffmpeg=ffmpegPath();
log('ffmpeg',ffmpeg);
async function clip(page,name,ms,during){
  const cdp=await page.context().newCDPSession(page);
  const frames=[],start=Date.now();
  cdp.on('Page.screencastFrame',f=>{frames.push({t:Date.now()-start,data:Buffer.from(f.data,'base64')});cdp.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{});});
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:82,maxWidth:1280,maxHeight:720,everyNthFrame:1});
  await Promise.all([during?.(),page.waitForTimeout(ms)]);
  await cdp.send('Page.stopScreencast');await cdp.detach();
  if(!ffmpeg||!frames.length){log('no video',name,frames.length);return;}
  const file=join(out,name+'.webm');
  const p=spawn(ffmpeg,['-loglevel','error','-f','image2pipe','-c:v','mjpeg','-r','25','-i','pipe:0','-y','-an','-c:v','libvpx-vp9','-qmin','4','-qmax','40','-crf','10','-b:v','2M','-deadline','realtime','-cpu-used','8','-row-mt','1',file]);
  p.stderr.on('data',d=>process.stderr.write(d));
  p.stdin.on('error',e=>log('encoder stopped',e.code));
  const done=new Promise(r=>p.on('close',r));
  // A constant 25 frames a second: each tick shows the latest frame captured by then.
  let k=0;
  for(let t=0;t<ms&&p.exitCode===null&&!p.stdin.destroyed;t+=40){while(k+1<frames.length&&frames[k+1].t<=t)k++;if(!p.stdin.write(frames[k].data))await new Promise(r=>{p.stdin.once('drain',r);p.once('close',r);});}
  p.stdin.end();await done;
  if(existsSync(file))log('video',name,(statSync(file).size/1e6).toFixed(1),'MB',frames.length,'frames');else log('no video',name);
}
async function load(url,name){
  const context=await browser.newContext({viewport:size});
  const page=await context.newPage();
  page.setDefaultTimeout(300000);
  page.on('pageerror',e=>console.error(name,e.message));
  await page.addInitScript(()=>{
    addEventListener('blur',e=>e.stopImmediatePropagation(),true);
    Object.defineProperty(Document.prototype,'hidden',{get:()=>false});
    Object.defineProperty(Document.prototype,'visibilityState',{get:()=>'visible'});
    // A pad the autopilot drives: right trigger and left stick.
    const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
    window.pad={connected:true,mapping:'standard',index:0,id:'Xbox Wireless Controller',axes:[0,0,0,0],buttons,timestamp:0};window.padOn=false;
    const real=navigator.getGamepads?.bind(navigator);
    navigator.getGamepads=()=>window.padOn?[window.pad]:real?real():[];
    // Hold the right-hand lane at `cruise` m/s, steering towards a point 14 m ahead.
    window.autopilot=cruise=>{
      window.padOn=true;window.autopilotOn=true;
      const step=()=>{
        if(!window.autopilotOn){window.pad.axes[0]=0;buttons[7].value=0;buttons[7].pressed=false;return;}
        const d=window.__debug?.game?.drive;
        if(d){
          const P=window.course.points,wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
          const ahead=d.s+14,i=Math.max(0,Math.min(P.length-2,Math.floor(ahead/2))),a=P[i],b=P[i+1];
          const yaw=Math.atan2(b[1]-a[1],b[0]-a[0]),off=d.laneAt(ahead);
          const tx=a[0]-Math.sin(yaw)*off,ty=a[1]+Math.cos(yaw)*off,q=d.pose();
          const err=wrap(Math.atan2(ty-q.y,tx-q.x)-q.yaw);
          window.pad.axes[0]=Math.max(-1,Math.min(1,err*2.4));
          const v=d.speed,gas=v<cruise?Math.min(1,(cruise-v)*.4):0;
          buttons[7].value=gas;buttons[7].pressed=gas>.05;
          window.pad.timestamp++;
        }
        requestAnimationFrame(step);
      };
      step();
    };
  });
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]',{state:'attached'});
  return page;
}
const shot=async(p,name)=>{await p.screenshot({path:join(out,name+'.jpg'),quality:86});log('shot',name);};
const q='#quality=high&chase&debug';
try{
  const A=await load(base+'/play'+q,'A');
  await A.waitForSelector('body[data-trial=running]',{state:'attached'});
  await A.keyboard.press('Escape');
  await A.click('#trial-online-pause');
  await A.fill('#peer-name','Alexandros');
  await A.click('#peer-host');
  await A.waitForSelector('#peer-copy:enabled');
  await A.click('#peer-mode');
  const code=await A.textContent('#peer-key');
  const B=await load(base+`/play?room=${code}${q}`,'B');
  await B.evaluate(()=>window.__debug.game.rooms.open());
  await B.fill('#peer-name','Niki');
  await B.click('#peer-join');
  await B.waitForSelector('#peer-action:visible');
  await B.click('#peer-action');
  await A.waitForSelector('#peer-action:enabled');
  await A.click('#peer-action');
  for(const p of [A,B])await p.waitForSelector('body[data-trial=running]',{state:'attached'});
  log('racing');
  // Contact: A parks in the lane; B arrives on autopilot and noses into it (B's chase view).
  const s0=await A.evaluate(()=>window.course.start+300);
  await A.evaluate(s0=>{const d=window.__debug.game.drive;d.autoHold=false;d.s=s0;d.offset=d.laneAt(s0);d.relativeYaw=0;d.speed=d.wheelSpeed=0;d.world?.clearCar(d);},s0);
  await A.waitForTimeout(1500);
  await B.evaluate(s0=>{const d=window.__debug.game.drive;d.autoHold=false;d.s=s0-50;d.offset=d.laneAt(s0);d.relativeYaw=0;d.speed=d.wheelSpeed=9;d.world?.clearCar(d);window.autopilot(13);},s0);
  await clip(B,'contact',14000,async()=>{
    await B.waitForFunction(()=>window.__debug.game.drive.impact?.material==='car',null,{timeout:12000}).catch(()=>log('no contact seen'));
    await shot(B,'contact-1');
    await B.waitForTimeout(2500);
    await shot(B,'contact-2');
  });
  // Spectating: A retires and watches B drive on; B reacts and honks.
  await A.evaluate(()=>window.__debug.game.rooms.open());
  await A.click('#peer-retire');
  await A.waitForSelector('#peer-watch:visible');
  await clip(A,'spectate',15000,async()=>{
    await A.click('#peer-watch');
    await A.waitForTimeout(3500);
    await B.keyboard.press('Digit1');
    await A.waitForTimeout(1000);
    await shot(A,'spectate-1');
    await A.waitForTimeout(2500);
    await B.keyboard.down('n');await A.waitForTimeout(400);
    await shot(A,'reactions-1');
    await A.waitForTimeout(600);await B.keyboard.up('n');
    await A.waitForTimeout(1500);
    await B.keyboard.press('Digit4');
  });
  // The final order: B reports a finish; A sees the results and sends GG.
  await B.evaluate(()=>{window.autopilotOn=false;});
  await B.evaluate(()=>window.__debug.game.rooms.finish(398.734));
  await A.waitForFunction(()=>window.__debug.game.rooms.room?.done,null,{timeout:30000});
  await A.waitForSelector('#peer-podium:not([hidden])',{state:'attached'});
  await clip(A,'results',11000,async()=>{
    await A.waitForTimeout(2500);
    await A.keyboard.press('Digit4');
    await A.waitForTimeout(800);
    await shot(A,'results-1');
    await B.evaluate(()=>window.__debug.game.rooms.room.react(0));
  });
  await browser.close();
  console.log('SHOWCASE OK',readdirSync(out).join(' '));
}catch(e){console.error(e);await browser.close();process.exit(1);}
