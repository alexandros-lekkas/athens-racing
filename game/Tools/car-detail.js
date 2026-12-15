import {BufferAttribute} from 'three';

// Keep the original vertices, paint, wheel transforms and dent attributes.
// Only the triangle list changes. Generate each lighter list once, on demand.
export function carDetail(car,quality){
 const parts=new Map();
 car.traverse(o=>{
  if(!o.isMesh||!/^(Body_|Interior_|Wheel_.* finishes$)/.test(o.name))return;
  const g=o.geometry,p=g.attributes.position,n=g.attributes.normal;
  if(g.index?.count>=3000&&p.array instanceof Float32Array&&n?.array instanceof Float32Array&&
     !p.isInterleavedBufferAttribute&&!n.isInterleavedBufferAttribute&&!g.groups.length)
   parts.set(g,{full:g.index});
 });
 let started=false;
 async function apply(){
  const light=quality.tier==='potato';
  for(const [g,part] of parts)g.setIndex(light&&part.low?part.low:part.full);
  if(!light||started)return;
  started=true;
  const {MeshoptSimplifier:reduce}=await import('meshoptimizer/simplifier');
  if(!reduce.supported)return;
  await reduce.ready;
  for(const [g,part] of parts){
   const {position,normal}=g.attributes;
   const [index]=reduce.simplifyWithAttributes(part.full.array,position.array,3,normal.array,3,
    [.008,.008,.008],null,3*Math.floor(part.full.count/15),.006,['Permissive','Prune']);
   part.low=new BufferAttribute(index,1);
   if(quality.tier==='potato')g.setIndex(part.low);
   // Yield between large parts when changing tiers from the pause screen.
   if(part.full.count>30000)await new Promise(resolve=>setTimeout(resolve,0));
  }
 }
 quality.onChange(apply);
 return apply();
}
