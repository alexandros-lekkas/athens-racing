import assert from 'node:assert/strict';
import {frameWindow,lowerGraphics} from '../Tools/slow-frames.js';

const sample=frameWindow();
let now=0;
function drive(frames,ms){
 let result;
 for(let i=0;i<frames;i++)result=sample(now+=ms,true)??result;
 return result;
}
sample(now,true);
assert.equal(drive(199,50),undefined);
assert.equal(drive(1,50),20);
assert.equal(drive(120,50),undefined);
sample(now,false);
assert.equal(drive(160,50),undefined);
assert.equal(drive(120,16),undefined);
assert.equal(drive(150,50),undefined);
assert.equal(drive(1,5000),undefined);
assert.equal(drive(180,50),undefined);
assert.equal(drive(20,50),20);
assert.deepEqual(lowerGraphics('low',720),{tier:'potato',height:540});
assert.deepEqual(lowerGraphics('potato',480),{tier:'potato',height:360});
assert.equal(lowerGraphics('potato',360),undefined);
console.log('PASS slow windows, pause, recovery and graphics floor');
