import * as T from 'three';
import {SKY} from './night-light.js';

// Keep the paint base and direct lamp highlights intact. Recover only the
// existing clearcoat reflection, before Three applies its Fresnel term.
// The horizon luminance sets the gain, with a soft limit for bright signs.
function blackPaint(shader){
 shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_maps>',`
  #include <lights_fragment_maps>
  #if defined( USE_CLEARCOAT ) && defined( USE_ENVMAP ) && defined( NIGHT_BLOCK )
   if(night[${SKY}].x>0.){
    vec3 ray=reflect(-geometryViewDir,geometryClearcoatNormal);
    float elevation=dot(ray,viewMatrix[1].xyz);
    float grazing=1.-smoothstep(.2,.95,dot(geometryViewDir,geometryClearcoatNormal));
    float horizon=dot(night[${SKY+2}].rgb,vec3(.2126,.7152,.0722));
    float level=max3(clearcoatRadiance);
    float gain=.30/(.001+horizon*(1.+18.*horizon)+level*.6);
    clearcoatRadiance*=1.+gain*smoothstep(.04,.40,elevation)*(.75+.25*grazing);
   }
  #endif`);
}

const dark=light=>light==='night'||light==='dusk';

// Sample the crest of the diffuser. One depth-tested draw for both
// lamps, with the projected diameter of a 16 cm pool of scattered light.
function tailGlow(mesh,shell){
 const {position,_guide}=mesh.geometry.attributes;
 const points=[];
 for(let i=0;i<position.count;i++){
  if(_guide.getX(i)<1.8)continue;
  const z=position.getZ(i);
  points.push(position.getX(i)-.021,position.getY(i),z+.014*Math.sign(z));
 }
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(points,3));
 const material=new T.ShaderMaterial({
  uniforms:{gain:{value:0},scale:{value:0}},
  transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  vertexShader:`
   uniform float scale;
   void main(){
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    // Limit the apparent diameter even with a close or telephoto camera.
    gl_PointSize=clamp(scale*projectionMatrix[1][1]/max(2.,gl_Position.w),1.,84.);
   }`,
  fragmentShader:`
   uniform float gain;
   void main(){
    vec2 r=gl_PointCoord*2.-1.;
    float a=max(0.,1.-dot(r,r));
    gl_FragColor=vec4(1.,.035,.018,gain*a*a*a);
   }`
 });
 const glow=new T.Points(geometry,material),size=new T.Vector2();
 glow.userData.mirror=false;
 glow.onBeforeRender=(renderer,scene)=>{
  // Shader warm-up temporarily suspends per-pass culling. Submit no
  // points even if a warm-up target uses the player's own camera.
  const light=scene.userData.daylight;
  geometry.setDrawRange(0,renderer.getRenderTarget()||light==='day'?0:geometry.attributes.position.count);
  material.uniforms.scale.value=.08*renderer.getDrawingBufferSize(size).y;
  const braking=mesh.material.emissiveIntensity>1;
  material.uniforms.gain.value=light==='golden'||light==='sunrise'?(braking?.045:.012):braking?.085:.012;
 };
 shell.add(glow);
}

