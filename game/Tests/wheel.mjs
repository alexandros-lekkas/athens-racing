import assert from 'node:assert/strict';
import {calibrate,readWheel,steerFrom,loadWheel,saveWheel,wheel,WHEEL_DEFAULTS} from '../Tools/wheel.js';
import {gamepadControls} from '../Tools/gamepad.js';
// Synthetic wheels only: no physical wheel was tested.
// A separate-pedal wheel (G29-like: pedals rest at +1, pressed -1) and a
// combined-axis wheel (one Y axis, gas up, brake down).
const make=(id,axes)=>({id,connected:true,mapping:'',index:0,axes:[...axes],buttons:Array.from({length:24},()=>({pressed:false,value:0}))});
function run(pad,moves){
  const c=calibrate(pad);
  c.feed(pad);assert.ok(c.next(),'centre');
  for(const [step,frames] of moves){
    assert.equal(c.state.step,step);
    assert.equal(c.next(),false,step+' waits for the movement');
    for(const f of frames){f(pad);c.feed(pad);}
    assert.ok(c.ready(),step+' ready');c.next();
  }
  return c.profile();
}
const g29=make('Logitech G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)',[0,1,1,0,0,1]);
const p=run(g29,[
  ['steer',[w=>w.axes[0]=-.4,w=>w.axes[0]=-1,w=>w.axes[0]=.3,w=>w.axes[0]=1,w=>w.axes[0]=0,w=>w.axes[3]=.05]],
  ['gas',[w=>w.axes[1]=0,w=>w.axes[1]=-1,w=>w.axes[1]=1]],
  ['brake',[w=>w.axes[2]=-1,w=>w.axes[2]=1]],
]);
assert.equal(p.steer.axis,0);assert.equal(p.gas.axis,1);assert.equal(p.brake.axis,2);assert.equal(p.combined,false);
const read=a=>{g29.axes=a;return {...readWheel(g29,p)};};
let r=read([0,1,1,0,0,1]);
assert.deepEqual(r,{steer:0,gas:0,brake:0},'at rest nothing');
r=read([.25,-1,1,0,0,1]);
assert.ok(Math.abs(r.steer-.25*900/450)<.03&&r.gas===1&&r.brake===0,'quarter turn of 900 is half lock at a 450 range');
r=read([-1,0,-.5,0,0,1]);
assert.equal(r.steer,-1,'past the range stays at full lock');
assert.ok(Math.abs(r.gas-.5)<.03&&Math.abs(r.brake-.75)<.03,'pedals scale through their travel');
// Range, dead zone and linearity.
assert.equal(steerFrom(.005,p),0,'inside the dead zone');
assert.ok(steerFrom(.1,{...p,linearity:2})<steerFrom(.1,p),'a curve softens the centre');
assert.ok(Math.abs(steerFrom(.5,{...p,range:900})-.5)<.02,'range = rotation is one to one');
// Combined pedals on one axis.
const combo=make('Generic USB Wheel',[0,0,0]);
const q=run(combo,[
  ['steer',[w=>w.axes[0]=-1,w=>w.axes[0]=1,w=>w.axes[0]=0]],
  ['gas',[w=>w.axes[1]=-1,w=>w.axes[1]=0]],
  ['brake',[w=>w.axes[1]=1,w=>w.axes[1]=0]],
]);
assert.equal(q.combined,true);
combo.axes=[0,-.6,0];assert.ok(Math.abs(readWheel(combo,q).gas-.59)<.03&&readWheel(combo,q).brake===0);
combo.axes=[0,.8,0];assert.ok(readWheel(combo,q).gas===0&&readWheel(combo,q).brake>.75);
// Saved per device, bad saves ignored, and the game drives with it alongside no pad.
const store=new Map(),storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
saveWheel({...p,range:12345},storage);
assert.equal(loadWheel(storage).range,WHEEL_DEFAULTS.range,'an unknown range falls back');
store.set('vouliagmeni.wheel.v1','{"id":1}');assert.equal(loadWheel(storage),null);
// A gas pedal still held into the brake step is never taken for the brake.
const held=make('Held Wheel',[0,1,1]);
const h=run(held,[
  ['steer',[w=>w.axes[0]=-1,w=>w.axes[0]=1,w=>w.axes[0]=0]],
  ['gas',[w=>w.axes[1]=-1]],
  ['brake',[w=>w.axes[1]=-.9,w=>w.axes[2]=-1,w=>w.axes[2]=1]],
]);
assert.equal(h.gas.axis,1);assert.equal(h.brake.axis,2,'the held gas axis is skipped');
// A save with a missing or non-numeric endpoint, or no pedal travel, is refused.
for(const bad of [{...p,gas:{...p.gas,full:'x'}},{...p,brake:{...p.brake,rest:p.brake.full}},{...p,steer:{...p.steer,left:null}}]){
  store.set('vouliagmeni.wheel.v1',JSON.stringify(bad));assert.equal(loadWheel(storage),null);
}
wheel.profile=p;
Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[g29]},configurable:true});
const controls=gamepadControls(new Set(),{pedals:'triggers'});
g29.axes=[.25,-1,1,0,0,1];
const c=controls();
assert.ok(c.steer>.4&&c.throttle===1&&c.brake===0&&c.active,'the game reads the wheel');
console.log('Wheel: calibration of separate and combined pedals, range, dead zones, curve, saves and game input passed (synthetic only)');
