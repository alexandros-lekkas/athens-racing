// From game: node Tests/wheels.mjs. Use both real Blender outputs, without
// the road or a renderer. Keep performance and fit constraints per axle.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {wheelBatches} from '../Tools/wheel-batch.js';
import {WHEEL_OPTIONS,cleanLook,wireLook,readWire} from '../Tools/car-look.js';
import {lookOK} from '../Tools/peer-room.js';
import {driverProfile,PROFILE_KEY} from '../Tools/profile.js';

async function load(name){
 const bytes=await readFile('Generated/'+name+'.glb');
 return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')).scene;
}
const [car,library]=await Promise.all(['car','wheels'].map(load));
const wheels=['FL','FR','RL','RR'].map(id=>car.getObjectByName('Wheel_'+id));
const stock=wheels.map(h=>h.children.reduce((n,o)=>n+o.geometry.index.count/3,0));
const pivots=wheels.map(h=>h.position.clone());
const axles=new T.Group(),phantom=new T.Group(),rival=new T.Group();
car.add(axles);axles.add(...wheels);
for(const h of wheels){
 const pale=h.clone();pale.traverse(o=>{if(o.isMesh)o.material=new T.MeshBasicMaterial({transparent:true});});
 phantom.add(pale);rival.add(h.clone());
}
const quality={tier:'high'},camera=new T.PerspectiveCamera();
const batch=wheelBatches(wheels,quality,library,phantom);
const counts=new Map();
const rivalOption=WHEEL_OPTIONS.find(w=>w.design==='772');
const entry=batch.dress(rival,rivalOption);
const peer=rival.getObjectByName('Wheel_FL').children[0];
let raw=JSON.stringify({v:1,seeded:true,medals:{gold:1,silver:1},totals:{distance:260000,runs:12,clean:12}});
const store={getItem:key=>key===PROFILE_KEY?raw:null,setItem(key,v){if(key===PROFILE_KEY)raw=v;}};
for(const w of WHEEL_OPTIONS){
 const pair={wheels:w.id,design:w.design};
 const profile=driverProfile(store);
 const look=profile.setLook(pair);
 assert.equal(look.wheels,w.id);assert.equal(look.design,w.design);
 assert.deepEqual(driverProfile(store).look,look,'persists through fresh profile');
 assert.deepEqual(readWire(lookOK(wireLook(look))),look,'room round trip');
 batch.refresh(w);
 for(const tier of ['high','potato','high']){
  quality.tier=tier;batch.frame(camera);
  const low=tier==='potato',triangles=[];
  for(const [i,h] of wheels.entries()){
   assert.equal(h.children.length,1,'one wheel batch');
   assert.ok(h.position.equals(pivots[i]));
   const mesh=h.children[0],g=mesh.geometry;
   assert.ok(mesh.material.vertexColors&&mesh.castShadow);
   assert.equal(g.groups.length,0);
   assert.equal(g.attributes.finish.count,g.attributes.position.count);
   assert.equal(g.attributes.color.count,g.attributes.position.count);
   const count=g.index.count/3;
   assert.ok(count>0&&count<=(low?3100:stock[i]),g.name+' '+count);
   triangles.push(count);
   if(!g.boundingBox)g.computeBoundingBox();
   const b=g.boundingBox;
   assert.ok(b.max.y>.321&&b.max.y<.345&&b.min.y<-.321,g.name+' rolling diameter');
   assert.ok(b.min.z<-.108&&b.max.z>.075,g.name+' width');
   const mirror=phantom.getObjectByName(h.name).children[0];
   assert.ok(mirror.material.transparent&&mirror.geometry.name.endsWith('/true'));
   assert.ok(mirror.geometry.name.startsWith(w.design+'/'));
  }
  assert.equal(triangles[0],triangles[1]);assert.equal(triangles[2],triangles[3]);
  assert.equal(peer.geometry.name,'772/ferric-grey/F/'+low,'independent rival');
  counts.set(w.design+'/'+w.id+'/'+tier,[triangles[0],triangles[2]]);
 }
 rival.position.z=25;batch.frame(camera);
 assert.equal(peer.geometry.name,'772/ferric-grey/F/true');
 assert.match(wheels[0].children[0].geometry.name,/false$/);
 rival.position.z=0;
}
entry.dispose();
assert.equal(cleanLook({design:'798m',wheels:'nonsense'}).wheels,'ferric-grey');
assert.equal(cleanLook({design:'799m',wheels:'gold-bronze'}).wheels,'bicolour');
assert.equal(cleanLook({design:'bogus'}).design,'standard');
console.log('Wheel triangles per front/rear, one draw each',Object.fromEntries(counts));
