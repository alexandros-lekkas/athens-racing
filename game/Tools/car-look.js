// The driver's Z4: paint, finish, wheels, calipers, windscreen tint and a
// number plate, applied to the real car (Generated/car.glb) and to rival
// copies in a room. Garage lane.
//
// Cost: the paint, finish and tint choices only change material
// values on materials the car already draws with. Every finish keeps a
// clearcoat, so no choice compiles a new program. The calipers are vertex
// colours on the body's existing blue part (no extra draw). A custom plate is
// one extra draw of four triangles, none while the plate is the model's own.
import * as T from 'three';
import {Z4_PAINTS,Z4_WHEELS,Z4_CALIPERS,Z4_WHEEL_DESIGNS,RETIRED} from './z4-paints.js';
export {Z4_WHEEL_DESIGNS};

const lin=hex=>new T.Color(hex);   // sRGB hex to linear working colour
const rgb=(r,g,b)=>new T.Color().setRGB(r,g,b);  // already linear

// Paints, rims and calipers come from the shared BMW Z4 (G29) palette
// (Tools/z4-paints.js). `base` is the linear colour. Each paint has its own
// factory finish; FINISHES stays so stored looks and the room wire keep a field.
export const PAINTS=Z4_PAINTS.map(p=>({...p,base:p.id==='black-sapphire'?rgb(.006,.007,.009):lin(p.hex),swatch:p.hex}));
export const FINISHES=[
 {id:'solid',name:'Solid'},
 {id:'metallic',name:'Metallic'},
 {id:'matte',name:'Frozen'},
];
const FINISH_OF={solid:'solid',metallic:'metallic',frozen:'matte'};
// The Wheels strip shows one chip per casting and finish, each casting's
// first finish first. Names as BMW's price lists give them.
export const WHEELS=Z4_WHEELS.map(w=>({...w,color:rgb(...w.rgb),swatch:w.hex}));
export const WHEEL_OPTIONS=Z4_WHEEL_DESIGNS.flatMap(({id:design,name,finishes})=>
 finishes.map((id,index)=>{
  const finish=WHEELS.find(w=>w.id===id);
  const detail=id==='bicolour'?'Jet Black Bicolour':id==='jet-black'?finish.name:
   (id==='cerium-grey'?'Matt ':'')+finish.name+' Bicolour';
  return {...finish,design,name:name+' · '+detail,order:index};
 })).sort((a,b)=>a.order-b.order);
const option=look=>WHEEL_OPTIONS.find(w=>w.design===look.design&&w.id===look.wheels);
export const CALIPERS=Z4_CALIPERS.map(c=>({...c,color:rgb(...c.rgb),swatch:c.hex}));
// Windscreen glass from outside: BMW's heat- and sun-protection glass, the
// G29's only glazing (no tinted or privacy glass was offered). A list so
// stored looks and the room wire keep their field.
export const TINTS=[
 {id:'clear',name:'Clear',color:rgb(.027,.064,.08),opacity:.32},
];
export const PARTS={paint:PAINTS,finish:FINISHES,wheels:WHEELS,calipers:CALIPERS,tint:TINTS};
// Stripes painted by the body's own shader (no decal, no new program). Two
// colours from the paints: `stripe` the band, `pin` its pinstripes.
export const LIVERIES=[
 {id:'none',name:'None'},
 {id:'side',name:'Side stripe'},
 {id:'twin',name:'Twin stripes'},
 {id:'centre',name:'Centre stripe'},
];
export const DEFAULT_LOOK=Object.freeze({paint:'black-sapphire',finish:'metallic',wheels:'cerium-grey',calipers:'blue',tint:'clear',plate:'',livery:'none',stripe:'alpine-white',pin:'san-francisco-red',design:'standard'});

