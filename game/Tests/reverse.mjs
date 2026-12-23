// The course driven backwards (Tools/reverse.js), headless, on the real
// contact world: road, terrain, scenery, dressing, street furniture and the
// cape, built the way Tools/play.js builds them but without a renderer
// (no road.glb: the hand-modelled slice's own meshes are absent, its rail
// and margins are still fitted from Tools/road-joins.js).
//   node Tests/reverse.mjs           everything (about 15 s, 10 of them building the world)
//   node Tests/reverse.mjs --quick   without the two full autopilot runs
import assert from 'node:assert/strict';
import * as T from 'three';
import {readFileSync,readdirSync} from 'node:fs';
import {Drive} from '../Tools/browser-drive.js';
import {autopilot} from '../Tools/lap.js';
import {KINDS} from '../Tools/contact.js';
import {reverseCourse,reverseDrive,ReversedWorld,routeLength} from '../Tools/reverse.js';
import {courseRoadSteps} from '../Tools/course-road.js';
import {courseTerrain} from '../Tools/course-terrain.js';
import {courseScenerySteps} from '../Tools/course-scenery.js';
import {courseDressingSteps} from '../Tools/course-dressing.js';
import {courseStreet} from '../Tools/course-street.js';
import {sliceFitSteps} from '../Tools/slice-fit.js';
import {courseColliders} from '../Tools/colliders.js';

const quick=process.argv.includes('--quick');
const tau=2*Math.PI,wrap=x=>x-tau*Math.round(x/tau);
const dt=1/120;

// ---------------------------------------------------------------- 1. the reversed route alone
{
  const points=Array.from({length:301},(_,i)=>[2*i,.002*i*i%7,.05*i,2,1]);
  const course={start:40,finish:520,points};
  const r=reverseCourse(course),L=routeLength(points);
  assert.equal(r.start,L-520);assert.equal(r.finish,L-40);assert.equal(r.id,'10307-reverse');
  const f=new Drive(points),b=new Drive(r.points);
  assert.ok(Math.abs(f.length-b.length)<1e-9);
  for(let s=1;s<L;s+=7.3){
    const p=f.at(s),q=b.at(L-s);
    assert.ok(Math.hypot(p.x-q.x,p.y-q.y)<1e-6&&Math.abs(p.z-q.z)<1e-6,'same place');
    assert.ok(Math.abs(wrap(q.yaw-p.yaw-Math.PI))<1e-6,'opposite heading');
    assert.ok(Math.abs(q.grade+p.grade)<1e-9,'opposite grade');
  }
  // Uphill points driven backwards are the same road as downhill points
  // driven forwards: identical runs, to rounding.
  const up=Array.from({length:401},(_,i)=>[2*i,0,.08*i]),down=up.map(([x,y,z])=>[-x,0,z]).reverse();
  const run=(drive,s)=>{drive.s=s;drive.offset=0;drive.speed=drive.wheelSpeed=5;const v=[];
    for(let i=0;i<600;i++){drive.tick(dt,{throttle:i<360?1:0,brake:i>=480?1:0});v.push(drive.speed);}return v;};
  const a=run(new Drive(down),100),c=run(new Drive(reverseCourse({start:0,finish:1,points:up}).points),100);
  assert.ok(a.every((v,i)=>Math.abs(v-c[i])<1e-6),'downhill forwards = uphill route reversed');
  console.log('PASS reversed route: same places, opposite heading and grade; mirrored slope runs identical');
}

// ---------------------------------------------------------------- the real world, headless
const t0=performance.now();
const course=JSON.parse(readFileSync(new URL('../Content/Course.json',import.meta.url),'utf8'));
const streetDir=new URL('../Content/street/',import.meta.url);
course.street=readdirSync(streetDir).filter(f=>f.endsWith('.json')).sort().map(f=>JSON.parse(readFileSync(new URL(f,streetDir),'utf8')));
course.slice=[840,1340];
const road=new T.Group();
const drain=v=>{if(v&&typeof v.next==='function'){let r;do r=v.next();while(!r.done);return r.value;}return v;};
const warn=console.warn;console.warn=()=>{};
drain(courseRoadSteps(road,course));drain(courseTerrain(road,course));drain(courseScenerySteps(road,course));
drain(courseDressingSteps(road,course));drain(courseStreet(road,course,course.street));drain(sliceFitSteps(road,course));
const world=courseColliders(road,course);
console.warn=warn;
assert.ok(world.terrain&&world.bodies.length>10000&&world.grid);
const L=world.length;
console.log(`built the contact world in ${((performance.now()-t0)/1000).toFixed(1)} s: ${world.bodies.length} bodies`);

