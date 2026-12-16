// Car-to-car contact for one locally simulated car against other cars it does
// not simulate (network players, AI traffic, a ghost made solid). Pure maths:
// no Three.js, no DOM, no network. Every function works in the ground plane of
// the driving model: x and y in metres, yaw in radians with the nose along
// (cos yaw, sin yaw), velocities in m/s, yaw rate in rad/s.
//
// The rule that keeps it fair with latency: the response is one-sided. `touch`
// reports what should happen to OUR car only (a velocity change, a yaw kick and
// a small position correction). The other car's owner runs the same code on
// their side and moves their own car. Both halves together make an ordinary
// two-body collision between equal masses, and neither side ever teleports the
// other.
//
//   const pairs=contactPairs();
//   each physics step, for each other car `o` (id, x, y, yaw, vx, vy, w, solid):
//     const hit=touch(me,o,pairs,dt);
//     if(hit){ apply hit.dvx, hit.dvy, hit.dw, hit.dx, hit.dy to the local car; }
//   pairs.sweep(ids) when the set of other cars changes.
// For the game's car model use driveState(drive) for `me` and applyToDrive(drive,hit).
// Other modules (AI traffic, rivals) can share it: give each car an id and its ground state.

// The Z4's footprint about its centre of mass (Tools/contact.js CAR: 4.33 m by
// 1.86 m) and its yaw inertia over mass, Iz/m in m² (Tools/z4.js yawInertia).
export const CAR={half:2.16,wide:.93,inertia:1.38};
// Bounce of a bumper-to-bumper hit and the scrub along the touching panels.
const RESTITUTION=.18,FRICTION=.28;
// Each side removes its own half of an overlap at this rate (1/s), never faster
// than SHOVE m/s. Soft on purpose: the other driver must see some overlap for
// their half of the push to exist at all.
const RELAX=7,SHOVE=3.2;
// After a hit, the other car is assumed to have received the equal and opposite
// kick until its own packets say so. The assumption fades over this time (s).
const ECHO=.28;
// Cars that start on top of each other (grid, reset, a late packet) stay ghosts
// to one another until they have been apart for this long (s).
const CLEAR=.35;
// Deeper than this and the overlap is a spawn or a network jump, not a crash.
const BURIED=2.2;
// Largest velocity change of one contact step (m/s); a 250 km/h closing speed gives about 40.
const MAX_DV=16;
// Largest yaw-rate change of one contact step (rad/s): a tap must never spin a car.
const MAX_DW=.35;
// Share of the rigid-body yaw kick the car keeps (tyres grip and resist the turn).
const SPIN=.4;

const corners=(c,box)=>{
  const fx=Math.cos(c.yaw),fy=Math.sin(c.yaw),h=box.half,w=box.wide;
  return [[c.x+fx*h-fy*w,c.y+fy*h+fx*w],[c.x+fx*h+fy*w,c.y+fy*h-fx*w],
    [c.x-fx*h+fy*w,c.y-fy*h-fx*w],[c.x-fx*h-fy*w,c.y-fy*h+fx*w]];
};

// Separating-axis test for two rectangles. Returns null when apart, otherwise
// the shallowest overlap: depth (m), the unit normal pointing from `b` to `a`,
// and a contact point inside the overlap.
export function overlap(a,b,boxA=CAR,boxB=CAR){
  const dx=a.x-b.x,dy=a.y-b.y,reach=Math.hypot(boxA.half,boxA.wide)+Math.hypot(boxB.half,boxB.wide);
  if(dx*dx+dy*dy>reach*reach)return null;
  const ca=Math.cos(a.yaw),sa=Math.sin(a.yaw),cb=Math.cos(b.yaw),sb=Math.sin(b.yaw);
  let depth=Infinity,nx=0,ny=0;
  for(const [ax,ay] of [[ca,sa],[-sa,ca],[cb,sb],[-sb,cb]]){
    const ra=boxA.half*Math.abs(ax*ca+ay*sa)+boxA.wide*Math.abs(-ax*sa+ay*ca);
    const rb=boxB.half*Math.abs(ax*cb+ay*sb)+boxB.wide*Math.abs(-ax*sb+ay*cb);
    const d=dx*ax+dy*ay,gap=ra+rb-Math.abs(d);
    if(gap<=0)return null;
    if(gap<depth){depth=gap;nx=d<0?-ax:ax;ny=d<0?-ay:ay;}
  }
  // The contact point: the mean of each car's corners that lie inside the other.
  let px=0,py=0,n=0;
  const inside=(p,c,box)=>{
    const rx=p[0]-c.x,ry=p[1]-c.y,f=Math.cos(c.yaw),s=Math.sin(c.yaw);
    return Math.abs(rx*f+ry*s)<=box.half+1e-6&&Math.abs(-rx*s+ry*f)<=box.wide+1e-6;
  };
  for(const p of corners(a,boxA))if(inside(p,b,boxB)){px+=p[0];py+=p[1];n++;}
  for(const p of corners(b,boxB))if(inside(p,a,boxA)){px+=p[0];py+=p[1];n++;}
  if(n){px/=n;py/=n;}else{px=(a.x+b.x)/2;py=(a.y+b.y)/2;}
  return {depth,nx,ny,px,py};
}

