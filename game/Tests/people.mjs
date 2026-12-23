// Nobody stands in a wall: the town's people (Tools/course-town.js) and everything on the
// beaches (Tools/seaside.js) against the street's walls, fences, hedges and shelters as built.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import c from '../Content/Course.json' with {type:'json'};
import {liftCliff,groundAt} from '../Tools/course-terrain.js';
import {buildTown,claimFrontage} from '../Tools/course-town.js';
import {courseStreet} from '../Tools/course-street.js';
import {courseColliders} from '../Tools/colliders.js';
import {seaside} from '../Tools/seaside.js';
import {standing} from '../Tools/town-props.js';
c.street=fs.readdirSync('Content/street').filter(f=>f.endsWith('.json')).sort().map(f=>JSON.parse(fs.readFileSync('Content/street/'+f)));
c.slice=[840,1340];liftCliff(c);claimFrontage(c);
const g=new T.Group(),scene=new T.Scene(),town=buildTown(g,c);
courseStreet(g,c,c.street);g.updateMatrixWorld(true);g.userData.scenery={town,placed:[]};
const w=courseColliders(g,c);if(!w.grid?.length)w.finish();
const people=standing.filter(q=>q[3]==='wall');
// People are solid bodies themselves, at their own spot.
const walls=w.bodies.filter(b=>b.box&&/^(wall|fence|hedge|shelter)$/.test(b.kind)&&!people.some(q=>Math.hypot(q[0]-b.x,q[1]-b.y)<.01));
assert.ok(walls.some(b=>Math.abs(b.s-650)<4),'the sea-side wall at 650 is there');
const cells=new Map(),key=(x,y)=>(x>>3)+','+(y>>3);
for(const b of walls)for(let x=b.x-b.hl-8;x<b.x+b.hl+16;x+=8)for(let y=b.y-b.hl-8;y<b.y+b.hl+16;y+=8){
  const k=key(x,y);if(!cells.has(k))cells.set(k,new Set());cells.get(k).add(b);}
const hit=(x,y,r)=>[...cells.get(key(x,y))??[]].find(b=>{const X=x-b.x,Y=y-b.y;
  return Math.abs(X*b.c+Y*b.sn)<b.hl+r&&Math.abs(Y*b.c-X*b.sn)<b.hw+r;});
const bad=[];
// Somebody up on a balcony leaves nothing solid on the ground below; everybody on the ground is solid.
const body=q=>w.bodies.some(b=>b.kind==='wall'&&!b.box&&Math.hypot(q[0]-b.x,q[1]-b.y)<.01);
const up=people.filter(q=>q[4]-groundAt(q[0],q[1])>2),down=people.filter(q=>!up.includes(q));
assert.ok(up.length>5&&down.length>100,`${up.length} people on balconies, ${down.length} on the ground`);
assert.equal(up.filter(body).length,0,'invisible posts under people on balconies');
const tables=standing.filter(q=>q[3]==='table'&&q[4]-groundAt(q[0],q[1])>2);
assert.equal(tables.filter(q=>w.bodies.some(b=>b.kind==='table'&&Math.hypot(q[0]-b.x,q[1]-b.y)<.01)).length,0,'invisible tables under balconies');
console.log(`${up.length} people and ${tables.length} tables on balconies leave nothing on the ground`);
assert.equal(down.filter(q=>!body(q)).length,0,'people on the ground a car drives through');
// Walls end where they are drawn (Tests/hitboxes.mjs): somebody may lean on one, but not stand in it.
for(const [x,z] of people){const b=hit(x,z,.12);if(b)bad.push(`a person in the ${b.kind} at ${b.s.toFixed(0)}`);}
globalThis.window={quality:{tier:'high'}};
scene.userData.lightCycle={state:{preset:{name:'day',weather:'clear'}}};
const beaches=seaside(scene,g,c);beaches.finish();
let points=0;
for(const m of beaches.meshes){
  const p=m.geometry.attributes.position,met=new Set();
  for(let i=0;i<p.count;i++){points++;const b=hit(p.getX(i)+m.position.x,p.getZ(i)+m.position.z,.02);if(b)met.add(`${b.kind} at ${b.s.toFixed(0)}`);}
  for(const k of met)bad.push(`beach ${m.name} in the ${k}`);
}
assert.deepEqual(bad,[],'standing in something');
console.log(`PASS ${people.length} people and ${beaches.meshes.length} beaches (${points} vertices) clear of ${walls.length} walls`);
