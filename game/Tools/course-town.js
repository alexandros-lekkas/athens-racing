import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import town from '../Content/Town.json' with {type:'json'};
import {drain} from './steps.js';
import {groundAt} from './course-terrain.js';
import {BAY,BAY_W,FLOOR,PART,SIGN,bayUV,stoneUV,paintAtlases} from './town-facades.js';
import {lotWalls,planGroundSteps,banks,ownershipSteps,parcel,streets,emptyPlots,wildGround} from './town-ground.js';
import {assignShops,shopFront,hotelDressing} from './town-shops.js';
import {church,churchFits} from './town-landmarks.js';
import {person,tableSet,car,washing,PAINT,scooter,bin,standing} from './town-props.js';
import {plantFlora} from './course-flora.js';
import {townReal,medianWidening} from './road-real.js';
import './map-9600.js'; // adds the traced footprints for 9600-10988 to Town.json (docs/map/9600-10988.md)
import {hash,random,lin,scale,PLASTER,VILLA,RENDER,ACCENT,AWNING,CANOPY,CARS,WHITE,STEEL,WARM,COOL,SHOP,SIGNLIGHT,NONE,
  add,mul,cross,UP,Builder,signedArea,clean,inside,segmentsCross,inset,norm2,segDist,outset} from './town-kit.js';

// Riviera buildings on the real OpenStreetMap footprints in Content/Town.json.
// Each footprint becomes one of a few families: polykatoikia apartment
// blocks (pilotis, deep balconies, awnings, penthouse, roof clutter),
// seafront commerce (shop fronts, canopies, signs), low villas (pergolas,
// tile roofs, garden walls) and kiosks. Everything is merged into one mesh
// per 320 m cell and level of detail, drawn with a single material that
// samples three procedural canvas atlases (Tools/town-facades.js).
//
// Geometry uses Three's Y-up world: plan (x, y) is Three (X, Z). Outlines
// are re-ordered so the outward normal of an edge with direction (tx, tz)
// is (-tz, tx).

// Map check 5500-8250: Ribas Live Stage and the Ribas Riviera club, appended
// to town.buildings by Tools/town-map.js (imported for that side effect).
import {hintFor} from './town-map.js';

const CELL=320;           // chunk size for culling and level of detail
const DETAIL=250;         // full detail within this distance of a building
const SLAB=.2;            // balcony and floor slab thickness
const SOUTH=[1,0,0];      // Three +X is south, +Z west (see play.js)

// ------------------------------------------------------------- the road

function roadIndex(course){
  const P=course.points;
  const edge=P.map(p=>Math.max(3.5,p[3]*3.25+p[4])+.48);
  const grid=new Map(),key=(x,z)=>Math.floor(x/40)*100000+Math.floor(z/40);
  for(let i=0;i+1<P.length;i++){
    const k=key((P[i][0]+P[i+1][0])/2,(P[i][1]+P[i+1][1])/2);
    if(!grid.has(k))grid.set(k,[]);
    grid.get(k).push(i);
  }
  // Clearance from (x, z) to the nearest kerb, with the direction to the road.
  return (x,z,reach=80)=>{
    let best={gap:Infinity,dx:0,dz:0,i:0};
    const r=Math.ceil(reach/40);
    for(let a=-r;a<=r;a++)for(let b=-r;b<=r;b++){
      for(const i of grid.get(key(x+a*40,z+b*40))??[]){
        const p=P[i],q=P[i+1],ex=q[0]-p[0],ez=q[1]-p[1];
        const t=Math.max(0,Math.min(1,((x-p[0])*ex+(z-p[1])*ez)/(ex*ex+ez*ez)));
        const cx=p[0]+ex*t,cz=p[1]+ez*t,d=Math.hypot(cx-x,cz-z);
        const gap=d-(edge[i]*(1-t)+edge[i+1]*t);
        if(gap<best.gap)best={gap,dx:(cx-x)/(d||1),dz:(cz-z)/(d||1),i};
      }
    }
    return best;
  };
}

// --------------------------------------------------------------- families

// A long frontage in the shopping street is several narrow houses built wall
// to wall: each part gets its own height, colour, balconies and shop, while
// the lot, the ground and the contact body stay with the whole footprint.
function rowHouses(b,road){
  if(!b.town||b.family!=='shop'||b.beach||b.landmark||b.o.length!==4||b.gap>24)return null;
  const front=b.edges.reduce((a,e)=>e.road*e.w>a.road*a.w?e:a);
  if(front.w<18.5||front.road<.6)return null;
  const rnd=random(hash(b.index,b.s,577)),n=Math.max(2,Math.min(3,Math.round(front.w/12)));
  const cuts=[0];for(let k=1;k<n;k++)cuts.push(k/n+rnd.range(-.09,.09));cuts.push(1);
  const [p,q,r,t]=[0,1,2,3].map(k=>b.o[(front.j+k)%4]),mix=(a,c,f)=>[a[0]+(c[0]-a[0])*f,a[1]+(c[1]-a[1])*f];
  let step=rnd()<.5?1:0;
  return cuts.slice(1).map((c1,k)=>{
    const c0=cuts[k],o=[mix(p,q,c0),mix(p,q,c1),mix(t,r,c1),mix(t,r,c0)],index=1000+b.index*4+k;
    const edges=o.map((a,j)=>{
      const c=o[(j+1)%4],w=Math.hypot(c[0]-a[0],c[1]-a[1]),from=b.edges[(front.j+j)%4];
      const u=[(c[0]-a[0])/w,(c[1]-a[1])/w];
      return {...from,p:a,q:c,w,t:u,n:[-u[1],u[0]],j,party:j===1&&k<n-1||j===3&&k>0,
        gap:Math.min(road(a[0],a[1],80).gap,road(c[0],c[1],80).gap)};
    });
    // Neighbours differ by a storey.
    const floors=Math.max(2+b.street,Math.min(5,b.floors-(step++%2)));
    return {...b,part:true,index,o,edges,floors,levels:floors-b.street,area:Math.abs(signedArea(o)),
      centre:[(o[0][0]+o[2][0])/2,(o[0][1]+o[2][1])/2],rnd:random(hash(index,o[0][0],o[0][1]))};
  });
}

// Footprints and ground, shared by both levels of detail.
function survey(entry,index,road,course){
  // Surveyed set-pieces (Tools/road-real.js townReal) may move a footprint
  // or fix its family and storeys.
  const real=townReal(entry,course),hint=hintFor(entry[4]);
  const [i,d,h,,raw0]=entry,levels=real?.levels??entry[3],raw=real?.outline??raw0;
  const o=clean(raw);
  if(o.length<3)return null;
  const rnd=random(hash(index,o[0][0],o[0][1]));
  const edges=o.map((p,j)=>{
    const q=o[(j+1)%o.length],w=Math.hypot(q[0]-p[0],q[1]-p[1]);
    const t=[(q[0]-p[0])/w,(q[1]-p[1])/w];
    return {p,q,w,t,n:[-t[1],t[0]],j};
  });
  const samples=[];
  for(const e of edges)for(const f of [0,.5])samples.push([e.p[0]+(e.q[0]-e.p[0])*f,e.p[1]+(e.q[1]-e.p[1])*f]);
  const ground=samples.map(([x,z])=>groundAt(x,z));
  const low=Math.min(...ground),high=Math.max(...ground);
  const area=Math.abs(signedArea(o));
  let cx=0,cz=0;for(const [x,z] of o){cx+=x;cz+=z;}cx/=o.length;cz/=o.length;
  const near=road(cx,cz,260);
  const gap=Math.min(...o.map(([x,z])=>road(x,z,80).gap));
  // Seaward: the route's right-hand vector at this station.
  const P=course.points,a=P[Math.max(0,i-2)],b=P[Math.min(P.length-1,i+2)];
  const sea=norm2([-(b[1]-a[1]),b[0]-a[0]]);
  for(const e of edges){
    e.sea=e.n[0]*sea[0]+e.n[1]*sea[1];
    e.road=e.n[0]*near.dx+e.n[1]*near.dz;
    e.gap=Math.min(road(e.p[0],e.p[1],80).gap,road(e.q[0],e.q[1],80).gap,
      road((e.p[0]+e.q[0])/2,(e.p[1]+e.q[1])/2,80).gap);
  }
  const s=i*2,town=s>=3900&&s<5650;
  let family='villa';
  if(area<34&&gap<18)family='kiosk';
  else if(town&&gap<24&&area>=60&&levels<=4&&rnd()<.85)family='shop';
  else if(levels>=3||(levels===2&&area>190&&rnd()<.6))family='block';
  if(family==='villa'&&levels>=3)family='block';
  // Footprints at beach level are seafront pavilions: a beach bar or
  // taverna of one or two storeys open to the sand, not a block.
  const beach=low<1.2&&family!=='kiosk';
  if(beach)family='shop';
  if(real?.family)family=real.family;
  if(hint)family=hint.family;
  // The steep approach is residential. Keep the surveyed seaside villa,
  // with hotel terraces and houses above the retaining walls opposite.
  const approach=s>=3960&&s<4400&&near.dx*sea[0]+near.dz*sea[1]>0&&gap<30;
  if(approach&&family!=='kiosk')family=levels<=2||levels===3&&area<300?'villa':'block';
  const arcade=s>=4930&&s<=5300&&family==='shop'&&gap<22&&!beach;
  const marina=s>4800&&s<4900&&near.dx*sea[0]+near.dz*sea[1]<0;
  if(marina)family='block';
  // Seat the lot at the street: the ground along the road-facing
  // elevation, not the highest corner. Storeys continue below the street
  // on the downhill side; a terrace with a retaining wall levels the lot.
  const facing=edges.filter(e=>e.road>.3);
  const along=[];
  for(const e of facing.length?facing:edges){
    const j=edges.indexOf(e);
    along.push(ground[2*j],ground[2*j+1],ground[(2*j+2)%ground.length]);
  }
  along.sort((x,y)=>x-y);
  const street=along[along.length>>1];
  const entrance=Math.min(high+.3,Math.max(low+.15,street+.2));
  const below=family==='kiosk'?0:Math.max(0,Math.min(2,Math.floor((entrance-low-.15)/FLOOR)));
  const floor=entrance-below*FLOOR;
  // Four steep sites on the approach have more relief than the height
  // recorded above grade. Continue the downhill facade below that grade
  // by whole storeys, leaving the street entrance on its own terrace.
  const above=(family==='kiosk'?1:beach?Math.min(2,Math.max(1,levels)):Math.max(1,levels))+below;
  const floors=Math.max(above,Math.ceil((high+.45-floor)/FLOOR));
  // Midpoints alone can miss a hollow across a long facade. Keep the
  // original street-height samples in pairs for the entrance calculation.
  let base=low-.9;
  for(const e of edges)for(let u=.5;u<e.w;u+=.5){
    base=Math.min(base,groundAt(e.p[0]+u*e.t[0],e.p[1]+u*e.t[1])-.35);
  }
  return {index,i,s,d,h,levels,o,edges,samples,ground,low,high,area,centre:[cx,cz],gap,near,sea,
    family,hint,floor,floors,street:below,entrance,base,rnd,town,beach,real,approach,arcade,marina};
}

// Neighbours take turns: a building's place among its own kind along the road
// decides roof, balconies and colour, so no two in a row come out the same.
const turns=new WeakMap();
function turnOf(b,all){
  let m=turns.get(all);
  if(!m){
    turns.set(all,m=new Map());const n={};
    for(const o of [...all].sort((p,q)=>p.s-q.s||p.index-q.index)){n[o.family]=(n[o.family]??-1)+1;m.set(o.index,n[o.family]);}
  }
  return m.get(b.index)??b.index;
}
const ROWS=['wrap','pairs','front','ends'];

