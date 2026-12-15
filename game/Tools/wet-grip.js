// Wet grip (weather lane): the one place the weather reaches the tyres.
//
// `car.weather` is the Tools/weather.js preset (play.js sets it when the
// weather changes; absent means dry). Rain and Storm have `wet: 1` and
// `puddles` 0.7 and 1. Each fixed step browser-drive.js calls `wetStep`
// just before the tyre model, which then reads:
//  car.wetMu      the wet road's friction over the dry road's (1 dry). DSC's
//                 yaw ceilings, its moment caps and the steering's lock for
//                 a full input scale with it (rear-drive.js), so DSC acts in
//                 the wet as it does in the dry.
//  car.wetGrip    [front, rear] axle grip factor: wetMu times the mean
//                 puddle loss of the axle's two wheels (rear-drive.js).
//  car.puddleGrip per wheel puddle loss alone (front left, front right, rear
//                 left, rear right; left is negative offset). The contact
//                 world puts it into `ride.grip`, which only sets the split
//                 braking and driving pulls (ratios), so the wet factor is
//                 never applied twice.
//  car.puddle     deepest standing water under a wheel, 0 to 1, and
//  car.aquaplane  how much of a wheel's grip the water has taken, 0 to 1
//                 (both for spray and tyre hiss through pose()).
// Standing water also drags each wheel (with the square of speed, up to
// where the tyre starts to ride on it); water
// under one side only pulls the car towards it, a yaw the driver catches
// with a little opposite lock and DSC (On, TRACTION) partly brakes away.
//
// Puddles lie in the low spots of the course, on near-straight road only, so
// there is never one across the line of a fast corner: in the sags (across
// one wheel track) and along the gutter of flat stretches. `puddleZones`
// lists them (station, offset, length, half width, depth) so the wet-road
// shader can draw them in the same places. A test can set `car.puddles` to
// its own list.
import {Z4} from './z4.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
const tau=2*Math.PI, wrap=x=>x-tau*Math.round(x/tau);

export const WET={
  // Wet over dry peak friction, both axles, longitudinal and lateral: a
  // performance tyre on wet asphalt keeps about three quarters of its grip.
  mu:.75,
  // Aquaplaning: none below onset[0] m/s (86 km/h), full from onset[1]
  // (108 km/h); a fully aquaplaning wheel in the deepest water keeps `keep`
  // of its wet grip. Below the onset standing water costs only `soak`.
  onset:[24,30], keep:.4, soak:.08,
  // Water drag per wheel in the deepest puddle, m/s² (front, rear: the
  // rears run in the fronts' wake), with the square of speed up to
  // `dragSpeed` m/s; faster, the tyre rides up on the water and the drag
  // holds there. DSC brakes away `hold` of the pull at its strongest (On).
  drag:[1.6,.7], dragSpeed:30, hold:.5,
  // Placement. Sag: a knot lower than every knot within `reach` m. Only
  // where the road turns less than 1/`radius` per metre over ±`straight` m.
  // At most `count` puddles at full `puddles`, `spacing` m apart, from
  // `clear` m past the grid to `clear` m short of the end. A sag deeper than
  // `deep` m holds a lane puddle across one wheel track; shallower, a
  // gutter puddle against the edge. [length, half width, inset from the edge].
  reach:30, radius:1200, straight:50, count:12, spacing:220, clear:150, deep:.06,
  lane:[16,.9,2.2], gutter:[12,.8,.8],
  feather:.3,          // share of a puddle's length and width over which it deepens
};

const hubs=[[Z4.cgFront,-Z4.track[0]/2],[Z4.cgFront,Z4.track[0]/2],
  [Z4.cgFront-Z4.wheelbase,-Z4.track[1]/2],[Z4.cgFront-Z4.wheelbase,Z4.track[1]/2]];

// The wet road's friction over the dry road's for a weather preset.
export const wetMu=w=>1-(1-WET.mu)*clamp(+(w?.wet)||0,0,1);

// Half width of the road at station s: the contact world's, else the
// course's, else the bare slice's (browser-drive.js).
function halfWidth(drive,s){
  const W=drive.world;
  if(W?.W)return W.W[W.index(s)];
  if(drive.courseWidth)return drive.courseWidth(s);
  return 6.74+clamp(1-s/54,0,1);
}

