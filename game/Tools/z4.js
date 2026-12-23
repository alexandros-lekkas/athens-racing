// BMW Z4 M40i (G29, European 340 PS tune): the car's published figures and
// its powertrain, brakes and driver controls. `rear-drive.js` (tyres,
// chassis, stability control) reads its geometry from Z4 and asks this
// module for the drive torque at the rear wheels.
//
// Z4 is the one table of car parameters. Its figures come from the car-data
// lane's docs/z4-data.md and Content/z4-data.json (the key in brackets);
// how each is used is in docs/z4-spec.md. Values marked "estimate" or
// "game" are not published.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mix=(a,b,t)=>a+(b-a)*t;
const TAU=2*Math.PI;

export const Z4={
  // Mass and geometry.
  mass:1660,            // kg: 1,585 measured with a full tank (chassis.measured_mass) + a 75 kg driver
  wheelbase:2.470,      // m (chassis.wheelbase)
  cgFront:1.242,        // m behind the front axle: 49.7% on the front with a driver (chassis.front_share_with_driver)
  cgHeight:.47,         // m (chassis.cog_height, estimate 0.44–0.48)
  track:[1.594,1.589],  // m (chassis.track_front, chassis.track_rear)
  tyres:['255/35 ZR19','275/35 ZR19'], // Michelin Pilot Super Sport ★ (tyre.oe_front, tyre.oe_rear)
  wheelRadius:.3271,    // m, rear: 2.055 m rolling circumference (tyre.rear_rolling_circumference)
  wheelInertia:2.6,     // kg m², rear wheels (12.5 kg tyres), brakes, shafts (estimate)
  yawInertia:1.38,      // Iz / mass, m² (chassis.yaw_inertia_per_mass, estimate 1.3–1.5)
  dragArea:.66,         // m², cd 0.31–0.35 × 2.07 m² (chassis.cda 0.64–0.72)
  airDensity:1.2,
  // Aerodynamic lift at 200 km/h, kg on the front and rear axle (chassis.lift_200, low).
  lift200:[24,7],
  rolling:[.128,.002],  // m/s², Crr 0.013 (z4-data's model), and per m/s (estimate)
  topSpeed:250/3.6,     // electronically limited (perf.top_speed)

  // B58B30M1 three-litre straight six, single twin-scroll turbo: BMW rates
  // 250 kW (340 PS) at 5,000–6,500 rpm and 500 Nm at 1,600–4,500 rpm
  // (engine.eu.*). Production engines measure more.
  engine:{
    idle:700,            // rpm (engine.idle: not published, owners 500–700)
    limiter:7000,        // rpm (engine.limiter: 7,000 quoted; stock dyno runs end at 6,375–6,650)
    // Full-load torque, Nm: BMW's 300 Nm at 1,000 rpm (ADAC) and 500 from
    // 1,600 rpm steady state, then the digitised EU stock dyno
    // (engine.eu.dyno_stock: 529 Nm flat from 2,500 to 4,000 rpm, 349 PS
    // at 5,500–5,750, falling to 392 Nm by 6,250), held at about 345 PS
    // to 6,500 and falling to the cut (estimate past the dyno's end).
    full:[[600,150],[1000,300],[1600,500],[2000,512],[2500,525],[2750,529],[3500,529],[4000,526],[4250,519],
      [4500,506],[4750,492],[5000,473],[5250,460],[5500,444],[5750,426],[6000,406],[6250,392],[6500,373],[7000,330],[7300,250]],
    // Torque without boost, Nm (estimate for a 3.0 l engine at ambient pressure).
    base:[[600,140],[1500,220],[3000,265],[5000,255],[7000,225]],
    // Motoring (fuel cut) drag, Nm: friction and pumping, about 1.8 bar
    // mean effective pressure at 2,000 rpm to 3.3 bar at 7,000 (estimate).
    drag:[[600,20],[2000,40],[4000,55],[7000,80]],
    output:1,            // scale on `full` (the dyno table is used as measured)
    inertia:.20,         // kg m², crank, flywheel and converter pump (estimate)
    // Boost time constant, s, at 1,500 rpm and from 4,000 rpm up, and how
    // fast it decays on a lift. The EU sweep reaches 491 Nm by 2,000 rpm
    // and 525 by 2,500 (engine.spool_full_torque_rpm).
    spool:[.6,.13], dump:.18,
    fuelCut:1150,        // rpm above which a closed throttle cuts the fuel (estimate)
    launchRpm:2500,      // launch control hold (gearbox.launch_rpm: one owner says about 2,000; M3/M4 2,700)
  },

  // ZF 8HP51 eight-speed automatic, Steptronic Sport (gearbox.*).
  gearbox:{
    ratios:[5.25,3.36,2.172,1.72,1.316,1.0,.822,.64], // (gearbox.ratios)
    reverse:3.712,       // (gearbox.reverse; AMS prints 2.71)
    final:3.154,         // (gearbox.final_drive)
    efficiency:.88,      // engine to wheel (z4-data's model, assumed)
    turbine:.05,         // kg m², turbine and gear set (estimate)
    // Torque converter: capacity factor K (rpm / √Nm), stall torque ratio,
    // coupling point; lock-up from `lockRpm` of turbine speed, released
    // below `unlockRpm`.
    K:125, stallRatio:1.9, coupling:.85, lockRpm:1250, unlockRpm:950,
    paddleTimeout:8,     // s of steady driving before a temporary manual mode returns to D (not published)
  },

  // Driving Experience Control: COMFORT, SPORT, SPORT+ (BMW press kit).
  // throttle: pedal map exponent; shift points (rpm) for D at a light and a
  // full pedal, up and down; kick: highest rpm a kickdown may pick; react
  // and shift: kickdown reaction and shift time (s); fill: share of torque
  // kept through an upshift; rack and castor: steering weight on keys;
  // exhaust: 0 flaps shut, 1 open, 2 open with overrun crackle; damp:
  // load-change damping, the seconds the engine management takes to bring
  // the torque from a closed to a floored pedal in first and second gear
  // (`dampGear` of it in the higher gears; round 9, see powertrain).
  modes:[
    {name:'COMFORT',throttle:1.5,damp:.21,up:[1700,6600],down:[1100,3000],kick:6000,react:.1,shift:[.25,.28],fill:.55,rack:10,castor:12,exhaust:0},
    {name:'SPORT',throttle:1.15,damp:.15,up:[2500,6850],down:[1450,3600],kick:6400,react:.08,shift:[.18,.2],fill:.65,rack:11,castor:14,exhaust:1},
    {name:'SPORT+',throttle:.9,damp:.09,up:[3600,6900],down:[2200,4000],kick:6700,react:.06,shift:[.13,.15],fill:.8,rack:12,castor:16,exhaust:2},
  ],
  // Selector S (Sport program) holds gears: its shift points, and the rpm
  // it brings the engine to when it downshifts under braking.
  sport:{up:[4000,6900],down:[2500,4000],brakeTo:5000},
  // What the gearbox takes the driver to want (P.demand), by mode. It rises
  // with the pedal at once and stays for `demandHold` s after it comes up,
  // then falls over `demandFall` s: an on-off pedal (the W key) keeps its
  // gear, as the 8HP does, instead of a kickdown and three upshifts a tap.
  // Within `slipHold` s of DSC stepping in it falls over `slipFall` s at once:
  // a low gear held on a wet road keeps the rears spinning.
  demandHold:[1.2,1.5,1.8], demandFall:[1.6,1.8,2.4], slipHold:.5, slipFall:.4, coastGap:1, // coastGap: s in a gear before an upshift with the pedal up
  dampGear:[1,1,.7,.4,.3,.3,.3,.3], dampFall:.06,
  dBrakeTo:[0,3800,4500], // D's braking downshift target by mode (Comfort: none)
  // Cornering harder than `cornerG` m/s², SPORT and SPORT+ in D (and S)
  // hold the gear: no shift in a corner but a kickdown or a braking
  // downshift.
  cornerG:4,

  // M Sport differential: an electric motor closes a multi-plate lock, 0 to
  // 100 percent (diff.locking_range). Lock torque (Nm across the axle
  // halves): on the power `preload` plus `power` of the axle torque; on the
  // overrun `lift` plus `coast` of the engine's drag (game: the lock opens on
  // a lift so the car tightens its line, as ADAC and CAR describe); at most
  // `most`. BMW publishes no control logic.
  diff:{preload:150,lift:40,power:.25,coast:.05,most:900},

  // M Sport brakes. Pedal travel (0–1, a trigger) to deceleration demand:
  // nothing before `jump`, then progressive (travel to the power `curve`,
  // as pedal force grows faster than travel) up to `demand` at `full`
  // travel, past ABS. The parking brake switch pulled while moving faster than
  // `parkSpeed` brakes all four wheels through DSC, building at `eRate`
  // m/s³ to `emergency` m/s². ABS pulses at `absHz`.
  brakes:{demand:13.5,jump:.03,full:.95,curve:1.3,emergency:8,eRate:25,parkSpeed:3/3.6,absHz:12,hillHold:1.5},
};

