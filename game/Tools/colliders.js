// The course's collision world, gathered once at load from what the world
// modules place (each exports a small list; no mesh is scanned per frame):
//   Tools/course-road.js      kerb lines and heights, mouths, bays, guard rails
//                             (userData.courseRoad: rails, runs, railFace, bays, urban, mouths[].post,
//                             furniture.items from road-furniture.js)
//   Tools/course-terrain.js   the ground beyond the verge: where it gets steep is the bank
//   Tools/course-scenery.js   lamp posts, chevrons, bus stops and shelters, kiosks,
//                             building outlines (userData.scenery: placed, town)
//   Tools/course-dressing.js  walls, gabions, rock fall, boulders (userData.dressing.items)
//   Tools/props.js            parked cars, benches, bins, poles, umbrellas (the 'Props' LOD's items)
//   Tools/course-flora.js     trunks and shrubs (each flora LOD's plants)
//   Tools/course-street.js    audited street furniture (userData.street.solids: vertex ranges),
//                             its plants ('Street flora') and parked cars ('Street cars')
//   Tools/start-area.js       start and finish: barriers, tyres, fences, cones, tents (userData.startArea.items)
//   Tools/road-cape.js        the cape: our left rail, the open gore before the island nose,
//                             the rock spur with the arch over our roadway and the opposing tunnel
// Each body carries `src`, how Tools/debris.js hides it and animates a copy.
import {ContactWorld} from './contact.js';
import {groundAt} from './course-terrain.js';
import {VEHICLE_SIZES} from './props.js';
import {trunkContacts} from './course-flora.js';
import {capeField,capeLeftKerb} from './road-cape.js';
import {baked,current,OPPOSING_RANGE} from './road-real.js';
import {SLICE_RAIL,sliceMedian} from './road-joins.js';
import {frameAt} from './road-kit.js';
import {lotWalls} from './town-ground.js';
import {fixed} from './town-props.js';
import {bakedSteps} from './bake.js';
import {ISLAND,islandPieces,solidPlanSteps} from './solid-plan.js';
import {HALF,cliffSteps} from './cliffs.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
// Terrain surface codes (Tools/full-course.py) to contact surfaces.
const SURFACE_OF={0:'gravel',1:'paving',2:'paving',3:'sand',4:'sand',5:'sand',6:'gravel',10:'asphalt'};
const TREES={pine:.3,cypress:.18,olive:.24,date:.24,fan:.2,eucalyptus:.3,tamarisk:.11};
const SHRUBS=new Set(['oleander','lentisk','bougainvillea','cushion','garrigue']);
// Bikes are narrow: only the bars reach the width they are parked by.
const BIKE={scooter:.2,motorcycle:.24};
// Props models (Tools/props.js) to kinds and footprints [half length, half width] or radius.
const PROP={bench:['bench',[.92,.3]],bin:['bin',.25],pole:['pole',.14],transformer:['pole',.3],
  umbrella:['umbrella',.06],strawUmbrella:['umbrella',.08],scooter:['bin',[.9,.3]]};
// A bare face has no thickness of its own.
const THIN=.08;
const REACH=16;   // roadside things further than this beyond the asphalt are left out
const TOWN_REACH=u=>u<0?58:180;   // a car is put back 55 m inland (coast.js); toward the sea only the water stops it

