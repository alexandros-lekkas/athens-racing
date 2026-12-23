// Rear-drive single-track model for the Z4 M40i. Forces are divided by vehicle
// mass (m/s²). Body frame: `speed` forward, `lateral` towards positive offset at the centre
// of mass, `yawRate` towards positive offset. See handling.md for the measured figures.
//
// There is no drift mode. The tail steps out when the tyres say so (power,
// a lift, trail braking) and comes back when the driver corrects it. The
// only help is what stands in for a steering wheel and hands (speed-
// sensitive lock, ramps, the front wheels castoring when no key is held)
// and DSC at the level `car.stability` sets (1 DSC on, 0.5 TRACTION, 0 DSC
// OFF). The car's figures, engine, ZF gearbox, M Sport differential, brakes
// and switches are in z4.js.
import {Z4,powertrain,driveline,diffMoment,driveShare,brakeDemand,resetPowertrain,modeIndex,reverseEngine} from './z4.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mix=(a,b,t)=>a+(b-a)*t;
const slidePedal=car=>clamp((car.powerTime-.25)/.20,0,1)*clamp((car.pt.foot-.4)/.6,0,1);
const G=9.81, wheelbase=Z4.wheelbase, front=Z4.cgFront, rear=wheelbase-front;

export const tune={
  // Round 7 (the owner: "car is understeering"): round 6's rear had 5%
  // more grip than the front and a curve that reached 95% of its force at
  // 2°, so at the limit the fronts saturated with the rears 6–15% short of
  // theirs. Now the rear is only 3.7% grippier and a little softer; the
  // front still gives up first (mild understeer at the limit, as the
  // reviewers describe) and the skidpad stays at 1.0 g.
  frontGrip:1.08,      // lateral friction coefficient at static load, 255/35 R19 fronts
  rearGrip:1.12,       // 275/35 R19 rears
  brakeGrip:1.17,      // longitudinal over lateral peak on the front axle
  driveGrip:1.22,      // and on the rear axle
  loadSensitivity:.09,  // grip coefficient falls as (load / static load) to this power
  // Peak slip at the low end of the car data's analogues (6–10°), as wide,
  // stiff-sidewalled tyres would be.
  peakSlip:.12,        // front slip (ratio or tan of angle) at peak force: 6.8°
  shape:1.27,          // front: 1 = no fall past the peak, 2 = falls to zero
  rearPeakSlip:.1, rearShape:1.15, // rears: peak at 5.7°, a broader top
  height:Z4.cgHeight,  // centre of mass height, metres
  inertia:Z4.yawInertia, // yaw inertia over mass, m²
  topSpeed:Z4.topSpeed,
  // Fixed brake proportioning: the rear's share of the demand, and the
  // electronic distribution cap as a fraction of what the rear axle can
  // carry beside its cornering force.
  rearShare:.32, rearBrake:1.1,
  // Cornering brake control. It belongs to the ABS, so it works with DSC off
  // too: once the rears slip sideways by `from` rad, fully `over` rad later,
  // the loaded outer front brake takes up to `most` of the front force more
  // than the inner one (at 1 g), which steadies the car. Without it 40 to 60%
  // pedal in a 0.75 g bend spun the car with DSC off and slid it 9 to 11 deg
  // with DSC on. Each is [DSC off, on], TRACTION half way: off, the brakes
  // still rotate the car (up to 9 deg), then it holds. A light trail brake
  // turns the car in the same at every level.
  cornerBrake:{from:[.08,.04],over:[.03,.04],most:[1.2,1]},
  drag:[Z4.rolling[0],Z4.rolling[1],.5*Z4.airDensity*Z4.dragArea/Z4.mass],
  slipFloor:2.5,       // m/s below which slip uses a fixed reference speed
  // Wheelspin a partly-on traction control allows (between DSC OFF and
  // TRACTION): a little in a straight line, and as much again as the tail
  // is sliding. DSC OFF itself allows whatever the engine can do.
  spin:[.8,.07,1.0],
  // Road-wheel radians. Reserve the last 7° of rack for opposite lock.
  maxLock:.55, oppositeLock:.67,
  // Weather lane: braking on a wet road, the load shift is taken against
  // the road's friction to this power (rearDrive): 1 turns the car in on
  // the brakes as in the dry, 0 is the plain physics (less turn-in).
  wetTurnIn:1,
  // Lock past the kinematic angle for 1 g, as front slip. It tapers with
  // speed so a full input asks for about 1.1 times the front peak everywhere.
  peakLock:[.05,1.3,100,.8],
  // Rack response to the input, per second, falling above rackSpeed m/s to
  // no less than rackFloor.
  // At 150 and 200 km/h a held key now reaches 90% of the turn rate in 0.32 s
  // (0.49 and 0.53 with 25.5 and 1.6).
  rack:11, rackSpeed:32, rackPower:3, rackFloor:2.5,
  // A stick, a touch slider, tilt or a wheel is already a hand moving at its
  // own pace: the keys' slowing rack on top of it put 90% of the yaw rate
  // 0.45 s behind the hand at 100 km/h and 1.2 s at 180. Its own rate, per
  // second: [0] at rest, halved at [1] m/s, never under [2]. Now 0.23 and
  // 0.20 s (a car: 0.15-0.35), with 2 to 7% overshoot.
  stickRack:[14,45,4],
  // A released key (or a centred stick) lets the front wheels castor towards
  // the car's direction of travel (its centre of mass): castor[0] of the way
  // on keys, castor[1] on a stick, at `castorRate` per second.
  // They lead by `castorLead` s of slip rate, as hands do: following behind it
  // swung the car back past straight when a key was let go, 41% of the turn
  // rate at 150 km/h and 77% at 200 (now 11 and 33%), and lost a third of the
  // 20 deg slides at 120 km/h with DSC off (now none).
  castor:[.8,.5], castorRate:14, castorLead:.15,
  // Steer (rad) per m/s² of difference in front braking force between the
  // two sides, with the wheel free (round 9: split surfaces; estimate for a
  // small positive scrub radius).
  scrub:.006,
  // Radians of rear travel to begin opening the rack, and road-wheel
  // angle at which the additional reach ends. Beyond it keep raw travel.
  counterStart:.17, counterLimit:.48, deadband:.05,
  // Stability control, by setting: [Sport, On]. Off is nothing at all.
  //  slip: body slip (rad) it allows before acting (Sport, off the
  //  throttle: liftSlip, with liftMoment); lead: seconds of slip
  //  rate it looks ahead; moment: largest yaw moment (m²/s²), one braked
  //  wheel; gain: moment per rad over; cut: largest share of the throttle it
  //  takes, reached `cutSpan` rad over; tc: rear combined slip traction
  //  control allows, times the peak (round 8: TRACTION 2.0, was 2.5; `tcHigh`
  //  from `tcFade[1]` m/s); firm, swing, fight, firmCut, firmHold: when
  //  TRACTION firms up (see stability); yaw: body yaw rate allowed over the
  //  path's, in g over speed, and its gain (On only);
  //  after: seconds after the handbrake is released before it is
  //  fully back.
  // At high pedal demand add headroom in TRACTION. Peak and floor
  // are multiples of peakSlip, slip is radians, swing is in g / speed.
  // Same increment on both limits keeps the drop from the combined
  // peak to the spin floor constant as the driver squeezes the trigger.
  dsc:{powerPeak:.5,powerFloor:.5,powerSlip:.05,powerSwing:.45,
    slip:[.22,.1],liftSlip:.17,liftMoment:4,lead:[.05,.15],moment:[2.5,4.5],gain:[15,14],cut:[.3,1],cutSpan:[.2,.06],
    tc:[2,1],floor:[.8,0],tcHigh:1.6,tcFade:[25,38],firm:[.1,.12],swing:[1.3,.3],fight:[.6,.05,.1,.1,.3],firmCut:.25,firmHold:.5,firmMoment:2.5,
    yaw:[1.12,1.1],yawGain:[0,150],after:.3,split:[.5,.9]},
  // Road edge. An impact rubs off along-road speed: `impact` per m/s into
  // the barrier, plus `hard` per (m/s)² over the `kiss` speed, that term at
  // most `cap` times the speed into it, so the loss grows smoothly with the
  // angle and only a near-square hit stops the car. The loss is applied as a
  // deceleration over `spread` seconds (a scrape along the rail, not a stop
  // in one frame). While pressed: Coulomb friction `mu` on the pressing
  // force up to `most` m/s²; when riding the barrier a further `rub` m/s²
  // scrape, full at a pressing force of `lean` m/s². Restitution `bounce`.
  // The body aligns with the barrier over `align` s, `away` rad off it, never
  // faster than `turn` rad/s.
  wall:{cap:14,owed:.5,impact:.2,hard:2.6,fast:45,knee:.15,kiss:.044,spread:.15,mu:1,most:20,rub:6,lean:2,bounce:.1,align:.15,away:.02,turn:3,episode:1},
  // Engine cut while riding the barrier (pressed for longer than `ride` s,
  // or more than `touches` touches in the last second): `seconds` at
  // `throttle`, and `nudge` s of the full scrape on each new touch. An impact
  // over `from` m/s into the barrier cuts the engine `perImpact` s per m/s
  // over that, at most `most` s.
  // (Round 8: charge[4], the free kiss growing with speed, is 0. At 0.04
  // a 180 km/h touch took 11 km/h for nothing, and repeated glancing touches
  // carried 5% over grip speed through a 200 m bend: rail.mjs --assert.)
  charge:[.06,4,.05,.5,0],
  wallCut:{ride:.25,touches:2.5,seconds:.3,throttle:.3,nudge:.1,from:5,perImpact:.04,most:.5},
};

