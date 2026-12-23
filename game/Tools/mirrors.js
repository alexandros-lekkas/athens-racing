import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {night,SKY} from './night-light.js';
import {outputOnly} from './high-output.js';
import {bare} from './bare-sky.js';

// A material can span both flanks of the car or a kilometre of street.
// Keep one draw in the original triangle order, including transparent faces.
// Reject only blocks wholly outside a plane. Cache the index while the same
// blocks are visible, and rebuild bounds on geometry swaps or damage.
// Even a pitching car barely changes the lens in body coordinates.
// Bound the change in signed distance for every vertex by
// |delta constant| + max vertex radius * |delta normal|.
function covered(previous,current,radius){
 for(let i=0;i<6;i++){
  const a=previous.planes[i],b=current.planes[i];
  if(Math.abs(a.constant-b.constant)+radius*a.normal.distanceTo(b.normal)>.006)return false;
 }
 return true;
}

// Enclose the sampled door UVs in a slanted rectangle. The horizontal
// texture flip reverses the lens tilt. Include a texel at the smallest
// tier for bilinear filtering. Only the cull changes, never the projection
// used to draw. The shear is a fit, extrema over the actual UVs are exact.
function doorBounds(uv,sign){
 const shear=-.12*sign;
 const box=new T.Box2(),point=new T.Vector2();
 for(let i=0;i<uv.count;i++){
  const y=2*uv.getY(i)-1;
  box.expandByPoint(point.set(1-2*uv.getX(i)+shear*y,y));
 }
 box.expandByVector(point.set(2/144+Math.abs(shear)*2/72,2/72));
 const centre=box.getCenter(point),size=box.getSize(new T.Vector2());
 const x=2/size.x,y=2/size.y;
 return new T.Matrix4().set(x,x*shear,0,-x*centre.x, 0,y,0,-y*centre.y, 0,0,1,0, 0,0,0,1);
}

// The world moves past the glass between two passes, so its lists also take
// in what is just outside: a fifth wider and 15 m larger all round. They are
// sent again only when a block is missing or most have gone out of view.
const BESIDE=new T.Matrix4().makeScale(1/1.2,1/1.2,1);

