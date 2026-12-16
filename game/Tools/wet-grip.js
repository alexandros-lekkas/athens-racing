// Wet grip (weather lane): the one place the weather reaches the tyres.
//
// `car.weather` is the Tools/weather.js preset (play.js sets it when the
// weather changes; absent means dry). Rain and Storm have `wet: 1` and
// `puddles` 0.7 and 1. Each fixed step browser-drive.js calls `wetStep`
// before the gearbox, steering, DSC and tyres. Dry, `car.wet` is unset;
// wet, it holds what they read:
//  mu        the wet road's friction over the dry road's. DSC's yaw
//            ceilings, the steering's lock for a full input and the load
//            shift under braking follow it (rear-drive.js).
//  grip      [front, rear] axle grip factor: mu times the mean puddle loss
//            of the axle's two wheels (rear-drive.js).
//  wheel     each wheel's puddle loss alone (front left, front right, rear
//            left, rear right; left is negative offset), and
//  decel     the water's drag (m/s²) and
//  moment    its yaw moment (m²/s², towards positive offset), which
//            rear-drive.js applies in its sub-steps through its one split
//            path (splitMoment): uneven braking and driving force and the
//            drag together, which DSC holds back by `tune.dsc.split` (none at
//            Off, half at TRACTION, most On).
//  kick      the most drive (m/s² at the rear wheels) the engine may put
//            down (rear-drive.js): what the rears have left beside the
//            cornering force, plus a margin (`kickLimit`).
//  puddle    deepest standing water under a wheel, 0 to 1, and
//  aquaplane how far a wheel is aquaplaning, 0 to 1: none below 86 km/h
//            (spray, tyre hiss and effects read both through pose()).
// The contact world's own `ride.grip` stays the ground's alone.
//
// Puddles lie in low spots of the timed course on near-straight road, never
// in a braking zone or on the line of a fast corner: across one wheel track
// in the sags and along the gutter of flat stretches. `puddleZones` lists
// them and `puddleUniforms` packs them for the wet-road shader. A test can
// set `car.puddles` to its own list.
import {Z4} from './z4.js';
import {tune} from './rear-drive.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
const tau=2*Math.PI, wrap=x=>x-tau*Math.round(x/tau);

export const WET={
  G:9.81,
  // Wet over dry peak friction, both axles, longitudinal and lateral: a
  // performance tyre on wet asphalt keeps about three quarters of its grip.
  mu:.75,
  // Aquaplaning: none below onset[0] m/s (86 km/h), full from onset[1]
  // (108 km/h). A fully aquaplaning wheel in the deepest water keeps `keep`
  // of its wet grip: a real tyre riding on water keeps next to none, but
  // the game keeps 40% (a deliberate moderation) so one wheel's puddle is a
  // tug the driver can catch, not a spin. Below the onset standing water
  // costs only `soak`.
  onset:[24,30], keep:.4, soak:.08,
  // Water drag per wheel in the deepest puddle, m/s² (front, rear: the
  // rears run in the fronts' wake), with the square of speed up to
  // `dragSpeed` m/s; faster, the tyre rides up on the water and the drag
  // holds there.
  drag:[1.6,.7], dragSpeed:30,
  // The wet throttle map (kickLimit): the drive at the rear wheels is held
  // to `over` times what the rears have left beside the cornering force,
  // in every gear. Unheld, a kickdown or a downshift mid-bend doubled the
  // drive and snapped the tail out at the last bit of pedal; held, slip
  // grows with the pedal and the cornering load, and DSC OFF still slides.
  // The road's cornering demand counts up to `ceiling` of the rears' grip,
  // so the hold never becomes a speed limit near the limit.
  over:1.5, overOff:2.5, ceiling:.8,
  // Placement. A sag (a knot no higher than any within `reach` m), where
  // the road turns less than 1/`radius` per metre over ±`straight` m and no
  // bend is tighter than `bend` m radius from `behind` m back to `ahead` m on
  // (no puddle in a braking zone or a corner's exit). At most `count`
  // puddles at full `puddles`, `spacing` m apart; from `stormFrom` puddles
  // up, gutter puddles in the shallower dips too (low within `stormReach`
  // m, `stormSpacing` m from any other),
  // from `grid` m past the grid to `finish` m short of the finish. A sag
  // deeper than `deep` m holds a lane puddle across one wheel track,
  // `laneDepth` deep at full puddles; shallower, a gutter puddle against the
  // edge. [length, half width, inset from the edge].
  reach:30, radius:900, straight:50, bend:200, ahead:250, behind:150,
  count:12, spacing:220, stormReach:10, stormSpacing:60, stormFrom:.85, grid:300, finish:50, deep:.06, laneDepth:.65,
  lane:[16,.9,2.2], gutter:[12,.8,.8],
  feather:.3,          // share of a puddle's length and width over which it deepens
  most:12,             // puddles puddleUniforms packs
};

