// The driver's body (Tools/driver.js): head, hair, shirt, trousers, belt and
// sunglasses from Art/figure.py, on the driver's own bones. Two meshes:
// `figure` (the head, faded out for the cockpit view) and `limbs` (shirt,
// belt and trousers, always drawn: the driver sees their own shoulders), one texture pair and one program.
// Each holds a light version of itself at the head of its index; the draw
// range picks one by how large the driver is on screen. Rival cars
// (Tools/rival-cars.js) read the light versions, as `DriverFigure` and
// `DriverArms`. Nothing is allocated per frame.
import * as T from 'three';

// What the surface is (Art/figure.py): roughness by kind.
const ROUGH=[.52,.88,.56,.2,.05,.16,.62,.86]; // skin, cloth, hair, frame, lens, eye, belt, denim

const SHADE=`
float figHash(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
float figCalm=0.; // 1 where a pixel covers several strands: their glints would sparkle
float figNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(figHash(i),figHash(i+vec3(1,0,0)),f.x),mix(figHash(i+vec3(0,1,0)),figHash(i+vec3(1,1,0)),f.x),f.y),
  mix(mix(figHash(i+vec3(0,0,1)),figHash(i+vec3(1,0,1)),f.x),mix(figHash(i+vec3(0,1,1)),figHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
// Slubbed linen, about 0.8 mm between threads, gone before a thread is smaller than a pixel.
float figWeave(vec3 p,out float slub){
 vec3 q=p*1000.;float fade=1.-smoothstep(.1,.26,length(fwidth(q)));
 slub=figNoise(q*vec3(.35,.05,.05))*.6+figNoise(q*vec3(.05,.35,.05))*.4;
 return .00005*fade*sin(q.x*7.9+q.z*2.1)*sin(q.y*7.9-q.z*1.7)*(.6+.8*slub);
}
`;
function figureMaterial(src,wind,crown,night){
 const m=new T.MeshStandardMaterial({map:src.map,normalMap:src.normalMap,roughness:1,metalness:0});
 m.name='Driver figure';
 m.normalScale.set(1.15,1.15);
 m.onBeforeCompile=s=>{
  s.uniforms.figWind=wind;s.uniforms.figCrown=crown;s.uniforms.figNight=night;
  s.vertexShader='attribute vec4 _kind;uniform vec2 figWind;varying vec3 vFig;varying vec3 vFigP;varying vec3 vFigN;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
 vFig=_kind.xyz;vFigP=position;vFigN=normal;
 {// Loose hair in the airflow: strands lift and trail back, each patch in its own time.
  float t=figWind.x,a=_kind.z*figWind.y;vec3 q=position*38.;
  float g=sin(q.x+t*11.+sin(q.z*1.7+t*5.))*.6+sin(q.z*1.9-q.y+t*17.)*.4;
  transformed+=a*vec3(-.0055-.0035*g,.0035*g+.002,.0045*sin(q.y*1.3+q.x+t*13.));
 }`);
  s.fragmentShader='varying vec3 vFig;varying vec3 vFigP;varying vec3 vFigN;uniform vec3 figCrown;uniform float figNight;\n'+SHADE+s.fragmentShader
   .replace('#include <map_fragment>',`
 int kind=int(vFig.x+.5);float ao=vFig.y,slub=.5,weave=0.;
 bool hairy=kind==2,cloth=kind==1||kind==7;
 if(figNight>.5&&(kind==3||kind==4))discard; // sunglasses come off after dark
 if(hairy)ao=.45+.55*ao;else if(kind==1)ao=max(ao,.22);
 #ifdef USE_MAP
 vec4 tex=texture2D(map,vMapUv);
 if(hairy&&tex.a<.38)discard;
 diffuseColor.rgb*=tex.rgb;
 #endif
 float strand=.5,along=0.,strandFade=0.;
 if(hairy){// Single hairs, running out from the crown.
  figCalm=smoothstep(.0008,.0035,length(fwidth(vFigP)));
  // From afar the small mip levels mix in the shirt's white at the seams: hair is never that light.
  diffuseColor.rgb=min(diffuseColor.rgb,mix(vec3(.2,.15,.12),vec3(.062,.040,.026),figCalm));
  vec3 q=vFigP-figCrown;along=length(q);float turn=atan(q.z,q.x+.0001);
  vec2 h=vec2(turn*95.+3.*figNoise(q*70.),along*38.);
  strandFade=1.-smoothstep(.25,.7,length(fwidth(h.x)));
  strand=mix(.5,figNoise(vec3(h,1.))*.6+figNoise(vec3(h*vec2(2.3,1.),7.))*.4,strandFade);
  diffuseColor.rgb*=.55+.9*strand;
 }
 if(kind==0){// Pores.
  vec3 q=vFigP*1500.;float f=1.-smoothstep(.3,.9,length(fwidth(q)));weave=.00006*f*(figNoise(q)+.5*figNoise(q*2.1));
 }
 if(cloth){weave=figWeave(vFigP,slub);diffuseColor.rgb*=.9+.2*slub;}`)
   .replace('#include <roughnessmap_fragment>',`float roughnessFactor=${ROUGH.map((r,i)=>i<7?`kind==${i}?${r.toFixed(2)}:`:r.toFixed(2)).join('')};`)
   .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
 if(hairy)normal=normalize(mix(normal,nonPerturbedNormal,figCalm*.85));
 if(kind==1||kind==0){
  vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition),r1=cross(dy,normal),r2=cross(normal,dx);float det=dot(dx,r1);
  normal=normalize(abs(det)*normal-sign(det)*(dFdx(weave)*r1+dFdy(weave)*r2));
 }`)
   .replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>
 // Coated lenses return more of the sky than plain plastic.
 if(kind==4)material.specularColor=vec3(.10,.105,.115);
 if(kind==1||kind==7)material.specularColor=vec3(.02);
 if(kind==2)material.specularColor=vec3(.02,.016,.013);`)
   .replace('#include <lights_physical_pars_fragment>',`#include <lights_physical_pars_fragment>
int figKind;float figAO;vec3 figHair;
void RE_Direct_Figure(const in IncidentLight directLight,const in vec3 geometryPosition,const in vec3 geometryNormal,const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in PhysicalMaterial material,inout ReflectedLight reflectedLight){
 vec3 N=geometryNormal,L=directLight.direction;float nl=dot(N,L);
 // The figure casts no shadow on itself: its baked light stands in at the folds, under the chin and brim of the hair.
 float open=mix(.35,1.,smoothstep(.05,.55,figAO));
 // Light spreads under skin (red furthest) and through hair and cloth.
 vec3 w=figKind==0?vec3(.42,.17,.1):figKind==2?vec3(.45):figKind==1?vec3(.16):vec3(0.);
 vec3 d=pow(clamp((vec3(nl)+w)/(1.+w),0.,1.),vec3(1.)+w);
 reflectedLight.directDiffuse+=directLight.color*open*d*BRDF_Lambert(material.diffuseColor);
 float back=pow(clamp(dot(geometryViewDir,-L),0.,1.),3.);
 if(figKind==2)reflectedLight.directDiffuse+=directLight.color*open*back*material.diffuseColor*.35;
 if(figKind==2){// A band of light across the strands, and a second, browner one behind it.
  vec3 H=normalize(L+geometryViewDir);float a=dot(figHair,H),b=dot(normalize(figHair+N*.16),H);
  float lit=smoothstep(-.1,.5,nl)*open;
  reflectedLight.directSpecular+=directLight.color*lit*(.020*(1.-figCalm)*pow(max(1.-a*a,0.),70.)+material.diffuseColor*.9*(1.-.6*figCalm)*pow(max(1.-b*b,0.),18.)*.35);
  return;
 }
 reflectedLight.directSpecular+=directLight.color*open*clamp(nl,0.,1.)*BRDF_GGX(L,geometryViewDir,N,material);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Figure`)
   .replace('#include <lights_fragment_begin>','figKind=kind;figAO=ao;if(kind==2){vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition),r1=cross(dy,normal),r2=cross(normal,dx);float det=dot(dx,r1);figHair=normalize(sign(det)*(dFdx(along)*r1+dFdy(along)*r2)+normal*(.55*(strand-.5)-.12)+1e-5);}\n#include <lights_fragment_begin>')
   .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
 if(figNight>.5){// The two displays light the driver at night (as on the hands, driver-skin.js).
  vec3 n=normalize(vFigN),a=vec3(-.131,.826,-.040)-vFigP,b=vec3(-.104,.858,-.362)-vFigP;
  reflectedLight.indirectDiffuse+=material.diffuseColor*(vec3(.010,.015,.025)*max(0.,dot(n,normalize(a))+.22)/(.065+dot(a,a))+vec3(.016,.012,.018)*max(0.,dot(n,normalize(b))+.22)/(.05+dot(b,b)));
 }
 reflectedLight.indirectDiffuse*=ao*(kind==0?vec3(1.1,.98,.92):vec3(1.));reflectedLight.indirectSpecular*=ao*ao*(1.-.7*figCalm);`);
 };
 m.customProgramCacheKey=()=>'driver-figure-4';
 return m;
}

