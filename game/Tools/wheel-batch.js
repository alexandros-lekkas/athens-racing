import * as T from 'three';
import {tyreAtlas,tyreShader} from './tyre.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// The GLB splits each rigid wheel by finish. All twelve opaque primitives
// share one hub transform. Keep the finish constant across each triangle,
// including the satin spokes' probe intensity and the gloss insert's coat.
function wheelMaterial(gloss,reference,atlas,blur){
 const material=gloss.clone();
 material.name='Wheel finishes';
 material.color.setRGB(1,1,1);
 material.vertexColors=true;
 // Paused relighting scales every explicit probe material, including
 // the rear valance. Read that shared gain at uniform upload time.
 // Gloss still inherits the scene's independent environment intensity.
 const strength=reference?.envMapIntensity;
 const gain={get value(){return strength?reference.envMapIntensity/strength:1;}};
 material.customProgramCacheKey=()=>atlas?'wheel-tread':'wheel-simple';
 material.onBeforeCompile=shader=>{
  shader.uniforms.wheelProbeGain=gain;
  shader.vertexShader='attribute vec4 finish; flat out vec4 wheelFinish;\n'+shader.vertexShader
   .replace('#include <begin_vertex>','#include <begin_vertex>\n wheelFinish=finish;');
  shader.fragmentShader='uniform float wheelProbeGain; flat in vec4 wheelFinish;\n'+shader.fragmentShader
   .replace('#include <envmap_physical_pars_fragment>',T.ShaderChunk.envmap_physical_pars_fragment
    .replaceAll('envMapIntensity','(wheelFinish.w<0. ? envMapIntensity : wheelFinish.w*wheelProbeGain)'))
   .replace('#include <lights_physical_fragment>',`
    roughnessFactor=wheelFinish.x;
    metalnessFactor=wheelFinish.y;
    #include <lights_physical_fragment>
    material.clearcoat=max(0.,wheelFinish.z);`);
  if(atlas)tyreShader(shader,atlas.texture,blur);
 };
 return material;
}

// Bake the finish into the batch, not the GLB materials. An opponent can
// have the same casting in another finish without changing the player.
function merge(parts,w,atlas,axle){
 const geometries=parts.map(({geometry:g,material:m})=>{
  const part=new T.BufferGeometry(),n=g.attributes.position.count;
  part.setIndex(g.index);
  part.setAttribute('position',g.attributes.position);
  part.setAttribute('normal',g.attributes.normal);
  const color=new T.BufferAttribute(new Float32Array(3*n),3);
  const finish=new T.BufferAttribute(new Float32Array(4*n),4);
  const tyre=atlas&&m.name==='Z4_Tire';
  if(atlas)part.setAttribute('uv',tyre?g.attributes.uv:new T.BufferAttribute(new Float32Array(2*n),2));
  const stock=m.name==='Z4_FerricGrey'||m.name==='Z4_FerricFold';
  const turned=m.name==='Z4_DiamondCut';
  const jet=w.design==='799m'&&w.id==='jet-black';
  // The car's own 800 M is modelled on BMW's Bicolour Cerium Grey matt: it
  // draws in the model's own materials. Its Bicolour Jet Black keeps the
  // burnished (turned) faces bright.
  const own=w.design==='standard'&&w.id==='cerium-grey';
  const fold=m.name==='Z4_FerricFold'||(turned&&w.design==='standard'&&w.id!=='bicolour');
  const tint=!own&&(m.name==='Z4_Casting'||(turned&&(jet||fold))||(stock&&w.id!=='ferric-grey'));
  const black=w.design==='799m'||w.id==='bicolour';
  const c=tint?w.color:m.color;
  const gain=tint&&fold?1.4:1;
  const rough=tint?w.rough:m.roughness,metal=tint?w.metal:m.metalness;
  const coat=tint&&black ? .45 : m.clearcoat??0;
  // The original satin deliberately mutes sky reflections. The turned
  // lands and gloss black need the full reflection, especially on the
  // shaded side where the Garage camera starts.
  const polished=(turned&&!tint)||(tint&&black);
  const probe=polished?1.2:stock||turned||tint ? .6 : -1;
  const cut=w.design==='standard'&&m.name==='Z4_DiamondCut';
  for(let i=0;i<n;i++){
   if(tyre){
    atlas.paint(color,i,g.attributes.uv.getY(i));
    finish.setXYZW(i,rough,0,axle==='F'?-1:-2,probe);
    continue;
   }
   if(cut){
    // The far 800 M is one cut face from hub to lip. Near, the lip is cut, the outer spokes
    // only along their edges, and in Jet Black the spokes stay black.
    const p=g.attributes.position,at=Math.hypot(p.getX(i),p.getY(i));
    if(at<.249){
     if(own){const k=at>.15?.7:.12;color.setXYZ(i,c.r*k,c.g*k,c.b*k);}
     else color.setXYZ(i,w.color.r*1.4,w.color.g*1.4,w.color.b*1.4);
     if(own)finish.setXYZW(i,rough,metal,coat,probe);
     else finish.setXYZW(i,w.rough,w.metal,.45,1.2);
     continue;
    }
   }
   color.setXYZ(i,c.r*gain,c.g*gain,c.b*gain);
   finish.setXYZW(i,rough,metal,coat,probe);
  }
  part.setAttribute('color',color);
  part.setAttribute('finish',finish);
  return part;
 });
 return mergeGeometries(geometries);
}