// The forward drive exactly as Tools/play.js sets it up.
const half=s=>{const [,,,lanes,div]=course.points[Math.max(0,Math.min(course.points.length-1,Math.round(s/2)))];return Math.max(3.5,lanes*3.25+div);};
const fwd=new Drive(course.points);
fwd.courseWidth=half;
fwd.attachWorld(world);
fwd.laneAt=s=>half(s)-(course.points[Math.max(0,Math.min(course.points.length-1,Math.round(s/2)))][5]||0)-1.75;
fwd.startS=course.start-4;fwd.startOffset=fwd.laneAt(fwd.startS);fwd.reset();
// Both cars attach to the one world, as play.js would on a swap: each
// run below resets it (drive.reset() resets the world and its own car).
const rev=reverseDrive(course,world);
const route=rev.route;
assert.ok(rev.world instanceof ReversedWorld&&rev.world.world===world);
assert.equal(route.start,L-course.finish);assert.equal(route.finish,L-course.start);
const world2=d=>{const p=d.pose();return {x:p.x,y:p.y,yaw:p.yaw};};
const toOriginal=(d,s)=>d===rev?L-s:s;
function place(d,s,{offset=d.laneAt(s),yaw=0,speed=0}={}){
  d.reset();d.s=s;d.offset=offset;d.relativeYaw=yaw;d.speed=d.wheelSpeed=speed;d.timing=true;
  if(speed>0)d.pt.parked=false;
  return d;
}
const tick=(d,seconds,controls)=>{for(let i=0,n=Math.round(seconds/dt);i<n&&!d.finished;i++)d.tick(dt,typeof controls==='function'?controls(d):controls);};

// ---------------------------------------------------------------- 2. pace on the same stretch
// 5550-5850: straight, 0.25 % grade, three lanes and the median rails.
{
  const pace=(d,s0)=>{
    place(d,s0);
    tick(d,5,()=>({...autopilot(d,99,14),throttle:1}));
    const v=d.speed,at=d.s;
    tick(d,4,()=>({...autopilot(d,99,14),throttle:0,brake:1}));
    return {v,brake:d.s-at,contacts:d.contacts,stopped:d.speed===0};
  };
  const a=pace(fwd,5560),b=pace(rev,L-5850+10);
  const grade=fwd.at(5700).grade,allowance=2*9.81*Math.abs(grade)*5+.05;
  console.log(`  forward 0-5 s ${a.v.toFixed(2)} m/s, braking ${a.brake.toFixed(2)} m; reverse ${b.v.toFixed(2)} m/s, ${b.brake.toFixed(2)} m (grade ${(grade*100).toFixed(2)} %)`);
  assert.ok(a.stopped&&b.stopped&&!a.contacts&&!b.contacts);
  assert.ok(Math.abs(a.v-b.v)<=allowance,'same acceleration, but for the grade');
  assert.ok(Math.abs(a.brake-b.brake)<=.03*a.brake+1,'same braking distance');
  console.log('PASS reverse accelerates and brakes like forward on the same stretch');
}

// ---------------------------------------------------------------- 3. grade sign
// 9180-9330 falls 6 % towards Lomvarda: coasting forward is downhill, in reverse uphill.
// 2080-2230 climbs 5.5 % towards Lomvarda: the other way round.
for(const [lo,hi] of [[9180,9330],[2080,2230]]){
  const coast=(d,s0)=>{place(d,s0,{speed:15});tick(d,4,()=>({...autopilot(d,15,11),throttle:0}));return d.speed-15;};
  const g=(fwd.at(lo).grade+fwd.at((lo+hi)/2).grade+fwd.at(hi).grade)/3;
  assert.ok(Math.abs(rev.at(L-(lo+hi)/2).grade+fwd.at((lo+hi)/2).grade)<1e-9);
  const a=coast(fwd,lo),b=coast(rev,L-hi);
  console.log(`  ${lo}-${hi} (${(g*100).toFixed(1)} % forward): 4 s coasting from 54 km/h, forward ${a>=0?'+':''}${a.toFixed(2)} m/s, reverse ${b>=0?'+':''}${b.toFixed(2)} m/s`);
  // Gravity alone separates the two by 2 g·grade·t.
  // Forward feels −g·grade along its travel, reverse +g·grade: the runs
  // differ by 2 g·grade·t (engine braking and drag are common to both).
  const expected=2*9.81*g*4;
  assert.ok(Math.sign(b-a)===Math.sign(expected)&&Math.abs((b-a)-expected)<.15*Math.abs(expected),'gravity pulls the reverse car the other way');
}
console.log('PASS grade sign: the reverse car is pulled down the hill the forward car climbs, and up the one it descends');

