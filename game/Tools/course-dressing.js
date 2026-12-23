// Land dressing between the road, the town and the sea: farmland on the
// plains, side-road surfaces and ends, the rock cut, boulders, the seafront,
// beaches, moored boats, parked cars, power lines, the start area, stop
// signs and the sand terrace on the hand-modelled stretch.
//
// Everything is deterministic from SEED. Props are merged per route chunk
// into two meshes (standing props that cast shadows, ground overlays that do
// not), plants (olive groves, hedges, scrub, farm cypresses) are batched by
// the flora library (plantFlora, one FloraLOD named 'Dressing flora'), and
// all wires are one LineSegments. Patterns (paving, blocks, gabions,
// furrows, crop rows, harvester passes, meadow, planks) are procedural in the
// fragment shader from a per-vertex attribute that carries the surface's own
// UVs in metres, so nothing stretches.
//
// Ground overlays are cut out of the terrain's own triangles (drape), so they
// lie in its planes and never tilt across a slope or float over a hollow;
// they carry per-vertex alpha so field and verge edges fade into the ground
// instead of ending in a hard line. Tests/dressing.mjs checks every overlay
// vertex and triangle centre against terrainHeight.
//
// courseDressing returns the layout and also stores it on
// road.userData.dressing so other lanes can reuse or replace instances:
//   olives      [x, y, z, scale, yaw] of every grove tree (flora 'olive')
//   parcels     [kind, cx, cz, corner0..3] of every field plot (plan, metres)
//   cars, boats, houses, greenhouses, tanks, boulders, poles, umbrellas,
//   sunbeds, towers, cabins, benches, bins, jetties  (as in round 1)
//   sideRoadKinds  counts of street / lane / track side roads
//   flora       plant counts by kind; the plants themselves are on the
//               'Dressing flora' object (lod.plants, plantFlora records)
//   start       event vehicle slots; stopSigns  number of faced boards
import * as T from 'three';
import terrain from '../Content/Terrain.json' with {type:'json'};
import town from '../Content/Town.json' with {type:'json'};
import {drain} from './steps.js';
import {groundAt,terrainHeight} from './course-terrain.js';
import {plantProps,nettingMesh,carPaint,parkOnGround,VEHICLE_SIZES} from './props.js';
import {courseReliefSteps} from './course-relief.js';
import {plantFlora,floraTriangles} from './course-flora.js';
import {streetClaims} from './course-street.js';
import {farmFree9600} from './map-9600.js';

export const SEED=20261212;
const HINTER_FROM=150,SHRUB_REACH=210; // metres from the route centre line (see courseDressing)
const CHUNK=920;            // route indices (1.84 km) per chunk: six chunks
const SLICE=[300,735];      // indices kept clear around the hand-modelled slice (incl. its apron)
const TOWN=[1982,2773];     // Varkiza, as baked in full-course.py
// Map check against satellite imagery (docs/map/*.md): stations (metres) with no
// farmland at all. 0-2750 is Vouliagmeni town, parks and phrygana hillside.
const NO_FARMS=[[0,5500],[8250,9600]];
const noFarm=j=>NO_FARMS.some(([a,b])=>j*2>=a&&j*2<=b);
// ... and no beach furniture (umbrellas, sunbeds, towers, cabins, boats) where the
// real shore is a restaurant frontage, harbour wall, rock or pebble cove.
const NO_BEACH=[[150,600],[1470,2750],[8250,9600]];
const noBeach=j=>NO_BEACH.some(([a,b])=>j*2>=a&&j*2<=b);

// ---------------------------------------------------------------- helpers
function rng(salt){
  let a=(SEED^Math.imul(salt+1,0x9e3779b1))>>>0;
  const r=()=>{a=a+0x6d2b79f5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
  r.range=(lo,hi)=>lo+(hi-lo)*r();
  r.pick=list=>list[Math.floor(r()*list.length)];
  r.chance=p=>r()<p;
  return r;
}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const lerp=(a,b,t)=>a+(b-a)*t;
const C=hex=>new T.Color().setHex(hex);
function jitter(hex,r,amount=.06){
  const c=C(hex),k=1+(r()-.5)*2*amount;
  return c.multiplyScalar(k);
}

// Course geometry and queries shared by every feature.
function world(course){
  const P=course.points,N=P.length;
  const edge=P.map(p=>Math.max(3.5,p[3]*3.25+p[4]));
  const frame=P.map((p,i)=>{
    const a=P[Math.max(0,i-1)],b=P[Math.min(N-1,i+1)];
    const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
    return [dx/l,dz/l];
  });
  // Route spatial hash, 40 m cells.
  const cell=40,grid=new Map(),key=(x,z)=>Math.floor(x/cell)*65536+Math.floor(z/cell);
  P.forEach(([x,z],i)=>{const k=key(x,z);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i);});
  const W={course,P,N,edge,frame};
  // Plan point d metres right of route index i (negative = left).
  W.at=(i,d)=>{const [c,t]=frame[i];return [P[i][0]-t*d,P[i][1]+c*d];};
  // Plan point with a longitudinal offset too.
  W.atUV=(i,u,d)=>{const [c,t]=frame[i];return [P[i][0]+c*u-t*d,P[i][1]+t*u+c*d];};
  W.yaw=i=>{const [c,t]=frame[i];return Math.atan2(t,c);};
  // True when nothing of the road (half width + kerb + margin m) is near.
  W.roadClear=(x,z,m)=>{
    const gx=Math.floor(x/cell),gz=Math.floor(z/cell);
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
      const list=grid.get((gx+a)*65536+gz+b);
      if(list)for(const j of list){
        const p=P[j],r=edge[j]+.48+m;
        if((x-p[0])**2+(z-p[1])**2<r*r)return false;
      }
    }
    return true;
  };
  // Nearest route index and distance (ring search).
  W.nearest=(x,z,limit=900)=>{
    const gx=Math.floor(x/cell),gz=Math.floor(z/cell);
    let best=-1,bd=Infinity;
    for(let ring=0;ring*cell<limit+cell;ring++){
      for(let a=-ring;a<=ring;a++)for(let b=-ring;b<=ring;b++){
        if(Math.max(Math.abs(a),Math.abs(b))!==ring)continue;
        const list=grid.get((gx+a)*65536+gz+b);
        if(list)for(const j of list){
          const d=(x-P[j][0])**2+(z-P[j][1])**2;
          if(d<bd){bd=d;best=j;}
        }
      }
      if(best>=0&&Math.sqrt(bd)<(ring-.5)*cell)break;
    }
    return [best,Math.sqrt(bd)];
  };
  // Clearance from the road edge (kerb outer line), signed metres.
  W.gap=(x,z)=>{const [j,d]=W.nearest(x,z);return [d-edge[j]-.48,j];};
  W.inSlice=j=>j>=SLICE[0]&&j<=SLICE[1];
  const surface={};
  W.ground=(x,z)=>groundAt(x,z);
  W.code=(x,z)=>{surface.code=-1;const h=groundAt(x,z,surface);return h<-.5?-1:surface.code;};
  W.groundCode=(x,z)=>{surface.code=-1;const h=groundAt(x,z,surface);return [h,surface.code];};
  // Slope angle in degrees from a centred difference over r metres.
  W.slope=(x,z,r=1.5)=>{
    const a=groundAt(x+r,z),b=groundAt(x-r,z),c=groundAt(x,z+r),d=groundAt(x,z-r);
    if(a<-.5||b<-.5||c<-.5||d<-.5)return 90;
    return Math.atan(Math.hypot(a-b,c-d)/(2*r))*180/Math.PI;
  };
  // Lowest and highest ground under a set of plan points.
  W.span=pts=>{let lo=Infinity,hi=-Infinity;for(const [x,z] of pts){const h=groundAt(x,z);lo=Math.min(lo,h);hi=Math.max(hi,h);}return [lo,hi];};
  // Building footprints (bounding boxes) for avoidance.
  const blocks=new Map(),bkey=(x,z)=>Math.floor(x/32)*65536+Math.floor(z/32);
  for(const [,,,,outline] of town.buildings){
    const xs=outline.map(p=>p[0]),zs=outline.map(p=>p[1]);
    const box=[Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)];
    for(let a=Math.floor(box[0]/32);a<=Math.floor(box[1]/32);a++)
      for(let b=Math.floor(box[2]/32);b<=Math.floor(box[3]/32);b++){
        const id=a*65536+b;if(!blocks.has(id))blocks.set(id,[]);blocks.get(id).push(box);
      }
  }
  W.building=(x,z,m=0)=>{
    const gx=Math.floor(x/32),gz=Math.floor(z/32),s=Math.ceil(m/32);
    for(let a=-s;a<=s;a++)for(let b=-s;b<=s;b++){
      const list=blocks.get((gx+a)*65536+gz+b);
      if(list)for(const [l,r,f,k] of list)if(x>l-m&&x<r+m&&z>f-m&&z<k+m)return true;
    }
    return false;
  };
  // Point obstacles (trees, posts, my own props), 8 m cells.
  const obst=new Map(),okey=(x,z)=>Math.floor(x/8)*65536+Math.floor(z/8);
  W.claim=(x,z,r)=>{const k=okey(x,z);if(!obst.has(k))obst.set(k,[]);obst.get(k).push([x,z,r]);};
  W.free=(x,z,r)=>{
    const gx=Math.floor(x/8),gz=Math.floor(z/8),s=Math.ceil((r+3)/8);
    for(let a=-s;a<=s;a++)for(let b=-s;b<=s;b++){
      const list=obst.get((gx+a)*65536+gz+b);
      if(list)for(const [ox,oz,or] of list)if((x-ox)**2+(z-oz)**2<(r+or)**2)return false;
    }
    return true;
  };
  // Oriented rectangles (parked cars, car-park stalls), 8 m cells, so two
  // passes can never put one car inside another: rectFree(set, ...) is true
  // when the rectangle (centre, yaw, length, width) grown by `gap` metres
  // touches none already claimed in that set.
  const rects=new Map();
  const corners=(x,z,yaw,l,w)=>{const c=Math.cos(yaw),s=Math.sin(yaw);return [[l,w],[l,-w],[-l,-w],[-l,w]].map(([u,k])=>[x+c*u/2-s*k/2,z+s*u/2+c*k/2]);};
  const apart=(A,B)=>{
    for(const poly of [A,B])for(let e=0;e<4;e++){
      const [x0,z0]=poly[e],[x1,z1]=poly[(e+1)%4],nx=z0-z1,nz=x1-x0;
      let a0=Infinity,a1=-Infinity,b0=Infinity,b1=-Infinity;
      for(const [x,z] of A){const d=x*nx+z*nz;a0=Math.min(a0,d);a1=Math.max(a1,d);}
      for(const [x,z] of B){const d=x*nx+z*nz;b0=Math.min(b0,d);b1=Math.max(b1,d);}
      if(a1<=b0||b1<=a0)return true;
    }
    return false;
  };
  W.rectFree=(set,x,z,yaw,l,w,gap=0)=>{
    const A=corners(x,z,yaw,l+2*gap,w+2*gap),gx=Math.floor(x/8),gz=Math.floor(z/8);
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(const B of rects.get(set+':'+((gx+a)*65536+gz+b))??[])if(!apart(A,B))return false;
    return true;
  };
  W.claimRect=(set,x,z,yaw,l,w)=>{const k=set+':'+(Math.floor(x/8)*65536+Math.floor(z/8));if(!rects.has(k))rects.set(k,[]);rects.get(k).push(corners(x,z,yaw,l,w));};
  // Coarse land claims (4 m cells) so parcels never overlap each other.
  const land=new Set(),lkey=(x,z)=>Math.floor(x/4)*65536+Math.floor(z/4);
  W.landFree=(x,z)=>!land.has(lkey(x,z));
  W.claimLand=(x,z)=>land.add(lkey(x,z));
  return W;
}

// ------------------------------------------------------------------ drape
// Ground overlays are cut out of the ground's own triangles, so they lie in
// its planes (plus a few centimetres) and never float over a hollow or dive
// under a crest, whatever the size of the overlay or of the triangles.
// A source is a triangle soup in plan cells: {t: xyz x3 per triangle,
// code: terrain code per vertex (or null), cell, grid}.
function soupSource(tris,codes,cell=24){
  const grid=new Map();
  for(let id=0;id<tris.length/9;id++){
    const o=id*9;
    const x0=Math.floor(Math.min(tris[o],tris[o+3],tris[o+6])/cell),x1=Math.floor(Math.max(tris[o],tris[o+3],tris[o+6])/cell);
    const z0=Math.floor(Math.min(tris[o+2],tris[o+5],tris[o+8])/cell),z1=Math.floor(Math.max(tris[o+2],tris[o+5],tris[o+8])/cell);
    for(let a=x0;a<=x1;a++)for(let b=z0;b<=z1;b++){const k=a*65536+b;let l=grid.get(k);if(!l)grid.set(k,l=[]);l.push(id);}
  }
  return {t:tris,code:codes,cell,grid,stamp:new Uint32Array(tris.length/9),mark:0};
}
let terrainSoup=null;
function terrainSource(){
  if(terrainSoup)return terrainSoup;
  const v=terrain.vertices;let n=0;
  for(const f of terrain.batches)n+=f.length/3;
  const t=new Float32Array(n*9),code=new Int8Array(n*3);let k=0;
  // smooth normals per terrain vertex (area-weighted), as the ground is lit
  const vn=new Float32Array(v.length/5*3);
  for(const f of terrain.batches)for(let j=0;j<f.length;j+=3){
    const [a,b,c]=[f[j]*5,f[j+1]*5,f[j+2]*5];
    const ux=(v[b]-v[a])/100,uy=(v[b+1]-v[a+1])/100,uz=(v[b+2]-v[a+2])/100,wx=(v[c]-v[a])/100,wy=(v[c+1]-v[a+1])/100,wz=(v[c+2]-v[a+2])/100;
    let nx=uy*wz-uz*wy,ny=uz*wx-ux*wz,nz=ux*wy-uy*wx;
    if(ny<0){nx=-nx;ny=-ny;nz=-nz;}
    for(const id of [f[j],f[j+1],f[j+2]]){vn[id*3]+=nx;vn[id*3+1]+=ny;vn[id*3+2]+=nz;}
  }
  const nrm=new Float32Array(n*9);
  for(const f of terrain.batches)for(let j=0;j<f.length;j+=3){
    for(let e=0;e<3;e++){
      const id=f[j+e],a=id*5;t[k*9+e*3]=v[a]/100;t[k*9+e*3+1]=v[a+1]/100;t[k*9+e*3+2]=v[a+2]/100;code[k*3+e]=v[a+3];
      const l=Math.hypot(vn[id*3],vn[id*3+1],vn[id*3+2])||1;
      nrm[k*9+e*3]=vn[id*3]/l;nrm[k*9+e*3+1]=vn[id*3+1]/l;nrm[k*9+e*3+2]=vn[id*3+2]/l;
    }
    k++;
  }
  terrainSoup=soupSource(t,code);terrainSoup.nrm=nrm;terrainSoup.vn=vn;
  return terrainSoup;
}
// Triangles of a source that overlap a plan box, each once.
function soupCandidates(src,x0,z0,x1,z1,f){
  const c=src.cell,mark=++src.mark;
  for(let a=Math.floor(x0/c);a<=Math.floor(x1/c);a++)for(let b=Math.floor(z0/c);b<=Math.floor(z1/c);b++){
    const l=src.grid.get(a*65536+b);if(!l)continue;
    for(const id of l){if(src.stamp[id]===mark)continue;src.stamp[id]=mark;f(id);}
  }
}
// Height of a source at a plan point (highest triangle there), or null.
function soupHeight(src,x,z){
  let best=null;const t=src.t;
  // no stamps here: this may run inside a drape's own candidate walk
  for(const id of src.grid.get(Math.floor(x/src.cell)*65536+Math.floor(z/src.cell))??[]){
    const o=id*9,ax=t[o],az=t[o+2],bx=t[o+3]-ax,bz=t[o+5]-az,cx=t[o+6]-ax,cz=t[o+8]-az;
    const det=bx*cz-bz*cx;if(Math.abs(det)<1e-9)continue;
    const u=x-ax,w=z-az,r=(u*cz-w*cx)/det,s=(w*bx-u*bz)/det;
    if(r<-1e-6||s<-1e-6||r+s>1+1e-6)continue;
    const y=t[o+1]*(1-r-s)+t[o+4]*r+t[o+7]*s;
    if(best===null||y>best)best=y;
  }
  return best;
}
// Clip a convex plan polygon against the source's triangles and add the
// pieces to batch B. attr(x,z) returns {c: Color (with optional .a), uv:[u,v]}.
// keep(id) may reject source triangles (e.g. under the sea).
function drape(B,src,poly,pat,attr,lift=.04,keep){
  if(poly.length<3)return 0;
  let area=0;
  for(let j=0;j<poly.length;j++){const p=poly[j],q=poly[(j+1)%poly.length];area+=p[0]*q[1]-q[0]*p[1];}
  if(Math.abs(area)<1e-4)return 0;
  const sg=Math.sign(area);
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
  for(const [x,z] of poly){x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);}
  const t=src.t;let added=0;
  soupCandidates(src,x0,z0,x1,z1,id=>{
    const o=id*9;
    if(Math.max(t[o],t[o+3],t[o+6])<x0||Math.min(t[o],t[o+3],t[o+6])>x1||Math.max(t[o+2],t[o+5],t[o+8])<z0||Math.min(t[o+2],t[o+5],t[o+8])>z1)return;
    if(keep&&!keep(id))return;
    let pts=[[t[o],t[o+2]],[t[o+3],t[o+5]],[t[o+6],t[o+8]]];
    for(let j=0;j<poly.length&&pts.length>=3;j++){
      const p=poly[j],q=poly[(j+1)%poly.length],ex=q[0]-p[0],ez=q[1]-p[1];
      const side=([x,z])=>sg*(ex*(z-p[1])-ez*(x-p[0]));
      const res=[];
      for(let k=0;k<pts.length;k++){
        const a=pts[k],b=pts[(k+1)%pts.length],da=side(a),db=side(b);
        if(da>=0)res.push(a);
        if(da>=0!==db>=0){const f=da/(da-db);res.push([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]);}
      }
      pts=res;
    }
    if(pts.length<3)return;
    // plane of the source triangle
    const ax=t[o],ay=t[o+1],az=t[o+2],bx=t[o+3]-ax,by=t[o+4]-ay,bz=t[o+5]-az,cx=t[o+6]-ax,cy=t[o+7]-ay,cz=t[o+8]-az;
    const det=bx*cz-bz*cx;if(Math.abs(det)<1e-9)return;
    // nothing is laid on ground steeper than 60 degrees (steps in the bake)
    {const nx=by*cz-bz*cy,ny=bz*cx-bx*cz,nz=bx*cy-by*cx;if(Math.abs(ny)<.5*Math.hypot(nx,ny,nz))return;}
    const Y=(x,z)=>{const u=x-ax,w=z-az,r=(u*cz-w*cx)/det,s=(w*bx-u*bz)/det;return ay+by*r+cy*s;};
    const N=src.nrm,NV=(x,z)=>{
      if(!N)return null;
      const u=x-ax,w=z-az,r=(u*cz-w*cx)/det,s=(w*bx-u*bz)/det,q=1-r-s;
      const nx=N[o]*q+N[o+3]*r+N[o+6]*s,ny=N[o+1]*q+N[o+4]*r+N[o+7]*s,nz=N[o+2]*q+N[o+5]*r+N[o+8]*s,l=Math.hypot(nx,ny,nz)||1;
      return [nx/l,ny/l,nz/l];
    };
    const vs=pts.map(([x,z])=>{const a=attr(x,z);return [[x,Y(x,z)+lift+(a.dy||0),z],a.c,a.uv,NV(x,z)];});
    for(let k=1;k+1<vs.length;k++){
      const A=vs[0],Bv=vs[k],Cv=vs[k+1];
      // skip slivers
      const ar=Math.abs((Bv[0][0]-A[0][0])*(Cv[0][2]-A[0][2])-(Bv[0][2]-A[0][2])*(Cv[0][0]-A[0][0]));
      if(ar<.02)continue;
      if(hidden(src,[A[0],Bv[0],Cv[0]],Y))continue;
      B.tri(A[0],Bv[0],Cv[0],[A[1],Bv[1],Cv[1]],pat,A[2]?[A[2],Bv[2],Cv[2]]:undefined,A[3]?[A[3],Bv[3],Cv[3]]:undefined);added++;
    }
  });
  return added;
}
// Where the ground folds over itself only the top sheet is seen: a piece
// lying under another sheet (its centre or corners, nudged inward) is hidden.
function hidden(src,tri,Y){
  const mx=(tri[0][0]+tri[1][0]+tri[2][0])/3,mz=(tri[0][2]+tri[1][2]+tri[2][2])/3;
  for(const [x,z] of [[mx,mz],...tri.map(p=>[p[0]+(mx-p[0])*.05,p[2]+(mz-p[2])*.05])]){
    const top=soupHeight(src,x,z);
    if(top!==null&&Y(x,z)<top-.1)return true;
  }
  return false;
}
// A colour with alpha.
const rgba=(c,a=1)=>{const k=(c.isColor?c.clone():C(c));k.a=a;return k;};
// Inset a convex polygon by d metres (d may differ per edge: array).
function inset(poly,d){
  const n=poly.length;let area=0;
  for(let j=0;j<n;j++){const p=poly[j],q=poly[(j+1)%n];area+=p[0]*q[1]-q[0]*p[1];}
  const sg=Math.sign(area),lines=[];
  for(let j=0;j<n;j++){
    const p=poly[j],q=poly[(j+1)%n],ex=q[0]-p[0],ez=q[1]-p[1],l=Math.hypot(ex,ez)||1;
    const nx=-ez/l*sg,nz=ex/l*sg,dd=Array.isArray(d)?d[j]:d;   // inward normal
    lines.push([p[0]+nx*dd,p[1]+nz*dd,ex/l,ez/l]);
  }
  const out=[];
  for(let j=0;j<n;j++){
    const a=lines[(j+n-1)%n],b=lines[j];
    const det=a[2]*b[3]-a[3]*b[2];
    if(Math.abs(det)<1e-6){out.push([b[0],b[1]]);continue;}
    const t=((b[0]-a[0])*b[3]-(b[1]-a[1])*b[2])/det;
    out.push([a[0]+a[2]*t,a[1]+a[3]*t]);
  }
  return out;
}
const convex=poly=>{
  let s=0;
  for(let j=0;j<poly.length;j++){
    const a=poly[j],b=poly[(j+1)%poly.length],c=poly[(j+2)%poly.length];
    const cr=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
    if(Math.abs(cr)<1e-6)continue;
    if(s===0)s=Math.sign(cr);else if(Math.sign(cr)!==s)return false;
  }
  return s!==0;
};
// Drape a convex polygon with a soft rim: alpha rises from 0 at the outline
// to `alpha` at `soft` metres inside. colour(x,z) and uv(x,z) as for drape.
function drapeSoft(B,src,poly,pat,colour,uv,soft,alpha=1,lift=.04,keep){
  const inner=inset(poly,soft);
  if(!convex(inner)){drape(B,src,poly,pat,(x,z)=>({c:rgba(colour(x,z),alpha*.6),uv:uv(x,z)}),lift,keep);return;}
  drape(B,src,inner,pat,(x,z)=>({c:rgba(colour(x,z),alpha),uv:uv(x,z)}),lift,keep);
  const n=poly.length;
  for(let j=0;j<n;j++){
    const a=poly[j],b=poly[(j+1)%n],ia=inner[j],ib=inner[(j+1)%n];
    const ex=b[0]-a[0],ez=b[1]-a[1],l=Math.hypot(ex,ez)||1;
    const dist=(x,z)=>Math.abs(ex*(z-a[1])-ez*(x-a[0]))/l;
    drape(B,src,[a,b,ib,ia],pat,(x,z)=>({c:rgba(colour(x,z),alpha*clamp(dist(x,z)/soft,0,1)),uv:uv(x,z)}),lift,keep);
  }
}

// --------------------------------------------------------- shader patterns
// dressing.xy are surface UVs in metres, dressing.z the pattern id.
const PATTERNS=`
varying vec3 vDress;
float dh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float dn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(dh(i),dh(i+vec2(1,0)),f.x),mix(dh(i+vec2(0,1)),dh(i+vec2(1,1)),f.x),f.y);}
float seam(float x,float w,float aa){float d=abs(fract(x)-.5);return smoothstep(.5-w-aa,.5-w+aa,d);}
vec3 dressColor(vec3 base){
  int k=int(vDress.z+.5);
  if(k==0)return base;
  vec2 u=vDress.xy;
  vec2 du=fwidth(u);float px=max(max(du.x,du.y),1e-5);
  float m=1.,avg=1.,size=1.;
  if(k==1){ // paving slabs, 0.5 m, stretcher bond
    size=.5;vec2 g=u/size;g.x+=.5*floor(g.y);vec2 c=floor(g);
    float s=.9+.16*dh(c)+.06*dn(u*2.3);
    m=mix(s,.66,max(seam(g.x,.04,px/size),seam(g.y,.04,px/size)));avg=.88;
  }else if(k==2){ // dressed stone blocks with mortar
    // Coursed limestone: 26 cm courses, stones 0.4 to 0.7 m long, every other
    // joint moved off the grid, faces worn at the arrises.
    size=.26;float row=floor(u.y/.26),len=.42+.26*dh(vec2(row,3.));vec2 g=vec2(u.x/len+dh(vec2(row,7.)),u.y/.26);
    vec2 c=floor(g),f=fract(g)-.5;
    float s=(.78+.30*dh(c)+.10*(dn(u*5.)-.5)+.10*(dn(u*.7)-.5))*(1.-1.1*dot(f*f,f*f));
    m=mix(s,.60,max(seam(g.x,.022,px/len),seam(g.y,.045,px/.26)));avg=.86+.10*(dn(u*.7)-.5);
  }else if(k==3){ // gabion: 1 m cages of packed stones
    size=.16;vec2 g=u/vec2(.22,.16);g.x+=.5*floor(g.y);vec2 c=floor(g),f=fract(g)-.5;
    float stone=(.66+.42*dh(c))*(1.-.9*dot(f,f));
    float cage=max(seam(u.x,.025,px),seam(u.y,.025,px));
    float mesh=max(seam((u.x+u.y)*10.,.06,px*10.),seam((u.x-u.y)*10.,.06,px*10.));
    m=mix(stone*(1.-.18*mesh),.38,cage);avg=.74;
  }else if(k==4){ // furrows along u
    size=.9;float f=sin(u.y*6.98)*.5+.5;
    m=.86+.2*f+.12*dn(u*.35)-.08*dn(u*3.1);avg=.96+.12*dn(u*.35)-.04;
  }else if(k==5){ // dry-stone courses
    size=.24;float row=floor(u.y/.24);vec2 g=vec2(u.x/(.34+.12*dh(vec2(row,3.))) +dh(vec2(row,7.)),u.y/.24);
    vec2 c=floor(g),f=fract(g)-.5;
    float s=(.74+.38*dh(c))*(1.-.7*dot(f*f,vec2(1.)));
    m=mix(s,.42,max(seam(g.x,.06,px*3.),seam(g.y,.08,px/.24)));avg=.76;
  }else if(k==6){ // asphalt
    size=.05;m=.9+.14*dn(u*1.7)+.1*(dh(floor(u*25.))-.5)-.06*dn(u*.13);avg=.92-.06*dn(u*.13);
  }else if(k==7){ // gravel and dirt
    size=.06;m=.88+.16*dn(u*.6)+.12*(dh(floor(u*16.))-.5)+.08*dn(u*4.);avg=.96+.16*dn(u*.6)-.08;
  }else if(k==8){ // planks across u
    size=.16;float g=u.x/.16;float b=floor(g);
    m=mix(.84+.22*dh(vec2(b,1.))+.06*dn(vec2(b*3.,u.y*.6)),.45,seam(g,.06,px/.16));avg=.88;
  }else if(k==9){ // ribs and panels (greenhouses, sheds)
    size=.5;float g=u.x/1.2;m=mix(.97+.05*dn(u*.5),.7,seam(g,.03,px/1.2));avg=.95;
  }else if(k==10){ // roof tiles
    size=.2;float r=u.y/.3;float s=.86+.2*dh(vec2(floor(u.x/.25+.5*floor(r)),floor(r)));
    m=s*(.82+.2*fract(r));avg=.86;
  }
  // Field surfaces in field coordinates (x along the rows, y across), with
  // tone that drifts over tens of metres so no field is one flat colour.
  float drift=.86+.28*dn(u*.021+3.7)+.08*dn(u*.09);
  if(k==11){ // crop rows on bare soil, 0.9 m apart
    float g=u.y/.9,f=abs(fract(g)-.5)*2.;
    float plant=(1.-smoothstep(.35,.75,f))*(.75+.5*dn(u*vec2(.7,.2)));
    float fade=1.-smoothstep(.15,.6,px);
    vec3 soil=vec3(.27,.19,.12)*(.9+.2*dn(u*.4));
    vec3 crop=base*(.85+.3*dn(u*.6+1.3));
    return mix(soil,crop,mix(.55,clamp(plant,0.,1.),fade))*drift;
  }
  if(k==12){ // stubble and cereal: harvester passes about 5 m wide, fine stalks
    float pass=floor(u.y/5.2);
    float t=.92+.12*dh(vec2(pass,2.))+.05*sin(u.y*1.21);
    float stalk=.9+.2*dh(floor(u*vec2(4.,9.)));
    float fade=1.-smoothstep(.05,.2,px);
    return base*t*mix(1.,stalk,fade)*drift;
  }
  if(k==13){ // meadow and fallow: mottled grass, weeds and bare patches
    float a=dn(u*.11+5.1),b=dn(u*.5),c=dn(u*2.3);
    vec3 green=base*vec3(.82,1.,.78),bare=base*vec3(1.12,1.,.86);
    float fade=1.-smoothstep(.1,.5,px);
    return mix(bare,green,smoothstep(.35,.7,a))*(.9+mix(.1,.2*b+.12*c,fade))*drift;
  }
  float fade=1.-smoothstep(size*.35,size*1.4,px);
  float t=mix(avg,m,fade);
  return base*(k==4?t*drift:t);
}
`;
function patternMaterial(name,extra={}){
  const m=new T.MeshStandardMaterial({name,vertexColors:true,roughness:.9,metalness:0,...extra});
  m.onBeforeCompile=s=>{
    s.vertexShader='attribute vec3 dressing;\nvarying vec3 vDress;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvDress=dressing;');
    s.fragmentShader=PATTERNS+s.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb=dressColor(diffuseColor.rgb);');
  };
  m.customProgramCacheKey=()=>'dressing-pattern';
  return m;
}

