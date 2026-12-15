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
 // the hidden originals. Read that shared gain at uniform upload time.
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

function batch(wheel,probe){
 const parts=wheel.children.slice();
 const gloss=parts.find(o=>o.material?.name==='Z4_GlossBlack')?.material;
 // Leave unfamiliar exports on the original path.
 if(!gloss?.clearcoat||!parts.every(o=>{
  const m=o.material,g=o.geometry;
  return o.isMesh&&o.visible&&!o.children.length&&o.matrix.equals(identity)&&g.index&&g.attributes.normal&&
   m.isMeshPhysicalMaterial&&!m.transparent&&m.side===gloss.side&&!m.map&&!m.vertexColors&&
   !m.emissive.getHex()&&(!m.clearcoat||m===gloss)&&(!m.envMap||m.envMap===probe);
 }))return;
 const geometries=parts.map(({geometry:g,material:m})=>{
  const part=new T.BufferGeometry(),n=g.attributes.position.count;
  part.userData.source=m;
  part.setIndex(g.index);
  part.setAttribute('position',g.attributes.position);
  part.setAttribute('normal',g.attributes.normal);
  const color=new T.BufferAttribute(new Float32Array(3*n),3);
  const finish=new T.BufferAttribute(new Float32Array(4*n),4);
  for(let i=0;i<n;i++){
   color.setXYZ(i,m.color.r,m.color.g,m.color.b);
   finish.setXYZW(i,m.roughness,m.metalness,m.clearcoat,m.envMap?m.envMapIntensity:-1);
  }
  part.setAttribute('color',color);
  part.setAttribute('finish',finish);
  return part;
 });
 const reference=parts.find(o=>o.material.envMap&&o.material.envMapIntensity>0)?.material;
 const merged=mergeGeometries(geometries);
 // Each part's vertex range, to re-read its finish when the garage recolours it.
 let at=0;
 const ranges=geometries.map(g=>{const n=g.attributes.position.count,r={m:g.userData.source,from:at,n};at+=n;return r;});
 const mesh=new T.Mesh(merged,wheelMaterial(gloss,reference));
 mesh.name=wheel.name+' finishes';
 mesh.castShadow=parts[0].castShadow;
 mesh.receiveShadow=parts[0].receiveShadow;
 // Keep the alternate representation separate from the GLB siblings.
 const group=new T.Group();
 group.add(mesh);
 wheel.add(group);
 const set=low=>{
  group.visible=low;
  for(const part of parts)part.visible=!low;
 };
 set.refresh=()=>{
  const {color,finish}=merged.attributes;
  for(const {m,from,n} of ranges)for(let i=from;i<from+n;i++){
   color.setXYZ(i,m.color.r,m.color.g,m.color.b);
   finish.setXYZW(i,m.roughness,m.metalness,m.clearcoat,m.envMap?m.envMapIntensity:-1);
  }
  color.needsUpdate=finish.needsUpdate=true;
 };
 return set;
}
const identity=new T.Matrix4();

export function wheelBatches(wheels,quality,probe){
 // Register both representations before the warmer scans the car. A
 // first switch to Low from a paused run must not compile a new program.
 const batches=wheels.map(w=>batch(w,probe)).filter(Boolean);
 function apply(){
  const low=quality.tier==='low'||quality.tier==='potato';
  for(const set of batches)set(low);
 }
 apply();
 quality.onChange(apply);
 // The garage (Tools/car-look.js) recolours the rims: copy their finishes again.
 return {refresh(){for(const set of batches)set.refresh();}};
}