function dressing(b,all){
  const {rnd,family}=b;
  const style={
    plaster:family==='villa'?rnd.pick(VILLA):rnd.pick(PLASTER),accent:null,rings:[],
    shutters:rnd.pick(family==='villa'?['green','modern','modern','roll']:['green','roll','roll','modern']),
    rail:rnd.pick(['rail','rail','glassRail','glassRail','parapet','clearRail']),
    awning:rnd.pick(AWNING),awningMix:rnd.range(.1,.45),
    depth:rnd.range(1.35,1.95),
    lit:rnd.range(.16,.5),
    pilotis:false,penthouse:null,stone:family==='villa'&&rnd.chance(.3),
    plinth:rnd.chance(.5)?'wall':'white',
  };
  if(family==='block'||family==='shop'){
    if(family==='block'&&b.street===0&&b.floors>=3&&b.high-b.low<1.7&&b.area>90&&rnd.chance(.75)){
      style.core=inset(b.o,b.area>240?3.2:2.4)??inset(b.o,1.9);
      style.pilotis=!!style.core;
    }
    if(b.floors>=3&&rnd.chance(.65))style.penthouse=inset(b.o,rnd.range(1.6,2.4));
  }
  if(b.arcade){
    style.plaster=lin([0xf6faff,0xf4e6c8,0xffffff,0xecd0a6,0xf0f4f6,0xfaf4e6,0xf0d8c4,0xe9efee][b.index%8]);
    style.depth=rnd.range(1.7,2.25);
    style.lit=rnd.range(.36,.63);
    if(b.floors===3)style.penthouse=null;
  }
  if(b.pavilion)style.solar=0;
  if(b.marina){style.plaster=lin(0xead6b6);style.rail='rail';}
  if(b.landmark==='hotel'){
    style.rail='glassRail';style.depth=2.1;style.shutters='modern';
    style.plaster=lin(0xfaf8ef);style.pilotis=false;
  }
  // Colour, from a hash of its own so the layout above does not reshuffle.
  const tint=random(hash(b.index,b.s,403));
  if(!b.arcade&&!b.marina&&!b.landmark&&!b.hint&&tint()<(family==='villa'?.14:.24))style.plaster=tint.pick(RENDER);
  if(family==='block'||family==='shop'){
    if(!b.arcade&&tint()<.3)style.rail='parapet';
    if(style.rail==='parapet'&&tint()<.6)style.accent=tint.pick(ACCENT);
    // A coloured house keeps its balcony fronts white: one colour a building.
    if(style.accent&&RENDER.includes(style.plaster))style.accent=VILLA[1];
  }
  // Low modern villas: flat oversailing roof slabs, timber screens, glass.
  const turn=turnOf(b,all),own=!b.real&&!b.hint&&!b.landmark&&!b.marina&&!b.arcade&&!b.beach;
  if(family==='villa'&&(b.hint?.modern||!b.real&&(own?turn%3===1:tint()<.42))){
    b.modern=true;style.hip=false;style.shutters='modern';style.rail='clearRail';
    style.stone=tint()<.45;style.plaster=VILLA[tint()<.8?0:1];
    if(b.hint)style.lit=.6;
  }
  if(b.hint?.stepped||b.hint?.office){
    style.pilotis=false;style.shutters='modern';style.rail=b.hint.office?'parapet':'glassRail';
    style.plaster=VILLA[0];style.accent=null;style.depth=2.1;
    if(b.hint.office)style.penthouse=null;
    // Of the two stepped blocks on the slope one is sand with dark rails.
    if(b.hint.stepped&&!b.hint.office&&b.index%2===0){style.plaster=lin(0xefdfc2);style.rail='rail';style.shutters='roll';style.trim0=VILLA[0];}
  }
  // Set-back loggias behind the balconies, in upright rows: which bays, and
  // how much of the front carries sun tents.
  if((family==='shop'||family==='block')&&!b.hint&&!b.beach&&!b.marina&&!b.landmark&&b.gap<(b.town?34:42)){
    style.recess=tint.pick(['middle','ends','pairs','all','all']);
    style.stoa=family==='shop'&&b.gap<24&&tint()<.7;
    style.tents=tint.pick([.22,.45,.7]);
    if(b.arcade)style.rail=tint.pick(['rail','glassRail','parapet','clearRail','rail']);
  }
  if(family==='block'&&own){
    style.row=ROWS[(turn+(turn>>2))%4];
    style.rail=['glassRail','rail','parapet','rail','clearRail'][turn%5];
    style.shutters=['roll','green','modern'][(turn+(turn>>3))%3];
    style.plaster=[PLASTER[1],RENDER[1],PLASTER[7],PLASTER[3],RENDER[(turn>>1)%RENDER.length],PLASTER[4],VILLA[0]][turn%7];
    style.accent=style.rail==='parapet'&&!RENDER.includes(style.plaster)?ACCENT[(turn>>2)%ACCENT.length]:null;
    style.depth=[1.4,1.75,1.55,1.95][(turn>>1)%4];
    if(style.row!=='wrap')style.recess=null;
    if(turn%3===2)style.penthouse=null;
  }
  style.rings=style.penthouse?[style.penthouse]:[];
  if(b.hint?.stepped){
    const one=inset(b.o,1.9),two=one&&inset(one,1.7);
    style.rings=[one,two].filter(Boolean);
  }
  if(b.real?.plaster)style.plaster=b.real.plaster;
  if(b.real?.roofTint)style.roofTint=b.real.roofTint;
  // Coloured render carries white slabs and balcony fronts.
  style.trim=style.trim0??(Math.max(...style.plaster)-Math.min(...style.plaster)>.16&&tint()<.8?VILLA[0]:style.plaster);
  // Hip roofs only on near-rectangular villa outlines.
  if(family==='villa'&&b.o.length===4&&(rnd.chance(.45)&&!own||own&&turn%3===0)&&!b.modern){
    const e=b.edges,right=e.every((f,j)=>Math.abs(f.t[0]*e[(j+1)%4].t[0]+f.t[1]*e[(j+1)%4].t[1])<.12);
    style.hip=right;
  }
  if(b.real?.hip&&b.o.length===4)style.hip=true;
  style.solar=family==='villa'?(rnd.chance(.6)?1:0):Math.max(1,Math.min(5,b.floors-1+(rnd()*2|0)));
  return style;
}

// ------------------------------------------------------------ the builder

