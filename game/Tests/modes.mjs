// Lane "modes" without a browser: landmark sectors and the board's thirds,
// predictions, stage medals cut from the medal recordings, leaderboard
// category rules, the daily draw, drift scoring and the results interface.
// Usage: node Tests/modes.mjs   (from game/)
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {timingPlan,sectorSpans,predict,sliceRecording,boardRules,daily,dailyRun,dayOf,RUNS,STAGES,DRIFT,runById} from '../Tools/modes.js';
import {DriftScore,formatPoints,LINK} from '../Tools/drift.js';
import {recordResult,readResults,currentStreak,RESULTS_KEY} from '../Tools/results.js';
import {Drive} from '../Tools/browser-drive.js';
import {Ghosts} from '../Tools/ghosts.js';

globalThis.atob??=s=>Buffer.from(s,'base64').toString('binary');
globalThis.btoa??=s=>Buffer.from(s,'binary').toString('base64');
globalThis.CustomEvent??=class extends Event{constructor(type,o){super(type);this.detail=o?.detail;}};
const course=JSON.parse(readFileSync(new URL('../Content/Course.json',import.meta.url),'utf8'));

// ---- Sectors and the board's thirds ----
const plan=timingPlan(course),span=course.finish-course.start;
assert.deepEqual(plan.gates,[2750,5375,7600,course.finish],'four landmark sectors ending at the finish');
assert.ok(plan.stations.every((s,i)=>!i||s>plan.stations[i-1]),'stations ascend');
assert.equal(plan.stations.length,6,'four gates and two thirds, the finish shared');
assert.deepEqual(plan.board.map(i=>plan.stations[i]),[course.start+span/3,course.start+span*2/3,course.finish],'the board still gets the thirds');
assert.deepEqual(plan.display.map(i=>plan.stations[i]),plan.gates);
const spans=sectorSpans(course);
assert.equal(spans[0].from,course.start);assert.equal(spans.at(-1).to,course.finish);
assert.ok(spans.every(s=>s.to-s.from>2000&&s.to-s.from<3100),'every sector is a two-to-three kilometre stage');
assert.equal(predict(80,1,[80,85,70,95]),80+85+70+95);
assert.equal(predict(80,1,[80,null,70,95]),null,'a missing best sector predicts nothing');
assert.equal(predict(300,4,[80,85,70,95]),null);
console.log('PASS landmark sectors, board thirds and predictions');

// ---- Recording cuts and stage medals ----
const line=[];for(let i=0;i<=100;i++)line.push(i,i,0,0,0,i*10);
const cut=sliceRecording(Float32Array.from(line),55,205);
assert.equal(cut.time,15);assert.equal(cut.samples[0],0);assert.equal(cut.samples[5],55);assert.equal(cut.samples.at(-1),205);
assert.equal(sliceRecording(Float32Array.from(line),55,2000),null,'a cut past the recording is refused');
const ghosts=new Ghosts(new Drive(course.points),null);
const fullTiers=ghosts.tiersFor(RUNS[0]).map(t=>t.time);
const stageTiers=STAGES.map((s,i)=>ghosts.tiersFor(RUNS[i+1]).map(t=>t.time));
for(const t of stageTiers)assert.ok(t.every((x,i)=>!i||x>t[i-1]),'stage medals get slower from author to bronze: '+t);
for(let m=0;m<4;m++){
 const sum=stageTiers.reduce((a,t)=>a+t[m],0);
 assert.ok(sum>=fullTiers[m]-1&&sum<fullTiers[m]+8,`stage ${['author','gold','silver','bronze'][m]} times add up to about the full medal: ${sum} vs ${fullTiers[m]}`);
}
ghosts.use(runById('stage-varkiza'));ghosts.sync(null,[]);
assert.equal(ghosts.reference.samples[0],0,'a stage ghost starts at zero on its line');
assert.equal(ghosts.reference.samples[5].toFixed(0),'2750');
ghosts.use(DRIFT);assert.equal(ghosts.reference,null,'drift races no ghost');
console.log('PASS stage medals',stageTiers.map(t=>t.join('/')).join('  '));