const curve=(s,peak=tune.peakSlip,shape=tune.shape)=>Math.sin(shape*Math.atan(s*Math.tan(Math.PI/(2*shape))/peak));
// Slip that yields a fraction of peak force on the rising side (ABS).
const slipFor=y=>tune.peakSlip*Math.tan(Math.asin(clamp(y,0,1))/tune.shape)/Math.tan(Math.PI/(2*tune.shape));
const deadband=(x,d)=>x-clamp(x,-d,d);
// Peak force of an axle per unit mass for a normal load per unit mass.
const peakForce=(grip,load,base)=>grip*load*Math.pow(Math.max(load,.05*base)/base,-tune.loadSensitivity);
const frontStatic=rear/wheelbase*G, rearStatic=front/wheelbase*G;

// Full lock for a full input at speed v (m/s), without the countersteer
// opening: the kinematic angle for about 1 g plus the front tyres' peak slip.
// Weather lane: `mu` is the wet road's friction over the dry's (wet-grip.js).
export const lockAt=(v,mu=1)=>Math.min(tune.maxLock,Math.atan(wheelbase*10.4*mu/(1+v*v))
  +tune.peakLock[0]*clamp(v/6,0,1)*clamp(tune.peakLock[1]-v/tune.peakLock[2],tune.peakLock[3],1));

// A full opposite input used to stop short of rear travel by the deadband.
// At large slip that barely straightened the front contact patch. Give the
// driver room to load it the other way, up to one front peak beyond travel.
// This changes available rack travel only. No input still means no command.
export const lockFor=(v,input,drift,mu=1)=>{
  const slide=deadband(drift,tune.deadband);
  const reach=clamp((Math.abs(drift)-tune.counterStart)/tune.peakSlip,0,1);
  const extra=reach*(Math.atan(tune.peakSlip)+tune.deadband);
  const available=Math.max(0,tune.counterLimit-Math.abs(slide));
  const opposite=input*slide>0 ? Math.abs(slide)+Math.min(extra,available) : 0;
  return Math.min(tune.oppositeLock,Math.max(lockAt(v,mu),opposite));
};
// The rear axle's direction of travel against the body (see steering).
export const rearTravel=car=>car.speed>0 ? Math.atan2(car.lateral-rear*car.yawRate,car.speed)*clamp((car.speed-1)/3,0,1) : 0;

export function resetHandling(car){
  car.accel=car.lateral=car.wheelSpeed=car.rearSlip=car.slip=car.lockup=0;
  car.frontSlipAngle=car.rearSlipAngle=0;
  car.brakePull=0;
  car.powerTime=0;
  car.keyStroke=0;
  car.steerCommand=car.steerAssist=0;
  car.handbrake=false;
  car.pad=false;
  car.held=false;
  resetPowertrain(car);
  car.yawBrake=car.rearForce=car.travelRate=0;
  car.dsc=0;
  car.traction=1; car.tcPeak=1; car.tcFloor=0;
  car.lift=1;
  car.firm=car.fightT=car.steerInput=0;
  car.pullAgo=9;
  car.wallTime=car.alignTime=car.alignTarget=car.leanTime=car.wallHeat=0;
  car.wallScrub=car.scrubRate=car.wallDecel=car.scrape=0;
  car.wallLoss=car.wallQuiet=car.wallCharged=car.wallPenalty=car.penaltyDue=0;
  car.brakeAgo=9; car.wallBraking=false;
  car.frontLocked=false;
}