function makeBuilding(b,style,G,far,road,others,plants=[],props={}){
  const {rnd,edges,floor,floors,family}=b;
  const plaster=style.plaster;
  const at=(e,u,v,y)=>[e.p[0]+e.t[0]*u+e.n[0]*v,y,e.p[1]+e.t[1]*u+e.n[1]*v];
  const groundOn=(e,u)=>groundAt(e.p[0]+e.t[0]*u,e.p[1]+e.t[1]*u);
  // Keep the selection of occupied flats stable between lighting presets.
  // A separate hash varies their intensity without reshuffling the geometry.
  let room=0;
  // Shelves, crates and bread are pale and a bar is dark: each room takes the
  // light that still leaves its goods readable through the glass at night.
  const shopGlow=scale(SHOP,(.5+(hash(b.index,b.s,19)%40)/100)*({shopMarket:.18,shopBakery:.22,shopGlass:.36}[b.shop?.bay]??.34));
  const lit=(p=style.lit)=>rnd()<p?scale(rnd()<.85?WARM:COOL,.2+(hash(b.index,++room,71)%36)/100):NONE;
  const rings=style.rings,top=floors-rings.length;   // storeys on the full outline
  const balcony=new Set();
  for(const e of edges){
    if(e.w<3.4||family==='kiosk'||e.party)continue;
    const p=family==='villa'?(e.sea>.4?.7:0):e.sea>.25?1:e.road>.45?.8:e.w>7?.3:0;
    if(rnd()<p||((b.approach||b.arcade||b.marina)&&e.road>.45))balcony.add(e.j);
  }
  // No balcony, and so no awning, where it would run into the house next door.
  if(!b.part)for(const e of edges)if(balcony.has(e.j)&&[.02,.25,.5,.75,.98].some(f=>{
    const [x,,z]=at(e,f*e.w,style.depth+.3,0);
    return others.some(o=>o!==b&&Math.abs(o.centre[0]-x)<60&&Math.abs(o.centre[1]-z)<60&&nearOutline(o,x,z)&&
      o.floor+o.floors*FLOOR>floor+FLOOR&&inside([x,z],o.o));
  }))balcony.delete(e.j);
  // How the balconies lie: right round, along the front only, in pairs of
  // flats with bare wall between, or at the two ends of the front.
  if(style.row==='front'&&balcony.size>1){
    const main=edges.filter(e=>balcony.has(e.j)).reduce((a,e)=>e.w*(1+Math.max(e.road,e.sea))>a.w*(1+Math.max(a.road,a.sea))?e:a);
    balcony.clear();balcony.add(main.j);
  }
  const held=(e,k)=>{
    const n=Math.max(1,Math.round(e.w/BAY_W));
    if(n<4||style.row!=='pairs'&&style.row!=='ends')return true;
    return style.row==='pairs'?k%3<2:k<Math.floor((n-1)/2)||k>=n-Math.floor((n-1)/2);
  };
  // The same front as the stretches that carry a slab, each an edge of its own.
  const stretches=e=>{
    const n=Math.max(1,Math.round(e.w/BAY_W)),out=[];
    for(let k=0;k<n;k++){
      if(!held(e,k))continue;
      const a=k;while(k+1<n&&held(e,k+1))k++;
      const u=e.w*a/n;
      out.push(!a&&k===n-1?e:{...e,p:[e.p[0]+e.t[0]*u,e.p[1]+e.t[1]*u],w:e.w*(k+1-a)/n});
    }
    return out;
  };
  // A driver sees the short return of a corner before the main elevation.
  // Glaze the first bays of that return and carry the upper balconies round
  // where there is clearance, leaving the rear service bays residential.
  const returns=new Set();
  if(b.arcade)for(const e of edges){
    const toward=e.n[1]*b.sea[0]-e.n[0]*b.sea[1];
    if(e.party||e.road>.35||toward<.82||e.gap>19||e.w<5)continue;
    const free=[.1,.5,.9].every(f=>{
      const [x,,z]=at(e,f*e.w,2.4,0);
      return freeAt(x,z,road,others,b,1.3);
    });
    if(free){balcony.add(e.j);returns.add(e.j);}
  }
  const shopEdges=new Set(family==='shop'?edges.filter(e=>(e.road>.35||b.beach&&e.sea>.3)&&e.w>2.5).map(e=>e.j):[]);
  if(b.pavilion)for(const e of edges)if(e.road>-.8)shopEdges.add(e.j);
  if(family==='shop'&&!shopEdges.size){
    const best=edges.reduce((a,e)=>e.road>a.road?e:a);
    shopEdges.add(best.j);
  }
  const RECESS=1.15,bays=e=>Math.max(1,Math.round(e.w/BAY_W));
  const loggia=(e,k)=>{
    const n=bays(e);
    if(!style.recess||k<0||k>=n||!(e.road>.45)||!balcony.has(e.j)||e.w<6)return false;
    return style.recess==='all'?true:style.recess==='ends'?k===0||k===n-1:style.recess==='middle'?n<3||k>0&&k<n-1:k%4<2;
  };
  const stoa=e=>style.stoa&&shopEdges.has(e.j)&&e.w>6&&e.road>.45;
  const stairEdge=edges.filter(e=>!balcony.has(e.j)&&e.w>4&&!e.party).sort((a,c)=>c.w-a.w)[0];
  const windows={green:[BAY.louvre,BAY.louvre,BAY.louvreShut],roll:[BAY.roll,BAY.roll,BAY.rollShut],
    modern:[BAY.picture,BAY.small,BAY.roll]}[style.shutters];
  const doors={green:[BAY.door,BAY.doorLouvre,BAY.door],roll:[BAY.door,BAY.doorRoll,BAY.doorRoll],
    modern:[BAY.door,BAY.door,BAY.doorRoll]}[style.shutters];

  // Plinth from below the ground to the ground floor, slightly proud.
  // Where the lot falls away and more than 1.3 m of it shows, the plinth is a
  // stone basement with the odd garage door, not a blank band of render.
  const exposed=e=>{let h=0;for(let u=0;u<=e.w;u+=Math.max(.5,e.w/6))h=Math.max(h,floor-groundOn(e,u));return h;};
  for(const e of edges){
    if(family!=='kiosk'&&exposed(e)>1.3){
      const nb=Math.max(1,Math.round(e.w/BAY_W)),door=hash(b.index,e.j,5)%nb;
      for(let k=0;k<nb;k++){
        const u0=e.w*k/nb,u1=e.w*(k+1)/nb;
        const t0=Math.max(floor,groundOn(e,u0)+.3),t1=Math.max(floor,groundOn(e,u1)+.3);
        const garage=k===door&&nb>2&&e.road>.2&&floor-Math.max(groundOn(e,u0),groundOn(e,u1))>2.1;
        // Whole storeys of stone from the top down to the footing.
        for(let y=0,H=Math.max(t0,t1)-b.base;y<H-.02;y+=FLOOR){
          const h=Math.min(FLOOR,H-y),hi0=y?floor-y:t0,hi1=y?floor-y:t1,lo=Math.max(t0,t1)-y-h;
          if(hi0<=lo+.02&&hi1<=lo+.02)continue;
          const uv=garage&&!y?bayUV(BAY.shutter):stoneUV(u1-u0,h);
          G.quad(at(e,u0,.05,lo),at(e,u1,.05,lo),at(e,u1,.05,hi1),at(e,u0,.05,hi0),uv,garage&&!y?plaster:WHITE);
        }
      }
      far.quad(at(e,0,.05,b.base),at(e,e.w,.05,b.base),at(e,e.w,.05,floor),at(e,0,.05,floor),PART.far_stone,WHITE);
      continue;
    }
    const steps=Math.max(1,Math.ceil(e.w/6));
    for(let k=0;k<steps;k++){
      const u0=e.w*k/steps,u1=e.w*(k+1)/steps;
      const t0=Math.max(floor,groundOn(e,u0)+.3),t1=Math.max(floor,groundOn(e,u1)+.3);
      const uv=PART[style.plinth],sx=(u1-u0)/2;
      const plinthCol=style.plinth==='white'?[.6,.59,.57]:WHITE;
      for(const [B,lod] of [[G,0],[far,1]])
        B.quad(at(e,u0,.05,b.base),at(e,u1,.05,b.base),at(e,u1,.05,t1),at(e,u0,.05,t0),
          [[uv[0],uv[1]],[uv[0]+(uv[2]-uv[0])*Math.min(1,sx),uv[1]],[uv[0]+(uv[2]-uv[0])*Math.min(1,sx),uv[3]],[uv[0],uv[3]]],
          plinthCol);
    }
  }

  // Facade storeys. Fully buried bays are skipped.
  // Render dulls toward the pavement and under the roof edge.
  const wear=.9+(hash(b.index,17)%9)/100;
  const tone=f=>scale(plaster,f<=b.street?wear:f===floors-1?.97:1);
  function storey(B,e,f,y,ring,isFar,v=0){
    const plaster=tone(f);
    const nb=Math.max(1,Math.round(e.w/BAY_W));
    const ground=family!=='kiosk'&&f===b.street;
    const shop=ground&&shopEdges.has(e.j);
    if(e.party){   // against the neighbour: bare render where it stands taller
      B.quad(at(e,0,v,y),at(e,e.w,v,y),at(e,e.w,v,y+FLOOR),at(e,0,v,y+FLOOR),bayUV(BAY.plain),plaster);
      return;
    }
    // Bays set back from the front: the shops of a stoa, or a loggia.
    const inner=k=>!isFar&&!ring&&(ground?shop&&stoa(e):f>b.street&&loggia(e,k));
    if(isFar){
      const strip=ground&&style.pilotis?'lobby':shop||family==='kiosk'?'shop':
        family==='villa'?(style.stone&&f===0?'stone':'villa'):ring==='penthouse'?'penthouse':
        balcony.has(e.j)&&f>0?'balcony':'window';
      const uv=PART['far_'+strip];
      for(let s=0;s<nb;s+=16){
        const n=Math.min(16,nb-s),u0=e.w*s/nb,u1=e.w*(s+n)/nb;
        B.quad(at(e,u0,v,y),at(e,u1,v,y),at(e,u1,v,y+FLOOR),at(e,u0,v,y+FLOOR),
          [uv[0],uv[1],uv[0]+(uv[2]-uv[0])*n/16,uv[3]],strip==='stone'?WHITE:plaster,
          strip==='shop'?scale(SHOP,.45):rnd()<style.lit*.7?scale(WARM,.6):NONE);
      }
      return;
    }
    for(let k=0;k<nb;k++){
      const u0=e.w*k/nb,u1=e.w*(k+1)/nb;
      if(Math.min(groundOn(e,u0),groundOn(e,u1))>y+FLOOR-.2&&!ring)continue;
      let tile,glow=NONE;
      if(ground&&b.landmark==='hotel'&&e.road>.3){tile=k===Math.floor(nb/2)?BAY.lobby:k%4===3?BAY.plain:b.shopBay??BAY.picture;glow=scale(WARM,.8);}
      else if(b.pavilion||ground&&returns.has(e.j)&&k>=nb-3){tile=b.shopBay;glow=shopGlow;}
      else if(shop){tile=rnd()<(b.arcade?.98:.84)?(b.shopBay??BAY.shop):BAY.shutter;glow=tile!==BAY.shutter?shopGlow:NONE;}
      else if(family==='kiosk')tile=BAY.shop;
      else if(ring==='core')tile=k===Math.floor(nb/2)&&e.road>.2?BAY.lobby:BAY.parking;
      else if(family==='villa'&&style.stone&&f===0)tile=rnd()<.5?BAY.stone:BAY.picture;
      else if(stairEdge&&e===stairEdge&&k===Math.floor(nb/2)&&family!=='villa'&&!ground)tile=BAY.stair;
      else if(ring==='penthouse')tile=e.sea>0?BAY.door:rnd.pick([BAY.picture,BAY.plain,BAY.door]);
      else if(balcony.has(e.j)&&held(e,k)&&(f>0||family==='villa'))tile=k%2===0||rnd()<.4?rnd.pick(doors):rnd.pick(windows);
      else{
        // A side wall the road can see keeps a window in every bay.
        const r=rnd(),seen=b.town&&e.gap<34&&e.road>-.35;
        tile=r<.74?rnd.pick(windows):r<.86||seen?BAY.small:BAY.plain;
      }
      if(tile===BAY.lobby)glow=WARM;
      else if(tile===BAY.stair)glow=rnd()<.6?scale(COOL,.8):NONE;
      else if(glow===NONE&&typeof tile==='number'&&tile!==BAY.plain&&tile!==BAY.stone&&tile!==BAY.parking)glow=lit();
      // Thin sun hoods on exposed side windows give the blank returns
      // some relief even when the adjoining lot rules out a full balcony.
      if(b.town&&e.gap<28&&!ring&&!balcony.has(e.j)&&u1-u0>2.2&&
        (tile===BAY.roll||tile===BAY.louvre||tile===BAY.picture)){
        const w=(u1-u0)*(tile===BAY.picture?.41:.26);
        G.box(at(e,(u0+u1)/2,.23,y+2.56),[e.t[0],0,e.t[1]],w,.065,.24,
          {side:PART.edge,bottom:PART.ceiling},plaster,{back:1});
      }
      // Side elevations: a kitchen door with its own small balcony on every
      // third window or so, a projecting sill under the others.
      if(!ring&&!ground&&f>b.street&&e.gap<34&&e.road>-.35&&!balcony.has(e.j)&&e.w>3.4&&u1-u0>2.6&&family!=='kiosk'&&b.landmark!=='hotel'&&
        typeof tile==='number'&&tile!==BAY.plain&&tile!==BAY.stair&&tile!==BAY.stone){
        const m=(u0+u1)/2,x=[e.t[0],0,e.t[1]];
        if((hash(b.index,e.j,k,83)%5)<2&&[-1.2,0,1.2].every(q=>{const p=at(e,m+q,1.25,0);return freeAt(p[0],p[2],road,others,b,1.2);})){
          const rail=PART[style.rail],rc=style.rail==='parapet'?style.accent??plaster:WHITE,h=1.3,D=.95;
          tile=doors[hash(b.index,e.j,k,f)%3];
          B.box(at(e,m,D/2,y-SLAB/2),x,h,SLAB/2,D/2,{side:PART.edge,top:PART.floor,bottom:PART.ceiling},style.trim,{back:1});
          B.quad(at(e,m-h,D,y),at(e,m+h,D,y),at(e,m+h,D,y+1),at(e,m-h,D,y+1),rail,rc);
          B.quad(at(e,m-h,0,y),at(e,m-h,D,y),at(e,m-h,D,y+1),at(e,m-h,0,y+1),[rail[0],rail[1],rail[0]+(rail[2]-rail[0])*.35,rail[3]],rc);
          B.quad(at(e,m+h,D,y),at(e,m+h,0,y),at(e,m+h,0,y+1),at(e,m+h,D,y+1),[rail[0],rail[1],rail[0]+(rail[2]-rail[0])*.35,rail[3]],rc);
        }
      }
      if(b.town&&!ring&&!ground&&f>b.street&&e.gap<34&&e.road>-.35&&!balcony.has(e.j)&&(tile===BAY.small||tile===BAY.roll)&&u1-u0>2.6&&hash(b.index,e.j,k,f,47)%3===0)
        G.box(at(e,u1-.42,.17,y+.62),[e.t[0],0,e.t[1]],.4,.28,.15,{side:PART.white,front:PART.ac},WHITE,{back:1});
      const col=tile===BAY.stone?WHITE:plaster;
      if(inner(k)){
        const i=v-RECESS,hi=y+FLOOR,W=PART.white,lintel=ground?.2:.42;
        const a0=k?u0:u0+.05,a1=k<nb-1?u1:u1-.05;
        B.quad(at(e,a0,i,y),at(e,a1,i,y),at(e,a1,i,hi),at(e,a0,i,hi),typeof tile==='number'?bayUV(tile):tile,col,glow);
        B.quad(at(e,u0,v,y+.012),at(e,u1,v,y+.012),at(e,u1,i,y+.012),at(e,u0,i,y+.012),PART.floor,WHITE);
        B.quad(at(e,u0,i,hi-.05),at(e,u1,i,hi-.05),at(e,u1,v,hi-.05),at(e,u0,v,hi-.05),PART.ceiling,col);
        B.quad(at(e,u0,v,hi-lintel),at(e,u1,v,hi-lintel),at(e,u1,v,hi),at(e,u0,v,hi),W,col);
        // The cheeks stand a pier's width in from the corner: flush with it they
        // lay in the plane of the side wall and flickered against it at night.
        const c0=k?u0:u0+.16,c1=k<nb-1?u1:u1-.16;
        if(!inner(k-1))B.quad(at(e,c0,v,y),at(e,c0,i,y),at(e,c0,i,hi),at(e,c0,v,hi),W,col);
        if(!inner(k+1))B.quad(at(e,c1,i,y),at(e,c1,v,y),at(e,c1,v,hi),at(e,c1,i,hi),W,col);
        if(!k)B.quad(at(e,u0,v,y),at(e,c0,v,y),at(e,c0,v,hi-lintel),at(e,u0,v,hi-lintel),W,col);
        if(k===nb-1)B.quad(at(e,c1,v,y),at(e,u1,v,y),at(e,u1,v,hi-lintel),at(e,c1,v,hi-lintel),W,col);
        // Piers of the stoa, dividing walls between the flats of a loggia.
        if(ground?inner(k+1):inner(k+1)&&k%2)
          B.box(at(e,u1,ground?v-.17:v-RECESS/2,y+FLOOR/2),[e.t[0],0,e.t[1]],ground?.17:.06,FLOOR/2,ground?.17:RECESS/2,{side:W},col,{top:1,bottom:1,back:!ground});
        continue;
      }
      B.quad(at(e,u0,v,y),at(e,u1,v,y),at(e,u1,v,y+FLOOR),at(e,u0,v,y+FLOOR),typeof tile==='number'?bayUV(tile):tile,col,glow);
    }
  }

  // Ground floor: pilotis around a recessed core, or a full storey.
  const coreEdges=style.pilotis?style.core.map((p,j)=>{
    const q=style.core[(j+1)%style.core.length],w=Math.hypot(q[0]-p[0],q[1]-p[1]);
    const t=[(q[0]-p[0])/w,(q[1]-p[1])/w];
    const parent=edges[j];
    return {p,q,w,t,n:[-t[1],t[0]],j:-1-j,sea:parent.sea,road:parent.road};
  }):null;
  for(const [B,isFar] of [[G,false],[far,true]]){
    for(let f=0;f<top;f++){
      const y=floor+f*FLOOR;
      if(f===0&&style.pilotis){
        if(isFar){for(const e of edges)storey(B,e,0,y,null,true,-.6);continue;}
        for(const e of coreEdges)storey(B,e,0,y,'core',false);
        continue;
      }
      // Backs and side walls deep in the grid are never seen close up: one
      // painted strip there pays for the detail along the road.
      for(const e of edges)storey(B,e,f,y,null,isFar||b.gap>45&&e.road<-.3);
    }
  }
  if(style.pilotis){
    // Underside of the first floor, paving and columns.
    G.polygon(b.o,[style.core],floor+FLOOR-.01,false,PART.ceiling,plaster);
    G.polygon(b.o,[style.core],floor+.01,true,PART.floor,[.86,.84,.8]);
    far.polygon(b.o,[],floor+FLOOR-.01,false,PART.ceiling,plaster);
    for(const e of edges){
      const n=Math.max(1,Math.round(e.w/4.8));
      for(let k=0;k<n;k++){
        const u=k===0?.25:e.w*k/n;
        G.box(at(e,u,-.25,floor+FLOOR/2),[e.t[0],0,e.t[1]],.2,FLOOR/2,.2,{side:PART.white},plaster,{top:1,bottom:1});
      }
      // A parked car along the longer, road-facing edges.
      if(e.w>6&&rnd()<.7&&b.gap<60){
        const u=rnd.range(2.6,e.w-2.6),col=rnd.pick(CARS),x=[e.t[0],0,e.t[1]];
        const c=at(e,u,-1.35,floor+.01);
        car(G,c,x,rnd.pick(['hatch','hatch','saloon','suv']),rnd.pick(PAINT));void col;
      }
    }
  }

  // A rain pipe down the bare sides, a hand's width off the corner.
  if((family==='shop'||family==='block')&&b.town&&b.gap<36)for(const e of edges){
    if(e.party||balcony.has(e.j)||e.w<5||e.gap>36||e.road<-.35)continue;
    const u=hash(b.index,e.j,29)%2?.42:e.w-.42,y0=floor+(style.pilotis?FLOOR:.1),y1=floor+top*FLOOR-.05;
    G.box(at(e,u,.075,(y0+y1)/2),[e.t[0],0,e.t[1]],.05,(y1-y0)/2,.05,{side:PART.white},lin(hash(b.index,31)%3?0xdad8d0:0x8a7a68),{top:1,bottom:1,back:1});
  }

  // Balconies: continuous slab, railing, awnings, lamps and AC units.
  const streetDetail=b.gap<36&&b.town;
  for(const e of edges.flatMap(e=>balcony.has(e.j)?stretches(e):[])){
    const D=family==='villa'?Math.min(1.4,style.depth):style.depth;
    const x=[e.t[0],0,e.t[1]],n=[e.n[0],0,e.n[1]];
    const last=family==='villa'&&top<3?Math.min(top-1,1):top-1;
    // Never let a slab reach over the road.
    const clear=Math.min(D,e.gap-1.2);
    if(clear<.9)continue;
    for(let f=1;f<=last;f++){
      const y=floor+f*FLOOR;
      const centre=at(e,e.w/2,clear/2,y-SLAB/2);
      for(const [B,isFar] of [[G,false],[far,true]]){
        B.box(centre,x,e.w/2+.02,SLAB/2,clear/2,{side:PART.edge,top:PART.floor,bottom:PART.ceiling,back:null},style.trim,
          {back:1,...(isFar?{left:1,right:1}:{})});
        // Railing along the front and both returns.
        const rail=PART[style.rail],segs=isFar?1:Math.max(1,Math.round(e.w/(b.gap>60?6:2.6)));
        const railCol=style.rail==='parapet'?style.accent??style.trim:WHITE;
        for(let s=0;s<segs;s++){
          const u0=e.w*s/segs,u1=e.w*(s+1)/segs;
          B.quad(at(e,u0,clear,y),at(e,u1,clear,y),at(e,u1,clear,y+1),at(e,u0,clear,y+1),rail,railCol);
        }
        if(isFar)continue;
        const half=[rail[0],rail[1],(rail[0]+rail[2])/2,rail[3]];
        B.quad(at(e,0,0,y),at(e,0,clear,y),at(e,0,clear,y+1),at(e,0,0,y+1),half,railCol);
        B.quad(at(e,e.w,clear,y),at(e,e.w,0,y),at(e,e.w,0,y+1),at(e,e.w,clear,y+1),half,railCol);
      }
      if(streetDetail&&e.gap<26&&(e.road>.25||returns.has(e.j))){
        // Catch the sun on a slim coping and the posts of the balustrade.
        const metal=style.rail==='rail'?lin(0x454947):lin(0xb4b7b2);
        G.box(at(e,e.w/2,clear,y+1),x,e.w/2,.029,.045,{side:PART.white},metal);
        const spans=Math.max(1,Math.round(e.w/2.5));
        for(let j=0;j<=spans;j++)
          G.face(at(e,j*e.w/spans,clear+.026,y+.5),n,x,.028,.5,PART.white,metal);
        // Hotel room fins or paired apartment screens, aligned floor to floor.
        const hotel=b.landmark==='hotel',rooms=Math.round(e.w/(hotel?3.5:6.5));
        for(let j=1;j<rooms;j++){
          const u=j*e.w/rooms,h=hotel?FLOOR-SLAB:1.8;
          G.box(at(e,u,clear*.39,y+h/2),x,.07,h/2,clear*.39,{side:PART.white},plaster,{bottom:1,back:1});
        }
        // Rail-mounted clay troughs with trailing leaves and occasional flowers.
        for(let j=0;j<spans;j++){
          const seed=hash(b.index,e.j,f,j);
          if(seed%13>1)continue;
          const u=(j+.5)*e.w/spans;
          G.box(at(e,u,clear+.13,y+.85),x,.51,.13,.14,{side:PART.white},lin(seed%3?0xb37c58:0xe9e1d2));
          G.face(at(e,u,clear+.28,y+1.06),n,x,.64,.27,seed%4?PART.hedge:PART.flowers,WHITE);
          G.face(at(e,u,clear+.12,y+1.17),UP,x,.57,.17,PART.hedge,WHITE);
        }
      }
      // Apartments: an awning, a wall lamp and perhaps an AC unit each.
      const flats=Math.max(1,Math.round(e.w/rnd.range(3.6,6)));
      for(let a=0;a<flats;a++){
        const u0=e.w*a/flats+.15,u1=e.w*(a+1)/flats-.15;
        const [tile,col]=rnd()<style.awningMix?rnd.pick(AWNING):style.awning;
        const state=rnd();
        const head=y+FLOOR-SLAB-.12;
        const uv=PART[tile];
        if(state<(style.tents??(b.arcade?.67:b.landmark==='hotel'?.19:.5))){
          const drop=rnd.range(.95,1.35),out=clear+.12;
          const segs=b.gap>60?1:Math.max(1,Math.round((u1-u0)/2));
          for(let s=0;s<segs;s++){
            const s0=u0+(u1-u0)*s/segs,s1=u0+(u1-u0)*(s+1)/segs;
            for(const B of s===0?[G,far]:[G]){
              const e0=B===far?u0:s0,e1=B===far?u1:s1;
              B.quad(at(e,e0,out,head-drop),at(e,e1,out,head-drop),at(e,e1,.05,head),at(e,e0,.05,head),uv,col);
              B.quad(at(e,e0,out,head-drop-.24),at(e,e1,out,head-drop-.24),at(e,e1,out,head-drop),at(e,e0,out,head-drop),
                [uv[0],uv[1],uv[2],uv[1]+(uv[3]-uv[1])*.25],scale(col,.92));
            }
          }
          // Side arms.
          for(const u of [u0+.05,u1-.05])
            G.quad(at(e,u,.05,head),at(e,u,out,head-drop),at(e,u,out,head-drop-.05),at(e,u,.05,head-.05),PART.white,STEEL);
        }else if(state<.85){
          G.box(at(e,(u0+u1)/2,.14,head-.06),x,(u1-u0)/2,.09,.09,{side:PART.canvas},col,{back:1,left:1,right:1});
        }
        const lamp=rnd(),ac=rnd();
        if(b.gap>60)continue;
        // Life on the balconies you pass close to: a table, somebody out.
        if(e.gap<34&&e.road>.1&&u1-u0>2.4&&clear>1.15){
          const roll=hash(b.index,e.j,f,a,3)%100,u=u0+.9+(roll%7)*.12;
          if(roll<30)tableSet(G,at(e,u,clear*.5,y+.01),x,2,false,PART[roll%2?'wood':'dark']);
          if(roll<9&&e.gap<24)person(G,at(e,u-.62,clear*.5,y+.01),x,roll+f*7+b.index,'sit');
          else if(roll>95&&e.gap<24)person(G,at(e,(u0+u1)/2,clear-.32,y+.01),n,roll+f*5+b.index,'stand');
          if(roll<30)props.balconies=(props.balconies??0)+1;
        }
        if(lamp<.55&&!loggia(e,Math.floor((u0+.5)/e.w*bays(e))))G.face(at(e,u0+.5,.03,y+2.3),n,x,.13,.17,PART.lamp,plaster,rnd()<.45?WARM:NONE);
        if(ac<.3){
          const u=rnd.range(u0+.5,u1-.5);
          G.box(at(e,u,.35,y+.3),x,.4,.28,.15,{side:PART.white,front:PART.ac},WHITE,{back:1,bottom:1});
        }
      }
    }
  }

  // Set-back storeys (retiré): a terrace ring, its railing and the storey.
  let roofOutline=b.o,roofEdges=edges,roofLevel=floor+top*FLOOR;
  for(const [tier,core] of rings.entries()){
    const y=roofLevel,outline=roofOutline,round=roofEdges;
    for(const B of [G,far])B.polygon(outline,[core],y+.02,true,PART.floor,[.92,.9,.86]);
    for(const e of round){
      const rail=PART[style.rail==='parapet'?'glassRail':style.rail],segs=Math.max(1,Math.round(e.w/2));
      for(let s=0;s<segs;s++){
        const u0=e.w*s/segs,u1=e.w*(s+1)/segs;
        G.quad(at(e,u0,0,y),at(e,u1,0,y),at(e,u1,0,y+1),at(e,u0,0,y+1),rail,WHITE);
      }
      far.quad(at(e,0,0,y),at(e,e.w,0,y),at(e,e.w,0,y+1),at(e,0,0,y+1),rail,WHITE);
    }
    const pe=core.map((p,j)=>{
      const q=core[(j+1)%core.length],w=Math.hypot(q[0]-p[0],q[1]-p[1]);
      const t=[(q[0]-p[0])/w,(q[1]-p[1])/w];
      return {p,q,w,t,n:[-t[1],t[0]],j:100*(tier+1)+j,sea:edges[j].sea,road:edges[j].road,gap:round[j].gap+2};
    });
    for(const e of pe){storey(G,e,top+tier,y,'penthouse',false);storey(far,e,top+tier,y,'penthouse',true);}
    // A pergola over part of the sea-facing terrace.
    const front=pe.reduce((a,e)=>e.sea>a.sea?e:a);
    const outer=round[front.j-100*(tier+1)];
    const depth=Math.hypot(outer.p[0]-front.p[0],outer.p[1]-front.p[1])*.7;
    if(rnd()<.5&&front.w>3&&depth>1.2){
      const x=[front.t[0],0,front.t[1]];
      const span=Math.min(front.w-.4,rnd.range(3,6)),u0=(front.w-span)/2;
      for(let u=0;u<span;u+=1)G.quad(at(front,u0+u,0,y+2.5),at(front,u0+Math.min(span,u+1),0,y+2.5),
        at(front,u0+Math.min(span,u+1),depth,y+2.5),at(front,u0+u,depth,y+2.5),
        [PART.pergola[0],PART.pergola[1],PART.pergola[2],PART.pergola[3]],WHITE);
      for(const u of [u0+.1,u0+span-.1])G.box(at(front,u,depth-.1,y+1.25),x,.06,1.25,.06,{side:PART.white},plaster,{bottom:1});
    }
    roofOutline=core;roofEdges=pe;roofLevel=y+FLOOR;
  }

  // Roof: hip roof in terracotta, or flat with a parapet and clutter.
  if(style.hip&&!rings.length){
    const e=edges,long=e[0].w>=e[1].w?0:1;
    const L=e[long],S=e[(long+1)%4];
    const over=.45,pitch=.36,h=(S.w/2+over)*pitch;
    const c0=b.o.reduce((a,p)=>[a[0]+p[0]/4,a[1]+p[1]/4],[0,0]);
    const lx=L.t,sx=S.t;
    const hl=L.w/2+over,hs=S.w/2+over,ridge=Math.max(0,hl-hs);
    const P=(a,bb,y)=>[c0[0]+lx[0]*a+sx[0]*bb,y,c0[1]+lx[1]*a+sx[1]*bb];
    const y0=roofLevel-.05,y1=y0+h;
    const corners=[P(-hl,-hs,y0),P(hl,-hs,y0),P(hl,hs,y0),P(-hl,hs,y0)];
    const r0=P(-ridge,0,y1),r1=P(ridge,0,y1);
    const uv=PART.tiles,tc=style.roofTint??[1,.97,.95];
    for(const B of [G,far]){
      // Order each face so it points up and out.
      const tri=(a,bb,c)=>{const n=cross([bb[0]-a[0],bb[1]-a[1],bb[2]-a[2]],[c[0]-a[0],c[1]-a[1],c[2]-a[2]]);
        return n[1]>0?[a,bb,c]:[a,c,bb];};
      const faces=[[corners[0],corners[1],r1,r0],[corners[2],corners[3],r0,r1]];
      for(const [a,bb,c,d] of faces){
        const [A,Bq,C]=tri(a,bb,c);
        if(A===a&&Bq===bb)B.quad(a,bb,c,d,uv,tc);else B.quad(bb,a,d,c,uv,tc);
      }
      for(const [a,bb,c] of [[corners[1],corners[2],r1],[corners[3],corners[0],r0]]){
        const [A,Bq,C]=tri(a,bb,c);
        B.quad(A,Bq,C,C,[[uv[0],uv[1]],[uv[2],uv[1]],[(uv[0]+uv[2])/2,uv[3]],[(uv[0]+uv[2])/2,uv[3]]],tc);
      }
      // Eaves soffit.
      B.polygon(corners.map(p=>[p[0],p[2]]),[b.o],y0-.01,false,PART.ceiling,plaster);
    }
  }else{
    for(const B of [G,far])B.polygon(roofOutline,[],roofLevel,true,PART.roof,[.95,.94,.92]);
    // Parapet above the roof slab, both faces visible.
    for(const e of roofEdges){
      for(const B of [G,far])B.quad(at(e,0,0,roofLevel),at(e,e.w,0,roofLevel),at(e,e.w,0,roofLevel+.65),at(e,0,0,roofLevel+.65),
        [PART.parapet[0],PART.parapet[1],PART.parapet[0]+(PART.parapet[2]-PART.parapet[0])*Math.min(1,e.w/2),PART.parapet[3]],plaster);
      G.quad(at(e,0,.06,roofLevel+.65),at(e,e.w,.06,roofLevel+.65),at(e,e.w,-.18,roofLevel+.65),at(e,0,-.18,roofLevel+.65),PART.edge,plaster);
    }
    if(!b.pavilion)roofClutter(b,style,G,far,roofOutline,roofLevel,rnd);
  }

  // Villas: a pergola on the sea side and a garden wall toward the road.
  const pool=b.pool=b.part?null:lot(b,style,G,far,road,others);
  if(family==='villa')villaGarden(b,style,G,far,road,others,pool);
  // Place the furniture after lot() so tables use the finished deck height.
  if(family==='shop'||family==='kiosk'){
    const site=b.high-b.low>1.8?{...b,lot:null}:b;
    // Keep the bevels glazed without squeezing a full sign into each one.
    const canopy=b.pavilion?new Set(edges.filter(e=>e.w>4&&e.road>-.8).map(e=>e.j)):shopEdges;
    shopFront(site,G,far,edges,canopy,plants,props);
    b.tables=site.tables;
    if(b.arcade){
      arcadeDetails(b,G,shopEdges,at,props,road,others);
      for(const j of returns){
        const e=edges[j],x=[e.t[0],0,e.t[1]],n=[e.n[0],0,e.n[1]];
        const w=e.w*Math.min(1,3/Math.round(e.w/BAY_W))-.2,y=b.entrance+2.32;
        G.box(at(e,e.w-.1-w/2,1,y),x,w/2,.12,1,{side:PART.white,bottom:PART.ceiling},b.shop.col,{back:1});
        G.face(at(e,e.w-.1-w/2,2.02,y),n,x,Math.min(1.9,w*.45),.33,PART[b.shop.sign],WHITE,SIGNLIGHT);
      }
    }
  }
  b.roofLevel=roofLevel;
  if(b.modern)modernVilla(b,style,G,far,at,top,road);
  return {roof:roofLevel+(style.hip?2:1)};
}

