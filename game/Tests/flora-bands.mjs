// Exercise shader registrations without WebGL. Count writes, not elapsed time.
import assert from 'node:assert/strict';
import * as T from 'three';
import {cullWorld,TIERS} from '../Tools/quality.js';

const scene=new T.Scene(),road=new T.Group(),lod=new T.LOD();
scene.add(road);
road.add(lod);
let writes=0,chunkWrites=0,change;
class Band extends T.Vector4{
 set(...args){writes++;return super.set(...args);}
}
const bands=Array.from({length:100},()=>new Band(10,20,100,200));
lod.chunks=bands.map((v,i)=>{
 const material=new T.MeshStandardMaterial();
 material.onBeforeCompile=s=>{s.uniforms.floraBand={value:s.variant??[v]};};
 const band=new Proxy([i?10:-1,200],{
  set(target,key,value){chunkWrites++;return Reflect.set(target,key,value);}
 });
 return {mesh:{material,geometry:{},instanceCount:0},band};
});
cullWorld({scene,road,renderer:{shadowMap:{}},control:{
 settings:TIERS.low,onChange(fn){change=fn;}
}});
chunkWrites=0;
function compile({mesh}){mesh.material.onBeforeCompile({uniforms:{}});}
lod.chunks.forEach(compile);
assert.equal(writes,100);
assert.equal(chunkWrites,0);

// A variant may reuse the same array or wrap shared vectors in a new one.
const chunk=lod.chunks[0],fresh=new Band(10,20,1e6,1e6+1),never=new Band(1e6,1e6,0,0);
const shared=[bands[0],fresh,never];
compile(chunk);
for(let i=0;i<2;i++)chunk.mesh.material.onBeforeCompile({uniforms:{},variant:shared});
assert.equal(writes,101);
assert.equal(chunkWrites,0);
function check(tier){
 const k=tier.flora.reach;
 for(const v of bands)assert.deepEqual(v.toArray(),[10*k,20*k,100*k,200*k]);
 lod.chunks.forEach(({band},i)=>assert.deepEqual(band,[i?10*k:-1,200*k]));
 assert.deepEqual(fresh.toArray(),[10*k,20*k,1e6,1e6+1]);
 assert.deepEqual(never.toArray(),[1e6,1e6,0,0]);
}
check(TIERS.low);
for(const tier of [TIERS.medium,TIERS.high,TIERS.low]){
 writes=chunkWrites=0;
 change(tier);
 check(tier);
 assert.equal(writes,101);
 assert.equal(chunkWrites,200);
}
