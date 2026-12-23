// The car off its wheels (Tools/flight.js): how it leaves the ground, how it lands, and the sea.
//   node Tests/flight.mjs
import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld} from '../Tools/contact.js';
import {Tape} from '../Tools/replay-tape.js';
import {ReplayPlayer} from '../Tools/replay-player.js';
import {lie} from '../Tools/peer-room.js';
const deg=x=>x*180/Math.PI;
// A straight road at height `high`; from 12 m to the side the ground is what `below` says.
function make(high,below,{offset=4,angle=1.57,speed=15,lateral=0,sea=false}={}){
  const points=Array.from({length:301},(_,i)=>[2*i,0,high,2]),w=new ContactWorld(points,{urban:()=>false});
  w.terrain=(x,y)=>y<12?high:below(x,y);w.shore=points.map(()=>sea?12:1e3);w.finish();
  const d=new Drive(points);d.attachWorld(w);
  d.s=61;d.offset=offset;d.relativeYaw=angle;d.speed=d.wheelSpeed=speed;d.lateral=lateral;
  return d;
}
const flat=h=>()=>h;
// Run it, and note what happens. until: stop when it says so.
function run(d,{seconds=9,hz=120,controls={},each}={}){
  const o={air:0,first:-1,tilt:0,fall:0,hits:[],nose:0,lean:0,up:0,path:[]};let id=d.damage.serial;
  for(let i=0;i<seconds*hz;i++){
    d.tick(1/hz,controls);const p=d.pose(),t=(i+1)/hz;
    for(const v of [p.x,p.y,p.z,p.yaw,p.pitch,p.groundRoll,p.speed,p.lateral])assert.ok(Number.isFinite(v),'finite');
    if(p.air){
      if(o.first<0)o.first=t;
      o.air+=1/hz;o.tilt=Math.max(o.tilt,p.air.tilt);o.fall=Math.min(o.fall,p.air.climb);
      o.last=t;o.roof??=p.air.tilt>2.6&&p.air.touch===0&&p.air.scrape>0?t:undefined;
      if(o.fall<-3)o.up=Math.max(o.up,p.air.climb);
      if(!p.air.touch&&!p.air.scrape&&!o.fell){o.nose=deg(p.pitch);o.lean=deg(p.groundRoll);}else if(o.fall<-2)o.fell=true;
    }
    for(;id<d.damage.serial;id++){const e=d.damage.events[id%d.damage.events.length];o.hits.push({t,kind:e.kind,dv:e.dv,lx:e.lx});}
    if(p.submerged&&!o.entry)o.entry={t,...p.entry};
    if(d.recovered&&!o.recovered)o.recovered=t;
    if(each)each(d,p,t);
    if(o.recovered)break;
  }
  return o;
}

