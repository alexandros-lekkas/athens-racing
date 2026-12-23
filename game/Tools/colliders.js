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
import {trunkContact} from './course-flora.js';
import {STREET} from './course-street.js';
import {capeField,capeLeftKerb} from './road-cape.js';
import {baked,current,OPPOSING_RANGE} from './road-real.js';
import {SLICE_RAIL,sliceMedian} from './road-joins.js';
import {frameAt} from './road-kit.js';
import {lotWalls} from './town-ground.js';
import {standing} from './town-props.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
// Terrain surface codes (Tools/full-course.py) to contact surfaces.
const SURFACE_OF={0:'gravel',1:'paving',2:'paving',3:'sand',4:'sand',5:'sand',6:'gravel',10:'asphalt'};
const TREES={pine:.3,cypress:.18,olive:.24,date:.24,fan:.2,eucalyptus:.3,tamarisk:.11};
const SHRUBS=new Set(['oleander','lentisk','bougainvillea','cushion','garrigue']);
// Props models (Tools/props.js) to kinds and footprints [half length, half width] or radius.
const PROP={bench:['bench',[.92,.3]],bin:['bin',.25],pole:['pole',.14],transformer:['pole',.3],
  umbrella:['umbrella',.06],strawUmbrella:['umbrella',.08],scooter:['bin',[.9,.3]]};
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

  yield;
  // ------------------------------------------------ roadside furniture (course-road.js)
  const chunkMesh=(name,chunk)=>meshes.get(`Course ${name==='parts'?'edges':'signs'} ${chunk*512}`);
  const rangesSrc=(chunk,ranges)=>({type:'ranges',parts:ranges.map(([name,v0,v1,i0,i1])=>[chunkMesh(name,chunk),v0,v1,i0,i1]).filter(r=>r[0])});
  for(const it of CR.furniture?.items||[]){
    const [x,y]=at(it.s,it.u);
    const r={kmpost:.12,chevron:.04,sign:.04,delineator:.07}[it.kind]??.05;
    add(it.kind,x,y,{r,s:it.s,src:rangesSrc(it.chunk,it.ranges)});
  }
  for(const m of CR.mouths||[])if(m.post)add('sign',m.post.x,m.post.y,{r:.05,s:m.post.s,src:rangesSrc(m.post.chunk,m.post.ranges)});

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
  // Straight walls in pieces of at most 3 m seamed end to end, so a long
  // wall running away from the road keeps the part a car can reach, and none
  // ever stands on the road or its first metre of shoulder.
  const wallRun=(kind,x0,z0,x1,z1,hw,h)=>{
    const len=Math.hypot(x1-x0,z1-z0);if(len<.2)return;
    const m=Math.max(1,Math.ceil(len/3)),yaw=Math.atan2(z1-z0,x1-x0);
    let last=null;
    for(let k=0;k<m;k++){
      const at=t=>[x0+(x1-x0)*t,z0+(z1-z0)*t];
      const [x,z]=at((k+.5)/m),s=world.nearest(x,z);
      const clear=[k/m,(k+.5)/m,(k+1)/m].every(t=>{
        const f=world.project(...at(t),s,{s:0,u:0});return Math.abs(f.u)>world.W[world.index(f.s)]+1.1+hw;});
      const b=clear?add(kind,x,z,{yaw,hl:len/m/2,hw,h,run:true,s},TOWN_REACH):null;
      if(b&&last){last.seam|=2;b.seam|=1;}
      last=b;
    }
  };
  // Town building outlines (course-town.js via course-scenery.js): their walls.
  for(const {outline:o} of SC?.town?.buildings||[])
    if(o?.length>2)o.forEach((a,j)=>{const c=o[(j+1)%o.length];wallRun('building',a[0],a[1],c[0],c[1],.25);});
  // The 7330 venue gate (course-town.js venueGate, which took over the street's
  // landmark box): stepped piers and the closed ironwork, one wall along the
  // road, ±6.2 m on the town's axis through 7329-7331 and 0.6 m deep.
  const gate=SC?.town?.venueGate;
  if(gate){
    const a=points[Math.round(7329/step)],c=points[Math.round(7331/step)];
    const tx=c[0]-a[0],ty=c[1]-a[1],l=Math.hypot(tx,ty)||1;
    add('building',gate.x+ty/l*.1,gate.z-tx/l*.1,{yaw:Math.atan2(ty,tx),hl:6.2,hw:.6,s:7330});
  }

  // Town lot walls, gates, terrace faces and bank feet (Tools/town-ground.js
  // lotWalls; driving review 4: the car climbed the kerb at 4126 m and was
  // drawn through the parapet beyond the pavement).
  for(const [x0,z0,x1,z1,h] of lotWalls)if(h>=.4)wallRun('wall',x0,z0,x1,z1,.2,h);
  // Café tables tip over; the people standing about do not (nobody is driven through).
  for(const [x,z,r,kind,y] of standing){
    if(y-groundAt(x,z)>2)continue;   // up on a balcony, over the car: nothing on the ground below
    const s=world.nearest(x,z),f=world.project(x,z,s,{s:0,u:0});
    if(Math.abs(f.u)>world.W[world.index(f.s)]+1.1+r)add(kind,x,z,{r,s},TOWN_REACH);
  }

  // ------------------------------------------------ dressing (course-dressing.js)
  for(const [kind,x,z,r,,,,footprint] of road.userData.dressing?.items||[]){
    if(kind==='boulder'&&footprint!==undefined){
      if(footprint&&footprint.r>.05)add('rock',footprint.x,footprint.z,{r:footprint.r});
      continue;
    }
    if(kind==='rockfall'&&footprint){add('rock',x,z,footprint);continue;}
    if(kind==='gabion'||kind==='rockfall'||kind==='boulder')add('rock',x,z,{r:Math.max(.3,r*.9)});
    // The retaining wall's own rows (wallFaces, below) replace its posts.
    else if(kind==='wall'&&road.userData.wallFaces?.length)continue;
    else if(kind==='wall'||kind==='seawall')add('wall',x,z,{r:Math.max(.25,r)});
    else if(kind==='barrier'||kind==='barriers')add('barrier',x,z,{r:Math.max(.3,r*.8)});
    else if(['house','shed','barn','greenhouse','tank','cabin','tower','gazebo'].includes(kind))add('building',x,z,{r:r*.85});
  }

  // ------------------------------------------------ start and finish (start-area.js)
  // Water barriers slide, tyre walls stand; cones, fences, the timing kit and the
  // marshals' tents go down, with their debris sources.
  for(const it of road.userData.startArea?.items||[])
    add(it.kind,it.x,it.z,{r:it.r||0,yaw:it.yaw||0,hl:it.hl||0,hw:it.hw||0,src:it.src||null});

  // ------------------------------------------------ props (props.js 'Props' LOD)
  // The dressing's 'Props' and the audited street's 'Street cars' (Tools/course-street.js parkCars).
  for(const props of road.children.filter(c=>c.items&&c.near&&c.far))props.items.forEach((it,id)=>{
    const src={type:'batch',meshes:[props.near,props.far],id,lod:props};
    const size=VEHICLE_SIZES[it.model];
    if(size){add('car',it.x,it.z,{yaw:it.yaw??0,hl:size.length/2,hw:size.width/2,src});return;}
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
        const trunk=p.kind==='tamarisk'?null:trunkContact(p);
        const r=trunk?.r??TREES[p.kind]*scale;
        const small=p.kind==='tamarisk'||(p.r!=null&&p.r<1.6)||r<.12;
        add(small?'smalltree':'tree',trunk?.x??p.x,trunk?.z??p.z,{r:Math.max(.08,r),src});
      }else if(SHRUBS.has(p.kind)||p.cls===1)add('shrub',p.x,p.z,{r:clamp((p.r??.8)*.45*scale,.25,.8),src});
    }
  }

  // ------------------------------------------------ street furniture (course-street.js)
  const ST=road.userData.street;
  yield;
  let solids=0;
  for(const it of ST?.solids||[]){
    if(++solids%8===0)yield;
    if(it.type==='guard_rail'&&!/new jersey|concrete barrier|concrete parapet/i.test(it.detail))continue;
    streetSolid(world,add,meshes,it,counts);
  }

  // Two-sided finite beams. A car behind one can drive along its back
  // and rejoin through a gap. The sampled limits remain for route queries.
  world.terrain=road.userData.driveGround??groundAt;
  // A near-vertical cut is a rock face, not a ramp. Follow its measured
  // foot and leave gaps wherever it gives way to a driveable slope.
  const cuts=road.userData.dressing?.cutRuns??[];
  for(const [start,end] of slice?[slice,...cuts]:cuts){
    let prev=null,last=null;
    for(let s=start;s<=end;s+=2){
      const f=world.frame(s);
      let foot=null,lo=f.z;
      for(let u=f.w+.5;u<f.w+reach;u+=.5){
        const x=f.x+f.ty*u,y=f.y-f.tx*u,h=world.terrain(x,y);
        if(lo>0&&h-lo>1&&h>f.z+1){foot={x,y};break;}
        lo=h;
      }
      if(foot&&prev&&Math.hypot(foot.x-prev.x,foot.y-prev.y)<2.7){
        const dx=foot.x-prev.x,dy=foot.y-prev.y;
        const b=add('rock',prev.x+dx/2,prev.y+dy/2,{s:s-1,yaw:Math.atan2(dy,dx),hl:Math.hypot(dx,dy)/2,hw:.24,run:true});
        if(b&&last){last.seam|=2;b.seam|=1;}
        last=b;
      }else last=null;
      prev=foot;
    }
  }
  // Every other steep face and the drawn retaining walls: rows of points along
  // the foot (Tools/slice-fit.js rockFaces), one box from each to the next.
  const faces=(rows,kind,hw)=>{for(const run of rows??[]){
    let last=null;
    run.forEach(([x,y,s],i)=>{
      const [a,b]=run[i-1]??[];
      if(!i)return;
      const f=world.project((a+x)/2,(b+y)/2,s,{s:0,u:0}),clear=Math.abs(f.u)>world.W[world.index(f.s)]+1.4;
      const box=clear?add(kind,(a+x)/2,(b+y)/2,{s,yaw:Math.atan2(y-b,x-a),hl:Math.hypot(x-a,y-b)/2,hw,run:true},18):null;
      if(box&&last){last.seam|=2;box.seam|=1;}
      last=box;
    });
  }};
  faces(road.userData.rockFaces,'rock',.24);
  faces(road.userData.wallFaces,'wall',.4);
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
  world.finish();
  world.counts=counts;
  world.buildMs=(typeof performance!=='undefined'?performance.now():0)-t0;
  return world;
}

