// Three browsers in a Contact room against a locally packaged /play Worker:
// staggered grid, car contact under simulated latency and loss, a crashed host
// tab, recovery to the next driver with the race clock intact, flagged results,
// a reloaded driver taking their seat back, and the old-client message.
//   node Tests/rooms-three.mjs http://127.0.0.1:9652
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=process.argv[2]||'http://127.0.0.1:9652';
const proof=process.env.PROOF;
const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
const errors=[],t0=Date.now(),log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(1).padStart(6),...a);
async function load(url,name){
  const page=await browser.newPage({viewport:{width:960,height:540}});
  page.setDefaultTimeout(180000);
  page.on('pageerror',e=>{errors.push(name+': '+e.message);console.error(name,e);});
  page.on('console',m=>{if(m.type()==='error')console.error(name,m.text().slice(0,200));});
  await page.addInitScript(()=>{
    // Each page stands for a driver on their own device: never blurred or hidden,
    // so the game's pause-on-blur does not pause a background test page.
    addEventListener('blur',e=>e.stopImmediatePropagation(),true);
    Object.defineProperty(Document.prototype,'hidden',{get:()=>false});
    Object.defineProperty(Document.prototype,'visibilityState',{get:()=>'visible'});
    document.addEventListener('visibilitychange',e=>e.stopImmediatePropagation(),true);
    // Simulated network on the unordered pose channel: loss, latency and jitter.
    window.net={lag:0,jitter:0,loss:0};window.poseSizes=[];
    const send=RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send=function(data){
      if(this.label!=='poses')return send.call(this,data);
      window.poseSizes.push(data.byteLength);
      const n=window.net;
      if(Math.random()<n.loss)return;
      if(!n.lag)return send.call(this,data);
      const ch=this;setTimeout(()=>{if(ch.readyState==='open')send.call(ch,data);},Math.max(0,n.lag+(Math.random()*2-1)*n.jitter));
    };
  });
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]',{state:'attached'});
  return page;
}
const shot=async(p,name)=>{if(proof)await p.screenshot({path:`${proof}/${name}.jpg`,quality:85});};
const room=p=>p.evaluate(()=>{const r=window.__debug.game.rooms.room;return r&&{id:r.id,host:r.host,leader:r.leader,live:r.live,round:r.round,
  recovering:r.recovering,spectator:r.spectator,contact:r.contact,players:r.players.map(p=>({id:p.id,name:p.name,away:!!p.away,time:p.time||null,retired:!!p.retired,flag:p.flag||null,grid:p.grid}))};});