// Art/scene.py road(), checked against Galvanised_steel in the fitted GLB.
// Stations include the end plates and the low part of each sloping beam.
// A 2 m nearest-cell lookup would turn each bank taper into a series of
// vertical faces. Keep the actual breakpoints for the car's corner queries.
function fitSliceRail(world,slice){
  const {from,to}=SLICE_RAIL;
  const start=world.index(from-12),end=world.index(to+14);
  const L=world.limit[1],step=world.step2;
  const crest=s=>7.17+sliceMedian(s,slice)-.064;
  const main=crest(1107),guard=6.91-.064;
  // [station, face, material of the following span]. Allow 35 mm for
  // roll and the difference between the road tangent and the steel chord.
  // Grade the bank into each end, including the short gravel opening.
  const points=[],margin=.035;
  const rail=(s,u)=>points.push([s,u-margin,1]);
  const bank=(s,u)=>points.push([s,u,0]);
  bank(start*step,L[start]);
  bank(from-5,L[world.index(from-5)]);
  rail(831.75,crest(from));
  rail(840,crest(840));
  // The second beam rises through body height inside the first one.
  // Ease into its 31 cm inset and hold it across the overlapping ends.
  rail(865,crest(865));
  rail(869,crest(870)-.31);
  rail(871,crest(870)-.31);
  rail(875,crest(875));
  rail(894,main);
  bank(1107,main-margin);
  bank(1112,L[world.index(1112)]);
  bank(1114,L[world.index(1114)]);
  rail(1118.75,main);
  bank(1283.25,main-margin);
  bank(1286.5,main+.22);
  rail(1291.75,guard);
  bank(1296.25,guard-margin);
  bank(1298.5,guard+.10);
  rail(1300.75,guard-.016); // end plate inside the W profile
  rail(1305,guard);
  // Flared return, sampled at the exported beam rows either side of
  // each bend (Art/scene.py barrier).
  rail(1307,6.869);
  rail(1313,7.021);
  rail(1315,7.145);
  rail(1333,8.543);
  rail(1335,8.627);
  bank(1352,8.418-margin);
  bank(1360,L[world.index(1360)]);
  bank(end*step,L[end]);

  world.sliceRail=points;
  for(let i=start;i<=end;i++){
    const s=i*step;
    L[i]=world.sliceLimit(s);
    world.limitKind[1][i]=world.sideKind;
    // Include the adjacent half-cells where a steel tip can be hit.
    world.fixedRail[i]=1;
    // The paved strip continues across the openings. A tyre dropping
    // into the terrain sample behind it would be trapped by the kerb as
    // the rail narrows. Blend back to terrain beyond both approaches.
    const blend=smooth(Math.min(i-start,end-i)*step/6);
    const verge=world.verge[1];
    verge[i]+=blend*Math.max(0,world.kerbH[1][i]-verge[i]);
  }
}

