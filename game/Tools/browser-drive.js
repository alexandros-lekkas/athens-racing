import {coastStep} from './coast.js';
import {rearDrive, steering, resetHandling, edgeContact} from './rear-drive.js';
import {Z4, powertrain, cluster, setMode, modeIndex} from './z4.js';
import {wetStep} from './wet-grip.js';
// Browser port of Source/Vouliagmeni/CoastDrive.h. Route.csv axes, metres and radians.
const frontAxle = Z4.cgFront, rearAxle = Z4.cgFront - Z4.wheelbase;
const step = 1 / 120, wheelbase = Z4.wheelbase, tau = 2 * Math.PI;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const finiteAxis = value => Number.isFinite(value) ? value : 0;
const wrap = x => x - tau * Math.round(x / tau);
const mix = (a, b, t) => a + (b - a) * t;
const median = s => clamp(1 - s / 54, 0, 1);
const hubs = [[wheelbase, -.804], [wheelbase, .804], [0, -.804], [0, .804]];

// Match Spring. Displacement is relative to a moving base, velocity absolute.
function spring(name, rate, omega) {
  return (body, target, delta=0, dt=step, damping=.7) => {
    const decay = damping*omega;
    const frequency = omega*Math.sqrt(1-damping*damping);
    const envelope = Math.exp(-decay*dt);
    const cos = envelope*Math.cos(frequency*dt);
    const sin = envelope*Math.sin(frequency*dt)/frequency;
    const offset = body[name]-target;
    body[name] = target+(cos+decay*sin)*offset+sin*body[rate]-(sin/dt)*delta;
    body[rate] = (cos-decay*sin)*body[rate]-omega*omega*sin*offset+((1-cos+decay*sin)/dt)*delta;
  };
}
const pitch = spring('bodyPitch','pitchRate',12);
const roll = spring('bodyRoll','rollRate',11);
const roadPitch = spring('roadPitch','roadPitchRate',12);
const heave = spring('heave','heaveRate',10);

export class Drive {
  constructor(points) {
    if (points.length < 2) throw Error('Missing route');
    this.knots = [];
    let s = 0;
    for (const [x, y, z] of points) {
      if (![x,y,z].every(Number.isFinite) || Math.abs(x) >= 100000 ||
          Math.abs(y) >= 100000 || Math.abs(z) >= 10000) throw Error('Invalid route coordinates');
      const prev = this.knots.at(-1);
      if (prev) {
        const span = Math.hypot(x-prev.x, y-prev.y);
        if (span < .05 || span > 20 || Math.abs(z-prev.z) > .5*span) throw Error('Invalid route span');
        s += span;
      }
      this.knots.push({x, y, z, s});
    }
    if (s < 10) throw Error('Route too short');
    this.length = s;
    this.knots.forEach((p,i,k) => {
      const a = k[i-1] || p, b = k[i+1] || p;
      if (Math.hypot(b.x-a.x,b.y-a.y) < .05) throw Error('Invalid route tangent');
      p.yaw = Math.atan2(b.y-a.y,b.x-a.x);
      p.grade = (b.z-a.z)/(b.s-a.s);
    });
    this.reset();
  }

  at(s) {
    s = clamp(s,0,this.length);
    const k = this.knots;
    let lo = 0, hi = k.length-1;
    while (hi-lo > 1) {
      const mid = (hi+lo) >> 1;
      if (k[mid].s < s) lo = mid;
      else hi = mid;
    }
    const a = k[lo], b = k[hi], t = (s-a.s)/(b.s-a.s);
    return {x:mix(a.x,b.x,t), y:mix(a.y,b.y,t), z:mix(a.z,b.z,t),
      yaw:a.yaw+wrap(b.yaw-a.yaw)*t, grade:mix(a.grade,b.grade,t)};
  }

  axleChord(s) {
    const height = x => {
      const station = clamp(x,0,this.length), sample = this.at(station);
      return sample.z+(x-station)*sample.grade;
    };
    const front = height(s+frontAxle), rear = height(s+rearAxle);
    return {z:mix(rear,front,-rearAxle/wheelbase),pitch:Math.atan((front-rear)/wheelbase)};
  }