const E=Z4.engine, B=Z4.gearbox, R=Z4.wheelRadius, M=Z4.mass;
const table=(t,x)=>{
  if(x<=t[0][0])return t[0][1];
  for(let i=1;i<t.length;i++)if(x<=t[i][0]){const [a,p]=t[i-1],[b,q]=t[i];return p+(q-p)*(x-a)/(b-a);}
  return t.at(-1)[1];
};
export const fullTorque=rpm=>table(E.full,rpm)*E.output;
const PEAK=Math.max(...E.full.map(([,t])=>t))*E.output;
const baseTorque=rpm=>Math.min(table(E.base,rpm)*E.output,fullTorque(rpm));
const dragTorque=rpm=>table(E.drag,rpm);
// Overall ratio from engine to wheel for a gear (1–8, −1 reverse).
export const ratio=g=>g>0 ? B.ratios[g-1]*B.final : g<0 ? B.reverse*B.final : 0;
// Engine rpm at road speed u (m/s) in gear g, the converter locked.
export const rpmAt=(u,g)=>Math.abs(u)*ratio(g)/R*60/TAU;
const wheelJ=Z4.wheelInertia/(R*R*M);
const toRpm=60/TAU;

const MODE_INDEX={comfort:0,sport:1,sportplus:2,'sport+':2};
export function modeIndex(value){
  if(typeof value==='number')return clamp(Math.round(value),0,2);
  return MODE_INDEX[String(value).toLowerCase().replace(/[\s_-]/g,'')]??1;
}

