// Pack-time bakes.
//
// Some world plans are pure functions of Content/ (the course, terrain and
// town data) and cost hundreds of milliseconds each at load. Tools/pack.mjs
// runs the world build once in Node with recording on, encodes every value
// passed through baked(name, compute) into one compact binary block, and
// ships it in the page. At load, baked() returns the shipped value instead
// of computing it.
//
// Staleness: the block carries a fingerprint of the Content/ data it was
// computed from and pack.mjs records the hash of the sources it ran; the
// page checks the fingerprint against the course and terrain it loads and
// throws if they differ, so a stale bake fails loudly rather than drawing
// the wrong world. Opening the page with #bakecheck computes every bake as
// well and logs an error for any that differs from the shipped one
// (Tests/budget.mjs does this).
//
// Values: null, booleans, numbers (exact doubles), strings, arrays, plain
// objects and typed arrays. Arrays of plain objects are stored by column,
// numbers as the narrowest exact type, so a 31k-plant plan is a few
// hundred kilobytes before gzip.
let shipped=null;
const record=globalThis.__bakeRecord??null;
// `world`: the key of the page these bytes came in (Tools/pack.mjs). Results
// worked out from the finished world carry the key of the page that computed
// them; under any other key they are dropped and the page computes its own.
export function useBakes(bytes,check,world){
  const decoded=decode(bytes),{key,names=[]}=decoded.values['world-bakes']??{};
  if(names.length&&(!world||key!==world)){
    console.warn('world bakes: made for another build, computing them here');
    for(const name of names)delete decoded.values[name];
  }
  shipped={...shipped,...decoded.values};
  if(check&&decoded.fingerprint!==check())throw new Error('stale bake: Content/ changed since Tools/pack.mjs baked the world plans; rebuild the page');
  return decoded;
}
// A value computed elsewhere at load (a worker), used like a shipped one.
export function provide(name,value){(shipped??={})[name]=value;}
const checking=()=>typeof location!=='undefined'&&location.hash.includes('bakecheck');
// {float32:true}: non-integer numbers are shipped as 32-bit floats (for
// positions in metres: 0.5 mm at 10 km, what GPU matrices hold anyway).
// {quantize:{key:step|[step,'delta']}}: in arrays of plain objects, that numeric column
// (or fixed-length tuple) ships as whole multiples of `step`, optionally as differences from
// the previous row (positions along the route). The page sees the rounded values, and so
// does #bakecheck, which rounds a fresh computation the same way.
// {once:true}: the page asks for it a single time, so the copy kept here is let go when it does.
export function baked(name,compute,{float32=false,quantize=null,once=false}={}){
  if(shipped&&name in shipped){
    const value=shipped[name];
    if(once)delete shipped[name];
    if(checking()){
      const computed=compute(),fresh=encodeValue(computed,[],float32,quantize);
      const same=equal(fresh,encodeValue(value,[],float32,quantize));
      let where='';
      if(!same&&Array.isArray(computed)&&Array.isArray(value)){
        const round=x=>JSON.stringify(x,(k,v)=>typeof v==='number'&&float32&&!Number.isInteger(v)?Math.fround(v):v);
        const i=computed.findIndex((r,j)=>round(r)!==round(value[j]));
        where=` (${computed.length} rows here, ${value.length} shipped; first difference at row ${i}: ${round(computed[i])?.slice(0,300)} vs ${round(value[i])?.slice(0,300)})`;
      }
      console[same?'info':'error'](`bake ${name}: ${same?'matches':'DIFFERS from'} a fresh computation${where}`);
    }
    return value;
  }
  const value=compute();
  if(!record)return value;
  const encoded=encodeValue(value,[],float32,quantize);
  record.set(name,encoded);
  // The page draws the rounded plan: so does the build that baked it.
  return quantize?dec(encoded.tree,encoded.chunks):value;
}
// baked() for a build step written as a generator (Tools/steps.js): shipped if
// the page has it, else `steps` runs in slices. `use` may refuse a shipped
// value that does not fit what is on the page (then it is computed).
export function* bakedSteps(name,steps,{float32=false,quantize=null,use=()=>true}={}){
  // A build step runs a single time: the copy kept here goes with it.
  if(shipped&&name in shipped&&use(shipped[name])&&!checking()){const value=shipped[name];delete shipped[name];return value;}
  const value=yield* steps();
  return baked(name,()=>value,{float32,quantize});
}
// Pack time: what a whole page load recorded (Tools/pack.mjs bakeInPage), under that page's key.
if(record)globalThis.__bakePack=key=>pack(new Map([...record,['world-bakes',encodeValue({key,names:[...record.keys()]})]]),'page');
// Two blocks as one, the first one's fingerprint kept.
export function join(...blocks){
  const all=new Map();let print;
  for(const bytes of blocks){
    const {fingerprint,index,chunks}=parse(bytes);print??=fingerprint;
    const starts=Object.values(index).map(v=>v.base);
    for(const [name,{tree,base}] of Object.entries(index))
      all.set(name,{tree,chunks:chunks.slice(base,Math.min(chunks.length,...starts.filter(b=>b>base)))});
  }
  return pack(all,print);
}
// A cheap fingerprint of the Content/ inputs (FNV-1a over the numbers).
export function fingerprint(...arrays){
  let h=0x811c9dc5;
  const f=new Float64Array(1),u=new Uint32Array(f.buffer);
  const mix=x=>{f[0]=x;h=Math.imul(h^u[0],16777619);h=Math.imul(h^u[1],16777619);};
  for(const a of arrays){
    const walk=v=>{if(typeof v==='number')mix(v);else if(Array.isArray(v)||ArrayBuffer.isView(v)){mix(v.length);for(const x of v)walk(x);}};
    walk(a);
  }
  return (h>>>0).toString(16);
}

