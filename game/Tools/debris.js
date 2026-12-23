// What the car knocks down, shoves or breaks, drawn: Tools/contact.js
// decides (each body's `down`, the events it queues); this file shows it.
//
// The struck item is pulled out of the batch it was drawn in and moved:
//   instanced parts (course-scenery InstancedMesh, props BatchedMesh, flora)
//     are animated in place through their own instance matrices;
//   merged geometry (road furniture, street furniture) has its vertex range
//     collapsed and an exact copy of that range is put into a pooled mesh
//     that is animated instead.
// Pools are built and uploaded at load (warm), so the first hit uploads
// only the copied range. At most LIVE pieces move at once; settled ones
// stay where they fell until a retry (world.reset) puts everything back.
import * as T from 'three';
import {KINDS,MARK} from './contact.js';

const LIVE=24, POOL={slots:10,verts:6000,indices:12000}, SHARDS=48;
const _q2=new T.Quaternion(),_m=new T.Matrix4(),_m2=new T.Matrix4(),_q=new T.Quaternion(),_v=new T.Vector3(),_a=new T.Vector3(),_s=new T.Vector3(1,1,1);
const ZERO=new T.Matrix4().makeScale(0,0,0);
const _up=new T.Vector3(0,1,0),_at=new T.Vector3(),_k=new T.Vector3(),_f={x:0,y:0,z:0,tx:0,ty:0,w:0,i:0,t:0};

