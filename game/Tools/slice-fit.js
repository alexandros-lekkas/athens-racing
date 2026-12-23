import * as T from 'three';
import town from '../Content/Town.json' with {type:'json'};
import terrain from '../Content/Terrain.json' with {type:'json'};
import {stationLocator,junctions,urbanAt} from './course-surface.js';
import {groundAt} from './course-terrain.js';
import {plantFlora,floraSite,floraLibrary,knotted} from './course-flora.js';
import {smooth,lerp,location} from './road-kit.js';
import {sliceMedian} from './road-joins.js';
import {limestoneMaterial} from './course-relief.js';

// Load-time fit of the hand-modelled slice (Generated/road.glb, stations
// 840–1340 m with run-in banks from 624 to 1440 m) to the procedural course.
//
//   ground  the slice terrain, verge and road cut (Shore_Terrain_*) take the
//           Mainland's terrain material, with the same per-vertex site data
//           as the baked terrain, so the apron and the land around it are
//           one surface: no colour band, no ruled edge.
//   road    the slice bed (Poseidonos) is rebuilt in the procedural bed's
//           layout and takes the procedural asphalt material: one tone,
//           one wear, crack and patch pattern through 840 and 1340.
//   paint   the slice's markings take the procedural paint material.
//   rock    the slice's boulders, talus and cut flakes (Shore_Limestone_Rocks)
//           take the hills lane's weathered limestone (course-relief.js),
//           with its cavity shade and height above the slice ground.
//   flora   course-flora.js leaves 600–1470 m empty; plant it here with the
//           same species rules as the neighbouring kilometres, on heights
//           sampled from the slice's own ground.
//
// Call once, after courseDressing(road,course) and before the material
// pass in Tools/play.js:  sliceFit(road,course);
// Returns a report; nothing here runs per frame.

export const GAP=[600,1470];       // stations course-flora.js leaves empty (SKIP 300–735)
const SLICE=[840,1340];

export function sliceFit(road,course){return drain(sliceFitSteps(road,course));}
function drain(steps){for(;;){const r=steps.next();if(r.done)return r.value;}}
// sliceFit in steps for the load's 8 ms slices (Tools/play.js runSliced).
export function* sliceFitSteps(road,course){
  road.updateMatrixWorld(true);
  const find=test=>{let hit=null;road.traverse(o=>{if(!hit&&o.isMesh&&test(o))hit=o;});return hit;};
  const report={};
  const ground=[];
  road.traverse(o=>{if(o.isMesh&&o.name.startsWith('Shore_Terrain_'))ground.push(o);});
  const mainland=find(o=>o.name==='Mainland');
  const cut=ground.filter(o=>o.name==='Shore_Terrain_Cut');
  if(mainland)report.ground=fitGround(ground.filter(o=>!cut.includes(o)),mainland.material,course);
  yield;
  const asphalt=find(o=>o.name.startsWith('Course asphalt'))?.material;
  const bed=find(o=>o.name==='Poseidonos');
  const frames=road.userData.courseRoad?.frames;
  if(asphalt&&bed&&frames)report.road=fitRoad(bed,asphalt,frames,course);
  const paint=find(o=>o.name.startsWith('Course markings'))?.material;
  if(paint)report.paint=fitPaint(road,paint);
  yield;
  const rocks=find(o=>o.name==='Shore_Limestone_Rocks');
  const lay=ground.length?sliceGround(ground):()=>null;
  // The bake dips under the hand-modelled banks. Keep the existing 4 m
  // triangle index for driving and the camera, including the overlap at joins.
  const cutHeight=road.userData.dressing?.cutHeight;
  road.userData.driveGround=(x,z)=>{
    const h=groundAt(x,z),bank=lay(x,z);
    // The rest of the route can gain a raised rock skin after load.
    const skin=road.userData.relief?.skin;
    const base=skin&&h>.3?h+Math.max(0,skin.at(x,z)):h;
    return Math.max(base,bank??-Infinity,cutHeight?.(x,z)??-Infinity);
  };
  yield;
  const solids=[];
  if(rocks)report.rocks=yield* fitRocks(rocks,lay,true,solids);
  if(cut.length)report.cut=yield* fitRocks(cut[0],cutFoot(cut[0],course),false);
  yield;
  yield;
  report.solids=rockBodies(road,course,solids);
  report.faces=yield* rockFaces(road,course);
  report.flora=plantSlice(road,course,ground,lay);
  if(cut.length)report.sunk=sinkBehind(cut[0],ground.filter(o=>!cut.includes(o)),course);
  return report;
}

// The hand-made cut is drawn as beds (Tools/road-joins.js bedCut) that step
// back further than the cut itself, and the ground's two rows just behind the
// face came through the lowest bed as white triangles. They sink under it.
// Last, and drawing only: planting and driving keep the ground as it was.
function sinkBehind(cut,meshes,course){
  const {locate}=stationLocator(course),v=new T.Vector3(),crest=new Map();
  const each=(mesh,f)=>{const p=mesh.geometry.attributes.position;for(let j=0;j<p.count;j++){v.fromBufferAttribute(p,j).applyMatrix4(mesh.matrixWorld);const q=locate(v.x,v.z);if(q&&q.u<0)f(q,Math.round(q.s/2),p,j);}};
  each(cut,(q,k)=>crest.set(k,Math.max(crest.get(k)??-Infinity,v.y)));
  let count=0;
  for(const mesh of meshes)each(mesh,(q,k,p,j)=>{
    if(q.gap<3.3||q.gap>4.6||v.y-q.y<.1||!(Math.min(crest.get(k-1)??-Infinity,crest.get(k)??-Infinity,crest.get(k+1)??-Infinity)>v.y+1))return;
    p.setY(j,p.getY(j)-.9);p.needsUpdate=true;count++;
  });
  return count;
}

