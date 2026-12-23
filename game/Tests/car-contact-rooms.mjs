// Two Z4s on the real course, each simulated by its own "browser", seeing the
// other only through 20 Hz pose packets with latency, jitter and loss.
// Checks that contact is solid, fair (equal and opposite), smooth (no position
// jumps of the local car) and calm (no spins from a nudge).
// Usage: node Tests/car-contact-rooms.mjs [--report]   (prints the metrics as JSON with --report)
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Drive} from '../Tools/browser-drive.js';
import {attachCarContact,boxOverlap as overlap,touch,contactPairs,CAR} from '../Tools/car-contact.js';
import {remoteCars,ageOf} from '../Tools/remote-cars.js';
import {ContactWorld} from '../Tools/contact.js';
const course=JSON.parse(readFileSync(new URL('../Content/Course.json',import.meta.url),'utf8'));
const report=process.argv.includes('--report');
const STEP=1/120;

// Pure geometry first.
{
  const a={x:0,y:0,yaw:0},b={x:4,y:0,yaw:0};
  const o=overlap(a,b);
  assert.ok(o&&Math.abs(o.depth-(2*CAR.half-4))<1e-9&&o.nx===-1,'nose to tail overlap');
  assert.equal(overlap(a,{x:0,y:2,yaw:0}),null,'side by side with a gap');
  const side=overlap(a,{x:0,y:1.7,yaw:0});
  assert.ok(side&&side.ny===-1&&Math.abs(side.depth-.16)<1e-9,'door to door');
  // A pair that starts overlapped stays ghost until it has been clear.
  const pairs=contactPairs(),me={...a,vx:10,vy:0,w:0},them={id:'b',x:4,y:0,yaw:0,vx:0,vy:0,w:0};
  assert.equal(touch(me,them,pairs,STEP),null);
  for(let i=0;i<60;i++)touch(me,{...them,x:8},pairs,STEP);
  assert.ok(pairs.solid('b'));
  const h=touch(me,them,pairs,STEP);
  assert.ok(h.dvx<0&&Math.abs(h.dvx+10*1.18/2)<1e-6,'half of the closing speed with restitution');
  assert.equal(ageOf(65530,65540-65536+65536),.01);
  // Review finding 6: a car that stops being hittable (a snap, a tow, late packets) is a
  // ghost again until it has been clear, so it cannot reappear inside us and shove.
  const p2=contactPairs(),me2={x:0,y:0,yaw:0,vx:10,vy:0,w:0},o2={id:'s',x:9,y:0,yaw:0,vx:0,vy:0,w:0};
  for(let i=0;i<60;i++)touch(me2,o2,p2,STEP);
  assert.ok(p2.solid('s'));
  touch(me2,{...o2,solid:false},p2,STEP);
  assert.equal(touch(me2,{...o2,x:3.9},p2,STEP),null,'after a snap the overlapping car is a ghost');
  const v=remoteCars();v.update('z',[1,0,0,0,0,0,0,500,20,0,0,0,0],0);v.update('z',[2,30,0,0,0,0,0,530,20,0,0,0,50],50);
  assert.equal(v.at('z',60).jumped,true,'a 28 m correction reads as a snap');
  console.log('PASS overlap, ghost until clear, equal-mass impulse, clock stamps, snapped car ghosted');
}