export function debris(scene,world,{road,puffs=null}={}){
  const group=new T.Group();group.name='Debris';
  scene.add(group);
  // ------------------------------------------------ pools of copies, per source material
  const pools=new Map();
  const keyOf=mesh=>mesh.material.uuid+':'+Object.keys(mesh.geometry.attributes).sort().join(',');
  // Each pool is as large as the largest piece it may be asked for (20 MB in all when every one had the full size).
  const largest=new Map();
  for(const b of world.bodies)if(b.src?.type==='ranges')for(const [mesh,v0,v1,i0,i1] of b.src.parts){
    const n=v1-v0,ni=i1-i0,key=keyOf(mesh);
    if(n>POOL.verts||ni>POOL.indices)continue;
    const most=largest.get(key)??largest.set(key,[0,0]).get(key);
    most[0]=Math.max(most[0],n);most[1]=Math.max(most[1],ni);
  }
  function poolFor(mesh,n=0,ni=0){
    const key=keyOf(mesh);
    let pool=pools.get(key);
    if(pool&&n<=pool.verts&&ni<=pool.indices)return pool;
    // A body added since the load may be of another material, or larger: then the full size.
    const [verts,indices]=n?[POOL.verts,POOL.indices]:largest.get(key)??[0,0];
    pool={slots:[],next:0,verts,indices};
    for(let k=0;k<POOL.slots;k++){
      const g=new T.BufferGeometry();
      for(const [name,attr] of Object.entries(mesh.geometry.attributes)){
        const a=new T.BufferAttribute(new attr.array.constructor(Math.max(1,verts)*attr.itemSize),attr.itemSize,attr.normalized);
        a.setUsage(T.DynamicDrawUsage);g.setAttribute(name,a);
      }
      const idx=new T.BufferAttribute(new Uint32Array(Math.max(1,indices)),1);idx.setUsage(T.DynamicDrawUsage);
      g.setIndex(idx);g.setDrawRange(0,0);
      g.boundingSphere=new T.Sphere(new T.Vector3(),12);
      const m=new T.Mesh(g,mesh.material);
      m.name='Debris copy';m.matrixAutoUpdate=false;m.frustumCulled=false;
      m.castShadow=mesh.castShadow;m.receiveShadow=true;m.userData.ownShading=true;
      m.onBeforeRender=mesh.onBeforeRender;
      group.add(m);pool.slots.push({mesh:m,piece:null});
    }
    pools.set(key,pool);
    return pool;
  }
  // Glass: small pooled shards, one instanced mesh.
  const shardGeo=new T.BufferGeometry();
  shardGeo.setAttribute('position',new T.Float32BufferAttribute([-.09,0,0,.11,.02,0,0,.16,0, -.09,0,0,0,.16,0,.11,.02,0],3));
  shardGeo.computeVertexNormals();
  const shards=new T.InstancedMesh(shardGeo,new T.MeshStandardMaterial({color:0xcfe3e6,roughness:.05,metalness:.1,
    transparent:true,opacity:.55,side:T.DoubleSide,depthWrite:false}),SHARDS);
  shards.name='Debris glass';shards.frustumCulled=false;shards.instanceMatrix.setUsage(T.DynamicDrawUsage);
  for(let k=0;k<SHARDS;k++)shards.setMatrixAt(k,ZERO);
  group.add(shards);
  const shardState=Array.from({length:SHARDS},()=>({p:new T.Vector3(),v:new T.Vector3(),q:new T.Quaternion(),w:new T.Vector3(),life:0,ground:0}));
  let shardNext=0;

  // Pre-build pools for the materials that knocked-down copies use, so
  // nothing is created on a hit.
  const sources=new Set();
  for(const b of world.bodies)if(b.src?.type==='ranges')for(const [mesh] of b.src.parts)sources.add(mesh);
  for(const mesh of sources)poolFor(mesh);

  // ------------------------------------------------ marks left on the world
  // One instanced quad per mark, from a four-cell atlas: scrape (paint and
  // scratches on a wall or a rail), rubber (a tyre on a kerb face), skid (a
  // heavy stop's tyre marks), stain (fluid under a crushed nose).
  const DECALS=128;
  const atlas=drawAtlas();
  const decalGeo=new T.PlaneGeometry(1,1);
  const cell=new T.InstancedBufferAttribute(new Float32Array(DECALS),1);cell.setUsage(T.DynamicDrawUsage);
  decalGeo.setAttribute('cell',cell);
  const decalMat=new T.MeshStandardMaterial({map:atlas,transparent:true,depthWrite:false,roughness:.85,metalness:0,
    polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4,side:T.DoubleSide});
  decalMat.onBeforeCompile=sh=>{
    sh.vertexShader='attribute float cell;\n'+sh.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv.x=(vMapUv.x+cell)*.25;\n#endif');
  };
  decalMat.customProgramCacheKey=()=>'contact-decals';
  const decals=new T.InstancedMesh(decalGeo,decalMat,DECALS);
  decals.name='Contact marks';decals.frustumCulled=false;decals.count=0;decals.instanceMatrix.setUsage(T.DynamicDrawUsage);
  decals.receiveShadow=true;decals.userData.cull=false;
  group.add(decals);
  let decalNext=0,decalCount=0,markSerial=world.markSerial||0;
  const _e=new T.Euler(),_dq=new T.Quaternion(),_dp=new T.Vector3(),_ds=new T.Vector3();
  function decal(type,x,y,z,yaw,flat,w,h){
    const k=decalNext;decalNext=(decalNext+1)%DECALS;decalCount=Math.min(DECALS,decalCount+1);
    // Upright: the quad's face along the mark's normal. Flat: its length along the mark's direction.
    if(flat){_dq.setFromAxisAngle(_up,-yaw-Math.PI/2);_q.setFromAxisAngle(_a.set(1,0,0),-Math.PI/2);_dq.multiply(_q);}
    else _dq.setFromEuler(_e.set(0,-yaw,0,'YXZ'));
    _m.compose(_dp.set(x,z,y),_dq,_ds.set(w,h,1));
    decals.setMatrixAt(k,_m);cell.array[k]=type;
    decals.count=decalCount;decals.instanceMatrix.needsUpdate=true;cell.needsUpdate=true;
  }
  // Rails bend where they were hit: the beam and post tops within 3 m pushed back.
  const railMeshes=[];
  road?.traverse(o=>{if(o.isMesh&&/^(Course edges|Street furniture|Galvanised steel)/.test(o.name)){o.geometry.computeBoundingBox?.();railMeshes.push(o);}});
  const dents=[];
  function dentRail(x,y,z,dx,dy,depth,broken){
    const radius=broken?6.5:3.2;
    const tx=-dy,ty=dx,P=_dp.set(x,z,y);
    for(const mesh of railMeshes){
      const bb=mesh.geometry.boundingBox;
      if(!bb||P.x<bb.min.x-radius||P.x>bb.max.x+radius||P.z<bb.min.z-radius||P.z>bb.max.z+radius)continue;
      const pos=mesh.geometry.attributes.position,A=pos.array;
      let lo=Infinity,hi=-1;const saved=[];
      for(let v=0;v<pos.count;v++){
        const ax=A[v*3]-x,ay=A[v*3+2]-y,h=A[v*3+1]-z;
        if(h<(broken ? .07 : .18)||h>1.25)continue;
        const along=ax*tx+ay*ty,across=ax*dx+ay*dy;
        if(Math.abs(along)>radius||Math.abs(across)>.85)continue;
        const w=(.5+.5*Math.cos(Math.PI*along/3.2))*(h<.45?(h-.18)/.27*.6:.6+.4*Math.min(1,(h-.45)/.4));
        // Fold the torn beam and posts flat, leaving bent ends at the gap.
        const fold=broken?Math.min(1,(radius-Math.abs(along))/2):0;
        const push=broken?fold*h:depth*w;
        saved.push(v,A[v*3],A[v*3+1],A[v*3+2]);
        A[v*3]+=dx*push;A[v*3+2]+=dy*push;A[v*3+1]-=broken?fold*(h+.08):.15*push;
        lo=Math.min(lo,v);hi=Math.max(hi,v);
      }
      if(hi>=0){pos.addUpdateRange(lo*3,(hi-lo+1)*3);pos.needsUpdate=true;dents.push([pos,saved]);}
    }
  }
  function marksUpdate(p){
    const M=world.marks;if(!M)return;
    const first=Math.max(markSerial+1,world.markSerial-M.length+1);
    for(let id=first;id<=world.markSerial;id++){
      const e=M[(id-1)%M.length];if(e.id!==id)continue;
      const yaw=Math.atan2(e.dy,e.dx),face=yaw+Math.PI/2;
      // On a wall's face: a little off it towards the road.
      const ox=e.x-e.dx*.03,oy=e.y-e.dy*.03;
      if(e.type===MARK.scrape||e.type===MARK.railScrape)decal(0,ox,oy,e.z+(e.type===MARK.railScrape?.2:0),face,false,1.3,e.type===MARK.railScrape?.2:.32);
      else if(e.type===MARK.kerb)decal(1,ox,oy,e.z,face,false,1.1,Math.max(.06,e.b*.9));
      else if(e.type===MARK.dirt){if(puffs)puffs.burst('dust',2,e.x,e.z-.2,e.y,0,.3,0,.6,e.z-.45);}
      else if(e.type===MARK.chip){
        if(puffs){puffs.burst('chips',e.b?6:12,e.x,e.z,e.y,-e.dx*1.5,1.2,-e.dy*1.5,1.4,e.z-.45);puffs.burst('dust',3,e.x,e.z,e.y,-e.dx*.5,.3,-e.dy*.5,.6,e.z-.45);}
        if(!e.b)decal(0,ox,oy,e.z,face,false,.45,.45);
      }
      else if(e.type===MARK.railDent){
        const zr=road?world.frame(world.project(e.x,e.y,p?.s??0,_pr).s,_f).z:e.z;
        dentRail(e.x,e.y,e.z,e.dx,e.dy,e.a,e.b);
        if(puffs)puffs.burst('sparks',e.b?24:5,e.x,zr+.6,e.y,-e.dx*2,2,-e.dy*2,3,zr);
      }
      else if(e.type===MARK.skid||e.type===MARK.stain){
        const zr=world.frame(world.project(e.x,e.y,p?.s??0,_pr).s,_f).z+.012;
        if(e.type===MARK.skid)decal(2,e.x-e.dx*e.a*.5,e.y-e.dy*e.a*.5,zr,yaw,true,.24,e.a);
        else{decal(3,e.x,e.y,zr+.003,yaw,true,1.6*e.a,1.3*e.a);if(puffs)puffs.burst('fluid',10,e.x,zr+.4,e.y,0,0,0,.6,zr);}
      }
    }
    markSerial=world.markSerial;
  }
  const _pr={s:0,u:0};
  // Impacts the car makes: sparks off steel, chips and dust off stone, glass off a car.
  let impactId=0;
  function impacts(p){
    const I=p?.impact;if(!I||I.id===impactId)return;
    impactId=I.id;
    if(!puffs||I.strength<.15)return;
    const x=I.x,y=I.y,z=I.z,n=Math.round(3+12*I.strength),zr=z-.45;
    const vx=Math.cos(p.yaw)*p.speed*.4,vz=Math.sin(p.yaw)*p.speed*.4;
    if(I.kind==='wall'&&(p.edgeKind??p.edge)==='rail')return; // effects.js emits directional steel trails
    else if(I.kind==='wall'&&p.edge==='bank')puffs.burst('dust',Math.ceil(n/4),x,z-.2,y,vx*.3,.4,vz*.3,1,zr);
    else if(I.kind==='wall'){puffs.burst('dust',Math.ceil(n/5),x,z,y,vx*.2,.3,vz*.2,.8,zr);puffs.burst('chips',Math.ceil(n/2),x,z,y,vx*.3,1.2,vz*.3,1.5,zr);puffs.burst('sparks',Math.ceil(n/3),x,z,y,vx,1,vz,2.5,zr);}
    else if(I.kind==='car'){puffs.burst('glass',n,x,z+.2,y,vx*.5,1.5,vz*.5,2,zr);puffs.burst('sparks',Math.ceil(n/3),x,z,y,vx,1,vz,2,zr);}
    else if(I.kind==='post'||I.kind==='bollard')puffs.burst('sparks',Math.ceil(n/2),x,z,y,vx,1.2,vz,2.5,zr);
    else if(I.kind==='kerb'&&I.strength>.3)puffs.burst('dust',Math.ceil(n/6),x,z-.3,y,vx*.3,.3,vz*.3,.8,z-.45);
    else if(I.kind==='glass')puffs.burst('glass',n,x,z+.5,y,vx,1.5,vz,2.5,zr);
  }

  // ------------------------------------------------ live pieces
  const pieces=[];       // every piece ever pulled out this run (restored on reset)
  const live=[];
  let serial=world.eventSerial,resetSerial=world.resetSerial??0,settledFlora=false,elapsed=0;
  const toThree=(x,y,z,out)=>out.set(x,z,y);

  function hide(b){
    const src=b.src;if(!src)return null;
    const piece={b,src,saved:[],copies:[],pivot:new T.Vector3(),ground:0,height:1,
      p:new T.Vector3(),v:new T.Vector3(),q:new T.Quaternion(),w:new T.Vector3(),axis:new T.Vector3(),
      angle:0,rate:0,mode:'fly',t:0,done:false,squash:1,
      bv:new T.Vector3(),bw:new T.Vector3(),bp:new T.Vector3(),bq:new T.Quaternion(),lean:0,landed:false};
    if(src.type==='ranges'){
      let lo=Infinity,hi=-Infinity,sx=0,sz=0,c=0;
      for(const [mesh,v0,v1] of src.parts){
        const pos=mesh.geometry.attributes.position.array;
        for(let v=v0;v<v1;v++){lo=Math.min(lo,pos[v*3+1]);hi=Math.max(hi,pos[v*3+1]);sx+=pos[v*3];sz+=pos[v*3+2];c++;}
      }
      piece.pivot.set(sx/c,lo+.5,sz/c);piece.ground=lo+.5;piece.height=hi-lo-.5;
      for(const [mesh,v0,v1,i0,i1] of src.parts){
        const geo=mesh.geometry,pos=geo.attributes.position;
        // The copy first (it needs the original vertices), then collapse them.
        const n=v1-v0,ni=i1-i0;
        if(n<=POOL.verts&&ni<=POOL.indices){
          const pool=poolFor(mesh,n,ni);
          const slot=pool.slots[pool.next++%pool.slots.length];
          if(slot.piece&&slot.piece!==piece){slot.piece.copies=slot.piece.copies.filter(m=>m!==slot.mesh);}
          slot.piece=piece;
          const g=slot.mesh.geometry;
          for(const [name,attr] of Object.entries(geo.attributes)){
            const dst=g.attributes[name],size=attr.itemSize;
            dst.array.set(attr.array.subarray(v0*size,v1*size));
            if(name==='position')for(let k=0;k<n;k++){dst.array[k*3]-=piece.pivot.x;dst.array[k*3+1]-=piece.pivot.y;dst.array[k*3+2]-=piece.pivot.z;}
            dst.clearUpdateRanges();dst.addUpdateRange(0,n*size);dst.needsUpdate=true;
          }
          const idx=geo.index.array,di=g.index.array;
          for(let k=0;k<ni;k++)di[k]=idx[i0+k]-v0;
          g.index.clearUpdateRanges();g.index.addUpdateRange(0,ni);g.index.needsUpdate=true;
          g.setDrawRange(0,ni);
          slot.mesh.matrix.makeTranslation(piece.pivot.x,piece.pivot.y,piece.pivot.z);slot.mesh.matrixWorldNeedsUpdate=true;
          slot.mesh.visible=true;
          piece.copies.push(slot.mesh);slot.mesh.userData.verts=n;
        }
        const saved=pos.array.slice(v0*3,v1*3);
        piece.saved.push([pos,v0,saved]);
        const x=pos.array[v0*3],y=pos.array[v0*3+1]-50,z=pos.array[v0*3+2];
        for(let v=v0;v<v1;v++){pos.array[v*3]=x;pos.array[v*3+1]=y;pos.array[v*3+2]=z;}
        pos.clearUpdateRanges?.();pos.addUpdateRange(v0*3,(v1-v0)*3);pos.needsUpdate=true;
      }
    }else{
      // Instanced: remember each matrix; the piece moves them.
      const list=src.type==='inst'?src.parts:src.type==='batch'?src.meshes.map(m=>[m,src.id]):(src.refs||[]).map(r=>[r[0],r[1]]);
      let lo=Infinity,hi=-Infinity;
      for(const [mesh,k] of list){
        const m=new T.Matrix4();mesh.getMatrixAt(k,m);
        piece.saved.push([mesh,k,m]);
        _v.setFromMatrixPosition(m);
        if(src.type==='inst'){
          const sy=Math.hypot(m.elements[4],m.elements[5],m.elements[6]);
          lo=Math.min(lo,_v.y-sy/2);hi=Math.max(hi,_v.y+sy/2);
        }else{lo=Math.min(lo,_v.y);hi=Math.max(hi,_v.y+2);}
      }
      toThree(b.x,b.y,lo,piece.pivot);piece.ground=lo;piece.height=Math.max(.5,hi-lo);
    }
    pieces.push(piece);
    return piece;
  }
  // A post's copy split into its post (bends about a kink near the foot)
  // and its board (atoms high and wide), which may tear off and fly.
  function bendable(piece){
    const list=[];let cx=0,cy=0,cz=0,cn=0;
    for(const mesh of piece.copies){
      const g=mesh.geometry,n=mesh.userData.verts,pos=g.attributes.position.array,idx=g.index.array,ni=g.drawRange.count;
      const board=new Uint8Array(n);
      // Atoms: vertex runs no triangle crosses.
      let lo=-1,hi=-1;const atoms=[];
      for(let t=0;t<ni;t+=3){
        const a=idx[t],b=idx[t+1],c=idx[t+2],mn=Math.min(a,b,c),mx=Math.max(a,b,c);
        if(lo<0){lo=mn;hi=mx;continue;}
        if(mn>hi){atoms.push([lo,hi+1]);lo=mn;hi=mx;}else hi=Math.max(hi,mx);
      }
      if(lo>=0)atoms.push([lo,hi+1]);
      for(const [a,b] of atoms){
        let y0=Infinity,x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
        for(let v=a;v<b;v++){y0=Math.min(y0,pos[v*3+1]);x0=Math.min(x0,pos[v*3]);x1=Math.max(x1,pos[v*3]);z0=Math.min(z0,pos[v*3+2]);z1=Math.max(z1,pos[v*3+2]);}
        if(y0>.7&&Math.max(x1-x0,z1-z0)>.18)for(let v=a;v<b;v++){board[v]=1;cx+=pos[v*3];cy+=pos[v*3+1];cz+=pos[v*3+2];cn++;}
      }
      list.push({mesh,rest:pos.slice(0,n*3),board,n});
    }
    if(!list.length)return false;
    // The board's face: across its narrower horizontal extent.
    let ex0=Infinity,ex1=-Infinity,ez0=Infinity,ez1=-Infinity;
    for(const {rest,board,n} of list)for(let v=0;v<n;v++)if(board[v]){ex0=Math.min(ex0,rest[v*3]);ex1=Math.max(ex1,rest[v*3]);ez0=Math.min(ez0,rest[v*3+2]);ez1=Math.max(ez1,rest[v*3+2]);}
    piece.bend={list,cx:cn?cx/cn:0,cy:cn?cy/cn:1.5,cz:cn?cz/cn:0,board:cn>0,normal:new T.Vector3(ex1-ex0>ez1-ez0?0:1,0,ex1-ex0>ez1-ez0?1:0)};
    if(!cn)piece.detach=false;
    piece.bp.set(0,0,0);piece.bq.identity();piece.landed=false;
    return true;
  }
  function bendPose(piece){
    const B=piece.bend,k=piece.axis,K=.07;
    for(const {mesh,rest,board,n} of B.list){
      const pos=mesh.geometry.attributes.position,A=pos.array;
      for(let v=0;v<n;v++){
        let x=rest[v*3],y=rest[v*3+1],z=rest[v*3+2];
        if(board[v]&&piece.detach){
          _v.set(x-B.cx,y-B.cy,z-B.cz).applyQuaternion(piece.bq);
          A[v*3]=B.cx+piece.bp.x+_v.x;A[v*3+1]=B.cy+piece.bp.y+_v.y;A[v*3+2]=B.cz+piece.bp.z+_v.z;continue;
        }
        const t=Math.max(0,Math.min(1,(y-.03)/.45)),a=piece.angle*t*t*(3-2*t);
        if(a<1e-5){A[v*3]=x;A[v*3+1]=y;A[v*3+2]=z;continue;}
        // Rodrigues about the axis through the kink.
        y-=K;
        const c=Math.cos(a),s=Math.sin(a),d=(k.x*x+k.y*y+k.z*z)*(1-c);
        A[v*3]=x*c+(k.y*z-k.z*y)*s+k.x*d;A[v*3+1]=K+y*c+(k.z*x-k.x*z)*s+k.y*d;A[v*3+2]=z*c+(k.x*y-k.y*x)*s+k.z*d;
      }
      pos.clearUpdateRanges();pos.addUpdateRange(0,n*3);pos.needsUpdate=true;
      mesh.matrix.makeTranslation(piece.pivot.x,piece.pivot.y,piece.pivot.z);mesh.matrixWorldNeedsUpdate=true;
    }
  }
  function setPose(piece){
    // About the pivot: rotate (and squash), then carry the pivot to p.
    _m.compose(piece.p,piece.q,_s.set(1,piece.squash,1));
    if(piece.src.type==='ranges'){for(const mesh of piece.copies){mesh.matrix.copy(_m);mesh.matrixWorldNeedsUpdate=true;}return;}
    _m.multiply(_m2.makeTranslation(-piece.pivot.x,-piece.pivot.y,-piece.pivot.z));
    for(const [mesh,k,m] of piece.saved){
      _m2.multiplyMatrices(_m,m);mesh.setMatrixAt(k,_m2);
      if(mesh.isInstancedMesh)mesh.instanceMatrix.needsUpdate=true;
    }
  }
  function start(e){
    const b=e.body,K=KINDS[b.kind];
    if(b.dynamic){
      // A shoved parked car: follows the body in the contact world, rocking.
      let piece=pieces.find(p=>p.b===b);
      if(!piece){piece=hide(b);if(!piece)return;piece.mode='car';piece.p.copy(piece.pivot);}
      piece.done=false;if(!live.includes(piece))live.push(piece);
      piece.rockPhase=0;piece.rockAmp=Math.min(.09,.03+.08*e.strength);
      // A hard hit (the car's speed changes by 2.5 m/s or more, the hit
      // Tools/contact.js counts and charges) buckles its front corner: the
      // batch's dented geometry (Tools/props.js setDented). Until a retry.
      if(e.strength>=2.5/6)piece.src.lod?.setDented?.(piece.src.id,true);
      return;
    }
    const at=toThree(e.x,e.y,0,_at),gy=world.frame(b.s,_f).z+.05;
    if(!b.down){
      // Hit but standing. Trees shed leaves; a lamp or a pole hit hard
      // leans and stays leaning; anything else instanced shudders.
      if((b.kind==='tree'||b.kind==='smalltree')&&puffs)puffs.burst('leaves',Math.round(10+40*e.strength),at.x,gy+2.5+Math.random(),at.z,0,0,0,1.6,gy);
      const lean=(b.kind==='lamp'||b.kind==='signal'||b.kind==='pole')&&e.strength>.3;
      if(b.src&&(lean||b.src.type!=='ranges')&&e.strength>.15){
        let piece=pieces.find(p=>p.b===b)||hide(b);if(!piece)return;
        piece.mode=lean?'lean':'shudder';piece.t=0;piece.p.copy(piece.pivot);piece.done=false;
        if(!lean)piece.q.identity();
        piece.axis.set(-e.vy,0,e.vx);
        // Leaning: away from the car, which pushed along its velocity at the contact.
        if(lean){piece.axis.set(e.x-b.x,0,e.y-b.y).applyAxisAngle(_up,Math.PI/2).negate();}
        if(piece.axis.lengthSq()<1e-6)piece.axis.set(1,0,0);piece.axis.normalize();
        piece.amp=Math.min(.12,.05*e.strength+.02);
        piece.lean=Math.max(piece.lean||0,Math.min(.38,.06+.3*e.strength));piece.angle=piece.angle||0;
        if(!live.includes(piece))live.push(piece);
      }
      if(lean&&puffs)puffs.burst('chips',6,at.x,gy+.3,at.z,0,1,0,1.5,gy);
      return;
    }
    // Already pulled out (a lamp that leaned, now down): carry on from where it is.
    let piece=pieces.find(p=>p.b===b);
    if(!piece){piece=hide(b);if(!piece)return;piece.p.copy(piece.pivot);piece.q.identity();piece.angle=0;}
    piece.mode=K.fall||'fly';piece.t=0;piece.done=false;
    toThree(e.vx,e.vy,e.vz,piece.v);
    const speed=Math.hypot(e.vx,e.vy);
    // Tip over along the direction it was pushed.
    piece.axis.set(e.vy,0,-e.vx);
    if(piece.axis.lengthSq()<1e-6)piece.axis.set(1,0,0);
    piece.axis.normalize();
    const mode=piece.mode;
    if(mode==='post'&&piece.src.type==='ranges'&&bendable(piece)){
      // A sign post bends at its foot and folds under the car; over 40 km/h its board tears off and flies.
      piece.mode='bend';piece.rate=3+speed*.6;piece.target=1.25+Math.random()*.3;piece.angle=0;
      piece.detach=speed>9;
      if(piece.detach){piece.bv.set(e.vx*.6,2+speed*.08,e.vy*.6);piece.bw.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).multiplyScalar(10+speed*.4);}
      if(puffs)puffs.burst('chips',4,at.x,gy+.2,at.z,e.vx*.2,.8,e.vy*.2,.8,gy);
    }
    else if(mode==='post'){piece.rate=2+speed*.9;piece.v.y=Math.min(4,1+speed*.25);}
    else if(mode==='snap'){piece.rate=3+speed*.6;piece.v.y=Math.min(3.5,1+speed*.18);
      if(puffs){puffs.burst('chips',14,at.x,gy+.4,at.z,e.vx*.3,1.5,e.vy*.3,1.5,gy);puffs.burst('dust',3,at.x,gy+.3,at.z,e.vx*.1,.3,e.vy*.1,.6,gy);}}
    else if(mode==='lamp'||mode==='tree'){piece.rate=Math.max(piece.rate||0,.4+speed*.08);piece.v.multiplyScalar(.15);piece.v.y=0;
      if(puffs){if(mode==='tree')puffs.burst('leaves',60,at.x,gy+2.5,at.z,e.vx*.2,0,e.vy*.2,2,gy);else puffs.burst('glass',10,at.x,gy+5,at.z,e.vx*.2,0,e.vy*.2,1.2,gy);
        puffs.burst('dust',4,at.x,gy+.3,at.z,0,.4,0,.8,gy);}}
    else if(mode==='fly'){piece.rate=3+speed;piece.v.y=1.5+speed*.3;piece.w.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).multiplyScalar(6+speed);}
    else if(mode==='flatten'){piece.rate=0;piece.v.multiplyScalar(.05);if(puffs)puffs.burst('leaves',25,at.x,gy+.8,at.z,e.vx*.15,.5,e.vy*.15,1.2,gy);}
    else if(mode==='panel'){piece.rate=1.5+speed*.3;piece.v.multiplyScalar(.2);piece.v.y=.5;if(puffs)puffs.burst('chips',6,at.x,gy+.6,at.z,e.vx*.2,1,e.vy*.2,1,gy);}
    else if(mode==='glass'){
      piece.rate=.6;piece.v.multiplyScalar(.04);shards.visible=true;
      if(puffs)puffs.burst('glass',40,at.x,gy+1.2,at.z,e.vx*.3,1,e.vy*.3,2.5,gy);
      // A burst of shards from the panes.
      for(let k=0;k<14;k++){
        const S=shardState[shardNext],idx=shardNext;shardNext=(shardNext+1)%SHARDS;
        S.p.set(piece.pivot.x+(Math.random()-.5)*3,piece.pivot.y+.4+Math.random()*1.6,piece.pivot.z+(Math.random()-.5)*1.5);
        S.v.set(e.vx*.4+(Math.random()-.5)*4,1+Math.random()*3,e.vy*.4+(Math.random()-.5)*4);
        S.q.setFromAxisAngle(_a.set(Math.random(),Math.random(),Math.random()).normalize(),Math.random()*6);
        S.w.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).multiplyScalar(14);
        S.life=6;S.ground=piece.ground+.01;S.idx=idx;
      }
    }
    if(!live.includes(piece)){
      if(live.length>=LIVE){const old=live.shift();old.done=true;}
      live.push(piece);
    }
  }
  function integrate(piece,dt){
    piece.t+=dt;
    const g=9.81;
    switch(piece.mode){
      case 'car':{
        const b=piece.b;
        toThree(b.x,b.y,piece.ground,piece.p);
        piece.rockPhase+=dt*11;piece.rockAmp*=Math.exp(-dt*2.2);
        _q.setFromAxisAngle(_a.set(0,1,0),-(b.yaw-b.yaw0));
        piece.q.setFromAxisAngle(_a.set(1,0,0),piece.rockAmp*Math.sin(piece.rockPhase)).premultiply(_q);
        // Its pivot is the car's own centre: rotate about it.
        piece.pivot.set(b.x0,piece.ground,b.y0);
        if(piece.rockAmp<.002&&!world.moving.includes(b))piece.done=true;
        break;
      }
      case 'bend':{
        piece.angle=Math.min(piece.target,piece.angle+piece.rate*dt);
        if(piece.detach&&!piece.landed){
          const B=piece.bend;
          piece.bv.y-=g*dt;piece.bp.addScaledVector(piece.bv,dt);
          const w=piece.bw.length();if(w>1e-4){_q.setFromAxisAngle(_a.copy(piece.bw).divideScalar(w),w*dt);piece.bq.premultiply(_q);}
          if(B.cy+piece.bp.y<.12){piece.bp.y=.12-B.cy;piece.bv.y=Math.abs(piece.bv.y)*.2;piece.bv.x*=.55;piece.bv.z*=.55;piece.bw.multiplyScalar(.5);
            if(Math.hypot(piece.bv.x,piece.bv.z)<.4&&piece.t>.3){piece.landed=true;
              // Lying flat where it came down, face up or down.
              _q.setFromUnitVectors(B.normal,_k.set(0,Math.random()<.5?1:-1,0));
              piece.bq.setFromAxisAngle(_up,Math.random()*6.28).multiply(_q);piece.bp.y=.03-B.cy;}}
        }
        bendPose(piece);
        if(piece.angle>=piece.target&&(!piece.detach||piece.landed||piece.t>8))piece.done=true;
        return;
      }
      case 'lean':{
        piece.angle+=(piece.lean-piece.angle)*(1-Math.exp(-dt*7));
        piece.q.setFromAxisAngle(piece.axis,piece.angle+piece.amp*Math.exp(-piece.t*4)*Math.sin(piece.t*22));
        if(piece.t>1.6){piece.q.setFromAxisAngle(piece.axis,piece.angle);piece.done=true;}
        break;
      }
      case 'shudder':{
        const a=piece.amp*Math.exp(-piece.t*4)*Math.sin(piece.t*24);
        piece.q.setFromAxisAngle(piece.axis,a);
        if(piece.t>1.2){piece.q.identity();piece.done=true;}
        break;
      }
      case 'flatten':{
        piece.squash=Math.max(.22,1-piece.t*3.5);
        piece.q.setFromAxisAngle(piece.axis,Math.min(.5,piece.t*2));
        if(piece.t>.3)piece.done=true;
        break;
      }
      case 'lamp':case 'tree':case 'panel':case 'glass':{
        // A rod falling about its foot: θ'' = 1.5 g / L sin θ, stopping flat.
        const L=Math.max(1,piece.height),most=piece.mode==='glass'?.35:Math.PI/2-.04;
        piece.rate+=1.5*g/L*Math.sin(Math.max(.05,piece.angle))*dt;
        piece.angle=Math.min(most,piece.angle+piece.rate*dt);
        piece.v.multiplyScalar(Math.exp(-dt*3));
        piece.p.addScaledVector(piece.v,dt);
        piece.q.setFromAxisAngle(piece.axis,piece.angle);
        if(piece.angle>=most){piece.rate*=-.25;if(Math.abs(piece.rate)<.3)piece.done=true;}
        break;
      }
      default:{
        // Thrown: ballistic with a tumble, bouncing and sliding to rest.
        piece.v.y-=g*dt;
        piece.p.addScaledVector(piece.v,dt);
        if(piece.mode==='post'||piece.mode==='snap'){
          piece.angle=Math.min(Math.PI/2,piece.angle+piece.rate*dt);
          piece.q.setFromAxisAngle(piece.axis,piece.angle);
        }else{
          const w=piece.w.length();
          if(w>1e-4){_q.setFromAxisAngle(_a.copy(piece.w).divideScalar(w),w*dt);piece.q.premultiply(_q);}
        }
        const floor=piece.ground+.05;
        if(piece.p.y<floor){
          piece.p.y=floor;
          if(piece.v.y<0)piece.v.y*=-.25;
          piece.v.x*=Math.exp(-dt*6);piece.v.z*=Math.exp(-dt*6);piece.w.multiplyScalar(Math.exp(-dt*5));
          if((piece.mode==='post'||piece.mode==='snap')&&piece.angle>=Math.PI/2)piece.rate=0;
          if(Math.hypot(piece.v.x,piece.v.z)<.15&&Math.abs(piece.v.y)<.4&&piece.t>.4){piece.done=true;if(piece.mode!=='post'&&piece.mode!=='snap')piece.w.set(0,0,0);}
        }
        if(piece.t>8)piece.done=true;
      }
    }
    setPose(piece);
  }
  function restore(){
    for(const piece of pieces){
      piece.src.lod?.setDented?.(piece.src.id,false);
      for(const s of piece.saved){
        if(s[0].isBufferAttribute){const [pos,v0,arr]=s;pos.array.set(arr,v0*3);pos.clearUpdateRanges?.();pos.addUpdateRange(v0*3,arr.length);pos.needsUpdate=true;}
        else{const [mesh,k,m]=s;mesh.setMatrixAt(k,m);if(mesh.isInstancedMesh)mesh.instanceMatrix.needsUpdate=true;}
      }
      for(const mesh of piece.copies){mesh.visible=false;mesh.geometry.setDrawRange(0,0);}
    }
    pieces.length=0;live.length=0;
    for(const pool of pools.values())for(const slot of pool.slots)slot.piece=null;
    for(let k=0;k<SHARDS;k++){shardState[k].life=0;shards.setMatrixAt(k,ZERO);}
    shards.instanceMatrix.needsUpdate=true;shards.visible=false;
    for(const [pos,saved] of dents.reverse()){const A=pos.array;for(let k=0;k<saved.length;k+=4){const v=saved[k];A[v*3]=saved[k+1];A[v*3+1]=saved[k+2];A[v*3+2]=saved[k+3];}pos.clearUpdateRanges();pos.needsUpdate=true;}
    dents.length=0;decals.count=decalCount=decalNext=0;
    markSerial=world.markSerial||0;
    puffs?.reset();
  }
  let frames=0;
  function update(dt,p){
    if(++frames===3){
      // Uploaded on the first drawn frame (warm): from now on only pieces in use are drawn.
      for(const pool of pools.values())for(const slot of pool.slots)if(!slot.piece)slot.mesh.visible=false;
      shards.visible=false;
    }
    elapsed+=dt;
    if(!settledFlora&&elapsed>0){
      // Plants the flora hid on its first frame (settleFlora) are not there to hit.
      for(const b of world.bodies)if(b.src?.type==='flora'&&b.src.plant?.hidden)b.gone=b.down=true;
      settledFlora=true;
    }
    if((world.resetSerial??0)!==resetSerial){
      resetSerial=world.resetSerial;
      restore();
      // Physics can already have queued hits for this run before its first draw.
      serial=world.eventSerial-world.eventCount;
    }
    // New events from the contact world (it keeps the last 64).
    const first=Math.max(serial+1,world.eventSerial-world.events.length+1);
    for(let id=first;id<=world.eventSerial;id++){
      const e=world.events[(id-1)%world.events.length];
      if(e.id===id)start(e);
    }
    serial=world.eventSerial;
    marksUpdate(p);impacts(p);
    puffs?.update(dt);
    if(!dt)return;
    const h=Math.min(dt,.05);
    for(let j=live.length-1;j>=0;j--){
      const piece=live[j];
      integrate(piece,h);
      if(piece.done)live.splice(j,1);
    }
    let any=false;
    for(let k=0;k<SHARDS;k++){
      const S=shardState[k];if(S.life<=0)continue;
      any=true;S.life-=h;
      S.v.y-=9.81*h;S.p.addScaledVector(S.v,h);
      if(S.p.y<S.ground){S.p.y=S.ground;S.v.multiplyScalar(.3);S.v.y=Math.abs(S.v.y)*.2;S.w.multiplyScalar(.5);}
      const w=S.w.length();if(w>1e-3){_q.setFromAxisAngle(_a.copy(S.w).divideScalar(w),w*h);S.q.premultiply(_q);}
      // Shards stay on the ground for the run; only the airborne ones move.
      if(S.life<=0)S.life=0;
      _m.compose(S.p,S.q,_s.set(1,1,1));shards.setMatrixAt(k,_m);
    }
    if(any)shards.instanceMatrix.needsUpdate=true;
  }
  // Upload every pool buffer now (drawn once with nothing in it).
  function warm(renderer,camera){
    for(const pool of pools.values())for(const slot of pool.slots)slot.mesh.visible=true;
    decals.count=1;renderer.compile(group,camera);decals.count=0;puffs?.warm(renderer,camera);
  }
  return {update,warm,group,get live(){return live.length;},get pieces(){return pieces.length;},restore};
}

