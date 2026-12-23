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
// Loose ground feels different by kind; a sliding axle is felt where it slides.
const soil=k=>{const a=[],b=[];for(let i=0;i<120;i++){const q=run({surface:[k,k,k,k]},.01);a.push(q.strong);b.push(q.weak);}
  const mean=x=>x.reduce((s,v)=>s+v,0)/x.length;return {strong:mean(a),weak:mean(b),swing:Math.max(...a)-Math.min(...a)};};
run({scrape:0},1);
const [paving,gravel,sand,grass]=[2,3,4,5].map(soil);
assert.ok(gravel.swing>.08&&sand.swing<gravel.swing/2,'gravel spits, sand drags evenly');
assert.ok(sand.strong>grass.strong&&sand.weak<gravel.weak/2&&paving.strong<.05,'each at its own level');
run({},.3);
o=run({rearSlipAngle:-.4},.1);assert.ok(o.strong>.15&&o.weak<.05,'the tail sliding growls');
run({},.3);
o=run({frontSlipAngle:.4},.1);assert.ok(o.weak>.15&&o.strong<.05,'the nose washing out scrubs');
run({},.3);
o=run({frontSlipAngle:.08,rearSlipAngle:.08},.1);assert.ok(o.weak<.02&&o.strong<.02,'gripping corners are quiet');
// Standing water: a thump on the way in that fades, then a thin buzz while a tyre floats.
run({},.3);
o=run({puddle:.7},.03);assert.ok(o.strong>.5&&o.weak<.05,'a puddle thumps');
o=run({puddle:.7},1);assert.ok(o.strong<.05,'only on the way in');
o=run({puddle:.7,aquaplane:.8},.1);assert.ok(o.weak>.12&&o.weak<.3&&o.strong<.05,'floating buzzes lightly');
r.update({...base,puddle:.7},0);r.update({...base},0);r.update({...base,puddle:.7},0);
o=run({puddle:.7},.03);assert.ok(o.strong<.05,'a puddle met while paused never thumps later');
run({},.3);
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