// A glass's own list has room for half as much again as it holds, not for the
// whole mesh: a list is sent in full when it is made, and three glasses over the
// town and the shore sent a megabyte more in the 3-2-1 than they drew.
const list=(index,n)=>new T.BufferAttribute(new index.array.constructor(Math.min(index.count,Math.max(96,Math.ceil(n/2)*3))),1);
function mirrorBlocks(stride,rigid=false){
 const boxes=[],point=new T.Vector3(),clip=new T.Matrix4(),planes=new T.Frustum();
 const views=new Map();
 let source,positions,version,indexVersion,radius;
 return (mesh,camera,key)=>{
  const g=mesh.geometry,index=g.index,p=g.attributes.position;
  if(!index||g.drawRange.start!==0||g.drawRange.count!==Infinity||Array.isArray(mesh.material))return;
  if(source!==index||positions!==p||version!==p.version||indexVersion!==index.version){
   source=index;positions=p;version=p.version;indexVersion=index.version;
   radius=0;
   boxes.length=Math.ceil(index.count/stride);
   for(let i=0;i<boxes.length;i++){
    const box=boxes[i]??=new T.Box3();
    box.makeEmpty();
    const end=Math.min((i+1)*stride,index.count);
    for(let j=i*stride;j<end;j++){
     box.expandByPoint(point.fromBufferAttribute(p,index.getX(j)));
     if(rigid)radius=Math.max(radius,point.lengthSq());
    }
    box.expandByScalar(rigid ? .008 : .01);
   }
   radius=Math.sqrt(radius);
   for(const v of views.values())v.valid=false;
  }
  clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
  if(rigid)clip.premultiply(key.bounds);
  planes.setFromProjectionMatrix(clip);
  let v=views.get(key);
  if(!v||v.total!==index.count||v.index.array.constructor!==index.array.constructor){
   v={total:index.count,mask:new Uint8Array(boxes.length),index:list(index,0)};
   views.set(key,v);
  }
  if(rigid&&v.valid&&covered(v.planes,planes,radius)){
   if(v.count===index.count)return;
   g.setIndex(v.index);
   g.setDrawRange(0,v.count);
   return index;
  }
  if(rigid)(v.planes??=new T.Frustum()).copy(planes);
  if(!rigid){
   let need=0,missing=!v.valid;
   for(let i=0;i<boxes.length;i++)if(planes.intersectsBox(boxes[i])){need++;if(!v.mask[i])missing=true;}
   // Nothing in the glass: an empty list, and the next block seen sends a new one.
   if(!need){g.setIndex(v.index);g.setDrawRange(0,0);return index;}
   if(!missing&&need>=v.need*.6-4){
    if(v.count===index.count)return;
    g.setIndex(v.index);
    g.setDrawRange(0,v.count);
    return index;
   }
   v.need=need;
   planes.setFromProjectionMatrix(clip.premultiply(BESIDE));
   for(const plane of planes.planes)plane.constant+=15;
  }
  let changed=!v.valid;
  for(let i=0;i<boxes.length;i++){
   let keep=planes.intersectsBox(boxes[i])?1:0;
   // Long diagonals can straddle the box while every triangle misses
   // the glass. Refine the cached body mask only when its pose changes.
   if(keep&&rigid){
    keep=0;
    const end=Math.min((i+1)*stride,index.count);
    triangles:for(let j=i*stride;j<end;j+=3){
     for(const plane of planes.planes){
      if(plane.distanceToPoint(point.fromBufferAttribute(p,index.getX(j)))<-.008&&
         plane.distanceToPoint(point.fromBufferAttribute(p,index.getX(j+1)))<-.008&&
         plane.distanceToPoint(point.fromBufferAttribute(p,index.getX(j+2)))<-.008)continue triangles;
     }
     keep=1;break;
    }
   }
   if(v.mask[i]!==keep){v.mask[i]=keep;changed=true;}
  }
  if(changed){
   let n=0;
   for(let i=0;i<boxes.length;i++)if(v.mask[i])n+=Math.min((i+1)*stride,index.count)-i*stride;
   v.count=n;v.valid=true;
   // Everything is in the glass: the mesh's own list does.
   if(n===index.count)return;
   if(n>v.index.count)v.index=list(index,n);
   n=0;
   for(let i=0;i<boxes.length;i++){
    if(!v.mask[i])continue;
    const end=Math.min((i+1)*stride,index.count);
    for(let j=i*stride;j<end;j++)v.index.array[n++]=index.array[j];
   }
   if(n){
    v.index.clearUpdateRanges();
    v.index.addUpdateRange(0,n);
    v.index.needsUpdate=true;
   }
  }
  if(v.count===index.count)return;
  g.setIndex(v.index);
  g.setDrawRange(0,v.count);
  return index;
 };
}

function flankRanges(shell){
 const parts=[];
 for(const name of ['Body','Windshield'])shell.getObjectByName(name)?.traverse(mesh=>{
  if(mesh.isMesh&&!mesh.isSkinnedMesh&&!mesh.isInstancedMesh)
   parts.push({mesh,trim:mirrorBlocks(3*8,true)});
 });
 function trim(view,side){
  view.updateMatrixWorld();
  for(const part of parts){
   const {mesh}=part;
   if(!mesh.visible)continue;
   mesh.updateWorldMatrix(true,false);
   part.index=part.trim(mesh,view,side);
   if(part.index&&!mesh.geometry.drawRange.count)mesh.visible=false;
  }
 }
 function restore(){
  for(const part of parts){
   if(!part.index)continue;
   part.mesh.visible=true;
   part.mesh.geometry.setIndex(part.index).setDrawRange(0,Infinity);
   part.index=null;
  }
 }
 return {trim,restore};
}

