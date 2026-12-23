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

// Off the road under a bank (as at 810 R): the ground lifts the eye and the new ray meets a wall. The eye
// stays 2 m from the car and above the bank.
{
  const {Object3D,Mesh,BoxGeometry,PerspectiveCamera}=await import('three');
  const {LOOK}=await import('../Tools/look.js');
  const car=new Object3D(),body=new Mesh(new BoxGeometry(4.3,1.2,1.8));body.position.y=.6;car.add(body);car.position.set(0,1,0);
  let near=9,under=9,lifted=0;
  for(const edge of [1.2,1.6,2.5,4])for(const rise of [1,2,3,4])for(const wall of [.8,1.4,2.2,3])for(const up of [.9,1.5,2.1]){
    const root=new Object3D(),m=new Mesh(new BoxGeometry(.3,9,8));m.name='Shore_Limestone_Rocks';m.position.set(-wall,4.5+LOOK.pivot+up,0);root.add(m);
    root.updateMatrixWorld(true);car.updateMatrixWorld(true);
    const ground=x=>x<-edge?1+rise:1,camera=new PerspectiveCamera(55,16/9,.1,1e3),view=lookAround(canvas,{ground});
    view.world(root,car);
    for(let i=0;i<90;i++){
      camera.position.set(-6,2.6,0);camera.lookAt(3,1.7,0);camera.updateMatrixWorld(true);
      view.frame(1/60,0,true,false,false,18);view.chase(camera,car,0,1/60);
      const p=camera.position;
      near=Math.min(near,Math.hypot(p.x,p.y-1-LOOK.pivot,p.z));under=Math.min(under,p.y-ground(p.x));
      if(p.y>3.5)lifted++;
    }
  }
  assert.ok(lifted>0,'the bank never lifted the eye');
  assert.ok(near>=LOOK.nearest-.01&&under>=LOOK.clearance-.01,`nearest ${near.toFixed(2)} m, ${under.toFixed(2)} m above the ground`);
  console.log('PASS under a bank the eye stays out of the car and above the ground');
}

// Stopped with the tail against a wall, as at 7440 R: the wall may not push the eye into the car.
{
  const {Object3D,Mesh,BoxGeometry,PerspectiveCamera}=await import('three');
  const {LOOK}=await import('../Tools/look.js');
  let near=9;
  for(const gap of [1.6,1.9,2.4])for(const tall of [2,9]){
    const car=new Object3D(),body=new Mesh(new BoxGeometry(4.3,1.2,1.8));body.position.y=.6;car.add(body);
    const root=new Object3D(),wall=new Mesh(new BoxGeometry(.3,tall,30));wall.name='Shore_Limestone_Rocks';wall.position.set(-gap,tall/2,0);root.add(wall);
    root.updateMatrixWorld(true);
    const camera=new PerspectiveCamera(55,16/9,.1,1e3),view=lookAround(canvas,{ground:()=>0});view.world(root,car);
    for(let i=0;i<240;i++){
      // Backs up to the wall, then stands.
      car.position.set(Math.max(0,6-i/60*4),0,0);car.updateMatrixWorld(true);
      camera.position.set(car.position.x-6,2.4,0);camera.lookAt(car.position.x+3,.7,0);camera.updateMatrixWorld(true);
      view.frame(1/60,0,true,false,false,i<90?-4:0);view.chase(camera,car,0,1/60);
      near=Math.min(near,Math.hypot(camera.position.x-car.position.x,camera.position.y-LOOK.pivot,camera.position.z));
    }
  }
  assert.ok(near>=LOOK.nearest-.01,`a wall behind the car pushes the eye to ${near.toFixed(2)} m`);
  console.log('PASS a wall behind the car leaves the eye outside it');
}
