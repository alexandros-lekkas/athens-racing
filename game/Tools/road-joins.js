import * as T from 'three';
import {limestoneMaterial} from './course-relief.js';
import {smooth,lerp,projector} from './road-kit.js';

// Joins between the procedural road and the hand-modelled slice
// (Art/scene.py road(), stations 840–1340 m, exported in Generated/road.glb).
//
// The slice cross-section, in metres right of the route at slice station
// t = s − 840: a painted median of max(0, 1 − t/54) half-width, a double
// centre line at median + .095, 3 m dashes every 9 m from s = 624 at
// median + 3.25, an edge line at median + 6.5 and asphalt to median + 6.74.
// The procedural road (lanes × 3.25 + divider) is blended to that section
// over JOIN metres on either side, so lines, edges and dashes run straight
// through both joins.

export const JOIN=30;
export const DASH={first:624,period:9,length:3};
export const HATCH={first:841.5,period:3};
// The slice's own guard rail: plinth and tubular rail from 832, W-beam to 1351.7,
// whose last metres flare out to 8.44 m (beam face) at the south end.
export const SLICE_RAIL={from:832,to:1351.7,endFace:8.44};

export function sliceMedian(s,slice){
 return Math.max(0,1-Math.max(0,s-slice[0])/54);
}

// Weight of the slice section at a procedural station: 1 at a join, 0 beyond JOIN.
export function joinWeight(s,slice){
 if(!slice)return 0;
 if(s<=slice[0])return smooth(1-(slice[0]-s)/JOIN);
 if(s>=slice[1])return smooth(1-(s-slice[1])/JOIN);
 return 1;
}

// Rewrite frame widths near the joins. Each frame gains:
//  join   weight of the slice section
//  edge   offset of the painted edge line centre
//  centre offset of each centre line
export function blendJoins(frames,points,slice){
 for(const [i,f] of frames.entries()){
  const s=i*2,k=joinWeight(s,slice);
  f.join=k;
  f.edgeLine=f.w-.20;
  f.centre=f.div+.10;
  if(!k)continue;
  const median=sliceMedian(Math.min(Math.max(s,slice[0]),slice[1]),slice);
  const div=lerp(f.div,median,k),w=f.w-f.div+div;
  f.w=lerp(w,median+6.74,k);
  f.div=div;
  f.edgeLine=lerp(w-.20,median+6.5,k);
  f.centre=div+lerp(.10,.095,k);
 }
 // Art/scene.py frames its end rows with one-sided differences. Match them
 // so both meshes share the same edge vertices at 840 and 1340.
 for(const [s,a,b] of [[slice[0],0,1],[slice[1],-1,0]]){
  const i=s/2,f=frames[i],p=points[i+a],q=points[i+b];
  const dx=q[0]-p[0],dy=q[1]-p[1],L=Math.hypot(dx,dy);
  f.rx=-dy/L;f.ry=dx/L;
 }
}

function filterTriangles(mesh,keep){
 const g=mesh.geometry,p=g.attributes.position;
 const index=g.index?Array.from(g.index.array):Array.from({length:p.count},(_,j)=>j);
 const v=new T.Vector3(),kept=[];
 let removed=0;
 for(let t=0;t<index.length;t+=3){
  let x=0,y=0,z=0;
  for(let k=0;k<3;k++){
   v.fromBufferAttribute(p,index[t+k]).applyMatrix4(mesh.matrixWorld);
   x+=v.x/3;y+=v.y/3;z+=v.z/3;
  }
  if(keep(x,y,z))kept.push(index[t],index[t+1],index[t+2]);
  else removed++;
 }
 if(removed){
  g.setIndex(kept);
  g.computeBoundingSphere();
 }
 return removed;
}

