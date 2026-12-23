// The chase view over kerbs, into a wall and between physics steps.
import assert from 'node:assert/strict';
import {PerspectiveCamera,Object3D} from 'three';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld} from '../Tools/contact.js';
import {chaseCamera} from '../Tools/chase-camera.js';

const points=Array.from({length:301},(_,i)=>[2*i,0,4,2]);
function film({speed,angle,rail=false,hz=60,seconds=3,round=0}){
  const w=new ContactWorld(points,{urban:()=>true,limit:14});
  if(rail){w.terrain=()=>4;for(let i=0;i<580;i+=2)w.addRail(i,i+2,[i,4,8],[i+2,4,8]);}
  w.finish();
  const d=new Drive(points);d.attachWorld(w);
  d.s=30;d.offset=4.6;d.relativeYaw=angle;d.speed=d.wheelSpeed=speed;
  const camera=new PerspectiveCamera(56,16/9,.1,1000),car=new Object3D(),follow=chaseCamera(camera);
  follow.shake=0;
  const out=[];let t=0;
  for(let i=1;i<=seconds*hz;i++){
    const at=round?Math.round(i*1000/hz/round)*round/1000:i/hz,dt=at-t;t=at;
    d.tick(dt,{throttle:.3});
    const p=d.pose(),c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    p.lift=d.lift;p.offset=d.offset;p.ahead=d.remainder;
    // As Tools/play.js places it: where the car is at the frame's own time.
    car.position.set(p.x+p.ahead*(p.speed*c-p.lateral*s),p.z+.012+p.groundLift,p.y+p.ahead*(p.speed*s+p.lateral*c));
    follow.update(p,car,dt,{mode:0,aspect:16/9});
    const q=camera.position;
    out.push({x:q.x,y:q.y,z:q.z,dt,v:p.speed,body:car.position.y-q.y,far:Math.hypot(q.x-car.position.x,q.z-car.position.z)});
  }
  return out.slice(8);
}
const range=a=>Math.max(...a)-Math.min(...a);
for(const [speed,angle] of [[17,.07],[28,.07],[17,.26]]){
  const f=film({speed,angle});
  let worst=0;
  for(let i=2;i<f.length;i++)worst=Math.max(worst,Math.abs(f[i].y-2*f[i-1].y+f[i-2].y)*3600);
  assert.ok(worst<8,'the view stays steady over a kerb: '+worst.toFixed(1)+' m/s2');
  assert.ok(range(f.map(q=>q.body))>.08,'and the car is seen riding over it');
}
const hit=film({speed:17,angle:.35,rail:true});
for(let i=1;i<hit.length;i++)assert.ok(Math.abs(hit[i].far-hit[i-1].far)<.03,'a hit does not jerk the camera along its boom');
for(const hz of [60,75,120,144,240]){
  const f=film({speed:33,angle:0,hz,seconds:2,round:.1});
  for(let i=1;i<f.length;i++){
    const share=Math.hypot(f[i].x-f[i-1].x,f[i].z-f[i-1].z)/(f[i].v*f[i].dt);
    assert.ok(Math.abs(share-1)<.05,hz+' Hz: a frame moves '+share.toFixed(2)+' of its true travel');
  }
}
console.log('PASS steady chase view over kerbs and hits, even motion at 60 to 240 Hz');

// A car that has spun and starts to roll the other way: the direction of
// travel flips end for end. The eye swings round, it doesn't whip.
{
  const camera=new PerspectiveCamera(56,16/9,.1,1000),car=new Object3D(),follow=chaseCamera(camera);
  let last=null,step=0;
  for(let i=0;i<240;i++){
    const speed=Math.min(6,-14+i*.25);
    follow.update({yaw:0,speed,lateral:0},car,1/60,{mode:0,aspect:16/9});
    const q=camera.position;
    if(last&&i>2)step=Math.max(step,Math.hypot(q.x-last.x,q.z-last.z));
    last=q.clone();
  }
  assert.ok(step<.5,'the eye moves '+step.toFixed(2)+' m in a frame');
  assert.ok(last.x<-5&&Math.abs(last.z)<.5,'and ends behind the car');
  console.log('PASS the view swings round after a spin instead of whipping');
}