  suspension(end) {
    // A NaN station can never satisfy the knot walk's exit condition.
    if (!Number.isFinite(end) || !Number.isFinite(this.s)) {
      this.heaveRate = this.roadPitchRate = 0;
      return;
    }
    if (this.s===end) {
      heave(this,0);
      roadPitch(this,0);
      return;
    }
    // Integrate successive axle height ramps in travel order.
    const forward=this.s<end;
    const nextKnot = (x,axle) => {
      let lo=0, hi=this.knots.length;
      while (lo<hi) {
        const mid=(lo+hi)>>1;
        const at=this.knots[mid].s-axle;
        if (forward ? x<at : x<=at) hi=mid;
        else lo=mid+1;
      }
      if (!forward) return lo===0 ? end : Math.max(end,this.knots[lo-1].s-axle);
      return lo===this.knots.length ? end : Math.min(end,this.knots[lo].s-axle);
    };
    let x=this.s, a=this.axleChord(x);
    while (x!==end) {
      const y=(forward ? Math.min : Math.max)(nextKnot(x,rearAxle),nextKnot(x,frontAxle));
      const b=this.axleChord(y), dt=step*((y-x)/(end-this.s));
      const shaft=Math.abs((b.z-a.z)/dt-this.heaveRate)
        +.5*wheelbase*Math.abs((b.pitch-a.pitch)/dt-this.roadPitchRate);
      const damping=.7/Math.max(1,shaft/.45);
      heave(this,0,b.z-a.z,dt,damping);
      roadPitch(this,0,b.pitch-a.pitch,dt,damping);
      x=y;
      a=b;
    }
  }

  resetMotion() {
    resetHandling(this);
    this.finishSpeed = 0;
    this.keyTicks = 0;
    this.speed = this.relativeYaw = this.steer = 0;
    this.handbrakeSwitch = false;
    this.bodyPitch = this.bodyRoll = this.heave = this.yawRate = this.slip = 0;
    this.roadPitch = this.roadPitchRate = 0;
    this.pitchRate = this.rollRate = this.heaveRate = 0;
    this.onEdge = this.finished = false;
    this.wheels = hubs.map(() => ({roll:0, steer:0}));
    this.wet = undefined; // weather lane: wet-grip.js sets it again next step
  }

  reset() {
    this.resetMotion();
    // The course supplies its grid slot. The bare 500 m slice keeps its old one.
    this.s = this.startS ?? 8;
    this.offset = this.startOffset ?? 4.875 + median(this.s);
    this.timing = false;
    this.clock = this.contacts = this.timedTows = this.remainder = 0;
    // Contact lane: the solid world (Tools/contact.js), when one is attached.
    if (this.world) { this.world.reset(); this.world.clearCar(this); }
  }

  // Contact lane: attach a ContactWorld (Tools/colliders.js builds the
  // course's). Without one the road edge is the old barrier.
  attachWorld(world) { this.world = world; world.attach(this); this.prior = {x:.5, y:.5, yaw:.5}; this.contactThrottle = .5; }
  // Back on the road at walking pace (Backspace), with a time charge when timed.
  recover() { if (this.world) this.world.recover(this); }
  tow() {
    const target = this.world?.towTarget(this);
    if (!target) return false;
    // resetHandling clears these charges on a fresh grid. A tow must
    // serve even a hit from the last tick, plus the usual recovery fee.
    const {wallPenalty, penaltyDue, wallTime} = this;
    // Retain the selected program and any remaining temporary paddle time.
    // Leave the fresh gearbox in first, with reverse and queued shifts cleared.
    const {selector, manual} = this.pt;
    this.resetMotion();
    this.pt.selector = selector;
    this.pt.manual = manual;
    this.wallTime = wallTime;
    this.wallPenalty = wallPenalty;
    this.penaltyDue = penaltyDue;
    this.world.repair(this);
    this.world.recover(this, target);
    if (this.timing) this.timedTows++;
    this.speed = this.wheelSpeed = 0;
    this.pt.parked = true; // hold on grades until drive-away
    return true;
  }
  // Damage (Settings: 'full', 'cosmetic' or 'off'): Off keeps the collisions
  // with no visible or mechanical damage; Cosmetic shows it only.
  get damageSetting() { return this.damageMode ?? 'full'; }
  set damageSetting(value) { this.damageMode = ['full','cosmetic','off'].includes(value) ? value : 'full'; }

  pose() {
    const {s, speed, contacts, finished, steer} = this;
    const f=this.at(s), chord=this.axleChord(s), pitch=chord.pitch+this.roadPitch;
    return {x:f.x-Math.sin(f.yaw)*this.offset, y:f.y+Math.cos(f.yaw)*this.offset,
      z:(this.coast?.z??chord.z)+this.heave, yaw:f.yaw+this.relativeYaw,
      pitch:this.coast?.pitch??pitch, submerged:this.coast?.wet||0,
      axleForward:-this.heave*Math.sin(pitch), axleUp:-this.heave*Math.cos(pitch),
      axlePitch:-this.roadPitch,
      bodyPitch:this.bodyPitch, bodyRoll:this.bodyRoll, heave:this.heave,
      yawRate:this.yawRate, slip:this.slip, rearSlip:this.rearSlip, lateral:this.lateral,
      frontSlipAngle:this.frontSlipAngle, rearSlipAngle:this.rearSlipAngle,
      lockup:this.lockup, handbrake:this.handbrake, dsc:this.dsc, scrape:this.scrape, ...cluster(this),
      roll:this.wheels[0].roll, steer, s, speed, contacts, finished, ...this.contactPose(),
      // Weather lane: road wetness, standing water under a wheel, grip it took (0 to 1).
      wet:this.weather?.wet||0, puddle:this.wet?.puddle||0, aquaplane:this.wet?.aquaplane||0};
  }