export function courseColliders(road,course,options){for(const steps=courseColliderSteps(road,course,options);;){const r=steps.next();if(r.done)return r.value;}}
// In steps for the load's 8 ms slices (play.js runSliced).
export function* courseColliderSteps(road,course,{reach=REACH}={}){
  const t0=typeof performance!=='undefined'?performance.now():0;
  const points=course.points,slice=course.slice;
  const CR=road.userData.courseRoad||{};
  const urban=CR.urban||(s=>s<1208||s>=3964&&s<5545);
  const world=new ContactWorld(points,{urban,shore:course.shore});
  const n=world.n,step=world.step2;
  const meshes=new Map();
  road.traverse(o=>{if(o.isMesh&&o.name)meshes.set(o.name,o);});
  const counts={};
  const add=(kind,x,y,o,far=reach)=>{
    const f=world.project(x,y,o.s??world.nearest(x,y),{s:0,u:0});
    if(Math.abs(f.u)>world.W[world.index(f.s)]+(typeof far==='function'?far(f.u):far))return null;
    counts[kind]=(counts[kind]||0)+1;
    return world.add(kind,x,y,{...o,s:f.s});
  };
  const at=(s,u)=>{const f=world.frame(s);return [f.x-f.ty*u,f.y+f.tx*u,Math.atan2(f.ty,f.tx)];};

  // ------------------------------------------------ kerbs, verges, banks, rails
  const P={x:0,y:0};
  for(let i=0;i<n;i++){
    if(i%128===127)yield;
    const s=i*step;
    for(let k=0;k<2;k++){
      const side=k?1:-1,w=world.W[i];
      // Kerb height, dropped and narrowed into the slice's rolled margin (course-road.js profile).
      const near=slice?Math.min(Math.abs(s-slice[0]),Math.abs(s-slice[1])):Infinity;
      const j=smooth(1-near/14);
      let h=(urban(s)?.105:.035)*(1-j);
      if(slice&&s>slice[0]&&s<slice[1])h=.03;
      world.kerbH[k][i]=h;world.kerbW[k][i]=.48-.33*j;
      // The ground beyond: what the terrain says it is, a metre and a half out.
      const [x,y]=at(s,side*(w+1.5)),surface={code:0};
      const ground=groundAt(x,y,surface);
      // Its height against the road: a pavement can stand level with the kerb top.
      if(ground>-.5)world.verge[k][i]=clamp(ground-points[i][2]+(surface.code===1?.03:0),-.3,Math.max(h,.0)+.02);
      world.surface[k][i]=['asphalt','kerb','paving','gravel','sand','grass'].indexOf(SURFACE_OF[surface.code]??'gravel');
      // The bank: march out until the ground leaves the road's level.
      const top=points[i][2],town=s>=3964&&s<5545;
      let L=w+.48,most=w+.48+(town?9:8);
      for(let u=w+.98;u<=most;u+=.5){
        const [gx,gy]=at(s,side*u),g=groundAt(gx,gy);
        if(!(g>-.5)||Math.abs(g-(top-.09))>.55)break;
        L=u;
      }
      if(k===1&&course.shore?.[i]>0)L=Math.min(L,Math.max(w+1.1,course.shore[i]-1));
      world.limit[k][i]=Math.max(w+.48+.6,L);
      world.limitKind[k][i]=0;
    }
  }
  // Junction mouths and bus bays: no kerb, flat out to the side road.
  for(const m of CR.mouths||[])for(let s=m.from;s<=m.to;s+=step){
    const i=world.index(s),k=m.side>0?1:0;
    world.kerbH[k][i]=0;world.verge[k][i]=0;world.surface[k][i]=0;
    // The side road is at road level, so the bank march above already runs up it.
  }
  for(const b of CR.bays||[])for(let s=b.k0;s<=b.k1;s+=step){
    const i=world.index(s),k=b.side>0?1:0;
    world.kerbH[k][i]=0;world.verge[k][i]=0;world.surface[k][i]=0;
  }
  world.smoothBanks();
  // Guard rails: the rail face, where the beam stands full height.
  for(const run of CR.runs||[]){
    const [lo,hi]=run;
    for(let s=Math.ceil((lo+1.5)/step)*step;s<=hi-1.5;s+=step){
      const i=world.index(s);
      world.limit[1][i]=CR.railFace?CR.railFace(s,run):world.W[i]+.36;
      world.limitKind[1][i]=1;
    }
  }
  if(slice)fitSliceRail(world,slice);
  // Mouths stay open across the rails' gaps (course-road.js cuts them).
  capeSolids(world,CR,counts,reach);

  // ------------------------------------------------ first-draft scenery (course-scenery.js)
  const SC=road.userData.scenery;
  const M=new Float32Array(16);
  for(const rec of SC?.placed||[]){
    const parts=rec.parts.filter(p=>p[2]);
    if(!parts.length)continue;
    // Retired by the dressing (Tools/course-dressing.js retireScenery): collapsed instances.
    M.set(parts[0][2].instanceMatrix.array.subarray(parts[0][1]*16,parts[0][1]*16+16));
    if(Math.abs(M[0])+Math.abs(M[5])+Math.abs(M[10])<1e-6)continue;
    const src={type:'inst',parts:parts.map(p=>[p[2],p[1]])};
    const o={s:rec.s,src};
    if(rec.kind==='lamp')add('lamp',rec.x,rec.z,{...o,r:.15});
    else if(rec.kind==='chevron')add('chevron',rec.x,rec.z,{...o,r:.05});
    else if(rec.kind==='busstop')add('busstop',rec.x,rec.z,{...o,r:.06});
    else if(rec.kind==='shelter')add('shelter',rec.x,rec.z,{...o,yaw:rec.yaw,hl:1.92,hw:.95});
    else if(rec.kind==='kiosk')add('kiosk',rec.x,rec.z,{...o,yaw:rec.yaw,hl:2.15,hw:1.6});
    else if(rec.kind==='wall')add('wall',rec.x,rec.z,{...o,yaw:rec.yaw,hl:2.05,hw:.3});
    else if(rec.kind==='rock'){
      // Boulders: the first part's footprint.
      const sx=Math.hypot(M[0],M[1],M[2]),sz=Math.hypot(M[8],M[9],M[10]);
      add('rock',M[12],M[14],{s:rec.s,r:Math.max(.3,.8*Math.min(sx,sz))});
    }
  }
  // Straight walls in pieces of at most 6 m seamed end to end, so a long
  // wall running away from the road keeps the part a car can reach, and none
  // ever stands on the road or its first metre of shoulder. from, to: what is
  // drawn either side of the line, along its left normal.
  const wallRun=(kind,x0,z0,x1,z1,from,to,h)=>{
    const len=Math.hypot(x1-x0,z1-z0);if(len<.2)return;
    if(to-from<THIN){const m=(from+to)/2;from=m-THIN/2;to=m+THIN/2;}
    const m=Math.max(1,Math.ceil(len/6)),yaw=Math.atan2(z1-z0,x1-x0),hw=(to-from)/2,off=(from+to)/2;
    const ox=-(z1-z0)/len*off,oz=(x1-x0)/len*off;
    let last=null;
    for(let k=0;k<m;k++){
      const at=t=>[x0+(x1-x0)*t+ox,z0+(z1-z0)*t+oz];
      const [x,z]=at((k+.5)/m),s=world.nearest(x,z);
      const clear=[0,.25,.5,.75,1].map(t=>(k+t)/m).every(t=>{
        const f=world.project(...at(t),s,{s:0,u:0});return Math.abs(f.u)>world.W[world.index(f.s)]+1.1+hw;});
      const b=clear?add(kind,x,z,{yaw,hl:len/m/2,hw,h,run:true,s},TOWN_REACH):null;
      if(b&&last){last.seam|=2;b.seam|=1;}
      last=b;
    }
  };
  // Town building outlines (course-town.js via course-scenery.js): their walls,
  // half a metre inwards from the drawn face.
  for(const {outline:o} of SC?.town?.buildings||[])if(o?.length>2){
    let area=0;o.forEach((a,j)=>{const c=o[(j+1)%o.length];area+=a[0]*c[1]-c[0]*a[1];});
    o.forEach((a,j)=>{const c=o[(j+1)%o.length];wallRun('building',a[0],a[1],c[0],c[1],...area>0?[0,.5]:[-.5,0]);});
  }
  // Town lot walls, gates, terrace faces and bank feet (Tools/town-ground.js
  // lotWalls; driving review 4: the car climbed the kerb at 4126 m and was
  // drawn through the parapet beyond the pavement).
  for(const [x0,z0,x1,z1,h,from=0,to=0] of lotWalls)if(h>=.4)wallRun('wall',x0,z0,x1,z1,from,to,h);
  // One thing made of several shapes stands and falls as one.
  const together=list=>{const all=list.filter(Boolean);if(all.length>1)for(const b of all)b.group=all;return all;};
  // What the town's own models draw (Tools/town-props.js fixed). Tables tip over;
  // the people standing about do not (nobody is driven through).
  const own=new Set();
  for(const t of fixed){
    if(t.y-groundAt(t.x,t.z)>1.2)continue;   // up on a balcony or a deck, over the car: nothing on the ground below
    const s=world.nearest(t.x,t.z),f=world.project(t.x,t.z,s,{s:0,u:0}),w=world.W[world.index(f.s)]+1.1;
    if(Math.abs(f.u)<=w+.3)continue;
    for(const b of together(t.shapes.map(([l,a,p,q])=>{
      const x=t.x+l*t.c-a*t.s,z=t.z+l*t.s+a*t.c;
      return add(t.kind,x,z,q===undefined?{r:p,s,h:t.h}:{yaw:Math.atan2(t.s,t.c),hl:p,hw:q,s,h:t.h},TOWN_REACH);
    })))own.add(b);
  }

  // ------------------------------------------------ start and finish (start-area.js)
  // Water barriers slide, tyre walls stand; cones, fences, the timing kit and the
  // marshals' tents go down, with their debris sources.
  for(const it of road.userData.startArea?.items||[])
    if(it.src?.type!=='ranges')add(it.kind,it.x,it.z,{r:it.r||0,yaw:it.yaw||0,hl:it.hl||0,hw:it.hw||0,src:it.src||null});

  // ------------------------------------------------ props (props.js 'Props' LOD)
  // The dressing's 'Props' and the audited street's 'Street cars' (Tools/course-street.js parkCars).
  for(const props of road.children.filter(c=>c.items&&c.near&&c.far))props.items.forEach((it,id)=>{
    const src={type:'batch',meshes:[props.near,props.far],id,lod:props};
    const size=VEHICLE_SIZES[it.model];
    if(size){add('car',it.x,it.z,{yaw:it.yaw??0,hl:size.length/2,hw:BIKE[it.model]??size.width/2,src});return;}
    const p=PROP[it.model];if(!p)return;
    if(Array.isArray(p[1]))add(p[0],it.x,it.z,{yaw:it.yaw??0,hl:p[1][0],hw:p[1][1],src});
    else add(p[0],it.x,it.z,{r:p[1],src});
  });

  // ------------------------------------------------ flora: trunks and shrubs
  for(const lod of road.children)if(lod.plants){
    let n=0;
    for(const p of lod.plants){
      if(++n%1024===0)yield;
      if(p.hidden||p.cls===2||p.kind==='grass')continue;
      const src={type:'flora',refs:p.refs,plant:p};
      const scale=p.s??1;
      if(TREES[p.kind]!=null){
        // Each stem where a bumper meets it: a tamarisk has several.
        const stems=trunkContacts(p)??[{x:p.x,z:p.z,r:TREES[p.kind]*scale}],r=Math.max(...stems.map(t=>t.r));
        const small=p.kind==='tamarisk'||(p.r!=null&&p.r<1.6)||r<.12;
        together(stems.map(t=>add(small?'smalltree':'tree',t.x,t.z,{r:Math.max(.03,t.r),src})));
      }else if(SHRUBS.has(p.kind)||p.cls===1)add('shrub',p.x,p.z,{r:clamp((p.r??.8)*.45*scale,.25,.8),src});
    }
  }

  // ------------------------------------------------ islands (course-street.js)
  const ST=road.userData.street;
  yield;
  const meshNamed=name=>meshes.get(name);
  for(const it of ST?.solids||[])if(ISLAND.has(it.type)){
    // A raised island: ground the wheels climb, in 2 m pieces.
    const mesh=meshNamed('Street furniture '+it.chunk);if(!mesh)continue;
    const pieces=islandPieces(mesh,it,world);
    for(const f of pieces)if(f.hw<4)world.island(f.x,f.y,f.yaw,f.hl,f.hw,.15);
    counts.island=(counts.island||0)+pieces.length;
  }

  // Two-sided finite beams. A car behind one can drive along its back
  // and rejoin through a gap. The sampled limits remain for route queries.
  world.terrain=road.userData.driveGround??groundAt;
  world.shore=course.shore;
  for(const beams of [CR.beams,ST?.beams])for(const beam of beams||[])world.addRail(...beam);
  if(world.sliceRail){
    const point=s=>{
      const u=world.sliceLimit(s)+.06,f=world.frame(s);
      return [f.x-u*f.ty,f.z,f.y+u*f.tx];
    };
    for(let i=1;i<world.sliceRail.length;i++){
      const [lo,,steel]=world.sliceRail[i-1],hi=world.sliceRail[i][0];
      if(steel)for(let a=lo;a<hi;a+=2){
        const b=Math.min(a+2,hi);
        world.addRail(a,b,point(a),point(b));
      }
    }
  }

  yield;
  // ------------------------------------------------ everything else that is drawn
  // Rock faces along the line where a bumper meets them, and street furniture,
  // posts, gates, gabions, stones: shapes fitted to the triangles. Worked out at
  // pack time (Tools/bake.js) in this same finished world.
  const cliffs=yield* bakedSteps('solid-cliffs',()=>cliffSteps(road,course,world),{float32:true});
  let face=null,last=null;
  for(const {run,x,y,yaw,hl,s} of cliffs){
    const b=world.add('rock',x,y,{yaw,hl,hw:HALF,s,run:true});counts.rock=(counts.rock||0)+1;
    if(run===face){last.seam|=2;b.seam|=1;}
    face=run;last=b;
  }
  yield;
  const rows=yield* bakedSteps('solid-plan',()=>solidRows(road,world,reach,own),{float32:true});
  for(let i=0;i<rows.length;){
    const {unit}=rows[i],list=[];
    let src=rows[i].src;
    if(src){const parts=src.map(([name,...r])=>[meshNamed(name),...r]);src=parts.every(p=>p[0])?{type:'ranges',parts}:null;}
    for(;i<rows.length&&rows[i].unit===unit;i++){
      const q=rows[i],b=add(q.kind,q.x,q.y,{yaw:q.yaw,hl:q.hl,hw:q.hw,r:q.r,h:q.h,run:q.seam>0,src:list.some(Boolean)?null:src},reach+4);
      if(b)b.seam=q.seam;
      list.push(b);
    }
    // Walls and rock never break: their pieces need no common fate.
    if(list[0]?.breakJ<Infinity)together(list);
  }

  yield;
  world.finish();
  world.counts=counts;
  world.buildMs=(typeof performance!=='undefined'?performance.now():0)-t0;
  return world;
}

