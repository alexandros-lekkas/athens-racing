// Tools/squeeze.js gives every block back byte for byte, whichever layout is picked.
//   node Tests/squeeze.mjs
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {squeeze,unsqueeze} from '../Tools/squeeze.js';
import {pack,join,decode} from '../Tools/bake.js';
const noise=Uint8Array.from({length:4096},(_,i)=>(i*2654435761>>>13)^i>>4);
const chunks=[Int16Array.of(-32768,32767,0,-1,1,-32768,32767,5),Int32Array.of(-2147483648,2147483647,0,-1,2147483647,-2147483648),
 noise,Float32Array.of(1.5,-0,NaN,Infinity),Float64Array.of(Math.PI,-0),new Uint8Array(0)];
const block=pack(new Map([['t',{tree:chunks.map((c,i)=>({$t:c.constructor.name,$c:i})),chunks}]]),'x');
const layouts=new Set();let seed=1;
const any=()=>(seed=Math.imul(seed,48271)>>>0)/2**32;
for(const size of [b=>gzipSync(b).length,...Array.from({length:60},()=>any)]){
 const out=squeeze(block,size,{images:{4096:[64,4]}});
 for(const [,,l] of JSON.parse(new TextDecoder().decode(out.subarray(4,4+new DataView(out.buffer).getUint32(0,true)))).plan)layouts.add(l.join());
 assert.ok(Buffer.from(unsqueeze(out)).equals(Buffer.from(block)));
}
for(const kind of ['0','1,2','2,2,0','2,4,3','3,64,4','4,64,4'])assert.ok(layouts.has(kind),'layout '+kind+' was tried');
// Two blocks joined decode to both sets of values.
const other=pack(new Map([['a',{tree:{$a:'Int16Array',$c:0},chunks:[Int16Array.of(7,8)]}],['b',{tree:{$a:'Uint8Array',$c:0},chunks:[Uint8Array.of(9)]}]]),'y');
const {fingerprint,values}=decode(join(block,other));
assert.equal(fingerprint,'x');assert.deepEqual([values.a,values.b],[[7,8],[9]]);assert.deepEqual(values.t,decode(block).values.t);
console.log('squeeze: exact over '+layouts.size+' layouts; joined blocks decode');