// The static horizon strips share one opaque material and stay enabled
// at every tier. Submit them once per lens, with the usual block trim.
// Borrow the first mesh only while projecting a populated mirror view.
function ridgeBatch(scene){
 const strips=[];
 scene.traverse(o=>{
  if(o.isMesh&&/^Distant_ridge[0-9]*$/.test(o.name))strips.push(o);
 });
 const first=strips[0];
 if(strips.length<2||first.material.transparent||strips.some(o=>
    o.parent!==first.parent||o.material!==first.material||!o.geometry.index||
    !(o.geometry.attributes.position.array instanceof Float32Array)))return;
 const inverse=first.matrixWorld.clone().invert();
 const merged=mergeGeometries(strips.map(o=>o.geometry.clone().applyMatrix4(
  new T.Matrix4().multiplyMatrices(inverse,o.matrixWorld))));
 if(!merged)return;
 const original=first.geometry;
 return {
  begin(){
   if(!strips.every(o=>o.visible))return;
   first.geometry=merged;
   for(let i=1;i<strips.length;i++)strips[i].visible=false;
  },
  end(){
   if(first.geometry!==merged)return;
   first.geometry=original;
   for(let i=1;i<strips.length;i++)strips[i].visible=true;
  }
 };
}

// StreetLOD selects the source index during scene projection. Wait until
// the draw to trim it, then restore it before the next pass or collision.
// Long static batches also cross several frustum planes. Only use ordinary
// indexed meshes whose vertex shaders preserve position. Keep instanced
// and multi-draw LOD selection with their respective renderers.
function worldRanges(scene,textures){
 const batches=/^(Distant_ridge|Street (furniture|paint) |Riviera buildings massing$|Mainland$|Course (asphalt|kerbs|edges|markings|signs|mouths and lay-bys) |Shore_(Limestone_Rocks|Terrain_Ground)$)/;
 scene.traverse(mesh=>{
  if(!mesh.isMesh||mesh.isInstancedMesh||mesh.isBatchedMesh||!batches.test(mesh.name))return;
  const byLOD=new WeakMap(),before=mesh.onBeforeRender,after=mesh.onAfterRender;
  let index;
  mesh.onBeforeRender=function(r,s,camera,...args){
   before.call(this,r,s,camera,...args);
   const texture=r.getRenderTarget()?.texture;
   if(!textures.has(texture)||!mesh.geometry.index)return;
   const source=mesh.geometry.index;
   let trim=byLOD.get(source);
   if(!trim)byLOD.set(source,trim=mirrorBlocks(source.count<3000?3*8:3*32));
   index=trim(mesh,camera,texture);
  };
  mesh.onAfterRender=function(...args){
   if(index){
    mesh.geometry.setIndex(index).setDrawRange(0,Infinity);
    index=null;
   }
   after.apply(this,args);
  };
 });
}

// play.js builds the rigid ghost after the door lenses, before it primes
// the targets. All five parts share one flat translucent material. Batch
// their positions and indices for the mirrors, retaining Three's per-mesh
// frustum tests and back-to-front sorting. Main and probe keep the original.
function batchMirrorGhost(scene){
 const ghost=scene.children.find(o=>o.isGroup&&o.children.some(c=>c.name==='Body')&&
  o.children.some(c=>c.name==='Wheel_FL'));
 if(!ghost)return;
 const parts=ghost.children.slice(),meshes=[],rims=[];
 // One low wheel batch per corner. Reserve enough for every casting so
 // a later Garage choice can replace just those four ranges.
 const capacity=3100*3;
 const wheel=o=>o.parent.name.startsWith('Wheel_');
 let vertices=0,indices=0;
 ghost.traverse(o=>{
  if(!o.isMesh)return;
  meshes.push(o);
  vertices+=wheel(o)?capacity:o.geometry.attributes.position.count;
  indices+=wheel(o)?capacity:o.geometry.index?.count??0;
 });
 const material=meshes[0]?.material;
 if(!material?.isMeshBasicMaterial||!material.transparent||material.map||material.vertexColors||
    meshes.some(m=>m.material!==material||!m.geometry.index))return ghost;
 const batch=new T.BatchedMesh(meshes.length,vertices,indices,material.clone());
 batch.name='Mirror ghost';
 ghost.updateWorldMatrix(true,true);
 const inverse=ghost.matrixWorld.clone().invert(),local=new T.Matrix4();
 for(const mesh of meshes){
  const g=new T.BufferGeometry();
  g.setAttribute('position',mesh.geometry.attributes.position);
  g.setIndex(mesh.geometry.index);
  const room=wheel(mesh)?capacity:undefined;
  const slot=batch.addGeometry(g,room,room),id=batch.addInstance(slot);
  if(room)rims.push({mesh,slot,id,geometry:mesh.geometry});
  batch.setMatrixAt(id,local.multiplyMatrices(inverse,mesh.matrixWorld));
 }
 batch.visible=false;
 ghost.add(batch);
 let swapped=false;
 const before=scene.onBeforeRender,after=scene.onAfterRender;
 scene.onBeforeRender=function(r,s,camera,target){
  before.call(this,r,s,camera,target);
  if(target&&!target.isWebGLCubeRenderTarget&&ghost.visible&&parts.every(p=>p.visible)){
   inverse.copy(ghost.matrixWorld).invert();
   for(const rim of rims){
    const {mesh,slot,id}=rim;
    if(mesh.geometry!==rim.geometry){
     rim.geometry=mesh.geometry;
     batch.setGeometryAt(slot,mesh.geometry);
    }
    batch.setMatrixAt(id,local.multiplyMatrices(inverse,mesh.matrixWorld));
   }
   for(const p of parts)p.visible=false;
   batch.visible=swapped=true;
  }
 };
 scene.onAfterRender=function(r,s,camera){
  if(swapped){
   batch.visible=swapped=false;
   for(const p of parts)p.visible=true;
  }
  after.call(this,r,s,camera);
 };
 return ghost;
}

