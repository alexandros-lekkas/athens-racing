import {MathUtils, Vector3} from 'three';
import {VEHICLE_SIZES} from './props.js';

// Sprung chase camera (mode 0) and a small head motion for the cockpit view.
//
//   const follow=chaseCamera(camera);                    {shake:false} for tests
//   follow.update(pose,carObject3D,dt,{mode,aspect});   every frame, dt 0 while paused
//   follow.clearParked(carObject3D,dt,obstacles);       after look.chase, in chase view only
//   follow.upright(p,carObject3D,dt);                    cockpit, before lookAt: leans camera.up with a tumbling car
//   follow.outside(p,carObject3D,dt);                    a calm view from beside the car: in the water, and for a
//                                                        tumble from the seat when the shake is turned down
//   follow.reset();                                      snaps on the next update
//   follow.cockpitOffset(pose,dt) -> Vector3 (reused)    car-local metres: x forward, y up, z right
//   follow.shake=level;                                  Settings "Camera shake": 1 full, 0.5 low, 0 off
//
// Pose fields read (missing counts as 0): yaw pitch speed lateral yawRate heave
// groundLift scrape contacts, and if supplied: lift (drive.lift, 1 on the flat), offset
// (drive.offset, for the side of a barrier hit), impact {id kind strength x y
// age} (Tools/contact.js), ahead (seconds the car is drawn past this pose), surface (per wheel, Tools/contact.js SURFACES),
// shifting shiftFrom shiftTo pedal launch (Tools/z4.js cluster).
//
// The shake level scales everything that moves the view for feel rather than
// framing: road shake, kerb and verge rumble, the impact kick, the shift nudge
// and the field-of-view push with speed. Framing (distance, height, following
// the slide) is not scaled.

// Exact critically damped response to a target moving linearly between samples.
// Integrating against only the last sample adds half a frame of rate-dependent lead.
function spring(w) {
  let x, v, previous;
  return (target, dt, snap) => {
    if (snap) {
      previous=x=target;
      v=0;
    } else if (dt>0) {
      const rate=(target-previous)/dt, decay=Math.exp(-w*dt);
      const error=x-previous+2*rate/w, slope=v-rate+w*error;
      x=target-2*rate/w+(error+slope*dt)*decay;
      v=rate+(v-rate-w*slope*dt)*decay;
      previous=target;
    }
    return x;
  };
}

// An underdamped spring for brief wobbles (a barrier jolt, the driver's head),
// stepped at a fixed 480 Hz with the input interpolated across the frame, so
// it follows the same path at any frame rate.
function wobble(w, zeta) {
  let x=0, v=0, previous=0;
  const h=1/480;
  // kick: a velocity added `ago` seconds before the end of this frame (an
  // impact the physics recorded mid-frame), so a kick lands at the same
  // moment whatever the frame rate.
  const fn=(target, dt, kick=0, ago=0) => {
    if (!(dt>0)) return x;
    const n=Math.max(1,Math.ceil(dt/h-1e-9)), step=dt/n;
    const at=kick ? Math.min(n,Math.max(1,Math.round((dt-Math.min(Math.max(ago,0),dt))/step)+1)) : -1;
    for (let i=1;i<=n;i++) {
      if (i===at) v+=kick;
      const goal=previous+(target-previous)*i/n;
      v+=(w*w*(goal-x)-2*zeta*w*v)*step;
      x+=v*step;
    }
    previous=target;
    return x;
  };
  fn.reset=()=>{x=v=previous=0;};
  return fn;
}

const kmh=v=>v*3.6;
// Field of view, distance and height against speed: 56° at rest to 64° at
// 180 km/h, closer and lower as speed rises, then a little more of both
// distance and field above 180 km/h (67° at 250).
const shape={fov:56, distance:6.55, height:1.82};
// Fastest the boom swings round the car, rad/s: under half a metre of eye travel a frame at 60 Hz.
const SWING=3.6;
export function framing(speed, out=shape) {
  const k=kmh(Math.abs(speed)), fast=Math.min(1,k/180), top=MathUtils.smoothstep(k,180,250);
  out.fov=56+8*fast+3*top;
  out.distance=6.55-.62*fast+.42*top;
  out.height=1.82-.26*fast+.06*top;
  return out;
}