const FIELDS=['position','normal','uv','skinIndex','skinWeight','color','_kind'];
// One geometry from several meshes (the page stores them quantised, with the
// scale in the node), their indices in order; returns [geometry, index counts].
function join(...meshes){
 const list=meshes.map(m=>m.geometry),out=new T.BufferGeometry(),n=list.reduce((a,g)=>a+g.attributes.position.count,0),v=new T.Vector3(),nm=new T.Matrix3();
 for(const f of FIELDS){
  const size=list[0].attributes[f].itemSize,a=f==='skinIndex'?new Uint16Array(n*size):new Float32Array(n*size);let o=0;
  for(const m of meshes){
   const b=m.geometry.attributes[f];nm.getNormalMatrix(m.matrixWorld);
   for(let i=0;i<b.count;i++){
    if(f==='position'||f==='normal'){v.fromBufferAttribute(b,i);f==='normal'?v.applyMatrix3(nm).normalize():v.applyMatrix4(m.matrixWorld);v.toArray(a,o);o+=3;}
    else for(let k=0;k<size;k++)a[o++]=b.getComponent(i,k);
   }
  }
  out.setAttribute(f,new T.BufferAttribute(a,size));
 }
 const ix=new Uint16Array(list.reduce((a,g)=>a+g.index.count,0)),counts=[];let o=0,base=0;
 for(const g of list){for(let i=0;i<g.index.count;i++)ix[o++]=g.index.getX(i)+base;base+=g.attributes.position.count;counts.push(g.index.count);}
 out.setIndex(new T.BufferAttribute(ix,1));
 return [out,counts];
}