// The 2010s coast villa: a thin white slab sailing past the walls at the roof
// and over the ground floor, and a slatted timber screen beside the glass.
function modernVilla(b,style,G,far,at,top,road){
  const slab=(y,out,h)=>{
    let r=Math.min(out,b.gap-1.4),ring=null;
    while(r>.3&&!(ring=outset(b.o,r)))r*=.7;
    if(!ring)return;
    for(const B of [G,far]){
      B.polygon(ring,[],y+h,true,PART.roof,[.97,.96,.94]);
      B.polygon(ring,[b.o],y,false,PART.ceiling,style.plaster);
      for(let j=0;j<ring.length;j++){
        const p=ring[j],q=ring[(j+1)%ring.length];
        B.quad([p[0],y,p[1]],[q[0],y,q[1]],[q[0],y+h,q[1]],[p[0],y+h,p[1]],PART.white,style.plaster);
      }
    }
  };
  // Over the parapet, so the roof ends in one clean line.
  slab(b.floor+top*FLOOR+.42,1.05,.3);
  const rnd=random(hash(b.index,811));
  for(const e of b.edges){
    if(e.w<6||e.road<-.2&&e.sea<.2||b.gap>45)continue;
    const bays=Math.max(1,Math.round(e.w/BAY_W)),k=rnd()*bays|0,w=e.w/bays;
    const f=Math.min(top-1,b.street+(top-b.street>1?1:0)),y=b.floor+f*FLOOR;
    for(let q=0;q<9;q++)G.box(at(e,(k+(q+.5)/9)*w,.1,y+FLOOR/2-.05),[e.t[0],0,e.t[1]],.07,FLOOR/2-.1,.06,{side:PART.wood},[.95,.86,.76],{back:1,top:1,bottom:1});
    far.face(at(e,(k+.5)*w,.1,y+FLOOR/2-.05),[e.n[0],0,e.n[1]],[e.t[0],0,e.t[1]],w/2,FLOOR/2-.1,PART.wood,[.72,.64,.56]);
  }
}