// Resample the two Art/coast.py cuts into horizontal beds for display.
// Keep the original as the exact planting surface in sliceFit. Even
// small slope changes there would move the seeded trees and colliders.
// Preserve the GLB's buried toe and crest envelope. Only the exposed
// face changes, never the driving surface or its shoulder.
function bedCut(mesh,points,project){
 const p=mesh.geometry.attributes.position,v=new T.Vector3(),rows=new Map();
 for(let j=0;j<p.count;j++){
  v.fromBufferAttribute(p,j).applyMatrix4(mesh.matrixWorld);
  const q=project(v.x,v.z);
  if(!q||q.u>=-8)continue;
  const k=Math.round(q.s*2);
  let row=rows.get(k);
  if(!row)rows.set(k,row={lo:Infinity,hi:-Infinity,back:Infinity});
  row.lo=Math.min(row.lo,v.y);
  row.hi=Math.max(row.hi,v.y);
  if(q.u<row.back){row.back=q.u;row.cap=v.y;}
 }
 const xyz=[],idx=[],ao=[],height=[];
 let last=-Infinity,prev;
 for(const k of [...rows.keys()].sort((a,b)=>a-b)){
  const s=k/2,i=Math.floor(s/2),t=s/2-i,a=points[i],b=points[i+1];
  const x=lerp(a[0],b[0],t),z=lerp(a[1],b[1],t);
  const dx=b[0]-a[0],dz=b[1]-a[1],L=Math.hypot(dx,dz);
  const first=xyz.length/3,{lo,hi,back,cap}=rows.get(k);
  const put=(u,y,shade=.65)=>{
   xyz.push(x-u*dz/L,y,z+u*dx/L);
   ao.push(shade);
   height.push(Math.max(0,Math.min(y-lo,1.5*(hi-y)+.05)));
  };
  put(-9.12,lo);
  // The ledges taper in and out along the cut. Pinching the beds
  // together near the ends preserves their order even in shallow rock.
  const depth=hi-lo,beds=[0,.14,.39,.49,.69,.91,1];
  const level=m=>beds[m]+(m&&m<6?.032*Math.sin(s*.19+m*2)+.01*Math.sin(s*.73+m):0);
  for(let m=0;m<6;m++){
   const shelf=smooth(.42+.68*Math.sin(s*.27+3*m));
   const phase=.83*s+1.7*m+.51*Math.sin(.53*s);
   const split=Math.abs(Math.sin(phase));
   const relief=.21*Math.sin(.44*s+m*3)+.29*Math.max(0,1-split*2.7);
   for(const [dy,step] of [[0,.09],[.13,-.04],[.74,-.22],[.9,-.08]]){
    const y=lerp(level(m),level(m+1),dy);
    const chip=.06*Math.sin(s*3.1+m*7+dy*2);
    const u=9.18+1.42*y+(relief+step*shelf+chip)*smooth(depth/1.5);
    // Darken the recessed joints under each lip, leaving exposed
    // planes a little darker than the sun-bleached upper bank.
    const shade=(.58-.18*Math.max(0,1-split*2.7))*(dy===0?.68-.32*shelf:dy===.13?.85:1);
    put(-u,lo+y*depth,shade);
   }
  }
  put(-11.45,hi);
  put(back,cap);
  if(k-last<=2)for(let j=0;j<first-prev-1;j++){
   const l=prev+j,r=first+j;
   idx.push(l,r,r+1,l,r+1,l+1);
  }
  last=k;prev=first;
 }
 if(!idx.length)return;
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
 g.setAttribute('rockAO',new T.Float32BufferAttribute(ao,1));
 g.setAttribute('rockH',new T.Float32BufferAttribute(height,1));
 g.setIndex(idx);g.computeVertexNormals();g.computeBoundingSphere();
 const face=new T.Mesh(g,limestoneMaterial());
 face.name='Slice limestone beds';
 face.castShadow=face.receiveShadow=face.userData.ownShading=true;
 mesh.visible=false;
 mesh.userData.cull=false;
 return face;
}

// Retain the chipped planes of Art/coast.py's stone rings. Split normals
// only on the large faces, leaving pebble meshes indexed and smooth.
function facetStones(mesh){
 const g=mesh.geometry;
 if(!g.index)return;
 const p=g.attributes.position,n=g.attributes.normal;
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),v=new T.Vector3();
 const pos=[],norm=[],idx=Array.from(g.index.array);
 for(let i=0;i<idx.length;i+=3){
  a.fromBufferAttribute(p,idx[i]);
  b.fromBufferAttribute(p,idx[i+1]).sub(a);
  c.fromBufferAttribute(p,idx[i+2]).sub(a);
  b.cross(c);
  if(b.lengthSq()<.04)continue; // twice the area, squared (0.1 m² faces)
  b.normalize();
  for(let k=i;k<i+3;k++){
   a.fromBufferAttribute(p,idx[k]);
   v.fromBufferAttribute(n,idx[k]).lerp(b,.82).normalize();
   idx[k]=p.count+pos.length/3;
   pos.push(a.x,a.y,a.z);norm.push(v.x,v.y,v.z);
  }
 }
 // The limestone pass consumes just positions and normals from the GLB.
 for(const name of Object.keys(g.attributes))g.deleteAttribute(name);
 for(const [name,attr,extra] of [['position',p,pos],['normal',n,norm]]){
  const values=new Float32Array(attr.count*3+extra.length);
  for(let j=0;j<attr.count;j++)v.fromBufferAttribute(attr,j).toArray(values,j*3);
  values.set(extra,attr.count*3);
  g.setAttribute(name,new T.BufferAttribute(values,3));
 }
 g.setIndex(idx);
}

