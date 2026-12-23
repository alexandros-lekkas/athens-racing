// How the car moves in a crash: it crushes over a depth and a time, like the tests
// it was set on, and charges and hits stay what they were.
//  - 56 km/h, rigid wall, 86 cars: 28.7 g peak, about 120 ms with the spring back
//    (Glass 2002, in the crash pulse study PMC3503406).
//  - 56.3 km/h, 2024 Hyundai Santa Fe: 0.43 m left crushed, at rest 1.04 m from the wall
//    (NHTSA test M20244200, report v15302).
//  - 193 km/h, Ford Focus, concrete: stopped in 60 to 68 ms, up to 400 g (Fifth Gear 2011, press).
import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld,crashCharge} from '../Tools/contact.js';
const points=Array.from({length:140},(_,i)=>[i*5,0,4,4,10]);
function crash({kmh,kind='wall',half=12,deep=.5,r=0,at=0,yaw=0,run=false,side=false,throttle=0,seconds=2,mode='full'}){
  const w=new ContactWorld(points,{urban:()=>false,limit:30,verge:0}),a=yaw*Math.PI/180;
  for(let k=0;k<2;k++){w.kerbH[k].fill(0);w.surface[k].fill(0);w.limit[k].fill(60);}
  w.terrain=()=>4;w.shore=points.map(()=>1e3);
  if(run==='rail')for(let x=200;x<500;x+=3)w.addRail(x,x+3,[x,4.6,8],[x+3,4.6,8]);
  else if(run){for(let x=200;x<500;x+=3)w.add('wall',x+1.5,8,{hl:1.52,hw:.2,s:x+1.5,run:true});w.bodies.forEach((b,i,l)=>b.seam=(i?1:0)|(i<l.length-1?2:0));}
  else w.add(kind,300,at,{s:300,...(r?{r}:{hl:deep,hw:half})});
  w.finish();
  const d=new Drive(points);d.attachWorld(w);d.reset();d.damageMode=mode;
  d.offset=run?7.6-2.08*Math.sin(a)-.93*Math.cos(a):0;d.relativeYaw=side?Math.PI/2:a;d.s=run?300:side?297:kmh<0?306:293;
  if(side)d.lateral=-kmh/3.6;else d.speed=d.wheelSpeed=kmh/3.6;
  const along=()=>Math.cos(d.relativeYaw)*d.speed-Math.sin(d.relativeYaw)*d.lateral;
  const across=()=>Math.sin(d.relativeYaw)*d.speed+Math.cos(d.relativeYaw)*d.lateral;
  const out={peak:0,ms:0,stop:0,spin:0,jump:0,crush:0,d,back:0};
  let from=-1,s0=0;const way=Math.sign(along());
  for(let i=0;i<seconds*120;i++){
    const s=d.s,u=d.offset,x=along(),y=across();
    d.tick(1/120,{throttle});
    if(from<0&&d.damage.serial){from=i;s0=s;}
    if(from<0)continue;
    const vx=along(),vy=across();
    out.peak=Math.max(out.peak,Math.hypot(vx-x,vy-y)*120/9.81);
    out.jump=Math.max(out.jump,Math.hypot(d.s-s-(x+vx)/240,d.offset-u-(y+vy)/240));
    out.spin=Math.max(out.spin,Math.abs(d.yawRate));out.crush=Math.max(out.crush,...d.give);
    if(!out.ms){out.stop=way*(d.s-s0);if(way*vx<=0)out.ms=(i-from+1)*1000/120;}
    out.back=Math.max(out.back,-way*vx);out.along=vx;
  }
  assert.ok(Number.isFinite(d.s+d.offset+d.speed+d.lateral+d.yawRate),'finite');
  return out;
}
const near=(x,lo,hi,what)=>assert.ok(x>=lo&&x<=hi,`${what}: ${x.toFixed(2)}, not ${lo} to ${hi}`);
{
  const r=crash({kmh:56.3});
  near(r.peak,24,38,'56 km/h peak g');near(r.ms,60,125,'56 km/h ms to a stop');near(r.stop,.5,.8,'56 km/h m to a stop');
  const f=crash({kmh:193});
  near(f.peak,200,400,'193 km/h peak g');near(f.ms,42,75,'193 km/h ms to a stop');
  const slow=crash({kmh:50}),mid=crash({kmh:100}),fast=crash({kmh:180});
  assert.ok(slow.stop<mid.stop&&mid.stop<fast.stop&&slow.peak<mid.peak&&mid.peak<fast.peak,'a faster crash is a bigger one');
  for(const q of [slow,mid,fast])near(q.back,0,2.5,'a wall gives little back, m/s');
}
// The turn follows the side and the lever; square on there is none.
{
  assert.equal(crash({kmh:80}).spin,0);
  for(const at of [1.2,1.45]){
    const r=crash({kmh:64,half:1,at}),l=crash({kmh:64,half:1,at:-at});
    assert.ok(r.d.relativeYaw>=0&&l.d.relativeYaw<=0,'turned towards the struck side');
    near(r.spin,.3,5.5,'turning, rad/s');assert.ok(Math.abs(r.spin-l.spin)<.05,'both sides alike');
  }
  assert.ok(crash({kmh:60,kind:'tree',r:.16,at:.6}).spin>1.5,'a trunk off centre spins it');
}
// Along a wall or a rail at a shallow angle it slides on and is not thrown back.
for(const run of [true,'rail'])for(const yaw of [5,10,20]){
  const r=crash({kmh:100,run,yaw,seconds:.6});
  near(r.along*3.6,60,96,`${run} at ${yaw} degrees, km/h along it`);assert.ok(Math.abs(r.d.relativeYaw)<.6,'and goes on along it');
}
// Never through a thin wall or an unbroken rail, no jumps, whatever the angle.
for(const run of [true,'rail'])for(const kmh of [40,80,130])for(const yaw of [8,25,40,65,80]){
  const r=crash({kmh,run,yaw}),torn=r.d.world.bodies.some(b=>b.down);
  assert.ok(torn||r.d.offset<7.6,`${run} ${kmh} km/h ${yaw} degrees: ${r.d.offset.toFixed(2)} m across`);
  assert.ok(r.jump<.15,`${run} ${kmh} km/h ${yaw} degrees: jumped ${r.jump.toFixed(2)} m`);
}
// Side, tail, a parked car, a lamp post that snaps, a sign that flies.
near(crash({kmh:32,kind:'tree',r:.127,side:true}).crush,.1,.4,'pole in the side, m');
near(crash({kmh:-50}).ms,40,125,'backwards into a wall, ms');
{
  const r=crash({kmh:60,kind:'car',half:.9,deep:2.1,seconds:.4});
  near(r.along*3.6,18,34,'a parked car is pushed on, km/h');assert.ok(r.d.world.bodies[0].x>300.5);
  const lamp=crash({kmh:60,kind:'lamp',r:.1,seconds:.4});assert.ok(lamp.d.world.bodies[0].down);near(lamp.along*3.6,10,40,'through a lamp post, km/h');
  const sign=crash({kmh:60,kind:'sign',r:.05,seconds:.4});assert.ok(sign.peak<2&&sign.d.world.bodies[0].down,'a sign hardly slows it');
}
// Charged once, by the rule of before: the speed a square hit takes and gives back 3% of.
for(const kmh of [50,100]){
  const {d}=crash({kmh});
  assert.equal(d.hits,1);assert.ok(Math.abs(d.wallPenalty-crashCharge(kmh*1.03))<.35,'charge '+d.wallPenalty);
}
// Pressed on with the throttle it stands still, and a repair makes the box whole.
{
  const {d}=crash({kmh:50,throttle:1,seconds:2});
  const s=d.s;for(let i=0;i<60;i++)d.tick(1/120,{throttle:1});
  assert.ok(Math.abs(d.s-s)<.05&&d.s<300.1,'held by the wall');
  d.world.repair(d);assert.ok([...d.give].every(x=>x===0)&&!d.crushed&&d.strikes.every(k=>!k.on));
}
// Afterwards: only Full is felt, it pulls to the bent side, and it can still finish.
{
  const long=Array.from({length:700},(_,i)=>[i*5,0,4,4,30]);
  const after=(mode,hits,hold=true)=>{
    const w=new ContactWorld(long,{urban:()=>false,limit:60,verge:0});
    for(let k=0;k<2;k++){w.kerbH[k].fill(0);w.limit[k].fill(120);}
    w.terrain=()=>4;w.shore=long.map(()=>1e3);w.finish();
    const d=new Drive(long);d.attachWorld(w);d.reset();d.damageMode=mode;d.s=50;d.speed=d.wheelSpeed=15;
    for(const h of hits)w.damage(d,...h);
    let first=null;const from=d.offset;
    for(let i=0;i<120*40&&d.s<3300;i++){
      const u=d.offset+18*Math.sin(d.relativeYaw);
      d.tick(1/120,{throttle:1,steer:hold?Math.max(-1,Math.min(1,-.12*u)):0});
      if(i===240)first=d.offset-from;
    }
    return {d,first,kmh:d.speed*3.6,s:d.s,wide:Math.abs(d.offset)};
  };
  const right=[[15,2.08,.75,-1,0,'wall',0]],left=[[15,2.08,-.75,-1,0,'wall',0]],worst=[[40,2.08,.2,-1,0,'wall',0],[20,2.08,.8,-1,0,'wall',0],[20,-2.245,0,1,0,'wall',0]];
  const none=after('full',[]),r=after('full',right,false),l=after('full',left,false),bad=after('full',worst);
  assert.ok(r.first>.05&&l.first<-.05,`pulls to the bent side (${r.first.toFixed(2)}, ${l.first.toFixed(2)})`);
  assert.ok(bad.kmh>90&&bad.wide<6,`the worst wreck still drives: ${bad.kmh.toFixed(0)} km/h, ${bad.wide.toFixed(1)} m off the line`);
  assert.ok(bad.kmh<none.kmh-20,'and it is felt');
  for(const mode of ['cosmetic','off']){
    const q=after(mode,worst);
    assert.ok(q.s===none.s&&q.d.speed===none.d.speed&&q.d.offset===none.d.offset,`${mode}: not felt at all`);
  }
  console.log(`after a crash: whole ${none.kmh.toFixed(0)} km/h, worst wreck ${bad.kmh.toFixed(0)} km/h and ${bad.wide.toFixed(1)} m off the line; a bent corner drifts ${r.first.toFixed(2)} m in 2 s`);
}
console.log('PASS crash motion: 56 and 193 km/h against published tests, turning, sliding, thin walls, charges');
