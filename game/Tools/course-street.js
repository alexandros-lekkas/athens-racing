// Street furniture from audited data (Content/street/*.json, schema in
// docs/lanes/street.md): signals, crossings, markings, islands, signs,
// gantries, stops, kiosks, walls, rows of trees and the rest, placed in road
// coordinates (station s, metres right of the centreline u).
//
//   courseStreet(road, course, data)  builds everything, returns the log
//                                      (also road.userData.street)
//   claims(course, data)               audited ranges and kinds, for the
//                                      modules whose guessed placement the
//                                      audit replaces
//   warmStreet(renderer, scene, camera) compiles and uploads (load time)
//   streetItems(data)                  the flat, normalised item list
//
// `data` is what the page embeds as course.street: an array of the stretch
// files ({from, to, items}), a single file, or a flat array of items.
//
// Drawing. Everything is merged per 1200 m of route into two meshes: standing
// furniture (one material, casts shadows: poles, heads, boards, walls,
// shelters, plants, buildings) and ground paint (no shadows, polygon
// offset: lines, zebras, arrows, hatching, bays, tactile slabs, forecourt
// and service-road surfaces). Both share one canvas atlas (sign faces drawn
// with the embedded Inter face, billboard art, tactile dots) that also has
// a white patch every untextured vertex samples. Signal lenses and lamp
// heads carry a `glow` attribute (kind, phase) the shader turns into a
// slow fixed signal cycle (64 s, all approaches of one junction in step),
// flashing beacons and lamps lit at dusk. A StreetLOD switches chunks by
// distance (furniture 700 m, paint 250 m), so at most a few chunks draw.
//
// Placement. Items on the carriageway sit on the road frame height (the
// road is flat across, Tools/course-road.js); items on the kerb sit on its
// top; items beyond sit on the terrain (Tools/course-terrain.js groundAt),
// in the hand-modelled slice on whatever the slice's own ground is (ray
// cast). Posts and walls run 0.4-0.5 m below their base, so they meet
// sloping ground without a gap. Runs (walls, rails, hedges, rows, bays,
// islands) follow the road from s to s + length, every vertex re-grounded.
//
// Reading `detail`. The schema has no size fields, so the engine reads
// plain words: "3.5 m pole", "1.5 m high/tall", "2 m wide", counts ("two
// heads", "6 bollards"), "cantilever"/"mast arm", "pedestrian head",
// "push button", "flashing"/"beacon", colours, sign legends in quotes
// ("ΒΑΡΚΙΖΑ / Varkiza ↑", one quoted string per line pair), speed numbers,
// warning symbols (bend left/right, crossing, children, signals, junction,
// roundabout, bump, slippery, roadworks), and facing ("northbound",
// "southbound", "both directions"). Optional fields win over the words when
// present: legend (array of lines), height, width, count, facing
// ("south"|"north"|"both"), arrows ("straight", "left", "right" ...).
//
// Facing. Southbound traffic (the player, increasing s) keeps right, on
// u > 0. Signs, signals and boards on the right, median, overhead or road
// face southbound traffic; on the left (u < 0) they face northbound unless
// the detail or `facing` says otherwise.
import * as T from 'three';
import {SLICE_RAIL} from './road-joins.js';
import {frameAt,projector,smooth} from './road-kit.js';
import {groundAt} from './course-terrain.js';
import {propLibrary,plantProps,carPaint,parkOnGround,VEHICLE_SIZES} from './props.js';
import {plantFlora,floraLibrary} from './course-flora.js';
import {capeRockAt,medianWidening} from './road-real.js';
import {mouthAt,surfaceMaps} from './course-surface.js';

export const STREET={chunk:1200,reach:{solid:700,paint:250},cycle:64,labelReach:320};
export const STREET_TYPES=['traffic_light','pedestrian_light','crossing','stop_line','lane_arrow','hatching','speed_bump',
 'median_island','median_kerb','median_barrier','median_planting','median_fence','bollards','sign_speed','sign_warning',
 'sign_direction','sign_stop','sign_other','gantry','bus_stop','bus_shelter','kiosk','billboard','lamp_post','utility_pole',
 'guard_rail','wall','fence','hedge','tree_row','palm_row','parking_bays','petrol_station','shop_front','landmark_building',
 'pedestrian_bridge','roundabout','junction','turn_lane','service_road','beach_access','marina','other',
 'road','missing_in_game','wrong_in_game'];
// Types that only describe (drawn as labels in the #street view).
const NOTES=new Set(['road','missing_in_game','wrong_in_game','junction']);
// Things on the carriageway a car could hit or should feel: the handling
// lane needs these (the drive model has no collision with them).
const SOLID_ON_ROAD=new Set(['median_island','median_kerb','median_barrier','median_planting','median_fence','bollards',
 'speed_bump','roundabout','traffic_light','pedestrian_light','sign_speed','sign_warning','sign_direction','sign_stop',
 'sign_other','lamp_post','utility_pole','gantry','pedestrian_bridge','palm_row','tree_row','guard_rail','wall','fence',
 'hedge','kiosk','bus_shelter','bus_stop','billboard','other']);

// ---------------------------------------------------------------- data
export function streetItems(data){
 const files=streetFiles(data),out=[];
 for(const f of files)for(const it of f.items??[]){
  if(!it||!Number.isFinite(+it.s))continue;
  out.push({...it,s:+it.s,u:Number.isFinite(+it.u)?+it.u:0,length:Math.max(0,+it.length||0),
   type:STREET_TYPES.includes(it.type)?it.type:'other',given:it.type,detail:String(it.detail??''),file:f.name});
 }
 return out.sort((a,b)=>a.s-b.s);
}
function streetFiles(data){
 if(!data)return [];
 if(!Array.isArray(data))data=[data];
 if(data.length&&data.every(d=>d&&Array.isArray(d.items)))
  return data.map((d,k)=>({...d,name:d.name??`${d.from}-${d.to}`,from:+d.from,to:+d.to,items:d.items}));
 // A flat list of items: one range around them.
 const s=data.map(d=>+d?.s).filter(Number.isFinite);
 return s.length?[{name:'items',from:Math.min(...s),to:Math.max(...s)+1,items:data}]:[];
}

// Audited ranges and the kinds each covers. A module that guesses
// placement (lamp posts, speed and warning signs, rails, stops ...) asks
// covers(kind, s) and skips where the audit has its own record of that kind
// for the stretch; audited(s) is true anywhere an audit file reaches.
export function claims(course,data){
 const files=streetFiles(data).filter(f=>!f.sample);
 const ranges=files.map(f=>{
  const kinds=new Set(f.items.map(i=>i.type).filter(k=>!NOTES.has(k)));
  // A speed roundel recorded under a warning triangle still counts as an
  // audited speed sign (2750-5500 has its only 50 that way).
  if(f.items.some(i=>/^sign_/.test(i.type)&&SPEED.test(i.detail??'')))kinds.add('sign_speed');
  return {from:+f.from,to:+f.to,name:f.name,kinds:[...kinds]};
 });
 const kinds={};
 for(const r of ranges)for(const k of r.kinds)(kinds[k]??=[]).push([r.from,r.to]);
 const audited=s=>ranges.some(r=>s>=r.from&&s<r.to);
 const covers=(kind,s)=>(kinds[kind]??[]).some(([a,b])=>s>=a&&s<b);
 // Item-level cover: an audited item of the kind stands (or runs) within
 // `pad` metres of s. For lamps, whose runs the audits record with gaps
 // where nobody looked (Varkiza main street), this keeps the guessed ones
 // in the gaps.
 const list=streetItems(files);
 const near=(kind,s,pad=0,side=0)=>list.some(i=>i.type===kind&&s>=i.s-pad&&s<=i.s+i.length+pad&&
  (!side||Math.sign(i.u)===side&&i.side!=='median')&&!(kind==='guard_rail'&&/new jersey|concrete/i.test(i.detail)));
 return {ranges,kinds,audited,covers,near,
  // Guessed features elsewhere in the game and the kind that replaces them.
  supersedes:SUPERSEDES};
}
const SPEED=/\b\d{2,3}\s*km\/?h\b|speed[- ]limit|\blimit\b.*\b\d{2}\b|\b\d{2}\s+(?:roundel|limit)/i;
// One claims() per course, for the modules that skip guessed placement
// (course-road, road-furniture, course-scenery, course-dressing): the page
// embeds the audit as course.street.
const claimed=new WeakMap();
export function streetClaims(course){
 if(!course||typeof course!=='object')return claims(null,[]);
 if(!claimed.has(course))claimed.set(course,claims(course,course.street??[]));
 return claimed.get(course);
}
export const SUPERSEDES={
 'road-furniture.js speed limits':'sign_speed',
 'road-furniture.js bend warnings':'sign_warning',
 'road-furniture.js chevron boards':'sign_warning',
 'road-furniture.js kilometre posts':'sign_other',
 'road-furniture.js bus lay-bys':'bus_stop',
 'course-scenery.js lamp posts (every 38 m)':'lamp_post',
 'course-scenery.js chevrons':'sign_warning',
 'course-scenery.js bus-stop poles and shelters':'bus_stop',
 'course-scenery.js kiosks':'kiosk',
 'course-road.js guard-rail runs':'guard_rail',
 'course-dressing.js utility poles':'utility_pole',
};

// ---------------------------------------------------------------- words
const WORDS={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,pair:2,single:1,double:2};
const num=(text,re,fallback)=>{const m=text.match(re);return m?parseFloat(m[1]):fallback;};
function countOf(text,nouns,fallback){
 const m=text.match(new RegExp(`\\b(\\d+|${Object.keys(WORDS).join('|')})\\s+(?:[a-z-]+\\s+){0,2}(?:${nouns})`,'i'));
 if(!m)return fallback;
 const v=WORDS[m[1].toLowerCase()]??parseInt(m[1]);
 return Number.isFinite(v)?v:fallback;
}
const heightOf=(it,fallback)=>it.height??num(it.detail,/(\d+(?:\.\d+)?)\s*m\s*(?:tall|high|height)/i,
 num(it.detail,/(\d+(?:\.\d+)?)\s*m\s+(?:[a-z]+\s+){0,2}(?:pole|post|mast|column|wall|fence|hedge|railing)/i,
 num(it.detail,/(?:pole|post|mast|column|wall|fence|hedge|railing)\s+(\d+(?:\.\d+)?)\s*m\b(?!\s*(?:wide|long))/i,fallback)));
