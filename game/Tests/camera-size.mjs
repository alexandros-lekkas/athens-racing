// The HUD is dirty when lookAround runs. Reading the layout on every frame
// can cost several milliseconds even when the mouse has never moved.
import assert from 'node:assert/strict';
import {lookAround} from '../Tools/look.js';

const events=new Map();
globalThis.addEventListener=(k,f)=>events.set(k,f);
globalThis.document={head:{append(){}},createElement:()=>({}),documentElement:{addEventListener(){}},body:{dataset:{}}};
let reads=0,resize,height=720;
const canvas={style:{},get clientWidth(){reads++;return 1280;},get clientHeight(){reads++;return height;}};
globalThis.ResizeObserver=class{
 constructor(cb){resize=cb;}
 observe(el){assert.equal(el,canvas);}
};
const look=lookAround(canvas);
const tick=()=>look.frame(1/60,1,true,false,false,0);
for(let i=0;i<120;i++)tick();
assert.equal(reads,2);
height=900;
resize();
tick();tick();
assert.equal(reads,4);
height=450;
events.get('resize')();
tick();tick();
assert.equal(reads,6);
console.log('PASS camera samples layout only at startup and resize');

// A rock the car drives through stands between the pivot and the eye. The
// camera must neither enter the car nor cut to it.
{
  const {Object3D,Mesh,BoxGeometry,PerspectiveCamera,Vector3}=await import('three');
  const {LOOK}=await import('../Tools/look.js');
  const root=new Object3D(),rock=new Mesh(new BoxGeometry(3,4,4));rock.name='Shore_Limestone_Rocks';root.add(rock);
  const car=new Object3D(),body=new Mesh(new BoxGeometry(4.3,1.2,1.8));body.position.y=.6;car.add(body);
  const camera=new PerspectiveCamera(55,16/9,.1,1e3),view=lookAround(canvas,{ground:()=>-1});
  const rel=new Vector3(),last=new Vector3();
  root.updateMatrixWorld(true);view.world(root,car);
  let near=9,jump=0;
  for(let i=0;i<150;i++){
    car.position.set(-20+i/60*18,1,0);car.updateMatrixWorld(true);
    camera.position.set(car.position.x-6,3,0);camera.lookAt(car.position.x+3,1.7,0);camera.updateMatrixWorld(true);
    view.frame(1/60,0,true,false,false,18);
    view.chase(camera,car,0,1/60);
    rel.copy(camera.position).sub(car.position);
    near=Math.min(near,Math.hypot(rel.x,rel.y-LOOK.pivot,rel.z));
    if(i)jump=Math.max(jump,rel.distanceTo(last));
    last.copy(rel);
  }
  assert.ok(near>=LOOK.nearest-.01&&jump<.5,`nearest ${near} m, largest jump ${jump} m`);
  console.log('PASS camera stays out of the car when scenery passes through it');
}