// The marks' atlas (four 128 px cells): scrape, kerb rubber, tyre marks, a stain.
function drawAtlas(){
  if(typeof document==='undefined')return null;
  const cv=document.createElement('canvas');cv.width=512;cv.height=128;
  const x=cv.getContext('2d');
  let seed=5;const r=()=>(seed=(seed*16807)%2147483647)/2147483647;
  x.clearRect(0,0,512,128);
  const fade=(x0,fn)=>{x.save();x.beginPath();x.rect(x0,0,128,128);x.clip();fn();x.restore();};
  // 0: scrape: black rubber and paint smears with pale gouges along it.
  fade(0,()=>{
    for(let k=0;k<26;k++){const y=20+r()*88,l=40+r()*80,x0=4+r()*(124-l);
      x.strokeStyle=`rgba(${r()<.65?'18,18,20':'205,205,200'},${.35+.5*r()})`;x.lineWidth=1+r()*5;
      x.beginPath();x.moveTo(x0,y);x.lineTo(x0+l,y+(r()-.5)*6);x.stroke();}
  });
  // 1: rubber on a kerb face.
  fade(128,()=>{for(let k=0;k<14;k++){const y=10+r()*108,l=60+r()*60,x0=128+r()*(128-l);
    x.strokeStyle=`rgba(12,12,12,${.4+.4*r()})`;x.lineWidth=4+r()*10;x.beginPath();x.moveTo(x0,y);x.lineTo(x0+l,y);x.stroke();}});
  // 2: a tyre mark (along v), dark with tread.
  fade(256,()=>{const g=x.createLinearGradient(256,0,384,0);g.addColorStop(0,'rgba(10,10,10,0)');g.addColorStop(.2,'rgba(10,10,10,.75)');
    g.addColorStop(.8,'rgba(10,10,10,.75)');g.addColorStop(1,'rgba(10,10,10,0)');x.fillStyle=g;x.fillRect(256,0,128,128);
    x.fillStyle='rgba(0,0,0,.25)';for(let k=0;k<10;k++)x.fillRect(266,k*13,108,5);
    const v=x.createLinearGradient(0,0,0,128);v.addColorStop(0,'rgba(0,0,0,1)');v.addColorStop(.15,'rgba(0,0,0,0)');x.globalCompositeOperation='destination-out';x.fillStyle=v;x.fillRect(256,0,128,128);x.globalCompositeOperation='source-over';});
  // 3: a stain: a dark irregular pool.
  fade(384,()=>{for(let k=0;k<9;k++){const cx=448+(r()-.5)*40,cy=64+(r()-.5)*40,rad=14+r()*26;
    const g=x.createRadialGradient(cx,cy,0,cx,cy,rad);g.addColorStop(0,'rgba(8,8,6,.8)');g.addColorStop(.7,'rgba(10,9,6,.6)');g.addColorStop(1,'rgba(10,9,6,0)');
    x.fillStyle=g;x.beginPath();x.arc(cx,cy,rad,0,7);x.fill();}});
  const t=new T.CanvasTexture(cv);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
  return t;
}