// "0.6-1.0 m", "(0.5-0.7 m)", "about 1.5 m": a height under 4 m, mean of a range.
const rangeOf=(text,fallback)=>{const m=text.match(/(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*m\b(?!\s*(?:wide|long|apart|deep))/i);
 if(!m)return fallback;const v=m[2]?(+m[1]+ +m[2])/2:+m[1];return v>0&&v<4?v:fallback;};
// "2 m wide"; a range ("3-10 m wide") reads as its lower end, not the last number.
const widthOf=(it,fallback)=>it.width??num(it.detail,/(\d+(?:\.\d+)?)(?:\s*[-–]\s*\d+(?:\.\d+)?)?\s*m\s*(?:wide|width|across)/i,fallback);
const has=(it,re)=>re.test(it.detail);
const lin=hex=>{const c=new T.Color().setHex(hex);return [c.r,c.g,c.b];};
const COLOURS=[[/grey-green|green-grey|grey green/i,0x5f6b63],[/\byellow\b/i,0xd8a51c],[/\borange\b/i,0xd8641c],[/\bred\b/i,0xa8281e],[/\bgreen\b/i,0x2f5b3c],
 [/\bblue\b/i,0x2a4f8a],[/\bblack\b/i,0x1c1d1f],[/\bwhite\b/i,0xe8e6de],[/\b(?:grey|gray|galvani[sz]ed|steel)\b/i,0x8c9294],
 [/\b(?:stone|limestone|rubble)\b/i,0xb4a68c],[/\bconcrete\b/i,0xa9a59b],[/\b(?:brick|terracotta)\b/i,0x9c5a3e],
 [/\b(?:wood|wooden|timber)\b/i,0x7a5b3f],[/\bochre\b/i,0xc9a15a],[/\bcream\b/i,0xe4dcc4]];
function colourOf(it,fallback){
 for(const [re,hex] of COLOURS)if(re.test(it.detail))return lin(hex);
 return lin(fallback);
}
// Sign legend: explicit lines, quoted strings (" / " splits a quote into
// lines), or Greek capitals followed by their Latin form.
function legendOf(it){
 if(Array.isArray(it.legend))return it.legend.map(String);
 if(typeof it.legend==='string')return it.legend.split(/\s*[\/\n]\s*/);
 const quoted=[...it.detail.replace(/'([^']* \/ [^']*)'/g,'"$1"').matchAll(/["“«„]([^"”»“]+)["”»“]/g)].map(m=>m[1]);
 if(quoted.length)return quoted.flatMap(q=>q.split(/\s+\/\s+/)).map(arrows).filter(Boolean);
 const greek=[...it.detail.matchAll(/([Α-ΩΆΈΉΊΌΎΏΪΫ][Α-ΩΆΈΉΊΌΎΏΪΫ .'-]{2,})\s*([A-Z][a-z]+(?:\s[A-Z][a-z]+)*)?/g)];
 return greek.flatMap(m=>[m[1].trim(),m[2]].filter(Boolean)).map(arrows);
}
const arrows=t=>t.replace(/<-/g,'←').replace(/->/g,'→').replace(/\^/g,'↑').trim();
function facingOf(it){
 const f=String(it.facing??'').toLowerCase();
 if(f==='south'||f==='southbound')return 1;
 if(f==='north'||f==='northbound')return -1;
 if(f==='both')return 0;
 if(/both directions|back[- ]to[- ]back|both ways/i.test(it.detail))return 0;
 if(/north ?bound|facing north|for north/i.test(it.detail))return -1;
 if(/south ?bound|facing south|for south/i.test(it.detail))return 1;
 return it.u<0&&it.side==='left'?-1:it.u<-1&&!['median','over','road'].includes(it.side)?-1:1;
}

// ---------------------------------------------------------------- colours
const C={white:lin(0xe9e8e2),paint:[.8,.8,.76],black:lin(0x18191b),grey:lin(0x8f9597),dark:lin(0x3a3e41),
 pole:lin(0x9aa0a2),signal:lin(0x1d1f21),yellow:lin(0xe0ac16),amber:[1,.55,.05],red:[1,.012,.004],green:[.02,.8,.42],
 lamp:[1,.78,.5],stone:lin(0xbcb3a3),kerb:lin(0xbab4a6),concrete:lin(0xa8a49a),soil:lin(0x6b5640),grass:lin(0x5b6a3a),
 leaf:lin(0x3e5a2e),leafDark:lin(0x2c4424),trunk:lin(0x6a5444),palm:lin(0x8a7a62),frond:lin(0x5a7438),glass:lin(0x4f6870),
 wire:[.04,.042,.045],asphalt:[.125,.122,.116],tactile:lin(0xc9b24a),blue:lin(0x1f4f9a),brown:lin(0x6b3b20),plaster:lin(0xf0ece2)};
const UV0=[16/2048,1-16/2048];   // inside the atlas's white patch (top left)
const NOGLOW=[0,0];
// Glow kinds read by the shader.
const G={red:1,amber:2,green:3,walkRed:4,walk:5,beacon:6,lamp:7,retro:8};
// Retroreflective sheeting on sign faces: no emission, the night shading's
// headlamp return (Tools/night-light.js NIGHT_RETRO).
const RETRO=[G.retro,0];

// ---------------------------------------------------------------- atlas
// Shelf-packed canvas regions, drawn once in the browser. In node there is
// no canvas: regions are still allocated (UVs are the same) and nothing is
// drawn.
class Atlas{
 constructor(size=2048){
  this.size=size;this.x=72;this.y=0;this.row=72;this.list=[];this.keys=new Map();
  this.canvas=null;this.texture=null;
 }
 // w, h in pixels; draw(ctx, w, h) paints from (0,0).
 region(key,w,h,draw){
  if(this.keys.has(key))return this.keys.get(key);
  w=Math.ceil(w);h=Math.ceil(h);
  const pad=6;
  if(this.x+w+pad>this.size){this.x=0;this.y+=this.row;this.row=0;}
  if(this.y+h+pad>this.size){
   // Full: fall back to the white patch (geometry keeps its colours).
   const r={u0:UV0[0],v0:UV0[1],u1:UV0[0],v1:UV0[1],full:true};
   this.keys.set(key,r);return r;
  }
  const r={x:this.x,y:this.y,w,h,draw,
   u0:(this.x+.5)/this.size,u1:(this.x+w-.5)/this.size,v0:1-(this.y+h-.5)/this.size,v1:1-(this.y+.5)/this.size};
  this.x+=w+pad;this.row=Math.max(this.row,h+pad);
  this.list.push(r);this.keys.set(key,r);
  return r;
 }
 // Map a point (fx, fy) in [0,1]² of a region (y up) to UV.
 static uv(r,fx,fy){return [r.u0+(r.u1-r.u0)*fx,r.v0+(r.v1-r.v0)*fy];}
 build(){
  if(this.texture)return this.texture;
  if(typeof document==='undefined')return null;
  const used=Math.min(this.size,this.y+this.row);
  const height=2**Math.ceil(Math.log2(Math.max(64,used)));
  const c=document.createElement('canvas');c.width=this.size;c.height=height;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,64,64);
  for(const r of this.list){ctx.save();ctx.translate(r.x,r.y);ctx.beginPath();ctx.rect(0,0,r.w,r.h);ctx.clip();r.draw(ctx,r.w,r.h);ctx.restore();}
  // UVs were laid out for a square atlas: scale v to the trimmed height.
  this.vScale=this.size/height;
  const t=new T.CanvasTexture(c);
  t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;t.generateMipmaps=true;
  t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;
  this.canvas=c;this.texture=t;
  return t;
 }
}
let measure=null;
function textWidth(text,px,weight=600){
 if(typeof document!=='undefined'){
  measure??=document.createElement('canvas').getContext('2d');
  measure.font=`${weight} ${px}px Inter, sans-serif`;
  return measure.measureText(text).width;
 }
 return text.length*px*.62;
}

// Sign artwork, drawn into atlas regions. All take (ctx, w, h).
const css2=(c,k)=>`rgb(${c.map(v=>Math.min(255,v*k)|0).join(',')})`;
const css=c=>`rgb(${c.map(v=>Math.round(255*Math.pow(v,1/2.2))).join(',')})`;
function roundRect(ctx,x,y,w,h,r){ctx.beginPath();ctx.roundRect?ctx.roundRect(x,y,w,h,r):ctx.rect(x,y,w,h);}
const ART={
 stopPanel(name){
  return (ctx,w,h)=>{
   ctx.fillStyle='#ffae27';roundRect(ctx,0,0,w,h,14);ctx.fill();
   ctx.fillStyle='#faf9ed';roundRect(ctx,5,5,w-10,h-10,10);ctx.fill();
   ctx.fillStyle='#133867';ctx.textBaseline='middle';
   if(name){
    roundRect(ctx,w*.18,9,w*.77,h-18,5);ctx.fill();
    ctx.font='bold 17px sans-serif';ctx.fillText('Σ',w*.07,h*.52);
    ctx.fillStyle='#fff';ctx.fillText(name,w*.23,h*.54,w*.67);
   }else{
    ctx.font='bold 12px sans-serif';
    for(const [j,t] of ['122   ΣΑΡΩΝΙΔΑ','122   ΕΛΛΗΝΙΚΟ','171   ΒΑΡΚΙΖΑ'].entries()){
     ctx.fillText(t,14,23+j*20,w-24);ctx.fillRect(13,31+j*20,w-26,1);
    }
    ctx.fillRect(w*.4,h*.74,w*.2,h*.14);
   }
  };
 },
 // Wall faces, 2 m by 1 m (drawn once, mapped on every 2 m of a run).
 // Roughly squared limestone in courses, 20 to 40 cm long, tight pale joints,
 // as in the walls along this coast. The panel wraps left to right.
 rubble(){
  return (ctx,w,h)=>{
   let a=11;const rnd=()=>{a=a+0x6d2b79f5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
   ctx.fillStyle='#c0b7a4';ctx.fillRect(0,0,w,h);
   const cuts=[0,.19,.36,.57,.75,1],m=w/2,gap=.009*m;
   for(let r=0;r+1<cuts.length;r++){
    const y0=cuts[r]*h,y1=cuts[r+1]*h,stones=[];
    for(let x=0;x<1.999;){let l=.2+.2*rnd();if(2-x-l<.2)l=2-x;stones.push([x,x+l]);x+=l;}
    const off=.4*rnd();
    for(const [x0,x1] of stones){
     const tone=.84+.24*rnd(),warm=rnd(),rgb=[190,179,158].map((c,k)=>c*tone*(1+(warm-.4)*[.07,0,-.13][k])),j=()=>(rnd()-.5)*.018*m;
     // Corners a little out of square, clipped at the arrises.
     const c=[[x0*m+gap+j(),y0+gap+j()],[x1*m-gap+j(),y0+gap+j()],[x1*m-gap+j(),y1-gap+j()],[x0*m+gap+j(),y1-gap+j()]];
     const split=rnd()<.16?y0+(y1-y0)*(.42+.16*rnd()):0;
     const speck=Array.from({length:9},()=>[rnd(),rnd(),rnd()]);
     for(const o of [off*m,off*m-w]){
      if((x1*m)+o<-2||(x0*m)+o>w+2)continue;
      const g=ctx.createLinearGradient(0,y0,0,y1);
      g.addColorStop(0,css2(rgb,1.08));g.addColorStop(.25,css2(rgb,1));g.addColorStop(1,css2(rgb,.86));
      ctx.fillStyle=g;ctx.beginPath();
      c.forEach((p,k)=>{const q=c[(k+1)%4],n=c[(k+3)%4],t=.06;ctx.lineTo(p[0]+(n[0]-p[0])*t+o,p[1]+(n[1]-p[1])*t);ctx.lineTo(p[0]+(q[0]-p[0])*t+o,p[1]+(q[1]-p[1])*t);});
      ctx.closePath();ctx.fill();
      for(const [u,v,t] of speck){ctx.fillStyle=t<.6?'rgba(80,68,50,.14)':'rgba(255,250,236,.16)';ctx.fillRect((x0+(x1-x0)*(.1+.75*u))*m+o,y0+(y1-y0)*(.12+.7*v),2+5*t,1+2*t);}
      if(split){ctx.fillStyle='#b9b09c';ctx.fillRect(x0*m+gap+o,split,(x1-x0)*m-2*gap,gap*1.6);}
     }
    }
   }
   const g=ctx.createLinearGradient(0,h*.55,0,h);g.addColorStop(0,'rgba(70,58,40,0)');g.addColorStop(1,'rgba(70,58,40,.26)');ctx.fillStyle=g;ctx.fillRect(0,h*.55,w,h*.45);
  };
 },
 // Rendered and whitewashed masonry: a soft mottle, rising damp and grime
 // at the foot, a few hairline cracks.
 render(){
  return (ctx,w,h)=>{
   let a=5;const rnd=()=>{a=a+0x6d2b79f5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
   ctx.fillStyle='#e9e5da';ctx.fillRect(0,0,w,h);
   for(let k=0;k<160;k++){ctx.fillStyle=`rgba(${120+rnd()*60|0},${110+rnd()*50|0},${90+rnd()*40|0},${.03+.05*rnd()})`;ctx.beginPath();ctx.ellipse(rnd()*w,rnd()*h,w*.03+w*.08*rnd(),h*.05+h*.15*rnd(),0,0,7);ctx.fill();}
   const g=ctx.createLinearGradient(0,h*.55,0,h);g.addColorStop(0,'rgba(120,105,80,0)');g.addColorStop(1,'rgba(110,95,70,.5)');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
   ctx.strokeStyle='rgba(90,80,65,.35)';ctx.lineWidth=1;
   for(let k=0;k<3;k++){let x=rnd()*w,y=h*rnd()*.5;ctx.beginPath();ctx.moveTo(x,y);for(let i=0;i<6;i++){x+=(rnd()-.5)*w*.04;y+=h*.08;ctx.lineTo(x,y);}ctx.stroke();}
  };
 },
 // Paved median, 3 m along by its width: half-metre slabs, greyed and
 // stained, some cracked or replaced, sand and dry weeds in the joints.
 paving(){
  return (ctx,w,h)=>{
   let a=31;const rnd=()=>{a=a+0x6d2b79f5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
   ctx.fillStyle='#75695a';ctx.fillRect(0,0,w,h);
   const X=w/6,Y=h/3;
   for(let i=0;i<6;i++)for(let j=0;j<3;j++){
    const t=(rnd()<.12?.8:.94)+.12*rnd(),c=[172,163,146].map(v=>v*t|0),x=i*X+1.5,y=j*Y+1.5,W=X-3,H=Y-3;
    ctx.fillStyle=`rgb(${c})`;ctx.fillRect(x,y,W,H);
    for(let k=0;k<26;k++){ctx.fillStyle=k%2?'rgba(70,62,50,.13)':'rgba(255,250,236,.12)';ctx.fillRect(x+rnd()*(W-6),y+rnd()*(H-4),2+4*rnd(),1+3*rnd());}
    if(rnd()<.2){ctx.strokeStyle='rgba(66,58,46,.7)';ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(x+W*rnd(),y);ctx.lineTo(x+W*(.3+.4*rnd()),y+H*.5);ctx.lineTo(x+W*rnd(),y+H);ctx.stroke();}
   }
   for(let k=0;k<14;k++){ctx.fillStyle=`rgba(84,72,55,${.05+.07*rnd()})`;ctx.beginPath();ctx.ellipse(w*(.1+.8*rnd()),h*rnd(),w*(.02+.07*rnd()),h*(.05+.13*rnd()),0,0,7);ctx.fill();}
   for(let k=0;k<70;k++){
    const along=rnd()<.6,x=along?w*rnd():X*Math.floor(rnd()*7),y=along?Y*Math.floor(rnd()*4):h*rnd();
    ctx.fillStyle=rnd()<.5?'rgba(104,104,58,.8)':'rgba(146,126,78,.8)';
    ctx.beginPath();ctx.ellipse(x,y,along?3+6*rnd():1.5+2*rnd(),along?1.5+2*rnd():3+6*rnd(),0,0,7);ctx.fill();
   }
  };
 },
 // Precast concrete safety barrier, one 4 m unit: grey-buff concrete with
 // shuttering mottle, an ochre stain wash low down, dark joints at the ends,
 // scuffs and a couple of faded graffiti tags.
 jersey(ochre,variant){
  return (ctx,w,h)=>{
   let a=(ochre?17:23)+variant*73;const rnd=()=>{a=a+0x6d2b79f5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
   ctx.fillStyle=ochre?'#b8ab92':'#b3b0a8';ctx.fillRect(0,0,w,h);
   for(let k=0;k<220;k++){ctx.fillStyle=`rgba(${80+rnd()*80|0},${75+rnd()*70|0},${60+rnd()*60|0},${.04+.06*rnd()})`;ctx.fillRect(rnd()*w,rnd()*h,w*.01+w*.05*rnd(),h*.02+h*.06*rnd());}
   if(ochre){const g=ctx.createLinearGradient(0,0,0,h);g.addColorStop(0,'rgba(170,110,40,.45)');g.addColorStop(.6,'rgba(170,110,40,.12)');g.addColorStop(1,'rgba(170,110,40,0)');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);}
   // tags (v = 0 is the foot)
   const cols=['rgba(40,40,46,.55)','rgba(150,40,50,.45)','rgba(40,70,140,.45)','rgba(30,30,30,.5)'];
   if(variant){ctx.strokeStyle=cols[Math.floor(rnd()*cols.length)];ctx.lineWidth=h*.035;ctx.beginPath();let x=w*(.1+.55*rnd()),y=h*(.25+.3*rnd());ctx.moveTo(x,y);
    for(let i=0;i<7;i++){x+=w*.025*(.5+rnd());y+=h*(rnd()-.5)*.35;ctx.lineTo(x,y);}ctx.stroke();}
   ctx.fillStyle='rgba(35,32,28,.75)';ctx.fillRect(0,0,Math.max(2,w*.006),h);ctx.fillRect(w-Math.max(2,w*.006),0,Math.max(2,w*.006),h);
   ctx.fillStyle='rgba(50,45,38,.35)';ctx.fillRect(0,0,w,h*.06);
  };
 },
 // One gabion basket face, 2 m by 1 m: grey and cream limestone cobbles
 // packed behind a galvanised square mesh, with the basket's heavier edge
 // wires round the border (stable random, the same for every basket).
 gabion(){
  return (ctx,w,h)=>{
   let a=7;const rnd=()=>{a=a+0x6d2b79f5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
   ctx.fillStyle='#2a2723';ctx.fillRect(0,0,w,h);
   const tones=[[176,168,152],[150,143,130],[196,188,170],[128,121,110],[184,170,146],[160,150,128]];
   for(let k=0;k<Math.round(w*h/260);k++){
    const x=rnd()*w,y=rnd()*h,r=h*(.05+.06*rnd()),e=.6+.5*rnd(),ang=rnd()*3.14,[R,G,B]=tones[Math.floor(rnd()*tones.length)];
    const g=ctx.createRadialGradient(x-r*.3,y-r*.35,r*.1,x,y,r*1.1);
    g.addColorStop(0,`rgb(${R+30},${G+30},${B+28})`);g.addColorStop(.7,`rgb(${R},${G},${B})`);g.addColorStop(1,`rgb(${R*.55|0},${G*.55|0},${B*.55|0})`);
    ctx.fillStyle=g;ctx.beginPath();ctx.ellipse(x,y,r,r*e,ang,0,7);ctx.fill();
   }
   // mesh, about 10 cm, and the frame wires
   ctx.strokeStyle='rgba(205,210,212,.55)';ctx.lineWidth=Math.max(1,h/110);
   const m=h/10;
   for(let x=m/2;x<w;x+=m){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}
   for(let y=m/2;y<h;y+=m){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
   ctx.strokeStyle='rgba(215,220,222,.9)';ctx.lineWidth=Math.max(2,h/40);ctx.strokeRect(1,1,w-2,h-2);
  };
 },
 // Black chevron board with a white chevron pointing left (dir -1) or right.
 chevron(dir){
  return (ctx,w,h)=>{
   ctx.fillStyle='#141516';ctx.fillRect(0,0,w,h);
   ctx.fillStyle='#f2f1ea';ctx.beginPath();
   const tip=dir<0?w*.22:w*.78,back=dir<0?w*.72:w*.28,t=w*.2*(dir<0?1:-1);
   ctx.moveTo(back,h*.12);ctx.lineTo(back+t,h*.12);ctx.lineTo(tip+t,h*.5);ctx.lineTo(back+t,h*.88);ctx.lineTo(back,h*.88);ctx.lineTo(tip,h*.5);
   ctx.closePath();ctx.fill();
  };
 },
 board(bg,fg,lines){
  return (ctx,w,h)=>{
   ctx.fillStyle=fg;ctx.fillRect(0,0,w,h);
   const b=Math.max(4,h*.035);
   ctx.fillStyle=bg;roundRect(ctx,b,b,w-2*b,h-2*b,b*1.5);ctx.fill();
   const n=lines.length,lh=(h-4*b)/Math.max(1,n);
   ctx.fillStyle=fg;ctx.textBaseline='middle';ctx.textAlign='center';
   lines.forEach((t,k)=>{
    const greek=/[Α-Ωα-ω]/.test(t);
    ctx.fillStyle=greek&&bg==='#1f4f9a'?'#ffcd37':fg;
    ctx.font=`${greek?700:600} ${Math.round(lh*(greek?.62:.56))}px Inter, sans-serif`;
    const arrow=t.match(/^\s*([←→↑↓↖↗↘↙])\s*(.*)$/)||t.match(/^(.*?)\s*([←→↑↓↖↗↘↙])\s*$/);
    const y=2*b+lh*(k+.5);
    if(arrow){
     const [a,rest]=/[←→↑↓↖↗↘↙]/.test(arrow[1])?[arrow[1],arrow[2]]:[arrow[2],arrow[1]];
     const left=a==='←'||a==='↖'||a==='↙';
     ctx.textAlign='left';
     const aw=ctx.measureText(a).width;
     ctx.fillText(rest,left?3*b+aw*1.4:3*b,y,w-6*b-aw*1.4);
     ctx.textAlign=left?'left':'right';
     ctx.fillText(a,left?3*b:w-3*b,y);
     ctx.textAlign='center';
    }else ctx.fillText(t,w/2,y,w-6*b);
   });
  };
 },
 roundel(ring,field,draw){
  return (ctx,w,h)=>{
   const r=Math.min(w,h)/2;
   ctx.fillStyle='#8a8f90';ctx.fillRect(0,0,w,h);
   ctx.fillStyle='#f8f6e8';ctx.beginPath();ctx.arc(w/2,h/2,r,0,7);ctx.fill();
   ctx.fillStyle=ring;ctx.beginPath();ctx.arc(w/2,h/2,r*.965,0,7);ctx.fill();
   ctx.fillStyle=field;ctx.beginPath();ctx.arc(w/2,h/2,r*(ring==='#f4f2ea'?.935:.78),0,7);ctx.fill();
   draw?.(ctx,w/2,h/2,r*.78);
  };
 },
 triangle(draw,down=false,field='#f4f2ea'){
  return (ctx,w,h)=>{
   ctx.fillStyle='#8a8f90';ctx.fillRect(0,0,w,h);
   // Fills the region: apex at the top (or bottom when down), base opposite.
   const tri=k=>{const cx=w/2,cy=down?h/3:h*2/3,P=[[w/2,down?h:0],[0,down?0:h],[w,down?0:h]];
    ctx.beginPath();P.forEach(([x,y],j)=>{const q=[cx+(x-cx)*(1-k),cy+(y-cy)*(1-k)];j?ctx.lineTo(...q):ctx.moveTo(...q);});ctx.closePath();ctx.fill();};
   ctx.fillStyle='#fff';tri(0);ctx.fillStyle='#c02722';tri(.035);
   ctx.fillStyle=field;tri(.3);
   draw?.(ctx,w/2,down?h*.36:h*.64,w*.19);
  };
 },
 octagon(){
  return (ctx,w,h)=>{
   ctx.fillStyle='#8a8f90';ctx.fillRect(0,0,w,h);
   const R=w/2/Math.cos(Math.PI/8),oct=r=>{r*=R/(w/2);ctx.beginPath();for(let k=0;k<8;k++){const a=Math.PI/8+k*Math.PI/4;ctx.lineTo(w/2+r*Math.cos(a),h/2+r*Math.sin(a));}ctx.closePath();ctx.fill();};
   ctx.fillStyle='#f4f2ea';oct(w/2);ctx.fillStyle='#b3201a';oct(w/2*.9);
   ctx.fillStyle='#f4f2ea';ctx.font=`700 ${Math.round(h*.36)}px Inter, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.fillText('STOP',w/2,h/2+h*.01,w*.76);
  };
 },
 square(bg,draw){
  return (ctx,w,h)=>{
   ctx.fillStyle='#f4f2ea';ctx.fillRect(0,0,w,h);
   ctx.fillStyle=bg;roundRect(ctx,w*.05,h*.05,w*.9,h*.9,w*.06);ctx.fill();
   draw?.(ctx,w,h);
  };
 },
 billboard(seed){
  return (ctx,w,h)=>{
   const rnd=mulberry(seed);
   const hues=[[24,80,55],[200,70,45],[350,65,50],[45,85,60],[160,45,40],[270,40,45]];
   const [hu,sa,li]=hues[Math.floor(rnd()*hues.length)];
   const g=ctx.createLinearGradient(0,0,w,h);
   g.addColorStop(0,`hsl(${hu},${sa}%,${li}%)`);g.addColorStop(1,`hsl(${(hu+40)%360},${sa}%,${li-15}%)`);
   ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
   // A local, unbranded coastal poster. Faded bands of paper and a
   // sun over the headland break up the large field of colour.
   ctx.fillStyle='#ffdd91';ctx.beginPath();ctx.arc(w*.79,h*.36,Math.min(w,h)*.167,0,7);ctx.fill();
   for(let j=0;j<3;j++){
    ctx.fillStyle=['#486774','#24414d','#ede1bd'][j];ctx.beginPath();ctx.moveTo(0,h);
    for(let i=0;i<=24;i++)ctx.lineTo(w*i/24,h*(.58+j*.16+.055*Math.sin(i*.27+j)+rnd()*.018));
    ctx.lineTo(w,h);ctx.fill();
   }
   ctx.fillStyle='#fff';ctx.font=`800 ${Math.round(h*.16)}px Inter, sans-serif`;ctx.textBaseline='top';
   ctx.fillText('ΘΑΛΑΣΣΑ',w*.055,h*.13,w*.55);
   ctx.font=`500 ${Math.round(h*.082)}px Inter, sans-serif`;
   ctx.fillText('ΑΘΗΝΑ   /   ΡΙΒΙΕΡΑ',w*.06,h*.35,w*.52);
   for(let i=1;i<5;i++){ctx.fillStyle='#fff1';ctx.fillRect(w*i/5,0,2,h);}
  };
 },
 // Pedestrian lens figure: white on black (the lens colour tints it).
 figure(walking){
  return (ctx,w,h)=>{
   ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
   ctx.fillStyle='#fff';ctx.strokeStyle='#fff';ctx.lineCap='round';ctx.lineWidth=w*.15;
   const x=w/2,y=h/2,r=h*.42;
   ctx.beginPath();ctx.arc(x,y-r*.72,r*.15,0,7);ctx.fill();
   ctx.beginPath();
   if(walking){ctx.moveTo(x,y-r*.5);ctx.lineTo(x-r*.05,y+r*.15);ctx.lineTo(x-r*.35,y+r*.8);ctx.moveTo(x-r*.05,y+r*.15);ctx.lineTo(x+r*.3,y+r*.8);
    ctx.moveTo(x-r*.35,y-r*.05);ctx.lineTo(x,y-r*.4);ctx.lineTo(x+r*.32,y-r*.1);}
   else{ctx.moveTo(x,y-r*.5);ctx.lineTo(x,y+r*.2);ctx.moveTo(x-r*.12,y+r*.2);ctx.lineTo(x-r*.12,y+r*.8);ctx.moveTo(x+r*.12,y+r*.2);ctx.lineTo(x+r*.12,y+r*.8);
    ctx.moveTo(x-r*.3,y+r*.05);ctx.lineTo(x-r*.2,y-r*.45);ctx.lineTo(x+r*.2,y-r*.45);ctx.lineTo(x+r*.3,y+r*.05);}
   ctx.stroke();
  };
 },
 tactile(){
  return (ctx,w,h)=>{
   ctx.fillStyle='#c9b24a';ctx.fillRect(0,0,w,h);
   ctx.fillStyle='#e6d27a';
   for(let y=8;y<h;y+=16)for(let x=8;x<w;x+=16){ctx.beginPath();ctx.arc(x,y,4.5,0,7);ctx.fill();}
  };
 },
};
function mulberry(a){return ()=>{a=a+0x6d2b79f5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
// Pictograms (black on white), centred at (x, y) with scale r.
const PICT={
 signals(ctx,x,y,r){ctx.fillStyle='#111';roundRect(ctx,x-r*.3,y-r*.95,r*.6,r*1.7,r*.15);ctx.fill();
  for(const [k,c] of [[-.55,'#d22'],[0,'#e9a400'],[.55,'#1a9a4a']]){ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y+k*r*1.05-r*.1,r*.21,0,7);ctx.fill();}},
 walker(ctx,x,y,r,child){ctx.fillStyle='#111';ctx.beginPath();ctx.arc(x,y-r*.72,r*.16,0,7);ctx.fill();
  ctx.lineWidth=r*.16;ctx.lineCap='round';ctx.strokeStyle='#111';ctx.beginPath();
  ctx.moveTo(x,y-r*.5);ctx.lineTo(x-r*.05,y+r*.15);ctx.lineTo(x-r*.35,y+r*.75);ctx.moveTo(x-r*.05,y+r*.15);ctx.lineTo(x+r*.3,y+r*.75);
  ctx.moveTo(x-r*.35,y-r*.05);ctx.lineTo(x,y-r*.4);ctx.lineTo(x+r*.32,y-r*.1);ctx.stroke();
  if(child){ctx.save();ctx.translate(x+r*.55,y+r*.25);ctx.scale(.6,.6);PICT.walker(ctx,0,0,r);ctx.restore();}},
 double(ctx,x,y,r,dir){
  ctx.save();ctx.translate(x,y);ctx.scale(-dir*r,r);
  ctx.strokeStyle='#111';ctx.lineWidth=.25;ctx.beginPath();ctx.moveTo(-.45,.78);ctx.lineTo(-.45,.36);
  ctx.lineTo(.38,.08);ctx.lineTo(-.16,-.42);ctx.stroke();ctx.fillStyle='#111';ctx.beginPath();
  ctx.moveTo(-.33,-.74);ctx.lineTo(-.36,-.15);ctx.lineTo(.22,-.56);ctx.fill();ctx.restore();
 },
 bend(ctx,x,y,r,dir){ctx.strokeStyle='#111';ctx.lineWidth=r*.22;ctx.lineCap='butt';ctx.beginPath();
  ctx.moveTo(x-dir*r*.1,y+r*.85);ctx.lineTo(x-dir*r*.1,y);ctx.quadraticCurveTo(x-dir*r*.1,y-r*.45,x+dir*r*.35,y-r*.5);ctx.stroke();
  ctx.fillStyle='#111';ctx.beginPath();ctx.moveTo(x+dir*r*.65,y-r*.5);ctx.lineTo(x+dir*r*.3,y-r*.8);ctx.lineTo(x+dir*r*.3,y-r*.2);ctx.fill();},
 cross(ctx,x,y,r){ctx.fillStyle='#111';ctx.fillRect(x-r*.12,y-r*.85,r*.24,r*1.7);ctx.fillRect(x-r*.7,y-r*.12,r*1.4,r*.24);},
 tee(ctx,x,y,r,dir){ctx.fillStyle='#111';ctx.fillRect(x-r*.13,y-r*.85,r*.26,r*1.7);ctx.fillRect(dir<0?x-r*.7:x,y-r*.3,r*.7,r*.22);},
 roundabout(ctx,x,y,r){ctx.strokeStyle='#111';ctx.lineWidth=r*.17;for(let k=0;k<3;k++){const a=k*2.094;ctx.beginPath();ctx.arc(x,y,r*.5,a,a+1.5);ctx.stroke();
  const e=a+1.5;ctx.fillStyle='#111';ctx.beginPath();ctx.moveTo(x+Math.cos(e)*r*.75,y+Math.sin(e)*r*.75);ctx.lineTo(x+Math.cos(e)*r*.25,y+Math.sin(e)*r*.25);ctx.lineTo(x+Math.cos(e+.5)*r*.5,y+Math.sin(e+.5)*r*.5);ctx.fill();}},
 bump(ctx,x,y,r){ctx.fillStyle='#111';ctx.fillRect(x-r*.85,y+r*.3,r*1.7,r*.14);ctx.beginPath();ctx.ellipse(x,y+r*.3,r*.45,r*.4,0,Math.PI,0);ctx.fill();},
 slippery(ctx,x,y,r){ctx.fillStyle='#111';roundRect(ctx,x-r*.45,y-r*.55,r*.9,r*.5,r*.12);ctx.fill();ctx.strokeStyle='#111';ctx.lineWidth=r*.1;
  for(const k of [-1,1]){ctx.beginPath();ctx.moveTo(x+k*r*.25,y);ctx.bezierCurveTo(x+k*r*.6,y+r*.3,x-k*r*.1,y+r*.5,x+k*r*.3,y+r*.85);ctx.stroke();}},
 works(ctx,x,y,r){PICT.walker(ctx,x-r*.1,y,r*.9);ctx.fillStyle='#111';ctx.beginPath();ctx.moveTo(x+r*.2,y+r*.75);ctx.lineTo(x+r*.8,y+r*.75);ctx.lineTo(x+r*.6,y+r*.35);ctx.fill();},
 bang(ctx,x,y,r){ctx.fillStyle='#111';ctx.fillRect(x-r*.11,y-r*.75,r*.22,r*1.05);ctx.beginPath();ctx.arc(x,y+r*.6,r*.14,0,7);ctx.fill();},
 arrow(ctx,x,y,r,a){ctx.save();ctx.translate(x,y);ctx.rotate(a);ctx.fillStyle='#fff';ctx.fillRect(-r*.13,-r*.2,r*.26,r*.85);
  ctx.beginPath();ctx.moveTo(0,-r*.75);ctx.lineTo(r*.45,-r*.15);ctx.lineTo(-r*.45,-r*.15);ctx.fill();ctx.restore();},
};

// ---------------------------------------------------------------- builder
// Triangle lists in a local frame: x forward (along the facing direction),
// y up, z right (the convention of Tools/props.js). set(frame) maps local
// to world; parts use local coordinates.
class Builder{
 constructor(){this.fine=[];this.p=[];this.n=[];this.c=[];this.t=[];this.g=[];this.i=[];this.M=null;}
 // Store contiguous detail spans alongside the canonical contact index.
 detail(draw){
  const first=this.i.length;
  draw();
  if(this.i.length>first)this.fine.push([first,this.i.length]);
 }
 get triangles(){return this.i.length/3;}
 set(F){this.M=F;return this;}
 // local → world
 w(q){const F=this.M;return [F.o[0]+F.x[0]*q[0]+F.z[0]*q[2],F.o[1]+q[1],F.o[2]+F.x[2]*q[0]+F.z[2]*q[2]];}
 wn(q){const F=this.M;return [F.x[0]*q[0]+F.z[0]*q[2],q[1],F.x[2]*q[0]+F.z[2]*q[2]];}
 vert(p,n,c,t=UV0,g=NOGLOW){
  this.p.push(p[0],p[1],p[2]);this.n.push(n[0],n[1],n[2]);this.c.push(c[0],c[1],c[2]);this.t.push(t[0],t[1]);this.g.push(g[0],g[1]);
  return this.p.length/3-1;
 }
 // Convex polygon in local coordinates; `out` (local vector) picks the
 // side it faces. uv per point optional. world=true: points already world.
 poly(pts,col,{out,uv,glow,both,world,normals,drape}={}){
  if(pts.length<3)return;
  const W=world?pts:pts.map(q=>this.w(q));
  if(drape)for(const p of W)p[1]=drape(p[0],p[2]);
  let n=[0,0,0];
  for(let k=1;k+1<W.length;k++){
   const a=W[0],b=W[k],c=W[k+1];
   const e=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],f=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
   n=[n[0]+e[1]*f[2]-e[2]*f[1],n[1]+e[2]*f[0]-e[0]*f[2],n[2]+e[0]*f[1]-e[1]*f[0]];
  }
  const l=Math.hypot(...n);
  if(l<1e-10)return;
  n=n.map(v=>v/l);
  let flip=false;
  if(out){const o=world?out:this.wn(out);flip=n[0]*o[0]+n[1]*o[1]+n[2]*o[2]<0;}
  const emit=(rev)=>{
   const nn=rev?n.map(v=>-v):n;
   const ids=W.map((p,k)=>this.vert(p,normals?(world?normals[k]:this.wn(normals[k])):nn,col,uv?uv[k]:UV0,glow));
   for(let k=1;k+1<ids.length;k++)rev?this.i.push(ids[0],ids[k+1],ids[k]):this.i.push(ids[0],ids[k],ids[k+1]);
  };
  emit(flip);
  if(both)emit(!flip);
 }
 quad(a,b,c,d,col,o){this.poly([a,b,c,d],col,o);}
 // Axis-aligned box in local coordinates.
 box(x0,y0,z0,x1,y1,z1,col,{bottom=false,top=true,glow}={}){
  const P=(x,y,z)=>[x,y,z];
  const faces=[
   [[x0,y0,z0],[x0,y1,z0],[x0,y1,z1],[x0,y0,z1],[-1,0,0]],[[x1,y0,z0],[x1,y0,z1],[x1,y1,z1],[x1,y1,z0],[1,0,0]],
   [[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[0,0,-1]],[[x0,y0,z1],[x0,y1,z1],[x1,y1,z1],[x1,y0,z1],[0,0,1]]];
  if(top)faces.push([[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1],[0,1,0]]);
  if(bottom)faces.push([[x0,y0,z0],[x0,y0,z1],[x1,y0,z1],[x1,y0,z0],[0,-1,0]]);
  for(const [a,b,c,d,out] of faces)this.poly([P(...a),P(...b),P(...c),P(...d)],col,{out,glow});
 }
 // Centred box: centre, size.
 cbox(cx,cy,cz,sx,sy,sz,col,o){this.box(cx-sx/2,cy-sy/2,cz-sz/2,cx+sx/2,cy+sy/2,cz+sz/2,col,o);}
 // Prism from a to b (local), radii r0 → r1, smooth sides.
 cyl(a,b,r0,r1,sides,col,{cap=true,glow,world}={}){
  const A=world?a:this.w(a),B=world?b:this.w(b);
  const d=[B[0]-A[0],B[1]-A[1],B[2]-A[2]],L=Math.hypot(...d)||1,ax=d.map(v=>v/L);
  let s=Math.abs(ax[1])>.9?[1,0,0]:[0,1,0];
  let u=[ax[1]*s[2]-ax[2]*s[1],ax[2]*s[0]-ax[0]*s[2],ax[0]*s[1]-ax[1]*s[0]];
  const ul=Math.hypot(...u);u=u.map(v=>v/ul);
  const v=[ax[1]*u[2]-ax[2]*u[1],ax[2]*u[0]-ax[0]*u[2],ax[0]*u[1]-ax[1]*u[0]];
  const ring=(P,r)=>Array.from({length:sides},(_,k)=>{const t=k/sides*Math.PI*2,c=Math.cos(t),sn=Math.sin(t);
   return {p:[P[0]+r*(c*u[0]+sn*v[0]),P[1]+r*(c*u[1]+sn*v[1]),P[2]+r*(c*u[2]+sn*v[2])],n:[c*u[0]+sn*v[0],c*u[1]+sn*v[1],c*u[2]+sn*v[2]]};});
  const R0=ring(A,r0),R1=ring(B,r1);
  for(let k=0;k<sides;k++){
   const j=(k+1)%sides;
   const mid=[(R0[k].n[0]+R0[j].n[0]),(R0[k].n[1]+R0[j].n[1]),(R0[k].n[2]+R0[j].n[2])];
   this.poly([R0[k].p,R0[j].p,R1[j].p,R1[k].p],col,{world:true,out:mid,glow,normals:[R0[k].n,R0[j].n,R1[j].n,R1[k].n]});
  }
  if(cap&&r1>0)this.poly(R1.map(q=>q.p),col,{world:true,out:ax,glow});
 }
 // Flat convex polygon facing -x (towards traffic travelling +x), points
 // [z, y] in its plane at forward offset x. uv: atlas region mapped to the
 // polygon's bounding box.
 plate(pts,x,col,{region,glow,back}={}){
  const z0=Math.min(...pts.map(p=>p[0])),z1=Math.max(...pts.map(p=>p[0])),y0=Math.min(...pts.map(p=>p[1])),y1=Math.max(...pts.map(p=>p[1]));
  // Looking along +x the driver's right is +z, which is the image's right.
  const uv=region?pts.map(([z,y])=>Atlas.uv(region,(z-z0)/(z1-z0||1),(y-y0)/(y1-y0||1))):undefined;
  this.poly(pts.map(([z,y])=>[x,y,z]),col,{out:[-1,0,0],uv,glow});
  if(back)this.poly(pts.map(([z,y])=>[x+.012,y,z]),back,{out:[1,0,0],glow:ZINC});
 }
 emit(material,name){
  if(!this.i.length)return null;
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
  g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(this.t,2));
  g.setAttribute('glow',new T.Float32BufferAttribute(this.g,2));
  g.setIndex(this.p.length/3>65535?new T.Uint32BufferAttribute(this.i,1):new T.Uint16BufferAttribute(this.i,1));
  if(this.fine.length){
   const src=g.index.array,far=new src.constructor(src.length-this.fine.reduce((n,[a,b])=>n+b-a,0));
   let i=0,j=0;
   for(const [a,b] of this.fine){far.set(src.subarray(i,a),j);j+=a-i;i=b;}
   far.set(src.subarray(i),j);
   g.streetLOD={near:g.index,far:new T.BufferAttribute(far,1)};
  }
  g.computeBoundingBox();g.computeBoundingSphere();
  const m=new T.Mesh(g,material);
  m.name=name;
  return m;
 }
}
const ngon=(n,r,phase=0,cx=0,cy=0)=>Array.from({length:n},(_,k)=>{const a=phase+k*2*Math.PI/n;return [cx+r*Math.cos(a),cy+r*Math.sin(a)];});

// ---------------------------------------------------------------- signals
// One fixed cycle for every junction (the car is alone on the road): times
// in seconds from the start of green. The shader evaluates the same table.
export const SIGNAL={green:28,amber:31,walk:33,walkFlash:52,walkEnd:58};
export function lampOn(kind,phase,time){
 const t=((time+phase)%STREET.cycle+STREET.cycle)%STREET.cycle,S=SIGNAL;
 if(kind===G.red)return +(t>=S.amber);
 if(kind===G.amber)return +(t>=S.green&&t<S.amber);
 if(kind===G.green)return +(t<S.green);
 if(kind===G.walkRed)return +!(t>=S.walk&&t<S.walkEnd);
 if(kind===G.walk)return +(t>=S.walk&&t<S.walkEnd&&(t<S.walkFlash||t%1>=.5));
 if(kind===G.beacon)return +((time*.75+phase)%1>=.5);
 return 1;
}
const f1=v=>v.toFixed(1);

// Optional hook for the contact lane. Call once on a freshly copied
// pivot-relative debris buffer, before its rigid-body animation. Only the
// populated prefix belongs to this copy. The shared source stays intact.
const BEND={sign:.53,chevron:.53,kmpost:.41,busstop:.47,bollard:.34,delineator:1.04,
 lamp:.16,pole:.13,signal:.19,shelter:.12,fence:.39,bin:.24};
export function bendStreetCopy(kind,geometry,count,dx=1,dz=0){
 const angle=BEND[kind];
 if(!Number.isFinite(angle)||!count)return;
 const {position:p,normal:n,glow}=geometry.attributes;
 const length=Math.hypot(dx,dz);
 if(length<1e-5){dx=1;dz=0;}else{dx/=length;dz/=length;}
 let top=-Infinity;
 for(let i=0;i<count;i++)top=Math.max(top,p.getY(i));
 const hinge=Math.max(.06,Math.min(.46,top*.26)),sn=Math.sin(angle),cs=Math.cos(angle);
 const rotate=(a,i,y0)=>{
  const x=a.getX(i),z=a.getZ(i),h=a.getY(i)-y0,u=x*dx+z*dz;
  const shift=u*(cs-1)+h*sn;
  a.setXYZ(i,x+dx*shift,y0+h*cs-u*sn,z+dz*shift);
 };
 for(let i=0;i<count;i++){
  if(p.getY(i)>hinge){
   rotate(p,i,hinge);
   if(n)rotate(n,i,0);
  }
  if(glow&&glow.getX(i)>0&&glow.getX(i)<G.retro)glow.setXY(i,0,0);
 }
 for(const a of [p,n,glow])if(a)a.needsUpdate=true;
}

// ---------------------------------------------------------------- materials
// Atmosphere can tune these independently without recompiling or touching the cycle.
export const streetEmissive={signal:{value:1.15},lamp:{value:1.6}};
const uniforms={streetTime:{value:0},streetNight:{value:1},streetGlow:streetEmissive.signal,streetLampGain:streetEmissive.lamp};
// Non-emissive surfaces use the unused phase channel for material tags.
// The night lighting pass reads glow.x as a light ID even before rendering.
const ZINC=[0,-1],GLASS=[0,-2],MESH=[0,-3],TURF=[0,-4],KERBSTONE=[0,-5];
function streetMaterial(name,map,paint){
 const m=new T.MeshStandardMaterial({name,vertexColors:true,roughness:paint?.72:.6,metalness:paint?0:.08,map:map??null,
  polygonOffset:!!paint,polygonOffsetFactor:paint?-2:0,polygonOffsetUnits:paint?-4:0});
 // Sign faces return the low beams at night like the course's own signs
 // (night-light.js gives 'Galvanised sign face' NIGHT_RETRO 60).
 if(!paint)m.defines={NIGHT_RETRO:'( vGlow.x > 7.5 ? 60. : 0. )'};
 m.onBeforeCompile=s=>{
  Object.assign(s.uniforms,uniforms);
  if(!paint){const {noise,detail}=surfaceMaps();s.uniforms.streetNoise={value:noise};s.uniforms.streetDetail={value:detail};}
  s.vertexShader='attribute vec2 glow;\nvarying vec2 vGlow;\n'+(paint?'':'varying vec3 vStreetP;\n')+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvGlow=glow.x==0.0 ? vec2(glow.y,0.0) : glow;'+(paint?'':'\nvStreetP=(modelMatrix*vec4(transformed,1.)).xyz;'));
  s.fragmentShader=(paint?'':'uniform sampler2D streetNoise,streetDetail;varying vec3 vStreetP;\n')+`uniform float streetTime,streetNight,streetGlow,streetLampGain;
varying vec2 vGlow;
// Lamp states from SIGNAL (Tools/course-street.js lampOn). Beacons blink;
// lamps light at dusk.
float streetLamp(float kind,float phase){
 float t=mod(streetTime+phase,${f1(STREET.cycle)});
 if(kind<1.5)return step(${f1(SIGNAL.amber)},t);
 if(kind<2.5)return step(${f1(SIGNAL.green)},t)*(1.-step(${f1(SIGNAL.amber)},t));
 if(kind<3.5)return 1.-step(${f1(SIGNAL.green)},t);
 if(kind<4.5)return 1.-step(${f1(SIGNAL.walk)},t)*(1.-step(${f1(SIGNAL.walkEnd)},t));
 if(kind<5.5)return step(${f1(SIGNAL.walk)},t)*(1.-step(${f1(SIGNAL.walkEnd)},t))*(t<${f1(SIGNAL.walkFlash)}?1.:step(.5,fract(t)));
 if(kind<6.5)return step(.5,fract(streetTime*.75+phase));
 return streetNight;
}
`+s.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
 // Sparse coverage for shelter glazing in the opaque batch.
 if(vGlow.x< -2.5 && vGlow.x> -3.5 && diffuseColor.a<.42) discard;
 if(vGlow.x> -2.5 && vGlow.x< -1.5 && mod(gl_FragCoord.x+2.*gl_FragCoord.y,4.)>1.) discard;
 if(vGlow.x>.5&&vGlow.x<7.5){
  vec3 lens=diffuseColor.rgb;
  float on=streetLamp(vGlow.x,vGlow.y);
  // Unlit lenses are dark glass; street lamp diffusers stay pale by day.
  diffuseColor.rgb*=vGlow.x>6.5?.8:.06;
  // Signals: modest by day so ACES keeps the hue (red stays red, green
  // stays green), brighter at dusk. Pedestrian figures cover a third of
  // their lens: drive them harder.
  float gain=mix(streetGlow,streetGlow*1.9,streetNight);
  totalEmissiveRadiance+=lens*on*(vGlow.x>6.5?streetLampGain:vGlow.x>3.5&&vGlow.x<5.5?gain*2.2:gain);
 }`);
  if(!paint)s.fragmentShader=s.fragmentShader.replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
   if(vGlow.x<-.5&&vGlow.x>-3.5){
    bool glass=vGlow.x< -1.5;
    roughnessFactor=glass?.16:.39;
    metalnessFactor=glass?.18:.48;
   }`);
  // Median lawns and planted beds: mottled turf with dry patches and bare
  // soil. Kerb stones: chipped, sun-faded paint over concrete, grime below.
  if(!paint)s.fragmentShader=s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   vec2 q=vStreetP.xz,qx=dFdx(q),qy=dFdy(q);
   if(vGlow.x<-3.5){
    vec4 broad=textureGrad(streetNoise,q*.11,qx*.11,qy*.11);
    vec4 fine=textureGrad(streetDetail,q*1.9,qx*1.9,qy*1.9);
    if(vGlow.x>-4.5){
     // Planted beds and the bare strip along the kerb: brown earth.
     if(diffuseColor.r>diffuseColor.g)diffuseColor.rgb=vec3(.225,.182,.128)*(.62+.7*fine.a)*(.85+.3*broad.r);
     else diffuseColor.rgb*=(.5+.95*fine.a)*mix(vec3(1.32,1.02,.72),vec3(2.1,1.5,1.12),smoothstep(.32,.68,broad.r+.3*(fine.g-.5)));
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.245,.198,.14)*(.7+.6*fine.a),smoothstep(.54,.72,broad.g+.35*(fine.a-.5)));
    }else{
     float chip=1.-smoothstep(.3,.36,.55*fine.a+.3*broad.b+.15*fine.g);
     diffuseColor.rgb=mix(diffuseColor.rgb*(.7+.26*broad.r+.14*fine.a),vec3(.36,.345,.31)*(.7+.6*fine.a),max(chip,.22));
    }
   }`);
 };
 m.customProgramCacheKey=()=>'street-v6'+(paint?'p':'s');
 return m;
}

// ---------------------------------------------------------------- engine
export function courseStreet(road,course,data){for(const steps=courseStreetSteps(road,course,data);;){const r=steps.next();if(r.done)return r.value;}}
// In steps for the load's 8 ms slices (play.js runSliced).
export function* courseStreetSteps(road,course,data){
 const t0=performance.now();
 const items=streetItems(data);
 const frames=road.userData.courseRoad?.frames??framesOf(course);
 const end=(frames.length-1)*2;
 const slice=course.slice;
 const inSlice=s=>slice&&s>=slice[0]-2&&s<=slice[1]+2;
 // Kerb height follows course-road.js: tall kerbs in the built-up ranges.
 const urban=t=>t<1208||t>=3964&&t<5545;
 // The slice brings its own ground: the highest of its ground meshes under
 // a point, from a 4 m grid of their triangles (a ray cast per query is
 // far too slow for runs).
 let sliceGrid=null;
 function sliceY(x,z){
  if(!sliceGrid){
   sliceGrid=new Map();
   road.updateMatrixWorld(true);
   const v=new T.Vector3();
   road.traverse(o=>{
    if(!o.isMesh||!/^(Poseidonos|Shore_Terrain_|Parking_aprons|Worn_asphalt|Rolled_margins|Compacted_aggregate|Splitter_bed|Median_limestone)/.test(o.name))return;
    const g=o.geometry,p=g.attributes.position,idx=g.index,n=idx?idx.count:p.count;
    const w=new Float32Array(p.count*3);
    for(let k=0;k<p.count;k++){v.fromBufferAttribute(p,k).applyMatrix4(o.matrixWorld);w[k*3]=v.x;w[k*3+1]=v.y;w[k*3+2]=v.z;}
    for(let t=0;t<n;t+=3){
     const a=(idx?idx.getX(t):t)*3,b=(idx?idx.getX(t+1):t+1)*3,c=(idx?idx.getX(t+2):t+2)*3;
     const tri=[w[a],w[a+1],w[a+2],w[b],w[b+1],w[b+2],w[c],w[c+1],w[c+2]];
     const x0=Math.floor(Math.min(tri[0],tri[3],tri[6])/4),x1=Math.floor(Math.max(tri[0],tri[3],tri[6])/4);
     const z0=Math.floor(Math.min(tri[2],tri[5],tri[8])/4),z1=Math.floor(Math.max(tri[2],tri[5],tri[8])/4);
     if((x1-x0)*(z1-z0)>400)continue;
     for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){const k=i*65536+j;let c=sliceGrid.get(k);if(!c)sliceGrid.set(k,c=[]);c.push(tri);}
    }
   });
  }
  const cell=sliceGrid.get(Math.floor(x/4)*65536+Math.floor(z/4));
  if(!cell)return null;
  let best=null;
  for(const t of cell){
   const bx=t[3]-t[0],bz=t[5]-t[2],cx=t[6]-t[0],cz=t[8]-t[2],px=x-t[0],pz=z-t[2],det=bx*cz-bz*cx;
   if(Math.abs(det)<1e-12)continue;
   const r=(px*cz-pz*cx)/det,q=(pz*bx-px*bz)/det;
   if(r<-1e-6||q<-1e-6||r+q>1+1e-6)continue;
   const y=t[1]+(t[4]-t[1])*r+(t[7]-t[1])*q;
   if(best==null||y>best)best=y;
  }
  return best;
 }
 const atlas=new Atlas();
 const kerbH=s=>urban(s)?.105:.035;
 // Base height and what it stands on at (s, u).
 // While an item builds, `shift` moves its offsets per station: roadside
 // items out to the game's kerb (the game's carriageway is wider than the
 // real one in places), median items into the game's divider.
 let shift=null;
 function base(s,u){
  if(shift)u+=shift(s);
  const f=frameAt(frames,Math.max(0,Math.min(end,s)));
  const a=Math.abs(u),p=[f.x+u*f.rx,f.z,f.y+u*f.ry];
  if(inSlice(s)){const y=sliceY(p[0],p[2]);if(y!=null)return {y,on:'slice',f,p};}
  if(a<=f.w+.02)return {y:f.z,on:'road',f,p};
  if(a<=f.w+.5)return {y:f.z+kerbH(s),on:'kerb',f,p};
  const g=groundAt(p[0],p[2]);
  if(!(g>-.5)||g<.05&&f.z>1)return {y:f.z+kerbH(s),on:'none',f,p};
  return {y:g,on:'ground',f,p};
 }
 // Local frame at (s, u): x forward for `dir` (1 southbound, -1 north).
 function frame(s,u,dir=1,y){
  const b=base(s,u),f=b.f;
  return {o:[b.p[0],y??b.y,b.p[2]],x:[f.ry*dir,0,-f.rx*dir],z:[f.rx*dir,0,f.ry*dir],on:b.on,f};
 }
 // Ground under a world point off the road (terrain, or the slice's own).
 function worldGround(x,z,fallback,s){
  // In the slice the DEM lies under the modelled ground: never fall back to it.
  if(s!=null&&inSlice(s)){const y=sliceY(x,z);return y??fallback;}
  const g=groundAt(x,z);
  return g>-.5?g:fallback;
 }
 // A frame whose origin sits on the lowest ground under a footprint of
 // ±hx along (local x) and ±hz across (local z), so nothing overhangs a
 // slope: the uphill side is sunk instead.
 function footFrame(s,u,dir,hx,hz){
  const F=frame(s,u,dir);
  let y=F.o[1];
  const n=Math.max(2,Math.ceil(Math.max(hx,hz)/2));
  for(let ia=0;ia<=n;ia++)for(let ic=0;ic<=n;ic++){
   const a=-hx+2*hx*ia/n,c=-hz+2*hz*ic/n;
   const x=F.o[0]+F.x[0]*a+F.z[0]*c,z=F.o[2]+F.x[2]*a+F.z[2]*c;
   y=Math.min(y,worldGround(x,z,y,s));
  }
  F.o[1]=y;
  return F;
 }
 // Chunked builders.
 const chunks=new Map();
 const chunk=s=>{const k=Math.max(0,Math.floor(s/STREET.chunk));
  if(!chunks.has(k))chunks.set(k,{k,solid:new Builder(),paint:new Builder()});return chunks.get(k);};
 const log={beams:[],items:items.length,drawn:0,byType:{},notes:0,onRoad:[],floating:[],skipped:[],labels:[],lamps:[],built:[],solids:[]};
 // Signal phase: one per junction (signals within 90 m share it).
 const signals=items.filter(i=>i.type==='traffic_light'||i.type==='pedestrian_light'||i.type==='crossing');
 const phases=new Map();
 {let group=-1,last=-Infinity,phase=0;
  for(const it of signals){if(it.s-last>90){group++;phase=(group*23.7)%STREET.cycle;}phases.set(it,phase);last=it.s;}}
 const phaseOf=it=>phases.get(it)??((it.s*.37)%STREET.cycle);
 const stopLines=items.filter(i=>i.type==='stop_line');

 // ------------------------------------------------ part makers
 // Each takes a Builder already set to the item's frame.
 function shoe(b,r,x=0,z=0){
  const a=r*1.55;
  b.cbox(x,.015,z,2*a,.05,2*a,C.dark,{glow:ZINC});
  b.cyl([x,.036,z],[x,.16,z],r*1.27,r*1.09,8,lin(0x89664e),{cap:false});
  for(const d of [-.35,.2])b.plate([[z+r*d,.15],[z+r*(d+.19),.15],[z+r*d,.31+d*.16]],x-r*1.085,lin(0x895237));
  for(const dx of [-1,1])for(const dz of [-1,1])
   b.cbox(x+a*.79*dx,.052,z+a*.79*dz,.029,.026,.029,C.pole,{glow:ZINC});
 }
 function post(b,h,r=.055,col=C.pole,x=0,z=0){
  b.cyl([x,-.5,z],[x,h,z],r*1.08,r,r>.05?8:6,col,{glow:ZINC});
  b.detail(()=>{
   if(r>=.05)shoe(b,r,x,z);
   // Torn remnants of paper on the traffic side above the rust collar.
   const tint=Math.floor(b.M.o[0])&3;
   if(tint&&h>2){
    const y=1.36+tint*.07,w=r*.6;
    b.plate([[z-w,y],[z+w,y+.01],[z+w,y+.09],[z-w,y+.08]],x-r*1.08,tint===2?C.blue:lin(0xdcd6ba));
   }
  });
 }
 // Three-aspect head facing -x, centre height y, at lateral z.
 function signalHead(b,x,y,z,phase,{aspects=3,size=1,board=true,walk=false,visorSteps=6}={}){
  const lenses=walk?[[G.walkRed,C.red],[G.walk,C.green]]:aspects===1?[[G.beacon,C.amber]]:[[G.red,C.red],[G.amber,C.amber],[G.green,C.green]];
  const pitch=.31*size,h=pitch*lenses.length,d=.22*size,front=x-d/2;
  const panel=(w,h,r)=>[[-w+r,-h],[w-r,-h],[w,-h+r],[w,h-r],[w-r,h],[-w+r,h],[-w,h-r],[-w,-h+r]].map(([u,v])=>[z+u,y+v]);
  if(board){
   b.plate(panel(.268*size,h/2+.11,.055),x+d/2+.004,C.white,{back:C.dark});
   b.plate(panel(.244*size,h/2+.086,.04),x+d/2,C.black);
  }
  b.cbox(x,y,z,.22*size,h,.29*size,C.signal,{bottom:true});
  b.detail(()=>{
   for(const sg of [-1,1])b.cbox(x+.155*size,y+sg*h*.39,z,.14*size,.04,.085,C.dark,{bottom:true,glow:ZINC});
  });
  const optic=atlas.region('fresnel',96,96,(ctx,w)=>{
   const g=ctx.createRadialGradient(41,36,3,48,48,48);
   g.addColorStop(0,'white');g.addColorStop(.75,'#dfdfdf');g.addColorStop(1,'#686868');
   ctx.fillStyle=g;ctx.fillRect(0,0,w,w);
   ctx.strokeStyle='#30303055';
   for(let r=5;r<48;r+=4){ctx.beginPath();ctx.arc(48,48,r,0,7);ctx.stroke();}
   ctx.fillStyle='#ffffffbd';
   for(let i=3;i<w;i+=6)for(let j=3;j<w;j+=6)ctx.fillRect(i,j,2,2);
  });
  lenses.forEach(([kind,col],k)=>{
   const cy=y+h/2-pitch*(k+.5),r=.105*size;
   const region=walk?atlas.region('figure'+kind,80,80,ART.figure(kind===G.walk)):optic;
   b.plate(ngon(12,r,0,z,cy),front-.014,col,{glow:[kind,phase],region});
   b.detail(()=>{
    b.plate(ngon(12,r*1.15,0,z,cy),front-.01,lin(0x383c3d));
    // Cut-away sun visor. The sides recede to preserve the oblique view.
    const point=(i,t)=>{
     const a=(i/visorSteps-.5)*3.65,c=Math.cos(a);
     return [front-t*size*(.115+.095*c),cy+1.18*r*c,z+1.18*r*Math.sin(a)];
    };
    for(let i=0;i<visorSteps;i++)b.quad(point(i,0),point(i+1,0),point(i+1,1),point(i,1),C.signal,{both:true});
    for(const sg of [-1,1]){
     const u=z+sg*.133*size;
     b.plate([[u-.01,cy+.08],[u+.01,cy+.08],[u+.01,cy+.112],[u-.01,cy+.112]],front-.007,C.grey);
    }
   });
  });
 }
 function pushButton(b,y,z=0,x=-.09){
  b.cbox(x,y,z,.14,.27,.15,C.yellow,{bottom:true});
  b.cyl([x,y+.135,z],[x,y+.16,z],.085,.054,8,C.yellow);
  b.plate(ngon(12,.054,0,z,y-.028),x-.072,C.black);
  b.plate(ngon(12,.035,0,z,y-.028),x-.077,lin(0xcb4023));
  b.plate(ngon(8,.012,0,z,y+.074),x-.073,C.green);
 }
 // Sign on its post: plate centred at height y, facing -x.
 function signPlate(b,pts,y,region,{x=-.07}={}){
  const p=pts.map(([z,yy])=>[z,yy+y]);
  b.plate(p,x,[1,1,1],{region,back:C.grey,glow:RETRO});
  b.detail(()=>{
   const w=Math.max(...pts.map(q=>q[0])),lo=Math.min(...p.map(q=>q[1])),hi=Math.max(...p.map(q=>q[1]));
   for(let j=0;j<p.length;j++){
    const [z,h]=p[j],[v,k]=p[(j+1)%p.length];
    b.quad([x,h,z],[x,k,v],[x+.012,k,v],[x+.012,h,z],C.pole,{out:[0,z-v,k-h],glow:ZINC});
   }
   for(const t of [.29,.66])b.cbox(x+.029,lo+t*(hi-lo),0,.032,.042,w*(pts.length===3?.56:1.55),C.pole,{glow:ZINC});
  });
 }
 const regionOf=(key,wm,hm,draw)=>{
  const ppm=/^bill/.test(key)?102:Math.min(210,315/Math.max(wm,hm));
  return atlas.region(key,wm*ppm,hm*ppm,draw);
 };
 function speedPlate(b,value,y,size=.6,yellow=false){
  const r=regionOf('speed'+value+yellow,size,size,ART.roundel('#b3261e',yellow?'#f0c419':'#f4f2ea',(ctx,x,yy,r)=>{
   ctx.fillStyle='#111';ctx.font=`700 ${Math.round(r*(String(value).length>2?.85:1.05))}px Inter, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.fillText(String(value),x,yy+r*.05);}));
  signPlate(b,ngon(20,size/2),y,r);
 }
 function banPlate(B,ban,h){
  const u=/u[- ]?turn/i.test(ban),dir=/right/i.test(ban)?1:-1;
  const r=regionOf('ban'+u+dir,.6,.6,ART.roundel('#bf211a','#f7f6ec',(ctx,x,y,r)=>{
   ctx.translate(x,y);ctx.scale(r*dir,r);ctx.strokeStyle='#151515';ctx.lineWidth=.21;ctx.beginPath();
   ctx.moveTo(-.28,.68);ctx.lineTo(-.28,-.15);ctx.quadraticCurveTo(-.28,-.43,0,-.43);
   if(u){ctx.quadraticCurveTo(.36,-.43,.36,-.11);ctx.lineTo(.36,.21);}
   else ctx.lineTo(.36,-.43);
   ctx.stroke();ctx.fillStyle='#111';ctx.beginPath();
   if(u){ctx.moveTo(.36,.59);ctx.lineTo(.08,.14);ctx.lineTo(.64,.14);}
   else{ctx.moveTo(.72,-.43);ctx.lineTo(.27,-.71);ctx.lineTo(.27,-.15);}
   ctx.fill();ctx.strokeStyle='#bf211a';ctx.lineWidth=.16;ctx.beginPath();ctx.moveTo(-.75*dir,-.75);ctx.lineTo(.75*dir,.75);ctx.stroke();
  }));
  signPlate(B,ngon(24,.3),h,r);
 }
 function warningPlate(b,symbol,y,size=.9,yellow=false){
  const draw=PICT[symbol.name]?((ctx,x,yy,r)=>PICT[symbol.name](ctx,x,yy,r,symbol.arg)):PICT.bang;
  const r=regionOf('warn'+symbol.name+symbol.arg+yellow,size,size*.87,ART.triangle(draw,false,yellow?'#f0c419':'#f4f2ea'));
  signPlate(b,[[-size/2,-size*.29],[size/2,-size*.29],[0,size*.58]],y,r);
 }
 function warningSymbol(it){
  const d=it.detail,dir=/\bleft\b/i.test(d)?-1:1;
  if(/signal|traffic light/i.test(d))return {name:'signals'};
  if(/child|school/i.test(d))return {name:'walker',arg:true};
  if(/pedestrian|crossing|zebra/i.test(d))return {name:'walker'};
  if(/roundabout/i.test(d))return {name:'roundabout'};
  if(/crossroad|junction|intersection/i.test(d))return /side|t[- ]junction/i.test(d)?{name:'tee',arg:dir}:{name:'cross'};
  if(/double bend|successive/i.test(d))return {name:'double',arg:dir};
  if(/bend|curve|corner/i.test(d))return {name:'bend',arg:dir};
  if(/bump|hump/i.test(d))return {name:'bump'};
  if(/slip/i.test(d))return {name:'slippery'};
  if(/works|roadwork/i.test(d))return {name:'works'};
  return {name:'bang'};
 }
 function directionBoard(b,lines,y0,{bg='#1f4f9a',fg='#f4f2ea',lineH=.3,min=.9}={}){
  lines=lines.length?lines:[' '];
  const px=64,wpx=Math.max(...lines.map(t=>textWidth(t,px*.6)))+px*1.1;
  const w=Math.max(min,wpx/px*lineH),h=lines.length*lineH+lineH*.4;
  const r=regionOf('board'+bg+lines.join('|'),w,h,ART.board(bg,fg,lines));
  signPlate(b,[[-w/2,0],[w/2,0],[w/2,h],[-w/2,h]],y0,r);
  return {w,h};
 }
 // Plants come from the route's flora library (Tools/course-flora.js), so
 // they match the vegetation around them and share its bands and wind.
 // Each is placed on the ground (or kerb top) at (s, u); h is the wanted
 // height, the variant is scaled to it within 0.6-1.3.
 const plants=[];
 const SPECIES=[[/washingtonia|fan palm|\bfan\b/i,'fan'],[/palm|phoenix|date/i,'date'],[/cypress/i,'cypress'],[/pine/i,'pine'],
  [/eucalypt/i,'eucalyptus'],[/tamarisk|tamarix/i,'tamarisk'],[/olive/i,'olive'],[/oleander|flower/i,'oleander'],
  [/bougainvill/i,'bougainvillea'],[/lentisk|mastic|shrub|bush|hedge/i,'lentisk']];
 const speciesOf=(text,fallback)=>{for(const [re,k] of SPECIES)if(re.test(text))return k;return fallback;};
 function plant(kind,s,u,h,seed,{y,lift=0}={}){
  const lib=floraLibrary()[kind];
  const rnd=mulberry(seed),v=Math.floor(rnd()*lib.length),item=lib[v];
  const k=h?Math.max(.6,Math.min(1.3,h/item.height)):.85+rnd()*.3;
  const b=base(s,u);
  plants.push({kind,v,x:b.p[0],y:(y??b.y)+lift,z:b.p[2],s:k,sy:k*(.95+rnd()*.1),yaw:rnd()*Math.PI*2,
   // One flora batch per band for every street plant on the route: the
   // flora's per-plant band culling does the rest, at 4 draw calls at most.
   i:0});
 }
 // Timber bus shelter with a red clay-tile hipped roof (the Saronic coast
 // road's standard stop), local: x along the road, -z towards it.
 function stopFlag(B,it,F,x=0,z=0){
  const orange=/orange/i.test(it.detail),blue=lin(0x235597);
  B.set(F);post(B,3.05,.043,orange?lin(0xd96821):blue,x,z);
  const name=it.s<1000?'ΒΟΥΛΙΑΓΜΕΝΗ':it.s<4000?'ΛΙΜΑΝΑΚΙΑ':it.s<6500?'ΒΑΡΚΙΖΑ':'ΛΟΜΒΑΡΔΑ';
  for(const [y,w,h,title] of [[2.81,.87,.23,name],[2.37,.68,.53,'']]){
   const r=atlas.region('oasa'+title,164,title?46:110,ART.stopPanel(title));
   const a=z-.105-w;
   B.cbox(x,y,z-.09,.04,.055,.18,blue);
   B.cbox(x,y,a+w/2,.045,h-.025,w-.03,C.yellow,{bottom:true});
   const q=[[a,y-h/2],[a+w,y-h/2],[a+w,y+h/2],[a,y+h/2]];
   B.plate(q,x-.024,[1,1,1],{region:r,glow:RETRO});
   B.set({...F,x:F.x.map(v=>-v),z:F.z.map(v=>-v)});
   B.plate(q.map(([u,v])=>[-u,v]),-x-.024,[1,1,1],{region:r,glow:RETRO});
   B.set(F);
  }
 }
 function metalShelter(B){
  const blue=lin(0x225386),metal={glow:ZINC,bottom:true};
  for(const x of [-1.85,0,1.85]){
   B.cbox(x,1.07,.67,.092,2.7,.1,blue,metal);
   B.cbox(x,.05,.67,.24,.14,.24,C.dark);
   B.cyl([x,1.95,.67],[x,2.47,-.53],.035,.035,6,blue);
  }
  for(const x of [-1.85,1.85])B.cbox(x,1.06,-.53,.07,2.7,.075,blue,metal);
  for(const y of [.23,2.22]){
   B.cbox(0,y,.67,3.78,.07,.07,blue,metal);
   for(const x of [-1.85,1.85])B.cbox(x,y,.07,.06,.07,1.2,blue,metal);
  }
  const pane={both:true,glow:GLASS};
  B.quad([-1.85,.24,.67],[1.85,.24,.67],[1.85,2.22,.67],[-1.85,2.22,.67],C.glass,pane);
  for(const x of [-1.85,1.85])B.quad([x,.24,.67],[x,.24,-.53],[x,2.22,-.53],[x,2.22,.67],C.glass,pane);
  const p=(x,k)=>[x,2.57-.29*((k-4)/4)**2,k*.26-1.11];
  for(let i=0;i<8;i++){
   B.quad(p(-2,i),p(2,i),p(2,i+1),p(-2,i+1),lin(0x96a6a7),{both:true,glow:ZINC});
   for(const x of [-2,2])B.cyl(p(x,i),p(x,i+1),.061,.061,5,blue,{cap:false});
  }
  for(const k of [0,8])B.cyl(p(-2,k),p(2,k),.055,.055,6,blue);
  B.cbox(0,.46,.31,2.9,.09,.43,C.pole,metal);
  for(const x of [-1.27,1.27])B.cbox(x,.18,.31,.09,.56,.14,blue);
  B.detail(()=>{
   B.cbox(1.32,1.48,.61,.53,.78,.08,blue);
   B.cbox(1.32,1.48,.566,.46,.71,.02,C.white);
   for(let j=0;j<12;j++)B.cbox(1.32,1.22+.047*j,.55,.37,.012,.01,j%4?C.grey:blue);
   for(const y of [1.01,1.08])B.cbox(0,y,.67,3.76,.026,.015,C.white);
  });
 }
 function woodShelter(B,it){
  const wood=lin(0x6f5034),dark=lin(0x4a3524),tile=lin(0xa4472b),tile2=lin(0x86381f);
  const L=2,D=.7,eave=2.35,ridge=3.0,ox=2.45,oz=1.2,rx=1.35;
  for(const x of [-1.9,0,1.9])for(const z of [-D,D]){if(x===0&&z<0)continue;B.cbox(x,(eave-.35)/2,z,.13,eave+.35,.13,wood);}
  for(const z of [-D,D])B.cbox(0,eave-.06,z,2*L+.2,.16,.16,dark);
  for(const x of [-1.9,1.9])B.cbox(x,eave-.06,0,.14,.14,2*D+.2,dark);
  B.detail(()=>{
   for(const x of [-1.9,1.9])for(const z of [-D,D]){
    B.cbox(x,.08,z,.155,.26,.155,C.dark);
    B.cyl([x,1.77,z],[x*.69,eave-.07,z],.068,.068,4,wood);
   }
   for(const sg of [-1,1]){
    B.cbox(0,eave-.04,sg*oz,ox*2,.115,.09,wood);
    B.cbox(sg*ox,eave-.04,0,.09,.115,oz*2,wood);
    for(const end of [-1,1])B.cyl([end*ox,eave,sg*oz],[end*rx,ridge,0],.075,.075,6,tile);
   }
  });
  const clay=atlas.region('clay',224,56,(ctx,w,h)=>{
   for(let k=0;k<28;k++){
    const g=ctx.createLinearGradient(8*k,0,8*k+8,0);
    g.addColorStop(0,'#7e3827');g.addColorStop(.38,k%3?'#d5885d':'#ce7650');g.addColorStop(1,'#a24e31');
    ctx.fillStyle=g;ctx.fillRect(8*k,0,8,h);
   }
   ctx.fillStyle='#602a1d';ctx.fillRect(0,h-4,w,4);
  });
  // Roof: tile courses as alternating bands on each slope, hips at the ends.
  const bands=5;
  for(const sg of [-1,1]){
   for(let k=0;k<bands;k++){
    const t0=k/bands,t1=(k+1)/bands,lerp=(a,b,t)=>a+(b-a)*t;
    const P=(t,x)=>[x,lerp(eave,ridge,t),sg*lerp(oz,0,t)];
    const xa=lerp(ox,rx,t0),xb=lerp(ox,rx,t1);
    B.poly([P(t0,-xa),P(t0,xa),P(t1,xb),P(t1,-xb)],[1,1,1],{out:[0,1,sg],uv:[[0,0],[1,0],[1,1],[0,1]].map(([u,v])=>Atlas.uv(clay,u,v))});
   }
   B.poly([[sg*ox,eave,-oz],[sg*ox,eave,oz],[sg*rx,ridge,0]],tile2,{out:[sg,1,0]});
  }
  B.cyl([-rx,ridge,0],[rx,ridge,0],.086,.086,8,tile);
  B.poly([[-ox,eave-.01,-oz],[ox,eave-.01,-oz],[ox,eave-.01,oz],[-ox,eave-.01,oz]],dark,{out:[0,-1,0]});
  if(!/pergola|open (?:sides|back)/i.test(it.detail))
   for(let y=.45;y<1.95;y+=.3)B.box(-1.9,y,D-.03,1.9,y+.22,D+.02,wood,{bottom:true});
  // Bench.
  for(let i=0;i<3;i++)B.cbox(0,.46,.26+.145*i,3,.064,.13,wood,{bottom:true});
  for(const x of [-1.3,1.3])B.box(x-.05,-.2,.35,x+.05,.42,.55,dark);
 }
 // Kit model from Tools/props.js, local (x forward, y up, z right).
 function kitModel(b,name,tint=[1,1,1],{x=0,z=0,turn=0}={}){
  const k=propLibrary()[name].near,c=Math.cos(turn),s=Math.sin(turn);
  for(let v=0;v<k.p.length;v+=9){
   const pts=[],nrm=[],cols=[];
   for(let j=0;j<3;j++){
    const q=v+j*3,px=k.p[q],pz=k.p[q+2],nx=k.n[q],nz=k.n[q+2];
    pts.push(b.w([x+c*px-s*pz,k.p[q+1],z+s*px+c*pz]));
    nrm.push(b.wn([c*nx-s*nz,k.n[q+1],s*nx+c*nz]));
    const paint=k.m[(v/3+j)*3];
    cols.push([0,1,2].map(i=>k.c[q+i]*(paint>.5?tint[i]:1)));
   }
   const ids=pts.map((p,j)=>b.vert(p,nrm[j],cols[j]));
   b.i.push(...ids);
  }
 }
 // Run along the road from s to s+len at offset u: callback per segment
 // with the two frames (dir 1) and their bases.
 function along(it,step,fn,u=it.u){
  const len=Math.max(it.length,step),n=Math.max(1,Math.round(len/step));
  for(let k=0;k<n;k++){
   const s0=it.s+len*k/n,s1=it.s+len*(k+1)/n;
   fn(s0,s1,k,n);
  }
 }
 // World point at (s, u) plus height h over its base (or over yb).
 const at=(s,u,h=0)=>{const b=base(s,u);return [b.p[0],b.y+h,b.p[2]];};
 // On the carriageway: the procedural road is flat across its frame; the
 // slice's own deck is cast onto.
 const onRoadAt=(s,u)=>{if(shift)u+=shift(s);const f=frameAt(frames,s),x=f.x+u*f.rx,z=f.y+u*f.ry;
  return [x,inSlice(s)?sliceY(x,z)??f.z:f.z,z];};
 // Paint on the road (or ground) between stations at offsets u0..u1.
 function paintStrip(B,s0,s1,u0,u1,col,h=.012,uv){
  const pa=at(s0,u0,h),pb=at(s1,u0,h),pc=at(s1,u1,h),pd=at(s0,u1,h);
  B.poly([pa,pb,pc,pd],col,{world:true,out:[0,1,0],uv});
 }
 // A wall-like run: profile from ground to top, thickness t, at u.
 // art: an atlas region for both faces (2 m along, the wall's height up);
 // coping: a cap 4 cm proud each side, 8 cm deep; kerbLevel: a wall at
 // the back of a pavement stands on the pavement (kerb-top height) and
 // reaches down to the ground behind it.
 function runWall(B,it,{h,t,col,top,step=2,u=it.u,foot=.45,art=null,coping=null,kerbLevel=false}){
  along(it,step,(s0,s1)=>{
   const a0=at(s0,u-t/2),a1=at(s1,u-t/2),b0=at(s0,u+t/2),b1=at(s1,u+t/2);
   let ya=Math.min(a0[1],b0[1]),yb=Math.min(a1[1],b1[1]);
   const ga=ya,gb=yb;
   // (Its height counts from the pavement even where the ground behind rises.)
   if(kerbLevel){const fa=frameAt(frames,clampS(s0)),fb=frameAt(frames,clampS(s1));ya=fa.z+kerbH(s0);yb=fb.z+kerbH(s1);}
   const P=(p,y)=>[p[0],y,p[2]];
   const lo0=Math.min(ya,ga)-foot,lo1=Math.min(yb,gb)-foot,hi0=ya+h,hi1=yb+h;
   const uv=art?(y0,y1,y2,y3)=>[Atlas.uv(art,0,Math.max(0,(y0-ya)/h)),Atlas.uv(art,1,Math.max(0,(y1-yb)/h)),Atlas.uv(art,1,Math.min(1,(y2-yb)/h)),Atlas.uv(art,0,Math.min(1,(y3-ya)/h))]:null;
   const uvA=uv?uv(lo0,lo1,hi1,hi0):undefined,uvB=uv?[uvA[0],uvA[3],uvA[2],uvA[1]]:undefined;
   B.poly([P(a0,lo0),P(a1,lo1),P(a1,hi1),P(a0,hi0)],col,{world:true,out:dirTo(a0,b0,-1),uv:uvA});
   B.poly([P(b0,lo0),P(b0,hi0),P(b1,hi1),P(b1,lo1)],col,{world:true,out:dirTo(a0,b0,1),uv:uvB});
   B.poly([P(a0,hi0),P(a1,hi1),P(b1,hi1),P(b0,hi0)],top??col,{world:true,out:[0,1,0]});
   if(coping){
    const c0=at(s0,u-t/2-.04),c1=at(s1,u-t/2-.04),d0=at(s0,u+t/2+.04),d1=at(s1,u+t/2+.04),k=.08;
    B.poly([P(c0,hi0),P(c1,hi1),P(c1,hi1+k),P(c0,hi0+k)],coping,{world:true,out:dirTo(a0,b0,-1)});
    B.poly([P(d0,hi0),P(d0,hi0+k),P(d1,hi1+k),P(d1,hi1)],coping,{world:true,out:dirTo(a0,b0,1)});
    B.poly([P(c0,hi0+k),P(c1,hi1+k),P(d1,hi1+k),P(d0,hi0+k)],coping.map(v=>v*1.06),{world:true,out:[0,1,0]});
    // its shadow line on the face below
    B.poly([P(a0,hi0-.05),P(a1,hi1-.05),P(a1,hi1),P(a0,hi0)],col.map(v=>v*.62),{world:true,out:dirTo(a0,b0,-1)});
    B.poly([P(b0,hi0-.05),P(b0,hi0),P(b1,hi1),P(b1,hi1-.05)],col.map(v=>v*.62),{world:true,out:dirTo(a0,b0,1)});
   }
  },u);
  // End caps.
  for(const [s,sign] of [[it.s,-1],[it.s+it.length,1]]){
   const a=at(s,u-t/2),b=at(s,u+t/2),y=Math.min(a[1],b[1]),f=frameAt(frames,s);
   B.poly([[a[0],y-foot,a[2]],[b[0],y-foot,b[2]],[b[0],y+h,b[2]],[a[0],y+h,a[2]]],col,{world:true,out:[f.ry*sign,0,-f.rx*sign]});
  }
 }
 // Gabion retaining wall: stone-filled wire baskets 1 m high, 1 m deep and
 // 2 m long, stacked in courses that each step 0.3 m back from the road
 // (the lowest course 0.3 m into the ground); every basket face shows the
 // stones behind the mesh, each basket with its own tint and set a few
 // centimetres off its neighbours, so the joints read.
 function gabionWall(B,it,h){
  const rs=-(Math.sign(it.u)||1),tiers=Math.max(1,Math.round(h)),depth=1,back=.3;
  const rnd=mulberry(Math.round(it.s*7)+3);
  const reg=regionOf('gabion',2,1,ART.gabion());
  const uv=(x0,x1,y0,y1)=>[Atlas.uv(reg,x0,y0),Atlas.uv(reg,x1,y0),Atlas.uv(reg,x1,y1),Atlas.uv(reg,x0,y1)];
  const base=lin(0xb9b2a4),dark=lin(0x4e4a44);
  along(it,2,(s0,s1)=>{
   const g=Math.min(at(s0,it.u)[1],at(s1,it.u)[1],at(s0,it.u+rs*depth/2)[1],at(s1,it.u+rs*depth/2)[1]);
   for(let k=0;k<tiers;k++){
    const a=s0+.025+(rnd()-.5)*.03,c=s1-.025+(rnd()-.5)*.03;
    const uf=it.u+rs*(depth/2-k*back)+rs*(rnd()-.5)*.05,ub=uf-rs*depth;
    const y0=g+k-(k?0:.3),y1=g+k+1-.02+(rnd()-.5)*.03;
    const P=(s,u,y)=>{const p=at(s,u);return [p[0],y,p[2]];};
    const tint=base.map(v=>v*(.86+.22*rnd()));
    const f0=P(a,uf,y0),f1=P(c,uf,y0),f2=P(c,uf,y1),f3=P(a,uf,y1);
    B.detail(()=>{
     for(const [p,q] of [[f0,f3],[f1,f2],[f3,f2],[f0,f1]])
      B.cyl(p,q,.017,.017,4,C.pole,{world:true,glow:ZINC,cap:false});
    });
    const toRoad=dirTo(P(a,ub,0),P(a,uf,0),1);
    B.poly([f0,f1,f2,f3],tint,{world:true,out:toRoad,uv:uv(0,1,k?0:.0,1)});
    const t0=P(a,ub,y1),t1=P(c,ub,y1);
    B.poly([f3,f2,t1,t0],tint.map(v=>v*1.04),{world:true,out:[0,1,0],uv:uv(0,1,0,1)});
    // ends: the basket's side panels, also mesh over stones
    for(const [s,o] of [[a,-1],[c,1]]){
     const e0=P(s,uf,y0),e1=P(s,ub,y0),e2=P(s,ub,y1),e3=P(s,uf,y1),fr=frameAt(frames,clampS(s));
     B.poly([e0,e1,e2,e3],tint.map(v=>v*.82),{world:true,out:[fr.ry*o,0,-fr.rx*o],uv:uv(0,.5,0,1)});
    }
    B.poly([P(a,ub,y0),P(c,ub,y0),P(c,ub,y1),P(a,ub,y1)],dark,{world:true,out:toRoad.map(v=>-v)});
   }
  });
 }
 const dirTo=(a,b,sign)=>{const d=[b[0]-a[0],0,b[2]-a[2]],l=Math.hypot(d[0],d[2])||1;return [sign*d[0]/l,0,sign*d[2]/l];};
 // Kerbed island from s to s+len, centre u, width w, rounded noses.
 function island(B,P,it,{w,h=.15,fill=C.concrete,kerb=C.kerb,alt=null,u=it.u,len=it.length||12,painted=false,paved=false}){
  const slabs=paved&&w>=.8?regionOf('median-paving',3,1.5,ART.paving()):null;
  const nose=Math.min(w/2,len/3,2.5);
  // Striped and short islands keep 1.5 m stones. Long plain ones need the
  // points only round their noses: 3 m chords along the straight sides.
  const ts=[];
  if(alt||painted||len<20)for(let k=0,m=Math.max(2,Math.round(len/1.5));k<=m;k++)ts.push(len*k/m);
  else{
   const ends=[0,.12,.45,1].map(v=>v*nose),m=Math.round((len-2*nose)/3);
   ts.push(...ends);for(let k=1;k<m;k++)ts.push(nose+(len-2*nose)*k/m);ts.push(...ends.reverse().map(v=>len-v));
  }
  const n=ts.length-1;
  // In the median the island never spills over the game's divider into
  // its lanes (the real medians are wider than the game's in places).
  const room=t=>{if(it.side!=='median')return w/2;const f=frameAt(frames,clampS(it.s+t));return Math.max(.15,Math.min(w/2,f.div-.04-Math.abs(eu(it.s+t,u))));};
  const half=t=>{const d=Math.min(t,len-t),r=room(t);return d>=nose?r:r*Math.sqrt(Math.max(0,1-((nose-d)/nose)**2));};
  if(painted)alt??=C.black,kerb=painted&&kerb===C.kerb?C.white:kerb;
  const L=[],R=[];
  for(let k=0;k<=n;k++){
   const t=ts[k],s=it.s+t,hw=Math.max(.02,half(t));
   const l=onRoadAt(s,u-hw),r=onRoadAt(s,u+hw);
   L.push(l);R.push(r);
  }
  for(let k=0;k<n;k++){
   const kc=alt&&k%2?alt:kerb;
   const up=(p,y)=>[p[0],p[1]+y,p[2]];
   const edge=(a,b,j,w)=>{
    const span=Math.hypot(L[j][0]-R[j][0],L[j][2]-R[j][2]);
    const d=Math.min(.4,w/Math.max(.05,span));
    return up(a[j].map((v,i)=>v+(b[j][i]-v)*d),h);
   };
   for(const [a,b] of [[L,R],[R,L]]){
    const out=dirTo(b[k],a[k],1),p=a[k],q=a[k+1];
    B.quad(up(p,-.05),up(q,-.05),up(q,h-.024),up(p,h-.024),kc,{world:true,out,glow:KERBSTONE});
    const c=edge(a,b,k,.023),d=edge(a,b,k+1,.023);
    B.quad(up(p,h-.024),up(q,h-.024),d,c,kc,{world:true,out:[0,1,0],glow:KERBSTONE});
    B.quad(c,d,edge(a,b,k+1,.135),edge(a,b,k,.135),kc.map(v=>v*(.85+.05*(k%4))),{world:true,out:[0,1,0],glow:KERBSTONE});
   }
   const lawn=fill===C.grass&&w>=1,ground=lawn&&w<=1.3?C.soil:fill,bed=lawn||fill===C.soil?{glow:TURF}:{},in0=lawn?.3+.05*(k*7%4):.135,in1=lawn?.3+.05*((k+1)*7%4):.135;
   // The lawn stops short of the kerb: a worn strip of bare soil along it.
   if(lawn)for(const [a,b] of [[L,R],[R,L]])
    B.quad(edge(a,b,k,.135),edge(a,b,k+1,.135),edge(a,b,k+1,in1),edge(a,b,k,in0),C.soil,{world:true,out:[0,1,0],...bed});
   const x1=slabs&&Math.min(1,(ts[k+1]-ts[k])/3);
   B.quad(edge(L,R,k,in0),edge(L,R,k+1,in1),edge(R,L,k+1,in1),edge(R,L,k,in0),slabs?[1,1,1].map((v,i)=>v-.05*(k*5%3)):ground,
    {world:true,out:[0,1,0],...bed,...(slabs?{uv:[[0,0],[x1,0],[x1,1],[0,1]].map(q=>Atlas.uv(slabs,...q))}:{})});
   // Black drip pipe lying on the grass, as on the Athens seafront medians.
   if(lawn&&w>1.3&&k&&k<n-1)B.detail(()=>{
    const pipe=j=>up(edge(L,R,j,.62+.09*Math.sin(j*1.7)),.018+.012*(j%3));
    B.cyl(pipe(k),pipe(k+1),.011,.011,3,C.dark,{world:true,cap:false});
   });
  }
  // A narrow strip is too thin for mown turf: dry tufts standing in the earth.
  if(fill===C.grass&&w>=1&&w<=1.3){
   const rnd=mulberry(Math.round(it.s*3)+1);
   for(let t=1;t<len-1;t+=.45+.7*rnd()){const r=half(t)-.25;if(r>.08)plant('grass',it.s+t,u+(rnd()*2-1)*r,.16+.16*rnd(),Math.round((it.s+t)*29),{lift:h-.02});}
  }
  for(const [k,sign] of [[0,-1],[n,1]]){
   const f=frameAt(frames,it.s+len*k/n),up=(p,y)=>[p[0],p[1]+y,p[2]];
   B.poly([up(L[k],-.05),up(R[k],-.05),up(R[k],h),up(L[k],h)],kerb,{world:true,out:[f.ry*sign,0,-f.rx*sign],glow:KERBSTONE});
  }
 }
 // Lanes on one side: [{u0,u1}] centres for side sign (1 south, -1 north).
 function lanes(s,side){
  const f=frameAt(frames,s),n=Math.max(1,Math.round(f.lanes)),out=[];
  for(let k=0;k<n;k++){const a=f.div+k*3.25,b=Math.min(f.w,a+3.25);out.push({u0:side*a,u1:side*b,c:side*(a+b)/2});}
  return out;
 }
 // Arrow on the road, pointing along `dir`, centred at (s, u).
 function laneArrow(B,s,u,dir,kinds){
  const F=frame(s,u,dir);
  B.set(F);
  // Every corner on the surface under it (the slice's deck is not flat).
  const drape=(x,z)=>(inSlice(s)?sliceY(x,z)??F.o[1]:F.o[1])+.012;
  const shaft=(x0,x1,z0,z1)=>B.poly([[x0,0,z0],[x1,0,z0],[x1,0,z1],[x0,0,z1]],C.paint,{out:[0,1,0],drape});
  const head=(x,z,dx,dz)=>B.poly([[x+dx*1.2,0,z+dz*1.2],[x-dz*.55,0,z+dx*.55],[x+dz*.55,0,z-dx*.55]],C.paint,{out:[0,1,0],drape});
  shaft(-2.5,.2,-.08,.08);
  for(const k of kinds){
   if(k==='straight'){shaft(.2,1.3,-.08,.08);head(1.3,0,1,0);}
   else{const sgn=k==='right'?1:-1;shaft(.2,.4,-.08,.08);
    B.poly([[.2,0,-.08*sgn],[.4,0,-.08*sgn],[.4,0,.75*sgn],[.2,0,.75*sgn]],C.paint,{out:[0,1,0],drape});
    B.poly([[.3+.0,0,1.45*sgn],[.3-.5,0,.75*sgn],[.3+.5,0,.75*sgn]],C.paint,{out:[0,1,0],drape});}
  }
 }
 const arrowKinds=it=>{
  if(Array.isArray(it.arrows))return it.arrows;
  const k=[];
  if(/straight|ahead/i.test(it.detail))k.push('straight');
  if(/\bleft\b/i.test(it.detail))k.push('left');
  if(/\bright\b/i.test(it.detail)&&!/right[- ]hand lane/i.test(it.detail))k.push('right');
  return k.length?k:['straight'];
 };

 // ------------------------------------------------ placement rules
 const clampS=s=>Math.max(0,Math.min(end,s));
 log.moved=[];
 // Things drawn flat on the road or spanning it: never pushed outwards.
 const FLAT=new Set(['crossing','stop_line','lane_arrow','hatching','turn_lane','speed_bump','parking_bays','service_road',
  'junction','roundabout','gantry','pedestrian_bridge','petrol_station','median_island']);
 // Least distance from the game's carriageway edge (f.w) to the item's
 // line: the kerb (0.48 m) plus 0.5 m for posts and signals (the game road
 // is wider than the real one in places, and the audits measure from the
 // real centreline), more for things with a footprint.
 function margin(it){
  const t=it.type;
  if(t==='guard_rail')return /concrete|new jersey/i.test(it.detail)?.55:.4;
  if(t==='bollards')return .45;
  if(t==='wall'||t==='fence'||t==='hedge')return .75;
  if(t==='bus_shelter')return 2.1;
  if(t==='kiosk')return 2.3;
  if(t==='shop_front')return 1.2;
  if(t==='landmark_building')return 9;
  if(t==='tree_row'||t==='palm_row')return 1.6;
  if(t==='billboard'||t==='beach_access'||t==='marina')return 1.2;
  return .98;
 }
 const MEDIAN_OK=new Set(['median_kerb','median_island','median_planting','median_barrier','median_fence','guard_rail','bollards','traffic_light',
  'pedestrian_light','sign_other','sign_warning','sign_speed','sign_stop','lamp_post','palm_row','tree_row']);
 function shiftFor(it){
  if(it.side==='median'){
   if(!MEDIAN_OK.has(it.type)||!it.u)return null;
   const m=/barrier|guard_rail|fence/.test(it.type)?.2:.15;
   return s=>{const f=frameAt(frames,clampS(s)),lim=Math.max(0,f.div-m);return Math.max(-lim,Math.min(lim,it.u))-it.u;};
  }
  if(it.side!=='left'&&it.side!=='right'||Math.abs(it.u)<.5)return null;
  const sg=Math.sign(it.u),m=margin(it);
  if(FLAT.has(it.type))return /parking_bays|service_road|turn_lane|petrol_station/.test(it.type)?s=>sg*medianWidening(s):null;
  // Where the medians were widened after the audit (Tools/road-real.js
  // MEDIAN), each carriageway moved out: roadside items move with its kerb.
  return s=>{const f=frameAt(frames,clampS(s)),wide=medianWidening(s),need=f.w+m-Math.abs(it.u)-wide;return sg*(wide+(need>0?need:0));};
 }
 // Effective offset of the item now building (after the shift).
 const eu=(s,u)=>u+(shift?shift(s):0);
 // Poles and signals clear of the start and finish gantry towers
 // (Tools/road-gates.js: towers at f.w + 1.55 m on the gate station).
 const POSTS=new Set(['traffic_light','pedestrian_light','sign_speed','sign_warning','sign_other','sign_stop','lamp_post','utility_pole','bus_stop']);
 function placed(it,gates){
  if(!POSTS.has(it.type)||it.length||it.side!=='left'&&it.side!=='right')return it;
  for(const g of gates){
   const f=frameAt(frames,clampS(g)),tower=f.w+1.55;
   if(Math.abs(it.s-g)<6&&Math.abs(Math.max(Math.abs(it.u),f.w+.98)-tower)<1.6){
    // The crossing signal and priority sign would both land at 235 m.
    // Put the downstream sign beyond the gantry and its concrete feet.
    const downstream=it.type==='sign_warning'&&/priority[- ]road diamond/i.test(it.detail);
    const s=g+(downstream?9:it.s>=g?6:-6);
    log.moved.push({type:it.type,from:it.s,to:s,u:it.u,why:'clear of the gantry tower at '+g});
    return {...it,s};
   }
  }
  return it;
 }
 // Runs of point things.
 const REPEAT={lamp_post:38,utility_pole:45,sign_warning:15};
 const RUN_NOUNS={lamp_post:'lamps?|columns?|of them',utility_pole:'poles?',sign_warning:'boards?|chevrons?'};
 function spacingOf(it,fallback){
  if(it.spacing)return +it.spacing;
  const m=it.detail.match(/every\s*(?:~|about\s*|c\.\s*)?(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*m\b/i)||
   it.detail.match(/(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*m\s+apart/i);
  if(m)return m[2]?(+m[1]+ +m[2])/2:+m[1];
  return fallback;
 }
 function repeats(it){
  const runKind=it.type==='lamp_post'||it.type==='utility_pole'||it.type==='sign_warning'&&/chevron/i.test(it.detail);
  if(!runKind||!(it.length>0))return [it];
  const n0=it.count??countOf(it.detail.replace(/\bsingle\b/gi,''),RUN_NOUNS[it.type],0);
  const n=n0>1?n0:Math.max(1,Math.round(it.length/spacingOf(it,REPEAT[it.type]))+1);
  if(n<2)return [{...it,length:0}];
  return Array.from({length:n},(_,k)=>({...it,s:it.s+it.length*k/(n-1),length:0,run:k}));
 }
 // Sagging wires (thin tubes) between pole attachments, world points.
 function wire(B,a,b,sag=.5){
  const n=8;let prev=a;
  for(let k=1;k<=n;k++){
   const t=k/n,p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t-sag*4*t*(1-t),a[2]+(b[2]-a[2])*t];
   B.cyl(prev,p,.018,.018,3,C.wire,{world:true,cap:false});prev=p;
  }
 }
 function wires(poles,it){
  for(let k=0;k+1<poles.length;k++){
   const a=poles[k],b=poles[k+1],d=Math.hypot(a.top[0]-b.top[0],a.top[2]-b.top[2]);
   if(d>80)continue;
   const B=chunk(a.s).solid;
   for(let j=0;j<a.att.length;j++)wire(B,a.att[j],b.att[j],.45+d*.009);
  }
 }
 // Double solid centre line, bold, where the audits say the real road has
 // one and the game's road is undivided (course-road paints a faint pair).
 function centreLine(){
  const rs=[];
  for(const it of items)if((it.type==='road'||it.type==='wrong_in_game')&&it.length>0&&
   /double (?:solid|white|centre)|double line/i.test(it.detail)&&!/opens into|between double/i.test(it.detail))rs.push([it.s,it.s+it.length]);
  rs.sort((a,b)=>a[0]-b[0]);
  const m=[];for(const r of rs){const l=m.at(-1);if(l&&r[0]<=l[1]+120)l[1]=Math.max(l[1],r[1]);else m.push([...r]);}
  let len=0;
  for(const [a,b] of m)for(let t=Math.ceil(a/2)*2;t+2<=Math.min(b,end);t+=2){
   if(inSlice(t)||inSlice(t+2))continue;
   const f=frameAt(frames,t),g=frameAt(frames,t+2);
   if(f.div>.25||g.div>.25)continue;
   const P=chunk(t).paint;
   for(const sg of [-1,1])paintStrip(P,t,t+2,sg*.06,sg*.21,C.paint,.013);
   len+=2;
  }
  return {ranges:m,metres:len};
 }
 // Parked cars on audited parking strips (the dressing lane's car models,
 // Tools/props.js), clear of the dressing's own cars and of every audited
 // thing standing near them.
 const parked=[],taken=[],parkings=[];
 const dressed=(road.userData.dressing?.cars??[]).map(([x,,z,yaw,,,model])=>({x,z,yaw,model}));
 // Separating axes for mixed parking directions, including wing mirrors.
 function clashes(a,b){
  const dx=b.x-a.x,dz=b.z-a.z;
  if(dx*dx+dz*dz>144)return false;
  const extent=(p,t)=>{
   const size=VEHICLE_SIZES[p.model],u=p.yaw-t;
   return Math.abs(Math.cos(u))*(size.length/2+.065)+Math.abs(Math.sin(u))*(size.width/2+.2);
  };
  return [a.yaw,b.yaw,a.yaw+Math.PI/2,b.yaw+Math.PI/2].every(t=>
   Math.abs(dx*Math.cos(t)+dz*Math.sin(t))<extent(a,t)+extent(b,t));
 }
 function reserve(item,s,fallback,shelter){
  if(dressed.some(p=>clashes(item,p))||parked.some(p=>clashes(item,p)))return false;
  const {length,width}=VEHICLE_SIZES[item.model],c=Math.cos(item.yaw),sn=Math.sin(item.yaw);
  if(taken.some(([x,z,r])=>{
   // The stop's own 4.4 by 2.2 m shelter has already been checked
   // across the bay. Its circular exclusion would cover the bus lane.
   if(shelter&&r===2.6&&Math.hypot(x-shelter[0],z-shelter[2])<.01)return false;
   const dx=x-item.x,dz=z-item.z;
   return Math.hypot(Math.max(0,Math.abs(dx*c+dz*sn)-length/2),Math.max(0,Math.abs(dz*c-dx*sn)-width/2))<r+.18;
  }))return false;
  if(!parkOnGround(item,(x,z)=>worldGround(x,z,fallback,s)))return false;
  parked.push(item);
  return true;
 }
 // Only at surveyed stops with room between the kerb and shelter.
 function layBy(it){
  // Pull up alongside the northbound gravel stop. The lake
  // service lane has rocks intruding into its painted bay.
  const s=it.s,side=Math.sign(it.u),f=frameAt(frames,s);
  const u=side*(f.w+1.86);
  if(Math.abs(it.u-u)<3.05)return false;
  const b=base(s,u);
  if(b.on!=='ground')return false;
  const yaw=Math.atan2(-f.rx*side,f.ry*side);
  for(const ds of [-5,0,5]){
   const g=frameAt(frames,s+ds);
   if(Math.abs(u)<g.w+1.8)return false;
  }
  return reserve({model:'bus',x:b.p[0],z:b.p[2],yaw,color:0xeeeef1,i:Math.round(s/2)},s,b.y,base(s,it.u).p);
 }
 const claim=(s,u,r)=>{const b=base(s,u);taken.push([b.p[0],b.p[2],r]);};
 function parkCars(it){
  const d=it.detail;
  const density=/full|crowded|anyhow|about \d{2,3} cars|\d+-\d+ cars|continuous|cars parked|nose-in parked|parked cars/i.test(d)?.72:
   /a few|parked car\b|parked van|with parked car/i.test(d)?.3:/\bcars?\b|parked|parking/i.test(d)?.45:0;
  if(!density||/EV charging|no parking/i.test(d))return 0;
  const nose=/nose|right angles|90 degrees|perpendicular|facing the sea|nose to sea|angled/i.test(d);
  const loose=/anyhow|at random|loose|informal|unpaved|gravel/i.test(d);
  const side=Math.sign(it.u)||1,len=it.length||20,step=nose?2.5:5.5;
  // Match the pitch of the painted bay ticks. Keep more empty spaces
  // where parallel and nose-in strips run abreast.
  const paired=parkings.some(p=>p.u*it.u<0&&p.s<it.s+len&&p.s+(p.length||20)>it.s);
  const occupancy=density*(paired?.54:1);
  const rnd=mulberry(Math.round(it.s*31+it.u*7));
  // Big lots well off the road: two rows facing each other.
  const lot=Math.abs(it.u)>14&&/car park|lot|parking area|forecourt|open/i.test(d);
  const rows=lot?[-3.2,3.2]:[0];
  let n=0;
  for(const du of rows)for(let t=step/2;t<len;t+=step+(loose?rnd()*1.5:0)){
   // An occupancy roll per bay keeps the rest of the row stable when
   // a parked type changes or is rejected by a tree or a slope.
   if(mulberry(Math.round((it.s+t)*101+(it.u+du)*79))()>occupancy)continue;
   const s=it.s+t,f=frameAt(frames,clampS(s));
   const across=nose?2.56:1.19;
   let u=it.u+du;
   if(Math.abs(u)-across<f.w+.55)u=side*(f.w+.55+across);
   const b=base(s,u);
   if(b.on==='none'||b.y<.25)continue;
   const fw=[f.ry,-f.rx],yaw0=Math.atan2(fw[1],fw[0]);
   const yaw=yaw0+(nose?Math.PI/2*(rnd()<.5?1:-1):(rnd()<.06?Math.PI:0))+(rnd()-.5)*(loose?.22:nose?.038:.094);
   const c=Math.cos(yaw),sn=Math.sin(yaw),x=b.p[0],z=b.p[2];
   const hs=[[2.2,.85],[2.2,-.85],[-2.2,.85],[-2.2,-.85]].map(([p,q])=>worldGround(x+c*p-sn*q,z+sn*p+c*q,b.y,s));
   const lo=Math.min(...hs),hi=Math.max(...hs);
   if(hi-lo>.55)continue;
   // Varkiza centre (audit 4935): a short taxi rank and two delivery vans among the cars at the shops' kerb.
   const shops=it.s===4700&&it.u<0;
   const h=rnd(),model=shops&&s>5036&&s<5058?'taxi':shops&&(s>5122&&s<5128||s>5188&&s<5194)?'panel':h<.28?'supermini':h<.53?'hatch':h<.63?'saloon':h<.76?'suv':h<.8?'taxi':
    h<.84?'panel':h<.88?'van':h<.91?'pickup':h<.96?'scooter':'motorcycle';
   const paint=rnd(),color=model==='taxi'?0xffbc0e:(model==='van'||model==='panel')&&paint<.67?0xeeeeea:carPaint(paint);
   if(reserve({model,x,z,yaw,color,i:Math.round(s/2)},s,b.y))n++;
  }
  return n;
 }
 // Median width from the words ("about 1.2 m", "2 m wide", "4-6 m"),
 // else the game's divider; island() keeps it inside the divider.
 function medianWidth(it,fallback){
  const w=widthOf(it,0)||num(it.detail,/(?:about|~|widens to|narrow(?:s to)?|median)\s*(?:about\s*)?(\d+(?:\.\d+)?)\s*(?:[-–]\s*\d+(?:\.\d+)?\s*)?m\b/i,0);
  return w>0?w:fallback;
 }
 function medianStyle(it){
  const d=it.detail;
  const yb=/yellow[- ]and[- ]black|black[- ]and[- ]yellow/i.test(d),bw=/black[- ]and[- ]white|white[- ]and[- ]black|striped/i.test(d);
  const kerb=yb||/yellow/i.test(d)?C.yellow:/white/i.test(d)?lin(0xd8d6ce):C.kerb;
  const fill=/grass|lawn|turf/i.test(d)?C.grass:/earth|soil|planted|planting|oleander/i.test(d)?C.soil:/paved|slab|stone|concrete|flag/i.test(d)?C.concrete:/kerb/.test(it.type)?C.concrete:C.concrete;
  return {kerb:bw?C.white:kerb,alt:yb||bw?C.black:null,fill,paved:fill===C.concrete&&/paved|slab|flagstone/i.test(d)};
 }
 // ------------------------------------------------ types
 const TYPES={
  traffic_light(it,b){
   const dir=facingOf(it),phase=phaseOf(it);
   const beacon=has(it,/flash|beacon|blink/i);
   // Ribas: mark the cantilever footing at the access corner. Keep
   // the pole on its audited station and the side-road asphalt intact.
   if(it.s===7505&&it.side==='right'){
    for(let j=-1;j<=1;j++){
     const s=it.s+j*.37;
     paintStrip(b.paint,s-.105,s+.105,it.u-.55,it.u+.55,C.yellow,.025);
    }
   }
   const arm=has(it,/cantilever|mast arm|\barm\b|overhang|over (?:the|both|all|two|three) lanes/i);
   for(const d of dir?[dir]:[1,-1]){
    const F=frame(it.s,it.u,d);b.solid.set(F);const B=b.solid;
    const side=Math.sign(it.u)*d||1;   // +1: road is towards -z
    if(beacon){
     post(B,heightOf(it,3.4));
     signalHead(B,-.12,heightOf(it,3.4)-.3,0,phase,{aspects:1});
     if(/two|pair|double/i.test(it.detail))signalHead(B,-.12,heightOf(it,3.4)-.75,0,phase+.66,{aspects:1});
     continue;
    }
    if(arm){
     const H=Math.max(6.4,heightOf(it,6.4)),f=F.f,u=eu(it.s,it.u),n=Math.max(1,Math.round(f.lanes));
     // The arm reaches from the pole over the approach lanes (for traffic
     // going `d`): one head over each lane centre, the first over the lane
     // nearest the pole. Lane k's centre is d*(div + 1.625 + 3.25k).
     const lane=k=>d*(f.div+1.625+3.25*k);
     // "a three-aspect head on the arm", "one head": a single head over the
     // lane nearest the pole; a second head "on the pole" is the repeater.
     const one=/\b(?:a|one|single)\s+(?:three-aspect\s+)?head\b|\bone head\b|with one head/i.test(it.detail);
     const heads=one?1:Math.min(n,3,countOf(it.detail,'heads?|signals?|lanterns?',n));
     // Nearest lanes first from a kerbside pole, from the median outwards.
     const order=Array.from({length:n},(_,k)=>k).sort((a,b)=>Math.abs(lane(a)-u)-Math.abs(lane(b)-u));
     const zs=order.slice(0,heads).map(k=>(lane(k)-u)*d);
     const far=zs.reduce((a,z)=>Math.abs(z)>Math.abs(a)?z:a,0),sg=Math.sign(far)||-side;
     // "arm ~5 m", "arm about 5 m", "short mast arm (~3 m)".
     const said=num(it.detail,/arm[^.,;]{0,12}?(?:\(|about\s*|~\s*)\s*~?(\d+(?:\.\d+)?)\s*m\b/i,0)||num(it.detail,/(\d+(?:\.\d+)?)\s*m\s+(?:long\s+)?(?:mast\s+)?arm/i,0);
     const reach=Math.max(2.5,said?Math.max(said,Math.abs(far)+.3):Math.abs(far)+.6);
     const curved=!/straight|horizontal/i.test(it.detail),bend=curved?1.12:.17;
     const zinc=/rust/i.test(it.detail)?lin(0x955d40):C.pole;
     post(B,H-.25-bend,.108,zinc);
     let p=[0,H-.25-bend,0];
     for(let i=1;i<=5;i++){
      const a=i*Math.PI/10,q=[0,0,0];
      q[1]=H-.25-bend*(1-Math.sin(a));q[2]=sg*bend*(1-Math.cos(a));
      const seam=p.map((v,k)=>(q[k]-v)*.11);
      B.cyl(p.map((v,k)=>v-seam[k]),q.map((v,k)=>v+seam[k]),.11-.008*(i-1),.11-.008*i,8,zinc,{cap:false,glow:ZINC});p=q;
     }
     B.cyl(p,[0,H-.25,sg*reach],.07,.05,8,zinc,{glow:ZINC});
     for(const z of zs){
      // Hanger from the arm to the head's top.
      B.cbox(0,H-.36,z,.16,.34,.075,C.dark,{glow:ZINC});
      signalHead(B,-.05,H-.9,z,phase,{size:1.1});
     }
     // Repeater head low on the pole, facing the same way.
     signalHead(B,-.235,3.0,0,phase,{size:.85});
    }else{
     const H=heightOf(it,it.side==='median'?3.2:3.6);
     post(B,H+.15);
     // Island footprints include every vertex of a signal on the median.
     signalHead(B,-.2,H-.5,0,phase,{visorSteps:it.side==='median'?8:6});
    }
    if(/priority diamond/i.test(it.detail)){
     B.cyl([0,3,0],[0,4.24,0],.042,.042,6,C.pole);
     for(const [x,r,col] of [[-.052,.425,C.black],[-.055,.4,C.white],[-.058,.305,C.black],[-.061,.28,C.yellow]])
      B.plate(ngon(4,r,0,0,4.1),x,col,{glow:RETRO,back:x===-.052?C.grey:null});
    }
    if(/crossing sign|square pedestrian/i.test(it.detail)){
     const r=regionOf('crossing',.6,.6,ART.square('#164a9f',(ctx,w,h)=>{
      ctx.fillStyle='#fff';ctx.beginPath();ctx.moveTo(w*.5,h*.1);ctx.lineTo(w*.89,h*.84);ctx.lineTo(w*.11,h*.84);ctx.fill();
      PICT.walker(ctx,w*.5,h*.57,w*.23);
      for(let i=0;i<5;i++)ctx.fillRect(w*(.23+i*.12),h*.77,w*.068,h*.05);
     }));
     signPlate(B,[[-.3,-.3],[.3,-.3],[.3,.3],[-.3,.3]],arm?4.1:2.05,r,{x:-.14});
    }
    if(/no[- ]u[- ]turn/i.test(it.detail))banPlate(B,'U-turn',1.8);
    if(/warning triangle|signals.*triangle/i.test(it.detail))warningPlate(B,{name:'signals'},1.83,.78,true);
    if(/angled across|second head faces/i.test(it.detail)){
     B.set(acrossFrame(F,-1));signalHead(B,-.26,3.1,0,phase,{size:.84,board:false});B.set(F);
    }
    if(has(it,/pedestrian (?:signal )?head|walk head/i)){
     // Pedestrian head faces across the road (towards the far kerb).
     B.set(acrossFrame(frame(it.s,it.u,1),Math.sign(it.u)||1));
     signalHead(B,-.18,2.35,0,phase,{walk:true,aspects:2,size:.85,board:false});
    }
    if(has(it,/push|button/i)){B.set(frame(it.s,it.u,d));pushButton(B,1.1);}
   }
  },
  pedestrian_light(it,b){
   const B=b.solid,phase=phaseOf(it),across=Math.sign(it.u)||1;
   const F=frame(it.s,it.u,1);
   B.set(F);post(B,heightOf(it,2.9));
   B.set(acrossFrame(F,across));
   signalHead(B,-.18,2.35,0,phase,{walk:true,aspects:2,size:.85,board:false});
   if(!has(it,/no (?:push|button)/i))pushButton(B,1.1,0,-.08);
  },
  crossing(it,b){
   const P=b.paint,f=frameAt(frames,it.s),wide=widthOf(it,4);
   if((it.side==='left'||it.side==='right')&&Math.abs(it.u)>f.w+2){
    // Across a side road at its mouth: the side road runs away from the
    // kerb, so the bars run across it (along the main road) on an asphalt
    // pad from the kerb out past the zebra.
    const side=Math.sign(it.u),road=widthOf(it,0)||8,u0=side*(f.w+.5),u1=it.u+side*2.5;
    const lo=Math.min(u0,u1),hi=Math.max(u0,u1);
    for(let t=-road/2;t<road/2;t+=2)paintStrip(P,it.s+t,it.s+Math.min(road/2,t+2),lo,hi,C.asphalt,.03);
    for(let t=-road/2+.25;t+.5<=road/2;t+=1)paintStrip(P,it.s+t,it.s+t+.5,it.u-side*1.8,it.u+side*1.8,C.paint,.042);
    return;
   }
   const s0=it.s-wide/2,s1=it.s+wide/2;
   const span=it.side==='right'?[f.div,f.w]:it.side==='left'?[-f.w,-f.div]:[-f.w,f.w];
   // Zebra bars along the road, 0.5 m wide with 0.5 m gaps.
   for(let u=span[0]+.25;u+.5<=span[1]-.1;u+=1)paintStrip(P,s0,s1,u,u+.5,C.paint);
   if(!has(it,/no stop line/i)){
    // Stop lines 2 m before the crossing on each approach, unless the
    // audit records its own within 12 m.
    const own=side=>stopLines.some(l=>Math.abs(l.s-it.s)<12&&(l.side==='both'||Math.sign(l.u||1)===side));
    if(span[1]>0&&!own(1))paintStrip(P,s0-2.5,s0-2,Math.max(span[0],f.div),f.w,C.paint);
    if(span[0]<0&&!own(-1))paintStrip(P,s1+2,s1+2.5,-f.w,Math.min(span[1],-f.div),C.paint);
   }
   if(!has(it,/no tactile/i)){
    const r=atlas.region('tactile',128,96,ART.tactile());
    for(const side of [-1,1]){
     if(side>0&&span[1]<f.w-.1||side<0&&span[0]>-f.w+.1)continue;
     const u0=side*(f.w+.55),u1=side*(f.w+1.75);
     const uv=[Atlas.uv(r,0,0),Atlas.uv(r,1,0),Atlas.uv(r,1,1),Atlas.uv(r,0,1)];
     paintStrip(P,s0,s1,u0,u1,[1,1,1],.03,uv);
    }
   }
  },
  stop_line(it,b){
   const f=frameAt(frames,it.s),both=it.side==='both';
   const sides=both?[1,-1]:[it.u<0?-1:1];
   for(const side of sides){
    const span=side>0?[f.div,f.w]:[-f.w,-f.div];
    paintStrip(b.paint,it.s-.25,it.s+.25,span[0],span[1],C.paint);
   }
  },
  lane_arrow(it,b){
   const side=it.u<0?-1:1,every=has(it,/each|every|both|all/i);
   const list=every?lanes(it.s,side):[{c:it.u}];
   for(const l of list)laneArrow(b.paint,it.s,l.c,side,arrowKinds(it));
  },
  turn_lane(it,b){
   const P=b.paint,side=it.u<0?-1:1,len=it.length||30,w=3.0;
   const u0=it.u-w/2,u1=it.u+w/2;
   // Solid line on the through-lane side, dashed for the first third.
   // The through lanes lie towards the centre for a right turn (southbound).
   const right=!/\bleft\b/i.test(it.detail);
   const inner=(side>0)===right?u0:u1;
   for(let t=0;t<len;t+=1){
    const dashed=t<len/3;
    if(dashed&&Math.floor(t/1.5)%2)continue;
    paintStrip(P,it.s+t,it.s+Math.min(len,t+1),inner-.07,inner+.07,C.paint);
   }
   const kinds=/\bleft\b/i.test(it.detail)?['left']:/\bright\b/i.test(it.detail)?['right']:arrowKinds(it);
   for(const t of [len*.45,len*.85])laneArrow(P,it.s+t,it.u,side,kinds);
  },
  hatching(it,b){
   // "on the left of our lanes", "between double centre lines": the centre.
   const mid=/left of (?:our|the southbound) lanes|between (?:the )?double|central island|on the centre line/i.test(it.detail);
   const P=b.paint,w=widthOf(it,mid?Math.min(2,widthOf(it,2)):2),len=it.length||20,uc=mid?0:it.u,u0=uc-w/2,u1=uc+w/2;
   paintStrip(P,it.s,it.s+len,u0,u0+.12,C.paint);paintStrip(P,it.s,it.s+len,u1-.12,u1,C.paint);
   for(let t=1;t+w<len;t+=3){
    const a=onRoadAt(it.s+t,u0+.12),c=onRoadAt(it.s+t+w*.9,u1-.12),bb=onRoadAt(it.s+t+.45,u0+.12),d=onRoadAt(it.s+t+w*.9+.45,u1-.12);
    const up=p=>[p[0],p[1]+.012,p[2]];
    P.poly([up(a),up(bb),up(d),up(c)],C.paint,{world:true,out:[0,1,0]});
   }
  },
  speed_bump(it,b){
   const f=frameAt(frames,it.s),len=Math.max(widthOf(it,has(it,/table|platform/i)?6:3.6),1),h=has(it,/table|platform/i)?.08:.07;
   const span=it.side==='right'?[f.div,f.w]:it.side==='left'?[-f.w,-f.div]:[-f.w,f.w];
   const B=b.solid,n=8,yellow=has(it,/yellow/i);
   const prof=t=>{const x=t/len;return has(it,/table|platform/i)?h*Math.min(1,Math.min(x,1-x)/.25):h*Math.sin(Math.PI*x);};
   for(let k=0;k<n;k++){
    const ta=len*k/n,tb=len*(k+1)/n,sa=it.s-len/2+ta,sb=it.s-len/2+tb;
    const strip=(u0,u1,col)=>{const A=onRoadAt(sa,u0),Bp=onRoadAt(sb,u0),Cp=onRoadAt(sb,u1),D=onRoadAt(sa,u1);
     B.poly([[A[0],A[1]+prof(ta),A[2]],[Bp[0],Bp[1]+prof(tb),Bp[2]],[Cp[0],Cp[1]+prof(tb),Cp[2]],[D[0],D[1]+prof(ta),D[2]]],col,{world:true,out:[0,1,0]});};
    // Alternating stripes across: yellow/black or white chevron blocks.
    const stripe=1.0;
    for(let u=span[0];u<span[1]-1e-3;u+=stripe){
     const odd=Math.round((u-span[0])/stripe)%2;
     strip(u,Math.min(span[1],u+stripe),yellow?(odd?C.black:C.yellow):(odd?C.asphalt:C.paint));
    }
    // Close the ends at the kerbs.
    for(const [u,sg] of [[span[0],-1],[span[1],1]]){
     const A=onRoadAt(sa,u),Bp=onRoadAt(sb,u),fr=frameAt(frames,sa);
     B.poly([A,Bp,[Bp[0],Bp[1]+prof(tb),Bp[2]],[A[0],A[1]+prof(ta),A[2]]],C.asphalt,{world:true,out:[fr.rx*sg,0,fr.ry*sg]});
    }
   }
  },
  median_island(it,b){
   const f=frameAt(frames,it.s);
   island(b.solid,b.paint,it,{w:medianWidth(it,Math.max(1.2,2*f.div)),h:.16,...medianStyle(it)});
   if(it.side==='median')claim(it.s,it.u,1);
  },
  median_kerb(it,b){
   const f=frameAt(frames,it.s);
   island(b.solid,b.paint,it,{w:medianWidth(it,Math.max(1,2*f.div)),h:.15,...medianStyle(it)});
   // "carrying a signal pole (heads facing northbound)": one at its nose.
   if(/signal pole/i.test(it.detail)&&/north/i.test(it.detail))
    TYPES.traffic_light({...it,type:'traffic_light',s:it.s+1.5,u:0,length:0,detail:'3.2 m grey pole facing northbound'},b);
  },
  median_barrier(it,b){
   const B=b.solid;
   if(has(it,/steel|w-?beam|rail|metal/i)){
    // Rails on both edges of a separation strip, or one double-faced rail.
    if(/both edges|two rails|each edge/i.test(it.detail)){
     const f=frameAt(frames,clampS(it.s)),half=Math.max(.3,Math.min(.8,f.div-.25));
     for(const sg of [-1,1])railRun(B,{...it,u:it.u+sg*half},it.u+sg*half,0,false,-sg);
    }else railRun(B,it,it.u,0,true);
    return;
   }
   njRun(B,it,it.u,true);
  },
  median_planting(it,b){
   const f=frameAt(frames,it.s),w=medianWidth(it,Math.max(1.2,2*f.div)),h=heightOf(it,1.1);
   island(b.solid,b.paint,it,{w,...medianStyle(it),fill:/grass|lawn|weeds/i.test(it.detail)?C.grass:C.soil});
   const kind=speciesOf(it.detail,'oleander'),tree=['date','fan','pine','olive','cypress','eucalyptus','tamarisk'].includes(kind);
   const step=it.spacing??num(it.detail,/every\s*(\d+(?:\.\d+)?)\s*m/i,tree?8:1.6),rnd=mulberry(Math.round(it.s*7));
   for(let t=step/2;t<(it.length||12)-step/3;t+=step){
    const s=it.s+t;
    plant(kind,s,it.u+(tree?0:(rnd()-.5)*w*.25),tree?heightOf(it,0)||0:h,Math.round(s*13),{y:frameAt(frames,s).z+.15});
   }
  },
  median_fence(it,b){
   const B=b.solid,h=heightOf(it,1),col=colourOf(it,0x6f7a72);
   if(has(it,/kerb/i))island(B,b.paint,it,{w:.4,h:.15,fill:C.kerb});
   const y0=has(it,/kerb/i)?.15:0;
   along(it,2.5,(s0,s1)=>{
    const a=onRoadAt(s0,it.u),c=onRoadAt(s1,it.u);
    B.cyl([a[0],a[1]-.1,a[2]],[a[0],a[1]+y0+h,a[2]],.03,.03,4,col,{world:true});
    for(const y of [y0+.12,y0+h-.04])B.cyl([a[0],a[1]+y,a[2]],[c[0],c[1]+y,c[2]],.02,.02,4,col,{world:true,cap:false});
    const d=[c[0]-a[0],c[2]-a[2]],L=Math.hypot(...d)||1,ex=d[0]/L*.012,ez=d[1]/L*.012;
    for(let k=1;k<10;k++){const t=k/10,p=[a[0]+(c[0]-a[0])*t,a[1]+(c[1]-a[1])*t,a[2]+(c[2]-a[2])*t];
     B.poly([[p[0]-ex,p[1]+y0+.12,p[2]-ez],[p[0]+ex,p[1]+y0+.12,p[2]+ez],[p[0]+ex,p[1]+y0+h-.04,p[2]+ez],[p[0]-ex,p[1]+y0+h-.04,p[2]-ez]],col,{world:true,out:[-ez,0,ex],both:true});}
   });
  },
  bollards(it,b){
   const every=spacingOf(it,0);
   const B=b.solid,n=it.count??countOf(it.detail,'bollards?|posts?',it.length?Math.max(2,Math.round(it.length/(every||1.6))+1):3);
   const flex=/flexible|delineator/i.test(it.detail);
   const col=flex?lin(0xe0521c):colourOf(it,0x2a2c2e),h=heightOf(it,flex?.75:.9);
   const band=/yellow band/i.test(it.detail)?C.yellow:C.white;
   if(flex){
    // Flexible delineator posts: slim orange tube, two white bands, a
    // small base (on the centre line or along a hatched strip).
    const spacing=it.length?it.length/Math.max(1,n-1):1.5;
    for(let k=0;k<n;k++){
     const s=it.length?it.s+k*spacing:it.s+(k-(n-1)/2)*spacing;
     if(inSlice(s))continue;
     B.set(frame(s,it.u,1,it.side==='median'||it.side==='road'?onRoadAt(s,it.u)[1]:undefined));
     B.cyl([0,-.012,0],[0,.044,0],.112,.055,8,col);
     B.cyl([0,.04,0],[0,h,0],.044,.039,6,col);
     for(const y of /two white/i.test(it.detail)?[h-.25,h-.11]:[h-.39,h-.25,h-.11])B.cyl([0,y,0],[0,y+.067,0],.045,.045,6,C.white,{cap:false,glow:RETRO});
     B.detail(()=>{
      B.cyl([0,.042,0],[0,.101,0],.055,.046,6,lin(0xcf491c),{cap:false});
      for(const [x,z] of ngon(3,.077))B.cbox(x,.027,z,.019,.012,.019,C.grey);
     });
    }
    return;
   }
   const spacing=it.length?it.length/Math.max(1,n-1):1.5;
   const across=!it.length&&has(it,/\bacross\b/i);
   for(let k=0;k<n;k++){
    const s=it.length?it.s+k*spacing:it.s+(across?0:(k-(n-1)/2)*spacing);
    const u=across?it.u+(k-(n-1)/2)*.8:it.u;
    B.set(frame(s,u,1));
    B.cyl([0,-.3,0],[0,h,0],.07,.065,8,col);
    B.cyl([0,h-.22,0],[0,h-.12,0],.072,.072,8,band,{cap:false,glow:RETRO});
    B.detail(()=>{
     B.cyl([0,0,0],[0,.066,0],.102,.085,6,C.dark,{glow:ZINC});
     B.cyl([0,h,0],[0,h+.025,0],.066,.046,6,col,{glow:ZINC});
    });
   }
  },
  sign_speed(it,b){
   const v=it.value??num(it.detail,/\b(\d{2,3})\b/,50);
   claim(it.s,it.u,.4);
   // A roundel the audit could not read stays a plain red ring.
   if(it.value==null&&/not readable|legend not|illegible/i.test(it.detail)&&!/\b\d{2,3}\b/.test(it.detail.replace(/\d+(?:\.\d+)?\s*m\b/g,''))){
    for(const d of facingDirs(it)){const B=b.solid;B.set(frame(it.s,it.u,d));post(B,2.6,.035);
     signPlate(B,ngon(20,.3),2.3,regionOf('ring',.6,.6,ART.roundel('#b3261e','#f4f2ea',()=>{})));}
    return;
   }
   for(const d of facingDirs(it)){
    const B=b.solid;B.set(frame(it.s,it.u,d));
    const size=/dual|large|big/i.test(it.detail)?.9:.6,h=heightOf(it,2.3);
    post(B,h+size*.33,.035);
    speedPlate(B,v,h,size,/yellow/i.test(it.detail));
   }
  },
  sign_warning(it,b){
   const dt=it.detail;
   claim(it.s,it.u,.4);
   // Survey entry at 240 m describes a priority diamond. "Past the
   // crossing" is a location, not a pedestrian warning on the signal.
   if(/priority[- ]road diamond/i.test(dt)){
    const B=b.solid;
    B.set(frame(it.s,it.u,1));post(B,2.5,.035);
    for(const [x,r,col] of [[-.052,.43,C.black],[-.055,.412,C.white],[-.058,.31,C.black],[-.061,.29,C.yellow]])
     B.plate(ngon(4,r,0,0,2.42),x,col,{glow:RETRO,back:x===-.052?C.grey:null});
    return;
   }
   if(/chevron/i.test(dt)){
    // Black board, white chevron (every chevron the audits saw), facing
    // the traffic that takes the bend unless the audit says otherwise.
    const d=/north ?bound|opposite direction|other direction|oncoming/i.test(dt)?-1:1;
    const dir=/right[- ]pointing|pointing right/i.test(dt)?1:/left[- ]pointing|pointing left/i.test(dt)?-1:
     /\bright\b/i.test(dt)&&!/\bleft\b/i.test(dt)?1:/\bleft\b/i.test(dt)?-1:(eu(it.s,it.u)<0?1:-1);
    const B=b.solid;B.set(frame(it.s,it.u,d));
    const w=.6,h=.8,y=1.05;
    post(B,y+h-.05,.035);
    signPlate(B,[[-w/2,0],[w/2,0],[w/2,h],[-w/2,h]],y,regionOf('chev'+dir,w,h,ART.chevron(dir)));
    return;
   }
   // Greek danger signs (K series of the road code) have a yellow field; some
   // on this road are plain white, and the audit says so.
   const yellow=!/white field|\(white,/i.test(dt);
   const v=num(dt,/\b(\d{2,3})\s*(?:km\/?h|speed|roundel|limit)/i,0);
   const ownSpeed=v&&items.some(o=>o.type==='sign_speed'&&Math.abs(o.s-it.s)<4&&Math.sign(o.u)===Math.sign(it.u));
   const second=/second triangle|two (?:red-bordered )?(?:warning )?triangles|stacked|warning pair|above a yellow triangle/i.test(dt);
   const disc=/no[- ]stopping|no[- ]parking/i.test(dt);
   for(const d of facingDirs(it)){
    const B=b.solid;B.set(frame(it.s,it.u,d));
    const h=heightOf(it,2.2),size=.9;
    post(B,h+.55,.035);
    warningPlate(B,warningSymbol(it),h+.25,size,yellow);
    if(v&&!ownSpeed)speedPlate(B,v,h-.42,.6,yellow);
    else if(second)warningPlate(B,{name:'bang'},h-.62,size,/yellow/i.test(dt));
    else if(disc){const r=regionOf('nopark'+/stopping/i.test(dt),.6,.6,ART.roundel('#b3261e','#1f4f9a',(ctx,x,y,rr)=>{ctx.strokeStyle='#b3261e';ctx.lineWidth=rr*.22;ctx.beginPath();
     ctx.moveTo(x-rr*.7,y-rr*.7);ctx.lineTo(x+rr*.7,y+rr*.7);if(/stopping/i.test(dt)){ctx.moveTo(x+rr*.7,y-rr*.7);ctx.lineTo(x-rr*.7,y+rr*.7);}ctx.stroke();}));
     signPlate(B,ngon(20,.3),h-.42,r);}
   }
  },
  sign_direction(it,b){
   const lines=legendOf(it);
   // Illustrative bilingual legends for unreadable boards. Keep rear views blank.
   if(!lines.length&&!/behind|back/i.test(it.detail)){
    lines.push('Σούνιο','Sounio ↑');
    if(/boards|large/i.test(it.detail))lines.push('Αθήνα','Athina ←');
   }
   for(const d of facingDirs(it)){
    const B=b.solid;B.set(frame(it.s,it.u,d));
    const y0=heightOf(it,2.1);
    const brown=has(it,/brown|tourist/i);
    const white=/white direction/i.test(it.detail);
    const {w,h}=directionBoard(B,lines,y0,white?{bg:'#f4f2ea',fg:'#151515',lineH:.21}:{bg:brown?'#6b3b20':'#1f4f9a',min:/large/i.test(it.detail)?2:.95});
    if(white&&/pointing left/i.test(it.detail)){
     const tip=[[-w/2+.03,y0],[-w/2+.03,y0+h],[-w/2-h*.39,y0+h/2]];
     B.plate(tip,-.072,C.black,{back:C.grey});
     B.plate(tip.map(([z,y])=>[z+.053,y0+h*.5+(y-y0-h*.5)*.91]),-.075,C.white,{glow:RETRO});
    }
    // Keep paired supports inside the breakable sign footprint. The
    // wide local fingerpost already has widely separated fixed legs.
    const spacing=white?w/2-.25:.365;
    const legs=w>1.6?[-spacing,spacing]:[0];
    for(const z of legs)post(B,y0+h-.05,.045,C.pole,.02,z);
   }
  },
  sign_stop(it,b){
   for(const d of facingDirs(it)){
    const B=b.solid;B.set(frame(it.s,it.u,d));
    const h=heightOf(it,2.1),size=.75;
    post(B,h+.35,.035);
    const r=regionOf('stop',size,size,ART.octagon());
    signPlate(B,ngon(8,size/2/Math.cos(Math.PI/8),Math.PI/8),h,r);
   }
  },
  sign_other(it,b){
   for(const d of facingDirs(it)){
    const B=b.solid;B.set(frame(it.s,it.u,d));
    const dt=it.detail.replace(/(no|keep)-/gi,'$1 '),striped=/striped|keep right/i.test(dt);
    const h=heightOf(it,striped?1.38:2.2);
    let made=true;
    const disc=(key,art,size=.6)=>{post(B,h+size/2,.035);signPlate(B,ngon(20,size/2),h,regionOf(key,size,size,art));};
    const square=(key,art,size=.6)=>{post(B,h+size/2,.035);signPlate(B,[[-size/2,-size/2],[size/2,-size/2],[size/2,size/2],[-size/2,size/2]],h,regionOf(key,size,size,art));};
    if(striped){
     const r=regionOf('hazard',.22,.96,(ctx,w,h)=>{
      ctx.fillStyle='#f3efdf';ctx.fillRect(0,0,w,h);ctx.fillStyle='#c33625';
      for(let j=-1;j<5;j++){
       ctx.beginPath();ctx.moveTo(0,h*j/4);ctx.lineTo(w,h*j/4+w*.6);
       ctx.lineTo(w,h*j/4+w*.6+h/8);ctx.lineTo(0,h*j/4+h/8);ctx.fill();
      }
     });
     signPlate(B,[[-.11,0],[.11,0],[.11,.92],[-.11,.92]],.16,r);
     if(/hazard marker|striped bollard/i.test(dt)){post(B,1.05,.035);continue;}
    }
    if(/no (?:u[- ]?turn|left turn|right turn)/i.test(dt)){
     const bans=dt.match(/no (?:u[- ]?turn|left turn|right turn)/gi);
     post(B,h+.25,.035);
     bans.forEach((ban,j)=>banPlate(B,ban,h-.64*j));
    }else if(/no overtaking/i.test(dt))disc('noovertake',ART.roundel('#c0221b','#faf8ed',(ctx,x,y,r)=>{
     for(const sg of [-1,1]){
      const a=x+sg*r*.41;
      ctx.fillStyle=sg<0?'#bc1e19':'#17181a';
      roundRect(ctx,a-r*.34,y-r*.09,r*.68,r*.34,r*.06);ctx.fill();
      for(const d of [-1,1])ctx.fillRect(a+d*r*.23-r*.065,y+r*.24,r*.13,r*.12);
      ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=r*.067;ctx.beginPath();ctx.moveTo(a-r*.3,y);
      ctx.lineTo(a-r*.2,y-r*.29);ctx.lineTo(a+r*.2,y-r*.29);ctx.lineTo(a+r*.3,y);ctx.stroke();
     }
    }));
    else if(/headroom/i.test(dt))disc('height44',ART.roundel('#bd261f','#faf8ed',(ctx,x,y,r)=>{
     ctx.fillStyle='#111';ctx.font='bold '+r*.76+'px sans-serif';ctx.textAlign='center';ctx.fillText('4.4',x,y+r*.26);
     for(const sg of [-1,1]){ctx.beginPath();ctx.moveTo(x,y+sg*r*.44);ctx.lineTo(x-r*.25,y+sg*r*.78);ctx.lineTo(x+r*.25,y+sg*r*.78);ctx.fill();}
    }));
    else if(/round red-ring|round prohibition|roundel.*not readable/i.test(dt))disc('ring',ART.roundel('#b3261e','#f4f2ea'));
    else if(/brown|tourist|museum|archae|beach|marina|hotel/i.test(dt)&&legendOf(it).length){
     const {w,h:bh}=directionBoard(B,legendOf(it),h,{bg:'#6b3b20'});
     for(const z of w>1.6?[-w/2+.25,w/2-.25]:[0])post(B,h+bh-.05,.045,C.pole,.02,z);
    }else if(/no entry/i.test(dt))disc('noentry',ART.roundel('#b3261e','#b3261e',(ctx,x,y,r)=>{ctx.fillStyle='#f4f2ea';ctx.fillRect(x-r*.75,y-r*.18,r*1.5,r*.36);}));
    else if(/no (?:parking|stopping|waiting)/i.test(dt)){const stop=/stopping|waiting/i.test(dt);
     disc('nopark'+stop,ART.roundel('#b3261e','#1f4f9a',(ctx,x,y,r)=>{ctx.strokeStyle='#b3261e';ctx.lineWidth=r*.22;ctx.beginPath();
      ctx.moveTo(x-r*.7,y-r*.7);ctx.lineTo(x+r*.7,y+r*.7);if(stop){ctx.moveTo(x+r*.7,y-r*.7);ctx.lineTo(x-r*.7,y+r*.7);}ctx.stroke();}));}
    else if(/give way|yield/i.test(dt)){post(B,h+.35,.035);signPlate(B,[[-.45,.39],[.45,.39],[0,-.39]],h,regionOf('giveway',.9,.78,ART.triangle(null,true)));}
    else if(/keep (?:right|left)|mandatory|blue arrow|ahead only|turn (?:right|left)/i.test(dt)){
     const a=/keep right/i.test(dt)?2.36:/keep left/i.test(dt)?-2.36:/turn right/i.test(dt)?1.57:/turn left/i.test(dt)?-1.57:0;
     disc('mand'+a,ART.roundel('#f4f2ea','#1f4f9a',(ctx,x,y,r)=>PICT.arrow(ctx,x,y,r,a)));}
    else if(/pedestrian crossing|crossing sign|zebra/i.test(dt))square('pedx',ART.square('#1f4f9a',(ctx,w,hh)=>{ctx.fillStyle='#f4f2ea';ctx.beginPath();ctx.moveTo(w*.5,hh*.12);ctx.lineTo(w*.88,hh*.85);ctx.lineTo(w*.12,hh*.85);ctx.fill();PICT.walker(ctx,w*.5,hh*.6,w*.2);}));
    else if(/parking|\bP\b/.test(dt))square('park',ART.square('#1f4f9a',(ctx,w,hh)=>{ctx.fillStyle='#f4f2ea';ctx.font=`700 ${Math.round(hh*.7)}px Inter, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('P',w/2,hh*.54);}));
    else if(/one[- ]way/i.test(dt))square('oneway',ART.square('#1f4f9a',(ctx,w,hh)=>PICT.arrow(ctx,w/2,hh/2,w*.4,0)));
    else if(/kilomet|km post/i.test(dt)){B.cbox(0,.5,0,.14,1.1,.2,C.white);B.cbox(0,1.1,0,.16,.36,.22,C.yellow);}
    else made=false;
    if(!made){
     const lines=legendOf(it);
     if(lines.length){const {w,h:bh}=directionBoard(B,lines,h,{bg:'#f4f2ea',fg:'#151515'});for(const z of w>1.6?[-w/2+.25,w/2-.25]:[0])post(B,h+bh-.05,.045,C.pole,.02,z);}
     else square('info',ART.square('#1f4f9a',(ctx,w,hh)=>{ctx.fillStyle='#f4f2ea';ctx.font=`700 ${Math.round(hh*.6)}px Inter, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('i',w/2,hh*.54);}));
    }
   }
  },
  gantry(it,b){
   const B=b.solid,f=frameAt(frames,it.s);
   const span=it.side==='right'||has(it,/southbound only|over the southbound/i)?[-f.div-.5,f.w+1.6]:[-f.w-1.6,f.w+1.6];
   const H=heightOf(it,5.6)+.0,F=frame(it.s,0,1,f.z);B.set(F);
   // Two lattice legs, a box truss of two chords front and back.
   for(const z of span){
    const g=base(it.s,z).y-f.z;
    for(const dx of [-.35,.35])B.cyl([dx,g-.5,z],[dx,H+.9,z],.09,.09,6,C.grey);
    for(let y=g+.4;y<H;y+=1.1)B.cyl([-.35,y,z],[.35,y+.9,z],.03,.03,4,C.grey,{cap:false});
    B.cbox(0,g+.1,z,1.1,.3,.7,C.concrete);
   }
   for(const dx of [-.35,.35])for(const y of [H,H+.8])B.cyl([dx,y,span[0]],[dx,y,span[1]],.06,.06,6,C.grey,{cap:false});
   for(let z=span[0];z<span[1]-.8;z+=1.6){
    B.cyl([-.35,H,z],[-.35,H+.8,z+.8],.025,.025,4,C.grey,{cap:false});
    B.cyl([.35,H,z],[.35,H+.8,z+.8],.025,.025,4,C.grey,{cap:false});
   }
   // Boards: one per quoted legend pair over the southbound lanes, then north.
   const lines=legendOf(it);
   const boards=[];for(let k=0;k<lines.length;k+=2)boards.push(lines.slice(k,k+2));
   if(!boards.length)boards.push([' ']);
   // The first pair hangs over the southbound lanes facing south, the
   // second over the northbound lanes facing north when the gantry spans
   // both carriageways, any further pairs beside the first.
   const both=span[0]<-f.div-1;
   const centre=f.div+Math.max(1,f.lanes)*3.25/2;
   let extra=0;
   boards.forEach((lg,k)=>{
    const north=k===1&&both;
    const u=north?-centre:centre+(k>0?(extra+=3.4)*(k%2?1:-1):0);
    B.set(frame(it.s,u,north?-1:1,f.z));
    directionBoard(B,lg,H-.1,{bg:'#1f4f9a',lineH:.62,min:2.6});
   });
  },
  bus_stop(it,b){
   stopFlag(b.solid,it,frame(it.s,it.u,facingOf(it)||1));
  },
  bus_shelter(it,b){
   const B=b.solid,side=Math.sign(eu(it.s,it.u))||1;
   claim(it.s,it.u,2.6);
   // Shelter's open side is its -z: turn it to face the road.
   const F=footFrame(it.s,it.u,side,2.2,1.1);B.set(F);
   if(/steel|glass|metal|translucent/i.test(it.detail)&&!/timber|wood/i.test(it.detail)){
    metalShelter(B);
   }else woodShelter(B,it);
   // Blue stop flag on its own pole beside it, when the audit saw one.
   if(/sign|flag|pole/i.test(it.detail)){
    stopFlag(B,it,F,0,-2.7);
   }
  },
  kiosk(it,b){
   const B=b.solid,side=Math.sign(it.u)||1,cafe=/canteen/i.test(it.detail);
   B.set(footFrame(it.s,it.u,side,1.8,1.4));
   const red=lin(0xb7352b),cream=lin(0xf0e9d8);
   B.cbox(0,1.02,0,2.04,2.54,1.63,cafe?C.trunk:cream);
   B.cbox(0,1.51,-.82,1.58,1.12,.05,C.black);
   B.cbox(0,.97,-.94,1.74,.073,.38,C.pole,{glow:ZINC,bottom:true});
   B.cbox(0,2.27,0,3.3,.14,2.78,cafe?C.trunk:cream,{bottom:true});
   const edge=cafe?lin(0xb45533):C.white;
   for(const sg of [-1,1]){
    B.quad([-1.66,2.34,sg*1.39],[1.66,2.34,sg*1.39],[1.24,2.79,sg*.71],[-1.24,2.79,sg*.71],edge,{out:[0,1,sg]});
    B.quad([sg*1.66,2.34,-1.39],[sg*1.66,2.34,1.39],[sg*1.24,2.79,.71],[sg*1.24,2.79,-.71],edge,{out:[sg,1,0]});
   }
   B.cbox(0,2.8,0,2.5,.09,1.44,red);
   const news=atlas.region('news',128,128,(ctx,w,h)=>{
    const rand=mulberry(42);
    for(let i=0;i<4;i++)for(let j=0;j<4;j++){
     const x=32*i,y=32*j;
     ctx.fillStyle=['#a02124','#123c60','#cc8535','#f5eadd'][Math.floor(rand()*4)];
     ctx.fillRect(x,y,31,31);ctx.fillStyle='#fff';ctx.fillRect(x+2,y+2,26,4);ctx.fillRect(x+2,y+9,10,14);
     ctx.fillStyle='#29242a';ctx.fillRect(x+15,y+9,12,2);ctx.fillRect(x+15,y+14,12,2);
    }
   });
   for(const sg of [-1,1]){
    const x=sg*1.03;
    B.quad([x,.46,-.69],[x,.46,.69],[x,2.12,.69],[x,2.12,-.69],[1,1,1],{out:[sg,0,0],uv:[[0,0],[1,0],[1,1],[0,1]].map(p=>Atlas.uv(news,...p))});
   }
   const fascia=regionOf('periptero',1.8,.28,ART.board('#a33224','#f8f2e6',['ΠΕΡΙΠΤΕΡΟ']));
   const front=(z,x,y,w,h,r)=>B.quad([x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z],[1,1,1],{out:[0,0,-1],uv:[[0,0],[1,0],[1,1],[0,1]].map(p=>Atlas.uv(r,...p))});
   front(-.855,-.74,1.38,1.48,.65,news);
   front(-1.399,-1.55,2.185,3.1,.16,fascia);
   B.cbox(1.4,.91,-.3,.69,1.9,.71,cream);
   B.cbox(1.4,1.75,-.67,.67,.19,.04,red);
   B.cbox(1.4,.93,-.67,.61,1.4,.04,C.dark);
   B.detail(()=>{
    for(let i=0;i<5;i++){
     B.cbox(1.4,.23+i*.27,-.7,.62,.03,.04,C.grey);
     for(let j=0;j<5;j++)B.cbox(1.16+j*.12,.34+i*.27,-.7,.08,.19,.07,[red,C.blue,C.yellow][i%3]);
     B.cbox(0,1.12+i*.19,-.855,1.45,.028,.02,i%2?cream:C.trunk);
    }
    for(const sg of [-1,1])for(let i=0;i<4;i++)B.cbox(1.04*sg,.45+i*.41,0,.07,.04,1.51,C.pole);
   });
   B.cyl([-1.29,-.12,-.89],[-1.29,.74,-.89],.21,.244,10,red);
   B.cyl([-1.29,.74,-.89],[-1.29,.81,-.89],.258,.24,10,C.dark);
  },
  billboard(it,b){
   const dims=it.detail.match(/(\d+(?:\.\d+)?)\s*(?:x|×|by)\s*(\d+(?:\.\d+)?)\s*m/i);
   const w=dims?+dims[1]:4,h=dims?+dims[2]:3,y0=heightOf(it,2.2),dir=facingOf(it)||1;
   const B=b.solid,F=frame(it.s,it.u,dir);B.set(F);
   const legs=/two legs|pair|twin/i.test(it.detail)||w>3.5?[-w/3,w/3]:[0];
   for(const z of legs){
    const p=B.w([.15,0,z]),foot=worldGround(p[0],p[2],p[1],it.s)-p[1];
    B.cyl([.15,foot-.32,z],[.15,y0+h*.78,z],.115,.1,8,C.dark,{glow:ZINC});
    B.cbox(.15,foot-.05,z,.46,.32,.46,C.concrete);
    B.detail(()=>B.cyl([.15,y0-.85,z],[.22,y0+.26,z+Math.sign(z||1)*w*.15],.046,.046,5,C.grey,{glow:ZINC}));
   }
   for(const t of [.2,.7])B.cbox(.22,y0+h*t,0,.12,.1,w,C.pole,{glow:ZINC});
   B.box(.02,y0-.05,-w/2-.05,.14,y0+h+.05,w/2+.05,C.dark,{bottom:true});
   const r=regionOf('bill'+Math.round(it.s),w*.75,h*.75,ART.billboard(Math.round(it.s*31)));
   B.plate([[-w/2,y0],[w/2,y0],[w/2,y0+h],[-w/2,y0+h]],0,[1,1,1],{region:r});
   if(has(it,/double|two[- ]sided|both sides/i)){
    B.set({...F,x:F.x.map(v=>-v),z:F.z.map(v=>-v)});
    const r2=regionOf('bill2'+Math.round(it.s),w*.75,h*.75,ART.billboard(Math.round(it.s*57)));
    B.plate([[-w/2,y0],[w/2,y0],[w/2,y0+h],[-w/2,y0+h]],-.16,[1,1,1],{region:r2});
   }
  },
  lamp_post(it,b){
   // Tapered grey column, one or two arms reaching over the road, a flat
   // luminaire with a lens that lights at dusk.
   const B=b.solid,H=heightOf(it,it.side==='median'?10:8.5),side=Math.sign(eu(it.s,it.u))||1;
   // Not inside the cape's rock beside the arch (Tools/road-real.js).
   if(capeRockAt(it.s,eu(it.s,it.u)))return;
   const arms=/double|two arms|twin|both sides|one over each/i.test(it.detail)?[1,-1]:[1];
   claim(it.s,it.u,.5);
   if(/globe/i.test(it.detail)){
    // Park lamp: dark post, white globe (lit at dusk).
    B.set(frame(it.s,it.u,1));B.cyl([0,-.4,0],[0,H*.45,0],.07,.05,8,colourOf(it,0x2f4a3a));
    B.cyl([0,H*.45,0],[0,H*.45+.12,0],.09,.09,8,C.dark);
    for(let i=0;i<6;i++){
     const a=i*Math.PI/6,b=a+Math.PI/6;
     B.cyl([0,H*.45+.32-.22*Math.cos(a),0],[0,H*.45+.32-.22*Math.cos(b),0],.22*Math.sin(a),.22*Math.sin(b),10,C.lamp,{glow:[G.lamp,0],cap:false});
    }
    log.lamps.push(B.w([0,H*.45+.3,0]));
    return;
   }
   B.set(frame(it.s,it.u,1));
   B.cyl([0,-.5,0],[0,H-.52,0],.11,.056,7,colourOf(it,0x939b9c),{glow:ZINC});
   B.detail(()=>{
    B.cbox(0,.01,0,.32,.068,.32,C.dark,{glow:ZINC});
    B.cyl([0,.045,0],[0,.24,0],.139,.112,6,lin(0x806454),{cap:false});
    B.plate([[-.046,.44],[.046,.44],[.046,.86],[-.046,.86]],-.111,C.dark);
    B.plate([[-.039,.45],[.039,.45],[.039,.85],[-.039,.85]],-.114,C.grey);
   });
   for(const a of arms){
    const reach=-side*a*1.7;
    B.cyl([0,H-.58,0],[0,H-.26,reach*.18],.057,.045,4,C.pole,{cap:false,glow:ZINC});
    B.cyl([0,H-.26,reach*.18],[0,H+.03,reach*.95],.047,.031,5,C.pole,{cap:false,glow:ZINC});
    // Pressed aluminium shell tapers around the diffuser.
    // Save 16 vertices per arm above the contact band. Keep the footing
    // and the eight-vertex alignment used by colliders.js binned() intact.
    const rim=[[-.09,-.36],[.09,-.36],[.16,.06],[.085,.36],[-.085,.36],[-.16,.06]];
    const ring=(y,k)=>rim.map(([x,z])=>[x*k,H+y,reach+z*k]);
    const lo=ring(-.065,1),hi=ring(.067,.65);
    for(let j=0;j<rim.length;j++){
     const k=(j+1)%rim.length;
     B.quad(lo[j],lo[k],hi[k],hi[j],C.dark,{out:[rim[j][0],.1,rim[j][1]],glow:ZINC});
    }
    B.poly(hi,C.grey,{out:[0,1,0],glow:ZINC});
    B.poly(lo,C.lamp,{out:[0,-1,0],glow:[G.lamp,0]});
    log.lamps.push(B.w([0,H-.1,reach]));
   }
  },
  utility_pole(it,b){
   const B=b.solid,concrete=/concrete|lattice/i.test(it.detail);
   const col=concrete?lin(0x9a968c):lin(0x6e5a48);
   const paired=/double|pair|twin|two (?:tall )?(?:concrete )?poles/i.test(it.detail);
   const one=(s,u)=>{
    const pole=(station)=>{
     B.set(frame(station,u,1));
     B.cyl([0,-.4,0],[0,8.52,0],concrete?.19:.14,.1,8,col);
     B.cbox(0,8.03,0,.135,.13,2.13,C.dark,{bottom:true,glow:ZINC});
     for(const z of [-.9,0,.9]){
      const h=z?8.25:8.62;
      B.cyl([0,h-.17,z],[0,h,z],.05,.05,5,lin(0x345158));
      B.detail(()=>{
       B.cyl([0,h-.12,z],[0,h-.08,z],.084,.055,5,C.glass,{cap:false});
       if(z)B.cyl([0,7.53,0],[0,8,z*.74],.024,.024,4,C.pole,{cap:false,glow:ZINC});
      });
     }
     B.plate([[-.061,2.2],[.061,2.2],[.061,2.39],[-.061,2.39]],concrete?-.178:-.138,C.yellow);
    };
    if(paired)pole(s+1.6);
    pole(s);
    if(/transformer/i.test(it.detail)){
     const x=paired?.8:.66;
     for(const z of [-.31,.31]){
      B.cbox(x,5.25,z,1.92,.14,.12,C.dark,{bottom:true,glow:ZINC});
      B.cyl([0,4.52,0],[x,5.24,z],.045,.045,5,C.pole);
     }
     B.cbox(x,5.8,0,.98,.96,.78,C.grey,{bottom:true,glow:ZINC});
     B.cbox(x,6.32,0,1.08,.085,.89,C.pole,{glow:ZINC});
     B.detail(()=>{
      for(const sg of [-1,1])for(let j=-5;j<=5;j++)
       B.cbox(x+j*.084,5.8,.438*sg,.029,.76,.13,C.dark,{glow:ZINC});
      for(const z of [-.27,0,.27]){
       B.cyl([x,6.36,z],[x,6.67,z],.057,.043,6,C.plaster);
       const p=[x+.14,7.08,z*3];
       B.cyl([x,6.67,z],p,.014,.014,4,C.wire);
       B.cyl(p,[0,z?8.25:8.62,z*3.33],.014,.014,4,C.wire);
      }
     });
    }
    return {s,top:B.w([0,8.6,0]),att:[B.w([0,8.25,-.9]),B.w([0,8.62,0]),B.w([0,8.25,.9])]};
   };
   const p=one(it.s,it.u);
   claim(it.s,it.u,.6);
   // Lines that cross the road: a pole on the far side and the span.
   if(/cross(?:es|ing)? (?:the )?road|across the road|wires? (?:span|cross)|crosses the road/i.test(it.detail)){
    const f=frameAt(frames,clampS(it.s)),u2=-Math.sign(eu(it.s,it.u)||1)*(f.w+2.5);
    const sv=shift;shift=null;const q=one(it.s+6,u2);shift=sv;
    for(let j=0;j<3;j++)wire(B,p.att[j],q.att[2-j],.6);
   }
   return {pole:p};
  },
  guard_rail(it,b){
   if(/new jersey|concrete barrier|concrete parapet/i.test(it.detail)){njRun(b.solid,it,it.u,false);return;}
   // The audited stretch starts at the nominal join. The modelled
   // W-beam actually continues through the first 11.7 m of that run.
   if(slice&&it.s===slice[1]&&it.side==='right'&&it.length>20){
    const s=SLICE_RAIL.to-1.7;
    it={...it,s,length:it.s+it.length-s};
   }
   railRun(b.solid,it,it.u,0,false);
  },
  wall(it,b){
   // "low" with no figure is a garden or pavement wall, not 1.2 m.
   const h=heightOf(it,rangeOf(it.detail,has(it,/\blow\b/i)?.7:1.2)),col=colourOf(it,has(it,/render|plaster/i)?0xeeeae0:0xb8aa90);
   if(has(it,/gabion/i)){gabionWall(b.solid,it,h);return;}
   // Real masonry: rubble stone in courses, or rendered and whitewashed,
   // each with a coping and its shadow line; a wall at the back of a
   // pavement stands on the pavement, not down the bank behind it.
   const f=frameAt(frames,clampS(it.s)),kerbLevel=Math.abs(it.u)-f.w<4.5;
   const masonry=it.detail.replace(/concrete (?:coping|cap)\w*/gi,''),stone=/rubble|stone|masonry|limestone/i.test(masonry)&&!/concrete/i.test(masonry),white=has(it,/white|render|plaster|whitewash/i);
   const art=stone?regionOf('wall-rubble',2,1,ART.rubble()):white?regionOf('wall-render',2,1,ART.render()):null;
   const face=art?[1,1,1].map((v,k)=>stone?[.98,.96,.93][k]:[1,1,1][k]):col;
   runWall(b.solid,it,{h,t:widthOf(it,stone?.4:.25),col:face,art,kerbLevel,top:face.map(v=>v*.92),
    coping:stone?lin(has(it,/concrete (?:coping|cap)/i)?0xc4bdae:0xb7ad9c):white||has(it,/coping|cap/i)?lin(0xd9d4c8):null});
   // "... wall and hedge": a clipped hedge behind it.
   if(has(it,/\bhedge\b/i)){const sg=Math.sign(it.u)||1;TYPES.hedge({...it,u:it.u+sg*1.75,detail:'clipped hedge 1.3 m high, 0.8 m wide'},b);}
  },
  fence(it,b){
   const B=b.solid,h=heightOf(it,1.6),chain=has(it,/chain|wire|mesh/i),wood=has(it,/wood|timber/i);
   const col=wood?lin(0x7a5b3f):colourOf(it,chain?0x8a918f:0x4a5450);
   along(it,2.5,(s0,s1,k,n)=>{
    const a=at(s0,it.u),c=at(s1,it.u);
    B.cyl([a[0],a[1]-.4,a[2]],[a[0],a[1]+h,a[2]],wood?.05:.03,wood?.05:.03,wood?4:5,col,{world:true});
    if(k===n-1)B.cyl([c[0],c[1]-.4,c[2]],[c[0],c[1]+h,c[2]],.03,.03,5,col,{world:true});
    const two=/two (?:horizontal )?rails|two-rail/i.test(it.detail);
    const ys=chain?[.05,h*.5,h-.03]:two?[h*.49,h-.038]:wood?[.3,h*.55,h-.1]:[.12,h-.05];
    const rail=y=>B.cyl([a[0],a[1]+y,a[2]],[c[0],c[1]+y,c[2]],chain?.008:wood?.035:.024,chain?.008:wood?.035:.024,4,col,{world:true,cap:false,glow:wood?NOGLOW:ZINC});
    for(const y of ys)if(chain&&y===h*.5)B.detail(()=>rail(y));else rail(y);
    if(chain){
     const mesh=atlas.region('chain',192,128,(ctx,w,h)=>{
      ctx.strokeStyle='#fff';ctx.lineWidth=1.6;ctx.beginPath();
      for(let x=-h;x<w+h;x+=16)for(const sg of [-1,1]){ctx.moveTo(x,0);ctx.lineTo(x+sg*h,h);}
      ctx.stroke();
     });
     const mc=col;
     B.poly([[a[0],a[1]+.05,a[2]],[c[0],c[1]+.05,c[2]],[c[0],c[1]+h-.03,c[2]],[a[0],a[1]+h-.03,a[2]]],mc,{world:true,glow:MESH,both:true,uv:[[0,0],[1,0],[1,1],[0,1]].map(q=>Atlas.uv(mesh,...q))});
    }else if(!wood&&!two)B.detail(()=>{
     // Railing bars: thin double-sided strips, 0.25 m apart.
     const d=[c[0]-a[0],c[2]-a[2]],L=Math.hypot(...d)||1,ex=d[0]/L*.012,ez=d[1]/L*.012;
     for(let j=1;j<10;j++){const t=j/10,p=[a[0]+(c[0]-a[0])*t,a[1]+(c[1]-a[1])*t,a[2]+(c[2]-a[2])*t];
      B.poly([[p[0]-ex,p[1]+.12,p[2]-ez],[p[0]+ex,p[1]+.12,p[2]+ez],[p[0]+ex,p[1]+h-.05,p[2]+ez],[p[0]-ex,p[1]+h-.05,p[2]-ez]],col,{world:true,out:[-ez,0,ex],both:true});}
    });
   });
  },
  hedge(it,b){
   const h=heightOf(it,rangeOf(it.detail,1.5)),w=widthOf(it,.9),rnd=mulberry(Math.round(it.s));
   if(/untrimmed|scrub|agave|oleander|shrub|bushes|reeds?|cane/i.test(it.detail)&&!/\bclipped|\btrimmed|box hedge|topiary/i.test(it.detail)){
    // A loose band of real shrubs (the flora library), not a box hedge;
    // "low kerb" in front where the audit saw one.
    // Mostly the named shrub and pale grey-green garrigue, little of the
    // near-black lentisk: at the kerb against the sea a wall of dark
    // lentisk read as black cut-outs (real-GPU survey, 2500 m).
    const kind=/oleander/i.test(it.detail)?'oleander':'lentisk';
    for(let t=1;t<(it.length||10);t+=2.2+rnd()*1.2){
     const x=rnd(),k=x<.5?kind:x<.85?'garrigue':kind==='oleander'?'lentisk':'oleander';
     const tall=k==='garrigue'?Math.min(1.1,h*.45):Math.min(2.2,h*(.6+rnd()*.35));
     plant(k,it.s+t,it.u+Math.sign(it.u||1)*.4+(rnd()-.5)*w,tall,Math.round((it.s+t)*41));
    }
    if(/kerb/i.test(it.detail))runWall(b.solid,{...it,u:it.u-Math.sign(it.u)*(w/2+.3)},{h:.15,t:.2,col:C.kerb});
    return;
   }
   // A clipped hedge: shrubs planted close enough to grow into one another,
   // cut to about the same height, no two the same. Topiary stands apart.
   const topiary=/topiary/i.test(it.detail);
   for(let t=.4;t<(it.length||10)-.3;t+=topiary?2.4:.95+.2*rnd())
    plant('lentisk',it.s+t,it.u+(rnd()-.5)*w*.25,h*(.93+rnd()*.16),Math.round((it.s+t)*41));
  },
  tree_row(it,b){
   const spacing=it.spacing??num(it.detail,/every\s*(\d+(?:\.\d+)?)\s*m/i,8);
   const kind=speciesOf(it.detail,'olive'),n=it.count??Math.max(1,Math.floor((it.length||0)/spacing)+1);
   for(let k=0;k<n;k++)plant(kind,it.s+k*spacing,it.u,heightOf(it,0)||0,Math.round((it.s+k*spacing)*3));
  },
  palm_row(it,b){
   const spacing=it.spacing??num(it.detail,/every\s*(\d+(?:\.\d+)?)\s*m/i,8);
   const kind=speciesOf(it.detail,'date')==='fan'?'fan':'date',n=it.count??Math.max(1,Math.floor((it.length||0)/spacing)+1);
   // Not in the ten metres before a gantry: that trunk stood across the START lettering and its lamps.
   for(let k=0;k<n;k++)if(!gates.some(g=>it.s+k*spacing>g-10&&it.s+k*spacing<g+1))plant(kind,it.s+k*spacing,it.u,heightOf(it,kind==='fan'?14:9),Math.round((it.s+k*spacing)*5));
   // Pits left open in the paving round each trunk: a stone rim, earth, a few dry plants.
   if(it.side==='median'&&/planted pits/i.test(it.detail))for(let k=0;k<n;k++){
    const s=it.s+k*spacing,r=Math.min(.6,frameAt(frames,clampS(s)).div-.3);
    if(r<.3)continue;
    const P=(ds,du,y)=>{const p=onRoadAt(s+ds,it.u+du);return [p[0],p[1]+y,p[2]];},R=r+.1,o=[0,1,0];
    b.solid.poly([P(-r,-r,.157),P(r,-r,.157),P(r,r,.157),P(-r,r,.157)],C.soil,{world:true,out:o,glow:TURF});
    for(const [a,b0,c,d] of [[-R,-R,R,-r],[-R,r,R,R],[-R,-r,-r,r],[r,-r,R,r]])
     b.solid.poly([P(a,b0,.172),P(c,b0,.172),P(c,d,.172),P(a,d,.172)],C.kerb,{world:true,out:o,glow:KERBSTONE});
    for(let j=0;j<3;j++){const q=j*2.1+k;plant('cushion',s+Math.cos(q)*r*.72,it.u+Math.sin(q)*r*.72,.3,Math.round(s*7)+j,{lift:.14});}
   }
  },
  parking_bays(it,b){
   parkings.push(it);
   // Loose gravel at Limanakia (Content/street/0-2750). Break up the
   // dressing's pale pad with paired tyre sweeps and displaced gravel.
   // Keep all four corners on lot triangles, clear of the street apron.
   if(/Limanakia/i.test(it.detail)&&/gravel/i.test(it.detail)&&it.side==='right'){
    const rnd=mulberry(it.s),surface={};
    const patch=(s,u,t,v,w,col)=>{
     const pts=[at(s,u-w),at(t,v-w),at(t,v+w),at(s,u+w)];
     for(const p of pts){
      const y=groundAt(p[0],p[2],surface);
      if(y<0||surface.code!==2)return;
      p[1]=y+.044;
     }
     b.paint.poly(pts,col,{world:true,out:[0,1,0]});
    };
    for(let i=0;i<it.length/10;i++){
     const start=it.s+i*10+2*rnd(),u=9+6*rnd(),slope=rnd()-.5;
     const path=t=>u+slope*t+.04*t*t;
     for(let j=0;j<14;j++){
      const t=j*.65;
      for(const wheel of [-.78,.78])if(rnd()>.23)
       patch(start+t,path(t)+wheel,start+t+.65,path(t+.65)+wheel,.08+rnd()*.05,lin(rnd()<.5?0x847d73:0x938776));
     }
    }
    for(let i=0;i<it.length*2;i++){
     const s=it.s+it.length*rnd(),u=8+10*rnd();
     patch(s,u,s+.05+.13*rnd(),u+.08*rnd(),.022+.03*rnd(),lin(rnd()<.5?0x857867:0xa59c90));
    }
   }
   // Unmarked gravel or worn lots get cars but no painted stalls.
   if(/unmarked|no (?:painted|markings|lines)|informal|gravel|unpaved|anyhow|at random|loose|forecourt|lay-by|pull-off|shoulder/i.test(it.detail)&&!/white bay lines|(?<!un)marked/i.test(it.detail))return;
   const P=b.paint,len=it.length||20,side=Math.sign(it.u)||1;
   const angled=has(it,/perpendicular|angled|echelon|nose[- ]in/i),depth=angled?5:2.3;
   const col=has(it,/blue/i)?lin(0x2f5fb0):has(it,/yellow/i)?C.yellow:C.paint;
   const near=it.u-side*depth/2,far=it.u+side*depth/2;
   const stall=angled?2.5:5.5;
   // Outer line and stall ticks.
   paintStrip(P,it.s,it.s+len,Math.min(near,near+side*.1),Math.max(near,near+side*.1),col);
   for(let t=0;t<=len+1e-6;t+=stall)paintStrip(P,it.s+t-.06,it.s+t+.06,Math.min(near,far),Math.max(near,far),col);
  },
  petrol_station(it,b){
   const B=b.solid,P=b.paint,side=Math.sign(it.u)||1,len=Math.max(24,it.length||28),dep=18;
   const s0=it.s,u0=it.u-side*dep/2,u1=it.u+side*dep/2;
   // Forecourt slab draped on the ground (+3 cm), in 2 m strips.
   for(let t=0;t<len;t+=2)for(let k=0;k<dep;k+=3){
    const ua=u0+side*k,ub=u0+side*Math.min(dep,k+3);
    paintStrip(P,s0+t,s0+Math.min(len,t+2),Math.min(ua,ub),Math.max(ua,ub),lin(0x9a968c),.04);
   }
   const mid=s0+len/2,F=footFrame(mid,it.u,side,len/2,dep/2);B.set(F);
   const gy=base(mid,it.u).y;
   // Canopy on four columns, white with a coloured fascia band, lit underneath.
   const H=5.2,cw=14,cd=9;
   for(const x of [-cw/2+1.5,cw/2-1.5])for(const z of [-cd/2+1.5,cd/2-1.5])B.cbox(x,H/2-.3,z,.35,H+.6,.35,C.white);
   B.box(-cw/2,H,-cd/2,cw/2,H+.8,cd/2,C.white,{bottom:true});
   B.box(-cw/2-.02,H+.25,-cd/2-.02,cw/2+.02,H+.6,cd/2+.02,colourOf(it,0x1d6b3a));
   for(const x of [-4,0,4])B.poly([[x-1.2,H-.01,-2],[x+1.2,H-.01,-2],[x+1.2,H-.01,2],[x-1.2,H-.01,2]],C.lamp,{out:[0,-1,0],glow:[G.lamp,0]});
   // Pump islands and pumps.
   for(const x of [-3.5,3.5]){
    B.cbox(x,.08,0,1.2,.16,5,C.concrete);
    for(const z of [-1.2,1.2]){B.cbox(x,.95,z,.5,1.6,.8,C.white);B.cbox(x,1.4,z,.52,.4,.82,colourOf(it,0x1d6b3a));}
   }
   // Shop at the back, price totem at the road edge.
   B.box(-6,0,cd/2+2,6,3.6,cd/2+8,C.plaster);
   B.box(-5,.1,cd/2+1.98,5,2.6,cd/2+2,C.glass);
   const tz=-cd/2-2.5,tx=-cw/2;
   B.set(frame(s0+2,it.u-side*dep/2+side*1.5,1));
   B.cbox(0,3,0,.3,6,1.4,C.white);
   const r=regionOf('totem',1.2,2.2,(ctx,w,h)=>{ctx.fillStyle='#1d6b3a';ctx.fillRect(0,0,w,h);ctx.fillStyle='#f4f2ea';ctx.font=`700 ${Math.round(h*.09)}px Inter, sans-serif`;
    ctx.textAlign='center';ctx.fillText('ΚΑΥΣΙΜΑ',w/2,h*.14);ctx.fillStyle='#111';for(let k=0;k<3;k++){ctx.fillStyle='#111';ctx.fillRect(w*.1,h*(.3+k*.22),w*.8,h*.17);
     ctx.fillStyle='#ffb020';ctx.font=`600 ${Math.round(h*.12)}px Inter, sans-serif`;ctx.fillText(['1.879','1.959','1.629'][k],w/2,h*(.43+k*.22));}});
   B.plate([[-.6,3],[.6,3],[.6,5.2],[-.6,5.2]],-.16,[1,1,1],{region:r});
   void tz;void tx;void gy;
  },
  shop_front(it,b){
   // Map check 2750-5500: a long frontage (Varkiza, 370 m from 4935) is a row
   // of units along the road, not one straight box that leaves it on the bend
   // and stands across the carriageway; side-street mouths stay open.
   if((it.length||0)>16){const n=Math.ceil(it.length/12),l=it.length/n,side=Math.sign(it.u)||1;
    for(let k=0;k<n;k++)if(!mouthAt(course,side,it.s+k*l-2,it.s+(k+1)*l+2))TYPES.shop_front({...it,s:it.s+k*l,length:l-.6},b);return;}
   // A single-storey shop unit facing the road, for when the town has no
   // building there: box, glazing, awning, fascia sign.
   const B=b.solid,side=Math.sign(it.u)||1,len=Math.max(5,it.length||8),dep=7,h=heightOf(it,3.8);
   const F=frame(it.s+len/2,it.u,side);F.o[1]=footFrame(it.s+len/2,it.u+side*dep/2,side,len/2,dep/2).o[1];B.set(F);
   const ry=n=>n;   // local: -z faces the road
   B.box(-len/2,-.4,0,len/2,h,dep,colourOf(it,0xefe9dc),{bottom:false});
   B.box(-len/2+.4,.15,-.02,len/2-.4,2.6,0,C.glass);
   const awning=has(it,/awning|canopy/i)||!has(it,/no awning/i);
   if(awning){const ac=colourOf(it,0x3f5a48);
    B.poly([[-len/2,2.95,0],[len/2,2.95,0],[len/2,2.45,-1.8],[-len/2,2.45,-1.8]],ac,{out:[0,1,-.3],both:true});}
   const name=legendOf(it)[0]??(/pharma|φαρμακ/i.test(it.detail)?'ΦΑΡΜΑΚΕΙΟ':/cafe|coffee|καφ/i.test(it.detail)?'ΚΑΦΕ':/bakery|φουρν/i.test(it.detail)?'ΦΟΥΡΝΟΣ':/tavern|ταβ/i.test(it.detail)?'ΤΑΒΕΡΝΑ':/market|σούπερ/i.test(it.detail)?'MARKET':'ΚΑΤΑΣΤΗΜΑ');
   const sw=Math.min(len-1,Math.max(2.4,name.length*.32));
   const r=regionOf('shop'+name,sw,.6,ART.board('#22313a','#f4f2ea',[name]));
   // Fascia sign above the awning, facing the road (-z).
   B.poly([[sw/2,3.05,-.03],[-sw/2,3.05,-.03],[-sw/2,3.65,-.03],[sw/2,3.65,-.03]],[1,1,1],{out:[0,0,-1],
    uv:[Atlas.uv(r,0,0),Atlas.uv(r,1,0),Atlas.uv(r,1,1),Atlas.uv(r,0,1)]});
   void ry;
  },
  landmark_building(it,b){
   const B=b.solid,side=Math.sign(it.u)||1;
   // Low pavilions with curved shell roofs (Ribas Riviera, 7530): white
   // walls, glazed fronts to the road, thin white shells, a dark sign pylon
   // with the red logo panel. (The box fallback took "red" from the logo.)
   if(has(it,/pavilion|shell/i)){
    const white=lin(0xeeece4),glass=C.glass,dark=lin(0x2b2d30),red=lin(0xb3261e);
    const n=Math.max(2,Math.min(3,Math.round((it.length||40)/25)));
    for(let k=0;k<n;k++){
     const s=it.s+(it.length||40)*(k+.5)/n,w=8+2*(k%2),d=10,h=3.6;
     B.set(footFrame(s,it.u+side*(k%2)*3,side,d/2,w/2));
     B.box(-d/2,-.6,-w/2,d/2,.35,w/2,lin(0xd8d3c6));
     B.box(-d/2+.3,.35,-w/2+.3,d/2-.3,h,w/2-.3,white);
     for(const z of [-w/2+.28,w/2-.29])B.box(-d/2+.8,.7,z,d/2-.8,h-.5,z+.01,glass,{top:false});
     // shell roof: a shallow vault along x, overhanging, as strips
     const seg=8,rise=1.6;
     for(let j=0;j<seg;j++){
      const a0=j/seg,a1=(j+1)/seg,z0=-w/2-.6+(w+1.2)*a0,z1=-w/2-.6+(w+1.2)*a1;
      const y0=h+rise*Math.sin(Math.PI*a0),y1=h+rise*Math.sin(Math.PI*a1);
      B.poly([[-d/2-.8,y0,z0],[d/2+.8,y0,z0],[d/2+.8,y1,z1],[-d/2-.8,y1,z1]],white,{out:[0,1,0],both:true});
     }
    }
    // sign pylon near the road with the red logo panel
    B.set(footFrame(it.s+4,it.u-side*6,side,.4,.8));
    B.box(-.3,-.5,-.6,.3,7,.6,dark);
    B.box(-.32,5.2,-.5,.32,6.6,.5,red);
    return;
   }
   const church=has(it,/church|chapel|εκκλησ/i);
   const w=widthOf(it,church?7:14),h=heightOf(it,church?6:9),d=church?11:12;
   B.set(footFrame(it.s,it.u,side,d/2+(church?2.2:0),w/2));
   const col=colourOf(it,0xf2eee4);
   B.box(-d/2,-.6,-w/2,d/2,h,w/2,col);
   if(church){
    B.cyl([0,h,0],[0,h+.6,0],w*.32,w*.3,12,col);
    B.cyl([0,h+.6,0],[0,h+2.6,0],w*.3,.05,12,lin(0x4a6f9a));
    B.box(-d/2-2.2,-.6,-1.3,-d/2,h+4,1.3,col);
    B.cyl([-d/2-1.1,h+4,0],[-d/2-1.1,h+5,0],1.1,.05,8,lin(0x4a6f9a));
   }else{
    for(let y=1;y<h-1;y+=3)B.box(-d/2-.01,y,-w/2+.6,d/2+.01,y+1.4,w/2-.6,C.glass,{top:false});
    B.box(-d/2-.2,h,-w/2-.2,d/2+.2,h+.3,w/2+.2,C.concrete);
   }
  },
  pedestrian_bridge(it,b){
   const B=b.solid,f=frameAt(frames,it.s),H=heightOf(it,5.4),wd=widthOf(it,2.4);
   const span=[-f.w-2.5,f.w+2.5];
   B.set(frame(it.s,0,1,f.z));
   const col=colourOf(it,0x7d8a8c);
   // Deck girder, parapets, piers; stairs down each side, along the road.
   B.box(-wd/2,H,span[0],wd/2,H+.6,span[1],col,{bottom:true});
   for(const x of [-wd/2,wd/2-.06])B.box(x,H+.6,span[0],x+.06,H+1.7,span[1],lin(0x5a6466));
   for(const x of [-wd/2,wd/2])B.cyl([x,H+1.7,span[0]],[x,H+1.7,span[1]],.04,.04,5,C.grey,{cap:false});
   for(const z of span){
    const g=base(it.s,z).y-f.z,sg=Math.sign(z);
    B.box(-wd/2,g-.5,z-.3,wd/2,H,z+.3,C.concrete);
    // Stair flight: 14 steps rising towards the deck, out beyond the kerb.
    const run=H-g,steps=Math.ceil(run/.17),dz=.3;
    for(let k=0;k<steps;k++){
     const y=g+k*run/steps,x0=wd/2+.2+k*dz;
     const gs=Math.min(g,base(it.s+x0+dz/2,z).y-f.z);
     B.box(x0,gs-.3,z+sg*.1-.75,x0+dz,y+run/steps,z+sg*.1+.75,C.concrete);
    }
   }
  },
  roundabout(it,b){
   const R=it.radius??num(it.detail,/(\d+(?:\.\d+)?)\s*m\s*(?:island|radius|roundabout|diameter)?/i,10);
   const B=b.solid,F=frame(it.s,it.u,1);B.set(F);
   const n=24,ring=ngon(n,R),inner=ngon(n,R-.4);
   // Every ring point on its own ground: the island follows the slope.
   const W=([x,z],h)=>{const p=B.w([x,0,z]);return [p[0],worldGround(p[0],p[2],F.o[1],it.s)+h,p[2]];};
   const grass=has(it,/paved|concrete/i)?C.concrete:C.grass;
   const centre=W([0,0],.22);
   for(let k=0;k<n;k++){
    const j=(k+1)%n;
    const kc=has(it,/black and white|painted/i)&&k%2?C.black:C.kerb;
    const out=B.wn([ring[k][0]+ring[j][0],0,ring[k][1]+ring[j][1]]);
    B.poly([W(ring[k],-.12),W(ring[j],-.12),W(ring[j],.2),W(ring[k],.2)],kc,{world:true,out});
    B.poly([W(ring[k],.2),W(ring[j],.2),W(inner[j],.2),W(inner[k],.2)],C.kerb,{world:true,out:[0,1,0]});
    B.poly([centre,W(inner[k],.22),W(inner[j],.22)],grass,{world:true,out:[0,1,0]});
   }
   const top=centre[1];
   if(has(it,/palm|tree|olive|pine/i))plant(speciesOf(it.detail,'olive'),it.s,it.u,0,Math.round(it.s),{y:top});
   const rnd=mulberry(Math.round(it.s));
   // Shrubs scattered over the island (world offsets from its centre).
   if(!has(it,/paved|concrete|bare/i))for(let k=0;k<Math.min(14,R*1.2);k++){
    const a=rnd()*6.28,r=Math.max(1.2,(R-1.4)*Math.sqrt(rnd()));
    const f=frameAt(frames,it.s),ds=Math.cos(a)*r,du=Math.sin(a)*r;
    plant(rnd()<.5?'lentisk':'oleander',it.s+ds,it.u+du,0,Math.round(it.s*17+k),{y:top});
   }
  },
  service_road(it,b){
   const P=b.paint,w=widthOf(it,5),len=it.length||20;
   for(let t=0;t<len;t+=2)paintStrip(P,it.s+t,it.s+Math.min(len,t+2),it.u-w/2,it.u+w/2,C.asphalt,.035);
   for(const e of [-1,1])for(let t=0;t<len;t+=2)paintStrip(P,it.s+t,it.s+Math.min(len,t+2),it.u+e*(w/2-.3)-.05,it.u+e*(w/2-.3)+.05,C.paint,.04);
  },
  beach_access(it,b){
   const B=b.solid;B.set(frame(it.s,it.u,facingOf(it)||1));
   const {w,h}=directionBoard(B,legendOf(it).length?legendOf(it):['ΠΑΡΑΛΙΑ','Beach'],2.1,{bg:'#6b3b20',lineH:.25});
   post(B,2.1+h-.05,.04,C.pole,.02,0);void w;
   const across=Math.sign(it.u)||1;
   for(const d of [-1.2,1.2]){B.set(frame(it.s+d,it.u+across*.6,1));B.cyl([0,-.3,0],[0,.9,0],.07,.065,8,C.dark);}
  },
  marina(it,b){
   const B=b.solid;B.set(frame(it.s,it.u,facingOf(it)||1));
   const {h}=directionBoard(B,legendOf(it).length?legendOf(it):['ΜΑΡΙΝΑ','Marina'],2.1,{bg:'#6b3b20',lineH:.25});
   post(B,2.1+h-.05,.04,C.pole,.02,0);
  },
  other(it,b){
   // Overhead cables across the road: a pole each side and the span.
   if(it.side==='over'&&/cable|wire|power line/i.test(it.detail)){
    const f=frameAt(frames,clampS(it.s)),B=b.solid;
    const ends=[-(f.w+2.5),f.w+2.5].map((u,k)=>{B.set(frame(it.s+k*4,u,1));kitModel(B,'pole',lin(0x6e5a48));
     return [B.w([0,8.25,-.9]),B.w([0,8.62,0]),B.w([0,8.25,.9])];});
    for(let j=0;j<3;j++)wire(B,ends[0][j],ends[1][j],.7);
    return;
   }
   const B0=b.solid,d=it.detail;
   if(/shrine|iconostasi|kandylaki|memorial/i.test(d)){
    // Roadside shrine: a white box with a pitched top and a glazed front on a post.
    claim(it.s,it.u,.5);
    B0.set(footFrame(it.s,it.u,-Math.sign(eu(it.s,it.u)||1),.3,.3));
    B0.cbox(0,.55,0,.16,1.3,.16,C.plaster);
    B0.cbox(0,1.42,0,.42,.45,.36,C.plaster);
    B0.poly([[-.24,1.64,-.2],[.24,1.64,-.2],[0,1.82,-.2]],C.plaster,{out:[0,0,-1]});
    B0.poly([[-.24,1.64,.2],[0,1.82,.2],[.24,1.64,.2]],C.plaster,{out:[0,0,1]});
    for(const sg of [-1,1])B0.poly([[sg*.24,1.64,-.2],[sg*.24,1.64,.2],[0,1.82,.2],[0,1.82,-.2]],lin(0x9c5a3e),{out:[sg,1,0]});
    B0.poly([[.212,1.28,-.1],[.212,1.28,.1],[.212,1.5,.1],[.212,1.5,-.1]],C.glass,{out:[1,0,0]});
    return;
   }
   if(/wheelie bins?|\bbins?\b|skips?\b|recycling/i.test(d)&&!/kiosk|barrier/i.test(d)){
    // A row of bins in the colours named (green, blue), or skips.
    const skip=/skips?\b/i.test(d),cols=[...new Set([...d.matchAll(/\b(green|blue|grey|yellow|orange)\b/gi)].map(m=>m[1].toLowerCase()))];
    const pal={green:lin(0x2f5b3c),blue:lin(0x2a4f8a),grey:lin(0x7a7f80),yellow:C.yellow,orange:lin(0xd8641c)};
    const n=it.count??countOf(d,'bins?|skips?|wheelie',skip?4:3);
    for(let k=0;k<Math.min(n,6);k++){
     const c=pal[cols[k%Math.max(1,cols.length)]]??pal.green;
     const ss=it.s+(k-(n-1)/2)*(skip?2.4:1.3);
     claim(ss,it.u,1);
     B0.set(footFrame(ss,it.u,1,skip?1:.6,skip?1.6:.6));
     if(skip)B0.box(-1,-.2,-1.5,1,1.3,1.5,c);else{
      // Tapered tub on dark wheels, a rim, a two-step lid and the lorry's lifting bar.
      // (The lid's top first: Tools/colliders.js gathers a bin's faces round its first one.)
      B0.quad([-.44,1.29,-.58],[-.44,1.29,.58],[.44,1.29,.58],[.44,1.29,-.58],c.map(v=>v*.75),{out:[0,1,0]});
      B0.box(-.5,.16,-.56,.5,1.12,.56,c);B0.box(-.56,.62,-.6,.56,1.12,.6,c);
      B0.box(-.6,1.12,-.65,.6,1.19,.65,c.map(v=>v*.6));B0.box(-.44,1.19,-.58,.44,1.29,.58,c.map(v=>v*.75),{top:false});
      for(const z of [-.44,.44])B0.box(-.42,-.2,z-.07,.42,.19,z+.07,C.black);
      B0.detail(()=>B0.box(-.64,.98,-.55,-.61,1.03,.55,C.pole));
     }
    }
    return;
   }
   if(/flag ?poles?|flagpoles?|flags? on poles/i.test(d)){
    const n=countOf(d,'(?:greek[- ])?flag[- ]?poles?|flags?',2);
    for(let k=0;k<Math.min(n,4);k++){
     const ss=it.s+k*2.2;B0.set(frame(ss,it.u,1));claim(ss,it.u,.4);
     B0.cyl([0,-.4,0],[0,7,0],.05,.035,6,C.white);
     // Greek flag: blue and white stripes with the cross (a few quads).
     const fz=.02,stripes=9;
     for(let j=0;j<stripes;j++)B0.poly([[0,6.95-j*.1,fz],[0,6.95-j*.1,fz+1.4],[0,6.85-j*.1,fz+1.4],[0,6.85-j*.1,fz]],j%2?C.white:lin(0x1f5fb0),{out:[1,0,0],both:true});
    }
    return;
   }
   if(/planters?/i.test(d)){
    along(it,4,(s0)=>{B0.set(footFrame(s0,it.u,1,.4,.4));B0.box(-.4,-.2,-.4,.4,.6,.4,colourOf(it,0xe8e6de));});
    return;
   }
   // Things that are ground, wall faces or scenery: labelled, not drawn as a box.
   if(it.side==='over'||it.length>15||/rock|mesh|arch|tunnel|cut\b|shoulder|gravel|sand|scrub|lot\b|area|yard|apron|plaza|kerb painted|flags?\b|channel|depot/i.test(it.detail)){
    log.skipped.push({type:it.type,s:it.s,why:'not street furniture (label only)'});return;}
   // Generic stand-in: a street cabinet-sized box (labelled in #street).
   const h=heightOf(it,1.3),w=widthOf(it,.8);
   const B=b.solid;B.set(footFrame(it.s,it.u,1,.3,w/2));
   B.box(-.25,-.3,-w/2,.25,h,w/2,colourOf(it,0x7f8a83));
  },
 };
 // Turned to face across the road, towards the far kerb (pedestrian heads).
 function acrossFrame(F,across){return {...F,x:F.z.map(v=>v*across),z:F.x.map(v=>-v*across)};}
 function facingDirs(it){const d=facingOf(it);return d?[d]:[1,-1];}
 // New Jersey concrete barrier along a run: on the road (median) or on
 // the ground beside it. Paint from the words: "bright yellow", "yellow
 // base", "ochre".
 function njRun(B,it,u,onRoad){
  const tall=heightOf(it,0)||num(it.detail,/(?:about|~)\s*(\d+(?:\.\d+)?)\s*m\s*tall/i,0)||.81;
  const k=Math.max(.7,Math.min(1.3,tall/.81));
  const prof=[[-.3,0],[-.25,.075],[-.102,.33],[-.083,.785],[-.059,.81],[.059,.81],[.083,.785],[.102,.33],[.25,.075],[.3,0]].map(([z,y])=>[z,y*k]);
  const yellow=/bright yellow|painted (?:bright )?yellow|yellow-painted (?:concrete )?(?:parapet|barrier)/i.test(it.detail);
  const base=/yellow[- ]painted base|yellow base/i.test(it.detail);
  const body=yellow?C.yellow:/ochre/i.test(it.detail)?lin(0xb09a76):C.concrete;
  const P=(s,uu)=>onRoad?onRoadAt(s,uu):at(s,uu);
  // Precast units 4 m long: concrete mottle, joints, stains and tags.
  // Keep the atlas footprint within the old 600 x 150 tile. Pick once
  // per pair of half panels so a tag cannot break at the centre seam.
  const ochre=/ochre/i.test(it.detail);
  const panels=yellow?null:[0,1,2,3].map(v=>atlas.region('jersey'+Number(ochre)+v,288,72,ART.jersey(ochre,v)));
  const tint=panels?[1,1,1]:null;
  along(it,2,(s0,s1,kk)=>{
   const seed=Math.imul(Math.floor(it.s)+Math.floor(kk/2),0x9e3779b1)>>>0;
   const art=panels?.[seed%6===0?1+(seed>>>16)%3:0];
   const half=kk%2*.5;
   if(kk%4===0){
    B.set(frame(s0,u,1,P(s0,u)[1]));
    B.detail(()=>{
     B.cbox(.18,.81*k,0,.065,.09,.19,C.dark);
     B.cbox(.142,.817*k,0,.014,.052,.147,C.red,{glow:RETRO});
    });
   }
   for(let j=0;j+1<prof.length;j++){
    const [za,ya]=prof[j],[zb,yb]=prof[j+1];
    const A=P(s0,u+za),Bp=P(s1,u+za),Cp=P(s1,u+zb),D=P(s0,u+zb);
    const yA=onRoad?0:Math.min(A[1],D[1])-A[1],yD=onRoad?0:Math.min(A[1],D[1])-D[1];
    const yB=onRoad?0:Math.min(Bp[1],Cp[1])-Bp[1],yC=onRoad?0:Math.min(Bp[1],Cp[1])-Cp[1];
    const col=base&&Math.max(ya,yb)<=.2*k?C.yellow:tint??body;
    // Faces point away from the barrier's centre line (and up on top).
    const fr=frameAt(frames,clampS(s0)),sd=Math.sign(za+zb);
    const v0=Math.min(ya,yb)/(.81*k),v1=Math.max(ya,yb)/(.81*k),lowFirst=ya<=yb;
    const uv=art&&!(base&&Math.max(ya,yb)<=.2*k)?[Atlas.uv(art,half,lowFirst?v0:v1),Atlas.uv(art,half+.5,lowFirst?v0:v1),Atlas.uv(art,half+.5,lowFirst?v1:v0),Atlas.uv(art,half,lowFirst?v1:v0)]:undefined;
    B.poly([[A[0],A[1]+yA+ya,A[2]],[Bp[0],Bp[1]+yB+ya,Bp[2]],[Cp[0],Cp[1]+yC+yb,Cp[2]],[D[0],D[1]+yD+yb,D[2]]],col,{world:true,out:[fr.rx*sd,sd?.2:1,fr.ry*sd],uv});
   }
   if(!onRoad){
    // Foot into the ground on the outer side (the verge falls away).
    const A=P(s0,u+.3),Bp=P(s1,u+.3);
    B.poly([[A[0],A[1],A[2]],[Bp[0],Bp[1],Bp[2]],[Bp[0],Bp[1]-.5,Bp[2]],[A[0],A[1]-.5,A[2]]],body,{world:true,out:dirTo(P(s0,u),A,1)});
   }
  });
  for(const [s,sign] of [[it.s,-1],[it.s+it.length,1]]){
   const y=onRoad?frameAt(frames,clampS(s)).z:Math.min(at(s,u-.3)[1],at(s,u+.3)[1]);
   B.set(frame(s,u,1,onRoad&&inSlice(s)?onRoadAt(s,u)[1]:y));
   B.poly(prof.map(([z,yy])=>[0,yy,z]),body,{out:[sign,0,0]});
  }
 }
 // W-beam rail along a run (course-road.js style), posts every 4 m.
 function railRun(B,it,u,_,median,faceTo){
  const steel=lin(0xa6abad),face=faceTo??(median?0:Math.sign(u)||1);
  const sides=median?[-1,1]:[-face],tube=/tubular|top rail/i.test(it.detail);
  // Two rolled crests, a recessed bolt channel and returned lips. The
  // traffic-side crest remains at the surveyed 10 cm from the post axis.
  const profile=[[.50,.048],[.55,.10],[.604,.10],[.66,.055],[.716,.10],[.77,.10],[.82,.048]];
  // Ease between the two surveyed offsets at file boundaries. Retain
  // the measured line elsewhere and leave deliberate access gaps open.
  const endS=it.s+it.length;
  const next=it.type==='guard_rail'&&it.length>20&&items.find(r=>
   r.type==='guard_rail'&&r.side===it.side&&r.s===endS&&r.length>20&&Math.abs(r.u-u)<1.5);
  // Turned-down ends: over the last 8 m the beam slopes into the ground and
  // eases away from traffic, unless another rail or wall carries on from it.
  const RAMP=8,joined=e=>slice&&(Math.abs(e-SLICE_RAIL.to)<4||Math.abs(e-SLICE_RAIL.from)<4)||items.some(r=>r!==it&&r.type==='guard_rail'&&r.side===it.side&&
   (Math.abs(r.s-e)<3||Math.abs(r.s+r.length-e)<3||r.s<e&&r.s+r.length>e)&&!(r.s===it.s&&r.length===it.length));
  // "bank_end": the far end stays at full height and runs this many metres
  // out into the rock behind over 12 m, so there is no tip or pocket to hit.
  const bank=it.bank_end??0;
  const down=it.length>=24?[!joined(it.s),!bank&&!joined(endS)]:[false,false];
  const ramp=s=>Math.max(down[0]?1-(s-it.s)/RAMP:0,down[1]?1-(endS-s)/RAMP:0,0);
  const drop=s=>.93*ramp(s);
  const axis=s=>(next?u+(next.u-u)*smooth(1-(endS-s)/16):u)+(median?0:face*(.4*ramp(s)**2+bank*smooth(1-(endS-s)/12)));
  // The beam follows the road's own grade. Its height over the carriageway
  // comes from the ground beside it, held near kerb level and averaged over
  // 24 m each way, so humps in the bank no longer kink the steel.
  const rel=[],REACH=12;
  if(!median)for(let j=-REACH;j<=Math.ceil(it.length/2)+REACH;j++){
   const s=clampS(it.s+2*j),off=at(s,u)[1]-onRoadAt(s,u)[1];
   rel.push(Math.max(-.12,Math.min(.22,Number.isFinite(off)?off:0)));
  }
  const relAt=rel.map((_,j)=>{let sum=0,n=0;for(let k=-REACH;k<=REACH;k++)if(rel[j+k]!=null){const w=1+Math.cos(Math.PI*k/(REACH+1));sum+=w*rel[j+k];n+=w;}return sum/n;});
  const level=s=>{
   const road=onRoadAt(s,axis(s))[1];
   if(median)return road;
   const k=Math.max(0,Math.min(relAt.length-1.001,(s-it.s)/2+REACH)),j=Math.floor(k);
   return road+relAt[j]+(relAt[j+1]-relAt[j])*(k-j);
  };
  along(it,2,(s0,s1)=>{
   const g0=level(s0)-drop(s0),g1=level(s1)-drop(s1);
   const f=frameAt(frames,s0);
   // Buried tips carry no collision, as on the course's own rails.
   if(it.type==='guard_rail'&&drop((s0+s1)/2)<.55){
    const a=onRoadAt(s0,axis(s0)),b=onRoadAt(s1,axis(s1));
    a[1]=g0;b[1]=g1;
    log.beams.push([s0,s1,a,b]);
   }
   for(const sd of sides){
    const P=(s,g,[h,z])=>{const p=onRoadAt(s,axis(s)+sd*z);return [p[0],g+h,p[2]];};
    for(let i=1;i<profile.length;i++){
     const a=profile[i-1],b=profile[i],out=[f.rx*sd,0,f.ry*sd];
     const q=[P(s0,g0,a),P(s1,g1,a),P(s1,g1,b),P(s0,g0,b)];
     B.poly(q,steel,{world:true,out,glow:ZINC});
     if(i===3)B.poly([P(s0,g0,profile[0]),P(s1,g1,profile[0]),P(s1,g1,profile[6]),P(s0,g0,profile[6])],
      C.grey,{world:true,out:out.map(v=>-v),glow:ZINC});
    }
   }
   if(tube)B.cyl(Pt(s0,g0),Pt(s1,g1),.033,.033,6,C.pole,{world:true,cap:false,glow:ZINC});
   function Pt(s,g){const p=onRoadAt(s,axis(s));return [p[0],g+1.05,p[2]];}
  },u);
  // Keep the 2 m chord samples and the separate four-metre post run
  // used by the contact collector.
  for(let t=0;t<=it.length+1e-6;t+=4){
    if(next&&it.length-t<1)break;
    const s=it.s+t,g=level(s)-drop(s),foot=median?-.36:Math.min(-.36,at(s,axis(s))[1]-g-.3);
    if(drop(s)>.6)continue;
    const end=t===0?-1:t+4>it.length?1:0;
    B.set(frame(s,axis(s),1,g));
    const top=tube?1.05:.79;
    B.box(-.055,foot,-.043,.055,top,.043,steel,{glow:ZINC});
    B.detail(()=>{
     B.quad([-.057,0,-.027],[-.057,top,-.027],[-.057,top,.027],[-.057,0,.027],C.dark,{out:[-1,0,0]});
     for(const sd of sides){
      B.plate(ngon(6,.024,0,sd*.047,.66),-.06,C.pole,{glow:ZINC});
      if(t%12===0&&!end){
       B.plate([[.01,.57],[.085,.6],[.085,.73],[.01,.76]].map(([z,y])=>[sd*z,y]),-.068,face<0?C.white:C.red,{glow:RETRO});
      }
     }
    });
  }
  for(const end of [-1,1]){
    const s=it.s+(end>0?it.length:0);
    if(down[end>0?1:0])continue;
    B.set(frame(s,axis(s),1,level(s)));
    for(const sd of sides){
     // Fold the blunt end away from traffic around the terminal post.
     const path=[[0,.1],[.12,.064],[.17,-.017],[.145,-.113],[.06,-.17]];
     for(let k=1;k<path.length;k++){
      const pt=(i,h)=>[end*path[i][0],h,sd*path[i][1]];
      B.quad(pt(k-1,.5),pt(k,.5),pt(k,.82),pt(k-1,.82),steel,{both:true,glow:ZINC});
     }
    }
  }
 }

 // ------------------------------------------------ build
 const t1=performance.now();
 const gates=[course.start,course.finish].filter(Number.isFinite);
 for(const it0 of items){
  yield;
  log.byType[it0.type]=(log.byType[it0.type]??0)+1;
  if(it0.s<0||it0.s>end){log.skipped.push({type:it0.type,s:it0.s,why:'off the course'});continue;}
  const it=placed(it0,gates);
  const f=frameAt(frames,Math.max(0,Math.min(end,it.s)));
  const anchor=base(it.s,it.u);
  log.labels.push({type:it.type,s:it.s,u:it.u,length:it.length,detail:it.detail,file:it.file,p:[anchor.p[0],anchor.y,anchor.p[2]],on:anchor.on});
  if(NOTES.has(it.type)){log.notes++;continue;}
  // Survey records another module builds (Tools/road-real-street.mjs: the cape's island, rails, arch and tunnel; the 4370 villa).
  if(it.drawnBy){log.skipped.push({type:it.type,s:it.s,why:'label only, drawn by '+it.drawnBy});continue;}
  // The hand-modelled slice already has these (the auditors say so).
  if(/already in the slice/i.test(it.detail)){log.skipped.push({type:it.type,s:it.s,why:'modelled in the slice'});continue;}
  const make=TYPES[it.type];
  // 'both' sides: mirror point items that do not span the road themselves.
  const spans=['crossing','stop_line','speed_bump','gantry','pedestrian_bridge','lane_arrow','hatching'];
  const copies=it.side==='both'&&!spans.includes(it.type)?[{...it,u:Math.abs(it.u)||f.w+1.5,side:'right'},{...it,u:-(Math.abs(it.u)||f.w+1.5),side:'left'}]:[it];
  for(const c0 of copies){
   // Runs of point things (a lamp every 38 m, a chevron series, a pole
   // line) become one item per station; the poles keep their run for wires.
   const run=repeats(c0);
   const poles=[];
   for(const c of run){
    // Keep runs out of the slice, which has its own furniture.
    if(c.length&&inSlice(c.s)&&inSlice(c.s+c.length))continue;
    if(!c.length&&run.length>1&&inSlice(c.s))continue;
    const b=chunk(c.s);
    shift=shiftFor(c);
    // Contact lane: each drawn copy's vertex and index range in its chunk's
    // solid mesh ('Street furniture <s>'), for Tools/colliders.js.
    const v0=b.solid.p.length/3,i0=b.solid.i.length;
    try{const r=make(c,b);if(r?.pole)poles.push(r.pole);log.built.push({type:c.type,s:c.s,u:eu(c.s,c.u),side:c.side,length:c.length});
     if(b.solid.i.length>i0)log.solids.push({type:c.type,s:c.s,u:eu(c.s,c.u),side:c.side,length:c.length,detail:c.detail,
      chunk:b.k*STREET.chunk,v0,v1:b.solid.p.length/3,i0,i1:b.solid.i.length});}
    catch(e){log.skipped.push({type:it.type,s:c.s,why:e.message});}
    shift=null;
   }
   if(poles.length>1)wires(poles,c0);
  }
  log.drawn++;
  // Roadside items are pushed out to the kerb; only these stand on the road.
  const half=f.w+.02,on=['median','road'].includes(it.side)&&it.type!=='road'||FLAT.has(it.type)&&Math.abs(it.u)<half;
  if(on&&SOLID_ON_ROAD.has(it.type)&&it.side!=='over')log.onRoad.push({type:it.type,s:it.s,u:it.u,length:it.length});
 }
 log.centreLine=centreLine();
 // Plants claim their spot too, then the cars go where there is room.
 for(const p of plants)taken.push([p.x,p.z,1.2]);
 // Street trees are only one of the two sources of promenade palms.
 for(const lod of road.children)for(const p of lod.plants??[]){
  if(p.kind==='date'||p.kind==='fan')taken.push([p.x,p.z,.57]);
 }
 log.parkedBy={};
 const stop=log.built.find(it=>it.type==='bus_shelter'&&it.s===2530&&it.u<0);
 if(stop)layBy(stop);
 for(const it of parkings){yield;const n=parkCars(it);if(n)log.parkedBy[Math.round(it.s)]=n;}
 log.parked=parked.length;
 const t2=performance.now();
 // ------------------------------------------------ meshes
 yield;
 const map=atlas.build();
 yield;
 if(map&&atlas.vScale&&atlas.vScale!==1){
  // Trimmed canvas: rescale v (v measured from the top of a square atlas).
  for(const {solid,paint} of chunks.values())for(const B of [solid,paint])for(let k=1;k<B.t.length;k+=2)B.t[k]=1-(1-B.t[k])*atlas.vScale;
 }
 const solidMat=streetMaterial('Street furniture',map,false),paintMat=streetMaterial('Street paint',map,true);
 const group=new StreetLOD();
 let triangles=0;
 for(const c of [...chunks.values()].sort((a,b)=>a.k-b.k)){
  yield;
  const s=c.k*STREET.chunk;
  const solid=c.solid.emit(solidMat,'Street furniture '+s),paint=c.paint.emit(paintMat,'Street paint '+s);
  c.solid=c.paint=null; // the builders' lists (90 MB in all) are not needed once the meshes exist
  for(const m of [solid,paint]){
   if(!m)continue;
   m.userData.ownShading=true;m.receiveShadow=true;m.castShadow=m===solid;
   // Bolts, slats, plates and other small parts stay out of the shadow maps.
   if(m===solid&&m.geometry.streetLOD)farInShadow(m);
   m.onBeforeRender=tick;
   group.add(m);triangles+=m.geometry.index.count/3;
  }
  group.chunks.push({solid,paint,s,box:new T.Box3().union(solid?.geometry.boundingBox??new T.Box3()).union(paint?.geometry.boundingBox??new T.Box3())});
 }
 road.add(group);
 // The slice's own static signal heads (one merged mesh, about 800-820)
 // give way to audited signals at the same place, which are lit and cycle.
 {
  const project=projector(course.points),v=new T.Vector3(),box=new T.Box3();
  const lights=items.filter(i=>i.type==='traffic_light'||i.type==='pedestrian_light');
  road.updateMatrixWorld(true);
  log.sliceHidden=[];
  road.traverse(o=>{
   if(!o.isMesh||!/^Signal_(?:casing|lens)/.test(o.name))return;
   box.setFromObject(o).getCenter(v);
   const p=project(v.x,v.z);
   if(p&&lights.some(l=>Math.abs(l.s-p.s)<16)){o.visible=false;log.sliceHidden.push(o.name+'@'+Math.round(p.s));}
  });
 }
 if(plants.length){
  const flora=plantFlora(road,plants,'Street flora');
  // The contact patches are one more draw call on the whole route, always
  // on: leave them out (the trees stand in kerbed beds or on pavement).
  for(const c of [...flora.children])if(c.name==='Flora contact')flora.remove(c);
  Object.defineProperty(log,'flora',{value:flora,enumerable:false});
 }
 yield;
 if(parked.length){
  // Parked cars: the props library's car models, batched like the
  // dressing's (one near and one far batch, banded by distance).
  const cars=plantProps(road,parked,'Street cars');
  cars.userData.ownShading=true;
  Object.defineProperty(log,'cars',{value:cars,enumerable:false});
 }
 log.plants=plants.length;
 if(typeof location!=='undefined'&&/street/.test(location.hash))debugView(group,log);
 log.triangles=triangles;
 log.chunks=group.chunks.length;
 log.meshes=group.children.length;
 log.atlas={regions:atlas.list.length,full:[...atlas.keys.values()].some(r=>r.full),height:atlas.canvas?.height??null};
 log.ms={parse:t1-t0,build:t2-t1,total:performance.now()-t0};
 Object.defineProperty(log,'group',{value:group,enumerable:false});
 // The ground model, for Node tools: {y, on} at (s, u). In the page it would keep the whole build in memory.
 if(typeof window==='undefined')Object.defineProperty(log,'ground',{value:(s,u)=>{const b=base(s,u);return {y:b.y,on:b.on};},enumerable:false});
 road.userData.street=log;
 if(typeof window!=='undefined'&&/street/.test(location.hash))window.street={items:log.labels,log,claims:claims(course,data)};
 return log;
}
// Outside courseStreetSteps: a function made in there keeps all its working data for as long as the mesh lives.
function farInShadow(m){
 const g=m.geometry,{far}=g.streetLOD;let shown=null;
 m.onBeforeShadow=()=>{shown=g.index;g.setIndex(far);};
 m.onAfterShadow=()=>{g.setIndex(shown);};
}
function tick(renderer,scene){
 uniforms.streetTime.value=performance.now()/1000;
 const light=scene?.userData?.daylight;
 uniforms.streetNight.value=light==='day'?0:1;
}
function framesOf(course){
 return course.points.map(([x,y,z,lanes,div],i,P)=>{
  const a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)],dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy);
  return {x,y,z,rx:-dy/l,ry:dx/l,w:Math.max(3.5,lanes*3.25+div),div,lanes};
 });
}

// Chunks on and off by distance from each camera that draws the scene
// (main view, mirrors, probe): furniture within 700 m, paint within 250 m.
// Its children are skipped by Tools/quality.js cullWorld (parent isLOD).
const _eye=new T.Vector3();
// Reach follows the graphics tier (Tools/quality.js window.quality.tier):
// furniture 700 m and paint 250 m on high, less on the lower tiers.
export const REACH_TIER={potato:.45,low:.6,medium:.8,high:1};
function reachScale(){
 const t=typeof window!=='undefined'?window.quality?.tier:null;
 return REACH_TIER[t]??1;
}
class StreetLOD extends T.Object3D{
 constructor(){
  super();this.name='Street';this.isLOD=true;this.autoUpdate=true;this.userData.ownShading=true;
  this.geometry=new T.BufferGeometry();this.geometry.setAttribute('position',new T.Float32BufferAttribute([],3));
  this.chunks=[];this.onCamera=null;
 }
 update(camera){
  const c=_eye.setFromMatrixPosition(camera.matrixWorld);
  for(const k of this.chunks){
   const b=k.box,dx=Math.max(b.min.x-c.x,0,c.x-b.max.x),dy=Math.max(b.min.y-c.y,0,c.y-b.max.y),dz=Math.max(b.min.z-c.z,0,c.z-b.max.z);
   const d=Math.hypot(dx,dy,dz),q=reachScale();
   if(k.solid){
    k.solid.visible=d<STREET.reach.solid*q;
    // The car, probe and mirrors stay together. The complete contact
    // ranges are always active in the occupied chunk and its approaches.
    const g=k.solid.geometry,lod=g.streetLOD;
    if(lod&&camera.isPerspectiveCamera&&camera.far>8500)g.setIndex(d<80?lod.near:lod.far);
   }
   if(k.paint)k.paint.visible=d<STREET.reach.paint*q;
  }
  if(this.onCamera&&camera.isPerspectiveCamera&&camera.far>8500)this.onCamera(camera);
 }
}

// #street: every item labelled in the page with its type and station, a
// pin from its base, and the run drawn along the ground.
function debugView(group,log){
 const colours={signal:'#e6394a',paint:'#f2f2f2',median:'#f2a33a',sign:'#3a8ef2',stop:'#3ac0f2',green:'#5fd35f',
  build:'#c77dff',note:'#ffe14d',other:'#bbbbbb'};
 const cat=t=>/light|crossing/.test(t)?'signal':/stop_line|lane_arrow|hatching|parking|turn_lane|speed_bump/.test(t)?'paint':
  /median|bollard|roundabout/.test(t)?'median':/^sign|gantry/.test(t)?'sign':/bus|kiosk|billboard/.test(t)?'stop':
  /hedge|tree|palm/.test(t)?'green':/building|shop|petrol|bridge|wall|fence|rail/.test(t)?'build':
  /road|missing|wrong|junction/.test(t)?'note':'other';
 const pins=[],cols=[];
 for(const l of log.labels){
  const c=new T.Color(colours[cat(l.type)]);
  pins.push(...l.p,l.p[0],l.p[1]+4.5,l.p[2]);cols.push(c.r,c.g,c.b,c.r,c.g,c.b);
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(pins,3));g.setAttribute('color',new T.Float32BufferAttribute(cols,3));
 const lines=new T.LineSegments(g,new T.LineBasicMaterial({vertexColors:true,depthTest:false,transparent:true}));
 lines.name='Street debug pins';lines.renderOrder=10;lines.frustumCulled=false;lines.userData.cull=false;
 group.parent?.add?.(lines);
 if(typeof document==='undefined')return;
 const layer=document.createElement('div');
 layer.id='street-labels';
 layer.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:4;font:600 11px/1.15 Inter,system-ui,sans-serif;overflow:hidden';
 document.body.append(layer);
 const els=log.labels.map(l=>{
  const e=document.createElement('div');
  e.style.cssText=`position:absolute;left:0;top:0;white-space:nowrap;padding:1px 4px;border-radius:3px;background:#000b;color:${colours[cat(l.type)]};border-left:3px solid ${colours[cat(l.type)]};display:none`;
  e.textContent=`${l.type} ${Math.round(l.s)}${l.length?'+'+Math.round(l.length):''} u${l.u.toFixed(1)}`;
  e.title=l.detail;
  layer.append(e);return e;
 });
 const v=new T.Vector3();
 group.onCamera=camera=>{
  const W=innerWidth,H=innerHeight,eye=camera.position;
  // Stagger labels that would overlap: rows of 14 px by screen position.
  const used=new Set();
  log.labels.forEach((l,k)=>{
   const e=els[k];
   v.set(l.p[0],l.p[1]+4.5,l.p[2]);
   const d=v.distanceTo(eye);
   if(d>STREET.labelReach){if(e.style.display!=='none')e.style.display='none';return;}
   v.project(camera);
   if(v.z>1||v.z<-1||Math.abs(v.x)>1.1||Math.abs(v.y)>1.1){if(e.style.display!=='none')e.style.display='none';return;}
   let x=(v.x*.5+.5)*W,y=(-v.y*.5+.5)*H;
   let row=Math.round(y/14);
   const col=Math.round(x/150);
   while(used.has(col+':'+row))row--;
   used.add(col+':'+row);y=row*14;
   e.style.display='';
   e.style.transform=`translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`;
   e.style.opacity=String(Math.max(.45,1-d/STREET.labelReach));
  });
 };
}

// Compile both materials and upload the atlas and every chunk, behind the
// loading screen (call after courseStreet, with the game's camera).
export function warmStreet(renderer,scene,camera){
 let group=null;
 scene.traverse(o=>{if(o.name==='Street'&&o.chunks)group=o;});
 if(!group)return 0;
 const shown=group.children.map(m=>m.visible);
 group.children.forEach(m=>{m.visible=true;});
 const auto=group.autoUpdate;group.autoUpdate=false;
 renderer.compile(group,camera,scene);
 const map=group.children[0]?.material.map;
 if(map)renderer.initTexture?.(map);
 group.children.forEach((m,k)=>{m.visible=shown[k];});
 group.autoUpdate=auto;
 return group.children.length;
}