export function resetPowertrain(car){
  const keep=car.pt;
  car.pt={
    mode:keep?.mode??1, selector:'D', manual:0, gear:1, shift:null, pending:null, since:9,
    locked:false, rpm:E.idle, boost:0, torque:0, synced:false, limiter:false, fuelCut:false,
    launch:0, launchT:0, parked:false, hold:false, hillHold:0, ebrake:0, abs:0, absPhase:0,
    paddle:0, paddleT:0, prev:{}, dscT:0, forced:false, kick:0, lastA:0, liftT:9, brakeT:9,
    plusHeld:0, reverse:false, backing:false, diff:0, brakeDown:true, restPress:false, foot:0, demand:0, easeT:0, slipT:9, absOpen:false,
  };
}

// Pick the gear for road speed u as D would cruise it, for a car placed on
// the road at speed (tests, resets) without a shift.
function sync(car,u,throttle){
  const P=car.pt;
  P.synced=true; P.foot=clamp(throttle,0,1); P.demand=pedal(P,throttle); P.easeT=0; P.slipT=9;
  if(u<1){P.gear=1;P.locked=false;P.rpm=E.idle;return;}
  // The gear the mode's D (or S) holds at a light pedal.
  const map=sportProgram(P)?Z4.sport:mode(P), a=Math.max(.15,pedal(P,throttle));
  const up=mix(map.up[0],map.up[1],Math.pow(a,1.3)), down=mix(map.down[0],map.down[1],a);
  let g=1;
  while(g<8 && rpmAt(u,g)>up && rpmAt(u,g+1)>down+150)g++;
  P.gear=g;
  P.locked=rpmAt(u,g)>B.lockRpm;
  P.rpm=P.locked?rpmAt(u,g):Math.max(E.idle,rpmAt(u,g));
}

const mode=P=>Z4.modes[P.mode];
const sportProgram=P=>P.selector!=='D' || P.mode===2;