// How large the driver must be for the full model: metres of picture height at the driver.
const NEAR={potato:1.1,low:1.6};

export function driverFigure(model,rig,bones){
 const get=n=>{const o=model.getObjectByName(n);return o?.isMesh?o:o?.getObjectByProperty('isMesh',true);};
 const src=get('Figure');
 if(!src)return null;
 model.updateMatrixWorld(true);
 const info=model.getObjectByName('Figure').userData;
 const at=new Map(bones.map(b=>[b.name,b]));
 const skeleton=new T.Skeleton(info.bones.map(n=>at.get(n)),info.bind.map(m=>new T.Matrix4().fromArray(m).invert()));
 const wind={value:new T.Vector2()},night={value:0},crown={value:new T.Vector3().fromArray(info.face).add(new T.Vector3(-.125,.105,.008))};
 const make=(name,geometry,material)=>{
  const m=new T.SkinnedMesh(geometry,material);
  m.name=name;m.frustumCulled=false;m.castShadow=false;m.receiveShadow=true;
  rig.add(m);m.bind(skeleton,new T.Matrix4());
  return m;
 };
 const [torso,tc]=join(get('FigureFar'),src);
 const [arms,ac]=join(get('HandsFar'),get('LimbsFar'),get('Limbs'));
 const figure=make('Driver body',torso,figureMaterial(src.material,wind,crown,night)),limbs=make('Driver limbs',arms,figureMaterial(src.material,wind,crown,night));
 // For the rivals' builder only: never drawn here.
 for(const [name,geometry] of [['DriverFigure',join(get('FigureFar'))[0]],['DriverArms',join(get('HandsFar'),get('LimbsFar'))[0]]])make(name,geometry,figure.material).visible=false;
 const eye=new T.Vector3(),here=new T.Vector3().fromArray(info.face);
 // Pick the level for the camera about to draw.
 function near(camera){
  const e=camera.matrixWorld.elements,d=eye.copy(here).applyMatrix4(rig.matrixWorld);
  d.x-=e[12];d.y-=e[13];d.z-=e[14];
  return d.length()/camera.projectionMatrix.elements[5]<(NEAR[globalThis.quality?.tier]??4.6);
 }
 const out={alpha:1};
 figure.onBeforeRender=(r,s,camera)=>{if(!out.alpha)torso.setDrawRange(0,0);else if(near(camera))torso.setDrawRange(tc[0],tc[1]);else torso.setDrawRange(0,tc[0]);};
 limbs.onBeforeRender=(r,s,camera)=>{near(camera)?arms.setDrawRange(ac[0]+ac[1],ac[2]):arms.setDrawRange(0,ac[0]+ac[1]);};
 // The real hands give way to the plain ones at the same distance.
 function hands(mesh){
  const all=mesh.geometry.index.count;
  mesh.onBeforeRender=(r,s,camera)=>mesh.geometry.setDrawRange(0,near(camera)?all:0);
 }
 return Object.assign(out,{figure,limbs,skeleton,info,wind:wind.value,night,hands,tris:{near:(tc[1]+ac[2])/3,farT:tc[0]/3,farL:(ac[0]+ac[1])/3,far:(tc[0]+ac[0]+ac[1])/3},
  rest:name=>new T.Matrix4().fromArray(info.bind[info.bones.indexOf(name)])});
}
