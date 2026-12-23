// Skin for the driver's forearms and hands (Tools/driver.js, Art/hands.py).
//
// The baked atlas carries colour and mid-scale relief (Art/skin.py): albedo
// RGB with cavity in alpha, tangent-space normal with roughness in alpha. The
// mesh carries two masks (COLOR_0: red = hair density, green = thin skin).
// Everything finer is drawn here, from the bind-pose position so it sticks to
// the skin however the hand is posed:
//  - pores and the fine diamond lines of the skin: a tiling height texture
//    built at load, projected three ways in bind space;
//  - hair on the forearm and the back of the hand: a tiling strand texture
//    wrapped round each forearm's axis;
//  - light: wrapped diffuse that reddens across the terminator (light
//    scattered under the skin), a broad highlight broken up by the pores,
//    light through thin skin (finger edges against the sun) using the sun's
//    shadow map sampled beyond the finger, and soft contact shadow from the
//    fingers, the palm and the steering rim (analytic capsule occlusion).
//
// One material, one draw call; all textures are built once at load and
// nothing is allocated per frame (setCapsules writes into fixed arrays).
import * as T from 'three';

export const NCAP=32;           // capsules: 16 per hand (15 phalanges and the palm)
const DETAIL_TILE=.012;         // metres per repeat of the pore texture
const HAIR_TILE=[.024,.024];    // metres along and round the forearm

function hash(n){n=Math.sin(n*127.1+311.7)*43758.5453;return n-Math.floor(n);}
function rnd(seed){let s=seed>>>0||1;return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296;};}