// #colliders: every body near the car drawn over the scene (yellow gives
// way, red is solid, blue moves, green is a trunk), kerb faces (white),
// banks (orange), rails (red), islands (cyan). Rebuilt every 120 m.
export function colliderView(scene,world){
  const geo=new T.BufferGeometry();
  const mat=new T.LineBasicMaterial({vertexColors:true,depthTest:false,transparent:true,opacity:.9});
  const lines=new T.LineSegments(geo,mat);
  lines.name='Collider view';lines.renderOrder=20;lines.frustumCulled=false;lines.userData.cull=false;
  scene.add(lines);
  let built=-1e9;
  const colour=b=>b.dynamic?[.2,.5,1]:b.kind==='tree'||b.kind==='smalltree'||b.kind==='shrub'?[.2,1,.3]:b.breakJ<Infinity?[1,.85,.1]:[1,.2,.15];
  function build(s0){
    const p=[],c=[],R=200,f={x:0,y:0,z:0,tx:0,ty:0,w:0,i:0,t:0};
    const seg=(a,b,col)=>{p.push(...a,...b);c.push(...col,...col);};
    const at=(x,y,z)=>[x,z,y];
    for(const b of world.bodies){
      if(Math.abs(b.s-s0)>R||b.down)continue;
      world.frame(b.s,f);
      const z0=f.z+.08,z1=f.z+1.1,col=colour(b);
      const ring=[];
      if(b.box){for(const [a,d] of [[-1,-1],[1,-1],[1,1],[-1,1]])ring.push([b.x+a*b.hl*b.c-d*b.hw*b.sn,b.y+a*b.hl*b.sn+d*b.hw*b.c]);}
      else for(let k=0;k<10;k++){const a=k*Math.PI/5;ring.push([b.x+b.r*Math.cos(a),b.y+b.r*Math.sin(a)]);}
      for(let k=0;k<ring.length;k++){
        const a=ring[k],d=ring[(k+1)%ring.length];
        seg(at(a[0],a[1],z0),at(d[0],d[1],z0),col);seg(at(a[0],a[1],z1),at(d[0],d[1],z1),col);
        if(b.box||k%5===0)seg(at(a[0],a[1],z0),at(a[0],a[1],z1),col);
      }
    }
    for(const b of world.islands){
      if(Math.abs(b.s-s0)>R)continue;
      world.frame(b.s,f);const z=f.z+.16,ring=[];
      for(const [a,d] of [[-1,-1],[1,-1],[1,1],[-1,1]])ring.push([b.x+a*b.hl*b.c-d*b.hw*b.sn,b.y+a*b.hl*b.sn+d*b.hw*b.c]);
      for(let k=0;k<4;k++){const a=ring[k],d=ring[(k+1)%4];seg(at(a[0],a[1],z),at(d[0],d[1],z),[.2,.9,1]);}
    }
    // Kerb faces and the boundary, per side, every station.
    const step=world.step2;
    for(let s=Math.max(0,s0-R);s<Math.min(world.length-step,s0+R);s+=step){
      for(let k=0;k<2;k++){
        const side=k?1:-1,i=world.index(s),j=world.index(s+step);
        const A=world.frame(s,{...f}),B=world.frame(s+step,{...f});
        const pt=(F,u,h)=>at(F.x-F.ty*side*u,F.y+F.tx*side*u,F.z+h);
        if(world.kerbH[k][i]>.015){
          seg(pt(A,world.W[i],world.kerbH[k][i]),pt(B,world.W[j],world.kerbH[k][j]),[1,1,1]);
          seg(pt(A,world.W[i]+world.kerbW[k][i],world.kerbH[k][i]),pt(B,world.W[j]+world.kerbW[k][j],world.kerbH[k][j]),[.7,.7,.7]);
        }
        const rail=world.limitKind[k][i]===1,col=rail?[1,.1,.1]:[1,.55,.1];
        seg(pt(A,world.limit[k][i],rail?.6:.3),pt(B,world.limit[k][j],rail?.6:.3),col);
        seg(pt(A,world.limit[k][i],.05),pt(B,world.limit[k][j],.05),col);
      }
    }
    geo.setAttribute('position',new T.Float32BufferAttribute(p,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(c,3));
    built=s0;
  }
  return {update(s){if(Math.abs(s-built)>120)build(s);},lines};
}