// The cockpit: wider and livelier with speed, the head moves with the car, the same at any frame
// rate, and nothing at all with Motion on Minimal.
{
  function ride(kmh,{hz=60,level=1,brake=0,yawRate=0,lift=1,seconds=3}={}){
    const follow=chaseCamera(new PerspectiveCamera(56,16/9,.1,1000));follow.shake=level;
    let speed=kmh/3.6,last=null,low=9,high=-9;
    for(let i=0;i<seconds*hz;i++){
      speed=Math.max(0,speed-brake/hz);
      last=follow.cockpitOffset({speed,yawRate,lift,z:0},1/hz).clone();
      if(i>hz){low=Math.min(low,last.y);high=Math.max(high,last.y);}
    }
    return {wide:follow.cockpitWide,head:last,tremble:high-low};
  }
  const [slow,mid,fast]=[60,120,200].map(v=>ride(v));
  assert.ok(slow.wide>.3&&mid.wide>slow.wide+.6&&fast.wide>mid.wide+1&&ride(250).wide<=3,'wider with speed, never over 3 degrees');
  assert.ok(slow.tremble<.0004&&fast.tremble>.001&&fast.tremble<.002,'a tremor under 2 mm: '+fast.tremble);
  const brake=ride(200,{brake:9.8,seconds:2}),bend=ride(120,{yawRate:.8*9.81/33.3});
  assert.ok(brake.head.x>.01&&brake.head.x<.02,'forward under braking '+brake.head.x);
  assert.ok(bend.head.z<-.004&&bend.head.z>-.012,'outwards in a left bend '+bend.head.z);
  for(const hz of [30,144]){
    const other=ride(200,{hz,brake:9.8,seconds:2});
    assert.ok(Math.abs(other.head.x-brake.head.x)<.001&&Math.abs(other.wide-brake.wide)<.06,hz+' Hz: the same head and view');
  }
  const still=ride(200,{level:0,brake:9.8,yawRate:.1,lift:1.4,seconds:2});
  assert.ok(still.wide===0&&still.head.length()<1e-6,'Motion Minimal: a still head and a fixed view');
  console.log('PASS cockpit: +'+[slow,mid,fast].map(r=>r.wide.toFixed(1)).join('/')+' degrees at 60/120/200, head and view the same at 30 to 144 Hz, still on Minimal');
}
// Other players' cars lean as the physics leans the player's own.
{
  const {bodyLean,leaning}=await import('../Tools/car-lean.js');
  for(const [name,start,input,seconds] of [['braking',50,{brake:.6},1.2],['bend',30,{throttle:.3,steer:.12},2]]){
    const d=new Drive(points),lean=leaning();d.s=30;d.offset=0;d.speed=d.wheelSpeed=start;
    let speed=start,own=0,far=0;
    for(let i=0;i<seconds*60;i++){
      d.tick(1/60,input);
      bodyLean(lean,(d.speed-speed)*60,d.speed*d.yawRate,1/60);speed=d.speed;
      if(Math.abs(d.bodyPitch)>Math.abs(own)||name==='bend')own=name==='bend'?d.bodyRoll:d.bodyPitch;
      if(Math.abs(lean.pitch)>Math.abs(far)||name==='bend')far=name==='bend'?lean.roll:lean.pitch;
    }
    assert.ok(Math.abs(own)>.008,name+': the own car leans '+own);
    assert.ok(Math.abs(far-own)<.25*Math.abs(own),name+': '+far+' against '+own);
    console.log('PASS '+name+': own car '+(own*57.3).toFixed(2)+' degrees, other player '+(far*57.3).toFixed(2));
  }
}
// Each hub stands at its own tyre's radius, less the 2 mm the tyre is pressed into the road.
{
  const {hubHeight,PRESS}=await import('../Tools/car-lean.js'),{Mesh,CylinderGeometry}=await import('three');
  for(const r of [.3298,.3306,.3375]){const hub=new Object3D();hub.position.y=.335;assert.equal(hubHeight(hub),.335);hub.add(new Mesh(new CylinderGeometry(r,r,.25,64).rotateX(Math.PI/2)));assert.ok(Math.abs(hubHeight(hub)-r+PRESS)<1e-4);}
  console.log('PASS every tyre size meets the road');
}
