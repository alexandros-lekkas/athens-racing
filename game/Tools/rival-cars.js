// Rival cars: up to 16 extra Z4s (race opponents, later traffic) for a fixed
// handful of draw calls, however many are shown.
//
//   const fleet=rivalCars({scene,exterior,quality,T});
//   await fleet.ready;                       // builds the levels of detail
//   fleet.cars[i]                            // 16 slots, written every frame
//   fleet.update(camera,scene.userData.daylight);
//
// Each level of detail is ONE instanced draw: body, trim, lamps, cabin,
// driver, glass and the four wheels merged into one geometry. Per vertex it
// carries its finish (colour, roughness, metalness, clearcoat), whether it
// takes the car's paint, which wheel it belongs to and which lamp it is;
// per instance the paint (instanceColor, and `paintFinish`: the paint's own
// roughness, metalness, clearcoat and reflection, with `paintSpec`, from
// Tools/car-look.js paintFinish, as the player's car draws it) and a `rig` of
// wheel spin, steer, brake and lights. The wheels turn about their hubs in the vertex shader.
// Every car shares one material (no clones per car). Beside the three
// levels: one draw of contact shadows, one draw for every lamp glow and
// headlight pool, and in the sun's shadow passes (Medium and up) one draw
// of the coarsest level. Main pass: at most 6 draws.
//
// Slots are in route coordinates, the reference point of the player's car:
// position (x, z, y), rotation (roll, -yaw, pitch, 'YXZ'), as play.js
// places `car`. steer is the front road-wheel angle, spin the wheel roll.
// bodyPitch and bodyRoll lean the body on its springs over the standing wheels.
// paint is a BMW paint id (Tools/z4-paints.js Z4_PAINTS).
//
// Nothing is built or allocated at import; update() allocates nothing.
import {paintFinish} from './car-look.js';
import {rivalDetails} from './rival-details.js';

const MAX=16;
// Triangle budgets per car and the largest deviation allowed (metres) for
// the body shell, the cabin (interior, windscreen and the driver) and each
// wheel. Far wheels are plain 40-triangle drums.
const LEVELS=[
 {name:'near',body:[15000,.012],cabin:[3000,.025],wheel:[1000,.012],tyre:36},
 {name:'mid',body:[3300,.03],cabin:[1050,.03],wheel:[170,.03],tyre:18},
 {name:'far',body:[800,.12],cabin:[300,.15],wheel:null}
];
// Hidden beyond these distances (metres from the camera), per tier.
const REACH={potato:250,low:350};
const FAR_REACH=600;
const NEAR=26,MID=70,POTATO_MID=35;
// Potato: two cars at most at the mid level, the rest at the cheapest (7 cars about +17k triangles).
// Wider exit than entry, so a car at the boundary does not flicker between levels.
const KEEP=1.12;
// Interior parts drawn in rivals: what shapes the open cockpit from outside.
const CABIN=/^Z4_(Nappa|DashPad|Graphite|Recess|GlossBlack|CarbonBlack|Headliner|RollCover|SwitchPanel|CabinAluminium|Brushed)$/;
const LAMP={Z4_TailCore:1,Z4_Garnet:1,Z4_DayGuide:3,Z4_LED:3};
// The paint's per-vertex finish before a car has a paint (each car's own comes per instance).
const PAINT=[.36,.3,1,1];
const GLASS={tint:[.010,.016,.021],finish:[.05,0,1,1.25]};
// Lamp gains [tail lit, tail unlit, brake, head lit, head unlit, stop strip].
const LAMPS_DAY=[.34,.34,2.3,.55,.55,1.2],LAMPS_DARK=[.95,.18,2.6,2.2,.3,1.2];

