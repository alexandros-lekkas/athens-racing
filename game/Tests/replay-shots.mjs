// Screenshots of the replay surfaces for review (hill-climb rounds), drawn
// with software GL. Not an assertion test.
//   node Tests/replay-shots.mjs [out dir] [page]   (default .scratch/replay-shots)
// Writes <state>-<size>.jpg for desktop 1920x1080, laptop 1366x768 and a
// phone (844x390 landscape and 390x844 portrait, touch). One run is driven on
// the desktop; the other sizes load its tape from storage.
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
const out=process.argv[2]||'.scratch/replay-shots',page=process.argv[3]||'dist/index.html';
mkdirSync(out,{recursive:true});
const url='file://'+process.cwd()+'/'+page;
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const harness=()=>{
  let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1};
  window.ok=()=>Boolean(fn&&document.body.dataset.ready==='1');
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
async function context(name,width,height,touch,tape){
  const ctx=await b.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:touch,isMobile:touch});
  const p=await ctx.newPage();p.setDefaultTimeout(240000);
  p.on('pageerror',e=>console.log(name,'pageerror',e.message));
  await p.addInitScript(harness);
  if(tape)await p.addInitScript(t=>{localStorage.setItem('vouliagmeni.replay.v1.last',t);},tape);
  await p.goto(url+'#debug&quality=low&m=10150');
  await p.waitForFunction(()=>window.ok(),null,{polling:250});
  await p.evaluate(()=>advance(1));
  const shot=async state=>{await p.evaluate(()=>advance(.4));await p.screenshot({path:`${out}/${state}-${name}.jpg`,quality:80});console.log('shot',state,name);};
  return {p,shot,ctx};
}
async function replayStates({p,shot},fromResults){
  if(fromResults){
    await p.evaluate(()=>document.querySelector('#trial-replay').click());
  }else await p.evaluate(()=>window.game.theatre.screen.open());
  await p.waitForFunction(()=>window.game.theatre.replay.active);
  await p.evaluate(()=>advance(3));
  await shot('playing');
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
  const desk=await context('desktop',1920,1080,false);
  await desk.p.keyboard.press('Enter');
  await desk.p.evaluate(()=>autopilot(90,24));
  await desk.p.evaluate(()=>advance(1.5));
  await desk.shot('results');
  await desk.p.waitForFunction(()=>localStorage['vouliagmeni.replay.v1.last']);
  const tape=await desk.p.evaluate(()=>localStorage['vouliagmeni.replay.v1.last']);
  await replayStates(desk,true);
  await desk.ctx.close();
  for(const [name,w,h,touch] of [['laptop',1366,768,false],['phone',844,390,true],['portrait',390,844,true]]){
    const c=await context(name,w,h,touch,tape);
    await replayStates(c,false);
    await c.ctx.close();
  }
}finally{await b.close();}
