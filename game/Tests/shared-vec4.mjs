// Exercise the packed Three setter against a recording context without a browser.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Vector4} from 'three';
import {adaptRenderer} from '../Tools/instanced-fallback.mjs';
import {shareVec4} from '../Tools/shared-vec4.js';

const src=adaptRenderer(readFileSync(new URL('../node_modules/three/build/three.module.js',import.meta.url),'utf8'));
const setter=src.slice(src.indexOf('let sharedPass = 0;'),src.indexOf('// Array of matrices (from flat array'));
const {draw,next}=new Function('flatten',setter+'\nreturn {draw:setValueV4fArray,next:()=>sharedPass++}')(v=>v);
const values=[new Vector4(1,2,3,4),new Vector4(5,6,7,8)];
shareVec4(values);
const calls=[],gl={uniform4fv(addr,v,start=0,n=v.length){calls.push([addr,...v.slice(start,start+n)]);}};
const sky={addr:1,size:2},short={addr:2,size:1};
for(let i=0;i<150;i++)draw.call(sky,gl,values.slice());
draw.call(short,gl,values);
next();
draw.call(sky,gl,values);
assert.deepEqual(calls,[[1,1,2,3,4,5,6,7,8],[2,1,2,3,4]]);
values[1].w=9;
next();
draw.call(sky,gl,values);
assert.equal(calls.length,3);
assert.equal(calls.at(-1).at(-1),9);
draw.call(sky,gl,new Float32Array(8));
draw.call(sky,gl,values);
assert.equal(calls.length,5);
assert.equal(calls.at(-1).at(-1),9);
console.log('PASS per-program vec4 snapshots, changes, shorter active arrays and source swaps');

// Switch programs, swap light states and simulate a custom uniform on a
// shared program. Every new pass must see the latest in-place matrix.
const matrixSetter=src.slice(src.indexOf('function setValueM4Array('),src.indexOf('// Array of integer / boolean',src.indexOf('function setValueM4Array(')));
const matrix=new Function('flatten','let sharedPass = 0;'+matrixSetter+'\nreturn {draw:setValueM4Array,next:()=>sharedPass++}')(v=>v);
const shadow=Object.assign([1],{sharedShadowMatrices:true}),other=Object.assign([2],{sharedShadowMatrices:true});
const records=[],context={uniformMatrix4fv(a,t,v){records.push([a,v[0]]);}};
const p={addr:1,size:1},q={addr:2,size:1};
for(let i=0;i<125;i++)matrix.draw.call(i%2?p:q,context,shadow);
assert.deepEqual(records,[[2,1],[1,1]]);
shadow[0]=3;
matrix.next();
for(const v of [shadow,other,[4],[4],shadow])matrix.draw.call(p,context,v);
assert.deepEqual(records.slice(2),[[1,3],[1,2],[1,4],[1,4],[1,3]]);
console.log('PASS shadow matrices upload once per program, pass and light state');