// Pores and fine lines: a tiling height field → slopes (RG) and height (B).
function detailTexture(size=256){
 const h=new Float32Array(size*size),r=rnd(91);
 const cell=Math.round(size*.00042/DETAIL_TILE*1)||1; // about 0.42 mm between pores
 const cells=Math.round(size/ (size*.00042/DETAIL_TILE));
 const step=size/cells;
 // Keep pigment variation independent of the regular pore structure.
 // Periodic value noise in alpha, sampled at a much larger physical scale.
 const pigment=n=>{
  const grid=Float32Array.from({length:n*n},(_,i)=>hash(i+n*113));
  return (x,y)=>{
   const ix=Math.floor(x*n),iy=Math.floor(y*n);
   const sx=x*n-ix,sy=y*n-iy,u=sx*sx*(3-2*sx);
   const a=iy*n,b=((iy+1)%n)*n,j=(ix+1)%n;
   return T.MathUtils.lerp(T.MathUtils.lerp(grid[a+ix],grid[a+j],u),
    T.MathUtils.lerp(grid[b+ix],grid[b+j],u),sy*sy*(3-2*sy));
  };
 };
 const broad=pigment(12),medium=pigment(31),fine=pigment(64);
 // Pores: small soft pits on a jittered grid.
 for(let cy=0;cy<cells;cy++)for(let cx=0;cx<cells;cx++){
  const px=(cx+.2+.6*r())*step,py=(cy+.2+.6*r())*step,rad=step*(.16+.12*r()),depth=.6+.4*r();
  const R=Math.ceil(rad*2.2);
  for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){
   const x=((Math.floor(px)+dx)%size+size)%size,y=((Math.floor(py)+dy)%size+size)%size;
   const d=Math.hypot(Math.floor(px)+dx-px,Math.floor(py)+dy-py)/rad;
   if(d<2.2)h[y*size+x]-=depth*Math.exp(-d*d*1.6);
  }
 }
 // Fine lines: two families crossing at about 70 degrees, gently wavering,
 // 0.55 mm apart (the diamond pattern on the back of the hand).
 const spacing=size*.00055/DETAIL_TILE;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=x/size*Math.PI*2,v=y/size*Math.PI*2;
  const w1=Math.sin(v*2+Math.sin(u*3)*.6)*1.5,w2=Math.sin(u*2+Math.sin(v*2)*.7)*1.5;
  // Integer frequencies keep the tile seamless.
  const a=(x*Math.cos(.61)+y*Math.sin(.61)),b=(x*Math.cos(-.61)+y*Math.sin(-.61));
  const k1=Math.round(size/spacing*Math.cos(.61)),k2=Math.round(size/spacing*Math.sin(.61));
  const l1=Math.cos(2*Math.PI*(k1*x+k2*y)/size+w1),l2=Math.cos(2*Math.PI*(k1*x-k2*y)/size+w2);
  h[y*size+x]-=.45*(Math.max(0,l1)**6+Math.max(0,l2)**6);
  void a;void b;
 }
 // Normalise; slopes by central differences (wrapping).
 let lo=1e9,hi=-1e9;for(const v of h){lo=Math.min(lo,v);hi=Math.max(hi,v);}
 const data=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const H=i=>h[((y+size)%size)*size+((i+size)%size)],Hv=j=>h[((j+size)%size)*size+x];
  const sx=(H(x+1)-H(x-1))/(hi-lo),sy=(Hv(y+1)-Hv(y-1))/(hi-lo);
  const o=(y*size+x)*4;
  data[o]=Math.max(0,Math.min(255,128+sx*255));data[o+1]=Math.max(0,Math.min(255,128+sy*255));
  data[o+2]=Math.round((h[y*size+x]-lo)/(hi-lo)*255);data[o+3]=Math.round(255*(
   .54*broad(x/size,y/size)+.3*medium(x/size,y/size)+.16*fine(x/size,y/size)));
 }
 return tex(data,size);
}
// Hair: dark strands, mostly along the forearm toward the hand, a little
// curled; coverage in R, a per-strand shade in G.
function hairTexture(size=256){
 const cov=new Float32Array(size*size),shade=new Float32Array(size*size),r=rnd(7);
 const mmX=size/(HAIR_TILE[0]*1000),mmY=size/(HAIR_TILE[1]*1000);   // texels per mm
 const count=148;
 for(let k=0;k<count;k++){
  let x=r()*size,y=r()*size;
  // Vary direction and length so neighbouring hairs do not read as
  // continuous parallel strokes when the two scales overlap.
  const len=(2+5*r())*mmX,ang=(r()-.5)*1.25,width=.4+.3*r(),dark=.3+.4*r();
  // A gentle bend: at most about 0.6 rad over the whole strand.
  let a=ang;const steps=Math.ceil(len*2),curl=(r()-.5)*1.2/steps;
  for(let s=0;s<steps;s++){
   // Thin toward the tip.
   const t=s/steps,w=width*(1-.6*t),alpha=dark*(1-.35*t);
   x+=Math.cos(a)*.5;y+=Math.sin(a)*.5*mmY/mmX;a+=curl;
   const R=Math.ceil(w+1);
   for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){
    const X=Math.floor(x)+dx,Y=Math.floor(y)+dy;
    // Distance from the strand's centre line (perpendicular to its direction).
    const ex=X+.5-x,ey=Y+.5-y,d=Math.abs(-Math.sin(a)*ex+Math.cos(a)*ey);
    const c=Math.max(0,1-d/(w+.5))*alpha;
    const i=((Y%size+size)%size)*size+((X%size+size)%size);
    if(c>cov[i]){cov[i]=c;shade[i]=dark;}
   }
  }
 }
 const data=new Uint8Array(size*size*4);
 for(let i=0;i<size*size;i++){data[i*4]=Math.round(Math.min(1,cov[i])*255);data[i*4+1]=Math.round(shade[i]*255);data[i*4+2]=0;data[i*4+3]=255;}
 return tex(data,size);
}
function tex(data,size){
 const t=new T.DataTexture(data,size,size,T.RGBAFormat);
 t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;
 t.generateMipmaps=true;t.anisotropy=4;t.colorSpace=T.NoColorSpace;t.needsUpdate=true;
 return t;
}

