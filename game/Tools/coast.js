// The road suspension handles kerbs and the first strip of verge. Beyond
// that, follow the terrain mesh, letting gravity take over at a drop.
// Four rules hold here, each with a case in Tests/hillside.mjs. The car is
//  1. never under the ground, however steep and however it got there;
//  2. never through a body, on its wheels or off them, unless it flies over its top;
//  3. never faster down than gravity;
//  4. never pulled up a face for free: climbing costs the height gained.
// The car's own wheels (Tools/contact.js CAR.hubs), forward and left of the pose.
const FRONT=1.265,REAR=-1.205,TRACK=.804,RIDE=14,LIFT=5; // 1/s, m/s
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
export function coastStep(car,world,dt){
  // Off its wheels the car skips the tyres (Tools/browser-drive.js), but a wall is still a wall:
  // contact.js lets it over only what is lower than the car flies.
  if(car.coast?.airborne&&!car.coast.wet){
    // The flight has already aged the last hit and its shake by this step.
    car.impact.age-=dt;car.shake*=Math.exp(dt/.35);
    world.step(car,dt,car.prior);
    if(!car.coast)return;
  }
  const f=world.frame(car.s),out=Math.abs(car.offset)-f.w;
  if(out<.5&&!car.coast)return;
  // Start from the road pose and hand back to it, so neither end shows a step.
  const road=car.axleChord(car.s),tilt=road.pitch+(car.roadPitch||0);
  const placed=!car.coast&&out>1; // a car set down out here never drove over the verge
  const c=car.coast??={z:road.z,vz:0,up:0,pitch:tilt,roll:0,wet:0,blend:0};
  if(out<.5&&!c.wet&&Math.abs(c.z-road.z)<.01&&Math.abs(c.pitch-tilt)<.004&&Math.abs(c.roll)<.004){car.coast=null;return;}
  // Use the same arc length and heading as Drive.pose. The contact grid's
  // uniformly spaced stations can land on a different face on steep cuts.
  const pose=car.at(car.s);
  const x=pose.x-car.offset*Math.sin(pose.yaw),y=pose.y+car.offset*Math.cos(pose.yaw);
  const h=world.terrain(x,y),shore=world.shore?.[world.index(car.s)];
  // A missing terrain triangle inland isn't water. Return from the
  // edge of the authored map through the normal timed recovery.
  // Tools/reverse.js runs the route backwards: the sea is then on the left.
  const seaward=(world.seaSide??1)*car.offset;
  const water=h<=0&&(h!==-1||seaward>=shore-2);
  // Far inland the road projection folds over on tight bends. Recover
  // beyond the playable scenery instead of pushing against a hidden wall.
  if(!water&&!c.wet&&((h===-1&&out>10)||(seaward<0&&out>55))){
    world.recover(car);
    return;
  }
  if(!c.wet){
    const blend=clamp((out-.5)/2,0,1);
    const yaw=car.relativeYaw+pose.yaw,cs=Math.cos(yaw),sn=Math.sin(yaw);
    const under=(a,b)=>{
      const v=world.terrain(x+a*cs-b*sn,y+a*sn+b*cs);
      return v===-1?h:v;
    };
    // Stand on the four wheels, not on the point under the middle: a ledge
    // then lifts one axle at a time.
    const fl=under(FRONT,TRACK),fr=under(FRONT,-TRACK),rl=under(REAR,TRACK),rr=under(REAR,-TRACK);
    const mean=(fl+fr+rl+rr)/4,ahead=(fl+fr-rl-rr)/2/(FRONT-REAR),across=(fl+rl-fr-rr)/4/TRACK;
    const target=water?0:h===-1?road.z:road.z+(mean-road.z)*blend;
    const pitch=tilt+(clamp(Math.atan(ahead),-.65,.65)-tilt)*blend;
    const roll=clamp(Math.atan(across),-.65,.65)*blend;
    if(placed){c.z=target;c.pitch=pitch;c.roll=roll;c.blend=blend;}
    // How fast the ground under the wheels rises. The car moves over the map, so this is the slope itself,
    // however steep: from the clamped lean, a fast car sank into a steep cut.
    const grade=Math.tan(tilt);
    const climb=car.speed*(grade+(ahead-grade)*blend)+car.lateral*across*blend+(h===-1?0:(blend-c.blend)/dt*(mean-road.z));
    c.blend=blend;
    const fell=c.airborne;
    c.vz-=9.81*dt;
    c.airborne=c.z+c.vz*dt>target+.06;
    if(c.airborne)c.z+=c.vz*dt;
    else{
      // Ride up and down on the springs: along the slope, plus a critically
      // damped pull to the ground, never faster than LIFT up a wall. A landing arrives with its own speed.
      if(fell)c.up=Math.max(-3,c.vz-climb);
      c.up=Math.min(LIFT,c.up+(RIDE*RIDE*(target-c.z-climb*dt)-2*RIDE*c.up)*dt);
      // Over an edge it drops no faster than it can fall.
      const rise=Math.max(climb+c.up,c.vz);
      c.z=water?target:c.z+rise*dt;
      c.vz=Math.min(0,rise);
      // The drivetrain already carries the road's own grade. Going up, the height gained is paid for in full,
      // however steep; the lean alone stops at 37 degrees.
      const up=(ahead-grade)*blend,dv=-9.81*(up*car.speed>0?up:Math.sin(pitch)-Math.sin(tilt))*dt;
      car.speed+=dv;car.wheelSpeed+=dv;
      // Across the slope it pulls sideways, and the tyres hold what they can.
      const pull=across*blend;
      car.lateral-=9.81*pull*dt;
      // Standing on the brakes holds it only up to the tyres' grip.
      if(Math.abs(pull)>1.1*(car.groundGrip?.[0]??1)&&Math.abs(car.lateral)<.4)car.lateral=-.4*Math.sign(pull);
      if(water){
        c.wet=dt;
        car.onEdge=car.inContact=false;
        car.lastContact=null;
        car.shake=.35;
      }
    }
    const t=1-Math.exp(-8*dt);
    if(c.airborne){c.high=c.z-target;world.pose(car,car.prior);}
    c.pitch+=t*((c.z>target+.4?-.28:pitch)-c.pitch);
    c.roll+=t*(roll-c.roll);
  }else{
    c.wet+=dt;
    c.z=-.18*(1-Math.exp(-5*c.wet))-.55*c.wet;
    c.pitch+=(-.24-c.pitch)*dt*2;
    c.roll+=(.12-c.roll)*dt;
    if(c.wet>=4.5)world.recover(car);
  }
}
