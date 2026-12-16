// The HUD is dirty when lookAround runs. Reading the layout on every frame
// can cost several milliseconds even when the mouse has never moved.
import assert from 'node:assert/strict';
import {lookAround} from '../Tools/look.js';

const events=new Map();
globalThis.addEventListener=(k,f)=>events.set(k,f);
globalThis.document={head:{append(){}},createElement:()=>({}),documentElement:{addEventListener(){}},body:{dataset:{}}};
let reads=0,resize,height=720;
const canvas={style:{},get clientWidth(){reads++;return 1280;},get clientHeight(){reads++;return height;}};
globalThis.ResizeObserver=class{
 constructor(cb){resize=cb;}
 observe(el){assert.equal(el,canvas);}
};
const look=lookAround(canvas);
const tick=()=>look.frame(1/60,1,true,false,false,0);
for(let i=0;i<120;i++)tick();
assert.equal(reads,2);
height=900;
resize();
tick();tick();
assert.equal(reads,4);
height=450;
events.get('resize')();
tick();tick();
assert.equal(reads,6);
console.log('PASS camera samples layout only at startup and resize');
