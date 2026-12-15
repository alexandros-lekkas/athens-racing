import assert from 'node:assert/strict';
import {signal} from '../Tools/leaderboard/rooms.js';
import worker from '../Tools/leaderboard/worker.js';
import {PAINTS,choosePaint,PeerRoom,nickname,codeOK} from '../Tools/peer-room.js';
const sockets=[];
function connection(){
  const s={readyState:1,queue:[],close(){this.readyState=3;},
    serializeAttachment(a){this.state=structuredClone(a);},deserializeAttachment(){return structuredClone(this.state);},
    send(text){this.queue.push(JSON.parse(text));},submit(m){signal(this,JSON.stringify(m),()=>sockets);}};
  sockets.push(s);return s;
}
const host=connection(),guest=connection(),code='123ABC';
const publish={type:'publish',code,name:'Alex',size:1};
host.submit(publish);
const list=()=>{const s=connection();s.submit({type:'list'});return s.queue[0].rooms;};
assert.deepEqual(list(),[]);
host.submit({...publish,public:true});
assert.deepEqual(list(),[{name:'Alex',size:1,code}]);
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

const drivers=[];
for(let i=0;i<8;i++){
  const paint=choosePaint(drivers);
  assert(PAINTS[paint]);
  drivers.push({paint});
}
assert.equal(new Set(drivers.map(p=>PAINTS[p.paint])).size,8);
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
  assert.equal(packet.byteLength,21);
  assert.equal(leader.poses.get(c.id).pose[0],1);
}
let sends=0,snapshot;
for(const c of clients.slice(1))leader.peers.add({id:c.id,post(b){
  if(snapshot)assert.equal(b,snapshot);
  snapshot=b;sends++;c.motion(b);
}});
leader.frame(0,sample);
assert.equal(sends,7);
assert.equal(snapshot.byteLength,140);
assert.equal(guest1.poses.size,7);
const decoded=guest1.poses.get(leader.id).pose;
for(const [i,n] of [1,...Object.values(sample)].entries())assert.ok(Math.abs(decoded[i]-n)<(i===7?.101:.006));
const old=players.map((p,i)=>[p.id,[18351+i, -1147.512537625341,-3891.083720663241,18.719310262518,
  -2.49572344125741,.025447528651234,-.07462152345678,8276.384743222458,917.53995578239]]);
const legacyBytes=JSON.stringify({type:'motion',round,poses:old}).length;
console.log('Full snapshot bytes, JSON and binary',legacyBytes,snapshot.byteLength);
assert.ok(legacyBytes>snapshot.byteLength*10);
const stale=packet,driver=clients.at(-1);
driver.frame(50,{...sample,x:0});leader.motion(stale,driver.me);
assert.equal(leader.poses.get(driver.id).pose[0],2);
leader.poses.clear();
for(const bad of [packet.slice(0,10),snapshot,new ArrayBuffer(21)])leader.motion(bad,driver.me);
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
