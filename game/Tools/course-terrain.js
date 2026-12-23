import * as T from 'three';
import terrain from '../Content/Terrain.json' with {type:'json'};
import {terrainMaterial,terrainSite,setGroundLookup} from './course-surface.js';

// The bake is in plan, with constrained edges along both kerbs and the coast.
// Use the rendered triangles for contact, including on the inside of bends.
const {vertices:v,batches}=terrain;
const grid=new Map();
const key=(x,z)=>x*65536+z;
function indexTerrain(){
  for(const f of batches)for(let j=0;j<f.length;j+=3){
    const a=f[j]*5,b=f[j+1]*5,c=f[j+2]*5;
    const low=k=>Math.floor(Math.min(v[a+k],v[b+k],v[c+k])/2400);
    const high=k=>Math.floor(Math.max(v[a+k],v[b+k],v[c+k])/2400);
    const x1=high(0),z1=high(2),z0=low(2);
    for(let x=low(0);x<=x1;x++)for(let z=z0;z<=z1;z++){
      const id=key(x,z);
      let cell=grid.get(id);
      if(!cell)grid.set(id,cell=[]);
      cell.push(a,b,c);
    }
  }
}

export function groundAt(x,z,surface){
  if(!grid.size)indexTerrain();
  const cell=grid.get(key(Math.floor(x/24),Math.floor(z/24)));
  if(!cell)return -1;
  for(let j=0;j<cell.length;j+=3){
    const a=cell[j],b=cell[j+1],c=cell[j+2];
    const u=x*100-v[a],w=z*100-v[a+2];
    const bx=v[b]-v[a],bz=v[b+2]-v[a+2],cx=v[c]-v[a],cz=v[c+2]-v[a+2];
    const det=bx*cz-bz*cx;
    const r=(u*cz-w*cx)/det,s=(w*bx-u*bz)/det;
    if(r>=-1e-7&&s>=-1e-7&&r+s<=1.0000001){
      if(surface)surface.code=v[a+3];
      return (v[a+1]*(1-r-s)+v[b+1]*r+v[c+1]*s)/100;
    }
  }
  return -1;
}

export function terrainHeight({points},i,d){
  const [x,z]=points[i],a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
  const dx=b[0]-a[0],dz=b[1]-a[1],k=d/Math.hypot(dx,dz);
  return groundAt(x-dz*k,z+dx*k);
}

// The GLB's inland apron continues 100 m past the slice. Its outer row
// cantilevers over the return bend. Feather the unused extension down to
// the DEM there. Shared material boundaries must use the same displacement.
function meetReturnBend(road){
  const point=new T.Vector3(),inverse=new T.Matrix4();
  road.updateMatrixWorld(true);
  road.traverse(mesh=>{
    if(!mesh.isMesh||!mesh.name.startsWith('Shore_Terrain_'))return;
    const g=mesh.geometry,p=g.attributes.position;
    inverse.copy(mesh.matrixWorld).invert();
    let changed=false;
    for(let i=0;i<p.count;i++){
      point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
      const {x,y,z}=point;
      if(x<452||z> -114||y<9)continue;
      const weight=T.MathUtils.smoothstep(-z,114,151)*T.MathUtils.smoothstep(x,452,514);
      point.y+=weight*(Math.min(y,groundAt(x,z)-.24)-y);
      point.applyMatrix4(inverse);
      p.setXYZ(i,point.x,point.y,point.z);
      changed=true;
    }
    if(changed){
      p.needsUpdate=true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
    }
  });
}

// Map check 5500-8250 (docs/map/5500-8250.md): from 6780 to 8250 the shore
// is a low limestone cliff 3 to 6 m above the sea, but the bake ramps the
// last 12 m down to a sand band at sea level. Lift the waterline (code 4)
// and shore (code 5) vertices right of the road there, tapered over 60 m
// at both ends; the coast outline itself stays at 0. In place, before any
// later module reads groundAt near the shore. Once per page: the pack-time
// bake and the loading worker call it too (Tools/pack.mjs,
// Tools/world-worker.js), so the baked flora plan and the relief field
// stand on the same ground as the page.
let lifted=false;
export function liftCliff({points}){
  if(lifted)return;
  lifted=true;
  const s0=6780,s1=8250,taper=60,a=Math.round(s0/2),b=Math.min(points.length-2,Math.round(s1/2));
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(let i=a;i<=b;i++){x0=Math.min(x0,points[i][0]);x1=Math.max(x1,points[i][0]);z0=Math.min(z0,points[i][1]);z1=Math.max(z1,points[i][1]);}
  for(let j=0;j<v.length;j+=5){
    const code=v[j+3];
    if((code!==4&&code!==5)||v[j+1]<=0)continue;
    const x=v[j]*.01,z=v[j+2]*.01;
    if(x<x0-80||x>x1+80||z<z0-80||z>z1+80)continue;
    let best=-1,bd=6400;
    for(let i=a;i<=b;i++){const d=(x-points[i][0])**2+(z-points[i][1])**2;if(d<bd){bd=d;best=i;}}
    if(best<0)continue;
    const p=points[best],q=points[best+1],u=(x-p[0])*-(q[1]-p[1])+(z-p[1])*(q[0]-p[0]);
    if(u<=0)continue;
    const s=best*2,k=Math.min(1,(s-s0)/taper,(s1-s)/taper);
    if(k<=0)continue;
    const top=code===5?Math.min(p[2]-2.5,5.5):Math.min(p[2]-3,3.2);
    const y=v[j+1]*.01,lift=y+(Math.max(y,top)-y)*k*k*(3-2*k);
    v[j+1]=Math.round(lift*100);
  }
  trimWallFoot(points);
}