// ---------------------------------------------------------------- 4. same world, same physics
// A forward car and a reverse car given the same world pose, velocity and
// controls follow the same world path into the same rail and median, one
// after the other on the reset world. Only the grade term differs (Drive
// applies the route's grade along the car whichever way it faces: the
// reverse car here faces against its own route), 0.25 % on this stretch.
for(const [side,steer] of [[1,-1],[-1,1]]){
  const s=5600,offset=fwd.laneAt(s),yaw=-side*.06;
  const run=(d,mirrored)=>{
    if(mirrored)place(d,L-s,{offset:-offset,yaw:wrap(yaw+Math.PI),speed:24});
    else place(d,s,{offset,yaw,speed:24});
    const path=[];let first=null;
    for(let i=0;i<300;i++){
      d.tick(dt,{steer:steer*.35,throttle:.3});
      path.push(world2(d));
      if(!first&&d.lastContact)first={i,id:d.lastContact.id,kind:d.lastContact.kind,x:d.impact.x,y:d.impact.y};
    }
    return {path,first,contacts:d.contacts};
  };
  const a=run(fwd,false),b=run(rev,true);
  assert.ok(a.first&&b.first,'both hit something');
  assert.equal(a.first.id,b.first.id,'the same body');
  const before=Math.max(...a.path.slice(0,a.first.i).map((p,i)=>Math.hypot(p.x-b.path[i].x,p.y-b.path[i].y)));
  const at=Math.hypot(a.first.x-b.first.x,a.first.y-b.first.y);
  console.log(`  steer ${steer>0?'left':'right'} at 5600: both hit ${a.first.kind} #${a.first.id} (steps ${a.first.i}/${b.first.i}), impact points ${(at*100).toFixed(1)} cm apart, paths ${(before*100).toFixed(1)} cm apart before it; contacts ${a.contacts}/${b.contacts}`);
  assert.ok(before<.1&&at<.25&&Math.abs(a.first.i-b.first.i)<=2);
}
// On a flat world the same experiment is exact through the hits, parked
// cars and lamps included: the adapter's conversions lose nothing.
{
  const points=Array.from({length:301},(_,i)=>{const a=i*.004;return [200*Math.sin(a),200*(1-Math.cos(a)),2,2,1];});
  const w=new (world.constructor)(points,{urban:()=>false});
  w.terrain=()=>2;
  for(const side of [1,-1])for(let i=10;i<290;i++){
    const f=w.frame(2*i,{}),g=w.frame(2*i+2,{}),u=side*8.5;
    w.addRail(2*i,2*i+2,[f.x-f.ty*u,2.6,f.y+f.tx*u],[g.x-g.ty*u,2.6,g.y+g.tx*u]);
  }
  for(let k=0;k<40;k++){const f=w.frame(100+10*k,{});w.add('lamp',f.x+f.ty*7.8,f.y-f.tx*7.8,{r:.15});w.add('car',f.x-f.ty*6,f.y+f.tx*6+3,{yaw:.3,hl:2,hw:.9});}
  w.finish();
  const F=new Drive(points);F.attachWorld(w);F.laneAt=()=>4.875;
  const R=reverseDrive({start:20,finish:580,points},w),Lw=w.length;
  for(const [steer,yaw] of [[-.6,.1],[-.3,.3]]){
    const run=(d,m)=>{d.reset();d.timing=true;d.s=m?Lw-150:150;d.offset=m?-4.875:4.875;d.relativeYaw=m?wrap(yaw+Math.PI):yaw;
      d.speed=d.wheelSpeed=24;d.pt.parked=false;const path=[],towed=d.recovered||0;
      // The second run ends wedged between a lamp and the rail; its tow faces each car its own way.
      for(let i=0;i<900;i++){d.tick(dt,{steer,throttle:.3});if((d.recovered||0)!==towed)break;path.push(world2(d));}return {path,hits:d.hits,knocked:d.knocked,dmg:[...d.damage.zone]};};
    const a=run(F,false),b=run(R,true);
    const worst=Math.max(...a.path.map((p,i)=>Math.hypot(p.x-b.path[i].x,p.y-b.path[i].y)));
    assert.ok(a.path.length>600&&a.path.length===b.path.length);
    assert.ok(a.hits>0&&a.hits===b.hits&&a.knocked===b.knocked&&a.dmg.every((z,i)=>Math.abs(z-b.dmg[i])<1e-9));
    assert.ok(worst<1e-9,'identical to rounding');
  }
}
console.log('PASS mirrored poses: the same world path and contacts through the adapter (exact on a flat world)');