// ------------------------------------------------------------ geometry kit
// A growing triangle soup with flat normals, colours and pattern UVs.
class Batch{
  constructor(up=false){this.p=[];this.n=[];this.c=[];this.a=[];this.d=[];this.s=[];this.at=0;this.up=up;}
  get triangles(){return this.p.length/9;}
  // a, b, c are [x,y,z]; uv optional [[u,v],[u,v],[u,v]].
  // nrm: optional per-corner normals (ground overlays take the terrain's
  // smooth normals so they light exactly like the ground under them)
  tri(a,b,c,col,pat=0,uv,nrm){
    const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
    let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    // Ground overlays always face up, whatever order their corners came in.
    if(this.up&&ny<0)return this.tri(a,c,b,Array.isArray(col)?[col[0],col[2],col[1]]:col,pat,uv&&[uv[0],uv[2],uv[1]],nrm&&[nrm[0],nrm[2],nrm[1]]);
    const l=Math.hypot(nx,ny,nz)||1;nx/=l;ny/=l;nz/=l;
    this.s.push(this.at);
    for(const [k,p] of [a,b,c].entries()){
      this.p.push(p[0],p[1],p[2]);
      if(nrm)this.n.push(nrm[k][0],nrm[k][1],nrm[k][2]);else this.n.push(nx,ny,nz);
      const cc=Array.isArray(col)?col[k]:col;
      this.c.push(cc.r,cc.g,cc.b);this.a.push(cc.a??1);
      let u,v;
      if(uv){[u,v]=uv[k];}
      else if(Math.abs(ny)>.7){u=p[0];v=p[2];}
      else{const h=Math.hypot(nx,nz)||1;u=(p[0]*-nz+p[2]*nx)/h;v=p[1];}
      this.d.push(u,v,pat);
    }
  }
  quad(a,b,c,d,col,pat=0,uv){
    if(uv){this.tri(a,b,c,col,pat,[uv[0],uv[1],uv[2]]);this.tri(a,c,d,col,pat,[uv[0],uv[2],uv[3]]);}
    else{this.tri(a,b,c,col,pat);this.tri(a,c,d,col,pat);}
  }
  // Oriented box: base centre (x,y,z), size w (local x) h (up) d (local z), yaw.
  // Skips the bottom face. Optional per-face colours {top, side}.
  box(x,y,z,w,h,d,yaw,col,pat=0,top){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    const pt=(u,v,k)=>[x+c*u-s*k,y+v,z+s*u+c*k];
    const hw=w/2,hd=d/2;
    const q=[pt(-hw,0,-hd),pt(hw,0,-hd),pt(hw,0,hd),pt(-hw,0,hd)];
    const r=[pt(-hw,h,-hd),pt(hw,h,-hd),pt(hw,h,hd),pt(-hw,h,hd)];
    for(let j=0;j<4;j++){const k=(j+1)%4;this.quad(q[j],r[j],r[k],q[k],col,pat);}
    this.quad(r[0],r[3],r[2],r[1],top??col,pat);
  }
  // Box between two plan points with independent base heights (walls).
  wall(a,b,ya,yb,h,thick,col,pat=0,cap){
    const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz)||1,nx=-dz/l*thick/2,nz=dx/l*thick/2;
    const A0=[a[0]+nx,ya,a[1]+nz],A1=[a[0]-nx,ya,a[1]-nz],B0=[b[0]+nx,yb,b[1]+nz],B1=[b[0]-nx,yb,b[1]-nz];
    const up=p=>[p[0],p[1]+h,p[2]];
    this.quad(A0,B0,up(B0),up(A0),col,pat);
    this.quad(B1,A1,up(A1),up(B1),col,pat);
    this.quad(up(A0),up(B0),up(B1),up(A1),cap instanceof T.Color?cap:col,pat);
    if(cap!==false){this.quad(A1,A0,up(A0),up(A1),col,pat);this.quad(B0,B1,up(B1),up(B0),col,pat);}
  }
  // Prism of n sides between two heights (posts, poles, tanks). r0 bottom, r1 top radius.
  cyl(x,y,z,r0,r1,h,n,col,pat=0,capTop=true,tilt){
    const ring=(rad,yy)=>Array.from({length:n},(_,j)=>{const a=j/n*Math.PI*2;return [x+Math.cos(a)*rad,yy,z+Math.sin(a)*rad];});
    const lo=ring(r0,y),hi=ring(r1,y+h);
    if(tilt)for(const p of hi){p[0]+=tilt[0];p[2]+=tilt[1];}
    for(let j=0;j<n;j++){const k=(j+1)%n;this.quad(lo[j],lo[k],hi[k],hi[j],col,pat);}
    if(capTop&&r1>0)for(let j=1;j<n-1;j++)this.tri(hi[0],hi[j+1],hi[j],col,pat);
  }
  // Horizontal cylinder along local x (tanks on stands, tunnels if half).
  hcyl(x,y,z,r,len,yaw,n,col,pat=0,half=false){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    const pt=(u,a)=>{const k=Math.cos(a)*r,v=Math.sin(a)*r;return [x+c*u-s*k,y+v,z+s*u+c*k];};
    const steps=half?n:n,span=half?Math.PI:Math.PI*2;
    for(let j=0;j<steps;j++){
      const a0=j/steps*span,a1=(j+1)/steps*span;
      this.quad(pt(-len/2,a0),pt(-len/2,a1),pt(len/2,a1),pt(len/2,a0),col,pat,
        [[0,a0*r],[0,a1*r],[len,a1*r],[len,a0*r]]);
    }
    for(const e of [-1,1]){
      const ctr=half?pt(e*len/2,0):[x+c*e*len/2,y,z+s*e*len/2];
      for(let j=0;j<steps;j++){
        const a0=j/steps*span,a1=(j+1)/steps*span;
        if(e<0)this.tri(ctr,pt(-len/2,a1),pt(-len/2,a0),col);else this.tri(ctr,pt(len/2,a0),pt(len/2,a1),col);
      }
    }
  }
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
    if(this.up){
      // ground overlays carry alpha: soft edges that fade into the terrain
      const n=this.a.length,c=new Float32Array(n*4);
      for(let k=0;k<n;k++){c[k*4]=this.c[k*3];c[k*4+1]=this.c[k*3+1];c[k*4+2]=this.c[k*3+2];c[k*4+3]=this.a[k];}
      g.setAttribute('color',new T.Float32BufferAttribute(c,4));
    }else g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
    g.setAttribute('dressing',new T.Float32BufferAttribute(this.d,3));
    g.computeBoundingSphere();g.computeBoundingBox();
    return g;
  }
}

// ------------------------------------------------- distance levels per pass
// A props chunk spans 1.84 km of route, so a mirror, the sky probe or a sun
// cascade near the car would draw all of it. Its triangles are sorted by the
// route station nearest each one (props are opaque, so order does not show);
// in those passes the mesh draws only the run of stations within reach of
// the camera, still as one draw call. In the main view props keep to the
// quality tier's dressing distance the same way; ground overlays draw whole.
const REACH={mirror:250,probe:400,shadow:260};
const LATERAL=150;  // props farther than this from their nearest station may drop out of a pass early
function byStation(W,b){
  const key=stationKeys(W,b),n=key.length;
  // stable counting sort by station
  const start=new Int32Array(W.N+1);
  for(let t=0;t<n;t++)start[key[t]+1]++;
  for(let j=0;j<W.N;j++)start[j+1]+=start[j];
  const order=new Int32Array(n);
  for(let t=0;t<n;t++)order[start[key[t]]++]=t;
  return {order,stations:order.map(t=>key[t])};
}
function stationKeys(W,b){
  // Each triangle's station: from the station its feature was placed at,
  // walk along the route while the distance falls (coarse, then fine).
  const n=b.triangles,key=new Int32Array(n),P=W.P,last=W.N-1,cache=new Map();
  const d2=(j,x,z)=>(P[j][0]-x)**2+(P[j][1]-z)**2;
  for(let t=0;t<n;t++){
    const x=(b.p[t*9]+b.p[t*9+3]+b.p[t*9+6])/3,z=(b.p[t*9+2]+b.p[t*9+5]+b.p[t*9+8])/3;
    let j=b.s[t],d=d2(j,x,z);
    for(const step of [16,4,1])for(let moved=true;moved;){
      moved=false;
      for(const k of [j-step,j+step])if(k>=0&&k<=last){const e=d2(k,x,z);if(e<d){d=e;j=k;moved=true;}}
    }
    // far from the road a local minimum may not be the nearest: ask the
    // route hash (once per 8 m cell)
    if(d>1600){
      const c=Math.round(x/8)*65536+Math.round(z/8);
      let k=cache.get(c);
      if(k===undefined){k=W.nearest(Math.round(x/8)*8,Math.round(z/8)*8,1200)[0];cache.set(c,k);}
      if(d2(k,x,z)<d)j=k;
    }
    key[t]=j;
  }
  return key;
}
// Props: reorder the triangles themselves (opaque, so order never shows).
function sortProps(W,b){
  const {order,stations}=byStation(W,b),n=order.length;
  const pick=(arr,w)=>{const o=new Float32Array(arr.length);let k=0;for(let q=0;q<n;q++){const t=order[q]*w;for(let e=0;e<w;e++)o[k++]=arr[t+e];}return o;};
  b.p=pick(b.p,9);b.n=pick(b.n,9);b.c=pick(b.c,9);b.d=pick(b.d,9);b.a=pick(b.a,3);
  return stations;
}
// Ground overlays blend in the order they were laid (a verge over a field,
// stall lines over a lot), so the main view keeps that order; the offscreen
// passes, where a mirror is a few hundred pixels wide, swap in a second
// index sorted by station and draw only the run within reach.
function groundWindows(mesh,W,b){
  const {order,stations}=byStation(W,b),n=order.length,g=mesh.geometry;
  const main=new Uint32Array(n*3),sorted=new Uint32Array(n*3);
  for(let k=0;k<n*3;k++)main[k]=k;
  for(let q=0;q<n;q++){const t=order[q]*3;sorted[q*3]=t;sorted[q*3+1]=t+1;sorted[q*3+2]=t+2;}
  const mainIndex=new T.BufferAttribute(main,1),offIndex=new T.BufferAttribute(sorted,1);
  g.setIndex(mainIndex);
  passWindows(mesh,W,stations,{
    main:()=>{if(g.index!==mainIndex)g.setIndex(mainIndex);},
    off:()=>{if(g.index!==offIndex)g.setIndex(offIndex);},
  });
  mesh.userData.offscreenIndex=offIndex;
}
function passWindows(mesh,W,stations,swap=null){
  const g=mesh.geometry,n=stations.length,P=W.P;
  // first triangle with station >= j
  const lower=j=>{let a=0,c=n;while(a<c){const m=(a+c)>>1;if(stations[m]<j)a=m+1;else c=m;}return a;};
  let key='',range=null;
  const windowFor=(x,z,reach)=>{
    const k=Math.round(x)+','+Math.round(z)+','+reach;
    if(k===key)return range;
    const R=(reach+LATERAL)**2;let lo=Infinity,hi=-Infinity;
    for(let j=0;j<P.length;j++){const dx=P[j][0]-x,dz=P[j][1]-z;if(dx*dx+dz*dz<R){if(j<lo)lo=j;if(j>hi)hi=j;}}
    const a=lo>hi?0:lower(lo),c=lo>hi?0:lower(hi+1);
    key=k;range=[a*3,(c-a)*3];return range;
  };
  const e=new T.Vector3();
  const limit=(camera,reach)=>{swap?.off();e.setFromMatrixPosition(camera.matrixWorld);const [start,count]=windowFor(e.x,e.z,reach);g.setDrawRange(start,count);};
  const all=()=>{swap?.main();g.setDrawRange(0,Infinity);};
  mesh.onBeforeRender=(renderer,scene,camera)=>{
    const t=renderer.getRenderTarget();
    if(t)return limit(camera,t.isWebGLCubeRenderTarget?REACH.probe:REACH.mirror);
    // Main view: props chunks keep to the tier's dressing distance (700 m
    // on low, 1.2 km on medium; Tools/quality.js), which whole 1.84 km
    // chunks almost never fall outside. Ground overlays keep their order.
    const reach=swap?Infinity:globalThis.quality?.settings?.dressing??Infinity;
    if(Number.isFinite(reach))limit(camera,reach);else all();
  };
  mesh.onAfterRender=all;
  // the shadow passes are centred on the viewer: the camera they are cast for
  mesh.onBeforeShadow=(renderer,object,camera)=>limit(camera,REACH.shadow);
  mesh.onAfterShadow=all;
  mesh.userData.stations=stations;
}

// Output: chunked batches, olives, lines and the reusable layout.
class Output{
  constructor(W){
    this.W=W;this.props=new Map();this.ground=new Map();
    this.lines=[];this.models=[];this.nets=[];this.flora=[];
    this.layout={seed:SEED,olives:[],cars:[],boats:[],houses:[],greenhouses:[],tanks:[],boulders:[],
      poles:[],umbrellas:[],sunbeds:[],towers:[],cabins:[],benches:[],bins:[],jetties:[],parcels:[],
      sideRoadEnds:[],items:[]};
  }
  chunk(i){return Math.floor(clamp(i,0,this.W.N-1)/CHUNK);}
  // An instanced model from Tools/props.js (see plantProps).
  model(i,item){item.i=clamp(i,0,this.W.N-1);this.models.push(item);}
  prop(i){const k=this.chunk(i);if(!this.props.has(k))this.props.set(k,new Batch());const b=this.props.get(k);b.at=clamp(i,0,this.W.N-1);return b;}
  flat(i){const k=this.chunk(i);if(!this.ground.has(k))this.ground.set(k,new Batch(true));const b=this.ground.get(k);b.at=clamp(i,0,this.W.N-1);return b;}
  // Footprint record for the test: plan centre, radius, base y and kind.
  item(kind,x,z,r,y,i,water=false){this.layout.items.push([kind,+x.toFixed(2),+z.toFixed(2),+r.toFixed(2),+y.toFixed(2),i,water?1:0]);}
  line(a,b){this.lines.push(a[0],a[1],a[2],b[0],b[1],b[2]);}
  // Catenary wire between two attachment points.
  wire(a,b,sag,segments=6){
    let prev=a;
    for(let j=1;j<=segments;j++){
      const t=j/segments,p=[lerp(a[0],b[0],t),lerp(a[1],b[1],t)-sag*4*t*(1-t),lerp(a[2],b[2],t)];
      this.line(prev,p);prev=p;
    }
  }
}

// ---------------------------------------------------------- shape library
const PAINT=[0xe9e9e6,0xe4e4e0,0xb9bec2,0xb0b4b6,0x6b7074,0x24272b,0x283c5c,0x8e2b25,0xc9b996,0x3f5b48,0xd8d6cf,0x7a2f2a];
// Models come from Tools/props.js and are drawn instanced. A second random
// stream, hashed from the position, picks the body style and colour so the
// placement stream (r) is consumed exactly as before.
function hash2(x,z,salt){
  let h=Math.imul(Math.round(x*100)^0x5bd1e995,0x9e3779b1)^Math.imul(Math.round(z*100)+salt*7919,0x85ebca6b);
  h=Math.imul(h^h>>>15,0x2c1b3c6d);h^=h>>>13;h=Math.imul(h,0x297a2d39);h^=h>>>16;
  return (h>>>0)/4294967296;
}
// Body styles by the stall size the placement chose (3.9, 4.6, 4.9, 5.1 m).
const STYLES=[[['supermini',.85],['scooter',.09],['motorcycle',.06]],
  [['hatch',.68],['suv',.23],['panel',.09]],
  [['van',.38],['saloon',.42],['taxi',.08],['panel',.12]],
  [['suv',.28],['saloon',.39],['pickup',.33]]];
function carStyle(shape,x,z){
  let t=hash2(x,z,1);
  for(const [name,w] of STYLES[shape]){if(t<w)return name;t-=w;}
  return STYLES[shape][0][0];
}
function placeCar(out,W,i,x,z,yaw,r,kind='car'){
  const shape=r.chance(.12)?2:r.chance(.12)?3:r.chance(.5)?0:1;
  const model=carStyle(shape,x,z),t=hash2(x,z,2);
  const L=[3.9,4.6,4.9,5.1][shape],width=Math.max(1.8,VEHICLE_SIZES[model].width+.32);
  if(kind==='car-street')yaw+=(hash2(x,z,4)-.5)*.11;
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const ends=[[x+c*L*.45,z+s*L*.45],[x-c*L*.45,z-s*L*.45],[x-s*.8,z+c*.8],[x+s*.8,z-c*.8]];
  const [lo,hi]=W.span(ends);
  if(hi-lo>.7||lo<.3)return false;
  // Reserve mirror clearance too. Fit the actual wheel positions after
  // choosing whether to reverse into the bay.
  if(!W.rectFree('car',x,z,yaw,L,width,.15))return false;
  const color=model==='taxi'?0xffbc0e:(model==='van'||model==='panel')&&t<.65?0xeeeeea:carPaint(t);
  const item=parkOnGround({model,x,z,yaw:yaw+(hash2(x,z,3)<.25?Math.PI:0),color},W.ground);
  if(!item)return false;
  W.claimRect('car',x,z,yaw,L,width);
  const paint=r.pick(PAINT);
  out.model(i,item);
  W.claim(x,z,L*.5);
  out.layout.cars.push([+x.toFixed(2),+lo.toFixed(2),+z.toFixed(2),+yaw.toFixed(3),shape,paint,model]);
  out.item(kind,x,z,L*.5,Math.min(lo,W.ground(x,z)),i);
  return true;
}
// Small open boat with an outboard, or a kaiki with a wheelhouse (cabin).
// Base y is the keel. The two picks keep the placement stream as it was.
function boat(out,i,x,y,z,yaw,len,r,cabin,fleet){
  const hull=r.pick([0xeeeeea,0xe8e4da,0xdedad0,0x2f5d86,0xe9e6df]),trim=r.pick([0x2d5c8a,0x9b3a2c,0x3e7a6a,0x2a2f36,0xc69b3a]);
  if(fleet)return; // Keep RNG and mooring records, render afloat in aegean.js.
  out.model(i,{model:cabin?'kaiki':'boat',x,y,z,yaw,s:len/5,color:hull===0x2f5d86?hull:trim});
}

// --------------------------------------------------- scenery that I retire
// The first-draft scenery scatters pale boulders (rocks among the shrubs) and
// stacks retaining boxes with a smeared grain; it also plants on near-vertical
// faces. Dressing replaces the boulders and the retaining courses, and hides
// anything that course-scenery.js planted on ground steeper than 45 degrees.
// This only acts on the first-draft signature (material 'Attica_Course
// scenery', icosahedron, cylinder and box instances). Once that file stops
// emitting these, this pass finds nothing and does nothing.
export function retireScenery(road,W){
  const rockHex=[0xad9984,0x928575,0xc3b4a0],wallHex=[0xa49a8a,0xc7bba4];
  const want=hexes=>hexes.map(h=>C(h));
  const rocks=want(rockHex),walls=want(wallHex);
  const same=(a,b)=>Math.abs(a.r-b.r)+Math.abs(a.g-b.g)+Math.abs(a.b-b.b)<1e-4;
  const m=new T.Matrix4(),p=new T.Vector3(),q=new T.Quaternion(),sc=new T.Vector3(),col=new T.Color();
  const none=new T.Vector3(0,0,0),zero=new T.Matrix4();
  // Collapse an instance in place, so the mesh's bounding sphere stays local.
  const collapse=(mesh,j)=>{zero.compose(p,q,none);mesh.setMatrixAt(j,zero);mesh.instanceMatrix.needsUpdate=true;};
  let hidden={rocks:0,walls:0,steep:0};
  const trunks=[];
  const meshes=road.children.filter(o=>o.isInstancedMesh&&/Attica_Course scenery/.test(o.material?.name??''));
  // Pass 1: trunks on steep ground (cylinder instances).
  const steepAt=(x,z)=>W.slope(x,z,2)>45;
  for(const mesh of meshes){
    const kind=mesh.geometry.type;
    for(let j=0;j<mesh.count;j++){
      mesh.getMatrixAt(j,m);m.decompose(p,q,sc);
      if(mesh.instanceColor)mesh.getColorAt(j,col);
      let hide=false;
      if(kind==='IcosahedronGeometry'&&rocks.some(c=>same(c,col))){hide=true;hidden.rocks++;}
      else if(kind==='BoxGeometry'&&walls.some(c=>same(c,col))&&sc.x>4){hide=true;hidden.walls++;}
      else if(kind==='CylinderGeometry'&&sc.y>2&&steepAt(p.x,p.z)){hide=true;hidden.steep++;trunks.push([p.x,p.z]);}
      else if(kind==='IcosahedronGeometry'&&sc.x<2.4&&p.y-groundAt(p.x,p.z)<1.5&&steepAt(p.x,p.z)){hide=true;hidden.steep++;}
      if(hide)collapse(mesh,j);
    }
  }
  // Pass 2: crowns of hidden trunks.
  if(trunks.length)for(const mesh of meshes){
    if(mesh.geometry.type!=='IcosahedronGeometry')continue;
    for(let j=0;j<mesh.count;j++){
      mesh.getMatrixAt(j,m);m.decompose(p,q,sc);
      if(sc.x===0)continue;
      if(trunks.some(([x,z])=>(p.x-x)**2+(p.z-z)**2<9)){collapse(mesh,j);hidden.steep++;}
    }
  }
  for(const mesh of meshes)mesh.computeBoundingSphere();
  return hidden;
}

// Existing scenery instances become obstacles for my props.
function sceneryObstacles(road,W){
  const m=new T.Matrix4(),p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3();
  for(const mesh of road.children){
    if(!mesh.isInstancedMesh)continue;
    for(let j=0;j<mesh.count;j++){
      mesh.getMatrixAt(j,m);m.decompose(p,q,s);
      if(s.x===0&&s.y===0)continue;
      W.claim(p.x,p.z,clamp(.5*Math.max(s.x,s.z)+.2,.3,2.6));
    }
  }
}

// ------------------------------------------------------------- side roads
// Streets and lots are baked into the terrain as faces whose three vertices
// carry palette 10 (streets) or 2 (car parks). Recover them as components.
function terrainFaces(palette){
  const v=terrain.vertices,faces=[];
  for(const f of terrain.batches)for(let j=0;j<f.length;j+=3){
    const a=f[j],b=f[j+1],c=f[j+2];
    if(v[a*5+3]===palette&&v[b*5+3]===palette&&v[c*5+3]===palette)faces.push(a,b,c);
  }
  return faces;
}
const vx=id=>[terrain.vertices[id*5]/100,terrain.vertices[id*5+1]/100,terrain.vertices[id*5+2]/100];
function components(faces){
  const parent=new Map(),find=a=>{while(parent.get(a)!==a){parent.set(a,parent.get(parent.get(a)));a=parent.get(a);}return a;};
  for(const id of faces)if(!parent.has(id))parent.set(id,id);
  for(let j=0;j<faces.length;j+=3){
    const a=find(faces[j]),b=find(faces[j+1]),c=find(faces[j+2]);
    parent.set(b,a);parent.set(find(c),a);
  }
  const groups=new Map();
  for(let j=0;j<faces.length;j+=3){
    const r=find(faces[j]);if(!groups.has(r))groups.set(r,[]);
    groups.get(r).push(faces[j],faces[j+1],faces[j+2]);
  }
  return [...groups.values()];
}
function boundary(faces){
  const count=new Map(),third=new Map();
  const k=(a,b)=>a<b?a*1e6+b:b*1e6+a;
  for(let j=0;j<faces.length;j+=3)for(let e=0;e<3;e++){
    const a=faces[j+e],b=faces[j+(e+1)%3],c=faces[j+(e+2)%3],id=k(a,b);
    count.set(id,(count.get(id)??0)+1);third.set(id,[a,b,c]);
  }
  const edges=[];
  for(const [id,n] of count)if(n===1)edges.push(third.get(id));
  return edges;
}

