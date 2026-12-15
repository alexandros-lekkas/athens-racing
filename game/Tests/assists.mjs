// Feel lane assists (Tools/assists.js): the racing line, its speed profile,
// autoBrake and steerHelp. Fast: cd game && node Tests/assists.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld} from '../Tools/contact.js';
import {lockAt} from '../Tools/rear-drive.js';
import {racingLine,createAssists,courseInside,CAR,MARGIN} from '../Tools/assists.js';

const course=JSON.parse(readFileSync(new URL('../Content/Course.json',import.meta.url)));
const P=course.points,at=s=>P[Math.max(0,Math.min(P.length-1,Math.round(s/2)))];
const width=s=>{const [,,,lanes,div]=at(s);return Math.max(3.5,lanes*3.25+div);};
const table=(t,x)=>{if(x<=t[0][0])return t[0][1];for(let i=1;i<t.length;i++)if(x<=t[i][0]){const [a,p]=t[i-1],[b,q]=t[i];return p+(q-p)*(x-a)/(b-a);}return t.at(-1)[1];};
// play.js (~676-686), headless, with the solid world of Tests/shoulders.mjs.
function setup(world=true){
  const d=new Drive(P);
  d.courseWidth=width;
  d.laneAt=s=>width(s)-(at(s)[5]||0)-1.75;
  d.startS=course.start-4;d.startOffset=d.laneAt(d.startS);
  if(world){const w=new ContactWorld(P,{urban:s=>s<1208||s>=3964&&s<5545,shore:course.shore});w.finish();d.attachWorld(w);}
  d.reset();
  d.inside=courseInside(P);
  return d;
}

// ---- The line: finite, in the band, deterministic, smooth, quick.
const road=setup(false);
let t=performance.now();
const line=racingLine(road);
const ms=performance.now()-t;
// A loose bound: the shared server runs many jobs at once (about 0.1 s idle).
assert.ok(ms<2000,`line built in ${ms.toFixed(0)} ms`);
assert.equal(line.from,road.startS);
assert.ok(line.to>=course.finish);
const again=racingLine(road);
assert.deepEqual(again.offset,line.offset);
assert.deepEqual(again.speed,line.speed);
let slope=0,bend=0;
for(let i=0;i<line.n;i++){
  const s=line.from+i*line.step,o=line.offset[i];
  assert.ok(Number.isFinite(o)&&Number.isFinite(line.speed[i])&&Number.isFinite(line.curvature[i]),'finite at '+s);
  if(i){
    // Inside the asphalt (right of any median) with the car's margin.
    assert.ok(o<=width(s)-MARGIN+1e-4&&o>=road.inside(s)+MARGIN-1e-4,`in band at ${s}: ${o}`);
    slope=Math.max(slope,Math.abs(o-line.offset[i-1])/line.step);
    bend=Math.max(bend,Math.abs(line.curvature[i]-line.curvature[i-1]));
  }
}
assert.equal(line.offset[0],road.startOffset);
assert.equal(line.speed[0],0);
// Smooth: under 17° across the road (the S at 1525 needs 14°) and no step
// in curvature over 0.005 1/m.
assert.ok(slope<.3,'lateral slope '+slope);
assert.ok(bend<.005,'curvature step '+bend);
// Every medianed station keeps right of the median (the game's islands and barriers).
for(const s of [400,700,4800,5400,6000,6600,7500])assert.ok(line.at(s).offset>at(s)[4]+1,'right of the median at '+s);

// ---- The profile obeys the car: corner grip, drive and brakes (grade included).
for(let i=1;i<line.n;i++){
  const v=line.speed[i],u=line.speed[i-1],k=Math.abs(line.curvature[i]),g=Math.abs(road.at(line.from+i*line.step).grade);
  assert.ok(v>=0&&v<=70,'speed '+v);
  assert.ok(v*v*k<=1.1*table(CAR.lateral,v)+.05,`grip at ${line.from+i*line.step}: ${v*v*k}`);
  const a=(v*v-u*u)/(2*line.step);
  assert.ok(a<=table(CAR.drive,u)+9.81*g+.05,'drive '+a);
  assert.ok(-a<=CAR.brake+9.81*g+.05,'brake '+a);
}
const L={};
assert.equal(line.at(1e6,L),L);
assert.ok(L.speed>0&&Number.isFinite(L.offset));

