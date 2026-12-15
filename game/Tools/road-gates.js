import * as T from 'three';
import {frameAt,location,batch,box,lerp,trafficCone} from './road-kit.js';
import {groundAt} from './course-terrain.js';
import {startArea,setStartLights} from './start-area.js';

// The start and the finish (gantries, lights, barriers, marshals' posts,
// flags, paint) are built by Tools/start-area.js (start-area lane); this
// file keeps the entry points and the closed end of the road.
export {setStartLights};
export function timingGates(road,course,frames,options){
 return startArea(road,course,frames,options);
}

// 440 m after the finish the mapped route stops. Close it: arrows and a
// cone taper, a gravel run-off bed past the last metre of asphalt and a
// barrier line with chevron boards across the end.
export function roadEnd(road,course,frames){
 const end=(frames.length-1)*2;
 const f=frameAt(frames,end);
 const gravelMat=new T.MeshStandardMaterial({name:'Compacted aggregate',vertexColors:true,roughness:.93});
 const kit=new T.MeshStandardMaterial({name:'Galvanised road end',vertexColors:true,roughness:.55,
  metalness:.1,side:T.DoubleSide});
 const gravel=batch(gravelMat),parts=batch(kit);
 const q=parts.quad;
 const red=[.6,.04,.03],white=[.86,.86,.82],black=[.02,.02,.022],orange=[.8,.22,.02],steel=[.4,.42,.45];
 const fwd=(u,h,d)=>location(f,u,h,d);
 const level=(u,d)=>{const p=fwd(u,0,d),y=groundAt(p[0],p[2]);return y===-1?f.z-.2:y;};
 // Run-off: 26 m of gravel draped on the ground beyond the end of the asphalt.
 const W=f.w+1.2,rows=14,cols=8;
 for(let r=0;r<=rows;r++)for(let c=0;c<=cols;c++){
  const d=-.5+26.5*r/rows,u=-W+2*W*c/cols;
  const p=fwd(u,0,d);
  const h=Math.max(level(u,d)+.04,d<1?f.z+.005:-Infinity);
  const tone=.84+.1*Math.sin(r*1.7+c*2.3);
  gravel.point([p[0],h,p[2]],[.33*tone,.27*tone,.2*tone]);
 }
 for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
  const k=r*(cols+1)+c;
  gravel.indices.push(k,k+cols+1,k+cols+2,k,k+cols+2,k+1);
 }
 // Barrier line: red and white water-filled blocks across the run-off end,
 // with three chevron boards above it.
 const D=24;
 const blocks=Math.ceil(2*W/1.2);
 for(let j=0;j<blocks;j++){
  const u=-W+.6+j*1.2*(2*W-1.2)/(1.2*(blocks-1)),g=level(u,D)-f.z;
  box(q,f,u,g+.45,D,1.12,.9,.55,j%2?white:red);
  box(q,f,u,g+.93,D,.5,.06,.3,j%2?white:red);
 }
 for(const u of [-W*.6,0,W*.6]){
  const g=level(u,D+.8)-f.z;
  for(const x of [-.55,.55])box(q,f,u+x,g+1.2,D+.8,.08,2.4,.08,steel);
  box(q,f,u,g+1.95,D+.72,1.6,.8,.04,white);
  for(let k=0;k<3;k++){
   // Chevrons pointing both ways: a closed road.
   const cu=u-.5+k*.5;
   for(const side of [-1,1])
    q(fwd(cu+side*.02,g+1.62,D+.69),fwd(cu+side*.2,g+1.95,D+.69),fwd(cu+side*.2+side*-.1,g+1.95,D+.69),
      fwd(cu+side*.02-side*.1,g+1.62,D+.69),red);
   for(const side of [-1,1])
    q(fwd(cu+side*.2,g+1.95,D+.69),fwd(cu+side*.02,g+2.28,D+.69),fwd(cu+side*.02-side*.1,g+2.28,D+.69),
      fwd(cu+side*.2-side*.1,g+1.95,D+.69),red);
  }
 }
 // A taper of cones across the last 40 m, steering into the run-off centre.
 for(let j=0;j<12;j++){
  const s=end-44+j*3.2,fr=frameAt(frames,s),t=j/11;
  for(const side of [-1,1]){
   const u=side*lerp(fr.w-.3,fr.w*.55,t);
   trafficCone(q,fr,u,.012);
  }
 }
 // End-of-road board on the verge 150 m before, both sides.
 for(const side of [-1,1]){
  const fr=frameAt(frames,end-150),u=side*(fr.w+1.3);
  box(q,fr,u,1.2,0,.08,2.4,.08,steel);
  box(q,fr,u,2.3,-.05,1.0,.62,.03,white);
  for(let k=0;k<4;k++)box(q,fr,u-.36+k*.24,2.3,-.07,.1,.5,.01,red);
 }
 gravel.emit(road,'Road end run-off');
 parts.emit(road,'Road end barrier',{shadow:true});
 return {station:end,barrier:end+D,runoff:[end,end+26]};
}