// The course's puddles under weather `w` (deterministic: the same course and
// weather always give the same list).
export function puddleZones(drive,w){
  const amount=clamp(+(w?.puddles)||0,0,1), k=drive.knots;
  if(!(amount>0) || !k?.length)return [];
  const from=(drive.startS??8)+WET.clear, to=drive.length-WET.clear;
  const found=[];
  for(let i=0;i<k.length;i++){
    const p=k[i];
    if(p.s<from || p.s>to)continue;
    let lo=i, hi=i, low=true;
    while(lo>0 && p.s-k[lo-1].s<=WET.reach)lo--;
    while(hi<k.length-1 && k[hi+1].s-p.s<=WET.reach)hi++;
    for(let j=lo;j<=hi && low;j++)if(k[j].z<p.z)low=false;
    if(!low)continue;
    const a=drive.at(p.s-WET.straight), b=drive.at(p.s+WET.straight);
    if(Math.abs(wrap(b.yaw-a.yaw))*WET.radius>2*WET.straight)continue;
    const sag=(drive.at(p.s-WET.reach).z+drive.at(p.s+WET.reach).z)/2-p.z;
    found.push({s:p.s,sag});
  }
  // Deepest first, spaced apart, then in course order.
  found.sort((a,b)=>b.sag-a.sag || a.s-b.s);
  const picked=[], most=Math.round(WET.count*amount);
  for(const f of found){
    if(picked.length>=most)break;
    if(picked.some(p=>Math.abs(p.s-f.s)<WET.spacing))continue;
    picked.push(f);
  }
  picked.sort((a,b)=>a.s-b.s);
  return picked.map(({s,sag})=>{
    // Either side, by a hash of the station: a puddle keeps its side in
    // every weather that has it.
    const side=(Math.sin(s*12.9898)*43758.5453%1+1)%1<.5 ? -1 : 1, [len,half,inset]=sag>=WET.deep ? WET.lane : WET.gutter;
    const depth=amount*mix(.6,1,clamp(sag/.15,0,1));
    return {s,u:side*(halfWidth(drive,s)-inset),len,half,depth};
  });
}

// Standing water at station s, offset u: 0 dry to 1 the deepest.
export function puddleDepth(zones,s,u){
  let d=0;
  for(const z of zones){
    const t=Math.abs(s-z.s)/(z.len/2), q=Math.abs(u-z.u)/z.half;
    if(t>=1 || q>=1)continue;
    const e=smooth(clamp((1-t)/WET.feather,0,1))*smooth(clamp((1-q)/WET.feather,0,1));
    d=Math.max(d,z.depth*e);
  }
  return d;
}

function clear(car){
  car.wetMu=car.wetGrip=car.puddleGrip=undefined;
  car.puddle=car.aquaplane=0;
}

// Once per fixed step, before the tyres (browser-drive.js).
export function wetStep(car,dt){
  const w=car.weather;
  if(!(w?.wet>0)){ if(car.wetMu!==undefined)clear(car); return; }
  const mu=wetMu(w);
  let zones=car.puddles;
  if(!Array.isArray(zones)){
    const key=`${w.puddles}:${car.length}:${car.startS}`;
    if(car.puddleCache?.key!==key)car.puddleCache={key,zones:puddleZones(car,w)};
    zones=car.puddleCache.zones;
  }
  const grip=car.puddleGrip||=new Float64Array(4), wg=car.wetGrip||=[1,1];
  const u=car.speed, v=Math.abs(u);
  const aqua=smooth(clamp((v-WET.onset[0])/(WET.onset[1]-WET.onset[0]),0,1));
  const cr=Math.cos(car.relativeYaw), sr=Math.sin(car.relativeYaw);
  const pace=Math.min(1,v/WET.dragSpeed)**2;
  let deepest=0, lost=0, decel=0, moment=0;
  for(let i=0;i<4;i++){
    const [lx,ly]=hubs[i];
    const d=zones.length ? puddleDepth(zones,car.s+lx*cr-ly*sr,car.offset+lx*sr+ly*cr) : 0;
    const loss=d*mix(WET.soak,1-WET.keep,aqua);
    grip[i]=1-loss;
    deepest=Math.max(deepest,d);
    lost=Math.max(lost,loss);
    // A backward drag at (lx, ly) turns the body towards its side.
    const f=d*WET.drag[i<2?0:1]*pace;
    decel+=f;
    moment+=ly*f;
  }
  wg[0]=mu*(grip[0]+grip[1])/2;
  wg[1]=mu*(grip[2]+grip[3])/2;
  car.wetMu=mu;
  car.puddle=deepest;
  car.aquaplane=lost;
  if(decel>0 && v>.5){
    const take=Math.min(v,decel*dt)*Math.sign(u);
    car.speed-=take; car.wheelSpeed-=take;
    car.yawRate+=moment*(1-WET.hold*(car.splitHold||0)/.9)/Z4.yawInertia*dt*Math.sign(u);
  }
}