// Once per 120 Hz step, before the tyres: the driver's switches (paddles,
// lever, Driving Experience Control, DSC button, parking brake switch),
// the gearbox's decisions, launch control and the holds. Returns the brake
// demand the parking brake switch adds (m/s²).
export function powertrain(car,dt,c,throttle,brake){
  const P=car.pt, u=car.speed, v=Math.abs(u), mo=mode(P);
  if(!P.synced)sync(car,u,throttle);
  const edge=k=>!!c[k] && !P.prev[k];
  // Paddles (Manual p. 126): right + (shiftUp), left − (shiftDown). In D
  // a pull gives a temporary manual mode; in S the paddles give M. Holding
  // the right paddle and pulling the left returns a temporary manual mode
  // to D at once. Holding the left paddle (0.5 s) drops to the lowest gear
  // the revs allow. The paddle telemetry lasts 150 ms or as long as the
  // paddle is held.
  if(c.shiftUp && edge('shiftDown') && P.selector==='D' && P.manual>0){
    P.manual=0; P.paddle=-1; P.paddleT=.15;
  }else for(const [k,dir] of [['shiftUp',1],['shiftDown',-1]]){
    if(edge(k)){
      P.paddle=dir; P.paddleT=.15;
      if(P.selector==='S')P.selector='M';
      if(P.selector==='D')P.manual=B.paddleTimeout;
      request(car,dir);
    }
  }
  P.paddleT-=dt;
  if(P.paddleT<=0 && !(P.paddle>0?c.shiftUp:c.shiftDown))P.paddle=0;
  P.minusHeld=c.shiftDown && !c.shiftUp ? (P.minusHeld||0)+dt : 0;
  if(P.minusHeld>.5 && !P.shift && !P.pending && !P.reverse){
    const fast=Math.max(Math.abs(car.speed),Math.abs(car.wheelSpeed));
    let k=P.gear;
    while(k>1 && rpmAt(fast,k-1)<=E.limiter-200)k--;
    if(k<P.gear){begin(car,k);P.refused=0;}
    if(P.selector==='D')P.manual=B.paddleTimeout;
  }
  // The selector lever: D ⇄ S (M once a paddle is pulled in S).
  if(edge('gearLever')){P.selector=P.selector==='D'?'S':'D';P.manual=0;}
  // Sport only in play. Ignore legacy mode events even after keyboard sampling.
  // DSC button: a short press toggles DSC and TRACTION (DTC); held for 3 s,
  // DSC OFF; from OFF any press turns DSC back on.
  if(c.dscButton){
    P.dscT+=dt;
    if(P.dscT>=3 && P.dscT-dt<3)car.stability=0;
  }else{
    if(P.prev.dscButton && P.dscT<3){
      // (During an emergency stop the press acts on the player's setting.)
      const from=car.stability??.5;
      car.stability=from>=.75 ? .5 : 1;
      P.forced=false;
    }
    P.dscT=0;
  }
  // Parking brake switch. At rest (under 3 km/h) a pull applies it, a pull
  // with it applied releases it; held while stopping, it applies. Moving,
  // held: DSC's dynamic emergency braking on all four wheels. Pressing the
  // accelerator in gear releases it (drive-away).
  const moving=v>Z4.brakes.parkSpeed;
  if(c.handbrake && moving){
    // rear-drive applies DSC for this stop only. Keep the driver's setting
    // independent so a release or reset cannot overwrite a newer choice.
    P.ebrake=Math.min(Z4.brakes.emergency,P.ebrake+Z4.brakes.eRate*dt);
  }else P.ebrake=0;
  if(!moving){
    if(edge('handbrake'))P.parked=!P.parked;
    else if(c.handbrake)P.parked=true;
  }
  // S held at rest for a quarter second asks for reverse (the game's
  // convention, as DriverInput's own delay).
  P.restT=v<.05 ? (P.restT||0)+dt : 0;
  // Only a brake press that began at rest asks for reverse: the driver
  // pressing S again once stopped (DriverInput lets go of S for 0.32 s after
  // a stop, so a held key does this by itself). A pedal held since the car
  // was placed (the game holding it on the grid) or since it was moving
  // never does: round 8, the grid car reversed to 27 km/h against a full
  // brake held through the countdown.
  if(brake<=.05)P.restPress=false;
  else if(!P.brakeDown && v<1)P.restPress=true; // (at rest or creeping)
  P.brakeDown=brake>.05;
  const reverseAsk=P.restPress && brake>0 && throttle===0 && u<=.05 && P.restT>.25;
  if((throttle>.1 && brake<.05 || reverseAsk) && !c.handbrake){P.parked=false;P.hold=false;P.hillHold=0;}
  // Automatic Hold: stopped on the brakes, the car is held until the
  // accelerator is pressed. Without it, hill hold keeps the brakes on for
  // 1.5 s after the pedal is released on a slope.
  if(!moving && brake>.05 && throttle<.1 && u>=0 && car.autoHold!==false && !reverseAsk)P.hold=true;
  if(car.autoHold===false && P.hold)P.hold=false;
  if(!moving && brake>.05)P.brakeAtRest=true;
  else if(P.brakeAtRest && brake<=.05){P.brakeAtRest=false;if(Math.abs(car.grade||0)>.02 && car.autoHold===false)P.hillHold=Z4.brakes.hillHold;}
  if(P.hillHold>0)P.hillHold=throttle>.2?0:P.hillHold-dt;
  // Reverse: S held at rest (the game's convention) selects R.
  P.reverse=u<-.05 || (reverseAsk && !P.parked && !P.hold && !c.handbrake);
  // A collision can also roll the car backwards with the accelerator down.
  P.backing=P.reverse && (P.backing || brake>throttle);
  // Launch control (Manual p. 127): stopped, DSC in TRACTION, selector S
  // (or M), brake held hard and the accelerator floored: the launch revs
  // set themselves. Release the brake within 3 s: it launches, holding the
  // tyres at their peak until 100 km/h or a lift. Held longer, it gives up
  // until the accelerator is lifted and floored again.
  const held=brake>.5 || P.parked;
  const s=car.stability??.5, ready=s>=.25 && s<.75 && P.selector!=='D';
  if(P.launch===1 && P.launchT>3.2){P.launch=0;P.launchSpent=true;}
  if(throttle<.9)P.launchSpent=false;
  if(v<.3 && held && throttle>.9 && ready && !P.launchSpent){P.launchT+=dt;if(P.launchT>.2)P.launch=1;}
  else if(P.launch===1 && !held && throttle>.9){P.launch=2;P.parked=P.hold=false;}
  else if(P.launch===1 || (P.launch===2 && (throttle<.9 || v>100/3.6 || brake>.05))){P.launch=0;P.launchT=0;}
  else if(!P.launch)P.launchT=0;
  // Timers that read the driver.
  P.liftT=throttle<.05?P.liftT+dt:0;
  P.brakeT=brake>.1?0:P.brakeT+dt;
  if(P.manual>0 && P.selector==='D'){
    // A temporary manual mode times out only in steady driving.
    const ay=Math.abs(u*car.yawRate);
    if(throttle<.9 && ay<3 && brake<.05)P.manual-=dt;
  }
  gearbox(car,dt,throttle,brake);
  // Load-change damping (round 9). BMW's engine management does not hand
  // a pedal step to the driveline at once: the torque rises over a fraction
  // of a second, longest in the low gears and in COMFORT, so the drivetrain
  // does not shunt. `P.foot` is the pedal the engine is answering; driveline
  // takes the lower of it and the throttle after stability control (whose
  // cuts act at once). On a keyboard's W, which is 0 or 1, it is what the
  // driver's foot would do; launch control is not damped.
  // Rocking out of contact, W first brakes the reverse roll. Start
  // the forward pedal ramp when R releases so the car doesn't lurch
  // back into the obstacle. Keep free-space direction changes intact.
  if(P.backing && car.pinGrace>0)throttle=0;
  const rise=P.launch ? 0 : mo.damp*Z4.dampGear[clamp(P.gear,1,8)-1];
  if(throttle>P.foot)P.foot=rise>0 ? Math.min(throttle,P.foot+dt/rise) : throttle;
  else P.foot=Math.max(throttle,P.foot-dt/Z4.dampFall);
  // ABS pulse for sound and effects (set from the brakes in rear-drive.js).
  P.absPhase=(P.absPhase+dt*Z4.brakes.absHz)%1;
  P.prev={shiftUp:c.shiftUp,shiftDown:c.shiftDown,gearLever:c.gearLever,dscButton:c.dscButton,handbrake:c.handbrake};
  return P.ebrake;
}

