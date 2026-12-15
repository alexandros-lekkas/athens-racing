import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';
import {holdManual} from '../Tools/gearbox.js';
// Manual sequential (Settings › Driving › Gearbox): the selector held in M.
// The car holds the gear on the limiter, shifts only on a paddle, and drops
// back down by itself only when the engine would labour.
const straight=Array.from({length:801},(_,i)=>[5*i,0,0]);
const drive=new Drive(straight);
const manual=()=>holdManual(drive);
let pose,limited=0;
for(let i=0;i<6*60;i++){manual();drive.tick(1/60,{throttle:1});pose=drive.pose();if(pose.limiter)limited++;}
assert.equal(pose.gear,1,'held in first');
assert.ok(limited>30,'bounces on the limiter in first ('+limited+' frames)');
assert.ok(pose.shiftLights>=.99,'shift light full on the limiter');
const pull=k=>{for(const on of [true,false])for(let i=0;i<6;i++){manual();drive.tick(1/60,{throttle:1,[k]:on});}};
pull('shiftUp');for(let i=0;i<30;i++){manual();drive.tick(1/60,{throttle:1});}
assert.equal(drive.pose().gear,2,'one paddle pull, one gear');
pull('shiftUp');pull('shiftUp');for(let i=0;i<30;i++){manual();drive.tick(1/60,{throttle:1});}
assert.equal(drive.pose().gear,4);
// Downshift that would over-rev is refused.
const before=drive.pose().gear;
for(let i=0;i<4;i++)pull('shiftDown');
for(let i=0;i<30;i++){manual();drive.tick(1/60,{throttle:1});}
assert.ok(drive.pose().gear>=2&&drive.pose().gear<=before,'downshifts stop short of the limiter');
assert.ok(drive.pose().rpm<=7100);
// Braking to a stop drops to first by itself.
for(let i=0;i<12*60;i++){manual();drive.tick(1/60,{brake:1});}
assert.equal(drive.speed,0);
assert.equal(drive.pose().gear,1,'first at rest');
assert.equal(drive.pose().selector,'M');
// Automatic is untouched: the same throttle upshifts by itself.
const auto=new Drive(straight);
for(let i=0;i<6*60;i++)auto.tick(1/60,{throttle:1});
assert.ok(auto.pose().gear>=3&&auto.pose().selector==='D');
console.log('Manual gearbox: limiter hold, paddle shifts, refused over-rev, first at rest, automatic unchanged passed');
