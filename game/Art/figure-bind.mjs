// The driver's rest pose and the cabin round it, for Art/figure.py.
// Run: node Art/figure-bind.mjs <folder>
// Writes bind.json (the arm bones' rest matrices, shoulder, elbow and wrist
// of both arms as Tools/driver.js poses them) and cabin.pos / cabin.idx (the
// cabin's triangles in shell space, for the light reaching the driver) and
// hands.json (the hands on the wheel, for the light versions).
import fs from 'node:fs';
import path from 'node:path';
import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';

const here=path.resolve(import.meta.dirname,'..'),out=process.argv[2];
if(!out)throw Error('usage: node Art/figure-bind.mjs <folder>');
fs.mkdirSync(out,{recursive:true});
globalThis.self??=globalThis;globalThis.ProgressEvent??=class{};
// The scene of a GLB without its textures (Node has no image decoder).
async function scene(file){
 const io=new NodeIO().registerExtensions(ALL_EXTENSIONS),doc=await io.read(path.join(here,file));
 for(const t of doc.getRoot().listTextures())t.dispose();
 const b=await io.writeBinary(doc);
 return new Promise((yes,no)=>new GLTFLoader().parse(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'',g=>yes(g.scene),no));
}
const car=await scene('Generated/car.glb'),shell=new T.Group();car.add(shell);
for(const n of ['Body','Interior','Steering','Windshield'])shell.add(car.getObjectByName(n));
const {createDriver}=await import('../Tools/driver.js');
const person=createDriver(car,{model:await scene('Generated/hands.glb')});
person.skeleton.pose();
const bones={};
person.skeleton.bones.forEach((b,i)=>{if(/^(upper|fore|hand)/.test(b.name))bones[b.name]=person.skeleton.boneInverses[i].clone().invert().toArray();});
fs.writeFileSync(path.join(out,'bind.json'),JSON.stringify({bones,hands:person.hands.map(h=>({S:h.shoulder.toArray(),E:h.elbow.toArray(),W:h.wrist.toArray()}))}));

{
 const m=person.handsMesh,v=new T.Vector3(),at=[];
 person.reset();person.update({},0,{view:0});person.group.updateMatrixWorld(true);m.skeleton.update();
 for(let i=0;i<m.geometry.attributes.position.count;i++){m.getVertexPosition(i,v);at.push(+v.x.toFixed(5),+v.y.toFixed(5),+v.z.toFixed(5));}
 fs.writeFileSync(path.join(out,'hands.json'),JSON.stringify({v:at,t:[...m.geometry.index.array]}));
}
const pos=[],idx=[],v=new T.Vector3();
shell.updateMatrixWorld(true);
for(const n of ['Interior','Body','Windshield','Steering'])shell.getObjectByName(n).traverse(m=>{
 if(!m.isMesh)return;
 const g=m.geometry,base=pos.length/3;
 for(let i=0;i<g.attributes.position.count;i++){v.fromBufferAttribute(g.attributes.position,i).applyMatrix4(m.matrixWorld);shell.worldToLocal(v);pos.push(v.x,v.y,v.z);}
 for(let k=0;k<g.index.count;k++)idx.push(base+g.index.getX(k));
});
fs.writeFileSync(path.join(out,'cabin.pos'),Buffer.from(new Float32Array(pos).buffer));
fs.writeFileSync(path.join(out,'cabin.idx'),Buffer.from(new Uint32Array(idx).buffer));
console.log(`${Object.keys(bones).length} bones, ${idx.length/3} cabin triangles in ${out}`);
