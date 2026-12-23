import assert from 'node:assert/strict';
import {diagnose} from '../Tools/leaderboard/diagnose.mjs';
import {gpuFamily,guessTier} from '../Tools/quality.js';
import {checkPerf} from '../Tools/leaderboard/perf.js';
for(const [name,family] of [['ANGLE (NVIDIA GeForce RTX 3060 Ti)','RTX 30'],['Apple M4 Pro','Apple M4'],['Adreno (TM) 730','Adreno 700'],['Apple GPU','Apple'],['ANGLE SwiftShader','software'],['driver string','unknown']])
 assert.equal(gpuFamily(name),family);
// guessTier also reads navigator: Node reports 2 cores inside a CPU quota, which is a weak device.
Object.defineProperty(globalThis,'navigator',{value:{hardwareConcurrency:2},configurable:true});
assert.deepEqual(guessTier('NVIDIA GeForce RTX 3060 Ti'),['low','limited device resources']);
Object.defineProperty(globalThis,'navigator',{value:{hardwareConcurrency:8},configurable:true});
assert.equal(guessTier('NVIDIA GeForce MX250')[0],'medium');
assert.equal(guessTier('NVIDIA GeForce RTX 3060 Ti')[0],'high');
assert.equal(guessTier('ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)')[0],'low');
assert.equal(guessTier('Apple M1 Pro')[0],'high');
assert.equal(guessTier('Apple M2')[0],'high');
for(const [wall,gpu,callback,expected] of [[24,20,8,'GPU pressure'],[28,10,23,'long callback'],[28,22,22,'mixed'],[34,8,8,'unattributed'],[30,null,5,'GPU timing unavailable'],[16,12,10,'60 fps budget met']])
 assert.equal(diagnose({wall,gpu,callback}),expected);
const {row,errors}=checkPerf({id:'0'.repeat(32),gpu:'secret',timing:{camera:'cockpit',wall:28.44,pass:'secret',gpu:22.2,callback:10},errs:[{message:'error',at:'secret'},{message:'private'}]}).value;
assert.equal(row.gpu,'unknown');
assert.equal(diagnose(JSON.parse(row.timing)),'GPU pressure');
assert.equal(JSON.stringify({row,errors}).includes('secret'),false);
assert.deepEqual(errors,[{message:'error',at:'',count:1}]);
console.log('PASS graphics families, pressure estimates, unavailable timers and telemetry redaction');

// Run just the reporter with a synthetic clock, without a browser or renderer.
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
const script=readFileSync('Tools/player.html','utf8').split('</style><script>')[1].split('</script>')[0]
 .replace("const perfUrl=''","const perfUrl='/play/api/perf'");
function reporter(nav={}){
 const posts=[],events={},pending=[];
 const page={
  document:{body:{dataset:{camera:'chase'}},documentElement:{hasAttribute:()=>false},addEventListener(){}},
  location:{protocol:'https:',pathname:'/play'},crypto,performance,TextEncoder,
  MutationObserver:class{observe(){}},screen:{width:1920,height:1080},matchMedia:()=>({matches:false}),
  navigator:{...nav,sendBeacon:(url,body)=>posts.push(JSON.parse(body))},
  console:{warn(){},error(){}},quality:{tier:'high',family:'RTX 30',auto:true,resolution:'auto'},
  clearTimeout(){},setTimeout:f=>pending.push(f),addEventListener:(name,f)=>events[name]??=f,
 };
 page.window=page;
 runInNewContext(script,page);
 return {page,events,posts};
}
for(const nav of [{globalPrivacyControl:true},{doNotTrack:'1'}]){
 const {page,events}=reporter(nav);
 assert.equal(page.report,undefined);assert.equal(events.error,undefined);
}
for(const profile of ['valid','mixed','disjoint','unsupported']){
 const {page,events,posts}=reporter();
 page.report('state',{state:'running',quality:'high'});
 const frame=i=>page.reportFrame(25*i,null,null,7,null,0,1920,1080,'day');
 frame(1);
 if(profile!=='unsupported')page.report('passStart',{});
 page.__passTimer={active:true};
 for(let i=2;i<=181;i++)frame(i);
 if(profile==='mixed')page.reportFrame(4550,null,null,7,null,1,1920,1080,'day');
 page.__passTimer.active=false;
 if(profile!=='unsupported')page.report('passes',{frames:180,disjoint:profile==='disjoint'?1:0,total:{mean:23},
  passes:{'main opaque':{mean:16},'shadow near':{mean:2}},camera:'chase',quality:'high',buffer:[1920,1080]});
 page.console.error('sensitive text');
 events.error({message:'sensitive text',lineno:44,colno:2});
 events.pagehide();
 assert.equal(posts.length,1);
 const out=posts[0];
 assert.equal(out.gpu,'RTX 30');
 assert.equal(JSON.stringify(out).includes('sensitive'),false);
 assert.equal(out.timing?.gpu,profile==='valid'?23:undefined);
 if(profile==='valid'){
  assert.equal(out.timing.pass,'main opaque');assert.equal(out.timing.wall,25);assert.equal(out.timing.callback,7);
 }
 if(profile==='unsupported')assert.equal(out.timing.wall,25);
}
console.log('PASS opt-outs, matched timing, mixed/disjoint rejection and safe error categories');