// Speed-sensitive lock, the 150 ms key ramp, the castoring front wheels,
// traction and stability control. Returns the throttle the engine gets.
export function steering(car,dt,steer,keySteer,throttle,handbrake){
  align(car,dt);
  const u=car.speed, v=Math.abs(u), r=car.yawRate;
  // One signed timer for the normal 150 ms and opposite 200 ms ramps.
  // Reversing starts a fresh stroke, releasing clears both immediately.
  const key=Math.sign(keySteer);
  car.keyStroke=key*Math.min(24,Math.max(0,key*car.keyStroke)+1);
  car.keyTicks=clamp(car.keyStroke,-18,18);
  if(key)car.pad=false;else if(Math.abs(steer)>.02)car.pad=true;
  // A held steering key takes priority over a noisy or off-centre stick.
  const input=key?car.keyTicks/18:clamp(steer,-1,1);
  car.steerInput=input;
  // Build authority only while steering under power. A slide from a hit
  // with the wheel untouched should get the ordinary stability response.
  // Ignore isolated taps, then blend in over 200 ms. The damped pedal
  // still gates every tick and releasing the pedal clears history faster.
  const powered=throttle>.4;
  // Count full-power steering time. Rolling into an analogue trigger
  // near the threshold should not bank a slide as quickly as flooring it.
  // At 70% trigger a second contributes 1/16 s, at full trigger all of it.
  const effortTime=clamp((throttle-.4)/.6,0,1)**4;
  const change=powered ? (input ? effortTime : -1) : -3;
  car.powerTime=clamp((car.powerTime||0)+change*dt,0,1);
  // Directions of travel of the car (its centre of mass) and of the rear
  // axle against the body: near zero in grip cornering, pointing out of the
  // turn in a slide. Faded in from 1 to 4 m/s.
  const travel=u>0 ? Math.atan2(car.lateral,u)*clamp((u-1)/3,0,1) : 0;
  const drift=rearTravel(car);
  // Keep the normal range linear. Above counterStart the extra opposite
  // travel used to multiply even the first few ticks of a key tap or a
  // small stick correction. Bring that reserve in quadratically with
  // input, retaining full reach and the same zero-input castor.
  const mu=car.wet?.mu??1; // weather lane (wet-grip.js): the lock for the grip there is
  const full=lockFor(v,input,drift,mu);
  const normalLock=lockAt(v,mu);
  const base=Math.min(full,Math.max(normalLock,tune.counterStart-tune.deadband));
  const lock=mix(base,full,Math.abs(input));
  // In opposite lock a 150 ms press used to use the whole rack. Spread
  // that stroke over 200 ms. Blend from the free wheel to full lock with
  // the same effort on both terms to keep castor through a short tap.
  // Fade this in across 0.1 rad as opposite lock opens.
  const sliding=clamp((Math.abs(drift)-tune.counterStart)/.1,0,1);
  const counter=key*drift>0 && !steer ? sliding : 0;
  // Keep the quicker low-speed response for lift-and-catch corrections.
  // From 16 to 19 m/s, soften 100–150 ms taps to leave less command
  // on release. Both curves reach full demand at 200 ms.
  const ramp=(car.keyStroke/24)**2;
  const stroke=mix(ramp,ramp*ramp,clamp((v-16)/3,0,1));
  const effort=mix(Math.abs(input),stroke,counter);
  const want=mix(input*lock,key*stroke*full,counter);
  const returning=Math.abs(want)<Math.abs(car.steerCommand) && want*car.steerCommand>=0;
  // Steering weight by drive mode (Z4.modes): the rack's pace on keys and
  // how firmly the wheels castor back. SPORT is the reference.
  const mo=Z4.modes[car.pt?.mode??1], rack=tune.rack*mo.rack/11, castorRate=tune.castorRate*mo.castor/14;
  const rate=car.pad ? Math.max(tune.stickRack[2],tune.stickRack[0]/(1+(v/tune.stickRack[1])**2))*mo.rack/11 : Math.max(tune.rackFloor,rack/(1+(v/tune.rackSpeed)**tune.rackPower));
  // On a direct change back into the turn, unwind the previous
  // countersteer sooner. Hands off still gives the natural castor rate.
  const unwind=key*drift<0 && car.steerCommand*drift>0 && !steer;
  const back=Math.max(rate,castorRate)*(unwind ? 1+.8*sliding : 1);
  // A reversal goes back to centre at least as fast as letting go, then
  // on at the rack's pace (round 8: through the centre at the rack's pace,
  // an opposite key at 135 km/h was slower than releasing the key).
  // With the rear already sliding, follow requested countersteer through
  // centre at the return rate. Waiting for the old command to decay to
  // .002 first cost about a quarter second just when a catch was needed.
  if(want*drift>0 && Math.abs(drift)>tune.counterStart){
    const delta=(want-car.steerCommand)*(1-Math.exp(-back*dt));
    // A stick can cross its whole range in one tick. Normally unwind
    // loaded lock at 0.75 road-wheel rad/s, building to 1.65 at centre.
    // In a sustained power slide cross centre sooner, then slow the
    // hands as opposite lock builds so a long tap is less abrupt.
    const position=clamp(Math.sign(drift)*car.steerCommand/normalLock,-1,1);
    const wound=Math.max(0,-position);
    const reverseRate=2.5-.8*wound-2*Math.max(0,position);
    // Keep the normal response at low speed and during firm DSC cuts.
    const sustained=clamp((u-10)/6,0,1)*clamp((car.powerTime-.5)*2,0,1)*(1-car.firm);
    const rateLimit=mix(1.65-.9*wound,reverseRate,sustained)*dt;
    const gain=!handbrake && car.stability===.5 && steer*drift>0 && delta*drift>0
      ? sliding*clamp((Math.abs(steer)-.5)*2,0,1)*slidePedal(car) : 0;
    car.steerCommand+=mix(delta,clamp(delta,-rateLimit,rateLimit),gain);
  }else if(want*car.steerCommand<0){
    car.steerCommand*=Math.exp(-back*dt);
    if(Math.abs(car.steerCommand)<.002)car.steerCommand=0;
  }else car.steerCommand+=(want-car.steerCommand)*(1-Math.exp(-(returning ? back : rate)*dt));
  // Self-aligning torque: with no key held (or the stick centred) the front
  // wheels castor towards the car's direction of travel, so in a slide
  // they countersteer by themselves as a real rim spins through the hands.
  // It fades out as the key ramps in, so it never steers against a held key.
  const castor=(car.pad ? tune.castor[1] : tune.castor[0])*(1-effort);
  // Unequal front braking (split surfaces, see splitMoment) turns free
  // front wheels towards the grippy side through the scrub radius.
  const scrub=tune.scrub*(car.brakePull||0)*(1-Math.abs(input));
  // The lead has two jobs. It settles the car after a turn, where that swings:
  // from 86 to 120 km/h up, with the wheel let go (a good stick player lost 2%
  // a lap when it also acted on a held stick, 6% in rain), by at most .15 rad/s
  // so a shove from another car does not steer. And past .06 rad at the rear it
  // catches the slide, at any speed; a held stick is the player's own catch.
  const loose=clamp((Math.abs(drift)-.06)/.06,0,1), most=mix(.15,9,loose), free=Math.max(0,1-5*Math.abs(input));
  const slipping=clamp((car.travelRate||0)-r,-most,most);
  const settle=travel*slipping<0 ? free*clamp((u-24)/9,0,1) : 0;
  const lead=tune.castorLead*slipping*Math.max(settle,(car.pad ? free : 1)*loose*clamp((u-1)/3,0,1));
  car.steerAssist+=(castor*(travel+lead)+scrub-car.steerAssist)*(1-Math.exp(-castorRate*dt));
  car.steer=clamp(car.steerCommand+car.steerAssist,-tune.oppositeLock,tune.oppositeLock);
  car.brakeAgo=car.braking ? 0 : (car.brakeAgo??9)+dt;
  if(car.wallTime>0){car.wallTime-=dt;throttle*=tune.wallCut.throttle;}
  // Speed the barrier still has to take: no drive until it has.
  if(car.wallScrub>tune.wall.owed)throttle=0;
  return stability(car,dt,throttle,handbrake);
}