// Per-pair memory: whether the pair has cleared an initial overlap, and the
// kick the other car is assumed to have taken from the last hit.
export function contactPairs(){
  const map=new Map();
  return {
    get(id){
      let p=map.get(id);
      if(!p)map.set(id,p={clear:0,solid:false,ex:0,ey:0,touching:false});
      return p;
    },
    // A car that reset, was towed or reconnected must clear the other again.
    ghost(id){const p=map.get(id);if(p){p.solid=false;p.clear=0;p.ex=p.ey=0;p.touching=false;}},
    ghostAll(){for(const id of map.keys())this.ghost(id);},
    sweep(ids){for(const id of map.keys())if(!ids.has(id))map.delete(id);},
    // The other browser saw a hit we did not: assume their car took their kick, so our
    // own late detection of the same overlap does not add a second one.
    remote(id,dvx,dvy){const p=this.get(id);p.ex+=dvx;p.ey+=dvy;p.touching=true;},
    solid(id){return !!map.get(id)?.solid;},
    clear(){map.clear();}
  };
}

// One physics step of contact between our car `me` and another car `o`.
// `o.solid===false` (stale packets, a car being recovered) keeps the pair apart
// as ghosts. `o.share` is our share of the collision: 0.5 for two cars of equal
// mass that each respond in their own browser, 1 for an obstacle that cannot move.
// `pairs.remote(id,dvx,dvy)` records a hit the other browser saw and sent.
// Returns null when nothing touches, else the change for OUR car:
//   dvx, dvy  velocity change (m/s)      dw   yaw-rate change (rad/s)
//   dx, dy    position correction (m)    speed  closing speed of a fresh hit (m/s), else 0
//   nx, ny    contact normal towards us  px, py  contact point   depth  overlap (m)
export function touch(me,o,pairs,dt,box=CAR,other=CAR){
  const pair=pairs.get(o.id);
  const fade=Math.exp(-dt/ECHO);
  pair.ex*=fade;pair.ey*=fade;
  const hit=o.solid===false?null:overlap(me,o,box,other);
  // A car that stops being hittable must clear us again before it counts.
  if(o.solid===false&&pair.solid)pairs.ghost(o.id);
  if(!pair.solid){
    // Ghosts until apart: count clear time while the boxes do not overlap.
    if(o.solid===false||hit){pair.clear=0;return null;}
    pair.clear+=dt;
    if(pair.clear>=CLEAR)pair.solid=true;
    return null;
  }
  if(!hit){pair.touching=false;return null;}
  if(hit.depth>BURIED){pairs.ghost(o.id);return null;}
  const {nx,ny,depth,px,py}=hit,share=Math.min(1,Math.max(.5,o.share??.5));
  // Velocity of each car at the contact point, the other with its assumed reaction.
  const rx=px-me.x,ry=py-me.y,ox=px-o.x,oy=py-o.y,w=me.w||0,ow=o.w||0;
  const mvx=me.vx-w*ry,mvy=me.vy+w*rx;
  const ovx=o.vx+pair.ex-ow*oy,ovy=o.vy+pair.ey+ow*ox;
  const rvx=mvx-ovx,rvy=mvy-ovy,vn=rvx*nx+rvy*ny;
  let dvx=0,dvy=0,dw=0,speed=0;
  if(vn<0){
    // Two equal cars: each takes half of the change in closing speed.
    const jn=-(1+RESTITUTION)*vn*share;
    const tx=-ny,ty=nx,vt=rvx*tx+rvy*ty;
    const jt=-Math.sign(vt)*Math.min(FRICTION*jn,Math.abs(vt)*share);
    dvx=jn*nx+jt*tx;dvy=jn*ny+jt*ty;
    // A bad packet must never fling the car: no single hit changes it by more than MAX_DV.
    const dv=Math.hypot(dvx,dvy);
    if(dv>MAX_DV){dvx*=MAX_DV/dv;dvy*=MAX_DV/dv;}
    // The impulse acts at the contact point: an off-centre hit turns the car.
    // Only a share of it, as the tyres resist; full rigid-body spin feels like ice.
    dw=Math.max(-MAX_DW,Math.min(MAX_DW,SPIN*(rx*dvy-ry*dvx)/box.inertia));
    if(share<1){pair.ex-=dvx;pair.ey-=dvy;}
    if(!pair.touching||-vn>1.5)speed=-vn;
  }
  pair.touching=true;
  const push=Math.min(depth*(1-Math.exp(-RELAX*dt)),SHOVE*dt)*share;
  return {dvx,dvy,dw,dx:nx*push,dy:ny*push,speed,nx,ny,px,py,depth};
}