// A real M4 sample summed 262.6 ms of segmented queries in a 21.4 ms frame.
const impossible={wall:21.4,callback:4.8,gpu:262.6,pass:'main opaque',passMs:110};
assert.equal(diagnose(impossible),'GPU timing invalid');
const stored=JSON.parse(checkPerf({id:'1'.repeat(32),timing:impossible}).value.row.timing);
assert.equal(stored.gpu,null);
assert.equal(stored.pass,null);
assert.equal(stored.wall,21.4);
assert.equal(diagnose(stored),'GPU timing invalid');
assert.equal(diagnose({wall:25,gpu:23,passMs:29}),'GPU timing invalid');
assert.equal(diagnose({wall:25,rejected:'disjoint'}),'GPU timing disjoint');

// Exercise rAF boundaries, asynchronous results and disjoint reset without GL.
const {passTimer}=await import('../Tools/quality.js');
let starts=0,ends=0,disjoint=false;
const gl={
 getExtension:n=>n.startsWith('EXT_')?{GPU_DISJOINT_EXT:7}:null,
 getParameter:k=>k===7?disjoint:'GPU',
 QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,
 getQueryParameter:(_,k)=>k===1?true:12000000,
 createQuery:()=>({}),deleteQuery(){},beginQuery(){starts++},endQuery(){ends++},
};
const timer=passTimer({getContext:()=>gl},{});
const tick=async()=>{timer.frame(1);await Promise.resolve()};
timer.start(2,{wholeFrame:true});
await tick();await tick();await tick();
assert.equal(starts,2);assert.equal(ends,2);
assert.equal(timer.summary().total.mean,12);
disjoint=true;timer.start(1,{wholeFrame:true});await tick();await tick();
assert.equal(timer.disjoint,1);
disjoint=false;timer.start(1,{wholeFrame:true});await tick();await tick();
assert.equal(timer.disjoint,0);
assert.equal(timer.frames,1);
console.log('PASS whole-frame query lifetime, units, disjoint recovery and historical M4 rejection');

