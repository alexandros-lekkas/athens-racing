import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// The GLB splits each rigid wheel by finish. All twelve opaque primitives
// share one hub transform. Keep the finish constant across each triangle,
// including the satin spokes' probe intensity and the gloss insert's coat.
function wheelMaterial(gloss,reference){
 const material=gloss.clone();
 material.name='Wheel finishes';
 material.color.setRGB(1,1,1);
 material.vertexColors=true;
 // Paused relighting scales every explicit probe material, including
 // the rear valance. Read that shared gain at uniform upload time.
 // Gloss still inherits the scene's independent environment intensity.
 const strength=reference?.envMapIntensity;
 const gain={get value(){return strength?reference.envMapIntensity/strength:1;}};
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
    material.clearcoat=wheelFinish.z;`);
 };
 return material;
}

// Bake the finish into the batch, not the GLB materials. An opponent can
// have the same casting in another finish without changing the player.
function merge(parts,w){
 const geometries=parts.map(({geometry:g,material:m})=>{
  const part=new T.BufferGeometry(),n=g.attributes.position.count;
  part.setIndex(g.index);
  part.setAttribute('position',g.attributes.position);
  part.setAttribute('normal',g.attributes.normal);
  const color=new T.BufferAttribute(new Float32Array(3*n),3);
  const finish=new T.BufferAttribute(new Float32Array(4*n),4);
  const stock=m.name==='Z4_FerricGrey'||m.name==='Z4_FerricFold';
  const turned=m.name==='Z4_DiamondCut';
  const jet=w.design==='799m'&&w.id==='jet-black';
  const fold=m.name==='Z4_FerricFold'||(turned&&w.design==='standard');
  const tint=m.name==='Z4_Casting'||(turned&&(jet||fold))||(stock&&w.id!=='ferric-grey');
  const c=tint?w.color:m.color;
  const gain=tint&&fold?1.4:1;
  const rough=tint?w.rough:m.roughness,metal=tint?w.metal:m.metalness;
  const coat=tint&&w.design==='799m' ? .45 : m.clearcoat??0;
  // The original ferric satin deliberately mutes sky reflections. The
  // turned lands and gloss black need the full reflection, especially on
  // the shaded side where the Garage camera starts.
  const polished=(turned&&!tint)||(tint&&w.design==='799m')||
   (fold&&w.id==='cerium-grey');
  const probe=polished?1.2:stock||turned||tint ? .6 : -1;
  for(let i=0;i<n;i++){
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
export function wheelBatches(wheels,quality,library,phantom){
 const root=wheels[0].parent.parent;
 const originals=new Map(wheels.filter(h=>h.name.endsWith('L')).map(h=>[h.name,[...h.children]]));
 const stock=name=>originals.get('Wheel_FL').find(o=>o.material.name===name).material;
 const reference=root.getObjectByName('Body').children.find(o=>o.material?.name==='Z4_RearValance');
 const material=wheelMaterial(stock('Z4_GlossBlack'),reference?.material);
 const cache=new Map(),cars=new Set();
 function geometry(w,axle,low){
  const key=[w.design,w.id,axle,low].join('/');
  if(cache.has(key))return cache.get(key);
  let g;
  if(!low&&w.design==='standard'){
   g=merge(originals.get('Wheel_'+axle+'L'),w);
  }else{
   const size=w.design==='798m'?(w.id==='ferric-grey'?'18N':'18'):'19';
   const face=w.design==='standard'?'800':w.design.slice(0,3);
   const parts=['Hub','Face'+face,'Tyre'+size+axle].flatMap(name=>{
    const node=library.getObjectByName(name+(low?'Low':''));
    return node.isMesh?[node]:node.children;
   });
   g=merge(parts,w);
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
 function fit(meshes,w,low){
  for(const mesh of meshes)mesh.geometry=geometry(w,mesh.parent.name[6],low);
 }
 function frame(camera){
  const light=quality.tier==='potato';
  for(const car of cars){
   const low=light||car.root.position.distanceToSquared(camera.position)>16*16;
   if(car.low===low)continue;
   fit(car.meshes,car.w,low);car.low=low;
  }
 }
 const own={root,meshes:player};
 cars.add(own);
 return {frame,
  refresh(w){
   if(w===last)return;
   last=w;own.w=w;
   own.low=quality.tier==='potato';
   fit(player,w,own.low);
   fit(ghost,w,true);
  },
  dress(copy,w){
   const meshes=mount(wheels.map(h=>copy.getObjectByName(h.name)));
   const entry={root:copy,meshes,w,low:true};
   fit(meshes,w,true);
   cars.add(entry);
   return {dispose(){cars.delete(entry);}};
  }};
}
