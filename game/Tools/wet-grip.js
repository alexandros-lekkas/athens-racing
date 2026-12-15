// Wet grip (weather lane): the one place the weather reaches the tyres.
//
// `car.weather` is the Tools/weather.js preset (play.js sets it when the
// weather changes; absent means dry). Rain and Storm have `wet: 1` and
// `puddles` 0.7 and 1. Each fixed step browser-drive.js calls `wetStep`
// before the gearbox, steering, DSC and tyres, which then read:
//  car.wetMu       the wet road's friction over the dry road's (unset dry).
//                  DSC's yaw ceilings, the steering's lock
//                  for a full input, the load shift under braking
//                  (rear-drive.js) and kickdown in a bend (z4.js) follow it.
//  car.wetGrip     [front, rear] axle grip factor: wetMu times the mean
//                  puddle loss of the axle's two wheels (rear-drive.js).
//  car.puddleGrip  each wheel's puddle loss alone (front left, front right,
//                  rear left, rear right; left is negative offset), and
//  car.waterDecel  the water's drag (m/s²) and
//  car.waterMoment its yaw moment (m²/s², towards positive offset), which
//                  rear-drive.js applies in its sub-steps through its one
//                  split path (splitMoment): uneven braking and driving force
//                  and the drag together, which DSC holds back by
//                  `tune.dsc.split` (none at Off, half at TRACTION, most On).
//  car.puddle      deepest standing water under a wheel, 0 to 1, and
//  car.aquaplane   how far a wheel is aquaplaning, 0 to 1: none below 86 km/h
//                  (for spray, tyre hiss and effects through pose()).
// The contact world's own `ride.grip` stays the ground's alone.
//
// Puddles lie in low spots of the timed course on near-straight road, never
// in a braking zone or on the line of a fast corner: across one wheel track
// in the sags and along the gutter of flat stretches. `puddleZones` lists
// them and `puddleUniforms` packs them for the wet-road shader. A test can
// set `car.puddles` to its own list.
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
  // holds there.
  drag:[1.6,.7], dragSpeed:30,
  // Placement. A sag (a knot no higher than any within `reach` m), where
  // the road turns less than 1/`radius` per metre over ±`straight` m and no
  // bend is tighter than `bend` m radius from `behind` m back to `ahead` m on
  // (no puddle in a braking zone or a corner's exit). At most `count` puddles at
  // full `puddles`, `spacing` m apart, from `grid` m past the grid to
  // `finish` m short of the finish. A sag deeper than `deep` m holds a lane
  // puddle across one wheel track (no deeper than `laneDepth`); shallower, a
  // gutter puddle against the edge. [length, half width, inset from the edge].
  reach:30, radius:900, straight:50, bend:200, ahead:250, behind:150,
  count:12, spacing:220, grid:300, finish:50, deep:.06, laneDepth:.65,
  lane:[16,.9,2.2], gutter:[12,.8,.8],
  feather:.3,          // share of a puddle's length and width over which it deepens
  most:12,             // puddles puddleUniforms packs
};

const hubs=[[Z4.cgFront,-Z4.track[0]/2],[Z4.cgFront,Z4.track[0]/2],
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
  const amount=clamp(+(w?.puddles)||0,0,1), k=drive.knots;
  if(!(amount>0) || !k?.length)return [];
  const from=(drive.startS??8)+WET.grid, to=(drive.finishS??drive.length)-WET.finish;
  const tight=s=>Math.abs(wrap(drive.at(s+5).yaw-drive.at(s-5).yaw))*WET.bend>10;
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
    let near=false;
    for(let x=-WET.behind;x<=WET.ahead && !near;x+=5)near=tight(p.s+x);
    if(near)continue;
    const sag=Math.max(0,(drive.at(p.s-WET.reach).z+drive.at(p.s+WET.reach).z)/2-p.z);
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
    const lane=sag>=WET.deep, [len,half,inset]=lane ? WET.lane : WET.gutter;
    const depth=Math.min(lane ? WET.laneDepth : 1,amount*mix(.6,1,clamp(sag/.15,0,1)));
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

const DRY=['wetMu','wetGrip','puddleGrip','waterDecel','waterMoment'];

// Once per fixed step, before the gearbox, steering, DSC and tyres
// (browser-drive.js). Dry leaves nothing behind.
export function wetStep(car){
  const w=car.weather;
  if(!(w?.wet>0)){
    if(car.wetMu!==undefined){for(const k of DRY)car[k]=undefined;car.puddle=car.aquaplane=0;}
    return;
  }
  const mu=wetMu(w);
  let zones=car.puddles;
  if(!Array.isArray(zones)){
    const key=`${w.puddles}:${car.length}:${car.startS}:${car.finishS}:${!!car.world?.W}`;
    if(car.puddleCache?.key!==key)car.puddleCache={key,zones:puddleZones(car,w)};
    zones=car.puddleCache.zones;
  }
  const grip=car.puddleGrip||=new Float64Array(4), wg=car.wetGrip||=[1,1];
  const v=Math.abs(car.speed);
  const aqua=smooth(clamp((v-WET.onset[0])/(WET.onset[1]-WET.onset[0]),0,1));
  const cr=Math.cos(car.relativeYaw), sr=Math.sin(car.relativeYaw);
  const pace=Math.min(1,v/WET.dragSpeed)**2;
  let deepest=0, decel=0, moment=0;
  for(let i=0;i<4;i++){
    const [lx,ly]=hubs[i];
    const d=zones.length ? puddleDepth(zones,car.s+lx*cr-ly*sr,car.offset+lx*sr+ly*cr) : 0;
    grip[i]=1-d*mix(WET.soak,1-WET.keep,aqua);
    deepest=Math.max(deepest,d);
    // A backward drag at (lx, ly) turns the body towards its side.
    const f=d*WET.drag[i<2?0:1]*pace;
    decel+=f;
    moment+=ly*f;
  }
  wg[0]=mu*(grip[0]+grip[1])/2;
  wg[1]=mu*(grip[2]+grip[3])/2;
  car.wetMu=mu;
  car.puddle=deepest;
  car.aquaplane=deepest*aqua;
  car.waterDecel=decel;
  car.waterMoment=moment*Math.sign(car.speed);
}
