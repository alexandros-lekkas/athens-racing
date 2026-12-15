// Evidence for the assists' leaderboard policy (feel lane). Scripted drivers
// run the full timed course from the grid on the headless ContactWorld
// (kerbs, verges, banks; the game's rails, medians and props come from the
// 3D scene and are absent here) with each assist combination, and the
// script prints a table and a conclusion. Heavy: run it on the PC.
//   cd game && node Tests/assist-evidence.mjs [--out file.md] [--only name]
import {readFileSync,writeFileSync} from 'node:fs';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld} from '../Tools/contact.js';
import {lockAt,rearTravel} from '../Tools/rear-drive.js';
import {rpmAt} from '../Tools/z4.js';
import {racingLine,createAssists,courseInside,CAR,ASSIST} from '../Tools/assists.js';
import {RULES,TIERS} from '../Tools/settings.js';

const args=process.argv.slice(2),arg=k=>{const i=args.indexOf(k);return i<0?null:args[i+1];};
// --set steer.over=1.2 (repeatable): try an assist tuning without editing it.
args.forEach((a,i)=>{if(a==='--set'){const [path,value]=args[i+1].split('='),[group,key]=path.split('.');ASSIST[group][key]=+value;}});
const course=JSON.parse(readFileSync(new URL('../Content/Course.json',import.meta.url)));
const P=course.points,at=s=>P[Math.max(0,Math.min(P.length-1,Math.round(s/2)))];
const half=s=>{const [,,,lanes,div]=at(s);return {lanes,div,width:Math.max(3.5,lanes*3.25+div)};};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const WB=2.47;

// play.js (~676-686), headless.
function setup(){
  const drive=new Drive(P);
  drive.courseWidth=s=>half(s).width;
  drive.laneAt=s=>half(s).width-(at(s)[5]||0)-1.75;
  drive.startS=course.start-4;
  drive.startOffset=drive.laneAt(drive.startS);
  const w=new ContactWorld(P,{urban:s=>s<1208||s>=3964&&s<5545,shore:course.shore});
  w.finish();drive.attachWorld(w);
  drive.reset();
  drive.inside=courseInside(P);
  return drive;
}
const t0=performance.now();
const line=racingLine(setup());
const buildMs=performance.now()-t0;

// Seeded noise (mulberry32).
const rng=seed=>()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};

// Analog tracker on the line: the line's bend ahead plus a pursuit back
// onto it, as a road-wheel angle normalised to the model's lock.
const L={},A={};
function track(d,preview=.15){
  const v=Math.max(1,d.speed),look=Math.max(8,.8*v);
  line.at(d.s,L);line.at(d.s+v*preview,A);
  const course=d.relativeYaw+Math.atan2(d.lateral||0,v);
  const k=A.curvature+2*((L.offset-d.offset)+look*(L.heading-course))/(look*look);
  return clamp((Math.atan(WB*k)+CAR.understeer*v*v*k)/lockAt(v),-1,1);
}
// Keys from an analog wish: press towards it while the rack lags it by
// more than `h`, let go once it leads by `h`, hold in between; a reversal
// is a fresh press the other way.
function keys(h){
  let key=0;
  return (d,u)=>{
    const eff=(d.steerCommand||0)/lockAt(Math.max(1,d.speed)),dir=Math.sign(u);
    if(Math.abs(u)<h*.5)key=0;
    else if(dir!==Math.sign(eff)&&Math.abs(eff)>h)key=dir;
    else if(Math.abs(u)>Math.abs(eff)+h)key=dir;
    else if(Math.abs(u)<Math.abs(eff)-h)key=0;
    return key;
  };
}
// A delayed view of the driver's own wish (reaction time), at frame rate.
function delay(seconds,fps){const n=Math.max(1,Math.round(seconds*fps)),buf=new Array(n).fill(null);let i=0;
  return x=>{buf[i]=x;i=(i+1)%n;return buf[i]??x;};}