// ---- Number plate ---------------------------------------------------------------
// Greek plates use only the letters Greek and Latin share. Accept Greek or
// Latin input for them, digits, one space or hyphen between groups. At most
// eight characters. Text that reads as an obscenity is refused.
const SHARED='ABEZHIKMNOPTYX';
const GREEK={'Α':'A','Β':'B','Ε':'E','Ζ':'Z','Η':'H','Ι':'I','Κ':'K','Μ':'M','Ν':'N','Ο':'O','Ρ':'P','Τ':'T','Υ':'Y','Χ':'X'};
const LATIN_TO_GREEK=Object.fromEntries(Object.entries(GREEK).map(([g,l])=>[l,g]));
export const PLATE_MAX=8;
// What the plate shows for typed text, or null if it cannot be a plate.
// Empty text means the model's own plate.
export function plateText(raw,rude=()=>false){
 if(typeof raw!=='string')return null;
 const up=raw.normalize('NFC').toLocaleUpperCase('el').replace(/[ΆΈΉΊΌΎ]/g,c=>({'Ά':'Α','Έ':'Ε','Ή':'Η','Ί':'Ι','Ό':'Ο','Ύ':'Υ'})[c]);
 let out='';
 for(const c of up.trim().replace(/[\s-]+/g,' ')){
  const l=GREEK[c]??c;
  if(SHARED.includes(l)||/[0-9]/.test(l))out+=l;
  else if(c===' '&&out&&!out.endsWith(' '))out+=' ';
  else return null;
 }
 out=out.trim();
 if([...out.replace(/ /g,'')].length>PLATE_MAX||out.length>PLATE_MAX+1)return null;
 if(out&&rude(out))return null;
 return out;
}
// The plate as printed, in Greek letters (Latin storage keeps it portable).
export const plateGreek=text=>[...text].map(c=>LATIN_TO_GREEK[c]??c).join('');

// A look made safe: unknown parts fall back to the default, the plate to the
// model's. An option BMW never offered on the G29 (an older save, an older
// client in a room) takes the nearest real one (Tools/z4-paints.js RETIRED).
export function cleanLook(look,rude){
 const out={...DEFAULT_LOOK};
 if(!look||typeof look!=='object')return out;
 const design=Z4_WHEEL_DESIGNS.find(x=>x.id===look.design)??Z4_WHEEL_DESIGNS[0];
 const swap=(map,id)=>map&&Object.hasOwn(map,id)?map[id]:id;
 const real={...look,calipers:swap(RETIRED.calipers,look.calipers),tint:swap(RETIRED.tint,look.tint),
  wheels:swap(RETIRED.wheels[design.id],look.wheels)};
 for(const [key,list] of Object.entries(PARTS))if(list.some(x=>x.id===real[key]))out[key]=real[key];
 if(LIVERIES.some(x=>x.id===look.livery))out.livery=look.livery;
 out.design=design.id;
 if(!design.finishes.includes(real.wheels))out.wheels=design.finishes[0];
 for(const key of ['stripe','pin'])if(PAINTS.some(x=>x.id===look[key]))out[key]=look[key];
 out.plate=plateText(look.plate??'',rude)??'';
 // A BMW paint comes in its own finish.
 out.finish=FINISH_OF[(PAINTS.find(p=>p.id===out.paint)??PAINTS[0]).finish];
 return out;
}
const find=(key,id)=>PARTS[key].find(x=>x.id===id)??PARTS[key][0];

