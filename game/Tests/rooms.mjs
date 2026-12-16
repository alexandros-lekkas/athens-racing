import assert from 'node:assert/strict';
import {signal,QUIET,GONE} from '../Tools/leaderboard/rooms.js';
import {relayServers} from '../Tools/leaderboard/relay.js';
import {roomChecks} from '../Tools/room-checks.js';
import worker from '../Tools/leaderboard/worker.js';
import {SLOTS,choosePaint,PeerRoom,nickname,codeOK} from '../Tools/peer-room.js';
import {ROOM_PAINTS} from '../Tools/z4-paints.js';
const sockets=[];
let pings=new Map();
function connection(){
  const s={readyState:1,queue:[],close(){this.readyState=3;},
    serializeAttachment(a){this.state=structuredClone(a);},deserializeAttachment(){return structuredClone(this.state);},
    send(text){this.queue.push(text==='pong'?text:JSON.parse(text));},submit(m){signal(this,typeof m==='string'?m:JSON.stringify(m),()=>sockets,ws=>pings.get(ws)??null);}};
  sockets.push(s);return s;
}
const host=connection(),guest=connection(),code='123ABC';
const publish={type:'publish',code,name:'Alex',size:1};
host.submit(publish);
const list=()=>{const s=connection();s.submit({type:'list'});return s.queue[0].rooms;};
assert.deepEqual(list(),[]);
host.submit({...publish,public:true});
assert.deepEqual(list(),[{name:'Alex',size:1,code,version:2,contact:false}]);
const other=connection();
other.submit(publish);
assert.equal(other.queue[0].type,'error');
guest.submit({type:'offer',sdp:'v=0 offer',code});
const offer=host.queue.at(-1);
assert.equal(offer.type,'offer');
const attacker=connection();
attacker.submit({...offer,code,type:'answer'});
assert.equal(attacker.readyState,3);
assert.equal(guest.queue.length,0);
host.submit({...offer,code,type:'answer',sdp:'v=0 answer'});
assert.equal(guest.queue[0].sdp,'v=0 answer');
host.submit({...publish,started:true,public:true});
assert.deepEqual(list(),[]);
host.close();
const late=connection();
late.submit({type:'offer',code,sdp:'v=0'});
assert.equal(late.queue[0].type,'error');
assert.equal((await worker.fetch(new Request('https://example.org/play/api/rooms'),{},{})).status,403);
assert.equal(codeOK('2026GG'),false);
assert.equal(nickname(' A<b> '),'Ab');
const room=new PeerRoom('Alex',{change(){},start(){},lobby(){}});
room.host=room.id;
room.players=[{id:room.id,ready:true},{id:'b',ready:false}];
room.start();assert(!room.round);
room.players[1].ready=true;room.start();assert(room.round);
assert.equal(room.countdown(),3);assert(!room.startAt);
room.players[1].warm=true;room.launch();assert(room.startAt>Date.now());
room.finish(257);assert.equal(room.me.time,257);
room.lobby();assert(!room.round&&!room.canStart);
console.log('PASS directory privacy, signaling, validation, ready, countdown, motion, results and reset');