// ---- The log while driving: when it posts, what it keeps, what it says about a pause ----
function driveLog({kept,answer=()=>({ok:true,status:200}),online=true}={}){
 const store=new Map(kept?[['vouliagmeni.perf.kept',kept]]:[]),posts=[],beacons=[],timers=[],events={};
 let now=0;
 const page={
  document:{hidden:false,body:{dataset:{camera:'chase'}},documentElement:{hasAttribute:()=>false},addEventListener:(n,f)=>events[n]??=f},
  location:{protocol:'https:',pathname:'/play'},crypto,performance:{now:()=>now},TextEncoder,course:{start:241,finish:10548},
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  MutationObserver:class{observe(){}},PerformanceObserver:class{constructor(f){page.longTasks=list=>f({getEntries:()=>list});}observe(){}},
  screen:{width:1920,height:1080},matchMedia:()=>({matches:false}),
  navigator:{onLine:online,sendBeacon:(url,body)=>{beacons.push(JSON.parse(body));return true;}},
  fetch:async(url,{body})=>{posts.push(JSON.parse(body));return answer(posts.length);},
  console:{warn(){},error(){}},quality:{tier:'low',family:'Apple',auto:true,resolution:'auto'},
  clearTimeout(){},setTimeout:(f,ms)=>timers.push([now+ms,f]),addEventListener:(name,f)=>{if(name!=='focus'&&name!=='blur')events[name]??=f;},
 };
 page.window=page;runInNewContext(script,page);
 const info={programs:{length:100},memory:{geometries:50,textures:20}};
 const flush=async()=>{for(let i=0;i<timers.length;)if(timers[i][0]<=now)timers.splice(i,1)[0][1]();else i++;await new Promise(r=>setImmediate(r));};
 const at={station:241,kmh:118};
 const frame=(ms,{cpu=5,mode=1,work=0}={})=>{now+=ms;page.reportFrame(now,info,null,cpu,()=>at,mode,1280,720,'day',work);};
 const state=async(state,quality='low')=>{page.report('state',{state,quality});await flush();};
 return {page,store,posts,beacons,events,info,at,frame,state,flush,kept:()=>JSON.parse(JSON.parse(store.get('vouliagmeni.perf.kept')).body),
  start:async()=>{frame(16);await state('countdown');await state('running');},
  async drive(s,o){for(const end=now+s*1000;now<end;){frame(16.7,o);await flush();}}};
}
{
 const g=driveLog();await g.flush();
 assert.equal(g.kept().frames,0,'kept from the first moment');
 await g.start();assert.equal(g.posts.length,1,'the load post');
 await g.drive(12);assert.equal(g.posts.length,1);
 g.info.memory.textures+=2;g.at.station=2400;g.page.report('recover',{});
 g.frame(400,{cpu:20,work:1|2});                      // the picture stood still, our script did not
 g.page.longTasks([{startTime:g.page.performance.now()-390,duration:350}]);
 g.frame(16.7);g.frame(300,{cpu:290});await g.flush();
 await g.drive(20);
 assert.equal(g.posts.length,2,'one post after 30 s');
 const t=g.posts[1].timing;
 assert.equal(t.lines.length,1);assert.deepEqual(t.lines[0].slice(2,5),[400,0,1]);
 assert.equal(t.pauses.length,2);
 assert.deepEqual([t.pauses[0].ms,t.pauses[0].m,t.pauses[0].kmh,t.pauses[0].camera,t.pauses[0].cause,t.pauses[0].work,t.pauses[0].after,t.pauses[0].busy,t.pauses[0].made],
  [400,2200,118,'cockpit','upload',3,'recover',350,[0,0,2]]);
 assert.deepEqual([t.pauses[1].ms,t.pauses[1].cause,t.pauses[1].cpu],[300,'script',290]);
 assert.ok(t.uneven<1&&t.uneven>=0);
 g.frame(200,{cpu:4});await g.drive(1);
 // Uneven: every fourth frame takes twice as long.
 for(let i=0;i<3000;i++){g.frame(i%4?16.7:33.4);await g.flush();}
 g.page.report('state',{state:'paused',quality:'low'});await g.flush();
 const last=g.posts.at(-1).timing;
 assert.ok(last.uneven>10&&last.uneven<25,'uneven '+last.uneven);
 assert.equal(last.pauses[2].cause,'outside','a short script and an idle browser');
 // Menus send nothing; hidden sends the news once and removes what was kept.
 const n=g.posts.length;for(let i=0;i<4000;i++)g.frame(16.7);await g.flush();assert.equal(g.posts.length,n);
 g.page.report('state',{state:'running',quality:'low'});await g.drive(11);
 assert.ok(g.store.size);g.page.document.hidden=true;g.events.visibilitychange();
 assert.equal(g.beacons.length,1);assert.equal(g.store.size,0);
 g.events.pagehide();assert.equal(g.beacons.length,1,'nothing new, nothing sent');
 // Back after a minute away: no pause of a minute.
 g.page.document.hidden=false;g.frame(60000);g.frame(16.7);await g.drive(31);
 assert.ok(g.posts.at(-1).worstMs===400,'time away is not a pause');
}
{
 // A pause posts only if 10 s were driven since the last post; an error 5 s after it, wherever the player is, three times at most.
 const g=driveLog();await g.start();await g.drive(5);await g.state('paused');assert.equal(g.posts.length,1);
 await g.state('running');await g.drive(6);await g.state('paused');assert.equal(g.posts.length,2);
 await g.state('running');await g.drive(1.5);await g.state('paused');assert.equal(g.posts.length,2);
 for(let i=0;i<5;i++){
  g.page.report('error',{line:1,column:i});g.page.report('error',{line:2,column:i});g.frame(4000);await g.flush();
  assert.equal(g.posts.length,2+Math.min(3,i));g.frame(1100);await g.flush();assert.equal(g.posts.length,2+Math.min(3,i+1));
 }
}
{
 // An hour at the wheel: the cadence, the cap, the size, and what the last ones are kept for.
 const g=driveLog();await g.start();
 let longest=0;const minutes=[];
 for(let i=0;i<72000;i++){const n=g.posts.length;g.frame(i%50?50:120+i%977,{cpu:200,work:255});await g.flush();if(g.posts.length>n)minutes.push(Math.round(g.posts.at(-1).drivenS/30)/2);}
 for(const p of g.posts)longest=Math.max(longest,JSON.stringify(p).length);
 assert.ok(minutes[9]<5.6&&minutes[10]>=5.9&&minutes[10]<6.6,'every 30 s for 5 min, then every minute: '+minutes);
 assert.ok(minutes[23]-minutes[22]===2,'every 2 min after 15');
 assert.equal(g.posts.length,34);assert.ok(longest<=3800,'longest '+longest);
 assert.equal(g.posts.at(-1).timing.pauses.length,8);assert.equal(g.posts.at(-1).timing.lines.length,40);
 for(let i=0;i<9;i++){g.page.report('state',{state:i%2?'running':'paused',quality:'low'});g.events.pagehide();}
 assert.equal(g.beacons.length,6,'40 in all');
 console.log('PASS an hour of driving: '+g.posts.length+' posts, the longest '+longest+' bytes');
}
{
 // Killed: the next visit sends the kept summary once, under its own id, and then forgets it.
 const g=driveLog();await g.start();await g.drive(25);
 const kept=g.store.get('vouliagmeni.perf.kept'),id=g.kept().id;
 const next=driveLog({kept});await next.drive(3);
 const old=next.posts.filter(p=>p.id===id);
 assert.equal(old.length,1);assert.equal(old[0].timing.end,'killed');assert.ok(old[0].drivenS>=20);
 assert.ok(next.store.get('vouliagmeni.perf.kept').includes(id)===false);
 const stale=driveLog({kept:JSON.stringify({...JSON.parse(kept),t:Date.now()-8*864e5})});await stale.drive(3);
 assert.equal(stale.posts.filter(p=>p.id===id).length,0,'over a week old: only removed');
 const broken=driveLog({kept:'{nonsense'});await broken.start();assert.equal(broken.posts.length,1,'a broken entry harms nothing');
 // Without a network the last summary waits, and is not called killed.
 const off=driveLog({online:false});await off.start();await off.drive(12);off.events.pagehide();
 const later=driveLog({kept:off.store.get('vouliagmeni.perf.kept')});await later.drive(3);
 assert.ok(later.posts.some(p=>p.timing?.end==='unsent'));
}
{
 // One bad moment of the server does not silence the page, three in a row do. A refusal does at once.
 const refuse=(status,stop)=>({ok:false,status,json:async()=>({stop})});
 const once=driveLog({answer:n=>n===1?refuse(503):{ok:true,status:200}});await once.start();await once.drive(65);assert.equal(once.posts.length,3);
 const down=driveLog({answer:()=>refuse(503)});await down.start();await down.drive(200);assert.equal(down.posts.length,3);
 const full=driveLog({answer:()=>refuse(429,'day')});await full.start();await full.drive(65);
 assert.equal(full.posts.length,1);assert.equal(full.store.get('vouliagmeni.perf.off'),new Date().toISOString().slice(0,10));assert.equal(full.store.size,1);
}
{
 // The cost of a frame: well under 0.05 ms, and nothing thrown reaches the game.
 const g=driveLog();await g.start();
 const t0=performance.now();for(let i=0;i<200000;i++)g.frame(16.7);
 const each=(performance.now()-t0)/200000;
 assert.ok(each<.01,'ms a frame '+each);
 g.page.reportFrame(NaN,{get programs(){throw Error('x');}},null,5,()=>{throw Error('x');},1,1,1,'day',0);
 console.log('PASS cadence, pauses, killed pages, refusals; '+(each*1000).toFixed(2)+' µs a frame here');
}