// ---- No allocation per call. A child process gives apply() one control
// shape and one car, as the game does (the mixed shapes in this file make
// V8's property access generic, which boxes fractions whatever the code
// does), warms it up and samples a million calls with V8's allocation
// profiler: bytes attributed to assists.js frames.
if(process.argv[2]==='--allocation'){
  const {Session}=await import('node:inspector/promises');
  const cc={throttle:1,brake:0,steer:0,keySteer:1},on={autoBrake:true,steerHelp:true},a=createAssists(line),c2=setup(false);
  const s0=+process.argv[3];
  c2.s=s0;c2.speed=c2.wheelSpeed=35.5;c2.offset=line.at(s0).offset+.5;c2.relativeYaw=.01;c2.lateral=.1;c2.yawRate=.1;
  const loop=n=>{for(let i=0;i<n;i++){cc.throttle=1;cc.brake=0;cc.steer=0;cc.keySteer=i&64?1:i&32?-1:0;c2.s=s0-60+(i%1000)*.12;a.apply(cc,c2,1/120,on);line.at(c2.s,L);}};
  loop(1000000);
  const session=new Session();session.connect();
  await session.post('HeapProfiler.startSampling',{samplingInterval:64,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
  loop(1000000);
  const {profile}=await session.post('HeapProfiler.stopSampling');
  let bytes=0;
  const walk=(n,ours)=>{ours||=n.callFrame.url.endsWith('assists.js');if(ours)bytes+=n.selfSize;for(const k of n.children)walk(k,ours);};
  walk(profile.head,false);if(process.env.TOP){const out=[];const w2=(n,st)=>{st=[...st,(n.callFrame.functionName||'anon')+':'+(n.callFrame.lineNumber+1)+':'+n.callFrame.columnNumber];if(n.selfSize)out.push([n.selfSize,st.slice(-5).join(' < ')]);for(const k of n.children)w2(k,st);};w2(profile.head,[]);out.sort((x,y)=>y[0]-x[0]);console.error(out.slice(0,6).map(x=>x.join(' ')).join('\n'));}
  console.log(bytes);
  process.exit(0);
}

// ---- apply(): untouched with both off.
const assists=createAssists(line);
const car=setup(false);car.s=3000;car.speed=car.wheelSpeed=40;
for(const on of [undefined,{},{autoBrake:false,steerHelp:false}]){
  const c={throttle:1,brake:0,steer:.3,keySteer:0},copy={...c};
  assert.equal(assists.apply(c,car,1/120,on),c);
  assert.deepEqual(c,copy);
}

// ---- steerHelp: analog and a key against the bend keep full authority; a
// key with the bend becomes a measured analog input.
const sharp=(()=>{let best=0,s0=0;for(let i=0;i<line.n;i++)if(line.from+i*2>1000&&Math.abs(line.curvature[i])>best){best=Math.abs(line.curvature[i]);s0=line.from+i*2;}return s0;})();
const side=Math.sign(line.at(sharp).curvature);
// On the line, cornering as it does.
const onLine=(s,v)=>{car.reset();car.s=s-v*.5;line.at(car.s,L);car.offset=L.offset;car.relativeYaw=L.heading;car.speed=car.wheelSpeed=v;car.lateral=0;car.yawRate=v*L.curvature;assists.reset();};
for(const c of [{steer:.4,keySteer:0},{steer:-.9,keySteer:0},{steer:0,keySteer:-side}]){
  onLine(sharp,30);
  const copy={...c};
  for(let i=0;i<30;i++)assists.apply(c,car,1/120,{steerHelp:true});
  assert.deepEqual(c,copy,'untouched '+JSON.stringify(copy));
}
// A key with the bend at the profile's speed goes through untouched while
// the car turns as the bend asks (a tap, or a good hold); once the car
// rotates faster, the held key gets less than full lock.
const vs=line.at(sharp).speed;
let c;
onLine(sharp,vs);
for(let i=0;i<30;i++){c={steer:0,keySteer:side};assists.apply(c,car,1/120,{steerHelp:true});}
assert.deepEqual(c,{steer:0,keySteer:side});
assert.ok(!assists.state.steering);
onLine(sharp,vs);car.yawRate*=2.2;
for(let i=0;i<30;i++){c={steer:0,keySteer:side};assists.apply(c,car,1/120,{steerHelp:true});}
assert.equal(c.keySteer,0);
assert.ok(assists.state.steering);
assert.ok(c.steer*side>=0&&c.steer*side<.9,'less lock when over-rotating '+c.steer);
// At walking pace a key keeps its full lock.
onLine(sharp,6);c={steer:0,keySteer:side};assists.apply(c,car,1/120,{steerHelp:true});
assert.equal(c.keySteer,side);

// ---- autoBrake: never steers, releases on a straight, never holds the car.
onLine(sharp,45);
c={throttle:1,brake:0,steer:.1,keySteer:0};
for(let i=0;i<60;i++){c={throttle:1,brake:0,steer:.1,keySteer:0};assists.apply(c,car,1/120,{autoBrake:true});}
assert.ok(c.brake>.2&&c.throttle===0&&c.steer===.1,'brakes for the bend');
car.s=line.from+2;car.speed=2;
for(let i=0;i<240;i++){c={throttle:0,brake:0};assists.apply(c,car,1/120,{autoBrake:true});}
assert.equal(c.brake,0);assert.equal(assists.state.braking,0);

// A throttle-held car with analog steering on the line, autoBrake on, from
// the grid through the first 2.5 km of the solid world: no hard hits.
{
  const d=setup(),a=createAssists(line),A={};
  d.timing=true;
  let braked=0,minV=Infinity;
  const steer=()=>{const v=Math.max(1,d.speed),look=Math.max(8,.8*v);line.at(d.s,L);line.at(d.s+.15*v,A);
    const k=A.curvature+2*((L.offset-d.offset)+look*(L.heading-d.relativeYaw-Math.atan2(d.lateral||0,v)))/(look*look);
    return Math.max(-1,Math.min(1,(Math.atan(2.47*k)+CAR.understeer*v*v*k)/lockAt(v)));};
  const raw={throttle:1,brake:0,steer:0},cc={};
  while(d.s<course.start+2500&&d.clock<200){
    raw.steer=steer();
    d.tick(1/60,()=>{cc.throttle=raw.throttle;cc.brake=raw.brake;cc.steer=raw.steer;cc.keySteer=0;return a.apply(cc,d,1/120,{autoBrake:true});});
    if(a.state.braking>.02)braked++;
    if(d.clock>5)minV=Math.min(minV,d.speed);
  }
  assert.ok(d.s>=course.start+2500,'reached 2.5 km in '+d.clock.toFixed(1)+' s');
  assert.equal(d.hits,0,'hard hits');
  assert.equal(d.recovered,0);
  assert.ok(braked>0&&minV>8,`braked ${braked} frames, slowest ${minV.toFixed(1)} m/s`);
}

{
  const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--allocation',String(sharp)],{encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  // One boxed number a call would be 16 MB.
  assert.ok(+child.stdout<16e3,'bytes allocated by a million calls: '+child.stdout.trim());
}

console.log(`PASS racing line (${line.n} points, ${ms.toFixed(0)} ms), speed profile, identity when off, steerHelp authority, autoBrake 2.5 km with no hard hits, no allocation: passed`);