// All designs use the same original hub Object3Ds. Changing rims swaps
// geometry on one mesh per hub, preserving steering, wobble, detachment,
// shadows and the cockpit draw filter. Stock lives in car.glb. The library
// contains left-hand components in the same axes, in metres from the lip.
export function wheelBatches(wheels,quality,library,phantom,data){
 const root=wheels[0].parent.parent;
 const originals=new Map(wheels.filter(h=>h.name.endsWith('L')).map(h=>[h.name,[...h.children]]));
 const stock=name=>originals.get('Wheel_FL').find(o=>o.material.name===name).material;
 const reference=root.getObjectByName('Body').children.find(o=>o.material?.name==='Z4_RearValance');
 const atlas=tyreAtlas(data),gloss=stock('Z4_GlossBlack');
 const material=wheelMaterial(gloss,reference?.material);
 function detailed(car){
  car.blur=new T.Vector2();
  car.material=wheelMaterial(gloss,reference?.material,atlas,car.blur);
  return car;
 }
 const cache=new Map(),cars=new Set();
 function geometry(w,axle,low){
  const key=[w.design,w.id,axle,low].join('/');
  if(cache.has(key))return cache.get(key);
  let g;
  if(!low&&w.design==='standard'){
   // Only replace the rubber. The original barrel and face are already
   // in hub space, the library casing is measured from the lip.
   const parts=originals.get('Wheel_'+axle+'L').filter(o=>o.material.name!=='Z4_Tire');
   const tyre=library.getObjectByName('Tyre19'+axle).children.find(o=>o.material.name==='Z4_Tire');
   const geometry=tyre.geometry.clone().translate(0,0,axle==='F'?-.112:-.125);
   g=merge([...parts,{geometry,material:tyre.material}],w,atlas,axle);
  }else{
   const size=w.design==='798m'?(w.id==='ferric-grey'?'18N':'18'):'19';
   const face=w.design==='standard'?'800':w.design.slice(0,3);
   const parts=['Hub','Face'+face,'Tyre'+size+axle].flatMap(name=>{
    const node=library.getObjectByName(name+(low?'Low':''));
    return node.isMesh?[node]:node.children;
   });
   g=merge(parts,w,low?null:atlas,axle);
   g.translate(0,0,axle==='F'?-.112:-.125);
  }
  g.name=key;
  cache.set(key,g);
  return g;
 }
 function mount(hubs,ghost=false,player=false){
  return hubs.map(h=>{
   const mesh=new T.Mesh(undefined,ghost?h.children[0].material:material);
   mesh.name=h.name+' batch';
   mesh.rotation.y=h.name.endsWith('R')?Math.PI:0;
   mesh.castShadow=mesh.receiveShadow=player;
   h.clear().add(mesh);
   return mesh;
  });
 }
 const player=mount(wheels,false,true);
 const ghost=mount(wheels.map(h=>phantom.getObjectByName(h.name)),true);
 let last=null;
 function fit(car){
  for(const mesh of car.meshes){
   mesh.geometry=geometry(car.w,mesh.parent.name[6],car.low);
   mesh.material=car.low?material:car.material;
  }
 }
 function frame(camera,dt=0,front=0,rear=front,view=''){
  // On Low, a phone, the far wheels do for the chase camera, some 6.8 m away,
  // with a gap between on and off so they can't flicker. The garage shows the near ones, the seat
  // the far ones: from there only the shadow and the mirrors draw them.
  const light=quality.tier==='potato',phone=quality.tier==='low';
  for(const car of cars){
   const low=light||phone&&car===own&&view==='seat'||car.root.position.distanceToSquared(camera.position)>(phone&&!(view==='garage'&&car===own)?car.low?5.4:5.9:16)**2;
   if(car.low!==low){car.low=low;fit(car);}
   if(car===own){
    car.blur.set(T.MathUtils.smoothstep(Math.abs(front),.7,10),T.MathUtils.smoothstep(Math.abs(rear),.7,10));
   }else{
    // Peers transmit station, not wheel speeds. Smooth the packet cadence.
    const speed=dt?car.root.position.distanceTo(car.previous)/dt:0;
    car.previous.copy(car.root.position);
    car.speed=T.MathUtils.damp(car.speed,speed,10,dt);
    car.blur.setScalar(T.MathUtils.smoothstep(car.speed,.7,10));
   }
  }
 }
 const own=detailed({root,meshes:player});
 // Lit and shaded as the rest of the car (Tools/daylight.js dress): a clone loses the mark. Near and
 // far alike, or the wheels change shade where one takes over from the other.
 for(const m of [own.material,material])m.defines={...m.defines,CAR_LIGHT:''};
 cars.add(own);
 // Leaving Potato puts the near wheels on at once, so their shader is prepared
 // with the rest of the change (Tools/quality.js presetSteps), not in the first frame after it.
 quality.onChange?.(()=>{if(last){own.low=quality.tier==='potato';fit(own);}});
 // The far wheels, never shown: the warm-up (Tools/quality.js) finds them here and prepares them for
 // the screen and the mirrors. The start camera comes in from beyond the near wheels' 16 m, and the
 // first door mirror can still draw the far ones.
 const far=new T.Mesh(undefined,material);
 far.name='Far wheels';far.visible=false;far.receiveShadow=true;
 root.add(far);
 // And the near ones: with the camera far off when the warm-up comes by, they are not on the car, and
 // a door mirror was the first to draw them, on a shader built there and then.
 const near=new T.Mesh(undefined,own.material);
 near.name='Near wheels';near.visible=false;near.receiveShadow=true;
 root.add(near);
 return {frame,far,
  refresh(w){
   if(w===last)return;
   last=w;own.w=w;
   own.low=quality.tier==='potato';
   fit(own);
   for(const mesh of ghost)mesh.geometry=geometry(w,mesh.parent.name[6],true);
   far.geometry=geometry(w,'F',true);near.geometry=geometry(w,'F',own.low);
  },
  dress(copy,w){
   const meshes=mount(wheels.map(h=>copy.getObjectByName(h.name)));
   const entry=detailed({root:copy,meshes,w,low:true,previous:copy.position.clone(),speed:0});
   fit(entry);
   cars.add(entry);
   return {dispose(){cars.delete(entry);entry.material.dispose();}};
  }};
}
