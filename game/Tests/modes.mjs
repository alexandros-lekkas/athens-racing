// Lane "modes" without a browser: landmark sectors and the board's thirds,
// predictions, the player-only ghosts, leaderboard
// category rules, the daily draw, drift scoring and the results interface.
// Usage: node Tests/modes.mjs   (from game/)
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {timingPlan,sectorSpans,predict,boardRules,daily,dailyRun,dayOf,STAGES,DRIFT,runById} from '../Tools/modes.js';
import {DriftScore,formatPoints,LINK} from '../Tools/drift.js';
import {recordResult,readResults,RESULTS_KEY} from '../Tools/results.js';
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

// ---- Ghosts: the player's own runs only ----
{
 const box=new Map([['vouliagmeni.lomvarda.ghost.v1.choice','next']]);
 const mem={getItem:k=>box.get(k)??null,setItem:(k,v)=>box.set(k,String(v)),removeItem:k=>box.delete(k),get length(){return box.size;},key:i=>[...box.keys()][i]};
 const ghosts=new Ghosts(new Drive(course.points),mem);
 assert.deepEqual(ghosts.row.options,['Best','Last','Off'],'no medal ghost to choose');
 assert.equal(ghosts.kind,'best','a stored medal-ghost choice falls back to the best run');
 assert.equal(ghosts.reference,null,'no best yet: no ghost');
 assert.throws(()=>ghosts.choose('Next medal'),RangeError);
 ghosts.use(runById('stage-varkiza'));ghosts.sync(null,[]);
 assert.equal(ghosts.kind,'best');assert.equal(ghosts.reference,null,'a stage with no best has no ghost');
 ghosts.use(DRIFT);assert.equal(ghosts.reference,null,'drift races no ghost');
}
console.log('PASS ghosts: best, last or off');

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
// A summary stored by an older build (medals, the daily streak) reads and updates without error.
box.set(RESULTS_KEY,JSON.stringify({v:1,runs:{full:{best:345,medal:'silver',count:1,last:0}},daily:{streak:3,longest:5,last:'2026-12-13'}}));
recordResult(store,{run:'full',category:'',date:1,time:341.2,counted:true,record:true,sectors:[84,86,70,101.2],hits:2,light:'dusk'},{target});
recordResult(store,{run:'full',category:'',date:2,time:350,counted:false,record:false,sectors:null,hits:40,light:'dusk'},{target});
recordResult(store,{run:'stage-ribas',category:'daily-2026-12-14',date:3,time:70,counted:true,record:true},{daily:'2026-12-14',target});
recordResult(store,{run:'stage-ribas',category:'daily-2026-12-15',date:4,time:69,counted:true,record:true},{daily:'2026-12-15',target});
const sum=readResults(store);
assert.equal(sum.runs.full.best,341.2);assert.equal(sum.runs.full.count,3);assert.equal(sum.runs.full.last,2);
assert.equal(sum.runs['daily-2026-12-15'].best,69);assert.equal(heard.length,4);
assert.ok(heard.every(d=>!('medal' in d)&&!('streak' in d)),'no medal or streak in the event');
assert.ok(JSON.parse(box.get(RESULTS_KEY)).v===1);
console.log('PASS results summary and event');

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
