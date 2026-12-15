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
      xyz.push(x,y,z);
      const a=at?at(x,y,z,v[j+3]):{site:[999,0,0,0],surf:[0,0,0,0],track:[0,0]};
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
