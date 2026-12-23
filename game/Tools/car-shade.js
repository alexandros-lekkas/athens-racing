import * as T from 'three';

// The soft dark under the player's car, where its floor and tyres keep the sky's light off the road.
// It lies on the GROUND under the car, never on the car: on its wheels it follows the four tyres' own
// heights (a kerb, a slope, a crest); in the air, on its side or on its roof it stays level with what
// is below, wider and fainter with the height, and it is gone over deep water.
// One draw and one small program, there from the first picture on.
const FRONT=1.265,REAR=-1.205,TRACK=.804,HUBS=[[FRONT,-TRACK],[FRONT,TRACK],[REAR,-TRACK],[REAR,TRACK]];
const BOX=[2.1,.93,1.25];                 // half length, half width and height of the body
const LENGTH=5.6,WIDTH=2.8,FLOOR=.82,NOTICE=.06,LOOSE=.25;
const step=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};

export function carShade(){
 const uniforms={heights:{value:new T.Vector4()},size:{value:new T.Vector2(1,1)},dark:{value:new T.Vector2(FLOOR,1)}};
 const geometry=new T.PlaneGeometry(LENGTH,WIDTH,8,4).rotateX(-Math.PI/2);
 const mesh=new T.Mesh(geometry,new T.ShaderMaterial({name:'Car contact',uniforms,transparent:true,depthWrite:false,
  polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-4,
  vertexShader:`uniform vec4 heights;uniform vec2 size;varying vec2 spot;
void main(){
 spot=position.xz;
 vec3 p=vec3(position.x*size.x,0.,position.z*size.y);
 // The plane through the ground under the tyres, front left, front right, rear left, rear right, and its twist.
 float along=(p.x-(${REAR.toFixed(3)}))/${(FRONT-REAR).toFixed(3)},across=p.z/${(2*TRACK).toFixed(3)}+.5;
 p.y=mix(mix(heights.z,heights.w,across),mix(heights.x,heights.y,across),along);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`,
  fragmentShader:`uniform vec2 dark;varying vec2 spot;
float fall(vec2 d,float a){float t=length(d);return t>=1.?0.:a*(t<.48?1.-.5*t:.76*(1.-(t-.48)/.52));}
void main(){
 vec2 hub=spot-vec2(spot.x>.03?${FRONT.toFixed(3)}:${REAR.toFixed(3)},spot.y>0.?${TRACK.toFixed(3)}:-${TRACK.toFixed(3)});
 float open=(1.-fall(spot/vec2(2.8,1.28),dark.x))*(1.-fall(hub/vec2(.58,.43),.55*dark.y))*(1.-fall(hub/vec2(.25,.2),.92*dark.y));
 gl_FragColor=vec4(0.,0.,0.,1.-open);
}`}));
 mesh.name='Car contact';mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;
 const place=new T.Object3D(),back=new T.Matrix4(),at=new T.Vector3(),F=new T.Vector3(),U=new T.Vector3(),S=new T.Vector3(),height=[0,0,0,0];
 return {mesh,uniforms,
  // car: its own group, this mesh's parent (hidden with it); the mesh cancels the car's lean and height.
  // axles: the group the wheels stand in, its world matrix current. lift: each tyre's own ground over that
  // group's plane. ground(x,z): the height below, asked only when `loose` (off the road, or above it).
  update(car,axles,lift,{loose=false,ground=null,wet=0}={}){
   const e=axles.matrixWorld.elements;
   F.set(e[0],e[1],e[2]);U.set(e[4],e[5],e[6]);S.set(e[8],e[9],e[10]);
   const heading=Math.hypot(F.x,F.z)>1e-3?Math.atan2(-F.z,F.x):place.rotation.y;
   const c=Math.cos(heading),s=Math.sin(heading);
   // How far the car reaches on the map, along its heading and across it, against standing on its wheels.
   const along=v=>Math.abs(v.x*c-v.z*s),over=v=>Math.abs(v.x*s+v.z*c);
   const sx=(BOX[0]*along(F)+BOX[1]*along(S)+BOX[2]/2*along(U))/BOX[0],sz=(BOX[0]*over(F)+BOX[1]*over(S)+BOX[2]/2*over(U))/BOX[1];
   // Its middle: the body's own half height matters once it leans over.
   const lean=1-Math.max(0,U.y),mid=BOX[2]/2*step(.03,.3,lean);
   place.position.set(e[12]+U.x*mid,e[13],e[14]+U.z*mid);place.rotation.y=heading;
   let high=0;
   const tyres=step(.75,.97,U.y);
   for(let i=0;i<4;i++){
    const [x,z]=HUBS[i];
    height[i]=at.set(x,lift?.[i]??0,z).applyMatrix4(axles.matrixWorld).y;
   }
   if(loose&&ground){
    // The lowest point of the body over the ground's mean height.
    let floor=0,low=e[13]+Math.min(0,U.y)*BOX[2]-(1-tyres)*(Math.abs(F.y)*BOX[0]+Math.abs(S.y)*BOX[1]);
    for(let i=0;i<4;i++){
     const [x,z]=HUBS[i],below=ground(place.position.x+x*c+z*s,place.position.z-x*s+z*c);
     const gap=height[i]-below;
     // The map's ground and the drawn one differ by a few centimetres: on its wheels the tyres are right.
     height[i]=tyres<1?below+(height[i]-below)*tyres*(1-step(NOTICE,LOOSE,Math.abs(gap))):height[i]-gap*step(NOTICE,LOOSE,Math.abs(gap));
     floor+=height[i]/4;
    }
    high=Math.max(0,(tyres>=1?e[13]:low)-floor-NOTICE);
   }
   place.updateMatrix();mesh.matrix.copy(back.copy(car.matrixWorld).invert()).multiply(place.matrix);mesh.matrixWorldNeedsUpdate=true;
   const spread=1+Math.min(1.2,.4*high);
   uniforms.heights.value.set(height[0]-e[13],height[1]-e[13],height[2]-e[13],height[3]-e[13]).addScalar(.002+.02*Math.min(3,high));
   uniforms.size.value.set(sx*spread,sz*spread);
   const dry=1-step(0,.5,wet);
   uniforms.dark.value.set(FLOOR*Math.exp(-high/.7)*dry,tyres*Math.exp(-high/.12)*dry);
   mesh.visible=uniforms.dark.value.x>.004;
   return high;
  }};
}