export function rivalCars({scene,exterior,quality,T}){
 const cars=Array.from({length:MAX},()=>({visible:false,x:0,y:0,z:0,yaw:0,pitch:0,roll:0,steer:0,spin:0,bodyPitch:0,bodyRoll:0,brake:false,paint:'black-sapphire',lights:true,lod:-1}));
 const info={shown:0,near:0,mid:0,far:0,draws:0,triangles:0};
 const root=new T.Group();
 root.name='Rival cars';
 root.visible=false;
 scene.add(root);
 // ---- per-car state, reused every frame -----------------------------------
 const matrices=Array.from({length:MAX},()=>new T.Matrix4());
 const level=new Int8Array(MAX).fill(-1),distance=new Float32Array(MAX),paint=Array.from({length:MAX},()=>new T.Color());
 const sheen=new Float32Array(5*MAX);   // per car: roughness, metalness, clearcoat, reflection, specular
 const painted=new Array(MAX).fill(null);
 const position=new T.Vector3(),quaternion=new T.Quaternion(),euler=new T.Euler(0,0,0,'YXZ'),unit=new T.Vector3(1,1,1);
 const frustum=new T.Frustum(),viewProjection=new T.Matrix4(),sphere=new T.Sphere(),temp=new T.Matrix4(),point=new T.Vector3(),axis=new T.Vector3();
 const uniforms={rivalHubs:{value:[new T.Vector3(),new T.Vector3(),new T.Vector3(),new T.Vector3()]},rivalLamps:{value:new Float32Array(6)}};
 let built=null,mainCamera=null,filledFor=null,renderer=null,disposed=false,warmed=false,light='day',shadows=false;
 const material=bodyMaterial(T,uniforms);
 const shadeMaterial=new T.MeshBasicMaterial({color:0x000000,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-4});
 shadeMaterial.name='Rival car shade';
 const glowMaterial=lampMaterial(T);
 const casterMaterial=new T.MeshBasicMaterial();
 casterMaterial.name='Rival car shadow caster';
 const meshes=[],extras={shade:null,lamps:null,caster:null};

 // ---- building ---------------------------------------------------------------
 let source=null; // the Body index the levels were built from (Potato's carDetail swaps it)
 async function build(){
  const {MeshoptSimplifier:reduce}=await import('meshoptimizer/simplifier');
  if(reduce.supported)await reduce.ready;
  const yieldToPage=()=>new Promise(r=>setTimeout(r,0));
  const parts=gather(T,exterior,scene);
  source=parts.source;
  await yieldToPage();
  const lists=LEVELS.map(()=>[]);
  // Drawn whole beside the reduced mesh: tyres, arches and, past the near level, plates and badges.
  const details=rivalDetails(Part,parts);
  lists[0].push([details.liners,null],[details.named,null]);lists[1].push([details.liners,null],[details.marks,null]);lists[2].push([details.plates,null]);
  for(const l of [0,1])for(const t of details.tyres(LEVELS[l].tyre))lists[l].push([t,null]);
  // Chain the levels: near from the full mesh, mid from near, far from mid.
  for(const [key,src] of [['body',parts.body],['cabin',parts.cabin],...parts.wheels.map(w=>['wheel',w])]){
   let index=key==='wheel'?details.wheel(src,src.index):src.index;
   const scale=reduce.supported?reduce.getScale(src.position,3):1;
   for(let l=0;l<LEVELS.length;l++){
    const budget=LEVELS[l][key];
    if(!budget){lists[l].push([drum(src),null]);continue;}
    const [target,error]=budget;
    if(l===0&&key==='body')index=details.unplated(index);
    if(l===1&&key==='body')index=details.body(index);
    if(l===1&&key==='cabin')index=details.cabin(index);
    if(reduce.supported&&index.length>3*target){
     index=reduce.simplifyWithAttributes(index,src.position,3,src.weights,6,WEIGHTS,null,3*target,error/scale,['Permissive','Prune'])[0];
     if(src.position.length>90000)await yieldToPage();
    }
    lists[l].push([src,index]);
   }
  }
  const geometries=lists.map(list=>assemble(T,list));
  await yieldToPage();
  return {geometries,lamps:parts.lamps,hubs:parts.hubs,tris:geometries.map(g=>g.index.count/3)};
 }
 function install(next){
  const old=built;
  built=next;
  next.hubs.forEach((h,i)=>uniforms.rivalHubs.value[i].copy(h));
  for(const m of meshes){root.remove(m);}
  meshes.length=0;
  next.geometries.forEach((g,l)=>{
   g.setAttribute('rig',new T.InstancedBufferAttribute(new Float32Array(4*MAX),4).setUsage(T.DynamicDrawUsage));
   g.setAttribute('lean',new T.InstancedBufferAttribute(new Float32Array(2*MAX),2).setUsage(T.DynamicDrawUsage));
   const mesh=new T.InstancedMesh(g,material,MAX);
   mesh.name='Rival cars '+LEVELS[l].name;
   mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
   mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(3*MAX),3).setUsage(T.DynamicDrawUsage);
   g.setAttribute('paintFinish',new T.InstancedBufferAttribute(new Float32Array(4*MAX),4).setUsage(T.DynamicDrawUsage));
   g.setAttribute('paintSpec',new T.InstancedBufferAttribute(new Float32Array(MAX),1).setUsage(T.DynamicDrawUsage));
   mesh.count=0;mesh.visible=false;
   // The far level is the shadow caster itself: on Medium and up its coarse
   // cascade would shade the drawn body, so it takes no sun shadow (past 70 m).
   mesh.receiveShadow=l<2;mesh.castShadow=false;
   mesh.boundingSphere=new T.Sphere();
   meshes.push(mesh);root.add(mesh);
  });
  if(!extras.shade){
   const plane=new T.PlaneGeometry(5.6,2.8).rotateX(-Math.PI/2).translate(0,.005,0); // 2 mm over the road, or it cuts the tyres off flat
   shadeMaterial.map=shadeTexture(T,next.hubs);
   const shade=extras.shade=new T.InstancedMesh(plane,shadeMaterial,MAX);
   shade.name='Rival cars shade';shade.boundingSphere=new T.Sphere();
   shade.instanceMatrix.setUsage(T.DynamicDrawUsage);
   const quad=new T.PlaneGeometry(1,1);
   quad.setAttribute('lamp',new T.InstancedBufferAttribute(new Float32Array(4*5*MAX),4).setUsage(T.DynamicDrawUsage));
   quad.setAttribute('aim',new T.InstancedBufferAttribute(new Float32Array(4*5*MAX),4).setUsage(T.DynamicDrawUsage));
   const lamps=extras.lamps=new T.InstancedMesh(quad,glowMaterial,5*MAX);
   lamps.name='Rival cars lamps';lamps.frustumCulled=false;lamps.renderOrder=2;
   for(const o of [shade,lamps]){o.count=0;o.visible=false;o.castShadow=o.receiveShadow=false;root.add(o);}
  }
  // The coarsest level casts the sun's shadows; drawn only inside shadow passes.
  if(extras.caster)root.remove(extras.caster);
  const caster=extras.caster=new T.InstancedMesh(next.geometries[2],casterMaterial,MAX);
  caster.name='Rival cars shadow';caster.visible=false;caster.castShadow=false;caster.count=0;
  caster.instanceMatrix.setUsage(T.DynamicDrawUsage);caster.boundingSphere=new T.Sphere();
  root.add(caster);
  filledFor=null;
  if(old)for(const g of old.geometries)g.dispose();
 }
 const ready=build().then(install);
 // Potato's carDetail swaps the shell for a lighter index; rebuild from the
 // full one when a higher tier puts it back (carDetail's listener runs first).
 quality.onChange(()=>{
  if(disposed||!built||!source||quality.tier==='potato'||source.geometry.index===source.index)return;
  build().then(next=>{if(!disposed)install(next);});
 });

 // ---- per-pass hooks ---------------------------------------------------------
 // Hidden from the sky probe's cube faces; mirrors take the mid level at most
 // and their own frustum. Installed over whatever hooks already exist.
 const before=scene.onBeforeRender;
 scene.onBeforeRender=function(r,s,camera,target){
  before.call(this,r,s,camera,target);
  if(disposed)return;
  if(!renderer)hook(r);
  if(target?.isWebGLCubeRenderTarget){root.visible=false;return;}
  root.visible=info.shown>0;
  if(root.visible&&camera!==filledFor)fill(camera);
 };
 function hook(r){
  renderer=r;
  const shadowRender=r.shadowMap.render;
  r.shadowMap.render=function(lights,s,camera){
   const caster=extras.caster,on=!disposed&&shadows&&caster&&caster.count>0&&root.visible;
   if(on){caster.visible=caster.castShadow=true;}
   try{return shadowRender.call(this,lights,s,camera);}
   finally{if(on)caster.visible=caster.castShadow=false;}
  };
 }
 // Compile the programs in the background the first time cars are drawn.
 function warm(camera){
  if(warmed||!renderer?.compileAsync)return;
  warmed=true;
  setTimeout(()=>{
   if(disposed)return;
   const shown=[root.visible,...meshes.map(m=>m.visible),extras.shade.visible,extras.lamps.visible];
   root.visible=true;for(const o of [...meshes,extras.shade,extras.lamps])o.visible=true;
   try{renderer.compileAsync(root,camera,scene).catch(()=>{});}catch{}
   root.visible=shown[0];meshes.forEach((m,i)=>m.visible=shown[1+i]);extras.shade.visible=shown[4];extras.lamps.visible=shown[5];
  },0);
 }

 // ---- per frame --------------------------------------------------------------
 function update(camera,daylight){
  if(disposed||!built)return;
  mainCamera=camera;light=daylight||'day';
  camera.updateMatrixWorld();
  const tier=quality.tier,potato=tier==='potato';
  const reach=REACH[tier]??FAR_REACH,nearMax=potato?0:tier==='low'?1:tier==='medium'?2:3,midMax=potato?2:MAX,midRange=potato?POTATO_MID:MID;
  shadows=!potato&&tier!=='low'&&quality.settings?.dynamicShadows!==false;
  const e=camera.matrixWorld.elements,cx=e[12],cy=e[13],cz=e[14];
  const dark=light==='dusk'||light==='night',gains=dark?LAMPS_DARK:LAMPS_DAY;
  uniforms.rivalLamps.value.set(gains);
  if(scene.environment&&material.envMap!==scene.environment){material.envMap=scene.environment;material.needsUpdate=true;}
  material.envMapIntensity=scene.environmentIntensity??1;
  let shown=0;
  for(let i=0;i<MAX;i++){
   const c=cars[i];
   if(!c.visible||!Number.isFinite(c.x+c.y+c.z+c.yaw)){level[i]=-1;continue;}
   const d=Math.hypot(c.x-cx,c.z+.6-cy,c.y-cz);
   if(d>reach){level[i]=-1;continue;}
   position.set(c.x,c.z-.003,c.y); // its tyres are 1 mm short of the ground: 2 mm into the road
   euler.set(c.roll||0,-c.yaw,c.pitch||0,'YXZ');
   matrices[i].compose(position,quaternion.setFromEuler(euler),unit);
   if(painted[i]!==c.paint){
    const v=paintFinish(c.paint);
    paint[i].copy(v.color);sheen.set([v.rough,v.metal,v.coat,v.env,v.spec],5*i);painted[i]=c.paint;
   }
   distance[i]=d;
   const was=level[i];
   let l=d<NEAR*(was===0?KEEP:1)?0:d<midRange*(was===1||was===0?KEEP:1)?1:2;
   if(c.lod>=0&&c.lod<=2)l=c.lod;
   if(l===0&&nearMax===0)l=1;
   level[i]=l;shown++;
  }
  // At most nearMax cars at the near level and (Potato) midMax at mid: the closest ones.
  demote(0,nearMax);
  demote(1,midMax);
  info.shown=shown;
  root.visible=shown>0;
  // Shadow casters: every shown car within the far cascade's reach.
  const caster=extras.caster;
  let n=0;
  if(shadows)for(let i=0;i<MAX;i++){
   if(level[i]<0||distance[i]>160)continue;
   temp.multiplyMatrices(matrices[i],SHRINK(T));
   temp.toArray(caster.instanceMatrix.array,16*n);
   n++;
  }
  caster.count=n;
  if(n){touch(caster.instanceMatrix);bound(caster,3.2,true);}
  filledFor=null;
  fill(camera);
  if(!warmed&&shown)warm(camera);
 }
 function demote(l,limit){
  let count=0;
  for(let i=0;i<MAX;i++)if(level[i]===l)count++;
  while(count>limit){
   let worst=-1;
   for(let i=0;i<MAX;i++)if(level[i]===l&&(worst<0||distance[i]>distance[worst]))worst=i;
   level[worst]=l+1;count--;
  }
 }
 // Write the instances visible from this camera.
 function fill(camera){
  filledFor=camera;
  viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProjection);
  const main=camera===mainCamera,dark=light==='dusk'||light==='night';
  for(let l=0;l<meshes.length;l++)meshes[l].count=0;
  const shade=extras.shade,lamps=extras.lamps,lampData=lamps.geometry.attributes.lamp.array,aimData=lamps.geometry.attributes.aim.array;
  shade.count=0;lamps.count=0;
  let near=0,mid=0,far=0;
  for(let i=0;i<MAX;i++){
   let l=level[i];
   if(l<0)continue;
   const c=cars[i],m=matrices[i],me=m.elements;
   sphere.center.set(me[12],me[13]+.6,me[14]);sphere.radius=2.9;
   const inView=frustum.intersectsSphere(sphere);
   if(inView){
    if(!main&&l===0)l=1;
    const mesh=meshes[l],k=mesh.count++;
    m.toArray(mesh.instanceMatrix.array,16*k);
    paint[i].toArray(mesh.instanceColor.array,3*k);
    mesh.geometry.attributes.paintFinish.array.set(sheen.subarray(5*i,5*i+4),4*k);
    mesh.geometry.attributes.paintSpec.array[k]=sheen[5*i+4];
    const rig=mesh.geometry.attributes.rig.array;
    rig[4*k]=c.spin||0;rig[4*k+1]=c.steer||0;rig[4*k+2]=c.brake?1:0;rig[4*k+3]=c.lights?1:0;
    const lean=mesh.geometry.attributes.lean.array;const still=quality.tier==='potato';lean[2*k]=still?0:c.bodyRoll||0;lean[2*k+1]=still?0:c.bodyPitch||0;
    if(l===0)near++;else if(l===1)mid++;else far++;
    if(distance[i]<150){m.toArray(shade.instanceMatrix.array,16*shade.count);shade.count++;}
   }
   // Lamps: glows at dusk and night (tails also on the brake pedal), and a pool ahead.
   if(!dark)continue;
   const lit=!!c.lights;
   axis.set(me[0],me[1],me[2]);
   for(let s=0;s<2;s++){
    if(lit&&inView)glow(lampData,aimData,lamps.count++,built.lamps.head[s],m,axis,1,0);
    if((lit||c.brake)&&inView)glow(lampData,aimData,lamps.count++,built.lamps.tail[s],m,axis,c.brake?2.6:1,1);
   }
   if(lit&&distance[i]<260){
    point.set(9,.04,0).applyMatrix4(m);
    sphere.center.copy(point);sphere.radius=9;
    if(frustum.intersectsSphere(sphere)){
     const k=lamps.count++;
     lampData[4*k]=point.x;lampData[4*k+1]=point.y;lampData[4*k+2]=point.z;lampData[4*k+3]=1;
     aimData[4*k]=axis.x;aimData[4*k+1]=axis.y;aimData[4*k+2]=axis.z;aimData[4*k+3]=2;
    }
   }
  }
  for(let l=0;l<meshes.length;l++){
   const mesh=meshes[l];
   mesh.visible=mesh.count>0;
   if(!mesh.count)continue;
   touch(mesh.instanceMatrix);touch(mesh.instanceColor);touch(mesh.geometry.attributes.paintFinish);touch(mesh.geometry.attributes.paintSpec);touch(mesh.geometry.attributes.rig);touch(mesh.geometry.attributes.lean);
   bound(mesh,2.9);
  }
  shade.visible=shade.count>0;
  if(shade.count){touch(shade.instanceMatrix);bound(shade,3.2);}
  lamps.visible=lamps.count>0;
  if(lamps.count){touch(lamps.geometry.attributes.lamp);touch(lamps.geometry.attributes.aim);}
  if(main){
   info.near=near;info.mid=mid;info.far=far;
   let draws=0,triangles=0;
   for(let l=0;l<meshes.length;l++)if(meshes[l].count){draws++;triangles+=meshes[l].count*built.tris[l];}
   if(shade.count){draws++;triangles+=2*shade.count;}
   if(lamps.count){draws++;triangles+=2*lamps.count;}
   info.draws=draws;info.triangles=triangles;
  }
 }
 function glow(lampData,aimData,k,at,m,forward,gain,kind){
  point.fromArray(at).applyMatrix4(m);
  lampData[4*k]=point.x;lampData[4*k+1]=point.y;lampData[4*k+2]=point.z;lampData[4*k+3]=gain;
  const sign=kind===1?-1:1;
  aimData[4*k]=sign*forward.x;aimData[4*k+1]=sign*forward.y;aimData[4*k+2]=sign*forward.z;aimData[4*k+3]=kind;
 }
 // A bounding sphere around this mesh's instances (their reference points).
 function bound(mesh,radius,shrunk=false){
  const a=mesh.instanceMatrix.array,b=mesh.boundingSphere;
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
  for(let k=0;k<mesh.count;k++){
   const x=a[16*k+12],y=a[16*k+13],z=a[16*k+14];
   if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;if(z<z0)z0=z;if(z>z1)z1=z;
  }
  b.center.set((x0+x1)/2,(y0+y1)/2+(shrunk?0:.6),(z0+z1)/2);
  b.radius=Math.hypot(x1-x0,y1-y0,z1-z0)/2+radius;
 }
 function hide(){
  for(const c of cars)c.visible=false;
  level.fill(-1);info.shown=info.near=info.mid=info.far=info.draws=info.triangles=0;
  root.visible=false;
  for(const o of [...meshes,extras.shade,extras.lamps,extras.caster])if(o){o.count=0;o.visible=false;}
 }
 function dispose(){
  hide();disposed=true;
  scene.remove(root);
  for(const g of built?.geometries??[])g.dispose();
  extras.shade?.geometry.dispose();extras.lamps?.geometry.dispose();shadeMaterial.map?.dispose();
  for(const m of [material,shadeMaterial,glowMaterial,casterMaterial])m.dispose();
  for(const o of [...meshes,extras.shade,extras.lamps,extras.caster])o?.dispose();
 }
 return {ready,max:MAX,cars,info,update,hide,dispose,root,
  get triangles(){return built?.tris.slice()??null;}};
}