// Street-level shop rhythm. The blade faces approaching traffic, while
// the fascia and bronze mullions read from the opposite pavement.
function arcadeDetails(b,G,shopEdges,at,props,road,others){
  const front=b.edges.filter(e=>shopEdges.has(e.j)).sort((a,c)=>c.w*c.road-a.w*a.road)[0];
  if(!front)return;
  const e=front,x=[e.t[0],0,e.t[1]],n=[e.n[0],0,e.n[1]],h=b.entrance;
  const bronze=lin(0x514c44),trim=lin(0xece7da);
  const bays=Math.max(1,Math.round(e.w/BAY_W));
  for(let k=0;k<=bays;k++){
    const u=e.w*k/bays;
    G.box(at(e,u,.09,h+1.12),x,.09,1.29,.1,{side:PART.white},bronze,{back:1});
  }
  const u=e.w-.65,y=h+2.55;
  G.box(at(e,u,1.26,y),x,.085,.31,.96,{side:PART.white},bronze,{back:1});
  for(const sign of [-1,1])
    G.face(at(e,u+sign*.09,1.26,y),mul(x,sign),mul(n,-sign),.93,.27,PART[b.shop.sign],WHITE,SIGNLIGHT);
  // A second business occupies the long ground-floor run.
  if(e.w>19){
    const sign=[SIGN.pharmacy,SIGN.cafe,SIGN.market,SIGN.taverna][b.index%4];
    G.box(at(e,e.w*.19,.14,y),x,2.1,.39,.1,{side:PART.white},trim);
    G.face(at(e,e.w*.19,.25,y),n,x,2,.34,PART['sign'+sign],WHITE,SIGNLIGHT);
  }
  // Beyond the tables, parallel to the kerb, clear of the service street.
  if(e.gap>6.5&&!b.shop.scooters){
    for(let k=0;k<2;k++){
      const p=at(e,e.w*.5+2.15*k,4.55,0);
      if(!freeAt(p[0],p[2],road,others,b,2))continue;
      p[1]=groundAt(p[0],p[2])+.12;
      scooter(G,p,x,PAINT[(b.index+k)%PAINT.length]);props.scooters++;
    }
  }
}

function roofClutter(b,style,G,far,outline,y,rnd){
  const room=inset(outline,1.1)??outline;
  const taken=[];
  const spot=(r,tries=24)=>{
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
    for(const [x,z] of room){x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);}
    // In the shopping street the tanks and aerials crowd the roof edge,
    // where they break the skyline from the pavement.
    const lead=b.gap<34&&b.family!=='villa'?b.edges.reduce((a,e)=>e.road*e.w>a.road*a.w?e:a):null;
    for(let k=0;k<tries;k++){
      let p=[rnd.range(x0,x1),rnd.range(z0,z1)];
      if(lead&&k<tries*.7){
        const u=rnd.range(1.2,Math.max(1.3,lead.w-1.2)),v=-rnd.range(1.4,4.2)-(style.rings.length?2:0);
        p=[lead.p[0]+lead.t[0]*u+lead.n[0]*v,lead.p[1]+lead.t[1]*u+lead.n[1]*v];
      }
      if(!inside(p,room))continue;
      if(taken.some(([q,s])=>Math.hypot(p[0]-q[0],p[1]-q[1])<r+s))continue;
      if(room.some((q,j)=>{const a=room[(j+1)%room.length];return segDist(p,q,a)<r*.8;}))continue;
      taken.push([p,r]);
      return p;
    }
    return null;
  };
  const e0=b.edges.reduce((a,e)=>e.w>a.w?e:a),x=[e0.t[0],0,e0.t[1]];
  const plaster=style.plaster;
  let head=null;
  // Stair head with a door.
  if(b.family!=='villa'&&b.family!=='kiosk'){
    const p=head=spot(1.7);
    if(p){
      for(const B of [G,far])B.box([p[0],y+1.25,p[1]],x,1.2,1.25,1.05,{side:PART.white,top:PART.roof},plaster,{bottom:1});
      G.face(add([p[0],y+1.05,p[1]],mul([-x[2],0,x[0]],1.06)),[-x[2],0,x[0]],x,.45,1.02,PART.white,[.2,.21,.21]);
      G.box([p[0],y+2.55,p[1]],x,1.35,.06,1.2,{side:PART.edge,top:PART.roof},plaster,{});
    }
  }
  // Solar water heaters face south: tank over two tilted panels.
  for(let k=0;k<style.solar;k++){
    // The first stands on the stair head, like every Athens skyline.
    const p=k===0&&head?head:spot(1.25);
    if(!p)break;
    const o=[p[0],p===head?y+2.62:y+(b.town&&b.gap<34?.5:0),p[1]],east=[0,0,-1],s=SOUTH;
    const lo=add(o,mul(s,.75)),hi=add(add(o,mul(s,-.75)),[0,1.3,0]);
    for(const dx of [-.52,.52]){
      const a=add(lo,mul(east,dx-.5)),bb=add(lo,mul(east,dx+.5)),c=add(hi,mul(east,dx+.5)),d=add(hi,mul(east,dx-.5));
      G.quad(add(a,[0,.15,0]),add(bb,[0,.15,0]),add(c,[0,.15,0]),add(d,[0,.15,0]),PART.panel,WHITE);
    }
    far.quad(add(add(lo,mul(east,-1.04)),[0,.15,0]),add(add(lo,mul(east,1.04)),[0,.15,0]),add(add(hi,mul(east,1.04)),[0,.15,0]),add(add(hi,mul(east,-1.04)),[0,.15,0]),PART.panel,WHITE);
    const tank=add(add(o,mul(s,-.95)),[0,1.7,0]);
    if(k===0&&head)far.face(tank,s,east,.85,.29,PART.tank,WHITE);
    if(b.gap<60)G.prism(tank,east,.29,1.7,6,PART.tank,WHITE);
    else G.face(tank,s,east,.85,.29,PART.tank,WHITE);
    for(const dx of [-.8,.8]){const f=add(add(o,mul(s,-.95)),mul(east,dx));
      G.quad(add(f,mul(s,-.04)),add(f,mul(s,.04)),add(add(f,mul(s,.04)),[0,1.5,0]),add(add(f,mul(s,-.04)),[0,1.5,0]),PART.white,STEEL);}
  }
  // Washing lines on some block roofs.
  if(b.family==='block'&&rnd()<.4){
    const p=spot(1.6);
    if(p){washing(G,[p[0],y,p[1]],x,2.6,1.75);b.washing=true;washing.count=(washing.count??0)+1;}
  }
  // Air-conditioning units and aerials.
  const units=b.family==='villa'?rnd()*2|0:2+(rnd()*4|0);
  for(let k=0;k<units;k++){
    const p=spot(.6,10);
    if(!p)break;
    const a=rnd()*Math.PI;
    const u=[Math.cos(a),0,Math.sin(a)],c=[p[0],y+.32,p[1]];
    if(b.gap<60)G.box(c,u,.42,.3,.16,{side:PART.white,front:PART.ac},WHITE,{bottom:1});
    else G.face(c,[-u[2],0,u[0]],u,.42,.3,PART.ac,WHITE);
  }
  const aerials=b.family==='villa'?(rnd()<.5?1:0):1+(rnd()*2|0);
  for(let k=0;k<aerials;k++){
    const p=spot(.4,10);
    if(!p)break;
    const h=rnd.range(2.2,3.4);
    G.box([p[0],y+h/2,p[1]],x,.035,h/2,.035,{side:PART.white},STEEL,{top:1,bottom:1,left:1,back:1});
    for(const dy of [.1,.55]){const z=[x[2],0,-x[0]],w=.6-dy*.5,c=[p[0],y+h-dy,p[1]];
      G.quad(add(c,mul(z,-w)),add(c,mul(z,w)),add(add(c,mul(z,w)),[0,.05,0]),add(add(c,mul(z,-w)),[0,.05,0]),PART.white,STEEL);}
    if(b.gap<70&&k===0)G.prism([p[0]+.25,y+1.15,p[1]],[.82,.57,0],.42,.06,6,PART.white,[.86,.86,.84]);
  }
}


// Within a metre of the outline's bounding box: only then can a point be inside it or within 0.8 m.
const boxes=new WeakMap();
function nearOutline(b,x,z){
  let q=boxes.get(b.o);
  if(!q){const X=b.o.map(p=>p[0]),Z=b.o.map(p=>p[1]);boxes.set(b.o,q=[Math.min(...X)-1,Math.max(...X)+1,Math.min(...Z)-1,Math.max(...Z)+1]);}
  return x>q[0]&&x<q[1]&&z>q[2]&&z<q[3];
}

// Clear of the road, other footprints and the sea.
function freeAt(x,z,road,others,self,margin=1){
  if(road(x,z,40).gap<margin)return false;
  if(groundAt(x,z)<.4)return false;
  for(const o of others)if(o!==self&&Math.abs(o.centre[0]-x)<60&&Math.abs(o.centre[1]-z)<60&&nearOutline(o,x,z)){
    if(inside([x,z],o.o)||o.o.some((q,j)=>segDist([x,z],q,o.o[(j+1)%o.o.length])<.6))return false;
  }
  return true;
}

function villaGarden(b,style,G,far,road,others,pool){
  const {rnd,edges,floor}=b;
  const at=(e,u,v,y)=>[e.p[0]+e.t[0]*u+e.n[0]*v,y,e.p[1]+e.t[1]*u+e.n[1]*v];
  const ok=(e,u,v)=>freeAt(...[at(e,u,v,0)].map(p=>[p[0],p[2]])[0],road,others,b,1.2);
  // Pergola with bougainvillea on the most seaward long edge.
  const sea=edges.filter(e=>e.w>=4).sort((a,c)=>c.sea-a.sea)[0];
  if(sea&&sea.sea>0&&!pool&&rnd()<.7){
    const D=3,span=Math.min(sea.w-.6,rnd.range(4,7)),u0=(sea.w-span)/2;
    if([0,.5,1].every(f=>ok(sea,u0+span*f,D+.3))){
      const x=[sea.t[0],0,sea.t[1]],h=2.6;
      for(let u=0;u<span;u+=1)G.quad(at(sea,u0+u,0,floor+h),at(sea,u0+Math.min(span,u+1),0,floor+h),
        at(sea,u0+Math.min(span,u+1),D,floor+h),at(sea,u0+u,D,floor+h),PART.pergola,WHITE);
      far.quad(at(sea,u0,0,floor+h),at(sea,u0+span,0,floor+h),at(sea,u0+span,D,floor+h),at(sea,u0,D,floor+h),PART.pergola,WHITE);
      for(const u of [u0+.1,u0+span/2,u0+span-.1]){
        const g=groundAt(...[at(sea,u,D,0)].map(p=>[p[0],p[2]])[0]);
        const lo=Math.min(g,floor)-.3;
        G.box(at(sea,u,D,(lo+floor+h)/2),x,.08,(floor+h-lo)/2,.08,{side:PART.white},style.plaster,{bottom:1});
      }
      G.box(at(sea,u0+span/2,D,floor+h-.1),x,span/2,.1,.07,{side:PART.edge},style.plaster,{});
      // Bougainvillea over one end of the beam.
      const u=rnd()<.5?u0:u0+span-2;
      G.quad(at(sea,u,D+.08,floor+h-1.4),at(sea,u+2,D+.08,floor+h-1.4),at(sea,u+2,D+.08,floor+h+.25),at(sea,u,D+.08,floor+h+.25),PART.flowers,WHITE);
      G.quad(at(sea,u,D+.08,floor+h+.25),at(sea,u+2,D+.08,floor+h+.25),at(sea,u+2,D-1,floor+h+.3),at(sea,u,D-1,floor+h+.3),PART.flowers,WHITE);
    }
  }
}