// Wheel positions from the centre of mass (forward, right), first use.
let hubs=null;
const wheelsAt=()=>hubs||=[[Z4.cgFront,-Z4.track[0]/2],[Z4.cgFront,Z4.track[0]/2],
  [Z4.cgFront-Z4.wheelbase,-Z4.track[1]/2],[Z4.cgFront-Z4.wheelbase,Z4.track[1]/2]];

// The wet road's friction over the dry road's for a weather preset.
export const wetMu=w=>1-(1-WET.mu)*clamp(+(w?.wet)||0,0,1);

// Which side of the road a puddle at station s lies on: -1 or 1, from an
// integer hash of the whole metre (the same in a shader:
// ((uint(round(s)) * 2654435761u) >> 15) & 1u).
export const puddleSide=s=>(Math.imul(Math.round(s),2654435761)>>>15)&1 ? 1 : -1;

// Half width of the road at station s: the contact world's, else the
// course's, else the bare slice's (browser-drive.js).
function halfWidth(drive,s){
  const W=drive.world;
  if(W?.W)return W.W[W.index(s)];
  if(drive.courseWidth)return drive.courseWidth(s);
  return 6.74+clamp(1-s/54,0,1);
}

// The course's puddles under weather `w` (deterministic: the same course and
// weather always give the same list), each {s, u, len, half, depth}: centre
// station and offset (m), length and half width (m), depth 0 to 1. The
// timed range is `drive.startS` to `drive.finishS` (play.js), else the route.
export function puddleZones(drive,w){
  const amount=clamp(+(w?.puddles)||0,0,1), k=drive.knots, n=k?.length;
  if(!(amount>0) || !n)return [];
  const from=(drive.startS??8)+WET.grid, to=(drive.finishS??drive.length)-WET.finish;
  // One pass: tight bends at each knot (over a 10 m chord), as running
  // counts, so any window of the route is two lookups.
  const tight=new Int32Array(n+1);
  for(let i=0,j0=0,j1=0;i<n;i++){
    const s=k[i].s;
    while(k[j0].s<s-5 && j0<i)j0++;
    while(j1<n-1 && k[j1+1].s<=s+5)j1++;
    const chord=k[j1].s-k[j0].s;
    tight[i+1]=tight[i]+(chord>0 && Math.abs(wrap(k[j1].yaw-k[j0].yaw))*WET.bend>chord ? 1 : 0);
  }
  const index=s=>{let lo=0,hi=n;while(lo<hi){const m=(lo+hi)>>1;if(k[m].s<s)lo=m+1;else hi=m;}return lo;};
  // Low spots: knots no higher than any within `reach` m, on near-straight
  // road with no tight bend near, and how deep their sag is.
  const lows=reach=>{
    const found=[];
    for(let i=0,lo=0,hi=0;i<n;i++){
      const p=k[i];
      while(k[lo].s<p.s-reach)lo++;
      while(hi<n-1 && k[hi+1].s<=p.s+reach)hi++;
      if(p.s<from || p.s>to)continue;
      let low=true;
      for(let j=lo;j<=hi && low;j++)if(k[j].z<p.z)low=false;
      if(!low)continue;
      if(tight[index(p.s+WET.ahead+5)]-tight[index(p.s-WET.behind-5)]>0)continue;
      const a=drive.at(p.s-WET.straight), b=drive.at(p.s+WET.straight);
      if(Math.abs(wrap(b.yaw-a.yaw))*WET.radius>2*WET.straight)continue;
      found.push({s:p.s,sag:Math.max(0,(drive.at(p.s-WET.reach).z+drive.at(p.s+WET.reach).z)/2-p.z)});
    }
    // Deepest first.
    return found.sort((a,b)=>b.sag-a.sag || a.s-b.s);
  };
  const picked=[], most=Math.round(WET.count*amount);
  const pick=(found,spacing,tier)=>{
    for(const f of found){
      if(picked.length>=most)break;
      if(picked.some(p=>Math.abs(p.s-f.s)<spacing))continue;
      picked.push({...f,tier});
    }
  };
  pick(lows(WET.reach),WET.spacing,0);
  // A Storm floods shallower dips too: gutter puddles between them.
  if(amount>=WET.stormFrom)pick(lows(WET.stormReach),WET.stormSpacing,1);
  picked.sort((a,b)=>a.s-b.s);
  return picked.map(({s,sag,tier})=>{
    const lane=!tier && sag>=WET.deep, [len,half,inset]=lane ? WET.lane : WET.gutter;
    const depth=lane ? WET.laneDepth*amount : amount*mix(.6,1,clamp(sag/.15,0,1));
    return {s,u:puddleSide(s)*(halfWidth(drive,s)-inset),len,half,depth};
  });
}