// The fitted shapes as flat rows, which the pack-time bake stores by column.
function* solidRows(road,world,reach,own){
  // Already inside something: a rail's own posts, the parts of a listed wall.
  const cells=new Map(),key=(x,y)=>Math.floor(x/2)*131072+Math.floor(y/2);
  for(const b of world.bodies){
    if(b.kind==='shrub')continue;
    const r=b.reach+(own.has(b)?.4:.1);
    for(let x=Math.floor((b.x-r)/2)*2;x<=b.x+r;x+=2)for(let y=Math.floor((b.y-r)/2)*2;y<=b.y+r;y+=2){const k=key(x,y);let l=cells.get(k);if(!l)cells.set(k,l=[]);l.push(b);}
  }
  // What the town's list draws (a person's elbow, a chair leg) is that thing's,
  // a hand's breadth further.
  const solid=(x,y,town=false)=>(cells.get(key(x,y))??[]).some(b=>{
    const dx=x-b.x,dy=y-b.y,m=town&&own.has(b)?.35:.045;
    return b.box?Math.abs(dx*b.c+dy*b.sn)<b.hl+m&&Math.abs(-dx*b.sn+dy*b.c)<b.hw+m:dx*dx+dy*dy<(b.r+m)**2;
  });
  // The ground a car stands on there: the road's own level, easing into the
  // land over the first metres of the verge as Tools/coast.js does.
  const pr={s:0,u:0},ground=(x,y)=>{
    world.project(x,y,world.nearest(x,y),pr);
    const f=world.frame(pr.s),out=Math.abs(pr.u)-f.w,h=world.terrain(x,y);
    return h===-1?f.z:Math.max(0,f.z+(h-f.z)*clamp((out-.5)/2,0,1));
  };
  const rows=[];
  const units=yield* solidPlanSteps(road,world,ground,{reach,solid});
  units.forEach((u,unit)=>u.shapes.forEach((q,k)=>rows.push({unit,kind:u.kind,x:q.x,y:q.y,yaw:Math.atan2(q.s,q.c),hl:q.r?0:q.hl,hw:q.r?0:q.hw,r:q.r,h:q.h,seam:q.seam,src:k?null:u.src})));
  return rows;
}