// The whole buffer (at most 80 instances) goes up: update ranges allocate.
function touch(attribute){
 attribute.needsUpdate=true;
}
// The shadow caster sits a little inside the drawn body so the coarse level
// never shades the detailed paint above it.
let shrink=null;
function SHRINK(T){
 return shrink??=new T.Matrix4().makeTranslation(0,.55,0).multiply(new T.Matrix4().makeScale(.96,.96,.96)).multiply(new T.Matrix4().makeTranslation(0,-.55,0));
}

// ---- source geometry -----------------------------------------------------------
// Normal and finish both steer meshoptimizer: a collapse must not swap black
// trim for paint or bend a crease.
const WEIGHTS=[.1,.1,.1,.35,.35,.35];
class Part{
 constructor(){this.n=0;this.size=4096;this.indices=[];this.alloc(4096);}
 alloc(size){
  const grow=(a,k)=>{const b=new Float32Array(size*k);if(a)b.set(a.subarray(0,this.n*k));return b;};
  this.position=grow(this.position,3);this.normal=grow(this.normal,3);this.tint=grow(this.tint,3);
  this.finish=grow(this.finish,4);this.tag=grow(this.tag,4);this.size=size;
 }
 vertex(p,n,tint,finish,tag){
  if(this.n===this.size)this.alloc(this.size*2);
  const i=this.n++;
  this.position.set(p,3*i);this.normal.set(n,3*i);this.tint.set(tint,3*i);this.finish.set(finish,4*i);this.tag.set(tag,4*i);
  return i;
 }
 seal(){
  const n=this.n;
  this.position=this.position.slice(0,3*n);this.normal=this.normal.slice(0,3*n);this.tint=this.tint.slice(0,3*n);
  this.finish=this.finish.slice(0,4*n);this.tag=this.tag.slice(0,4*n);
  this.index=Uint32Array.from(this.indices);this.indices=null;
  // Simplifier attributes: the normal, then the colour as seen (paint as one colour).
  const w=this.weights=new Float32Array(6*n);
  for(let i=0;i<n;i++){
   w[6*i]=this.normal[3*i];w[6*i+1]=this.normal[3*i+1];w[6*i+2]=this.normal[3*i+2];
   const paint=this.tag[4*i]>.5;
   for(let k=0;k<3;k++)w[6*i+3+k]=paint?.6:Math.sqrt(this.tint[3*i+k]);
  }
  return this;
 }
}