// ---- Leaderboard categories and the daily draw ----
const now=Date.parse('2026-12-15T12:00:00Z');
assert.equal(boardRules('full',now),null,'the full course keeps its own board');
assert.equal(boardRules('stage-varkiza',now).kind,'time');
assert.equal(boardRules('drift-lomvarda',now).kind,'points');
assert.equal(boardRules('drift-nowhere',now),null);
assert.ok(boardRules('daily-2026-12-14',now)&&boardRules('daily-2026-12-15',now));
assert.equal(boardRules('daily-2026-12-16',now),null,'tomorrow cannot be played early');
assert.equal(boardRules('daily-2026-12-13',now),null,'only yesterday and today');
assert.equal(boardRules('reverse',now).min,284750,'a full-length board keeps the original floor');
assert.equal(boardRules('drift-varkiza',now),null,'drift runs only on Lomvarda');
assert.deepEqual(daily('2026-12-15'),daily('2026-12-15'),'the draw is the same for everyone');
const draws=new Set(),lights=new Set();
for(let d=0;d<60;d++){const x=daily(dayOf(now+d*864e5));draws.add(x.run);lights.add(x.light);}
assert.ok(draws.size>=4&&lights.size===4,'sixty days draw most runs and every light');
const today=dailyRun(now);
assert.equal(today.category,'daily-2026-12-15');assert.equal(today.id,'daily');assert.ok(today.light);
assert.equal(runById('daily',now).store,today.category);
console.log('PASS categories and daily draw',today.base,today.light);

// ---- Drift ----
const halfWidth=()=>7;
const car={speed:20,lateral:0,offset:3.5,s:8000,contacts:0};
const d=new DriftScore();
const run=(seconds,set)=>{for(let i=0;i<seconds*60;i++){Object.assign(car,set);d.update(1/60,car,halfWidth);}};
run(1,{lateral:0});assert.equal(d.pending,0,'no points driving straight');
run(2,{lateral:20*Math.tan(30*Math.PI/180)});
const one=d.pending;assert.ok(one>400&&one<470,'two seconds at 30 degrees and 72 km/h earn about 432: '+one);
run(.5,{lateral:0});run(1,{lateral:8});
assert.equal(d.multiplier,1.5,'a drift within the link time joins the chain');
run(LINK+.2,{lateral:0});
assert.equal(d.chains,1);assert.ok(d.score>one*1.5,'the chain banks with its multiplier');
const banked=d.score;
run(1,{lateral:10});car.contacts=1;run(.1,{lateral:10});
assert.equal(d.lost,1);assert.equal(d.score,banked,'contact loses the open chain');
car.offset=6;run(1,{lateral:10});const near=d.pending;
d.lose();car.offset=0;run(1,{lateral:10});const far=d.pending;
assert.ok(near>far*1.3,'closer to the edge scores more: '+near+' vs '+far);
assert.equal(formatPoints(12480),'12 480');
console.log('PASS drift angle, speed, proximity, chains and contact');

// ---- Results interface ----
const box=new Map(),store={getItem:k=>box.get(k)??null,setItem:(k,v)=>box.set(k,String(v))};
const heard=[];const target=new EventTarget();target.addEventListener('athens:result',e=>heard.push(e.detail));
recordResult(store,{run:'full',category:'',date:1,time:341.2,counted:true,record:true,medal:'silver',sectors:[84,86,70,101.2],hits:2,light:'dusk'},{target});
recordResult(store,{run:'full',category:'',date:2,time:350,counted:false,record:false,medal:null,sectors:null,hits:40,light:'dusk'},{target});
recordResult(store,{run:'stage-ribas',category:'daily-2026-12-14',date:3,time:70,counted:true,record:true,medal:'gold'},{daily:'2026-12-14',target});
recordResult(store,{run:'stage-ribas',category:'daily-2026-12-15',date:4,time:69,counted:true,record:true,medal:'gold'},{daily:'2026-12-15',target});
const sum=readResults(store);
assert.deepEqual(sum.runs.full,{best:341.2,medal:'silver',count:2,last:2});
assert.equal(sum.daily.streak,2);assert.equal(heard.at(-1).streak,2);assert.equal(heard.length,4);
assert.equal(currentStreak(store,'2026-12-16'),2);assert.equal(currentStreak(store,'2026-12-17'),0,'a missed day ends the streak');
assert.ok(JSON.parse(box.get(RESULTS_KEY)).v===1);
console.log('PASS results summary, event and daily streak');

// ---- The reverse course meets the landmarks the other way round ----
{
 const {reverseCourse}=await import('../Tools/reverse.js');
 const back=reverseCourse(course),rs=sectorSpans(back);
 assert.deepEqual(rs.map(s=>s.name),['Lomvarda','Ribas','Varkiza','Limanakia']);
 assert.ok(Math.abs(back.finish-back.start-(course.finish-course.start))<1e-6,'the same 10.3 km between the gantries');
 assert.ok(rs.every((s,i)=>Math.abs((s.to-s.from)-(spans[3-i].to-spans[3-i].from))<1e-6),'mirrored sector lengths');
 assert.equal(timingPlan(back).stations.length,6);
 console.log('PASS reverse sectors',rs.map(s=>s.name).join(' › '));
}
