// Ways to drive the coast (lane "modes"): sectors at landmarks, the course's
// timing gates and the small pure helpers the menus, the timing and the
// leaderboard Worker share. No DOM here: Tools/leaderboard/worker.js imports it.
//
// Stations are Content/Course.json metres (start 241, finish 10548). The
// sector ends are places a driver sees (Content/street/*.json):
//   2750  the end of Limanakia, where the open coast road and its rock cuts begin
//   5375  Varkiza's signalised crossroads, where the dual carriageway starts
//   7600  the end of the Ribas median, past the Ribas junction and beach club
// Four sectors of 2.1 to 3.0 km, about 70 to 100 s each at medal pace.
import {TIERS} from './settings.js';

export const SECTORS=[
  {id:'limanakia',name:'Limanakia',to:2750},
  {id:'varkiza',name:'Varkiza',to:5375},
  {id:'ribas',name:'Ribas',to:7600},
  {id:'lomvarda',name:'Lomvarda',to:null},   // the finish
];

// The sector boundaries of a run from `from` to `to`, as cumulative gate
// stations (the last is the finish).
// The reversed route (Tools/reverse.js) meets the same landmarks in the
// opposite order, at stations measured from the other end.
export function sectorGates(course){
  if(course.reversed)return [...SECTORS.slice(0,-1).map(s=>course.length-s.to).reverse(),course.finish];
  return SECTORS.map(s=>s.to??course.finish);
}
export function sectorSpans(course){
  const gates=sectorGates(course),names=course.reversed?[...SECTORS].reverse():SECTORS;
  return gates.map((to,i)=>({...names[i],from:i?gates[i-1]:course.start,to}));
}

// Every station the full run stamps, in order: the sector gates and the two
// thirds the leaderboard has always stored (Tools/leaderboard/worker.js
// checkRun). `display[i]` is the index into `stations` of sector gate i,
// `board[j]` the index of third j (the finish is shared).
export function timingPlan(course){
  const span=course.finish-course.start;
  const gates=sectorGates(course);
  const thirds=[course.start+span/3,course.start+span*2/3,course.finish];
  const stations=[...new Set([...gates,...thirds])].sort((a,b)=>a-b);
  return {stations,display:gates.map(g=>stations.indexOf(g)),board:thirds.map(t=>stations.indexOf(t)),gates,thirds};
}

// The finish time if every remaining sector matches its best: the stamp at
// gate n (1-based) plus the best of sectors n+1 and on. Null when any is missing.
export function predict(stamp,n,bests){
  const remaining=bests?.slice(n);
  return remaining?.length&&remaining.length===bests.length-n&&remaining.every(Number.isFinite)
    ?remaining.reduce((sum,t)=>sum+t,stamp):null;
}

// Cumulative stamps to sector durations.
export const durations=splits=>splits.map((t,i)=>t-(i?splits[i-1]:0));

// ---- Runs and leaderboard categories ------------------------------------------------
// A run is one way to drive: the full course (the existing board, no
// category), a stage (one landmark sector from a rolling start), the reverse
// course, the day's challenge or a drift stage. Each has its own local
// records and, through `category`, its own board. Categories are additive:
// the full run posts exactly as before, with no category.
const COURSE={start:241,finish:10548};   // Content/Course.json
export const STAGES=sectorSpans(COURSE).map(s=>({...s,length:s.to-s.from}));
export const LIGHTS=['day','golden','dusk','night'];

// Best and worst plausible times by distance, for the Worker's checks:
// faster than 55 m/s (198 km/h) average or slower than 20 minutes is refused.
// A run over the whole course keeps the original board's floor (85% of the
// gold time, Tools/leaderboard/worker.js LIMITS.floorMs).
const fullFloor=Math.round(TIERS.find(t=>t.id==='gold').time*1000*.85);
const timeRule=length=>({kind:'time',min:Math.max(Math.round(length/55*1000),length>=COURSE.finish-COURSE.start?fullFloor:0),max:20*60*1000});
const pointsRule={kind:'points',min:1,max:5_000_000};

// UTC calendar day as YYYY-MM-DD.
export const dayOf=(now=Date.now())=>new Date(now).toISOString().slice(0,10);
// A small deterministic hash (FNV-1a) of a string, as an unsigned 32-bit integer.
export function hash32(text){
  let h=0x811c9dc5;
  for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193);}
  return h>>>0;
}
// The day's challenge: the same stage (or direction) and light for everyone
// on a UTC day. `runs` lists what can be drawn (the reverse course joins once it exists).
export const DAILY_RUNS=['full',...STAGES.map(s=>'stage-'+s.id)];
export function daily(day=dayOf(),runs=DAILY_RUNS){
  const h=hash32('athens-daily|'+day);
  return {day,category:'daily-'+day,run:runs[h%runs.length],light:LIGHTS[(h>>>8)%LIGHTS.length]};
}