// Side roads by what they lead to: 'street' (dusty, worn asphalt, lighter
// and warmer than the main road) where there are houses or a car park,
// 'lane' (compacted gravel) where the mapped street runs on to the edge of
// the map, 'track' (dirt, fading into the ground) where it leads nowhere.
const ROADS={
  street:{core:0x8e8a81,wear:0x7f7c76,edge:0xa89c84,verge:0xab9c7f,pat:6},
  // streets outside Varkiza: thin, sun-bleached asphalt with sand blown over it
  village:{core:0xa59b8a,wear:0x9a9183,edge:0xb3a78f,verge:0xb09f82,pat:6},
  // car parks: the same bleached asphalt, a little greyer
  lot:{core:0x9f988c,wear:0x948e84,edge:0xb2a790,verge:0xb09f82,pat:6},
  lane:{core:0xb4a68a,wear:0xa99b80,edge:0xb8aa8e,verge:0xb3a283,pat:7},
  track:{core:0xb7a07e,wear:0xad9675,edge:0xbba684,verge:0xb6a07f,pat:7},
};
const SOIL=0xb39f7f,MARL=0xc9bea6,FILL=0x9d8869;
// Keep the part of a polygon where f (linear in x, z) is >= 0.
function clipHalf(poly,f){
  const res=[];
  for(let k=0;k<poly.length;k++){
    const a=poly[k],b=poly[(k+1)%poly.length],da=f(a[0],a[1]),db=f(b[0],b[1]);
    if(da>=0)res.push(a);
    if(da>=0!==db>=0){const t=da/(da-db);res.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
  }
  return res;
}
// Split a plan triangle into 4^level pieces.
function splitTri(tri,level){
  if(level<=0)return [tri];
  const [a,b,c]=tri,m=(p,q)=>[(p[0]+q[0])/2,(p[1]+q[1])/2];
  const ab=m(a,b),bc=m(b,c),ca=m(c,a);
  return [[a,ab,ca],[ab,b,bc],[ca,bc,c],[ab,bc,ca]].flatMap(t=>splitTri(t,level-1));
}
// Plan triangles of the road lane's junction mouths and lay-bys (built
// before the dressing in play.js; absent in Node tests), in 8 m cells.
let mouths=null;
function mouthIndex(road){
  mouths=new Map();
  road?.traverse?.(o=>{
    if(!o.isMesh||!/^Course mouths/.test(o.name))return;
    const g=o.geometry,p=g.attributes.position,ix=g.index;
    const n=ix?ix.count:p.count;
    for(let k=0;k<n;k+=3){
      const t=[0,1,2].map(e=>{const v=ix?ix.getX(k+e):k+e;return [p.getX(v),p.getZ(v)];});
      const xs=t.map(q=>q[0]),zs=t.map(q=>q[1]);
      for(let a=Math.floor(Math.min(...xs)/8);a<=Math.floor(Math.max(...xs)/8);a++)
        for(let b=Math.floor(Math.min(...zs)/8);b<=Math.floor(Math.max(...zs)/8);b++){
          const key=a*65536+b;if(!mouths.has(key))mouths.set(key,[]);mouths.get(key).push(t);
        }
    }
  });
}
const inTri=([a,b,c],x,z)=>{const s=(p,q)=>(q[0]-p[0])*(z-p[1])-(q[1]-p[1])*(x-p[0]);const d1=s(a,b),d2=s(b,c),d3=s(c,a);return !((d1<0||d2<0||d3<0)&&(d1>0||d2>0||d3>0));};
// A (small) piece lies in a mouth when its centre does.
function inMouth(piece){
  if(!mouths?.size)return false;
  const cx=piece.reduce((a,p)=>a+p[0],0)/piece.length,cz=piece.reduce((a,p)=>a+p[1],0)/piece.length;
  for(const t of mouths.get(Math.floor(cx/8)*65536+Math.floor(cz/8))??[])if(inTri(t,cx,cz))return true;
  return false;
}
function* sideRoads(W,out){
  const r=rng(2),src=terrainSource();
  const faces=terrainFaces(10);
  const pkey=(x,z)=>Math.round(x*10)+','+Math.round(z*10);
  const classAt=new Map();
  // the line 6 m beyond the kerb: the road lane's junction mouth is inside it
  const mouthLine=(x,z,off=6)=>{
    const [j]=W.nearest(x,z),[c,t]=W.frame[j],u=(x-W.P[j][0])*-t+(z-W.P[j][1])*c,side=Math.sign(u)||1;
    return (px,pz)=>side*((px-W.P[j][0])*-t+(pz-W.P[j][1])*c)-Math.max(W.edge[j]+.48+off,walled(j,side));
  };
  const stats={street:0,lane:0,track:0,faces:0,verge:0};
  // per terrain vertex: [gap beyond the kerb, nearest station, distance to the centreline]
  const near=new Map();
  const at=id=>{
    let q=near.get(id);
    if(!q){const p=vx(id),[j,d]=W.nearest(p[0],p[2]);q=[d-W.edge[j]-.48,j,d];near.set(id,q);}
    return q;
  };
  const ends=[],verges=[];
  for(const comp of components(faces)){
    yield;
    const ids=[...new Set(comp)],pts=ids.map(vx);
    let slice=false,reaches=false,purpose=false,town=false,j0=-1,closest=Infinity;
    for(let k=0;k<pts.length;k++){
      const [x,,z]=pts[k],[g,j,dc]=at(ids[k]);
      if(W.inSlice(j))slice=true;
      if(g<closest){closest=g;j0=j;}
      if(Math.abs(dc-90)<1.6)reaches=true;
      if(j>=TOWN[0]&&j<TOWN[1])town=true;
      if(!purpose&&W.building(x,z,25))purpose=true;
      if(!purpose&&k%3===0)for(const [ox,oz] of [[9,0],[-9,0],[0,9],[0,-9]])if(W.code(x+ox,z+oz)===2){purpose=true;break;}
    }
    if(slice)continue;
    // area-weighted cross slope of the faces
    let area=0,slope=0;
    for(let k=0;k<comp.length;k+=3){
      const [a,b,c]=[comp[k],comp[k+1],comp[k+2]].map(vx);
      const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],wx=c[0]-a[0],wy=c[1]-a[1],wz=c[2]-a[2];
      const nx=uy*wz-uz*wy,ny=uz*wx-ux*wz,nz=ux*wy-uy*wx,ar=Math.abs(ny)/2;
      if(ar<.05)continue;
      area+=ar;slope+=ar*Math.atan(Math.hypot(nx,nz)/Math.abs(ny))*57.3;
    }
    slope/=Math.max(area,1e-6);
    const kind=purpose?(slope>12&&!town?'lane':'street'):reaches?'lane':'track';
    const R=ROADS[kind==='street'&&!town?'village':kind];
    // Varkiza's streets run on up to the kerb where the road lane drew no
    // junction mouth (the bare baked street showed there, dark, at 5350).
    const toKerb=town&&kind==='street';
    stats[kind]++;
    (out.layout.sideRoads??=[]).push([kind,2*j0,+slope.toFixed(1),town?1:0,comp.length/3]);
    for(const [x,,z] of pts)classAt.set(pkey(x,z),kind);
    // boundary segments (not the 90 m clip, not inside the mouth)
    const segs=[];
    const bnd=boundary(comp);
    for(const [a,b,c3] of bnd){
      const A=vx(a),Bv=vx(b),da=at(a)[2],db=at(b)[2];
      if(Math.abs(da-90)<1.6&&Math.abs(db-90)<1.6)continue;
      segs.push([A[0],A[2],Bv[0],Bv[2]]);
      const Cv=vx(c3);verges.push([A[0],A[2],Bv[0],Bv[2],Cv[0],Cv[2],kind,j0,Math.min(at(a)[0],at(b)[0])]);
    }
    // segments in 6 m cells for the distance to the street's edge
    const sg=new Map();
    for(const q of segs){
      for(let a=Math.floor(Math.min(q[0],q[2])/6)-1;a<=Math.floor(Math.max(q[0],q[2])/6)+1;a++)
        for(let b=Math.floor(Math.min(q[1],q[3])/6)-1;b<=Math.floor(Math.max(q[1],q[3])/6)+1;b++){
          const k=a*65536+b;let l=sg.get(k);if(!l)sg.set(k,l=[]);l.push(q);
        }
    }
    const edgeDist=(x,z)=>{
      let best=6;
      for(const [ax,az,bx,bz] of sg.get(Math.floor(x/6)*65536+Math.floor(z/6))??[]){
        const ex=bx-ax,ez=bz-az,l2=ex*ex+ez*ez||1,t=clamp(((x-ax)*ex+(z-az)*ez)/l2,0,1);
        best=Math.min(best,Math.hypot(x-ax-ex*t,z-az-ez*t));
      }
      return best;
    };
    const tone=jitter(R.core,r,.04),wear=C(R.wear),edgeC=C(R.edge);
    const B=out.flat(j0);
    const attr=(x,z)=>{
      const d=edgeDist(x,z);
      // dusty edges, a darker worn centre; tracks fade into the soil far out
      let c=tone.clone().lerp(wear,.5*clamp((d-1.2)/1.5,0,1)).lerp(edgeC,1-clamp(d/.9,0,1));
      if(kind==='track')c.lerp(C(SOIL),.5*clamp((W.gap(x,z)[0]-25)/45,0,1));
      return {c,uv:[x,z],dy:kind==='street'?.04*clamp(d/2.2,0,1):0};
    };
    for(let k=0;k<comp.length;k+=3){
      const V=[comp[k],comp[k+1],comp[k+2]].map(vx);
      const poly=V.map(p=>[p[0],p[2]]);
      const gaps=[comp[k],comp[k+1],comp[k+2]].map(id=>at(id)[0]);
      if(Math.max(...gaps)<(toKerb?.35:6))continue;
      // the face's own plane
      const ax=V[0][0],ay=V[0][1],az=V[0][2],bx=V[1][0]-ax,by=V[1][1]-ay,bz=V[1][2]-az,qx=V[2][0]-ax,qy=V[2][1]-ay,qz=V[2][2]-az;
      const det=bx*qz-bz*qx;if(Math.abs(det)<1e-6)continue;
      {const nx=by*qz-bz*qy,ny=bz*qx-bx*qz,nz=bx*qy-by*qx;if(Math.abs(ny)<.5*Math.hypot(nx,ny,nz))continue;}
      const Y=(x,z)=>{const u=x-ax,w=z-az,rr=(u*qz-w*qx)/det,ss=(w*bx-u*bz)/det;return ay+by*rr+qy*ss;};
      const e=Math.max(...poly.map((p,q)=>Math.hypot(p[0]-poly[(q+1)%3][0],p[1]-poly[(q+1)%3][1])));
      const cx=(poly[0][0]+poly[1][0]+poly[2][0])/3,cz=(poly[0][1]+poly[1][1]+poly[2][1])/3;
      const f=Math.min(...gaps)<6?mouthLine(cx,cz,toKerb?.5:6):null;
      for(let piece of splitTri(poly,toKerb&&f?(e>12?3:e>6?2:1):e>9?1:0)){
        if(f)piece=clipHalf(piece,f);
        if(piece.length<3)continue;
        if(toKerb&&f&&inMouth(piece))continue;
        // hidden under a fold of the ground: skip
        const ids=[comp[k],comp[k+1],comp[k+2]],vn=src.vn;
        const NV=(x,z)=>{const u=x-ax,w=z-az,rr=(u*qz-w*qx)/det,ss=(w*bx-u*bz)/det,q=[1-rr-ss,rr,ss];
          let n=[0,0,0];for(let e=0;e<3;e++)for(let a=0;a<3;a++)n[a]+=vn[ids[e]*3+a]*q[e];
          const l=Math.hypot(...n)||1;return n.map(c=>c/l);};
        const vs=piece.map(([x,z])=>{const a=attr(x,z);return [[x,Y(x,z)+.035+a.dy,z],a.c,a.uv,NV(x,z)];});
        for(let m=1;m+1<vs.length;m++){if(hidden(src,[vs[0][0],vs[m][0],vs[m+1][0]],Y))continue;B.tri(vs[0][0],vs[m][0],vs[m+1][0],[vs[0][1],vs[m][1],vs[m+1][1]],R.pat,[vs[0][2],vs[m][2],vs[m+1][2]],[vs[0][3],vs[m][3],vs[m+1][3]]);stats.faces++;}
      }
    }
    // the artificial ends where the bake clipped every street 90 m out
    for(const [a,b,c] of bnd){
      const A=vx(a),Bv=vx(b),Cv=vx(c);
      const [,ja,da]=at(a),[,,db]=at(b);
      if(Math.abs(da-90)<1.6&&Math.abs(db-90)<1.6)ends.push([A,Bv,Cv,ja,kind]);
    }
  }
  // Verges: a gravel shoulder along each free edge that fades into the
  // ground, widened into a pale cut where the ground rises beside the street
  // and a darker fill where it falls away, so the street sits in the slope.
  let vn=0;
  for(const [ax,az,bx,bz,cx,cz,kind,j,g0] of verges){
    if(++vn%64===0)yield;
    if(g0<5)continue;
    const ex=bx-ax,ez=bz-az,l=Math.hypot(ex,ez);
    if(l<.3)continue;
    let nx=-ez/l,nz=ex/l;
    const mx=(ax+bx)/2,mz=(az+bz)/2;
    if((cx-mx)*nx+(cz-mz)*nz>0){nx=-nx;nz=-nz;}
    if(W.gap(mx+nx*1.5,mz+nz*1.5)[0]<6)continue;
    {const [q]=W.nearest(mx,mz),[c,t]=W.frame[q],u=(mx-W.P[q][0])*-t+(mz-W.P[q][1])*c;if(Math.abs(u)<walled(q,Math.sign(u)))continue;}
    const code=W.code(mx+nx*1.5,mz+nz*1.5);
    if(code===10||code===2||code<0)continue;
    const h0=groundAt(mx,mz),h1=groundAt(mx+nx*4,mz+nz*4);
    if(h0<.3||h1<.2)continue;
    const rise=h1-h0,R=ROADS[kind];
    const tint=C(R.verge).lerp(C(MARL),clamp((rise-.3)/1.5,0,1)*.85).lerp(C(FILL),clamp((-rise-.3)/1.5,0,1)*.75);
    const w=clamp(1.3+Math.abs(rise)*.6,1.3,3.2);
    // overlap the neighbours by 0.3 m along the edge so joins do not show
    const ux=ex/l*.3,uz=ez/l*.3;
    const A=[ax-ux,az-uz],Bp=[bx+ux,bz+uz];
    const poly=[A,Bp,[Bp[0]+nx*w,Bp[1]+nz*w],[A[0]+nx*w,A[1]+nz*w]];
    stats.verge+=drape(out.flat(j),src,poly,7,(x,z)=>{
      const d=(x-ax)*nx+(z-az)*nz;
      return {c:rgba(tint.clone().lerp(C(SOIL),.5*clamp(d/w,0,1)),.92*(1-smoothstep(.15*w,w,d))),uv:[x,z]};
    },.03);
  }
  // Group clip edges into ends (chains within 4 m of each other).
  const groups=[];
  for(const e of ends){
    const mid=[(e[0][0]+e[1][0])/2,(e[0][2]+e[1][2])/2];
    let g=groups.find(g=>g.pts.some(p=>Math.hypot(p[0]-mid[0],p[1]-mid[1])<4));
    if(!g)groups.push(g={pts:[],edges:[],i:e[3],kind:e[4]});
    g.pts.push(mid,[e[0][0],e[0][2]],[e[1][0],e[1][2]]);g.edges.push(e);
  }
  for(const g of groups){
    let cx=0,cz=0,ix=0,iz=0;
    for(const e of g.edges){cx+=(e[0][0]+e[1][0])/2;cz+=(e[0][2]+e[1][2])/2;ix+=e[2][0];iz+=e[2][2];}
    cx/=g.edges.length;cz/=g.edges.length;ix/=g.edges.length;iz/=g.edges.length;
    let width=0;
    for(const p of g.pts)for(const q of g.pts)width=Math.max(width,Math.hypot(p[0]-q[0],p[1]-q[1]));
    let dx=cx-ix,dz=cz-iz,l=Math.hypot(dx,dz);dx/=l;dz/=l;
    endOfRoad(W,out,r,g.i,cx,cz,dx,dz,clamp(width,3,9),g.kind);
  }
  out.layout.sideRoadFaces=faces.length/3;
  out.layout.sideRoadKinds=stats;
}
const smoothstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};

// Continue a clipped street: the same surface for a few metres, then a
// gravel track narrowing to 3 m, ending at a farm gate, a small car park, a
// house, or fading into the ground. Soft edges, draped on the terrain.
function endOfRoad(W,out,r,i,x,z,dx,dz,width,from='lane'){
  const B=out.flat(i);
  const kinds=['gate','park','house','fade','fade','house','park'];
  let kind=r.pick(kinds);
  const path=[[x,z]];let px=x,pz=z,hdg=Math.atan2(dz,dx),len=0;
  const want=kind==='fade'?r.range(50,90):r.range(25,55);
  while(len<want){
    hdg+=r.range(-.06,.06);
    const nx=px+Math.cos(hdg)*4,nz=pz+Math.sin(hdg)*4;
    const [h,code]=W.groundCode(nx,nz);
    if(h<.6||code===10&&len>8||code===2||W.building(nx,nz,2)||W.slope(nx,nz,2)>17||!W.roadClear(nx,nz,10)||W.inSlice(W.nearest(nx,nz)[0]))break;
    px=nx;pz=nz;len+=4;path.push([px,pz]);
  }
  if(path.length<3){out.layout.sideRoadEnds.push([+x.toFixed(1),+z.toFixed(1),'blocked']);return;}
  if(len<20&&kind!=='gate')kind='gate';
  const src=terrainSource(),R=ROADS[from],gravel=ROADS.lane;
  const start=C(R.core),mid=C(gravel.core),edgeC=C(gravel.edge);
  for(let j=1;j<path.length;j++){
    const p=path[j-1],q=path[j];
    let tx=q[0]-p[0],tz=q[1]-p[1];const tl=Math.hypot(tx,tz)||1;tx/=tl;tz/=tl;
    const s0=(j-1)*4,s1=j*4;
    const half=s=>lerp(width/2,1.6,clamp(s/24,0,1));
    const fadeEnd=kind==='fade'?len*.55:1e9;
    // overlap the next segment a little so the joins have no gap
    const P0=[p[0]-tx*.3,p[1]-tz*.3],P1=[q[0]+tx*.3,q[1]+tz*.3];
    const L0=[P0[0]-tz*half(s0),P0[1]+tx*half(s0)],R0=[P0[0]+tz*half(s0),P0[1]-tx*half(s0)];
    const L1=[P1[0]-tz*half(s1),P1[1]+tx*half(s1)],R1=[P1[0]+tz*half(s1),P1[1]-tx*half(s1)];
    drape(B,src,[L0,L1,R1,R0],s0<6?R.pat:7,(xx,zz)=>{
      const s=s0+((xx-p[0])*tx+(zz-p[1])*tz),k=(xx-p[0])*-tz+(zz-p[1])*tx,h=half(clamp(s,0,len));
      const edge=clamp((h-Math.abs(k))/.8,0,1);
      const fade=1-clamp((s-fadeEnd)/(len-fadeEnd+1e-6),0,1);
      const c=(s<6?start.clone().lerp(mid,clamp(s/6,0,1)):mid.clone()).lerp(edgeC,.6*(1-edge)).lerp(C(SOIL),.3*clamp(s/len,0,1));
      return {c:rgba(c,edge*fade),uv:[s,k]};
    },.035+j*.0001);
  }
  const end=path[path.length-1],prev=path[path.length-2];
  const hd=Math.atan2(end[1]-prev[1],end[0]-prev[0]);
  const c=Math.cos(hd),s=Math.sin(hd);
  const P=out.prop(i);
  const at=(u,k)=>[end[0]+c*u-s*k,end[1]+s*u+c*k];
  if(kind==='gate'){
    for(const k of [-2.3,2.3]){
      const [gx,gz]=at(0,k),gy=groundAt(gx,gz);
      P.box(gx,gy-.2,gz,.55,2.0,.55,hd,jitter(0xe3dccb,r,.04),0,C(0xcfc6b3));
      const [wx,wz]=at(0,k*2.6),wy=groundAt(wx,wz);
      P.wall([gx,gz],[wx,wz],gy-.2,wy-.2,1.45,.35,jitter(0xe0d8c6,r,.03),2);
    }
    const [g0x,g0z]=at(0,-2.05),[g1x,g1z]=at(0,2.05),gy=Math.min(groundAt(g0x,g0z),groundAt(g1x,g1z));
    P.wall([g0x,g0z],[g1x,g1z],gy+.08,gy+.08,1.5,.06,C(0x3b4a45),9);
    out.item('gate',end[0],end[1],3,Math.min(gy,groundAt(end[0],end[1])),i);
  }else if(kind==='park'){
    const pad=[];for(const [u,k] of [[0,-9],[14,-9],[14,9],[0,9]])pad.push(at(u,k));
    if(pad.every(([px2,pz2])=>W.code(px2,pz2)!==10&&!W.building(px2,pz2,1)&&W.roadClear(px2,pz2,8)&&groundAt(px2,pz2)>.5)){
      const tone=jitter(0xaa9c80,r,.05);
      drapeQuad(out.flat(i),pad,4,2,()=>tone,7,.045,1,1.6);
      for(let k=-7.5;k<=7.5;k+=2.6)if(r.chance(.45)){const [cx,cz]=at(9.5,k);placeCar(out,W,i,cx,cz,hd,r);}
      out.item('carpark',...at(7,0),9,groundAt(...at(7,0)),i);
    }else kind='fade';
  }
  if(kind==='house'){
    const [hx,hz]=at(9,0);
    if(!house(W,out,r,i,hx,hz,hd,{yard:true}))kind='fade';
  }
  out.layout.sideRoadEnds.push([+x.toFixed(1),+z.toFixed(1),kind,+len.toFixed(0)]);
}

// Drape a convex quad (four plan corners) on the terrain. colour(u, v) gets
// the position as fractions of the a->b and a->d sides; pattern UVs are metres.
function drapeQuad(B,corners,nu,nv,colour,pat,lift=.05,uvScale=1,soft=0){
  const [a,b,,d]=corners;
  const ux=b[0]-a[0],uz=b[1]-a[1],vx=d[0]-a[0],vz=d[1]-a[1];
  const la=Math.hypot(ux,uz),lb=Math.hypot(vx,vz),det=ux*vz-uz*vx;
  const uvAt=(x,z)=>{const px=x-a[0],pz=z-a[1];return [(px*vz-pz*vx)/det,(ux*pz-uz*px)/det];};
  const col=(x,z)=>{const [u,v]=uvAt(x,z);return colour(clamp(u,0,1),clamp(v,0,1));};
  const uv=(x,z)=>{const [u,v]=uvAt(x,z);return [u*la*uvScale,v*lb*uvScale];};
  if(soft>0)drapeSoft(B,terrainSource(),corners,pat,col,uv,soft,1,lift);
  else drape(B,terrainSource(),corners,pat,(x,z)=>({c:col(x,z),uv:uv(x,z)}),lift);
}

// ------------------------------------------------------------- buildings
// Single house or farmhouse with an optional walled yard. Returns false when
// the footprint does not fit.
function house(W,out,r,i,x,z,yaw,{yard=false,small=false}={}){
  const w=small?r.range(5,7):r.range(7.5,11.5),d=small?r.range(4.5,6):r.range(6.5,9);
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const at=(u,k)=>[x+c*u-s*k,z+s*u+c*k];
  const margin=yard?7:1.5;
  const foot=[at(-w/2-margin,-d/2-margin),at(w/2+margin,-d/2-margin),at(w/2+margin,d/2+margin),at(-w/2-margin,d/2+margin)];
  const inner=[at(-w/2,-d/2),at(w/2,-d/2),at(w/2,d/2),at(-w/2,d/2)];
  const all=[...foot,...inner,[x,z]];
  for(const [px,pz] of all){
    const [h,code]=W.groundCode(px,pz);
    if(h<.8||code===10||code===2||code===3||W.building(px,pz,2)||!W.roadClear(px,pz,6))return false;
  }
  const [lo,hi]=W.span(inner);
  if(hi-lo>1.4||!W.free(x,z,Math.hypot(w,d)/2+1))return false;
  const P=out.prop(i);
  const floors=small?1:r.chance(.45)?2:1;
  const base=lo-.25,floor=hi+.2,top=floor+floors*3.05;
  const wall=jitter(r.pick([0xe9e3d5,0xe6dfcd,0xdcd2bd,0xefe9dc,0xd9cbb0]),r,.03);
  P.box(x,base,z,w,top-base,d,yaw,wall,0,C(0xc9c1b1));
  // plinth band
  P.box(x,base,z,w+.08,floor-base+.05,d+.08,yaw,C(0x9e9483),0,wall);
  const tiled=r.chance(.35);
  if(tiled){
    // shallow hipped terracotta roof
    const ov=.35,rh=1.1,tc=jitter(0xa45f42,r,.06);
    const q=[at(-w/2-ov,-d/2-ov),at(w/2+ov,-d/2-ov),at(w/2+ov,d/2+ov),at(-w/2-ov,d/2+ov)].map(([px,pz])=>[px,top,pz]);
    const ra=at(-w/2+d/2,0),rb=at(w/2-d/2,0);
    const A=[ra[0],top+rh,ra[1]],Bp=[rb[0],top+rh,rb[1]];
    P.quad(q[0],q[1],Bp,A,tc,10,[[0,0],[w,0],[w-d/2,d/2],[d/2,d/2]]);
    P.quad(q[2],q[3],A,Bp,tc,10,[[0,0],[w,0],[w-d/2,d/2],[d/2,d/2]]);
    P.tri(q[1],q[2],Bp,tc,10);P.tri(q[3],q[0],A,tc,10);
  }else{
    // parapet and roof clutter
    const pc=C(0xe2dbcc);
    const pts=[at(-w/2,-d/2),at(w/2,-d/2),at(w/2,d/2),at(-w/2,d/2)];
    for(let j=0;j<4;j++)P.wall(pts[j],pts[(j+1)%4],top,top,.45,.18,pc,0);
    if(r.chance(.7)){ // solar water heater
      const [sx,sz]=at(r.range(-w/4,w/4),r.range(-d/4,d/4));
      P.hcyl(sx,top+1.05,sz,.28,1.6,yaw,6,C(0xcfd2d0));
      P.quad([sx-c*.9,top+.15,sz-s*.9],[sx+c*.9,top+.15,sz+s*.9],[sx+c*.9+s*.6,top+.9,sz+s*.9-c*.6],[sx-c*.9+s*.6,top+.9,sz-s*.9-c*.6],C(0x28323d));
    }
  }
  // windows, doors and shutters on all four faces
  const shutter=C(r.pick([0x4d6a55,0x4a6a80,0x6b4c36,0x8c8f8a,0x5c7c8a]));
  const dark=C(0x31383c);
  for(let f=0;f<4;f++){
    const len=f%2?d:w,hlen=len/2,off=(f%2?w:d)/2+.02;
    const ang=yaw+[0,Math.PI/2,Math.PI,-Math.PI/2][f];
    const cf=Math.cos(ang),sf=Math.sin(ang);
    const on=(u,y,k=0)=>[x+cf*u-sf*(-off-k),y,z+sf*u+cf*(-off-k)];
    const n=Math.max(1,Math.floor(len/3));
    for(let fl=0;fl<floors;fl++)for(let j=0;j<n;j++){
      const u=-hlen+(j+.5)*len/n,y0=floor+fl*3.05+(fl===0&&f===0&&j===Math.floor(n/2)?.0:.9),y1=floor+fl*3.05+2.15;
      const ww=fl===0&&f===0&&j===Math.floor(n/2)?.55:.6;
      P.quad(on(u-ww,y0),on(u+ww,y0),on(u+ww,y1),on(u-ww,y1),dark);
      if(y0>floor+.5){
        P.quad(on(u-ww-.45,y0,.01),on(u-ww-.02,y0,.01),on(u-ww-.02,y1,.01),on(u-ww-.45,y1,.01),shutter);
        P.quad(on(u+ww+.02,y0,.01),on(u+ww+.45,y0,.01),on(u+ww+.45,y1,.01),on(u+ww+.02,y1,.01),shutter);
      }
    }
  }
  if(r.chance(.5)&&!small){ // pergola on the sunny side
    const pc=C(0x7a5c42);
    for(const u of [-w/2+.3,0,w/2-.3]){const [px,pz]=at(u,-d/2-2.6);P.box(px,groundAt(px,pz)-.1,pz,.14,floor-groundAt(px,pz)+2.5,.14,yaw,pc);}
    for(let k=0;k<6;k++){const [px,pz]=at(-w/2+.2+k*(w-.4)/5,-d/2-1.3);P.box(px,floor+2.4,pz,.1,.12,2.8,yaw,pc);}
  }
  W.claim(x,z,Math.hypot(w,d)/2+.5);
  out.layout.houses.push([+x.toFixed(2),+base.toFixed(2),+z.toFixed(2),+yaw.toFixed(3),+w.toFixed(1),+d.toFixed(1),floors]);
  out.item('house',x,z,Math.hypot(w,d)/2,base,i);
  if(!yard)return true;
  // Yard: gravel apron, a low rendered wall with a gate gap toward -k (the approach).
  const Y=[at(-w/2-6,-d/2-6),at(w/2+6,-d/2-6),at(w/2+6,d/2+5),at(-w/2-6,d/2+5)];
  {const tone=jitter(0xb3a68b,r,.05);drapeQuad(out.flat(i),Y,3,3,()=>tone,7,.05,1,1.5);}
  const wc=jitter(0xe4ddcd,r,.03);
  for(let j=0;j<4;j++){
    const a=Y[j],b=Y[(j+1)%4];
    if(j===0){ // gate gap in the middle of the approach side
      const m1=[lerp(a[0],b[0],.42),lerp(a[1],b[1],.42)],m2=[lerp(a[0],b[0],.58),lerp(a[1],b[1],.58)];
      wallRun(P,a,m1,1.05,.28,wc,2);wallRun(P,m2,b,1.05,.28,wc,2);
    }else wallRun(P,a,b,1.05,.28,wc,2);
  }
  // yard contents
  const spots=[[w/2+3.2,-d/2-3.3],[-w/2-3.2,-d/2-3.2],[w/2+3,d/2+2.4],[-w/2-3,d/2+2.4]];
  const used=new Set();
  const spot=()=>{for(let t=0;t<6;t++){const j=Math.floor(r()*4);if(!used.has(j)){used.add(j);return spots[j];}}return null;};
  if(r.chance(.85)){const sp=spot();if(sp){const [cx,cz]=at(sp[0],sp[1]);placeCar(out,W,i,cx,cz,yaw+Math.PI/2+r.range(-.15,.15),r);}}
  if(r.chance(.35)){const sp=spot();if(sp){const [bx,bz]=at(sp[0],sp[1]);trailerBoat(out,W,i,bx,bz,yaw+Math.PI/2,r);}}
  if(r.chance(.5)){const sp=spot();if(sp){const [tx,tz]=at(sp[0],sp[1]);tank(out,W,i,tx,tz,r);}}
  return true;
}
// Wall from a to b split into ~4 m pieces that follow the ground.
function wallRun(B,a,b,h,thick,col,pat){
  const l=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(1,Math.round(l/4));
  for(let j=0;j<n;j++){
    const p=[lerp(a[0],b[0],j/n),lerp(a[1],b[1],j/n)],q=[lerp(a[0],b[0],(j+1)/n),lerp(a[1],b[1],(j+1)/n)];
    B.wall(p,q,groundAt(...p)-.25,groundAt(...q)-.25,h+.25,thick,col,pat,j===0||j===n-1?undefined:false);
  }
}
function trailerBoat(out,W,i,x,z,yaw,r){
  const [h]=W.groundCode(x,z);if(h<.5)return;
  const len=r.range(4.2,5.6);
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const ends=[[x+c*len*.5,z+s*len*.5],[x-c*len*.5,z-s*len*.5]];
  const [lo,hi]=W.span(ends);if(hi-lo>.6)return;
  out.model(i,{model:'trailer',x,y:lo,z,yaw,s:len/5,color:0xffffff});
  boat(out,i,x,lo+.42,z,yaw,len,r,false);
  W.claim(x,z,len*.5);
  out.layout.boats.push([+x.toFixed(2),+(lo+.42).toFixed(2),+z.toFixed(2),+yaw.toFixed(3),+len.toFixed(1),'trailer']);
  out.item('boat-trailer',x,z,len*.5,lo,i);
}
function tank(out,W,i,x,z,r){
  const y=groundAt(x,z);if(y<.5||W.slope(x,z,1.5)>12)return;
  const B=out.prop(i),tall=r.chance(.5);
  if(tall){
    for(const [a,b] of [[-.7,-.7],[.7,-.7],[.7,.7],[-.7,.7]])B.box(x+a,y-.1,z+b,.12,2.6,.12,0,C(0x6f6a62));
    B.box(x,y+2.4,z,1.8,.12,1.8,0,C(0x6f6a62));
    B.cyl(x,y+2.5,z,.85,.85,1.5,8,C(r.pick([0xdedbd2,0x2e3d4a,0x5a6b5c])));
  }else B.cyl(x,y-.1,z,1.3,1.3,2.0,10,C(r.pick([0x9a9a92,0xc9c4b8,0x5c6a70])),9);
  W.claim(x,z,1.5);
  out.layout.tanks.push([+x.toFixed(2),+y.toFixed(2),+z.toFixed(2),tall?1:0]);
  out.item('tank',x,z,1.4,y,i);
}