const car=p=>p.evaluate(()=>{const d=window.__debug.game.drive,q=d.pose();return {x:q.x,y:q.y,s:d.s,offset:d.offset,speed:d.speed,clock:d.clock,impact:d.impact?.material,impactId:d.impact?.id,state:document.body.dataset.trial};});
try{
  const A=await load(base+'/play#norender&debug','A');
  await A.waitForSelector('body[data-trial=running]',{state:'attached'});
  await A.keyboard.press('Escape');
  await A.click('#trial-online-pause');
  await A.fill('#peer-name','Alex');
  await A.click('#peer-host');
  await A.waitForSelector('#peer-copy:enabled');
  await A.click('#peer-mode');
  await A.waitForFunction(()=>document.querySelector('#peer-mode .lab').textContent==='Contact');
  const code=await A.textContent('#peer-key');
  log('room',code,'contact on');
  const guests=[];
  for(const name of ['Niki','Georgie']){
    const g=await load(base+'/play?room='+code+'#norender&debug',name);
    await g.fill('#peer-name',name);
    await g.click('#peer-join');
    await g.waitForSelector('#peer-action:visible');
    assert.equal(await g.textContent('#peer-mode .lab'),'Contact','guests see the room option');
    assert.ok(await g.isDisabled('#peer-mode'),'only the host changes it');
    await g.click('#peer-action');
    guests.push(g);
  }
  const [B,C]=guests;
  await A.waitForSelector('#peer-action:enabled');
  await shot(B,'three-lobby');
  await A.click('#peer-action');
  for(const p of [A,B,C])await p.waitForSelector('body[data-trial=running]',{state:'attached'});
  log('racing');
  // Staggered grid: three distinct slots, at least a car width apart.
  const grid=await Promise.all([A,B,C].map(car));
  for(let i=0;i<3;i++)for(let j=i+1;j<3;j++)assert.ok(Math.hypot(grid[i].x-grid[j].x,grid[i].y-grid[j].y)>3,'grid slots are apart');
  log('grid',grid.map(g=>g.s.toFixed(1)+'/'+g.offset.toFixed(2)).join(' '));
  for(const p of [A,B,C])await p.evaluate(()=>{window.net={lag:120,jitter:40,loss:.1};});
  // C parks ahead in the right-hand lane; B arrives from behind at 12 m/s and coasts into it.
  const s0=await C.evaluate(()=>window.course.start+300);
  // C rolls freely (no Automatic Hold), so a push shows up as movement.
  await C.evaluate(s0=>{const d=window.__debug.game.drive;d.autoHold=false;d.s=s0;d.offset=d.laneAt(s0);d.relativeYaw=0;d.speed=d.wheelSpeed=d.lateral=d.yawRate=0;d.world?.clearCar(d);},s0);
  await C.waitForTimeout(1500);
  const before=await car(C);
  // B starts 20 m back at C's offset (the lane count changes here) at 10 m/s and drives into C on the throttle
  // (close enough that it cannot drift out of the lane on its way).
  await B.evaluate(s0=>{const d=window.__debug.game.drive;d.autoHold=false;d.s=s0-20;d.offset=d.laneAt(s0);d.relativeYaw=0;d.speed=d.wheelSpeed=10;d.lateral=d.yawRate=0;d.world?.clearCar(d);},s0);
  await B.keyboard.down('w');
  await B.waitForFunction(()=>window.__debug.game.drive.impact?.material==='car',null,{timeout:20000}).catch(async e=>{
    const why=p=>p.evaluate(()=>{const r=window.__debug.game.rooms.room,d=window.__debug.game.drive;
      const other=r.players.find(p=>p.name==='Georgie'&&p.id!==r.id),v=other&&window.__debug.game.rooms.debug.tracks.at(other.id,r.now());
      return {offset:d.offset,seen:v&&{s:v.s,solid:v.solid,age:v.age,flags:v.flags},pair:other&&window.__debug.game.rooms.debug.contact.pairs.get(other.id).solid,state:document.body.dataset.trial,view:document.body.dataset.view,s:d.s,speed:d.speed,flags:r.flags,contact:r.contact,poses:[...r.poses.keys()].length,impact:d.impact?.material};});
    console.error('B',JSON.stringify(await why(B)),'C',JSON.stringify(await why(C)));throw e;});
  await B.keyboard.up('w');
  await B.waitForTimeout(1500);
  const [hitB,hitC]=await Promise.all([car(B),car(C)]);
  log('contact B',hitB.speed.toFixed(2),'m/s at',hitB.s.toFixed(1),'· C moved',(hitC.s-before.s).toFixed(2),'m',hitC.impact);
  assert.ok(hitB.s<hitC.s-3,'B did not pass through C');
  assert.ok(hitB.speed<hitC.speed+6,'B lost speed in the hit');
  const cHits=await C.evaluate(()=>window.__debug.game.rooms.debug.carHits);
  assert.ok(hitC.s-before.s>.3&&cHits>0,`C was pushed in its own browser (${cHits} car hits there)`);
  await shot(B,'three-contact');
  for(const p of [A,B,C])await p.evaluate(()=>{window.net={lag:0,jitter:0,loss:0};});
  // The host tab dies without a goodbye.
  const roundBefore=(await room(B)).round,clockBefore=(await car(C)).clock;
  const cdp=await A.context().newCDPSession(A);
  const killed=Date.now();
  cdp.send('Page.crash').catch(()=>{});
  log('host crashed');
  await B.waitForFunction(()=>{const r=window.__debug.game.rooms.room;return r.leader&&r.live&&!r.recovering;},null,{timeout:60000});
  await C.waitForFunction(id=>{const r=window.__debug.game.rooms.room;return r.host===id&&r.live&&!r.recovering;},(await room(B)).id,{timeout:60000});
  const recovered=(Date.now()-killed)/1000;
  const [rb,rc,cc]=await Promise.all([room(B),room(C),car(C)]);
  log('recovered in',recovered.toFixed(1),'s; host',rb.players.find(p=>p.id===rb.host).name);
  assert.equal(rb.round,roundBefore,'same race');
  assert.equal(rc.round,roundBefore);
  assert.ok(cc.clock>clockBefore&&cc.state==='running','the race clock kept running');
  assert.ok(rb.players.find(p=>p.name==='Alex').away,'the lost host keeps a seat as away');
  // Positions flow again through the new host.
  await C.waitForFunction(id=>window.__debug.game.rooms.room.poses.has(id),rb.id,{timeout:20000});
  // ...both ways: the new host must have C's position (300 m in, far from the line) before C's
  // finish, or it judges a car it never saw since the takeover, which is never flagged.
  await B.waitForFunction(id=>window.__debug.game.rooms.room.poses.has(id),rc.id,{timeout:20000});
  log('B saw C at',await B.evaluate(id=>window.__debug.game.rooms.checks?.track?.(id)?.lastS??window.__debug.game.rooms.room.poses.get(id).pose[7],rc.id));
  // Results: C reports a time after a 300 m teleport, B retires.
  await C.evaluate(()=>window.__debug.game.rooms.finish(400.25));
  await B.evaluate(()=>window.__debug.game.rooms.room.retire());
  // The crashed host keeps its seat for AWAY_MS (30 s) from the takeover before it counts as DNF.
  await B.waitForFunction(()=>window.__debug.game.rooms.room.done,null,{timeout:45000});
  const done=await room(B);
  const georgie=done.players.find(p=>p.name==='Georgie');
  log('results',JSON.stringify(done.players.map(p=>[p.name,p.time,p.retired,p.flag,p.away])));
  assert.equal(georgie.time,400.25);
  assert.equal(georgie.flag,'distance','the skipped course is flagged, not dropped');
  assert.ok(done.players.find(p=>p.name==='Niki').retired);
  await C.evaluate(()=>window.__debug.game.rooms.open());
  await shot(C,'three-results');
  // C reloads: the seat comes back and C watches the rest of the race.
  const cid=rc.id;
  // What C sent while it raced: the reload clears the page, and a spectator sends no poses.
  const cSizes=await C.evaluate(()=>window.poseSizes);
  await C.reload();
  await C.waitForSelector('body[data-ready="1"]',{state:'attached'});
  assert.equal(await C.inputValue('#peer-code'),code,'the saved seat fills the code');
  await C.click('#peer-join');
  await C.waitForFunction(()=>window.__debug.game.rooms.room?.live,null,{timeout:30000});
  const back=await room(C);
  assert.equal(back.id,cid,'same driver id');
  assert.ok(back.spectator,'joins a running race as a spectator');
  assert.equal(back.players.find(p=>p.id===cid).time,400.25,'the result survived the reload');
  log('rejoined after reload');
  // Room protocol versions: a protocol 2 offer gets the reload message.
  const msg=await B.evaluate(code=>new Promise(done=>{
    const ws=new WebSocket(location.origin.replace('http','ws')+'/play/api/rooms');
    ws.onopen=()=>ws.send(JSON.stringify({type:'offer',code,sdp:'v=0 old'}));
    ws.onmessage=e=>done(JSON.parse(e.data).message);
  }),code);
  assert.match(msg,/newer version/);
  for(const [sizes,name] of [[await B.evaluate(()=>window.poseSizes),'B'],[cSizes,'C']]){
    assert.ok(sizes.length&&sizes.every(n=>(n-4)%25===0),`25-byte poses from ${name}: ${sizes.length} sent, sizes ${[...new Set(sizes)].join(',')}`);
  }
  assert.deepEqual(errors.filter(e=>!e.startsWith('A:')),[]);
  console.log(`PASS contact grid and ram under 120 ms lag and 10% loss, host crash recovered in ${recovered.toFixed(1)} s, clock kept, flagged result, retire, reload rejoin, version message`);
}finally{await browser.close();}