// Traction and stability control in the manner of BMW's DSC, at the level
// `car.stability` sets: 1 On, 0.5 Sport (the default), 0 Off. Off is the raw
// car. Sport allows about 10° on lift, 13° on power, 15° at high demand with
// wheelspin before it brakes one wheel and eases the throttle. A rapid
// swing can still trigger firmer intervention. On holds the slip under about
// 6°, the yaw rate near what the tyres can sustain, and the rear wheels at
// their grip peak.
function stability(car,dt,throttle,emergency){
  // The parking brake switch's emergency stop is DSC's: fully on while it lasts.
  const level=emergency ? 1 : clamp(car.stability??.5,0,1), D=tune.dsc;
  // Weather lane (wet-grip.js): what the tyres can turn the path by scales
  // with the wet road's friction.
  const g=G*(car.wet?.mu??1);
  // 0 at Sport, 1 at On; below Sport everything fades out to Off.
  const k=clamp(2*level-1,0,1), on=clamp(2*level,0,1);
  car.traction=on;
  // TRACTION's wheelspin allowance narrows with speed (round 8): the full
  // `tc[0]` up to `tcFade[0]` m/s, `tcHigh` from `tcFade[1]`.
  car.tcPeak=mix(mix(D.tc[0],D.tcHigh,clamp((Math.abs(car.speed)-D.tcFade[0])/(D.tcFade[1]-D.tcFade[0]),0,1)),D.tc[1],k);
  car.tcFloor=mix(D.floor[0],D.floor[1],k);
  car.yawBrake=car.dsc=0;
  // How much of a split-surface pull it brakes away (see splitMoment).
  car.splitHold=on*mix(D.split[0],D.split[1],k);
  const u=car.speed;
  if(!on || u<5)return throttle;
  const strength=on;
  const r=car.yawRate, beta=Math.atan2(-car.lateral,u);
  // Body slip grows at the yaw rate less the turn rate of the path.
  const growth=r-(car.travelRate||0);
  const side=Math.abs(beta)>.01 ? Math.sign(beta) : Math.sign(r);
  // Use the damped pedal so taps don't instantly open the full allowance.
  // Fade out near launch and by 90 km/h. Only allow extra wheelspin with
  // lateral slip at the rear, leaving straight-line traction unchanged.
  const demand=clamp((car.pt.foot-.55)/.4,0,1)*clamp((25-u)/4,0,1)*clamp((u-6)/5,0,1);
  const open=demand*(1-k)*clamp(Math.abs(car.rearSlipAngle)/.05,0,1);
  car.tcPeak+=open*D.powerPeak;
  car.tcFloor+=open*D.powerFloor;
  // Once the rear is out, let the damped pedal raise the longitudinal
  // slip allowance even when lateral slip has used up the combined peak.
  // Only engine torque can use it. Fade near launch and from 30 to 36 m/s.
  // Firm intervention still wins below.
  const slide=on*(1-k)*clamp((Math.abs(beta)-.10)/.12,0,1)
    *clamp((u-6)/5,0,1)*clamp((36-u)/6,0,1)*slidePedal(car);
  // Reserve most of that freedom for when the driver opens the wheel.
  // Full inward lock gets .012 extra slip, neutral or opposite gets .084.
  const unwind=clamp(1-side*car.steerInput,0,1);
  car.tcFloor+=slide*(.1+.6*unwind);
  // Anticipate growing slip sooner and reserve .025 rad before the
  // power limit. Lift uses the existing lower threshold and brake moment.
  const ahead=side*beta+mix(D.lead[0]+demand*.10+slide*.18,D.lead[1],k)*side*growth;
  const power=clamp(throttle/.5,0,1);
  const powerLimit=D.slip[0]+demand*D.powerSlip-slide*.025;
  const over=Math.max(side*beta,ahead)-mix(mix(D.liftSlip,powerLimit,power),D.slip[1],k);
  const most=mix(mix(D.liftMoment,D.moment[0],power),D.moment[1],k);
  // The body may not rotate much faster than the tyres can turn its path.
  // (In Sport only off the power: a power slide is the driver's until the
  // slip itself is too much.)
  const spin=(Math.abs(r)-mix(D.yaw[0],D.yaw[1],k)*g/u)*mix(clamp(1-throttle,0,1),1,k);
  const turnSide=Math.sign(r);
  let moment=0;
  if(over>0)moment=-side*Math.min(most,mix(D.gain[0],D.gain[1],k)*over);
  if(spin>0 && !(moment*turnSide<0))moment=-turnSide*Math.min(most,mix(D.yawGain[0],D.yawGain[1],k)*spin);
  // Round 8: TRACTION is gentle inside its band and firm once the slide is
  // beyond the driver. Any of these firms it, 0 to 1:
  //  - the slide `firm[0]` rad past the band (fully `firm[1]` rad further);
  //  - a swing: the body yawing faster than `swing[0]` times what the
  //    tyres can turn its path (fully at `swing[0]+swing[1]`), whatever the
  //    throttle: a violent step-out, or the pendulum after a slide is caught
  //    with W held. A progressive step-out is slower than that.
  //  - a slide the driver is losing: the input held against the yaw at
  //    more than `fight[0]` of full, the tail out more than `fight[1]` rad on
  //    that side and the body still yawing faster than `fight[2]` rad/s, for
  //    `fight[3]` s (fully `fight[4]` s later). A slide held on part
  //    countersteer is left alone.
  // Firm, the wheelspin allowance closes to DSC on's (the rears back at their
  // peak, which gives them their side grip back), DSC on's yaw moment acts
  // against the yaw, and the throttle eases by `firmCut` of it. It fades
  // over `firmHold` s once the cause has gone, so it does not chatter.
  // (Gentle all the way, as in round 7, a keyboard player's W held out of a
  // second-gear bend fishtailed on to 50°: Tools/handling.md, round 8.)
  const against=-turnSide*(car.steerInput||0);
  const losing=against>D.fight[0] && Math.sign(beta)===turnSide && Math.abs(beta)>D.fight[1] && Math.abs(r)>D.fight[2];
  car.fightT=losing ? (car.fightT||0)+dt : Math.max(0,(car.fightT||0)-2*dt);
  const swing=D.swing[0]+demand*D.powerSwing;
  const firmNow=(1-k)*Math.max(clamp((over-D.firm[0])/D.firm[1],0,1),
    clamp((Math.abs(r)-swing*g/u)/(D.swing[1]*g/u),0,1),clamp((car.fightT-D.fight[3])/D.fight[4],0,1));
  car.firm=Math.max(firmNow,(car.firm||0)-dt/D.firmHold);
  car.tcPeak=mix(car.tcPeak,D.tc[1],car.firm);
  car.tcFloor=mix(car.tcFloor,D.floor[1],car.firm);
  if(firmNow>0 && !(moment*turnSide<0 && Math.abs(moment)>=D.firmMoment*firmNow))moment=-turnSide*D.firmMoment*firmNow;
  throttle*=1-strength*D.firmCut*firmNow;
  if(!moment)return throttle;
  car.yawBrake=strength*moment;
  car.dsc=Math.abs(car.yawBrake)/D.moment[1];
  if(over>0)throttle*=1-strength*mix(D.cut[0],D.cut[1],k)*clamp(over/mix(D.cutSpan[0],D.cutSpan[1],k),0,1);
  return throttle;
}

