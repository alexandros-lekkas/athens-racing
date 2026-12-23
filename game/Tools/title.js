import {Vector3} from 'three';

// Shared by the live orbit and the exported-car clearance check.
// `aside`: a column of tiles on the left (Modes, Multiplayer), the car clear of it on the right.
export function titlePose(t,aspect,table,runs=false,aside=false){
 const phase=Math.sin(t*.085);
 if(table)return {angle:3.05+.04*phase,radius:(runs?11.65:10.3)+.15*Math.sin(t*.053),height:2.4+.15*Math.sin(t*.07+1),offset:.279};
 return {angle:.58+.012*phase,radius:7.65+.12*Math.sin(t*.053)+Math.max(0,Math.min(.6,(16/9-aspect)*2.1)),
  height:1.65+.045*Math.sin(t*.07),offset:aside?.25:-.18};
}

// Once the roadside replay ends, open close behind the driver, whose hand is
// up, then ease back and rotate at a fixed distance. Preserve horizontal
// clearance between the full car and the result sheet.
export function finishPose(t,aspect){
 const phase=Math.min(1,t/50),drop=Math.min(1,t/30),back=Math.min(1,t/6),near=1-back*back*(3-2*back);
 return {angle:Math.PI-.24-1.76*phase*phase*(3-2*phase)+.08*Math.sin(t*.1),
  radius:7.6-2.5*near,height:2.15-.9*drop*drop*(3-2*drop)-.2*near,aimY:.55+.25*near,offset:.27,
  fov:360/Math.PI*Math.atan(Math.tan(22*Math.PI/180)*16/9/aspect)};
}

// A broad strip of sky reflected across the shoulders of the black paint.
// Feed the existing clearcoat BRDF so its Fresnel falloff still shapes the
// reflection. Leave the base colour, lamps and damage mask alone.
function skyStrip(material,light){
 const compile=material.onBeforeCompile,key=material.customProgramCacheKey;
 material.customProgramCacheKey=function(){return key.call(this)+'|title-sky';};
 material.onBeforeCompile=function(shader,renderer){
  compile.call(this,shader,renderer);
  shader.uniforms.titleSky=light;
  shader.fragmentShader='uniform vec3 titleSky;\n'+shader.fragmentShader.replace('#include <lights_fragment_end>',`
   #ifdef USE_CLEARCOAT
    if(titleSky.b>0.){
     vec3 reflection=reflect(-geometryViewDir,geometryClearcoatNormal);
     float up=dot(reflection,viewMatrix[1].xyz);
     float strip=1.-smoothstep(.01,.27,abs(up-.19));
     float edge=1.-smoothstep(.38,.93,dot(geometryViewDir,geometryClearcoatNormal));
     clearcoatRadiance+=titleSky*strip*edge;
    }
   #endif
   #include <lights_fragment_end>`);
 };
}

const sky={
 sunrise:[.24,.27,.33],day:[.29,.37,.45],golden:[.23,.27,.34],dusk:[.12,.15,.25],night:[.046,.072,.135]
};

// Install once after carDamage, before program warm-up. Call after look.chase
// on every frame, including the first frame out of the menu.
export function titleScene(shell){
 const light={value:new Vector3()},paint=new Set();
 shell.getObjectByName('Body').traverse(o=>{
  if(o.material?.name==='Z4_CarbonBlack')paint.add(o.material);
 });
 for(const material of paint)skyStrip(material,light);

 // The desktop row reserves space under the car. The phone grid sits beside it.
 const touch=document.documentElement.hasAttribute('data-touch');
 const up=new Vector3(0,1,0),point=new Vector3();
 return function presentTitle(camera,car,active,look,daylight,view){
  if(!active){light.value.setScalar(0);return;}
  light.value.fromArray(sky[daylight]??sky.golden);
  if(look.free)return;
  const {clip,zoom}=look.angles;
  if(Math.abs(zoom-1)>.001)return;

  // Tilt the lens after pointer-follow so the bumper clears Start in both
  // front and side views. trial.frame restores the orbit on the next draw.
  if(view==='menu'&&!touch)camera.rotateX(-.064);
  if(camera.aspect<1.48||camera.aspect>2)return;

  // Aim after obstruction avoidance. A cut from the wide table can leave
  // the eye closer to the car until the collision spring eases back out.
  const table=view==='credits'||view==='runs';
  // The tail is about 2 m behind the pivot. Compensate for lost
  // distance to it while the eye is pulled forward, without moving
  // the eye through an obstacle. trial.frame supplies a fresh lens.
  const scale=Math.max(.6,1-(1-clip)*(table?1.24:1.4));
  if(scale<1){
   camera.fov=360/Math.PI*Math.atan(Math.tan(camera.fov*Math.PI/360)/scale);
   camera.updateProjectionMatrix();
  }
  if(!table)return; // The front orbit already frames the car to the left.
  point.set(-2,.77,0).applyQuaternion(car.quaternion).add(car.position);
  camera.updateMatrixWorld();
  point.applyMatrix4(camera.matrixWorldInverse);
  const target=Math.atan((2*(view==='runs' ? .826 : .842)-1)/camera.projectionMatrix.elements[0]);
  const turn=target-Math.atan2(point.x,-point.z);
  camera.rotateOnWorldAxis(up,turn);
  camera.rotateX(.035);
 };
}
