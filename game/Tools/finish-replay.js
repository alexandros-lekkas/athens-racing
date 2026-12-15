import {Box3,Ray,Vector3} from 'three';
import {Ghost} from './ghost.js';

// Cast through each upright post into the Z4 footprint in car-local
// coordinates. Pad the body for the post radius and motion between samples.
const footprint=new Box3(new Vector3(-2.4,-1.15,-1),new Vector3(2.4,1.15,1));
function clearHeight(eye,posts,player,from,to){
  let height=eye.z;
  const ray=new Ray(),hit=new Vector3();
  const steps=Math.ceil((to-from)*60);
  for(let i=0;i<=steps;i++){
    const p=player.at(i===steps?to:from+(to-from)*i/steps);
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw),x=eye.x-p.x,y=eye.y-p.y;
    ray.origin.set(x*c+y*s,y*c-x*s,0);
    for(const post of posts){
      const dx=post.x-eye.x,dy=post.y-eye.y;
      ray.direction.set(dx*c+dy*s,dy*c-dx*s,0).normalize();
      if(!ray.intersectBox(footprint,hit))continue;
      // Along the sightline to the nearest tyre, the fraction of camera
      // height left at the post must clear its top. Ignore posts behind.
      const fraction=1-Math.hypot(dx,dy)/ray.origin.distanceTo(hit);
      if(fraction>0)height=Math.max(height,p.z+(post.top-p.z)/fraction);
    }
  }
  // A run brushing a post mustn't send the camera overhead.
  return Math.min(height,eye.z+3);
}

// The live Drive stays at the line until the replay hands it back to the
// existing brake and orbit sequence. Only the displayed pose is rewound.
export class FinishReplay {
  constructor(drive){
    this.drive=drive;
    this.player=new Ghost('',null);
    this.reset();
  }
  reset(){
    this.active=false;
    this.eye=null;
    this.player.best=null;
  }
  start(samples){
    if(samples.length<12)return;
    const time=samples.at(-6);
    this.player.begin();
    let first=samples.length-12;
    while(first>0&&samples[first]>time-8)first-=6;
    this.player.best={time,samples:samples.slice(first)};
    this.startTime=Math.max(samples[0],time-8);
    this.duration=time-this.startTime;
    this.elapsed=0;
    this.active=this.duration>0;
    if(!this.active)return;
    const side=Math.sign(this.drive.offset)||1;
    const posts=[];
    for(const b of this.drive.world?.bodies??[]){
      if(b.gone||b.down||(b.kind!=='delineator'&&b.kind!=='bollard'))continue;
      if(b.s<samples[first+5]-5||b.s>samples.at(-1)+5)continue;
      posts.push({x:b.x,y:b.y,top:this.drive.at(b.s).z+b.h});
    }
    // Keep each pan fixed. Include the frame before the cut because frame()
    // advances elapsed after sampling the pose (play.js caps dt at 100 ms).
    this.eyes=[.26,.59,.94].map((anchor,i)=>{
      const s=this.player.at(this.startTime+this.duration*anchor).s,road=this.drive.at(s);
      const offset=-side*(this.drive.courseWidth(s)-.55);
      const eye={x:road.x-Math.sin(road.yaw)*offset,y:road.y+Math.cos(road.yaw)*offset,z:road.z+.78};
      const from=this.startTime+Math.max(0,this.duration*i/3-.1);
      const to=i===2?time:this.startTime+this.duration*(i+1)/3;
      if(posts.length)eye.z=clearHeight(eye,posts,this.player,from,to);
      return eye;
    });
  }
  frame(p,dt){
    if(!this.active)return;
    if(this.elapsed>=this.duration-1e-8){this.active=false;return;}
    const t=this.startTime+this.elapsed;
    const point=this.player.at(t);
    const before=this.player.at(Math.max(this.startTime,t-.05));
    const after=this.player.at(Math.min(this.player.best.time,t+.05));
    const span=Math.min(.05,this.elapsed)+Math.min(.05,this.duration-this.elapsed);
    Object.assign(p,point,{
      speed:(after.s-before.s)/span,roll:point.s/.33,
      pitch:this.drive.axleChord(point.s).pitch,
      groundPitch:0,groundRoll:0,groundLift:0,wheelLift:null,
      bodyPitch:0,bodyRoll:0,axlePitch:0,axleForward:0,axleUp:0,
      lateral:0,slip:0,scrape:0,shake:0
    });
    this.elapsed=Math.min(this.duration,this.elapsed+dt);
  }
  camera(camera,p){
    if(!this.active)return;
    // Fixed roadside positions, panning through two passes and the line.
    // Keep the car on the unobscured side of the results sheet.
    const shot=this.eyes[Math.min(2,Math.floor(3*this.elapsed/this.duration))];
    const eye=camera.position.set(shot.x,shot.z,shot.y);
    const x=p.x+1.15*Math.cos(p.yaw),z=p.y+1.15*Math.sin(p.yaw);
    const dx=x-eye.x,dz=z-eye.z,d=Math.hypot(dx,dz)||1;
    const fov=Math.max(5,Math.min(58,2*Math.atan(3.65/d)*180/Math.PI));
    const shift=Math.tan(fov*Math.PI/360)*camera.aspect*.36;
    camera.lookAt(x+dz*shift,p.z+.68,z-dx*shift);
    camera.fov=fov;
    camera.updateProjectionMatrix();
    this.eye=eye.clone();
  }
}