// The title probe is available before the shader warmer releases mirror
// passes. Project it through the same flipped frusta until each lens has
// its own view. No extra scene pass, texture allocation or shadow update.
function probeGlass(){
 // Raw keeps light counts and shadow settings out of the program key.
 // This material only draws to the display. Apply the same patched ACES and sRGB transfer as Basic
 // once, after mixing the two scene-linear sources.
 return new T.RawShaderMaterial({
  glslVersion:T.GLSL3,
  name:'Mirror probe',toneMapped:false,
  uniforms:{haze:{value:new T.Vector4()},
   night:{value:outputOnly},sky:{value:null},reflection:{value:null},blend:{value:0},rays:{value:new T.Matrix3()}},
  vertexShader:`
   precision highp float;
   in vec3 position;
   in vec2 uv;
   uniform mat4 projectionMatrix,modelViewMatrix;
   uniform mat3 rays;
   out vec2 lensUV;
   out vec3 ray;
   void main(){
    lensUV=vec2(1.-uv.x,uv.y);
    ray=rays*vec3(1.-2.*uv.x,2.*uv.y-1.,1.);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   precision highp float;
   out vec4 pixel;
   #define gl_FragColor pixel
   #define TONE_MAPPING
   #define toneMapping ACESFilmicToneMapping
   #include <tonemapping_pars_fragment>
   #include <colorspace_pars_fragment>
   uniform vec4 haze;
   uniform samplerCube sky;
   uniform sampler2D reflection;
   uniform float blend;
   in vec2 lensUV;
   in vec3 ray;
   void main(){
    vec3 color=texture(sky,ray).rgb;
    // A paused manual draw can precede recapture. Keep only a
    // silhouette for that draw. Bound radiance by the current atmosphere
    // so old sunlight cannot blow out under the new exposure.
    if(haze.w>0.){
     float y=dot(color,vec3(.2126,.7152,.0722));
     color=haze.rgb*(.25+2.6*y/(y+.22));
    }
    if(blend>0.)color=mix(color,texture(reflection,lensUV).rgb,blend);
    gl_FragColor=vec4(color,1.);
    #include <tonemapping_fragment>
    pixel=sRGBTransferOETF(pixel);
   }`
 });
}

