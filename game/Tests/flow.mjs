// Start, countdown, drive, pause, resume and retry in a real browser without drawing.
// W alone stops at a wall. With manual and blocked-body recoveries the run is refused.
// The Tools/lap.js autopilot on a stubbed gamepad sets the best time, ghost and best
// sectors, and the next run shows the live gap to it.
// Usage: node Tests/flow.mjs [page]   (default dist/index.html)
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const page=process.argv[2]||'dist/index.html';
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const BEST='vouliagmeni.lomvarda.v1.10307',GHOST='vouliagmeni.lomvarda.ghost.v1',SECTORS='vouliagmeni.sectors.v2.10307',HISTORY='vouliagmeni.history.v1.10307';
try{
 const p=await b.newPage({viewport:{width:960,height:540}});p.setDefaultTimeout(90000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
 // The stepped clock starts at a fixed time, later than any real one here. Started
 // at performance.now() its rounding put one physics step more or less into a
 // drive from run to run, and the chaotic W drive below then ended elsewhere.
 await p.addInitScript(()=>{const START=1e6;let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1};window.ok=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#boot[aria-valuenow="100"]')&&document.querySelector('#trial-clock'));
  // DriverInput queues DOM edges until their timestamps reach the simulated
  // frame. On software GL wall time can outrun this manually stepped clock.
  // Date each real key event at the same instant as its enclosing test step.
  for(const type of ['keydown','keyup'])addEventListener(type,event=>{
   if(n)Object.defineProperty(event,'timeStamp',{value:n});
  },true);
  const q=s=>document.querySelector(s);
  const snap=()=>({kmh:+q('aside b').textContent,clock:q('#trial-clock').textContent,state:document.body.dataset.trial,progress:q('progress').value,lights:q('#trial-lights').dataset.n});
  window.advance=(seconds,hz=30)=>{for(let i=0;i<seconds*hz;i++){if(!n)n=START;fn(n+=1000/hz);}return snap();};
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
   for(let i=0;i<seconds*30;i++){if(document.body.dataset.trial==='running')pilot(0,false);if(!n)n=START;fn(n+=1000/30);r=snap();}
   window.pad.axes[0]=0;
   return r;};
  window.autopilot=(seconds,cruise=18)=>{
   window.padOn=true;let r;
   for(let i=0;i<seconds*30;i++){if(document.body.dataset.trial==='running')pilot(cruise);if(!n)n=START;fn(n+=1000/30);
    r=snap();if(r.state==='finished')break;}
   window.pad.axes[0]=0;buttons[7].value=0;buttons[7].pressed=false;
   return r;};
 });
 const load=async hash=>{await p.goto('file://'+process.cwd()+'/'+page+'#'+hash);await p.reload();await p.waitForFunction(()=>window.ok(),null,{polling:100});return step(.2);};
 await p.goto('file://'+process.cwd()+'/'+page+'#norender&debug');
 await p.waitForFunction(()=>window.ok(),null,{polling:100});
 // Inspect the final loading state before advancing the first game frame.
 const loading=await p.evaluate(()=>{
  const q=s=>document.querySelector(s),boot=q('#boot'),bar=q('#load-bar').getBoundingClientRect();
  // The loader normally ignores pointer input. Enable hit testing just for this probe.
  boot.style.pointerEvents='auto';
  const visible=['#load-bar'].every(selector=>{
   const el=q(selector),r=el.getBoundingClientRect();
   return r.width>0&&r.height>0&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  });
  boot.style.removeProperty('pointer-events');
  return [visible,bar.width>bar.height,q('#load-stage').textContent,q('#load-pct').textContent,boot.style.getPropertyValue('--load')];
 });
 assert.deepEqual(loading,[true,true,'Ready','100%','1'],'the bar above the trial, the stage kept for the log');
 const ready=await p.evaluate(()=>{
  advance(1/30);
  const boot=document.querySelector('#boot');
  return [boot.getAttribute('aria-valuenow'),document.querySelector('#load-stage').textContent,
   document.querySelector('#load-pct').textContent,boot.style.getPropertyValue('--load'),getComputedStyle(boot).opacity];
 });
 assert.deepEqual(ready,['100','Ready','100%','1','0'],'first draw dismisses the loader and reveals Start');
 assert.equal(await p.evaluate(()=>document.activeElement.id),'trial-start');
 const step=s=>p.evaluate(s=>advance(s),s);
 const steer=s=>p.evaluate(s=>steer(s),s);
 const stored=()=>p.evaluate(()=>({...localStorage}));
 let r=await step(.2);
 assert.equal(r.state,'menu');assert.equal(r.kmh,0);
 await p.keyboard.down('w');
 r=await step(1);assert.equal(r.kmh,0,'car holds in the menu');
 await p.keyboard.up('w');
 await p.keyboard.press('Enter');
 // Three beats a second apart (3, 2, 1), the start gantry lighting with them, then GO at 3 s.
 const lights=[];
 for(let i=0;i<3;i++){lights.push((await step(i?1:.1)).lights);if(i===1)await p.keyboard.down('w');}
 assert.deepEqual(lights,['3','2','1'],'a three-beat count');
 r=await step(.2);assert.equal(r.state,'countdown');assert.equal(r.kmh,0,'car holds on the grid');
 r=await step(.8);assert.equal(r.state,'running');assert.equal(r.lights,'go');
 // Keep W held and steer along the bend for both launches. Going straight puts the
 // car into a median palm during the half-second resume check.
 r=await steer(3.9);console.log('4 s after green',r);
 assert.ok(r.kmh>80&&r.kmh<110,'launch speed '+r.kmh);
 assert.match(r.clock,/^0:0[34]\./);
 const before=r.progress;
 await p.keyboard.press('Escape');
 r=await step(2);assert.equal(r.state,'paused');assert.equal(r.progress,before,'paused car does not move');
 await p.keyboard.press('Escape');
 r=await steer(.5);assert.equal(r.state,'running');assert.ok(r.progress>before);
 // A key held through a restart launches the car on green (quick restart: two lights).
 await p.keyboard.press('r');
 r=await step(.5);assert.equal(r.state,'countdown');assert.equal(r.kmh,0);assert.ok(r.progress<1);
 r=await step(.8);assert.equal(r.state,'running','a restart counts down in 1.2 s');
 r=await steer(2);assert.ok(r.kmh>15,'W held through R drives off: '+r.kmh+' km/h');
 // A key pressed during a pause and held drives the car on resume.
 await p.keyboard.up('w');await steer(1);
 await p.keyboard.press('Escape');await step(.2);
 await p.keyboard.down('w');
 r=await step(1);assert.equal(r.state,'paused');
 const slow=r.kmh;
 await p.keyboard.press('Escape');
 r=await steer(1.5);assert.equal(r.state,'running');assert.ok(r.kmh>slow+10,'W pressed during the pause drives on resume: '+slow+' → '+r.kmh);
 // Start 100 m before the finish gate and cross it.
 await p.keyboard.up('w');
 await load('norender&m=10450');
 await p.keyboard.press('Enter');
 await p.keyboard.down('w');
 r=await step(3.2);assert.equal(r.state,'running');
 r=await step(9);assert.equal(r.state,'finished','crossed the line: '+JSON.stringify(r));
 const result=await p.evaluate(()=>['#trial-time','#trial-average','#trial-top-speed','#trial-walls','#trial-verdict'].map(s=>document.querySelector(s).textContent));
 console.log('finish panel',result);
 assert.match(result[0],/^0:0\d\.\d{3}$/);
 assert.match(result[1],/^\d+ km\/h$/);assert.match(result[2],/^\d+ km\/h$/);assert.match(result[3],/^\d+$/);
 assert.equal(result[4],'Practice','a practice run is labelled');
 const table=await p.evaluate(()=>({sectors:document.querySelectorAll('#trial-table>div').length,walls:document.querySelector('#trial-walls-box').textContent}));
 assert.deepEqual(table,{sectors:0,walls:'Hits0'},'a practice start in the last sector times no sector; no hits');
 const practice=await stored();
 assert.deepEqual(Object.keys(practice).filter(k=>/lomvarda|sectors|history|walls/.test(k)),[],'a practice run sets no record, ghost, sectors or history');
 assert.equal(await p.evaluate(()=>document.activeElement.id),'trial-retry','Restart is the default');
 r=await step(12);assert.equal(r.kmh,0,'car stops itself after the line');
 assert.ok(r.progress<10307+430,'and before the road ends');
 await p.keyboard.up('w');
 await p.keyboard.press('Enter');
 r=await step(.5);assert.equal(r.state,'countdown');
 // W alone drives into the solid world. Sample driver demand separately
 // from steering pull and engine cut after damage. The HUD adds half a
 // second per scored wall to the drive clock (which includes crash costs).
 await load('norender&debug');
 await p.keyboard.press('Enter');await p.keyboard.down('w');
 // Reverse inland on the hand-modelled cut. The buried terrain underneath
 // is at -0.03 m here and used to trigger sinking on dry ground.
 const hillside=await p.evaluate(()=>{
  const {drive:d,world:w}=__debug;
  d.reset();d.s=1030;d.offset=-24;d.relativeYaw=Math.PI/2;d.speed=d.wheelSpeed=-11;
  let gap=Infinity,wet=false;
  for(let i=0;i<60;i++){
   d.tick(1/120,{});
   const p=d.pose();
   gap=Math.min(gap,p.z-w.terrain(p.x,p.y));
   wet||=!!p.submerged;
  }
  const result={height:d.pose().z,gap,wet,offset:d.offset,recovered:d.recovered};
  d.reset();
  return result;
 });
 console.log('Reverse on hillside',hillside);
 assert.ok(hillside.height>7&&hillside.gap>-.1&&hillside.offset<-25);
 assert.ok(!hillside.wet&&!hillside.recovered);
 const cut=await p.evaluate(()=>{
  const d=__debug.drive;
  d.reset();d.s=1180;d.offset=-4;d.relativeYaw=-Math.PI/2;d.speed=d.wheelSpeed=15;
  let peak=0,hit=false;
  for(let i=0;i<100;i++){
   d.tick(1/120,{});
   peak=Math.max(peak,d.pose().z);
   hit||=d.lastContact?.kind==='rock';
  }
  d.reset();
  return {hit,peak};
 });
 console.log('Upright rock face',cut);
 assert.ok(cut.hit&&cut.peak<4);
 // Exercise both sides of a real beam and a breach on the live course.
 // Reset before the keyboard test, which starts on the grid.
 const coast=await p.evaluate(()=>{
  const {drive:d,world:w}=__debug;
  const strike=(offset,speed,angle)=>{
   d.reset();d.s=1550;d.offset=offset;d.relativeYaw=angle;d.speed=d.wheelSpeed=speed;
   let maxDepth=0,peak=d.offset,low=d.offset;
   for(let i=0;i<(speed>20?900:90)&&!d.recovered;i++){
    d.tick(1/120,{});
    peak=Math.max(peak,d.offset);low=Math.min(low,d.offset);
    if(d.coast?.wet)maxDepth=Math.max(maxDepth,-d.pose().z);
   }
   const rails=w.bodies.filter(b=>b.kind==='rail');
   return {peak,low,maxDepth,broken:rails.filter(b=>b.down).length,
    bent:rails.some(b=>b.x!==b.x0||b.y!==b.y0),rescued:d.recovered};
  };
  const front=strike(4,9,Math.PI/2),back=strike(12,9,-Math.PI/2),hard=strike(3,36,Math.PI/2);
  d.reset();
  return {front,back,hard};
 });
 console.log('Coastal rail',coast);
 assert.ok(coast.front.peak<8&&coast.front.bent&&!coast.front.broken);
 assert.ok(coast.back.low>8&&!coast.back.broken);
 assert.ok(coast.hard.broken&&coast.hard.maxDepth>2&&coast.hard.rescued===1);
 // The unsteered scoring stress test requires a bounded track. Use the
 // sampled edge fixture only for this run so W reaches every gate.
 await p.evaluate(()=>{
  const w=__debug.world;
  window.liveTerrain=w.terrain;w.terrain=null;
  for(const b of w.bodies)if(b.kind==='rail')b.gone=b.down=true;
 });
 // A key acts between frames. A blocked-body exit happens inside a physics
 // step and clears the pin evidence before the HUD sees it. Observe both
 // at the common reset without changing the controls or the simulation.
 await p.evaluate(()=>{
  const {world}=__debug,{recover,checkPin}=world;
  let checking=false,body,age=Infinity;
  window.resets=[];
  world.checkPin=function(car,dt,throttle){
   age+=dt;
   if(car.inContact&&!car.lastContact.down){body=car.lastContact.kind;age=0;}
   checking=true;
   try{return checkPin.call(this,car,dt,throttle);}
   finally{checking=false;}
  };
  world.recover=function(car,target){
   const event={source:checking?'blocked':'manual',time:car.clock,s:car.s,offset:car.offset,
    speed:Math.hypot(car.speed,car.lateral),yawRate:car.yawRate,throttle:car.contactThrottle,
    brake:car.contactBrake,handbrake:car.handbrakeSwitch,timed:car.timing,
    pin:car.pinTime,grace:car.pinGrace,body:age<=.3?body:null,
    movement:checking?Math.hypot(car.s-car.pinS,car.offset-car.pinOffset):null,
    contacts:car.contacts,hits:car.hits,count:car.recovered};
   recover.call(this,car,target);
   resets.push({...event,to:car.s,lane:car.offset,charge:car.contacts-event.contacts,
    impacts:car.hits-event.hits,increment:car.recovered-event.count});
  };
 });
 const driveStraight=frames=>p.evaluate(frames=>{
  const d=__debug.drive,g=document.querySelector('#trial-gap');
  let r,input=0,still=0,i=0;
  const events=[];
  const notice=()=>document.querySelector('#trial-pen:not(.off) span')?.textContent??'';
  const penalty=clock=>{
   const [m,s]=clock.split(':').map(Number);
   return 60*m+s-d.clock;
  };
  // A pending Backspace has already changed contacts but hasn't been scored.
  let contacts=resets[0]?.contacts??d.contacts,hits=d.hits;
  let previous=penalty(document.querySelector('#trial-clock').textContent),finishRaw;
  for(;i<frames;){
   const raw=d.clock,station=d.s,due=d.penaltyDue;
   const charges=d.wallPenalty+d.recoverPenalty,remainder=d.remainder;
   r=advance(1/30);i++;
   const current=penalty(r.clock);
   if(r.state==='finished'){
    // Interpolate only elapsed driving time. The finish settles the entire
    // outstanding crash charge, including any added on the crossing frame.
    const added=d.wallPenalty+d.recoverPenalty-charges;
    // finish() clears penaltyDue before advance returns. Use the time
    // consumed by fixed steps independently of the displayed clock.
    const elapsed=1/30+remainder-d.remainder;
    finishRaw=raw+due+added+elapsed*(course.finish-station)/(d.s-station);
    console.log('finish gate',{raw,due,added,elapsed,finishRaw});
   }
   if(resets.length){
    if(resets.length!==1)throw Error('multiple recoveries in one frame');
    events.push({...resets.pop(),notice:notice(),seconds:current-previous,frameContacts:d.contacts-contacts,frameHits:d.hits-hits,frame:i});
   }
   contacts=d.contacts;hits=d.hits;
   previous=current;
   input=Math.max(input,d.contactSteer||0);
   still=r.state==='running'&&Math.abs(d.speed)<.5?still+1:0;
   if(r.state==='finished'||still===90)break;
  }
  return {...r,events,notice:notice(),frames:i,station:d.s,input,steer:d.steer,throttle:d.contactThrottle,brake:d.contactBrake,
   speed:d.speed,offset:d.offset,yaw:d.relativeYaw,edge:d.onEdge?d.edgeKind:'',body:d.lastContact?.kind,
   stuck:d.stuckTime,damage:[...d.damage.zone],contacts:d.contacts,hits:d.hits,recovered:d.recovered,
   raw:d.clock,finishRaw,walls:r.state==='finished'?+document.querySelector('#trial-walls').textContent:Math.round(previous*2),
   plate:g.className==='void'&&getComputedStyle(g).display!=='none'?g.textContent:''};
 },frames);
 // Off the line on W, then nose-on into the bank at 299 m from 8 m away. Where W alone ends up
 // on its own is chance: a car that meets a tree square on stays there and is recovered.
 let launched;
 for(let i=0;i<40&&!(launched?.kmh>30);i++)launched=await driveStraight(10);
 assert.ok(launched.kmh>30&&launched.recovered===0,`W launches the car (${launched.kmh} km/h, ${launched.state})`);
 await p.evaluate(()=>{const d=__debug.drive;d.s=298.7;d.offset=-7.4;d.relativeYaw=-Math.PI/2;d.speed=d.wheelSpeed=11;d.lateral=d.yawRate=0;});
 const stopped=await driveStraight(30*30);
 console.log('W alone',stopped);
 assert.equal(stopped.state,'running');
 assert.equal(stopped.recovered,0,'no automatic recovery before the first bank stop');
 assert.equal(stopped.notice,'SReverse','when pushing into the bank show the keyboard exit');
 assert.equal(stopped.input,0);
 assert.ok(stopped.progress>20&&stopped.hits>0&&Math.max(...stopped.damage)>0,'launched and took real damage');
 assert.ok(stopped.edge||stopped.body,'stopped against something solid');
 assert.ok(stopped.walls>0&&stopped.walls<=20&&stopped.plate==='','hit below the rejection floor');
 for(let i=0;i<5;i++){
  r=await driveStraight(90);
  assert.equal(r.input,0);assert.equal(r.recovered,0);
  assert.ok(r.throttle>.9&&r.brake===0&&Math.abs(r.speed)<.5,'still trying to drive');
  assert.ok(Math.hypot(r.progress-stopped.progress,r.offset-stopped.offset)<.2,'no bounce or automatic recovery');
  assert.equal(r.walls,stopped.walls,'holding against a wall is not a new impact');
 }
 assert.equal(r.notice,'','hint expires even if the driver holds W');
 await p.keyboard.up('w');await p.keyboard.down('s');
 r=await driveStraight(60);
 console.log('backing away',r);
 assert.equal(r.recovered,0);
 assert.ok(r.speed<-1&&Math.hypot(r.progress-stopped.progress,r.offset-stopped.offset)>1,'can reverse free');
 await p.keyboard.up('s');
 // Same recovery policy as Tests/contact.mjs, through actual keyboard
 // events. Press Backspace only after three seconds stopped. A blocked
 // body can get a safe exit sooner, even during the same driveStraight call.
 await p.keyboard.press('r');await p.keyboard.down('w');
 const plate=[];
 let presses=0,manual=0,automatic=0,frames=0;
 // Up to 30 minutes of game time. Grinding along the walls on W is chaotic: a
 // build's arrival time is repeatable, but any change to the code moves it (891 s
 // on staging at 897af3aa, 1046 s on lane/garage, and past a 20-minute budget,
 // 10 m short of the line, at lane/garage 9c0aaa12), so the budget leaves room.
 const budget=1800*30;
 while(frames<budget){
  r=await driveStraight(budget-frames);
  frames+=r.frames;
  assert.equal(r.input,0);
  for(const e of r.events){
   console.log('recovery',JSON.stringify(e));
   assert.equal(e.count,manual+automatic);
   assert.equal(e.increment,1);
   assert.equal(e.impacts,0,'a reset is not a physical impact');
   assert.ok(e.timed&&e.to<=e.s,'timed recovery without gaining station');
   assert.equal(e.charge,20,'each recovery costs 20 contacts');
   // A concurrent hard impact counts. A concurrent brush stays free.
   assert.ok(e.frameContacts>=e.charge+e.frameHits);
   const fee=(e.charge+e.frameHits)*.5;
   assert.equal(e.notice,'+'+fee.toFixed(1)+'s recovery','show recovery plus hard impacts');
   assert.ok(Math.abs(e.seconds-fee)<=.00101,'full HUD charge to clock precision');
   if(e.source==='blocked'){
    assert.ok(e.body&&e.grace>0,'recent standing body, never just a road edge');
    assert.ok(e.pin+1e-9>=2.5&&e.movement<=1.25&&e.speed<=1,'blocked for 2.5 s');
    assert.ok(e.throttle>=.2&&!e.brake&&!e.handbrake&&Math.abs(e.yawRate)<=.35);
    assert.ok(Math.sign(e.lane)===Math.sign(e.offset)&&e.s-e.to<=5,'same side, bounded retreat');
    automatic++;
   }else{
    assert.equal(e.frame,1,'Backspace takes effect immediately');
    assert.equal(++manual,presses,'one reset for the pending key');
   }
  }
  assert.equal(manual,presses);
  assert.equal(r.recovered,presses+automatic);
  plate.push(r.plate);
  if(r.state==='finished'||frames===budget)break;
  assert.ok(Math.abs(r.speed)<.5&&r.throttle>0,'stopped under power before recovery');
  await p.keyboard.press('Backspace');presses++;
 }
 console.log('resets',{presses,automatic,total:r.recovered,seconds:r.recovered*10});
 assert.ok(automatic>0,'exercise blocked-body recovery');
 console.log('stops and finish',frames/30,'s',r,'plates',plate.map(x=>x?'N':'.').join(''));
 await p.keyboard.up('w');
 assert.equal(r.state,'finished','W with manual recovery reaches the line: '+JSON.stringify(r));
 assert.ok(r.hits>100&&presses>0,'repeated physical impacts even excluding recoveries');
 assert.ok(plate.slice(0,-1).includes('Not counted')&&plate.at(-1)==='Not counted','over budget on the HUD during the run and at the line');
 await step(1);
 const summary=await p.locator('#trial-verdict').innerText();
 assert.match(summary,/^NOT COUNTED\s+Penalty \+[\d.]+ s · limit [\d.]+ s$/);
 for(const id of ['time','details'])assert.equal(await p.locator('#trial-'+id).getAttribute('aria-describedby'),'trial-events trial-charge trial-basis');
 assert.ok(!await p.locator('#trial-events').isVisible());
 assert.ok(await p.locator('#trial-charge').isVisible());
 await p.keyboard.press('ArrowLeft');await p.keyboard.press('Enter');
 assert.equal(await p.locator('#trial-details').getAttribute('aria-expanded'),'true');
 assert.ok(!await p.locator('#trial-events').isVisible(),'hit counts appear only in the breakdown');
 for(const id of ['basis','charge','retry'])assert.ok(!await p.locator('#trial-'+id).isVisible(),id+' is not in the breakdown');
 assert.ok(await p.locator('#trial-time').isVisible(),'the final time stays above its breakdown');
 const held=await p.evaluate(()=>{
  const read=id=>document.querySelector('#trial-'+id).textContent;
  return {time:read('time'),verdict:read('verdict'),hits:+read('walls'),penalty:read('walls-pen'),
   recoveries:+read('recoveries'),rescuePenalty:read('recovery-pen')};
 });
 console.log('no steering',held);
 assert.ok(await p.locator('#trial-recoveries').isVisible());
 assert.equal(held.hits,r.hits);
 assert.ok(held.hits>100,'it hits the walls: '+held.hits);
 assert.equal(held.penalty,'+'+(r.hits*.5).toFixed(1));
 assert.equal(held.recoveries,manual+automatic);
 assert.equal(held.rescuePenalty,'+'+(r.recovered*10).toFixed(1));
 const charge=+held.penalty + +held.rescuePenalty;
 const limit=Math.floor(r.finishRaw/2)*.5;
 assert.ok(summary.endsWith(`Penalty +${charge.toFixed(1)} s · limit ${limit.toFixed(1)} s`));
 assert.ok(+held.penalty>0&&charge>limit,'both charges contribute to the invalid finish');
 assert.equal(held.verdict,`Not counted${r.hits} hits · ${r.recovered} recoveriesPenalty +${charge.toFixed(1)} s · limit ${limit.toFixed(1)} sRun time excludes hit and recovery fees`);
 let s=await stored();
 assert.ok(!s[BEST]&&!s[GHOST]&&!s[SECTORS],'nothing is saved as a best, ghost or sector');
 assert.deepEqual(JSON.parse(s[HISTORY]).map(h=>h.valid),[false],'the history keeps it, marked invalid');
 const [invalid]=JSON.parse(s[HISTORY]);
 assert.equal(invalid.contacts,r.contacts);
 assert.equal(invalid.impacts,r.hits);
 assert.equal(invalid.hits,r.hits+20*r.recovered,'all hard impacts and timed recoveries, no brushes');
 assert.ok(invalid.hits>r.raw/2,'over 30 scored units per minute');
 assert.equal(invalid.hits*.5,charge,'legacy score includes every recovery unit');
 assert.ok(Math.abs(invalid.time-r.finishRaw-charge)<1e-6,'full penalty through the finish gate');
 const [minutes,seconds]=held.time.split(':').map(Number);
 assert.equal(Math.round((minutes*60+seconds)*1000),Math.round(invalid.time*1000));
 assert.equal(await p.locator('#trial-details span').textContent(),'Back');
 await p.keyboard.press('Enter');
 assert.equal(await p.locator('#trial-details').getAttribute('aria-expanded'),'false');
 // Restore the open course for the complete steered run.
 await p.evaluate(()=>{
  const w=__debug.world;
  w.terrain=window.liveTerrain;
  for(const b of w.bodies)if(b.kind==='rail')b.gone=b.down=false;
 });
 await p.keyboard.press('ArrowRight');
 await p.keyboard.press('Enter');
 r=await step(.2);assert.equal(r.state,'countdown','Restart from the results');
 r=await p.evaluate(()=>autopilot(1200));
 assert.equal(r.state,'finished','the autopilot reaches the line: '+JSON.stringify(r));
 const full=await p.evaluate(()=>({recoveries:__debug.drive.recovered,time:document.querySelector('#trial-time').textContent,verdict:document.querySelector('#trial-verdict').textContent,walls:+document.querySelector('#trial-walls').textContent,
  chips:[...document.querySelectorAll('#trial-table .chip')].map(e=>e.className)}));
 console.log('steering run',full);
 assert.equal(full.recoveries,0,'clean run needs no rescue');
 assert.equal(await p.locator('#trial-recovery-box').getAttribute('hidden'),'');
 assert.equal(await p.locator('#trial-recovery-pen').textContent(),'');
 assert.match(full.verdict,/^New best/);
 assert.ok(full.walls<20,'a steering run barely touches the walls: '+full.walls);
 assert.deepEqual(full.chips,['chip purple','chip purple','chip purple','chip purple'],'every landmark sector of the first counted run is a best sector');
 s=await stored();
 const best=JSON.parse(s[BEST]);
 assert.equal(best.length,3);assert.ok(best[0]<best[1]&&best[1]<best[2]);
 assert.ok(s[GHOST],'the ghost is stored');
 const sectors=JSON.parse(s[SECTORS]);
 assert.ok(Math.abs(sectors.reduce((a,b)=>a+b,0)-best[2])<.01,'best sectors add up to the best time');
 assert.deepEqual(JSON.parse(s[HISTORY]).map(h=>h.valid),[false,true]);
 // The next run shows the live gap to the ghost. Enter right at the line does
 // nothing (the results stay up for at least 0.8 s), then Restart.
 await p.keyboard.press('Enter');await p.keyboard.press('Escape');
 r=await step(.2);assert.equal(r.state,'finished','an early Enter or Esc does not skip the results');
 const where=await p.evaluate(()=>[...document.querySelectorAll('#trial-where:not([hidden])>div')].map(e=>e.className+e.textContent));
 assert.equal(where.length,4,'a first run shows its four sector times: '+where);
 await step(1);
 await p.keyboard.press('Enter');
 await p.keyboard.down('w');
 r=await step(1.5);assert.equal(r.state,'running');
 // Kept in its lane: W alone meets a tree within these seconds, and that recovery is over the limit.
 r=await p.evaluate(()=>steer(8));
 const gap=await p.evaluate(()=>{const g=document.querySelector('#trial-gap');return [g.textContent,g.className];});
 console.log('live gap',gap);
 assert.match(gap[0],/^([+−]\d+\.\d|±0\.0)$/);assert.equal(gap[1],gap[0]==='±0.0'?'':gap[0][0]==='+'?'behind':'ahead');
 await p.keyboard.up('w');
 // Launch control from the countdown (handling round 8): the foot brake
 // holds the car on the grid while W and the switches go through. TRACTION
 // and SPORT are the defaults; G puts the lever in S on the second light, W
 // is floored from the third: armed at the launch revs, held still, and on
 // green it launches (0-100 km/h in about 4.4 s, against 4.5 s in D).
 await load('norender&debug');
 // Race the older (invalid) recording after reload, despite an explicit Off.
 const keys=async(...codes)=>{for(const code of codes)await p.keyboard.press(code);};
 const ghostValue=()=>p.locator('[data-id=ghost] b').textContent();
 const pinned=()=>p.evaluate(()=>window.__debug.game.ghosts.pinned?.date);
 const quit=()=>keys('Escape','ArrowUp','Enter','ArrowDown','Enter');
 const older=JSON.parse(s[HISTORY])[0];
 // Down the title tiles to Settings (its place depends on which tiles show).
 for(let n=0;n<10&&await p.evaluate(()=>document.activeElement?.id)!=='trial-open';n++)await keys('ArrowDown');
 await keys('Enter');
 const ghostRow=p.locator('#trial-settings [data-id=ghost]');
 // Ghost lives in the Race group (Tools/settings-groups.js); Tab switches groups.
 for(let n=0;n<6&&!await p.locator('#trial-settings[data-group=race]').count();n++)await keys('Tab');
 const rowIndex=await ghostRow.evaluate(el=>[...el.parentElement.querySelectorAll('.row:not([hidden]):not([data-off])')].indexOf(el));
 await keys(...Array(rowIndex).fill('ArrowDown'));
 assert.ok(await ghostRow.evaluate(el=>el.matches(':focus')));
 assert.equal(await ghostValue(),'Best');
 assert.ok(!((GHOST+'.choice') in await stored()));
 for(const label of ['Last','Off']){
  await keys('ArrowRight');assert.equal(await ghostValue(),label);
 }
 await keys('Escape','ArrowUp','Enter');
 // Runs opens on its first row; walk to the older run (desktop Back is a footer prompt, not a row).
 for(let n=0;n<6&&await p.evaluate(d=>document.activeElement?.dataset?.date!==String(d),older.date);n++)await keys('ArrowDown');
 assert.equal(await p.locator('#trial-history .item').count(),2);
 assert.deepEqual(await p.locator('#trial-history>span:nth-child(8n+7)').allTextContents(),
  ['Hits',String(full.walls),String(held.hits)],'physical hits survive reload');
 const official=await p.locator('#trial-history .item:focus').textContent();
 await keys('Enter');
 assert.equal(await pinned(),older.date);
 assert.equal((await step(.2)).lights,'3');
 await keys('r');assert.equal(await pinned(),older.date);
 // Down the pause list to Settings (Tools/tiles-pause.js).
 await keys('Escape');
 for(let n=0;n<10&&await p.evaluate(()=>document.activeElement?.id)!=='trial-psettings';n++)await keys('ArrowDown');
 await keys('Enter');
 assert.equal(await p.evaluate(()=>document.body.dataset.view),'settings','Settings opens from the pause');
 assert.equal(await ghostValue(),official,'pause names the selected run including penalties');
 await keys('Escape','Escape');await quit();
 assert.equal(await pinned(),undefined);
 assert.equal((await stored())[GHOST+'.choice'],'off');
 assert.equal(await p.evaluate(()=>__debug.game.ghosts.reference),null);
 // Stages (Tools/modes.js): the first starts on the grid, the others roll up
 // to their first timed metre on one beat. Retry repeats the stage and the
 // menu keeps it chosen until the full course is picked again.
 for(const n of [1,2,3,4]){
  // Enter on a stage opens its race setup (Tools/race-setup.js) with Start focused; Enter again starts.
  // The title's Modes tile is focused directly: the title climb owns where it sits.
  await p.evaluate(()=>document.querySelector('#trial-modes-open').focus());
  await keys('Enter',...Array(n).fill('ArrowDown'),'Enter','Enter');
  assert.equal(await p.evaluate(()=>__debug.game.run().id),['stage-limanakia','stage-varkiza','stage-ribas','stage-lomvarda'][n-1],'the mode screen starts the stage chosen');
  // Chosen on the mode screen, a stage starts with the full count, like Start.
  assert.equal((await step(.2)).lights,'3');
  const clock=(await step(1)).clock;
  if(n>1)assert.equal(clock,'0:00.000','a rolling stage times from its line');
  await keys('r');
  assert.equal(await p.evaluate(()=>__debug.game.session.sector),n);
  await quit();
  assert.equal(await p.evaluate(()=>__debug.game.session.sector),n);
  assert.equal(await p.evaluate(()=>__debug.game.useRun('full')&&__debug.game.session.sector),null);
 }
 console.log('saved race',official,'retry, Off restored, all four stage launches and exits ok');
 await p.keyboard.press('Enter');
 await step(.7);await p.keyboard.down('g');await step(.1);await p.keyboard.up('g');
 await step(.5);await p.keyboard.down('w');
 r=await step(1.4);
 let car=await p.evaluate(()=>{const d=window.__debug.drive,q=d.pose();return {launch:q.launch,rpm:q.rpm,speed:d.speed,selector:d.selector,dsc:q.dscMode,state:document.body.dataset.trial};});
 console.log('grid, armed',car);
 assert.equal(car.state,'countdown');assert.equal(car.selector,'S','G reaches the car on the grid');
 assert.equal(car.launch,'armed','launch control arms on the grid');assert.equal(car.speed,0,'held on the brake');
 assert.ok(car.rpm>2200&&car.rpm<2800,'launch revs '+car.rpm);
 let green=null,t100=null,active=false;
 for(let i=0;i<300&&t100==null;i++){
  const x=await p.evaluate(()=>{steer(1/30);const d=window.__debug.drive;return {state:document.body.dataset.trial,kmh:d.speed*3.6,launch:d.pose().launch};});
  if(x.state==='running'&&green==null)green=i;
  if(x.launch==='active')active=true;
  if(green!=null&&x.kmh>=100)t100=(i-green+1)/30;
 }
 console.log('launch from the grid: 0-100 km/h',t100,'s');
 assert.ok(active,'launch control active after green');
 assert.ok(t100>4.0&&t100<4.75,'0-100 from the grid with launch control (the grid is downhill: 4.23 s here, 4.41 s on the level) '+t100);
 await p.keyboard.up('w');
 assert.deepEqual(errors,[]);
 // A slow solo run pauses for the timed offer. The new settings persist
 // and the ten seconds after resuming supply a separate performance sample.
 // Both are on automatic here; a choice made by hand stays: Tests/low-fps-offer.mjs.
 await load('norender&debug');
 const offerResult=await p.evaluate(()=>{
  const samples=[];
  window.report=(kind,data)=>{if(kind==='tuning')samples.push({...data});};
  document.querySelector('#trial-start').click();
  advance(4);
  advance(12,20);
  const view=document.body.dataset.view;
  advance(11);
  const saved=JSON.parse(localStorage.getItem('vouliagmeni.settings.v1'));
  document.querySelector('#trial-resume').click();
  advance(11);
  return [view,saved.quality,saved.resolution,samples.at(-1)?.choice,samples.at(-1)?.after];
 });
 assert.deepEqual(offerResult,['confirm','potato','360','timer',30]);
 assert.deepEqual(errors,[]);
 console.log('flow ok');
}finally{await b.close()}