// Read the exterior (body and wheels) and, from the player's car in the scene,
// the interior, windscreen and driver figure, all in the body's own frame.
function gather(T,exterior,scene){
 const body=new Part(),cabin=new Part(),wheels=[new Part(),new Part(),new Part(),new Part()];
 const lamps={head:[[0,0,0,0],[0,0,0,0]],tail:[[0,0,0,0],[0,0,0,0]]};
 const p=new T.Vector3(),q=new T.Vector3(),n=new T.Vector3(),normalMatrix=new T.Matrix3(),local=new T.Matrix4(),pa=[0,0,0],na=[0,0,0];
 const relative=(o,top)=>{
  const m=new T.Matrix4();
  for(let a=o;a&&a!==top;a=a.parent)m.premultiply(local.compose(a.position,a.quaternion,a.scale));
  return m;
 };
 const shellBody=exterior.getObjectByName('Body');
 let source=null;
 function add(part,mesh,matrix,wheel,kind){
  const g=mesh.geometry,P=g.attributes.position,N=g.attributes.normal,C=g.attributes.color,I=g.index;
  if(!P||!N)return;
  const mats=Array.isArray(mesh.material)?mesh.material:[mesh.material];
  const groups=g.groups.length?g.groups:[{start:0,count:I?I.count:P.count,materialIndex:0}];
  normalMatrix.getNormalMatrix(matrix);
  const skinned=mesh.isSkinnedMesh;
  for(const group of groups){
   const m=mats[group.materialIndex??0];
   if(!m||m.visible===false)continue;
   const name=m.name||'';
   let tint=[m.color?.r??.5,m.color?.g??.5,m.color?.b??.5],finish=[m.roughness??.6,m.metalness??0,m.clearcoat??0,1],paintFlag=0,lamp=0;
   const clear=name==='Z4_Windscreen';
   if(kind==='driver'){finish=[.8,0,0,.6];}
   else if(name==='Z4_OpticCover')continue;
   else if(clear){tint=GLASS.tint;finish=GLASS.finish;} // clear from behind: the sheet faces outwards only
   else if(kind==='cabin'&&!CABIN.test(name))continue;
   else if(name==='Z4_CarbonBlack'){paintFlag=1;finish=PAINT;}
   else if(kind==='body'){
    lamp=LAMP[name]??0;
    // lamps.js splits the lens: its second group is the high stop light.
    if(name==='Z4_Lens'&&group.materialIndex===1)lamp=2;
   }
   const tag=[paintFlag,wheel+1,lamp,0];
   const map=new Int32Array(P.count).fill(-1);
   const end=Math.min(group.start+group.count,I?I.count:P.count);
   const corners=[];
   for(let k=group.start;k<end;k++){
    const i=I?I.getX(k):k;
    if(map[i]<0){
     if(skinned){
      mesh.getVertexPosition(i,p);
      q.fromBufferAttribute(P,i).addScaledVector(n.fromBufferAttribute(N,i),.01);
      // Skin a point just off the surface for the posed normal.
      const v=mesh.applyBoneTransform(i,q);
      n.subVectors(v,p).normalize();
      p.applyMatrix4(matrix);n.applyMatrix3(normalMatrix).normalize();
     }else{
      p.fromBufferAttribute(P,i).applyMatrix4(matrix);
      n.fromBufferAttribute(N,i).applyMatrix3(normalMatrix).normalize();
     }
     const t=C?[C.getX(i),C.getY(i),C.getZ(i)]:tint;
     if(kind==='driver')tag[3]=[3,1,2][g.attributes._kind?.getX(i)]??0; // skin, shirt, hair (Tools/driver-figure.js)
     map[i]=part.vertex(p.toArray(pa),n.toArray(na),t,finish,tag);
     if(lamp===3||name==='Z4_TailCore'){
      const side=p.z<0?0:1,acc=lamps[lamp===3?'head':'tail'][side];
      acc[0]+=p.x;acc[1]+=p.y;acc[2]+=p.z;acc[3]++;
     }
    }
    corners.push(map[i]);
   }
   // The wind blocker between the hoops is clear glass; opaque it hides the cabin.
   for(let k=0;k<corners.length;k+=3)if(!clear||part.position[3*corners[k]]>-.8)part.indices.push(corners[k],corners[k+1],corners[k+2]);
  }
 }
 shellBody.traverse(o=>{
  if(!o.isMesh)return;
  if(!source&&o.geometry.index)source={geometry:o.geometry,index:o.geometry.index};
  add(body,o,relative(o,shellBody),-1,'body');
 });
 const hubs=[];
 ['FL','FR','RL','RR'].forEach((side,w)=>{
  const wheel=exterior.getObjectByName('Wheel_'+side);
  const hub=wheel?wheel.position.clone():new T.Vector3();
  hubs.push(hub);
  wheel?.traverse(o=>{
   if(!o.isMesh||/ finishes$/.test(o.name))return;
   add(wheels[w],o,relative(o,wheel).premultiply(new T.Matrix4().makeTranslation(hub.x,hub.y,hub.z)),w,'wheel');
  });
 });
 // The player's own cabin, read in place (never changed).
 const interior=scene.getObjectByName('Interior'),shell=interior?.parent,frame=shell?.getObjectByName('Body');
 if(frame){
  shell.updateWorldMatrix(true,true);
  const inverse=frame.matrixWorld.clone().invert();
  const read=(o,kind)=>o?.traverse(x=>{if(x.isMesh)add(cabin,x,inverse.clone().multiply(x.matrixWorld),-1,kind);});
  read(interior,'cabin');
  read(shell.getObjectByName('Windshield'),'glass');
  for(const name of ['DriverFigure','DriverArms']){
   const figure=shell.getObjectByName(name);
   if(figure?.isSkinnedMesh){add(cabin,figure,inverse.clone().multiply(figure.matrixWorld),-1,'driver');}
  }
 }
 const centre=acc=>acc[3]?[acc[0]/acc[3],acc[1]/acc[3],acc[2]/acc[3]]:null;
 const head=lamps.head.map(centre),tail=lamps.tail.map(centre);
 // Fallbacks: Tools/night-light.js puts the lamps at x 1.86 and -2.1.
 const out={head:head.map((h,s)=>h??[1.86,.68,s?.6:-.6]),tail:tail.map((t,s)=>t??[-2.1,.78,s?.6:-.6])};
 return {body:body.seal(),cabin:cabin.seal(),wheels:wheels.map(w=>w.seal()),lamps:out,hubs,source};
}

