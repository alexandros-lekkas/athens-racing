// A struck part's copy is exactly the part, whatever its size, and a retry puts the part back.
// The copies are only as large as the largest part they may be asked for.
import assert from 'node:assert/strict';
import * as T from 'three';
import {debris} from '../Tools/debris.js';

const scene=new T.Scene(),materials=[new T.MeshStandardMaterial(),new T.MeshStandardMaterial()];
// Merged geometry of boxes with 1, 2 and 8 segments, one part each; normals in 16 bits on the second.
function merged(material,short,x0){
 const g=new T.BufferGeometry(),P=[],N=[],I=[],parts=[];
 [1,2,8].forEach((k,j)=>{
  const b=new T.BoxGeometry(1,2,1,k,k,k).translate(x0+j*20,1,j),v0=P.length/3,i0=I.length;
  P.push(...b.attributes.position.array);N.push(...b.attributes.normal.array);for(const i of b.index.array)I.push(i+v0);
  parts.push([v0,P.length/3,i0,I.length]);
 });
 g.setAttribute('position',new T.Float32BufferAttribute(P,3));
 g.setAttribute('normal',short?new T.BufferAttribute(Int16Array.from(N,n=>n*32767),3,true):new T.Float32BufferAttribute(N,3));
 g.setIndex(new T.BufferAttribute(new Uint32Array(I),1));
 const mesh=new T.Mesh(g,material);scene.add(mesh);
 return parts.map((p,j)=>({kind:'bollard',s:0,x:x0+j*20,y:j,down:false,src:{type:'ranges',parts:[[mesh,...p]]}}));
}
const all=[...merged(materials[0],false,0),...merged(materials[1],true,100)];
const late=all.pop(); // arrives after the load and is larger than its pool
const world={bodies:all,events:Array.from({length:64},()=>({id:0})),eventSerial:0,eventCount:0,markSerial:0,marks:[],resetSerial:0,moving:[],impacts:[],frame:(s,f)=>Object.assign(f,{x:0,y:0,z:0,tx:1,ty:0})};
const wreck=debris(scene,world,{});
const copies=()=>wreck.group.children.filter(m=>m.name==='Debris copy');
const bytes=()=>copies().reduce((n,m)=>n+Object.values(m.geometry.attributes).reduce((k,a)=>k+a.array.byteLength,0)+m.geometry.index.array.byteLength,0);
assert.equal(copies().length,20);
const start=bytes();assert.ok(start<2e6,`${start} bytes of copies`);
world.bodies.push(late);

const before=all.map(b=>b.src.parts[0][0].geometry.attributes.position.array.slice());
const corners=(g,i0,i1,shift)=>{const o=[],v=new T.Vector3(),n=new T.Vector3();for(let i=i0;i<i1;i++){const k=g.index.array[i];
 v.fromBufferAttribute(g.attributes.position,k).add(shift);n.fromBufferAttribute(g.attributes.normal,k);o.push(...[...v,...n].map(x=>Math.fround(x)));}return o;};
for(const b of all){
 const [mesh,v0,v1,i0,i1]=b.src.parts[0],want=corners(mesh.geometry,i0,i1,new T.Vector3());
 b.down=true;
 Object.assign(world.events[world.eventSerial%64],{id:++world.eventSerial,body:b,vx:0,vy:0,vz:0,spin:0,strength:1,x:b.x,y:b.y});
 wreck.update(0,{});
 const shown=copies().filter(m=>m.userData.verts===v1-v0&&m.material===mesh.material&&m.geometry.drawRange.count===i1-i0);
 assert.equal(shown.length,1,'one copy, whole');
 const got=corners(shown[0].geometry,0,i1-i0,new T.Vector3().setFromMatrixPosition(shown[0].matrix));
 assert.equal(got.length,want.length);
 assert.ok(got.every((x,i)=>Math.abs(x-want[i])<1e-4),'the copy is the part');
 const y=mesh.geometry.attributes.position.array;for(let v=v0;v<v1;v++)assert.ok(y[v*3+1]<-40,'the part itself has gone');
}
assert.equal(wreck.pieces,6);
wreck.restore();
all.forEach((b,k)=>assert.deepEqual(b.src.parts[0][0].geometry.attributes.position.array,before[k],'a retry puts it back'));
console.log(`PASS debris copies: ${Math.round(start/1024)} KB for two materials`);
