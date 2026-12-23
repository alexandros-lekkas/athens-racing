// Vegetation culling (bandCulling in Tools/course-flora.js) skips whole runs
// of plants. It must keep exactly the plants a check of every one keeps, in
// the same order, also after plants are hidden, shown, moved or added.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';

const src=readFileSync(new URL('../Tools/course-flora.js',import.meta.url),'utf8');
const from=src.indexOf('export const SHADOW={margin'),to=src.indexOf('// Soft dark contact patch');
assert.ok(from>0&&to>from);
const REACH=200;
const {bandCulling,liveBands,SHADOW}=new Function('T',`const V3=T.Vector3,BANDS={near:[[0,0,0,${REACH}]]},liveBands=new Map();let drawRenderer;function warmFlora(){}
${src.slice(from,to).replace(/^export /gm,'')}
return {bandCulling,liveBands,SHADOW};`)(T);
let seed=7;const R=()=>(seed=(seed*16807)%2147483647)/2147483647;
const N=1200,mesh=new T.BatchedMesh(N+40,20000,60000,new T.MeshBasicMaterial());mesh.sortObjects=false;
const geos=[],kinds=[];
for(let i=0;i<12;i++){
 const g=new T.BoxGeometry(1+R()*3,2+R()*6,1+R()*3,1+i%3,1,1);
 g.setAttribute('sway',new T.BufferAttribute(new Float32Array(g.attributes.position.count).fill(i%3*2+.3),1));
 geos.push(mesh.addGeometry(g));kinds.push(i%3);
}
const plant=x=>{const m=new T.Matrix4().compose(new T.Vector3(x,R()*20,R()*60-30),new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),R()*6),new T.Vector3(1,1+R(),1));mesh.setMatrixAt(mesh.addInstance(geos[Math.floor(R()*12)]),m);};
for(let i=0;i<N;i++)plant(i/N*500-250+R()*20);
const bands=[new T.Vector4(-1,0,60,90),new T.Vector4(20,25,80,120),new T.Vector4(40,50,150,190)];liveBands.set(mesh.material,bands);
const proxy=geos.map((g,i)=>i%4===3?-1:geos[(i+1)%12]),big=geos.map((g,i)=>i%2),eye=new T.Vector3();
bandCulling(mesh,REACH,{autoWarm:true,eye,counts:{}},proxy,big,{kind:'near',shadowOnly:false});
const renderer={coordinateSystem:T.WebGLCoordinateSystem,info:{render:{calls:0,triangles:0}}};

// Every plant on its own, slightly inside and slightly outside each limit:
// what is clearly in must be drawn, what is clearly out must not.
const m4=new T.Matrix4(),at=new T.Vector3(),ball=new T.Sphere(),clip=new T.Matrix4(),frustum=new T.Frustum(),dir=new T.Vector3();
function check(camera){
 const shadow=camera.isOrthographicCamera,drawn=new Set(),n=mesh._multiDrawCount,ids=mesh._indirectTexture.image.data;
 for(let k=0;k<n;k++){if(k)assert.ok(ids[k]>ids[k-1],'in order');drawn.add(ids[k]);}
 clip.copy(camera.projectionMatrix);
 frustum.setFromProjectionMatrix(clip.multiply(camera.matrixWorldInverse));
 let r2=0,wide=false;const centre=new T.Vector3().copy(camera.position);
 if(shadow){const half=camera.right;wide=half>SHADOW.wide;r2=half*1.42+SHADOW.margin;camera.getWorldDirection(dir);centre.addScaledVector(dir,(eye.y-2-centre.y)/dir.y);}
 mesh._instanceInfo.forEach((inst,i)=>{
  const g=inst.geometryIndex;mesh.getMatrixAt(i,m4);at.setFromMatrixPosition(m4);
  mesh.getBoundingSphereAt(g,ball).applyMatrix4(m4);
  let away;
  if(!inst.visible||!inst.active)away=Infinity;
  else if(shadow)away=proxy[g]<0||wide&&!big[g]?Infinity:Math.hypot(at.x-centre.x,at.z-centre.z)-r2;
  else{const d=at.distanceTo(camera.position),b=bands[kinds[g]];away=Math.max(d-b.w,b.x-d,d-bands[0].w);}
  for(const p of frustum.planes)away=Math.max(away,-p.distanceToPoint(ball.center)-ball.radius);
  if(away<-.2)assert.ok(drawn.has(i),`plant ${i} is in view and missing`);
  if(away>.2&&(shadow||away===Infinity||away>1))assert.ok(!drawn.has(i),`plant ${i} is drawn ${away.toFixed(1)} m outside`);
 });
 return n;
}
let kept=0;
for(let f=0;f<240;f++){
 const p=new T.Vector3(R()*500-250,2+R()*5,R()*40-20);let camera;
 if(f%3===2){const h=f%2?25:100;camera=new T.OrthographicCamera(-h,h,h,-h,1,800);camera.position.copy(p).add(new T.Vector3(200,120,50));camera.lookAt(p);}
 else{camera=new T.PerspectiveCamera(60,1.6,.1,4000);camera.position.copy(p);camera.rotation.set(R()*.4-.2,R()*6,0,'YXZ');}
 camera.updateMatrixWorld();eye.copy(p);
 if(f%20===10){
  for(let k=0;k<30;k++)mesh.setVisibleAt(Math.floor(R()*N),R()>.5);
  for(let k=0;k<5;k++)mesh.setMatrixAt(Math.floor(R()*N),m4.makeTranslation(R()*500-250,0,R()*60-30).clone());
  if(f<200)plant(R()*500-250);
 }
 mesh.onBeforeRender(renderer,{},camera,mesh.geometry,mesh.material);
 kept+=check(camera);
}
assert.ok(kept>3000,'the passes drew something');
console.log(`PASS vegetation culling: ${kept} plants over 240 passes, the same as checking each`);