// `lift` scales both axle loads: below 1 over a crest, above 1 in a dip.
// `emergency` is the deceleration (m/s²) the parking brake switch asks DSC
// for (z4.js powertrain), 0 normally.
export function rearDrive(car,dt,throttle,brake,emergency,grade,lift=1){
  const P=car.pt;
  // Held at rest: parked (the parking brake), Automatic Hold, hill hold.
  car.held=!!(P.parked || P.hold || P.hillHold>0 || (brake>.05 && Math.abs(car.speed)<.05)) && !P.reverse;
  const pedal=throttle-brake;
  let fxSum=0, fySum=0, stopped=false, absOn=0;
  const n=2, h=dt/n;
  emergency=+emergency||0;
  lift=clamp(Number.isFinite(lift)?lift:1,.25,2);
  car.lift=lift;
  for(let i=0;i<n;i++){
    const u=car.speed, v=car.lateral, r=car.yawRate, speed=Math.abs(u);
    // A held car still rolling (the switch pulled under 3 km/h) is braked
    // to rest as by the emergency stop.
    const holdStop=car.held && speed>.05 ? Z4.brakes.emergency : 0;
    const braking=pedal*u<0 || ((emergency>0 || holdStop>0) && speed>.05);
    const reversing=!braking && P.reverse && pedal<0;
    const stop=Math.max(pedal*u<0 ? brakeDemand(Math.abs(pedal)) : 0,emergency,holdStop);
    // Weather lane: braking on a wet road, the load shift is taken against
    // its grip to the power `wetTurnIn` (a handling tune: braking into a
    // wet bend turns the car in as in the dry). Dry, lifting or accelerating: as is.
    const transfer=tune.height/wheelbase*car.accel/(G*Math.pow(car.wet?.mu??1,braking&&car.accel<0 ? tune.wetTurnIn : 0));
    // Aerodynamic lift (Z4.lift200, in kg at 200 km/h) unloads each axle with v².
    const aero=u*u/(200/3.6)**2*G/Z4.mass;
    const frontLoad=clamp(rear/wheelbase-transfer,.15,.85)*G*lift-aero*Z4.lift200[0], rearLoad=G*lift-clamp(rear/wheelbase-transfer,.15,.85)*G*lift-aero*Z4.lift200[1];

    // Front axle: lateral slip from the steered wheel, braking as the
    // equivalent slip that ABS would hold on the rising side of the curve.
    const cos=Math.cos(car.steer), sin=Math.sin(car.steer);
    const fvy=v+front*r;
    const rollF=u*cos+fvy*sin, slideF=-u*sin+fvy*cos;
    const refF=Math.max(Math.abs(rollF),tune.slipFloor);
    // Weather lane: wet.grip is the wet road and its puddles (wet-grip.js).
    const frontPeak=peakForce(tune.frontGrip*(car.groundGrip?.[0]??1)*(car.wet?.grip[0]??1),frontLoad,frontStatic);
    const rvy=v-rear*r;
    const refR=Math.max(speed,tune.slipFloor);
    const rearPeak=peakForce(tune.rearGrip*(car.groundGrip?.[1]??1)*(car.wet?.grip[1]??1),rearLoad,rearStatic);
    // Fixed proportioning sends a share to the rear, capped by electronic
    // distribution at a share of what the rear axle can carry; the front
    // takes the rest up to the ABS limit.
    const side=clamp(Math.abs(car.rearForce)/rearPeak,0,1);
    // The engine through the converter and the ZF gearbox (z4.js), or R.
    // Held at rest the engine still runs against the stalled converter (and
    // launch control holds its revs), but the brakes keep the wheels still.
    let w=car.wheelSpeed;
    if(reversing)reverseEngine(car,u,-pedal,h);
    const line=reversing ? {drive:pedal*3.8*clamp(10+w,0,1),inertia:Z4.wheelInertia/(Z4.wheelRadius**2*Z4.mass)}
      : driveline(car,car.held?0:w,u,throttle,h,braking);
    // A damaged driveline transmits less positive torque. Preserve engine
    // braking and reverse so a badly damaged car can still get unstuck.
    const loss=car.damageMode==='full'&&line.drive>0 ? .48*(car.damage?.drivetrain||0) : 0;
    const missing=car.damageMode==='full'&&line.drive>0&&(car.damage?.loose&15);
    let drive=car.held ? 0 : line.drive*(1-loss)*(missing?(missing&12?.35:.62):1);
    // Weather lane: on a wet road the drive is held to what the rears can
    // take beside the cornering force, plus a margin (wet-grip.js kickLimit),
    // whatever the gear: slip grows with the pedal and the load, no cliff.
    if(car.wet && drive>car.wet.kick)drive=car.wet.kick;
    car.rearDrive=drive;
    // Electronic brake distribution counts the engine's drag on the rears
    // (more after a braking downshift) as rear braking.
    const engineDrag=braking ? Math.max(0,-drive) : 0;
    // Cornering brake control takes rear braking away as the rear axle's
    // cornering force grows.
    const brakeR=Math.max(0,Math.min(stop*tune.rearShare,tune.rearBrake*rearPeak*Math.sqrt(1-side*side))-engineDrag);
    // ABS cycles the pressure at Z4.brakes.absHz: the front works between
    // 96% and 99% of its limit while it regulates.
    let ratioF=(stop-brakeR)/(frontPeak*tune.brakeGrip);
    // ABS off (opt-in `car.absOff`, feel lane; unset is the car as built):
    // a demand past the tyre's peak locks the fronts, and they stay locked
    // until the pedal comes back under 90% of it. A locked tyre slides at
    // full slip, so its force points along the road and the combined-slip
    // curve leaves almost nothing to steer with.
    if(car.absOff){
      if(ratioF>=1&&speed>1.5)car.frontLocked=true;
      else if(ratioF<.9||speed<=1.5)car.frontLocked=false;
    }else if(ratioF>=.97){absOn=1;ratioF=Math.min(ratioF,.992-.015*(P.absPhase<.5?0:1));}
    const sxF=car.absOff&&car.frontLocked ? -Math.sign(rollF)
      : -Math.sign(rollF)*slipFor(ratioF)*Math.min(1,Math.abs(rollF)/.5);
    const syF=-slideF/refF;
    const sF=Math.hypot(sxF,syF)||1e-9, gF=frontPeak*curve(sF)/sF;
    const flF=gF*sxF*tune.brakeGrip, fsF=gF*syF;

    // Rear axle: slip velocity of a wheel with its own speed.
    // Driving in a corner, the inside wheel's share limits the axle
    // (driveShare, z4.js). The steady-turn estimate u*r overstates load
    // transfer when the body yaws faster than the path turns. Across
    // rear breakaway blend to the tyre forces instead, using the previous
    // substep's rear force to avoid a circular dependence on driveShare.
    // Fade at walking speed where the slip reference is regularised.
    const sliding=clamp((Math.abs(rvy)/refR-.07)/.07,0,1)*clamp((u-5)/5,0,1);
    const ay=mix(u*r,flF*sin+fsF*cos+car.rearForce,sliding);
    const share=driveShare(car.rearDrive||0,ay);
    const rearForce=w=>{
      const sx=(w-u)/refR, sy=-rvy/refR, s=Math.hypot(sx,sy)||1e-9, g=rearPeak*curve(s,tune.rearPeakSlip,tune.rearShape)/s;
      return [g*sx*tune.driveGrip*(u>0 && (sx>0 || !braking) ? share : 1),g*sy,s];
    };
    const [fx0]=rearForce(w), [fx1]=rearForce(w+.05);
    const stiffness=Math.max(0,(fx1-fx0)/.05);
    const gain=h/(line.inertia+h*stiffness);
    w+=gain*(drive-fx0);
    const hold=(car.held ? 30 : brakeR)*gain;
    w=Math.abs(w)<=hold ? 0 : w-Math.sign(w)*hold;
    // Traction control: the combined slip stays at the peak (`tcPeak` times
    // it, TRACTION letting more through), with a straight-line allowance
    // only while not cornering. Launch control holds the peak whatever DSC
    // is set to. DSC OFF: whatever the engine can do.
    const sy=Math.abs(rvy)/refR;
    const launch=P.launch===2;
    const traction=launch ? 1 : (car.traction??1);
    if(!braking && traction>0){
      const peak=launch ? tune.rearPeakSlip*1.1 : tune.peakSlip*(car.tcPeak||1);
      const open=tune.spin[0]+tune.spin[1]*speed+tune.spin[2]*Math.abs(rvy);
      const shut=Math.max(Math.sqrt(Math.max(0,peak*peak-sy*sy))*refR,
        (tune.spin[0]+tune.spin[1]*speed)*clamp(1-2*sy/tune.peakSlip,0,1)*(launch?0:1),(launch?0:car.tcFloor||0)*tune.peakSlip*refR);
      const allow=traction>=1 ? shut : open+(Math.min(open,shut)-open)*traction;
      if(reversing)w=Math.max(w,Math.min(u,0)-allow);
      else w=clamp(w,Math.min(u,0)-allow,Math.max(u,0)+allow);
    }else if(braking){
      // ABS holds the braked wheel on the rising side of the curve
      // (without it, car.absOff, the brakes may stop the wheel).
      if(car.absOff)w=Math.sign(u)*Math.min(Math.abs(w),speed);
      else if(speed>1.5){
        if(Math.abs(w)<speed*(1-.8*tune.peakSlip) && brakeR>0)absOn=1;
        w=Math.sign(u)*clamp(Math.abs(w),speed*(1-.8*tune.peakSlip),speed);
      }else w=Math.sign(u)*Math.min(Math.abs(w),speed);
    }
    // On lift, shed excess wheelspin in the driveline rather than feeding
    // stored wheel energy back into the chassis during a catch.
    // (Idle creep through the converter, the only drive with the pedal up, is
    // left alone.)
    if(!pedal && !(drive>0))w=clamp(w,Math.min(0,u),Math.max(0,u));
    car.wheelSpeed=w;
    const [fxR,fyR,sR]=rearForce(w);

    // M Sport differential: the lock's yaw moment (z4.js).
    const diff=braking||reversing ? 0 : diffMoment(car,w,u,fxR,ay);
    // Cornering brake control on the front: more on the loaded outer wheel
    // (0.8 m half-track) once the rears start to slide.
    const CB=tune.cornerBrake, dscLevel=clamp(car.stability??.5,0,1);
    const steady=braking && !car.frontLocked ? flF*cos*.8*mix(CB.most[0],CB.most[1],dscLevel)*clamp(u*(car.travelRate||0)/G,-1,1)
      *clamp((sy-mix(CB.from[0],CB.from[1],dscLevel))/mix(CB.over[0],CB.over[1],dscLevel),0,1) : 0;
    // Split surfaces (round 9): the contact world's grip under each wheel.
    const split=splitMoment(car,stop-brakeR,Math.abs(flF*cos),frontPeak,fxR,rearPeak,braking);
    // Equivalent one-sided braking at a 0.8 m half-track costs forward speed.
    let fx=fxR-Math.abs(car.yawBrake)/.8+flF*cos-fsF*sin;
    const fy=fyR+flF*sin+fsF*cos;
    // Weather lane: standing water drags the wheels in it (wet-grip.js).
    if(car.wet?.decel)fx-=car.wet.decel*Math.sign(u);
    car.rearForce=fyR;
    car.travelRate=(u*fy-v*fx)/Math.max(1,u*u+v*v);
    const drag=u*(tune.drag[1]+tune.drag[2]*speed);
    let nu=u+(fx-drag-G*grade)*h, nv=v+fy*h;
    // Rolling resistance also holds the car at rest.
    nu-=clamp(nu,-tune.drag[0]*h,tune.drag[0]*h);
    // Stability control's one-wheel braking (yawBrake) is charged above as
    // braking.
    const nr=r+h*(front*(flF*sin+fsF*cos)-rear*fyR+car.yawBrake+diff+split+steady)/tune.inertia;
    // Carry the velocity through the body's rotation exactly, so turning
    // alone can never add speed.
    const turn=.5*(r+nr)*h, c=Math.cos(turn), s=Math.sin(turn);
    car.speed=nu*c+nv*s;
    car.lateral=nv*c-nu*s;
    car.yawRate=clamp(nr,-8,8);
    if((braking && nu*u<=0) || ((braking || car.held || (!pedal && !(drive>0))) && Math.hypot(nu,nv)<.05)){
      // Brakes stop the car, they never reverse it.
      car.speed=0;
      if(Math.abs(car.lateral)<.3){car.lateral=car.yawRate=0;}
      car.wheelSpeed=0;
      stopped=true;
    }
    car.speed=clamp(car.speed,-12,tune.topSpeed+.05);
    // The 250 km/h limiter takes the drive away.
    if(car.speed>tune.topSpeed){car.speed=tune.topSpeed;car.wheelSpeed=Math.min(car.wheelSpeed,tune.topSpeed+.5);}
    car.accel+=(fx-car.accel)*(1-Math.exp(-h*12));
    fxSum+=fx/n; fySum+=fy/n;

    const moving=clamp(Math.hypot(u,rvy)/3,0,1);
    const spin=clamp((Math.abs(w-u)-.5)/(3+.1*speed),0,1)*(w*u>=0&&Math.abs(w)>speed?1:0);
    const lock=speed>1 ? clamp((speed-Math.abs(w))/speed,0,1) : 0;
    const scrub=clamp((Math.max(sF,sR)/tune.peakSlip-.85)/2.4,0,1)*Math.max(moving,spin);
    const blend=1-Math.exp(-h*17);
    car.rearSlip+=(spin-car.rearSlip)*blend;
    car.lockup+=(Math.max(lock,car.absOff&&car.frontLocked?1:ratioF>=.98?.13:0)-car.lockup)*blend;
    car.slip+=(scrub-car.slip)*blend;
    car.frontSlipAngle=Math.atan2(-slideF,Math.max(Math.abs(rollF),.5));
    car.rearSlipAngle=Math.atan2(-rvy,Math.max(speed,.5));
    if(stopped)break;
  }
  if(stopped&&!car.speed){car.slip=car.rearSlip=car.lockup=0;if(P&&!P.locked&&!P.reverse)P.rpm=Math.max(P.rpm,300);}
  P.abs=absOn&&Math.abs(car.speed)>1.5 ? 1 : 0;
  car.handbrake=!!car.handbrakeSwitch;
  car.braking=(brake>.05||emergency>0) && car.speed>1;
  return {force:fxSum,lateral:fySum};
}