// Square off an edge the front axle drops first: the nose goes down, further the slower it goes.
{
  const slow=run(make(9,flat(1),{speed:9})),fast=run(make(9,flat(1),{speed:24}));
  assert.ok(slow.nose<fast.nose-8&&fast.nose<-8,`nose down ${(-slow.nose).toFixed(0)} degrees at 9 m/s, ${(-fast.nose).toFixed(0)} at 24`);
  assert.ok(Math.abs(fast.lean)<8,'and it stays level across');
  // Along the edge one side drops first, and it rolls that way (the ground falls away to the right).
  const side=run(make(6,flat(1),{speed:18,angle:.12}));
  assert.ok(side.tilt>1.5,`one side off: tipped ${deg(side.tilt).toFixed(0)} degrees`);
  console.log(`PASS take-off: nose ${slow.nose.toFixed(0)} / ${fast.nose.toFixed(0)} degrees at 9 / 24 m/s, one side off ${deg(side.tilt).toFixed(0)} degrees over`);
}
// It falls no faster than gravity, and a harder landing is a harder hit, without a toy's bounce.
{
  const out=[];
  for(const drop of [.5,1.5,3,8]){
    const o=run(make(drop+1,flat(1),{speed:20})),hit=Math.max(0,...o.hits.map(h=>h.dv));
    assert.ok(-o.fall<=Math.sqrt(2*9.81*(drop+.6))+.3,`${drop} m: falls at ${(-o.fall).toFixed(1)} m/s`);
    assert.ok(o.up<.3*-o.fall+.4,`${drop} m: thrown back up at ${o.up.toFixed(1)} m/s after ${(-o.fall).toFixed(1)}`);
    assert.ok(o.hits.filter(h=>h.dv>=3).length<=3,'a landing is a few hits, not one a step');
    out.push(hit);
  }
  assert.ok(out[0]===0&&out[3]>out[2]&&out[2]>out[1]&&out[3]>8,'hits '+out.map(x=>x.toFixed(1)));
  console.log('PASS landing: 0.5 / 1.5 / 3 / 8 m drops hit with '+out.map(x=>x.toFixed(1)).join(' / ')+' m/s');
}
// On its roof it slides to a stop and is put back about two seconds later, not at once and not never.
{
  let rest=0;
  const d=make(6,flat(1),{speed:18,angle:.12}),o=run(d,{seconds:14,each:(d,p,t)=>{if(p.air&&(Math.hypot(p.speed,p.lateral)>.7||Math.abs(p.air.climb)>.7))rest=t;}});
  assert.ok(o.roof&&o.recovered,'lands on its roof and is put back');
  assert.ok(o.recovered-rest>1.7&&o.recovered-rest<2.8,`put back ${(o.recovered-rest).toFixed(1)} s after it came to rest`);
  assert.ok(!d.coast&&Math.abs(d.pose().groundRoll)<.05&&d.flight.out,'back on its wheels');
  console.log(`PASS on its roof: put back ${(o.recovered-rest).toFixed(1)} s after it came to rest`);
}
// The sea: it meets the water as it flew, floats, goes down nose first, and is out after 4.5 s.
{
  for(const [high,speed] of [[4,14],[4,28],[12,20],[1.2,30]]){
    let nose=0,deep=0,float=0,rise=-9;
    const o=run(make(high,flat(-1),{speed,sea:true}),{seconds:12,each:(d,p)=>{if(!p.submerged)return;
      if(p.submerged<2)float=Math.max(float,-p.z);if(p.submerged>.2)rise=Math.max(rise,p.air.climb);
      nose=deg(p.pitch);deep=-p.z;}});
    const label=`${high} m, ${speed} m/s`;
    assert.ok(Math.abs(o.entry.down-Math.sqrt(2*9.81*high))<1.6&&o.entry.speed>.8*speed-1,label+': enters as it flew '+JSON.stringify(o.entry));
    assert.ok(float<1.9,label+`: afloat at first (${float.toFixed(1)} m)`);
    assert.ok(rise<3.5,label+`: rises no faster than ${rise.toFixed(1)} m/s`);
    assert.ok(nose<-15&&deep>1.6,label+`: goes down nose first (${nose.toFixed(0)} degrees, ${deep.toFixed(1)} m)`);
    assert.ok(Math.abs(o.recovered-o.entry.t-4.5)<.05,label+': out after 4.5 s');
  }
  console.log('PASS the sea: enters as it flew, floats, goes down nose first, out after 4.5 s');
}
// The same fall at any frame rate, and nothing left behind in memory.
{
  const end=hz=>{const d=make(7,(x,y)=>1+.3*Math.sin(x),{speed:21,angle:.5});for(let i=0;i<4*hz;i++)d.tick(1/hz,{throttle:.4,steer:.2});const p=d.pose();return [p.x,p.y,p.z,p.pitch,p.groundRoll,p.speed];};
  const a=end(120);
  for(const hz of [40,60]){const b=end(hz);a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-9,hz+' Hz: '+b));}
  console.log('PASS the same fall at 40, 60 and 120 Hz');
}
// A crest gives no speed: over a ramp and down again it ends no faster than the energy it had.
{
  const ramp=(x,y)=>4+(y<30?(y-12)*.2:0),d=make(4,ramp,{speed:26,angle:1.57});let most=0;
  run(d,{seconds:4,each:(d,p)=>{most=Math.max(most,p.speed*p.speed/2+(p.air?p.air.climb**2/2:0)+9.81*(p.z-4));}});
  assert.ok(most<26*26/2*1.03,`energy ${(most/(26*26/2)).toFixed(3)} of the start's`);
  console.log(`PASS a jump: at most ${(most/(26*26/2)).toFixed(3)} of the energy it came with`);
}
// Recorded, played back and sent to another player while it tumbles.
{
  const d=make(6,flat(1),{speed:18,angle:.12}),tape=new Tape();
  tape.begin(d,{});d.timing=true;
  const seen=[];let worst=0,sent=0;
  for(let i=0;i<60*8;i++){
    d.tick(1/60,{});const p=d.pose();tape.frame(d,p);seen.push([Tape.physical(d),p.x,p.y,p.z,p.groundRoll,p.pitch,p.yaw]);
    if(p.air){const q=lie(p);sent++;
      assert.ok(Math.abs(q.pitch)<=1.27&&Math.abs(q.roll)<=1.27&&Math.abs(q.yaw)<=Math.PI+1e-9&&q.z<p.air.z+.01,'fits a packet');}
  }
  const T=tape.snapshot(),player=new ReplayPlayer(T,d),out={};
  for(const [t,x,y,z,roll,pitch,yaw] of seen){
    if(t>player.duration)break;
    player.pose(out,t);
    // The roof's direction, whichever set of angles draws it.
    const up=(r,k,w)=>[Math.sin(-w)*Math.sin(r)*Math.cos(k)-Math.cos(-w)*Math.sin(k),Math.cos(r)*Math.cos(k),Math.cos(-w)*Math.sin(r)*Math.cos(k)+Math.sin(-w)*Math.sin(k)];
    const a=up(roll,pitch,yaw),b=up(out.groundRoll,out.pitch,out.yaw);
    worst=Math.max(worst,Math.acos(Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])));
    assert.ok(Math.hypot(out.x-x,out.y-y,out.z-z)<.35,'the replay is where the car was');
  }
  assert.ok(sent>60&&worst<.6,`the replay lies as the car did (${deg(worst).toFixed(0)} degrees at most)`);
  console.log(`PASS replay of a roll within ${deg(worst).toFixed(0)} degrees, every pose fits a packet`);
}
// A small hop stays calm and ends on the wheels, at any speed and angle.
{
  let most=0;
  for(const drop of [.15,.3,.5,.8])for(const speed of [8,14,22,30,38])for(const angle of [.1,.25,.5,.9,1.57]){
    const d=make(1+drop,flat(1),{speed,angle}),o=run(d,{seconds:3});
    most=Math.max(most,o.tilt);
    const p=d.pose();
    assert.ok(o.tilt<.45&&!o.recovered&&Math.abs(p.groundRoll)<.5,`${drop} m at ${speed} m/s, ${angle}: tipped ${deg(o.tilt).toFixed(0)} degrees`);
  }
  console.log(`PASS small hops up to 0.8 m: tipped ${deg(most).toFixed(0)} degrees at most, down on the wheels`);
}
// Back on the road by itself from its roof or side, timed or not, whatever the damage setting.
{
  const waits=[];
  for(const mode of ['full','cosmetic','off'])for(const timing of [true,false]){
    let rest=0;
    const d=make(6,flat(1),{speed:18,angle:.12});d.damageMode=mode;d.timing=timing;
    const o=run(d,{seconds:14,each:(d,p,t)=>{if(p.air&&(Math.hypot(p.speed,p.lateral)>.7||Math.abs(p.air.climb)>.7))rest=t;}});
    assert.ok(o.tilt>1.5&&o.recovered,`${mode}, timed ${timing}: tipped over and put back`);
    waits.push(o.recovered-rest);
    assert.ok(d.coast===null&&Math.abs(d.offset)<8,'on the road, on its wheels');
  }
  assert.ok(Math.min(...waits)>1.5&&Math.max(...waits)<3.2,'waits '+waits);
  console.log(`PASS put back by itself in every mode, ${Math.min(...waits).toFixed(1)} to ${Math.max(...waits).toFixed(1)} s after it came to rest`);
}