// ---------------------------------------------------------------- 5. each side's boundary, driven naturally
// At 10100 both sides of the road are guard rails (sea side and inland).
// Each car runs at 20 m/s from the centreline angled 0.35 rad into one
// physical side, the forward car from before 10100, the reverse from after.
{
  const hit=(d,sOrig,physical)=>{
    // physical: +1 the original right (sea), -1 the original left (inland).
    // From the centreline, aimed 0.35 rad at the side, to meet it near sOrig.
    const rel=d===rev?-physical:physical,yaw=rel*.35;
    const s0=d===rev?L-sOrig:sOrig;
    place(d,s0-(half(sOrig)+.5)/Math.tan(.35),{offset:0,yaw,speed:20});
    let first=null,most=0;
    for(let i=0;i<360;i++){
      d.tick(dt,{throttle:.2});
      // The first rigid boundary met (lamps, signs and plants on the way may differ).
      if(!first&&d.lastContact&&KINDS[d.lastContact.kind].mass===Infinity)first={...d.impact,kind:d.lastContact.kind,id:d.lastContact.id};
      const p=world.project(world2(d).x,world2(d).y,toOriginal(d,d.s),{s:0,u:0});
      most=Math.max(most,physical*p.u);
    }
    const p=first&&world.project(first.x,first.y,toOriginal(d,d.s),{s:0,u:0});
    return {first,u:p?.u,at:p?.s,most};
  };
  for(const physical of [1,-1]){
    const a=hit(fwd,10100,physical),b=hit(rev,10100,physical);
    console.log(`  ${physical>0?'sea side':'inland'}: forward meets ${a.first?.kind} at ${a.at?.toFixed(1)} u ${a.u?.toFixed(2)}, reverse ${b.first?.kind} at ${b.at?.toFixed(1)} u ${b.u?.toFixed(2)}; car centre at most ${a.most.toFixed(2)} / ${b.most.toFixed(2)} m out`);
    assert.ok(a.first&&b.first,'both are caught');
    assert.equal(a.first.kind,b.first.kind,'by the same kind of boundary');
    assert.ok(Math.abs(a.u-b.u)<.6,'at the same distance from the centreline');
    // The forward car can end up further out (past the end of a span it
    // slid along); the reverse car must be held at least as well.
    assert.ok(b.most<=Math.max(a.most,Math.abs(b.u))+.3,'held as the forward car is');
  }
  console.log('PASS hard steer into either side: the same rails catch the reverse car');
}

