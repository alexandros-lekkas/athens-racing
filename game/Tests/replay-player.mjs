// Replay playback without a browser: Tools/replay-player.js samples a tape
// smoothly (station through the recorded speeds, no blending across a
// recover), and Tools/replay-world.js replays damage, knocked objects and rail
// dents at their times, rewinds through a reset, and hands the live state back.
//   node Tests/replay-player.mjs
import assert from 'node:assert/strict';
import {Tape,CH,CUT} from '../Tools/replay-tape.js';
import {ReplayPlayer} from '../Tools/replay-player.js';
import {replayWorld} from '../Tools/replay-world.js';

const road={at:s=>({x:s,y:0,z:0,yaw:0,grade:0}),axleChord:()=>({z:0,pitch:0})};
const ring=(n,f)=>Array.from({length:n},f);
function drive(){
  return {...road,s:0,offset:3,clock:0,speed:0,wallPenalty:0,recoverPenalty:0,penaltyDue:0,impact:{id:0},
    damage:{serial:0,reset:0,events:ring(32,()=>({id:0})),zone:new Float32Array(6),lamp:new Uint8Array(4),mirror:new Uint8Array(2),
      crack:new Uint8Array(2),wobble:new Float32Array(4),loose:0,bonnet:0,steam:0,rub:0,drivetrain:0},
    world:{eventSerial:7,eventCount:0,events:ring(64,()=>({id:0})),markSerial:3,marks:ring(64,()=>({id:0})),bodies:[{id:'post'}],resetSerial:0}};
}
const pose=d=>({s:d.s,yaw:0,pitch:0,z:0,speed:d.speed,steer:.1,surface:new Uint8Array(4)});
// Accelerate at 4 m/s² for 10 s at an uneven 50 fps, a recover back 30 m at 6 s,
// a lamp-breaking hit at 3 s, a knocked post at 4 s, a rail dent at 5 s.
const d=drive(),tape=new Tape();
tape.begin(d,{});
let t=0;const truth=[];
while(t<10){
  const dt=t<5?.019:.021;t+=dt;
  d.clock=t;d.speed=4*t;d.s+=d.speed*dt;
  if(t>=6&&t-dt<6){d.s-=30;d.speed=1.4;}
  if(t>=3&&t-dt<3){const D=d.damage;D.serial++;Object.assign(D.events[0],{id:1,zone:0,lx:2,ly:0,nx:1,ny:0,dv:9,slide:0,kind:'hit'});D.lamp[0]=2;}
  if(t>=4&&t-dt<4){const W=d.world;W.eventSerial++;Object.assign(W.events[7],{id:8,body:W.bodies[0],vx:5,vy:0,vz:1,spin:1,strength:.6,x:1,y:2});}
  if(t>=5&&t-dt<5){const W=d.world;W.markSerial++;Object.assign(W.marks[3],{id:4,type:7,x:1,y:2,z:0,dx:1,dy:0,a:.3,b:.2});}
  tape.frame(d,pose(d),t%1<.5?1:0,.8);
  truth.push([t,d.s]);
}
const run=tape.end(d,pose(d),{ms:10000});
const player=new ReplayPlayer(run,road);
const p={};

// Smooth: between the 20 Hz samples (slow motion) the station follows the
// car as driven at ~50 fps to within 2 cm, until the recover.
const truly=x=>{const i=truth.findIndex(([t])=>t>=x),[t1,s1]=truth[i],[t0,s0]=truth[i-1];return s0+(s1-s0)*(x-t0)/(t1-t0);};
let worst=0;
for(let x=.5;x<5.9;x+=.013){
  player.pose(p,x);
  worst=Math.max(worst,Math.abs(p.s-truly(x)));
}
assert.ok(worst<.02,'station within 2 cm of the drive: '+worst);
console.log('worst station error between samples',(worst*100).toFixed(2),'cm');
// The recover is a cut: no sample between shows a car halfway.
const flags=run.ch[CH.flags],cut=[...flags].findIndex(f=>f&CUT);
assert.ok(cut>0&&Math.abs(cut/20-6)<.1,'the recover is marked at 6 s: '+cut/20);
for(let k=0;k<=10;k++){
  player.pose(p,(cut-1+k/10)/20);
  const before=run.ch[CH.s][cut-1]/100,after=run.ch[CH.s][cut]/100;
  assert.ok(Math.abs(p.s-before)<.01||Math.abs(p.s-after)<.01,'no blend across the recover: '+p.s);
}
// Wheels spin with distance and stop spinning through the jump.
player.pose(p,2);const roll2=player.rolled[40];
assert.ok(Math.abs(roll2-8)<.1,'rolled 8 m by 2 s: '+roll2);
assert.ok(Math.abs(player.wheel[0].steer-player.wheel[1].steer)>1e-3,'Ackermann: front wheels differ');
assert.equal(player.wheel[2].steer,0);
// Clock and station lookups.
assert.ok(Math.abs(player.clock(4)-4)<.03);
assert.ok(Math.abs(player.timeAtStation(50)-5)<.05,'5 s to reach 50 m: '+player.timeAtStation(50));