// Where the road is cut into the hill a retaining wall stands 2.3 m behind
// the inland kerb (retaining() in Tools/course-dressing.js, the same rule for
// where). The bake has no edge there: its triangles climb straight from the
// kerb to the bank behind the wall and stood out in front of it as cones of
// sand, up to 1.5 m high at 6780. Cut every triangle along the back of the
// wall's face and lay the part in front of it down to the kerb's level.
const WALL_AT=2.38;
function trimWallFoot(points){
  const n=points.length,edge=points.map(p=>Math.max(3.5,p[3]*3.25+p[4]));
  const bare=[[0,1208],[2750,5545],[8250,9080],[590,1480]];
  const tall=points.map((p,i)=>!(i&1)&&i>2&&i<n-3&&!bare.some(([a,b])=>2*i>=a&&2*i<b)
    &&terrainHeight({points},i,-(edge[i]+WALL_AT+5))-p[2]>=2.1);
  // The wall bridges single low samples; so does the cut.
  const near=points.map((_,i)=>{let a=false,b=false;for(let k=0;k<=4;k++){a||=tall[i-k]??false;b||=tall[i+k]??false;}return a&&b;});
  const cells=new Map(),cell=(x,z)=>Math.floor(x/16)*65536+Math.floor(z/16);
  points.forEach((p,i)=>{if(!near[i])return;const k=cell(p[0],p[1]);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(i);});
  // Metres beyond the inland kerb, and the road's height there.
  const memo=new Map();
  function site(id){
    if(memo.has(id))return memo.get(id);
    const x=v[id*5]*.01,z=v[id*5+2]*.01;let best=-1,bd=400;
    for(let a=-16;a<=16;a+=16)for(let b=-16;b<=16;b+=16)for(const i of cells.get(cell(x+a,z+b))??[]){
      const d=(x-points[i][0])**2+(z-points[i][1])**2;if(d<bd){bd=d;best=i;}
    }
    let out=null;
    if(best>0&&best<n-1){
      const p=points[best],a=points[best-1],b=points[best+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const u=(-(b[1]-a[1])*(x-p[0])+(b[0]-a[0])*(z-p[1]))/l;
      if(u<-2)out={gap:-u-edge[best],y:p[2]};
    }
    memo.set(id,out);return out;
  }
  const made=new Map();
  const add=(x,y,z,code)=>{v.push(x,y,z,code,0);return v.length/5-1;};
  // The two copies of the point where an edge crosses the wall line.
  function crossing(a,b){
    const k=a<b?a*1e6+b:b*1e6+a;
    if(!made.has(k)){
      const A=site(a),B=site(b),t=(WALL_AT-A.gap)/(B.gap-A.gap),m=o=>v[a*5+o]+(v[b*5+o]-v[a*5+o])*t;
      const high=m(1),low=Math.min(high,(A.y+(B.y-A.y)*t)*100);
      const x=Math.round(m(0)),z=Math.round(m(2));
      made.set(k,[add(x,Math.round(low),z,v[(A.gap<B.gap?a:b)*5+3]),add(x,Math.round(high),z,v[(A.gap<B.gap?b:a)*5+3])]);
    }
    return made.get(k);
  }
  const drop=new Set();
  for(const [q,f] of batches.entries()){
    const buried=new Set(terrain.buried?.[q]??[]);
    for(let t=0,end=f.length;t<end;t+=3){
      const ids=[f[t],f[t+1],f[t+2]],at=ids.map(site);
      if(at.some(a=>!a||a.gap<-.4)||buried.has(t))continue;
      const inside=at.map(a=>a.gap<WALL_AT),count=inside.filter(Boolean).length;
      if(count===0)continue;
      ids.forEach((id,k)=>{if(inside[k])drop.add(id);});
      if(count===3)continue;
      // Turn the lone corner to the front, keeping the winding.
      const lone=inside.indexOf(count===1),[a,b,c]=[0,1,2].map(k=>ids[(lone+k)%3]);
      const [pl,ph]=crossing(a,b),[ql,qh]=crossing(a,c),front=count===1;
      const [p1,q1,p2,q2]=front?[pl,ql,ph,qh]:[ph,qh,pl,ql];
      f[t]=a;f[t+1]=p1;f[t+2]=q1;
      f.push(p2,b,c,p2,c,q2);
      // The riser, inside the wall.
      if(front)f.push(q1,p1,p2,q1,p2,q2);else f.push(q2,p2,p1,q2,p1,q1);
    }
  }
  for(const id of drop){const a=site(id);v[id*5+1]=Math.min(v[id*5+1],Math.round(a.y*100));}
  grid.clear();
}

// The drawn ground sinks under the rock faces of the shorter cuts (bank() in
// Tools/course-dressing.js: stations, width from the asphalt). A face meets the
// ground at its own points only, so ledges of the bake stood out between them
// as pale shards. Drawing only: groundAt() and what is driven on stay.
const BANKS=[[1566,1714,17],[6760,7228,10],[7600,8248,10]],SINK=1.2;
function sunk(gap,s,u){
  if(u<0)for(const [from,to,width] of BANKS)if(s>from&&s<to&&gap>2.6&&gap<width+2)
    return SINK*Math.min(1,(s-from)/3,(to-s)/3,(width+2-gap)/1.5);
  return 0;
}

export function courseTerrain(road,course){
  meetReturnBend(road);
  if(course)liftCliff(course);
  // One material for all land. The baked surface code of each vertex
  // (verge, pavement, car park, beach, waterline, shore, cut, green,
  // ground, street) selects layers in Tools/course-surface.js.
  const mat=terrainMaterial();
  const at=course&&terrainSite(course);
  // Match reversed edges across spatial batch boundaries. Only a bank
  // bordering a removed cap needs a replacement underwater slope.
  const caps=new Set(),edge=(a,b)=>a*v.length+b;
  const flat=(f,t)=>v[f[t]*5+1]===0&&v[f[t+1]*5+1]===0&&v[f[t+2]*5+1]===0;
  for(const f of batches)for(let t=0;t<f.length;t+=3){
    if(!flat(f,t))continue;
    for(let k=0;k<3;k++)caps.add(edge(f[t+(k+1)%3],f[t+k]));
  }
  for(const [batch,faces] of batches.entries()){
    const buried=terrain.buried?.[batch],skip=[];
    let next=0;
    const indices=[],xyz=[],site=[],surf=[],track=[],ids=new Map();
    function vertex(id,dx=0,y=v[id*5+1]*.01,dz=0){
      const j=id*5,x=v[j]*.01+dx,z=v[j+2]*.01+dz;
      const a=at?at(x,y,z,v[j+3]):{site:[999,0,0,0],surf:[0,0,0,0],track:[0,0]};
      xyz.push(x,y-sunk(a.site[0],...a.track),z);
      site.push(...a.site);surf.push(...a.surf);track.push(...a.track);
    }
    // Three outline points can form a level cap. The shore bake treats it
    // as open water (land is y > 0), but it shows through wave troughs.
    const banks=[];
    for(let t=0;t<faces.length;t+=3){
      if(flat(faces,t))continue;
      if(t===buried?.[next]){skip.push(indices.length);next++;}
      for(let k=0;k<3;k++){
        const id=faces[t+k];
        if(!ids.has(id)){
          ids.set(id,ids.size);
          vertex(id);
        }
        indices.push(ids.get(id));
        if(v[id*5+1]!==0)continue;
        const next=faces[t+(k+1)%3];
        if(caps.has(edge(id,next))&&v[faces[t+(k+2)%3]*5+1]>0)banks.push([id,next]);
      }
    }
    // Continue just the first metre below the rim for spray contact.
    // Separate vertices keep the bank normals independent of the seabed.
    for(const [a,b] of banks){
      const x=v[a*5+2]-v[b*5+2],z=v[b*5]-v[a*5],len=Math.hypot(x,z);
      const i=xyz.length/3;
      vertex(a);vertex(b);
      vertex(a,x/len,-.8,z/len);vertex(b,x/len,-.8,z/len);
      indices.push(i+1,i,i+2,i+1,i+2,i+3);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('site',new T.Float32BufferAttribute(site,4));
    g.setAttribute('surf',new T.Float32BufferAttribute(surf,4));
    g.setAttribute('track',new T.Float32BufferAttribute(track,2));
    g.setIndex(indices);
    g.computeVertexNormals();
    // Keep normals at the joins and the full terrain data for world generation.
    if(skip.length){
      const index=g.index.array;
      let write=0,k=0;
      for(let read=0;read<index.length;read+=3){
        if(read===skip[k]){k++;continue;}
        index[write++]=index[read];index[write++]=index[read+1];index[write++]=index[read+2];
      }
      g.setIndex(new T.BufferAttribute(index.subarray(0,write),1));
    }
    g.computeBoundingSphere();
    const mesh=new T.Mesh(g,mat);
    mesh.name='Mainland';
    // Shaded here, not by the generic Attica_ grain in play.js.
    mesh.userData.ownShading=true;
    mesh.castShadow=mesh.receiveShadow=true;
    road.add(mesh);
  }
}
setGroundLookup(groundAt);
