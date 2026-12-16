// How often the host's result checks flag an honest run, and how often they catch a cheat.
// Simulated drivers report their road distance 20 times a second through a lossy link.
// Usage: node Tests/room-checks.mjs [--runs=N]   (prints rates; asserts loose ceilings)
import assert from 'node:assert/strict';
import {roomChecks} from '../Tools/room-checks.js';
const C={start:241,finish:10548};
const N=+(process.argv.find(a=>a.startsWith('--runs='))?.slice(7)??300);
let seed=99;const rand=()=>((seed=(seed*16807)%2147483647)-1)/2147483646;
// One run: returns the flag for the reported time.
function run({cheat=null,takeover=false}={}){
  const checks=roomChecks(C),go=1e6;checks.reset(go);
  const pace=24+rand()*14,loss=rand()*.3,burst=rand()<.5;
  const pauseAt=rand()<.4?C.start+rand()*9000:Infinity,pauseFor=5+rand()*60;
  const crashAt=rand()<.5?C.start+rand()*9000:Infinity; // stop, then a tow back 30 m
  const seenFrom=takeover?go+(60+rand()*200)*1000:go;
  let s=C.start,t=go,driven=0,paused=0,stopped=0,bad=false,cheated=false;
  let checksNow=takeover?null:checks;
  while(s<C.finish){
    t+=50;
    if(s>=pauseAt&&paused<pauseFor){paused+=.05;}               // paused: car and clock frozen
    else if(s>=crashAt&&stopped<4){stopped+=.05;driven+=.05;if(stopped>=4)s-=30;} // stuck, then towed
    else{
      const v=pace*(.7+.3*Math.sin(s/400));s+=v*.05;driven+=.05;
      if(cheat?.startsWith('skip')&&!cheated&&s>4000){s+=+cheat.slice(4);cheated=true;}
    }
    if(takeover&&!checksNow&&t>=seenFrom){checksNow=roomChecks(C);checksNow.reset(go);}
    bad=burst?(bad?rand()>.25:rand()<.04):false;
    if(checksNow&&rand()>(bad?.85:loss))checksNow.observe('x',s,t);
  }
  let time=driven+(stopped?10:0);  // a tow's time charge is in the reported time
  if(cheat?.startsWith('shave'))time*=1-cheat.slice(5)/100;
  if(cheat==='fast')time=120;
  return (checksNow??checks).judge('x',time,t);
}
const rate=(n,f)=>{let k=0;for(let i=0;i<n;i++)if(f())k++;return k/n;};
const out={
  honest:rate(N,()=>run()!==null),
  honestAfterTakeover:rate(N,()=>run({takeover:true})!==null),
  caughtShave10:rate(N,()=>run({cheat:'shave10'})!==null),
  caughtShave5:rate(N,()=>run({cheat:'shave5'})!==null),
  caughtShave3:rate(N,()=>run({cheat:'shave3'})!==null),
  caughtTeleport400m:rate(N,()=>run({cheat:'skip400'})!==null),
  caughtSkip100m:rate(N,()=>run({cheat:'skip100'})!==null),
  caughtTooFast:rate(N,()=>run({cheat:'fast'})!==null)
};
console.log(JSON.stringify(out));
assert.ok(out.honest<=.01,'honest runs are almost never flagged');
assert.ok(out.honestAfterTakeover<=.01,'a mid-race host takeover does not flag honest runs');
assert.ok(out.caughtTooFast===1,'impossible times are always flagged');
assert.ok(out.caughtTeleport400m>=.95,'a 400 m skip is caught');
assert.ok(out.caughtShave10>=.9,'a 10% shaved time is caught');
console.log('PASS result checks: honest runs, takeover, shaved time, skipped course, impossible time');
// Review finding 2: finishes the host never saw driven.
{
  const go=2e6,C2={start:241,finish:10548};
  const grid=roomChecks(C2);grid.reset(null);
  assert.ok(grid.judge('g',140,go-1000),'a finish posted on the grid, before the start, is flagged');
  const silent=roomChecks(C2);silent.reset(go);
  assert.equal(silent.judge('s',140,go+141000),'distance','a finish with no positions at all is flagged');
  const stride=roomChecks(C2);stride.reset(go);
  let s=C2.start,t=go;while(s<C2.finish){t+=50;s+=34;stride.observe('x',s,t);}
  assert.equal(stride.judge('x',(t-go)/1000+140,t),'distance','34 m every 50 ms (680 m/s) is a skip');
  const short=roomChecks(C2);short.reset(go);
  s=C2.start;t=go;while(s<C2.start+3000){t+=50;s+=1.5;short.observe('y',s,t);}
  assert.equal(short.judge('y',300,t),'distance','a finish claimed 7 km before the line is flagged');
  console.log('PASS grid finish, no positions, impossible stride, finish far from the line');
}