export function setMode(car,index){
  const P=car.pt;
  const next=modeIndex(index);
  // SPORT+ selects TRACTION (DTC) if DSC was fully on; leaving it restores DSC.
  if(next===2 && P.mode!==2 && (car.stability??.5)>=.75){car.stability=.5;P.forced=true;}
  if(next!==2 && P.mode===2 && P.forced){car.stability=1;P.forced=false;}
  P.mode=next;
}

// A paddle request: shift at once in a manual mode, unless a downshift
// would over-rev.
function request(car,dir){
  const P=car.pt;
  if(P.reverse)return;
  const from=P.shift?P.shift.to:P.gear, to=clamp(from+dir,1,8);
  if(to===from){P.refused=dir;return;}
  // (Judged on the faster of the road and the driven wheels.)
  if(dir<0 && rpmAt(Math.max(Math.abs(car.speed),Math.abs(car.wheelSpeed)),to)>E.limiter-200){P.refused=dir;return;}
  P.refused=0;
  begin(car,to,.03);
}
function begin(car,to,delay=0){
  const P=car.pt;
  if(delay>0){P.pending={to,wait:delay};return;}
  // Launch control shifts as SPORT+ does.
  const mo=P.launch===2 ? Z4.modes[2] : mode(P), from=P.gear, up=to>from;
  const manual=P.selector!=='D'||P.manual>0;
  const dur=(up?mo.shift[0]:mo.shift[1])*(manual&&P.mode===2?.85:1)+.04*Math.max(0,Math.abs(to-from)-1);
  P.shift={from,to,t:0,dur,start:P.rpm};
  P.since=0;
  if(!up)P.kick=0;
}