// --------------------------------------------------------- map gravel pads
// Gravel lay-bys and roadside car parks measured on the satellite view
// (docs/map/2750-5500.md): [side (+1 right, sea), [station, metres beyond
// the kerb]...]. Pale limestone gravel, soft far edge, cars come from the
// street audit's parking_bays items (Tools/course-street.js).
const GRAVEL_PADS=[
  [1,[[2856,1],[2872,9],[2900,12],[2925,11],[2942,1]]],     // apron outside the left-hand bend
  [-1,[[3446,1],[3462,12],[3490,20],[3540,20],[3560,26],[3590,42],[3614,48],[3630,2]]], // inland gravel flat to the track at 3620
  [1,[[3792,1],[3806,12],[3830,22],[3860,22],[3872,10],[3882,1]]], // car park outside the 3850 hairpin
];
function mapPads(W,out){
  const src=terrainSource(),{edge,N}=W;
  let n=0;
  for(const [side,knots] of GRAVEL_PADS){
    const s0=knots[0][0],s1=knots[knots.length-1][0];
    const depth=s=>{for(let k=1;k<knots.length;k++)if(s<=knots[k][0]){const [a,da]=knots[k-1],[b,db]=knots[k];return da+(db-da)*clamp((s-a)/(b-a),0,1);}return 0;};
    const r=rng(7700+s0),tone=jitter(0xcdc2a6,r,.04);
    const alpha=(x,z)=>{
      const [j,d]=W.nearest(x,z),s=j*2,beyond=d-edge[j]-.6;
      return clamp((depth(s)-beyond)/3,0,1)*clamp((s-s0)/6,0,1)*clamp((s1-s)/6,0,1)*.92;
    };
    for(let i=Math.ceil(s0/2);i<Math.floor(s1/2)&&i<N-1;i++){
      const a=edge[i]+.6,b=edge[i+1]+.6;
      const quad=[W.at(i,side*a),W.at(i+1,side*b),W.at(i+1,side*(b+depth(i*2+2)+1)),W.at(i,side*(a+depth(i*2)+1))];
      drape(out.flat(i),src,quad,7,(x,z)=>({c:rgba(tone,alpha(x,z)),uv:[x,z]}),.045);
      for(let u=a+1;u<a+depth(i*2);u+=2.5){const [x,z]=W.at(i,side*u);W.claimLand(x,z);W.claim(x,z,1.4);}
      n++;
    }
  }
  out.layout.mapPads=n;
}

// ---------------------------------------------------------------- plains
// Farmland on flat open ground, laid as a patchwork. Along each side of the
// road, field boundaries run inland as slightly skewed lines (some of them
// dirt tracks), and each strip between two boundaries is cut into plots by
// cross lines whose ends move independently, so plots are irregular
// four-sided shapes that share their edges. Each plot is draped on the
// terrain with a soft rim and a crop surface in its own row direction:
// ploughed soil, cereal or stubble in harvester passes, vegetables in rows,
// dry meadow, or an olive grove planted from the flora library. Boundaries
// are dry-stone walls, hedges, grass strips or tracks; only the roadside
// edge of the first plot carries a wire fence.
const CROPS={
  plough:{hex:[0x8a6d50,0x93765a,0x7f6750,0x9a7d5e],pat:4,alpha:.9},
  cereal:{hex:[0xb8a272,0xae9a6a,0xbfa878,0xa89870],pat:12,alpha:.85},
  rows:{hex:[0x737f4f,0x6a7a4c,0x7d8655],pat:11,alpha:.9},
  meadow:{hex:[0xa39c72,0x9c9870,0xa89f76],pat:13,alpha:.75},
  grove:{hex:[0xa99676,0xa08e70],pat:4,alpha:.7},
  farm:{hex:[0xa99b74],pat:13,alpha:.6},
};
// The coastal flat beyond the bay at 9850 is baked as sand 2 to 5 m above
// the sea: farm it like the plain (stations, side).
const SAND_PLAIN=[[9880,10160,1]];
function raisedSand(W,x,z){
  const [j,d]=W.nearest(x,z);
  if(d>420)return false;
  return SAND_PLAIN.some(([a,b])=>j*2>=a&&j*2<=b);
}
const EDGE={track:1.9,wall:.8,hedge:1.3,strip:1.4,none:.4,fence:.6};
function plains(W,out){
  const r=rng(3);
  const {N,edge}=W;
  const ok=(x,z)=>{
    if(!W.landFree(x,z))return false;
    if(farmFree9600(W.nearest(x,z)[0]*2))return false; // docs/map/9600-10988.md: no farmland there
    const [h,code]=W.groundCode(x,z);
    if(h<1.2||code===10||code===2||code===1||code===4||code===5)return false;
    if(code===3&&!(h>2.2&&raisedSand(W,x,z)))return false;
    if(W.building(x,z,10))return false;
    if(!W.roadClear(x,z,7))return false;
    if(W.slope(x,z,6)>17)return false;
    return true;
  };
  const kinds=[['grove',.19],['plough',.18],['cereal',.24],['rows',.07],['meadow',.16],['farm',.07],['open',.09]];
  const pickKind=()=>{let t=r();for(const [k,w] of kinds){if(t<w)return k;t-=w;}return 'open';};
  for(const side of [-1,1]){
    // a boundary ray: from 8 m beyond the kerb, along the road normal turned by a skew
    const ray=i=>{
      const [c,t]=W.frame[i],a=r.range(-.2,.2),nx=-t*side,nz=c*side;
      const dx=nx*Math.cos(a)-nz*Math.sin(a),dz=nx*Math.sin(a)+nz*Math.cos(a);
      const o=W.at(i,side*(edge[i]+1));
      const type=r.chance(.22)?'track':r.chance(.35)?'wall':r.chance(.4)?'hedge':r.chance(.6)?'strip':'none';
      return {i,o,dx,dz,type,at:v=>[o[0]+dx*v,o[1]+dz*v]};
    };
    let left=ray(10);
    while(left.i<N-40){
      const n=Math.round(r.range(24,50));
      const right=ray(Math.min(N-1,left.i+n));
      const j=Math.round((left.i+right.i)/2);
      if(W.inSlice(j)||W.inSlice(left.i)||W.inSlice(right.i)||j>=TOWN[0]&&j<TOWN[1]-130&&side<0||noFarm(left.i)||noFarm(j)||noFarm(right.i)){left=right;continue;}
      // Map check (docs/map/5500-8250.md): no farmland from 5500 to 8250 but
      // olive groves inland of Varkiza to 6450; the rest is town, beach
      // lots, bus yard, stream bed and maquis hill.
      if(j*2>=5500&&j*2<8250&&!(side<0&&j*2<6450)){left=right;continue;}
      const grovesOnly=j*2>=5500&&j*2<6450;
      const maxV=side<0?r.range(260,380):r.range(160,260);
      let v=edge[j]+r.range(8,12),jl=0,jr=0,row=0,fails=0;
      let prevFar='front';
      while(v<maxV&&fails<9){
        let depth=r.range(30,72),placed=false;
        const jl2=r.range(-9,9),jr2=r.range(-9,9);
        const far=r.chance(.3)?'wall':r.chance(.3)?'hedge':r.chance(.55)?'strip':'none';
        for(const k of [1,.55]){
          const d=depth*k;
          const quad=[left.at(v+jl),right.at(v+jr),right.at(v+d+jr2*k),left.at(v+d+jl2*k)];
          const cell={quad,edges:[prevFar,right.type,far,left.type],row,j,side,left,right};
          if(convex(quad)&&cellOk(W,cell,ok)){
            for(const [x,z] of sampleQuad(inset(quad,2.5),3))W.claimLand(x,z);
            const kind=pickKind();
            buildPlot(W,out,r,cell,grovesOnly?'grove':kind);
            row++;prevFar=far;placed=true;depth=d;jl=jl2*k;jr=jr2*k;break;
          }
        }
        if(placed)v+=depth+r.range(0,2);
        else{fails++;prevFar=row?'none':'front';v+=r.range(14,24);jl=jr=0;}
      }
      // a tracked boundary runs from the road out to the last plot
      if(left.type==='track'&&row>=2)track(W,out,r,left.i,left.at(edge[left.i]*0+6.5),left.at(v-4),3.2);
      left=right;
    }
  }
}
// Points over a convex quad on a grid of about `step` metres.
function sampleQuad(q,step){
  const la=Math.max(Math.hypot(q[1][0]-q[0][0],q[1][1]-q[0][1]),Math.hypot(q[2][0]-q[3][0],q[2][1]-q[3][1]));
  const lb=Math.max(Math.hypot(q[3][0]-q[0][0],q[3][1]-q[0][1]),Math.hypot(q[2][0]-q[1][0],q[2][1]-q[1][1]));
  const nu=Math.max(1,Math.ceil(la/step)),nv=Math.max(1,Math.ceil(lb/step)),pts=[];
  for(let a=0;a<=nu;a++)for(let b=0;b<=nv;b++){
    const u=a/nu,v=b/nv;
    pts.push([lerp(lerp(q[0][0],q[1][0],u),lerp(q[3][0],q[2][0],u),v),lerp(lerp(q[0][1],q[1][1],u),lerp(q[3][1],q[2][1],u),v)]);
  }
  return pts;
}
function cellOk(W,cell,ok){
  const q=cell.quad;
  const la=Math.hypot(q[1][0]-q[0][0],q[1][1]-q[0][1]),lb=Math.hypot(q[3][0]-q[0][0],q[3][1]-q[0][1]);
  if(la<18||lb<14)return false;
  const body=inset(q,2.5);
  if(!convex(body))return false;
  for(const [x,z] of sampleQuad(body,11))if(!ok(x,z))return false;
  return true;
}
// A dirt track from a toward b, walked in 4 m steps. Each step takes the
// heading (within 70 degrees of the target) with the gentlest grade, so on
// a hillside the track traverses along the contours instead of climbing the
// fall line; on the flat it runs nearly straight. The centre line wobbles,
// the width breathes, and the track fades out where the ground is steeper
// than about 15 degrees (it reads as worn ground, not a slide).
function walkTrack(W,a,b,r,{stop=null,maxGrade=13}={}){
  const l=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const path=[[a[0],a[1]]];
  let [px,pz]=a,hdg=Math.atan2(b[1]-a[1],b[0]-a[0]),h0=groundAt(px,pz);
  for(let n=0;n<Math.ceil(l/4*1.8)+4;n++){
    const to=Math.atan2(b[1]-pz,b[0]-px),left=Math.hypot(b[0]-px,b[1]-pz);
    if(left<5)break;
    let best=null;
    for(let k=-7;k<=7;k++){
      const t=to+k*.17,nx=px+Math.cos(t)*4,nz=pz+Math.sin(t)*4,h=groundAt(nx,nz);
      if(h<.6)continue;
      const grade=Math.atan(Math.abs(h-h0)/4)*57.3;
      let dt=t-hdg;dt=Math.atan2(Math.sin(dt),Math.cos(dt));
      const cost=Math.max(0,grade-4)*1.6+Math.abs(k*.17)*(left<30?9:2.2)+Math.abs(dt)*3+r()*.3;
      if(!best||cost<best[0])best=[cost,t,nx,nz,h,grade];
    }
    if(!best||best[5]>maxGrade+8)break;
    // every step gains at least 1.5 m on the target: no loops round a knoll
    if(Math.hypot(b[0]-best[2],b[1]-best[3])>left-1.5)break;
    if(stop&&stop(best[2],best[3]))break;
    [,hdg,px,pz,h0]=best;
    path.push([px,pz]);
  }
  return path;
}
// Drape a walked path: wobbling centre, breathing width, soft edges, faded
// on steep ground and at both ends. colour(s,k) gives the surface colour.
function drapePath(W,B,path,width,r,pat,colour,{fadeIn=4,fadeOut=10,lift=.04}={}){
  if(path.length<2)return 0;
  const src=terrainSource();
  const ph=[r()*6.28,r()*6.28,r()*6.28];
  const S=[0];for(let j=1;j<path.length;j++)S.push(S[j-1]+Math.hypot(path[j][0]-path[j-1][0],path[j][1]-path[j-1][1]));
  const len=S[S.length-1];
  // per point: tangent, wobbled centre, half width, slope fade
  const pts=path.map((p,j)=>{
    const q0=path[Math.max(0,j-1)],q1=path[Math.min(path.length-1,j+1)];
    let tx=q1[0]-q0[0],tz=q1[1]-q0[1];const tl=Math.hypot(tx,tz)||1;tx/=tl;tz/=tl;
    const s=S[j],w=.7*Math.sin(s/13+ph[0])+.35*Math.sin(s/4.7+ph[1]);
    const c=[p[0]-tz*w,p[1]+tx*w],half=width/2*(1+.16*Math.sin(s/6.3+ph[2]));
    const sl=W.slope(c[0],c[1],2);
    const fade=(1-smoothstep(11,15.5,sl))*smoothstep(0,fadeIn,s)*smoothstep(0,fadeOut,len-s);
    return {c,tx,tz,half,fade,s};
  });
  let n=0;
  for(let j=1;j<pts.length;j++){
    const A=pts[j-1],Bp=pts[j];
    if(A.fade<.02&&Bp.fade<.02)continue;
    const ext=.3;
    const L0=[A.c[0]-A.tz*A.half-A.tx*ext,A.c[1]+A.tx*A.half-A.tz*ext],R0=[A.c[0]+A.tz*A.half-A.tx*ext,A.c[1]-A.tx*A.half-A.tz*ext];
    const L1=[Bp.c[0]-Bp.tz*Bp.half+Bp.tx*ext,Bp.c[1]+Bp.tx*Bp.half+Bp.tz*ext],R1=[Bp.c[0]+Bp.tz*Bp.half+Bp.tx*ext,Bp.c[1]-Bp.tx*Bp.half+Bp.tz*ext];
    const quad=[L0,L1,R1,R0];
    if(!convex(quad))continue;
    let ux=Bp.c[0]-A.c[0],uz=Bp.c[1]-A.c[1];const ul=Math.hypot(ux,uz)||1;ux/=ul;uz/=ul;
    drape(B,src,quad,pat,(x,z)=>{
      const f=clamp(((x-A.c[0])*ux+(z-A.c[1])*uz)/ul,0,1),k=(x-A.c[0])*-uz+(z-A.c[1])*ux;
      const half=lerp(A.half,Bp.half,f),s=lerp(A.s,Bp.s,f);
      // ragged edge: the soft rim's width varies along the track
      const rag=.55+.35*Math.sin(s*1.7+k*.9+ph[1]);
      const edge=clamp((half-Math.abs(k))/rag,0,1);
      return {c:rgba(colour(s,k/half),edge*lerp(A.fade,Bp.fade,f)),uv:[s,k]};
    },lift+j*.0001,id=>Math.min(src.t[id*9+1],src.t[id*9+4],src.t[id*9+7])>.3);
    n++;
  }
  return n;
}
function track(W,out,r0,i,a,b,width){
  const l=Math.hypot(b[0]-a[0],b[1]-a[1]);
  if(l<4)return;
  // its own stream, so the walk leaves the plains' layout as it was
  const r=rng(9000+i*2+(a[0]<b[0]?1:0));
  const dx=(b[0]-a[0])/l,dz=(b[1]-a[1])/l;
  const tone=jitter(0xae9675,r0,.04);
  // start clear of the road
  let s0=0;
  while(s0<l&&!W.roadClear(a[0]+dx*s0,a[1]+dz*s0,5))s0+=1;
  if(l-s0<4)return;
  const A=[a[0]+dx*s0,a[1]+dz*s0];
  const path=walkTrack(W,A,b,r,{stop:(x,z)=>!W.roadClear(x,z,5)||W.building(x,z,2)||W.code(x,z)===10});
  // two wheel ruts, a paler crown
  if(drapePath(W,out.flat(i),path,width,r,7,(s,k)=>{const q=Math.abs(k);return tone.clone().multiplyScalar(q<.22?1.06:q<.7?.92:1.02);},{fadeIn:2,fadeOut:12}))
    out.layout.tracks=(out.layout.tracks??0)+1;
}
function buildPlot(W,out,r,cell,kind){
  const {quad,j,edges}=cell;
  const src=terrainSource();
  // inset by the boundary on each side; the edge strip itself is drawn below
  const half=edges.map(e=>EDGE[e]??.4);
  const body=inset(quad,half);
  if(!convex(body))return;
  const cx=(quad[0][0]+quad[1][0]+quad[2][0]+quad[3][0])/4,cz=(quad[0][1]+quad[1][1]+quad[2][1]+quad[3][1])/4;
  out.layout.parcels.push([kind,+cx.toFixed(1),+cz.toFixed(1),...quad.map(p=>[+p[0].toFixed(1),+p[1].toFixed(1)])]);
  // row direction: along the longer pair of sides
  const sa=[quad[1][0]-quad[0][0],quad[1][1]-quad[0][1]],sb=[quad[3][0]-quad[0][0],quad[3][1]-quad[0][1]];
  let [ax,az]=Math.hypot(...sa)>=Math.hypot(...sb)?sa:sb;
  const al=Math.hypot(ax,az);ax/=al;az/=al;
  const uv=(x,z)=>[(x-cx)*ax+(z-cz)*az,(x-cx)*-az+(z-cz)*ax];
  const land=id=>{const t=src.t;return Math.min(t[id*9+1],t[id*9+4],t[id*9+7])>.5;};
  if(kind!=='open'){
    const C0=CROPS[kind],hex=r.pick(C0.hex),base=jitter(hex,r,.05),ph=r()*6;
    drapeSoft(out.flat(j),src,body,C0.pat,(x,z)=>base.clone().multiplyScalar(.95+.08*Math.sin(x*.05+ph)*Math.cos(z*.043+ph)),
      uv,2.2,C0.alpha,.05,land);
  }
  // boundaries
  const P=out.prop(j);
  edges.forEach((type,k)=>{
    const a=quad[k],b=quad[(k+1)%4];
    // own the near edge (row 0 front) and the far edge; side rays are owned by the plot on their right
    if(k===3&&type!=='track')return;
    const ia=body[k],ib=body[(k+1)%4];
    // the line half way between the plot body and the boundary
    const ma=[(a[0]+ia[0])/2,(a[1]+ia[1])/2],mb=[(b[0]+ib[0])/2,(b[1]+ib[1])/2];
    if(type==='front'){
      if(r.chance(.5))wallRun(P,ma,mb,r.range(.7,1),.55,jitter(0xc4b79d,r,.05),5);
      else fence(W,out,r,j,ma,mb);
      band(W,out,j,ma,mb,1.2,0xb9ab8e,.5,7);
    }else if(type==='wall'){
      wallRun(P,ma,mb,r.range(.65,1),.55,jitter(0xc4b79d,r,.05),5);
      band(W,out,j,ma,mb,1.6,0xbcae92,.55,7);
    }else if(type==='hedge'){
      hedge(W,out,r,j,ma,mb);
      band(W,out,j,ma,mb,2.4,0x6f6f48,.7,13);
    }else if(type==='strip'){
      band(W,out,j,ma,mb,2.6,0x9a9668,.6,13);
    }
  });
  if(kind==='grove')grove(W,out,r,body,j,[ax,az]);
  if(kind==='rows'&&r.chance(.45))tunnels(W,out,r,body,j,[ax,az]);
  if(kind==='farm')farmstead(W,out,r,cell,body,[ax,az]);
  // occasional field shed
  if((kind==='plough'||kind==='cereal'||kind==='meadow')&&r.chance(.16)){
    const [sx,sz]=[lerp(body[0][0],body[2][0],.12),lerp(body[0][1],body[2][1],.12)];
    const y=groundAt(sx,sz);
    if(y>1&&W.free(sx,sz,3)&&W.slope(sx,sz,3)<8){
      const yaw=Math.atan2(az,ax);
      P.box(sx,y-.2,sz,3.2,2.5,2.6,yaw,jitter(0xbcb3a2,r,.05),9,C(0x8c8a84));
      W.claim(sx,sz,2.4);out.item('shed',sx,sz,2.1,y-.2,j);
    }
  }
}
// A soft band of ground colour along a boundary line.
function band(W,out,i,a,b,width,hex,alpha,pat){
  const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);if(l<1)return;
  const nx=-dz/l*width/2,nz=dx/l*width/2;
  const poly=[[a[0]+nx,a[1]+nz],[b[0]+nx,b[1]+nz],[b[0]-nx,b[1]-nz],[a[0]-nx,a[1]-nz]];
  const c=C(hex),src=terrainSource();
  drape(out.flat(i),src,poly,pat,(x,z)=>{
    const k=Math.abs((x-a[0])*dz-(z-a[1])*dx)/l;
    return {c:rgba(c,alpha*(1-smoothstep(.2,1,k/(width/2)))),uv:[(x-a[0])*dx/l+(z-a[1])*dz/l,k]};
  },.045,id=>Math.min(src.t[id*9+1],src.t[id*9+4],src.t[id*9+7])>.5);
}
function fence(W,out,r,i,a,b){
  const l=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(1,Math.round(l/3.6));
  const B=out.prop(i),post=C(r.pick([0x7a6650,0x6c5a48,0x8a8a84]));
  let prev=null;
  for(let j=0;j<=n;j++){
    const x=lerp(a[0],b[0],j/n),z=lerp(a[1],b[1],j/n),y=groundAt(x,z);
    if(y<.3||!W.free(x,z,.3)){prev=null;continue;}
    B.box(x,y-.25,z,.09,1.55,.09,0,post);
    const tops=[y+.45,y+.85,y+1.2].map(h=>[x,h,z]);
    if(prev)for(let k=0;k<3;k++)out.wire(prev[k],tops[k],.04,2);
    prev=tops;
  }
}
// Hedge of lentisk and a few wild olives or cypresses, from the flora library.
function hedge(W,out,r,i,a,b){
  const l=Math.hypot(b[0]-a[0],b[1]-a[1]);
  // far from the road the hedge is a broken line of bushes (the band under
  // it carries it at a distance)
  const [g]=W.gap((a[0]+b[0])/2,(a[1]+b[1])/2),gaps=clamp((g-60)/200,0,.6);
  for(let s=1;s<l-1;s+=r.range(2.4,3.4)){
    if(r.chance(.12+gaps))continue;
    const t=s/l,x=lerp(a[0],b[0],t)+r.range(-.3,.3),z=lerp(a[1],b[1],t)+r.range(-.3,.3);
    const y=groundAt(x,z);
    if(y<.8||!W.free(x,z,.6)||!W.roadClear(x,z,4))continue;
    const tree=r.chance(.06);
    out.flora.push({kind:tree?(r.chance(.5)?'cypress':'olive'):'lentisk',v:Math.floor(r()*3),x,y,z,
      s:tree?r.range(.55,.8):r.range(.75,1.15),yaw:r()*6.283,i,tint:[.9+r()*.15,.92+r()*.12,.88+r()*.12]});
    W.claim(x,z,.7);
    out.layout.hedges=(out.layout.hedges??0)+1;
  }
}
// Olive grove in rows along the plot; trees from the flora library. The
// positions go to the layout (olives) for any lane that replaces the model.
function grove(W,out,r,body,i,[ax,az]){
  const sp=r.range(7.2,8.8),s0=r.range(.62,.82);
  const cx=(body[0][0]+body[2][0])/2,cz=(body[0][1]+body[2][1])/2;
  let R=0;for(const [x,z] of body)R=Math.max(R,Math.hypot(x-cx,z-cz));
  const inside=(x,z)=>{for(let k=0;k<4;k++){const p=body[k],q=body[(k+1)%4];
    const cr=(q[0]-p[0])*(z-p[1])-(q[1]-p[1])*(x-p[0]),cr0=(q[0]-p[0])*(cz-p[1])-(q[1]-p[1])*(cx-p[0]);
    const d=Math.abs(cr)/Math.hypot(q[0]-p[0],q[1]-p[1]);
    if(Math.sign(cr)!==Math.sign(cr0)||d<2.6)return false;}return true;};
  const ph=r()*sp,variant=Math.floor(r()*4);
  for(let u=-R+ph;u<R;u+=sp)for(let v=-R+(Math.floor(u/sp)%2?sp/2:0);v<R;v+=sp){
    const x=cx+ax*u-az*v+r.range(-.4,.4),z=cz+az*u+ax*v+r.range(-.4,.4);
    if(!inside(x,z)||r.chance(.05))continue;
    if(r()>clamp(1.35-W.gap(x,z)[0]/240,.45,1))continue;
    const y=groundAt(x,z);
    if(y<1||!W.free(x,z,1.6)||W.slope(x,z,2)>20)continue;
    const s=s0*r.range(.85,1.15),yaw=r()*6.283;
    // a grove is mostly one cultivar, with the odd replacement tree
    out.flora.push({kind:'olive',v:r.chance(.8)?variant:Math.floor(r()*4),x,y,z,s,yaw,i,lean:r.range(0,.06),tilt:r()*6.283,
      tint:[.92+r()*.12,.93+r()*.1,.9+r()*.1]});
    out.layout.olives.push([+x.toFixed(2),+y.toFixed(2),+z.toFixed(2),+s.toFixed(2),+yaw.toFixed(2)]);
    W.claim(x,z,.8);
  }
}
function tunnels(W,out,r,body,j,[ax,az]){
  const cx=(body[0][0]+body[2][0])/2,cz=(body[0][1]+body[2][1])/2;
  const yaw=Math.atan2(az,ax);
  const B=out.prop(j);
  const count=2+Math.floor(r()*3),len=r.range(18,30);
  for(let k=0;k<count;k++){
    const off=(k-(count-1)/2)*8.5;
    const x=cx-az*off,z=cz+ax*off;
    const ends=[[x+ax*len/2,z+az*len/2],[x-ax*len/2,z-az*len/2],[x-az*3.5,z+ax*3.5],[x+az*3.5,z-ax*3.5]];
    if(!ends.every(([px,pz])=>pointIn(body,px,pz)))continue;
    const [lo,hi]=W.span(ends);
    if(hi-lo>1.2||lo<1||!W.free(x,z,3))continue;
    B.hcyl(x,lo-.05,z,3.3,len,yaw,7,jitter(0xdfe2dc,r,.03),9,true);
    out.layout.greenhouses.push([+x.toFixed(2),+lo.toFixed(2),+z.toFixed(2),+len.toFixed(1)]);
    out.item('greenhouse',x,z,3.4,lo,j);
    for(let a=-len/2;a<=len/2;a+=6)W.claim(x+ax*a,z+az*a,3.4);
  }
  const [tx,tz]=[lerp(body[0][0],body[2][0],.08),lerp(body[0][1],body[2][1],.08)];
  tank(out,W,j,tx,tz,r);
}
const pointIn=(poly,x,z)=>{
  let s=0;
  for(let k=0;k<poly.length;k++){const p=poly[k],q=poly[(k+1)%poly.length];
    const cr=Math.sign((q[0]-p[0])*(z-p[1])-(q[1]-p[1])*(x-p[0]));
    if(cr===0)continue;if(s===0)s=cr;else if(cr!==s)return false;}
  return true;
};
// Farmstead: the house with its walled yard, a barn and a stone store, hay
// bales, a threshing floor, a tank, a few olives, parked vehicles and a
// track and a power branch in from the road.
function farmstead(W,out,r,cell,body,[ax,az]){
  const {j,left,right}=cell;
  const cx=(body[0][0]+body[2][0])/2,cz=(body[0][1]+body[2][1])/2;
  const yaw=Math.atan2(az,ax)+(r.chance(.5)?0:Math.PI);
  if(!house(W,out,r,j,cx,cz,yaw,{yard:true}))return;
  const P=out.prop(j),c=Math.cos(yaw),s=Math.sin(yaw);
  const at=(u,k)=>[cx+c*u-s*k,cz+s*u+c*k];
  // barn: long, low, corrugated roof
  for(const [u,k,w,d,h,hex,pat,roof] of [[r.range(17,21),r.range(-3,3),r.range(9,13),r.range(6,8),r.range(3.4,4.4),0xcfc6b4,9,0x8e8c86],
    [-r.range(16,19),r.range(-4,4),r.range(5,7),r.range(4,5),r.range(2.6,3.2),0xbdae92,5,0xa45f42]]){
    const [bx,bz]=at(u,k);
    const corners=[at(u-w/2,k-d/2),at(u+w/2,k-d/2),at(u+w/2,k+d/2),at(u-w/2,k+d/2)];
    if(!corners.every(([px,pz])=>pointIn(body,px,pz)))continue;
    const [lo,hi]=W.span(corners);
    if(hi-lo>1.5||lo<1||!W.free(bx,bz,Math.hypot(w,d)/2))continue;
    P.box(bx,lo-.25,bz,w,hi-lo+h+.25,d,yaw,jitter(hex,r,.04),pat,C(roof));
    // pitched roof
    const top=hi+h,rh=d*.22,q=[at(u-w/2-.3,k-d/2-.3),at(u+w/2+.3,k-d/2-.3),at(u+w/2+.3,k+d/2+.3),at(u-w/2-.3,k+d/2+.3)].map(([px,pz])=>[px,top,pz]);
    const ra=at(u-w/2-.3,k),rb=at(u+w/2+.3,k);
    const A=[ra[0],top+rh,ra[1]],Bp=[rb[0],top+rh,rb[1]];
    P.quad(q[0],q[1],Bp,A,jitter(roof,r,.05),pat===9?9:10);P.quad(q[2],q[3],A,Bp,jitter(roof,r,.05),pat===9?9:10);
    P.tri(q[1],q[2],Bp,jitter(hex,r,.04));P.tri(q[3],q[0],A,jitter(hex,r,.04));
    W.claim(bx,bz,Math.hypot(w,d)/2);
    out.item('barn',bx,bz,Math.hypot(w,d)/2,lo-.25,j);
    out.layout.barns=(out.layout.barns??0)+1;
  }
  // hay bales in a stack and a few scattered
  for(let k=0;k<7;k++){
    const [hx,hz]=k<4?at(r.range(8,12),15+k*1.5):at(r.range(-25,25),r.range(14,26));
    if(!pointIn(body,hx,hz)||!W.free(hx,hz,.9))continue;
    const y=groundAt(hx,hz);if(y<1)continue;
    P.hcyl(hx,y+.55,hz,.6,1.2,yaw+(k<4?0:r()*3),7,jitter(0xc9ae6c,r,.06),12);
    W.claim(hx,hz,.8);out.item('bale',hx,hz,.7,y,j);
  }
  // threshing floor: a paved circle
  {
    const [tx,tz]=at(r.range(-12,12),-r.range(16,22));
    const ring=Array.from({length:10},(_,k)=>[tx+Math.cos(k/10*6.283)*5.5,tz+Math.sin(k/10*6.283)*5.5]);
    if(ring.every(([px,pz])=>pointIn(body,px,pz)&&W.free(px,pz,.3))&&W.slope(tx,tz,5)<6){
      drapeSoft(out.flat(j),terrainSource(),ring,1,()=>C(0xc4b8a2),(x,z)=>[x,z],.5,.9,.05);
      W.claim(tx,tz,5.5);
    }
  }
  // parked farm vehicles
  for(let k=0;k<2;k++){
    const [vx2,vz2]=at(r.range(-6,6),r.range(9,12)*(k?1:-1));
    if(pointIn(body,vx2,vz2)&&W.free(vx2,vz2,2.6))placeCar(out,W,j,vx2,vz2,yaw+r.range(-.3,.3),r,'car-farm');
  }
  // a pair of cypresses by the house, olives around
  for(const k of [-1,1]){
    const [px,pz]=at(-r.range(7,9),k*r.range(7,9));
    if(pointIn(body,px,pz)&&W.free(px,pz,1.2)){const y=groundAt(px,pz);if(y>1){out.flora.push({kind:'cypress',v:Math.floor(r()*3),x:px,y,z:pz,s:r.range(.6,.85),i:j,yaw:r()*6.28});W.claim(px,pz,1);}}
  }
  // track and power branch from the road
  const near=W.at(j,cell.side*(W.edge[j]+6.5)),door=at(0,0);
  track(W,out,r,j,near,[lerp(near[0],door[0],.85),lerp(near[1],door[1],.85)],3);
  poleBranch(W,out,r,j,W.at(j+4,cell.side*(W.edge[j+4]+8)),at(8,-8));
}