// The material. `fore` gives each forearm's axis in bind space (elbow and
// wrist, left then right); `rim` the steering rim (centre, axis toward the
// driver, radius and section radius) in the rig's space.
export function skinMaterial(src,{fore,rim,tone=[1,1,1]}){
 const m=new T.MeshPhysicalMaterial({map:src.map,normalMap:src.normalMap,roughness:1,metalness:0,
  specularIntensity:.68,specularColor:new T.Color(1,1,1),side:T.DoubleSide});
 if(src.normalMap)m.normalScale.copy(src.normalScale);
 m.color.setRGB(...tone).multiply(new T.Color(.74,.69,.68));
 m.name='Driver skin';
 const U={
  skinDetail:{value:detailTexture()},skinHair:{value:hairTexture()},
  capA:{value:new Float32Array(NCAP*4)},capB:{value:new Float32Array(NCAP*4)},
  rimC:{value:new T.Vector3().copy(rim.centre)},rimN:{value:new T.Vector3().copy(rim.axis)},rimR:{value:new T.Vector2(rim.radius,rim.section)},
  foreE:{value:[fore[0].clone(),fore[2].clone()]},foreW:{value:[fore[1].clone(),fore[3].clone()]},
  skinWrap:{value:new T.Vector3(.5,.22,.14)},
  skinTrans:{value:new T.Vector3(.65,.25,.13)},
  hairColor:{value:new T.Color(.016,.011,.008)},
  skinOn:{value:1},panelSpill:{value:0},
 };
 m.userData.uniforms=U;
 m.onBeforeCompile=s=>{
  Object.assign(s.uniforms,U);
  s.vertexShader=`attribute vec3 mask;attribute vec3 relief; varying vec3 vRelief;
varying vec3 vMask;varying vec3 vBind;varying vec3 vBindN;varying vec3 vRig;varying vec3 vRigN;varying vec3 vSkinWorld;
varying vec3 vBX;varying vec3 vBY;varying vec3 vBZ;
`+s.vertexShader
   .replace('#include <begin_vertex>','#include <begin_vertex>\nvRelief=relief;vBind=position;vBindN=normal;vMask=mask;')
   .replace('#include <skinnormal_vertex>',`#include <skinnormal_vertex>
 vRigN=objectNormal;
 #ifdef USE_SKINNING
 vBX=normalize(normalMatrix*(skinMatrix*vec4(1.,0.,0.,0.)).xyz);vBY=normalize(normalMatrix*(skinMatrix*vec4(0.,1.,0.,0.)).xyz);vBZ=normalize(normalMatrix*(skinMatrix*vec4(0.,0.,1.,0.)).xyz);
 #else
 vBX=normalize(normalMatrix*vec3(1.,0.,0.));vBY=normalize(normalMatrix*vec3(0.,1.,0.));vBZ=normalize(normalMatrix*vec3(0.,0.,1.));
 #endif`)
   .replace('#include <skinning_vertex>','#include <skinning_vertex>\nvRig=transformed;vSkinWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
  // Lights: keep each light's unshadowed colour, and how much sun reaches
  // the far side of thin skin (the shadow map just past the finger).
  let begin=T.ShaderChunk.lights_fragment_begin;
  begin=begin.replace('getDirectionalLightInfo( directionalLight, directLight );',`getDirectionalLightInfo( directionalLight, directLight );
		lightOpen = directLight.color;
		#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && UNROLLED_LOOP_INDEX == 0
		transVis = skinTransShadow( directLight.direction );
		#else
		transVis = UNROLLED_LOOP_INDEX == 0 ? 1. : 0.;
		#endif`)
   .replace('getPointLightInfo( pointLight, geometryPosition, directLight );','getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\tlightOpen = directLight.color; transVis = 0.;')
   .replace('getSpotLightInfo( spotLight, geometryPosition, directLight );','getSpotLightInfo( spotLight, geometryPosition, directLight );\n\t\tlightOpen = directLight.color; transVis = 0.;');
  s.fragmentShader=`varying vec3 vRelief;uniform sampler2D skinDetail;uniform sampler2D skinHair;
uniform vec4 capA[${NCAP}];uniform vec4 capB[${NCAP}];
uniform vec3 rimC;uniform vec3 rimN;uniform vec2 rimR;
uniform vec3 foreE[2];uniform vec3 foreW[2];
uniform vec3 skinWrap;uniform vec3 skinTrans;uniform vec3 hairColor;uniform float skinOn;uniform float panelSpill;
varying vec3 vMask;varying vec3 vBind;varying vec3 vBindN;varying vec3 vRig;varying vec3 vRigN;varying vec3 vSkinWorld;
varying vec3 vBX;varying vec3 vBY;varying vec3 vBZ;
vec3 lightOpen;float transVis;float skinAO;float skinCav;float poreH;float hairCov;float skinHeight;
float bell(float d){return exp(-d*d);}
`+s.fragmentShader
   .replace('#include <map_fragment>',`#include <map_fragment>
 skinCav=1.;
 #ifdef USE_MAP
 skinCav=texture2D(map,vMapUv).a;
 #endif
 // Distances on the unposed hand in millimetres. Fade out at the
 // thumb and finger sides and before the cuff. The wrist folds are
 // shallow dorsally and offset on the two arms.
 vec2 xy=vRelief.xy;float x=xy.x,y=xy.y,side=sign(vBind.x);
 float dorsal=vRelief.z;
 float phase=.5*side+.24*sin(.42*y);
 float a=x-9.-.13*y-2.4*sin(y*.096+phase);
 float b=x+16.+.06*y+2.*sin(.142*y+side);
 float arch=y-55.-.22*x-3.*sin(x*.14+phase);
 float vein=max(bell(a/2.2),bell(b/1.82));
 vein*=smoothstep(-117.,-25.,y)*(1.-smoothstep(50.,76.,y));
 vein=max(vein,bell(arch/1.9)*(1.-smoothstep(14.,21.,abs(x))));
 vein*=dorsal;
 float fold=y+1.4*sin(x*.13)+.11*x+side;
 // The atlas already has palmar creases. Break up the extra fold
 // over the back and fade it before it meets the sides of the wrist.
 float furrow=(.36*bell(fold/1.1)+.19*bell((fold+4.+sin(x*.25))/.9))*
              dorsal*(1.-smoothstep(8.,26.,abs(x)))*(.7+.3*sin(.27*x+side));
 float knuckle=bell((y-102.+.009*x*x)/10.)*dorsal;
 float ridges=knuckle*pow(.5+.5*cos(y*3.1+.012*x*x+.48*sin(x*.64)),5.);
 // The thumb and thenar pad face the cockpit camera. Short arcs across
 // the two thumb joints, with a warmer fold and a lighter distal ridge.
 float thumb=smoothstep(32.,43.,x);
 float t=.69*(x-45.)+.72*(y-50.)+.34*sin(x*.8+side);
 float joint=bell(t/6.)+.8*bell((t-32.)/5.);
 float arc=t+.38*sin(.49*x+.17*y)+.06*side*x;
 float lines=thumb*joint*pow(.5+.5*cos(arc*2.85+.9*sin(arc*1.14)),5.)*
             (.65+.35*sin(x*.31+t*1.8));
 // At the sides of the forearm the flat wrist chart collapses to a
 // line, stretching pigment into stripes. Fade just these two layers
 // by projected chart area relative to bind-space surface area (mm²).
 vec2 du=dFdx(xy),dv=dFdy(xy);
 float chartArea=abs(du.x*dv.y-du.y*dv.x);
 float bindArea=length(cross(dFdx(vBind),dFdy(vBind)))*1e6;
 float pigment=smoothstep(.12,.58,chartArea/max(bindArea,1e-8));
 float mottling=(texture2D(skinDetail,xy*.0053).a-.5)*pigment;
 // Vary blood tone separately from the finer changes in surface oil.
 // Both scales use the existing pigment channel in the wrist chart.
 float oil=(texture2D(skinDetail,xy*.013+vec2(.31,side*.17)).a-.5)*pigment;
 diffuseColor.rgb*=1.+vec3(.20,.36,.39)*mottling+.10*oil;
 diffuseColor.rgb*=1.-thumb*joint*vec3(.02,.16,.13)-.135*lines;
 skinHeight=(.29*vein-.073*lines-.12*furrow-.062*ridges)*.001;
 diffuseColor.rgb*=vec3(1.-.145*vein,1.-.028*vein,1.+.046*vein);
 diffuseColor.rgb*=vec3(1.+.08*knuckle,1.-.097*knuckle,1.-.082*knuckle);
 diffuseColor.rgb*=1.-.18*furrow-.097*ridges;
 // Hair: round each forearm's axis, along it toward the hand.
 hairCov=0.;
 {
  int k=vBind.x>0.?0:1;
  vec3 E=k==0?foreE[0]:foreE[1],W=k==0?foreW[0]:foreW[1];
  vec3 ax=normalize(W-E),r=vBind-E;float along=dot(r,ax);r-=ax*along;
  vec3 ref=normalize(cross(ax,vec3(0.,1.,0.)));vec3 ref2=cross(ax,ref);
  float around=atan(dot(r,ref2),dot(r,ref))*.03;
  vec4 hs=texture2D(skinHair,vec2(along/${HAIR_TILE[0]},around/${HAIR_TILE[1]}));
  vec4 hs2=texture2D(skinHair,vec2(along/${HAIR_TILE[0]}+.37,around/${HAIR_TILE[1]}+.61)*1.31);
  // The axis can emerge through the hand when the wrist bends.
  // Switch to the flat metacarpal chart before the cylinder pinches.
  vec2 palmUV=vec2(y,x+side*7.+.06*y)/24.;
  vec4 palmHair=texture2D(skinHair,palmUV);
  float body=max(hs.r,hs2.r*.67)*max(vMask.x,.31);
  float back=palmHair.r*dorsal*.85*(1.-smoothstep(66.,108.,y));
  float hand=smoothstep(-36.,25.,y);
  hairCov=mix(body,back,hand)*skinOn;
  diffuseColor.rgb=mix(diffuseColor.rgb,hairColor*(.6+.8*mix(hs.g,palmHair.g,hand)),hairCov*.94);
 }`)
   .replace('#include <roughnessmap_fragment>',`float roughnessFactor=.5,plate=0.;
 #ifdef USE_NORMALMAP
 roughnessFactor=texture2D(normalMap,vNormalMapUv).a;
 // The low-roughness plates in the atlas sit over a pink nail bed.
 // Keep the edge lighter and retain a broad return in overcast light.
 plate=1.-smoothstep(.27,.44,roughnessFactor);
 // Let the baked lunula, pink bed and pale trimmed edge show through.
 diffuseColor.rgb*=1.-.04*plate;
 roughnessFactor=max(.445,roughnessFactor);
 #endif
 // Broaden both direct and reflected light on skin, leaving the
 // smoother nail plate distinct. Preserve the atlas crease contrast.
 roughnessFactor+=skinOn*(1.-plate)*(.072+.24*oil+.035*knuckle);
 roughnessFactor=mix(roughnessFactor,.75,hairCov);`)
   .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
 // Pores and fine lines, projected three ways in bind space.
 {
  vec3 nb=normalize(vBindN);
  vec3 w=pow(abs(nb),vec3(4.));w/=w.x+w.y+w.z;
  vec3 p=vBind/${DETAIL_TILE};
  vec4 tx=texture2D(skinDetail,p.yz),ty=texture2D(skinDetail,p.zx),tz=texture2D(skinDetail,p.xy);
  vec2 gx=tx.xy*2.-1.,gy=ty.xy*2.-1.,gz=tz.xy*2.-1.;
  vec3 g=w.x*vec3(0.,gx.x,gx.y)+w.y*vec3(gy.y,0.,gy.x)+w.z*vec3(gz.x,gz.y,0.);
  poreH=w.x*tx.z+w.y*ty.z+w.z*tz.z;
  g-=nb*dot(g,nb);
  float k=.43*(1.-.86*plate)*skinOn*(1.-hairCov*.5);
  vec3 gv=mat3(vBX,vBY,vBZ)*g;
  // Convert the signed height gradient to view space, including
  // perspective foreshortening and the current pose.
  vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition);
  vec3 txv=cross(dy,normal),tyv=cross(normal,dx);
  float area=dot(dx,txv);
  vec3 slope=(dFdx(skinHeight)*txv+dFdy(skinHeight)*tyv)*sign(area)/max(abs(area),1e-12);
  // At a grazing silhouette a single pixel can span a long strip of
  // skin. Fade unresolved relief before it catches the sun in dots.
  // Use the triangle facing as well as the smooth shading normal.
  vec3 eyeDir=normalize(vViewPosition);
  vec3 face=cross(dx,dy);
  float facing=abs(dot(face,eyeDir))/max(length(face),1e-12);
  float detail=smoothstep(.055,.25,min(facing,abs(dot(nonPerturbedNormal,eyeDir))));
  normal=normalize(mix(nonPerturbedNormal,normalize(normal-k*gv-slope),detail));
  diffuseColor.rgb*=.91+.105*poreH;
 }
 // Contact shadow: capsules for the phalanges and palms, the rim as a torus.
 {
  vec3 p=vRig,n=normalize(vRigN);float vis=1.;
  for(int i=0;i<${NCAP};i++){
   vec4 a=capA[i],b=capB[i];
   vec3 ab=b.xyz-a.xyz;float t=clamp(dot(p-a.xyz,ab)/max(dot(ab,ab),1e-8),0.,1.);
   vec3 d=a.xyz+ab*t-p;float r=mix(a.w,b.w,t),l=max(length(d),1e-4);
   float o=clamp(dot(n,d)/l,0.,1.)*clamp(r*r/(l*l),0.,1.);
   // The capsules approximate the volume of the fingers. At tight
   // bends their axes can approach their own skin from the wrong side.
   // Suppress that self-shadow, keeping contacts outside the radius.
   vis*=1.-min(o,.85)*smoothstep(.42*r,r,l);
  }
  vec3 q=p-rimC;vec3 qp=q-rimN*dot(q,rimN);
  vec3 c=rimC+normalize(qp)*rimR.x;vec3 d=c-p;float l=max(length(d),1e-4);
  vis*=1.-min(.85,clamp(dot(n,d)/l,0.,1.)*clamp(rimR.y*rimR.y/(l*l),0.,1.));
  // Occlude the grazing edge of the web as it compresses onto leather.
  float seat=1.-smoothstep(.001,.014,l-rimR.y);
  vis*=1.-.39*seat*smoothstep(-.55,.18,dot(n,d)/l);
  skinAO=mix(1.,vis,skinOn);
 }`)
   .replace('#include <shadowmap_pars_fragment>',`#include <shadowmap_pars_fragment>
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
float skinTransShadow( vec3 L ){
 vec3 Lw=(vec4(L,0.)*viewMatrix).xyz;
 vec4 sc=directionalShadowMatrix[ 0 ]*vec4(vSkinWorld+Lw*.024,1.);
 return getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, sc );
}
#endif
void RE_Direct_Skin(const in IncidentLight directLight,const in vec3 geometryPosition,const in vec3 geometryNormal,const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in PhysicalMaterial material,inout ReflectedLight reflectedLight){
 vec3 N=geometryNormal,L=directLight.direction,V=geometryViewDir;
 float nl=dot(N,L);
 // Light spreads under the skin: wider for red than for green and blue,
 // more where the skin is thin and curved (fingers).
 vec3 w=skinWrap*(.7+.6*vMask.y)*skinOn;
 vec3 d=pow(clamp((vec3(nl)+w)/(1.+w),0.,1.),vec3(1.)+w);
 float contact=mix(1.,skinAO,.72);
 reflectedLight.directDiffuse+=directLight.color*d*BRDF_Lambert(material.diffuseColor)*contact;
 // A single broad lobe avoids a continuous hot line along the arm.
 float dotNL=clamp(nl,0.,1.);
 float occ=mix(.55,1.,poreH)*mix(.5,1.,skinCav)*contact;
 reflectedLight.directSpecular+=directLight.color*dotNL*BRDF_GGX(L,V,N,material)*occ;
 // Fuzz of fine hair at grazing angles.
 reflectedLight.directSpecular+=directLight.color*dotNL*hairCov*(.016+.29*pow(1.-clamp(dot(N,V),0.,1.),2.));
 // Through thin skin toward the eye (finger edges against the sun).
 vec3 Ht=normalize(L+N*.4);
 float tr=pow(clamp(dot(V,-Ht),0.,1.),3.)*1.3+.18*clamp(-nl,0.,1.);
 reflectedLight.directDiffuse+=lightOpen*transVis*tr*vMask.y*skinTrans*material.diffuseColor*skinOn;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Skin`)
   .replace('#include <lights_fragment_begin>',begin)
   .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
 // Near-field spill from the two displays in shell space. Surfaces
 // facing away stay dark. Finger and rim contact also occlude the light.
 if(panelSpill>0.){
  vec3 panel=vec3(-.131,.826,-.040)-vRig;
  vec3 binnacle=vec3(-.104,.858,-.362)-vRig;
  vec3 n=normalize(vRigN);
  float a=max(0.,dot(n,normalize(panel))+.22)/(.065+dot(panel,panel));
  float b=max(0.,dot(n,normalize(binnacle))+.22)/(.05+dot(binnacle,binnacle));
  reflectedLight.indirectDiffuse+=panelSpill*material.diffuseColor*
    (vec3(.004,.006,.010)*a+vec3(.004,.003,.006)*b);
  // At night the hands sit in the cabin's dark: dimmer than the road, and not pink.
  #define SKIN_NIGHT( c ) c=mix(c,dot(c,vec3(.2126,.7152,.0722))*vec3(1.08,.98,.92),.8*panelSpill)*mix(1.,.5,panelSpill)
  SKIN_NIGHT(reflectedLight.directDiffuse);SKIN_NIGHT(reflectedLight.indirectDiffuse);
  reflectedLight.indirectSpecular*=mix(1.,.5,panelSpill);
 }
 float aoAll=skinAO*mix(.45,1.,skinCav);
 reflectedLight.indirectDiffuse*=aoAll*mix(vec3(1.),vec3(1.08,.99,.88),skinOn);
 reflectedLight.indirectSpecular*=aoAll*mix(.6,1.,poreH);`);
 };
 m.customProgramCacheKey=()=>'driver-skin-8';
 return m;
}
