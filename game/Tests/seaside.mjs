// The beaches (Tools/seaside.js) on a plain test shore: what each hour, weather
// and tier draws, the triangle budget, and nothing near the road.
import assert from 'node:assert/strict';
import * as T from 'three';
import {PLACES,seaside,shown,bathing} from '../Tools/seaside.js';

// A straight road along +x with the sea to the right: level for 20 m, then a
// slope to the water 45 m out.
const ground=(x,z)=>z<20?4:Math.max(-1,4-(z-20)*.16);
const points=Array.from({length:3000},(_,i)=>[i*2,0]);
const course={points,shore:points.map(()=>45)},road=new T.Group(),scene=new T.Scene();
road.userData.driveGround=ground;
const preset={name:'day',weather:'clear'};
scene.userData.lightCycle={state:{preset}};
globalThis.window={quality:{tier:'high'}};

const beaches=seaside(scene,road,course);
assert.equal(beaches.meshes.length,1,'only the first place is built while loading');
beaches.finish();
assert.equal(beaches.meshes.length,PLACES.length,'one mesh per place');
assert.equal(new Set(beaches.meshes.map(m=>m.material)).size,1,'one material');

const v=new T.Vector3(),eye=new T.PerspectiveCamera();
for(const m of beaches.meshes){
  const p=m.geometry.attributes.position;
  for(let i=0;i<p.count;i++){
    v.fromBufferAttribute(p,i).add(m.position);
    assert.ok(Number.isFinite(v.x+v.y+v.z),`${m.name}: a vertex without a place`);
    assert.ok(v.z>9,`${m.name}: something ${v.z.toFixed(1)} m from the centre line`);
  }
}

// Triangles drawn with the eye on the road at station s.
const drawn=(s,name,weather,tier='high')=>{
  Object.assign(preset,{name,weather});window.quality.tier=tier;
  eye.position.set(s,5,0);eye.updateMatrixWorld();
  // As the renderer calls it, right before each draw.
  return beaches.meshes.reduce((n,m)=>{m.onBeforeRender(null,scene,eye);return n+m.geometry.drawRange.count/3;},0);
};
// This plain shore has room for every umbrella; the real one, with trees and
// slopes in the way, draws about two thirds of this.
let worst=0;
for(let s=0;s<6000;s+=20)worst=Math.max(worst,drawn(s,'day','clear'));
assert.ok(worst<=62000,`${worst} triangles in reach`);
for(const s of [430,1000,1220,5130]){
  const day=drawn(s,'day','clear'),golden=drawn(s,'golden','clear'),night=drawn(s,'night','clear'),low=drawn(s,'day','clear','low'),potato=drawn(s,'day','clear','potato');
  assert.ok(day>golden&&golden>night&&night>0,`at ${s} m: day ${day}, golden ${golden}, night ${night}`);
  assert.ok(low<day&&potato<low,`at ${s} m: low ${low}, potato ${potato}`);
}
assert.equal(drawn(3000,'day','clear'),0,'nothing drawn out of reach');
for(const w of ['rain','storm'])assert.deepEqual(shown('day',w,'high'),['closed','open'],`${w}: umbrellas folded, nobody out`);
assert.equal(bathing('day','clear'),true);
assert.equal(bathing('day','rain')||bathing('night','clear')||bathing('golden','clear'),false);
console.log(`PASS beaches: ${PLACES.length} places, ${worst} triangles in reach at most`);