  // Contact lane: the sprung body over the wheels' own ground (kerbs,
  // verges), the last impact for sound and effects, and the camera shake.
  contactPose() {
    const R = this.ride;
    if (!this.world || !R) return {groundRoll:0, groundPitch:0, groundLift:0, wheelLift:null, impact:null, shake:0};
    return {groundRoll:-R.r-(this.coast?.roll||0), groundPitch:R.p, groundLift:R.z, wheelLift:R.lift, impact:this.impact, shake:this.shake,
      surface:R.surf, kerbs:this.kerbs, hits:this.hits, knocked:this.knocked,
      damage:this.damage, rub:this.damage?.rub ?? 0, stuck:this.stuckTime ?? 0, touching:this.inContact, edge:this.onEdge ? this.edgeKind : ''};
  }

  tick(dt, controls = {}) {
    if (!(dt > 0) || !Number.isFinite(dt) || this.finished) return;
    this.remainder += Math.min(.25,dt);
    while (this.remainder + 1e-12 >= step && !this.finished) {
      this.remainder -= step;
      this.fixedStep(typeof controls === "function" ? controls(this.remainder,step) : controls);
    }
  }

  // Stability control: 1 On, 0.5 Sport (the default), 0 Off. `null` restores the default.
  get stability(){return this.stabilityOverride??.5;}
  set stability(value){this.stabilityOverride=value==null||!Number.isFinite(+value)?undefined:clamp(+value,0,1);}
  // Retired settings (round 6): kept so an old Settings row cannot crash.
  // The model reads neither.
  get assist(){return this.assistOverride??(this.pad?.4:1);}
  set assist(value){this.assistOverride=value==null?undefined:clamp(value,0,1);}
  get driftAssist(){return this.driftOverride??.5;}
  set driftAssist(value){this.driftOverride=value==null?undefined:clamp(value,0,1);}
  // Driving Experience Control: 'COMFORT', 'SPORT' (default) or 'SPORT+'
  // (or 0, 1, 2). SPORT+ selects TRACTION if DSC was on.
  get mode(){return Z4.modes[this.pt.mode].name;}
  set mode(value){setMode(this,value==null?1:modeIndex(value));}
  // Selector lever: 'D' (default), 'S' (Sport program) or 'M' (manual).
  get selector(){return this.pt.selector;}
  set selector(value){this.pt.selector=['D','S','M'].includes(value)?value:'D';this.pt.manual=0;}
  // Automatic Hold (default on): stopped on the brakes, the car stays held.
  get autoHold(){return this.autoHoldOverride??true;}
  set autoHold(value){this.autoHoldOverride=value==null?undefined:!!value;}

