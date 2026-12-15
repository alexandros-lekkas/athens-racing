// Large Content/ JSON that the page loads late (Tools/pack.mjs packedJson):
// the import is a placeholder of the right shape, filled in place here once
// the unpacking worker has decoded and parsed the data. Arrays keep their
// identity (modules may hold them from their top level), so they are
// emptied and refilled; objects are assigned into.
//
// pack() runs in the worker: whole-number arrays travel as Int32Array, and
// arrays of such arrays as lists of Int32Array, all transferable.
const ints=a=>Array.isArray(a)&&a.length>64&&a.every(x=>Number.isInteger(x)&&x>=-2147483648&&x<2147483648);
export function packLate(data){
  const out={},transfer=[];
  for(const [k,v] of Object.entries(data)){
    if(ints(v)){out[k]=Int32Array.from(v);transfer.push(out[k].buffer);}
    else if(Array.isArray(v)&&v.length&&v.every(ints)){out[k]=v.map(a=>Int32Array.from(a));transfer.push(...out[k].map(a=>a.buffer));}
    else out[k]=v;
  }
  return {data:out,transfer};
}
const plain=a=>ArrayBuffer.isView(a)?Array.from(a):a;
export function fillLate(name,data){
  const into=globalThis.lateJson?.[name];
  if(!into)return false;
  for(const [k,v] of Object.entries(data)){
    const at=into[k];
    if(Array.isArray(at)){
      at.length=0;
      if(ArrayBuffer.isView(v)){for(let i=0;i<v.length;i++)at.push(v[i]);}
      else for(const x of v)at.push(plain(x));
    }else if(at&&typeof at==='object'&&v&&typeof v==='object')Object.assign(at,v);
    else into[k]=v;
  }
  return true;
}
// Whether a placeholder is still empty (nothing has filled it yet).
export const lateMissing=name=>{const d=globalThis.lateJson?.[name];return !!d&&Object.values(d).some(v=>Array.isArray(v)&&!v.length);};