// A far wheel: a ten-sided drum the size of the tyre, its outer face the
// rim's silver, its tread and inner face the tyre's black.
function drum(src){
 const p=src.position,n=p.length/3,tag=src.tag.subarray(0,4);
 if(!n)return src;
 let hx=0,hy=0,hz=0,z0=Infinity,z1=-Infinity;
 for(let i=0;i<n;i++){hx+=p[3*i];hy+=p[3*i+1];z0=Math.min(z0,p[3*i+2]);z1=Math.max(z1,p[3*i+2]);}
 hx/=n;hy/=n;hz=(z0+z1)/2;
 let r=0;
 for(let i=0;i<n;i++)r=Math.max(r,Math.hypot(p[3*i]-hx,p[3*i+1]-hy));
 const part=new Part(),outer=Math.sign(hz)||1,half=(z1-z0)/2,S=10;
 const tyre=[.012,.013,.015],rim=[.42,.43,.45],rubber=[.64,0,0,1],metal=[.3,.75,0,1];
 const ring=(z,nz,tint,finish,radial)=>{
  const first=part.n;
  for(let k=0;k<S;k++){
   const a=2*Math.PI*k/S,c=Math.cos(a),s=Math.sin(a);
   part.vertex([hx+r*c,hy+r*s,z],radial?[c,s,0]:[0,0,nz],tint,finish,tag);
  }
  return first;
 };
 const side=(z,tint,finish,flip)=>{
  const centre=part.vertex([hx,hy,z],[0,0,Math.sign(z-hz)],tint,finish,tag),first=ring(z,Math.sign(z-hz),tint,finish,false);
  for(let k=0;k<S;k++){const a=first+k,b=first+(k+1)%S;part.indices.push(...(flip?[centre,b,a]:[centre,a,b]));}
 };
 // Faces wind counter-clockwise seen from outside.
 side(hz+outer*half,rim,metal,outer<0);
 side(hz-outer*half,tyre,rubber,outer>0);
 const a=ring(hz-half,0,tyre,rubber,true),b=ring(hz+half,0,tyre,rubber,true);
 for(let k=0;k<S;k++){const j=(k+1)%S;part.indices.push(a+k,a+j,b+k,b+k,a+j,b+j);}
 return part.seal();
}