// Contact circles for rocks that stand more than half a metre out of the
// ground: the slice's stones (points at bumper height, from fitRocks) and the
// hills' outcrops along their long axis. They join the dressing's boulders,
// which Tools/colliders.js already turns into bodies. None on the road, its
// shoulder or the first metre and a half beyond, so a car that runs wide
// never meets one there.
export const ROCK_CLEAR=1.5;
function rockBodies(road,course,solids){
  const items=(road.userData.dressing??={}).items??=[];
  const {locate}=stationLocator(course),cells=new Map(),axis=new T.Vector3();
  let count=0;
  function body(x,z,r){
    const p=locate(x,z);
    if(!p||p.gap>18)return;
    r=Math.min(r,p.gap-ROCK_CLEAR);
    if(r<.25)return;
    items.push(['boulder',x,z,r,groundAt(x,z),1,Math.round(p.s/2),{x,z,r}]);count++;
  }
  // One circle for every 1.4 m cell of a stone.
  for(const [stone,x,z] of solids){
    const k=stone+','+Math.floor(x/1.4)+','+Math.floor(z/1.4);
    let c=cells.get(k);if(!c)cells.set(k,c=[1e9,-1e9,1e9,-1e9]);
    c[0]=Math.min(c[0],x);c[1]=Math.max(c[1],x);c[2]=Math.min(c[2],z);c[3]=Math.max(c[3],z);
  }
  for(const [a,b,c,d] of cells.values())body((a+b)/2,(c+d)/2,Math.min(.9,Math.max(.25,.5*Math.max(b-a,d-c))));
  for(const o of road.userData.relief?.outcrops??[]){
    if(o.top-groundAt(o.x,o.z)<.5)continue;
    const m=o.matrix;axis.set(m[0],0,m[2]).normalize();
    const r=Math.max(.3,.4*Math.min(o.L,o.D)),reach=Math.max(0,.42*o.L-r),n=Math.ceil(reach/r);
    for(let k=-n;k<=n;k++){const t=n?k/n*reach:0;body(o.x+axis.x*t,o.z+axis.z*t,r);}
  }
  return count;
}

// Steep faces as rows of points along their foot, for the contact world: a
// face steeper than about 50 degrees that rises over a metre is hit, gentler
// ground is driven. The inland side only, where the ground data has such
// faces (stations); never nearer the asphalt than the rock itself.
export const FACES=[[366,386],[1560,1710],[2740,3140],[5940,5990],[6704,8806],[9104,9304],[9540,9916]];
const FACE={reach:16,steep:1.19,rise:1,clear:1.5};
// A row of points in pieces up to 6 m long that keep within `off` metres of it.
function pieces(run,off){
  const out=[run[0]];
  for(let i=0;i<run.length-1;){
    let j=i+1;
    for(let k=i+2;k<run.length&&run[k].s-run[i].s<=6;k++){
      const A=run[i],B=run[k],l=Math.hypot(B.x-A.x,B.z-A.z);
      if(run.slice(i+1,k).every(q=>Math.abs((q.x-A.x)*(B.z-A.z)-(q.z-A.z)*(B.x-A.x))/l<off))j=k;
    }
    out.push(run[j]);i=j;
  }
  return out;
}
export function* rockFaces(road,course){
  const P=course.points,h=road.userData.driveGround,runs=road.userData.rockFaces=[];
  for(const [from,to] of FACES){
    let run=null;
    for(let i=from/2;i<=to/2&&i<P.length-1;i++){
      if(i%60===0)yield;
      const p=P[i],a=P[i-1],b=P[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
      // Out from the middle of the road, inland.
      const nx=(b[1]-a[1])/l,nz=-(b[0]-a[0])/l,at=u=>h(p[0]+nx*u,p[1]+nz*u);
      let foot=null,u=p[3]+FACE.clear,lo=at(u);
      for(;u<p[3]+FACE.reach;u+=.5){
        const hi=at(u+.5);
        if(hi-lo>FACE.steep*.5){
          // Does it go on rising to a metre at that slope?
          let top=hi,v=u+.5;
          while(top-lo<=FACE.rise){const n=at(v+.5);if(n-top<=FACE.steep*.5)break;top=n;v+=.5;}
          if(top-lo>FACE.rise){foot=u+.25;break;}
        }
        lo=hi;
      }
      if(foot===null)continue;
      // One row while the face goes on; a few metres of gentler ground
      // or a foot that steps back is still the same cut: two row ends there
      // would make a funnel that stops a sliding car.
      const point={x:p[0]+nx*foot,z:p[1]+nz*foot,nx,nz,s:i*2,foot};
      if(!run||i*2-run.at(-1).s>14||Math.abs(foot-run.at(-1).foot)>9)runs.push(run=[]);
      run.push(point);
    }
  }
  // The drawn retaining walls (Tools/course-dressing.js retaining) the same way.
  // Their ends turn 3.5 m away from the road over 17.5 m: a square end, or
  // the slot behind it, stops a car.
  road.userData.wallFaces=(road.userData.dressing?.wallRows??[]).map(r=>{
    const out=pieces(r.map(([x,z,s])=>({x,z,s})),.06).map(q=>[q.x,q.z,q.s]);
    const turn=([x,z,s],d)=>{
      const i=Math.min(P.length-2,Math.max(1,s>>1)),a=P[i-1],b=P[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]),tx=(b[0]-a[0])/l,tz=(b[1]-a[1])/l;
      const n=Math.sign((x-P[i][0])*tz-(z-P[i][1])*tx);
      return [x+tx*17.5*d+tz*3.5*n,z+tz*17.5*d-tx*3.5*n,s+18*d];
    };
    return [turn(out[0],-1),...out,turn(out.at(-1),1)];
  });
  let count=0;
  road.userData.rockFaces=runs.map(run=>{
    // The line a sliding car feels: single teeth and notches of the 2 m
    // stations taken out, corners eased.
    const f=run.map(q=>q.foot);
    let mid=f.map((_,i)=>{const w=f.slice(Math.max(0,i-2),i+3).sort((x,y)=>x-y);return w[w.length>>1];});
    for(let k=0;k<6;k++)mid=mid.map((v,i)=>((mid[i-1]??v)+2*v+(mid[i+1]??v))/4);
    run.forEach((q,i)=>{const d=mid[i]-f[i];q.x+=q.nx*d;q.z+=q.nz*d;});
    const out=pieces(run,.2);
    // Both ends slant back into the hill, so none stands out as a post.
    const end=(q,dir)=>({x:q.x+1.8*q.nx+dir*9*-q.nz,z:q.z+1.8*q.nz+dir*9*q.nx,s:q.s});
    out.unshift(end(run[0],-1));out.push(end(run.at(-1),1));
    count+=out.length-1;
    return out.map(q=>[q.x,q.z,q.s]);
  });
  return count;
}

