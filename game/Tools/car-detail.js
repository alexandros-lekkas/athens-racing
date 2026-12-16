import {BufferAttribute} from 'three';

// Keep the body vertices, paint and dent attributes. Wheels have authored LODs.
// Only the triangle list changes. Generate each lighter list once, on demand.
export function carDetail(car,quality){
 const parts=new Map();
 car.traverse(o=>{
  if(!o.isMesh||!/^(Body_|Interior_)/.test(o.name))return;
  const g=o.geometry,p=g.attributes.position,n=g.attributes.normal;
  if(g.index?.count>=3000&&p.array instanceof Float32Array&&n?.array instanceof Float32Array&&
     !p.isInterleavedBufferAttribute&&!n.isInterleavedBufferAttribute&&!g.groups.length)
   parts.set(g,{full:g.index});
 });
 let preparing,ready=false;
 async function simplify(){
  if(!parts.size)return;
  const code=document.getElementById('car-detail-worker').textContent;
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  let worker;
  try{
   worker=new Worker(url);
   for(const [g,part] of parts){
    // Copy one part per task. The originals are still bound by the renderer.
    const {position,normal}=g.attributes;
    const index=await new Promise((resolve,reject)=>{
     worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.low);
     worker.onerror=e=>reject(new Error(e.message));
     worker.postMessage({index:part.full.array,position:position.array,normal:normal.array});
    });
    if(!index)break;
    part.low=new BufferAttribute(index,1);
   }
  }finally{worker?.terminate();URL.revokeObjectURL(url);}
 }
 async function apply(){
  if(quality.tier==='potato'&&!ready)await (preparing??=simplify().catch(e=>{
   // An unavailable simplifier leaves the original car drivable.
   console.warn('Car detail:',e);
  }).finally(()=>{ready=true;}));
  const light=quality.tier==='potato';
  for(const [g,part] of parts)g.setIndex(light&&part.low?part.low:part.full);
 }
 quality.onChange(apply);
 return apply();
}
