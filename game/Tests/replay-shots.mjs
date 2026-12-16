// Screenshots of the replay surfaces for review (hill-climb rounds), drawn
// with software GL. Not an assertion test.
//   node Tests/replay-shots.mjs [out dir] [page]   (default .scratch/replay-shots)
// Writes <state>-<size>.jpg for desktop 1920x1080, laptop 1366x768 and a
// phone (844x390 landscape and 390x844 portrait, touch). The run is recorded
// once in a page that does not draw (fast); every drawn size loads its tape
// from storage, and the desktop drives only the last 100 m for the results.
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
const out=process.argv[2]||'.scratch/replay-shots',page=process.argv[3]||'dist/index.html';
mkdirSync(out,{recursive:true});
const url='file://'+process.cwd()+'/'+page;
// On the Windows PC, ANGLE's GL backend compiles in parallel (D3D11 stalls for seconds a frame); SwiftShader elsewhere.
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.platform==='win32'?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const harness=()=>{
  let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1};
  window.ok=()=>Boolean(fn&&document.body.dataset.ready==='1');
  // The boot draws its first frame through requestAnimationFrame: step it while waiting.
  window.pump=()=>{if(window.ok())return true;if(fn){if(!n)n=performance.now();fn(n+=1000/30);}return false;};
  window.advance=(seconds,hz=30)=>{for(let i=0;i<seconds*hz;i++){if(!n)n=performance.now();fn(n+=1000/hz);}};
  const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,id:'Xbox Wireless Controller (STANDARD GAMEPAD)',axes:[0,0,0,0],buttons};window.padOn=false;
  const real=navigator.getGamepads?.bind(navigator);
  navigator.getGamepads=()=>window.padOn?[window.pad]:real?real():[];
  let car=null;
  const pilot=cruise=>{
    const C=window.course,P=C.points,q=s=>document.querySelector(s),wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
    car??=window.__debug.scene.children.find(o=>o.getObjectByName?.('Steering'));
    const at=s=>{const i=Math.max(0,Math.min(P.length-2,Math.floor(s/2))),t=s/2-i,a=P[i],c=P[i+1];
      return {x:a[0]+(c[0]-a[0])*t,y:a[1]+(c[1]-a[1])*t,yaw:Math.atan2(c[1]-a[1],c[0]-a[0]),grade:(c[2]-a[2])/2};};
    const laneAt=s=>{const k=P[Math.max(0,Math.min(P.length-1,Math.round(s/2)))];return Math.max(3.5,k[3]*3.25+k[4])-(k[5]||0)-1.75;};
    const d=window.__debug.drive,s=d.s,speed=d.speed,x=car.position.x,y=car.position.z,yaw=-car.rotation.y;
    const target=at(s+11),lane=laneAt(s+11);
    const error=wrap(Math.atan2(target.y+Math.cos(target.yaw)*lane-y,target.x-Math.sin(target.yaw)*lane-x)-yaw);
    const lock=Math.min(.55,Math.atan(12.5*2.47/(1+speed*speed)));
    const resistance=cruise*(.013+.00031*cruise)+.16+9.81*at(s).grade;
    const throttle=Math.max(0,Math.min(1,(resistance+3*(cruise-speed))/6.85));
    const steer=Math.max(-1,Math.min(1,Math.atan(2*2.47*Math.sin(error)/11)/lock));
    const raw=u=>Math.abs(u)<1e-4?0:Math.sign(u)*(.12+.88*Math.abs(u));
    window.pad.axes[0]=raw(steer);buttons[7].value=raw(throttle);buttons[7].pressed=throttle>.05;
  };
  window.autopilot=(seconds,cruise=18)=>{window.padOn=true;
    for(let i=0;i<seconds*30;i++){if(document.body.dataset.trial==='running')pilot(cruise);if(!n)n=performance.now();fn(n+=1000/30);
      if(document.body.dataset.trial==='finished')break;}
    window.pad.axes[0]=0;buttons[7].value=0;buttons[7].pressed=false;window.padOn=false;};
};
const KEY='vouliagmeni.replay.v1.last';
async function context(name,width,height,touch,tape,hash='#debug&quality=low&m=10450'){
  const ctx=await b.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:touch,isMobile:touch});
  const p=await ctx.newPage();p.setDefaultTimeout(900000);
  p.on('pageerror',e=>console.log(name,'pageerror',e.message));
  await p.addInitScript(harness);
  // No controller-setup prompt on the first pad press.
  await p.addInitScript(()=>{try{const k='vouliagmeni.settings.v1',s=JSON.parse(localStorage.getItem(k)||'{}');s.padReady=true;localStorage.setItem(k,JSON.stringify(s));}catch{}});
  if(tape)await p.addInitScript(([k,t])=>{localStorage.setItem(k,t);},[KEY,tape]);
  await p.goto(url+hash);
  await p.waitForFunction(()=>window.pump(),null,{polling:250});
  await p.evaluate(()=>advance(1));
  const shot=async state=>{await p.evaluate(()=>advance(.4));await p.screenshot({path:`${out}/${state}-${name}.jpg`,quality:80});console.log('shot',state,name);};
  return {p,shot,ctx,touch,width,height};
}
async function replayStates({p,shot,touch,width,height},tape){
  // The recorded run (not the short drive to the results), from storage.
  await p.evaluate(([k,t])=>{localStorage.setItem(k,t);window.game.theatre.tapes.last=null;},[KEY,tape]);
  await p.evaluate(()=>window.game.theatre.screen.open());
  await p.waitForFunction(()=>window.game.theatre.replay.active,null,{polling:250});
  await p.evaluate(()=>advance(3));
  // After a few seconds of play without input the controls may recede; a
  // mouse move (a tap on phones) brings them back.
  await shot('receded');
  if(touch)await p.touchscreen.tap(width/2,height/3);else await p.mouse.move(width/2,height/3);
  await shot('playing');
  if(!touch){
    // H hides the interface, again brings it back. Tab moves keyboard focus.
    await p.keyboard.press('KeyH');await shot('hidden');await p.keyboard.press('KeyH');
    await p.keyboard.press('Tab');await shot('focus');await p.mouse.move(width/2,height/4);
  }
  await p.evaluate(()=>window.game.theatre.replay.pause());
  await shot('paused');
  await p.evaluate(()=>{const R=window.game.theatre.replay;R.setRate(.25);R.setCamera('trackside');R.play();advance(2);});
  await shot('slow-trackside');
  await p.evaluate(()=>{const R=window.game.theatre.replay;R.setRate(1);R.setCamera('drone');advance(1);});
  await shot('drone');
  await p.evaluate(()=>{window.padOn=true;window.pad.buttons[0].pressed=true;advance(.1);window.pad.buttons[0].pressed=false;advance(.1);
    const R=window.game.theatre.replay;R.setCamera('auto');R.pause();});
  await shot('pad');
  await p.evaluate(()=>{window.padOn=false;const R=window.game.theatre.replay;R.seek(R.duration);});
  await shot('ended');
}
try{
  // The run: 400 m to the line, recorded without drawing.
  const rec=await context('record',960,540,false,null,'#debug&norender&m=10150');
  await rec.p.keyboard.press('Enter');
  await rec.p.evaluate(()=>autopilot(90,24));
  await rec.p.waitForFunction(k=>localStorage[k],KEY,{polling:250});
  const tape=await rec.p.evaluate(k=>localStorage[k],KEY);
  await rec.ctx.close();
  console.log('tape',tape.length,'base64 chars');
  // Desktop: the last 100 m drawn, the results with Replay, then the replay.
  const desk=await context('desktop',1920,1080,false,tape);
  await desk.p.keyboard.press('Enter');
  await desk.p.evaluate(()=>autopilot(30,24));
  await desk.p.evaluate(()=>advance(1.5));
  await desk.shot('results');
  await replayStates(desk,tape);
  await desk.ctx.close();
  for(const [name,w,h,touch] of [['laptop',1366,768,false],['phone',844,390,true],['portrait',390,844,true]]){
    const c=await context(name,w,h,touch,tape);
    await replayStates(c,tape);
    await c.ctx.close();
  }
}finally{await b.close();}
