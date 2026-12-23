import {takeOff,fly} from './flight.js';
// The road suspension handles kerbs and the first strip of verge. Beyond
// that, follow the terrain mesh. At a drop, over a crest or into the sea the
// car becomes a free body (Tools/flight.js) until it stands on its wheels again.
// Four rules hold here, each with a case in Tests/hillside.mjs. The car is
//  1. never under the ground, however steep and however it got there;
//  2. never through a body, on its wheels or off them, unless it flies over its top;
//  3. never faster down than gravity;
//  4. never pulled up a face for free: climbing costs the height gained.
// The car's own wheels (Tools/contact.js CAR.hubs), forward and left of the pose.
const FRONT=1.265,REAR=-1.205,TRACK=.804,RIDE=14,LIFT=5; // 1/s, m/s
const HOP=.16; // m a car thrown up by a crest must clear the ground by: less than the wheels follow on their springs
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
// Where the car stands at its place on the route, worked out by stand().
const S={out:0,tilt:0,road:0,water:false,h:0,mean:0,blend:0,ahead:0,across:0,grade:0,target:0,pitch:0,roll:0,gone:false};
function stand(car,world){
  const f=world.frame(car.s),out=S.out=Math.abs(car.offset)-f.w;
  const road=car.axleChord(car.s),tilt=S.tilt=road.pitch+(car.roadPitch||0);
  S.road=road.z;
  // Use the same arc length and heading as Drive.pose. The contact grid's
  // uniformly spaced stations can land on a different face on steep cuts.
  const pose=car.at(car.s);
  const x=pose.x-car.offset*Math.sin(pose.yaw),y=pose.y+car.offset*Math.cos(pose.yaw);
  const h=S.h=world.terrain(x,y),shore=world.shore?.[world.index(car.s)];
  // A missing terrain triangle inland isn't water. Return from the
  // edge of the authored map through the normal timed recovery.
  // Tools/reverse.js runs the route backwards: the sea is then on the left.
  const seaward=(world.seaSide??1)*car.offset;
  const water=S.water=h<=0&&(h!==-1||seaward>=shore-2);
  // Far inland the road projection folds over on tight bends. Recover
  // beyond the playable scenery instead of pushing against a hidden wall.
  S.gone=!water&&((h===-1&&out>10)||(seaward<0&&out>55));
  const blend=S.blend=clamp((out-.5)/2,0,1);
  const yaw=car.relativeYaw+pose.yaw,cs=Math.cos(yaw),sn=Math.sin(yaw);
  const under=(a,b)=>{
    const v=world.terrain(x+a*cs-b*sn,y+a*sn+b*cs);
    return v===-1?h:v;
  };
  // Stand on the four wheels, not on the point under the middle: a ledge
  // then lifts one axle at a time.
  const fl=under(FRONT,TRACK),fr=under(FRONT,-TRACK),rl=under(REAR,TRACK),rr=under(REAR,-TRACK);
  const mean=S.mean=(fl+fr+rl+rr)/4,ahead=S.ahead=(fl+fr-rl-rr)/2/(FRONT-REAR),across=S.across=(fl+rl-fr-rr)/4/TRACK;
  S.target=water?0:h===-1?road.z:road.z+(mean-road.z)*blend;
  S.pitch=tilt+(clamp(Math.atan(ahead),-.65,.65)-tilt)*blend;
  S.roll=clamp(Math.atan(across),-.65,.65)*blend;
  S.grade=Math.tan(tilt);
}
const climbing=car=>car.speed*(S.grade+(S.ahead-S.grade)*S.blend)+car.lateral*S.across*S.blend;
export function coastStep(car,world,dt,controls){
  if(car.coast?.airborne){
    const down=fly(car,world,dt,controls);
    if(!down||!car.coast)return;
    // It stands. The tyres take over where the ground is where they expect it: at once if the car is no
    // higher than that, else when it has settled.
    stand(car,world);
    const c=car.coast;
    if(S.water||down<2&&c.z>S.target+.05)return;
    const climb=climbing(car),run=Math.hypot(car.speed,car.lateral),along=run>1?Math.hypot(1,climb/run):1;
    car.speed*=along;car.lateral*=along;car.wheelSpeed*=along;
    c.airborne=false;c.z=Math.min(c.z,S.target+.05);
    c.up=clamp(c.vz-climb,-3,LIFT);c.blend=S.blend;c.pitchRate=c.rollRate=0;
    c.slope=NaN;c.rise=climb;c.vz=Math.min(0,c.vz);
    car.accel=0;
    for(let i=0;i<4;i++)car.ride.lift[i]=car.flight.lift[i];
    return;
  }
  const f=world.frame(car.s),out=Math.abs(car.offset)-f.w;
  if(out<.5&&!car.coast)return;
  stand(car,world);
  // Start from the road pose and hand back to it, so neither end shows a step.
  const tilt=S.tilt;
  const placed=!car.coast&&out>1; // a car set down out here never drove over the verge
  const c=car.coast??={z:S.road,vz:0,up:0,pitch:tilt,roll:0,wet:0,blend:0,airborne:false,high:0,
    // For a take-off: the turning the car has, how fast it rises and the slope it runs up (both eased), and how far and how fast a
    // free body that left with that slope would by now be above the ground.
    pitchRate:0,rollRate:0,rise:0,slope:NaN,gap:0,gapV:0};
  if(out<.5&&Math.abs(c.z-S.road)<.01&&Math.abs(c.pitch-tilt)<.004&&Math.abs(c.roll)<.004){car.coast=null;return;}
  if(S.gone){
    world.recover(car);
    return;
  }
  const {water,h,mean,blend,ahead,across,grade,target,pitch,roll}=S;
  if(placed){c.z=target;c.pitch=pitch;c.roll=roll;c.blend=blend;}
  // How fast the ground under the wheels rises. The car moves over the map, so this is the slope itself,
  // however steep: from the clamped lean, a fast car sank into a steep cut.
  const ramp=climbing(car),climb=ramp+(h===-1?0:(blend-c.blend)/dt*(mean-S.road));
  c.blend=blend;
  c.vz-=9.81*dt;
  // Thrown up by a crest: the ground bends away under it faster than it falls.
  const run=Math.hypot(car.speed,car.lateral);
  const steep=run<2?NaN:clamp(ramp/run,-1.5,1.5);
  if(run<2||c.slope!==c.slope){c.slope=steep;c.gap=c.gapV=0;}
  else{
    const bend=(steep-c.slope)*(1-Math.exp(-dt/.06));
    c.slope+=bend;c.gapV-=run*bend+9.81*dt;c.gap+=c.gapV*dt;
    if(c.gap<=0){c.gap=0;c.gapV=Math.max(0,c.gapV);}
  }
  // Off an edge the ground is gone at once. A few centimetres too high on ground that rises to meet it is
  // only the springs swinging past: it falls back on them.
  const over=c.z+c.vz*dt-target;
  if(water||c.gap>HOP||over>(climb<c.vz?.06:HOP)){
    // On the wheels the speed is the one along the slope (what it climbs is paid out of it). In the air
    // it is split into its two parts, so a ramp gives no energy; fly() hands it back the same way.
    // Never faster up than the car was really rising.
    takeOff(car,world,Math.max(c.vz,run<2?-Infinity:Math.min(run*c.slope+c.gapV,c.rise+.5)),c.pitchRate,c.rollRate,dt);
    return;
  }
  if(over>.06){c.z+=c.vz*dt;c.up=Math.max(-3,c.vz-climb);}else{
  // Ride up and down on the springs: along the slope, plus a critically
  // damped pull to the ground, never faster than LIFT up a wall.
  c.up=Math.min(LIFT,c.up+(RIDE*RIDE*(target-c.z-climb*dt)-2*RIDE*c.up)*dt);
  // Over an edge it drops no faster than it can fall.
  const rise=Math.max(climb+c.up,c.vz);
  c.z+=rise*dt;
  c.vz=Math.min(0,rise);
  c.rise+=(rise-c.rise)*(1-Math.exp(-dt/.05));
  }
  // The drivetrain already carries the road's own grade. Going up, the height gained is paid for in full,
  // however steep; the lean alone stops at 37 degrees.
  const up=(ahead-grade)*blend,dv=-9.81*(up*car.speed>0?up:Math.sin(pitch)-Math.sin(tilt))*dt;
  car.speed+=dv;car.wheelSpeed+=dv;
  // Across the slope it pulls sideways, and the tyres hold what they can.
  const pull=across*blend;
  car.lateral-=9.81*pull*dt;
  // Standing on the brakes holds it only up to the tyres' grip.
  if(Math.abs(pull)>1.1*(car.groundGrip?.[0]??1)&&Math.abs(car.lateral)<.4)car.lateral=-.4*Math.sign(pull);
  const t=1-Math.exp(-8*dt),wasPitch=c.pitch,wasRoll=c.roll;
  c.pitch+=t*(pitch-c.pitch);
  c.roll+=t*(roll-c.roll);
  const k=1-Math.exp(-dt/.05);
  c.pitchRate+=k*((c.pitch-wasPitch)/dt-c.pitchRate);c.rollRate+=k*((c.roll-wasRoll)/dt-c.rollRate);
}
