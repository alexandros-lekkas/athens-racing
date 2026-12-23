// Full-run replay in a real browser: drive a short practice run to the line,
// open Replay from the results, play, pause, scrub, slow motion, every camera,
// then Back restores the results with the car where it stopped.
// Usage: node Tests/replay.mjs [page]   (default dist/index.html)
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const page=process.argv[2]||'dist/index.html';
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
try{
 const p=await b.newPage({viewport:{width:960,height:540}});p.setDefaultTimeout(90000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
 await p.addInitScript(()=>{let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1};window.ok=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#boot[aria-valuenow="100"]')&&document.querySelector('#trial-clock'));
  // DriverInput queues DOM edges until their timestamps reach the simulated
  // frame. On software GL wall time can outrun this manually stepped clock.
  // Date each real key event at the same instant as its enclosing test step.
  for(const type of ['keydown','keyup'])addEventListener(type,event=>{
   if(n)Object.defineProperty(event,'timeStamp',{value:n});
  },true);
  const q=s=>document.querySelector(s);
  const snap=()=>({kmh:+q('aside b').textContent,clock:q('#trial-clock').textContent,state:document.body.dataset.trial,progress:q('progress').value,lights:q('#trial-lights').dataset.n});
  window.advance=(seconds,hz=30)=>{for(let i=0;i<seconds*hz;i++){if(!n)n=performance.now();fn(n+=1000/hz);}return snap();};
  // A standard pad the autopilot drives: stick and right trigger.
  const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,axes:[0,0,0,0],buttons};window.padOn=false;
  const real=navigator.getGamepads?.bind(navigator);
  navigator.getGamepads=()=>window.padOn?[window.pad]:real?real():[];
  // Tools/lap.js autopilot, computed from the page's course and the car's pose:
  // aim 11 m ahead at the right-hand lane, hold `cruise` m/s.
  let car=null;
  const pilot=(cruise,pedal=true)=>{
   const C=window.course,P=C.points,wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
   car??=window.__debug.scene.children.find(o=>o.getObjectByName?.('Steering'));
   const at=s=>{const i=Math.max(0,Math.min(P.length-2,Math.floor(s/2))),t=s/2-i,a=P[i],c=P[i+1];
    return {x:a[0]+(c[0]-a[0])*t,y:a[1]+(c[1]-a[1])*t,yaw:Math.atan2(c[1]-a[1],c[0]-a[0]),grade:(c[2]-a[2])/2};};
   const laneAt=s=>{const k=P[Math.max(0,Math.min(P.length-1,Math.round(s/2)))];return Math.max(3.5,k[3]*3.25+k[4])-(k[5]||0)-1.75;};
   const s=+q('progress').value+C.start,speed=+q('aside b').textContent/3.6,x=car.position.x,y=car.position.z,yaw=-car.rotation.y;
   const target=at(s+11),lane=laneAt(s+11);
   const error=wrap(Math.atan2(target.y+Math.cos(target.yaw)*lane-y,target.x-Math.sin(target.yaw)*lane-x)-yaw);
   const lock=Math.min(.55,Math.atan(12.5*2.47/(1+speed*speed)));
   const resistance=cruise*(.013+.00031*cruise)+.16+9.81*at(s).grade;
   const throttle=Math.max(0,Math.min(1,(resistance+3*(cruise-speed))/6.85));
   const steer=Math.max(-1,Math.min(1,Math.atan(2*2.47*Math.sin(error)/11)/lock));
   // Undo the pad dead zone of Tools/gamepad.js so the car gets exactly this input.
   const raw=u=>Math.abs(u)<1e-4?0:Math.sign(u)*(.12+.88*Math.abs(u));
   window.pad.axes[0]=raw(steer);buttons[7].value=pedal?raw(throttle):0;buttons[7].pressed=pedal&&throttle>.05;
  };
  // The stick only, keeping the car in its lane while the keyboard drives
  // (W alone is the throttle): the input checks below are about the keys,
  // and the start boulevard's median is solid.
  window.steer=seconds=>{
   window.padOn=true;let r;
   for(let i=0;i<seconds*30;i++){if(document.body.dataset.trial==='running')pilot(0,false);if(!n)n=performance.now();fn(n+=1000/30);r=snap();}
   window.pad.axes[0]=0;
   return r;};
  window.autopilot=(seconds,cruise=18)=>{
   window.padOn=true;let r;
   for(let i=0;i<seconds*30;i++){if(document.body.dataset.trial==='running')pilot(cruise);if(!n)n=performance.now();fn(n+=1000/30);
    r=snap();if(r.state==='finished')break;}
   window.pad.axes[0]=0;buttons[7].value=0;buttons[7].pressed=false;
   return r;};
 });
 const step=s=>p.evaluate(s=>advance(s),s);
 await p.goto('file://'+process.cwd()+'/'+page+'#norender&debug&m=10150');
 await p.waitForFunction(()=>window.ok(),null,{polling:100});
 await step(.2);
 await p.keyboard.press('Enter');
 let r=await p.evaluate(()=>autopilot(90,24));
 assert.equal(r.state,'finished','reached the line: '+JSON.stringify(r));
 const T=()=>p.evaluate(()=>{const t=window.game.theatre,R=t.replay,c=window.__debug.camera.position,car=window.__debug.drive;
   return {active:R.active,playing:R.playing,time:R.time,duration:R.duration,rate:R.rate,camera:R.camera,view:document.body.dataset.view,
    n:t.tapes.last?.n??0,s:car.s,cam:[c.x,c.y,c.z],
    drawn:window.__debug.scene.children.find(o=>o.getObjectByName?.('Steering'))?.position.toArray()};});
 let t=await T();
 assert.ok(t.n>20*10,'a tape of the run: '+t.n+' samples');
 const finishS=t.s;
 // polling: the stubbed requestAnimationFrame above never fires, so a default wait looks only once.
 await p.waitForFunction(()=>localStorage['vouliagmeni.replay.v1.last']?.length>100,null,{polling:100});
 const stored=await p.evaluate(()=>localStorage['vouliagmeni.replay.v1.last'].length);
 console.log('tape',t.n,'samples, stored',stored,'base64 chars');
 assert.equal(await p.evaluate(()=>document.querySelector('#trial-replay').hidden),false,'Replay offered');
 await step(1);
 await p.evaluate(()=>document.querySelector('#trial-replay').click());
 await p.waitForFunction(()=>window.game.theatre.replay.active,null,{polling:100});
 await step(.1);
 t=await T();
 assert.equal(t.view,'replay','replay screen open');
 assert.ok(t.playing&&t.time>0&&t.time<.5,'plays from the start: '+t.time);
 const startDrawn=t.drawn;
 r=await step(2);t=await T();
 assert.ok(Math.abs(t.time-2.1)<.15,'real time: '+t.time);
 assert.equal(t.s,finishS,'the live car stays where it stopped');
 const moved=Math.hypot(t.drawn[0]-startDrawn[0],t.drawn[2]-startDrawn[2]);console.log('moved',moved.toFixed(1),'m in 2 s');
 assert.ok(moved>4,'the drawn car moves: '+moved);
 // Pause and scrub.
 await p.evaluate(()=>window.game.theatre.replay.pause());
 const paused=(await T()).time;await step(1);
 assert.equal((await T()).time,paused,'paused');
 await p.evaluate(()=>window.game.theatre.replay.seek(0));await step(.1);
 t=await T();
 assert.ok(Math.hypot(t.drawn[0]-startDrawn[0],t.drawn[2]-startDrawn[2])<3,'scrubbed back to the start');
 // Slow motion.
 await p.evaluate(()=>{const R=window.game.theatre.replay;R.setRate(.25);R.play();});
 const a=(await T()).time;await step(2);
 assert.ok(Math.abs((await T()).time-a-.5)<.06,'quarter speed');
 await p.evaluate(()=>window.game.theatre.replay.setRate(1));
 // Every camera puts the eye somewhere sensible near the car.
 for(const cam of ['chase','cockpit','trackside','drone','auto']){
  await p.evaluate(c=>window.game.theatre.replay.setCamera(c),cam);
  await step(.5);t=await T();
  const d=Math.hypot(t.cam[0]-t.drawn[0],t.cam[1]-t.drawn[1],t.cam[2]-t.drawn[2]);
  assert.ok(t.cam.every(Number.isFinite),'finite eye '+cam);
  assert.ok(d<(cam==='trackside'?400:30),cam+' eye '+d.toFixed(1)+' m from the car');
  if(cam==='cockpit')assert.ok(d<2,'cockpit eye in the car: '+d);
  console.log(cam,'eye',d.toFixed(1),'m from the car');
 }
 // Play to the end, then Back.
 await p.evaluate(()=>{const R=window.game.theatre.replay;R.seek(R.duration-.5);R.play();});
 await step(1);t=await T();
 assert.ok(!t.playing&&Math.abs(t.time-t.duration)<1e-6,'stops at the end');
 await p.keyboard.press('Escape');await step(.3);
 t=await T();
 assert.equal(t.active,false);assert.equal(t.view,'finished','back on the results');
 assert.ok(Math.hypot(t.drawn[0]-(await p.evaluate(()=>window.__debug.drive.pose().x)),0)<.5,'car back at the line');
 // What recording costs while driving: one frame() on the live car, and the buffer for ten minutes.
 const cost=await p.evaluate(()=>{
  const {Tape}=window.game.theatre.tape.constructor?{Tape:window.game.theatre.tape.constructor}:{};
  const d=window.__debug.drive,tape=new Tape(),pose=d.pose();
  const clock=d.clock;tape.begin(d,{});
  const n=20000,t0=performance.now();
  for(let i=0;i<n;i++){d.clock=clock+i/60;tape.frame(d,pose,0,0);}
  const us=(performance.now()-t0)/n*1000;d.clock=clock;
  return {us,frames:tape.n,bytes:tape.data.byteLength};
 });
 console.log(`recording: ${cost.us.toFixed(2)} µs a frame on the live car; ${(cost.bytes/1048576).toFixed(2)} MB buffer for ${(cost.frames/20/60).toFixed(1)} min`);
 assert.ok(cost.us<20,'recording under 20 µs a frame');
 // The camera choice is kept in this browser across a reload.
 await p.evaluate(()=>window.game.theatre.replay.setCamera('drone'));
 assert.equal(await p.evaluate(()=>localStorage['vouliagmeni.replay.v1.camera']),'drone');
 await p.reload();
 await p.waitForFunction(()=>window.ok(),null,{polling:100,timeout:300000});
 assert.equal(await p.evaluate(()=>window.game.theatre.replay.camera),'drone','camera choice survives a reload');
 assert.ok(await p.evaluate(()=>window.game.theatre.replay.has('last')),'the last run survives a reload');
 assert.deepEqual(errors,[],'no page errors');
 console.log('replay ok');
}finally{await b.close();}