// The livery in the paint shader. The body's object space is the car's: x
// forward, y up, z to the right. Stripes run over the bonnet, nose, boot and
// tail but not into the open cabin; the side stripe runs along the doors at
// sill height and the wheel arches break it. layout.x: 0 none, 1 side,
// 2 twin, 3 centre. One uniform branch when there is none.
export function liveryShader(material,uniforms){
 // Wrap once: the material keeps its uniforms, so a later caller (paintRoom) reuses them.
 if(material.userData.livery)return material.userData.livery;
 material.userData.livery=uniforms;
 const compile=material.onBeforeCompile,key=material.customProgramCacheKey;
 material.onBeforeCompile=function(shader,renderer){
  compile?.call(this,shader,renderer);
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader='varying vec3 vLiveryP;\nvarying vec3 vLiveryN;\n'+shader.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\nvLiveryP=position;vLiveryN=normal;');
  shader.fragmentShader='uniform vec3 liveryLayout;\nuniform vec3 liveryStripe;\nuniform vec3 liveryPin;\nvarying vec3 vLiveryP;\nvarying vec3 vLiveryN;\n'+
   shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   if(liveryLayout.x>.5){
    vec3 q=vLiveryP;vec3 n=normalize(vLiveryN);
    float across=abs(q.z),band=0.,pin=0.;
    if(liveryLayout.x<1.5){
     // Side: along the doors, 7 cm tall at sill height, a pinstripe above and below.
     float d=abs(q.y-.43)-.035,w=fwidth(q.y)*.75+1e-4;
     float on=step(.55,abs(n.z))*step(q.x,1.95)*step(-1.95,q.x);
     band=on*(1.-smoothstep(-w,w,d));
     pin=on*(1.-smoothstep(-w,w,abs(d-.014)-.005));
    }else{
     // Over the top and down the nose and tail, never on the flanks or in the cabin.
     float w=fwidth(across)*.75+1e-4;
     float on=(1.-step(.6,abs(n.z)))*(step(q.x,-1.04)+step(.44,q.x));
     float d=liveryLayout.x<2.5?abs(across-.13)-.055:across-.2;
     band=on*(1.-smoothstep(-w,w,d));
     pin=on*(1.-smoothstep(-w,w,abs(d-.016)-.006));
    }
    diffuseColor.rgb=mix(diffuseColor.rgb,liveryPin,pin);
    diffuseColor.rgb=mix(diffuseColor.rgb,liveryStripe,band);
   }`)
   .replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>
   // Road film thrown up behind the rear wheels: the tight corner there
   // would otherwise squeeze a zebra crossing into fine stripes.
   // The hollow under the boot lip mirrors trees and road as a ragged edge: soften it.
   material.clearcoatRoughness=max(material.clearcoatRoughness,.38*smoothstep(.835,.875,vLiveryP.y)*(1.-smoothstep(-1.90,-1.82,vLiveryP.x))*smoothstep(.45,.75,-normalize(vLiveryN).x));
   material.clearcoatRoughness=max(material.clearcoatRoughness,.26*(1.-smoothstep(.46,.70,vLiveryP.y))*(1.-smoothstep(-1.62,-1.42,vLiveryP.x)));`);
 };
 material.customProgramCacheKey=function(){return (key?key.call(this):'')+'|livery';};
 material.needsUpdate=true;
 return uniforms;
}
function setLivery(uniforms,look){
 uniforms.liveryLayout.value.x=Math.max(0,LIVERIES.findIndex(x=>x.id===look.livery));
 // Stripes take the paint's solid colour (the band reads as paint, not tape).
 uniforms.liveryStripe.value.copy(find('paint',look.stripe).base);
 uniforms.liveryPin.value.copy(find('paint',look.pin).base);
}
const liveryUniforms=()=>({liveryLayout:{value:new T.Vector3()},liveryStripe:{value:new T.Color()},liveryPin:{value:new T.Color()}});
export const paintOf=look=>find('paint',look?.paint);

// The body's material for a paint: colour (linear), metalness, roughness,
// clearcoat, clearcoat roughness, specular intensity and probe reflection.
// The one place a paint becomes a material: the player's car, a room's cars
// (Tools/rooms.js) and the instanced AI grid (Tools/rival-cars.js, which
// draws the same values per car) all read it, so a paint id looks the same
// on every car and at every distance.
export function paintFinish(id){
 const p=find('paint',id),finish=FINISH_OF[p.finish],black=p.id==='black-sapphire';
 const c=p.base.clone(),out=v=>({id:p.id,finish:p.finish,color:c,...v});
 if(finish==='metallic'){
  // A metal base takes its colour from the reflection; keep it a little darker.
  // Black Sapphire keeps the shipped car's tuning (play.js, Z4 review 1):
  // its sparkle reads through the clearcoat, a metal base turns it grey.
  if(black)return out({metal:0,rough:.5,coat:1,coatRough:.045,spec:.12,env:1.05});
  c.multiplyScalar(.78);
  return out({metal:.62,rough:.34,coat:1,coatRough:.04,spec:.5,env:1.1});
 }
 if(finish==='matte'){
  // Frozen: BMW Individual's matt metallic, a satin sheen with no gloss coat.
  // A rough base and a token coat that keeps the same programs.
  c.multiplyScalar(.95);
  return out({metal:.35,rough:.58,coat:.001,coatRough:1,spec:.35,env:.6});
 }
 // Solid (non-metallic) under a gloss clearcoat.
 return out({metal:0,rough:.42,coat:1,coatRough:.05,spec:.45,env:1.05});
}
// Paint a body material (MeshPhysicalMaterial) for a look. `userData.paint`
// names the paint it shows (tests and captures read it).
function setPaint(material,look){
 const v=paintFinish(look?.paint);
 material.color.copy(v.color);material.metalness=v.metal;material.roughness=v.rough;
 material.clearcoat=v.coat;material.clearcoatRoughness=v.coatRough;material.specularIntensity=v.spec;
 material.envMapIntensity=v.env;material.userData.paint=v.id;
}