// Length in metres of a run id ('full', 'stage-<id>', 'reverse').
export function runLength(run){
  if(run==='full'||run==='reverse')return COURSE.finish-COURSE.start;
  const stage=STAGES.find(s=>'stage-'+s.id===run);
  return stage?stage.length:null;
}

// The board rules for a category, or null for an unknown one. `now` bounds
// daily boards to UTC today and yesterday (a page left open over midnight):
// the draw is public, so a later day could be played early.
export function boardRules(category,now=Date.now()){
  if(typeof category!=='string'||category.length>40)return null;
  // The full course keeps its own board (no category).
  const length=category==='full'?null:runLength(category);
  if(length)return {...timeRule(length),category};
  let m=/^drift-([a-z]+)$/.exec(category);
  // Drift runs only on Lomvarda.
  if(m)return m[1]==='lomvarda'?{...pointsRule,category}:null;
  m=/^daily-(\d{4}-\d{2}-\d{2})$/.exec(category);
  if(m){
    const days=[-1,0].map(d=>dayOf(now+d*864e5));
    if(!days.includes(m[1]))return null;
    return {...timeRule(runLength(daily(m[1]).run)),category};
  }
  return null;
}

// ---- Runs --------------------------------------------------------------------------
// What the menus offer. `from`/`to` are the timed stations; a stage starts
// rolling (Tools/practice.js) and is timed from `from`.
export const FULL={id:'full',name:'Vouliagmeni Coast',from:COURSE.start,to:COURSE.finish};
export const RUNS=[FULL,...STAGES.map(s=>({id:'stage-'+s.id,name:s.name,from:s.from,to:s.to,stage:STAGES.indexOf(s)+1,category:'stage-'+s.id}))];
// Drift: points on the Lomvarda stage (the headland hairpins and the cape),
// its own board (kind points). Tools/drift.js scores it.
export const DRIFT={...RUNS[4],id:'drift',name:'Drift',store:'drift-lomvarda',category:'drift-lomvarda',drift:true};
RUNS.push(DRIFT);
// The course backwards: a page of its own (#reverse, Tools/play.js), timed
// over the same 10.3 km between the two gantries.
export const REVERSE={id:'reverse',name:'Reverse',store:'reverse',category:'reverse',reversed:true};
export const runById=(id,now=Date.now())=>id==='daily'?dailyRun(now):RUNS.find(r=>r.id===id)??null;
// The day's challenge as a run: the drawn run's road and medals, its own
// records and board for the day (`store`, `category`) and the drawn light.
export function dailyRun(now=Date.now()){
  const d=daily(dayOf(now)),base=RUNS.find(r=>r.id===d.run);
  return {...base,id:'daily',name:'Daily',base:base.id,store:d.category,category:d.category,light:d.light,day:d.day};
}

// A recording ([time, x, y, z, yaw, station] × n, Tools/ghost.js) cut to the
// stretch from `from` to `to` and re-timed to zero at `from`: the medal
// ghosts of a stage. Returns {time, samples} or null when it does not cover it.
export function sliceRecording(samples,from,to,width=6){
  const n=samples.length/width,station=i=>samples[i*width+5],time=i=>samples[i*width];
  const at=s=>{
    let i=0;while(i<n-1&&station(i+1)<s)i++;
    if(i>=n-1||station(i)>s)return null;
    const t=(s-station(i))/Math.max(1e-6,station(i+1)-station(i));
    return {i,t,time:time(i)+(time(i+1)-time(i))*t};
  };
  const a=at(from),b=at(to);
  if(!a||!b)return null;
  const rows=[];
  const lerp=(p,k,t)=>samples[p*width+k]+(samples[(p+1)*width+k]-samples[p*width+k])*t;
  const point=(p,t,clock)=>{rows.push(clock);for(let k=1;k<width;k++)rows.push(lerp(p,k,t));};
  point(a.i,a.t,0);
  for(let i=a.i+1;i<=b.i;i++)rows.push(time(i)-a.time,...samples.subarray(i*width+1,i*width+width));
  point(b.i,b.t,b.time-a.time);
  return {time:b.time-a.time,samples:Float32Array.from(rows)};
}
