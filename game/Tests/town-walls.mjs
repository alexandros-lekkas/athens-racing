// Off the road into the real town, on starts that once went through: a car stops at a wall or a house
// it does not fly over. 60 km/h, 20 degrees out, gas .7, up to 10 s.
//   node Tests/town-walls.mjs [all]   (all: every 60 m on both sides)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import c from '../Content/Course.json' with {type:'json'};
import {liftCliff} from '../Tools/course-terrain.js';
import {buildTown,claimFrontage} from '../Tools/course-town.js';
import {courseColliders} from '../Tools/colliders.js';
import {inside} from '../Tools/town-kit.js';
import {Drive} from '../Tools/browser-drive.js';
import {shopFronts} from '../Tools/night-light.js';
c.street=fs.readdirSync('Content/street').filter(f=>f.endsWith('.json')).sort().map(f=>JSON.parse(fs.readFileSync('Content/street/'+f)));
c.slice=[840,1340];liftCliff(c);claimFrontage(c);
const g=new T.Group(),town=buildTown(g,c);g.userData.scenery={town,placed:[]};
const w=courseColliders(g,c);if(!w.grid?.length)w.finish();
assert.ok(w.terrain,'the ground is there');
// Shop fronts light the pavement at night. night-light.js finds them by the colour of their glow, so a new
// glow value can put them all out without an error (262 in December 2026).
const fronts=shopFronts(g).length;
assert.ok(fronts>=250,`${fronts} shop fronts light the pavement at night, at least 250 expected`);
const near=[];
for(const b of w.bodies)if(b.run&&b.kind!=='rail')for(let q=(b.s/12|0)-1;q<=(b.s/12|0)+1;q++)(near[q]??=[]).push(b);
const local=(b,[x,y])=>[(x-b.x)*b.c+(y-b.y)*b.sn,-(x-b.x)*b.sn+(y-b.y)*b.c];
const crossed=(b,p,q)=>{const [a0,t0]=local(b,p),[a1,t1]=local(b,q);return t0*t1<0&&Math.abs(a0+(a1-a0)*t0/(t0-t1))<b.hl-.3;};
const starts=process.argv[2]==='all'?[-1,1].flatMap(k=>Array.from({length:171},(_,q)=>[260+60*q,k])):[[3200,1],[4820,1],[10400,-1],[7460,-1]];
const through=[];let met=0,over=0;
for(const [s,k] of starts){
  const d=new Drive(c.points);d.attachWorld(w);w.reset?.(d);
  d.s=s;d.offset=3*k;d.speed=d.wheelSpeed=16.7;d.relativeYaw=.35*k;
  let last=null,bad='';
  for(let i=0;i<1200&&!bad;i++){
    d.tick(1/120,{throttle:.7});
    const f=w.frame(d.s),p=[f.x-f.ty*d.offset,f.y+f.tx*d.offset],at=()=>`${s}${k<0?'L':'R'} at ${d.s.toFixed(0)}, ${d.offset.toFixed(1)}`;
    if(last&&Math.hypot(p[0]-last[0],p[1]-last[1])<2)for(const b of near[d.s/12|0]??[])if(crossed(b,last,p)){
      if(d.coast?.airborne&&w.over(b,d.coast.z)){over++;console.log(`${at()}: over a ${b.kind} ${b.top.toFixed(2)} m high, wheels ${(d.coast.z-b.base).toFixed(2)} m up`);continue;}
      bad=`${at()}: through a ${b.kind}`;break;
    }
    if(!bad)for(const b of town.buildings)if(Math.hypot(b.outline[0][0]-p[0],b.outline[0][1]-p[1])<45&&inside(p,b.outline)){bad=`${at()}: in building ${b.index}`;break;}
    last=p;
  }
  if(d.contacts||d.hits)met++;
  if(bad)through.push(bad);
}
assert.deepEqual(through,[],'went through');
console.log(`PASS ${starts.length} starts into the town: ${met} met something, ${over} flew over something low, none went through`);
