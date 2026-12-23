import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Drive} from '../../game/Tools/browser-drive.js';

const straight=Array.from({length:501},(_,i)=>[5*i,0,0]);
function run(hz){
  const drive=new Drive(straight);
  for(let i=0;i<5*hz;i++)drive.tick(1/hz,{throttle:1});
  // Was 29.63 +/- .1 m/s at 7130a255 (model only). The road tests that pin it, 0-100 in 4.3-4.7 s
  // and 100-0 in 32.3-34.4 m, are gated below; these two only catch a broken car early.
  assert.ok(drive.speed>28&&drive.speed<31,'Z4 speed after five seconds');
  const accelerated=drive.s;
  for(let i=0;i<3*hz;i++)drive.tick(1/hz,{brake:1});
  assert.equal(drive.speed,0);
  // Was 37.27 +/- .1 m.
  assert.ok(drive.s-accelerated>34.5&&drive.s-accelerated<40.5,'braking distance');
  return drive.s;
}
const distance=run(120);
for(const hz of [30,60,144])assert.ok(Math.abs(run(hz)-distance)<1e-6);
const course=JSON.parse(readFileSync(new URL("../../game/Content/Course.json",import.meta.url),"utf8"));
const coast=new Drive(course.points);
assert.equal(course.finish-course.start,10307);
assert.ok(coast.length>course.finish);
coast.s=course.start;
for(let i=0;i<180;i++)coast.tick(1/60,{throttle:1,steer:i===30?NaN:0});
assert.ok(coast.speed>15&&Number.isFinite(coast.pose().yaw));
console.log('PASS Z4 acceleration, braking, four frame rates and Vouliagmeni route');
// The road test against targets.json (wide gates) and the model's soundness.
const {load,roadTest}=await import('./manoeuvres.mjs'),{report,broken}=await import('./road-test.mjs'),{soundness,unsound,lapLine}=await import('./stability.mjs');
const model=await load(),road=roadTest(model,{quick:true}),sound=soundness(model);
console.log(report(road)+'\n'+sound.laps.map(lapLine).join('\n'));
assert.deepEqual([...broken(road),...unsound(sound)],[]);
console.log('PASS road test gates, frame rates, energy, small inputs, random driving, AI laps');
// Weather lane: wet grip, DSC in the wet and puddles.
await import('./wet.mjs');
// Rivals and player on one road, through changes of weather (a race without its drawn cars).
await import('../../game/Tests/race-grip.mjs');