// The lot: a level terrace at the lowest storey, held by a stone or
// plaster retaining wall where the ground falls away. Villas get a garden
// wall with a hedge and a gate on top, and a pool when there is room.
// Returns the pool's edge when one was built.
function lot(b,style,G,far,road,others){
  const {rnd,family,floor:L}=b;
  if(family==='kiosk')return null;
  const want=family==='villa'?rnd.range(4,6):rnd.range(1.8,3);
  let r=Math.min(want,b.gap-1.4),ring=null;
  const clear=([x,z])=>road(x,z,40).gap>=1.1&&groundAt(x,z)>(b.beach?.12:.3)&&
    !others.some(o=>o!==b&&Math.abs(o.centre[0]-x)<80&&Math.abs(o.centre[1]-z)<80&&nearOutline(o,x,z)&&
      (inside([x,z],o.o)||o.o.some((q,j)=>segDist([x,z],q,o.o[(j+1)%o.o.length])<.8)));
  while(r>=.7){
    ring=outset(b.o,r);
    if(ring&&ring.every((p,j)=>{
      const q=ring[(j+1)%ring.length];
      for(let k=0;k<=4;k++)if(!clear([p[0]+(q[0]-p[0])*k/4,p[1]+(q[1]-p[1])*k/4]))return false;
      return true;
    }))break;
    ring=null;r*=.7;
  }
  b.lot=ring??b.o;
  if(!ring)return null;
  const villa=family==='villa';
  const wall=rnd()<(villa?.5:.7)&&b.gap<=45?'wall':'parapet';
  const wallCol=wall==='wall'?WHITE:style.plaster;
  // Garden walls, hedges and gates now stand on the parcel boundary
  // (Tools/town-ground.js); the terrace keeps its retaining wall and rail.
  const garden=0,hedge=false;
  const edges=ring.map((p,j)=>{
    const q=ring[(j+1)%ring.length],w=Math.hypot(q[0]-p[0],q[1]-p[1]);
    const t=[(q[0]-p[0])/w,(q[1]-p[1])/w];
    return {p,q,w,t,n:[-t[1],t[0]],road:b.edges[j].road,sea:b.edges[j].sea,j};
  });
  const at=(e,u,v,y)=>[e.p[0]+e.t[0]*u+e.n[0]*v,y,e.p[1]+e.t[1]*u+e.n[1]*v];
  const gateEdge=null;
  const gateAt=gateEdge?rnd.range(1,Math.max(1.1,gateEdge.w-2.4)):-1;
  // Pool on the seaward side, cut into the terrace.
  let pool=null,holes=[b.o];
  const se=b.edges.filter(e=>e.w>=6).sort((x,y)=>y.sea-x.sea)[0];
  if(villa&&r>=4.2&&se&&se.sea>0&&rnd()<.75){
    const len=Math.min(9,se.w-1.6),u0=(se.w-len)/2,v0=1.1,v1=Math.min(r-.9,4.6);
    if(v1-v0>=2.6){
      const P=(u,v)=>[se.p[0]+se.t[0]*u+se.n[0]*v,se.p[1]+se.t[1]*u+se.n[1]*v];
      pool=[P(u0,v0),P(u0,v1),P(u0+len,v1),P(u0+len,v0)];
      if(signedArea(pool)>0)pool.reverse();
      if(pool.every(p=>inside(p,ring)))holes=[b.o,pool];else pool=null;
    }
  }
  // Terrace deck: a lawn for villas and most blocks, grey paving otherwise.
  const lawn=villa||rnd()<.55&&family!=='shop';
  const deck=lawn?lin(rnd.pick([0xa0a874,0xa6ac78,0x9aa26e])):[.93,.93,.92];
  for(const B of [G,far])B.polygon(ring,holes,L+.03,true,lawn?PART.lawn:PART.paving,deck);
  if(pool){
    const y=L-.05;
    for(const B of [G,far])B.polygon(pool,[],y,true,PART.pool,WHITE);
    for(let j=0;j<4;j++){
      const p=pool[j],q=pool[(j+1)%4];
      // Pool sides face inward (the pool is a hole in the deck).
      G.quad([q[0],y,q[1]],[p[0],y,p[1]],[p[0],L+.03,p[1]],[q[0],L+.03,q[1]],PART.white,[.85,.9,.92]);
    }
  }
  // Retaining wall: outer face down to the ground, coping on top, and a
  // garden wall or railing above it.
  for(const e of edges){
    const deep=b.gap>45,steps=Math.max(1,Math.ceil(e.w/(deep?9:wall==='wall'?BAY_W:4)-.05));
    for(let k=0;k<steps;k++){
      const a=e.w*k/steps,c=e.w*(k+1)/steps;
      const pa=at(e,a,0,0),pc=at(e,c,0,0);
      const ga=groundAt(pa[0],pa[2]),gc=groundAt(pc[0],pc[2]);
      const bottom=Math.min(ga,gc)-.4;
      const isGate=e===gateEdge&&c>gateAt&&a<gateAt+1.5;
      const lip=family==='shop'&&e.road>.3?.035:isGate?.12:garden||.15;
      const top=L+lip;
      if(top-Math.min(ga,gc)>.45)lotWalls.push([pa[0],pa[2],pc[0],pc[2],top-Math.min(ga,gc)]);
      if(top>bottom){
        const span=Math.min(1,(c-a)/(wall==='wall'?1:2)),uv=PART[wall];
        const tile=wall==='wall'?stoneUV(c-a,top-bottom):[uv[0],uv[1],uv[0]+(uv[2]-uv[0])*span,uv[3]];
        for(const B of [G,far])B.quad(at(e,a,0,bottom),at(e,c,0,bottom),at(e,c,0,top),at(e,a,0,top),tile,wallCol);
        if(garden&&!isGate)G.quad(at(e,c,-.25,L),at(e,a,-.25,L),at(e,a,-.25,top),at(e,c,-.25,top),tile,wallCol);
        if(!deep)G.quad(at(e,a,.04,top),at(e,c,.04,top),at(e,c,-.28,top),at(e,a,-.28,top),PART.edge,style.plaster);
      }
      if(isGate)G.quad(at(e,a,-.1,L+.1),at(e,c,-.1,L+.1),at(e,c,-.1,L+1.5),at(e,a,-.1,L+1.5),PART.gate,WHITE);
      else if(hedge)for(const B of [G,far]){
        B.quad(at(e,a,-.15,top),at(e,c,-.15,top),at(e,c,-.15,top+.7),at(e,a,-.15,top+.7),PART.hedge,WHITE);
        B.quad(at(e,a,-.15,top+.7),at(e,c,-.15,top+.7),at(e,c,-.7,top+.7),at(e,a,-.7,top+.7),PART.hedge,[.9,.95,.85]);
      }else if(L-Math.min(ga,gc)>1)
        G.quad(at(e,a,-.1,top),at(e,c,-.1,top),at(e,c,-.1,top+1),at(e,a,-.1,top+1),PART.rail,WHITE);
      if(villa&&!isGate&&L-Math.min(ga,gc)>.6&&rnd()<.25)G.quad(at(e,a,.08,top-1.2),at(e,c,.08,top-1.2),at(e,c,.08,top+.5),at(e,a,.08,top+.5),PART.flowers,WHITE);
    }
  }
  return pool;
}

// A petrol station canopy in front of one low building near the road.
function fuelStation(b,G,far,road,others){
  const e=b.edges.filter(f=>f.road>.5&&f.w>=5).sort((a,c)=>c.gap-a.gap)[0];
  if(!e||e.gap<12)return false;
  const v0=3.4,D=Math.min(7,e.gap-2.5-v0);
  if(D<5)return false;
  const W=Math.min(12,e.w+4),u0=(e.w-W)/2;
  const at=(u,v,y)=>[e.p[0]+e.t[0]*u+e.n[0]*v,y,e.p[1]+e.t[1]*u+e.n[1]*v];
  for(const [u,v] of [[u0,v0],[u0+W,v0],[u0,v0+D],[u0+W,v0+D]])
    if(!freeAt(at(u,v,0)[0],at(u,v,0)[2],road,others,b,1.2))return false;
  const g=groundAt(at(e.w/2,v0+D/2,0)[0],at(e.w/2,v0+D/2,0)[2]);
  const y=g+5.2,x=[e.t[0],0,e.t[1]];
  for(const B of [G,far]){
    B.box(at(e.w/2,v0+D/2,y),x,W/2,.45,D/2,{side:PART.white,front:PART.white,bottom:PART.ceiling,top:PART.roof},[.96,.96,.95],{});
    B.face(at(e.w/2,v0+D+.02,y),[e.n[0],0,e.n[1]],x,Math.min(3,W/2-.5),.36,PART['sign'+SIGN.fuel],WHITE,SIGNLIGHT);
  }
  // Downlights under the canopy.
  for(let k=0;k<4;k++)G.face(at(u0+W*(k+.5)/4,v0+D/2,y-.46),[0,-1,0],x,.5,.5,PART.lamp,WHITE,WARM);
  for(const [u,v] of [[u0+1.5,v0+1.2],[u0+W-1.5,v0+1.2],[u0+1.5,v0+D-1.2],[u0+W-1.5,v0+D-1.2]]){
    const gg=groundAt(at(u,v,0)[0],at(u,v,0)[2]);
    G.box(at(u,v,(gg-.3+y)/2),x,.18,(y-gg+.3)/2,.18,{side:PART.white},[.92,.92,.9],{top:1,bottom:1});
  }
  for(const u of [e.w/2-2.2,e.w/2+2.2]){
    const gg=groundAt(at(u,v0+D/2,0)[0],at(u,v0+D/2,0)[2]);
    G.box(at(u,v0+D/2,gg+.2),x,1.6,.2,.5,{side:PART.white},[.8,.8,.78],{bottom:1});
    G.box(at(u,v0+D/2,gg+1.2),x,.35,.8,.3,{side:PART.white,front:PART.pump,back:PART.pump},WHITE,{});
  }
  return true;
}

// ---------------------------------------------------------------- material

function townMaterial(){
  const material=new T.MeshStandardMaterial({name:'Riviera facades',vertexColors:true,roughness:.86,
    metalness:0,side:T.DoubleSide,alphaTest:.5});
  const uniforms={townDusk:{value:0},townB:{value:null},townC:{value:null},maskA:{value:null},maskB:{value:null},maskC:{value:null}};
  material.userData.uniforms=uniforms;
  if(typeof document!=='undefined'){
    const {A,AM,B,BM,C,CM}=paintAtlases();
    const tex=(c,srgb)=>{
      const t=new T.CanvasTexture(c);
      t.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;
      t.anisotropy=4;
      t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;
      return t;
    };
    material.map=tex(A,true);
    uniforms.townB.value=tex(B,true);
    uniforms.townC.value=tex(C,true);
    uniforms.maskA.value=tex(AM,false);
    uniforms.maskB.value=tex(BM,false);
    uniforms.maskC.value=tex(CM,false);
  }
  // Three sheets side by side in u: facades 0..1, parts 1..2, ground and life 2..3.
  const sample=`
    vec2 townUV=vMapUv;float townSheet=floor(townUV.x);townUV.x-=townSheet;
    vec4 townTexel=townSheet<.5?texture2D(map,townUV):townSheet<1.5?texture2D(townB,townUV):texture2D(townC,townUV);
  `;
  material.onBeforeCompile=s=>{
    Object.assign(s.uniforms,uniforms);
    // Multisampled edges read the atlas inside the triangle, or the lit window
    // of the next tile leaks into a dotted line up the corners of a house.
    const centroid=(src,chunk)=>src.replace(`#include <${chunk}>`,T.ShaderChunk[chunk].replace('varying vec2 vMapUv;','centroid varying vec2 vMapUv;'));
    s.vertexShader=centroid(s.vertexShader,'uv_pars_vertex');s.fragmentShader=centroid(s.fragmentShader,'uv_pars_fragment');
    s.vertexShader='attribute vec3 glow;\nvarying vec3 vGlow;\n'+s.vertexShader.replace('#include <color_vertex>','#include <color_vertex>\nvGlow=glow;');
    s.fragmentShader='uniform sampler2D townB,townC,maskA,maskB,maskC;uniform float townDusk;varying vec3 vGlow;vec4 townMask;\n'+s.fragmentShader
      .replace('#include <map_fragment>',sample+`
        townMask=townSheet<.5?texture2D(maskA,townUV):townSheet<1.5?texture2D(maskB,townUV):texture2D(maskC,townUV);
        diffuseColor*=townTexel;`)
      .replace('#include <color_fragment>',`diffuseColor.rgb*=mix(vec3(1.),vColor,townMask.g);
        // A lit room is seen through its glass: the lamps outside do not light
        // the picture of the room as if it were paint on the pane.
        diffuseColor.rgb*=1.-.85*townMask.r*step(.004,vGlow.r)*clamp(townDusk,0.,1.);`)
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.12,townMask.b);')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=townMask.r*vGlow*townDusk*(townTexel.rgb*2.4+.04);');
  };
  // Shadows honour the cut-outs on every sheet.
  const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,alphaTest:.5,map:material.map,side:T.DoubleSide});
  depth.onBeforeCompile=s=>{
    s.uniforms.townB=uniforms.townB;s.uniforms.townC=uniforms.townC;
    s.fragmentShader='uniform sampler2D townB,townC;\n'+s.fragmentShader.replace('#include <map_fragment>',sample+'diffuseColor*=townTexel;');
  };
  return {material,depth,uniforms};
}

function stationPoint(course,s,u){
  const i=Math.floor(s/2),p=course.points[i],q=course.points[i+1];
  const dx=q[0]-p[0],dz=q[1]-p[1],d=u/Math.hypot(dx,dz),f=s/2-i;
  return [p[0]+dx*f-dz*d,p[1]+dz*f+dx*d];
}

// Pale stone perimeter and darker joint courses around the marina apron.
// Drape over the terrain in two-metre panels, leaving the service lane open.
function marinaCourt(course,cellAt){
  const P=(s,u)=>{
    const [x,z]=stationPoint(course,s,u);
    return [x,groundAt(x,z)+.088,z];
  };
  let panels=0;
  for(let s=4800;s<4900;s+=2)for(let u=12;u<26;u+=2){
    const a=P(s,u),b=P(s+2,u),c=P(s+2,u+2),d=P(s,u+2);
    const cell=cellAt(a[0],a[2]);
    const edge=u===12||u===24||s%20===0;
    const col=edge?lin(0xcbbfae):lin(0xf8efe0);
    for(const B of [cell.detail,cell.far])B.quad(d,c,b,a,PART.paving,col);
    panels++;
  }
  return panels;
}