// The two running light guides have their own finish. The high stop light
// shares its red plastic with reflectors, the lens surround and belt catches.
export function lamps(shell){
 // The recessed pull fades away from the lower lip. Interpolate the
 // moulded depth in car space, independent of camera and door side.
 let pad,hide;
 shell.getObjectByName('Interior').traverse(mesh=>{
  if(mesh.material?.name==='Z4_DashPad')pad=mesh.material;
  if(mesh.material?.name==='Z4_Nappa')hide=mesh.material;
  // Thread close to the leather's own colour (4512, 4473).
  if(mesh.material?.name==='Z4_Stitch')mesh.material.color.setRGB(.085,.078,.069);
  if(mesh.material?.name!=='Z4_PullLight')return;
  mesh.material.onBeforeCompile=shader=>{
   const varying='varying float pocketDepth;\n';
   shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    pocketDepth=abs(position.z);`);
   shader.fragmentShader=varying+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
    #include <emissivemap_fragment>
    float spill=1.-smoothstep(.605,.619,pocketDepth);
    diffuseColor.rgb*=.36*spill;
    totalEmissiveRadiance*=.45*spill*spill;`);
  };
 });
 // Pebbled leather (owner 4506): the grain in finer cells, raised a little so
 // low sun and the sky pick it out. The dash wears it with a matte top layer.
 const smooth=hide?.onBeforeCompile;
 // The sky already tints it blue; the hide itself is a neutral black.
 hide?.color.setRGB(.0215,.0207,.0205);
 const pebble=(shader,depth)=>{
  smooth(shader);
  shader.fragmentShader=shader.fragmentShader.replace('hideUV*2.7','hideUV*7.')
   .replace('#include <normal_fragment_maps>',`
    #include <normal_fragment_maps>
    vec3 hideX=dFdx(-vViewPosition),hideY=dFdy(-vViewPosition);
    vec3 riseX=cross(hideY,normal),riseY=cross(normal,hideX);
    float hideArea=dot(hideX,riseX);
    float hideRise=${depth}*(1.-smoothstep(.012,.03,length(fwidth(hideUV*7.))));
    normal=normalize(abs(hideArea)*normal-hideRise*sign(hideArea)*(dFdx(pore)*riseX+dFdy(pore)*riseY));`);
 };
 if(pad && hide){
  hide.onBeforeCompile=shader=>pebble(shader,'.0002');
  pad.onBeforeCompile=shader=>{
   pebble(shader,'.0004');
   shader.fragmentShader=shader.fragmentShader.replace('.52*pore','.8*pore').replace('#include <metalnessmap_fragment>',`
    #include <metalnessmap_fragment>
    roughnessFactor=min(1.,roughnessFactor+.15);`);
  };
 }
 // The keys share a finish with the climate controls in the GLB. Only
 // the wheel legends switch to neutral ink in direct daylight.
 shell.getObjectByName('Steering').traverse(mesh=>{
  if(mesh.material?.name==='Z4_Nappa'){
   const leather=mesh.material=mesh.material.clone();
   // Worn smooth by hands: blacker than the seats, with a soft sheen (4472).
   leather.color.setRGB(.0125,.012,.0118);leather.roughness=.4;
   leather.onBeforeCompile=shader=>{
    smooth(shader);
    shader.fragmentShader=shader.fragmentShader.replace('hideUV*2.7','hideUV*8.1')
     .replace('.52*pore','.26*pore').replace('.38*pore','.19*pore');
   };
  }
  // Dark thread on the cover and the rim (4472), matt instead of metal.
  if(mesh.material?.name==='Z4_Rotor'){
   const thread=mesh.material=mesh.material.clone();
   thread.color.setRGB(.05,.049,.048);thread.metalness=0;thread.roughness=.75;
  }
  // The badge here is painted under lacquer, calmer than the one on the bonnet.
  if(mesh.material?.name==='Z4_Blue'||mesh.material?.name==='Z4_Enamel'){
   const badge=mesh.material=mesh.material.clone(),blue=badge.name==='Z4_Blue';
   badge.color.setRGB(...(blue?[.03,.10,.42]:[.52,.52,.53]));badge.roughness=.36;
  }
  if(mesh.material?.name!=='Z4_Key'&&mesh.material?.name!=='Z4_WheelKey')return;
  const keys=mesh.material=mesh.material.clone();
  keys.onBeforeCompile=shader=>{
   shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`
    #include <emissivemap_fragment>
    #ifdef AIR_BLOCK
     float daylightInk=smoothstep(.15,.85,air[0].w);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.52,.53,.55),daylightInk);
     totalEmissiveRadiance*=1.-daylightInk;
    #endif`);
  };
 });
 const body=shell.getObjectByName('Body');
 let guides,core,stop,brakeOn;
 body.traverse(mesh=>{
  if(!mesh.isMesh)return;
  if(mesh.material.name==='Z4_OpticCover')mesh.material.depthWrite=false;
  const name=mesh.material.name;
  if(name==='Z4_TailSmoke'||name==='Z4_TailCore'||name==='Z4_Garnet'){
   // The red is not tone mapped, so the sun mirrored in the lens would wash it to white.
   const lens=mesh.material;
   lens.roughness=Math.max(lens.roughness,.6);
   if(lens.isMeshPhysicalMaterial){lens.specularIntensity=.35;lens.clearcoat=Math.min(lens.clearcoat,.12);}
  }
  if(name==='Z4_CarbonBlack'){
   mesh.material.customProgramCacheKey=()=>'Z4_CarbonBlack';
   mesh.material.onBeforeCompile=blackPaint;
  }
  if(name==='Z4_Garnet'||name==='Z4_TailCore'||name==='Z4_DayGuide'){
   const mat=mesh.material=mesh.material.clone();
   // Preserve saturated red through the game's filmic highlight rolloff.
   if(name!=='Z4_DayGuide')mat.toneMapped=false;
   if(name==='Z4_Garnet'){
    guides=mat;
    guides.emissive.setRGB(1,.001,.002);
   }
   if(name==='Z4_TailCore'){
    core=mat;
    core.emissive.setRGB(1,.006,.012);
   }
   // Set the warm crest once per draw. In direct sunlight the lens
   // already reflects the sky, so leave more room for red under braking.
   const crest=name==='Z4_TailCore'?new T.Vector3():null;
   const fullCore=crest&&mat.emissive.clone();
   if(name!=='Z4_DayGuide'){
    mat.onBeforeRender=(renderer,scene)=>{
     const light=scene.userData.daylight,direct=!renderer.getRenderTarget();
     const sun=direct&&(light==='day'||light==='golden'||light==='sunrise');
     if(crest){
      // In daylight the running diffuser alone clips red (.87 × 1.85).
      // Reserve headroom under the reflective cover without adding glow.
      mat.emissive.copy(fullCore);
      if(direct&&light==='day'&&!brakeOn)mat.emissive.multiplyScalar(.4);
      // Smoothstep onset, then added green and blue at the peak.
      if(brakeOn)crest.set(.58,sun?.21:.43,sun?.058:.16);
      else crest.set(.7,sun?.022:.115,sun?.006:.031);
     }
     if(brakeOn)return;
     // Keep the 1.85 running crest below clipping at night. HDR
     // targets retain their original radiance for the bloom pass.
     const dim=direct&&dark(light);
     mat.emissiveIntensity=crest?(dim?.36:.87):(dim?.18:sun?.22:.32);
    };
   }
   // Exported _GUIDE measures light across the channel. Keep the brighter
   // outer elbow on the rear diffuser, including under braking.
   if(!mesh.geometry.hasAttribute('_guide'))return;
   if(name==='Z4_TailCore')tailGlow(mesh,shell);
   mat.customProgramCacheKey=()=>name;
   mat.onBeforeCompile=shader=>{
    if(crest)shader.uniforms.tailCrest={value:crest};
    const varying='varying vec2 guideLight;\n';
    shader.vertexShader='attribute float _guide;\n'+varying+shader.vertexShader.replace('#include <begin_vertex>',`
     #include <begin_vertex>
     guideLight=vec2(_guide,smoothstep(.635,.905,abs(position.z)));`);
    shader.fragmentShader=(crest?'uniform vec3 tailCrest;\n':'')+varying+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
     #include <emissivemap_fragment>
     totalEmissiveRadiance*=guideLight.x;
     ${crest?`
      float vein=smoothstep(tailCrest.x,1.45,guideLight.x)*(1.-.9*guideLight.y);
      totalEmissiveRadiance.gb+=vein*tailCrest.yz;`:''}
     diffuseColor.rgb*=.18+.82*guideLight.x;`);
   };
  }
  if(mesh.material.name!=='Z4_Lens')return;
  // Body-local glTF axes are X forward, Y up, Z across the car.
  const g=mesh.geometry.clone(),p=g.attributes.position;
  const housing=[],strip=[];
  for(let i=0;i<g.index.count;i+=3){
   const a=g.index.getX(i);
   const center=p.getX(a)<-2 && p.getY(a)>.8 && Math.abs(p.getZ(a))<.18;
   (center?strip:housing).push(a,g.index.getX(i+1),g.index.getX(i+2));
  }
  if(!strip.length)return;
  g.setIndex(housing.concat(strip));
  g.clearGroups();
  g.addGroup(0,housing.length,0);
  g.addGroup(housing.length,strip.length,1);
  mesh.geometry=g;
  stop=mesh.material.clone();
  stop.toneMapped=false;
  stop.emissive.setRGB(1,.009,.004);
  mesh.material=[mesh.material,stop];
 });
 function update(braking){
  brakeOn=braking;
  if(guides)guides.emissiveIntensity=braking?1.65:.32;
  if(core)core.emissiveIntensity=braking?2.4:.87;
  if(stop)stop.emissiveIntensity=braking?1.25:0;
 }
 update(false);
 return update;
}