const table=(t,x)=>{if(x<=t[0][0])return t[0][1];for(let i=1;i<t.length;i++)if(x<=t[i][0]){const [a,p]=t[i-1],[b,q]=t[i];return p+(q-p)*(x-a)/(b-a);}return t.at(-1)[1];};

// Keyboard feet: W and S as 0/1 on the profile × `scale`, looking
// `preview` s ahead, after `react` s; W comes off while the tail steps
// out. feet.late delays the hands by the same reaction time.
function keyPedals(fps,react,scale,preview){
  const tail=delay(react,fps),f=d=>{
    const v=d.speed,vt=scale*line.at(d.s+v*preview,A).speed,loose=Math.abs(tail(rearTravel(d)))>.06;
    return {throttle:v<vt-.5&&!loose?1:0,brake:v>vt+1?1:0};
  };
  f.late=delay(react,fps);
  return f;
}

const DRIVERS={
  // Analog steering on the line, instant feet on the profile: the upper bound.
  ace:(fps)=>{const feet=keyPedals(fps,1/fps,1,.3);return d=>({steer:track(d),...feet(d)});},
  // Digital steer taps and pedals, 0.12 s reactions.
  'keys-good':(fps)=>{const key=keys(.12),feet=keyPedals(fps,.12,1,.45);return d=>({keySteer:key(d,feet.late(track(d))),...feet(d)});},
  // A beginner: 0.35 s reactions, a wobbly hand, aims 5% too fast and
  // brakes late (0.2 s of preview, not the good driver's 0.45).
  'keys-novice':(fps)=>{const r=rng(7),key=keys(.2),feet=keyPedals(fps,.35,1.05,.2);let wob=0;return d=>{
    wob=clamp(wob+(r()-.5)*.08,-.25,.25);
    return {keySteer:key(d,feet.late(track(d,.05)+wob)),...feet(d)};
  };},
  // Extra: the good driver's feet, but holds a key whenever the wish
  // passes a quarter of lock with no feel for the rack (the over-rotation
  // steerHelp is for).
  'keys-hold':(fps)=>{const feet=keyPedals(fps,.12,1,.45);return d=>{const u=feet.late(track(d));return {keySteer:Math.abs(u)>.25?Math.sign(u):0,...feet(d)};};},
  // Throttle held, own analog steering.
  'flat-out':()=>d=>({steer:track(d),throttle:1}),
  'flat-out-keys':(fps)=>{const late=delay(.12,fps),key=keys(.12);return d=>({keySteer:key(d,late(track(d))),throttle:1});},
};

// Manual sequential box for `ace`: up near 6500 rpm, down when the lower
// gear stays under 6000 rpm and the car is braking or labouring.
function manual(drive,inner){
  let up=false,down=false;
  return d=>{
    const c=inner(d),g=d.pt.gear,rpm=d.pt.rpm;
    const wantUp=g<8&&rpm>6500, wantDown=g>1&&rpmAt(d.speed,g-1)<6000&&(c.brake>.05||rpm<3500);
    // Paddles act on a press: release between pulls.
    up=!up&&wantUp;down=!down&&!up&&wantDown;
    c.shiftUp=up;c.shiftDown=down;
    return c;
  };
}