// The 7330 survey item is an entrance on a limestone cut. The generic
// landmark builder treats it as an occupied building right on the kerb.
// Recess the ironwork and step white piers down toward the two flanks.
function venueGate(course,cellAt){
  const [x,z]=stationPoint(course,7330,-10.15);
  const a=stationPoint(course,7329,0),b=stationPoint(course,7331,0);
  const [tx,tz]=norm2([b[0]-a[0],b[1]-a[1]]);
  const axis=[tx,0,tz],out=[-tz,0,tx],floor=groundAt(x,z)+.3;
  const at=(u,v,h)=>[x+tx*u-tz*v,floor+h,z+tz*u+tx*v];
  const cell=cellAt(x,z),stone=lin(0xfaf8f1),navy=lin(0x213044);
  for(const B of [cell.detail,cell.far]){
    for(const side of [-1,1])for(let k=0;k<4;k++){
      const h=4.8-.93*k;
      B.box(at(side*(3.25+.83*k),-.1,(h-1.6)/2),axis,.42,(h+1.6)/2,.59,
        {side:PART.white,top:PART.edge},stone,{bottom:1});
    }
    B.box(at(0,0,4.27),axis,3.35,.55,.55,{side:PART.white},stone);
    B.box(at(0,.58,4.24),axis,2.7,.45,.07,{side:PART.white},navy);
    B.box(at(0,-.24,1.4),axis,2.85,2.1,.07,{side:PART.dark},navy);
    for(const side of [-1,1])B.face(at(1.42*side,-.13,1.55),out,axis,1.42,1.58,PART.gate,WHITE);
  }
  // Slim illuminated letter strokes on the navy entrance panel.
  const strokes=[[-.99,.29,-.99,-.29],[-.99,-.29,-.64,-.29],[-.41,.29,-.41,-.29],
    [-.18,.29,.04,-.29],[.04,-.29,.26,.29],[.5,.29,.5,-.29],
    [.5,.29,.9,.29],[.5,0,.8,0],[.5,-.29,.9,-.29]];
  for(const [u,v,w,h] of strokes){
    const len=Math.hypot(w-u,h-v);
    cell.detail.face(at((u+w)/2,.665,4.24+(v+h)/2),out,
      [(w-u)*tx/len,(h-v)/len,(w-u)*tz/len],len/2+.03,.037,PART.glowPanel,WHITE,SIGNLIGHT);
  }
  return {x,z,floor};
}

// -------------------------------------------------------------- the town
// People where they would be: waiting at the bus shelters, and strolling or
// looking at the sea along the promenades. All stand well back from the
// kerb, never on the road. Baked into the town mesh, about 150 triangles each.
function pedestrians(course,road,plan,cellAt,props){
  const rnd=random(2026),pts=course.points;
  // The street's walls and shelters are built after the town and stand
  // further out where the median was widened (course-street.js shiftFor):
  // a walker steps to the far side of a wall, and nobody stands in a shelter.
  const lines=(course.street??[]).flatMap(f=>f.items??[]).filter(i=>/^(wall|fence|hedge|bus_shelter)$/.test(i.type)&&/^(left|right)$/.test(i.side));
  const clear=(s,u)=>{
    const [x,z]=stationPoint(course,s,u),edge=Math.abs(u)-road(x,z,30).gap,side=Math.sign(u);
    for(const i of lines){
      const shelter=i.type==='bus_shelter',a=+i.s,over=shelter?2.4:.4;
      if(Math.sign(i.u)!==side||s<a-over||s>a+(shelter?0:+i.length||0)+over)continue;
      const at=Math.max(Math.abs(i.u)+medianWidening(s),edge+(shelter?2.1:.75)),d=Math.abs(u)-at;
      if(shelter?Math.abs(d)<1.2:Math.abs(d)<.6)return shelter?null:side*(at+.9);
    }
    return u;
  };
  const put=(s,want,turn,pose)=>{
    const u=clear(s,want);
    if(u===null)return;
    const [x,z]=stationPoint(course,s,u);
    if(u!==want&&standing.some(q=>Math.hypot(q[0]-x,q[1]-z)<q[2]+.4))return;
    const y=groundAt(x,z),i=Math.round(s/2);
    if(road(x,z,30).gap<2.6||Math.abs(y-pts[i][2])>1.6||y<.35||plan.inFootprint(x,z,null))return;
    // Flat, open ground only: not on a wall, a planter or a bank.
    if([[.8,0],[-.8,0],[0,.8],[0,-.8]].some(([a,c])=>Math.abs(groundAt(x+a,z+c)-y)>.16))return;
    const yaw=Math.atan2(pts[i+1][1]-pts[i-1][1],pts[i+1][0]-pts[i-1][0])+turn;
    person(cellAt(x,z).detail,[x,y+.02,z],[Math.cos(yaw),0,Math.sin(yaw)],s+u|0,pose);
    props.people=(props.people??0)+1;
  };
  for(const seg of course.street??[])for(const it of seg.items??[]){
    if(it.type!=='bus_shelter'||it.s>10540)continue;
    const side=Math.sign(it.u),n=1+(rnd()*2.4|0);
    for(let k=0;k<n;k++)put(it.s+(k%2?-1:1)*(3+k*.7),it.u+side*rnd.range(-.3,.5),rnd.range(-.5,.5)+(it.u<0?0:Math.PI),'stand');
  }
  // Shoppers on the pavement of the shopping street, between the kerb and
  // the tables, where scooters and bins leave room.
  for(let s=4550+rnd.range(0,12);s<5300;s+=rnd.range(7,20)){
    for(let u=-9;u>-15;u-=.4){
      const [x,z]=stationPoint(course,s,u);
      if(road(x,z,30).gap<4)continue;
      if(standing.some(q=>Math.hypot(q[0]-x,q[1]-z)<q[2]+.6))break;
      const dir=rnd()<.5?0:Math.PI,still=rnd()<.2;
      put(s,u,still?rnd.range(0,6.3):dir+rnd.range(-.15,.15),still?'stand':'walk');
      if(rnd()<.35)put(s+rnd.range(-.2,.2),u-.7,dir,'walk');
      break;
    }
  }
  // Promenade stretches on the sea side: [from, to, offset, spacing].
  for(const [a,z,u,gap] of [[262,700,12.4,34],[4700,5290,17.5,46]])
    for(let s=a+rnd.range(4,20);s<z;s+=rnd.range(.6,1.4)*gap){
      const pair=rnd()<.45,sea=rnd()<.3,dir=rnd()<.5?0:Math.PI;
      put(s,u,sea?Math.PI/2:dir+rnd.range(-.12,.12),sea?'stand':'walk');
      if(pair)put(s+rnd.range(-.15,.15),u+.75,sea?Math.PI/2:dir,sea?'stand':'walk');
    }
}

// Between the parked cars and the shop tables: scooters nosed in to the kerb,
// the municipal bins in pairs, a delivery crate or two.
function kerbLife(list,road,cellAt,props){
  for(const whole of list){
    if(!whole.town||whole.family!=='shop'||whole.beach||whole.pavilion)continue;
    for(const b of whole.parts??[whole]){
      const e=b.edges.reduce((a,f)=>f.road*f.w>a.road*a.w?f:a),rnd=random(hash(b.index,b.s,733));
      if(e.gap<6.2||e.gap>16||e.w<6)continue;
      const x=[e.t[0],0,e.t[1]],n=[e.n[0],0,e.n[1]],G=cellAt(...b.centre).detail;
      const spot=(u,gap)=>{
        // Step out from the wall until the kerb is `gap` metres away.
        let p=null;
        for(let v=e.gap-gap+1.5;v>3.6;v-=.4){
          const X=e.p[0]+e.t[0]*u+e.n[0]*v,Z=e.p[1]+e.t[1]*u+e.n[1]*v;
          if(road(X,Z,40).gap>=gap){p=[X,groundAt(X,Z)+.1,Z];break;}
        }
        if(!p||!freeAt(p[0],p[2],road,list,b,gap-.1)||standing.some(q=>Math.hypot(q[0]-p[0],q[1]-p[2])<q[2]+.7))return null;
        if([[.7,0],[-.7,0],[0,.7],[0,-.7]].some(([a,c])=>Math.abs(groundAt(p[0]+a,p[2]+c)+.1-p[1])>.2))return null;
        return p;
      };
      const u0=rnd.range(1,Math.max(1.1,e.w-5)),count=rnd()<.7?2+(rnd()*3|0):0;
      for(let k=0;k<count;k++){
        const p=spot(u0+k*.85,3.1);
        if(!p)continue;
        const a=rnd.range(-.25,.25),c=Math.cos(a),d=Math.sin(a);
        scooter(G,p,[n[0]*c+x[0]*d,0,n[2]*c+x[2]*d],rnd.pick(PAINT));standing.push([p[0],p[2],.42,'table']);props.scooters++;
      }
      if(rnd()<.45)for(const k of [0,1]){
        const p=spot(e.w-1.2-k*1.4,2.7);
        if(p){bin(G,p,x);standing.push([p[0],p[2],.55,'table']);props.bins=(props.bins??0)+1;}
      }
    }
  }
}

// A 320 m cell can straddle the camera even when most of its buildings
// are behind us. Test short runs of adjacent triangles in mesh space.
// Preserve index order and restore the source before shadows or raycasts.
function trimDetail(mesh){
  const g=mesh.geometry,source=g.index,position=g.attributes.position;
  const stride=3*32,blocks=[],point=new T.Vector3();
  const clip=new T.Matrix4(),frustum=new T.Frustum();
  for(let start=0;start<source.count;start+=stride){
    const box=new T.Box3(),end=Math.min(start+stride,source.count);
    for(let i=start;i<end;i++)box.expandByPoint(point.fromBufferAttribute(position,source.array[i]));
    blocks.push({box:box.expandByScalar(.02),shown:false});
  }
  const before=mesh.onBeforeRender;
  let compact,count=0;
  mesh.onBeforeRender=function(renderer,scene,camera,...args){
    before.call(this,renderer,scene,camera,...args);
    if(renderer.getRenderTarget()||!mesh.frustumCulled)return;
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(clip);
    let changed=false;
    for(const block of blocks){
      const shown=frustum.intersectsBox(block.box);
      if(shown!==block.shown){block.shown=shown;changed=true;}
    }
    if(changed){
      count=0;
      for(let i=0;i<blocks.length;i++)if(blocks[i].shown){
        compact??=new T.BufferAttribute(new source.array.constructor(source.count),1).setUsage(T.DynamicDrawUsage);
        const end=Math.min((i+1)*stride,source.count);
        for(let j=i*stride;j<end;j++)compact.array[count++]=source.array[j];
      }
      if(count){
        compact.clearUpdateRanges();
        compact.addUpdateRange(0,count);
        compact.needsUpdate=true;
      }
    }
    if(count)g.setIndex(compact);
    g.setDrawRange(0,count);
  };
  mesh.onAfterRender=()=>g.setIndex(source).setDrawRange(0,Infinity);
}

// The main camera can see dozens of distant cells at once. Keep the
// individual massing meshes for mirrors, probes and the far shadow swap.
// quality.js disables automatic LOD updates for those offscreen views.
// For the screen, collect the same LOD decisions into one indexed draw.
function batchMassing(group,lods){
  const cells=lods.map(lod=>lod.levels[1].object);
  const g=mergeGeometries(cells.map(m=>m.geometry));
  const position=g.attributes.position,index=g.index;
  const source=index.array.slice();
  index.setUsage(T.DynamicDrawUsage);
  const point=new T.Vector3(),clip=new T.Matrix4(),frustum=new T.Frustum();
  const ranges=[];
  let vertex=0,offset=0;
  // All cells are translations in the road group's frame. Convert once,
  // leaving the per-cell geometry and its local bounds intact.
  for(const [i,lod] of lods.entries()){
    const cell=cells[i],end=vertex+cell.geometry.attributes.position.count;
    for(;vertex<end;vertex++){
      point.fromBufferAttribute(position,vertex).add(lod.position);
      position.setXYZ(vertex,point.x,point.y,point.z);
    }
    const start=offset;
    offset+=cell.geometry.index.count;
    ranges.push({lod,start,end:offset,box:new T.Box3().setFromBufferAttribute(cell.geometry.attributes.position)
      .translate(lod.position).expandByScalar(.02),shown:false});
  }
  const mesh=new T.Mesh(g,cells[0].material);
  mesh.name='Town skyline draw';
  mesh.receiveShadow=true;
  mesh.userData.ownShading=true;
  mesh.onBeforeRender=cells[0].onBeforeRender;

  // Like PropsLOD, run during projection, after the per-cell LODs and
  // before Three visits this switcher's child. The warmer disables both.
  const batch=new T.Object3D();
  batch.name='Town skyline';
  batch.isLOD=batch.autoUpdate=batch.userData.ownShading=true;
  batch.geometry=g;
  batch.add(mesh);
  for(const lod of lods){
    trimDetail(lod.levels[0].object);
    lod.update=function(camera){
      T.LOD.prototype.update.call(this,camera);
      if(batch.visible&&batch.autoUpdate)this.levels[1].object.visible=false;
    };
  }
  batch.update=camera=>{
    // All town LODs are manual during a mirror or probe pass. Retain the
    // screen selection so the next main draw can reuse its uploaded index.
    if(!lods[0].autoUpdate){mesh.visible=false;return;}
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(batch.matrixWorld);
    frustum.setFromProjectionMatrix(clip);
    let changed=false,any=false;
    for(const r of ranges){
      const lod=r.lod;
      const shown=lod.visible&&lod.autoUpdate&&lod.getCurrentLevel()===1&&frustum.intersectsBox(r.box);
      if(shown!==r.shown){r.shown=shown;changed=true;}
      if(shown)any=true;
    }
    mesh.visible=any;
    if(!changed||!any)return;
    let n=0;
    for(const r of ranges)if(r.shown){
      index.array.set(source.subarray(r.start,r.end),n);
      n+=r.end-r.start;
    }
    g.setDrawRange(0,n);
    index.clearUpdateRanges();
    index.addUpdateRange(0,n);
    index.needsUpdate=true;
  };
  group.add(batch);
}