// ---------------------------------------------------------------- scrub
// Bare slopes between the road and the sea that read as washed-out sand:
// clumps of lentisk and garrigue gathered by a noise field, a few tamarisks
// and wild olives, with bare ground between. [station from, to, side].
// [from, to, side, reach beyond the kerb (m), density]
const SCRUB=[[9880,10060,1,140,1],[10060,10900,1,45,.55],[10060,10900,-1,45,.45],[5200,6250,-1,40,.4]];
function scrubland(W,out){
  const r=rng(21);
  const field=(x,z)=>.55*Math.sin(x*.045+1.3)*Math.cos(z*.052-.4)+.3*Math.sin(x*.11-z*.09+2.1)+.15*Math.sin(x*.23+z*.19);
  for(const [s0,s1,side,reach,density] of SCRUB){
    for(let i=s0/2;i<=s1/2;i+=2){
      if(i>=TOWN[0]&&i<TOWN[1])continue;
      const shore=W.course.shore[i],e=W.edge[i];
      const far=side>0?Math.min(shore-6,e+reach):e+reach;
      for(let d=e+5+r()*3;d<far;d+=r.range(4.5,7.5)){
        const [x,z]=W.at(i,side*d),x2=x+r.range(-2,2),z2=z+r.range(-2,2);
        const [h,code]=W.groundCode(x2,z2);
        if(h<1||code===10||code===2||code===1||code===3&&d>shore-22)continue;
        const f=field(x2,z2);
        if(f<-.05||r()>(.35+.6*f)*density)continue;
        if(!W.landFree(x2,z2)||!W.free(x2,z2,1.2)||W.slope(x2,z2,2)>34||!W.roadClear(x2,z2,3))continue;
        const t=r();
        const kind=t<.06?'tamarisk':t<.1?'olive':t<.62?'lentisk':'garrigue';
        out.flora.push({kind,v:Math.floor(r()*4),x:x2,y:h,z:z2,s:kind==='tamarisk'||kind==='olive'?r.range(.55,.8):r.range(.7,1.2),
          yaw:r()*6.283,i,tint:[.9+r()*.14,.9+r()*.12,.86+r()*.12]});
        W.claim(x2,z2,kind==='lentisk'?1:.7);
        out.layout.scrub=(out.layout.scrub??0)+1;
      }
    }
  }
  // a gravel car park for the beach below the 9850 bend, with a few cars
  for(const [s0,side] of [[9918,1]]){
    const i=s0/2,yaw=W.yaw(i),c=Math.cos(yaw),sn=Math.sin(yaw);
    const o=W.at(i,side*(W.edge[i]+46)),at=(u,k)=>[o[0]+c*u-sn*k*side,o[1]+sn*u+c*k*side];
    const pad=[at(-16,0),at(16,0),at(16,14),at(-16,14)];
    if(!pad.every(([x,z])=>{const [h,code]=W.groundCode(x,z);return h>.8&&code!==10&&code!==2&&W.roadClear(x,z,6)&&W.slope(x,z,3)<10;}))continue;
    const tone=jitter(0xb6a687,r,.04);
    drapeQuad(out.flat(i),pad,4,2,()=>tone,7,.05,1,2);
    for(const [a,b] of [[pad[0],pad[1]],[pad[1],pad[2]],[pad[2],pad[3]],[pad[3],pad[0]]])for(let t=0;t<=1;t+=.1)W.claimLand(lerp(a[0],b[0],t),lerp(a[1],b[1],t));
    // the track comes down the bank diagonally from the road
    track(W,out,r,i,W.at(i-28,side*(W.edge[i-28]+6)),at(-14,2),3.4);
    for(let u=-13;u<=13;u+=2.7)if(r.chance(.55)){const [x,z]=at(u,9.5);placeCar(out,W,i,x,z,yaw+side*Math.PI/2+r.range(-.06,.06),r,'car-beach');}
    out.item('carpark',...at(0,7),15,groundAt(...at(0,7)),i);
  }
}

// ---------------------------------------------------------------- verges
// Weeds, straw-dry grass and low cushions along the edge of the road outside
// the built-up stretches: thick at the foot of the margin and the rail, thin
// a few metres out, in drifts with bare gravel between. Close things passing
// low beside the car are what shows its speed, and the real verge is never a
// clean line (Leof. Poseidonos at 1000 and 2250 m, March 2025 and 2026).
const VERGE=[[1346,3960],[5550,10890]];
function verges(W,out){
  const r=rng(23);
  // The wide median lawns: rough tufts, so the grass is not a painted strip.
  for(let i=0;i<W.N;i++){
    const div=W.P[i][4];
    if(div<1.4||W.inSlice(i))continue;
    for(let k=0;k<5;k++){
      const [x,z]=W.atUV(i,2*r()-1,(2*r()-1)*(div-.5)),g=r();
      out.flora.push({kind:'grass',v:Math.floor(r()*3),x,y:W.P[i][2]+.13,z,s:r.range(.26,.46),yaw:r()*6.283,i,tint:[.78+.2*g,1.04,.62]});
    }
  }
  const drift=(s,side)=>.5+.5*Math.sin(s*.047+side*1.7)*Math.cos(s*.0113-side)+.25*Math.sin(s*.19+side*3.1);
  for(const [s0,s1] of VERGE)for(let i=s0/2;i<s1/2;i++)for(const side of [-1,1]){
    const f=drift(i*2,side);
    for(let k=0;k<3;k++){
      if(r()>.12+.62*f)continue;
      const near=r()<.6,d=W.edge[i]+(near?.62+.45*r():1.2+2.2*r()),[x,z]=W.atUV(i,2*r()-1,side*d);
      if(!W.roadClear(x,z,.08))continue;
      const [h,code]=W.groundCode(x,z);
      if(h<1||code===10||code===2||code===1||code===3||!W.free(x,z,.25)||!W.landFree(x,z))continue;
      const t=r(),green=.35+.65*r();
      const kind=!near&&t<.16?'cushion':!near&&t<.24?'garrigue':'grass';
      out.flora.push({kind,v:Math.floor(r()*4)%(kind==='grass'?3:4),x,y:h-.03,z,s:kind==='grass'?r.range(.42,near?.75:.95):r.range(.45,.8),yaw:r()*6.283,i,
        tint:[1.06-.22*green,.96+.02*green,.72-.06*green]});
      out.layout.verges=(out.layout.verges??0)+1;
    }
  }
}

// ----------------------------------------------------------- power lines
// Wooden poles on the inland side, about 45 m apart, three conductors and a
// lower telephone wire. Branches run in to farmsteads.
function pole(W,out,i,x,z,yaw,r){
  const y=groundAt(x,z);
  const wood=jitter(0x6d5a47,r,.06);
  const c=Math.cos(yaw),s=Math.sin(yaw);
  // one pole in eight carries a can transformer
  out.model(i,{model:hash2(x,z,5)<.12?'transformer':'pole',x,y,z,yaw,color:[wood.r,wood.g,wood.b]});
  // outer conductors on the crossarm insulators, the middle one on the pole-top insulator
  const att=[-.9,0,.9].map(k=>[x-s*k,y+(k?8.25:8.62),z+c*k]);
  W.claim(x,z,.5);
  out.layout.poles.push([+x.toFixed(2),+y.toFixed(2),+z.toFixed(2),+yaw.toFixed(3)]);
  out.item('pole',x,z,.3,y,i);
  return {att,tel:[x-s*.15,y+6.6,z+c*.15]};
}
function powerLines(W,out){
  const r=rng(5);
  const {N,edge}=W;
  let last=null,since=0;
  const span=(a,b)=>{
    for(let k=0;k<3;k++)out.wire(a.att[k],b.att[k],.55+Math.hypot(a.att[k][0]-b.att[k][0],a.att[k][2]-b.att[k][2])*.008);
    out.wire(a.tel,b.tel,.6);
  };
  for(let i=8;i<N-4;i+=2){
    since+=2;
    // Audited stretches draw their own pole lines (Content/street): no guessed poles or wires there.
    if(W.inSlice(i)||i>=TOWN[0]-40&&i<TOWN[1]||streetClaims(W.course).covers('utility_pole',i*2)){last=null;since=0;continue;}
    if(since<22)continue;
    // look for a site 7.5 to 10 m left of the road
    let site=null;
    for(const d of [7.5,8.5,9.5,11]){
      const [x,z]=W.at(i,-(edge[i]+d));
      const [h,code]=W.groundCode(x,z);
      if(h<.4||code===10||code===2||W.building(x,z,2)||!W.free(x,z,.8)||W.slope(x,z,1.5)>32||!W.roadClear(x,z,5))continue;
      site=[x,z];break;
    }
    if(!site){if(since>40){last=null;since=0;}continue;}
    // keep the chord off the road on bends
    if(last){
      const mx=(last.x+site[0])/2,mz=(last.z+site[1])/2;
      if(!W.roadClear(mx,mz,3)){last=null;}
    }
    const p=pole(W,out,i,site[0],site[1],W.yaw(i),r);
    p.x=site[0];p.z=site[1];
    if(last)span(last,p);
    last=p;since=0;
  }
}
// A short branch from the road line in to a house.
function poleBranch(W,out,r,i,a,b){
  if(streetClaims(W.course).covers('utility_pole',i*2))return;
  const l=Math.hypot(b[0]-a[0],b[1]-a[1]);
  if(l<15)return;
  const n=Math.max(1,Math.round(l/40));
  const yaw=Math.atan2(b[1]-a[1],b[0]-a[0])+Math.PI/2;
  let prev=null;
  for(let k=0;k<=n;k++){
    const x=lerp(a[0],b[0],k/n),z=lerp(a[1],b[1],k/n);
    const [h,code]=W.groundCode(x,z);
    if(h<.4||code===10||!W.free(x,z,.6)||!W.roadClear(x,z,4)){prev=null;continue;}
    const p=pole(W,out,i,x,z,yaw,r);
    if(prev)for(let k2=0;k2<2;k2++)out.wire(prev.att[k2*2],p.att[k2*2],.5);
    prev=p;
  }
}

// ----------------------------------------------------------- the rock cut
// Stations 9080 to 9700 on the inland side: a catch ditch at the toe and a
// stepped gabion retaining wall with its own UVs (as before), then the cut
// face itself as a skin of bedded limestone laid over the terrain (never
// under it): beds of irregular thickness that follow the same bedding plane
// as the ground shader, each with a recessed foot and a protruding lip, a
// few hard beds standing out as broken benches with scrub on their shelves,
// overhangs where a lip outgrows its bed, joints that break the lips along
// the cut, and fallen blocks at the toe. Rock-fall netting hangs over the
// tall middle stretch, draped from the crest over the lips with a few
// centimetres of stand-off; its geometry goes to the layout (netting) and
// Tools/course-relief.js draws it in galvanised grey.
const CUT=[4540,4850];
const BED_DIP=[.019,-.031];
// Round 3: the beds are gently folded along the cut (a 2.5 m swell over
// about 170 m and a 1 m one over 60 m), so their apparent dip and spacing
// change along the face instead of ruling it with parallel diagonals.
const bedLevel=(h,x,z,i)=>h+BED_DIP[0]*x+BED_DIP[1]*z+2.5*Math.sin((i-CUT[0])/85*Math.PI+.7)+1.1*Math.sin((i-CUT[0])/29*Math.PI+2.3);
// Buttresses and re-entrants: a few spurs 6 to 16 m wide standing out up
// to 2 m, which carry their protrusion up to the crest and break its line.
const SPURS=[[4566,5,1.6],[4611,3.5,1.1],[4648,6,2],[4702,4,1.4],[4741,7,1.9],[4790,3,1.2],[4826,5,1.5]];
const spurAt=s=>{let a=0;for(const [c,w,h] of SPURS){const t=Math.abs(s-c)/w;if(t<1)a=Math.max(a,h*(1-t*t)*(1-t*t));}return a;};
function bedTable(r){
  // Bed boundaries in bedding coordinate (m), thickness 0.5 to 2.6 m, a
  // hardness per bed, and a few benches.
  const z=[],hard=[],bench=[];
  let b=-20;
  for(let k=0;b<160;k++){
    const soft=r()<.28;
    const t=soft?r.range(.5,1.1):r.range(1.3,3.6);
    z.push(b);hard.push(soft?r.range(0,.15):r.range(.25,1));
    bench.push(!soft&&t>2.4&&r()<.35);
    b+=t;
  }
  z.push(b);
  return {z,hard,bench};
}
function* rockCut(W,out){
  const r=rng(6);
  const {edge,P}=W;
  const gab=C(0x9d9384);
  let prevNodes=null;
  const toe=new Map();
  for(let i=CUT[0];i<=CUT[1];i+=1){
    if(i%16===0)yield;
    const y=P[i][2],e=edge[i];
    const rise=terrainHeight(W.course,i,-(e+12))-y;
    const B=out.prop(i),F=out.flat(i);
    if(rise<3){prevNodes=null;continue;}
    // offsets (negative = left)
    // Fit the channel floor to the toe, keeping the gabion and its
    // contact marker at the original 2.2 m setback.
    const dLip=e+.6,dDitch=e+1.9,dWall=e+2.2;
    const at=d=>W.at(i,-d);
    const g=d=>terrainHeight(W.course,i,-d);
    const tiers=rise>14?3:rise>7?2:1;
    const nodes={lip:at(dLip),ditch:at(dDitch),wall:at(dWall),invert:g(dDitch),y:Math.min(g(dLip),g(dDitch))};
    // Keep the first basket partly exposed where the bank rises sharply behind the ditch.
    const wallBase=Math.max(nodes.y,groundAt(...nodes.wall)-.7);
    // gabion tiers: each 1 m high, stepping back 0.45 m
    nodes.tiers=[];
    for(let k=0;k<tiers;k++){
      const d0=dWall+k*.45,d1=d0+1.0;
      nodes.tiers.push([at(d0),at(d1),(k?wallBase+k:Math.min(wallBase,nodes.invert))-.1,wallBase+k+1]);
    }
    toe.set(i,{d:dWall+tiers*.45+.7,top:wallBase+tiers});
    if(prevNodes&&i-prevNodes.i===1){
      const s0=(i-1)*2,s1=i*2;
      // ditch: concrete lip and a dark gravel channel floor
      const lipA=[prevNodes.lip[0],prevNodes.y+.12,prevNodes.lip[1]],lipB=[nodes.lip[0],nodes.y+.12,nodes.lip[1]];
      const dA=[prevNodes.ditch[0],prevNodes.invert+.03,prevNodes.ditch[1]],dB=[nodes.ditch[0],nodes.invert+.03,nodes.ditch[1]];
      B.quad(lipA,lipB,dB,dA,C(0x6d6a64),7,[[s0,0],[s1,0],[s1,1.3],[s0,1.3]]);
      B.wall([prevNodes.lip[0],prevNodes.lip[1]],[nodes.lip[0],nodes.lip[1]],prevNodes.y-.1,nodes.y-.1,.28,.22,C(0xa8a49a),0,false);
      // gabion fronts and tops
      for(let k=0;k<tiers&&k<prevNodes.tiers.length;k++){
        const [a0,a1,ay0,ay1]=prevNodes.tiers[k],[b0,b1,by0,by1]=nodes.tiers[k];
        const tint=gab.clone().multiplyScalar(.94+.12*Math.sin(i*.7+k));
        B.quad([a0[0],ay0,a0[1]],[b0[0],by0,b0[1]],[b0[0],by1,b0[1]],[a0[0],ay1,a0[1]],tint,3,[[s0,ay0-y],[s1,by0-y],[s1,by1-y],[s0,ay1-y]]);
        B.quad([a0[0],ay1,a0[1]],[b0[0],by1,b0[1]],[b1[0],by1,b1[1]],[a1[0],ay1,a1[1]],tint,3,[[s0,0],[s1,0],[s1,1],[s0,1]]);
      }
    }else if(prevNodes===null){
      // run start: gabion end caps
      for(const [a0,a1,y0,y1] of nodes.tiers){
        B.quad([a0[0],y0,a0[1]],[a0[0],y1,a0[1]],[a1[0],y1,a1[1]],[a1[0],y0,a1[1]],gab,3);
      }
    }
    nodes.i=i;prevNodes=nodes;
    if(i%2===0)out.item('gabion',...nodes.wall,1,wallBase,i);
  }
  // The face skin and its draped netting come from the hills lane (Tools/course-relief.js draws the net).
  yield* cutFace(W,out,r,toe);
}