  fixedStep(controls) {
    let {throttle=0, brake=0, steer=0, handbrake=false, keySteer=0} = controls;
    // Neutralise only the affected axis, before the gearbox, tyres and contact.
    throttle = finiteAxis(+throttle);
    brake = finiteAxis(+brake);
    steer = finiteAxis(+steer);
    keySteer = finiteAxis(+keySteer);
    // Scripted drives can also write directly to the car between steps.
    if (!Number.isFinite(this.offset)) this.offset = 0;
    if (!Number.isFinite(this.yawRate)) this.yawRate = 0;
    if (!Number.isFinite(this.speed)) this.speed = 0;
    const origin = this.at(this.s);
    if(this.coast?.wet||this.coast?.airborne){
      // Momentum dies out in the water. Keep the race clock running.
      const drag=this.coast.wet?Math.exp(-2.6*step):1;
      const scale=Math.max(.5,1-wrap(this.at(this.s+.5).yaw-this.at(this.s-.5).yaw)*this.offset);
      this.speed*=drag;this.lateral*=drag;this.wheelSpeed*=drag;this.yawRate*=drag;
      this.s=clamp(this.s+(Math.cos(this.relativeYaw)*this.speed-Math.sin(this.relativeYaw)*this.lateral)*step/scale,0,this.length);
      this.offset+=(Math.sin(this.relativeYaw)*this.speed+Math.cos(this.relativeYaw)*this.lateral)*step;
      this.relativeYaw=wrap(this.relativeYaw+origin.yaw-this.at(this.s).yaw);
      this.clock+=step;
      this.impact.age+=step;
      this.shake*=Math.exp(-step/.35);
      coastStep(this,this.world,step);
      return;
    }
    // Switches (paddles, lever, modes, DSC, the parking brake switch) and the
    // gearbox; the switch held while moving is an emergency stop, and the
    // brakes override the accelerator.
    this.handbrakeSwitch = !!handbrake;
    this.grade = origin.grade;
    // Weather lane: wet road and puddles under the tyres (`this.weather`,
    // wet-grip.js), before the gearbox, steering and DSC read them.
    wetStep(this);
    const emergency = powertrain(this,step,controls,clamp(throttle,0,1),clamp(brake,0,1));
    if (emergency) throttle = 0;
    if (this.world) this.world.pose(this, this.prior);
    throttle=steering(this,step,steer,keySteer,throttle,emergency);
    // Contact lane: a hard hit can leave the steering pulling for a while.
    if (this.pull) this.steer += this.pull;
    const turn = Math.tan(this.steer)/wheelbase;
    // Crests unload the tyres and dips load them: vertical curvature × v².
    const bend = (this.at(this.s+4).grade-this.at(this.s-4).grade)/8;
    const {force,lateral:lateralForce} = rearDrive(this,step,clamp(throttle,0,1),
      clamp(brake,0,1),emergency,origin.grade,1+this.speed*this.speed*bend/9.81);
    const rate=this.yawRate;
    pitch(this,force*.0027);
    roll(this,-lateralForce*.0042);
    for (let i = 0; i < hubs.length; i++) {
      const [arm,right] = hubs[i], w = this.wheels[i];
      w.steer = Math.atan2(turn*arm,1-turn*right);
      const lateral = this.lateral+rate*(arm+rearAxle);
      const surface = (this.speed-rate*right)*Math.cos(w.steer)+lateral*Math.sin(w.steer)
        +(arm===0?this.wheelSpeed-this.speed:0);
      if (!(this.s <= 0 && this.speed < 0))
        w.roll = wrap(w.roll+surface*step/.335);
    }
    const heading = this.relativeYaw+rate*step*.5;
    const curvature = wrap(this.at(this.s+.5).yaw-this.at(this.s-.5).yaw);
    const scale = Math.max(.5,1-curvature*this.offset);
    const end = clamp(this.s+(Math.cos(heading)*this.speed-Math.sin(heading)*this.lateral)*step/scale,0,this.length);
    this.suspension(end);
    this.s = end;
    this.offset += (Math.sin(heading)*this.speed+Math.cos(heading)*this.lateral)*step;
    this.relativeYaw = wrap(origin.yaw+this.relativeYaw+rate*step-this.at(this.s).yaw);

    // The road's turn over the next two seconds, for the barrier (edgeContact).
    this.bendAhead = wrap(this.at(this.s+Math.max(20,2*Math.abs(this.speed))).yaw-this.at(this.s).yaw);
    if (this.world) {
      // Kerbs, rails, banks, walls and everything standing: Tools/contact.js.
      this.contactThrottle = throttle;
      // What the driver is doing (a car left to itself is put back; one being driven never is).
      this.contactSteer = Math.abs(steer)+Math.abs(keySteer); this.contactBrake = brake;
      this.world.step(this, step, this.prior);
      if(this.world.terrain)coastStep(this,this.world,step);
    } else {
      const clearance = this.courseWidth ? this.courseWidth(this.s)-.94 : 6.74 + median(this.s) - .94;
      const contact = Math.abs(this.offset) >= clearance;
      if (contact) {
        // rivals lane: a shove from another car into the barrier (race.js carShoveFresh) is not a wall hit.
        const waived = this.carShoveFresh ? [this.contacts, this.penaltyDue, this.wallPenalty, this.wallTime] : null;
        if (!this.onEdge) this.contacts++;
        this.offset = Math.sign(this.offset)*clearance;
        this.relativeYaw = edgeContact(this,Math.sign(this.offset),this.relativeYaw,step);
        if (waived) [this.contacts, this.penaltyDue, this.wallPenalty, this.wallTime] = waived;
      }
      this.onEdge = contact;
    }
    if (this.timing || this.speed > 0 || this.clock > 0) {
      // Barrier time charges (edgeContact) are served into the clock at up to
      // three extra seconds per second, so the timer never jumps.
      const charge = Math.min(this.penaltyDue || 0, 3*step);
      this.penaltyDue -= charge;
      this.clock += step + charge;
    }
    if (this.s <= 0 && this.speed < 0) this.speed = this.yawRate = 0;
    if (this.s >= this.length) { this.clock += this.penaltyDue || 0; this.penaltyDue = 0; this.finishSpeed=this.speed; this.lateral=this.rearSlip=0; this.speed = this.yawRate = this.slip = 0; this.finished = true; }
  }
}