// One drawn street item: its footprint from its own vertices (the band a
// car body meets), as circles and boxes; rows split into the pieces that
// were drawn together (each bollard, each fence bay).
const POINT={sign_other:'sign',sign_warning:'sign',sign_stop:'sign',sign_direction:'sign',sign_speed:'sign',
  bus_stop:'busstop',lamp_post:'lamp',traffic_light:'signal',pedestrian_light:'signal',utility_pole:'pole',
  billboard:'pole',bus_shelter:'shelter',kiosk:'kiosk'};
const ROW={bollards:['bollard',.5],fence:['fence',1.6],median_fence:['fence',1.6],hedge:['shrub',1.5],wall:['wall',2.2],
  guard_rail:['barrier',4.2],median_barrier:['barrier',2.2],landmark_building:['building',5],shop_front:['building',5]};
const ISLAND=new Set(['median_island','median_kerb','median_planting']);
// Pieces drawn apart (legs, piers, columns), each solid; a beach sign and its two bollards.
Object.assign(ROW,{gantry:['kiosk',1.5],pedestrian_bridge:['wall',1.5],petrol_station:['kiosk',1.5],
  beach_access:['bollard',.8],marina:['sign',.8]});
// 'other' items (course-street.js TYPES.other) by what the words made of them.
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
function streetSolid(world,add,meshes,it,counts){
  const mesh=meshes.get('Street furniture '+it.chunk);
  if(!mesh)return;
  const pos=mesh.geometry.attributes.position.array,idx=mesh.geometry.index.array;
  if(!POINT[it.type]&&!ROW[it.type]&&!ISLAND.has(it.type)&&it.type!=='other')return;
  let minY=Infinity;
  for(let v=it.v0;v<it.v1;v++)minY=Math.min(minY,pos[v*3+1]);
  // Atoms: vertex runs no triangle crosses.
  const atoms=[];
  let lo=-1,hi=-1,ia=it.i0;
  for(let t=it.i0;t<it.i1;t+=3){
    const a=idx[t],b=idx[t+1],c=idx[t+2],mn=Math.min(a,b,c),mx=Math.max(a,b,c);
    if(lo<0){lo=mn;hi=mx;ia=t;continue;}
    if(mn>hi){atoms.push([lo,hi+1,ia,t]);lo=mn;hi=mx;ia=t;}
    else hi=Math.max(hi,mx);
  }
  if(lo>=0)atoms.push([lo,hi+1,ia,it.i1]);
  // The part a car body meets: up to 1.9 m over the lowest vertex (posts are sunk 0.5 m).
  const band=(v,y0)=>pos[v*3+1]<y0+1.9;
  // Footprint of a vertex set in the road frame at its own station.
  const foot=(v0,v1,y0,all=false)=>{
    let sx=0,sy=0,c=0;
    for(let v=v0;v<v1;v++)if(all||band(v,y0)){sx+=pos[v*3];sy+=pos[v*3+2];c++;}
    if(!c)return null;
    const cx=sx/c,cy=sy/c,pr=world.project(cx,cy,it.s,{s:0,u:0}),f=world.frame(pr.s);
    let a0=Infinity,a1=-Infinity,b0=Infinity,b1=-Infinity;
    for(let v=v0;v<v1;v++)if(all||band(v,y0)){
      const dx=pos[v*3]-cx,dy=pos[v*3+2]-cy,a=dx*f.tx+dy*f.ty,b=-dx*f.ty+dy*f.tx;
      a0=Math.min(a0,a);a1=Math.max(a1,a);b0=Math.min(b0,b);b1=Math.max(b1,b);
    }
    const ma=(a0+a1)/2,mb=(b0+b1)/2;
    return {x:cx+ma*f.tx-mb*f.ty,y:cy+ma*f.ty+mb*f.tx,s:pr.s,yaw:Math.atan2(f.ty,f.tx),hl:Math.max(.04,(a1-a0)/2),hw:Math.max(.04,(b1-b0)/2)};
  };
  const src=(v0,v1,i0,i1)=>({type:'ranges',parts:[[mesh,v0,v1,i0,i1]]});
  if(ISLAND.has(it.type)){
    // A raised island: ground the wheels climb, in 2 m pieces.
    const pieces=group(atoms,pos,2.5);
    for(const [v0,v1] of pieces){
      const f=foot(v0,v1,minY,true);
      if(f&&f.hw<4)world.island(f.x,f.y,f.yaw,f.hl,f.hw,.15);
    }
    counts.island=(counts.island||0)+pieces.length;
    return;
  }
  if(POINT[it.type]){
    const kind=POINT[it.type];
    const f=foot(it.v0,it.v1,minY)??foot(it.v0,it.v1,minY,true);
    if(!f)return;
    if(Math.max(f.hl,f.hw)>3.5){
      const solid=kind==='kiosk'||kind==='shelter';
      rowSolid(world,add,it,atoms,pos,minY,foot,src,solid?'building':kind,solid?4:1.5,counts);return;
    }
    const big=Math.max(f.hl,f.hw)>.45;
    const s=src(it.v0,it.v1,it.i0,it.i1);
    // A wide footing does not make a sign or a billboard a building: it still
    // gives way as what it is (a 0.1 x 0.9 m billboard leg stopped a car dead at 2372 m).
    if(big)add(kind,f.x,f.y,{yaw:f.yaw,hl:f.hl,hw:f.hw,s:f.s,src:s});
    else add(kind,f.x,f.y,{r:Math.max(f.hl,f.hw),s:f.s,src:s});
    return;
  }
  let [kind,gap]=it.type==='other'?otherKind(it):ROW[it.type];
  // Flexible orange posts (on the centre line, along hatching) give way like delineators.
  if(it.type==='bollards'&&/flexible|delineator/i.test(it.detail||''))kind='delineator';
  rowSolid(world,add,it,atoms,pos,minY,foot,src,kind,gap,counts);
}
function rowSolid(world,add,it,atoms,pos,minY,foot,src,kind,gap,counts){
  if(kind==='building'||kind==='wall'||kind==='barrier'&&it.type!=='guard_rail'){binned(world,add,it,pos,minY,kind);return;}
  for(const [v0,v1,i0,i1] of group(atoms,pos,gap)){
    const f=foot(v0,v1,minY);
    if(!f)continue;
    const s=src(v0,v1,i0,i1);
    // Unnamed odds and ends: a thin one (a barrier arm's post, a rack) gives way.
    if(it.type==='other'&&kind==='kiosk'&&Math.min(f.hl,f.hw)<.15&&Math.max(f.hl,f.hw)<1.3){add('sign',f.x,f.y,{yaw:f.yaw,hl:f.hl,hw:f.hw,s:f.s,src:s});continue;}
    if(kind==='bollard'||kind==='delineator'||kind==='sign'||kind==='pole')add(kind,f.x,f.y,{r:Math.max(.04,Math.max(f.hl,f.hw)),s:f.s,src:s});
    else add(kind,f.x,f.y,{yaw:f.yaw,hl:f.hl,hw:Math.max(f.hw,.08),s:f.s,src:kind==='wall'||kind==='barrier'?null:s});
  }
}
// Merge atoms into pieces whose centres stay within `gap` of the piece's first.
function group(atoms,pos,gap){
  const out=[];
  let cur=null,cx=0,cy=0;
  for(const [v0,v1,i0,i1] of atoms){
    let sx=0,sy=0;
    for(let v=v0;v<v1;v++){sx+=pos[v*3];sy+=pos[v*3+2];}
    const ax=sx/(v1-v0),ay=sy/(v1-v0);
    if(cur&&Math.hypot(ax-cx,ay-cy)<gap){cur[1]=v1;cur[3]=i1;continue;}
    cur=[v0,v1,i0,i1];cx=ax;cy=ay;out.push(cur);
  }
  return out;
}