// Text (or JSON) as one number for fingerprint(), which looks only at numbers.
export function textPrint(text){
  let h=0x811c9dc5;
  for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);
  return h>>>0;
}

// ---------------------------------------------------------------- codec
// encodeValue -> {tree, chunks}: a JSON-able tree whose large numeric parts
// are typed-array chunks. pack() writes [json length][json][aligned chunks].
const TYPED={Float64Array,Float32Array,Int32Array,Uint32Array,Int16Array,Uint16Array,Int8Array,Uint8Array,Uint8ClampedArray};
let lossy=false,steps=null;
function narrowest(nums){
  let int=true,min=Infinity,max=-Infinity,f32=true;
  for(const x of nums){
    if(int&&!(Number.isInteger(x)&&!Object.is(x,-0)))int=false;
    if(x<min)min=x;if(x>max)max=x;
    if(f32&&Math.fround(x)!==x&&!Number.isNaN(x))f32=false;
  }
  if(int){
    if(min>=0&&max<256)return Uint8Array;
    if(min>=-32768&&max<32768)return Int16Array;
    if(min>=-2147483648&&max<2147483648)return Int32Array;
  }
  return f32||lossy?Float32Array:Float64Array;
}
export function encodeValue(v,chunks=[],float32=false,quantize=null){
  lossy=float32;steps=quantize;
  let tree;
  try{tree=enc(v,chunks);}finally{lossy=false;steps=null;}
  return {tree,chunks};
}
function chunk(chunks,array){chunks.push(array);return chunks.length-1;}
function enc(v,chunks){
  if(v===null||typeof v==='boolean'||typeof v==='string')return v;
  if(v===undefined)return {$u:1};
  if(typeof v==='number')return Number.isFinite(v)&&!Object.is(v,-0)?(lossy&&!Number.isInteger(v)?Math.fround(v):v):{$n:String(Object.is(v,-0)?'-0':v)};
  if(ArrayBuffer.isView(v))return {$t:v.constructor.name,$c:chunk(chunks,v)};
  if(Array.isArray(v)){
    if(v.length>=16&&v.every(x=>typeof x==='number')){const T=narrowest(v);return {$a:T.name,$c:chunk(chunks,T.from(v))};}
    if(v.length>=16&&v.every(x=>x&&typeof x==='object'&&!Array.isArray(x)&&!ArrayBuffer.isView(x)&&Object.getPrototypeOf(x)===Object.prototype))return columns(v,chunks);
    return v.map(x=>enc(x,chunks));
  }
  if(typeof v==='object'){
    if(Object.getPrototypeOf(v)!==Object.prototype)throw new Error('bake: cannot ship '+(v.constructor?.name??'object'));
    const o={};for(const k of Object.keys(v)){if(typeof v[k]==='function')throw new Error('bake: cannot ship a function ('+k+')');o[k]=enc(v[k],chunks);}
    return {$o:o};
  }
  throw new Error('bake: cannot ship '+typeof v);
}
// Arrays of plain objects by column: per key, which rows have it, then the
// values as one typed array (numbers), dictionary indices (strings),
// fixed-length number tuples, or a plain encoded list.
function columns(rows,chunks){
  const keys=[];const seen=new Set();
  for(const r of rows)for(const k of Object.keys(r))if(!seen.has(k)){seen.add(k);keys.push(k);}
  const cols={};
  for(const k of keys){
    const has=rows.map(r=>k in r),present=rows.filter(r=>k in r).map(r=>r[k]);
    const col={};
    if(!has.every(Boolean))col.has=chunk(chunks,Uint8Array.from(has,Number));
    // Keys in the order each row had them, if it differs from `keys`.
    const q=steps?.[k];
    if(q&&(present.every(x=>typeof x==='number')||present.length&&present.every(x=>Array.isArray(x)&&x.length===present[0].length&&x.every(y=>typeof y==='number')))){
      const [step,mode]=Array.isArray(q)?q:[q],w=Array.isArray(present[0])?present[0].length:0;
      const flat=w?present.flat():present,ints=flat.map(x=>Math.round(x/step)||0);
      if(mode==='delta')for(let i=ints.length-1;i>=(w||1);i--)ints[i]-=ints[i-(w||1)];
      const T=narrowest(ints);
      if(T===Float32Array||T===Float64Array)throw new Error('bake: '+k+' does not fit whole steps of '+step);
      Object.assign(col,{q:step,d:mode==='delta'?1:undefined,tuple:w||undefined,num:T.name,c:chunk(chunks,T.from(ints))});
    }
    else if(present.every(x=>typeof x==='number')){const T=narrowest(present);col.num=T.name;col.c=chunk(chunks,T.from(present));}
    else if(present.every(x=>typeof x==='string')){const dict=[...new Set(present)];col.dict=dict;col.c=chunk(chunks,(dict.length<256?Uint8Array:Uint16Array).from(present,x=>dict.indexOf(x)));}
    else if(present.length&&present.every(x=>Array.isArray(x)&&x.length===present[0].length&&x.every(y=>typeof y==='number'))){
      const flat=present.flat(),T=narrowest(flat);col.tuple=present[0].length;col.num=T.name;col.c=chunk(chunks,T.from(flat));
    }else col.list=present.map(x=>enc(x,chunks));
    cols[k]=col;
  }
  // Rows whose own key order differs (kept, since code may iterate keys).
  const order=[];const ref=keys.join();
  rows.forEach((r,i)=>{const own=Object.keys(r).join();if(own!==keys.filter(k=>k in r).join())order.push([i,Object.keys(r)]);});
  return {$rows:rows.length,keys,cols,order:order.length?order:undefined,ref:undefined};
}
function dec(t,chunks){
  if(t===null||typeof t!=='object')return t;
  if(Array.isArray(t))return t.map(x=>dec(x,chunks));
  if(t.$u)return undefined;
  if(t.$n)return t.$n==='-0'?-0:Number(t.$n);
  if(t.$t)return chunks[t.$c];
  if(t.$a)return Array.from(chunks[t.$c]);
  if(t.$o){const o={};for(const k of Object.keys(t.$o))o[k]=dec(t.$o[k],chunks);return o;}
  if(t.$rows!=null){
    const n=t.$rows,rows=Array.from({length:n},()=>({}));
    const values={};
    for(const k of t.keys){
      const col=t.cols[k],has=col.has!=null?chunks[col.has]:null;
      let vals;
      if(col.q){
        // Whole steps (summed exactly as integers for differences), then scaled once.
        const a=chunks[col.c],w=col.tuple||1,f=Float64Array.from(a);
        if(col.d)for(let i=w;i<f.length;i++)f[i]+=f[i-w];
        for(let i=0;i<f.length;i++)f[i]*=col.q;
        vals=col.tuple?Array.from({length:f.length/w},(_,i)=>Array.from(f.subarray(i*w,i*w+w))):f;
      }
      else if(col.tuple){const a=chunks[col.c],w=col.tuple;vals=Array.from({length:a.length/w},(_,i)=>Array.from(a.subarray(i*w,i*w+w)));}
      else if(col.num)vals=chunks[col.c];
      else if(col.dict){const ix=chunks[col.c];vals=Array.from(ix,i=>col.dict[i]);}
      else vals=col.list.map(x=>dec(x,chunks));
      values[k]=[has,vals];
    }
    // Column by column, so every row is built in the same key order and stays
    // fast to read. Rows that had their own order are redone in it.
    for(const k of t.keys){
      const [has,vals]=values[k];
      if(!has)for(let i=0;i<n;i++)rows[i][k]=vals[i];
      else for(let i=0,at=0;i<n;i++)if(has[i])rows[i][k]=vals[at++];
    }
    for(const [i,ks] of t.order??[]){const row={};for(const k of ks)row[k]=rows[i][k];rows[i]=row;}
    return rows;
  }
  throw new Error('bake: bad tree');
}
function equal(a,b){
  if(JSON.stringify(a.tree)!==JSON.stringify(b.tree)||a.chunks.length!==b.chunks.length)return false;
  return a.chunks.every((c,i)=>c.length===b.chunks[i].length&&c.every((x,j)=>Object.is(x,b.chunks[i][j])));
}
// Binary layout: u32 json bytes, json, then each chunk 8-byte aligned.
export function pack(map,fingerprint){
  const all=[],index={};
  for(const [name,{tree,chunks}] of map){const base=all.length;all.push(...chunks);index[name]={tree,base};}
  const meta=[],parts=[];let offset=0;
  for(const c of all){offset=Math.ceil(offset/8)*8;meta.push([c.constructor.name,offset,c.length]);parts.push([offset,c]);offset+=c.byteLength;}
  const json=new TextEncoder().encode(JSON.stringify({fingerprint,index,meta}));
  const head=Math.ceil((4+json.length)/8)*8,out=new Uint8Array(head+offset);
  new DataView(out.buffer).setUint32(0,json.length,true);
  out.set(json,4);
  for(const [o,c] of parts)out.set(new Uint8Array(c.buffer,c.byteOffset,c.byteLength),head+o);
  return out;
}
function parse(bytes){
  const n=new DataView(bytes.buffer,bytes.byteOffset).getUint32(0,true);
  const {fingerprint,index,meta}=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+n)));
  const head=bytes.byteOffset+Math.ceil((4+n)/8)*8;
  // Each its own piece of memory: as views on one buffer, the smallest array still in use kept all 28 MB.
  const chunks=meta.map(([type,offset,length])=>new TYPED[type](bytes.buffer.slice(head+offset,head+offset+length*TYPED[type].BYTES_PER_ELEMENT)));
  return {fingerprint,index,chunks};
}
export function decode(bytes){
  const {fingerprint,index,chunks}=parse(bytes),values={};
  for(const [name,{tree,base}] of Object.entries(index))values[name]=dec(tree,chunks.slice(base));
  return {fingerprint,values};
}
