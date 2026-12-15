import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Drive} from '../../game/Tools/browser-drive.js';

const straight=Array.from({length:501},(_,i)=>[5*i,0,0]);
function run(hz){
  const drive=new Drive(straight);
  for(let i=0;i<5*hz;i++)drive.tick(1/hz,{throttle:1});
  assert.ok(Math.abs(drive.speed-29.63)<.1,'Z4 speed after five seconds');
  const accelerated=drive.s;
  for(let i=0;i<3*hz;i++)drive.tick(1/hz,{brake:1});
  assert.equal(drive.speed,0);
  assert.ok(Math.abs(drive.s-accelerated-37.27)<.1,'braking distance');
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
// Weather lane: wet grip, DSC in the wet and puddles.
await import('./wet.mjs');