function gearbox(car,dt,throttle,brake){
  const P=car.pt, u=car.speed, mo=mode(P);
  if(P.pending){P.pending.wait-=dt;if(P.pending.wait<=0){const to=P.pending.to;P.pending=null;begin(car,to);}}
  if(P.shift){
    P.shift.t+=dt;
    if(P.shift.t>=P.shift.dur){P.gear=P.shift.to;P.shift=null;if(P.locked)P.rpm=rpmAt(u,P.gear);}
  }
  P.since+=dt;
  const ask=pedal(P,throttle);
  P.slipT=car.dsc>.05 ? 0 : P.slipT+dt;
  if(ask>=P.demand){P.demand=ask;P.easeT=0;}
  else if(P.slipT<Z4.slipHold)P.demand=Math.max(ask,P.demand-dt/Z4.slipFall);
  else if((P.easeT+=dt)>Z4.demandHold[P.mode])P.demand=Math.max(ask,P.demand-dt/Z4.demandFall[P.mode]);
  if(P.reverse){P.shift=P.pending=null;return;}
  if(P.shift||P.pending)return;
  const g=P.gear, rpm=rpmAt(u,g), a=ask;
  const manual=P.selector==='M' || P.manual>0;
  const gap=P.mode===2?.15:.3;
  if(manual){
    // M: in SPORT and SPORT+ the gear is held on the cut ("the entire
    // display flashes red and the supply of fuel is interrupted", Manual
    // pp. 125, 136); in COMFORT it upshifts itself there. It downshifts
    // before the engine would labour below 1,000 rpm.
    if(g<8 && (P.limiter || rpm>E.limiter-100) && P.mode===0 && P.since>gap)begin(car,g+1);
    else if(g>1 && rpm<1000 && P.since>gap)begin(car,g-1);
    if(P.manual<=0 && P.selector==='D')P.manual=0;
    return;
  }
  if(u<.5){if(g!==1)begin(car,1);return;}
  const S=sportProgram(P), map=S?Z4.sport:mo;
  const up=mix(map.up[0],map.up[1],Math.pow(P.demand,1.3)), down=mix(map.down[0],map.down[1],a);
  // Kickdown: the pedal pressed to the floor picks the lowest gear under
  // the mode's kickdown rpm, up to four gears down, after the reaction time.
  const press=a>.95 && P.lastA<.9;
  P.lastA=a;
  // (In SPORT or SPORT+ with the selector in S, kickdown does not
  // downshift: Manual pp. 124–126.)
  if((press||(a>.95&&P.kick>0)) && !(P.selector==='S' && P.mode>0)){
    let k=g;
    while(k>1 && k>g-4 && rpmAt(u,k-1)<(S?Z4.modes[2].kick:mo.kick))k--;
    if(k<g){begin(car,k,mo.react);P.kick=1;return;}
  }
  if(a<.95)P.kick=0;
  // Hold the gear through a corner in SPORT, SPORT+ and S, and off the
  // throttle in SPORT+ and S.
  const ay=Math.abs(u*car.yawRate);
  const hold=(P.mode>0||S) && ay>Z4.cornerG || S && a<.05 && P.liftT<4;
  // Never under the brakes either: it only shifts back down for the exit.
  if(g<8 && rpm>up && (brake<.05 || rpm>E.limiter-100) && rpmAt(u,g+1)>mix(map.down[0],map.down[1],P.demand)+150 && (!hold || rpm>map.up[1]-50) && P.since>(a<.05 ? Z4.coastGap : gap)){begin(car,g+1);return;}
  // Braking: S and SPORT/SPORT+ in D downshift as the car slows, blipping
  // the throttle to match revs, so the engine is ready on the exit.
  const brakeTo=S?Z4.sport.brakeTo:Z4.dBrakeTo[P.mode];
  if(brake>.1 && g>1 && brakeTo && rpmAt(u,g-1)<brakeTo && P.since>gap){begin(car,g-1);return;}
  if(g>1 && rpm<down && (!hold || rpm<1300) && P.since>gap){
    let k=g-1;
    while(k>1 && rpmAt(u,k)<down)k--;
    begin(car,k);
  }
}

// Pedal travel to torque request through the mode's throttle map.
const pedal=(P,throttle)=>Math.pow(clamp(throttle,0,1),mode(P).throttle);

// Engine torque, Nm, at `rpm` for a request a (0–1). Boost (0–1) is the
// share of the torque above the unboosted curve the turbo can give now.
function engineTorque(P,rpm,a){
  // The pedal asks for a share of the engine's peak torque (torque-based
  // engine management), limited by what the engine can give now.
  const full=fullTorque(rpm), base=baseTorque(rpm), drag=dragTorque(rpm);
  const avail=base+(full-base)*P.boost;
  let t=Math.min(avail,-drag+a*(PEAK+drag));
  P.fuelCut=a<.02 && rpm>E.fuelCut;
  if(!P.fuelCut && a<.02)t=-.5*drag;
  // Idle control holds 700 rpm (with at most 70 Nm).
  if(rpm<E.idle+250)t=Math.max(t,clamp(25+.25*(E.idle-rpm),0,70));
  // Limiter: the fuel is cut at 7,000 rpm and restored 100 rpm below.
  if(rpm>=E.limiter)P.limiter=true; else if(rpm<E.limiter-100)P.limiter=false;
  if(P.limiter)t=Math.min(t,-drag);
  return t;
}
function spool(P,rpm,a,dt){
  const full=fullTorque(rpm), base=baseTorque(rpm);
  // The boost needed for the request, and what the exhaust can make at this rpm.
  let want=full>base ? clamp((a*PEAK-base)/(full-base),0,1) : 0;
  if(P.launch===1)want=Math.max(want,.85);
  want=Math.min(want,clamp((rpm-800)/700,.1,1));
  const tau=want>P.boost ? mix(E.spool[0],E.spool[1],clamp((rpm-1500)/2500,0,1)) : E.dump;
  P.boost+=(want-P.boost)*(1-Math.exp(-dt/tau));
}

