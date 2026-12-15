// The pack-time bake container (Tools/bake.js): exact round trips, and quantised columns that
// ship whole steps (optionally as differences) without drifting along a long plan.
import assert from 'node:assert/strict';
globalThis.__bakeRecord=new Map();
const {baked,pack,decode}=await import('../Tools/bake.js');
const rows=[];
let x=-2367.93,z=747.01;
for(let i=0;i<20000;i++){
 x+=Math.sin(i)*3.1;z-=Math.abs(Math.cos(i*.7))*.6;
 rows.push({kind:['pine','olive','grass'][i%3],x,z,yaw:(i*2.399)%6.2832,tilt:i%7?-1e-9:0,tint:[1+Math.sin(i)*.1,1,.9],...(i%5?{}:{midOnly:true})});
}
const steps={x:[.005,'delta'],z:[.005,'delta'],yaw:.0015,tilt:.0015,tint:.001};
const shipped=baked('plan',()=>rows,{float32:true,quantize:steps});
baked('exact',()=>({a:[1.5,2,3],b:'x',n:-0,u:undefined}));
const {values,fingerprint}=decode(pack(globalThis.__bakeRecord,'f1'));
assert.equal(fingerprint,'f1');
const back=values.plan;
assert.equal(back.length,rows.length);
// The build uses exactly what the page will decode.
assert.deepEqual(back,shipped);
let worst=0;
for(let i=0;i<rows.length;i++){
 const a=rows[i],b=back[i];
 assert.deepEqual(Object.keys(b),Object.keys(a),'row keys and order kept');
 assert.equal(b.kind,a.kind);
 assert.equal('midOnly' in b,'midOnly' in a);
 worst=Math.max(worst,Math.abs(a.x-b.x)/.005,Math.abs(a.z-b.z)/.005,Math.abs(a.yaw-b.yaw)/.0015,...a.tint.map((t,k)=>Math.abs(t-b.tint[k])/.001));
 assert.ok(!Object.is(b.tilt,-0),'no negative zero');
}
// Half a step at most, also at the far end of 20 000 summed differences.
assert.ok(worst<=.5+1e-6,'worst error '+worst+' steps');
assert.deepEqual(values.exact,{a:[1.5,2,3],b:'x',n:-0,u:undefined});
// Re-quantising decoded values reproduces the same encoding (what #bakecheck compares).
globalThis.__bakeRecord.clear();
baked('plan',()=>back,{float32:true,quantize:steps});
const again=decode(pack(globalThis.__bakeRecord,'f1')).values.plan;
assert.deepEqual(again,back);
assert.throws(()=>{globalThis.__bakeRecord.clear();baked('big',()=>Array.from({length:20},(_,i)=>({v:i*1e12})),{quantize:{v:1e-6}});},/does not fit/);
console.log('bake codec: round trip exact, quantised error <= 0.5 step over',rows.length,'rows');