const ON={none:{},autoBrake:{autoBrake:true},steerHelp:{steerHelp:true},both:{autoBrake:true,steerHelp:true}};
function run(name,assist,{fps=60,gearbox='auto',nudge=0}={}){
  const drive=setup();drive.offset+=nudge;
  const assists=createAssists(line),on=ON[assist];
  if(gearbox==='manual')drive.selector='M';
  let driver=DRIVERS[name](fps);
  if(gearbox==='manual')driver=manual(drive,driver);
  drive.timing=true;
  const dt=1/fps,c={};
  let hitSeen=0,hitAt=[],raw=null,dev=0,lastS=drive.s,lastClock=0,time=null,abs=0,lock=0,helped=0,braked=0,steps=0,slow=0;
  const sample=()=>{
    for(const k in c)delete c[k];
    Object.assign(c,raw);
    steps++;
    const out=assists.apply(c,drive,1/120,on);
    if(assists.state.steering)helped++;
    if(assists.state.braking>.02)braked++;
    return out;
  };
  while(drive.clock<900){
    raw=driver(drive);
    drive.tick(dt,sample);
    const p=drive.pt;
    if(p.abs)abs+=dt;lock=Math.max(lock,drive.lockup||0);
    if(drive.s>=course.start&&drive.s<=course.finish)dev=Math.max(dev,Math.abs(drive.offset-line.at(drive.s,L).offset));
    slow=drive.speed<.5?slow+dt:0;
    if((drive.hits||0)>hitSeen){hitSeen=drive.hits;hitAt.push(Math.round(drive.s));}
    if(trace&&Math.floor(drive.s/trace)!==Math.floor(lastS/trace))console.log(Math.round(drive.s),'t',drive.clock.toFixed(1),'v',drive.speed.toFixed(1),'vt',line.at(drive.s,L).speed.toFixed(1),'off',drive.offset.toFixed(1),'line',L.offset.toFixed(1),'w',drive.courseWidth(drive.s).toFixed(1),'hits',drive.hits,'kerbs',drive.kerbs,'gear',drive.pt.gear,'ay',(drive.speed*drive.yawRate).toFixed(1),'k',L.curvature.toFixed(4),'in',drive.steerInput?.toFixed(2),'dsc',drive.dsc?.toFixed(2),'beta',Math.atan2(drive.lateral,Math.max(1,drive.speed)).toFixed(3),'thr',raw.throttle?.toFixed(2),'brk',raw.brake?.toFixed(2),'trav',drive.travelRate?.toFixed(2));
    if(drive.s>=course.finish){time=lastClock+(drive.clock-lastClock)*(course.finish-lastS)/Math.max(1e-6,drive.s-lastS);break;}
    if(slow>40)break;
    lastS=drive.s;lastClock=drive.clock;
  }
  const hits=drive.hits||0,rec=drive.recovered||0,pens=hits+rec*(drive.world.recoverHits??20);
  const pen=time==null?null:time+pens*RULES.penalty;
  const counted=time!=null&&pens<=Math.max(RULES.floor,RULES.perMinute*time/60);
  return {name,assist,fps,gearbox,finished:time!=null,time,hits,recovered:rec,pen,counted,kerbs:drive.kerbs||0,dev,
    hitAt,abs,lock,helped:helped/Math.max(1,steps),braked:braked/Math.max(1,steps),at:Math.round(drive.s)};
}

