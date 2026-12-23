// Which drawn things are solid and their shapes, fitted to their own triangles
// (Tools/solid-fit.js). Worked out at pack time in the finished world and
// shipped with the page (Tools/bake.js); Tools/colliders.js makes the bodies.
//
// A unit is one thing that stands or falls as a whole: {kind, src, shapes}.
// src [[mesh name, v0, v1, i0, i1], ...] is what goes down with it, null for
// what stays. Shapes: {x, y, yaw, hl, hw, r, h (top over the ground), seam}.
import {Matrix4,Vector3} from 'three';
import {CHUNK} from './road-kit.js';
import {Band,STEP,fitPlan,hullOf,piecesOf,seams} from './solid-fit.js';

// Street items (course-street.js) that are one thing each, and runs of things
// that stand apart (metres between them).
const POINT={sign_other:'sign',sign_warning:'sign',sign_stop:'sign',sign_direction:'sign',sign_speed:'sign',
  bus_stop:'busstop',lamp_post:'lamp',traffic_light:'signal',pedestrian_light:'signal',utility_pole:'pole',
  billboard:'pole',bus_shelter:'shelter',kiosk:'kiosk'};
const ROW={bollards:['bollard',.5],fence:['fence',1.6],median_fence:['fence',1.6],hedge:['shrub',1.5],wall:['wall',0],
  guard_rail:['barrier',0],median_barrier:['barrier',0],landmark_building:['building',0],shop_front:['building',0],
  gantry:['kiosk',1.5],pedestrian_bridge:['wall',1.5],petrol_station:['kiosk',1.5],beach_access:['bollard',.8],marina:['sign',.8]};
export const ISLAND=new Set(['median_island','median_kerb','median_planting']);
// 'other' items by what the words made of them.
function otherKind(it){
  const d=it.detail||'';
  if(it.side==='over')return ['pole',3];
  if(/shrine|iconostasi|kandylaki|memorial/i.test(d))return ['sign',1];
  if(/skips?\b/i.test(d))return ['kiosk',1.2];
  if(/wheelie bins?|\bbins?\b|recycling/i.test(d)&&!/kiosk|barrier/i.test(d))return ['bin',.9];
  if(/flag ?poles?|flagpoles?|flags? on poles/i.test(d))return ['sign',1];
  if(/planters?/i.test(d))return ['bollard',1];
  return ['kiosk',1.5];
}
// Meshes nobody lists piece by piece: the hand-modelled stretch, the gates, the
// route's end. The kind follows from the size: [plan length, top] in metres.
const steel=(l,top)=>top>5?'lamp':'sign';
const LOOSE={
  'Galvanised_steel':steel,'Timber_pole':()=>'pole','Project_board':()=>'sign','Bins':()=>'bin','Bin_trim':()=>'bin',
  'Apron_wall':()=>'wall','Median_limestone':(l,top)=>top>5?'lamp':'wall',
  'Road end barrier':(l,top)=>top>1.4?'sign':'barrier',
  'Start area flags':()=>'sign','Finish area flags':()=>'sign','Start area plastic':()=>'bin','Finish area plastic':()=>'bin',
  'Start area screens':()=>'sign','Finish area screens':()=>'sign',
  'START gantry':()=>'kiosk','FINISH gantry':()=>'kiosk','START gantry metal':()=>'kiosk',
  'Start area metal':()=>'sign','Finish area metal':()=>'sign','Start area print':()=>'sign','Finish area print':()=>'sign',
  'Shore_Limestone_Rocks':()=>'rock',
  'Dressing props':(l,top,rough)=>rough?'rock':top<1.4&&l<1.5?'bollard':'wall',
};
// Parts of other meshes that go down with a post of the modelled stretch.
const WITH=['Porcelain_diffuser','Speed_border','Speed_numerals','Warning_face'];
const SOFT=new Set(['sign','bollard','delineator','bin','lamp','pole','fence','chevron','kmpost','busstop']);
const EXACT={tol:.04},ROUGH={tol:.14},CLOSE={tol:.09};

const plain=new WeakMap();
function indexOf(mesh){
  const g=mesh.geometry;if(g.index)return g.index.array;
  if(!plain.has(g))plain.set(g,Uint32Array.from({length:g.attributes.position.count},(_,i)=>i));
  return plain.get(g);
}

