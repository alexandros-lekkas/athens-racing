// Main-pass draw order, parts the cabin hides and depth-first vegetation
// (Tools/draw-order.js), without a WebGL context.
// Usage: node Tests/draw-order.mjs
import assert from 'node:assert/strict';
import * as T from 'three';
import {drawOrder} from '../Tools/draw-order.js';

const calls=[];
let target=null,sort=null;
const renderer={
 setOpaqueSort(f){sort=f;},
 getRenderTarget(){return target;},
 renderBufferDirect(camera,scene,geometry,material,object){calls.push([object.name,material.name]);}
};
const camera=new T.PerspectiveCamera(),other=new T.PerspectiveCamera();
const car=new T.Group();
const box=(name,x,parent=car)=>{
 const m=new T.Mesh(new T.BoxGeometry(.2,.2,.2),new T.MeshStandardMaterial({name}));
 m.name=name;m.position.x=x;parent.add(m);return m;
};
const dash=box('Interior_1',.8),bonnet=box('Body_1',2.5),wheelGroup=new T.Group();
wheelGroup.name='Wheel_FL';car.add(wheelGroup);
const tyre=box('Wheel_FL_1',1.6,wheelGroup),rim=box('Steering_1',.4);
// The lamps at both ends are out of sight from the seat; the bonnet is not.
const body=new T.Group();body.name='Body';car.add(body);
const tail=box('Z4_TailCore',-2,body);tail.name='Body_2';
car.updateMatrixWorld(true);
let inside=false;
const glass=new Set();let small=null;
const order=drawOrder({renderer,camera,car,cockpit:()=>inside,small:()=>small});
assert.equal(order.hiddenParts,2);
camera.position.set(0,0,0);camera.updateMatrixWorld(true);
order.frame(1000);

// Ranks: the car nearest part first, then what stands on the ground,
// vegetation, paint, asphalt, ground, far hills, the sea.
const item=(object,material=object.material,z=0)=>({object,material,z,id:object.id,groupOrder:0,renderOrder:object.renderOrder});
const world=name=>{const m=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({name}));m.name=name;return m;};
const names=['Saronic_Gulf','Mainland','Course asphalt 5632','Relief far cover','Course markings 5632','Street flora near:0','Riviera buildings detail','Something new'];
const decal=world('Decal');decal.material.depthWrite=false;
const sky=world('Sky');sky.renderOrder=1000;
const list=[sky,decal,...names.map(world),bonnet,tyre,dash,rim].map(o=>item(o));
list.sort(sort);
assert.deepEqual(list.map(i=>i.object.name),['Steering_1','Interior_1','Wheel_FL_1','Body_1',
 'Riviera buildings detail','Something new','Street flora near:0','Course markings 5632','Course asphalt 5632','Mainland','Relief far cover','Saronic_Gulf','Decal','Sky']);
// Within a rank the order is Three's: material, then depth.
const a=world('Props near'),b=world('Props near');
b.material=a.material;
assert.ok(sort(item(a,a.material,5),item(b,b.material,9))<0);
assert.ok(sort(item(a,a.material,9),item(b,b.material,5))>0);
// The ranks follow the camera, at most four times a second.
camera.position.set(3,0,0);camera.updateMatrixWorld(true);
order.frame(1100);
assert.ok(dash.userData.drawRank<bonnet.userData.drawRank);
order.frame(1300);
assert.ok(bonnet.userData.drawRank<dash.userData.drawRank);

// Wheels are skipped only from the driver's seat, only in the main view.
const scene=new T.Scene();
const draw=(view,o,material=o.material)=>{calls.length=0;renderer.renderBufferDirect(view,scene,o.geometry,material,o,null);return calls.map(c=>c[1]);};
order.frame(2000);
assert.deepEqual(draw(camera,tyre),['Wheel_FL_1']);
inside=true;order.frame(2001);
assert.deepEqual(draw(camera,tyre),[]);
assert.deepEqual(draw(camera,tail),[]);
assert.deepEqual(draw(camera,bonnet),['Body_1']);
assert.deepEqual(draw(other,tail),['Z4_TailCore']);
assert.deepEqual(draw(camera,dash),['Interior_1']);
assert.deepEqual(draw(other,tyre),['Wheel_FL_1']); // mirror, probe, shadow
target={};
assert.deepEqual(draw(camera,tyre),['Wheel_FL_1']); // an unrelated target
target=null;inside=false;order.frame(2002);

// Specks are left out of the small mirrors, and only there.
{
 const bin=world('Bin_trim'),road=world('Course asphalt 0'),mirrorView={};
 glass.add(mirrorView);
 target=mirrorView;
 assert.equal(draw(other,bin).length,1); // Medium and High
 small=glass;order.frame(2003);
 assert.deepEqual(draw(other,bin),[]);
 assert.equal(draw(other,road).length,1);
 target={};assert.equal(draw(other,bin).length,1); // probe or warm-up
 target=null;assert.equal(draw(camera,bin).length,1);
 small=null;order.frame(2004);
}

// Vegetation: depth first, then lit, in the main view; one draw elsewhere.
const leaf=world('Flora near:1');
leaf.material.name='leaf';
Object.defineProperty(leaf.material.userData,'depthFirst',{value:{pre:new T.MeshBasicMaterial({name:'pre'}),shade:new T.MeshBasicMaterial({name:'lit'})}});
assert.deepEqual(draw(camera,leaf),['pre','lit']);
assert.deepEqual(draw(other,leaf),['leaf']);
target={};
assert.deepEqual(draw(camera,leaf),['leaf']);
target=null;
const depth=new T.MeshDepthMaterial({name:'shadow'});
assert.deepEqual(draw(camera,leaf,depth),['shadow']);
console.log('PASS draw ranks, camera-ordered car parts, wheels hidden from the seat, depth-first vegetation');

// Parked contact patches return after a mirror pass without uploading
// the same transforms again. Movement and LOD changes still refresh them.
const {plantProps}=await import('../Tools/props.js');
const lot=plantProps(new T.Group(),[{model:'scooter',x:0,y:0,z:0},{model:'scooter',x:2000,y:0,z:0}]);
const patches=lot.getObjectByName('Parked contact');
const renderLot=(x,offscreen=false)=>{
 camera.position.set(x,0,0);camera.updateMatrixWorld();
 lot.update(camera);
 patches.onBeforeRender({getRenderTarget:()=>offscreen?{}:null});
 return [patches.count,patches.instanceMatrix.version,patches.instanceMatrix.array[12]];
};
assert.deepEqual(renderLot(0),[1,1,0]);
assert.deepEqual(renderLot(0,true),[0,1,0]);
assert.deepEqual(renderLot(0),[1,1,0]);
lot.near.setMatrixAt(0,new T.Matrix4().makeTranslation(2,0,0));
assert.deepEqual(renderLot(0),[1,2,2]);
assert.deepEqual(renderLot(1000),[0,2,2]);
assert.deepEqual(renderLot(2000),[1,3,2000]);
console.log('PASS parked contact uploads follow lot membership and moved vehicles');