// Front and rear plate faces in car space (Art/roadster.py's plate blocks),
// just proud of the raised lettering so the model's text is covered.
const PLATES=[{x:2.1797,y:[.314,.420],dir:1},{x:-2.1002,y:[.551,.657],dir:-1}];
const PLATE_HALF=.2575;
// Paint the plate: white, the blue EU band with its ring of stars and GR, the
// registration in a condensed face. Greek letters, as on a real plate.
export function drawPlate(ctx,text,w,h){
 ctx.save();
 ctx.fillStyle='#f4f4ef';ctx.fillRect(0,0,w,h);
 const band=Math.round(w*.095);
 ctx.fillStyle='#1d4fb0';ctx.fillRect(0,0,band,h);
 ctx.fillStyle='#f5cf2a';
 const cx=band/2,cy=h*.34,r=band*.28;
 for(let i=0;i<12;i++){const a=i*Math.PI/6;ctx.beginPath();ctx.arc(cx+r*Math.cos(a),cy+r*Math.sin(a),band*.045,0,2*Math.PI);ctx.fill();}
 ctx.fillStyle='#fff';ctx.font=`600 ${Math.round(h*.3)}px "Barlow Condensed","Inter",sans-serif`;
 ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.fillText('GR',cx,h*.88);
 ctx.strokeStyle='#202226';ctx.lineWidth=Math.max(2,h*.035);ctx.strokeRect(ctx.lineWidth/2,ctx.lineWidth/2,w-ctx.lineWidth,h-ctx.lineWidth);
 ctx.fillStyle='#16181b';
 const shown=plateGreek(text).replace(' ','-');
 let size=h*.8;ctx.font=`600 ${size}px "Barlow Condensed","Inter",sans-serif`;
 const room=(w-band)*.9,width=ctx.measureText(shown).width;
 if(width>room){size*=room/width;ctx.font=`600 ${size}px "Barlow Condensed","Inter",sans-serif`;}
 ctx.textBaseline='middle';ctx.fillText(shown,band+(w-band)/2,h*.54);
 ctx.restore();
}
function plateMesh(){
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=112;
 const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
 const material=new T.MeshStandardMaterial({name:'Garage plate',map:texture,roughness:.42,metalness:0,polygonOffset:true,polygonOffsetFactor:-1});
 const position=[],uv=[],index=[];
 for(const {x,y:[y0,y1],dir} of PLATES){
  const k=position.length/3;
  // Seen from outside, +z is on the viewer's left at the front, right at the
  // rear: the texture runs left to right either way, and both face outwards.
  for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
   position.push(x,y0+(y1-y0)*v,-dir*PLATE_HALF*(2*u-1));uv.push(u,v);
  }
  index.push(k,k+1,k+2,k,k+2,k+3);
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(position,3));
 g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 g.setIndex(index);g.computeVertexNormals();
 const mesh=new T.Mesh(g,material);
 mesh.name='Garage plate';mesh.castShadow=false;mesh.receiveShadow=true;
 mesh.userData.mirror=false;
 // Three r170 submits even a zero-count draw. Hide the material too:
 // the mirror pass resets mesh.visible every frame. Retain the empty
 // range for copies that substitute their own material, such as ghosts.
 material.visible=false;
 g.setDrawRange(0,0);
 let shown=null;
 mesh.userData.set=text=>{
  material.visible=!!text;
  g.setDrawRange(0,text?12:0);
  if(!text||text===shown)return;
  shown=text;drawPlate(canvas.getContext('2d'),text,canvas.width,canvas.height);texture.needsUpdate=true;
 };
 return mesh;
}

