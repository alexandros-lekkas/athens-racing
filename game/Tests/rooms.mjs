import assert from 'node:assert/strict';
import {signal} from '../Tools/leaderboard/rooms.js';
import worker from '../Tools/leaderboard/worker.js';
import {PAINTS,choosePaint,PeerRoom,validPose,nickname,codeOK} from '../Tools/peer-room.js';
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
const pose=[1,2,3,4,5,6,7,8,9];
assert(validPose(pose));assert(!validPose([...pose.slice(0,8),Infinity]));
const room=new PeerRoom('Alex',{change(){},start(){},lobby(){}});
room.host=room.id;
room.players=[{id:room.id,ready:true},{id:'b',ready:false}];
room.start();assert(!room.round);
room.players[1].ready=true;room.start();assert(room.round);
assert.equal(room.countdown(),3);assert(!room.startAt);
room.players[1].warm=true;room.launch();assert(room.startAt>Date.now());
room.record('b',pose);room.record('b',pose.map(()=>0));
assert.equal(room.poses.get('b').pose[0],1);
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