// ---------------------------------------------------------------- ground

function fitGround(meshes,material,course){
  const {locate}=stationLocator(course),field=bakedField();
  const v=new T.Vector3();
  let count=0;
  for(const mesh of meshes){
    const g=mesh.geometry,p=g.attributes.position;
    const a=new Float32Array(p.count*4),b=new Float32Array(p.count*4),c=new Float32Array(p.count*2);
    for(let j=0;j<p.count;j++){
      v.fromBufferAttribute(p,j).applyMatrix4(mesh.matrixWorld);
      // Distance beyond the road edge and height above it from this vertex,
      // as terrainSite() does; shore, green and beach weights from the baked
      // terrain under it, interpolated as the Mainland interpolates them.
      const q=locate(v.x,v.z),w=field(v.x,v.z);
      a.set([q?q.gap:999,q?v.y-q.y:0,w[0],w[1]],j*4);
      b.set([0,0,0,w[2]],j*4);
      if(q&&q.gap<80)c.set([q.s,q.u],j*2);
    }
    g.setAttribute('site',new T.BufferAttribute(a,4));
    g.setAttribute('surf',new T.BufferAttribute(b,4));
    g.setAttribute('track',new T.BufferAttribute(c,2));
    mesh.material=material;
    // Shaded by Tools/course-surface.js, not the generic Attica_ grain in play.js.
    mesh.userData.ownShading=true;
    mesh.castShadow=mesh.receiveShadow=true;
    count+=p.count;
  }
  return {meshes:meshes.length,vertices:count};
}

// (shore, green, beach) of the baked terrain (Content/Terrain.json) at a
// plan point, barycentric over its triangle. Codes as terrainSite() reads
// them: 4 shore, 5 near shore, 7 and 8 green patches, 3 beach.
function bakedField(){
  const {vertices:v,batches}=terrain,grid=new Map(),cell=2400;
  for(const f of batches)for(let j=0;j<f.length;j+=3){
    const a=f[j]*5,b=f[j+1]*5,c=f[j+2]*5;
    const x0=Math.floor(Math.min(v[a],v[b],v[c])/cell),x1=Math.floor(Math.max(v[a],v[b],v[c])/cell);
    const z0=Math.floor(Math.min(v[a+2],v[b+2],v[c+2])/cell),z1=Math.floor(Math.max(v[a+2],v[b+2],v[c+2])/cell);
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
      const k=x*65536+z;
      if(!grid.has(k))grid.set(k,[]);
      grid.get(k).push(a,b,c);
    }
  }
  const shore=c=>c===4?1:c===5?.6:0,green=c=>c===7?.7:c===8?1:0;
  return (x,z)=>{
    const list=grid.get(Math.floor(x/24)*65536+Math.floor(z/24))??[];
    for(let j=0;j<list.length;j+=3){
      const a=list[j],b=list[j+1],c=list[j+2];
      const u=x*100-v[a],w=z*100-v[a+2];
      const bx=v[b]-v[a],bz=v[b+2]-v[a+2],cx=v[c]-v[a],cz=v[c+2]-v[a+2];
      const det=bx*cz-bz*cx;
      const r=(u*cz-w*cx)/det,s=(w*bx-u*bz)/det;
      if(r<-1e-7||s<-1e-7||r+s>1.0000001)continue;
      const k=[1-r-s,r,s],codes=[v[a+3],v[b+3],v[c+3]];
      let sh=0,gr=0,be=0;
      for(let i=0;i<3;i++){sh+=k[i]*shore(codes[i]);gr+=k[i]*green(codes[i]);be+=k[i]*(codes[i]===3?1:0);}
      return [sh,gr,be];
    }
    return [0,0,0];
  };
}
function hash(x,z){const h=Math.sin(x*127.1+z*311.7)*43758.5453;return h-Math.floor(h);}

// ---------------------------------------------------------------- road