// play.js adds the rear lens after sideMirrors, before target discovery.
// Discovery renders with the car and world hidden. Only a later, populated
// pass can replace the probe, independently for each of the three lenses.
function guardGlass(shell,scene,sides,main,renderer){
 const rear=shell.children.find(o=>o.geometry?.type==='CircleGeometry'&&o.material?.map?.isRenderTargetTexture);
 if(!rear)return;
 const targets=new Set([rear.material.map,...sides.map(side=>side.target.texture)]);
 const ridges=ridgeBatch(scene);
 worldRanges(scene,targets);
 const car=shell.parent?.parent??shell;
 const lenses=[{glass:rear,frame:car,direction:new T.Vector3(-10.83,-.66,0),height:Math.tan(23*Math.PI/360),aspect:4},
  ...sides.map(({glass,aim})=>({glass,frame:shell,direction:aim.clone().sub(glass.position),height:Math.tan(24*Math.PI/360),aspect:2}))];
 for(const lens of lenses){
  lens.live=lens.glass.material;
  // Discovery precedes allocation of all three targets. Match the cube's
  // linear half floats: RGBA8 rounds moonlit values below .5/255 to black
  // before the main view can apply night exposure, and clips bright lamps.
  lens.live.map.type=T.HalfFloatType;
  lens.live.map.colorSpace=T.LinearSRGBColorSpace;
  lens.preview=probeGlass();
  // Only dissolve a probe the driver actually saw. A freshly filled
  // offscreen lens can go straight to live when it enters the frame.
  lens.fade=0;
  lens.preview.onBeforeRender=()=>{lens.fade=lens.live.visible?lens.fade-1:3;};
  lens.origin=new T.Vector3();
  lens.heading=new T.Vector3();
  lens.invalidate=()=>{lens.live.visible=false;};
  lens.invalidate();
 }
 // Submit once during target discovery, before the title compiles. The
 // three lenses have separate uniforms but share this one program.
 renderer.compile?.(new T.Mesh(rear.geometry,lenses[0].preview),main,scene);
 const forward=new T.Vector3(),right=new T.Vector3(),up=new T.Vector3(),position=new T.Vector3();
 const heading=new T.Vector3();
 const before=scene.onBeforeRender,after=scene.onAfterRender;
 // A relight can leave the very same cube object bound. Its contents
 // are current only after an actual capture, independent of warm-up.
 // The rolling refresh writes into the same texture. Keep its identity
 // across paused draws even when environment is null (recapture pending).
 let captured,light,fogGreen,intensity;
 const paint=new Map();
 let showing=false,stale=false;
 scene.onBeforeRender=function(r,s,camera,target){
  before.call(this,r,s,camera,target);
  if(targets.has(target?.texture))ridges?.begin();
  // Full captures after a relight precede the usual main-camera lamp
  // update. Select the pools at the car before the first face, otherwise
  // cold glass sees unlit asphalt (or the preceding preset's lamps).
  if(target?.isWebGLCubeRenderTarget&&bare(scene)&&r.getActiveCubeFace()===0)
   scene.userData.lightCycle?.lamps.update(car,car,false);
  // Exclude the warmer's one-pixel uploads and all offscreen passes.
  if(target||camera!==main||r.getScissorTest?.())return;
  if(!rear.visible){
   for(const lens of lenses)lens.fade=0;
   return;
  }
  showing=true;
  const cube=scene.environment??captured;
  stale=!scene.environment?.isCubeTexture||cube===captured&&light!==scene.userData.daylight;
  if(stale&&captured&&scene.fog){
   // A manual draw bypasses the frame loop. Keep the environment variant
   // of the cabin shaders, but attenuate old daylight to the new fog level.
   // Clearcoat binds the probe directly, bypassing environmentIntensity.
   scene.environment=captured;
   intensity=scene.environmentIntensity;
   const gain=fogGreen>0?Math.min(1,scene.fog.color.g/fogGreen):1;
   scene.environmentIntensity*=gain;
   car.traverse(o=>{
    const m=o.material;
    if(m?.envMap!==captured||paint.has(m))return;
    paint.set(m,m.envMapIntensity);
    m.envMapIntensity*=gain;
   });
   scene.userData.lightCycle?.lamps.update(car,car,false);
  }
  position.setFromMatrixPosition(car.matrixWorld);
  heading.setFromMatrixColumn(car.matrixWorld,0).normalize();
  for(const lens of lenses){
   const {glass,live,preview,direction,frame,height,aspect}=lens;
   // An offscreen door can be skipped for an entire bend. Reject old
   // poses (30 m or 30 degrees) and the previous lighting preset.
   if(!glass.visible||lens.light!==scene.userData.daylight||
      lens.origin.distanceToSquared(position)>30*30||lens.heading.dot(heading)<.866)lens.invalidate();
   if((live.visible&&!lens.fade)||(stale&&!scene.fog))continue;
   const haze=preview.uniforms.haze.value;
   if(stale){
    const {r,g,b}=scene.fog.color;
    const scale=scene.userData.daylight==='night'?2:1;
    haze.set(r*scale,g*scale,b*scale,1);
   }else haze.w=0;
   // Basic uses the shared rod response before ACES. Keep the packed
   // scale-only block when the grade is inactive.
   preview.uniforms.night.value=night[SKY+5].x>0?night:outputOnly;
   preview.uniforms.reflection.value=live.visible?live.map:null;
   preview.uniforms.blend.value=live.visible?1-lens.fade*.25:0;
   forward.copy(direction).transformDirection(frame.matrixWorld);
   right.crossVectors(forward,camera.up).normalize();
   up.crossVectors(right,forward);
   right.multiplyScalar(height*aspect);
   up.multiplyScalar(height);
   preview.uniforms.rays.value.set(right.x,up.x,forward.x,right.y,up.y,forward.y,right.z,up.z,forward.z);
   preview.uniforms.sky.value=cube?.isCubeTexture?cube:null;
   glass.material=preview;
   glass.visible=true;
  }
 };
 scene.onAfterRender=function(r,s,camera){
  after.call(this,r,s,camera);
  const target=r.getRenderTarget();
  if(targets.has(target?.texture))ridges?.end();
  if(target?.isWebGLCubeRenderTarget&&bare(scene)&&r.getActiveCubeFace()===5){
   captured=target.texture;
   light=scene.userData.daylight;
   fogGreen=scene.fog?.color.g;
  }
  if(showing&&camera===main){
   // Ask the normal frame loop to capture before its next main view.
   if(intensity!==undefined){
    scene.environmentIntensity=intensity;
    intensity=undefined;
    for(const [m,value] of paint)m.envMapIntensity=value;
    paint.clear();
   }
   if(stale&&scene.environment?.isCubeTexture)scene.environment=null;
   showing=false;
   for(const lens of lenses){
    lens.glass.material=lens.live;
    if(lens.glass!==rear&&!lens.live.visible)lens.glass.visible=false;
   }
  }
  if(!target||target.isWebGLCubeRenderTarget)return;
  for(const lens of lenses){
   if(target.texture!==lens.live.map)continue;
   if(lens.glass!==rear&&!car.visible)return;
   lens.light=scene.userData.daylight;
   lens.origin.setFromMatrixPosition(car.matrixWorld);
   lens.heading.setFromMatrixColumn(car.matrixWorld,0).normalize();
   lens.live.visible=true;
   // setSize keeps the texture object but drops the backing store.
   target.addEventListener('dispose',lens.invalidate);
  }
 };
}

