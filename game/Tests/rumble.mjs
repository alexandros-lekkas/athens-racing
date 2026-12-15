import assert from 'node:assert/strict';
import {feelRumble} from '../Tools/rumble.js';
import {loadSettings} from '../Tools/settings.js';
// Each event lands on its own motor or trigger, scaled by Settings › Vibration.
const log=[];
const pad=effects=>({connected:true,vibrationActuator:{effects,playEffect:(type,e)=>{log.push({type,...e});return Promise.resolve();},reset:()=>{log.push({type:'reset'});return Promise.resolve();}}});
let list=[pad(['dual-rumble','trigger-rumble'])];
const r=feelRumble({pads:()=>list});
const base={speed:20,kerbs:0,gear:3,impact:{id:0,strength:0},surface:[0,0,0,0]};
const run=(p,seconds,level)=>{let o;for(let t=0;t<seconds;t+=1/60)o=r.update({...base,...p},1/60,level);return {...o};};
run({},.2);
assert.equal(log.length,0,'nothing happening, nothing sent');
let o=run({impact:{id:1,strength:.6}},.05);
assert.ok(o.strong>.5&&o.right===0&&o.left===0,'an impact is a body kick');
run({impact:{id:1,strength:.6}},1);
o=run({abs:1,absPulse:true},.05);
assert.ok(o.left>.6&&o.weak>.3&&o.right===0,'ABS pulses the left trigger and the weak motor');
assert.equal(log.at(-1).type,'trigger-rumble');
o=run({rearSlip:.9},.1);
assert.ok(o.right>.5&&o.left===0&&o.weak>.2,'wheelspin is in the right trigger');
o=run({kerbs:1,surface:[1,1,0,0]},.05);
assert.ok(o.strong>=.3,'kerb entry thumps the body');
o=run({gear:4},.01);
assert.ok(o.weak>=.25,'a gear change ticks');
o=run({scrape:.8},.1);
assert.ok(o.strong>.4,'a rail scrape grinds');
// Strength scales everything; zero sends nothing and stops the motors.
o=run({rearSlip:.9},.1,.5);
assert.ok(o.right>.25&&o.right<.45);
log.length=0;run({rearSlip:.9},.5,0);
assert.ok(log.every(e=>e.type==='reset'||e.strongMagnitude===0),'off is silent');
// Paused (dt 0): stop, and do not replay an impact that happened meanwhile.
r.update({...base,impact:{id:9,strength:1}},0);
o=run({impact:{id:9,strength:1}},.05);
assert.equal(o.strong,0,'an impact seen while paused never fires later');
// A pad without trigger motors gets plain dual rumble.
list=[pad(['dual-rumble'])];log.length=0;
run({abs:1,absPulse:true},.2);
assert.ok(log.length&&log.every(e=>e.type==='dual-rumble'&&!e.leftTrigger),'dual rumble only');
// No pad, no errors; old saved On/Off still read.
list=[];run({abs:1,absPulse:true},.2);
const saved=new Map([['vouliagmeni.settings.v1',JSON.stringify({vibration:0})]]);
assert.equal(loadSettings({getItem:k=>saved.get(k)}).vibration,0);
console.log('Rumble: body, drivetrain and trigger signals, strength, pause and pads without trigger motors passed');
