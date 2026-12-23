import * as T from 'three';
import {smooth,lerp,frameAt,location,batch,chunked,box,CHUNK} from './road-kit.js';
import {blendJoins,trimSlice,sinkSeaSheets,JOIN,DASH,HATCH,SLICE_RAIL} from './road-joins.js';
import {findMouths,buildMouths} from './road-junctions.js';
import {timingGates,roadEnd,setStartLights} from './road-gates.js';
import {roadFurniture,findBays} from './road-furniture.js';
import {courseSurface} from './course-surface.js';
import {streetClaims} from './course-street.js';
import {capeShift,capeWeight,CAPE,SHOULDER,OPPOSING_RANGE,baked} from './road-real.js';
import {capeRoad,capeLeftKerb} from './road-cape.js';
import {drain} from './steps.js';
export {setStartLights};

// Station geometry from athens-racing/data/map.json, © OpenStreetMap
// contributors (ODbL), elevations EU-DEM v1.1 via OpenTopoData.
// Input is [south, west, height, lanes per side, divider half width].
// All offsets are metres right of the route. No raised median in the drive.
// performance round 4: a generator for the loading page's slices (Tools/steps.js).
export function courseRoad(road,course){return drain(courseRoadSteps(road,course));}
export function* courseRoadSteps(road,course){
 const {points,start,finish,slice}=course;
 // A sixth value is the hard shoulder (Tools/road-real.js). cs is how far
 // the cape moved the centreline right of the baked one, cape its weight
 // (both by surveyed station, Tools/road-real.js baked).
 const frames=points.map(([x,y,z,lanes,div,shoulder=0],i)=>{
  const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
  const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  return {x,y,z,rx:-dy/length,ry:dx/length,w:Math.max(3.5,lanes*3.25+div),div,lanes,shoulder,
   cs:capeShift(baked(i*2)),cape:capeWeight(baked(i*2))};
 });
 if(slice)blendJoins(frames,points,slice);
 else for(const f of frames)Object.assign(f,{join:0,edgeLine:f.w-.20,centre:f.div+.10});
 // The real centre line is a bold double solid white line wherever the
 // carriageways are not divided (docs/street/*.md: 1340-2750, 2750-4565,
 // 6710-7280, 7600-10988), 0.15 m lines 0.13 m apart; the edge line runs
 // along the lane edge, inside any hard shoulder.
 for(const f of frames){
  f.centre=lerp(Math.max(.14,f.div+.10),f.centre,f.join);
  f.bold=lerp(lerp(.15,.12,smooth(f.div/.5)),.105,f.join);
  f.edgeLine-=f.shoulder;
 }
 const centrePaint=f=>[.65,.63,.55].map((c,k)=>lerp([.80,.79,.74][k],c,f.join));
 // The cape's own paint (Tools/road-cape.js) replaces the centre line,
 // the left edge line, the lane dashes and the median hatching here.
 const inCape=s=>baked(s)>OPPOSING_RANGE[0]-1e-6&&baked(s)<OPPOSING_RANGE[1];
 const end=(frames.length-1)*2;
 const inSlice=s=>slice&&s>=slice[0]&&s<slice[1];
 const surface=new T.MeshStandardMaterial({name:'Attica asphalt',vertexColors:true,roughness:.81});
 const paint=new T.MeshStandardMaterial({name:'Chalk paint',vertexColors:true,roughness:.72,
  polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
 // Kerb stones get joints, grime and scuffs in Tools/course-surface.js.
 const kerb=new T.MeshStandardMaterial({name:'Kerb limestone',vertexColors:true,roughness:.88});
 const trim=new T.MeshStandardMaterial({name:'Galvanised course trim',vertexColors:true,
  roughness:.62,metalness:.18,side:T.DoubleSide});
 const chalk=[.65,.63,.55],stone=[.36,.338,.285],steel=[.34,.36,.39];
 const white=[.86,.86,.81];
 // Art/scene.py: 'Attica asphalt' base colour and the rolled 'Weathered shoulder'.
 const sliceAsphalt=[.089,.087,.084],shoulder=[.173,.15,.126];
 // Sign faces and the worn asphalt of junction mouths and lay-bys.
 const signFace=new T.MeshStandardMaterial({name:'Galvanised sign face',vertexColors:true,
  roughness:.42,side:T.DoubleSide});
 const worn=new T.MeshStandardMaterial({name:'Worn asphalt',vertexColors:true,roughness:.87,
  polygonOffset:true,polygonOffsetFactor:-.5,polygonOffsetUnits:-.5});
 const lines=chunked(paint),parts=chunked(trim),kerbs=chunked(kerb),signs=chunked(signFace),surfaces=chunked(worn);
 const urban=t=>t<1208||t>=3964&&t<5545;

 // Junction mouths from the baked side roads (Content/Terrain.json).
 const mouths=findMouths(course,frames,{skip:slice?[[slice[0]-20,slice[1]+20]]:[]});
 yield;

 // Guard lengths in the audited stretch follow Tools/road-audit.md.
 // 2411–2681 is the mapped barrier. Other cliff runs are illustrative.
 // The slice carries its own rail from 832 to 1351.7 m. Procedural runs
 // stop 2 m clear of it, break at junction mouths and end in terminals.
 const audited=[[832,1107],[1119,1283],[1292,1296],[1301,1352],[1358,2233],
                [2411,2681],[3298,3964],[5545,9903],[10796,10988]];
 const runs=[];
 for(const [lo,hi] of audited){
  let pieces=[[lo,Math.min(hi,end-1)]];
  const cuts=mouths.filter(m=>m.side===1).map(m=>[m.k0-3,m.k1+3]);
  if(slice)cuts.push([SLICE_RAIL.from-2,SLICE_RAIL.to+2]);
  // Audited stretches draw their own rails where the real ones are (Content/street).
  for(const r of streetClaims(course).ranges)if(r.kinds.includes('guard_rail'))cuts.push([r.from,r.to]);
  for(const [a,b] of cuts)pieces=pieces.flatMap(([p,q])=>
   b<=p||a>=q?[[p,q]]:[[p,Math.min(q,a)],[Math.max(p,b),q]].filter(([x,y])=>y-x>=12));
  runs.push(...pieces);
 }
 // Where a run starts just past the slice's flared rail end, set out from
 // the same line and ease in to the normal offset.
 const flares=slice?[{at:runs.find(([lo])=>lo>=SLICE_RAIL.to&&lo<SLICE_RAIL.to+12)?.[0],
  face:SLICE_RAIL.endFace,length:34}].filter(f=>f.at):[];
 const TERMINAL=4;
 // Bus lay-bys at mapped stops clear of rails, mouths, gates and the slice.
 const bays=findBays(course,frames,{avoid:(a,b,side)=>
  (slice&&b>slice[0]-10&&a<slice[1]+10)||[start,finish].some(S=>b>S-40&&a<S+40)||
  mouths.some(m=>m.side===side&&b>m.k0&&a<m.k1)||
  (side===1&&runs.some(([lo,hi])=>b>lo-4&&a<hi+4))});
 const cuts=[...mouths,...bays];
 const mouthAt=(s,side,pad=0)=>cuts.find(m=>m.side===side&&s>m.k0-pad&&s<m.k1+pad);
 function railFace(s,f,[lo,hi]){
  let u=f.w+.36;
  for(const fl of flares)if(Math.abs(lo-fl.at)<1e-6&&s<fl.at+fl.length){
   const t=smooth(1-(s-fl.at)/fl.length);
   u=lerp(u,fl.face,t);
  }
  // Terminals flare 0.45 m away from traffic as they sink.
  const e=Math.min(s-lo,hi-s);
  if(e<TERMINAL)u+=.45*(1-e/TERMINAL)**2;
  return u;
 }
 const railDrop=(s,[lo,hi])=>.84*Math.max(0,1-Math.min(s-lo,hi-s)/TERMINAL);

 // Paint a line between two stations at an offset given per frame.
 function paintRun(s0,s1,offset,width,color=chalk,h=.007){
  const marks=[s0];
  for(let s=Math.floor(s0/2)*2+2;s<s1;s+=2)marks.push(s);
  marks.push(s1);
  const b=lines.at(s0),r=width/2;
  for(let j=0;j+1<marks.length;j++){
   const fa=frameAt(frames,marks[j]),fb=frameAt(frames,marks[j+1]);
   const ua=offset(fa),ub=offset(fb);
   b.quad(location(fa,ua-r,h),location(fa,ua+r,h),location(fb,ub+r,h),location(fb,ub-r,h),color);
  }
 }
 // Split [s0,s1] around excluded ranges.
 function spans(s0,s1,holes){
  let out=[[s0,s1]];
  for(const [a,b] of holes)out=out.flatMap(([p,q])=>b<=p||a>=q?[[p,q]]:
   [[p,Math.min(q,a)],[Math.max(p,b),q]].filter(([x,y])=>y-x>.05));
  return out;
 }
 const sliceHole=slice?[[slice[0],slice[1]]]:[];
 const breaks=side=>cuts.filter(m=>m.side===side).map(m=>[m.e0,m.e1]);

 // Bed: one mesh per chunk, sharing rows with the kerbs and rails.
 for(let first=0;first<frames.length-1;first+=CHUNK){
  const last=Math.min(first+CHUNK,frames.length-1);
  const bed=batch(surface);
  for(let i=first;i<=last;i++){
   const f=frames[i],s=i*2;
   // Base albedo matches the slice's 'Attica asphalt' (.089/.087/.084).
   const light=.089+.004*Math.sin(s*.075)+.002*Math.sin(s*.357);
   // Feather the tone into the slice's asphalt over the join.
   const tone=[light,light*.978,light*.944].map((c,k)=>lerp(c,sliceAsphalt[k],f.join));
   // The existing pavement shader reconstructs lane wear at 3.25 m intervals.
   // Subtract each divider here so wear follows the moving lane centres.
   for(const u of [-f.w,-f.div-.04,f.div+.04,f.w]){
    bed.point(location(f,u,0),tone);
    bed.uv.push(1+s/500,.5+(u-Math.sign(u)*f.div)/13.48);
   }
   if(i===last)break;
   // The hand-modelled slice brings its own road for these stations.
   if(inSlice(s))continue;
   for(let j=0;j<3;j++){
    const k=(i-first)*4+j;
    bed.indices.push(k,k+1,k+5,k,k+5,k+4);
   }
   const b=frames[i+1];
   // Centre and edge lines, broken at junction mouths.
   for(const side of [-1,1]){
    if(inCape(s)){if(side<0)continue;}
    else paintRun(s,s+2,g=>side*g.centre,f.bold,centrePaint(f));
    for(const [p,q] of spans(s,s+2,breaks(side)))
     paintRun(p,q,g=>side*g.edgeLine,lerp(.20,.11,f.join));
   }
   // Kerb: dropped and narrowed into the slice's rolled margin at each join,
   // cut at junction mouths (radius kerbs are built with the mouth).
   const parts_=kerbs.at(s);
   for(const side of [-1,1]){
    if(mouthAt(s+1,side))continue;
    // At the cape the left kerb starts at the island nose (Tools/road-cape.js).
    if(side<0&&inCape(s)&&!capeLeftKerb(frames,s+1))continue;
    const edge=(frame,extra,h)=>location(frame,side*(frame.w+extra),h);
    const profile=(t,frame)=>{
     const near=slice?Math.min(Math.abs(t-slice[0]),Math.abs(t-slice[1])):Infinity;
     const k=smooth(1-near/14);
     return {h:(urban(t)?.105:.035)*(1-k),w:lerp(.48,.15,k),foot:lerp(-.36,-.06,k),k};
    };
    const A=profile(s,f),B=profile(s+2,b);
    let shade=(i%3===0?[.30,.283,.24]:stone).map((c,j)=>lerp(c,shoulder[j],Math.max(A.k,B.k)));
    // Yellow-painted kerbs on the cape's separate roadway.
    const yellow=Math.min(f.cape,b.cape);
    if(yellow>0)shade=shade.map((c,j)=>lerp(c,[.62,.48,.10][j]*(i%3===0?.9:1),smooth(yellow*2)));
    parts_.quad(edge(f,0,0),edge(f,.04,A.h),edge(b,.04,B.h),edge(b,0,0),shade);
    parts_.quad(edge(f,.04,A.h),edge(f,A.w,A.h),edge(b,B.w,B.h),edge(b,.04,B.h),shade);
    parts_.quad(edge(f,A.w,A.h),edge(f,A.w,A.foot),edge(b,B.w,B.foot),edge(b,B.w,B.h),stone);
   }
  }
  bed.emit(road,'Course asphalt '+first*2);
  yield;
 }

 // Lane dashes, ΟΜΟΕ Οριζόντια Σήμανση Οδών table 2 (1:2 guide line): 3 m
 // and 6 m gaps in built-up areas, 4 m and 8 m outside them. Built-up runs
 // keep the slice's phase, so the pattern crosses both joins unchanged.
 const dashes=[],marks=[];
 for(let a=DASH.first-Math.ceil(DASH.first/DASH.period)*DASH.period;a<end;){
  const town=urban(a)||slice&&a<slice[1]+JOIN,k=town?1:4/3;
  marks.push([a,a+DASH.length*k]);
  a+=DASH.period*k;
 }
 for(const [a,b] of marks){
  if(a<0||b>end)continue;
  for(const [p,q] of spans(a,b,sliceHole)){
   const fa=frameAt(frames,p),fb=frameAt(frames,q);
   if(inCape(p)||inCape(q))continue;
   for(const lane of [3.25,6.5]){
    if(Math.min(fa.w-fa.div-fa.shoulder,fb.w-fb.div-fb.shoulder)<=lane+.75)continue;
    for(const side of [-1,1]){
     // Not beside the left line of the start box (Tools/start-area.js).
     if(side===1&&lane===3.25&&q>start-6.6&&p<start-.5)continue;
     paintRun(p,q,g=>side*(g.div+lane),.124);
     if(side===1&&lane===3.25)dashes.push([p,q]);
    }
   }
  }
 }
 // Median hatching on the slice's 3 m pitch where the divider is wide.
 for(let a=HATCH.first-Math.ceil(HATCH.first/HATCH.period)*HATCH.period;a<end-4;a+=HATCH.period){
  if(inSlice(a)||inSlice(a+2.5)||inCape(a)||inCape(a+2.5))continue;
  const fa=frameAt(frames,a);
  if(fa.div<=.29)continue;
  const b=a+2*fa.div,fb=frameAt(frames,b);
  if(fb.div<=.29)continue;
  // Slice bars are 0.16 m along the road; widen them away from the joins
  // so the hatching still reads at range.
  const r=lerp(.17,.08,fa.join);
  lines.at(a).flat(location(fa,-fa.div,.007,-r),location(fa,-fa.div,.007,r),
                   location(fb,fb.div,.007,r),location(fb,fb.div,.007,-r),chalk);
 }

 // Guard rail runs. Folded steel with alternating dark and bright faces,
 // flanged posts, sunk and flared terminals at both ends. at(s, f, x) is
 // the signed offset of a point x metres behind the beam face (away from
 // traffic); the seaward runs use railFace, the cape adds its own.
 const railLog=[],beams=[];
 function guardRail(run,at){
  const [lo,hi]=run;
  const marks=[lo];
  for(let s=Math.floor(lo/2)*2+2;s<hi;s+=2)marks.push(s);
  marks.push(hi);
  for(const t of [lo+1,lo+2,lo+3,hi-3,hi-2,hi-1])if(t>lo&&t<hi)marks.push(t);
  marks.sort((x,y)=>x-y);
  const q=parts.at(lo).quad;
  const rail=(fr,s,x,h)=>location(fr,at(s,fr,x),h-railDrop(s,run));
  for(let j=0;j+1<marks.length;j++){
   const sa=marks[j],sb=marks[j+1];
   if(sb-sa<1e-6)continue;
   const fa=frameAt(frames,sa),fb=frameAt(frames,sb),qq=parts.at(sa).quad;
   // Collision follows the same chords, excluding the buried tips.
   if(railDrop((sa+sb)/2,run)<.55)beams.push([sa,sb,rail(fa,sa,.06,0),rail(fb,sb,.06,0)]);
   const strip=(x,h,y,k,color)=>qq(rail(fa,sa,x,h),rail(fa,sa,y,k),rail(fb,sb,y,k),rail(fb,sb,x,h),color);
   strip(.09,.50,0,.585,steel);
   strip(0,.585,.09,.66,[.19,.21,.23]);
   strip(.09,.66,0,.74,steel);
   strip(0,.74,.09,.82,[.48,.50,.52]);
   // Back face, so the beam reads as folded plate from the far side too.
   strip(.10,.50,.10,.82,[.26,.28,.30]);
  }
  for(let s=Math.ceil((lo+TERMINAL)/4)*4;s<=hi-TERMINAL+1e-6;s+=4){
   const f=frameAt(frames,s);
   box(parts.at(s).quad,f,at(s,f,.15),.335,0,.105,.94,.115,steel);
   if(s%20===0)box(parts.at(s).quad,f,at(s,f,-.04),.845,0,.09,.12,.04,white);
  }
  // Concrete anchor blocks at the buried ends.
  for(const s of [lo,hi]){
   const f=frameAt(frames,s);
   box(q,f,at(s,f,.05),-.05,0,.5,.3,.7,stone);
  }
 }
 for(const run of runs){
  guardRail(run,(s,f,x)=>railFace(s,f,run)+x);
  railLog.push({from:run[0],to:run[1],side:1});
  yield;
 }

 // The cape: our roadway's left rail and paint, the opposing roadway with
 // its rails and tunnel, and the rock arch (Tools/road-cape.js).
 const cape=yield* capeRoad(road,frames,{lines,kerbs,paintRun,guardRail,railLog,
  asphalt:surface,tone:s=>{const l=.089+.004*Math.sin(s*.075)+.002*Math.sin(s*.357);return [l,l*.978,l*.944];}});

 // Chevron-hatched hard shoulder round the Varkiza headland (6340-6710,
 // docs/street/5500-8250.md): a line along the kerb and diagonal bars
 // every 6 m back from it to the edge line.
 {
  const [h0,h1]=SHOULDER.hatch;
  paintRun(h0,h1,g=>g.w-.25,.12);
  for(let a=h0+2;a<h1-4;a+=6){
   const fa=frameAt(frames,a),u0=fa.edgeLine+.12,u1=fa.w-.32;
   if(u1-u0<1)continue;
   const b=a+(u1-u0)*.9,fb=frameAt(frames,b),r=.22;
   lines.at(a).flat(location(fa,u0,.007,-r),location(fa,u0,.007,r),
                    location(fb,u1,.007,r),location(fb,u1,.007,-r),chalk);
  }
 }

 yield;
 const gates=timingGates(road,course,frames,{start,finish,mouths});
 const furniture=roadFurniture(road,course,frames,{parts,lines,signs,surfaces,mouths,bays,runs,slice,urban,start,finish});
 yield;
 const mouthLog=buildMouths(road,course,frames,mouths,{parts,lines,signs,surfaces});
 const ending=roadEnd(road,course,frames);
 lines.emit(road,'Course markings');
 parts.emit(road,'Course edges',{shadow:true});
 kerbs.emit(road,'Course kerbs');   // ten centimetres high: no part of the sun shadow maps
 signs.emit(road,'Course signs',{shadow:true});
 surfaces.emit(road,'Course mouths and lay-bys');
 yield;

 // Surface shading for asphalt, paint and kerbs. Junction paint comes from road-junctions.js.
 courseSurface(road,course,{asphalt:surface,paint,kerb,junctions:false});
 yield;
 cape.laneFrame();delete cape.laneFrame;
 const trimmed=slice?trimSlice(road,course):null;
 // course-terrain.js adds the Mainland after this; sink its sea-level
 // sheets off the slice's shore as each batch arrives.
 let sunk=0;
 road.addEventListener('childadded',({child})=>{
  if(child.isMesh&&child.name==='Mainland'&&slice)sunk+=sinkSeaSheets(child,course);
 });
 // bays, urban and railFace: the kerb and rail lines for Tools/colliders.js (contact lane).
 road.userData.courseRoad={rails:railLog,beams,dashes,gates,mouths:mouthLog,furniture,ending,trimmed,cape,bays,urban,
  railFace:(s,run)=>railFace(s,frameAt(frames,s),run),runs,
  get sunk(){return sunk;},frames};
 return road;
}