// Weather lane: grip under each wheel: the contact world's ground, times a puddle's.
function wheelGrip(car){
  const g=car.ride?.grip, p=car.wet?.wheel;
  if(!p)return g;
  const out=car.wheelGrip||=new Float64Array(4);
  for(let i=0;i<4;i++)out[i]=(g?g[i]:1)*p[i];
  return out;
}
// Split surfaces (round 9, review 4 defect 3): the single-track axles use
// the mean grip of their two wheels, so a car with two wheels on gravel
// would feel no pull. This adds the yaw moment (m²/s², towards positive yaw
// rate when positive) of the left/right difference in longitudinal force,
// from the contact world's grip under each wheel (`car.ride.grip`: front
// left, front right, rear left, rear right; left is negative offset).
//  - Braking: the pedal presses both front calipers alike. A wheel takes the
//    demand until its own grip runs out (ABS holds it there), so at the
//    limit the grippy side brakes harder and the car pulls towards it. The
//    rear axle is braked select-low (to the low wheel's limit), no pull.
//  - Driving: the differential splits the torque equally until the low-grip
//    wheel spins; the lock then sends the rest to the grippy wheel, which
//    pushes the car towards the low-grip side.
// Stability control brakes against it: most of it at DSC on, half at
// TRACTION, none at DSC OFF (`car.splitHold`, set in stability). With no
// key held the unequal front braking also steers the free wheels towards
// the grippy side (`car.brakePull`, `tune.scrub`, in steering).
// Weather lane: the one path for puddles too. Each wheel's grip is the
// ground's times its puddle's (wet-grip.js `car.wet.wheel`), and the water
// drag on one side (`car.wet.moment`) joins the moment, so DSC holds both.
function splitMoment(car,demandF,forceF,frontPeak,fxR,rearPeak,braking){
  const g=wheelGrip(car), split=!!g && !(g[0]===g[1] && g[2]===g[3]);
  car.brakePull=0;
  let m=car.wet?.moment||0;
  if(!m && !split)return 0;
  if(split && braking && demandF>0 && forceF>0){
    const sum=g[0]+g[1], capL=frontPeak*tune.brakeGrip*g[0]/sum, capR=frontPeak*tune.brakeGrip*g[1]/sum;
    const fL=Math.min(demandF/2,capL), fR=Math.min(demandF/2,capR);
    if(fL+fR>0){
      const dF=(fR-fL)*forceF/(fL+fR);
      m+=Z4.track[0]/2*dF;
      // (DSC's yaw moment build-up holds the high side's pressure back,
      // so it takes the steering pull away with the moment.)
      car.brakePull=dF*(1-(car.splitHold||0));
    }
  }else if(split && !braking && fxR){
    const sum=g[2]+g[3], F=Math.abs(fxR), cap=rearPeak*tune.driveGrip/sum;
    const low=Math.min(g[2],g[3])*cap;
    if(F/2>low)m-=Z4.track[1]/2*Math.sign(fxR)*Math.sign(g[3]-g[2])*(F-2*low);
  }
  return m*(1-(car.splitHold||0));
}

