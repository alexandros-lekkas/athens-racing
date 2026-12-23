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