// One level: the parts' simplified triangles with their vertices compacted.
function assemble(T,list){
 let vertices=0,indices=0;
 list=list.map(([src,index])=>[src,index??src.index]);
 const maps=list.map(([src,index])=>{
  const map=new Int32Array(src.position.length/3).fill(-1);
  for(const i of index)if(map[i]<0)map[i]=vertices++;
  indices+=index.length;
  return map;
 });
 const position=new Float32Array(3*vertices),normal=new Float32Array(3*vertices),tint=new Float32Array(3*vertices),
  finish=new Float32Array(4*vertices),tag=new Float32Array(4*vertices),out=new Uint32Array(indices);
 let o=0;
 list.forEach(([src,index],j)=>{
  const map=maps[j];
  for(let i=0;i<map.length;i++){
   const v=map[i];
   if(v<0)continue;
   position.set(src.position.subarray(3*i,3*i+3),3*v);normal.set(src.normal.subarray(3*i,3*i+3),3*v);
   tint.set(src.tint.subarray(3*i,3*i+3),3*v);finish.set(src.finish.subarray(4*i,4*i+4),4*v);tag.set(src.tag.subarray(4*i,4*i+4),4*v);
  }
  for(const i of index)out[o++]=map[i];
 });
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.BufferAttribute(position,3));
 g.setAttribute('normal',new T.BufferAttribute(normal,3));
 g.setAttribute('tint',new T.BufferAttribute(tint,3));
 g.setAttribute('finish',new T.BufferAttribute(finish,4));
 g.setAttribute('tag',new T.BufferAttribute(tag,4));
 g.setIndex(new T.BufferAttribute(vertices>65535?out:Uint16Array.from(out),1));
 g.computeBoundingSphere();
 return g;
}