// Torque converter: pump and turbine torque for engine and turbine speeds (rpm).
function converter(ne,nt){
  const sr=ne>1 ? nt/ne : 2;
  if(sr<=1){
    const tp=(ne/B.K)**2*clamp((1-sr)/(1-B.coupling),0,1);
    const tr=sr<B.coupling ? mix(B.stallRatio,1,sr/B.coupling) : 1;
    return [tp,tp*tr];
  }
  const tp=-.6*(nt/B.K)**2*clamp((sr-1)/(1-B.coupling),0,1);
  return [tp,tp];
}

// Per tyre substep (h s), before the rear wheels move: the drive force at
// the rear contact patch per unit mass and the driveline inertia the wheels
// carry (mass-normalised), for wheel surface speed w and road speed u.
// `throttle` is the pedal after stability control.
export function driveline(car,w,u,throttle,h,braking){
  const P=car.pt, a=braking ? 0 : pedal(P,Math.min(throttle,P.foot??throttle));
  P.a=a;
  if(P.reverse || P.gear<1){
    // Reverse (rear-drive.js applies its drive): the engine runs at the
    // reverse gear's speed through the converter, which slips more with
    // the pedal, never under idle. Telemetry only.
    P.locked=false;
    reverseEngine(car,u,0,h);
    return {drive:0,inertia:wheelJ};
  }
  const shifting=P.shift, g=shifting ? (shifting.t<shifting.dur/2 ? shifting.from : shifting.to) : P.gear;
  const G=ratio(g), k=G/R; // engine rad/s per wheel m/s
  const nt=Math.max(0,w)*k*toRpm;
  // Converter lock-up: from 1,250 rpm of turbine speed once it has nearly
  // caught the engine, never in a launch; let go below 950 rpm.
  // While ABS works it opens, so the rear tyres need not stop the engine too.
  P.absOpen=braking && !!(P.absOpen || P.abs);
  if(!P.locked && nt>B.lockRpm && nt>.94*P.rpm && !shifting && P.launch!==1 && !(car.held) && !P.absOpen)P.locked=true;
  if(P.locked && (nt<B.unlockRpm || car.held || P.absOpen)){P.locked=false;}
  spool(P,P.locked?nt:P.rpm,a,h);
  const torque=n=>engineTorque(P,n,a)*(P.launch===2 && n<E.limiter ? 1 : 1);
  const eff=B.efficiency;
  if(P.locked && !shifting){
    const t=torque(nt);
    P.torque=t; P.rpm=nt; P.coupled=1;
    return {drive:t*G*(t>0?eff:1/eff)/(R*M),inertia:wheelJ+(E.inertia+B.turbine)*k*k/M};
  }
  if(P.locked && shifting){
    // Clutch-to-clutch shift with the converter locked: the engine swings
    // to the new gear's speed while the clutches carry its torque (part of
    // it on an upshift; next to nothing while a downshift blips).
    const up=shifting.to>shifting.from, p=clamp(shifting.t/shifting.dur,0,1);
    const target=Math.max(0,w)*ratio(shifting.to)/R*toRpm;
    const t=torque(P.rpm);
    P.rpm=Math.min(E.limiter+50,mix(shifting.start,target,p*p*(3-2*p)));
    const fill=up ? (P.launch===2 ? Z4.modes[2] : mode(P)).fill : .85;
    P.torque=t;
    const tt=t*(t>0?fill:.5);
    return {drive:tt*ratio(shifting.to)*(tt>0?eff:1/eff)/(R*M),inertia:wheelJ+B.turbine*k*k/M};
  }
  // Converter open: the engine runs on its own inertia against the pump.
  let t=torque(P.rpm);
  if(P.launch===1){
    // Launch control holds the launch revs against the stalled converter.
    const [tp]=converter(P.rpm,nt);
    t=Math.min(t,tp+.02*(E.launchRpm-P.rpm)*E.inertia/h);
  }
  const [tp,tt]=converter(P.rpm,nt);
  P.torque=t;
  P.rpm=clamp(P.rpm+h*(t-tp)/E.inertia*toRpm,300,E.limiter+200);
  const fill=shifting ? (shifting.to>shifting.from ? mode(P).fill : .85) : 1;
  return {drive:tt*fill*G*(tt>0?eff:1/eff)/(R*M),inertia:wheelJ+B.turbine*k*k/M};
}

// The engine in R (rear-drive.js applies the reverse drive itself) or
// stopped out of gear: it runs at the reverse gear's speed through the
// converter, which slips more as the pedal `a` (0-1, the S key in R) asks
// for more, never under idle. For the cluster and the sound only.
export function reverseEngine(car,u,a,h){
  const P=car.pt, n=rpmAt(u,-1);
  const target=Math.max(E.idle,n)+1600*clamp(a,0,1)*clamp(1-n/2500,0,1);
  P.rpm+=(target-P.rpm)*(1-Math.exp(-h/.12));
  P.torque=Math.round(120*clamp(a,0,1));
  P.boost+=(0-P.boost)*(1-Math.exp(-h/E.dump));
  P.fuelCut=false; P.a=clamp(a,0,1);
}