// After a barrier contact: apply the impact's speed loss as a deceleration
// over `wall.spread` seconds, and turn the body towards the barrier's
// direction over about `wall.align` seconds, never faster than `wall.turn`
// rad/s, carrying the travel direction unchanged.
function align(car,dt){
  const W=tune.wall;
  if(!car.onEdge)car.leanTime=0;
  car.wallQuiet=(car.wallQuiet??9)+dt;
  car.wallHeat=(car.wallHeat||0)*Math.exp(-dt);
  let decel=car.wallDecel||0;
  car.wallDecel=0;
  if(car.wallScrub>0){
    const v=Math.hypot(car.speed,car.lateral);
    // Never faster than the brakes: in a contact made while braking (or
    // within charge[3] s of it) the barrier and the tyres together
    // decelerate the car by at most `cap` m/s², so the barrier is never a
    // better brake than the brakes. What it cannot take now it takes later,
    // with the engine cut (see steering).
    const room=car.wallBraking ? Math.max(0,W.cap-Math.max(0,-(car.accel||0))) : Infinity;
    const take=Math.min(car.wallScrub,car.scrubRate*dt,v,room*dt);
    if(v>1e-6){
      const k=(v-take)/v, before=car.speed;
      car.speed*=k; car.lateral*=k;
      car.wheelSpeed+=car.speed-before;
    }
    decel+=take/dt;
    car.wallScrub-=take;
    if(car.wallScrub<1e-3 || v-take<.05)car.wallScrub=0;
  }
  // Scrape telemetry for sound and sparks: 0 to 1 by the deceleration the
  // barrier is applying, held briefly so a single-step touch registers.
  car.scrape=Math.max(clamp(decel/25,0,1),car.scrape*Math.exp(-dt/.08));
  if(car.scrape<.01)car.scrape=0;
  if(!(car.alignTime>0) || car.relativeYaw==null)return;
  const gap=Math.atan2(Math.sin(car.alignTarget-car.relativeYaw),Math.cos(car.alignTarget-car.relativeYaw));
  const step=clamp(gap*(1-Math.exp(-3*dt/W.align)),-W.turn*dt,W.turn*dt);
  car.alignTime-=dt;
  rotate(car,step);
}
function rotate(car,angle){
  const c=Math.cos(angle), s=Math.sin(angle);
  const u=car.speed, v=car.lateral;
  car.relativeYaw+=angle;
  car.speed=c*u+s*v;
  car.lateral=c*v-s*u;
}