export function windowStrength(light,fog=0){
  return light==='night'?1.65:light==='dusk'?1:light==='golden'?.45:light==='sunrise'?.25:!light&&fog>.0031?1:0;
}

// The audit describes a *run* of shops. courseStreet would otherwise build
// a single 370 m solid across the shop windows and both side streets.
export function claimFrontage(course){
  for(const file of course.street??[])for(const item of file.items??[]){
    // 230, 380, 4000 and 6380 are footprints in town-map.js, 7270 is the Live
    // Stage there. (The street's box at 4000 was painted green after the
    // mesh fence its note mentions.)
    if(item.type==='landmark_building'&&[230,380,4000,6380,7270,7330].includes(item.s)&&item.side==='left')
      item.drawnBy='course-town';
    if(item.type==='shop_front'&&(
      item.side==='left'&&item.s===4935&&item.length===370||
      item.side==='right'&&item.s===4720&&item.u===16))
      item.drawnBy='course-town';
  }
}

export function townBuildings(course){
  const road=roadIndex(course);
  const list=town.buildings.map((entry,k)=>survey(entry,k,road,course)).filter(Boolean);
  // Last frontage beyond the 5262 side street is absent from the OSM
  // extract. Approximate the surveyed run with a stepped corner block,
  // explicitly separate from the source footprints (2750-5500 audit).
  const i=2644;
  if(course.points[i+1]&&!list.some(b=>Math.abs(b.s-i*2)<17&&b.gap<24)){
    const o=[[5276,-16],[5292,-16],[5292,-18],[5301,-18],[5301,-32],[5276,-32]]
      .map(([s,u])=>stationPoint(course,s,u));
    const b=survey([i,24,12.4,4,o],town.buildings.length,road,course);
    if(b&&b.low>.3&&b.gap>5){b.inferred=true;list.push(b);}
  }
  // Survey 4720, just past the access apron. The small glass pavilion
  // has no polygon in the extract. Clip the two corners facing the road.
  const cafe=[[4720,20],[4722,18],[4732,18],[4734,20],[4734,25],[4720,25]]
    .map(([s,u])=>stationPoint(course,s,u));
  const b=survey([2364,21,3.1,1,cafe],town.buildings.length+1,road,course);
  if(b&&b.low>.3&&b.gap>5){
    b.inferred=true;b.pavilion=true;b.family='shop';list.push(b);
  }
  return {road,list};
}

// performance round 4: the build is a generator (yield between pieces of
// work) so the loading page can run it in slices (Tools/steps.js);
// buildTown() drains it in one go as before.
// Outside buildTownSteps: a function made in there keeps all its working data for as long as the mesh lives.
function duskUpdate(dusk){
  return (renderer,scene)=>{
    const {daylight,townWindowStrength}=scene.userData;
    dusk.value=townWindowStrength??windowStrength(daylight,scene.fog?.density);
  };
}
function castInShadow(mesh){
  const g=mesh.geometry,full=g.index;
  mesh.onBeforeShadow=()=>g.setIndex(g.userData.cast);
  mesh.onAfterShadow=()=>g.setIndex(full);
}
export function buildTown(group,course){return drain(buildTownSteps(group,course));}
export function* buildTownSteps(group,course){
  const {road,list}=townBuildings(course);
  const {material,depth,uniforms}=townMaterial();
  const cells=new Map();
  const report={buildings:[],triangles:{detail:0,far:0},chunks:0,families:{},
    props:{cars:0,scooters:0,tables:0,fridges:0,pots:0,stringLights:0,pergolas:0,washing:0},parcels:0};
  const props=report.props,plants=[];
  const tally=report.tally={};
  const total=()=>{let d=0,f=0;for(const c of cells.values()){d+=c.detail.triangles;f+=c.far.triangles;}return [d,f];};
  let mark=[0,0];
  const ms=report.ms={};let clock=performance.now();
  const count=name=>{const t=total();tally[name]=[t[0]-mark[0],t[1]-mark[1]];mark=t;const now=performance.now();ms[name]=Math.round(now-clock);clock=now;};
  const cellAt=(x,z)=>{
    const key=Math.floor(x/CELL)+','+Math.floor(z/CELL);
    if(!cells.has(key))cells.set(key,{detail:new Builder(),far:new Builder(),items:[]});
    return cells.get(key);
  };
  // One petrol station on a single-storey building in or near Varkiza.
  const fuel=list.find(b=>b.levels<=2&&b.family==='villa'&&b.s>4400&&b.s<6600&&b.gap>14&&b.gap<30&&b.area>60&&b.area<400&&
    b.edges.some(e=>e.road>.6&&e.w>=8));
  if(fuel)fuel.family='shop';
  // Landmarks: a church, a hotel and a small supermarket in Varkiza.
  const centre=4650;
  const holy=list.filter(b=>b.town&&b!==fuel&&b.family!=='shop'&&b.family!=='kiosk'&&!b.beach&&b.gap>10&&b.gap<70&&churchFits(b))
    .sort((a,b)=>Math.abs(a.s-centre)-Math.abs(b.s-centre))[0];
  if(holy)holy.landmark='church';
  const hotel=list.filter(b=>!b.hint&&b.approach&&b.s>4200&&!b.landmark&&b.family==='block'&&b.gap<26&&b.floors>=4)
    .sort((a,b)=>b.floors*b.area-a.floors*a.area)[0];
  if(hotel)hotel.landmark='hotel';
  for(const b of list)if(b.hint?.hotel)b.landmark='hotel';
  const upper=list.filter(b=>!b.hint&&b.approach&&b.s<4200&&b.family==='block'&&b.gap<20)
    .sort((a,b)=>b.area-a.area)[0];
  if(upper)upper.landmark='hotel';
  const market=list.filter(b=>b.arcade&&!b.landmark&&b!==fuel&&b.s>5050&&b.s<5190&&b.levels<=3&&b.area>=140&&b.gap<40&&!b.beach&&b.family!=='kiosk'&&
    b.edges.some(e=>e.road>.5&&e.w>=8)).sort((a,b)=>b.area/(1+b.levels)-a.area/(1+a.levels))[0];
  if(market){market.landmark='super';market.family='shop';}
  for(const b of list)if(b!==fuel&&(b.parts=rowHouses(b,road)))report.rows=(report.rows??0)+b.parts.length;
  assignShops(list.filter(b=>!b.pavilion).flatMap(b=>b.parts??[b]));
  const pavilion=list.find(b=>b.pavilion);
  if(pavilion){
    pavilion.shop={trade:'cafe',sign:'sign'+SIGN.cafe,canopy:'scallop',tex:'stripe',
      col:lin(0x608581),tables:'plain',lights:true};
    pavilion.shopBay=PART.shopCafe;
  }
  for(const b of list){
    const cell=cellAt(...b.centre);
    const style=dressing(b,list);
    b.plaster=style.plaster;
    let roof;
    if(b.landmark==='church'){
      ({roof}=church(b,cell.detail,cell.far,plants,road));
      lot(b,style,cell.detail,cell.far,road,list);
      b.family='church';
    }else{
      if(b.parts){
        // One lot under the row, then house by house.
        b.pool=lot(b,style,cell.detail,cell.far,road,list);b.shop=b.parts[0].shop;roof=0;
        for(const h of b.parts){
          h.lot=b.lot;
          roof=Math.max(roof,makeBuilding(h,dressing(h,list),cell.detail,cell.far,road,list.filter(o=>o!==b),plants,props).roof);
        }
      }else ({roof}=makeBuilding(b,style,cell.detail,cell.far,road,list,plants,props));
      if(b.landmark==='hotel')b.hotelSign=hotelDressing(b,cell.detail,cell.far,b.roofLevel??roof-1);
    }
    if(b===fuel&&fuelStation(b,cell.detail,cell.far,road,list))b.family+='+fuel';
    cell.items.push(b);
    report.families[b.family]=(report.families[b.family]??0)+1;
    report.buildings.push({index:b.index,s:b.s,family:b.family,base:b.base,floor:b.floor,floors:b.floors,
      roof,samples:b.samples,ground:b.ground,outline:b.o,lot:b.lot??b.o,pool:!!b.pool,gap:b.gap,landmark:b.landmark,
      trade:b.shop?.trade,canopy:b.shop?.canopy,arcade:b.arcade,marina:b.marina,inferred:!!b.inferred});
    if(b.lot&&b.lot!==b.o)report.lots=(report.lots??0)+1;
    yield;
  }
  report.marinaPanels=marinaCourt(course,cellAt);
  report.venueGate=venueGate(course,cellAt);
  count('buildings');
  yield;
  // The land between: banks, parcels, empty plots and side streets.
  const plan=yield* planGroundSteps(list,road,course);
  count('plan');
  yield;
  banks(plan,road,course,cellAt,plants,report);
  count('banks');
  yield;
  yield* ownershipSteps(plan,list,road);
  count('ownership');
  yield;
  emptyPlots(plan,road,course,cellAt,plants,report);
  count('emptyPlots');
  yield;
  for(const [k,b] of list.entries()){
    if(b.family==='kiosk'||b.beach||b.marina)continue;
    const cell=cellAt(...b.centre);
    const ring=parcel(b,k,plan,road,cell.detail,cell.far,plants,props,random(hash(b.index,99)));
    const entry=report.buildings.find(r=>r.index===b.index);
    if(ring){report.parcels++;entry.parcel=ring;}
    yield;
  }
  count('parcels');
  yield;
  wildGround(plan,road,list,cellAt,plants,report);
  count('wild');
  yield;
  kerbLife(list,road,cellAt,props);
  pedestrians(course,road,plan,cellAt,props);
  count('people');
  report.streetLamps=streets(plan,road,cellAt,plants,props,report).lamps;
  count('streets');
  yield;
  // Garden plants through the vegetation lane's batching, bands and wind.
  // Nothing grows inside a building, on the road or in the sea.
  const beds=new Set();
  const kept=plants.filter(p=>{
    if(plan.inFootprint(p.x,p.z,null)||road(p.x,p.z,30).gap<=.6||groundAt(p.x,p.z)<=.1)return false;
    // Leave room between neighbouring crowns on the stepped villa lots.
    if(p.i>=1950&&p.i<=2220){
      const size=/^(olive|pine|date|fan|cypress)$/.test(p.kind)?4.5:2.1;
      const key=size+':'+Math.floor(p.x/size)+','+Math.floor(p.z/size);
      if(beds.has(key))return false;
      beds.add(key);
    }
    return true;
  });
  plants.length=0;plants.push(...kept);
  for(const p of plants){
    p.i=Math.max(0,Math.min(course.points.length-1,Math.round(p.i??0)));
  }
  // Shop windows as light sources for spill onto the pavement (see REPORT).
  report.spill=shopFront.spill??[];shopFront.spill=[];
  props.washing=washing.count??0;washing.count=0;
  report.plants=plants.length;
  // The plan holds about a million cells: only keep it for Node tools.
  if(typeof window==='undefined'){report.plan=plan;report.debugList=list;}
  if(typeof window==='undefined')report.plantList=plants;
  if(plants.length)report.flora=plantFlora(group,plants,'Town gardens');
  count('flora');
  yield;
  if(typeof window!=='undefined')window.rivieraTown=report;
  // One uniform across both LODs, all cells and all three atlases. The
  // atmosphere can animate scene.userData.townWindowStrength continuously.
  report.windowStrength=uniforms.townDusk;
  const update=duskUpdate(uniforms.townDusk);
  for(const [key,cell] of cells){
    cells.delete(key); // its builders (120 MB in all) go as soon as its meshes exist
    if(!cell.detail.triangles)continue;
    // Bounds from the detailed geometry itself.
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,z0=Infinity,z1=-Infinity;
    const Pd=cell.detail.P;
    for(let k=0;k<cell.detail.v*3;k+=3){
      x0=Math.min(x0,Pd[k]);x1=Math.max(x1,Pd[k]);y0=Math.min(y0,Pd[k+1]);y1=Math.max(y1,Pd[k+1]);z0=Math.min(z0,Pd[k+2]);z1=Math.max(z1,Pd[k+2]);
    }
    const origin=[(x0+x1)/2,(y0+y1)/2,(z0+z1)/2],radius=Math.hypot(x1-x0,z1-z0)/2;
    const lod=new T.LOD();
    lod.name='Riviera buildings';
    lod.position.set(...origin);
    for(const [B,distance,name] of [[cell.detail,0,'detail'],[cell.far,DETAIL+radius,'massing']]){
      const mesh=new T.Mesh(B.geometry(origin),material);
      mesh.name='Riviera buildings '+name;
      mesh.customDepthMaterial=depth;
      mesh.userData.ownShading=true;
      mesh.castShadow=name==='detail';mesh.receiveShadow=true;
      mesh.onBeforeRender=update;
      if(name==='detail'&&mesh.geometry.userData.cast.count){
        castInShadow(mesh);
        report.triangles.shadow=(report.triangles.shadow??0)+mesh.geometry.userData.cast.count/3;
      }
      lod.addLevel(mesh,distance);
      report.triangles[name==='detail'?'detail':'far']+=B.triangles;
    }
    lod.userData.ownShading=true;
    // Tests/terrain.mjs sums geometry over the road group's children.
    // Expose the detailed level there; rendering ignores it on an LOD.
    lod.geometry=lod.levels[0].object.geometry;
    group.add(lod);
    (report.lods??=[]).push(lod);
    report.chunks++;
    yield;
  }
  if(typeof document!=='undefined'&&report.lods?.length)batchMassing(group,report.lods);
  return report;
}