// ---- materials -------------------------------------------------------------------
// One physical material for every car and level. Per vertex: colour, finish,
// paint flag, wheel, lamp. Per instance: paint and rig (spin, steer, brake, lights).
function bodyMaterial(T,uniforms){
 const m=new T.MeshPhysicalMaterial({color:0xffffff,roughness:.5,metalness:0,clearcoat:1,clearcoatRoughness:.05});
 m.name='Rival cars';
 m.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader=`attribute vec3 tint;attribute vec4 finish;attribute vec4 tag;attribute vec4 rig;
attribute vec4 paintFinish;attribute float paintSpec;attribute vec2 lean;
uniform vec3 rivalHubs[4];uniform float rivalLamps[6];
flat out vec4 rFinish;flat out vec3 rColor;flat out vec3 rEmit;flat out float rSpec;
`+shader.vertexShader
   .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
  mat3 rTurn=mat3(1.);vec3 rHub=vec3(0.);
  int rWheel=int(tag.y+.5)-1;
  if(rWheel>=0){
   // play.js: wheel.rotation.set(0,-steer,-roll,'YXZ').
   float a=-rig.x,b=rWheel<2?-rig.y:0.;
   mat3 spin=mat3(cos(a),sin(a),0.,-sin(a),cos(a),0.,0.,0.,1.);
   mat3 turn=mat3(cos(b),0.,-sin(b),0.,1.,0.,sin(b),0.,cos(b));
   rTurn=turn*spin;rHub=rivalHubs[rWheel];
  }else if(lean!=vec2(0.)){ // zero on Potato
   // play.js: sprung at .42 m, rotation.set(bodyRoll,0,bodyPitch,'ZXY').
   float a=lean.x,b=lean.y;
   rTurn=mat3(cos(b),sin(b),0.,-sin(b),cos(b),0.,0.,0.,1.)*mat3(1.,0.,0.,0.,cos(a),sin(a),0.,-sin(a),cos(a));
   rHub=vec3(0.,.42,0.);
  }
  objectNormal=rTurn*objectNormal;`)
   .replace('#include <begin_vertex>',`#include <begin_vertex>
  transformed=rTurn*(transformed-rHub)+rHub;
  #ifdef USE_INSTANCING_COLOR
   rColor=mix(tint,instanceColor,tag.x);
  #else
   rColor=tint;
  #endif
  #ifdef USE_INSTANCING_COLOR
  if(tag.w>.5){// Another person in each car: shirt, hair and skin, picked by the car's paint.
   vec3 pick=fract(sin(dot(instanceColor,vec3(127.1,311.7,74.7))*vec3(1.,1.7,2.3)+vec3(0.,2.1,4.4))*437.5853);
   int w=int(tag.w+.5);float k=w==1?pick.x*6.:w==2?pick.y*5.:pick.z*3.;
   rColor*=w==1?(k<1.?vec3(1.):k<2.?vec3(1.7,1.4,1.2):k<3.?vec3(.13,.18,.33):k<4.?vec3(1.15,.45,.27):k<5.?vec3(.55,.5,.33):vec3(.12,.1,.09)):
    w==2?(k<1.?vec3(1.):k<2.?vec3(.5,.55,.6):k<3.?vec3(1.6,1.5,1.4):k<4.?vec3(5.5,8.,11.):vec3(4.2,3.5,2.6)):
    (k<1.?vec3(1.):k<2.?vec3(.7,.64,.6):vec3(1.2,1.3,1.35));
  }
  #endif
  // The paint: the per-car finish of its BMW paint; everything else its own.
  bool rPaint=tag.x>.5;
  rFinish=rPaint?paintFinish:finish;
  rSpec=rPaint?paintSpec:1.;
  int rLamp=int(tag.z+.5);
  float brake=rig.z,lit=rig.w;
  rEmit=vec3(0.);
  if(rLamp==1)rEmit=vec3(1.,.012,.018)*(mix(rivalLamps[1],rivalLamps[0],lit)+brake*rivalLamps[2]);
  else if(rLamp==2)rEmit=vec3(1.,.01,.008)*brake*rivalLamps[5];
  else if(rLamp==3)rEmit=vec3(.9,.95,1.)*mix(rivalLamps[4],rivalLamps[3],lit);`);
  shader.fragmentShader='flat in vec4 rFinish;flat in vec3 rColor;flat in vec3 rEmit;flat in float rSpec;\n'+shader.fragmentShader
   .replace('#include <color_fragment>','#include <color_fragment>\n diffuseColor.rgb=rColor;')
   .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance=rEmit;')
   .replace('#include <envmap_physical_pars_fragment>',T.ShaderChunk.envmap_physical_pars_fragment.replaceAll('envMapIntensity','(envMapIntensity*rFinish.w)'))
   .replace('#include <lights_physical_fragment>',`roughnessFactor=rFinish.x;metalnessFactor=rFinish.y;
  #include <lights_physical_fragment>
  // Specular intensity per paint (car-look.js specularIntensity), at the default IOR.
  material.specularColor=mix(vec3(.04*rSpec),diffuseColor.rgb,metalnessFactor);
  material.specularF90=mix(rSpec,1.,metalnessFactor);
  material.clearcoat=rFinish.z;`);
 };
 m.customProgramCacheKey=()=>'rival-cars-4';
 return m;
}

// Lamp glows (camera-facing, at least a few pixels wide so they read from
// 300 m) and headlight pools on the road, in one additive instanced draw.
function lampMaterial(T){
 const viewport=new T.Vector4();
 const m=new T.ShaderMaterial({
  name:'Rival car lamps',
  uniforms:{viewport:{value:new T.Vector2(1920,1080)}},
  transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4,
  vertexShader:`
   attribute vec4 lamp;attribute vec4 aim;
   uniform vec2 viewport;
   varying vec2 vUv;varying vec3 vTint;varying float vGain;varying float vPool;
   void main(){
    vUv=position.xy*2.;
    int kind=int(aim.w+.5);
    if(kind==2){
     // Pool: a flat ellipse 12 m long on the car's ground plane.
     vec3 f=normalize(aim.xyz),r=normalize(cross(f,vec3(0.,1.,0.)));
     vec3 p=lamp.xyz+f*(position.y*13.)+r*(position.x*7.5);
     gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
     vTint=vec3(1.,.9,.74);vGain=lamp.w;vPool=1.;
     return;
    }
    vPool=0.;
    vec3 toEye=cameraPosition-lamp.xyz;float d=length(toEye);
    vec3 eye=toEye/max(d,1e-3);
    // Head lamps face forward, tails back: fade out side-on.
    float facing=smoothstep(-.15,.45,dot(aim.xyz,eye));
    vec4 c=projectionMatrix*viewMatrix*vec4(lamp.xyz+eye*.3,1.);
    float radius=kind==0?.42:.3;
    float px=radius*projectionMatrix[1][1]*viewport.y*.5/max(c.w,.1);
    float floorPx=kind==0?4.5:3.6;
    // Far lamps keep a few pixels and gain a little so they read at 300 m.
    vGain=lamp.w*facing*(1.+1.5*smoothstep(30.,300.,d));
    px=clamp(px,floorPx,viewport.y*.1);
    c.xy+=position.xy*2.*px*2./viewport*c.w;
    gl_Position=c;
    vTint=kind==0?vec3(1.,.93,.82):vec3(1.,.05,.025);
   }`,
  fragmentShader:`
   varying vec2 vUv;varying vec3 vTint;varying float vGain;varying float vPool;
   void main(){
    float r2=dot(vUv,vUv);
    if(r2>1.)discard;
    float a;
    if(vPool>.5){
     // Brighter near the car, fading out ahead.
     float along=vUv.y*.5+.5;
     a=.24*pow(1.-r2,1.5)*(1.-.55*along);
    }else{
     // A hot core a third of the radius wide and a soft halo; both survive at the minimum size.
     float core=pow(1.-r2,4.),halo=1.-r2;
     a=1.5*core+.3*halo*halo;
    }
    gl_FragColor=vec4(vTint*vGain*a,1.);
   }`
 });
 m.onBeforeRender=renderer=>{
  renderer.getCurrentViewport(viewport);
  m.uniforms.viewport.value.set(Math.max(1,viewport.z),Math.max(1,viewport.w));
 };
 return m;
}

// The player's contact shadow (play.js `shade`), drawn once into a small alpha texture.
function shadeTexture(T,hubs){
 const W=128,H=64,length=5.6,width=2.8,data=new Uint8Array(4*W*H);
 const blobs=[[0,0,2.8,1.28,.82]];
 for(const h of hubs)blobs.push([h.x,h.z,.58,.43,.55],[h.x,h.z,.25,.2,.92]);
 const ramp=(t,a)=>t>=1?0:t<.48?a*(1-.24*t/.48):a*.76*(1-(t-.48)/.52);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  // Plane UV: u along the car (x), v across; rotateX(-90°) maps v=1 to -z.
  const px=((x+.5)/W-.5)*length,pz=-((y+.5)/H-.5)*width;
  let clear=1;
  for(const [bx,bz,rx,rz,a] of blobs){
   const t=Math.hypot((px-bx)/rx,(pz-bz)/rz);
   clear*=1-ramp(t,a);
  }
  data[4*(y*W+x)+3]=Math.round(255*(1-clear));
 }
 const texture=new T.DataTexture(data,W,H);
 texture.magFilter=texture.minFilter=T.LinearFilter;
 texture.needsUpdate=true;
 return texture;
}