// ---- The report in plain words ----
{
 const {report}=await import('../Tools/leaderboard/perf-words.mjs');
 const row=(id,timing,more)=>({...checkPerf({id:id.repeat(32),device:'phone',os:'ios',browser:'safari',gpu:'Apple',tier:'low',titleMs:9000,frameMs:4000,fpsMedian:58,fpsP5:50,worstMs:60,frames:9000,drivenS:192,distance:5400,timing,...more}).value.row,
  id:id.repeat(32),created:Date.UTC(2026,11,23,20),updated:Date.UTC(2026,11,23,20,4)});
 const rows=[row('a',{}),row('b',{uneven:18,pauses:[{ms:812,at:41.3,run:1,m:2300,kmh:118,camera:'cockpit',cause:'outside',cpu:14,busy:0,made:[0,0,0],work:5,after:'recover'}],lines:[[16.7,33.3,812,18,1,9]]},{fpsMedian:42,fpsP5:21,worstMs:812}),
  row('c',{end:'killed',late:3},{frames:0}),row('d',{pauses:[{ms:300,at:4,camera:'chase',cause:'shader'}]}),{...row('e'),timing:null}];
 for(const r of rows)r.timing=JSON.parse(r.timing||'null');
 const text=report(rows);
 assert.deepEqual([...text.matchAll(/^\d+\. .*id (.)/gm)].map(m=>m[1]).slice(0,2),['c','b'],'worst first');
 assert.match(text,/THE PAGE WAS KILLED on screen, before driving\. It was sent 3 h later/);
 assert.match(text,/812 ms at 2\.3 km, 118 km\/h, 41\.3 s after GO, driver's seat: not the game's code.*own code 14 ms; redrawing far shadow and door mirrors; just after a recovery/);
 assert.match(text,/18% came late/);assert.match(text,/0:00 60\/30 Low/);
 assert.equal(report([]),'');
 console.log('PASS the report in plain words');
}