// The driving ground asks for this as long as the page lives: made out here it holds the index alone,
// not the whole build of the rock face.
function heightOver(byCell){
  return (x,z)=>{
    const list=byCell.get(Math.floor(x/4)*65536+Math.floor(z/4));
    let height=-Infinity;
    if(list)for(const src of list)height=Math.max(height,soupHeight(src,x,z)??-Infinity);
    return height;
  };
}
// The face skin: a grid about 0.5 m along the cut and 0.4 m up it, laid
// over the terrain toward the road (never into it). Rows follow the bedding
// level, with a doubled row at every bed boundary so the steps are sharp:
// each bed has a recessed foot, a body leaning out and a lip, hard beds
// stand out as benches, joints split every bed into blocks 4 to 13 m long
// that stand out by their own amount, blocky spalls are knocked out of the
// faces, and small roughness breaks the planes. Normals are smoothed within
// 38 degrees, so a bed's face is smooth and its steps and joints are hard.
// Drawn by Tools/course-relief.js in its limestone material (triplanar
// detail, no stretched colour); the vertex colour carries the recess
// occlusion. Scrub cushions sit on the wider shelves.
function* cutFace(W,out,r,toe){
  const beds=bedTable(r);
  const {z:bz,hard,bench}=beds;
  const nb=hard.length;
  const blockOf=hard.map(()=>{
    const cuts=[];let i=CUT[0]-r.range(0,8);
    while(i<CUT[1]+12){cuts.push(i);i+=r.range(2,6.5);}
    return cuts.map(c=>[c,r(),r()]);
  });
  const blockIx=(k,s)=>{const b=blockOf[k];let lo=0,hi=b.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(b[m][0]<=s)lo=m;else hi=m-1;}return lo;};
  const lipAt=(k,s)=>{
    const [,u,v]=blockOf[k][blockIx(k,s)];
    let a=hard[k]*(.15+1.1*u*u);
    if(v<.18)a=0;                       // a fallen-out block: flush
    if(bench[k]&&v>.3)a=Math.max(a,1.3+1.1*u);
    return a;
  };
  const bedOf=b=>{let lo=0,hi=nb-1;while(lo<hi){const m=(lo+hi+1)>>1;if(bz[m]<=b)lo=m;else hi=m-1;}return lo;};
  const hashN=(a,b)=>{const x=Math.sin(a*127.1+b*311.7)*43758.5453;return x-Math.floor(x);};
  // The noise asks for the same lattice points over and over: the last value of each slot is kept.
  const LK=new Float64Array(16384).fill(NaN),LV=new Float64Array(16384);
  const lattice=(ix,iy)=>{const key=ix*1048576+iy,q=(Math.imul(ix,2654435)+Math.imul(iy,97))&16383;
    if(LK[q]!==key){LK[q]=key;LV[q]=hashN(ix,iy);}return LV[q];};
  const vn=(x,y)=>{const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy);
    const a=lattice(ix,iy),b=lattice(ix+1,iy),c=lattice(ix,iy+1),d=lattice(ix+1,iy+1);return a+(b-a)*sx+(c-a)*sy+(a-b-c+d)*sx*sy;};
  // Protrusion toward the road at station s (fractional index) and bedding
  // level b, before the taper at the face's edges.
  const prot=(s,b)=>{
    const k=bedOf(b),th=bz[k+1]-bz[k],t=(b-bz[k])/th;
    const bi=blockIx(k,s),blk=blockOf[k],[c0,u]=blk[bi],c1=bi+1<blk.length?blk[bi+1][0]:c0+8;
    const lip=lipAt(k,s);
    // foot, body, lip, rounded at the very top of the bed
    let p=.08+lip*Math.pow(Math.min(1,t/.85),1.5)-lip*.3*Math.max(0,(t-.9)/.1)**2;
    // soft beds weather back between the hard ones
    if(hard[k]<.2)p=.06+.12*t;
    // joints: an open crack at each block boundary
    const dj=Math.min(s-c0,c1-s)*2;
    if(dj<.35)p-=.18*(1-dj/.35);
    // blocky spalls knocked out of the face
    const len=1.1+1.6*hashN(k,7),sp=hashN(Math.floor(s*2/len+hashN(k,3)*9+.6*Math.floor(t*2.2)),Math.floor(t*2.2)+k*13);
    if(sp>.78&&lip>.25)p-=Math.min(.45,lip*.5)*(sp-.78)/.22*2;
    // roughness
    p+=.2*(vn(s*2/1.7+u*5,b/1.2+3)-.5)+.11*(vn(s*2/.9+u*9,b/.7)-.5)+.05*(vn(s*2/.3,b/.25+k)-.5);
    return {p,k,t,lip,joint:dj<.35};
  };
  // per integer station: the profile up to the crest, as in round 1
  const cols=[];
  for(let i=CUT[0]+1;i<=CUT[1]-1;i+=1){
    if(i%16===0)yield;
    const tt=toe.get(i);if(!tt){cols.push(null);continue;}
    const e=W.edge[i],y0=W.P[i][2];
    const prof=[];
    for(let d=tt.d;d<e+70;d+=.5){
      const h=terrainHeight(W.course,i,-d);if(h<-.5)break;
      const [x,z]=W.at(i,-d);
      prof.push({d,h,b:bedLevel(h,x,z,i)});
    }
    let end=prof.length-1;
    for(let k=6;k<prof.length-6;k++){
      if(prof[k].h-prof[0].h<3)continue;
      if((prof[k+6].h-prof[k].h)/3<.45){end=k;break;}
    }
    if(end<4||prof[end].h-prof[0].h<2.5){cols.push(null);continue;}
    cols.push({i,prof:prof.slice(0,end+1),y0,toeTop:tt.top});
  }
  // bedding rows: every 0.3 m, and doubled at the bed boundaries
  let bmin=Infinity,bmax=-Infinity;
  for(const c of cols)if(c){bmin=Math.min(bmin,c.prof[0].b);bmax=Math.max(bmax,c.prof[c.prof.length-1].b);}
  const rowB=[];
  for(let b=Math.floor(bmin/.3)*.3;b<=bmax+.3;b+=.3)rowB.push(b);
  for(const z of bz)if(z>bmin-1&&z<bmax+1)rowB.push(z-.02,z+.02);
  rowB.sort((a,b)=>a-b);
  const R=rowB.length;
  // where each row crosses each station's profile: offset d and height h
  const rowsAt=c=>{
    const out=new Float64Array(R*2).fill(NaN),P=c.prof;let k=1;
    for(let q=0;q<R;q++){
      const bt=rowB[q];
      if(bt<P[0].b||bt>P[P.length-1].b)continue;
      while(k<P.length-1&&P[k].b<bt)k++;
      const a=P[k-1],e=P[k];if(a.b===e.b)continue;
      const u=(bt-a.b)/(e.b-a.b);
      if(u<-.01||u>1.01)continue;
      out[q*2]=a.d+(e.d-a.d)*u;out[q*2+1]=a.h+(e.h-a.h)*u;
    }
    return out;
  };
  for(const c of cols)if(c)c.rows=rowsAt(c);
  // columns every 0.5 m (4 per station), within runs of stations with a face
  const SUBC=4,pos=[],ao=[],rh=[],grid=[],colIndexStation=[];      // grid[col][row] = vertex index or -1
  const atF=(i,t,d)=>{const a=W.at(i,-d),b=W.at(i+1,-d);return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];};
  const skin=out.layout.cutFace=[];
  const net=[];                                   // per station: rows top-down {y,d,prot}
  for(let c=0;c<cols.length-1;c++){
    if(c%16===15)yield;
    const A=cols[c],B=cols[c+1];
    if(!A||!B){if(grid.length&&grid[grid.length-1]!==null){grid.push(null);colIndexStation.push(-1);}continue;}
    for(let sc=0;sc<SUBC+(cols[c+2]?0:1);sc++){
      const t=sc/SUBC,s=A.i+t,col=new Int32Array(R).fill(-1),spur=1.5*spurAt(s);
      // the face's bedding span here, for the taper
      const bLo=A.prof[0].b+(B.prof[0].b-A.prof[0].b)*t,bHi=A.prof[A.prof.length-1].b+(B.prof[B.prof.length-1].b-A.prof[A.prof.length-1].b)*t;
      for(let q=0;q<R;q++){
        const dA=A.rows[q*2],dB=B.rows[q*2];
        if(Number.isNaN(dA)||Number.isNaN(dB))continue;
        const d=dA+(dB-dA)*t,h=A.rows[q*2+1]+(B.rows[q*2+1]-A.rows[q*2+1])*t,b=rowB[q];
        const pr=prot(s,b);
        // taper to the terrain at the foot, the crest and the run ends
        const edge=Math.min(b-bLo,bHi-b,(cols[c-1]?9:t*2+(c>0&&cols[c-1]?0:0))*1,(cols[c+2]?9:(1-t)*2));
        let p=.12+(Math.max(pr.p,.12)-.12)*Math.max(0,Math.min(1,edge/1.6));
        // a spur rises from a broad foot and keeps most of its mass to the crest
        const sp=spur+1.4*Math.max(0,Math.min(1,(vn(s/7+3.1,.5+b/40)-.32)/.36))**1.5;
        if(sp>0)p+=sp*Math.max(0,Math.min(1,(b-bLo)/3.5))*Math.max(.45,Math.min(1,(bHi-b)/1.2))*Math.min(1,cols[c-1]&&cols[c+2]?1:.3);
        // A graded ditch steepens the first bed. Keep its overhang
        // behind the front of the gabion, including between stations.
        if(terrain.ditch)p=Math.min(p,d-Math.max(W.edge[A.i],W.edge[B.i])-2.25);
        const [x,z]=atF(A.i,t,d-p);
        // never under the terrain between the stations' profiles
        const y=Math.max(h,groundAt(x,z)+.03);
        col[q]=pos.length/3;
        pos.push(x,y,z);
        // occlusion: under an overhang, in a joint, at a bed's foot
        const above=prot(s,b+.45).p;
        let o=1-.55*Math.max(0,Math.min(1,(above-pr.p)/.6));
        if(pr.joint)o*=.72;
        if(pr.t<.12&&hard[pr.k]>=.2)o*=.82;
        ao.push(Math.max(.4,o));
        rh.push(Math.min(h-A.toeTop+.05,(bHi-b)*1.5+.05,6));
        if(sc===0&&q%3===0)skin.push(+x.toFixed(2),+y.toFixed(2),+z.toFixed(2));
        if(sc===0){(net[A.i]??=[]).push({q,y:h,d,p});}
      }
      grid.push(col);colIndexStation.push(A.i-CUT[0]);
    }
  }
  // Two levels of detail in 50 m chunks: every column and row, and every
  // fourth column (2 m) with every third regular row plus all the bed
  // boundaries (the steps stay sharp at range).
  const coarseRow=rowB.map((b,q)=>bz.some(z=>Math.abs(b-z)<.03)||Math.round(b/.3)%3===0);
  const CH=25;
  const chunks=new Map();
  const tri=(lod,ch,list)=>{if(!chunks.has(ch))chunks.set(ch,{fine:[],coarse:[]});chunks.get(ch)[lod].push(...list);};
  const triangulate=(lod,step)=>{
    // Restart the stride at each run so every integer station (including
    // the shrub roots) is represented after a break in the face.
    let start=0;
    for(let c=1;c<grid.length;c++){
      if(!grid[c]){start=c+1;continue;}
      if(c===start||(c-start)%step)continue;
      const a=grid[c-step],b=grid[c];if(!a||!b)continue;
      const ch=Math.floor((colIndexStation[c-step])/CH);
      let q0=-1;
      for(let q=0;q<R;q++){
        if(lod==='coarse'&&!coarseRow[q])continue;
        if(a[q]<0||b[q]<0){q0=-1;continue;}
        if(q0>=0)tri(lod,ch,[a[q0],b[q0],b[q],a[q0],b[q],a[q]]);
        q0=q;
      }
    }
  };
  triangulate('fine',1);triangulate('coarse',4);
  // auto-smooth: per corner, the mean of the incident faces within 38 degrees
  const smoothSoup=idx=>{
    const nt=idx.length/3,fn=new Float32Array(nt*3);
    for(let t=0;t<nt;t++){
      const a=idx[t*3]*3,b=idx[t*3+1]*3,c=idx[t*3+2]*3;
      const ux=pos[b]-pos[a],uy=pos[b+1]-pos[a+1],uz=pos[b+2]-pos[a+2],vx=pos[c]-pos[a],vy=pos[c+1]-pos[a+1],vz=pos[c+2]-pos[a+2];
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,l=Math.hypot(nx,ny,nz)||1;
      fn[t*3]=nx/l;fn[t*3+1]=ny/l;fn[t*3+2]=nz/l;
    }
    // the faces round each vertex, in order: from[v]..from[v+1] in `inc`
    const from=new Uint32Array(pos.length/3+1),inc=new Uint32Array(nt*3);
    for(let j=0;j<nt*3;j++)from[idx[j]+1]++;
    for(let v=1;v<from.length;v++)from[v]+=from[v-1];
    {const at=from.slice();for(let t=0;t<nt;t++)for(let k=0;k<3;k++)inc[at[idx[t*3+k]]++]=t;}
    const P3=new Float32Array(nt*9),N3=new Float32Array(nt*9);
    // Drawn: corners at the same point with the same normal are one vertex. `last` and `prev` chain a point's vertices.
    const index=new Uint32Array(nt*3),last=new Int32Array(pos.length/3).fill(-1),prev=[],P=[],N=[],C3=[],H3=[];
    for(let t=0;t<nt;t++)for(let k=0;k<3;k++){
      const v=idx[t*3+k],o=(t*3+k)*3;
      let sx=0,sy=0,sz=0;
      for(let j=from[v];j<from[v+1];j++){
        const u=inc[j];
        if(fn[u*3]*fn[t*3]+fn[u*3+1]*fn[t*3+1]+fn[u*3+2]*fn[t*3+2]<.79)continue;
        sx+=fn[u*3];sy+=fn[u*3+1];sz+=fn[u*3+2];
      }
      const l=Math.hypot(sx,sy,sz)||1;
      P3[o]=pos[v*3];P3[o+1]=pos[v*3+1];P3[o+2]=pos[v*3+2];
      N3[o]=sx/l;N3[o+1]=sy/l;N3[o+2]=sz/l;
      let id=last[v];
      while(id>=0&&!(N[id*3]===N3[o]&&N[id*3+1]===N3[o+1]&&N[id*3+2]===N3[o+2]))id=prev[id];
      if(id<0){
        id=prev.length;prev.push(last[v]);last[v]=id;
        P.push(P3[o],P3[o+1],P3[o+2]);N.push(N3[o],N3[o+1],N3[o+2]);C3.push(ao[v]);H3.push(rh[v]);
      }
      index[t*3+k]=id;
    }
    return {position:P3,triangles:nt,mesh:{position:new Float32Array(P),normal:new Float32Array(N),ao:new Float32Array(C3),rockH:new Float32Array(H3),index}};
  };
  const capeChunks=new Set(chunks.keys());
  // Shorter coastal cuts. Share the cape's limestone, split normals and
  // LOD batch. Sample the noisy terrain profile once per station:
  // a filtered crest above a battered toe, with three resistant beds.
  // Distances are from the asphalt edge. Nothing changes the contact TIN.
  const scrub=rng(613);
  // These roots belong to the added rock, so install them with the
  // relief flora when the faces are present, never above the bare TIN.
  const bankPlants=out.layout.shelfPlants=[];
  out.layout.ledgeShrubs=0;
  const cutRuns=[CUT.map(i=>i*2)];
  function* bank(start,end,width,openFoot=false){
    cutRuns.push([start*2,end*2]);
    const crests=[];
    for(let i=start;i<=end;i++){
      const e=W.edge[i],y=W.P[i][2];
      let h=0;
      for(let d=5;d<=width+3;d++)h=Math.max(h,terrainHeight(W.course,i,-e-d)-y);
      crests.push(Math.min(h,17));
    }
    // A one-sample needle must not dictate the skyline. Carry the shoulders
    // of each rise along the cut and limit the longitudinal grade.
    const line=crests.map((_,k)=>{
      const local=crests.slice(Math.max(0,k-2),k+3).sort((a,b)=>a-b);
      return local[Math.floor(local.length/2)];
    });
    for(let k=1;k<line.length;k++)line[k]=Math.max(line[k],line[k-1]-1);
    for(let k=line.length-2;k>=0;k--)line[k]=Math.max(line[k],line[k+1]-1);
    const rows=36,history=[];
    for(let j=0;j<=4*(end-start);j++){
      if(j%64===63)yield;
      const k=Math.min(line.length-2,j>>2),i=start+k,t=j*.25-k,s=i+t;
      const e=lerp(W.edge[i],W.edge[i+1],t),base=lerp(W.P[i][2],W.P[i+1][2],t);
      const H=lerp(line[k],line[k+1],t);
      const fade=clamp(Math.min(j,4*(end-start)-j)/28,0,1)*clamp((H-3)/3,0,1);
      const ridge=vn(s/4,13)+.6*vn(s/1.35,27);
      const crest=H+.45+1.55*ridge;
      const col=[];
      for(let q=0;q<=rows+1;q++){
        const bed=Math.min(2,Math.floor(q/12)),a=(q-12*bed)/11;
        // A shelf occupies the interval from row 11 to 12 (and 23 to
        // 24). Its lip retreats in the same drainage channel on each tier.
        const level=(bed+Math.min(1,a))/3;
        const fold=Math.sin(level*Math.PI);
        const groove=1-clamp(Math.abs(vn(s/4+.22*level,6+level*.38)-.48)*6,0,1);
        const block=vn(s/2.5+bed*3,bed+7),grain=vn(s*1.15,q*.37)-.5;
        const lip=(.45+1.45*block)*Math.min(1,a)*(1-.7*groove);
        const recess=groove*(.6+fold*.75);
        // Project the middle beds forward, with shorter subsidiary
        // breaks where the more friable stone has weathered out.
        const split=vn(s/1.6+bed*7,Math.floor(q/3));
        const dist=2.92+(width-2.92)*level+recess-lip+.24*grain-.85*fold+.19*(split-.5);
        const d=q===rows+1?width+3:q===rows?width+.4:Math.max(2.9,dist);
        const [x,z]=atF(i,t,e+d);
        const h=groundAt(x,z);
        const y=base+1.75+(crest-1.75)*level+fold*(vn(s/10,bed+2)-.5)*1.3+.21*grain;
        // The shoulder at 1600 has no retaining wall. Ease the toe
        // down into the existing soil instead of leaving a straight
        // hanging edge. Vary how far scree runs up the first bed.
        const toe=openFoot?clamp(q/(5+6*block),0,1):1;
        const top=q===rows+1?h:lerp(h,Math.max(h,y),toe);
        col.push(ao.length);
        pos.push(x,h+.035+fade*(top-h),z);
        const wet=.82-.46*groove+.12*grain;
        const seam=q%12===0?.58:q%3===0?.72+.28*block:1;
        ao.push(wet*seam*(.76+.32*split));
        rh.push(Math.min(4,level*crest+.05));
        // Roots lie on the exact shelf edge common to both resolutions.
        if(j%8===0&&(q===12||q===24||q===36)&&fade>.9&&scrub()<.12+.32*groove+.16*block){
          const v=col[q-1]*3;
          if(Math.abs(pos[v+1]-top)<.6&&!W.building(x,z,1)){
            bankPlants.push({kind:scrub.pick(['garrigue','lentisk','cushion']),v:Math.floor(scrub()*4),
              x:lerp(x,pos[v],.42),y:lerp(pos[col[q]*3+1],pos[v+1],.42)-.04,z:lerp(z,pos[v+2],.42),
              s:scrub.range(.68,1.22),yaw:scrub()*6.283,i,tint:[1,.99,.9]});
          }
        }
      }
      for(const step of [1,8]){
        if(!j||j%step)continue;
        const prev=history[(j-step)%8],ids=[];
        let p=0;
        for(let q=1;q<col.length;q++){
          if(step>1&&q%12!==0&&q%12!==11&&q!==rows+1)continue;
          ids.push(prev[p],col[p],col[q],prev[p],col[q],prev[q]);
          p=q;
        }
        tri(step===1?'fine':'coarse',start+Math.floor((j-1)/96),ids);
      }
      history[j%8]=col;
    }
  }
  // Keep the new beds off the Ribas frontage and junction, and end
  // at the mapped change to a natural slope (docs/map/5500-8250.md).
  yield;
  yield* bank(3380,3614,10);
  yield* bank(3800,4124,10);
  yield* bank(783,857,17,true);
  const faceChunks=[];let fineTris=0,coarseTris=0;
  for(const [ch,{fine,coarse}] of [...chunks].sort((a,b)=>a[0]-b[0])){
    yield;
    if(!fine.length)continue;
    const F=smoothSoup(fine),Cc=smoothSoup(coarse.length?coarse:fine);
    let cx=0,cy=0,cz=0;for(let k=0;k<F.position.length;k+=3){cx+=F.position[k];cy+=F.position[k+1];cz+=F.position[k+2];}
    const n=F.position.length/3;
    faceChunks.push({fine:F,coarse:Cc,bank:!capeChunks.has(ch),centre:[cx/n,cy/n,cz/n]});
    fineTris+=F.triangles;coarseTris+=Cc.triangles;
  }
  out.layout.cutFaceMesh={chunks:faceChunks,triangles:fineTris,coarseTriangles:coarseTris};
  // Shrubs rooted on the wider shelves and in the joints (round 3: the
  // vegetation lane's garrigue, lentisk and cushions, in the dressing's
  // flora batch, instead of hand-made domes).
  // Keep the plan coordinates used by contact. Sample the highest fine
  // triangle at each root so a projecting lip cannot bury the shrub.
  const shelves=faceChunks.filter(c=>!c.bank).map(({fine})=>soupSource(fine.position,null,4));
  // Reuse the shelf index and the coarse beds for the other road cuts.
  // Index by plan cell so driving elsewhere never scans distant chunks.
  const byCell=new Map();
  for(const src of [...shelves,...faceChunks.filter(c=>c.bank).map(c=>soupSource(c.coarse.position,null,4))]){
    for(const key of src.grid.keys()){
      if(!byCell.has(key))byCell.set(key,[]);
      byCell.get(key).push(src);
    }
  }
  out.layout.cutRuns=cutRuns;
  out.layout.cutHeight=heightOver(byCell);
  for(const i in net){
    const list=net[i];if(+i%2||r()>.55)continue;
    for(let n=1;n<list.length;n++){
      const lo=list[n-1],hi=list[n];
      if(hi.q-lo.q!==1||lo.p-hi.p<.7||r()>.4)continue;
      // a shelf: the top of a protruding bed under a recessed foot
      const u=r.range(0,1);
      const [x,z]=W.at(Math.min(+i+(u>.5?1:0),CUT[1]),-(lo.d-lo.p*.6));
      let top=groundAt(x,z);
      for(const shelf of shelves)top=Math.max(top,soupHeight(shelf,x,z)??top);
      const t=r(),kind=t<.45?'garrigue':t<.75?'cushion':'lentisk';
      out.flora.push({kind,v:Math.floor(r()*4),ledge:true,x,y:top-.035,z,s:kind==='lentisk'?r.range(.45,.8):r.range(.6,1),
        yaw:r()*6.283,i:+i,tint:[.95+r()*.12,.93+r()*.12,.85+r()*.1]});
      out.layout.ledgeShrubs++;
    }
  }
  // Fallen blocks at the toe, on the ground behind the gabions.
  for(let i=CUT[0]+3;i<=CUT[1]-3;i+=r.range(3,9)|0){
    const t=toe.get(i);if(!t)continue;
    const n=1+Math.floor(r()*3);
    for(let k=0;k<n;k++){
      const d=t.d+r.range(.3,1.8),[x,z]=W.at(i+r.range(-1,1)|0,-d);
      const h=groundAt(x,z),size=r.range(.35,1.1);
      if(h<.5||!W.roadClear(x,z,1.2+size))continue;
      // Only at the foot. Where the ground already climbs into the cut a block
      // stands inside the rock and one side shows through as a dark square.
      const foot=h<t.top+.7&&out.layout.cutHeight(x,z)<h+size;
      const footprint=fallenBlock(foot?out.prop(i):{quad(){}},x,h,z,size,r);
      if(!foot)continue;
      out.item('rockfall',x,z,size*.75,h-size*.25,i);
      out.layout.items.at(-1).push(footprint);
    }
  }
  // Netting columns: every station, rows from the crest down, the face's
  // outermost protrusion within a metre either side.
  const netCols=[];
  for(const c of cols){
    if(!c){netCols.push(null);continue;}
    // every other row; each keeps the outermost rock of its neighbours
    const all=(net[c.i]||[]).slice().sort((a,b)=>b.q-a.q);
    const list=all.filter((e,n)=>n%2===0).map(e=>{
      const n=all.indexOf(e);
      let p=e.p;
      for(let m=Math.max(0,n-1);m<=Math.min(all.length-1,n+1);m++){
        p=Math.max(p,all[m].p);
        for(const ds of [-.5,-.25,.25,.5])p=Math.max(p,prot(c.i+ds,rowB[all[m].q]).p+.05);
      }
      return {y:e.y,d:e.d,prot:Math.min(p,e.p+1.6),q:e.q};
    });
    netCols.push({i:c.i,list,crest:c.prof[c.prof.length-1],y0:c.y0});
  }
  netting(W,out,netCols);
}
// An angular block: a jittered box, sunk a quarter of its height.
function fallenBlock(B,x,y,z,s,r){
  const yaw=r()*6.28,c=Math.cos(yaw),sn=Math.sin(yaw);
  const w=s*r.range(.9,1.5),h=s*r.range(.6,1),dp=s*r.range(.7,1.1);
  const pt=(u,v,k)=>{u+=(r()-.5)*.2*s;k+=(r()-.5)*.2*s;v+=(r()-.5)*.15*s;return [x+c*u-sn*k,y-h*.25+v,z+sn*u+c*k];};
  const lo=[pt(-w/2,0,-dp/2),pt(w/2,0,-dp/2),pt(w/2,0,dp/2),pt(-w/2,0,dp/2)];
  const hi=[pt(-w/2*.85,h,-dp/2*.8),pt(w/2*.8,h,-dp/2*.85),pt(w/2*.85,h,dp/2*.8),pt(-w/2*.8,h,dp/2*.85)];
  const col=jitter(r()<.5?0x77736b:0x66625b,r,.08),dark=col.clone().multiplyScalar(.7);
  for(let j=0;j<4;j++){const k=(j+1)%4;B.quad(lo[j],hi[j],hi[k],lo[k],j%2?dark:col.clone().multiplyScalar(.85),7);}
  B.quad(hi[0],hi[3],hi[2],hi[1],col,7);
  return {yaw,hl:w*.46,hw:dp*.46};
}

// Rock-fall netting over the tall middle stretch: hangs from anchors 1.5 m
// behind the crest, follows the face outside its outermost protrusion
// (vertical below an overhang), stand-off 5 cm, and stops 1 m above the
// gabions. One sheet of quads with metre UVs; drawn by course-relief.js.
function netting(W,out,cols){
  const NET=[4780,4830]; // 9560–9660, Content/street/8250-10988.json
  const pos=[],uv=[],idx=[];
  // Adjacent columns can have disjoint bedding rows. Emit a sample only
  // when a quad uses it, keeping the full drape length for the UVs.
  function vertex(sample){
    if(sample.id===undefined){
      sample.id=pos.length/3;
      pos.push(...sample.p);
      uv.push(sample.run,sample.u);
    }
    return sample.id;
  }
  let prev=null,run=0;
  for(const col of cols){
    if(!col||col.i<NET[0]||col.i>NET[1]||col.crest.h-col.y0<9){prev=null;continue;}
    const back=col.crest.d+1.5,ha=terrainHeight(W.course,col.i,-back);
    const [ax,az]=W.at(col.i,-back);
    const rows=new Map();
    let u=0,hang=Infinity,last=[ax,ha+.06,az];
    rows.set(1e6,{p:last,run,u});
    for(const rw of col.list){
      if(rw.y<col.y0+3.4)break;           // stop above the gabions and ditch
      const face=rw.d-rw.prot-.05;         // distance from the route centreline
      hang=Math.max(W.edge[col.i]+1.6,Math.min(hang,face));
      const [x,z]=W.at(col.i,-hang);
      const p=[x,rw.y,z];
      u+=Math.hypot(p[0]-last[0],p[1]-last[1],p[2]-last[2]);
      rows.set(rw.q,{p,run,u});last=p;
    }
    if(prev){
      const ks=[...rows.keys()].filter(k=>prev.has(k)).sort((a,b)=>b-a);
      for(let j=1;j<ks.length;j++){
        if(ks[j-1]!==1e6&&ks[j-1]-ks[j]>5)continue;
        const a=vertex(prev.get(ks[j-1])),b=vertex(prev.get(ks[j]));
        const c=vertex(rows.get(ks[j])),d=vertex(rows.get(ks[j-1]));
        idx.push(a,d,c,a,c,b);
      }
    }
    prev=rows;
    run+=2;
    // anchor post every other column
    if(col.i%4===1)out.prop(col.i).box(ax,ha-.3,az,.09,1.3,.09,0,C(0x8d9193));
  }
  out.layout.netting={position:pos,uv,index:idx};
}

