// One-shot worker. Only the reduced index is transferred back. Position and
// normal buffers stay on the page for drawing and for damage deformation.
import {MeshoptSimplifier as reduce} from 'meshoptimizer/simplifier';

self.onmessage=async({data:{index,position,normal}})=>{
 try{
  if(!reduce.supported)return self.postMessage({});
  await reduce.ready;
  const [low]=reduce.simplifyWithAttributes(index,position,3,normal,3,
   [.008,.008,.008],null,3*Math.floor(index.length/15),.006,['Permissive','Prune']);
  self.postMessage({low},[low.buffer]);
 }catch(e){self.postMessage({error:String(e)});}
};