// Two simulated browsers. `lag` in ms, `jitter` in ms, `loss` 0..1.
function race({lag=80,jitter=30,loss=.1,seconds=8,a,b,seed=7,burst=false,skew=0,world=null}){
  let r=seed;const rand=()=>((r=(r*16807)%2147483647)-1)/2147483646;
  // Bursty loss (two-state Gilbert model) as on Wi-Fi, and uneven latency each way.
  let bad=false;
  const lost=()=>{if(!burst)return rand()<loss;bad=bad?rand()>.3:rand()<.05;return rand()<(bad?.8:.02);};
  const cars=[a,b].map((spec,i)=>{
    const drive=new Drive(course.points);
    if(world)drive.attachWorld(world());
    drive.s=spec.s;drive.offset=spec.offset;drive.speed=drive.wheelSpeed=spec.speed;drive.relativeYaw=spec.yaw||0;
    const view=remoteCars(),inbox=[],reports=[];
    return {i,spec,drive,view,inbox,reports,trace:[],jumps:0,maxJump:0,hits:0,fresh:0,struck:0,dv:[0,0],firstHit:null};
  });
  let now=1e6; // room clock, ms
  for(const c of cars){
    const other=cars[1-c.i];
    c.contact=attachCarContact(c.drive,{
      others:()=>{
        const p=c.view.at('o',now);
        return p?[{id:'o',...p}]:[];
      },
      hit:h=>{c.hits++;c.dv[0]+=h.dvx;c.dv[1]+=h.dvy;if(h.speed>.5){c.fresh++;c.firstHit??=now;}},
      // Hit reports travel on the reliable channel: never lost, same latency.
      send:(id,dvx,dvy)=>other.reports.push({at:now+lag+skew*(c.i?-1:1)+(rand()-.5)*2*jitter,dvx,dvy})
    });
    c.send=()=>{
      const d=c.drive,p=d.pose(),cy=Math.cos(p.yaw),sy=Math.sin(p.yaw);
      if(lost())return;
      other.inbox.push({at:now+lag+skew*(c.i?-1:1)+(rand()-.5)*2*jitter,pose:[0,p.x,p.y,p.z,p.yaw,p.pitch,0,p.s,
        p.speed*cy-p.lateral*sy,p.speed*sy+p.lateral*cy,p.yawRate,0,Math.round(now)&65535]});
    };
  }
  const steps=Math.round(seconds/STEP);
  for(let k=0;k<steps;k++){
    now+=STEP*1000;
    for(const c of cars){
      for(const m of c.inbox.filter(m=>m.at<=now).sort((x,y)=>x.at-y.at))c.view.update('o',m.pose,now);
      c.inbox=c.inbox.filter(m=>m.at>now);
      for(const m of c.reports.filter(m=>m.at<=now))if(c.contact.struck('o',m.dvx,m.dvy,c.view.at('o',now))){c.struck++;c.dv[0]-=m.dvx;c.dv[1]-=m.dvy;c.firstHit??=now;}
      c.reports=c.reports.filter(m=>m.at>now);
      const before=c.drive.pose();
      c.drive.tick(STEP,c.spec.control(c.drive,k*STEP));
      const after=c.drive.pose();
      // Travel beyond what the velocities explain is a jump.
      const v=Math.max(Math.hypot(before.speed,before.lateral),Math.hypot(after.speed,after.lateral));
      const extra=Math.hypot(after.x-before.x,after.y-before.y)-v*STEP;
      c.maxJump=Math.max(c.maxJump,extra);
      // The old road-edge barrier (no contact world here) sets the car back by itself.
      if(extra>.05&&!c.drive.onEdge&&!c.wasOnEdge)c.jumps++;
      c.wasOnEdge=c.drive.onEdge;
      c.trace.push({edge:c.drive.onEdge,t:k*STEP,s:after.s,offset:c.drive.offset,speed:after.speed,yawRate:after.yawRate,x:after.x,y:after.y,yaw:after.yaw});
      if(k%6===c.i*3)c.send();
    }
  }
  // True overlap between the two real cars over time.
  let deepest=0,overlapped=0;
  for(let k=0;k<steps;k++){
    const [p,q]=cars.map(c=>c.trace[k]);
    const o=overlap(p,q);
    if(o){deepest=Math.max(deepest,o.depth);overlapped++;}
  }
  return {cars,deepest,overlapped:overlapped*STEP,firstOverlap:cars[0].trace.findIndex((p,k)=>overlap(p,cars[1].trace[k]))};
}
// Hold a lane and a speed.
const pilot=(lane,target,brakeAt=Infinity)=>(d,t)=>{
  const err=lane-d.offset,want=Math.max(-.2,Math.min(.2,.12*err));
  const steer=Math.max(-1,Math.min(1,2.2*(want-d.relativeYaw)-.25*d.yawRate));
  const v=t>brakeAt?0:target;
  // Cruise control that never brakes, so a push shows up in the speed.
  return {steer,throttle:d.speed<v?Math.min(1,(v-d.speed)*.5):0,brake:t>brakeAt?1:0};
};
const S=2400,lane=d=>new Drive(course.points);
const L=(()=>{const P=course.points,k=P[Math.round(S/2)];return Math.max(3.5,k[3]*3.25+k[4])-(k[5]||0)-1.75;})();
const metrics={};
// 1. Rear end: A at 30 m/s catches B at 20 m/s in the same lane and stays on the throttle.
{
  const {cars:[A,B],deepest,overlapped}=race({a:{s:S,offset:L,speed:30,control:pilot(L,30)},b:{s:S+25,offset:L,speed:20,control:pilot(L,20)}});
  const passed=A.trace.some((p,k)=>p.s>B.trace[k].s);
  const hitAt=A.trace.findIndex((p,k)=>B.trace[k].s-p.s<CAR.half*2+.05);
  const dA=A.trace[hitAt+24].speed-A.trace[hitAt-12].speed,dB=B.trace[hitAt+24].speed-B.trace[hitAt-12].speed;
  // Impulse each browser applied to its own car, in the ground plane.
  const imbalance=Math.hypot(A.dv[0]+B.dv[0],A.dv[1]+B.dv[1])/Math.hypot(...A.dv);
  metrics.rearEnd={passed,deepest:+deepest.toFixed(3),overlapSeconds:+overlapped.toFixed(2),dA:+dA.toFixed(2),dB:+dB.toFixed(2),
    imbalance:+imbalance.toFixed(2),jumpsA:A.jumps,jumpsB:B.jumps,maxJump:+Math.max(A.maxJump,B.maxJump).toFixed(3),hits:[A.hits,B.hits]};
  if(process.env.DEBUG)console.log(metrics.rearEnd);
  assert.ok(!passed,'A must not drive through B');
  assert.ok(deepest<.6,`overlap stays shallow (${deepest.toFixed(2)} m)`);
  assert.ok(dA<-2&&dB>2,'the hit slows A and pushes B');
  assert.ok(imbalance<.35,`equal and opposite within latency error (${imbalance.toFixed(2)})`);
  assert.equal(A.jumps+B.jumps,0,'no position jumps');
}
// 2. Side swipe: B drifts into A's lane at the same speed.
{
  const {cars:[A,B],deepest}=race({a:{s:S,offset:L,speed:25,control:pilot(L,25)},b:{s:S+1,offset:L-3.25,speed:25,control:(d,t)=>pilot(t<1.5?L-3.25:L-1.2,25)(d,t)}});
  const spin=Math.max(...A.trace.map(p=>Math.abs(p.yawRate)),...B.trace.map(p=>Math.abs(p.yawRate)));
  const pushed=Math.max(...A.trace.map(p=>p.offset))-L;
  metrics.sideSwipe={deepest:+deepest.toFixed(3),spin:+spin.toFixed(2),pushedA:+pushed.toFixed(2),jumps:A.jumps+B.jumps,hits:[A.hits,B.hits]};
  assert.ok(A.hits>0&&B.hits>0,'both feel the swipe');
  assert.ok(deepest<.5,'door to door stays shallow');
  assert.ok(spin<1.6,`a swipe at 90 km/h does not spin either car (${spin.toFixed(2)} rad/s)`);
  assert.equal(A.jumps+B.jumps,0,'no position jumps');
}
// 3. Same as 1 with heavy lag and loss: still no pass-through and no jumps.
{
  const {cars:[A,B],deepest}=race({lag:180,jitter:60,loss:.25,a:{s:S,offset:L,speed:30,control:pilot(L,30)},b:{s:S+25,offset:L,speed:20,control:pilot(L,20)}});
  const passed=A.trace.some((p,k)=>p.s>B.trace[k].s);
  metrics.rearEndBadNetwork={passed,deepest:+deepest.toFixed(3),jumps:A.jumps+B.jumps,maxJump:+Math.max(A.maxJump,B.maxJump).toFixed(3)};
  if(process.env.DEBUG)console.log(metrics.rearEndBadNetwork,metrics.sideSwipe);
  assert.ok(!passed&&deepest<1,'still solid at 180 ms and 25% loss');
  assert.equal(A.jumps+B.jumps,0,'no position jumps');
}
// 4. Grid: two cars spawned on top of each other stay ghosts and separate without a kick.
{
  const {cars:[A,B]}=race({seconds:4,a:{s:S,offset:L,speed:0,control:pilot(L,25)},b:{s:S+1,offset:L,speed:0,control:pilot(L,18)}});
  metrics.spawnOverlap={hits:[A.hits,B.hits]};
  assert.equal(A.hits+B.hits,0,'overlapping spawns never collide');
}
// 5. Randomised encounters: speeds, angles, offsets, braking, bursty loss and uneven lag.
//    Reported as rates and percentiles; asserted against loose ceilings.
{
  const N=+(process.argv.find(a=>a.startsWith('--sweep='))?.slice(8)??40);
  let seed=1234567;const rand=()=>((seed=(seed*16807)%2147483647)-1)/2147483646;
  const rows=[];
  for(let n=0;n<N;n++){
    // Contact comes 0.8 to 1.6 s after the start, as in a real race (never straight after a spawn).
    const vA=10+rand()*45,vB=rand()*Math.max(0,vA-6),ahead=7+(vA-vB)*(.8+rand()*.8);
    const side=(rand()*2-1)*1.7,yaw=(rand()*2-1)*.5,brakeAt=rand()<.35?.2+rand()*.8:Infinity;
    const lag=40+rand()*160,skew=(rand()*2-1)*40;
    const hold=(d,t)=>({steer:0,throttle:t<brakeAt&&d.speed<vB?.6:0,brake:t>brakeAt?1:0});
    const res=race({seconds:3.5,lag,jitter:lag*.3,skew,burst:true,seed:1+n*7919,
      a:{s:S,offset:L,speed:vA,control:pilot(L,vA)},b:{s:S+ahead,offset:L-side,speed:vB,yaw,control:hold}});
    const [A,B]=res.cars;
    const k0=res.firstOverlap;
    let turn=0;
    // Heading change of the unsteered car in the second after contact (NaN if it also met the barrier).
    if(k0>=0){for(const c of [B]){const y0=c.trace[Math.max(0,k0-12)].yaw;for(let k=k0;k<Math.min(c.trace.length,k0+120);k++){if(c.trace[k].edge){turn=NaN;break;}turn=Math.max(turn,Math.abs(Math.atan2(Math.sin(c.trace[k].yaw-y0),Math.cos(c.trace[k].yaw-y0))));}}}
    const both=(A.fresh>0)+(B.fresh>0);
    const imbalance=A.hits+A.struck&&B.hits+B.struck?Math.hypot(A.dv[0]+B.dv[0],A.dv[1]+B.dv[1])/Math.max(.5,Math.hypot(...A.dv),Math.hypot(...B.dv)):null;
    if(process.env.DEBUG&&(res.deepest>1||rows.length<0))console.log('PT',JSON.stringify({vA:+vA.toFixed(1),vB:+vB.toFixed(1),side:+side.toFixed(2),yaw:+yaw.toFixed(2),brake:brakeAt<9,lag:+lag.toFixed(0),deep:+res.deepest.toFixed(2),freshA:A.fresh,freshB:B.fresh,struck:A.struck+B.struck}));
    // Drove through: the order along the road swapped while the two were in line.
    let through=false;
    for(let k=1;k<A.trace.length;k++){
      const d0=B.trace[k-1].s-A.trace[k-1].s,d1=B.trace[k].s-A.trace[k].s;
      if(Math.sign(d0)!==Math.sign(d1)&&Math.abs(B.trace[k].offset-A.trace[k].offset)<1.5)through=true;
    }
    rows.push({touched:k0>=0,through,deepest:res.deepest,phantom:k0<0&&(A.fresh||B.fresh)>0,oneSided:both===1,
      reconciled:(A.struck+B.struck)>0,turn:turn*180/Math.PI,imbalance,jumps:A.jumps+B.jumps,closing:vA-vB});
  }
  const pct=(xs,q)=>{const v=xs.filter(Number.isFinite).sort((a,b)=>a-b);return v.length?+v[Math.min(v.length-1,Math.floor(q*v.length))].toFixed(3):null;};
  const t=rows.filter(r=>r.touched);
  metrics.sweep={encounters:N,touched:t.length,
    passThrough:t.filter(r=>r.through).length,deepOver1m:t.filter(r=>r.deepest>1).length,overlapP50:pct(t.map(r=>r.deepest),.5),overlapP99:pct(t.map(r=>r.deepest),.99),
    phantom:rows.filter(r=>r.phantom).length,oneSided:t.filter(r=>r.oneSided).length,reconciled:rows.filter(r=>r.reconciled).length,
    turnDegP50:pct(t.map(r=>r.turn),.5),turnDegP99:pct(t.map(r=>r.turn),.99),
    // A tap (under 10 m/s closing) against a hard hit.
    tapTurnDegMax:pct(t.filter(r=>r.closing<10).map(r=>r.turn),1),tapCount:t.filter(r=>r.closing<10&&Number.isFinite(r.turn)).length,
    imbalanceP50:pct(t.map(r=>r.imbalance),.5),imbalanceP99:pct(t.map(r=>r.imbalance),.99),jumps:rows.reduce((a,r)=>a+r.jumps,0)};
  const m=metrics.sweep;
  if(process.env.DEBUG)console.log(m);
  assert.equal(m.jumps,0,'no position jumps in any encounter');
  assert.ok(m.passThrough<=Math.ceil(t.length*.05),`pass-through stays rare (${m.passThrough}/${t.length})`);
  assert.ok(m.phantom<=Math.ceil(N*.01),`phantom hits stay rare (${m.phantom})`);
  assert.ok(!(m.tapTurnDegMax>12),`a tap never turns an unsteered car more than 12° (${m.tapTurnDegMax})`);
}
// 6. Squeezed against a rail (steel beams, as colliders.js builds them): the car on
//    it cannot give way, so its half of the push never comes. 0.6 m at 126 km/h
//    while the pusher waited for it.
{
  const R=6.9,world=()=>{
    const w=new ContactWorld(course.points,{urban:()=>false}),at=(s,u)=>{const f=w.frame(s);return [f.x-f.ty*u,f.z,f.y+f.tx*u];};
    w.terrain=()=>course.points[S/2][2];
    for(let s=S-100;s<S+400;s+=2)w.addRail(s,s+2,at(s,R),at(s+2,R));
    return w.finish();
  };
  const lean=(p,after,by)=>(d,t)=>{const c=p(d,t);return {...c,steer:c.steer+(t>after?by:0)};};
  let deepest=0,spin=0,jumps=0,touched=Infinity;
  for(const v of [20,35])for(const [lag,jitter,loss] of [[60,20,.05],[120,30,.1],[180,60,.25]])for(const seed of [3,7]){
    const res=race({world,lag,jitter,loss,seed,seconds:5,a:{s:S,offset:R-.96,speed:v,control:lean(pilot(R-.96,v),0,.03)},
      b:{s:S+1,offset:R-3.26,speed:v,control:lean(pilot(R-3.06,v),1,.25)}});
    deepest=Math.max(deepest,res.deepest);touched=Math.min(touched,res.cars[1].hits);
    for(const c of res.cars){jumps+=c.jumps;spin=Math.max(spin,...c.trace.map(p=>Math.abs(p.yawRate)));}
  }
  metrics.railSqueeze={deepest:+deepest.toFixed(3),spin:+spin.toFixed(2),touched,jumps};
  assert.ok(touched>20&&deepest<.12,`a car on the rail is not sunk into (${deepest.toFixed(2)} m)`);
  assert.ok(spin<3&&jumps===0,`calm on the rail (${spin.toFixed(2)} rad/s, ${jumps} jumps)`);
}
if(report)console.log(JSON.stringify(metrics));
console.log('PASS rear end, side swipe, bad network, overlapping spawn, randomised encounters, squeeze on a rail',JSON.stringify(metrics));