// Protocol 3 directory: versions, heartbeat, takeover with the room secret.
{
  const realNow=Date.now;
  let now=realNow();Date.now=()=>now;
  try{
    const code='ABC123',secret='s-'+crypto.randomUUID(),hostId=crypto.randomUUID();
    const v3={type:'publish',code,name:'Host',size:3,version:3,secret,id:hostId,key:'k-'+crypto.randomUUID(),public:true,contact:true};
    const h=connection();h.submit(v3);
    assert.equal(h.queue.at(-1).type,'published');
    assert.deepEqual(list().find(r=>r.code===code),{code,name:'Host',size:3,version:3,contact:true});
    h.submit('ping');assert.equal(h.queue.at(-1),'pong');
    // An old page meets a new room, and a new page meets an old room: both told who must reload.
    const old=connection();old.submit({type:'offer',code,sdp:'v=0 x'});
    assert.match(old.queue[0].message,/newer version.*Reload/);assert.equal(old.readyState,3);
    const oldHost=connection();oldHost.submit({type:'publish',code:'0A0A0A',name:'Old',size:1});
    const fresh=connection();fresh.submit({type:'offer',code:'0A0A0A',sdp:'v=0 x',version:3});
    assert.match(fresh.queue[0].message,/older version.*Ask them to reload/);assert.equal(fresh.queue[0].outdated,true);
    // A stranger cannot take the code; a member cannot take it while the host is heard from.
    const stranger=connection();stranger.submit({...v3,id:crypto.randomUUID(),key:'x',secret:'nope',takeover:true});
    assert.match(stranger.queue[0].message,/Code in use/);
    // A member knows the host's id and the room secret but not the host's private key:
    // posing as the host reconnecting is a takeover, refused while the host is heard.
    const impostor=connection();impostor.submit({...v3,key:'guess',takeover:true});
    assert.equal(impostor.queue[0].busy,true);assert.equal(h.readyState,1);
    pings.set(h,now);now+=6000;
    const member=connection();member.submit({...v3,id:crypto.randomUUID(),key:'m',takeover:true});
    assert.equal(member.queue[0].busy,true);assert.equal(h.readyState,1);
    // Once the host has been quiet for longer than the limit, a member with the secret takes over.
    now+=QUIET;
    // Joiners still reach a host that is only quiet (a hidden tab's throttled timers)...
    const offerQuiet=connection();offerQuiet.submit({type:'offer',code,sdp:'v=0 x',version:3});
    assert.equal(h.queue.at(-1).type,'offer');
    const nextKey='k-'+crypto.randomUUID();
    const next=connection();next.submit({...v3,id:crypto.randomUUID(),key:nextKey,takeover:true});
    assert.equal(next.queue.at(-1).type,'published');
    assert.equal(h.queue.at(-1).type,'displaced');assert.equal(h.readyState,3);
    const guest=connection();guest.submit({type:'offer',code,sdp:'v=0 y',version:3});
    assert.equal(next.queue.at(-1).type,'offer');
    // The same driver reconnecting their own directory socket replaces it at once.
    const again=connection();again.submit({...v3,id:next.deserializeAttachment().id,key:nextKey});
    assert.equal(again.queue.at(-1).type,'published');assert.equal(next.readyState,3);
    // ...but not one silent past GONE (with no member left to take over).
    now+=GONE+1;
    const late=connection();late.submit({type:'offer',code,sdp:'v=0 z',version:3});
    assert.match(late.queue[0].message,/Room unavailable/);
  }finally{Date.now=realNow;}
  console.log('PASS versions, heartbeat, private host key, quiet-host takeover, displaced host, same-driver reconnect, gone host');
}

const drivers=[];
for(let i=0;i<8;i++){
  const paint=choosePaint(drivers);
  assert(Number.isInteger(paint)&&paint>=0&&paint<SLOTS&&ROOM_PAINTS[paint].id);
  drivers.push({paint});
}
assert.equal(SLOTS,8);
assert.equal(new Set(drivers.map(p=>ROOM_PAINTS[p.paint].id)).size,8);
const departed=drivers.splice(3,1)[0];
assert.equal(choosePaint(drivers,departed.paint),departed.paint);
console.log('PASS eight distinct Z4 paints and returning driver');

// Exercise both directions of the actual data channel codec with all paint slots.
const hooks={change(){},start(){},lobby(){}};
const clients=drivers.concat(departed).map(()=>new PeerRoom('Driver',hooks));
const players=clients.map((c,paint)=>({id:c.id,paint,ready:true}));
const leader=clients[0],guest1=clients[1];
const round=crypto.randomUUID();
for(const c of clients){c.host=leader.id;c.players=players;c.setRound(round);}
const sample={x:-1668.261,y:-5054.593,z:43.241,yaw:-2.832,pitch:.074,groundRoll:-.061,s:10548.01};
let packet;
for(const c of clients.slice(1)){
  c.upstream={post(b){packet=b;leader.motion(b,c.me);}};
  c.frame(0,sample);
  assert.equal(packet.byteLength,29);
  assert.equal(leader.poses.get(c.id).pose[0],1);
}
let sends=0,snapshot;
for(const c of clients.slice(1))leader.peers.add({id:c.id,post(b){
  if(snapshot)assert.equal(b,snapshot);
  snapshot=b;sends++;c.motion(b);
}});
leader.frame(0,sample);
assert.equal(sends,7);
assert.equal(snapshot.byteLength,204);
assert.equal(guest1.poses.size,7);
const decoded=guest1.poses.get(leader.id).pose;
for(const [i,n] of [1,...Object.values(sample)].entries())assert.ok(Math.abs(decoded[i]-n)<(i===7?.101:.006));
const old=players.map((p,i)=>[p.id,[18351+i, -1147.512537625341,-3891.083720663241,18.719310262518,
  -2.49572344125741,.025447528651234,-.07462152345678,8276.384743222458,917.53995578239]]);