// GLB axes in the sprung shell are +X forward, +Y up, +Z passenger side.
// Keep the original polished glass for every exterior view.
export function sideMirrors(shell,renderer,scene,software){
 const ranges=flankRanges(shell);
 const sides=[-1,1].map(sign=>{
  const target=new T.WebGLRenderTarget(192,96);
  target.texture.repeat.x=-1;target.texture.offset.x=1;
  // Art/roadster.py mirror contour. The passenger side turns farther
  // towards the eye. Keep both views 1 mm in front of the static glass.
  const yaw=sign>0 ? .37 : -.2;
  const corner=a=>Math.sign(a)*Math.abs(a)**.48;
  const xyz=[0,0,0],uv=[.5,.44],faces=[];
  for(let i=0;i<40;i++){
   const t=i*Math.PI/20,u=corner(Math.cos(t)),v=corner(Math.sin(t));
   const x=.097*(u-.12*sign*v),y=.052*(v-.14*sign*u*(1+v));
   xyz.push(x,y,0);
   uv.push(.5+x/.214,.44+y/.120);
   faces.push(0,i+1,(i+1)%40+1);
  }
  const lens=new T.BufferGeometry();
  lens.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  lens.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  lens.setIndex(faces);
  const glass=new T.Mesh(lens,new T.MeshBasicMaterial({map:target.texture}));
  glass.position.set(.145-.001*Math.cos(yaw),.986,sign*.884-.001*Math.sin(yaw));
  glass.rotation.y=-Math.PI/2-yaw;
  glass.visible=false;
  shell.add(glass);
  // The inside edge catches the rear quarter, the outside covers the adjacent lane.
  return {glass,target,bounds:doorBounds(lens.attributes.uv,sign),stamp:-Infinity,origin:new T.Vector3(),rotation:new T.Quaternion(),
   aim:new T.Vector3(-10,.25,sign*4.25)};
 });
 const view=new T.PerspectiveCamera(24,2,.08,8000);
 const frustum=new T.Frustum(),matrix=new T.Matrix4(),aim=new T.Vector3();
 let next=0,last=-Infinity,primed=false,ghost;
 // A tier resize can happen while the warmer is holding both doors.
 for(const {target,glass} of sides)target.addEventListener('dispose',()=>{
  glass.visible=false;
  last=-Infinity;
 });
 return (time,driver,camera,movingPreview,elapsed)=>{
  if(!driver){
   for(const side of sides)side.glass.visible=false;
   last=-Infinity;
   return;
  }
  const discovery=!primed;
  if(discovery){
   guardGlass(shell,scene,sides,camera,renderer);
   ghost=batchMirrorGhost(scene);
   primed=true;
  }
  const period=software ? (movingPreview?100:500) : 50;
  if(time<last+period)return;
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  for(const {glass} of sides)glass.updateWorldMatrix(true,false);
  // Discover both targets, then prime only visible glass on entry.
  // On very slow software frames, alternating sides
  // would leave one door a full second behind even at two frames per second.
  // With a probe we can stagger two visible doors on hardware entry.
  // Empty discovery still needs both targets for sizing and warm-up.
  const entering=last===-Infinity;
  const both=discovery || (entering&&(software||!scene.environment?.isCubeTexture)) || (movingPreview&&elapsed>=500);
  for(let i=0;i<2;i++){
   const side=sides[next];next=1-next;
   // The probe covers a turn of the head before the next refresh.
   if(!discovery&&(last!==-Infinity||scene.environment?.isCubeTexture)&&!frustum.intersectsObject(side.glass))continue;
   view.position.setFromMatrixPosition(side.glass.matrixWorld);
   view.lookAt(aim.copy(side.aim).applyMatrix4(shell.matrixWorld));
   // One quiet hardware slot may borrow the last full-resolution frame.
   // Compare to the actual exposure (including suspension), never to the
   // previous sample. At High, .001 rad is about a third of a texel.
   if(!software&&!entering&&!ghost?.visible&&side.glass.visible&&side.glass.material.visible&&
      side.light===scene.userData.daylight&&time>=side.stamp&&time-side.stamp<100&&
      side.origin.distanceToSquared(view.position)<.005**2&&
      Math.abs(side.rotation.dot(view.quaternion))>Math.cos(.001/2))continue;
   for(const other of sides){
    other.shown=other.glass.visible;
    other.glass.visible=false;
   }
   const previous=renderer.getRenderTarget(),shadows=renderer.shadowMap.autoUpdate;
   renderer.shadowMap.autoUpdate=false;
   renderer.setRenderTarget(side.target);
   try{
    ranges.trim(view,side);
    renderer.render(scene,view);
    side.stamp=ghost?.visible?-Infinity:time;
    side.light=scene.userData.daylight;
    side.origin.copy(view.position);
    side.rotation.copy(view.quaternion);
   }finally{
    ranges.restore();
    renderer.setRenderTarget(previous);
    renderer.shadowMap.autoUpdate=shadows;
    for(const other of sides)other.glass.visible=other===side||other.shown;
   }
   if(!both)break;
  }
  last=time;
 };
}
