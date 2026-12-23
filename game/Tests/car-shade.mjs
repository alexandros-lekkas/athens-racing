// The dark under the car lies on the ground, whatever the car does (Tools/car-shade.js).
import assert from 'node:assert/strict';
import * as T from 'three';
import {carShade} from '../Tools/car-shade.js';
const car=new T.Group(),axles=new T.Group(),shade=carShade(),v=new T.Vector3();
car.add(axles,shade.mesh);car.rotation.order='YXZ';
const lie=(y,pitch,roll,options,lift=null,yaw=.7)=>{
 car.position.set(120,y,-40);car.rotation.set(roll,-yaw,pitch,'YXZ');car.updateMatrixWorld(true);
 const high=shade.update(car,axles,lift,options);car.updateMatrixWorld(true);
 const h=shade.uniforms.heights.value,size=shade.uniforms.size.value,dark=shade.uniforms.dark.value;
 const corner=(i,x,z)=>v.set(x,h.getComponent(i),z).applyMatrix4(shade.mesh.matrixWorld).clone();
 return {high,wide:size.x,broad:size.y,floor:dark.x,tyres:dark.y,seen:shade.mesh.visible,
  at:[corner(0,1.265,-.804),corner(1,1.265,.804),corner(2,-1.205,-.804),corner(3,-1.205,.804)]};
};
const near=(a,b,e,what)=>assert.ok(Math.abs(a-b)<e,`${what}: ${a} for ${b}`);
const flat={loose:true,ground:()=>5};
// Standing: under every tyre, full strength, as large as the car.
let s=lie(5,0,0,{});
for(const p of s.at)near(p.y,5.002,1e-3,'on the road');
assert.ok(s.seen&&s.high===0&&s.tyres===1);near(s.wide,1,1e-6,'length');near(s.broad,1,1e-6,'width');
const standing=s;
// On a slope and with one wheel on a kerb the sheet goes along.
s=lie(5,.1,0,{},[0,.12,0,0]);
near(s.at[0].y-s.at[2].y,2.47*Math.sin(.1),.02,'slope');near(s.at[1].y-s.at[0].y,.12,.01,'kerb');
// The land's few centimetres of difference move nothing.
s=lie(5.04,0,0,flat);near(s.at[0].y,5.042,1e-3,'small gap');assert.equal(s.high,0);
// In the air: level on the ground whatever the car's angles, fainter and wider with the height, never growing back.
let last=standing;
for(const up of [.2,.4,.8,1.5,3]){
 s=lie(5+up,-.2,.15,flat);
 for(const p of s.at)assert.ok(p.y>4.9&&p.y<5.12,`flat on the ground at ${up} m: ${p.y}`);
 assert.ok(s.floor<=last.floor&&s.tyres<last.tyres&&s.wide>=last.wide*.97,'softer at '+up);last=s;
}
assert.ok(last.floor<.03);assert.ok(!lie(15,0,0,flat).seen);
// On a hillside below it lies along the hill.
s=lie(9,0,0,{loose:true,ground:x=>5+.3*(x-120)});assert.ok(Math.abs(s.at[0].y-s.at[2].y)>.5);
// On its side it is narrower, on its roof as wide, never with tyre marks, never turned up with the car.
s=lie(5.95,0,Math.PI/2,flat);assert.ok(s.broad<.75&&s.tyres===0&&s.floor>.6);for(const p of s.at)near(p.y,5,.03,'on its side');
s=lie(6.25,0,Math.PI,flat);near(s.broad,1,.02,'on its roof');assert.ok(s.tyres===0&&s.floor>.6);
// Small steps in, small steps out: no jump from the road to the air, over the edge or while rolling.
let was=null;
for(let i=0;i<=400;i++){
 const k=i/400;s=lie(5+2*k*k,-.3*k,3.1*k,flat);
 if(was){assert.ok(Math.abs(s.floor-was.floor)<.03&&Math.abs(s.tyres-was.tyres)<.09&&Math.abs(s.broad-was.broad)<.03,'jump at '+k);
  s.at.forEach((p,n)=>assert.ok(p.distanceTo(was.at[n])<.05,`corner jumps ${p.distanceTo(was.at[n])} at ${k}`));}
 was=s;
}
// Gone over the sea once the car is in it.
assert.ok(!lie(0,0,0,{loose:true,ground:()=>0,wet:1}).seen);
// The sun through the cabin's floor and past the mirrors' thin arms is closed in the shadow's own list.
{
 const {sealed}=await import('../Tools/car-detail.js');
 const corners=[[-.84,.335,.895],[.82,.303,.894],[.82,.303,-.894],[-.84,.335,-.895],[-1.981,.32,.737],[-1.981,.32,-.737]];
 for(const side of [1,-1])for(const [x,y,z] of [[.16,.945,.91],[.27,.945,.91],[.42,.862,.77],[.1,.86,.8]])corners.push([x,y,side*z]);
 const position=new T.BufferAttribute(new Float32Array(corners.flat()),3),index=new T.BufferAttribute(new Uint16Array([0,1,2]),1);
 const more=sealed(position,index);
 assert.equal(more.count,3+48);assert.deepEqual([...more.array.slice(0,3)],[0,1,2]);assert.equal(index.count,3);
 assert.ok(more.array.every(i=>i<corners.length));
 assert.equal(sealed(new T.BufferAttribute(new Float32Array(9),3),index),index,'another shape is left alone');
}
console.log('PASS the car\'s contact shadow: road, kerb, slope, air, side, roof, water');