// The slice bed has two vertices per 2 m row. Rebuild it with the four
// columns of the procedural bed (Tools/course-road.js) on the joined frames,
// so lane wear and the median follow the paint, and give it the attributes
// the procedural asphalt shader reads (Tools/course-surface.js).
function fitRoad(mesh,asphalt,frames,course){
  const loc=stationLocator(course),mouths=junctions(course);
  const junctionWeight=s=>{
    let w=0;
    for(const m of mouths)w=Math.max(w,1-Math.min(1,Math.max(0,Math.abs(s-m.s)-m.width/2)/35));
    return w;
  };
  const xyz=[],rgb=[],uv=[],lane=[],roadSite=[],index=[];
  const inv=new T.Matrix4().copy(mesh.matrixWorld).invert(),v=new T.Vector3();
  for(let s=SLICE[0],row=0;s<=SLICE[1];s+=2,row++){
    const f=frames[s/2],raw=loc.frames[s/2];
    // The course's own divider (raw) at the joins, the slice section inside,
    // so the shader's lane joints, gutter and patches meet the procedural
    // road at 840 and 1340 and follow the slice paint in between.
    const k=smooth(Math.min(s-SLICE[0],SLICE[1]-s)/30);
    const median=sliceMedian(s,SLICE);
    const w=lerp(raw.w,6.74+median,k),div=lerp(raw.div,median,k);
    // Course-road's tone variation, from the slice albedo at each join.
    const light=.089+.004*Math.sin(s*.075)+.002*Math.sin(s*.357);
    const tone=[light,light*.978,light*.944].map((c,j)=>lerp([.089,.087,.084][j],c,k));
    for(const u of [-f.w,-f.div-.04,f.div+.04,f.w]){
      v.fromArray(location(f,u,0)).applyMatrix4(inv);
      xyz.push(v.x,v.y,v.z);
      rgb.push(...tone);
      uv.push(1+s/500,.5+(u-Math.sign(u)*f.div)/13.48);
      lane.push(s,u,w,div);
      roadSite.push(junctionWeight(s),urbanAt(s)?1:0);
    }
    if(s<SLICE[1])for(let j=0;j<3;j++){
      const q=row*4+j;
      index.push(q,q+1,q+5,q,q+5,q+4);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('lane',new T.Float32BufferAttribute(lane,4));
  g.setAttribute('roadSite',new T.Float32BufferAttribute(roadSite,2));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  mesh.geometry.dispose();
  mesh.geometry=g;
  mesh.material=asphalt;
  mesh.receiveShadow=true;
  return {rows:xyz.length/12,triangles:index.length/3};
}

// ---------------------------------------------------------------- rock

// The hills lane's limestone (Tools/course-relief.js limestoneMaterial) on the
// slice's rock: one mesh of about 3,000 separate stones (boulders, talus,
// waterline strata and the flakes over the inland cut). As a plain mesh the
// material reads two attributes: rockAO, the cavity shade (as rockShape()
// bakes it for the outcrops) times a per-stone tone, since a plain mesh has
// no per-instance seed; and rockH, the height above the slice's own ground,
// for the contact darkening and soil ramp at the ground line.
//
// The inland cut (Shore_Terrain_Cut, the bedded faces of the slice ground)
// takes the same material, as the procedural rock-cut face does; its rockH
// is the height above the foot of the cut at that station.
function cutFoot(mesh,course){
  const {locate}=stationLocator(course),p=mesh.geometry.attributes.position,v=new T.Vector3();
  mesh.updateMatrixWorld(true);
  const foot=new Map(),crest=new Map();
  for(let j=0;j<p.count;j++){
    v.fromBufferAttribute(p,j).applyMatrix4(mesh.matrixWorld);
    const q=locate(v.x,v.z);if(!q)continue;
    const k=Math.round(q.s/2);
    foot.set(k,Math.min(foot.get(k)??Infinity,v.y));
    crest.set(k,Math.max(crest.get(k)??-Infinity,v.y));
  }
  // As the procedural face (course-dressing.js): height above the foot,
  // tapering to the soil within a metre of the crest, at most 6 m.
  return (x,z,y)=>{
    const q=locate(x,z);if(!q)return null;
    const k=Math.round(q.s/2);let lo=Infinity,hi=-Infinity;
    for(let d=-2;d<=2;d++){lo=Math.min(lo,foot.get(k+d)??Infinity);hi=Math.max(hi,crest.get(k+d)??-Infinity);}
    if(lo===Infinity)return null;
    return y-Math.min(y-lo,(hi-y)*1.5+.05,6);
  };
}
function* fitRocks(mesh,ground,stones=true,solids=null){
  const g=mesh.geometry,p=g.attributes.position,n=p.count;
  const idx=g.index?g.index.array:Uint32Array.from({length:n},(_,i)=>i);
  if(!g.attributes.normal)g.computeVertexNormals();
  const N=g.attributes.normal;
  const w=new Float32Array(n*3),v=new T.Vector3();
  mesh.updateMatrixWorld(true);
  for(let j=0;j<n;j++){v.fromBufferAttribute(p,j).applyMatrix4(mesh.matrixWorld);w[j*3]=v.x;w[j*3+1]=v.y;w[j*3+2]=v.z;}
  // Weld by position: smooth groups split vertices along the sharp edges.
  const weld=new Int32Array(n),keys=new Map();
  for(let j=0;j<n;j++){
    if(j%8192===8191)yield;
    const k=Math.round(w[j*3]*500)+','+Math.round(w[j*3+1]*500)+','+Math.round(w[j*3+2]*500);
    let q=keys.get(k);if(q===undefined){q=j;keys.set(k,j);}weld[j]=q;
  }
  // Stones: connected sets of welded vertices.
  const up=Int32Array.from({length:n},(_,i)=>i);
  const root=a=>{while(up[a]!==a){up[a]=up[up[a]];a=up[a];}return a;};
  const join=(a,b)=>{a=root(a);b=root(b);if(a!==b)up[a]=b;};
  for(let t=0;t<idx.length;t+=3){const a=weld[idx[t]];join(a,weld[idx[t+1]]);join(a,weld[idx[t+2]]);}
  // Cavity shade: concave vertices (neighbour mean in front of the normal)
  // darken, overhangs darken, as rockShape() does.
  const sum=new Float32Array(n*4),len=new Float32Array(n),nrm=new Float32Array(n*3);
  for(let j=0;j<n;j++){const q=weld[j];nrm[q*3]+=N.getX(j);nrm[q*3+1]+=N.getY(j);nrm[q*3+2]+=N.getZ(j);}
  yield;
  for(let t=0;t<idx.length;t+=3)for(let k=0;k<3;k++){
    if(k===0&&t%24576===24573)yield;
    const a=weld[idx[t+k]],b=weld[idx[t+(k+1)%3]];
    for(const [x,y] of [[a,b],[b,a]]){
      sum[x*4]+=w[y*3];sum[x*4+1]+=w[y*3+1];sum[x*4+2]+=w[y*3+2];sum[x*4+3]++;
      len[x]+=Math.hypot(w[y*3]-w[x*3],w[y*3+1]-w[x*3+1],w[y*3+2]-w[x*3+2]);
    }
  }
  // Mainland world matrix is the identity; the rock's own normals are in
  // its local frame, which only rotates and scales uniformly.
  const nm=new T.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const ao=new Float32Array(n),rh=new Float32Array(n),tone=new Map();
  yield;
  for(let j=0;j<n;j++){
    if(j%2048===2047)yield;
    const q=weld[j],c=sum[q*4+3]||1;
    v.set(nrm[q*3],nrm[q*3+1],nrm[q*3+2]).applyMatrix3(nm).normalize();
    const mx=sum[q*4]/c-w[q*3],my=sum[q*4+1]/c-w[q*3+1],mz=sum[q*4+2]/c-w[q*3+2];
    const l=len[q]/c||1,concave=(mx*v.x+my*v.y+mz*v.z)/l;
    const r=root(q);
    if(!tone.has(r))tone.set(r,stones?.84+.3*hash(w[r*3]*.37,w[r*3+2]*.53):1);
    // The cut's beds are broad: weight its cavities as the face's joints
    // and overhangs (0.4 to 1 in course-dressing.js), with their mean
    // shade (about 0.8) over the whole face.
    ao[j]=stones?Math.min(1,Math.max(.55,1-2.2*concave))*(v.y<-.2?.8:1)*tone.get(r)
      :.8*Math.min(1,Math.max(.4,1-6*concave))*(v.y<-.2?.62:v.y<.15?.8:1);
    // Height above the slice ground (the baked terrain beyond it).
    const x=w[j*3],z=w[j*3+2];
    let y;
    y=ground(x,z,w[j*3+1]+.3);if(y===null)y=groundAt(x,z);
    rh[j]=w[j*3+1]-y;
  }
  // Points at bumper height on the stones that stand over half a metre.
  if(solids){
    const top=new Map();
    for(let j=0;j<n;j++){const r=root(weld[j]);if(rh[j]>(top.get(r)??0))top.set(r,rh[j]);}
    for(let j=0;j<n;j++){const r=root(weld[j]);if(top.get(r)>.5&&rh[j]>.2&&rh[j]<1.1&&weld[j]===j)solids.push([r,w[j*3],w[j*3+2]]);}
  }
  g.setAttribute('rockAO',new T.BufferAttribute(ao,1));
  g.setAttribute('rockH',new T.BufferAttribute(rh,1));
  for(const a of ['color','site','surf','track'])g.deleteAttribute(a);
  mesh.material=limestoneMaterial();
  mesh.userData.ownShading=true;
  mesh.castShadow=mesh.receiveShadow=true;
  return {vertices:n,stones:tone.size};
}

// ---------------------------------------------------------------- paint

// Same material as the procedural markings: chalk albedo with the worn,
// chipped paint shader. Widths already match (centre and edge 0.11 m,
// dashes 0.124 m, hatching 0.16 m).
function fitPaint(road,paint){
  const chalk=[.65,.63,.55];
  let n=0;
  road.traverse(o=>{
    if(!o.isMesh||o.material?.name!=='Chalk paint'||o.material===paint)return;
    const p=o.geometry.attributes.position,rgb=new Float32Array(p.count*3);
    for(let j=0;j<p.count;j++)rgb.set(chalk,j*3);
    o.geometry.setAttribute('color',new T.BufferAttribute(rgb,3));
    o.material=paint;
    o.receiveShadow=true;
    n++;
  });
  return {meshes:n};
}

// ---------------------------------------------------------------- flora

// Heights from the slice's ground triangles, on a 4 m plan grid.
function sliceGround(meshes){
  const cell=4,grid=new Map(),tris=[];
  const key=(x,z)=>Math.floor(x/cell)*131071+Math.floor(z/cell);
  const v=new T.Vector3();
  for(const mesh of meshes){
    const g=mesh.geometry,p=g.attributes.position,idx=g.index?g.index.array:null;
    const n=idx?idx.length:p.count,base=tris.length/3;
    const w=[];
    for(let j=0;j<p.count;j++){v.fromBufferAttribute(p,j).applyMatrix4(mesh.matrixWorld);w.push(v.x,v.y,v.z);}
    for(let t=0;t<n;t+=3){
      const a=idx?idx[t]:t,b=idx?idx[t+1]:t+1,c=idx?idx[t+2]:t+2;
      const id=tris.length/9;
      tris.push(w[a*3],w[a*3+1],w[a*3+2],w[b*3],w[b*3+1],w[b*3+2],w[c*3],w[c*3+1],w[c*3+2]);
      const xs=[w[a*3],w[b*3],w[c*3]],zs=[w[a*3+2],w[b*3+2],w[c*3+2]];
      for(let x=Math.floor(Math.min(...xs)/cell);x<=Math.floor(Math.max(...xs)/cell);x++)
        for(let z=Math.floor(Math.min(...zs)/cell);z<=Math.floor(Math.max(...zs)/cell);z++){
          const k=x*131071+z;
          if(!grid.has(k))grid.set(k,[]);
          grid.get(k).push(id);
        }
    }
  }
  // below: the highest surface under that height (a stone on a cut face
  // stands on the talus, not on the cliff top behind it), else the lowest.
  return (x,z,below=Infinity)=>{
    let best=null,low=null;
    for(const id of grid.get(key(x,z))??[]){
      const o=id*9,ax=tris[o],az=tris[o+2],bx=tris[o+3]-ax,bz=tris[o+5]-az,cx=tris[o+6]-ax,cz=tris[o+8]-az;
      const det=bx*cz-bz*cx;
      if(Math.abs(det)<1e-9)continue;
      const u=x-ax,w=z-az,r=(u*cz-w*cx)/det,s=(w*bx-u*bz)/det;
      if(r<-1e-6||s<-1e-6||r+s>1+1e-6)continue;
      const y=tris[o+1]*(1-r-s)+tris[o+4]*r+tris[o+7]*s;
      if(y<=below&&(best===null||y>best))best=y;
      if(low===null||y<low)low=y;
    }
    return best??low;
  };
}

// Art/coast.py _verge: flat gravel to the outer edge of the mapped service
// roads and car parks, metres from the route, by slice station t = s − 840.
function verge(s,u){
  const t=s-840,sm=x=>smooth(x);
  if(u<0)return 8.8+14.2*sm((t-99)/11)*sm((181-t)/11);
  return 8.8+8.05*sm((t-239)/12)*sm((473-t)/12)+3.45*sm((t-267)/15)*sm((425-t)/15);
}

function random(seed){
  seed=seed>>>0||1;
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
function noise(x,z){
  const xi=Math.floor(x),zi=Math.floor(z),xf=x-xi,zf=z-zi;
  const u=xf*xf*(3-2*xf),v=zf*zf*(3-2*zf);
  const a=hash(xi,zi),b=hash(xi+1,zi),c=hash(xi,zi+1),d=hash(xi+1,zi+1);
  return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;
}
const fbm=(x,z)=>noise(x,z)*.55+noise(x*2.13+17,z*2.13+9)*.3+noise(x*4.7+3,z*4.7+41)*.15;
const step=(a,b,x)=>smooth((x-a)/(b-a));

// The plant list for 600–1470 m. Rules 1 (mapped trees), 4 (olive terraces)
// and 5 (stands, understorey, dry grass) of floraPlan in course-flora.js,
// with the same constants, outside the town and with no join tint. Ground is
// the slice's own mesh where it has one, the baked terrain elsewhere.
export function slicePlan(course,ground,existing=[],overhead=[]){
  const {points,shore}=course,lib=floraLibrary(),site=floraSite(course);
  const r=random(1340),plants=[],trunks=new Map(),tkey=(x,z)=>Math.floor(x/8)*65536+Math.floor(z/8);
  const lo=GAP[0]/2,hi=GAP[1]/2;
  const remember=(x,z,rad)=>{const k=tkey(x,z);if(!trunks.has(k))trunks.set(k,[]);trunks.get(k).push([x,z,rad]);};
  // Neighbouring route plants keep their spacing across the gap's ends.
  for(const p of existing)if(p.cls<2&&p.i>=lo-30&&p.i<=hi+30)remember(p.x,p.z,p.cls===0?p.r*.5:p.r*.6);
  function crowded(x,z,rad,factor){
    for(let a=-8;a<=8;a+=8)for(let b=-8;b<=8;b+=8)
      for(const t of trunks.get(tkey(x+a,z+b))??[])
        if(Math.hypot(t[0]-x,t[1]-z)<(t[2]+rad)*factor)return true;
    return false;
  }
  function frame(i){
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const l=Math.hypot(b[0]-a[0],b[1]-a[1]);
    return {rx:-(b[1]-a[1])/l,rz:(b[0]-a[0])/l};
  }
  const height=(x,z,surface)=>{
    const h=ground(x,z);
    if(h!==null){if(surface)surface.code=9;return h;}
    const y=groundAt(x,z,surface);
    // The bake tucks the terrain under the slice banks at −0.5 m.
    return y>-.4?y:-1;
  };
  function at(x,z){
    const surface={},y=height(x,z,surface);
    if(y<=-1)return null;
    const e=height(x+1.5,z),w=height(x-1.5,z),n=height(x,z+1.5),sth=height(x,z-1.5);
    const gx=(e-w)/3,gz=(n-sth)/3;
    const E=height(x+4,z),W=height(x-4,z),N=height(x,z+4),S=height(x,z-4);
    if([e,w,n,sth,E,W,N,S].some(h=>h<=-1))return null;
    const wide=Math.hypot((E-W)/8,(N-S)/8);
    const near=[e,w,n,sth].map(h=>Math.abs(h-y)/1.5);
    return {y,code:surface.code,slope:Math.max(Math.hypot(gx,gz),wide,...near),gx,gz,gully:(E+W+N+S-4*y)/16};
  }
  function fits(kind,v,x,z,s,opts={}){
    const item=lib[kind][v],rad=item.radius*s,cls=item.cls;
    const {gap,i}=site.road(x,z);
    if(i<lo||i>hi)return null;
    const trunkGap=cls===0?Math.max(2.2,rad*.45):cls===1?Math.max(.9,rad*.8+.3):opts.mat?rad*.9:.5;
    if(gap<trunkGap)return null;
    const {rx,rz}=frame(i),u=(x-points[i][0])*rx+(z-points[i][1])*rz;
    // Keep the slice's gravel verge, service roads and car parks clear.
    if(2*i>=624&&2*i<=1440&&Math.abs(u)<verge(2*i,u)+(cls===0?2.5:cls===1?1.2:.4))return null;
    if(cls===0&&overhead.some(([ox,oz])=>Math.hypot(ox-x,oz-z)<3.5))return null;
    const g=at(x,z);
    if(!g)return null;
    if(g.y<(cls===2?.25:.45))return null;
    if(g.code===10||g.code===2||g.code===4||g.code===0)return null;
    if(g.code===1&&!opts.walk)return null;
    if(g.code===3&&!opts.sand)return null;
    if(g.slope>(cls===0?.78:cls===1?.95:.7))return null;
    if(u>0&&u+rad*.5>shore[i])return null;
    if(site.building(x,z)<(cls===0?1.2+rad*.25:cls===1?.35:.2))return null;
    const foot=cls===0?.45*s:cls===1?rad*.6:.25;
    let y=g.y,top=g.y;
    for(const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const h=height(x+a*foot,z+b*foot);
      if(h>-1){y=Math.min(y,h);top=Math.max(top,h);}
    }
    // A mat lies on the slope, as in course-flora.js.
    if(opts.mat){
      const reach=rad*.6;
      for(const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]])
        if(Math.abs(height(x+a*reach,z+b*reach)-g.y-(g.gx*a+g.gz*b)*reach)>(cls===2?.12:.38))return null;
      return {y:g.y-(cls===2?.02:.08),g,i};
    }
    if(top-y>(cls===0?.9:cls===1?.45:.25))return null;
    return {y:y-(cls===0?.12+g.slope*.25:.06),g,i};
  }
  function add(kind,v,x,z,s,opts={}){
    v=v%lib[kind].length;
    const item=lib[kind][v],rad=item.radius*s;
    if(item.cls===0&&crowded(x,z,rad,opts.spacing??.55))return false;
    if(item.cls===1&&crowded(x,z,rad*.6,.7))return false;
    const ok=fits(kind,v,x,z,s,opts);
    if(!ok)return false;
    const yaw=r()*Math.PI*2;
    const lean=opts.mat?Math.atan(Math.hypot(ok.g.gx,ok.g.gz)):item.cls===0&&kind!=='cypress'&&kind!=='fan'?Math.min(.12,ok.g.slope*.15+r()*.05):0;
    const tilt=Math.atan2(-ok.g.gz,-ok.g.gx);
    const dry=step(0,.8,ok.g.slope)*.1,j=r()*.12-.06;
    const tint=opts.tint??[1+j+dry*.6,1+j+dry*.3,1+j-dry];
    plants.push({kind,v,x,y:ok.y,z,s,sy:s*(.92+r()*.16),yaw,lean,tilt,tint,i:ok.i,cls:item.cls,r:rad});
    if(item.cls<2)remember(x,z,item.cls===0?rad*.5:rad*.6);
    return true;
  }
  const beach=s=>s<1208;
  // 1. Mapped trees.
  for(const [i,x,z,conifer] of town.trees){
    if(i<lo||i>hi)continue;
    const h=hash(x,z),{rx,rz}=frame(i);
    const u=(x-points[i][0])*rx+(z-points[i][1])*rz,sea=u>0?shore[i]-u:99;
    const kind=conifer?(h<.75?'pine':'cypress'):sea<22?(h<.45?'tamarisk':h<.75?'pine':'eucalyptus')
      :h<.55?'pine':h<.75?'olive':h<.88?'eucalyptus':'cypress';
    add(kind,Math.floor(hash(z,x)*5),x,z,.8+.35*r(),{sand:kind==='tamarisk'});
  }
  // 4. Olive terraces on the inland slopes.
  for(let i=Math.ceil(lo/5)*5;i<=hi;i+=5){
    const [x,z]=points[i],{rx,rz}=frame(i);
    if(fbm(x/160+40,z/160-12)<.62)continue;
    for(let row=0;row<8;row++){
      const u=-(site.edge[i]+8+row*(6+r()*1.5));
      const X=x+rx*u+(r()-.5)*1.6,Z=z+rz*u+(r()-.5)*1.6;
      if(fbm(X/60,Z/60)<.4||r()<.25)continue;
      const g=at(X,Z);
      if(!g||g.slope<.1||g.slope>.6)continue;
      add('olive',Math.floor(r()*4),X,Z,.7+.4*r(),{spacing:.4});
    }
  }
  // 5. Stands, scattered trees, understorey and dry grass.
  const seen=new Set();
  for(let i=lo;i<=hi;i+=2){
    const [x,z]=points[i],{rx,rz}=frame(i),s=2*i;
    for(let u=-150;u<=150;u+=4){
      const X0=x+rx*u,Z0=z+rz*u,cx=Math.floor(X0/6),cz=Math.floor(Z0/6),k=cx*100003+cz;
      if(seen.has(k))continue;
      seen.add(k);
      const X=(cx+hash(cx,cz))*6,Z=(cz+hash(cz+7,cx-3))*6;
      if(Math.abs(u)-site.edge[i]<1)continue;
      const sea=u>0?shore[i]-u:99;
      const g=at(X,Z);
      if(!g)continue;
      const hollow=step(.02,.25,g.gully),ridge=step(.05,.3,-g.gully);
      const stand=step(.47,.58,fbm(X/140,Z/140)+.2*hollow-.12*ridge);
      const roll=hash(X*1.3,Z*.7),far=step(60,150,Math.abs(u));
      // The inland hillside over the cut (docs/street/0-2750.md, 840 to 1340).
      const hill=u<0?step(790,880,s):0;
      let tree=null;
      if(sea<26&&beach(s)){
        if(roll<.2)tree=roll<.09?'tamarisk':roll<.13?'eucalyptus':'pine';
      }else{
        // Above the cut the hill is maquis with hardly a tree on it; the
        // pines keep to the resort side before 840 m.
        const p=(.005+.72*stand+.1*hollow)*(1-.45*far)*(1-.9*hill);
        if(roll<p)tree=roll<p*.92?'pine':'cypress';
        else if(roll<p+.008)tree='olive';
      }
      if(tree)add(tree,Math.floor(hash(cx,cz+5)*5),X,Z,.7+.45*hash(cz,cx),{sand:tree==='tamarisk'});
      if(Math.abs(u)>(hill?150:110))continue;
      const patch=step(.4,.62,fbm(X/38+9,Z/38));
      let scrub=(.07+.5*patch+.35*stand+.3*hollow)*(1-.45*far)*(1-.4*ridge);
      // Bushes stand shoulder to shoulder there, in drifts with stony gaps.
      const drift=step(.3,.5,fbm(X/26-3,Z/26+8)+.2*hollow-.12*ridge);
      if(hill)scrub=scrub*(1-hill)+hill*(.16+.8*drift);
      const mats=(.16+.7*Math.max(patch,hill*drift)+.15*hollow)*(1-.55*stand)*(1-.35*ridge)*(u>0?.6:1);
      // Behind the sea wall the bushes stand in groups with the sea between,
      // not in one closed hedge.
      if(u>0)scrub*=.15+.85*step(.47,.6,fbm(X/14-6,Z/14+21));
      const knot=step(.4,.58,fbm(X/10+31,Z/10-12));
      for(let j=0;j<2;j++){
        const h=hash(X*1.7+j*9.3,Z*.6+j*4.1);
        if(h>mats*(.25+1.15*knot))continue;
        const [sx,sz]=knotted(X,Z,cx,cz,j,3);
        add('thicket',Math.floor(hash(sx,sz)*4),sx,sz,.55+1.05*hash(sz,sx)**2,{mat:true});
      }
      for(let j=0;j<(hill?4:3);j++){
        const h=hash(X+j*13.1,Z-j*7.7);
        if(h>scrub*(.35+.95*knot))continue;
        const [sx,sz]=knotted(X,Z,cx,cz,j,0);
        const kind=hill>.5?(h<scrub*(.2+.6*drift)?'lentisk':h<scrub*(.55+.35*drift)?'garrigue':'cushion'):stand>.5?(h<scrub*.45?'lentisk':h<scrub*.7?'garrigue':'cushion')
          :(h<scrub*.15?'lentisk':h<scrub*.45?'garrigue':'cushion');
        add(kind,Math.floor(hash(sx,sz)*4),sx,sz,(u>0?.4+1.25*hash(sz,sx)**3:.45+1.05*hash(sz,sx)**2)*(kind==='lentisk'?1+.3*hill*drift:1));
      }
      if(Math.abs(u)-site.edge[i]<36){
        const grass=.35*step(.35,.6,fbm(X/25-4,Z/25+8))*(1-stand*.6);
        for(let j=0;j<4;j++){
          const h=hash(X-j*3.3,Z+j*5.1);
          if(h>grass)continue;
          const gx=X+(hash(cx-j,cz+1)-.5)*6,gz=Z+(hash(cz-j,cx+2)-.5)*6;
          add('grass',Math.floor(hash(gz,gx)*3),gx,gz,.7+.7*h,{mat:true});
        }
      }
    }
  }
  return plants;
}

function plantSlice(road,course,meshes,lay){
  const ground=lay??(meshes.length?sliceGround(meshes):()=>null);
  let existing=[];
  road.traverse(o=>{if(o.name==='Flora'&&o.plants)existing=o.plants;});
  // Overhead lines from the slice's utility pole run inland over the slope.
  const overhead=[];
  road.traverse(o=>{
    if(!o.isMesh||o.material?.name!=='Cable jacket')return;
    const p=o.geometry.attributes.position,v=new T.Vector3();
    for(let j=0;j<p.count;j+=7){v.fromBufferAttribute(p,j).applyMatrix4(o.matrixWorld);overhead.push([v.x,v.z]);}
  });
  const plants=slicePlan(course,ground,existing,overhead);
  // The flora atlas is painted on a canvas: plan only when there is no DOM.
  if(typeof document!=='undefined')plantFlora(road,plants,'Slice flora');
  const kinds={};
  for(const p of plants)kinds[p.kind]=(kinds[p.kind]||0)+1;
  return {plants:plants.length,kinds};
}
