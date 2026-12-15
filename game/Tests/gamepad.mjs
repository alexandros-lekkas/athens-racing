import assert from 'node:assert/strict';
import {gamepadControls,padLabels} from '../Tools/gamepad.js';
import {loadSettings,saveSettings} from '../Tools/settings.js';
import {bindings,assignButton,defaultBindings} from '../Tools/bindings.js';
import {buttonName} from '../Tools/gamepad.js';

const pad={connected:true,mapping:'standard',index:0,id:'Spartan Gear Mora 2',
  axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0,pressed:false}))};
Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[pad]},configurable:true});
const storage=new Map();
const store={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
const settings=loadSettings(store);
const read=gamepadControls(new Set(),settings);
assert.equal(settings.padReady,false);
assert.equal(padLabels(pad.id).A,'B');
assert.equal(padLabels(pad.id).B,'A');
assert.equal(padLabels('USB','switch').A,'B');
assert.equal(padLabels('Xbox').A,'A');
pad.buttons[7].value=1;
assert.equal(read().throttle,1);
Object.assign(settings,{pedals:'stick',padLabels:'switch',padReady:true});
saveSettings(settings,store);
assert.deepEqual(loadSettings(store),settings);
pad.axes=[.6,-.8,0,0];
const corner=read();
assert.ok(corner.steer>0&&corner.throttle>.7&&corner.throttle<1);
assert.equal(corner.brake,0);
pad.axes[1]=1;
assert.equal(read().brake,1);
assert.equal(read().throttle,0);
pad.axes=[.08,-.08,0,0];
assert.equal(read().active,false);
// Feel lane: rebound buttons drive, and their legends follow the layout.
Object.assign(settings,{pedals:'triggers'});
pad.axes=[0,0,0,0];
assignButton(bindings,'gas',0);   // gas on A; the parking brake takes RT
pad.buttons[7].value=0;pad.buttons[0].pressed=true;pad.buttons[0].value=1;
let c=read();
assert.equal(c.throttle,1,'A is the accelerator');
assert.equal(c.handbrake,false,'A no longer pulls the parking brake');
pad.buttons[0].pressed=false;pad.buttons[0].value=0;pad.buttons[7].value=1;pad.buttons[7].pressed=true;
c=read();
assert.equal(c.handbrake,true,'RT is now the parking brake');
assert.equal(c.throttle,0);
assert.equal(buttonName(bindings.pad.gas,padLabels('Xbox')),'A');
assert.equal(buttonName(bindings.pad.gas,padLabels('DualSense')),'×');
assert.equal(buttonName(bindings.pad.gas,padLabels(pad.id)),'B','Switch prints B at the bottom');
Object.assign(bindings,defaultBindings());
pad.buttons[7].value=0;pad.buttons[7].pressed=false;
// Throttle toggle: a squeeze latches, the brake lets go (only while running).
globalThis.document={body:{dataset:{trial:'running'}},hasFocus:()=>true,hidden:false};
settings.throttle='toggle';
const squeeze=v=>{pad.buttons[7].value=v;pad.buttons[7].pressed=v>.5;return read();};
assert.equal(squeeze(1).throttle,1);
assert.equal(squeeze(0).throttle,1,'latched after letting go');
pad.buttons[6].value=1;squeeze(0);pad.buttons[6].value=0;
assert.equal(squeeze(0).throttle,0,'the brake unlatches');
settings.throttle='hold';delete globalThis.document;
console.log('Controller layouts, saved choices and combined steering/pedals plus rebound buttons, printed legends and throttle toggle passed');
