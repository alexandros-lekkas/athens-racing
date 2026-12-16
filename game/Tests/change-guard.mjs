// Graphics and Resolution changes that the GPU cannot take are undone (Tools/change-guard.js),
// and no Resolution asks for more pixels than MAX_PIXELS. Without a browser or WebGL.
import assert from 'node:assert/strict';
import {qualityControl,MAX_PIXELS} from '../Tools/quality.js';
import {SETTLE,forgetRecovery} from '../Tools/change-guard.js';

const storage=new Map(),page=new EventTarget(),frames=[],timers=[],notes=[];
Object.assign(globalThis,{
 window:globalThis,location:{hash:'',pathname:'/play'},devicePixelRatio:2,
 document:{body:{dataset:{ready:'1'},append(){}},getElementById:()=>({style:{},set textContent(t){notes.push(t);}}),createElement:()=>({style:{},setAttribute(){}})},
 localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
 addEventListener:page.addEventListener.bind(page),dispatchEvent:page.dispatchEvent.bind(page),
 requestAnimationFrame:f=>frames.push(f),
 setTimeout:(f,ms)=>{timers.push([f,ms]);return timers.length;},clearTimeout(){},
});
Object.defineProperty(globalThis,'navigator',{value:{userAgent:'Macintosh',userAgentData:{mobile:false}},configurable:true});
const SETTINGS='vouliagmeni.settings.v1';
let error=0;
const undone=[];page.addEventListener('settingsundo',e=>undone.push(e.detail));
function start(){
 forgetRecovery();
 const canvas=new EventTarget();
 const gl={OUT_OF_MEMORY:0x505,MAX_VIEWPORT_DIMS:1,MAX_RENDERBUFFER_SIZE:2,getExtension:()=>null,
  getParameter:k=>k===1?[16384,16384]:k===2?16384:'Apple M4 Pro',getError:()=>error};
 const q=qualityControl({domElement:canvas,getContext:()=>gl},false);
 return {q,canvas};
}
const lose=canvas=>{const e=new Event('webglcontextlost',{cancelable:true});canvas.dispatchEvent(e);return e.defaultPrevented;};
const runFrames=()=>{while(frames.length)frames.shift()(0);};
const saved=()=>JSON.parse(storage.get(SETTINGS));

// High chosen in Settings; Settings saves Medium, then the context goes during the change.
storage.set(SETTINGS,JSON.stringify({quality:'high',resolution:'auto'}));
let {q,canvas}=start();
assert.equal(q.tier,'high');
storage.set(SETTINGS,JSON.stringify({quality:'medium',resolution:'auto'}));
q.set('medium',{save:false});
assert.equal(JSON.parse(storage.get('vouliagmeni.change')).tier.to,'medium');
assert.equal(lose(canvas),true,'the guard asks for the context back');
assert.equal(q.tier,'high');
assert.equal(saved().quality,'high');
assert.deepEqual(JSON.parse(storage.get('vouliagmeni.failedTiers')),['medium']);
assert.equal(storage.get('vouliagmeni.change'),undefined);
assert.equal(notes.at(-1),'Medium lost the graphics context · back to High');
assert.deepEqual(undone.at(-1),{quality:'high'},'Settings copy in trial.js is told');
// Outside a change a lost context is left to the context guard.
assert.equal(lose(canvas),false);

// OUT_OF_MEMORY on a frame after the change undoes it too.
storage.clear();
({q,canvas}=start());
q.set('low',{save:false});
error=0x505;runFrames();error=0;
assert.equal(q.tier,'high');
assert.match(notes.at(-1),/^Low ran out of graphics memory · back to High$/);
// Auto never starts on a tier that failed here.
storage.set('vouliagmeni.failedTiers',JSON.stringify(['high']));
assert.equal(start().q.tier,'medium');
storage.clear();

// The page died during a change: the next start undoes it before choosing.
storage.set(SETTINGS,JSON.stringify({quality:'medium',resolution:'auto'}));
storage.set('vouliagmeni.change',JSON.stringify({tier:{kind:'tier',from:'low',to:'medium',saved:'low'}}));
notes.length=0;
({q}=start());
assert.equal(q.tier,'low');
assert.equal(saved().quality,'low');
assert.equal(notes.at(-1),'Medium stopped the page · back to Low');
// A settled change, or a normal reload, leaves nothing behind.
q.set('medium',{save:false});
assert.ok(storage.get('vouliagmeni.change'));
page.dispatchEvent(new Event('pagehide'));
assert.equal(storage.get('vouliagmeni.change'),undefined);
q.set('low',{save:false});
const settle=timers.findLast(([,ms])=>ms===SETTLE)[0];settle();
assert.equal(storage.get('vouliagmeni.change'),undefined);

// Auto's own drop to a lighter tier is not guarded.
storage.clear();
({q,canvas}=start());
q.apply('medium');
assert.equal(storage.get('vouliagmeni.change'),undefined);
assert.equal(lose(canvas),false);
// A tier and a resolution change in one window are both undone, each to where it started.
storage.clear();
({q,canvas}=start());
q.set('low',{save:false});q.set('medium',{save:false});q.setResolution('720');
assert.equal(lose(canvas),true);
assert.equal(q.tier,'high');assert.equal(q.resolution,'auto');
assert.equal(notes.at(-1),'Medium lost the graphics context · back to High · 720p lost the graphics context · back to Auto resolution');

// Resolution: Native on a 16-inch Retina window, then a lost context.
storage.clear();
({q,canvas}=start());
const pixels=(w,h)=>{const r=q.pixelRatio(w,h);return Math.floor(w*r)*Math.floor(h*r)/1e6;};
storage.set(SETTINGS,JSON.stringify({quality:'high',resolution:'native'}));
q.setResolution('native');
assert.ok(pixels(1728,1117)<=MAX_PIXELS+.01,'native is capped: '+pixels(1728,1117));
assert.ok(pixels(1512,982)<=MAX_PIXELS+.01);
q.setResolution('1440');
assert.ok(pixels(2560,1440)<=MAX_PIXELS+.01);
assert.equal(lose(canvas),true);
// Both steps fell in one window: back to where the first started.
assert.equal(q.resolution,'auto');
assert.equal(saved().resolution,'auto');
assert.equal(notes.at(-1),'1440p lost the graphics context · back to Auto resolution');
console.log('PASS undo on lost context and OUT_OF_MEMORY, recovery after a dead page, failed tiers skipped by Auto, pixel budget');