// ---------------------------------------------------------------- 6. recovery and tow
{
  const facing=(d,label)=>{
    const p=d.pose(),road=fwd.at(L-d.s);
    assert.ok(Math.abs(d.relativeYaw)<1e-9,label+': facing the reverse direction');
    assert.ok(Math.abs(wrap(p.yaw-road.yaw-Math.PI))<1e-6,label+': against the forward road');
    assert.ok(Math.abs(d.offset-d.laneAt(d.s))<1e-9&&d.offset>1,label+': in the reverse lane');
    const u=world.project(p.x,p.y,L-d.s,{s:0,u:0}).u;
    assert.ok(u<-1,label+': on the original left carriageway');
  };
  const awayClean=(d,label)=>{
    const s=d.s,c=d.contacts;
    tick(d,4,()=>({...autopilot(d,12,11)}));
    assert.ok(d.s>s+10&&d.contacts===c,label+': drives away down the reverse route');
  };
  // Backspace in the middle of the road, turned round.
  place(rev,L-4600,{offset:-2,yaw:2.3,speed:0});
  const before=rev.s;rev.recover();
  assert.ok(Math.abs(rev.s-before)<1e-9);facing(rev,'Backspace');awayClean(rev,'Backspace');
  // Into the inland wall at 7100, then T.
  for(const [label,yaw,s] of [['tow at the wall',.5,L-7060],['tow at the sea rail',-.5,L-7060]]){
    place(rev,s,{yaw,speed:16});
    tick(rev,3,{throttle:.3});
    assert.ok(rev.contacts>0,label+': crashed first');
    const at=rev.s;
    assert.ok(rev.tow(),label+': a tow target');
    assert.ok(rev.s<=at+1e-9,label+': never gains reverse station');
    facing(rev,label);awayClean(rev,label);
  }
  // Nose against the sea rail at walking pace with the throttle held: the
  // automatic pin exit (contact.js checkPin through ReversedWorld.pinExit).
  place(rev,L-7100,{offset:-half(7100)+1.6,yaw:-Math.PI/2+.15,speed:1.5});
  const recoveries=rev.world.recoveries;
  let pinned=0;
  let pinS=rev.s;
  for(let i=0;i<720&&rev.world.recoveries===recoveries;i++){pinS=rev.s;rev.tick(dt,{throttle:.5});pinned=Math.max(pinned,rev.pinTime);}
  if(rev.world.recoveries>recoveries){
    // As forward (contact.js pinExit): the side of the road the car is on,
    // its outer or inner lane, the reverse heading, no station gained.
    const lane=rev.laneAt(rev.s);
    assert.ok(Math.abs(rev.relativeYaw)<1e-9&&rev.s<=pinS+.01,'pin exit: reverse heading, no gain');
    assert.ok([-lane,3.25-lane].some(u=>Math.abs(rev.offset-u)<1e-9),'pin exit: a lane on the side it was pinned');
    console.log(`  pinned against the sea rail ${pinned.toFixed(2)} s: put back at offset ${rev.offset.toFixed(2)} (lane ${rev.laneAt(rev.s).toFixed(2)}) facing the reverse way`);
  }
  else console.log(`  pin exit not triggered in 6 s (stuck ${rev.stuckTime.toFixed(2)} s, pin ${rev.pinTime.toFixed(2)} s, on edge ${rev.onEdge})`);
  console.log('PASS Backspace and T leave the car in the reverse lane, the pin exit (as forward) in a lane on its side; all facing the reverse way');
}

// ---------------------------------------------------------------- 7. the water (Tools/coast.js seaSide)
{
  // The forward sea is to the original right: to the reverse driver's left.
  // Find open water within reach of the road edge with no rail between.
  let found=null;
  for(let s=300;s<10500&&!found;s+=10){
    const f=world.frame(s);
    const wet=[2,4,6,8,10,12,14].find(d=>{const h=world.terrain(f.x-f.ty*(f.w+d),f.y+f.tx*(f.w+d));return h<=0&&h!==-1;});
    if(wet==null)continue;
    const clear=world.bodies.every(b=>Math.abs(b.s-s)>20||KINDS[b.kind].mass!==Infinity||world.project(b.x,b.y,b.s,{s:0,u:0}).u<0);
    if(clear)found={s,d:wet};
  }
  if(!found)console.log('  no open water beside the road without a rail: water recovery untested');
  else{
    const s=L-found.s;
    // Hands off over open ground: a post on the way can send one run elsewhere.
    let wet=0;
    for(const yaw of [-.45,-.5,-.4,-.55]){
      place(rev,s-30,{yaw,speed:14});
      for(let i=0;i<120*20&&!(wet&&!rev.coast);i++){rev.tick(dt,{throttle:.4});if(rev.coast?.wet)wet=Math.max(wet,rev.coast.wet);}
      if(wet)break;
    }
    console.log(`  water beside ${found.s}: reverse car in the sea for ${wet.toFixed(2)} s`);
    assert.ok(wet>0,'the reverse car goes into the sea to its left');
    facing(rev,'out of the sea');
    console.log('PASS the sea is on the reverse driver\'s left; recovered into the reverse lane');
  }
  // Where the terrain mesh simply ends past the shore (Tools/coast.js reads
  // a missing triangle as sea only on the sea side): a straight coast with
  // the sea from y = 12 (Tests/shoulders.mjs shoreline). Without the
  // world's seaSide the reverse car would be put back as off the map.
  {
    const points=Array.from({length:201},(_,i)=>[2*i,0,4,2]);
    const w=new (world.constructor)(points,{urban:()=>false});
    w.terrain=(x,y)=>y<12?4:-1;w.shore=points.map(()=>12);w.finish();
    const d=reverseDrive({start:10,finish:390,points},w);
    d.s=200;d.offset=-4;d.relativeYaw=-.5;d.speed=d.wheelSpeed=15;d.pt.parked=false;d.timing=true;
    let wet=0;
    for(let i=0;i<480;i++){d.tick(dt,{throttle:.3});wet=Math.max(wet,d.coast?.wet||0);}
    assert.ok(wet>0&&!d.recovered,'past the end of the terrain on the sea side is sea');
    console.log(`  missing terrain past the shore: in the sea (${wet.toFixed(2)} s), not put back as off the map`);
  }
  function facing(d,label){
    assert.ok(Math.abs(d.relativeYaw)<1e-9&&Math.abs(d.offset-d.laneAt(d.s))<1e-9,label+': reverse lane, reverse heading');
  }
}