// `solid(x, z)`: already inside a body. Yields between items.
export function* solidPlanSteps(road,world,ground,{reach=16,solid}={}){
  const meshes=new Map(),units=[],pr={s:0,u:0};
  road.traverse(o=>{if(o.isMesh&&o.name&&o.geometry&&!o.isBatchedMesh&&!o.isInstancedMesh)meshes.set(o.name,o);});
  const gap=(x,z)=>{
    world.project(x,z,world.nearest(x,z),pr);const f=world.frame(pr.s);
    // Round a tight bend the projection can land on the wrong leg.
    return Math.max(Math.abs(pr.u),Math.hypot(x-f.x,z-f.y)-1)-f.w;
  };
  const near=(x,z)=>gap(x,z)<=reach;
  const M=new Matrix4(),band=new Band(ground),P=[[0,0,0],[0,0,0],[0,0,0]];
  const cutOf=(mesh,tris)=>{
    const pos=mesh.geometry.attributes.position.array,idx=indexOf(mesh);
    band.clear();
    for(const t of tris){
      for(let k=0;k<3;k++){const v=idx[t+k]*3;P[k][0]=pos[v];P[k][1]=pos[v+1];P[k][2]=pos[v+2];}
      band.triangle(P[0],P[1],P[2]);
    }
    return band;
  };
  const range=(i0,i1)=>{const t=[];for(let i=i0;i<i1;i+=3)t.push(i);return t;};
  function shapes(list,fit){
    const out=[];
    for(const {segs,top} of list){
      if(top<STEP||!segs.length)continue;
      for(const f of fitPlan(segs,fit)){
        // Never thinner than a hand's breadth is needed for a car's corner to find it.
        out.push({x:f.x,y:f.y,c:f.c,s:f.s,hl:Math.max(.02,f.hl),hw:Math.max(.02,f.hw),r:f.r,h:top});
      }
    }
    return seams(out);
  }
  const unit=(kind,src,list,fit=EXACT)=>{const s=shapes(list,fit);if(s.length)units.push({kind,src,shapes:s});};
  const snapOf=b=>({segs:b.segs,top:b.top});

  // ---------------------------------------------- the audited street
  let n=0;
  for(const it of road.userData.street?.solids||[]){
    if(++n%4===0)yield;
    const mesh=meshes.get('Street furniture '+it.chunk);
    if(!mesh||it.type==='guard_rail'&&!/new jersey|concrete barrier|concrete parapet/i.test(it.detail))continue;
    const island=ISLAND.has(it.type);
    if(it.type==='median_planting'||!island&&!POINT[it.type]&&!ROW[it.type]&&it.type!=='other')continue;
    const name=mesh.name,pos=mesh.geometry.attributes.position.array,idx=indexOf(mesh);
    if(POINT[it.type]){
      const s=snapOf(cutOf(mesh,range(it.i0,it.i1)));
      const kind=POINT[it.type],solidKind=kind==='kiosk'?'building':kind;
      const wide=s.segs.length&&Math.hypot(...['0','1'].map(k=>Math.max(...s.segs.map(q=>Math.max(q[k],q[+k+2])))-Math.min(...s.segs.map(q=>Math.min(q[k],q[+k+2])))))>7;
      if(!wide){unit(kind,[[name,it.v0,it.v1,it.i0,it.i1]],[s]);continue;}
      for(const l of piecesOf(pos,idx,it.i0,it.i1)){cutOf(mesh,l);unit(solidKind==='building'||kind==='shelter'?'building':kind,null,[snapOf(band)]);}
      continue;
    }
    // An island is climbed (Tools/colliders.js); the signs and posts on it are not.
    let [kind,apart]=island?['sign',.5]:it.type==='other'?otherKind(it):ROW[it.type];
    if(it.type==='bollards'&&/flexible|delineator/i.test(it.detail||''))kind='delineator';
    if(!apart){
      // Faces that meet, or almost, are one wall however many quads it was drawn in.
      const parts=[];
      for(const l of piecesOf(pos,idx,it.i0,it.i1)){const s=snapOf(cutOf(mesh,l));if(s.top>=STEP&&s.segs.length)parts.push(s);}
      for(const g of closeBy(parts,.12))unit(kind,null,[joined(g)]);
      continue;
    }
    for(const [v0,v1,i0,i1] of group(atoms(idx,it.i0,it.i1),pos,apart)){
      const s=snapOf(cutOf(mesh,range(i0,i1)));
      if(!s.segs.length)continue;
      // The island's own kerb and deck are low however the land falls away beside them.
      if(island){let lo=Infinity,hi=-Infinity;for(let v=v0;v<v1;v++){const y=pos[v*3+1];if(y<lo)lo=y;if(y>hi)hi=y;}if(hi-lo<.5)continue;}
      let k=kind;
      if(it.type==='other'&&kind==='kiosk'){
        // Unnamed odds and ends: a thin one (a barrier arm's post, a rack) gives way.
        const h=hullOf(s.segs.flatMap(q=>[[q[0],q[1]],[q[2],q[3]]])),d=[0,1].map(a=>Math.max(...h.map(p=>p[a]))-Math.min(...h.map(p=>p[a])));
        if(Math.min(...d)<.3&&Math.max(...d)<2.6)k='sign';
      }
      unit(k,k==='wall'||k==='barrier'?null:[[name,v0,v1,i0,i1]],[s]);
    }
  }
  // ---------------------------------------------- the road's own small furniture
  const CR=road.userData.courseRoad||{};
  const own=(kind,chunk,ranges)=>{
    const src=ranges.map(([part,...r])=>[`Course ${part==='parts'?'edges':'signs'} ${chunk*CHUNK*2}`,...r]).filter(r=>meshes.has(r[0]));
    unit(kind,src,src.map(r=>snapOf(cutOf(meshes.get(r[0]),range(r[3],r[4])))));
  };
  for(const it of CR.furniture?.items||[])own(it.kind,it.chunk,it.ranges);
  for(const m of CR.mouths||[])if(m.post)own('sign',m.post.chunk,m.post.ranges);
  yield;
  // ---------------------------------------------- whatever else stands within reach
  const box=(mesh,l)=>{
    const pos=mesh.geometry.attributes.position.array,idx=indexOf(mesh),b=[1e9,1e9,1e9,-1e9,-1e9,-1e9];let v0=Infinity,v1=-1;
    for(const t of l)for(let k=0;k<3;k++){const v=idx[t+k];if(v<v0)v0=v;if(v>v1)v1=v;for(let a=0;a<3;a++){const q=pos[v*3+a];if(q<b[a])b[a]=q;if(q>b[a+3])b[a+3]=q;}}
    return {b,v0,v1:v1+1};
  };
  const touch=(a,b,d)=>a[0]<b[3]+d&&b[0]<a[3]+d&&a[1]<b[4]+d&&b[1]<a[4]+d&&a[2]<b[5]+d&&b[2]<a[5]+d;
  const extras=[];
  for(const w of WITH){const m=meshes.get(w);if(m)for(const l of piecesOf(m.geometry.attributes.position.array,indexOf(m),0,indexOf(m).length))extras.push({mesh:m,l,...box(m,l)});}
  for(const [name,mesh] of meshes){
    const kindOf=LOOSE[name.replace(/ [\d.]+$/,'')];
    if(!kindOf)continue;
    const pos=mesh.geometry.attributes.position.array,idx=indexOf(mesh);
    const all=piecesOf(pos,idx,0,idx.length,a=>{const x=pos[a*3],z=pos[a*3+2];return near(x,z);});
    yield;
    // Pieces that touch are one thing, but for a run.
    const things=[];
    for(const l of all){
      const q={mesh,l,...box(mesh,l)},long=Math.max(q.b[3]-q.b[0],q.b[5]-q.b[2])>4.5;
      if(long||!SOFT.has(kindOf(1,q.b[4]-q.b[1],false))){things.push({parts:[q],b:q.b,long});continue;}
      const hit=things.filter(t=>!t.long&&touch(t.b,q.b,.02));
      const t={parts:[q],b:q.b.slice(),long:false};
      for(const h of hit){t.parts.push(...h.parts);things.splice(things.indexOf(h),1);for(let a=0;a<3;a++){t.b[a]=Math.min(t.b[a],h.b[a]);t.b[a+3]=Math.max(t.b[a+3],h.b[a+3]);}}
      things.push(t);
    }
    for(const t of things){
      if(++n%8===0)yield;
      const list=t.parts.map(p=>snapOf(cutOf(p.mesh,p.l))).filter(s=>s.top>=STEP&&s.segs.length);
      // Under something solid already (a rail's own posts, a wall of the list).
      const open=list.map(s=>({top:s.top,segs:s.segs.filter(q=>!(solid(q[0],q[1])&&solid(q[2],q[3])&&solid((q[0]+q[2])/2,(q[1]+q[3])/2)))})).filter(s=>s.segs.length);
      if(!open.length)continue;
      const len=Math.max(t.b[3]-t.b[0],t.b[5]-t.b[2]),rough=/Rocks$/.test(name)||/^Dressing/.test(name)&&len>1&&!upright(t.parts[0]);
      const kind=kindOf(len,Math.max(...list.map(s=>s.top)),rough);
      let src=null;
      if(SOFT.has(kind)&&!t.long){
        const parts=[...t.parts,...extras.filter(e=>touch(t.b,e.b,.05))];
        // Only what lies in one run of the mesh can be taken out of it.
        if(parts.every(p=>p.mesh.geometry.index&&p.l[p.l.length-1]-p.l[0]===(p.l.length-1)*3))src=parts.map(p=>[p.mesh.name,p.v0,p.v1,p.l[0],p.l[p.l.length-1]+3]);
      }
      unit(kind,src,open,rough?ROUGH:EXACT);
    }
  }
  // ---------------------------------------------- the town's own models
  // Columns, stoops, gates and parapets nobody lists: the upright faces that
  // no wall of the town covers yet. These stay where they are when hit.
  const town=[];
  road.traverse(o=>{if(o.isMesh&&o.name==='Riviera buildings detail')town.push(o);});
  for(const mesh of town){
    const pos=mesh.geometry.attributes.position.array,idx=indexOf(mesh),{x:ox,y:oy,z:oz}=mesh.getWorldPosition(new Vector3());
    const all=piecesOf(pos,idx,0,idx.length,(a,b,c)=>{
      const [ax,ay,az,bx,by,bz,cx,cy,cz]=[a,b,c].flatMap(v=>[pos[v*3],pos[v*3+1],pos[v*3+2]]);
      const ux=bx-ax,uy=by-ay,uz=bz-az,vx=cx-ax,vy=cy-ay,vz=cz-az,ny=uz*vx-ux*vz;
      return Math.abs(ny)<.7*Math.hypot(uy*vz-uz*vy,ny,ux*vy-uy*vx)&&(near(ax+ox,az+oz)||near(bx+ox,bz+oz)||near(cx+ox,cz+oz));
    });
    yield;
    const parts=[];
    for(const l of all){
      if(++n%16===0)yield;
      band.clear();
      for(const t of l){
        for(let k=0;k<3;k++){const v=idx[t+k]*3;P[k][0]=pos[v]+ox;P[k][1]=pos[v+1]+oy;P[k][2]=pos[v+2]+oz;}
        band.triangle(P[0],P[1],P[2]);
      }
      if(band.top<.4)continue;
      const segs=band.segs.filter(q=>!(solid(q[0],q[1],true)&&solid(q[2],q[3],true)));
      if(segs.length)parts.push({top:band.top,segs});
    }
    // Bars a hand apart are one railing.
    for(const g of closeBy(parts,.18)){unit('wall',null,[joined(g)],g.length>1?CLOSE:EXACT);yield;}
  }
  // The hills' outcrops.
  const rocks=road.userData.relief,q=new Vector3();
  for(const o of rocks?.outcrops??[]){
    if(!near(o.x,o.z)&&gap(o.x,o.z)>reach+o.L/2)continue;
    const geo=rocks.nearGeometries[o.v],p=geo.attributes.position,i=geo.index,m=M.fromArray(o.matrix);
    band.clear();
    for(let t=0;t<i.count;t+=3){
      for(let k=0;k<3;k++){q.fromBufferAttribute(p,i.getX(t+k)).applyMatrix4(m);P[k][0]=q.x;P[k][1]=q.y;P[k][2]=q.z;}
      band.triangle(P[0],P[1],P[2]);
    }
    unit('rock',null,[snapOf(band)],ROUGH);
    yield;
  }
  return units;
}
// A raised island in 2 m pieces along the road, each the extent of its
// vertices there: ground the wheels climb, not a body.
export function islandPieces(mesh,it,world){
  const pos=mesh.geometry.attributes.position.array,out=[];
  for(const [v0,v1] of group(atoms(indexOf(mesh),it.i0,it.i1),pos,2.5)){
    let sx=0,sy=0;const n=v1-v0;
    for(let v=v0;v<v1;v++){sx+=pos[v*3];sy+=pos[v*3+2];}
    const cx=sx/n,cy=sy/n,pr=world.project(cx,cy,it.s,{s:0,u:0}),f=world.frame(pr.s);
    let a0=Infinity,a1=-Infinity,b0=Infinity,b1=-Infinity;
    for(let v=v0;v<v1;v++){
      const dx=pos[v*3]-cx,dy=pos[v*3+2]-cy,a=dx*f.tx+dy*f.ty,b=-dx*f.ty+dy*f.tx;
      a0=Math.min(a0,a);a1=Math.max(a1,a);b0=Math.min(b0,b);b1=Math.max(b1,b);
    }
    const ma=(a0+a1)/2,mb=(b0+b1)/2;
    out.push({x:cx+ma*f.tx-mb*f.ty,y:cy+ma*f.ty+mb*f.tx,yaw:Math.atan2(f.ty,f.tx),hl:Math.max(.04,(a1-a0)/2),hw:Math.max(.04,(b1-b0)/2)});
  }
  return out;
}
// Mostly upright or level faces: made, not rock.
function upright({mesh,l}){
  const p=mesh.geometry.attributes.position.array,i=indexOf(mesh);let good=0;
  for(const t of l){
    const [a,b,c]=[0,1,2].map(k=>i[t+k]*3),ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2],vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2];
    const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,q=Math.abs(ny)/(Math.hypot(nx,ny,nz)||1);
    if(q<.05||q>.97)good++;
  }
  return good>.8*l.length;
}
const joined=g=>({top:Math.max(...g.map(q=>q.top)),segs:g.flatMap(q=>q.segs)});
// Pieces with ends within `d` metres of each other, together.
function closeBy(parts,d){
  const up=parts.map((_,i)=>i),root=a=>{while(up[a]!==a)a=up[a]=up[up[a]];return a;},cells=new Map();
  parts.forEach(({segs},i)=>{
    for(const q of segs)for(const [x,y] of [[q[0],q[1]],[q[2],q[3]]]){
      const X=Math.floor(x/d),Y=Math.floor(y/d);
      for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
        const o=cells.get((X+a)*4194304+Y+b);
        if(o)for(const [j,u,v] of o)if(Math.hypot(u-x,v-y)<d){const r=root(i),t=root(j);if(r!==t)up[r]=t;}
      }
      const k=X*4194304+Y;let l=cells.get(k);if(!l)cells.set(k,l=[]);if(!l.some(e=>e[0]===i))l.push([i,x,y]);
    }
  });
  const out=new Map();parts.forEach((p,i)=>{const r=root(i);let l=out.get(r);if(!l)out.set(r,l=[]);l.push(p);});
  return [...out.values()];
}
// Vertex runs no triangle crosses: [v0, v1, i0, i1].
function atoms(idx,i0,i1){
  const out=[];
  let lo=-1,hi=-1,ia=i0;
  for(let t=i0;t<i1;t+=3){
    const a=idx[t],b=idx[t+1],c=idx[t+2],mn=Math.min(a,b,c),mx=Math.max(a,b,c);
    if(lo<0){lo=mn;hi=mx;ia=t;continue;}
    if(mn>hi){out.push([lo,hi+1,ia,t]);lo=mn;hi=mx;ia=t;}
    else hi=Math.max(hi,mx);
  }
  if(lo>=0)out.push([lo,hi+1,ia,i1]);
  return out;
}
// Merge atoms into pieces whose centres stay within `gap` of the piece's first.
function group(list,pos,gap){
  const out=[];
  let cur=null,cx=0,cy=0;
  for(const [v0,v1,i0,i1] of list){
    let sx=0,sy=0;
    for(let v=v0;v<v1;v++){sx+=pos[v*3];sy+=pos[v*3+2];}
    const ax=sx/(v1-v0),ay=sy/(v1-v0);
    if(cur&&Math.hypot(ax-cx,ay-cy)<gap){cur[1]=v1;cur[3]=i1;continue;}
    cur=[v0,v1,i0,i1];cx=ax;cy=ay;out.push(cur);
  }
  return out;
}
