// From game: node Tests/wheels.mjs. Use both real Blender outputs, without
// the road or a renderer. Keep performance and fit constraints per axle.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {gunzipSync} from 'node:zlib';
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
// The cap every full-detail wheel was built to: the first stock wheel's count.
const stock=wheels.map(h=>Math.max(15530,h.children.reduce((n,o)=>n+o.geometry.index.count/3,0)));
const pivots=wheels.map(h=>h.position.clone());
const axles=new T.Group(),phantom=new T.Group(),rival=new T.Group();
car.add(axles);axles.add(...wheels);
for(const h of wheels){
 const pale=h.clone();pale.traverse(o=>{if(o.isMesh)o.material=new T.MeshBasicMaterial({transparent:true});});
 phantom.add(pale);rival.add(h.clone());
}
const quality={tier:'high'},camera=new T.PerspectiveCamera();
const data=gunzipSync(await readFile('Generated/tyre.rgba.gz'));
const batch=wheelBatches(wheels,quality,library,phantom,data);
// Stock and optional castings must use the same graded rubber. Check the
// actual GLB section, independent of the exported node transform.
for(const [name,diameter,width,aspect] of [
 ['19F',19,255,35],['19R',19,275,35],['18F',18,255,40],['18R',18,275,40],
 ['18NF',18,225,45],['18NR',18,255,40]]){
 const rubber=low=>library.getObjectByName('Tyre'+name+low).children.find(o=>o.material.name==='Z4_Tire').geometry;
 const g=rubber(''),{uv,position}=g.attributes;
 const radius=diameter*12.7+width*aspect/100;
 g.computeBoundingBox();
 assert.ok(Math.abs(g.boundingBox.max.y*1000-radius)<.1,name+' crown');
 assert.ok(Math.abs((g.boundingBox.max.z-g.boundingBox.min.z)*1000-width)<.1,name+' section');
 assert.ok(radius<365,'inside the 368 mm wheel opening and 3 mm return');
 assert.equal(uv.count,position.count);
 assert.equal(rubber('Low').index.count/3,504,name+' unchanged low casing');
 assert.ok(g.index.count/3<=5836+1500,name+' triangle budget');
 const grooves=new Set();
 for(let i=0;i<position.count;i++){
  const d=(uv.getY(i)-.5)*400;
  if(Math.abs(d)<85&&Math.hypot(position.getX(i),position.getY(i))*1000<radius-6)
   grooves.add(Math.round(d*10));
 }
 assert.equal(grooves.size,8,name+' two floor edges in each of four channels');
 for(let i=0;i<g.index.count;i+=3){
  const u=[0,1,2].map(j=>uv.getX(g.index.getX(i+j)));
  assert.ok(Math.max(...u)-Math.min(...u)<.04,'no UV jump across the closing triangle');
 }
}
const counts=new Map(),textures=new Set();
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
 // The hidden stand-in the warm-up prepares the far wheels from, for the screen and the mirrors.
 quality.tier='potato';batch.frame(camera);
 assert.ok(!batch.far.visible&&batch.far.parent===wheels[0].parent.parent);
 assert.equal(batch.far.material,wheels[0].children[0].material,'warms the far wheels\' own material');
 assert.equal(batch.far.geometry,wheels[0].children[0].geometry);
 for(const tier of ['high','potato','high']){
  quality.tier=tier;batch.frame(camera);
  const low=tier==='potato',triangles=[];
  for(const [i,h] of wheels.entries()){
   assert.equal(h.children.length,1,'one wheel batch');
   assert.ok(h.position.equals(pivots[i]));
   const mesh=h.children[0],g=mesh.geometry;
   assert.ok(mesh.material.vertexColors&&mesh.castShadow);
   assert.equal(g.groups.length,0);
   assert.equal(!!g.attributes.uv,!low);
   const shader={...T.ShaderLib.physical,uniforms:{}};
   mesh.material.onBeforeCompile(shader);
   if(low)assert.ok(!shader.uniforms.tyreMap);
   else{
    textures.add(shader.uniforms.tyreMap.value);
    const blur=shader.uniforms.tyreBlur.value;
    batch.frame(camera,.016,0,-24);
    assert.deepEqual(blur.toArray(),[0,1],'rear wheelspin');
    batch.frame(camera,.016,4,20);
    assert.ok(blur.x>0&&blur.x<1&&blur.y===1);
    batch.frame(camera,.016,0,0);
    assert.deepEqual(blur.toArray(),[0,0]);
    assert.ok(g.attributes.finish.array.includes(i<2?-1:-2),'axle tag');
   }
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
assert.equal(textures.size,1,'one tyre atlas across axles and designs');
const [texture]=textures;
assert.ok(texture.generateMipmaps);
let bytes=0;
for(let x=texture.image.width,y=texture.image.height;x||y;x>>=1,y>>=1)bytes+=4*Math.max(1,x)*Math.max(1,y);
console.log('Tyre atlas RGBA8 incl. mipmaps',bytes,'bytes');
entry.dispose();
assert.equal(cleanLook({design:'798m',wheels:'nonsense'}).wheels,'ferric-grey');
assert.equal(cleanLook({design:'799m',wheels:'gold-bronze'}).wheels,'bicolour');
assert.equal(cleanLook({design:'bogus'}).design,'standard');
console.log('Wheel triangles per front/rear, one draw each',Object.fromEntries(counts));