// --------------------------------------------------------------- boulders
// Small groups, partly buried, at the foot of slopes, well off the verge.
function rockGeometry(r){
  const g=new T.IcosahedronGeometry(1,1).toNonIndexed(),p=g.attributes.position;
  const seen=new Map();
  for(let k=0;k<p.count;k++){
    const key=`${p.getX(k).toFixed(3)},${p.getY(k).toFixed(3)},${p.getZ(k).toFixed(3)}`;
    if(!seen.has(key))seen.set(key,.78+r()*.4);
    const f=seen.get(key);p.setXYZ(k,p.getX(k)*f,p.getY(k)*f,p.getZ(k)*f);
  }
  return p.array;
}
// Fit a round contact to the exposed rock, cutting the actual triangles
// above the ground instead of including the wide buried base.
export function boulderContact(shape,m,y){
  let left=Infinity,right=-Infinity,front=Infinity,back=-Infinity;
  const a=new T.Vector3(),b=new T.Vector3();
  for(let t=0;t<shape.length;t+=9)for(let j=0;j<9;j+=3){
    a.fromArray(shape,t+j).applyMatrix4(m);
    b.fromArray(shape,t+(j+3)%9).applyMatrix4(m);
    if((a.y<y)===(b.y<y))continue;
    a.lerp(b,(y-a.y)/(b.y-a.y));
    left=Math.min(left,a.x);right=Math.max(right,a.x);
    front=Math.min(front,a.z);back=Math.max(back,a.z);
  }
  if(left===Infinity)return null;
  return {x:(left+right)/2,z:(front+back)/2,r:(right-left+back-front)/4};
}
function boulders(W,out){
  const r=rng(7);
  const shapes=[0,1,2,3].map(()=>rockGeometry(r));
  const sites=[2200,6550,7450,8800,3300,7900,9900,10650];
  const B0=new T.Vector3();
  for(const s of sites){
    let groups=0;
    for(let i=s/2-90;i<=s/2+90&&groups<3;i+=r.range(14,26)|0){
      if(W.inSlice(i))continue;
      // foot of the slope on the inland side: flat in front, steep behind
      const e=W.edge[i];
      let foot=null;
      for(let d=e+8;d<e+45;d+=1){
        const h0=terrainHeight(W.course,i,-(d-3)),h1=terrainHeight(W.course,i,-d),h2=terrainHeight(W.course,i,-(d+4));
        if((h1-h0)/3<.35&&(h2-h1)/4>.42){foot=d;break;}
      }
      if(foot===null)continue;
      groups++;
      const [cx,cz]=W.at(i,-(foot+.5));
      const n=2+Math.floor(r()*4);
      for(let k=0;k<n;k++){
        const a=r()*6.283,rad=k===0?0:r.range(1.2,3.5);
        const x=cx+Math.cos(a)*rad,z=cz+Math.sin(a)*rad;
        const size=k===0?r.range(.7,1.15):r.range(.3,.7);
        const y=groundAt(x,z);
        if(y<.5||!W.free(x,z,size*.8)||!W.roadClear(x,z,6.5+size))continue;
        const shape=shapes[Math.floor(r()*4)],B=out.prop(i);
        const m=new T.Matrix4().compose(new T.Vector3(x,y-size*.35,z),
          new T.Quaternion().setFromEuler(new T.Euler(r()*.5,r()*6.28,r()*.5)),new T.Vector3(size*r.range(1,1.4),size*r.range(.6,.85),size));
        const col=jitter(r.pick([0x5e574e,0x655d52,0x6b6255,0x58534c]),r,.05);
        for(let t=0;t<shape.length;t+=9){
          const v=[0,3,6].map(o=>B0.set(shape[t+o],shape[t+o+1],shape[t+o+2]).applyMatrix4(m).toArray());
          B.tri(v[0],v[1],v[2],col,7);
        }
        W.claim(x,z,size);
        out.layout.boulders.push([+x.toFixed(2),+y.toFixed(2),+z.toFixed(2),+size.toFixed(2)]);
        out.item('boulder',x,z,size,y-size*.35,i);
        out.layout.items.at(-1).push(boulderContact(shape,m,y+.15));
      }
    }
  }
}

// ---------------------------------------------------- retaining courses
// Dressed-stone walls with coping where the road is cut into the hill,
// continuous runs with their own UVs (replaces the first-draft boxes).
// Map check (docs/map/2750-5500.md): the real inland cut from 2750 to the
// town is bare limestone down to a low kerb, with no built wall.
// Also the natural cut behind the grass strip (docs/map/8250-9600.md).
const NO_WALLS=[[2750,3964],[8250,9080]];
function retaining(W,out){
  const {N,edge,P}=W;
  // Height at every even station; zero where no wall is needed.
  const node=i=>{
    const s=i*2,town=s>=3964&&s<5545,beach=s<1208;
    if(town||beach||NO_WALLS.some(([a,b])=>s>=a&&s<b)||i>=CUT[0]-2&&i<=CUT[1]+2||W.inSlice(i))return null;
    const d=edge[i]+2.3;
    const rise=terrainHeight(W.course,i,-(d+5))-P[i][2];
    const [x,z]=W.at(i,-d),g=groundAt(x,z);
    if(g<.3)return null;
    return {x,z,g,i,h:rise<2.1?0:Math.min(rise*.43,2.15)+.45};
  };
  // A 4 m terrain sample can jump several metres across a single TIN
  // facet. Set out a grade line in 24 m bays instead. Keep the footing
  // below both the verge and the lowest point of the face.
  const nodes=Array.from({length:Math.floor((N-1)/2)},(_,k)=>node(k*2));
  const solid=nodes.map(n=>!!n?.h); // preserve the surveyed collision gaps
  // Bridge isolated low samples on a high cut, never a road mouth.
  for(let k=1;k<nodes.length-1;k++){
    const n=nodes[k];
    if(!n||n.h||!nodes[k-1]?.h)continue;
    let j=k;
    while(j<k+4&&nodes[j]&&!nodes[j].h&&W.code(nodes[j].x,nodes[j].z)!==10)j++;
    if(nodes[j]?.h)for(let l=k;l<j;l++)nodes[l].h=lerp(nodes[k-1].h,nodes[j].h,(l-k+1)/(j-k+1));
  }
  for(let k=0;k<nodes.length;k++){
    if(!nodes[k]?.h)continue;
    const start=k;
    while(nodes[k+1]?.h)k++;
    const run=nodes.slice(start,k+1);
    const bays=Math.max(1,Math.round((run.length-1)/6));
    const grade=Array.from({length:bays+1},(_,b)=>{
      const j=Math.round(b*(run.length-1)/bays);
      const samples=run.slice(Math.max(0,j-3),j+4);
      return samples.reduce((sum,n)=>sum+n.h+clamp(n.g-P[n.i][2],0,.8),0)/samples.length;
    });
    for(const [j,n] of run.entries()){
      const t=bays*j/Math.max(1,run.length-1),b=Math.min(bays-1,Math.floor(t));
      n.top=P[n.i][2]+lerp(grade[b],grade[b+1],t-b);
      // The rear of the coping also needs to clear the slope.
      n.top=Math.max(n.top,n.g+.45,terrainHeight(W.course,n.i,-edge[n.i]-2.85)+.18);
    }
    // Carry a high spot into its neighbours rather than forming a tooth.
    for(const line of [run,run.slice().reverse()]){
      for(let j=1;j<line.length;j++)line[j].top=Math.max(line[j].top,line[j-1].top-.32);
    }
    for(const [j,n] of run.entries()){
      const local=run.slice(Math.max(0,j-2),j+3);
      n.y=local.reduce((sum,p)=>sum+p.top,0)/local.length+.16;
    }
  }
  for(const n of nodes)if(n){
    n.y??=n.g+.35;
    n.base=Math.min(n.g,P[n.i][2])-.65;
    const [c,t]=W.frame[n.i];
    n.front=[n.x,n.y,n.z];
    n.back=[n.x+t*.55,n.y,n.z-c*.55];
    // Batter the exposed face towards the ditch. Leave the kerb and
    // shoulder free, including where a triangle rises almost at the lip.
    const high=n.i>=3380&&n.i<=4180;
    // The .4 m contact radius is the outer limit of the footing.
    const inset=Math.min(.4,(n.y-n.base)*.39);
    n.foot=[n.x-t*inset,n.base,n.z+c*inset];
    // Vertical plinth at the high cuts keeps the exposed fill behind
    // the masonry even where the ground rises right from the ditch.
    n.plinth=high?[n.foot[0],Math.min(n.y-.28,P[n.i][2]+.92),n.foot[2]]:n.foot;
  }
  let u=0;
  for(let k=1;k<nodes.length;k++){
    const a=nodes[k-1],b=nodes[k];
    if(!a||!b||(!a.h&&!b.h)){u=0;continue;}
    const i=b.i,B=out.prop(i),wall=C(0x9d9587).multiplyScalar(.96+.06*Math.sin(i*.3));
    const v=u+Math.hypot(b.x-a.x,b.z-a.z);
    const lip=n=>[n.x,n.y-.16,n.z];
    const av=a.plinth[1]-a.y,bv=b.plinth[1]-b.y;
    if(a.plinth!==a.foot||b.plinth!==b.foot)
      B.quad(a.foot,b.foot,b.plinth,a.plinth,C(0x80796d),2,[[u,a.base-a.y],[v,b.base-b.y],[v,bv],[u,av]]);
    B.quad(a.plinth,b.plinth,lip(b),lip(a),wall,2,[[u,av],[v,bv],[v,-.16],[u,-.16]]);
    B.quad(lip(a),lip(b),b.front,a.front,C(0xc3b9a5));
    B.quad(a.front,b.front,b.back,a.back,C(0xcfc5b0));
    const rear=n=>[n.back[0],n.base,n.back[2]];
    B.quad(b.back,a.back,rear(a),rear(b),wall,2);
    if(!a.h){
      B.quad(rear(a),a.foot,a.front,a.back,wall,2);
      if(a.plinth!==a.foot)B.tri(a.foot,a.plinth,a.front,wall,2);
    }
    if(!b.h){
      B.quad(b.foot,rear(b),b.back,b.front,wall,2);
      if(b.plinth!==b.foot)B.tri(b.foot,b.front,b.plinth,wall,2);
    }
    u=v;
    if(i%6===0&&(solid[k-1]||solid[k]))out.item('wall',b.x,b.z,.4,b.g-.3,i);
    // The wall's line, for Tools/colliders.js to make it solid between those posts.
    if(solid[k-1]||solid[k]){const rows=out.layout.wallRows??=[],row=rows.at(-1);if(row&&row.at(-1)[2]===a.i*2)row.push([b.x,b.z,i*2]);else rows.push([[a.x,a.z,a.i*2],[b.x,b.z,i*2]]);}
  }
}

// --------------------------------------------------- seafront and beaches
function seafront(W,out){
  const r=rng(10);
  const {edge,P,course}=W;
  const pave=0xcfc6b4;
  // Roadside pavement along Varkiza, 4300 to 5000, on the sea side.
  let prev=null;
  for(let i=2150;i<=2515;i++){
    const e=edge[i],shore=course.shore[i];
    const wall=pavedTo(i,1),d0=e+(wall?.8:.55),d1=wall||(i>2500?0:Math.min(e+5.2,shore-3));
    // (Up to a garden wall and on the plaza the paving also covers the bare baked street that ran out there.)
    const ok=d1-d0>(wall?.2:2)&&[d0,(d0+d1)/2,d1].every(d=>{const [x,z]=W.at(i,d),[h,code]=W.groundCode(x,z);return h>.3&&(wall||code!==10&&code!==2)&&Math.abs(h-P[i][2])<.8;});
    if(!ok){prev=null;continue;}
    const A=W.at(i,d0),Bp=W.at(i,d1);
    const nodes=[A,Bp,d1];
    if(prev&&wall>12&&prev[2]===d1)out.prop(i).wall(prev[1],Bp,groundAt(...prev[1])-.2,groundAt(...Bp)-.2,.32,.3,C(0xb9b1a0),2);
    if(prev){
      const s0=(i-1)*2,tone=jitter(pave,r,.02),[c,t]=W.frame[i];
      // paving in station and offset metres
      drape(out.flat(i),terrainSource(),[prev[0],A,Bp,prev[1]],1,(x,z)=>({c:tone,uv:[s0+((x-prev[0][0])*c+(z-prev[0][1])*t),(x-prev[0][0])*-t+(z-prev[0][1])*c]}),.06);
    }
    prev=nodes;
  }
  // Waterfront walk with a low wall and railing, benches and bins.
  prev=null;let lastBench=-99,lastBin=-99;
  for(let i=2140;i<=2520;i++){
    const e=edge[i],shore=course.shore[i];
    if(shore<e+16||shore>90){prev=null;continue;}
    const dW=shore-3.2,d0=shore-8.2,d1=shore-3.6;
    const pts=[d0,d1,dW].map(d=>W.at(i,d));
    const hs=pts.map(p=>groundAt(...p));
    if(hs.some(h=>h<.25)||W.code(...pts[0])===10){prev=null;continue;}
    const nodes={a:[pts[0][0],hs[0]+.06,pts[0][1]],b:[pts[1][0],hs[1]+.06,pts[1][1]],w:pts[2],wy:hs[2],i};
    if(prev&&prev.i===i-1){
      const s0=(i-1)*2,s1=i*2,F=out.flat(i),B=out.prop(i),tone=jitter(0xd6cdb9,r,.02),[c,t]=W.frame[i];
      drape(F,terrainSource(),[[prev.a[0],prev.a[2]],[nodes.a[0],nodes.a[2]],[nodes.b[0],nodes.b[2]],[prev.b[0],prev.b[2]]],1,
        (x,z)=>({c:tone,uv:[s0+((x-prev.a[0])*c+(z-prev.a[2])*t),(x-prev.a[0])*-t+(z-prev.a[2])*c]}),.06);
      // sea wall: low limestone wall with a rail on top
      B.wall(prev.w,nodes.w,prev.wy-.4,nodes.wy-.4,1.05,.45,C(0xc2b8a3),2);
      const top0=[prev.w[0],prev.wy+.65,prev.w[1]],top1=[nodes.w[0],nodes.wy+.65,nodes.w[1]];
      if(i%2===0){
        B.box(nodes.w[0],nodes.wy+.6,nodes.w[1],.05,.9,.05,0,C(0x3e4a4f));
      }
      out.line([top0[0],top0[1]+.88,top0[2]],[top1[0],top1[1]+.88,top1[2]]);
      out.line([top0[0],top0[1]+.45,top0[2]],[top1[0],top1[1]+.45,top1[2]]);
      if(i%3===0)out.item('seawall',nodes.w[0],nodes.w[1],.3,nodes.wy-.4,i);
      // bench facing the sea
      if(i-lastBench>=7&&r.chance(.7)){
        const [bx,bz]=W.at(i,shore-4.6),by=groundAt(bx,bz);
        if(W.free(bx,bz,1)){
          const yaw=W.yaw(i);
          // back toward the road, facing the sea
          out.model(i,{model:'bench',x:bx,y:by,z:bz,yaw:yaw+Math.PI,color:0x7a6450});
          W.claim(bx,bz,1);lastBench=i;
          out.layout.benches.push([+bx.toFixed(2),+by.toFixed(2),+bz.toFixed(2),+yaw.toFixed(3)]);
          out.item('bench',bx,bz,.9,by,i);
        }
      }
      if(i-lastBin>=18){
        const [bx,bz]=W.at(i,shore-7.8),by=groundAt(bx,bz);
        if(W.free(bx,bz,.5)){
          out.model(i,{model:'bin',x:bx,y:by,z:bz,yaw:W.yaw(i)+Math.PI/2});
          lastBin=i;W.claim(bx,bz,.4);
          out.layout.bins.push([+bx.toFixed(2),+by.toFixed(2),+bz.toFixed(2)]);
          out.item('bin',bx,bz,.3,by,i);
        }
      }
    }
    prev=nodes;
  }
}
// Sand bands on the sea side: organised beaches get rows of umbrellas and
// sunbeds, a lifeguard tower and changing cabins; quieter ones get boats.
function beaches(W,out){
  const r=rng(12);
  const {N,edge,course}=W;
  let along=0,section=-1,style=null,lastTower=-999,lastCabin=-999,lastBoat=-999,lastPos=null;
  for(let i=4;i<N-4;i++){
    if(W.inSlice(i)||noBeach(i))continue;
    const shore=course.shore[i];
    if(shore>420||shore<edge[i]+10)continue;
    // sand band measured inward from the waterline
    let inner=null;
    for(let d=shore-2;d>edge[i]+6;d-=2){
      const [x,z]=W.at(i,d),[h,code]=W.groundCode(x,z);
      if(code!==3&&code!==4&&code!==5||h>3.5)break;
      inner=d;
    }
    if(inner===null)continue;
    const band=shore-inner;
    if(band<10)continue;
    const [sx,sz]=W.at(i,shore);
    if(lastPos&&Math.hypot(sx-lastPos[0],sz-lastPos[1])<5)continue;
    lastPos=[sx,sz];along++;
    const sec=Math.floor(i/80);
    if(sec!==section){section=sec;style={
      organised:band>=16&&r.chance(.8),
      straw:r.chance(.45),fabric:C(r.pick([0x2c6a8a,0xe4dfd2,0xcf8a3a,0x3d7a68,0x284f6e])),
      bed:C(r.pick([0xe6e4dc,0x3a6f9a,0x9a7550,0xdedad0]))};}
    const yaw=W.yaw(i),B=out.prop(i);
    if(style.organised){
      for(let row=0;;row++){
        const d=shore-8-row*5.2;
        if(d<inner+3||row>3)break;
        const [x,z]=W.at(i,d),y=groundAt(x,z);
        if(y<.35||y>3.2||!W.free(x,z,1.8)||!W.roadClear(x,z,6))continue;
        // umbrella
        const canopy=style.straw?jitter(0xb39461,r,.05):style.fabric;
        out.model(i,{model:style.straw?'strawUmbrella':'umbrella',x,y,z,yaw:hash2(x,z,4)*6.283,color:[canopy.r,canopy.g,canopy.b]});
        out.layout.umbrellas.push([+x.toFixed(2),+y.toFixed(2),+z.toFixed(2),style.straw?1:0]);
        for(const k of [-.55,.55]){
          const c=Math.cos(yaw),s=Math.sin(yaw);
          const bx=x+c*k*1.25,bz=z+s*k*1.25,by=groundAt(bx,bz);
          // sunbed: frame, slats and raised back toward land
          out.model(i,{model:'sunbed',x:bx,y:by,z:bz,yaw:yaw-Math.PI/2,color:[style.bed.r,style.bed.g,style.bed.b]});
          out.layout.sunbeds.push([+bx.toFixed(2),+by.toFixed(2),+bz.toFixed(2),+yaw.toFixed(3)]);
        }
        W.claim(x,z,1.9);
        out.item('umbrella',x,z,1.9,y-.3,i);
      }
      if(along-lastTower>=55){
        const [x,z]=W.at(i,shore-5),y=groundAt(x,z);
        if(y>.3&&W.free(x,z,1.6)){
          const red=C(0xb8452f),white=C(0xe9e6de);
          for(const [a,b] of [[-.6,-.6],[.6,-.6],[.6,.6],[-.6,.6]])B.box(x+a,y-.3,z+b,.1,2.5,.1,0,white);
          B.box(x,y+2.1,z,1.6,.12,1.6,yaw,white);
          B.box(x,y+2.22,z,1.6,.5,1.6,yaw,red);
          B.box(x,y+3.3,z,1.8,.08,1.8,yaw,red);
          for(const [a,b] of [[-.8,-.8],[.8,.8]])B.box(x+a,y+2.7,z+b,.05,.6,.05,0,white);
          W.claim(x,z,1.5);lastTower=along;
          out.layout.towers.push([+x.toFixed(2),+y.toFixed(2),+z.toFixed(2)]);
          out.item('tower',x,z,1.2,y-.3,i);
        }
      }
      if(along-lastCabin>=28){
        const [x,z]=W.at(i,inner+3),y=groundAt(x,z);
        if(y>.3&&W.free(x,z,1.2)&&W.roadClear(x,z,5)){
          B.box(x,y-.1,z,1.3,2.3,1.3,yaw,C(r.pick([0x2f6a92,0xe4e1d8,0x3d7a68])),9,C(0xe9e6de));
          W.claim(x,z,1);lastCabin=along;
          out.layout.cabins.push([+x.toFixed(2),+y.toFixed(2),+z.toFixed(2)]);
          out.item('cabin',x,z,.95,y-.1,i);
        }
      }
    }else if(along-lastBoat>=9&&r.chance(.6)){
      // small boat pulled up on the sand, bow to the land
      const [x,z]=W.at(i,shore-r.range(3.5,6)),y=groundAt(x,z);
      if(y>.25&&y<2&&W.free(x,z,2.5)){
        boat(out,i,x,y-.05,z,yaw-Math.PI/2+r.range(-.4,.4),r.range(3.6,5),r,false);
        W.claim(x,z,2.4);lastBoat=along;
        out.layout.boats.push([+x.toFixed(2),+y.toFixed(2),+z.toFixed(2),+yaw.toFixed(3),4,'beach']);
        out.item('boat-beach',x,z,2.4,y-.05,i);
      }
    }
  }
}
// Jetties at two beaches and boats moored in the bays and the marina.
function harbour(W,out){
  const r=rng(13);
  const {course}=W;
  const sea=(x,z)=>groundAt(x,z)<-.5;
  const open=(x,z,rad)=>{for(let a=0;a<6.28;a+=.79)if(!sea(x+Math.cos(a)*rad,z+Math.sin(a)*rad))return false;return sea(x,z);};
  // jetties
  for(const s of [5850,10170]){
    let i=s/2;
    // nudge to a station where the shore is reached through sand
    const shore=course.shore[i];
    const len=r.range(22,30),yaw=W.yaw(i)+Math.PI/2;
    const B=out.prop(i);
    const plank=C(0x8d7458),pile=C(0x4d4239);
    const start=shore-4;
    let prevDeck=null;
    for(let d=start;d<=shore+len;d+=2){
      const [x,z]=W.at(i,d),g=Math.max(groundAt(x,z),-3);
      const deck=.85;
      if(prevDeck){
        const [px,pz]=prevDeck;
        const c=Math.cos(W.yaw(i)),s2=Math.sin(W.yaw(i));
        B.quad([px-c*1.1,deck,pz-s2*1.1],[x-c*1.1,deck,z-s2*1.1],[x+c*1.1,deck,z+s2*1.1],[px+c*1.1,deck,pz+s2*1.1],plank,8,
          [[0,d-2],[0,d],[2.2,d],[2.2,d-2]].map(([a,b])=>[b,a]));
        B.quad([px-c*1.1,deck-.18,pz-s2*1.1],[x-c*1.1,deck-.18,z-s2*1.1],[x-c*1.1,deck,z-s2*1.1],[px-c*1.1,deck,pz-s2*1.1],pile);
        B.quad([x+c*1.1,deck-.18,z+s2*1.1],[px+c*1.1,deck-.18,pz+s2*1.1],[px+c*1.1,deck,pz+s2*1.1],[x+c*1.1,deck,z+s2*1.1],pile);
      }
      if(Math.round(d)%4===0)for(const k of [-1,1]){
        const c=Math.cos(W.yaw(i)),s2=Math.sin(W.yaw(i));
        B.box(x+c*k,Math.min(g,0)-1.5,z+s2*k,.2,deck+1.6-Math.min(g,0),.2,0,pile);
      }
      prevDeck=[x,z];
    }
    const [ex,ez]=W.at(i,shore+len*.6);
    out.layout.jetties.push([+ex.toFixed(1),+ez.toFixed(1),+yaw.toFixed(3),+len.toFixed(1)]);
    out.item('jetty',ex,ez,1.2,.85,i,true);
    // two boats alongside
    for(const k of [-1,1]){
      const [bx,bz]=W.atUV(i,k*2.9,shore+len*r.range(.45,.85));
      if(!open(bx,bz,2))continue;
      boat(out,i,bx,-.3,bz,yaw+r.range(-.08,.08),r.range(5,7),r,r.chance(.5),course.boatModels);
      out.layout.boats.push([+bx.toFixed(2),-.3,+bz.toFixed(2),+yaw.toFixed(3),6,'jetty']);
      out.item('boat-moored',bx,bz,3,-.3,i,true);
    }
  }
  // moorings: bays and the marina basin
  const bays=[[2180,2330],[2370,2460],[3420,3530],[4640,4800],[7060,7180],[9330,9470],[10080,10260],[10580,10650]];
  const wind=-2.2;
  for(const [s0,s1] of bays){
    let placed=0;
    for(let tries=0;tries<70&&placed<7;tries++){
      const i=Math.round(r.range(s0,s1)/2);
      const d=course.shore[i]+r.range(14,70);
      const [x,z]=W.at(i,d);
      if(!open(x,z,9)||!W.free(x,z,6))continue;
      const len=r.range(5,9.5);
      boat(out,i,x,-.3,z,wind+r.range(-.35,.35),len,r,len>6.5,course.boatModels);
      W.claim(x,z,6);placed++;
      out.layout.boats.push([+x.toFixed(2),-.3,+z.toFixed(2),+wind.toFixed(3),+len.toFixed(1),'moored']);
      out.item('boat-moored',x,z,len*.5,-.3,i,true);
    }
  }
}