// ---- The car model against the figures assists.js uses (CAR), and ABS.
// Flat synthetic roads, no ContactWorld.
function flat(points){const d=new Drive(points);d.courseWidth=()=>80;d.startS=4;d.startOffset=0;d.reset();return d;}
const circle=R=>{const p=[];for(let i=0;i<=40000;i++){const a=i*2/R;p.push([R*Math.sin(a),R-R*Math.cos(a),0,2]);}return p;};
const straight=Array.from({length:3001},(_,i)=>[2*i,0,0,2]);
function skidpad(R){
  const d=flat(circle(R));let target=Math.sqrt(.3*9.81*R),best=0;
  d.speed=d.wheelSpeed=target;
  for(let i=0;i<120*300&&!d.finished;i++){
    target+=.1/120;
    d.tick(1/120,()=>{const v=d.speed,look=Math.max(8,.8*v),k=1/R+2*(-d.offset+look*(-d.relativeYaw-Math.atan2(d.lateral,Math.max(1,v))))/(look*look);
      return {steer:clamp((Math.atan(WB*k)+CAR.understeer*v*v*k)/lockAt(v),-1,1),throttle:clamp(.4+(target-v)*2,0,1)};});
    if(i>360&&(Math.abs(d.offset)>1||d.speed<target-2))break;
    if(i>360)best=Math.max(best,d.speed);
  }
  return best;
}
function brakeTest(v0,pedalIn,R=0){
  const d=flat(R?circle(R):straight);d.speed=d.wheelSpeed=v0;const s0=d.s;let t=0,abs=0,lock=0;
  while(d.speed>1&&t<15){
    d.tick(1/120,()=>R?{brake:pedalIn,steer:clamp((Math.atan(WB/R)+CAR.understeer*d.speed*d.speed/R)/lockAt(Math.max(1,d.speed))-d.offset*.3,-1,1)}:{brake:pedalIn});
    t+=1/120;if(d.pt.abs)abs+=1/120;lock=Math.max(lock,d.lockup||0);
  }
  return {t,dist:d.s-s0,decel:(v0-d.speed)/t,abs:abs/t,lock,off:d.offset};
}
function accelTest(){
  const d=flat(straight);let t=0;const marks={};
  while(t<40){d.tick(1/120,{throttle:1});t+=1/120;for(const k of [100,200])if(!marks[k]&&d.speed>=k/3.6)marks[k]=t;}
  return marks;
}
function modelCheck(){
  const out=[];
  out.push('| radius m | held speed m/s | lateral m/s² | CAR.lateral m/s² |','|---|---|---|---|');
  for(const R of [30,100,300]){const v=skidpad(R);out.push(`| ${R} | ${v.toFixed(1)} | ${(v*v/R).toFixed(2)} | ${table(CAR.lateral,v).toFixed(2)} |`);}
  const a=accelTest();
  // The drive table integrated the same way.
  let v=0,t=0,ta={};while(t<40){v+=table(CAR.drive,v)/120;t+=1/120;for(const k of [100,200])if(!ta[k]&&v>=k/3.6)ta[k]=t;}
  out.push('',`0-100 km/h ${a[100].toFixed(2)} s (CAR.drive ${ta[100].toFixed(2)} s), 0-200 km/h ${a[200].toFixed(2)} s (CAR.drive ${ta[200].toFixed(2)} s)`);
  out.push('','| stop | pedal | time s | distance m | mean decel m/s² | ABS active | max lockup |','|---|---|---|---|---|---|---|');
  for(const [v0,p,R] of [[30,1,0],[55,1,0],[55,.8,0],[55,.6,0],[25,1,120]]){
    const b=brakeTest(v0,p,R);
    out.push(`| ${v0} m/s${R?` in a ${R} m bend`:', straight'} | ${p} | ${b.t.toFixed(2)} | ${b.dist.toFixed(1)} | ${b.decel.toFixed(1)} | ${(100*b.abs).toFixed(0)}% | ${b.lock.toFixed(2)} |`);
  }
  return out.join('\n');
}