// M Sport differential: yaw moment per unit mass (m²/s², towards positive
// yaw rate when positive). The lock carries torque from the faster rear
// wheel to the slower. Gripping, the outside wheel is faster: it resists the
// turn (stability, on the power and on a lift). With the inside wheel
// spinning faster (a power slide) it pushes the tail round and holds the
// slide steady instead of letting the inside wheel flare.
export function diffMoment(car,w,u,drive,ay){
  const D=Z4.diff, r=car.yawRate, axle=Math.abs(drive)*R*M; // Nm at the axle
  if(!D.most || Math.abs(u)<2){car.pt.diff=0;return 0;}
  const lock=Math.min(D.most,drive>=0 ? D.preload+D.power*axle : D.lift+D.coast*axle);
  // Relative speed across the lock, inside wheel minus outside (m/s): the
  // car's turning, against the extra spin of the lighter inside wheel.
  const t=Z4.track[1], share=clamp(2*Math.abs(ay)*Z4.cgHeight*.5/(9.81*t),0,.9);
  const rel=Math.max(0,w-u)*2*share-Math.abs(r)*t;
  const dir=clamp(rel/.3,-1,1);
  const m=Math.sign(r)*dir*lock/R*t/2/M;
  car.pt.diff=lock/D.most*Math.sign(dir);
  return m;
}

// Rear grip under power in a corner (a factor on the axle's longitudinal
// grip while driving). Body roll moves load from the inside rear tyre to
// the outside one (`ay` m/s², half the roll stiffness at the rear), but the
// differential splits the drive torque equally except for what its lock
// carries: the light inside wheel runs out of grip first and spins. The
// single-track axle would otherwise share the drive in proportion to load.
// The same holds for the engine's drag on a lift (the lock is nearly open
// on the overrun), not for the brakes, which ABS meters wheel by wheel.
// No effect in a straight line, so launch traction is the tyres' own.
export function driveShare(drive,ay){
  const D=Z4.diff, axle=Math.abs(drive)*R*M;
  const transfer=clamp(2*Math.abs(ay)*Z4.cgHeight*.5/(9.81*Z4.track[1]),0,.9);
  const bias=axle>1 ? clamp(Math.min(D.most,drive>0 ? D.preload+D.power*axle : D.lift+D.coast*axle)/axle,0,1) : 1;
  return 1-transfer*(1-bias);
}

// Brake pedal travel to deceleration demand, m/s².
export const brakeDemand=p=>Z4.brakes.demand*Math.pow(clamp((p-Z4.brakes.jump)/(Z4.brakes.full-Z4.brakes.jump),0,1),Z4.brakes.curve);

// What the cluster, sound and effects read (pose()).
export function cluster(car){
  const P=car.pt;
  const label=P.reverse ? 'R' : P.selector==='M' ? 'M'+P.gear : P.manual>0 ? 'M'+P.gear : (P.selector==='S' ? 'S' : 'D')+P.gear;
  return {gear:P.reverse?-1:P.gear,gearLabel:label,selector:P.selector,manual:P.selector==='M'||P.manual>0,
    rpm:Math.round(clamp(P.rpm,300,7200)),boost:+P.boost.toFixed(3),engineTorque:Math.round(P.torque||0),
    driveMode:Z4.modes[P.mode].name,dscMode:P.ebrake>0?'DSC':dscName(car),exhaust:Z4.modes[P.mode].exhaust,
    shifting:P.shift?clamp(P.shift.t/P.shift.dur,.001,1):0,shiftFrom:P.shift?P.shift.from:0,shiftTo:P.shift?P.shift.to:0,
    limiter:P.limiter,fuelCut:!!P.fuelCut,pedal:+(P.a||0).toFixed(3),converterLocked:!!P.locked,
    launch:['','armed','active'][P.launch],abs:P.abs,absPulse:P.abs>0&&P.absPhase<.5,
    // Shift lights: only in SPORT or SPORT+ with the selector in M/S
    // (Manual pp. 130–143), 0 to 1 from 5,500 rpm to the cut.
    shiftLights:P.mode>0 && (P.selector!=='D'||P.manual>0) ? +clamp((P.rpm-5500)/1400,0,1).toFixed(2) : 0,
    parkBrake:P.parked,autoHold:P.hold,emergencyBrake:P.ebrake>0,dscForSwitch:P.ebrake>0 && dscName(car)!=='DSC',paddle:P.paddle,shiftRefused:P.refused||0,
    diffLock:+(P.diff||0).toFixed(2)};
}
export const dscName=car=>{const s=car.stability??.5;return s>=.75?'DSC':s>=.25?'TRACTION':'DSC OFF';};
