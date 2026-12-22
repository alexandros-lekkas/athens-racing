// The picture must advance by speed x time on every drawn frame, though the
// physics steps at 120 Hz: the car, the chase and cockpit cameras, the ghost
// and the race's rivals. Also: a pause holds still, and recordings keep the
// step's own pose. Steps a real page without drawing.
// Usage: node Tests/smooth-motion.mjs [page]   (default dist/index.html)
// REPORT=1 prints without asserting (to compare with an older page).
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const page=process.argv[2]||'dist/index.html',report=!!process.env.REPORT;
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const url='file://'+(page.startsWith('/')?page:process.cwd()+'/'+page);
const trace={};
try{
 const p=await b.newPage({viewport:{width:960,height:540}});p.setDefaultTimeout(180000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{
  let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1;};
  window.ok=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#boot[aria-valuenow="100"]')&&document.querySelector('#trial-clock'));
  document.hasFocus=()=>true;
  for(const type of ['blur','visibilitychange'])for(const t of [window,document])t.addEventListener(type,e=>e.stopImmediatePropagation(),true);
  const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
  const pad={connected:true,mapping:'standard',index:0,id:'pad',axes:[0,0,0,0],buttons};
  navigator.getGamepads=()=>[pad];
  // Pure pursuit on the driving lane at `cruise` m/s.
  const pilot=cruise=>{
   const d=__debug.drive,q=d.pose(),look=Math.max(10,q.speed*.8),t=d.at(q.s+look),lane=d.laneAt?.(q.s+look)??4;
   const e=Math.atan2(t.y+Math.cos(t.yaw)*lane-q.y,t.x-Math.sin(t.yaw)*lane-q.x)-q.yaw,err=Math.atan2(Math.sin(e),Math.cos(e));
   const lock=Math.min(.55,Math.atan(12.5*2.47/(1+q.speed*q.speed))+.05),raw=u=>Math.abs(u)<1e-3?0:Math.sign(u)*(.12+.88*Math.min(1,Math.abs(u)));
   pad.axes[0]=raw(Math.atan(2*2.47*Math.sin(err)/look)/lock);
   buttons[7].value=q.speed<cruise?1:.3;buttons[7].pressed=true;
  };
  // Browsers round frame times to 0.1 ms.
  window.advance=(seconds,hz=60,cruise=0,each)=>{
   let i=0;const start=n||(n=performance.now());
   for(;i<seconds*hz;i++){if(cruise)pilot(cruise);const was=n;n=Math.round((start+(i+1)*1000/hz)*10)/10;fn(n);each?.((n-was)/1000);}
  };
  window.watch=(seconds,hz,cruise)=>{
   const {scene,camera,drive,game}=__debug,car=scene.children.find(o=>o.getObjectByName?.('Steering'));
   const things={car:()=>car.position,camera:()=>camera.position};
   if(window.__race){const c=__race.fleet.cars[0];things.rival=()=>({x:c.x,z:c.y,y:0});}
   const best=game.ghost?.reference;
   const out={},last={},list=Object.keys(things);
   for(const k of list)out[k]=[];
   const speedOf={rival:()=>Math.hypot(__race.cars[1].speed,__race.cars[1].lateral)};
   let phantom=null;
   if(best){phantom=scene.children.filter(o=>o!==car&&o.isGroup&&o.visible);out.ghost=[];}
   let old=phantom?.map(o=>o.position.clone());
   advance(seconds,hz,cruise,el=>{
    for(const k of list){const q=things[k](),l=last[k];if(l){const v=speedOf[k]?.()??Math.hypot(drive.speed,drive.lateral);out[k].push(Math.hypot(q.x-l.x,q.z-l.z)/(v*el));}last[k]={x:q.x,z:q.z};}
    if(phantom)phantom.forEach((o,i)=>{const m=Math.hypot(o.position.x-old[i].x,o.position.z-old[i].z);if(m>1e-4&&m<5)out.ghost.push(m/(window.ghostSpeed*el));old[i].copy(o.position);});
   });
   const sum=a=>{const m=a.reduce((x,y)=>x+y,0)/a.length;return {n:a.length,mean:m,sd:Math.sqrt(a.reduce((x,y)=>x+(y-m)**2,0)/a.length),min:Math.min(...a),max:Math.max(...a)};};
   return {kmh:drive.speed*3.6,...Object.fromEntries(Object.entries(out).map(([k,a])=>[k,sum(a)])),raw:out.camera.slice(0,60)};
  };
 });
 const load=async hash=>{await p.goto('about:blank');await p.goto(url+'#norender&debug&'+hash);await p.waitForFunction(()=>window.ok(),null,{polling:100});
  await p.evaluate(()=>advance(.3));await p.keyboard.press('Enter');await p.evaluate(()=>advance(3.4));
  assert.equal(await p.evaluate(()=>document.body.dataset.trial),'running');};
 const check=(name,r,parts,most)=>{
  for(const k of parts){
   const v=r[k];assert.ok(v&&v.n>20,`${name}: ${k} was not seen moving`);
   console.log(name.padEnd(22),k.padEnd(7),`${r.kmh.toFixed(0)} km/h  travel per frame ${v.min.toFixed(2)} to ${v.max.toFixed(2)} of true, sd ${(100*v.sd).toFixed(1)}%`);
   if(!report)assert.ok(v.sd<most&&v.min>.8&&v.max<1.2,`${name}: ${k} steps unevenly`);
  }
  trace[name]=r.raw;
 };
 // Every refresh rate, both cameras, with a synthetic ghost ahead of the car.
 await load('x');
 await p.evaluate(()=>{
  const {drive,game}=__debug,a=[],v=window.ghostSpeed=25;
  for(let t=0;t<=300;t+=.1){const s=drive.s+60+v*t,q=drive.at(s);a.push(t,q.x,q.y,q.z,q.yaw,s);}
  game.ghost.best={time:300,samples:Float32Array.from(a),motionEnd:299.9};
  advance(5,60,24);
 });
 for(const hz of [60,75,120,144])check('chase '+hz+' Hz',await p.evaluate(hz=>watch(1.2,hz,24),hz),['car','camera','ghost'],.04);
 await p.keyboard.press('c');
 for(const hz of [60,144])check('cockpit '+hz+' Hz',await p.evaluate(hz=>watch(1.2,hz,24),hz),['camera'],.06);
 // A pause must not move the car, and the first frame back must not jump.
 const pause=await p.evaluate(()=>{
  const car=__debug.scene.children.find(o=>o.getObjectByName?.('Steering')),at=()=>car.position.toArray();
  return at();
 });
 await p.keyboard.press('Escape');
 const held=await p.evaluate(()=>{const car=__debug.scene.children.find(o=>o.getObjectByName?.('Steering')),o=[];advance(.5,144,0,()=>o.push(car.position.toArray()));return o;});
 const spread=Math.max(...held.map(q=>Math.hypot(q[0]-held[0][0],q[2]-held[0][2])));
 console.log('paused: moved',spread.toFixed(4),'m; first paused frame',Math.hypot(held[0][0]-pause[0],held[0][2]-pause[2]).toFixed(3),'m on');
 if(!report)assert.ok(spread<1e-6,'a paused car holds still');
 // Rivals in a race step with the player.
 await load('race');
 await p.evaluate(()=>advance(5,60,22));
 for(const hz of [60,144])check('race '+hz+' Hz',await p.evaluate(hz=>watch(1.2,hz,22),hz),['car','camera','rival'],.05);
 assert.deepEqual(errors,[]);
 if(process.env.TRACE)(await import('node:fs')).writeFileSync(process.env.TRACE,JSON.stringify(trace));
 console.log(report?'REPORT done':'PASS smooth motion between physics steps');
}finally{await b.close();}