// The body's blue part also carries badges and the plates' EU band: mark the
// two front and two rear calipers (large pieces low outboard by the hubs) and
// colour them through vertex colours.
export function caliperMask(geometry){
 const p=geometry.attributes.position,n=p.count,parent=new Int32Array(n).map((_,i)=>i);
 const find=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
 const weld=new Map();
 for(let i=0;i<n;i++){const k=Math.round(p.getX(i)*500)+'_'+Math.round(p.getY(i)*500)+'_'+Math.round(p.getZ(i)*500);
  if(weld.has(k))parent[find(i)]=find(weld.get(k));else weld.set(k,i);}
 const index=geometry.index;
 if(index)for(let t=0;t<index.count;t+=3){const a=find(index.getX(t));parent[find(index.getX(t+1))]=a;parent[find(index.getX(t+2))]=a;}
 const size=new Map();
 for(let i=0;i<n;i++){const r=find(i);size.set(r,(size.get(r)??0)+1);}
 const mask=new Uint8Array(n);
 for(let i=0;i<n;i++){
  const x=p.getX(i),y=p.getY(i),z=Math.abs(p.getZ(i));
  const hub=(x>1&&x<1.2)||(x<-.95&&x>-1.45&&Math.abs(x+1.205)>.09);
  // The M stripe blocks on each caliper keep their colours.
  mask[i]=hub&&z>.8&&y<.45&&size.get(find(i))>=100?1:0;
 }
 return mask;
}

// Install on the player's car once, after play.js set up its materials and
// before damage, lamps and the ghost copies (they keep the same materials).
// Returns {look, apply(look), dress(copy, look), wheels(handle)}.
export function carLook(shell,{windscreen}={}){
 const body=shell.getObjectByName('Body');
 const paint=new Set(),stripes=liveryUniforms();
 shell.parent.traverse(o=>{
  if(!o.isMesh)return;
  for(const m of [o.material].flat()){
   if(m?.name==='Z4_CarbonBlack')paint.add(m);
  }
 });
 // After Tools/lamps.js set the paint's shader hook; damage and the title chain after this.
 for(const m of paint)liveryShader(m,stripes);
 // Calipers: the body's own blue mesh gets its own material with vertex colours.
 let calipers=null;
 body.traverse(o=>{
  if(calipers||!o.isMesh||o.material?.name!=='Z4_Blue')return;
  const mask=caliperMask(o.geometry);
  if(!mask.some(Boolean))return;
  const blue=o.material.color.clone(),material=o.material.clone();
  material.vertexColors=true;material.color.setRGB(1,1,1);
  const color=new T.BufferAttribute(new Float32Array(mask.length*3),3);
  o.geometry.setAttribute('color',color);
  o.material=material;
  calipers={mesh:o,mask,blue,source:o.geometry};
 });
 const plate=plateMesh();
 shell.add(plate);
 let wheelBatch=null,detail=null;
 const exterior={opacity:windscreen?.opacity??.32};
 const state={look:{...DEFAULT_LOOK}};

 function paintCalipers(attribute,mask,blue,look){
  const c=find('calipers',look.calipers).color;
  for(let i=0;i<mask.length;i++){const k=mask[i]?c:blue;attribute.setXYZ(i,k.r,k.g,k.b);}
  attribute.needsUpdate=true;
 }
 function apply(look){
  look=cleanLook(look);
  state.look=look;
  for(const m of paint)setPaint(m,look);
  wheelBatch?.refresh(option(look));
  // Damage (Tools/damage.js) gives the body its own geometry: read it now.
  if(calipers)paintCalipers(calipers.mesh.geometry.attributes.color,calipers.mask,calipers.blue,look);
  if(windscreen){
   const t=find('tint',look.tint);
   windscreen.color.copy(t.color);exterior.opacity=t.opacity;
   windscreen.userData.exteriorOpacity=t.opacity;
  }
  plate.userData.set(look.plate);
  setLivery(stripes,look);
  return look;
 }
 // A rival's copy (Tools/rooms.js; its body paint is made there): its own
 // rim colour and caliper colours. Returns what to dispose with the copy.
 function dress(copy,look){
  look=cleanLook(look);
  const made=[];
  copy.traverse(o=>{
   if(!o.isMesh)return;
   if(calipers&&(o.geometry===calipers.source||o.userData.garageCalipers)){
    if(!o.userData.garageCalipers){o.geometry=o.geometry.clone();o.userData.garageCalipers=true;made.push(o.geometry);}
    paintCalipers(o.geometry.attributes.color,calipers.mask,calipers.blue,look);
   }
  });
  if(wheelBatch?.dress)made.push(wheelBatch.dress(copy,option(look)));
  if(detail?.dress)made.push(detail.dress(copy)); // its lists by distance (Tools/car-detail.js)
  return made;
 }
 // In a room the player's own car may have to drive the room paint instead.
 function room(entry){
  if(entry&&!entry.own)for(const m of paint)paintRoom(m,entry);
  else{for(const m of paint)setPaint(m,state.look);setLivery(stripes,state.look);}
 }
 return {get look(){return state.look;},apply,dress,room,plate,
  get exteriorOpacity(){return exterior.opacity;},
  // Install after the pristine room and ghost copies have been made.
  set detail(handle){detail=handle;},
  set wheels(handle){wheelBatch=handle;handle?.refresh(option(state.look));}};
}