// Solid runs that never break (walls, frontages, median barriers): each
// vertex in the body band projected onto the road, the across extent per
// 3 m of station.
function binned(world,add,it,pos,minY,kind){
  const bins=new Map(),pr={s:it.s,u:0};
  for(let v=it.v0;v<it.v1;v++){
    if(v===it.v0||v%8===0)pr.s=world.nearest(pos[v*3],pos[v*3+2]);
    world.project(pos[v*3],pos[v*3+2],pr.s,pr);
    // The band a car body meets: up to 1.9 m over the road there (a run's
    // own lowest vertex can be metres away and lower: the 4060 m wall
    // follows a raised pavement, and 200 m of it were left out).
    const h=pos[v*3+1]-world.frame(pr.s).z;
    if(h>=1.9||h<-1.5)continue;
    const k=Math.floor(pr.s/3);
    let b=bins.get(k);if(!b)bins.set(k,b=[Infinity,-Infinity]);
    b[0]=Math.min(b[0],pr.u);b[1]=Math.max(b[1],pr.u);
  }
  for(const [k,[u0,u1]] of bins){
    const s=k*3+1.5,f=world.frame(s),u=(u0+u1)/2;
    const b=add(kind,f.x-f.ty*u,f.y+f.tx*u,{yaw:Math.atan2(f.ty,f.tx),hl:1.55,hw:Math.max(.08,(u1-u0)/2),s,run:true});
    // Ends that meet the next piece (bit 1 the start, bit 2 the far end) are seams.
    if(b)b.seam=(bins.has(k-1)?1:0)|(bins.has(k+1)?2:0);
  }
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