// The cape (Tools/road-cape.js, 9290-9582). Content/Course.json carries our
// roadway there (centreline moved seaward, half width 3.75 m), so:
//  - our left rail from the island nose to the rejoin is the left boundary;
//  - before the nose and after the rejoin our left kerb is not drawn: the
//    asphalt runs on into the gore and the opposing roadway (no step);
//  - the limestone spur is solid wherever it stands at body height (0.3 to
//    1.5 m over the road): the arch's piers either side of our roadway, the
//    walls of the opposing roadway's tunnel and the rock faces. capeField
//    is the same field the rock mesh is polygonised from; the arch's void
//    is at least 5.2 m either side of our centre at roof height, so the
//    roadway (3.75 m and its kerb) under it is clear.
function capeSolids(world,CR,counts,reach){
  const frames=CR.frames;
  if(!frames||!CR.cape)return;
  const step=world.step2;
  for(const r of CR.rails||[]){
    if(r.cape!=='our left')continue;
    for(let s=Math.ceil((r.from+1.5)/step)*step;s<=r.to-1.5;s+=step){
      const i=world.index(s);
      world.limit[0][i]=world.W[i]+.36;world.limitKind[0][i]=1;
    }
    counts.capeRail=(counts.capeRail||0)+1;
  }
  const [A,B]=OPPOSING_RANGE.map(current);
  for(let s=Math.ceil(A/step)*step;s<=B;s+=step){
    const i=world.index(s);
    if(capeLeftKerb(frames,s))continue;
    world.kerbH[0][i]=0;world.verge[0][i]=0;world.surface[0][i]=0;
  }
  // The spur: 0.5 m stations by 0.25 m across, body-height samples.
  const S0=9420,S1=9556,du=.25,ds=.5,U0=-46,U1=14,H=[.3,.8,1.4];
  const nu=Math.round((U1-U0)/du);
  let prev=null,pieces=0;
  // Mid-height first: well clear of the rock (field over 1.5 m) needs no more samples.
  const solidAt=(s,u,cs)=>{const b=baked(s),v=capeField(b,u+cs,H[1]);
    return v<0||v<1.5&&(capeField(b,u+cs,H[0])<0||capeField(b,u+cs,H[2])<0);};
  for(let s=S0;s<=S1;s+=ds){
    const f=frameAt(frames,s),runs=[];
    let start=null;
    for(let j=0;j<=nu;j++){
      const u=U0+j*du,in_=j<nu&&solidAt(s,u,f.cs);
      if(in_&&start===null)start=u;
      if(!in_&&start!==null){runs.push([start-du/2,u-du/2]);start=null;}
    }
    const wf=world.frame(s);
    const cur=[];
    for(const [u0,u1] of runs){
      const u=(u0+u1)/2,x=wf.x-wf.ty*u,y=wf.y+wf.tx*u;
      const b=world.add('rock',x,y,{yaw:Math.atan2(wf.ty,wf.tx),hl:ds/2+.05,hw:(u1-u0)/2,s,run:true});
      // Ends that meet the neighbouring piece are seams (never push sideways).
      if(prev)for(const p of prev)if(p.u0<u1&&p.u1>u0){p.b.seam|=2;b.seam|=1;}
      cur.push({b,u0,u1});pieces++;
    }
    prev=cur;
  }
  counts.capeRock=pieces;
}