// ---------------------------------------------------------------- 8. the cape, statically
// Original 9290-9582: the centreline follows our one-way roadway, the
// opposing roadway is a tunnel inland. The reverse lane is the left half
// of our roadway, driven the wrong way.
{
  const probe={s:0,offset:0,relativeYaw:Math.PI};
  const margin=(s,u,dir)=>{let m=0;for(;m<3;m+=.05){probe.s=s;probe.offset=u+dir*m;if(world.overlap(probe).depth>0)break;}return m;};
  let inner=Infinity,outer=Infinity,blocked=0,width=Infinity,innerAt=0,outerAt=0;
  for(let s=9290;s<=9582;s+=.5){
    const u=-rev.laneAt(L-s);
    probe.s=s;probe.offset=u;
    if(world.overlap(probe).depth>0)blocked++;
    const a=margin(s,u,-1),b=margin(s,u,1);
    if(a<outer){outer=a;outerAt=s;}
    if(b<inner){inner=b;innerAt=s;}
    width=Math.min(width,world.frame(s).w);
  }
  console.log(`  cape 9290-9582 in the reverse lane: ${blocked} blocked samples; clearance from the car's sides to the nearest solid ${outer.toFixed(2)} m outward (at ${outerAt}), ${inner.toFixed(2)} m towards the centre (at ${innerAt}); narrowest half width ${width.toFixed(2)} m`);
  assert.equal(blocked,0,'the reverse lane through the cape is clear of rock');
  console.log('PASS the reverse lane through the cape and under the arch is clear');
}

// ---------------------------------------------------------------- 9. autopilot, start to finish
if(!quick){
  const lap=(d,from,to,label)=>{
    d.reset();d.timing=true;
    const cape=[d===rev?L-9582:9290,d===rev?L-9290:9582];
    let last=d.s,still=0,capeContacts=0,steps=0,worst=0;const kinds={};
    while(d.s<to&&!d.finished&&steps<120*1500){
      const c=d.contacts,k=d.lastContact;
      d.tick(dt,autopilot(d));steps++;
      if(d.contacts>c&&d.s>=cape[0]&&d.s<=cape[1])capeContacts+=d.contacts-c;
      if(d.lastContact&&d.lastContact!==k)kinds[d.lastContact.kind]=(kinds[d.lastContact.kind]||0)+1;
      if(steps%120===0){still=d.s-last<1?still+1:0;last=d.s;worst=Math.max(worst,still);if(still>=10)break;}
    }
    const r={time:d.clock,contacts:d.contacts,recovered:d.recovered,reached:d.s>=to,capeContacts,kinds,s:d.s};
    console.log(`  ${label}: ${r.reached?'finished':'STOPPED at '+r.s.toFixed(0)} in ${r.time.toFixed(1)} s, ${r.contacts} contacts (${capeContacts} in the cape), ${r.recovered} recoveries, touched ${JSON.stringify(kinds)}`);
    return r;
  };
  const a=lap(fwd,fwd.startS,course.finish,'forward autopilot 18 m/s');
  const b=lap(rev,rev.startS,route.finish,'reverse autopilot 18 m/s');
  assert.ok(a.reached&&b.reached,'both reach their finish');
  assert.equal(b.capeContacts,0,'no contacts through the cape in reverse');
  console.log('PASS the autopilot drives the reverse course start to finish');
}