// ---- Rooms (Tools/rooms.js, Tools/peer-room.js) -------------------------------
// A look on the wire: part ids only, about 90 bytes of JSON.
export function wireLook(look){
 const l=cleanLook(look);
 return {p:l.paint,f:l.finish,w:l.wheels,c:l.calipers,t:l.tint,n:l.plate,l:l.livery,a:l.stripe,b:l.pin,d:l.design};
}
export function readWire(w,rude){
 if(!w||typeof w!=='object'||Array.isArray(w))return null;
 return cleanLook({paint:w.p,finish:w.f,wheels:w.w,calipers:w.c,tint:w.t,plate:typeof w.n==='string'?w.n:'',livery:w.l,stripe:w.a,pin:w.b,design:w.d},rude);
}
// Each driver's car in a room, by id. Roster order (the host, then drivers
// in the order they joined) decides: a driver who sent no look, or whose
// paint an earlier driver already has, drives an unused room paint
// (`palette`: Tools/z4-paints.js ROOM_PAINTS, indexed by the room's paint
// slot) with their own wheels, calipers and plate.
// Every client computes the same answer from the same roster.
// Each entry: {look, paint (id), swatch (the paint's own hex), own}; `look`
// is what the car drives, its paint already the one shown.
export function roomLooks(players,palette,rude){
 const taken=new Set(),out=new Map();
 for(const p of players){
  const l=readWire(p.look,rude),own=!!l&&!taken.has(l.paint);
  if(own)taken.add(l.paint);
  out.set(p.id,{look:l??{...DEFAULT_LOOK},paint:own?l.paint:(palette[p.paint]??palette[0]).id,own});
 }
 // Room slots are distinct from one another, but can coincide with a
 // driver's chosen BMW paint. Keep every non-conflicting slot first.
 const conflicts=[];
 for(const e of out.values())if(!e.own){
  if(taken.has(e.paint))conflicts.push(e);
  else taken.add(e.paint);
 }
 for(const e of conflicts){
  e.paint=(palette.find(c=>!taken.has(c.id))??palette[0]).id;
  taken.add(e.paint);
 }
 for(const e of out.values()){
  if(!e.own)e.look=cleanLook({...e.look,paint:e.paint});
  e.swatch=paintOf(e.look).swatch;
 }
 return out;
}
// Paint a body material for a room entry: the paint it drives (the driver's
// own, or the room's) in that paint's own finish, and the driver's livery.
export function paintRoom(material,entry){
 setPaint(material,entry.look);
 // A rival's livery: its own uniforms on its own paint material.
 setLivery(liveryShader(material,material.userData.livery??liveryUniforms()),entry.look??DEFAULT_LOOK);
}