const trialsFor=name=>name==='keys-novice'?3*TRIALS:TRIALS,SHIFT=+(arg('--shift')??0),trace=+arg('--trace')||0,TRIALS=+(arg('--trials')??11);
const fmt=t=>t==null||!Number.isFinite(t)?'DNF':`${Math.floor(t/60)}:${(t%60).toFixed(1).padStart(4,'0')}`;
const medal=t=>t==null?'-':(TIERS.find(m=>t<=m.time)?.name??'none');
const median=a=>{const b=a.filter(Number.isFinite).sort((x,y)=>x-y);return b.length?b[(b.length-1)>>1]:null;};
const mean=a=>a.reduce((x,y)=>x+y,0)/Math.max(1,a.length);
// The model is chaotic near the limit: one cell is TRIALS runs from the
// grid nudged 0, 2, 4 ... cm sideways. A DNF counts as slower than any time.
// The novice is the most chaotic (its unassisted median moves 8:20-9:37
// with the start shifted 5-11 mm), so its cells get three times the laps.
function cell(name,assist,opts={}){
  const runs=[],TRIALS=trialsFor(name);
  for(let k=0;k<TRIALS;k++)runs.push(run(name,assist,{...opts,nudge:.02*k+SHIFT}));
  const pen=runs.map(r=>r.finished?r.pen:Infinity),raw=runs.map(r=>r.finished?r.time:Infinity);
  const sorted=pen.slice().sort((a,b)=>a-b);
  return {name,assist,fps:opts.fps??60,gearbox:opts.gearbox??'auto',runs,finished:runs.filter(r=>r.finished).length,
    raw:sorted.length?raw.slice().sort((a,b)=>a-b)[(TRIALS-1)>>1]:null,pen:sorted[(TRIALS-1)>>1],best:sorted[0],worst:sorted.at(-1),
    hits:mean(runs.map(r=>r.hits+r.recovered*20)),counted:runs.filter(r=>r.counted).length,kerbs:mean(runs.map(r=>r.kerbs)),
    dev:median(runs.map(r=>r.dev)),abs:mean(runs.map(r=>r.abs)),lock:Math.max(...runs.map(r=>r.lock)),
    active:mean(runs.map(r=>Math.max(r.helped,r.braked)))};
}
const rows=[];
const only=arg('--only'),just=arg('--assist');
for(const name of Object.keys(DRIVERS))if(!only||only.split(',').includes(name))for(const assist of Object.keys(ON))if(!just||just===assist)rows.push(cell(name,assist,{fps:+(arg('--fps')??60)}));
if(!only&&!just){
  // Frame rate: the same cells at 144 Hz (60 above).
  for(const [n,a] of [['ace','none'],['ace','both'],['keys-good','autoBrake'],['flat-out','autoBrake']])rows.push(cell(n,a,{fps:144}));
  rows.push(cell('ace','none',{gearbox:'manual'}));
}
const head='| driver | assists | fps | box | finished | raw (median) | penalised median | best–worst | medal (median) | penalty units | counted | kerbs | max dev m | ABS s | assist active |';
const lines=[head,head.replace(/[^|]+/g,'---')];
for(const r of rows)lines.push(`| ${r.name} | ${r.assist} | ${r.fps} | ${r.gearbox} | ${r.finished}/${r.runs.length} | ${fmt(r.raw)} | ${fmt(r.pen)} | ${fmt(r.best)}–${fmt(r.worst)} | ${medal(Number.isFinite(r.pen)?r.pen:null)} | ${r.hits.toFixed(1)} | ${r.counted}/${r.runs.length} | ${r.kerbs.toFixed(0)} | ${r.dev?.toFixed(1)} | ${r.abs.toFixed(1)} | ${(100*r.active).toFixed(0)}% |`);
const md=lines.join('\n');
console.log(`racing line: ${line.n} points, built in ${buildMs.toFixed(0)} ms; ${TRIALS} trials a cell`);
console.log(md);
const model=(only||just)&&!args.includes('--model')?'':modelCheck();
if(model)console.log('\nModel check (flat synthetic roads):\n'+model);
// Deltas against the same driver unassisted (median penalised, s).
const find=(n,a,fps=60,g='auto')=>rows.find(r=>r.name===n&&r.assist===a&&r.fps===fps&&r.gearbox===g);
const deltas=[];
for(const n of Object.keys(DRIVERS)){
  const base=find(n,'none');if(!base)continue;
  for(const a of ['autoBrake','steerHelp','both']){const r=find(n,a);if(r)deltas.push(`${n} ${a}: ${Number.isFinite(r.pen-base.pen)?(r.pen-base.pen).toFixed(1):'n/a'} s (best ${fmt(r.best)} vs ${fmt(base.best)})`);}
}
console.log('median penalised change against the same driver unassisted:\n'+deltas.join('\n'));
if(args.includes('--hits'))for(const r of rows)for(const x of r.runs)console.log(r.name,r.assist,r.fps,r.gearbox,'hits at',x.hitAt.join(' '));
const json=arg('--json');
if(json)writeFileSync(json,JSON.stringify(rows.map(({runs,...r})=>r),null,1));
const out=arg('--out');
if(out)writeFileSync(out,md+'\n\n'+deltas.join('\n')+'\n\n'+model+'\n');