// How much each ground rumbles under a wheel (Tools/contact.js SURFACES:
// asphalt, kerb, paving, gravel, sand, grass).
const ROUGH=[0,1,.35,.75,.45,.55];
// Impact kinds (Tools/contact.js KINDS[].sound) that are felt as a kick, and
// how hard relative to their strength. Kerbs are mostly rumble.
const KICK={kerb:.45,wall:1,post:.8,bollard:.6,tree:.9,glass:.8,car:1};

export function chaseCamera(camera, {shake=true,world}={}) {
  // Batched vehicles aren't in the static triangle index. Cache dimensions
  // once, but read the live box: a hit can slide and rotate a parked car.
  const fleet=[];
  if(world)for(const b of world.bodies){
    if(b.kind!=='car')continue;
    const item=b.src?.lod?.items[b.src.id],size=VEHICLE_SIZES[item?.model];
    if(!size)continue;
    // Props sit on a ground normal. Bound the rise of the uphill corner.
    const n=item.normal,tilt=n?b.reach*Math.hypot(n[0],n[2]):0;
    fleet.push({b,roof:item.y+size.height+tilt});
  }
  let clearance=0;
  const pivot=new Vector3(),raised=new Vector3();
  // Run after orbit, zoom and static clipping. A bay can be shorter than
  // the boom, with no room to put the eye between the two bumpers. Rise
  // over the roof, keeping the Z4 at the same angle in the frame.
  function clearParked(car,dt,obstacles){
    const eye=camera.position;
    pivot.copy(car.position);pivot.y+=.72;
    const dx=pivot.x-eye.x,dz=pivot.z-eye.z,run=Math.hypot(dx,dz);
    // 35 cm protects the near plane, roof trim and rocking after a hit.
    // Aim higher than that at rest to see the tail over the foreground.
    const margin=.35,headroom=1.15;
    let target=0,floor=0;
    for(const {b,roof} of fleet){
      if(b.down||eye.y>=roof+headroom)continue;
      const x=eye.x-b.x,z=eye.z-b.y,r=b.reach+4;
      if(x*x+z*z>r*r)continue;
      // Include the foreground just ahead of the eye so the roof doesn't
      // fill the lower screen as we cross the end of a parked vehicle.
      for(let i=0;i<3;i++){
        const t=i/Math.max(4,run),u=x+t*dx,v=z+t*dz;
        const gap=Math.max(Math.abs(u*b.c+v*b.sn)-b.hl,Math.abs(v*b.c-u*b.sn)-b.hw);
        const weight=1-MathUtils.smoothstep(gap,0,1.8);
        target=Math.max(target,(roof+headroom-eye.y)*weight);
        if(!i)floor=Math.max(floor,(roof+margin-eye.y)*(1-MathUtils.smoothstep(gap,margin,1.8)));
      }
    }
    const rate=target>clearance?12:5;
    clearance=Math.max(floor,clearance+(target-clearance)*(1-Math.exp(-rate*dt)));
    if(clearance<.001){clearance=0;return;}
    raised.copy(eye);raised.y+=clearance;
    // Keep the static ray clear too, e.g. under an awning.
    if(obstacles&&obstacles.segment(pivot,raised)<1){
      raised.y=eye.y+floor;
      if(!floor||obstacles.segment(pivot,raised)<1)return;
    }
    const angle=Math.atan2(eye.y-pivot.y,run)-Math.atan2(raised.y-pivot.y,run);
    eye.copy(raised);
    camera.rotateX(angle);
  }
  const heading=spring(14), grade=spring(17), pace=spring(9), crest=spring(3.2), lean=spring(5), shift=spring(4.5);
  const stretch=spring(16), ride=spring(8), squat=spring(5), rough=spring(14), recovery=spring(6), reverse=spring(6);
  let recovering=false;
  const jolt=wobble(30,.38), joltSide=wobble(26,.42);
  // The impact kick: up, sideways, along the boom and a touch of roll.
  const kickUp=wobble(24,.32), kickSide=wobble(22,.36), kickBack=wobble(20,.4), kickRoll=wobble(26,.35);
  const nudge=wobble(16,.45);
  const aim=new Vector3(), head=new Vector3();
  // What each feel term added this frame, in metres (read by the tests).
  const terms={squat:0,kick:0,nudge:0,rumble:0,shake:0};
  const headX=wobble(10,.55), headY=wobble(12,.5), headZ=wobble(10,.55);
  let snap=true, bearing=0, phase=0, reverseSide=1, scrapeSlow=0, wallSide=1, level=1;
  let impactSeen=-1, headImpact=-1, lastSpeed=0, accel=0;
  // Off its wheels (Tools/flight.js): how much the view follows the flight and not the car, the driver's lean, the calm eye.
  let aloft=0,leaning=0,calm=false,called=false,away=0;
  const middle=new Vector3(),top=new Vector3(),eye=new Vector3(),eyeV=new Vector3(),gaze=new Vector3(),gazeV=new Vector3(),goal=new Vector3();
  const cockpit={speed:0, z:0, ax:0, primed:false, phase:0, wide:0};
  // The chase rig only: the cockpit's head keeps its filters across view changes.
  function resetChase() {
    snap=true;clearance=0;recovering=false;aloft=0;
    phase=bearing=scrapeSlow=accel=0;
    reverseSide=wallSide=1;
    impactSeen=-1;
    jolt.reset();joltSide.reset();kickUp.reset();kickSide.reset();kickBack.reset();kickRoll.reset();nudge.reset();
  }
  function reset() {
    resetChase();leaning=away=0;calm=called=false;
    headX.reset();headY.reset();headZ.reset();
    cockpit.primed=false;cockpit.phase=0;headImpact=-1;
  }
  // The middle of the car, wherever it is turned to, and how far it is tipped (rad).
  const MIDDLE=.47;
  function tipped(car){
    top.set(0,1,0).applyQuaternion(car.quaternion);
    middle.copy(car.position).addScaledVector(top,MIDDLE);
    return Math.acos(MathUtils.clamp(top.y,-1,1));
  }
  // The driver's view. The horizon stays level up to about 30 degrees, as on the road. Past that the head goes
  // with the car, so the cabin never turns round a still picture.
  function upright(p,car,dt){
    const tilt=tipped(car),want=p.air||tilt>1?MathUtils.smoothstep(tilt,.5,1.1):0;
    leaning+=(want-leaning)*(1-Math.exp(-8*dt));
    if(leaning<.001){leaning=0;camera.up.set(0,1,0);return;}
    camera.up.set(0,1-leaning,0).addScaledVector(top,leaning);
    if(camera.up.lengthSq()<.01)camera.up.copy(top);
    camera.up.normalize();
  }
  // From the seat with the shake turned down, a tumble is watched from outside until the car is down.
  function tumbling(p,car,dt){
    const tilt=tipped(car);
    if(level<1&&p.air&&!p.submerged&&tilt>.8)away=.8;
    else away=Math.max(0,away-dt);
    return away>0;
  }
  // Where the eye is now or, coming from the seat, behind the way the car goes. It drifts after the car, over the
  // water, and turns to it slowly: nothing of the car's rocking reaches it.
  function outside(p,car,dt,cut=false){
    tipped(car);
    const wet=!!p.submerged,floor=wet?2.3:-Infinity;
    if(!calm){
      calm=true;
      if(cut){
        const speed=p.speed||0,lateral=p.lateral||0,way=Math.hypot(speed,lateral)>1?(p.yaw||0)+Math.atan2(lateral,speed):p.yaw||0;
        eye.set(middle.x-7*Math.cos(way),middle.y+2,middle.z-7*Math.sin(way));
      }else eye.copy(camera.position);
      eye.y=Math.max(eye.y,floor);
      eyeV.set(0,0,0);gazeV.set(0,0,0);
      gaze.copy(middle);if(wet)gaze.y=Math.max(gaze.y,-.2);
    }
    called=true;
    const dx=eye.x-middle.x,dz=eye.z-middle.z,far=Math.hypot(dx,dz)||1,want=MathUtils.clamp(far,6.2,8.5);
    goal.set(middle.x+dx/far*want,wet?floor+.5:middle.y+2,middle.z+dz/far*want);
    settle(eye,eyeV,goal,2.6,dt);eye.y=Math.max(eye.y,floor);
    goal.copy(middle);if(wet)goal.y=Math.max(goal.y,-.2);
    settle(gaze,gazeV,goal,7,dt);
    camera.position.copy(eye);camera.lookAt(gaze);
  }
  // Exact critically damped step: the same path at any frame rate.
  function settle(x,v,to,w,dt){
    if(!(dt>0))return;
    const e=Math.exp(-w*dt);
    for(let i=0;i<3;i++){
      const a=x.getComponent(i)-to.getComponent(i),b=v.getComponent(i)+w*a;
      x.setComponent(i,to.getComponent(i)+(a+b*dt)*e);v.setComponent(i,(v.getComponent(i)-w*b*dt)*e);
    }
  }
  // A fresh impact since the last call: its kick strength 0..1 (0 if none).
  // Full at about 30 km/h taken; past that it still grows, so a crash is more than a knock.
  const kickOf=I=>I&&I.strength>.06&&KICK[I.kind]!=null ? Math.min(1,I.strength*1.4)*KICK[I.kind]*(I.dv>9?1.7-.7*Math.exp((9-I.dv)/14):1) : 0;
  // Rumble from the ground under the wheels, 0..1.
  function roughness(p) {
    const S=p.surface;
    if(!S||!(S.length>=4))return 0;
    let r=0;
    for(let i=0;i<4;i++)r+=ROUGH[S[i]]||0;
    return r/4;
  }
  function update(p, car, dt, {mode,aspect,touch=false}) {
    if(!called)calm=false;
    called=false;
    if (mode!==0) { resetChase(); return; }
    const forward=p.speed||0, lateral=p.lateral||0, speed=Math.hypot(forward,lateral);
    // Keep the same shoulder when reversing near the atan2 branch cut.
    let slip=Math.atan2(lateral,forward);
    if(forward>=0 || snap)reverseSide=slip<0?-1:1;
    else if(slip*reverseSide<0)slip+=reverseSide*2*Math.PI;
    // Follow the direction of travel, blended from the nose at a crawl.
    const travel=MathUtils.smoothstep(speed,2,12);
    // In the air, on its side or on its roof: along the flight path, whichever way the car is turned. Tapes know
    // only how the car lay, so there a car tipped far over counts.
    const tilt=tipped(car),flying=p.air?1:MathUtils.smoothstep(tilt,1,1.25);
    aloft=snap?flying:aloft+(flying-aloft)*(1-Math.exp(-(flying>aloft?10:4)*dt));
    if(aloft<.001)aloft=0;
    // Reverse drive tops out near 10 m/s. Keep the boom behind the car
    // while backing, without losing the travel heading in a fast spin.
    const backing=MathUtils.smoothstep(-forward,.2,2)*(1-MathUtils.smoothstep(speed,10,15));
    const direction=(p.yaw||0)+(p.ahead||0)*(p.yawRate||0)+slip*travel*(1-backing);
    const path=flying>.5?(speed>2?(p.yaw||0)+Math.atan2(lateral,forward):bearing):direction;
    const delta=path-bearing;
    // After a spin the travel direction can flip end for end in a few frames.
    // Swing round the car at a followable pace instead of whipping past it.
    const turnBy=Math.atan2(Math.sin(delta),Math.cos(delta)),most=SWING*dt;
    bearing+=snap?turnBy:MathUtils.clamp(turnBy,-most,most);
    const yaw=heading(bearing,dt,snap), pitch=grade(flying>.5?.45*Math.atan2(p.air?.climb||0,Math.max(6,speed)):p.pitch||0,dt,snap);
    const filtered=pace(speed,dt,snap), frame=framing(filtered);
    // The speed spring trails by 2/w seconds under steady acceleration and braking.
    // Eased, or a kerb or a wall taking speed in one step jerks the view.
    const pull=stretch(MathUtils.clamp((speed-filtered)*.085,-.26,.26),dt,snap);
    // In a slide, step out towards the tail so the car's angle reads, and lean
    // gently into the turn. Both are springs, both small.
    const bodySlip=forward>0&&!flying ? MathUtils.clamp(slip,-.7,.7)*travel : 0;
    const side=shift(1.4*Math.sin(bodySlip),dt,snap);
    const turn=flying?0:MathUtils.clamp(forward*(p.yawRate||0)/9.81,-1.3,1.3)*MathUtils.smoothstep(speed,3,15);
    const roll=lean(-.02*turn+.03*Math.sin(bodySlip),dt,snap);
    // Over a crest the car goes light: lift the camera a little, lower it in a dip.
    const lift=Number.isFinite(p.lift)?p.lift:1;
    const rise=crest(flying?0:MathUtils.clamp((1-lift)*.55,-.07,.22),dt,snap);
    // A launch: the tail squats, so the camera sits a few centimetres lower
    // while the car pulls hard from low speed.
    if(snap)accel=0,lastSpeed=forward;
    else if(dt>0){accel+=((forward-lastSpeed)/dt-accel)*(1-Math.exp(-dt/.12));lastSpeed=forward;}
    const low=squat(MathUtils.clamp(accel/6,0,1)*(1-MathUtils.smoothstep(kmh(forward),25,110))*.045,dt,snap);
    // A barrier hit: a brief jolt from the change in scrape, not the steady rub.
    const scrape=MathUtils.clamp(p.scrape||0,0,1);
    if(dt>0)scrapeSlow+=(scrape-scrapeSlow)*(1-Math.exp(-dt/.25));
    if(Number.isFinite(p.offset)&&p.offset)wallSide=Math.sign(p.offset);
    else if(Math.abs(lateral)>.3)wallSide=Math.sign(lateral);
    const knock=snap?0:Math.max(0,scrape-scrapeSlow)*Math.min(1,speed/12);
    const bump=jolt(.07*knock*level,dt), sideways=joltSide(.05*knock*wallSide*level,dt);
    // An impact (Tools/contact.js): a sharp kick scaled by its strength, from
    // the side it came from, landing when the physics recorded it.
    const I=p.impact;
    let kUp=0,kSide=0,kBack=0,kRoll=0,ago=0;
    if(I&&I.id!==impactSeen){
      const k=impactSeen<0||snap?0:kickOf(I)*level;
      impactSeen=I.id;
      if(k>0){
        const c=Math.cos(p.yaw||0),s=Math.sin(p.yaw||0);
        ago=Math.min(dt,Math.max(0,I.age||0));
        // From where the car was when it struck, not where it is now.
        const back=Math.max(0,I.age||0),vx=c*forward-s*lateral,vy=s*forward+c*lateral;
        let dx=(I.x||0)-(p.x||0)+vx*back,dy=(I.y||0)-(p.y||0)+vy*back;
        // An impact without a point (a boundary's end) is on the wall's side.
        if(!I.x&&!I.y){dx=c*1.5-s*wallSide*.9;dy=s*1.5+c*wallSide*.9;}
        const d=Math.hypot(dx,dy)||1, ahead=(dx*c+dy*s)/d, right=(-dx*s+dy*c)/d;
        kUp=2.1*k;kSide=1.7*k*right;kBack=1.5*k*Math.max(0,ahead);kRoll=.25*k*right;
      }
    }
    const kick=kickUp(0,dt,kUp,ago), kickX=kickSide(0,dt,kSide,ago), kickZ=kickBack(0,dt,kBack,ago), kickR=kickRoll(0,dt,kRoll,ago);
    // An upshift under power: the torque cut lets the car surge as the drive
    // comes back. A small nudge towards the car and down.
    const cut=(p.shifting||0)>0&&(p.shiftTo||0)>(p.shiftFrom||0)&&(p.pedal??1)>.3 ? Math.min(1,speed/8) : 0;
    const surge=nudge(.04*cut*level,dt);
    // Pull back and aim nearer the tail together so the ground behind
    // the bumper stays in frame as the eye rises.
    const back=reverse(backing,dt,snap);
    const distance=frame.distance+pull-kickZ-surge+1.6*back;
    // Look down past the boot to the kerb during a slow recovery. Hold
    // the higher view at rest, then blend out as the car pulls away.
    // Backing up also needs the foreground, even without a prior hit.
    if(speed>=10)recovering=false;
    else if(I&&I.age<.25&&I.kind!=='kerb'&&I.dv>2)recovering=true;
    const high=recovering?1-MathUtils.smoothstep(speed,3,10):0;
    const view=recovery(Math.max(high,backing),dt,snap);
    const height=frame.height+.22*pull+rise-low-.3*surge+1.8*view+.8*back;
    // Kerbs, gravel and sand: a coarser rumble that starts at walking pace.
    const ground=rough(roughness(p),dt,snap);
    if (!snap && dt>0) phase+=dt;
    const still=snap;snap=false;
    // High-frequency shake from speed and road roughness; none at rest or when paused.
    const fast=Math.min(1,kmh(filtered)/250), top=MathUtils.smoothstep(kmh(filtered),180,250);
    const live=dt>0&&shake;
    const amplitude=live ? level*fast*Math.min(1,speed/10)*(.007+.003*top+Math.min(.008,Math.abs(p.heave||0)*.3)) : 0;
    const rumble=live ? level*Math.max(0,ground)*Math.min(1,speed/12)*.008 : 0;
    // Launch control armed: the engine held at its launch revs.
    const idle=live&&p.launch==='armed' ? level*.0012 : 0;
    terms.squat=low;terms.kick=Math.hypot(kick,kickX,kickZ);terms.nudge=surge;terms.rumble=rumble;terms.shake=amplitude;
    const bob=amplitude*(.65*Math.sin(phase*73)+.35*Math.sin(phase*103))
      +rumble*(.6*Math.sin(phase*171)+.4*Math.sin(phase*239))+idle*Math.sin(phase*251)+bump+kick;
    const sway=amplitude*.55*Math.sin(phase*57)+rumble*.4*Math.sin(phase*197)+side+sideways+kickX;
    const c=Math.cos(yaw), s=Math.sin(yaw);
    // The car turns about its middle: hold that, not the point between its wheels.
    let a=car.position;
    if(aloft){middle.y-=MIDDLE;a=middle.lerp(car.position,1-aloft);}
    // The body rising over a kerb or on its springs is seen against a steady
    // view: bolted to it, the whole picture jumped and the car sat still.
    const bounce=(p.groundLift||0)+(p.heave||0), y=a.y-bounce+ride(bounce,dt,still);
    // Keep the boom above the local road plane, even when spinning across a grade.
    const slope=Math.tan(MathUtils.clamp(pitch,-.35,.35))*(flying>.5?1:Math.cos(yaw-(p.yaw||0)));
    camera.position.set(a.x-distance*c-sway*s,y+Math.max(.85,height-distance*slope+bob),a.z-distance*s+sway*c);
    const lead=3.5*(1-view)-1.2*back;
    aim.set(a.x+lead*c,y+.72+lead*slope+.45*rise-.5*low,a.z+lead*s);
    camera.lookAt(aim);
    const twist=roll+kickR*.1;
    if(twist)camera.rotateZ(twist);
    // The widening with speed is part of the shake setting.
    // Leave sightlines beside the car on a tall phone.
    const portrait=touch?1-MathUtils.smoothstep(aspect,.45,1):0;
    const fov=56+22*portrait+(frame.fov-56)*level;
    if (camera.fov!==fov || camera.aspect!==aspect) {
      camera.fov=fov;
      camera.aspect=aspect;
      camera.updateProjectionMatrix();
    }
  }
  // The driver's head on its neck: a centimetre or two back under acceleration,
  // forward under braking and at a gearshift torque cut, outwards in a
  // bend, down over a bump, a short shake on kerbs and gravel and a kick on
  // an impact. Car-local metres, x forward, y up, z right. Add it to the
  // cockpit eye before shell.localToWorld.
  function cockpitOffset(p, dt) {
    // The body's own bounce over bumps and kerbs, and the load of a dip or a crest (1 on the flat).
    // Taking the acceleration from the drawn height changed with the frame rate.
    const speed=p.speed||0, z=(p.groundLift||0)+(p.heave||0), load=Number.isFinite(p.lift)?p.lift:1;
    const I=p.impact;
    if(!(dt>0))return head;
    if(!cockpit.primed){
      cockpit.speed=speed;cockpit.z=z;cockpit.ax=0;cockpit.primed=true;
      headImpact=I?I.id:-1;
    }
    // Physics runs at 120 Hz, so smooth the finite differences over ~40 ms.
    const k=1-Math.exp(-dt/.04);
    cockpit.ax+=((speed-cockpit.speed)/dt-cockpit.ax)*k;
    cockpit.z+=(z-cockpit.z)*(1-Math.exp(-dt/.25));
    cockpit.speed=speed;cockpit.phase+=dt;
    const ay=speed*(p.yawRate||0);
    const g=9.81, mm=.001;
    const ax=MathUtils.clamp(cockpit.ax,-15,15), bob=MathUtils.clamp(-.012*(load-1)-.2*(z-cockpit.z),-.015,.015);
    // The torque cut of an upshift under power nods the head forward.
    const cut=(p.shifting||0)>0&&(p.shiftTo||0)>(p.shiftFrom||0)&&(p.pedal??1)>.3 ? Math.min(1,Math.abs(speed)/8) : 0;
    let kx=0,ky=0,kz=0,ago=0;
    if(I&&I.id!==headImpact){
      const strength=kickOf(I)*level;
      headImpact=I.id;
      if(strength>0){
        const c=Math.cos(p.yaw||0),s=Math.sin(p.yaw||0),lateral=p.lateral||0;
        const back=Math.max(0,I.age||0),vx=c*speed-s*lateral,vy=s*speed+c*lateral;
        const dx=(I.x||0)-(p.x||0)+vx*back,dy=(I.y||0)-(p.y||0)+vy*back,d=Math.hypot(dx,dy);
        const ahead=d>.1?(dx*c+dy*s)/d:0, right=d>.1?(-dx*s+dy*c)/d:0;
        // Thrown towards what was hit (the body stops, the head carries on).
        kx=.18*strength*ahead;kz=.15*strength*right;ky=.12*strength;
        ago=Math.min(dt,back);
      }
    }
    const quick=Math.min(1.25,Math.abs(speed)/55.6), tremor=level*.8*mm*quick**1.5;
    // Up to 3 degrees wider at 200 km/h, from the head's own eased speed.
    cockpit.wide+=(3*level*Math.min(1,quick)**1.3-cockpit.wide)*(1-Math.exp(-dt/.35));
    const t=cockpit.phase, buzz=level*Math.min(1,Math.abs(speed)/12)*roughness(p)*1.2*mm;
    head.set(
      headX((-14*ax/g+5*cut)*mm*level,dt,kx,ago),
      headY(level*bob,dt,ky,ago)+buzz*Math.sin(t*181)+tremor*(.6*Math.sin(t*79)+.4*Math.sin(t*58)),
      headZ(-11*mm*level*MathUtils.clamp(ay,-15,15)/g,dt,kz,ago)+.5*buzz*Math.sin(t*223));
    return head;
  }
  return {update,reset,cockpitOffset,upright,tumbling,outside,terms,clearParked,
    get cockpitWide(){return cockpit.wide;},
    get shake(){return level;},
    set shake(v){level=Number.isFinite(+v)?MathUtils.clamp(+v,0,1):1;}};
}