// ---------------------------------------------------------- parked cars
// Streets and lots that end short of the kerb: [from, to, side, offset, paved to]
// (stations and metres from the centreline). 4900: a garden wall by the
// pavement, the hedge's soil between. 5010: the paved plaza round the kiosk,
// with a stone edging (audit, 4950 to 5025: "open paved plaza").
const WALLED_LOTS=[[4878,4922,1,11.1,9],[4992,5030,1,16.2,16]];
const walled=(j,side)=>WALLED_LOTS.find(([a,b,q])=>j*2>=a&&j*2<=b&&q===side)?.[3]??0;
const pavedTo=(j,side)=>WALLED_LOTS.find(([a,b,q])=>j*2>=a&&j*2<=b&&q===side)?.[4]??0;
function* lotSurface(W,B,comp,r){
  const atWall=([x,z])=>{
    const [j,d]=W.nearest(x,z);
    return WALLED_LOTS.some(([a,b,,u])=>j*2>=a-6&&j*2<=b+6&&d<u+4);
  };
  const src=terrainSource(),R=ROADS.lot;
  const segs=boundary(comp).map(([a,b])=>{const A=vx(a),Bv=vx(b);return [A[0],A[2],Bv[0],Bv[2]];});
  // segments in 4 m cells, so the distance (capped at 4 m) looks at few
  const sg=new Map();
  for(const q of segs)for(let a=Math.floor(Math.min(q[0],q[2])/4)-1;a<=Math.floor(Math.max(q[0],q[2])/4)+1;a++)
    for(let b=Math.floor(Math.min(q[1],q[3])/4)-1;b<=Math.floor(Math.max(q[1],q[3])/4)+1;b++){const k=a*65536+b;let l=sg.get(k);if(!l)sg.set(k,l=[]);l.push(q);}
  const edgeDist=(x,z)=>{let best=4;for(const [ax,az,bx,bz] of sg.get(Math.floor(x/4)*65536+Math.floor(z/4))??[]){const ex=bx-ax,ez=bz-az,l2=ex*ex+ez*ez||1,t=clamp(((x-ax)*ex+(z-az)*ez)/l2,0,1);best=Math.min(best,Math.hypot(x-ax-ex*t,z-az-ez*t));}return best;};
  const tone=jitter(R.core,r,.035),wear=C(R.wear),edgeC=C(R.edge);
  for(let k=0;k<comp.length;k+=3){
    if(k%24===21)yield;
    const V=[comp[k],comp[k+1],comp[k+2]].map(vx);
    const face=V.map(p=>[p[0],p[2]]);
    const cx=(face[0][0]+face[1][0]+face[2][0])/3,cz=(face[0][1]+face[1][1]+face[2][1])/3;
    // only faces reaching within a metre of the kerb are split, clipped and checked against mouths
    const nearRoad=face.some(([x,z])=>!W.roadClear(x,z,1))||face.some(atWall);
    for(let poly of nearRoad?splitTri(face,2):[face]){
    if(nearRoad){
      // up to 0.5 m from the kerb, never into a junction mouth
      const qx=(poly[0][0]+poly[1][0]+poly[2][0])/3,qz=(poly[0][1]+poly[1][1]+poly[2][1])/3;
      const [j]=W.nearest(qx,qz),[c,t]=W.frame[j],u=(qx-W.P[j][0])*-t+(qz-W.P[j][1])*c,side=Math.sign(u)||1;
      poly=clipHalf(poly,(px,pz)=>side*((px-W.P[j][0])*-t+(pz-W.P[j][1])*c)-Math.max(W.edge[j]+.48+.5,walled(j,side)));
      if(poly.length<3||inMouth(poly))continue;
    }
    drape(B,src,poly,R.pat,(x,z)=>{
      const d=edgeDist(x,z);
      const c=tone.clone().lerp(wear,.45*clamp((d-1.5)/2.5,0,1)).lerp(edgeC,.7*(1-clamp(d/1.6,0,1)));
      return {c:rgba(c,.35+.65*clamp(d/1.4,0,1)),uv:[x,z]};
    },.035,id=>Math.min(src.t[id*9+1],src.t[id*9+4],src.t[id*9+7])>.3);
    }
  }
}
// Car parks: stalls laid along each lot's long axis. Streets: cars along the
// kerb of wide streets in Varkiza and near buildings.
function* carParks(W,out){
  const r=rng(14);
  const faces=terrainFaces(2);
  const line=C(0xe6e2d6);
  for(const comp of components(faces)){
    // area-weighted centroid and principal axis
    let A=0,cx=0,cz=0;const cs=[];
    for(let j=0;j<comp.length;j+=3){
      const [a,b,c]=[comp[j],comp[j+1],comp[j+2]].map(vx);
      const ar=Math.abs((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]))/2;
      const mx=(a[0]+b[0]+c[0])/3,mz=(a[2]+b[2]+c[2])/3;
      A+=ar;cx+=mx*ar;cz+=mz*ar;cs.push([mx,mz,ar]);
    }
    if(A<150)continue;
    cx/=A;cz/=A;
    let sxx=0,szz=0,sxz=0;
    for(const [mx,mz,ar] of cs){sxx+=ar*(mx-cx)**2;szz+=ar*(mz-cz)**2;sxz+=ar*(mx-cx)*(mz-cz);}
    const ang=.5*Math.atan2(2*sxz,sxx-szz),ax=Math.cos(ang),az=Math.sin(ang);
    const [i]=W.nearest(cx,cz);
    if(W.inSlice(i))continue;
    let ext=0;for(const [mx,mz] of cs)ext=Math.max(ext,Math.hypot(mx-cx,mz-cz));
    const F=out.flat(i);
    // The lot's surface: bleached, dusty asphalt with soft edges that blend
    // into the ground (the bare baked lot read as a dark flat rectangle).
    yield* lotSurface(W,F,comp,r);
    // rows: stall depth 5, aisle 6, stall depth 5 -> 16 m module across the axis
    for(let k=-ext;k<=ext;k+=16)for(const row of [0,11]){
      yield;
      for(let u=-ext;u<=ext;u+=2.6){
        const v=k+row+2.5;
        const x=cx+ax*u-az*v,z=cz+az*u+ax*v;
        const corners=[[-1.25,-2.4],[1.25,-2.4],[1.25,2.4],[-1.25,2.4]].map(([a,b])=>[x+ax*a-az*b,z+az*a+ax*b]);
        if(!corners.every(([px,pz])=>W.code(px,pz)===2)||!W.roadClear(x,z,6))continue;
        // Lots baked as more than one terrain component (or whose stall
        // grids overlap) are laid once: a stall overlapping one already laid
        // is skipped, with its line and its car.
        const yawS=Math.atan2(az,ax);
        if(!W.rectFree('stall',x,z,yawS,2.3,4.6))continue;
        W.claimRect('stall',x,z,yawS,2.5,4.8);
        // stall line on the left side of each stall
        const l0=[x+ax*-1.3-az*-2.4,z+az*-1.3+ax*-2.4],l1=[x+ax*-1.3-az*2.4,z+az*-1.3+ax*2.4];
        const ox=ax*.05,oz=az*.05;
        drape(F,terrainSource(),[[l0[0]-ox,l0[1]-oz],[l0[0]+ox,l0[1]+oz],[l1[0]+ox,l1[1]+oz],[l1[0]-ox,l1[1]-oz]],0,()=>({c:line}),.06);
        if(r.chance(.37))placeCar(out,W,i,x,z,Math.atan2(ax,-az)+(row?Math.PI:0)+r.range(-.05,.05),r,'car-lot');
      }
    }
  }
  // street parking along the free edges of wide streets near buildings
  const streets=terrainFaces(10);
  let last=null;
  for(const [a,b,c] of boundary(streets)){
    const A=vx(a),Bv=vx(b),Cv=vx(c);
    const mx=(A[0]+Bv[0])/2,mz=(A[2]+Bv[2])/2;
    const ex=Bv[0]-A[0],ez=Bv[2]-A[2],l=Math.hypot(ex,ez);
    if(l<5)continue;
    const [gap,i]=W.gap(mx,mz);
    if(gap<14||W.inSlice(i)||!W.building(mx,mz,30))continue;
    let nx=-ez/l,nz=ex/l;
    if((Cv[0]-mx)*nx+(Cv[2]-mz)*nz<0){nx=-nx;nz=-nz;}
    // street width inward
    let width=0;for(let d=1;d<14;d+=1){if(W.code(mx+nx*d,mz+nz*d)!==10)break;width=d;}
    if(width<6)continue;
    for(let u=2.8;u<l-2.8;u+=5.6){
      if(!r.chance(.3))continue;
      const px=A[0]+ex/l*u+nx*1.15,pz=A[2]+ez/l*u+nz*1.15;
      if(W.gap(px,pz)[0]<14)continue;
      placeCar(out,W,i,px,pz,Math.atan2(ez,ex),r,'car-street');
    }
  }
}

// ------------------------------------------------------- hand-modelled stretch
// The bare sand terrace between the road and the sea at 1180-1330 m on the
// slice: scrub clumps, a few tamarisks, dark half-buried rocks, a trodden
// path down to the water and a bench at its head. Heights come from the
// slice's own ground mesh (Shore_Terrain_*), which Tools/slice-fit.js
// shades but does not move. Only where that mesh exists (in the page).
function sliceGroundSource(road,test=n=>n.startsWith('Shore_Terrain_')){
  const tris=[],v=new T.Vector3();
  road.updateMatrixWorld(true);
  road.traverse(o=>{
    if(!o.isMesh||!test(o.name))return;
    const g=o.geometry,p=g.attributes.position,idx=g.index?g.index.array:null,n=idx?idx.length:p.count;
    const w=new Float32Array(p.count*3);
    for(let j=0;j<p.count;j++){v.fromBufferAttribute(p,j).applyMatrix4(o.matrixWorld);w[j*3]=v.x;w[j*3+1]=v.y;w[j*3+2]=v.z;}
    for(let t=0;t<n;t++){const a=idx?idx[t]:t;tris.push(w[a*3],w[a*3+1],w[a*3+2]);}
  });
  return tris.length?soupSource(new Float32Array(tris),null,8):null;
}
function sliceTerrace(road,W,out){
  const src=sliceGroundSource(road);
  if(!src)return 0;
  const r=rng(41);
  const apron=sliceGroundSource(road,n=>n==='Parking_aprons'||n==='Compacted_aggregate');
  const onApron=(x,z)=>apron&&soupHeight(apron,x,z)!==null;
  const field=(x,z)=>.6*Math.sin(x*.07+.4)*Math.cos(z*.061+1.1)+.4*Math.sin(x*.16-z*.13);
  let n=0;
  const rocks=[0,1,2].map(()=>rockGeometry(r)),B0=new T.Vector3();
  for(let i=590;i<=668;i+=1){
    const e=W.edge[i],shore=W.course.shore[i];
    for(let d=e+4.5+r()*2;d<shore-5;d+=r.range(3.5,6)){
      const [x0,z0]=W.at(i,d),x=x0+r.range(-1.5,1.5),z=z0+r.range(-1.5,1.5);
      const y=soupHeight(src,x,z);
      if(y===null||y<1||y>W.P[i][2]+.6)continue;
      const sl=[[1.5,0],[-1.5,0],[0,1.5],[0,-1.5]].map(([a,b])=>soupHeight(src,x+a,z+b));
      if(sl.some(h=>h===null)||Math.hypot(sl[0]-sl[1],sl[2]-sl[3])/3>.5)continue;
      if(!W.free(x,z,1.2)||!W.roadClear(x,z,3.5)||onApron(x,z)||onApron(x+1.5,z)||onApron(x-1.5,z))continue;
      const f=field(x,z),t=r();
      if(t>.4+.45*f)continue;
      if(t<.035&&d>e+8){
        // a dark limestone rock, a third buried
        const size=r.range(.45,.9),shape=rocks[Math.floor(r()*3)],B=out.prop(i);
        const m=new T.Matrix4().compose(new T.Vector3(x,y-size*.35,z),new T.Quaternion().setFromEuler(new T.Euler(r()*.4,r()*6.28,r()*.4)),new T.Vector3(size*1.3,size*.7,size));
        const col=jitter(r.pick([0x6b6355,0x5f584d,0x736a5c]),r,.05);
        for(let k=0;k<shape.length;k+=9){const vv=[0,3,6].map(o=>B0.set(shape[k+o],shape[k+o+1],shape[k+o+2]).applyMatrix4(m).toArray());B.tri(vv[0],vv[1],vv[2],col,7);}
        W.claim(x,z,size);out.item('rock-slice',x,z,size,y-size*.35,i);n++;
        continue;
      }
      const kind=t<.09?'tamarisk':t<.5?'lentisk':t<.8?'garrigue':'grass';
      out.flora.push({kind,v:Math.floor(r()*4),x,y,z,s:kind==='tamarisk'?r.range(.6,.85):r.range(.75,1.2),yaw:r()*6.283,i,
        tint:[.92+r()*.12,.92+r()*.1,.88+r()*.1]});
      W.claim(x,z,kind==='grass'?.4:1);n++;
    }
  }
  // a trodden path from the verge to the water at 1262 m, and a bench at its head
  const i=631,e=W.edge[i],shore=W.course.shore[i];
  const a=W.at(i,e+3.2),b=W.at(i+3,shore-2.5);
  const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz),hx=-dz/l*.8,hz=dx/l*.8;
  drapeSoft(out.flat(i),src,[[a[0]+hx,a[1]+hz],[b[0]+hx,b[1]+hz],[b[0]-hx,b[1]-hz],[a[0]-hx,a[1]-hz]],7,
    ()=>C(0xcbb592),(x,z)=>[x,z],.55,.85,.04);
  for(let s=0;s<l;s+=1)W.claim(a[0]+dx*s/l,a[1]+dz*s/l,1);
  const [bx,bz]=W.at(i-3,e+4.2),by=soupHeight(src,bx,bz);
  if(by!==null&&W.free(bx,bz,1)){
    out.model(i,{model:'bench',x:bx,y:by,z:bz,yaw:W.yaw(i)+Math.PI,color:0x7a6450});
    W.claim(bx,bz,1);out.layout.benches.push([+bx.toFixed(2),+by.toFixed(2),+bz.toFixed(2),+W.yaw(i).toFixed(3)]);
  }
  out.layout.sliceTerrace=n;
  out.layout.sliceCars=apron?sliceParking(W,out,apron,r):0;
  return n;
}

// The slice's gravel aprons beside the road (Parking_aprons and
// Compacted_aggregate in Generated/road.glb) are lay-bys: park cars on them,
// nose to the sea or the hill, in loose groups with gaps.
function sliceParking(W,out,apron,r){
  let cars=0;
  const models=['hatch','saloon','suv','supermini','hatch','van'];
  for(const side of [-1,1])for(let i=445;i<=652;i++){
    const e=W.edge[i];
    // apron run starting near the kerb
    let u0=null,u1=null;
    for(let u=e+.8;u<e+32;u+=.5){
      const [x,z]=W.at(i,side*u),on=soupHeight(apron,x,z)!==null;
      if(on&&u0===null)u0=u;
      if(!on&&u0!==null){u1=u;break;}
    }
    if(u0===null||u1===null||u0>e+5||u1-u0<5.8)continue;
    if(r()>.42)continue;
    const u=u0+Math.min(u1-u0,7)/2+.2,[x,z]=W.at(i,side*u);
    if(!W.free(x,z,2.4))continue;
    // the car's four corners must be on the apron
    const yaw=W.yaw(i)+side*Math.PI/2+(r.chance(.3)?Math.PI:0)+r.range(-.06,.06),c=Math.cos(yaw),sn=Math.sin(yaw);
    const hs=[[2.2,.85],[2.2,-.85],[-2.2,.85],[-2.2,-.85]].map(([a,b])=>soupHeight(apron,x+c*a-sn*b,z+sn*a+c*b));
    if(hs.some(h=>h===null)||Math.max(...hs)-Math.min(...hs)>.25)continue;
    const y=Math.min(...hs),t=hash2(x,z,2),model=models[Math.floor(hash2(x,z,1)*models.length)];
    const item=parkOnGround({model,x,z,yaw,color:model==='van'&&t<.6?0xeeeeea:carPaint(t)},(a,b)=>soupHeight(apron,a,b));
    if(!item||!W.rectFree('car',x,z,yaw,5,2.24,.15))continue;
    W.claimRect('car',x,z,yaw,5,2.24);
    out.model(i,item);
    W.claim(x,z,2.4);cars++;
    out.layout.cars.push([+x.toFixed(2),+y.toFixed(2),+z.toFixed(2),+yaw.toFixed(3),1,0,model]);
    i+=r.chance(.6)?1:4;
  }
  return cars;
}

// ------------------------------------------------------------ start area
// The event itself is Tools/start-area.js (claimed in courseDressing). Here:
// the service vehicle slots, spare barrier frames and competitors' cars.
function startArea(W,out){
  const r=rng(31);
  const {edge}=W;
  const P=s=>out.prop(Math.round(s/2));
  // first spot at stations s0..s1 (step), offsets d0..d1 (metres beyond the
  // kerb, + right), where a radius rad is free, level and on land
  const spot=(s0,s1,d0,d1,rad,maxSlope=9)=>{
    for(let s=s0;s<=s1;s+=4)for(let d=d0;Math.sign(d1-d0)*(d1-d)>=0;d+=Math.sign(d1-d0)*1.5){
      const i=Math.round(s/2),side=Math.sign(d)||1,[x,z]=W.at(i,side*(edge[i]+.48+Math.abs(d)));
      const [h,code]=W.groundCode(x,z);
      if(h<.5||code===10||code===1||code===3||!W.free(x,z,rad)||W.slope(x,z,rad+1)>maxSlope||!W.roadClear(x,z,Math.abs(d)-.3))continue;
      return {i,x,z,y:h,yaw:W.yaw(i),side};
    }
    return null;
  };
  // Course car and van slots from Tools/start-area.js, kept free for the
  // traffic-cars lane's models (the props cars read as boxes in the title
  // shot): positions and yaws in out.model conventions.
  out.layout.start=[];
  for(const slot of W.event?.slots??[]){
    const i=Math.round(slot.s/2),[x,z]=W.at(i,slot.u),yaw=W.yaw(i)+slot.rel;
    const item=parkOnGround({model:slot.model,x,z,yaw,color:slot.color},W.ground);
    if(item)out.model(i,item);
    const radius=slot.kind==='course-car'?2.4:2.8;
    W.claim(x,z,radius);out.item('event',x,z,radius,W.ground(x,z),i);
    out.layout.start.push({role:slot.kind,model:slot.model,i,x:+x.toFixed(2),y:+W.ground(x,z).toFixed(2),z:+z.toFixed(2),yaw:+yaw.toFixed(3),color:slot.color});
  }
  // Spare crowd barriers.
  for(const [s0,s1] of [[190,230],[280,320]]){
    const b=spot(s0,s1,6,12,1.6)||spot(s0,s1,-6,-12,1.6);
    if(!b)continue;
    const B=P(b.i*2),yaw=b.yaw;
    for(let k=0;k<6;k++)barrierFrame(B,b.x,b.y+k*.07,b.z,yaw+r.range(-.04,.04));
    W.claim(b.x,b.z,1.4);out.item('barriers',b.x,b.z,1.3,b.y,b.i);
    // (The plain red and white blocks beside the stack are gone; shaped
    // water-filled barriers stand at the gantry, Tools/road-gates.js.)
  }
  // competitors' cars parked beyond, nose in
  let cars=0;
  for(let s=140;s<=330&&cars<5;s+=6){
    const c=spot(s,s+4,13,22,2.6,8)||spot(s,s+4,-13,-22,2.6,8);
    if(!c)continue;
    if(placeCar(out,W,c.i,c.x,c.z,c.yaw+(c.side>0?Math.PI/2:-Math.PI/2)+r.range(-.08,.08),r,'car-start'))cars++;
  }
}
function barrierFrame(B,x,y,z,yaw){
  // a steel crowd barrier lying flat: frame and a few bars
  const c=Math.cos(yaw),s=Math.sin(yaw),steel=C(0xa7abad);
  for(const k of [-.5,.5])B.box(x-s*k,y,z+c*k,2.3,.04,.04,yaw,steel);
  for(let u=-1.1;u<=1.1;u+=.22)B.box(x+c*u,y,z+s*u,.025,.035,1.0,yaw,steel);
}

// --------------------------------------------------------------- bus stops
// course-scenery.js puts a blank blue board on each stop pole. Face it on
// both sides with a stop sign: a bus pictogram, a route number and the next
// place (Greek, no operator branding). One merged mesh, one canvas texture.
const STOP_NAMES=[['122','Βάρκιζα'],['149','Λαγονήσι'],['171','Βούλα'],['115','Σαρωνίδα'],['122','Λομβάρδα'],['149','Βουλιαγμένη']];
function stopSigns(road,W){
  if(typeof document==='undefined')return 0;
  const boards=[],m=new T.Matrix4(),p=new T.Vector3(),q=new T.Quaternion(),sc=new T.Vector3(),col=new T.Color(),blue=C(0x275e85);
  for(const mesh of road.children){
    if(!mesh.isInstancedMesh||mesh.geometry.type!=='BoxGeometry'||!/Attica_Course scenery/.test(mesh.material?.name??''))continue;
    for(let j=0;j<mesh.count;j++){
      mesh.getColorAt(j,col);
      if(Math.abs(col.r-blue.r)+Math.abs(col.g-blue.g)+Math.abs(col.b-blue.b)>1e-3)continue;
      mesh.getMatrixAt(j,m);m.decompose(p,q,sc);
      if(Math.abs(sc.y-.65)>.02)continue;
      boards.push([p.clone(),q.clone(),sc.clone()]);
    }
  }
  if(!boards.length)return 0;
  // canvas: one 256 x 256 cell per name
  const cw=256,can=document.createElement('canvas');can.width=cw*STOP_NAMES.length;can.height=cw;
  const g=can.getContext('2d');
  STOP_NAMES.forEach(([num,name],k)=>{
    const o=k*cw;
    g.fillStyle='#1d5687';g.fillRect(o,0,cw,cw);
    g.strokeStyle='#f4f4ef';g.lineWidth=8;g.strokeRect(o+8,8,cw-16,cw-16);
    g.fillStyle='#f4f4ef';g.font='bold 34px Inter,sans-serif';g.textAlign='center';g.fillText('ΣΤΑΣΗ',o+cw/2,52);
    // bus pictogram
    const bx=o+58,by=70;
    g.beginPath();g.roundRect(bx,by,140,86,14);g.fill();
    g.fillStyle='#1d5687';
    for(let w=0;w<4;w++)g.fillRect(bx+10+w*32,by+12,26,30);
    g.fillRect(bx+8,by+52,124,6);
    g.beginPath();g.arc(bx+32,by+88,13,0,7);g.arc(bx+108,by+88,13,0,7);g.fill();
    g.fillStyle='#f4f4ef';g.beginPath();g.arc(bx+32,by+88,7,0,7);g.arc(bx+108,by+88,7,0,7);g.fill();
    // route plate and place
    g.fillStyle='#f2c230';g.fillRect(o+26,176,70,52);
    g.fillStyle='#1b1b1b';g.font='bold 36px Inter,sans-serif';g.fillText(num,o+61,216);
    g.fillStyle='#f4f4ef';g.font='bold 27px Inter,sans-serif';g.textAlign='left';g.fillText(name,o+104,212,cw-120);
  });
  const tex=new T.CanvasTexture(can);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
  const pos=[],uv=[],nor=[];
  const v=new T.Vector3();
  boards.forEach(([bp,bq,bs],k)=>{
    const cell=((k*5+Math.round(bp.x*7))%STOP_NAMES.length+STOP_NAMES.length)%STOP_NAMES.length,u0=cell/STOP_NAMES.length,u1=(cell+1)/STOP_NAMES.length;
    for(const f of [-1,1]){
      const x=f*(bs.x/2+.022),hw=bs.z/2-.01,hh=bs.y/2-.01;
      // corners in board space (x along road, y up, z across): face normal f*x
      const c=[[x,-hh,hw*f],[x,-hh,-hw*f],[x,hh,-hw*f],[x,hh,hw*f]];
      const w=c.map(([a,b,cz])=>v.set(a,b,cz).applyQuaternion(bq).add(bp).toArray());
      const n=v.set(f,0,0).applyQuaternion(bq).toArray();
      const uvs=[[u0,0],[u1,0],[u1,1],[u0,1]];
      for(const t of [0,1,2,0,2,3]){pos.push(...w[t]);nor.push(...n);uv.push(...uvs[t]);}
    }
  });
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(nor,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.computeBoundingSphere();
  const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({name:'Dressing stop signs',map:tex,roughness:.55,metalness:0}));
  mesh.name='Dressing stop signs';mesh.userData.ownShading=true;mesh.receiveShadow=true;
  road.add(mesh);
  return boards.length;
}

// ------------------------------------------------------------------ build
// performance round 4: a generator for the loading page's slices (Tools/steps.js).
export function courseDressing(road,course){return drain(courseDressingSteps(road,course));}
export function* courseDressingSteps(road,course){
  const t0=typeof performance!=='undefined'?performance.now():0;
  const W=world(course);
  yield;
  const hidden=retireScenery(road,W);
  yield;
  sceneryObstacles(road,W);
  yield;
  const out=new Output(W);
  mouthIndex(road);
  // The start and finish (Tools/start-area.js, built with the road): claim
  // their footprint before anything else is placed, so the beaches, parked
  // cars and plants keep off the barriers, fences, tents and flags.
  W.event=road.userData.startArea;
  for(const [x,z,r] of W.event?.claims??[]){W.claim(x,z,r);out.item('event',x,z,r,W.ground(x,z),W.nearest(x,z,80)[0]);}
  const tally={},L0=out.layout;
  const count=()=>[...out.props.values(),...out.ground.values()].reduce((a,b)=>a+b.triangles,0);
  for(const [name,f] of Object.entries({sideRoads,carParks,mapPads,seafront,beaches,harbour,rockCut,retaining,boulders,powerLines,plains,scrubland,verges,startArea})){
    const before=count(),t1=typeof performance!=='undefined'?performance.now():0;
    // sideRoads and rockCut are generators: slices for the load, timed without the gaps.
    const run=f(W,out);let spent=0;
    if(run&&typeof run.next==='function')for(;;){const t=t1?performance.now():0,r=run.next();if(t1)spent+=performance.now()-t;if(r.done)break;yield;}
    else if(t1)spent=performance.now()-t1;
    tally[name]=count()-before;
    if(t1)(L0.ms??={})[name]=Math.round(spent);
    yield;
  }
  {const before=count();sliceTerrace(road,W,out);tally.sliceTerrace=count()-before;}
  yield;
  // meshes
  const props=patternMaterial('Dressing props');
  const flat=patternMaterial('Dressing ground',{polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-6,transparent:true,depthWrite:false});
  // The terrain carries play.js's world grain multiply (about 0.8 on average); match it.
  flat.color.setScalar(.82);
  let triangles=0,meshes=0;
  const L=out.layout;
  const add=(mesh,cast)=>{mesh.userData.ownShading=true;mesh.receiveShadow=true;mesh.castShadow=cast;road.add(mesh);meshes++;};
  for(const [k,b] of out.props){if(!b.triangles)continue;const st=sortProps(W,b);const m=new T.Mesh(b.geometry(),props);m.name=`Dressing props ${k}`;add(m,true);passWindows(m,W,st);triangles+=b.triangles;yield;}
  // Ground overlays never reach the road: drop any piece with a corner within
  // 0.3 m of the kerb's outer line (junction mouths and the road end).
  let dropped=0;
  for(const b of out.ground.values()){
    const keep=[];
    for(let t=0;t<b.p.length/9;t++){
      let ok=true;
      for(let e=0;e<3&&ok;e++)if(!W.roadClear(b.p[t*9+e*3],b.p[t*9+e*3+2],.3))ok=false;
      if(ok)keep.push(t);else dropped++;
    }
    if(keep.length*9===b.p.length)continue;
    const pick=(arr,n)=>keep.flatMap(t=>arr.slice(t*n*3,(t+1)*n*3));
    b.p=pick(b.p,3);b.n=pick(b.n,3);b.c=pick(b.c,3);b.d=pick(b.d,3);b.a=pick(b.a,1);b.s=keep.map(t=>b.s[t]);
  }
  for(const [k,b] of out.ground){if(!b.triangles)continue;const m=new T.Mesh(b.geometry(),flat);m.name=`Dressing ground ${k}`;add(m,false);groundWindows(m,W,b);triangles+=b.triangles;}
  yield;
  // Olive groves, hedges and farm trees: the flora library's plants, batched
  // per route chunk with its bands, wind and LOD (one FloraLOD).
  if(out.flora.length){
    // Batch per 1.2 km of route (the batches cull per plant and by band
    // themselves), so the flora adds few draw calls; i is only a batch key.
    for(const p of out.flora)p.i=Math.floor(p.i/600)*600;
    // Distance levels, as the flora library does for its own hinterland:
    // trees 150 m or more from the road are drawn by their impostor only
    // (hinter band, from about 125 m), and shrubs beyond the reach of every
    // shrub band (190 m from the camera) are not planted at all.
    let far=0,unseen=0;
    out.flora=out.flora.filter(p=>{
      const d=W.nearest(p.x,p.z,400)[1];
      if((p.kind==='lentisk'||p.kind==='garrigue')&&d>=SHRUB_REACH){unseen++;return false;}
      if((p.kind==='olive'||p.kind==='cypress'||p.kind==='tamarisk')&&d>=HINTER_FROM){p.hinter=true;far++;}
      return true;
    });
    const lod=plantFlora(road,out.flora,'Dressing flora');
    lod.userData.ownShading=true;
    const per={near:0,mid:0,far:0};
    for(const p of out.flora){const t=floraTriangles(p);if(p.hinter){per.far+=t.far;continue;}per.near+=t.near;per.mid+=t.mid;per.far+=t.far;}
    L.flora={impostorTrees:far,shrubsBeyondReach:unseen,plants:out.flora.length,byKind:out.flora.reduce((a,p)=>(a[p.kind]=(a[p.kind]||0)+1,a),{}),triangles:per,batches:lod.children.length};
  }
  yield;
  // instanced props (cars, boats, beach furniture, benches, bins, poles,
  // netting anchors) and the draped rock-fall netting
  if(out.models.length){
    const lod=plantProps(road,out.models,'Props');
    lod.userData.ownShading=true;meshes+=2;
    L.props={count:out.models.length,byModel:out.models.reduce((a,m)=>(a[m.model]=(a[m.model]||0)+1,a),{})};
  }
  if(out.nets.length){const net=nettingMesh(out.nets);road.add(net);meshes++;L.netting={runs:out.nets.length,triangles:net.mesh.geometry.index.count/3};}
  L.stopSigns=stopSigns(road,W);if(L.stopSigns)meshes++;
  // wires
  if(out.lines.length){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(out.lines,3));
    g.computeBoundingSphere();
    const lines=new T.LineSegments(g,new T.LineBasicMaterial({name:'Dressing wires',color:0x3e4244}));
    lines.name='Dressing wires';lines.userData.ownShading=true;
    road.add(lines);meshes++;
  }
  L.stats={triangles,tally,meshes,droppedAtKerb:dropped,lines:out.lines.length/6,hidden,ms:typeof performance!=='undefined'?Math.round(performance.now()-t0):0,
    counts:Object.fromEntries(Object.entries(L).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length]))};
  road.userData.dressing=L;
  terrainSoup=null; // the terrain's triangles, indexed for this build alone
  yield;
  if(typeof window!=='undefined')yield* courseReliefSteps(road,course); // hills lane: until play.js calls it after courseDressing
  return L;
}
