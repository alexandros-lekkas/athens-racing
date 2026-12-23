// One-shot worker. Only the reduced indices are transferred back. Position and
// normal buffers stay on the page for drawing and for damage deformation.
import {MeshoptSimplifier as reduce} from 'meshoptimizer/simplifier';

// lists: [largest error, normal weight, share of the triangles to stop at, error in metres]
self.onmessage=async({data:{index,position,normal,lists}})=>{
 try{
  if(!reduce.supported)return self.postMessage({});
  await reduce.ready;
  const scale=reduce.getScale(position,3);
  const made=lists.map(([error,weight,share,metres])=>reduce.simplifyWithAttributes(index,position,3,normal,3,
   [weight,weight,weight],null,3*Math.floor(index.length/3*share),metres?error/scale:error,['Permissive','Prune'])[0]).map(a=>position.length>3*65535?a:new Uint16Array(a));
  self.postMessage({made},made.map(a=>a.buffer));
 }catch(e){self.postMessage({error:String(e)});}
};