// Slice parts that belong to the procedural road outside 840–1340 m. The
// GLB carries extensions from 624 to 1440 m that predate the procedural
// road; they double the markings and the asphalt at both joins.
export function trimSlice(road,course){
 const {points,slice}=course;
 const project=projector(points);
 const report={removed:{}};
 road.updateMatrixWorld(true);
 const doomed=[],faces=[];
 road.traverse(o=>{
  if(!o.isMesh)return;
  if(o.name==='Shore_Terrain_Cut')faces.push(bedCut(o,points,project));
  if(o.name==='Shore_Limestone_Rocks')facetStones(o);
  if(o.name==='Distant_carriageway'){doomed.push(o);return;}
  if(o.name==='Outer_lane_repair'){
   // The dark resurfacing ended on the join line, drawing a step across
   // the lane at 1340. End it 6 m inside the slice, as a patch would.
   const p=o.geometry.attributes.position,v=new T.Vector3(),cut=slice[1]-6;
   const inv=new T.Matrix4().copy(o.matrixWorld).invert();
   for(let j=0;j<p.count;j++){
    v.fromBufferAttribute(p,j).applyMatrix4(o.matrixWorld);
    const q=project(v.x,v.z);
    if(!q||q.s<=cut)continue;
    const f=points[cut/2],a=points[cut/2-1],b=points[cut/2+1];
    const L=Math.hypot(b[0]-a[0],b[1]-a[1]),rx=-(b[1]-a[1])/L,ry=(b[0]-a[0])/L;
    v.set(f[0]+q.u*rx,f[2]+.0018,f[1]+q.u*ry).applyMatrix4(inv);
    p.setXYZ(j,v.x,v.y,v.z);
   }
   p.needsUpdate=true;o.geometry.computeBoundingSphere();
   report.removed[o.name]='shortened to '+cut;
  }
  if(o.name==='Thermoplastic'){
   report.removed[o.name]=filterTriangles(o,(x,y,z)=>{
    const p=project(x,z);
    return p&&p.s>=slice[0]-.02&&p.s<=slice[1]+.02;
   });
  }
 });
 for(const face of faces)if(face)road.add(face);
 for(const o of doomed){o.removeFromParent();report.removed[o.name]=-1;}
 report.feathered=featherApron(road,project);
 return report;
}

// Floating sheets near 640–900 m. The terrain bake (Content/Terrain.json)
// sinks the DEM to −0.5 m within 85 m of the road from 624 to 1440 m so the
// slice's own banks show. On the seaward side, the mapped peninsula beyond
// that radius surfaces again at 0–1.5 m and reads as flat tan sheets on the
// water 20–80 m off the slice's shore. Sink that low seaward ground below
// the sea. Called on the Mainland meshes as course-terrain.js adds them.
export function sinkSeaSheets(mesh,course,range=[600,1460]){
 const {points}=course,project=projector(points);
 const p=mesh.geometry.attributes.position;
 let changed=0;
 for(let j=0;j<p.count;j++){
  const y=p.getY(j);
  if(y>=2||y<-1.2)continue;
  const x=p.getX(j),z=p.getZ(j),q=project(x,z,6);
  if(!q||q.s<range[0]||q.s>range[1])continue;
  const half=Math.max(3.5,points[q.i][3]*3.25+points[q.i][4]);
  if(q.u<half+12)continue;
  p.setY(j,Math.min(y,-1.2-.02*(q.u-half)));
  changed++;
 }
 if(changed){
  p.needsUpdate=true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingSphere();
 }
 return changed;
}

// The slice's apron (Shore_Terrain_1–3) is darker and browner than the
// procedural ground and ends in ruled lines at 624 and 1440 m and along its
// inland rim. Feather its albedo towards the Mainland's dominant palette
// entry (0xa39468, Tools/course-terrain.js) over the last 40 m of each end
// and the outer 25 m of the inland rim. Ground materials may change in the
// ground lane; the target is one constant here.
const MAINLAND=new T.Color(0xa39468).multiplyScalar(.93);
function featherApron(road,project){
 let count=0;
 road.traverse(o=>{
  if(!o.isMesh||!/^Shore_Terrain_[123]$/.test(o.name))return;
  const g=o.geometry,p=g.attributes.position,base=o.material.color;
  const old=g.attributes.color,rgb=new Float32Array(p.count*3);
  const v=new T.Vector3();
  for(let j=0;j<p.count;j++){
   const c=old?[old.getX(j),old.getY(j),old.getZ(j)]:[1,1,1];
   v.fromBufferAttribute(p,j).applyMatrix4(o.matrixWorld);
   const q=project(v.x,v.z,8);
   let t=0;
   if(q){
    t=Math.max(smooth((664-q.s)/40),smooth((q.s-1400)/40),q.u<0?smooth((-q.u-50)/25):0);
   }
   const target=[MAINLAND.r/base.r,MAINLAND.g/base.g,MAINLAND.b/base.b];
   for(let k=0;k<3;k++)rgb[j*3+k]=lerp(c[k],target[k]*(.85+.15*c[k]),t);
   if(t>0)count++;
  }
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  o.material.vertexColors=true;
  o.material.needsUpdate=true;
 });
 return count;
}