const legacyBytes=JSON.stringify({type:'motion',round,poses:old}).length;
console.log('Full snapshot bytes, JSON and binary',legacyBytes,snapshot.byteLength);
assert.ok(legacyBytes>snapshot.byteLength*6);
const stale=packet,driver=clients.at(-1);
driver.frame(50,{...sample,x:0});leader.motion(stale,driver.me);
assert.equal(leader.poses.get(driver.id).pose[0],2);
leader.poses.clear();
for(const bad of [packet.slice(0,10),snapshot,new ArrayBuffer(29)])leader.motion(bad,driver.me);
leader.motion(packet,guest1.me);
assert.equal(leader.poses.size,0);
driver.sequence=65534;driver.frame(100,sample);driver.frame(150,{...sample,x:0});
assert.equal(leader.poses.get(driver.id).pose[0],0);
const parked=packet;
driver.frame(200,{...sample,x:0});assert.equal(packet,parked);
driver.frame(1150,{...sample,x:0});assert.notEqual(packet,parked);
leader.setRound(crypto.randomUUID());leader.motion(packet,driver.me);
assert.equal(leader.poses.size,0);
console.log('PASS binary round trip, fan-out, identity, malformed, stale, rollover and rematch');

// Velocity, yaw rate, flags and the clock stamp survive the codec.
{
  const a=new PeerRoom('A',hooks),b=new PeerRoom('B',hooks),r=crypto.randomUUID();
  const roster=[{id:a.id,paint:0},{id:b.id,paint:1}];
  for(const c of [a,b]){c.host=a.id;c.players=roster;c.setRound(r);}
  let got;b.hooks={...hooks,pose:(id,pose,now)=>{got={id,pose,now};}};
  a.peers.add({id:b.id,post(buf){b.motion(buf);}});
  a.flags=1;a.offset=12345;
  a.frame(0,{x:1,y:2,z:3,yaw:.5,pitch:0,groundRoll:0,s:500,speed:30,lateral:-1,yawRate:.4});
  const p=got.pose;
  assert.equal(got.id,a.id);
  assert.ok(Math.abs(p[8]-(30*Math.cos(.5)+Math.sin(.5)))<.01&&Math.abs(p[9]-(30*Math.sin(.5)-Math.cos(.5)))<.01,'ground velocity');
  assert.ok(Math.abs(p[10]-.4)<.03&&p[11]===1,'yaw rate and horn flag');
  assert.ok(Math.abs(((Date.now()+12345)&65535)-p[12])<50,'room clock stamp');
  console.log('PASS velocity, yaw rate, flags and room clock in each pose');
}
// Every member names the same successor; a successor that never answers is skipped.
{
  const ids=['h','a','b','c'].map(()=>crypto.randomUUID());
  const roster=()=>ids.map((id,paint)=>({id,paint,name:'D'}));
  const picks=[];
  for(const me of ids.slice(1)){
    const r=new PeerRoom('D',{...hooks,error(){}});
    r.id=me;r.host=ids[0];r.players=roster();r.live=true;r.code='ABCDEF';
    r.players[1].away=false;r.players[2].away=true; // b dropped earlier: not a candidate
    let claimed=false;r.claim=()=>{claimed=true;};r.join=()=>{};
    r.recover();
    picks.push({me,claimed});
    clearTimeout(r.retry);
  }
  assert.deepEqual(picks.map(p=>p.claimed),[true,false,false],'the first connected driver after the host claims');
  const r=new PeerRoom('D',{...hooks,error(){}});
  r.id=ids[3];r.host=ids[0];r.players=roster();r.live=true;r.code='ABCDEF';
  let claimed=false;r.claim=()=>{claimed=true;};r.join=()=>{};
  for(let i=0;i<5&&!claimed;i++){clearTimeout(r.retry);r.recover();}
  for(let i=0;i<5&&!claimed;i++){clearTimeout(r.retry);r.recover();}
  clearTimeout(r.retry);
  assert.ok(claimed,'after the next two never appear, the last driver claims');
  console.log('PASS deterministic successor and skipping a silent one');
}
// Relay is off unless configured; coturn and Cloudflare credentials are minted correctly.
{
  const off=await relayServers({});
  assert.deepEqual(off,{iceServers:[{urls:'stun:stun.cloudflare.com:3478'}],relay:false});
  const t=Date.UTC(2026,11,15)/1;
  const co=await relayServers({RELAY:'coturn',TURN_SECRET:'secret',TURN_URLS:'turn:turn.example.org:3478?transport=udp, turns:turn.example.org:5349'},t);
  const turn=co.iceServers[1];
  assert.equal(turn.username,`${t/1000+3600}:athens`);
  const {createHmac}=await import('node:crypto');
  assert.equal(turn.credential,createHmac('sha1','secret').update(turn.username).digest('base64'));
  assert.equal(turn.urls.length,2);
  let asked;
  const cf=await relayServers({RELAY:'cloudflare',TURN_KEY_ID:'kid',TURN_KEY_API_TOKEN:'tok'},t,async(url,init)=>{
    asked={url,init};
    return new Response(JSON.stringify({iceServers:[{urls:['stun:stun.cloudflare.com:3478']},{urls:['turn:turn.cloudflare.com:3478?transport=udp'],username:'u',credential:'c'}]}),{status:201});
  });
  assert.equal(asked.url,'https://rtc.live.cloudflare.com/v1/turn/keys/kid/credentials/generate-ice-servers');
  assert.equal(asked.init.headers.authorization,'Bearer tok');
  assert.equal(cf.relay,true);
  const down=await relayServers({RELAY:'cloudflare',TURN_KEY_ID:'kid',TURN_KEY_API_TOKEN:'tok'},t,async()=>new Response('',{status:500}));
  assert.equal(down.relay,false);
  console.log('PASS relay off by default, coturn REST credentials, Cloudflare TURN request');
}
// Host-side result checks flag, never drop.
{
  const C={start:241,finish:10548},go=1e6;
  const honest=roomChecks(C);honest.reset(go);
  // 30 m/s with a 20 s pause half way, 20 packets a second, 10% loss.
  let s=C.start,t=go,paused=0;
  while(s<C.finish){t+=50;if(s>5000&&paused<20000){paused+=50;}else s+=1.5;if(Math.random()>.1)honest.observe('a',s,t);}
  const driven=(t-go-paused)/1000;
  assert.equal(honest.judge('a',driven,t),null,'an honest run with a pause and loss passes');
  assert.equal(honest.judge('a',100,t),'fast','faster than the Z4 can cover the course');
  assert.equal(honest.judge('a',driven*.8,t),'time','claims less time than it was seen driving');
  const jumper=roomChecks(C);jumper.reset(go);
  s=C.start;t=go;
  while(s<C.finish){t+=50;s+=s>3000&&s<3002?2000:1.5;jumper.observe('j',s,t);}
  assert.equal(jumper.judge('j',(t-go)/1000,t),'distance','a jump along the course');
  // A host that took over mid-race only checks what it saw.
  const late=roomChecks(C);late.reset(go);
  s=6000;t=go+200000;
  while(s<C.finish){t+=50;s+=1.5;late.observe('l',s,t);}
  assert.equal(late.judge('l',330,t),null,'a takeover does not flag the part it never saw');
  console.log('PASS result checks: pause, loss, too fast, time, distance, late host');
}
// A seat is locked to its driver's private key; a refused takeover puts the roster back.
{
  const host=new PeerRoom('Host',{...hooks,error(){}});
  host.publish=()=>{};host.advertise=()=>{};
  await host.create(false);
  const fake=()=>{const out=[];return {out,id:null,nonce:crypto.randomUUID(),post(m){out.push(m);},accepted(){},close(){this.closed=true;}};};
  const settle=()=>new Promise(r=>setTimeout(r,60));
  // Review finding 5: a seat is proved by a signature over this connection's nonce.
  const niki=new PeerRoom('Niki',{...hooks,error(){}});
  const a=fake();host.peers.add(a);
  const join=await niki.signedJoin(a.nonce);
  assert.ok(!('key' in join)&&!JSON.stringify(join).includes('"d"'),'the join carries no secret, only a public key and a signature');
  host.hear(a,join);await settle();
  assert.equal(a.id,niki.id);
  const lock=host.players.find(p=>p.id===niki.id).lock;
  assert.ok(/^[0-9a-f]{32}$/.test(lock),'only the public key hash travels');
  // A thief with the same driver id but its own key is refused.
  const thiefRoom=new PeerRoom('Niki',{...hooks,error(){}});thiefRoom.id=niki.id;
  const thief=fake();host.peers.add(thief);
  host.hear(thief,await thiefRoom.signedJoin(thief.nonce));await settle();
  assert.match(thief.out[0].message,/belongs to someone else/);assert.equal(a.closed,undefined);
  // A join captured on one connection cannot be replayed on another (a different nonce).
  const replay=fake();host.peers.add(replay);
  host.hear(replay,join);await settle();
  assert.equal(replay.closed,true,'a replayed join is refused');assert.equal(a.closed,undefined);
  // The real driver reconnecting signs the new nonce and replaces the old link.
  const back=fake();host.peers.add(back);
  host.hear(back,await niki.signedJoin(back.nonce));await settle();
  assert.equal(back.id,niki.id);assert.equal(a.closed,true,'the real driver reconnecting replaces the old link');
  niki.close();thiefRoom.close();
  // Claim refused while the old host is still heard: the roster comes back intact.
  const g=new PeerRoom('G',{...hooks,error(){}});
  g.id=crypto.randomUUID();g.host='h';g.code='ABCDEF';g.live=true;
  g.players=[{id:'h',paint:0,name:'H'},{id:g.id,paint:1,name:'G'},{id:'x',paint:2,name:'X'}];
  g.publish=()=>{};g.join=()=>{};g.lostAt=Date.now();g.lostHost='h';g.tried=new Set();
  g.claim();
  assert.ok(g.players.find(p=>p.id==='x').away);
  g.claimBusy();clearTimeout(g.retry);
  assert.ok(!g.players.find(p=>p.id==='x').away&&g.host==='h'&&!g.tried.has(g.id),'restored, and may claim again');
  for(const r of [host,g])r.close();
  console.log('PASS signed seats: no secret in the join, thief and replay refused, rejoin replaces link, refused claim restores roster');
}
// Review finding 1: a hit report is applied only when the reporter is still racing and the
// two cars are actually close; a report from across the track is dropped.
{
  const {attachCarContact}=await import('../Tools/car-contact.js');
  const {Drive}=await import('../Tools/browser-drive.js');
  const {readFileSync}=await import('node:fs');
  const course=JSON.parse(readFileSync(new URL('../Content/Course.json',import.meta.url),'utf8'));
  const d=new Drive(course.points);d.s=1000;d.offset=4;d.speed=d.wheelSpeed=20;
  const c=attachCarContact(d,{others:()=>[]});
  const me=(await import('../Tools/car-contact.js')).driveState(d);
  const far={x:me.x+400,y:me.y,yaw:me.yaw};
  assert.equal(c.struck('x',16,0,far),false,'a report from 400 m away is ignored');
  assert.equal(d.speed,20);
  assert.equal(c.struck('x',16,0,null),false,'a report from a car we cannot place is ignored');
  const near={x:me.x+4.4,y:me.y,yaw:me.yaw};
  assert.equal(c.struck('x',3,0,near),true,'a report from the car on our bumper applies');
  // Host side: a driver who already finished cannot report hits.
  const h=new PeerRoom('H',{...hooks,error(){}});
  const sent=[];h.id='h';h.host='h';h.contact=true;h.round='r';
  h.players=[{id:'h',paint:0},{id:'a',paint:1,time:300},{id:'b',paint:2}];
  h.peers.add({id:'b',post(m){sent.push(m);}});
  h.hit({type:'hit',round:'r',to:'b',dvx:5,dvy:0,at:h.now()},h.players[1]);
  assert.equal(sent.length,0,'a finished driver cannot push anyone');
  h.hit({type:'hit',round:'r',to:'b',dvx:5,dvy:0,at:h.now()},{id:'c',paint:3});
  assert.equal(sent.length,0,'a driver not in the room cannot push anyone');
  console.log('PASS hit reports need a racing reporter and a nearby car');
}
// Review finding 3: a new host's own unconfirmed result goes through the same checks.
{
  const checks=roomChecks({start:241,finish:10548});
  const g=new PeerRoom('G',{...hooks,error(){},checks});
  g.id='g';g.host='h';g.code='ABCDEF';g.live=true;g.round='r';g.goAt=g.now()-200000;
  g.players=[{id:'h',paint:0,name:'H'},{id:'g',paint:1,name:'G'}];
  g.publish=()=>{};g.lostAt=Date.now();g.lostHost='h';g.tried=new Set();
  g.result={type:'finish',round:'r',time:1};
  g.claim();
  assert.equal(g.me.time,1);
  assert.equal(g.me.flag,'fast','an impossible time from the new host is flagged');
  g.close();
  console.log('PASS a new host\'s own result is checked');
}
// Review finding 4: a host whose hidden tab only pings once a minute keeps its room, and
// drivers who just lost the host are not counted as finished while they rejoin.
{
  assert.ok(QUIET>=65000,'takeover waits out a hidden tab\'s once-a-minute timers');
  const g=new PeerRoom('G',{...hooks,error(){}});
  g.id='g';g.host='h';g.code='ABCDEF';g.live=true;g.round='r';g.goAt=g.now()-100000;
  g.players=[{id:'h',paint:0,name:'H'},{id:'g',paint:1,name:'G',time:300},{id:'x',paint:2,name:'X'}];
  g.publish=()=>{};g.lostAt=Date.now();g.lostHost='h';g.tried=new Set();
  g.claim();
  assert.equal(g.done,false,'a driver away for a moment is not a result yet');
  g.players.find(p=>p.id==='x').left=Date.now()-60000;g.players.find(p=>p.id==='h').left=Date.now()-60000;
  assert.equal(g.done,true,'after the seat window they count as DNF');
  g.close();
  console.log('PASS takeover waits out hidden-tab timers; recent away drivers are not DNF');
}
// Review finding 7: horns stop when the race ends or the driver leaves.
{
  const {hornVoices}=await import('../Tools/horn.js');
  const live=new Set();
  const node=()=>({gain:{value:0,setTargetAtTime(){}},frequency:{value:0},Q:{value:0},connect(n){return n||this;},disconnect(){}});
  const ctx={currentTime:0,destination:node(),createGain:node,createBiquadFilter:node,
    createOscillator(){const o={...node(),start(){live.add(o);},stop(){live.delete(o);}};return o;}};
  const h=hornVoices(()=>ctx);
  h.sound('me',.55,.016);h.sound('other',.3,.016);
  assert.equal(live.size,4,'two horns, two notes each');
  h.silence();
  assert.equal(live.size,0,'silence stops every oscillator');
  assert.equal(h.count,0);
  console.log('PASS horns stop when the room race ends');
}
// Review nit 9: relay credentials only for a same-origin POST, as strict as the rooms socket.
{
  const u='https://athensracing.com/play/api/rooms/ice';
  const env={RELAY:'coturn',TURN_SECRET:'s',TURN_URLS:'turn:t.example:3478'};
  assert.equal((await worker.fetch(new Request(u,{headers:{'Sec-Fetch-Site':'same-origin'}}),env,{})).status,403,'no Origin, no credentials');
  assert.equal((await worker.fetch(new Request(u,{method:'POST',headers:{Origin:'https://evil.example'}}),env,{})).status,403);
  const ok=await worker.fetch(new Request(u,{method:'POST',headers:{Origin:'https://athensracing.com'}}),env,{});
  assert.equal(ok.status,200);assert.equal((await ok.json()).relay,true);
  console.log('PASS relay credentials need a same-origin POST');
}