// Standing water at station s, offset u: 0 dry to 1 the deepest.
export function puddleDepth(zones,s,u){
  let d=0;
  for(const z of zones){
    if(!(z.len>0 && z.half>0 && z.depth>0))continue;
    const t=Math.abs(s-z.s)/(z.len/2), q=Math.abs(u-z.u)/z.half;
    if(t>=1 || q>=1)continue;
    const e=smooth(clamp((1-t)/WET.feather,0,1))*smooth(clamp((1-q)/WET.feather,0,1));
    d=Math.max(d,z.depth*e);
  }
  return d;
}

// The road shader's puddles: WET.most vec4s (s, u, half length, packed),
// unused ones all zero. packed = floor(half width × 100) + depth, so
// half width = floor(w) / 100 and depth = fract(w) (depth below 1). Depth
// at a point is then puddleDepth's: the product of smoothstep(0, feather,
// 1 - |ds| / half length) and smoothstep(0, feather, 1 - |du| / half width).
export function puddleUniforms(zones,out=new Float32Array(4*WET.most)){
  out.fill(0);
  zones.slice(0,WET.most).forEach((z,i)=>{
    if(!(z.len>0 && z.half>0))return;
    out.set([z.s,z.u,z.len/2,Math.floor(z.half*100)+clamp(z.depth,0,.999)],4*i);
  });
  return out;
}

// The most drive (m/s² at the rear wheels) the engine may put down on a wet
// road: `over` times what the rear tyres have left, at their share of the
// load, beside the rear's share of the cornering force. Infinity dry.
export function kickLimit(car){
  const mu=car.wet?.mu;
  if(!mu)return Infinity;
  // The cornering force the road asks for here (its curvature, not the
  // car's yaw: a car already sliding keeps its drive, so DSC OFF is raw).
  const bend=wrap(car.at(car.s+2).yaw-car.at(car.s-2).yaw)/4;
  // The rears' share of the load, more as the car accelerates.
  const share=(Z4.cgFront+tune.height*Math.max(0,car.accel||0)/WET.G)/Z4.wheelbase, peak=tune.rearGrip*mu*WET.G, ay=Math.min(WET.ceiling*peak,car.speed*car.speed*Math.abs(bend));
  // DSC Off (traction 0) lets the rears spin up on a launch or a downshift; TRACTION and On keep the ramp.
  const t=Math.min(1,Math.max(0,car.traction??1)), over=WET.overOff+(WET.over-WET.overOff)*t;
  return over*share*tune.driveGrip*Math.sqrt(peak*peak-ay*ay);
}

// The car's puddles, built once per course, weather preset and road edges.
function zonesFor(car,w){
  if(Array.isArray(car.puddles))return car.puddles;
  const c=car.puddleCache, world=car.world?.W ?? null;
  if(c?.preset===w && c.world===world && c.startS===car.startS && c.finishS===car.finishS && c.knots===car.knots)return c.zones;
  car.puddleCache={preset:w,world,startS:car.startS,finishS:car.finishS,knots:car.knots,zones:puddleZones(car,w)};
  return car.puddleCache.zones;
}

// Once per fixed step, before the gearbox, steering, DSC and tyres
// (browser-drive.js). Dry leaves nothing behind.
export function wetStep(car){
  const w=car.weather;
  if(!(w?.wet>0)){car.wet=undefined;return;}
  const zones=zonesFor(car,w);
  const W=car.wet=car.wetState||={mu:1,grip:[1,1],wheel:new Float64Array(4),decel:0,moment:0,kick:Infinity,puddle:0,aquaplane:0};
  const mu=W.mu=wetMu(w), v=Math.abs(car.speed);
  const aqua=smooth(clamp((v-WET.onset[0])/(WET.onset[1]-WET.onset[0]),0,1));
  const cr=Math.cos(car.relativeYaw), sr=Math.sin(car.relativeYaw);
  const pace=Math.min(1,v/WET.dragSpeed)**2, hub=wheelsAt();
  let deepest=0, decel=0, moment=0;
  for(let i=0;i<4;i++){
    const [lx,ly]=hub[i];
    const d=zones.length ? puddleDepth(zones,car.s+lx*cr-ly*sr,car.offset+lx*sr+ly*cr) : 0;
    W.wheel[i]=1-d*mix(WET.soak,1-WET.keep,aqua);
    deepest=Math.max(deepest,d);
    // A backward drag at (lx, ly) turns the body towards its side.
    const f=d*WET.drag[i<2?0:1]*pace;
    decel+=f;
    moment+=ly*f;
  }
  W.grip[0]=mu*(W.wheel[0]+W.wheel[1])/2;
  W.grip[1]=mu*(W.wheel[2]+W.wheel[3])/2;
  W.puddle=deepest;
  W.aquaplane=deepest*aqua;
  W.decel=decel;
  W.moment=moment*Math.sign(car.speed);
  W.kick=kickLimit(car);
}