// Road edge: `side` is the sign of the offset the car is pressed against,
// `yaw` its heading against the road. The barrier absorbs the velocity into
// it, rubs off speed (an impact over the next `wall.spread` seconds, and
// steadily while the car leans on it) and turns the car back along the road.
// Past the kiss, the impact grows with the square of the angle's tangent,
// then in proportion to it from `wall.knee`.
const glance=x=>x>0 ? x*x/(x+tune.wall.knee) : 0;
export function edgeContact(car,side,yaw,dt){
  const W=tune.wall, C=tune.wallCut;
  const c=Math.cos(yaw), s=Math.sin(yaw);
  let along=c*car.speed-s*car.lateral, into=(s*car.speed+c*car.lateral)*side;
  if(into<=0)return yaw;
  const impact=Math.hypot(along,into);
  const press=into/dt, before=car.speed;
  // Pressing on for longer than `ride` s, or touching again and again (each
  // new touch adds one to a count that fades in a second), is riding the
  // barrier: it scrapes and the engine is cut.
  car.leanTime=(car.leanTime||0)+dt;
  if(!car.onEdge)car.wallHeat=(car.wallHeat||0)+1;
  const riding=car.leanTime>C.ride || car.wallHeat>C.touches;
  // Friction and scrape fade out at a crawl so the car can always drive
  // along the barrier and away, whatever the wheels are pointing at.
  const crawl=clamp((Math.abs(along)-2)/12,0,1);
  const scrape=riding ? W.rub*(dt*clamp(press/W.lean,0,1)+(car.onEdge ? 0 : C.nudge)) : 0;
  const rub=Math.min(Math.abs(along),crawl*(dt*W.mu*Math.min(press,W.most)+scrape));
  // The rub, like the impact, is taken through the scrub (align), which is
  // capped in a contact made while braking.
  if(rub>0){car.wallScrub=(car.wallScrub||0)+rub;car.scrubRate=Math.max(car.scrubRate||0,rub/dt);}
  // The impact: a kiss is cheap, a real hit is not, and nothing is a wall
  // of glue. Its loss is applied over the next `spread` seconds.
  const loss=W.impact*into*(into>1 ? 1 : crawl)
    +Math.abs(along)*(1-Math.exp(-W.hard*(1+Math.abs(along)/W.fast)*glance(into/Math.max(Math.abs(along),1)-W.kiss)));
  if(loss>0){
    car.wallScrub=(car.wallScrub||0)+loss;
    car.scrubRate=Math.max(car.wallScrub>loss ? car.scrubRate||0 : 0,car.wallScrub/W.spread);
  }
  // A hard hit stuns the engine for a time in proportion to it.
  if(into>C.from)car.wallTime=Math.max(car.wallTime,Math.min(C.most,C.perImpact*(into-C.from)));
  if(riding && crawl>=1)car.wallTime=Math.max(car.wallTime,C.seconds);
  into*=-W.bounce;
  // Point the nearer end of the car down the road over the next `align`
  // seconds (see align), so the chase camera never sees a snap. Facing
  // forwards, the target points a touch away from the barrier so the car
  // peels off it rather than sitting pinned with its nose in. A car creeping
  // along the barrier is not turned by it, so a three-point turn against it
  // stays possible.
  // Never from a contact made while braking on the outside of a bend
  // (`car.bendAhead`, the road's turn over the next two seconds, set by
  // browser-drive.js): the barrier must not turn a late braker into the
  // corner. The tyres and the driver straighten the car instead.
  const outside=side*(car.bendAhead||0)<-.05;
  if(impact>=4 && !(car.braking && outside)){
    car.alignTarget=Math.abs(yaw)>Math.PI/2 ? Math.sign(yaw)*Math.PI+side*W.away : -side*W.away;
    const gap=Math.atan2(Math.sin(car.alignTarget-yaw),Math.cos(car.alignTarget-yaw));
    car.alignTime=W.align+Math.abs(gap)/W.turn;
  }
  // Speed the barrier takes in this contact episode (m/s): the impact still
  // to be scrubbed, the rub, and what the clamp itself removed.
  const removed=Math.max(0,loss)+rub+Math.max(0,impact-Math.hypot(along,into));
  if(!(car.wallQuiet<W.episode))car.wallLoss=car.wallCharged=0;
  car.wallLoss+=removed;
  car.wallQuiet=0;
  // Barrier time charge: `charge[0]` s per km/h the barrier has taken in
  // this episode beyond a kiss (`charge[1]` km/h plus `charge[4]` of the
  // speed at the first touch), if it was touched while braking or within
  // `charge[3]` s of it, `charge[2]` s per km/h otherwise. Added to the lap
  // time (served into the clock by browser-drive.js), so braking late and
  // letting the barrier do the rest never pays, while a kiss costs nothing.
  if(car.wallLoss===removed){car.wallBraking=false;car.wallFree=tune.charge[1]+tune.charge[4]*impact*3.6;}
  car.wallBraking=car.wallBraking || car.brakeAgo<=tune.charge[3];
  const due=tune.charge[car.wallBraking ? 0 : 2]*Math.max(0,car.wallLoss*3.6-car.wallFree);
  if(due>car.wallCharged){car.wallPenalty+=due-car.wallCharged;car.penaltyDue+=due-car.wallCharged;car.wallCharged=due;}
  car.speed=c*along+s*into*side;
  car.lateral=-s*along+c*into*side;
  // A hit damps the spin; a car creeping against the barrier keeps its
  // yaw, so it can always be turned round in a three-point turn.
  car.yawRate*=Math.exp(-10*dt*Math.max(crawl,clamp(impact/4,0,1)));
  car.wheelSpeed+=car.speed-before;
  return yaw;
}