// ---- The world: damage, knocks, marks in time; rewind; hand back ----------------
const live=drive();
const liveRing=live.world.events,liveMarks=live.world.marks,liveDamage=live.damage.events;
live.damage.serial=5;live.damage.lamp[2]=1;
const W=live.world,D=live.damage;
const bodies=[{id:'post'}];W.bodies=bodies;
const world=replayWorld(live,new ReplayPlayer(run,road));
assert.deepEqual(world.counts,{damage:1,knocks:1,marks:1});
// What the modules see each frame (Tools/damage.js and Tools/debris.js read serials).
const seen=()=>({dserial:D.serial,dreset:D.reset,lamp:D.lamp[0],knocks:W.eventSerial,marks:W.markSerial,reset:W.resetSerial});
world.enter();
let s=seen();
assert.equal(s.dserial,0);assert.equal(s.lamp,0);assert.equal(s.knocks,0);assert.equal(s.marks,0);
assert.ok(s.reset>=1&&s.dreset>=1,'entering resets the modules');
world.frame(0);world.frame(0);world.frame(.1);
world.frame(3.5);s=seen();
assert.equal(s.dserial,1,'the hit has happened by 3.5 s');assert.equal(s.lamp,2,'its lamp is broken');assert.equal(s.knocks,0);
assert.equal(D.events[0].kind,'hit');
world.frame(5.5);s=seen();
assert.equal(s.knocks,1);assert.equal(s.marks,1);
assert.equal(W.events[0].body,bodies[0],'the knock names the live body');
// Rewind: reset now, events again a frame later, without the future ones.
const r0=s.reset;
world.seek(2);s=seen();
assert.equal(s.reset,r0+1,'a rewind resets debris');assert.equal(s.dserial,0);assert.equal(s.lamp,0);
world.frame(2);s=seen();assert.equal(s.dserial,0,'one frame for the modules to see the reset');
world.frame(2);world.frame(2);s=seen();
assert.equal(s.dserial,0);assert.equal(s.knocks,0,'nothing from the future');
world.frame(4.2);s=seen();assert.equal(s.dserial,1);assert.equal(s.knocks,1);assert.equal(s.marks,0);
// Leave: the rest of the run applied, then the live counters and lists back.
world.leave();s=seen();
assert.equal(s.dserial,1);assert.equal(s.marks,1);
world.frame(9);world.frame(9);
assert.equal(world.busy,false);
assert.equal(W.events,liveRing);assert.equal(W.marks,liveMarks);assert.equal(D.events,liveDamage);
assert.equal(W.eventSerial,7);assert.equal(W.markSerial,3);
assert.equal(D.lamp[2],1,'the live damage flags are back');
// A reset during a replay: abort hands the live lists back at once.
{
  const live2=drive(),W2=live2.world,D2=live2.damage,ring2=W2.events,marks2=W2.marks,dev2=D2.events;
  D2.lamp[1]=3;
  const w2=replayWorld(live2,new ReplayPlayer(run,road));
  w2.enter();w2.frame(0);w2.frame(0);w2.frame(5);
  w2.abort();
  assert.equal(w2.busy,false);
  assert.equal(W2.events,ring2);assert.equal(W2.marks,marks2);assert.equal(D2.events,dev2);
  assert.equal(W2.eventSerial,7);assert.equal(W2.markSerial,3);assert.equal(D2.lamp[1],3,'live flags back, untouched');
}
console.log('replay-player ok');
