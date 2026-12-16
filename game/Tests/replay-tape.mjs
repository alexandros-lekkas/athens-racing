// Replay tape: round trip, size of a ten-minute run, recording cost, and
// rejection of malformed input. Pure Node, no browser.
//   node Tests/replay-tape.mjs
import assert from 'node:assert/strict';
import {Tape,encodeTape,decodeTape,CH,RATE,CUT,LIMITS,value,ghostSamples,toBase64,fromBase64,duration} from '../Tools/replay-tape.js';

// A road along x with gentle bends, and a car that drives it with some noise.
const road={at:s=>({x:s,y:30*Math.sin(s/400),z:0,yaw:Math.atan(30/400*Math.cos(s/400)),grade:0}),axleChord:s=>({z:2*Math.sin(s/900),pitch:.002*Math.cos(s/900)})};
function fakeDrive(){
  const d={...road,s:0,offset:4.8,clock:0,speed:0,wallPenalty:0,recoverPenalty:0,penaltyDue:0,
    impact:{id:0},damage:{serial:0,reset:0,events:Array.from({length:32},()=>({id:0})),lamp:new Uint8Array(4),mirror:new Uint8Array(2),crack:new Uint8Array(2),wobble:new Float32Array(4),loose:0,bonnet:0,steam:0},
    world:{eventSerial:0,events:Array.from({length:64},()=>({id:0})),markSerial:0,marks:Array.from({length:64},()=>({id:0})),bodies:[]}};
  return d;
}
let seed=7;const rnd=()=>((seed=(seed*16807)%2147483647)/2147483647);
function pose(d,t){
  const f=d.at(d.s),c=d.axleChord(d.s);
  return {s:d.s,x:f.x,y:f.y,z:c.z+.01*Math.sin(t*9),yaw:f.yaw+.03*Math.sin(t*.7),pitch:c.pitch+.004*Math.sin(t*3),groundPitch:0,groundRoll:.002*Math.sin(t*5),
    bodyPitch:.01*Math.sin(t*1.3),bodyRoll:.02*Math.sin(t*.9),axleUp:-.003,axlePitch:0,axleForward:0,groundLift:0,wheelLift:new Float64Array(4),
    steer:.05*Math.sin(t*.4)+.01*(rnd()-.5),speed:d.speed,rpm:3000+2000*Math.sin(t*.3),gear:3,handbrake:false,submerged:0,
    rearSlip:.02*rnd(),frontSlipAngle:.01*Math.sin(t),rearSlipAngle:.01*Math.sin(t*1.1),lockup:0,scrape:0,lateral:2*Math.sin(t*.4),yawRate:.1*Math.sin(t*.4),surface:new Uint8Array(4)};
}
function drive(seconds,fps=60,{jumpAt=-1}={}){
  const d=fakeDrive(),tape=new Tape();
  tape.begin(d,{course:'test',light:'golden'});
  let t=0,frameCost=0,hit=false;
  while(t<seconds){
    const dt=(1/fps)*(.8+.4*rnd());
    t+=dt;d.clock=t;d.speed=28+6*Math.sin(t/20);d.s+=d.speed*dt;d.offset=4.8+.6*Math.sin(t/7);
    if(jumpAt>0&&t>=jumpAt&&t-dt<jumpAt){d.s-=120;}
    if(t>=100&&!hit){hit=true;d.impact.id++;Object.assign(d.impact,{kind:'rail',material:'steel',strength:.5,dv:6,x:1,y:2,z:0});}
    const p=pose(d,t),a=performance.now();
    tape.frame(d,p,0,.7);
    frameCost+=performance.now()-a;
  }
  const result=tape.end(d,pose(d,t),{ms:Math.round(t*1000)});
  return {tape,result,frameCost,frames:Math.round(seconds*fps),d};
}

// Round trip.
{
  const {result}=drive(30);
  const bytes=await encodeTape(result);
  const back=await decodeTape(bytes);
  assert.equal(back.n,result.n);
  for(let k=0;k<result.ch.length;k++)assert.deepEqual([...back.ch[k]],[...result.ch[k]],'channel '+k);
  assert.deepEqual(back.events,result.events);
  assert.equal(back.meta.light,'golden');
  assert.ok(Math.abs(duration(back)-30)<.1,'duration '+duration(back));
  // Even 20 Hz sampling on physical time.
  const s=back.ch[CH.s];
  for(let i=1;i<back.n;i++)assert.ok(s[i]>=s[i-1],'monotonic s');
  assert.deepEqual(fromBase64(toBase64(bytes)),bytes);
  const g=ghostSamples(back,road);
  assert.equal(g.samples.length%6,0);
  for(let j=6;j<g.samples.length;j+=6)assert.ok(g.samples[j]>g.samples[j-6],'ghost time increases');
}

// Ten minutes: size and recording cost.
{
  const {result,frameCost,frames,tape}=drive(600);
  const bytes=await encodeTape(result);
  const per=frameCost/frames*1000;
  console.log(`10 min: ${result.n} samples, ${(bytes.length/1024).toFixed(1)} KB encoded, recorder ${(tape.data.byteLength/1024).toFixed(0)} KB buffer, ${per.toFixed(2)} µs/frame`);
  assert.ok(bytes.length<160*1024,'ten minutes under 160 KB: '+bytes.length);
  assert.ok(per<30,'recording under 30 µs a frame: '+per);
  assert.ok(result.n>=600*RATE+1&&result.n<=600*RATE+2,'one sample every 50 ms plus the line: '+result.n);
  assert.equal(result.events.filter(e=>e.type==='impact').length,1);
}

// A recover jump is marked and not blended.
{
  const {result}=drive(20,60,{jumpAt:10});
  const flags=result.ch[CH.flags];
  const cut=[...flags].findIndex(f=>f&CUT);
  assert.ok(cut>0,'cut flagged');
  assert.ok(value(result,CH.s,cut)<value(result,CH.s,cut-1),'jump back');
}

// Malformed input is refused.
{
  const {result}=drive(5);
  const bytes=await encodeTape(result);
  await assert.rejects(decodeTape(bytes.slice(0,bytes.length-3)));
  const bad=bytes.slice();bad[0]=0;
  await assert.rejects(decodeTape(bad),/magic/);
  await assert.rejects(decodeTape(new Uint8Array(LIMITS.maxBytes+1)),/size/);
  const flipped=bytes.slice();flipped[20]^=255;
  await assert.rejects(decodeTape(flipped));
}
// Past the cap (25 minutes of samples) the recorder stops, without hanging.
{
  const {result,tape}=drive(LIMITS.maxFrames/RATE+120,30);
  assert.equal(result,null,'an over-long run has no tape');
  assert.equal(tape.n,LIMITS.maxFrames,'recording stopped at the cap');
}
console.log('replay-tape ok');
