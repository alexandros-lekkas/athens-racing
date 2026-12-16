// The room pipeline without a browser: three PeerRooms (one host relaying), real
// 25-byte pose packets, remote-car tracking and car contact on three Z4s on the
// real course. B drives into a parked C; both browsers must register the hit,
// B must not pass through and C must be pushed in its own simulation.
//   node Tests/rooms-pipeline.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Drive} from '../Tools/browser-drive.js';
import {PeerRoom,FLAG} from '../Tools/peer-room.js';
import {attachCarContact} from '../Tools/car-contact-room.js';
import {remoteCars} from '../Tools/remote-cars.js';
const course=JSON.parse(readFileSync(new URL('../Content/Course.json',import.meta.url),'utf8'));
// A manual clock for performance.now() and Date.now().
let T=0;const realPerf=globalThis.performance,realNow=Date.now,base=realNow();
Object.defineProperty(globalThis,'performance',{value:{now:()=>T},configurable:true});Date.now=()=>base+T;
try{
  const hooks={change(){},start(){},lobby(){},error(){}};
  const [A,B,C]=['A','B','C'].map(n=>new PeerRoom(n,{...hooks}));
  const round=crypto.randomUUID(),players=[A,B,C].map((r,i)=>({id:r.id,name:'D'+i,paint:i,ready:true}));
  for(const r of [A,B,C]){r.host=A.id;r.players=players;r.contact=true;r.setRound(round);}
  // Pose links through the host with 60 ms each way; hit reports on the reliable path.
  const inbox=[];const later=(ms,f)=>inbox.push({at:T+ms,f});
  for(const g of [B,C]){
    g.upstream={post(m,fast){later(60,()=>fast?A.motion(m,A.players.find(p=>p.id===g.id)):A.hear({id:g.id,post(){} },m));}};
    A.peers.add({id:g.id,post(m,fast){later(60,()=>fast?g.motion(m):g.heardHost(null,m));}});
  }
  const lane=s=>{const k=course.points[Math.round(s/2)];return Math.max(3.5,k[3]*3.25+k[4])-(k[5]||0)-1.75;};
  function car(room,s,speed){
    const d=new Drive(course.points);d.s=s;d.offset=lane(s);d.speed=d.wheelSpeed=speed;d.autoHold=false;
    const tracks=remoteCars();let clock=0;
    const st={d,room,tracks,hits:0,reports:0,set:c=>{clock=c;}};
    room.hooks.pose=(id,pose,now)=>tracks.update(id,pose,now);
    st.contact=attachCarContact(d,{
      others(step){clock+=step*1000;const out=[];for(const p of room.players){if(p.id===room.id)continue;const v=tracks.at(p.id,clock);if(!v)continue;
        out.push({id:p.id,x:v.x,y:v.y,yaw:v.yaw,vx:v.vx,vy:v.vy,w:v.w,solid:v.solid&&!(v.flags&(FLAG.ghost|FLAG.paused)),share:.5});}return out;},
      hit:h=>{if(h.speed>.5)st.hits++;},
      send:(id,dvx,dvy)=>{st.reports++;room.sendHit(id,dvx,dvy);}
    });
    room.hooks.hit=(from,dvx,dvy)=>st.contact.struck(from,dvx,dvy,tracks.at(from,room.now()));
    return st;
  }
  const s0=course.start+300;
  const a=car(A,course.start-4,0),b=car(B,s0-20,10),c=car(C,s0,0);
  let passed=false,cMoved=0;
  for(let f=0;f<60*6;f++){
    T+=1000/60;
    for(const m of inbox.filter(m=>m.at<=T))m.f();
    inbox.splice(0,inbox.length,...inbox.filter(m=>m.at>T));
    for(const x of [a,b,c])x.d.tick(1/60,x===b?{throttle:1}:{});
    for(const x of [a,b,c]){x.set(x.room.now());x.room.flags=x.contact.ghosting?FLAG.ghost:0;x.room.frame(T,x.d.pose());}
    if(b.d.s>c.d.s)passed=true;
    cMoved=c.d.s-s0;
  }
  console.log(JSON.stringify({bHits:b.hits,cHits:c.hits,reports:b.reports+c.reports,cMoved:+cMoved.toFixed(2),gap:+(c.d.s-b.d.s).toFixed(2)}));
  assert.ok(!passed,'B never passes through C');
  assert.ok(b.hits>0&&c.hits>0,'both browsers register the hit');
  assert.ok(cMoved>1,'C is pushed in its own simulation');
  assert.ok(b.reports>0,'fresh hits are reported to the other browser');
  console.log('PASS room pipeline: relayed poses, tracking, contact on both sides, hit reports');
}finally{Object.defineProperty(globalThis,'performance',{value:realPerf,configurable:true});Date.now=realNow;}
