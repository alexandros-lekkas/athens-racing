// The modes in a real page without drawing: a stage chosen on the mode
// screen and driven to its line by the autopilot, the day's challenge and
// its light, a drift run, and the reverse course from its grid to its line.
// Usage: node Tests/modes-flow.mjs [page]   (default dist/index.html, from game/)
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const page=process.argv[2]||'dist/index.html';
const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const t0=Date.now(),log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(0)+'s',...a);
try{
 const p=await b.newPage({viewport:{width:960,height:540}});p.setDefaultTimeout(120000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
 await p.addInitScript(()=>{
  let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1;};
  window.ok=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#boot[aria-valuenow="100"]')&&document.querySelector('#trial-clock'));
  for(const type of ['keydown','keyup'])addEventListener(type,e=>{if(n)Object.defineProperty(e,'timeStamp',{value:n});},true);
  window.results=[];addEventListener('athens:result',e=>window.results.push(e.detail));
  const q=s=>document.querySelector(s);
  const snap=()=>({state:document.body.dataset.trial,clock:q('#trial-clock').textContent,s:__debug.drive.s,speed:__debug.drive.speed,contacts:__debug.drive.contacts});
  window.advance=(seconds,hz=30)=>{for(let i=0;i<seconds*hz;i++){if(!n)n=performance.now();fn(n+=1000/hz);}return snap();};
  // A pad stub driven by Tools/lap.js's autopilot, computed on the live drive
  // (whichever direction its route runs).
  const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,axes:[0,0,0,0],buttons};window.padOn=false;
  navigator.getGamepads=()=>window.padOn?[window.pad]:[];
  const pilot=cruise=>{
   const d=__debug.drive,p=d.pose(),look=11,target=d.at(p.s+look),lane=d.laneAt(p.s+look);
   const error=Math.atan2(target.y+Math.cos(target.yaw)*lane-p.y,target.x-Math.sin(target.yaw)*lane-p.x)-p.yaw;
   const e=Math.atan2(Math.sin(error),Math.cos(error));
   const lock=Math.min(.55,Math.atan(12.5*2.47/(1+p.speed*p.speed)));
   const resistance=cruise*(.013+.00031*cruise)+.16+9.81*d.at(p.s).grade;
   const throttle=Math.max(0,Math.min(1,(resistance+3*(cruise-p.speed))/6.85));
   const steer=Math.max(-1,Math.min(1,Math.atan(2*2.47*Math.sin(e)/look)/lock));
   const raw=u=>Math.abs(u)<1e-4?0:Math.sign(u)*(.12+.88*Math.abs(u));
   pad.axes[0]=raw(steer);buttons[7].value=raw(throttle);buttons[7].pressed=throttle>.05;
  };
  window.autopilot=(seconds,cruise=20)=>{
   window.padOn=true;let r;
   for(let i=0;i<seconds*30;i++){if(document.body.dataset.trial==='running')pilot(cruise);if(!n)n=performance.now();fn(n+=1000/30);r=snap();if(r.state==='finished')break;}
   pad.axes[0]=0;buttons[7].value=0;buttons[7].pressed=false;
   return r;};
 });
 const url=hash=>'file://'+process.cwd()+'/'+page+'#norender&debug'+(hash?'&'+hash:'');
 const load=async hash=>{await p.goto(url(hash));await p.reload();await p.waitForFunction(()=>window.ok(),null,{polling:100});await p.evaluate(()=>advance(.2));};
 const keys=async(...k)=>{for(const key of k){await p.keyboard.press(key);await p.evaluate(()=>advance(.1));}};
 const stored=()=>p.evaluate(()=>({...localStorage}));
 await load();

 // ---- A stage from the mode screen ----
 await p.evaluate(()=>document.querySelector('#trial-modes-open').click());
 await p.evaluate(()=>advance(.3));
 const list=await p.evaluate(()=>[...document.querySelectorAll('#trial-modes [data-run]')].map(e=>e.dataset.run));
 assert.deepEqual(list,['full','stage-limanakia','stage-varkiza','stage-ribas','stage-lomvarda','race','daily','reverse'],'the mode screen lists the ways to drive');
 assert.equal(await p.evaluate(()=>document.activeElement.dataset.run),'full','focus starts on the chosen run');
 // Conditions, the last row, opens the settings of the next run (Tools/race-setup.js), then Start.
 const setup=()=>p.evaluate(()=>({stage:document.querySelector('#trial-modes').dataset.stage??null,rows:[...document.querySelectorAll('#trial-setup .row')].map(e=>e.dataset.id),
  focus:document.activeElement?.dataset.run||document.activeElement?.dataset.id||document.activeElement?.id,light:JSON.parse(localStorage.getItem('vouliagmeni.settings.v1')||'{}').light}));
 await keys('ArrowUp','Enter');
 let su=await setup();
 assert.equal(su.stage,'setup','Conditions opens');
 assert.deepEqual(su.rows,['light','weather','ghost'],'the time of day, the weather and the ghost (the target is the full course\'s)');
 assert.equal(su.focus,'light','the first row is focused');
 await keys('ArrowRight');su=await setup();
 assert.notEqual(su.light,'day','Right on Time of day changes the stored setting: '+su.light);
 await keys('ArrowLeft','ArrowDown','ArrowDown','ArrowDown');
 assert.equal((await setup()).focus,'trial-setup-start');
 await keys('Escape');su=await setup();
 assert.ok(su.stage==null&&su.focus==='trial-setup-open','Esc goes one step back, to the list: '+JSON.stringify(su));
 // Enter on a run starts it at once with those settings.
 await keys('ArrowDown','ArrowDown','ArrowDown','ArrowDown','Enter');
 assert.equal(await p.evaluate(()=>document.body.dataset.trial),'countdown','choosing a run starts it');
 assert.equal(await p.evaluate(()=>__debug.game.run().id),'stage-ribas','with the chosen stage');
 // Over a paused drive another run asks first, with Cancel in focus.
 if(await p.evaluate(()=>!!document.querySelector('#trial-pmodes'))){
 await keys('Escape');await p.evaluate(()=>{document.querySelector('#trial-pmodes').click();document.querySelector('[data-run="full"]').click();advance(.1);});
 assert.deepEqual(await p.evaluate(()=>[document.body.dataset.view,document.activeElement.id,__debug.game.run().id]),['confirm','trial-cancel','stage-ribas'],'the run stays until the player gives it up');
 await keys('Escape');assert.equal(await p.evaluate(()=>document.body.dataset.view),'modes');
 await keys('Escape','Escape');
 }
 let r=await p.evaluate(()=>advance(4));
 assert.equal(r.state,'running');
 assert.ok(r.s>5375-200&&r.s<5375+60,'the Ribas stage rolls up to its line: '+r.s);
 r=await p.evaluate(()=>autopilot(400,24));
 log('stage',JSON.stringify(r));
 assert.equal(r.state,'finished','the stage reaches its line');
 const stage=await p.evaluate(()=>({time:document.querySelector('#trial-time').textContent,result:results.at(-1),best:localStorage.getItem('vouliagmeni.best.stage-ribas.v1'),
  table:[...document.querySelectorAll('#trial-table>div')].map(d=>d.textContent)}));
 log('stage result',JSON.stringify(stage));
 assert.match(stage.time,/^1:\d\d\.\d{3}$/,'a 2.2 km stage takes a minute and a half');
 assert.equal(stage.result.run,'stage-ribas');assert.equal(stage.result.category,'stage-ribas');
 assert.ok(stage.result.counted&&stage.result.record,'the first counted stage run is a record');
 assert.ok(Math.abs(JSON.parse(stage.best)[0]-stage.result.time)<.001,'the stage best is stored under its own key');
 assert.ok(stage.table.length===1&&/Ribas/i.test(stage.table[0]),'Details shows the one sector');
 const keysNow=await stored();
 assert.ok(!keysNow['vouliagmeni.lomvarda.v1.10307'],'a stage never writes the full course best');
 assert.ok(keysNow['vouliagmeni.ghost.stage-ribas.v1'],'the stage keeps its own ghost');
 assert.equal(JSON.parse(keysNow['athens.results.v1']).runs['stage-ribas'].count,1);
 // Retry repeats the stage; the menu keeps it chosen.
 await keys('r');assert.equal(await p.evaluate(()=>__debug.game.session.sector),3);
 // The choice is a preference kept in this browser: a reload comes back to it.
 await load();
 assert.equal(await p.evaluate(()=>__debug.game.run().id),'stage-ribas','the chosen stage survives a reload');
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('vouliagmeni.run.v1'))),'stage-ribas');

 // ---- The day's challenge and its light ----
 const before=await p.evaluate(()=>JSON.parse(localStorage.getItem('vouliagmeni.settings.v1')??'{}').light);
 const daily=await p.evaluate(()=>{__debug.game.useRun('daily');const r=__debug.game.run();return {light:r.light,category:r.category,base:r.base,shown:__debug.game.lightName()};});
 assert.equal(daily.shown,daily.light,'the daily sets its light');
 await p.evaluate(()=>advance(2));
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('vouliagmeni.settings.v1')??'{}').light),before,'and leaves the saved time of day alone');
 await p.evaluate(()=>__debug.game.useRun('full'));
 const light=await p.evaluate(()=>__debug.game.lightName());
 if(before)assert.equal(light,before,'leaving the daily restores the player\'s light');
 log('daily',JSON.stringify(daily));

 // ---- Drift: points instead of a clock ----
 await p.evaluate(()=>{__debug.game.useRun('drift');document.querySelector('#trial-start').click();});
 r=await p.evaluate(()=>advance(4.5));assert.equal(r.state,'running');
 assert.match(await p.evaluate(()=>document.querySelector('#trial-clock').textContent),/^\d[\d ]*$/,'the clock housing shows points');
 r=await p.evaluate(()=>autopilot(500,24));
 assert.equal(r.state,'finished','the drift stage reaches its line');
 const drift=await p.evaluate(()=>({shown:document.querySelector('#trial-time').textContent,result:results.at(-1),best:localStorage.getItem('vouliagmeni.best.drift-lomvarda.v1')}));
 log('drift',JSON.stringify(drift));
 assert.equal(drift.result.run,'drift');assert.ok(Number.isInteger(drift.result.points));
 assert.match(drift.shown,/^\d[\d ]*$/,'the result is points');

 // ---- The reverse course ----
 await p.evaluate(()=>__debug.game.useRun('full'));
 await load('reverse');
 const grid=await p.evaluate(()=>{const d=__debug.drive,f=d.at(d.s);return {s:d.s,length:d.length,start:d.route.start,finish:d.route.finish,id:__debug.game.run().id,yaw:d.pose().yaw,road:f.yaw};});
 log('reverse grid',JSON.stringify(grid));
 assert.equal(grid.id,'reverse');
 assert.ok(Math.abs(grid.length-grid.finish-241)<1,'the reverse line is the forward start');
 await p.evaluate(()=>document.querySelector('#trial-start').click());
 r=await p.evaluate(()=>autopilot(60,22));
 log('reverse 60 s',JSON.stringify(r));
 assert.equal(r.state,'running');assert.ok(r.s>grid.s+900,'the reverse car drives along its route: '+r.s);
 assert.ok(r.contacts<=2,'and stays clear of the rails: '+r.contacts);
 // Jump to the last sector and cross the line.
 await p.evaluate(()=>{const d=__debug.drive,s=d.route.finish-400;d.s=s;d.offset=d.laneAt(s);d.relativeYaw=0;});
 r=await p.evaluate(()=>autopilot(60,22));
 assert.equal(r.state,'finished','the reverse run reaches the Vouliagmeni line');
 const back=await p.evaluate(()=>({result:results.at(-1),best:localStorage.getItem('vouliagmeni.best.reverse.v1'),full:localStorage.getItem('vouliagmeni.lomvarda.v1.10307')}));
 assert.equal(back.result.run,'reverse');assert.equal(back.result.category,'reverse');
 assert.ok(!back.full,'a reverse run never writes the forward best');
 r=await p.evaluate(()=>advance(12));
 log('reverse rollout',JSON.stringify(r));
 assert.ok(r.speed<.5&&r.contacts<=3,'the car stops on the road after the line');

 assert.deepEqual(errors,[],'no page errors');
 console.log('PASS modes: stage, daily, drift and reverse');
}finally{await b.close();}