// The game's car (Tools/browser-drive.js Drive) stores road coordinates and
// body-frame velocity. These two convert to and from the ground frame above.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const wrap=a=>a-2*Math.PI*Math.round(a/(2*Math.PI));
export function driveState(drive){
  const f=drive.at(drive.s),yaw=f.yaw+drive.relativeYaw,c=Math.cos(yaw),s=Math.sin(yaw);
  const speed=drive.speed||0,lateral=drive.lateral||0;
  return {x:f.x-Math.sin(f.yaw)*drive.offset,y:f.y+Math.cos(f.yaw)*drive.offset,yaw,
    vx:speed*c-lateral*s,vy:speed*s+lateral*c,w:drive.yawRate||0};
}
export function applyToDrive(drive,hit){
  const f=drive.at(drive.s),yaw=f.yaw+drive.relativeYaw,c=Math.cos(yaw),s=Math.sin(yaw);
  const before=drive.speed||0;
  drive.speed=before+hit.dvx*c+hit.dvy*s;
  drive.lateral=(drive.lateral||0)-hit.dvx*s+hit.dvy*c;
  drive.yawRate=clamp((drive.yawRate||0)+hit.dw,-8,8);
  drive.wheelSpeed=(drive.wheelSpeed||0)+drive.speed-before;
  if(hit.dx||hit.dy){
    const tx=Math.cos(f.yaw),ty=Math.sin(f.yaw);
    const scale=Math.max(.5,1-wrap(drive.at(drive.s+.5).yaw-drive.at(drive.s-.5).yaw)*drive.offset);
    const next=clamp(drive.s+(hit.dx*tx+hit.dy*ty)/scale,0,drive.length);
    drive.offset+=-hit.dx*ty+hit.dy*tx;
    // Keep the heading in the world while the road frame under the car moves.
    drive.relativeYaw=wrap(yaw-drive.at(next).yaw);
    drive.s=next;
  }
}

// Run contact after every fixed physics step of a Drive (1/120 s), so fast cars
// cannot tunnel through each other at low frame rates.
//   others(step)  -> [{id,x,y,yaw,vx,vy,w,solid,share}] where the other cars are now
//   enabled()     -> whether contact is on at all
//   hit(h,o)      -> after a response was applied (sound, shake, telemetry)
//   send(id,dvx,dvy) -> report a fresh hit to the other car's browser (optional)
// `struck(id,dvx,dvy)` applies a hit the other browser reported and we missed.
// A jump of our own car (tow, reset, recovery, a grid move) makes every pair a
// ghost again until it is clear; `ghosting` says so for the network.
export function attachCarContact(drive,{others,enabled=()=>true,hit=()=>{},send=null}){
  const pairs=contactPairs(),base=drive.fixedStep,STEP=1/120;
  let last=null,ghostUntil=0,clock=0;
  // Clock (s) of the last fresh hit with each car, seen here or reported from there.
  const seen=new Map(),sent=new Map();
  drive.fixedStep=function(controls){
    base.call(this,controls);
    clock+=STEP;
    if(!enabled()){last=null;return;}
    let me=driveState(this);
    if(last&&Math.hypot(me.x-last.x,me.y-last.y)>2.5){pairs.ghostAll();ghostUntil=clock+1;}
    if(this.finished||this.coast?.wet||this.coast?.airborne){last=me;return;}
    for(const o of others(STEP)){
      const h=touch(me,o,pairs,STEP);
      if(!h)continue;
      applyToDrive(this,h);hit(h,o);
      if(h.speed>.5&&Math.hypot(h.dvx,h.dvy)>.3){
        if(send&&clock-(sent.get(o.id)??-1)>.3){sent.set(o.id,clock);send(o.id,h.dvx,h.dvy);}
        seen.set(o.id,clock);
      }else if(h.speed>0)seen.set(o.id,clock);
      me=driveState(this);
    }
    last=me;
  };
  return {pairs,get ghosting(){return clock<ghostUntil;},
    // The other browser saw a hit this one missed: take the opposite kick now, once.
    // `near` is where this browser estimates the reporting car to be: a report only
    // counts when that car is within a bumper's reach of ours.
    struck(id,dvx,dvy,near){
      if(!enabled()||drive.finished||clock-(seen.get(id)??-1)<.4)return false;
      if(!near||![dvx,dvy].every(Number.isFinite)||Math.hypot(dvx,dvy)>16)return false;
      const me=driveState(drive);
      if(!overlap(me,near,CAR,{half:CAR.half+1,wide:CAR.wide+1}))return false;
      seen.set(id,clock);
      applyToDrive(drive,{dvx:-dvx,dvy:-dvy,dw:0,dx:0,dy:0});
      pairs.remote(id,dvx,dvy);
      return true;
    },
    reset(){pairs.ghostAll();last=null;ghostUntil=clock+1;},
    detach(){drive.fixedStep=base;}};
}
