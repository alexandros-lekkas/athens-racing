// The solid world under and around the car: kerbs and surfaces each wheel
// feels, a sprung body over four corners, guard rails and banks, and rigid
// things that are hit (poles, trees, walls, parked cars, shelters) or knocked
// down (sign posts, bollards, bins, cones, shrubs, café furniture, fence
// panels, lamp posts when hit hard).
//
// Coordinates are the route's: x, y horizontal (Three x, z), z up (Three y).
// The car stays in road coordinates in Tools/browser-drive.js (station s,
// offset, relativeYaw); this module works on its world pose and hands back
// impulses (speed, lateral, yawRate) and position corrections (s, offset).
//
// Built once by Tools/colliders.js from what the world modules place, or by
// hand in Tests/contact.mjs. Nothing here allocates per simulation step.
import {tune} from './rear-drive.js';
import {Z4} from './z4.js';

const G=9.81;
// A jump larger than one step can penetrate is an end face, not a ramp.
const END_STEP=.6;
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const wrap=x=>x-2*Math.PI*Math.round(x/(2*Math.PI));

// The Z4 M40i (G29): the drive model's mass (Tools/z4.js: 1,585 kg measured
// with a full tank plus a 75 kg driver), 4.324 m by 1.864 m on a 2.47 m
// wheelbase. Body box about the centre of mass (front axle 1.265 m ahead of
// it): bumper 0.815 m past the front axle, 1.035 m behind the rear.
export const CAR={mass:Z4.mass,front:2.08,rear:-2.245,half:.932,
  hubs:[[1.265,-.804],[1.265,.804],[-1.205,-.804],[-1.205,.804]],
  tyre:.335,patch:.12,
  // Body: corner rate and damping (per corner, N/m and N·s/m), pitch and
  // roll inertia over mass (m²), travel to the bump stops (m).
  spring:31000,damper:2900,pitchInertia:1.25,rollInertia:.36,travel:.075};

// What things are. mass kg; breakJ: impulse (N·s) that snaps or uproots it,
// Infinity for things that do not give way; e: restitution; mu: friction of
// the body sliding along it; fall: how the debris goes (see Tools/debris.js);
// sound: the kind the effects and sound lanes get in pose().impact.
export const KINDS={
  sign:      {mass:22, breakJ:260,  e:.05,mu:.35,fall:'post',   sound:'post'},
  chevron:   {mass:18, breakJ:220,  e:.05,mu:.35,fall:'post',   sound:'post'},
  delineator:{mass:4,  breakJ:25,   e:.05,mu:.3, fall:'post',   sound:'post'},
  kmpost:    {mass:30, breakJ:300,  e:.05,mu:.35,fall:'post',   sound:'post'},
  busstop:   {mass:28, breakJ:320,  e:.05,mu:.35,fall:'post',   sound:'post'},
  bollard:   {mass:35, breakJ:2600, e:.06,mu:.35,fall:'snap',   sound:'bollard'},
  cone:      {mass:3,  breakJ:0,    e:.2, mu:.3, fall:'fly',    sound:'bollard'},
  bin:       {mass:14, breakJ:60,   e:.15,mu:.3, fall:'fly',    sound:'bollard'},
  bench:     {mass:55, breakJ:700,  e:.08,mu:.35,fall:'fly',    sound:'bollard'},
  chair:     {mass:5,  breakJ:0,    e:.2, mu:.3, fall:'fly',    sound:'bollard'},
  table:     {mass:14, breakJ:20,   e:.2, mu:.3, fall:'fly',    sound:'bollard'},
  umbrella:  {mass:12, breakJ:40,   e:.05,mu:.3, fall:'post',   sound:'post'},
  fence:     {mass:30, breakJ:380,  e:.05,mu:.4, fall:'panel',  sound:'post'},
  shrub:     {mass:25, breakJ:90,   e:.02,mu:.5, fall:'flatten',sound:'tree'},
  smalltree: {mass:140,breakJ:2400, e:.03,mu:.5, fall:'tree',   sound:'tree'},
  lamp:      {mass:190,breakJ:14000,e:.04,mu:.35,fall:'lamp',   sound:'post'},
  signal:    {mass:260,breakJ:16000,e:.04,mu:.35,fall:'lamp',   sound:'post'},
  shelter:   {mass:380,breakJ:6500, e:.04,mu:.4, fall:'glass',  sound:'glass'},
  awning:    {mass:40, breakJ:300,  e:.03,mu:.4, fall:'panel',  sound:'glass'},
  pole:      {mass:400,breakJ:24000,e:.04,mu:.35,fall:'lamp',   sound:'post'},
  // Rigid: a car meeting one of these crumples and stays (round 2: no
  // bounce-back). Restitution is the crumple zone's, a few per cent.
  tree:      {mass:Infinity,breakJ:Infinity,e:.03,mu:.5,sound:'tree'},
  // Effective mass for the parked fleet, paired with locked-wheel drag
  // in slide(). A tuning assumption, not measured vehicle data.
  car:       {mass:1650,breakJ:Infinity,e:.1,mu:.3,dynamic:true,sound:'car'},
  kiosk:     {mass:Infinity,breakJ:Infinity,e:.04,mu:.45,sound:'wall'},
  wall:      {mass:Infinity,breakJ:Infinity,e:.03,mu:.5,sound:'wall'},
  building:  {mass:Infinity,breakJ:Infinity,e:.03,mu:.5,sound:'wall'},
  rock:      {mass:Infinity,breakJ:Infinity,e:.03,mu:.6,sound:'wall'},
  // Freestanding filled modules slide and rotate, unlike concrete dividers.
  waterBarrier:{mass:430,breakJ:Infinity,e:.015,mu:.55,dynamic:true,sound:'wall'},
  rail:      {mass:Infinity,breakJ:Infinity,e:.06,mu:.27,sound:'wall'},
  barrier:   {mass:Infinity,breakJ:Infinity,e:.02,mu:.45,sound:'wall'},
};
// The side boundaries (Tools/colliders.js limit and limitKind): guard rail,
// bank, wall, sea wall. Restitution near zero normal to the surface (a
// steel rail gives and does not spring back; an earth bank or a wall takes
// the crumple), Coulomb friction along it, so the speed a hit takes grows
// with the angle and a car leaning on one scrapes to a stop.
export const EDGES=[
  {name:'bank',   e:.04,mu:.32, sound:'wall'},
  {name:'rail',   e:.15,  mu:.45,sound:'wall'},
  {name:'wall',   e:.03,mu:.5, sound:'wall'},
  {name:'seawall',e:.03,mu:.5, sound:'wall'},
];
// Distinguish an opening wide enough to admit the car from a stepped
// bank. A corner can clip just part of the end on a glancing pass.
const END_WIDTH=2*CAR.half;
const END_FACE={name:'wall',e:0,mu:0,sound:'wall'};
const KIND_NAMES=Object.keys(KINDS);
// How high a flying car must be over the foot of each to clear it, metres (typical heights, not
// measured per body). What is not listed is never cleared: houses, rock faces, trees, lamps, poles.
const TOP={sign:2.2,chevron:1.6,delineator:.9,kmpost:1,busstop:2.5,bollard:.9,cone:.5,bin:1,bench:.8,chair:.9,table:.8,umbrella:2.5,
  fence:1.2,shrub:1.2,car:1.5,wall:1.5,waterBarrier:1,rail:.8,barrier:.9};
export const SOUND={kerb:'kerb',rail:'wall',bank:'wall',seawall:'wall'};

// Surfaces beyond the kerb: grip against asphalt, and rolling drag (m/s² per wheel on it).
export const SURFACES=[
  {name:'asphalt',grip:1,drag:0},
  {name:'kerb',grip:.93,drag:0},
  {name:'paving',grip:.86,drag:.05},
  {name:'gravel',grip:.66,drag:.35},
  {name:'sand',grip:.48,drag:.9},
  {name:'grass',grip:.58,drag:.25},
];
// A hit that changes the struck point's speed by more than this (m/s) is a
// hard one: counted (the engine cut armed for Tools/trial.js), charged.
const HARD=2.5;
// A rotating car briefly clears the rail between front and rear strikes.
// At the slice head the gap reaches 9 cm. Re-arm on a clear exit or
// after a quarter second without touching, even if still close alongside.
const EDGE_CLEAR=.15, EDGE_QUIET=.25;
const EDGE_KIND={bank:1,rail:1,wall:0,seawall:1};
// One rule for what a hit costs the clock (driving review 4: the charge
// must grow with the crash): the energy it took, (km/h taken / `per`)²
// seconds, at most `most`; an edge episode's first `free` km/h is a kiss.
// 30 km/h taken costs 1.3 s, 60 km/h 5.3 s, 100 km/h 14.8 s.
export const CHARGE={per:26,most:20,free:4,floor:8};
export const crashCharge=kmh=>kmh>CHARGE.floor?Math.min(CHARGE.most,(kmh/CHARGE.per)**2):0;
// A hard hit takes time: the car crushes against what it struck and stops over
// that depth, about a tenth of a second, instead of in one step. The push per kg
// (m/s²) at a depth of crush: `base`, then `rate` per metre up to the `knee`, where
// engine and wheels meet the wall, `hard` per metre beyond.
// Set on published tests (Tests/crash-motion.mjs): 56 km/h into a rigid wall peaks near
// 29 g over about 120 ms, 193 km/h stops in 60 to 68 ms with up to 400 g.
// A trunk or pole meets less of the front (`narrow`) and goes deeper before the
// engine; a flank is stiffer per metre (`side`). What snaps holds with `snap` until
// its impulse is spent. `from`: closing speed (m/s) from which a hit is spread.
export const CRUSH={base:80,rate:310,knee:.68,hard:4200,narrow:.85,narrowKnee:.72,side:.9,snap:420,from:2.5,
  // The spring back: a share of the closing speed, at most `springMost` m/s.
  spring:.14,springMost:2.2,
  // The crushed face holds against turning: half its loaded width (m).
  hold:.12,spin:5.5,
  // A crushed end stays in its dent up to `rest` m (ends, flanks); more is given back at `back` m/s.
  rest:[.6,.6,.22,.22],back:1.2,most:[1.6,1.5,.5,.5]};
export function crushPush(depth,narrow){
  const C=CRUSH,knee=narrow?C.narrowKnee:C.knee;
  return (C.base+C.rate*Math.min(depth,knee))*(narrow?C.narrow:1)+C.hard*Math.max(0,depth-knee);
}
// World marks for Tools/debris.js (ContactWorld.marks).
export const MARK={scrape:1,railScrape:2,dirt:3,railDent:4,kerb:5,skid:6,stain:7,chip:8};
const SURFACE_INDEX=Object.fromEntries(SURFACES.map((s,i)=>[s.name,i]));
const BUCKET=4;

// Low rolled edges up to 55 mm are traversable. A wheel climbs a taller step if
// it meets the face at more than `angle[0] + angle[1]·h` rad, or with more
// than `speed`·√(2gh) m/s into it; slower, at a shallower angle, the tyre's
// shoulder rides along the face. Above `impact` m/s into a full kerb
// (`full` m or more) it is a hit, not a climb.
// Round 2 (driving review 4): at road speed (over `road` m/s) a tyre moving
// into the face faster than `into` m/s climbs it; only at parking speeds
// does the shoulder ride along the face. The face and a climb turn the car
// by at most `spin` rad/s (a kerb is not a wall), and each gives the
// steering a `kick` for `kickTime` s.
export const KERB={angle:[.07,.9],speed:1.25,impact:7,full:.08,park:[3,.3],road:2.5,into:.3,tall:.21,
  spin:.1,kick:.006,kickTime:.18,joint:1,
  // Speed a climb costs: this share of the corner's speed into the face
  // through the tyre's geometry, and forward drag over the step.
  normalLoss:.8,rollLoss:.22,lift:.2,liftMost:.8,mu:.15};

// The car whole again (also called through Tools/reverse.js, which borrows recover).
function uncrush(car){
  if(!car.give)return;
  car.give.fill(0);car.crushed=false;
  for(const k of car.strikes){k.on=false;k.b=null;}
}

export class ContactWorld{
  constructor(points,{urban=()=>true,verge=-.09,limit=2.5,shore=null}={}){
    const n=points.length;
    this.n=n;
    this.X=new Float64Array(n);this.Y=new Float64Array(n);this.Z=new Float64Array(n);
    this.TX=new Float64Array(n);this.TY=new Float64Array(n);this.W=new Float64Array(n);
    this.S=new Float64Array(n);
    let s=0;
    for(let i=0;i<n;i++){
      const p=points[i];
      if(i)s+=Math.hypot(p[0]-points[i-1][0],p[1]-points[i-1][1]);
      this.S[i]=s;
      this.X[i]=p[0];this.Y[i]=p[1];this.Z[i]=p[2];
      const a=points[Math.max(0,i-1)],b=points[Math.min(n-1,i+1)],l=Math.hypot(b[0]-a[0],b[1]-a[1])||1;
      this.TX[i]=(b[0]-a[0])/l;this.TY[i]=(b[1]-a[1])/l;
      this.W[i]=Math.max(3.5,(p[3]??1)*3.25+(p[4]??0));
    }
    this.length=s;
    this.step2=s/(n-1);
    // Per side (0 left, negative offset; 1 right) and station sample: the
    // kerb top over the road, its width, the ground beyond it, its surface,
    // and the hard boundary (rail face, wall, bank) and what it is.
    const side=()=>[new Float32Array(n),new Float32Array(n)];
    this.kerbH=side();this.kerbW=side();this.verge=side();this.surface=[new Uint8Array(n),new Uint8Array(n)];
    this.limit=side();this.limitKind=[new Uint8Array(n),new Uint8Array(n)];
    for(let i=0;i<n;i++)for(let k=0;k<2;k++){
      const st=this.S[i];
      this.kerbH[k][i]=urban(st)?.105:.035;
      this.kerbW[k][i]=.48;
      this.verge[k][i]=verge;
      this.surface[k][i]=SURFACE_INDEX.gravel;
      let L=this.W[i]+.48+limit;
      if(shore&&k===1&&shore[i]>0)L=Math.min(L,Math.max(this.W[i]+.48+.6,shore[i]-1.5));
      this.limit[k][i]=L;
      this.limitKind[k][i]=0;
    }
    this.sliceRail=null;this.sideKind=0;this.railTip={x:0,y:0,s:0,kind:0};
    this.fixedRail=new Uint8Array(n); // static sea-side beam in the Blender slice
    this.limitKinds=['bank','rail','wall','seawall'];
    this.bodies=[];
    this.islands=[];
    this.grid=null;
    // Pre-allocated scratch and state.
    this.events=Array.from({length:64},()=>({id:0,body:null,vx:0,vy:0,vz:0,spin:0,strength:0,x:0,y:0}));
    this.eventCount=0;this.eventSerial=0;
    this.marks=Array.from({length:64},()=>({id:0,type:0,x:0,y:0,z:0,dx:0,dy:0,a:0,b:0}));
    this.markSerial=0;this.lastMark=new Float64Array(32);
    this.hit={t:.5,depth:.5,nx:.5,ny:.5,px:.5,py:.5,mx:0,my:0,ray:.5};
    this.best={t:.5,depth:.5,nx:.5,ny:.5,px:.5,py:.5,body:null};
    this.f={x:.5,y:.5,z:.5,tx:.5,ty:.5,w:.5,i:0,t:.5};
    this.box=new Float64Array([CAR.front,CAR.rear,-CAR.half,CAR.half]); // the car's box less its crush
    this.pp=new Float64Array(6);this.rb=new Float64Array(8);
    this.moving=[];
    this.prevS=0;
    this.islandH=this.slideSpeed=0;
    this.cand=new Float64Array(8*6);
    this.flat={x:.5,y:.5,yaw:.5,s:.5,offset:.5,relativeYaw:.5};
    this.overlapPose={x:.5,y:.5,yaw:.5,s:.5,offset:.5,relativeYaw:.5};
    this.edgeOverlap={depth:.5,what:null};
    // Seconds pinned before the car is put back, and the time it costs.
    // A recovery is a crash: Tools/trial.js counts it as `recoverHits` wall
    // hits (0.5 s each there, and towards its refusal of a run that hits
    // too much); `recoverPenalty` s more is charged directly when timed.
    this.recoverPenalty=0;this.recoverHits=20;
    this.stats={steps:0,tests:0,hits:0,breaks:0};
  }

  // ---------------------------------------------------------------- build
  index(s){return clamp(Math.round(s/this.step2),0,this.n-1);}
  // Continuous right boundary only around the static slice rail. Return
  // the span material alongside the distance without allocating per corner.
  sliceLimit(s){
    const points=this.sliceRail;
    let lo=0,hi=points.length-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(s<points[mid][0])hi=mid;else lo=mid;
    }
    const a=points[lo],b=points[hi];
    this.sideKind=a[2];
    return a[1]+(b[1]-a[1])*(s-a[0])/(b[0]-a[0]);
  }
  // Taper the run-out before a narrowing instead of presenting a square
  // end at each terrain sample. Only trim the open side, never extend it
  // past the measured terrain. Apply before installing any solid rails.
  smoothBanks(){
    const delta=Math.min(END_STEP-.05,.27*this.step2);
    for(const L of this.limit){
      for(let i=1;i<this.n;i++)L[i]=Math.min(L[i],L[i-1]+delta);
      for(let i=this.n-2;i>=0;i--)L[i]=Math.min(L[i],L[i+1]+delta);
    }
  }
  sideLimit(k,s,i){
    const points=this.sliceRail;
    if(k&&points&&s>=points[0][0]&&s<=points[points.length-1][0])return this.sliceLimit(s);
    this.sideKind=this.limitKind[k][i];
    const L=this.limit[k];
    if(this.sideKind===0){
      const t=s/this.step2-i,j=i+Math.sign(t);
      if(this.limitKind[k][j]===0)return L[i]+Math.abs(t)*(L[j]-L[i]);
    }
    return L[i];
  }
  // At a bend in the boundary both corners can clear the steel while
  // the door between them clips the tip. Test the other polygon's vertices
  // too. In car space a push towards the road moves the tip by (sr,cr)
  // per metre. Stop as soon as it exits either slab of the car box.
  tipDepth(car,cr,sr){
    const points=this.sliceRail;
    if(!points||car.s<points[0][0]-3||car.s>points[points.length-1][0]+3)return 0;
    let worst=0;
    for(let i=1;i<points.length-1;i++){
      const point=points[i],ds=point[0]-car.s;
      if(ds>3)break;
      if(ds< -3)continue;
      const du=point[1]-car.offset,x=ds*cr+du*sr,y=du*cr-ds*sr;
      if(x<=CAR.rear||x>=CAR.front||Math.abs(y)>=CAR.half)continue;
      const dx=sr?((sr>0?CAR.front:CAR.rear)-x)/sr:Infinity;
      const dy=cr?(CAR.half*Math.sign(cr)-y)/cr:Infinity;
      const depth=Math.min(dx,dy);
      if(depth>worst){
        worst=depth;
        const tip=this.railTip;
        tip.x=x+depth*sr;tip.y=y+depth*cr;tip.s=point[0];
        tip.kind=point[2]||points[i-1][2];
      }
    }
    return worst;
  }
  // Road frame at station s into this.f (no allocation).
  frame(s,f=this.f){
    const k=clamp(s/this.step2,0,this.n-1-1e-9),i=Math.floor(k),t=k-i,j=Math.min(this.n-1,i+1);
    f.x=this.X[i]+(this.X[j]-this.X[i])*t;f.y=this.Y[i]+(this.Y[j]-this.Y[i])*t;f.z=this.Z[i]+(this.Z[j]-this.Z[i])*t;
    let tx=this.TX[i]+(this.TX[j]-this.TX[i])*t,ty=this.TY[i]+(this.TY[j]-this.TY[i])*t;
    const l=Math.hypot(tx,ty)||1;f.tx=tx/l;f.ty=ty/l;
    f.w=this.W[i]+(this.W[j]-this.W[i])*t;f.i=i;f.t=t;
    return f;
  }
  // Station and offset of a world point near station `near` (Newton steps).
  project(x,y,near,out){
    let s=near;
    for(let k=0;k<4;k++){
      const f=this.frame(s);
      const d=(x-f.x)*f.tx+(y-f.y)*f.ty;
      s=clamp(s+d,0,this.length);
      if(Math.abs(d)<1e-3)break;
    }
    const f=this.frame(s);
    out.s=s;out.u=-(x-f.x)*f.ty+(y-f.y)*f.tx;
    return out;
  }
  // A rigid thing. Circle: r; box: yaw, hl (half length along yaw), hw.
  addRail(lo,hi,a,b){
    const x=b[0]-a[0],y=b[2]-a[2],length=Math.hypot(x,y);
    if(length<.01)return;
    const beam=this.add('rail',(a[0]+b[0])/2,(a[2]+b[2])/2,{
      yaw:Math.atan2(y,x),hl:length/2+.015,hw:.09,z:(a[1]+b[1])/2,s:(lo+hi)/2,run:true});
    const last=this.bodies[beam.id-1];
    if(last?.kind==='rail'&&Math.hypot(last.x+last.hl*last.c-a[0],last.y+last.hl*last.sn-a[2])<.18){
      last.seam|=2;beam.seam=1;
    }
    return beam;
  }
  // Yield locally. Only speed into the beam can tear out a span.
  deformRail(b,C,broken,depth,show=true){
    const radius=broken?4.4:3.2,bc=b.c,bs=b.sn; // b itself turns below
    for(let i=Math.max(0,b.id-12);i<=Math.min(b.id+12,this.bodies.length-1);i++){
      const q=this.bodies[i];
      if(q.kind!=='rail'||q.down)continue;
      const x=q.x-C.px,y=q.y-C.py,at=x*bc+y*bs,d=Math.abs(at);
      if(d>radius+(broken?0:q.hl)||Math.abs(y*bc-x*bs)>.95)continue;
      if(broken){
        q.down=true;
        if(q.seam&1)this.bodies[i-1].seam&=~2;
        if(q.seam&2)this.bodies[i+1].seam&=~1;
      }else{
        // Bend the beam at its joints. Moving whole spans left steps taller
        // than the beam is thick, and a corner slipped past the next one.
        const ex=q.hl*q.c,ey=q.hl*q.sn,along=ex*bc+ey*bs;
        const bend=e=>{const r=Math.abs(at+e*along);return r<radius?depth*(.5+.5*Math.cos(Math.PI*r/radius)):0;};
        const p0=bend(-1),p1=bend(1),mid=(p0+p1)/2,half=(p1-p0)/2;
        q.x-=C.nx*mid;q.y-=C.ny*mid;
        q.yaw=Math.atan2(ey-C.ny*half,ex-C.nx*half);q.c=Math.cos(q.yaw);q.sn=Math.sin(q.yaw);
      }
    }
    if(show)this.mark(MARK.railDent,C.px,C.py,b.z,-C.nx,-C.ny,depth,broken?1:0);
  }
  add(kind,x,y,{r=0,yaw=0,hl=0,hw=0,h=0,z=null,s=null,src=null,mass,breakJ,run=false}={}){
    const K=KINDS[kind];
    if(!K)throw Error('unknown collider kind '+kind);
    if(s==null){const near=this.nearest(x,y);s=near;}
    // Smaller models in props.js use lower effective masses. A car's
    // mass on that tiny footprint makes a spinning corner kick like a car
    // and lets a scooter hold the bumper on locked tyres. Effective kg,
    // tuning assumptions like KINDS.car. Keep explicit test masses.
    if(K.dynamic&&mass==null){
      const model=src?.lod?.items?.[src.id]?.model;
      if(model==='hatch')mass=1500;
      if(model==='supermini')mass=1100;
      if(model==='scooter')mass=145;
      if(model==='motorcycle')mass=210;
    }
    const b={id:this.bodies.length,kind,k:KIND_NAMES.indexOf(kind),box:!r,x,y,r,yaw,c:Math.cos(yaw),sn:Math.sin(yaw),hl,hw,h,z,s,
      group:null,far:false,mass:mass??K.mass,breakJ:breakJ??K.breakJ,e:K.e,mu:K.mu,dynamic:!!K.dynamic,
      s0:s,x0:x,y0:y,yaw0:yaw,vx:0,vy:0,w:0,down:false,gone:false,seen:-1,seam:0,touch:0,src,rock:0,run,base:NaN,top:h||(TOP[kind]??(kind==='rock'&&r&&!run?1.5*r:Infinity)),
      reach:r||Math.hypot(hl,hw)};
    this.bodies.push(b);
    return b;
  }
  // Down with everything it is drawn as one thing with (Tools/colliders.js).
  fell(b){b.down=true;if(b.group)for(const q of b.group)q.down=true;}
  // Does a car whose wheels are at height z fly over this body?
  over(b,z){
    if(b.top===Infinity)return false;
    if(b.base!==b.base){const h=this.terrain?this.terrain(b.x,b.y):-1;b.base=h===-1?this.frame(b.s).z:h;}
    return z>b.base+b.top;
  }
  // A raised island (median), height h, as a box: wheels climb it.
  island(x,y,yaw,hl,hw,h=.15){
    this.islands.push({x,y,c:Math.cos(yaw),sn:Math.sin(yaw),hl,hw,h,s:this.nearest(x,y)});
  }
  nearest(x,y){
    // Coarse then fine: used at build time only.
    if(!this.coarse){
      this.coarse=new Map();
      const e=this.cells=[Infinity,-Infinity,Infinity,-Infinity];
      for(let i=0;i<this.n;i+=1){const a=Math.floor(this.X[i]/32),c=Math.floor(this.Y[i]/32),k=a*65536+c;
        let l=this.coarse.get(k);if(!l)this.coarse.set(k,l=[]);l.push(i);
        e[0]=Math.min(e[0],a);e[1]=Math.max(e[1],a);e[2]=Math.min(e[2],c);e[3]=Math.max(e[3],c);}
    }
    let best=Infinity,bi=0;
    const cx=Math.floor(x/32),cy=Math.floor(y/32);
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
      const l=this.coarse.get((cx+a)*65536+cy+b);
      if(l)for(const i of l){const d=(this.X[i]-x)**2+(this.Y[i]-y)**2;if(d<best){best=d;bi=i;}}
    }
    // Nothing within a cell: widen ring by ring instead of scanning every
    // point (the colliders' load step spent most of its 0.8 s here). A point
    // in ring m is at least (m-1)·32 m away along one axis, so once that
    // exceeds the best distance no further ring can hold a nearer point.
    // Ties go to the lowest index, as the full scan did.
    if(best===Infinity){
      const e=this.cells,last=Math.max(cx-e[0],e[1]-cx,cy-e[2],e[3]-cy);
      for(let m=2;m<=last;m++){
        if(best!==Infinity&&((m-1)*32)**2>best)break;
        for(let k=0;k<8*m;k++){
          // The ring's cells: top and bottom rows, then the two sides.
          const a=k<4*m+2?(k>>1)-m:(k&1?m:-m),b=k<4*m+2?(k&1?m:-m):((k-4*m-2)>>1)-m+1;
          const l=this.coarse.get((cx+a)*65536+cy+b);
          if(l)for(const i of l){const d=(this.X[i]-x)**2+(this.Y[i]-y)**2;if(d<best||d===best&&i<bi){best=d;bi=i;}}
        }
      }
      if(best===Infinity){for(let i=0;i<this.n;i++){const d=(this.X[i]-x)**2+(this.Y[i]-y)**2;if(d<best){best=d;bi=i;}}}
    }
    return this.project(x,y,this.S[bi],{s:0,u:0}).s;
  }
  // Index everything by station bucket. Call once after adding.
  finish(){
    const count=Math.ceil(this.length/BUCKET)+2;
    const lists=Array.from({length:count},()=>[]);
    for(const b of this.bodies){
      const lo=Math.max(0,Math.floor((b.s-b.reach-1)/BUCKET)),hi=Math.min(count-1,Math.floor((b.s+b.reach+1)/BUCKET));
      for(let k=lo;k<=hi;k++)lists[k].push(b);
    }
    for(const b of this.bodies)if(b.kind==='rail')b.originalSeam=b.seam;
    this.grid=lists;
    // What a car on the asphalt can touch: most of the town stands further off.
    const at={s:0,u:0};
    for(const b of this.bodies)b.far=!b.dynamic&&Math.abs(this.project(b.x,b.y,b.s,at).u)-b.reach>this.W[this.index(at.s)]+6;
    this.hot=lists.map(l=>l.filter(b=>!b.far));
    const il=Array.from({length:count},()=>[]);
    for(const b of this.islands){
      const r=Math.hypot(b.hl,b.hw);
      for(let k=Math.max(0,Math.floor((b.s-r)/BUCKET));k<=Math.min(count-1,Math.floor((b.s+r)/BUCKET));k++)il[k].push(b);
    }
    this.islandGrid=il;
    // The boundaries as built (a retry undoes the dents).
    this.limit0=[Float32Array.from(this.limit[0]),Float32Array.from(this.limit[1])];
    return this;
  }
  // Everything back up and in place (a retry).
  reset(){
    for(const b of this.bodies){
      if(b.s!==b.s0)this.reindex(b,b.s0);
      if(b.kind==='rail')b.seam=b.originalSeam;
      b.down=!!b.gone;b.x=b.x0;b.y=b.y0;b.yaw=b.yaw0;b.c=Math.cos(b.yaw);b.sn=Math.sin(b.yaw);
      b.vx=b.vy=b.w=b.rock=0;b.touch=0;
    }
    this.moving.length=0;
    this.eventCount=0;
    if(this.limit0){this.limit[0].set(this.limit0[0]);this.limit[1].set(this.limit0[1]);}
    this.lastMark.fill(0);
    this.resetSerial=(this.resetSerial||0)+1;
  }

  // ---------------------------------------------------------------- ground
  // Ground height over the road surface at (s, u) and its surface index;
  // `lvl` is the height the wheel stands at now (for the kerb steps).
  profile(s,u,out){
    const i=this.index(s),k=u<0?0:1,a=Math.abs(u),w=this.W[i];
    out.face=0;
    if(a<w){out.h=0;out.surface=0;out.zone=0;}
    else if(a<w+this.kerbW[k][i]){out.h=this.kerbH[k][i];out.surface=1;out.zone=1;}
    else{out.h=this.verge[k][i];out.surface=this.surface[k][i];out.zone=2;}
    return out;
  }
  islandAt(x,y,s){
    this.islandH=0;
    const g=this.islandGrid;if(!g||!this.islands.length)return 0;
    const l=g[clamp(Math.floor(s/BUCKET),0,g.length-1)];
    for(let j=0;j<l.length;j++){
      const b=l[j],dx=x-b.x,dy=y-b.y,a=dx*b.c+dy*b.sn,c=-dx*b.sn+dy*b.c;
      if(Math.abs(a)<b.hl&&Math.abs(c)<b.hw){this.islandH=b.h;return 1;}
    }
    return 0;
  }

  // ---------------------------------------------------------------- car state
  attach(car){
    car.world=this;
    if(!car.ride)car.ride={z:0,vz:0,p:0,vp:0,r:0,vr:0,
      lvl:new Float64Array(4),lift:new Float64Array(4),zone:new Int8Array(4),side:new Int8Array(4),
      prevLvl:new Float64Array(4),grip:new Float64Array(4).fill(1),surf:new Uint8Array(4),
      blocked:new Uint8Array(4),cool:new Float64Array(4),joint:new Float64Array(4)};
    if(!car.impact)car.impact={id:0,kind:'',strength:0,dv:0,x:0,y:0,z:0,age:9};
    if(!car.damage)car.damage={zone:new Float32Array(6),lamp:new Uint8Array(4),mirror:new Uint8Array(2),crack:new Uint8Array(2),
      wobble:new Float32Array(4),loose:0,bonnet:0,steam:0,rub:0,serial:0,reset:0,
      events:Array.from({length:32},()=>({id:0,zone:0,lx:0,ly:0,nx:0,ny:0,dv:0,slide:0,kind:''}))};
    if(!car.give){car.give=new Float64Array(4);car.strikes=[0,1].map(()=>({on:false,b:null,nx:0,ny:0,v0:0,depth:0,left:0,broke:false}));}
    car.damageMode??='full';
    this.clearCar(car);
  }
  clearCar(car){
    car.coast=null;
    car.kerbs=car.hits=car.knocked=car.recovered=car.recoverPenalty=0;
    this.repair(car);
  }
  repair(car){
    const R=car.ride;
    R.z=R.vz=R.p=R.vp=R.r=R.vr=0;
    R.lvl.fill(0);R.lift.fill(0);R.zone.fill(-1);R.prevLvl.fill(0);R.grip.fill(1);R.surf.fill(0);R.blocked.fill(0);R.cool.fill(0);
    car.groundGrip=car.groundGrip||[1,1];car.groundGrip[0]=car.groundGrip[1]=1;
    car.impact.age=9;car.impact.strength=0;car.impact.kind='';
    car.shake=0;car.pull=car.pullHit=0;car.pullTime=0;car.dragTime=0;car.dragDecel=0;
    car.stuckTime=0;uncrush(car);
    // Keep the car shape stable when it first gets pinned against a solid.
    car.pinS=car.pinOffset=0;
    car.wedgeTime=car.pinGrace=car.pinTime=car.bankTime=0;car.edgeKind='';car.endFace=0;
    car.scoredEdge=car.edgeAway=0;
    car.lastContact=null;car.inContact=false;car.edgeQuiet=9;car.edgeLoss=car.edgeCharged=car.edgeV=0;car.scuffRun=0;
    const D=car.damage;
    if(D){D.zone.fill(0);D.lamp.fill(0);D.mirror.fill(0);D.crack.fill(0);D.wobble.fill(0);D.loose=D.drivetrain=D.bonnet=D.steam=D.rub=0;D.reset++;}
  }
  // The box the contacts use: the car's, less what is crushed where it stands.
  boxOf(car){
    const B=this.box,g=car.crushed?car.give:null;
    B[0]=CAR.front;B[1]=CAR.rear;B[2]=-CAR.half;B[3]=CAR.half;
    if(g){B[0]-=g[0];B[1]+=g[1];B[2]+=g[2];B[3]-=g[3];}
  }
  // Crushed by d along the push (nx, ny) in the car's frame.
  crushIn(car,d,nx,ny){
    const g=car.give,m=CRUSH.most;
    const i=nx<0?0:1,j=ny>0?2:3;
    g[i]=Math.min(m[i],g[i]+d*Math.abs(nx));g[j]=Math.min(m[j],g[j]+d*Math.abs(ny));
    car.crushed=true;
  }
  // After the hit: clear of everything the box is whole again (the next hit
  // finds the car's outline). Against it, what is over the resting depth is
  // given back slowly, so nothing jumps.
  settle(car,dt){
    for(const k of car.strikes)if(k.on)return;
    const g=car.give;
    if(this.clear(car)){g.fill(0);car.crushed=false;return;}
    for(let i=0;i<4;i++)if(g[i]>CRUSH.rest[i])g[i]=Math.max(CRUSH.rest[i],g[i]-CRUSH.back*dt);
  }
  // Nothing standing within the car's whole outline: a thin rail across it counts
  // too, though no corner is inside either.
  clear(car){
    const P=this.pose(car,this.overlapPose),pp=this.pp,B=this.box,cy=Math.cos(P.yaw),sy=Math.sin(P.yaw);
    B[0]=CAR.front;B[1]=CAR.rear;B[2]=-CAR.half;B[3]=CAR.half;
    pp[0]=pp[3]=P.x;pp[1]=pp[4]=P.y;pp[2]=pp[5]=P.yaw;
    const k0=Math.max(0,Math.floor((car.s-6)/BUCKET)),k1=Math.min(this.grid.length-1,Math.floor((car.s+6)/BUCKET));
    let free=true;
    for(let k=k0;k<=k1&&free;k++){
      const list=this.grid[k];
      for(let j=0;j<list.length&&free;j++){
        const b=list[j];
        if(!b.down&&(b.box?this.boxSeparation(b,P.x,P.y,cy,sy):this.sweep(b)))free=false;
      }
    }
    this.boxOf(car);
    return free;
  }
  // Record a contact for sound, effects and the camera: the strongest in a step wins.
  impact(car,kind,dv,x,y,z,material=kind){
    const I=car.impact,strength=clamp(dv/12,0,1);
    if(I.age<.05&&dv<=I.dv)return;
    I.id++;I.material=material;I.kind=kind;I.strength=strength;I.dv=dv;I.x=x;I.y=y;I.z=z;I.age=0;
    // The shake goes on growing past 36 km/h taken: a big crash is not a knock.
    car.shake=Math.max(car.shake,clamp(dv/10,0,1)+.4*(1-Math.exp(-Math.max(0,dv-10)/15)));
  }
  event(body,vx,vy,vz,spin,strength,x,y){
    body=body.group?.[0]??body; // the first of a group carries what is drawn
    // Debris reads by lifetime id. Only the per-run count resets on retry.
    const e=this.events[this.eventSerial%this.events.length];
    e.id=++this.eventSerial;e.body=body;e.vx=vx;e.vy=vy;e.vz=vz;e.spin=spin;e.strength=strength;e.x=x;e.y=y;
    this.eventCount++;
  }

  // ---------------------------------------------------------------- the step
  // The car's world pose (centre of mass) into out: x, y, yaw.
  pose(car,out){
    out.s=car.s;out.offset=car.offset;out.relativeYaw=car.relativeYaw;
    const f=this.frame(car.s);
    out.x=f.x-f.ty*car.offset;out.y=f.y+f.tx*car.offset;out.yaw=Math.atan2(f.ty,f.tx)+car.relativeYaw;
    return out;
  }
  // After browser-drive.js has moved the car from world pose (x0, y0, yaw0).
  step(car,dt,prior,throttle=car.contactThrottle||0){
    // Poses live in a typed array: doubles passed to a function are boxed.
    const pp=this.pp;
    pp[0]=prior.x;pp[1]=prior.y;pp[2]=prior.yaw;
    const st=this.stats;st.steps++;
    const R=car.ride;
    this.prevS=prior.s??car.s;
    this.boxOf(car);
    if(car.strikes)for(const k of car.strikes)if(k.on&&(k.quiet+=dt)>.05)this.endStrike(k,car);
    car.impact.age+=dt;
    car.shake*=Math.exp(-dt/.35);if(car.shake<.005)car.shake=0;
    // Pose now.
    let f=this.frame(car.s);
    let fyaw=Math.atan2(f.ty,f.tx);
    let yaw1=fyaw+car.relativeYaw;
    let x1=f.x-f.ty*car.offset,y1=f.y+f.tx*car.offset;
    pp[5]=yaw1;
    // 1. Wheels on kerbs and surfaces (a tyre held at a kerb face sets the car back).
    // Off the ground the wheels meet neither.
    const fly=car.coast?.airborne?car.coast.z:-Infinity;
    if(!(car.coast?.airborne&&car.coast.high>.3))this.wheels(car,dt,f);
    f=this.frame(car.s);fyaw=Math.atan2(f.ty,f.tx);yaw1=fyaw+car.relativeYaw;
    x1=f.x-f.ty*car.offset;y1=f.y+f.tx*car.offset;
    pp[3]=x1;pp[4]=y1;pp[5]=yaw1;
    const x0=pp[0],y0=pp[1];
    // 2. Rigid things, swept from the last pose (they win over a kerb).
    if(this.grid){
      const lo=Math.max(0,Math.floor((Math.min(car.s,this.prevS)-4.5)/BUCKET));
      const hi=Math.min(this.grid.length-1,Math.floor((Math.max(car.s,this.prevS)+4.5)/BUCKET));
      const grid=Math.abs(car.offset)<f.w?this.hot:this.grid;
      let touching=false;
      for(let pass=0;pass<3;pass++){
        // Candidate reach changes only when a response corrects the pose.
        let travel=Math.hypot(x1-x0,y1-y0);
        const B=this.best;B.body=null;B.t=2;
        for(let k=lo;k<=hi;k++){
          const list=grid[k];
          for(let j=0;j<list.length;j++){
            const b=list[j];
            if(b.down||b.seen===st.steps*3+pass)continue;
            b.seen=st.steps*3+pass;
            const dx=b.x-x1,dy=b.y-y1,reach=b.reach+2.5+travel;
            if(dx*dx+dy*dy>reach*reach||this.over(b,fly))continue;
            st.tests++;
            if(this.sweep(b)){
              const H=this.hit;
              if(b.breakJ<Infinity&&!b.dynamic&&b.breakJ<1000){
                // Light things are met one by one as the car reaches them;
                // one found already deep inside cannot hold a car: it goes down.
                if(H.t===0&&H.depth>.15){this.fell(b);this.stats.breaks++;car.knocked++;
                  this.event(b,car.speed*Math.cos(yaw1)*.6,car.speed*Math.sin(yaw1)*.6,.5,0,.3,b.x,b.y);continue;}
                this.respond(car,b,H,f,dt);touching=true;
                f=this.frame(car.s);fyaw=Math.atan2(f.ty,f.tx);yaw1=fyaw+car.relativeYaw;
                x1=f.x-f.ty*car.offset;y1=f.y+f.tx*car.offset;pp[3]=x1;pp[4]=y1;pp[5]=yaw1;
                travel=Math.hypot(x1-x0,y1-y0);
                continue;
              }
              if(H.t<B.t||H.t===B.t&&H.depth>B.depth){B.t=H.t;B.depth=H.depth;B.nx=H.nx;B.ny=H.ny;B.px=H.px;B.py=H.py;B.body=b;}
            }
          }
        }
        if(!B.body)break;
        touching=true;
        this.respond(car,B.body,B,f,dt);
        // Pose after the correction, for the next pass and the rest.
        f=this.frame(car.s);fyaw=Math.atan2(f.ty,f.tx);yaw1=fyaw+car.relativeYaw;
        x1=f.x-f.ty*car.offset;y1=f.y+f.tx*car.offset;pp[3]=x1;pp[4]=y1;pp[5]=yaw1;
      }
      if(!touching)car.lastContact=null;
      car.inContact=touching;
    }
    // 3. Rails, walls and banks along the road: the barrier model, last, so a boundary is never crossed.
    if(this.terrain){
      car.onEdge=car.lastContact?.kind==='rail'&&!car.lastContact.down;
      car.edgeKind=car.onEdge?'rail':'';
    }else this.edges(car,dt,prior);
    // At a narrowing the edge correction can shove the car through a post.
    // Keep the collision impulses on isolated corrections.
    if(!this.terrain&&this.grid&&car.onEdge&&prior.s!=null&&this.overlap(car,this.edgeOverlap).depth>.12){
      car.s=prior.s;car.offset=prior.offset;car.relativeYaw=prior.relativeYaw;
      // A sustained wedge rejects every displacement. Do not let the
      // drivetrain build speed against it and lock out reverse.
      car.wedgeTime+=dt;
      if(car.wedgeTime>=.1)car.speed=car.wheelSpeed=car.lateral=car.yawRate=0;
    }else car.wedgeTime=0;
    f=this.frame(car.s);
    // Anything light the car still sits in (pressed onto it by a rail or a
    // wall) is bent flat under it.
    if(this.grid&&(car.onEdge||car.inContact))this.flatten(car);
    this.body(car,dt);
    if(car.crushed&&this.grid)this.settle(car,dt);
    // 4. After a hard hit: a pull to one side and a dragging corner for a
    // few seconds; and what the damage leaves for the rest of the run (Full
    // damage only): a bent wheel pulls and rubs, a crumpled nose drags.
    car.edgeQuiet=(car.edgeQuiet??9)+dt;
    if(car.pullTime>0){car.pullTime-=dt;if(car.pullTime<=0)car.pullHit=0;}
    const D=car.damage,full=D&&car.damageMode!=='off'&&car.damageMode!=='cosmetic';
    car.pull=car.pullHit||0;
    if(full){
      const W=D.wobble;
      car.pull+=.02*(W[1]-W[0])+.008*(W[3]-W[2]);
      // Crumpled panels and a rubbing tyre: drag growing with the square of
      // the speed (heavy damage: about 190 km/h flat out) and a steady rub.
      const crumple=Math.min(1,(D.zone[0]+D.zone[1])*.5+(D.zone[2]+D.zone[3]+D.zone[4]+D.zone[5])*.2);
      const v=car.speed;
      if(v>1&&(crumple>0||D.rub>0)){
        const loss=Math.min(v,(.00085*crumple*v*v+.35*D.rub)*dt);
        car.speed-=loss;car.wheelSpeed-=loss;
      }
    }
    if(car.dragTime>0){
      car.dragTime-=dt;
      const loss=Math.min(Math.abs(car.speed),car.dragDecel*dt)*Math.sign(car.speed);
      car.speed-=loss;car.wheelSpeed-=loss;
    }
    // 5. Parked cars shoved along the ground.
    if(this.moving.length)this.slide(dt);
    // 6. Keep the boundary hint separate from a driver pressing into a
    // standing object. A separating impulse clears inContact for several
    // steps even when the nose hasn't moved a centimetre.
    const pinned=car.inContact||car.onEdge||Math.abs(car.offset)>f.w+.5;
    if(pinned&&Math.abs(car.speed)<1)car.stuckTime+=dt;else if(Math.abs(car.speed)>2)car.stuckTime=0;
    this.checkPin(car,dt,throttle);
  }

  checkPin(car,dt,throttle){
    if(car.inContact&&!car.lastContact.down)car.pinGrace=.3;
    else car.pinGrace=Math.max(0,car.pinGrace-dt);
    // Let go, brake, reverse, spin or start moving and the driver owns
    // the exit. While wedged the solver can report speed even though
    // the body hasn't moved. Require low speed to start and finish the
    // window, measure actual movement in both axes throughout it.
    const slow=car.speed*car.speed+car.lateral*car.lateral<=1;
    // A nose-on edge stop alone must never trigger automatic recovery.
    // Reuse the idle pin coordinates to qualify a driver-requested
    // withdrawal. Reverse, braking or releasing the throttle cancels it.
    if(!car.pinGrace&&car.onEdge&&slow&&throttle>=.2&&!car.contactBrake&&
       !car.handbrakeSwitch&&Math.abs(car.yawRate)<=.35&&
       Math.sign(car.offset)*Math.sin(car.relativeYaw)>=Math.cos(Math.PI/6)){
      if(!car.bankTime){car.pinS=car.s;car.pinOffset=car.offset;}
      car.bankTime=Math.hypot(car.s-car.pinS,car.offset-car.pinOffset)<=1.25?car.bankTime+dt:0;
    }else car.bankTime=0;
    if(!car.pinGrace||throttle<.2||car.contactBrake>0||car.handbrakeSwitch||
       (!slow&&!car.pinTime)||Math.abs(car.yawRate)>.35){
      car.pinTime=0;
      return;
    }
    if(!car.pinTime){
      car.pinS=car.s;car.pinOffset=car.offset;
    }
    if(Math.hypot(car.s-car.pinS,car.offset-car.pinOffset)>1.25){
      car.pinTime=0;
      return;
    }
    car.pinTime+=dt;
    car.stuckTime=car.pinTime;
    if(slow&&car.pinTime+1e-9>=2.5){
      const target=this.pinExit(car);
      if(target)this.recover(car,target);
      else car.pinTime=0;
    }
  }

  // Swept test of the car box from pose 0 to pose 1 against one body. On a
  // contact fills this.hit: t (0..1 entry, 0 if already touching), depth
  // past the surface at pose 1, the normal pushing the car out (nx, ny) and
  // the contact point.
  sweep(b){
    const H=this.hit,pp=this.pp,x0=pp[0],y0=pp[1],yaw0=pp[2],x1=pp[3],y1=pp[4],yaw1=pp[5];
    const c0=Math.cos(yaw0),s0=Math.sin(yaw0),c1=Math.cos(yaw1),s1=Math.sin(yaw1);
    const B=this.box,XF=B[0],XR=B[1],YL=B[2],YR=B[3];
    if(!b.box){
      const r=b.r;
      // The circle's centre in the car's frame at both poses.
      let dx=b.x-x0,dy=b.y-y0;
      const ax=dx*c0+dy*s0,ay=-dx*s0+dy*c0;
      dx=b.x-x1;dy=b.y-y1;
      const bx=dx*c1+dy*s1,by=-dx*s1+dy*c1;
      const Rb=this.rb;Rb[0]=ax;Rb[1]=ay;Rb[2]=bx;Rb[3]=by;Rb[4]=XR-r;Rb[5]=XF+r;Rb[6]=YL-r;Rb[7]=YR+r;
      if(rayBox(Rb,H)<0)return false;
      const t=H.ray;
      // Normal in the car frame from the car towards the circle.
      let mx,my;
      const px=ax+(bx-ax)*t,py=ay+(by-ay)*t;
      const cx=clamp(px,XR,XF),cy=clamp(py,YL,YR);
      const ex=px-cx,ey=py-cy,el=Math.hypot(ex,ey);
      let depth;
      if(el>1e-6&&(px<XR||px>XF)&&(py<YL||py>YR)){
        // Rounded corner: the circle meets a corner of the car.
        mx=ex/el;my=ey/el;
        const qx=clamp(bx,XR,XF),qy=clamp(by,YL,YR);
        depth=r-((bx-qx)*mx+(by-qy)*my);
        if(depth<=0)return false;
        H.px=cx;H.py=cy;
      }else{
        mx=H.mx;my=H.my;
        depth=mx?(mx>0?XF+r-bx:bx-(XR-r)):(my>0?YR+r-by:by-(YL-r));
        if(depth<=0)return false;
        H.px=mx?(mx>0?XF:XR):cx;H.py=my?(my>0?YR:YL):cy;
      }
      // World: normal pushing the car away from the circle, contact point.
      H.nx=-(mx*c1-my*s1);H.ny=-(mx*s1+my*c1);
      const qx=H.px,qy=H.py;H.px=x1+qx*c1-qy*s1;H.py=y1+qx*s1+qy*c1;
      H.t=t;H.depth=depth;
      return true;
    }
    // Box: the car's corners into it, and its corners into the car. Each
    // candidate: t, depth, normal, point; corners meeting the same face
    // together (a square hit) share the contact at their middle.
    const Q=this.cand;
    let nq=0;
    const bc=b.c,bs=b.sn,hl=b.hl,hw=b.hw;
    for(let k=0;k<4;k++){
      const lx=k&1?XF:XR,ly=k&2?YR:YL;
      const wx0=x0+lx*c0-ly*s0,wy0=y0+lx*s0+ly*c0,wx1=x1+lx*c1-ly*s1,wy1=y1+lx*s1+ly*c1;
      let dx=wx0-b.x,dy=wy0-b.y;
      const ax=dx*bc+dy*bs,ay=-dx*bs+dy*bc;
      dx=wx1-b.x;dy=wy1-b.y;
      const qx=dx*bc+dy*bs,qy=-dx*bs+dy*bc;
      const Rb=this.rb;Rb[0]=ax;Rb[1]=ay;Rb[2]=qx;Rb[3]=qy;Rb[4]=-hl;Rb[5]=hl;Rb[6]=-hw;Rb[7]=hw;
      if(rayBox(Rb,H)<0)continue;
      const t=H.ray;
      let mx=H.mx,my=H.my;
      // A piece of a longer run (a wall in 3 m bins): its ends are seams
      // with the next piece, so only its long faces push.
      // The car is on one side of the run: that face pushes.
      if(b.run&&mx&&(mx>0?b.seam&2:b.seam&1)){mx=0;my=-(x1-b.x)*bs+(y1-b.y)*bc>=0?1:-1;}
      const depth=mx?(mx>0?hl-qx:qx+hl):(my>0?hw-qy:qy+hw);
      if(depth<=0)continue;
      const o=nq++*6;Q[o]=t;Q[o+1]=depth;Q[o+2]=mx*bc-my*bs;Q[o+3]=mx*bs+my*bc;Q[o+4]=wx1;Q[o+5]=wy1;
    }
    for(let k=0;k<4;k++){
      const lx=k&1?hl:-hl,ly=k&2?hw:-hw;
      const wx=b.x+lx*bc-ly*bs,wy=b.y+lx*bs+ly*bc;
      let dx=wx-x0,dy=wy-y0;
      const ax=dx*c0+dy*s0,ay=-dx*s0+dy*c0;
      dx=wx-x1;dy=wy-y1;
      const qx=dx*c1+dy*s1,qy=-dx*s1+dy*c1;
      const Rb=this.rb;Rb[0]=ax;Rb[1]=ay;Rb[2]=qx;Rb[3]=qy;Rb[4]=XR;Rb[5]=XF;Rb[6]=YL;Rb[7]=YR;
      if(rayBox(Rb,H)<0)continue;
      const t=H.ray;
      // A run's end corners lie inside its neighbour: not corners at all.
      if(b.run&&b.seam&&(k&1?b.seam&2:b.seam&1))continue;
      const mx=H.mx,my=H.my;
      const depth=mx?(mx>0?XF-qx:qx-XR):(my>0?YR-qy:qy-YL);
      if(depth<=0)continue;
      const o=nq++*6;Q[o]=t;Q[o+1]=depth;Q[o+2]=-(mx*c1-my*s1);Q[o+3]=-(mx*s1+my*c1);Q[o+4]=wx;Q[o+5]=wy;
    }
    // Crossed rectangles can overlap without containing a corner.
    if(!nq)return b.dynamic&&this.boxSeparation(b,x1,y1,c1,s1);
    let bi=0;
    for(let q=1;q<nq;q++){const o=q*6,p=bi*6;if(Q[o]<Q[p]-1e-9||Math.abs(Q[o]-Q[p])<=1e-9&&Q[o+1]>Q[p+1])bi=q;}
    const p=bi*6;
    let sx=0,sy=0,n=0,depth=0;
    for(let q=0;q<nq;q++){
      const o=q*6;
      if(Q[o]-Q[p]<.05&&Q[o+2]*Q[p+2]+Q[o+3]*Q[p+3]>.98){sx+=Q[o+4];sy+=Q[o+5];n++;depth=Math.max(depth,Q[o+1]);}
    }
    H.t=Q[p];H.depth=depth;H.nx=Q[p+2];H.ny=Q[p+3];H.px=sx/n;H.py=sy/n;
    // With no entry time, even a facing corner can pick a longer axis
    // and the wrong lever arm. Use the complete overlap for parked boxes.
    // Keep the swept face and time of impact for fresh strikes.
    if(b.dynamic&&H.t===0)
      return this.boxSeparation(b,x1,y1,c1,s1);
    return true;
  }

  boxSeparation(b,x,y,c,s){
    const H=this.hit,B=this.box,mid=(B[0]+B[1])/2,half=(B[0]-B[1])/2,wide=(B[3]-B[2])/2,off=(B[3]+B[2])/2;
    const dx=x+mid*c-off*s-b.x,dy=y+mid*s+off*c-b.y;
    H.depth=Infinity;
    for(let i=0;i<4;i++){
      const ux=i<2?c:b.c,uy=i<2?s:b.sn;
      const nx=i&1?-uy:ux,ny=i&1?ux:uy;
      const dist=dx*nx+dy*ny;
      const a=half*Math.abs(c*nx+s*ny)+wide*Math.abs(c*ny-s*nx);
      const r=b.hl*Math.abs(b.c*nx+b.sn*ny)+b.hw*Math.abs(b.c*ny-b.sn*nx);
      const depth=a+r-Math.abs(dist);
      if(depth<=0)return false;
      if(depth<H.depth){
        H.depth=depth;H.nx=dist<0?-nx:nx;H.ny=dist<0?-ny:ny;
      }
    }
    // Midpoint of the common projected intervals in the contact frame.
    const nx=H.nx,ny=H.ny;
    const r=b.hl*Math.abs(b.c*nx+b.sn*ny)+b.hw*Math.abs(b.c*ny-b.sn*nx);
    const v=r-H.depth/2,t=dy*nx-dx*ny;
    const a=half*Math.abs(c*ny-s*nx)+wide*Math.abs(c*nx+s*ny);
    const h=b.hl*Math.abs(b.c*ny-b.sn*nx)+b.hw*Math.abs(b.c*nx+b.sn*ny);
    const u=(Math.max(-h,t-a)+Math.min(h,t+a))/2;
    H.t=0;H.px=b.x+v*nx-u*ny;H.py=b.y+v*ny+u*nx;
    return true;
  }

  // The impulse at a contact, with the car's mass and yaw inertia; light
  // things give way, parked cars take a share and slide.
  respond(car,b,C,f,dt){
    const pp=this.pp,x1=pp[3],y1=pp[4],yaw1=pp[5];
    const m=CAR.mass,I=m*tune.inertia;
    const cy=Math.cos(yaw1),sy=Math.sin(yaw1);
    let Vx=car.speed*cy-car.lateral*sy,Vy=car.speed*sy+car.lateral*cy,w=car.yawRate;
    const nx=C.nx,ny=C.ny;
    // A parked corner just across the bumper centre can carry the whole
    // impulse at its sharp tip and spin the other car into the next bay.
    // Spread that load along the compressed face. Use half the penetrated
    // length, capped at 24.5 cm for the bumper contact patch. Keep
    // the swept normal and time, and one shared point for both torques.
    // Tuning assumptions: 2 cm of crush and a 7 cm centre tolerance.
    if(b.dynamic&&C.t>0&&C.depth>.02&&Math.abs(cy*nx+sy*ny)>.99){
      const arm=(C.py-y1)*cy-(C.px-x1)*sy;
      const edge=(C.py-b.y)*b.c-(C.px-b.x)*b.sn;
      const angle=Math.abs(cy*b.sn-sy*b.c);
      // Compare sides in the driver's frame. Keep edge in parked
      // coordinates for the distance and direction along its bumper.
      const projectedEdge=edge*(cy*b.c+sy*b.sn);
      if(Math.abs(arm)<.07&&projectedEdge*arm>0&&angle>0&&Math.abs(edge)>.9*b.hw){
        const span=Math.min(.245,C.depth/(2*angle),b.hw);
        const shift=Math.sign(edge)*Math.max(0,Math.abs(edge)-b.hw+span);
        C.px+=shift*b.sn;C.py-=shift*b.c;
      }
    }
    const rx=C.px-x1,ry=C.py-y1;
    let vpx=Vx-w*ry,vpy=Vy+w*rx;
    // A parked car: the contact point's own velocity, spin included, and its
    // yaw inertia in the effective mass (merge lane: without them a glancing
    // hit set it spinning at 25 rad/s and its corner swept into the car).
    const bx=C.px-b.x,by=C.py-b.y,Ib=b.dynamic?b.mass*Math.max(.5,(b.hl*b.hl+b.hw*b.hw)/3):Infinity;
    if(b.dynamic){vpx-=b.vx-b.w*by;vpy-=b.vy+b.w*bx;}
    const vn=vpx*nx+vpy*ny;
    const rn=rx*ny-ry*nx,bn=bx*ny-by*nx;
    const inv=b.mass<Infinity?1/b.mass:0;
    // A stopped car on locked wheels can support a small impulse through
    // the ground. Test the impulse needed to arrest closing motion before
    // sharing it. A real hit still moves both vehicles.
    const rigid=1/m+rn*rn/I;
    const mobile=b.dynamic&&(b.vx!==0||b.vy!==0||Math.abs(b.w)>.01||
      -vn/rigid>b.mass*G*dt);
    // A fixed trunk under bumper pressure needs the same close resting
    // contact as a parked car. Keep restitution on moving glances, even
    // when the contact point is momentarily still as the car pivots.
    const resting=b.dynamic?Math.abs(vn)<1:
      b.kind==='tree'&&car.speed*car.speed+car.lateral*car.lateral<1&&vpx*vpx+vpy*vpy<1;
    const kN=rigid+(mobile?bn*bn/Ib:0);
    let j=0,broke=false;
    const fresh=car.lastContact!==b;
    if(vn<0){
      const stop=-(resting?1:1+b.e)*vn/(kN+(mobile?inv:0));
      if(b.kind==='rail'&&vn < -16){
        // Plastic work takes a fixed share of normal kinetic energy.
        j=(-vn-Math.sqrt(vn*vn-15*15))/kN;
        broke=true;
      }else if(b.breakJ<Infinity&&!b.dynamic&&stop>b.breakJ){
        // It gives way: the car pays to snap it and to throw its mass.
        const free=-(1+b.e)*vn/(kN+inv);
        j=Math.min(stop,b.breakJ+free);
        broke=true;
      }else j=stop;
    }
    // Friction along the surface, at most mu times the normal impulse.
    const tx=-ny,ty=nx,vt=vpx*tx+vpy*ty,rt=rx*ty-ry*tx,bt=bx*ty-by*tx;
    const kT=1/m+rt*rt/I+(mobile?inv+bt*bt/Ib:0);
    let jt;
    // At an off-centre strike, normal impulse changes tangential speed
    // through both yaw rates. Solve the two contact velocities together
    // for parked vehicles. If sticking exceeds Coulomb friction, solve
    // again on the sliding limit, preserving normal restitution.
    if(b.dynamic&&j>0){
      const cross=rn*rt/I+(mobile?bn*bt/Ib:0);
      const n=kN+(mobile?inv:0);
      const target=-(resting?1:1+b.e)*vn;
      const tangent=-(vt+cross*j)/(kT-cross*cross/n);
      const normal=(target-tangent*cross)/n;
      const mu=b.mu;
      if(Math.abs(tangent)<=mu*normal){j=normal;jt=tangent;}
      else{
        const ratio=Math.sign(tangent)*mu;
        j=target/(n+ratio*cross);
        jt=j*ratio;
      }
    }else jt=clamp(-vt/kT,-b.mu*j,b.mu*j);
    // The whole hit, as it is recorded, charged and shown (dv below).
    const dv=Math.hypot(j,jt)/m;
    // A hard one is spread over the crush: only this step's share acts now.
    let strike=null,started=false;
    if(j>0){
      strike=this.strikeOf(car,b,nx,ny);
      if(!strike&&fresh&&vn< -CRUSH.from&&(broke?j>CRUSH.snap*m*dt:b.mass===Infinity||b.breakJ<Infinity||b.mass>800)){
        strike=this.newStrike(car,b,nx,ny,-vn,broke?j:0);started=true;
      }
    }
    let crushing=false;
    if(strike){
      const cnx=nx*cy+ny*sy,cny=-nx*sy+ny*cy,narrow=!b.box&&b.r<.5;
      strike.quiet=0;
      if(strike.broke){
        // It holds until the impulse that snaps it is spent.
        const jn=Math.min(strike.left,CRUSH.snap*m*dt);
        strike.left-=jn;broke=strike.left<=1e-6;crushing=!broke;
        jt=clamp(-vt/kT,-b.mu*jn,b.mu*jn);j=jn;
        if(broke)strike.on=false;
      }else{
        // The push at the middle of this step's travel. A struck car crushes as much as this one.
        const half=b.dynamic?.5:1,depth=(strike.depth+Math.max(0,-vn)*dt*.5)*half*(1+CRUSH.side*cny*cny);
        const most=m*crushPush(depth,narrow)*dt;
        const spring=b.dynamic?Math.min(.08*strike.v0,1.2):Math.min(CRUSH.spring*strike.v0,CRUSH.springMost);
        const all=kN+(mobile?inv:0);
        crushing=Math.max(0,-vn)/all>most;
        // The last of it stops the car and springs it back, within the same push.
        j=crushing?most:Math.max(Math.max(0,-vn)/all,Math.min(most,Math.max(0,spring-vn)/all));
        jt=clamp(-vt/kT,-b.mu*j,b.mu*j);
        if(!crushing)strike.on=false;
        // The loaded face resists being turned out of the wall.
        if(!narrow){const c=CRUSH.hold*(1+strike.depth)*j/I;w-=clamp(w,-c,c);}
      }
      if(crushing){
        strike.depth+=C.depth;
        let into=C.depth+.0005;
        // A rail yields before the car does, as far as a dent in it goes.
        if(b.kind==='rail'&&!strike.broke&&strike.bent<.58){
          const bend=Math.min(into,.58-strike.bent);
          this.deformRail(b,C,false,bend,false);
          strike.bent+=bend;strike.x=C.px;strike.y=C.py;strike.z=b.z;into-=bend;
        }
        if(into>0){this.crushIn(car,into,cnx,cny);this.boxOf(car);}
      }else if(strike.bent)this.railDone(strike);
    }
    const again=strike&&!started; // recorded when it began
    const Jx=j*nx+jt*tx,Jy=j*ny+jt*ty;
    Vx+=Jx/m;Vy+=Jy/m;w+=(rx*Jy-ry*Jx)/I;
    // No hit spins the car faster than about a turn a second.
    if(strike){const most=Math.max(CRUSH.spin,Math.abs(car.yawRate));w=clamp(w,-most,most);}
    if(strike)this.throwBody(car,(Jx*cy+Jy*sy)/m,(-Jx*sy+Jy*cy)/m);
    const before=car.speed;
    car.speed=Vx*cy+Vy*sy;car.lateral=-Vx*sy+Vy*cy;car.yawRate=clamp(w,-8,8);
    car.wheelSpeed+=car.speed-before;
    // Push the car out (not through what gave way).
    if(!broke&&!crushing){
      // Share the correction on impact or when starting embedded.
      // Moving a resting car on every touch causes creep without impulse.
      // At walking speed a 2 mm gap lets drive build between touches,
      // repeatedly exceeding the 0.05 m/s rest threshold for reverse.
      let push=C.depth+(resting?.00001:.002);
      if(b.dynamic&&(C.depth>.05||vn< -1)){
        const share=push*m/(b.mass+m),x=b.x-nx*share,y=b.y-ny*share;
        if(!this.parkedBlocked(b,x,y,b.c,b.sn)){
          b.x=x;b.y=y;push-=share;
          this.reindex(b,this.project(x,y,b.s,this.flat).s);
          f=this.frame(car.s);
        }
      }
      const ux=nx*push,uy=ny*push;
      const scale=Math.max(.5,1-this.curvature(car.s)*car.offset);
      car.s=clamp(car.s+(ux*f.tx+uy*f.ty)/scale,0,this.length);
      car.offset+=-ux*f.ty+uy*f.tx;
    }
    const z=f.z+.45;
    if(j>0||Math.abs(jt)>0){
      this.stats.hits++;
      const K=KINDS[b.kind];
      const fresh1=fresh&&!again,felt=!again&&(fresh||dv>.3);
      if(felt)this.impact(car,K.sound,dv,C.px,C.py,z,b.kind);
      if(b.kind==='rail'){
        if(broke||fresh1&&vn < -3&&!strike){
          this.deformRail(b,C,broke,clamp(-vn*.04,.12,.58));
          if(broke){this.stats.breaks++;car.knocked++;}
        }
        if(!broke&&Math.abs(vt)>2)this.mark(MARK.railScrape,C.px,C.py,b.z+.45,-nx,-ny,Math.abs(vt),dv);
      }else if(broke){
        this.fell(b);this.stats.breaks++;car.knocked++;
        // The thing takes the car's velocity at the point, a little more,
        // and a kick up and a spin from where it was hit.
        const vo=((strike?strike.total:j)-b.breakJ)/Math.max(b.mass,1);
        const ox=-nx*vo+(vpx-vn*nx)*.5,oy=-ny*vo+(vpy-vn*ny)*.5;
        this.event(b,ox,oy,clamp(.15*Math.hypot(ox,oy),0,4),clamp(rt*.8+(Math.random()-.5),-6,6),clamp(dv/6,0,1),C.px,C.py);
      }else if(b.dynamic){
        if(mobile){b.vx-=Jx*inv;b.vy-=Jy*inv;b.w-=(bx*Jy-by*Jx)/Ib;}
        if(!again)b.rock=Math.min(1,b.rock+dv/6);
        if(!this.moving.includes(b))this.moving.push(b);
        if(!again)this.event(b,b.vx,b.vy,0,b.w,clamp(dv/6,0,1),C.px,C.py);
      }else if(fresh1&&dv>.5){
        b.rock=Math.min(1,dv/8);
        this.event(b,0,0,0,0,clamp(dv/8,0,1),C.px,C.py);
      }
      // A hard hit: counted (Tools/trial.js charges a wall hit while the
      // engine cut is armed), a time charge on top, and what it leaves on
      // the car (hardHit).
      if(fresh1&&dv>HARD){
        car.contacts=(car.contacts||0)+1;car.hits++;
        const kmh=dv*3.6;
        const due=crashCharge(kmh);if(due>0){car.penaltyDue=(car.penaltyDue||0)+due;car.wallPenalty=(car.wallPenalty||0)+due;}
      }
      if(felt)this.hardHit(car,dv,rx*cy+ry*sy,-rx*sy+ry*cy,nx,ny,cy,sy,K.sound,C.px,C.py,fresh);
      const slide=Math.abs(vt+jt*kT);
      if(!broke&&slide>1.5){
        this.scuff(car,rx*cy+ry*sy,-rx*sy+ry*cy,nx,ny,cy,sy,slide,dt);
        if(b.mass===Infinity&&slide>2&&(b.kind==='wall'||b.kind==='building'||b.kind==='rock'||b.kind==='barrier'||b.kind==='kiosk'))
          this.mark(MARK.scrape,C.px,C.py,f.z+.45,-nx,-ny,slide,dv);
      }
      if(b.mass===Infinity&&fresh1&&dv>5&&(b.kind==='wall'||b.kind==='building'||b.kind==='barrier'))this.mark(MARK.chip,C.px,C.py,f.z+.4,-nx,-ny,dv,0);
    }
    car.lastContact=b;
  }

  // The hit still going on against this body, or the next piece of the same wall.
  strikeOf(car,b,nx,ny){
    for(const k of car.strikes)if(k.on&&(k.b===b||!k.broke&&!k.b.dynamic&&!b.dynamic&&k.b.box&&b.box&&k.nx*nx+k.ny*ny>.7))return k;
    return null;
  }
  newStrike(car,b,nx,ny,v0,left){
    const S=car.strikes,k=S[0].on?S[1]:S[0];
    k.on=true;k.b=b;k.nx=nx;k.ny=ny;k.v0=v0;k.depth=0;k.left=k.total=left;k.broke=left>0;k.quiet=0;k.bent=0;
    return k;
  }
  // The dent as drawn (Tools/debris.js), once, when it is done.
  railDone(k){
    if(k.bent>.03)this.mark(MARK.railDent,k.x,k.y,k.z,-k.nx,-k.ny,k.bent,0);
    k.bent=0;
  }
  // Contact lost before the crush was done (the car turned out of it).
  endStrike(k,car){
    k.on=false;
    if(k.bent)this.railDone(k);
    if(k.broke&&!k.b.down&&k.left<k.total*.5){k.b.down=true;if(k.b.group)for(const q of k.b.group)q.down=true;this.stats.breaks++;car.knocked++;
      this.event(k.b,-k.nx*2,-k.ny*2,.5,0,.5,k.b.x,k.b.y);}
  }
  // The body goes on over its wheels: nose down in a frontal, over towards the
  // struck side in a side hit (centre of mass above the bumper's push).
  throwBody(car,ax,ay){
    const R=car.ride,arm=.1;
    R.vp=clamp(R.vp+ax*arm/CAR.pitchInertia,-1.1,1.1);
    R.vr=clamp(R.vr+ay*arm/(CAR.rollInertia*2.5),-1.3,1.3);
  }

  curvature(s){
    const a=this.frame(s-.5),ax=a.tx,ay=a.ty,b=this.frame(s+.5);
    return Math.asin(clamp(ax*b.ty-ay*b.tx,-1,1));
  }

  // Only the trial hit counter shares this episode. Keep every physical
  // contact, damage event, engine cut and speed-loss charge independent.
  scoreEdge(car,side){
    if(car.scoredEdge!==side)car.hits++;
    car.scoredEdge=side;
    car.edgeAway=0;
  }

  // Rails, walls and banks along the road, per side: the car's deepest
  // corner past the boundary is a contact on a rigid, fixed surface, solved
  // like any other (round 2: the old barrier model, which turned the car
  // back down the road and sprang it off, is gone). Restitution near zero,
  // friction along the face, the push-out along the boundary's own normal.
  edges(car,dt,prior){
    const cr=Math.cos(car.relativeYaw),sr=Math.sin(car.relativeYaw);
    let pressed=false,endFace=0,ends=0,endSide=0;
    for(let side=-1;side<=1;side+=2){
      const k=side<0?0:1;
      let worst=-Infinity,kind=0,wi=0,wx=0,wy=0;
      for(let c=0;c<4;c++){
        const lx=c&1?CAR.front:CAR.rear,ly=c&2?CAR.half:-CAR.half;
        const ds=lx*cr-ly*sr,du=lx*sr+ly*cr;
        const s=car.s+ds,i=this.index(s);
        const u=side*(car.offset+du),p=u-this.sideLimit(k,s,i);
        // Keep resting contact across a stopped tick. A signed sample
        // number records the face we approached and from which direction.
        if(car.endFace){
          const dir=Math.sign(car.endFace),j=Math.abs(car.endFace)-1;
          if(i===j-dir&&Math.abs(s-(j-.5*dir)*this.step2)<.001&&u>this.limit[k][j]+END_STEP){
            pressed=true;endFace=car.endFace;
          }
        }
        if(p>worst){worst=p;kind=this.sideKind;wi=i;wx=lx;wy=ly;}
      }
      if(k){
        const depth=this.tipDepth(car,cr,sr);
        if(depth>worst&&depth>0){
          const tip=this.railTip;
          worst=depth;kind=tip.kind;wi=this.index(tip.s);wx=tip.x;wy=tip.y;
        }
      }
      // A narrow bank step can enter the flank between two clear corners.
      // Test its inner tip in car space, just as for the fitted slice.
      // Only catch a fresh crossing of the road-facing side of the tip.
      // An already embedded tip must not shove the car off an end stop.
      // Leave glancing scrapes to the corners when the entire flank
      // spans less than one step across the road.
      const oblique=Math.abs(sr)*(CAR.front-CAR.rear)>END_STEP;
      if(!ends&&prior?.relativeYaw!=null&&worst<END_STEP&&
         (oblique||car.scoredEdge===side)&&Math.abs(cr)>.001){
        const L=this.limit[k],last=this.index(car.s+2.5);
        for(let i=this.index(car.s-2.5)+1;i<=last;i++){
          const drop=L[i-1]-L[i];
          if(Math.abs(drop)<=END_STEP||Math.abs(drop)>END_WIDTH)continue;
          const j=drop>0?i:i-1,seam=(i-.5)*this.step2,u=side*L[j];
          const ds=seam-car.s,du=u-car.offset;
          const x=ds*cr+du*sr,y=du*cr-ds*sr;
          if(x<=CAR.rear||x>=CAR.front)continue;
          const flank=CAR.half*Math.sign(side*cr);
          // Count separation from this tip too. The corners can clear
          // the bank while the door is still within the same scrape.
          if(car.scoredEdge===side&&Math.abs(y-flank)<EDGE_CLEAR&&worst<0)worst=0;
          if(!oblique||Math.abs(y)>=CAR.half)continue;
          const depth=(flank-y)/(side*cr),along=x+side*depth*sr;
          if(depth<=worst||depth>=END_STEP||along<=CAR.rear||along>=CAR.front)continue;
          const oldY=(u-prior.offset)*Math.cos(prior.relativeYaw)-(seam-prior.s)*Math.sin(prior.relativeYaw);
          if(Math.sign(flank)*oldY<CAR.half-1e-8)continue;
          worst=depth;wi=j;kind=this.limitKind[k][j];wx=along;wy=flank;
        }
      }
      if(car.scoredEdge===side){
        car.edgeAway=worst>0?0:car.edgeAway+dt;
        if(worst<=-EDGE_CLEAR||car.edgeAway+1e-9>=EDGE_QUIET)car.scoredEdge=0;
      }
      if(worst<=0)continue;
      // A rotating corner can cross a square end even with the centre
      // stationary. Resolve along the station axis at the sample seam,
      // including the corner's angular velocity in the impulse below.
      let end=0;
      if(worst>END_STEP&&prior?.relativeYaw!=null&&ends<4){
        const s0=prior.s+wx*Math.cos(prior.relativeYaw)-wy*Math.sin(prior.relativeYaw);
        const s1=car.s+wx*cr-wy*sr;
        const from=this.index(s0),dir=wi-from;
        // On narrower steps keep glancing scrapes. Stop at the seam if
        // rollback with the new yaw still buries over half a car width.
        const drop=this.limit[k][from]-this.limit[k][wi];
        if(Math.abs(dir)===1&&(drop>END_WIDTH||
            (drop>END_STEP&&worst>CAR.half&&this.index(this.prevS+wx*cr-wy*sr)===wi))){
          const seam=(from+.5*dir)*this.step2;
          car.s+=seam-s1-dir*1e-7;
          end=dir;endSide=side;endFace=(wi+1)*dir;ends++;
        }
      }
      // A seam correction replaces rollback only on the side it resolved.
      if(endSide!==side&&worst>END_STEP&&Math.abs(car.s-this.prevS)<8&&car.s!==this.prevS){
        // Deeper than a step can go: the car came round the end of the
        // boundary (out of a junction mouth, past a rail's end). That end
        // is a wall across its path: back to where it was, its speed along
        // the road taken out (and none given back).
        car.s=this.prevS;
        const c=Math.cos(car.relativeYaw),sn=Math.sin(car.relativeYaw);
        const along=c*car.speed-sn*car.lateral,across=sn*car.speed+c*car.lateral,before=car.speed;
        const a2=-.02*along;
        car.speed=c*a2+sn*across;car.lateral=-sn*a2+c*across;car.wheelSpeed+=car.speed-before;
        const f=this.frame(car.s);
        this.impact(car,'wall',Math.abs(along)*1.02,f.x,f.y,f.z+.4);
        const fy=Math.atan2(f.ty,f.tx),ux=-Math.sign(along)*f.tx,uy=-Math.sign(along)*f.ty;
        if(Math.abs(along)>HARD&&!car.carShoveFresh){car.contacts=(car.contacts||0)+1;this.scoreEdge(car,side);} // rivals lane: a car's shove is not a wall hit
        this.hardHit(car,Math.abs(along),wx,wy,ux,uy,Math.cos(fy+car.relativeYaw),Math.sin(fy+car.relativeYaw),'wall',f.x,f.y,true);
        side-=2;continue;   // this side again, from there
      }
      pressed=true;
      // The boundary's slope along the road (a rail's flared end, a bank
      // closing in): its normal leans by it.
      // Never tilt the side normal towards a gap beyond the end.
      // Keep the continuous half of the stencil on a flared approach.
      const L=this.limit[k],here=L[wi];
      const prev=L[Math.max(0,wi-1)],next=L[Math.min(this.n-1,wi+1)];
      const left=Math.abs(prev-here)>END_STEP?here:prev;
      const right=Math.abs(next-here)>END_STEP?here:next;
      const g=clamp((right-left)/(2*this.step2),-1.5,1.5);
      const f=this.frame(car.s);
      const ln=Math.hypot(1,g);
      // Normal pushing the car back onto the road, in road (along, across) terms, then world.
      const na=end?-end:g/ln,nu=end?0:-side/ln;
      const nx=na*f.tx-nu*f.ty,ny=na*f.ty+nu*f.tx;
      // The deepest corner, in the world.
      const yaw=Math.atan2(f.ty,f.tx)+car.relativeYaw,cy=Math.cos(yaw),sy=Math.sin(yaw);
      const x1=f.x-f.ty*car.offset,y1=f.y+f.tx*car.offset;
      const rx=wx*cy-wy*sy,ry=wx*sy+wy*cy;
      // Like the previous end stop, leave tangential travel free.
      const E=end?END_FACE:EDGES[kind];
      const fresh=!car.onEdge;
      const v0=Math.hypot(car.speed,car.lateral);
      // rivals lane: an edge episode another car's shove started (race.js marks carShoveFresh within car-contact's WAIVE) costs no hit, fee or engine cut.
      const waived=car.carShoveFresh?[car.contacts,car.hits,car.penaltyDue,car.wallPenalty,car.wallTime]:null;
      const dv=this.solid(car,rx,ry,nx,ny,E.e,E.mu,cy,sy,dt);
      // Out along the across-road direction (the deepest corner exactly onto the face).
      if(!end)car.offset-=side*worst;
      if(fresh)car.contacts=(car.contacts||0)+1;
      const px=x1+rx,py=y1+ry;
      if(fresh||dv>.6)this.impact(car,E.sound,dv,px,py,f.z+.4,E.name);
      if(fresh&&dv>HARD)this.scoreEdge(car,side);
      this.hardHit(car,dv,wx,wy,nx,ny,cy,sy,E.name,px,py,fresh);
      this.edgeCharge(car,v0);
      if(waived)[car.contacts,car.hits,car.penaltyDue,car.wallPenalty,car.wallTime]=waived; // rivals lane
      // The rail gives: a dent in it (and the boundary there) for a hard hit.
      if(fresh&&kind===1&&dv>3)this.railDent(k,wi,clamp(.038*dv,.08,.58),px,py,f.z,-nx,-ny);
      // A scrape mark on a wall or a rail where the body slides along it.
      if(this.slideSpeed>2)this.mark(kind===1?MARK.railScrape:kind===0?MARK.dirt:MARK.scrape,px,py,f.z+.45,-nx,-ny,this.slideSpeed,dv);
      this.scuff(car,wx,wy,nx,ny,cy,sy,this.slideSpeed,dt);
      car.edgeKind=E.name;
      // Recheck the other corners after moving along the road. Bound
      // this to four end hits even if wedged between opposing faces.
      if(end){car.onEdge=true;side-=2;}
    }
    car.endFace=endFace;car.onEdge=pressed;
  }

  // A contact on something fixed at car-relative point (rx, ry) with the
  // normal (nx, ny) pushing the car out: the normal impulse with
  // restitution e, Coulomb friction mu along the face. Returns the change
  // of the contact point's speed (m/s); the sliding speed along the face
  // is left in this.slideSpeed. The friction's deceleration is fed to the
  // scrape telemetry (rear-drive.js align: pose().scrape, sparks, sound).
  solid(car,rx,ry,nx,ny,e,mu,cy,sy,dt){
    const m=CAR.mass,I=m*tune.inertia;
    let Vx=car.speed*cy-car.lateral*sy,Vy=car.speed*sy+car.lateral*cy,w=car.yawRate;
    const vpx=Vx-w*ry,vpy=Vy+w*rx,vn=vpx*nx+vpy*ny;
    const tx=-ny,ty=nx,vt=vpx*tx+vpy*ty;
    this.slideSpeed=Math.abs(vt);
    if(vn>=0)return 0;
    const rn=rx*ny-ry*nx,kN=1/m+rn*rn/I;
    const j=-(1+e)*vn/kN;
    const rt=rx*ty-ry*tx,kT=1/m+rt*rt/I;
    const jt=clamp(-vt/kT,-mu*j,mu*j);
    const Jx=j*nx+jt*tx,Jy=j*ny+jt*ty;
    Vx+=Jx/m;Vy+=Jy/m;w+=(rx*Jy-ry*Jx)/I;
    const before=car.speed;
    car.speed=Vx*cy+Vy*sy;car.lateral=-Vx*sy+Vy*cy;car.yawRate=clamp(w,-8,8);
    car.wheelSpeed+=car.speed-before;
    car.wallDecel=(car.wallDecel||0)+Math.abs(jt)/m/dt;
    return Math.hypot(Jx,Jy)/m;
  }
  // Speed an edge episode takes, charged by crashCharge past a `CHARGE.free`
  // km/h kiss (served into the clock by browser-drive.js), so leaning on a
  // rail never pays.
  edgeCharge(car,v0){
    const v=Math.hypot(car.speed,car.lateral);
    if(!(car.edgeQuiet<1)){car.edgeLoss=0;car.edgeCharged=0;car.edgeV=v0;}
    car.edgeQuiet=0;
    car.edgeLoss=Math.max(car.edgeLoss,car.edgeV-v);
    const due=crashCharge(car.edgeLoss*3.6-CHARGE.free);
    if(due>car.edgeCharged){const d=due-car.edgeCharged;car.penaltyDue=(car.penaltyDue||0)+d;car.wallPenalty=(car.wallPenalty||0)+d;car.edgeCharged=due;}
  }
  // A dent pushed into a guard rail: the boundary moves back with it (and
  // Tools/debris.js bends the drawn beam and posts the same way).
  railDent(k,i,depth,x,y,z,dx,dy){
    if(!this.limit0||(k===1&&this.fixedRail[i]))return;
    const L=this.limit[k],n=Math.round(3/this.step2);
    const extra=depth-(L[i]-this.limit0[k][i]);
    if(extra<=0)return;
    for(let j=-n;j<=n;j++){
      const q=i+j;if(q<0||q>=this.n||this.limitKind[k][q]!==1||(k===1&&this.fixedRail[q]))continue;
      const w=.5+.5*Math.cos(Math.PI*j/(n+1));
      L[q]=Math.max(L[q],this.limit0[k][q]+depth*w);
    }
    this.mark(MARK.railDent,x,y,z,dx,dy,extra,0);
  }

  // What a hit leaves on the car: the engine cut that Tools/trial.js reads
  // as a counted hit, for a few seconds a steering pull and a dragging
  // corner (Full damage only), and damage where it struck.
  hardHit(car,dv,lx,ly,nx,ny,cy,sy,kind,px,py,fresh){
    if(fresh&&dv>HARD)car.wallTime=Math.max(car.wallTime||0,Math.min(.6,.06*dv));
    this.damage(car,dv,lx,ly,nx*cy+ny*sy,-nx*sy+ny*cy,kind,0);
    if(dv>4&&car.damageMode!=='off'&&car.damageMode!=='cosmetic'){
      // The normal impact speed drives lasting loss of drive. A square
      // nose hit loads the engine, a rear hit the differential. Glancing
      // scrapes, kerbs and ordinary parking knocks leave the driveline alone.
      if(fresh&&car.damage&&dv>11){
        const longitudinal=Math.abs(nx*cy+ny*sy);
        const severity=clamp((dv-11)/12,0,1)*longitudinal*(lx>1?1:lx< -1.3?.82:.28);
        car.damage.drivetrain+=(1-car.damage.drivetrain)*severity;
      }
      // A bent front wheel (a hard hit on the nose or a front corner, not a rail scrape) pulls to its side.
      if(lx>1&&dv>6&&!EDGE_KIND[kind]){car.pullHit=clamp(ly*.012*dv/4,-.04,.04);car.pullTime=4;}
      car.dragTime=Math.max(car.dragTime,clamp(dv*.4,0,4));car.dragDecel=clamp(.08*dv,0,1.2);
    }
    // A heavy stop leaves its tyre marks, and a very heavy one a stain.
    if(fresh&&dv>7){
      const yaw=Math.atan2(sy,cy),cx=px-(lx*cy-ly*sy),cyy=py-(lx*sy+ly*cy);
      for(let i=0;i<4;i++){
        const h=CAR.hubs[i];
        this.mark(MARK.skid,cx+h[0]*cy-h[1]*sy,cyy+h[0]*sy+h[1]*cy,0,Math.cos(yaw),Math.sin(yaw),Math.min(6,.35*dv),dv);
      }
      if(dv>10&&lx>0)this.mark(MARK.stain,cx+1.3*cy,cyy+1.3*sy,0,cy,sy,clamp(dv/20,.4,1),dv);
    }
  }
  // Damage by zone (0 front left, 1 front right, 2 left side, 3 right side,
  // 4 rear left, 5 rear right), and the parts that show it: lamps (0, 1
  // head, 2, 3 tail: 1 cracked, 2 out), mirrors (1 hanging, 2 gone), the
  // bonnet, the windscreen, steam, a wobbling wheel and a rubbing tyre.
  // (lx, ly) car-relative point, (nx, ny) car-relative push on the body.
  // Each change goes to car.damage.events for Tools/damage.js to draw.
  damage(car,dv,lx,ly,nx,ny,kind,slide){
    const D=car.damage;
    if(!D||car.damageMode==='off')return;
    // Normal speed, not road speed. Scraping along a rail or rolling
    // across a kerb cannot tear the bumper or a wheel off.
    if(dv>=15&&kind!=='kerb'&&kind!=='scrape'){
      if(Math.abs(lx)>1.5&&Math.abs(nx)>.5)D.loose|=lx>0?16:32;
      const hub=lx>0?1.265:-1.205;
      if(dv>=18&&Math.abs(ly)>.61&&Math.abs(ny)>.56&&Math.abs(lx-hub)<.55)
        D.loose|=1<<((lx>0?0:2)+(ly>0?1:0));
    }
    const end=lx>1?0:lx<-1.3?4:-1;
    const zone=end<0?(ly<0?2:3):end+(ly<0?0:1);
    const hit=clamp((dv-1.5)/14,0,1);
    const scrape=clamp(slide/25,0,1)*.02;
    if(hit<=0&&scrape<=0)return;
    const add=(z,share)=>{D.zone[z]=Math.min(1,D.zone[z]+share*(hit*(1-.4*D.zone[z])+scrape));};
    // An end hit near the middle (square on) shares between both corners.
    const wr=end<0?(ly<0?0:1):clamp(.5+ly/.9,0,1);
    if(end<0)add(zone,1);else{add(end,1-wr);add(end+1,wr);}
    for(let side=0;side<2;side++){
      const share=side?wr:1-wr;
      if(share<.3)continue;
      if(end===0&&dv>4)D.lamp[side]=Math.max(D.lamp[side],dv>8?2:1);
      if(end===4&&dv>4)D.lamp[2+side]=Math.max(D.lamp[2+side],dv>8?2:1);
      if(end===0&&dv>10)D.crack[side]=1;
      const wheel=end===0?side:end===4?2+side:-1;
      if(wheel>=0&&dv*share>7)D.wobble[wheel]=Math.max(D.wobble[wheel],clamp((dv*share-7)/8,.2,1));
    }
    const side=ly<0?0:1;
    // A side swipe near the door takes the mirror (it stands 0.1 to 0.35 m ahead of the centre of mass).
    if(lx>-.7&&lx<1.2&&Math.abs(ny)>.5&&(dv>2.2||slide>5&&dv>.6))D.mirror[side]=Math.min(2,D.mirror[side]+(dv>6||D.mirror[side]?2:1));
    if(end===0&&dv>8)D.bonnet=Math.max(D.bonnet,clamp((dv-8)/8,.3,1));
    const front=D.zone[0]+D.zone[1];
    if(end===0&&(dv>12||front>1.1))D.steam=Math.max(D.steam,dv>16||front>1.6?2:1);
    D.rub=Math.max(D.rub,D.wobble[0],D.wobble[1],D.wobble[2],D.wobble[3],front>1.2?.5:0);
    const e=D.events[D.serial%D.events.length];
    e.id=++D.serial;e.zone=zone;e.lx=lx;e.ly=ly;e.nx=nx;e.ny=ny;e.dv=dv;e.slide=slide;e.kind=kind;
  }
  // A body sliding along something: scuffs where it rubs (a light, steady
  // event every 0.3 m of sliding), and the damage a long scrape adds up to.
  scuff(car,lx,ly,nx,ny,cy,sy,slide,dt){
    if(slide<1.5||!car.damage)return;
    car.scuffRun=(car.scuffRun||0)+slide*dt;
    if(car.scuffRun<.3)return;
    car.scuffRun=0;
    this.damage(car,0,lx,ly,nx*cy+ny*sy,-nx*sy+ny*cy,'scrape',slide);
  }
  // A mark left on the world for Tools/debris.js: scrapes on walls and
  // rails, dents in rails, rubber on a kerb face, tyre marks and stains
  // after a heavy stop, chips. (x, y, z) where, (dx, dy) the face's normal
  // or the direction, a and b sizes. Scrapes no closer than 0.5 m apart.
  mark(type,x,y,z,dx,dy,a,b){
    if(type<=MARK.dirt||type===MARK.kerb){
      const l=this.lastMark;
      if((x-l[type*2])**2+(y-l[type*2+1])**2<.25)return;
      l[type*2]=x;l[type*2+1]=y;
    }
    const e=this.marks[this.markSerial%this.marks.length];
    e.id=++this.markSerial;e.type=type;e.x=x;e.y=y;e.z=z;e.dx=dx;e.dy=dy;e.a=a;e.b=b;
  }

  // Each wheel finds its ground: road, kerb, verge, island. Climbing a
  // kerb face needs an angle or speed into it; otherwise the tyre rides
  // along the face. A fast square hit on a full kerb is an impact.
  wheels(car,dt,f){
    const yaw=this.pp[5];
    const R=car.ride,cy=Math.cos(yaw),sy=Math.sin(yaw);
    const fx=f.x-f.ty*car.offset,fy=f.y+f.tx*car.offset;
    const Vx=car.speed*cy-car.lateral*sy,Vy=car.speed*sy+car.lateral*cy,w=car.yawRate;
    const cr=Math.cos(car.relativeYaw),sr=Math.sin(car.relativeYaw);
    let gripF=0,gripR=0,drag=0,placed=0;
    for(let i=0;i<4;i++){
      if(R.cool[i]>0)R.cool[i]-=dt;
      const set=R.zone[i]<0;
      if(set)placed++;
      const hub=CAR.hubs[i],lx=hub[0],ly=hub[1];
      const ds=lx*cr-ly*sr,du=lx*sr+ly*cr;
      const s=car.s+ds,u=car.offset+du,a=Math.abs(u),side=u<0?-1:1,k=u<0?0:1;
      const j=this.index(s),wid=this.W[j],kh=this.kerbH[k][j],kw=this.kerbW[k][j],vg=this.verge[k][j];
      // Wheel velocity across the road (outwards positive) and along it.
      const rx=lx*cy-ly*sy,ry=lx*sy+ly*cy;
      const vpx=Vx-w*ry,vpy=Vy+w*rx;
      const vAcross=(-vpx*f.ty+vpy*f.tx)*side,vAlong=vpx*f.tx+vpy*f.ty;
      let was=R.zone[i];
      if(was>0&&R.side[i]!==side)was=0;
      const patch=CAR.patch,onKerb=a+patch>wid&&a-patch<wid+kw;
      // Placed (a reset, a practice start, a recovery): stand where it is.
      if(was<0)was=onKerb?1:a<wid?0:2;
      const hIn=kh,hOut=kh-vg;
      let zone;
      if(was===0){
        if(onKerb||a>=wid+kw){
          // The tyre meets the inner face (road to kerb top).
          if(hIn<=.015||this.climb(car,i,hIn,vAcross,vAlong,rx,ry,f,side,yaw,wid-(a+patch)))zone=onKerb?1:2;
          else zone=0;
        }else zone=0;
      }else if(was===1)zone=onKerb?1:a<wid?0:2;   // stepping off is free
      else{
        if(onKerb||a<wid){
          // From the verge over the outer face.
          if(hOut<=.015||this.climb(car,i,hOut,-vAcross,vAlong,rx,ry,f,-side,yaw,(a-patch)-(wid+kw)))zone=onKerb?1:0;
          else zone=2;
        }else zone=2;
      }
      let target=zone===0?0:zone===1?kh:vg,surf=zone===0?0:zone===1?1:this.surface[k][j];
      // Islands (medians): climbed with a jolt.
      const wx=fx+rx,wy=fy+ry;
      const hi=this.islandAt(wx,wy,s)?this.islandH:0;
      if(hi>0&&hi>target){target=hi;surf=1;was=zone;}
      // Stepping up without a face check (a kerb met end-on in a mouth or
      // the slice's rolled margin): a jolt in proportion.
      if(!set&&target>R.lvl[i]+.015&&was===zone)this.jolt(car,i,target-R.lvl[i],Math.hypot(vAlong,vAcross),'kerb',wx,wy,f.z);
      if(zone===1&&was===0)car.kerbs++;
      // Off a step: the wheel drops and lands again (a thump for the sound and the camera).
      if(!set&&target<R.lvl[i]-.03&&Math.abs(vAlong)>2)this.impact(car,'kerb',1+10*(R.lvl[i]-target),wx,wy,f.z);
      // Along a kerb top: a knock at each stone joint.
      if(zone===1&&!set&&Math.abs(vAlong)>3){
        const jn=Math.floor(s/KERB.joint);
        if(jn!==R.joint[i]){
          R.joint[i]=jn;
          // A tyre unloading as the body rises transmits less of the
          // knock. At full droop repeated joints must not pump it higher.
          const extension=R.z+R.p*lx+R.r*ly-target;
          const load=clamp(1-extension*CAR.spring/(CAR.mass*G/4),0,1);
          const J=load*(.006+.0006*Math.min(40,Math.abs(vAlong)));
          R.vz+=J;R.vp+=J*lx/CAR.pitchInertia;R.vr+=J*ly/CAR.rollInertia;
        }
      }
      R.prevLvl[i]=R.lvl[i];
      R.lvl[i]=target;R.zone[i]=zone;R.side[i]=side;R.surf[i]=surf;
      const S=SURFACES[surf];
      R.grip[i]=S.grip;
      if(i<2)gripF+=S.grip/2;else gripR+=S.grip/2;
      drag+=S.drag/4;
    }
    car.groundGrip[0]=gripF;car.groundGrip[1]=gripR;
    // Split friction: braking (or driving) with one side on gravel, sand or
    // grass, the grippier side's tyres take more of the force: a yaw moment
    // of half the difference times the longitudinal force times the half
    // track (towards the grippy side under braking, the loose one under power).
    const gL=(R.grip[0]+R.grip[2])/2,gRt=(R.grip[1]+R.grip[3])/2;
    if(gL!==gRt&&Math.abs(car.speed)>2&&placed<4){
      const ax=car.accel||0;
      car.yawRate=clamp(car.yawRate+(gRt-gL)/((gL+gRt)/2)*(-ax)*.75*.8/tune.inertia*dt*Math.sign(car.speed),-8,8);
    }
    if(placed===4){
      // Placed on its wheels: the body settles there at once (no fall, no jolt).
      const L=R.lvl,H=CAR.hubs;
      R.p=((L[0]+L[1])-(L[2]+L[3]))/2/(H[0][0]-H[2][0]);R.r=((L[1]+L[3])-(L[0]+L[2]))/2/(H[1][1]-H[0][1]);
      R.z=(L[0]+L[1]+L[2]+L[3])/4-R.p*(H[0][0]+H[2][0])/2;R.vz=R.vp=R.vr=0;
    }
    if(drag>0&&car.speed){
      const loss=Math.min(Math.abs(car.speed),drag*dt)*Math.sign(car.speed);
      car.speed-=loss;car.wheelSpeed-=loss;
    }
  }
  // A tyre meeting a step of height h at vAcross (into the face) and
  // vAlong: climbs (true) or rides along the face (false: the car is held
  // at the face and its velocity into it taken out at the wheel).
  climb(car,i,h,vIn,vAlong,rx,ry,f,side,yaw,gap){
    const K=KERB,R=car.ride;
    const angle=Math.atan2(Math.max(0,vIn),Math.abs(vAlong));
    const v=Math.hypot(vIn,vAlong);
    const need=K.speed*Math.sqrt(2*G*h);
    const up=vIn>0&&(h<=.055||v>K.road&&vIn>K.into&&h<K.tall||angle>K.angle[0]+K.angle[1]*h||vIn>need||v<K.park[0]&&vIn>.15&&angle>K.park[1]);
    const nx=-f.ty*side,ny=f.tx*side;  // outwards across the road
    const m=CAR.mass,I=m*tune.inertia;
    const cy=Math.cos(yaw),sy=Math.sin(yaw);
    if(!up){
      if(vIn<=0&&gap>=0)return false;
      // Held at the face: take out the wheel's velocity into it, with the
      // shoulder scrubbing along the stone, and set the car back to the face.
      const rn=rx*ny-ry*nx,kN=1/m+rn*rn/I;
      const j=Math.max(0,vIn)/kN;
      const tx=f.tx,ty=f.ty,rt=rx*ty-ry*tx,kT=1/m+rt*rt/I;
      const jt=clamp(-vAlong/kT,-K.mu*j,K.mu*j);
      this.apply(car,-j*nx+jt*tx,-j*ny+jt*ty,rx,ry,cy,sy,K.spin);
      this.kick(car,i,side,vIn);
      if(gap<0)car.offset+=side*Math.max(gap,-.25);
      R.blocked[i]=1;
      if(j/m>.4)this.impact(car,'kerb',j/m,f.x,f.y,f.z);
      if(Math.abs(vAlong)>3&&vIn>.05)this.mark(MARK.kerb,f.x-f.ty*car.offset+rx,f.y+f.tx*car.offset+ry,f.z+h*.5,-nx,-ny,Math.abs(vAlong),h);
      return false;
    }
    R.blocked[i]=0;
    // Climbing: the tyre's geometry takes some of the speed into the face,
    // rolling over the step some forward speed; a fast square hit on a full
    // kerb is a hit.
    const r=CAR.tyre,cosA=(r-Math.min(h,.9*r))/r;
    const hard=h>=K.full&&vIn>K.impact;
    const quarter=m/4;
    const jn=quarter*vIn*(1-cosA)*(hard?1.6:K.normalLoss);
    const jr=quarter*Math.abs(vAlong)*(h/r)*K.rollLoss*Math.sign(vAlong);
    this.apply(car,-jn*nx-jr*f.tx,-jn*ny-jr*f.ty,rx,ry,cy,sy,hard?3.5*K.spin:K.spin);
    this.jolt(car,i,h,v,'kerb',f.x,f.y,f.z,hard);
    this.kick(car,i,side,vIn);
    this.mark(MARK.kerb,f.x-f.ty*car.offset+rx,f.y+f.tx*car.offset+ry,f.z+h*.5,-nx,-ny,Math.abs(vAlong),h);
    if(hard){
      const dv=Math.hypot(jn,jr)/m;
      car.contacts=(car.contacts||0)+1;
      // The trailing wheel can climb the kerb during a scored rail strike.
      const edgeSide=R.zone[i]===2?-side:side; // outer face reverses the normal
      if(car.scoredEdge!==edgeSide)car.hits++;
      car.wallTime=Math.max(car.wallTime||0,Math.min(.5,.05*vIn));
      if(car.damageMode!=='off'&&car.damageMode!=='cosmetic'){
        if(i<2){car.pullHit=clamp(side*.004*vIn,-.035,.035);car.pullTime=3;}
        car.dragTime=Math.max(car.dragTime,2.5);car.dragDecel=clamp(.06*vIn,0,.9);
      }
      this.impact(car,'kerb',Math.max(dv,vIn*.6),f.x,f.y,f.z);
      // The wheel takes it: a bent rim wobbles and rubs (damage), a chip off the kerb.
      const hub=CAR.hubs[i],lcy=Math.cos(yaw),lsy=Math.sin(yaw);
      this.damage(car,vIn*1.25,hub[0]+(i<2?.5:-.5),hub[1]*1.15,-(nx*lcy+ny*lsy),-(-nx*lsy+ny*lcy),'kerb',0);
      this.mark(MARK.chip,f.x-f.ty*car.offset+rx,f.y+f.tx*car.offset+ry,f.z+h,nx,ny,vIn,1);
    }
    return true;
  }
  // A front tyre meeting a kerb jerks the steering towards it for a moment.
  kick(car,i,side,vIn){
    if(i>1||car.pullTime>KERB.kickTime)return;
    car.pullHit=clamp(side*KERB.kick*vIn,-.03,.03);car.pullTime=KERB.kickTime;
  }
  apply(car,Jx,Jy,rx,ry,cy,sy,spin=Infinity){
    const m=CAR.mass,I=m*tune.inertia;
    let Vx=car.speed*cy-car.lateral*sy,Vy=car.speed*sy+car.lateral*cy;
    Vx+=Jx/m;Vy+=Jy/m;
    car.yawRate=clamp(car.yawRate+clamp((rx*Jy-ry*Jx)/I,-spin,spin),-8,8);
    const before=car.speed;
    car.speed=Vx*cy+Vy*sy;car.lateral=-Vx*sy+Vy*cy;
    car.wheelSpeed+=car.speed-before;
  }
  // A wheel rising h: the corner gets an upward kick for the time the
  // tyre takes to roll up the step, a thump for the sound, a shake.
  jolt(car,i,h,v,kind,x,y,z,hard=false){
    const R=car.ride,K=KERB;
    // One kick per wheel per step up (a wheel see-sawing on an edge does not pump the body).
    if(R.cool[i]>0)return;
    R.cool[i]=.15;
    const rise=Math.sqrt(2*CAR.tyre*h)/Math.max(v,.5);
    // Keep the original thump and shake. Limit what reaches the body,
    // especially when the wheel was already hanging before this step.
    const kick=Math.min(1.6,K.lift*h/rise)*(hard?1.4:1);
    this.impact(car,kind,kick*1.6+(hard?4:0),x,y,z);
    if(R.lift[i]<=-.12)return;
    const hub=CAR.hubs[i],lx=hub[0],ly=hub[1];
    // Unit corner impulse on heave, pitch and roll (per unit mass).
    const J=Math.min(K.liftMost,kick)/4;
    R.vz+=J;R.vp+=J*lx/CAR.pitchInertia;R.vr+=J*ly/CAR.rollInertia;
  }

  // Heave, pitch and roll on four springs and dampers over the wheel heights.
  body(car,dt){
    const R=car.ride,k=CAR.spring/CAR.mass,c=CAR.damper/CAR.mass,n=2,h=dt/n;
    for(let it=0;it<n;it++){
      let Fz=0,Mp=0,Mr=0;
      for(let i=0;i<4;i++){
        const hub=CAR.hubs[i],lx=hub[0],ly=hub[1];
        // Keep the exact contact height for the face and grip tests.
        // Spring and visible hub share the same travel, limited to 4 m/s
        // (about three ticks to compress fully from rest at 120 Hz).
        const gap=R.lvl[i]-(R.z+R.p*lx+R.r*ly);
        const target=clamp(gap,-.13,CAR.travel+.02);
        R.lift[i]+=clamp(target-R.lift[i],-4*h,4*h);
        const comp=R.lift[i];
        const rate=-(R.vz+R.vp*lx+R.vr*ly);
        let F=k*comp+c*rate;
        // Once on the stop, allow another 2 cm of tyre compression to
        // support the body on tall islands without storing the whole step.
        if(comp>CAR.travel){
          const tyre=clamp(gap-target,0,.02);
          F+=15*k*(comp-CAR.travel+tyre)+Math.max(0,2*c*rate);
        }
        // A spring can only push: with the corner unloaded the wheel hangs
        // and the corner falls under its share of the weight.
        F=Math.max(F,-G/4);
        Fz+=F;Mp+=F*lx;Mr+=F*ly;
      }
      R.vz=clamp(R.vz+Fz*h,-2.5,2.5);R.vp+=Mp/CAR.pitchInertia*h;R.vr+=Mr/CAR.rollInertia*h;
      R.z+=R.vz*h;R.p+=R.vp*h;R.r+=R.vr*h;
      // At speed all four contact patches can climb an island before
      // the rate-limited springs catch up. Enforce the common bump stop
      // without adding rebound energy or lifting the car on a single kerb.
      const floor=Math.min(R.lvl[0],R.lvl[1],R.lvl[2],R.lvl[3])-CAR.travel-.02;
      if(R.z<floor){R.z=floor;R.vz=Math.max(0,R.vz);}
    }
  }

  // Follow displaced cars across station buckets, including on retry.
  reindex(b,s){this.relist(this.hot,b,s);this.relist(this.grid,b,s);b.s=s;}
  relist(grid,b,s){
    const r=b.reach+1,last=grid.length-1;
    const lo=Math.max(0,Math.floor((b.s-r)/BUCKET)),hi=Math.min(last,Math.floor((b.s+r)/BUCKET));
    const a=Math.max(0,Math.floor((s-r)/BUCKET)),z=Math.min(last,Math.floor((s+r)/BUCKET));
    for(let i=lo;i<=hi;i++)if(i<a||i>z){
      const list=grid[i];
      const j=list.indexOf(b);
      for(let k=j+1;k<list.length;k++)list[k-1]=list[k];
      list.pop();
    }
    for(let i=a;i<=z;i++)if(i<lo||i>hi){
      // Preserve build order for equal-time contacts and retries.
      const list=grid[i];
      let j=list.length;
      while(j&&list[j-1].id>b.id){list[j]=list[j-1];j--;}
      list[j]=b;
    }
  }

  // A parked row absorbs a secondary impact. Stop short of the next
  // vehicle instead of sliding through it. Test both boxes' face normals.
  parkedBlocked(b,x,y,c,sn){
    const lo=Math.max(0,Math.floor((b.s-b.reach-1)/BUCKET));
    const hi=Math.min(this.grid.length-1,Math.floor((b.s+b.reach+1)/BUCKET));
    for(let i=lo;i<=hi;i++)for(const other of this.grid[i]){
      if(other===b||!other.dynamic||other.down)continue;
      const dx=x-other.x,dy=y-other.y,r=b.reach+other.reach;
      if(dx*dx+dy*dy>=r*r)continue;
      const a=Math.abs(c*other.c+sn*other.sn),h=Math.abs(c*other.sn-sn*other.c);
      if(Math.abs(dx*c+dy*sn)<b.hl+a*other.hl+h*other.hw&&
         Math.abs(dy*c-dx*sn)<b.hw+a*other.hw+h*other.hl&&
         Math.abs(dx*other.c+dy*other.sn)<other.hl+a*b.hl+h*b.hw&&
         Math.abs(dy*other.c-dx*other.sn)<other.hw+a*b.hw+h*b.hl)return true;
    }
    return false;
  }

  // Parked cars shoved: slide on locked tyres, turn a little, rock.
  slide(dt){
    for(let j=this.moving.length-1;j>=0;j--){
      const b=this.moving[j];
      // Dry, locked contact (effective friction coefficient 1). The
      // ground can resist sustained drive but still allows an impact slide.
      const v=Math.hypot(b.vx,b.vy),decel=G*dt;
      if(v<=decel){b.vx=b.vy=0;}else{b.vx-=b.vx/v*decel;b.vy-=b.vy/v*decel;}
      b.w*=Math.exp(-3*dt);
      if(b.vx||b.vy||b.w){
        const x=b.x+b.vx*dt,y=b.y+b.vy*dt,yaw=b.yaw+b.w*dt,c=Math.cos(yaw),sn=Math.sin(yaw);
        if(this.parkedBlocked(b,x,y,c,sn))b.vx=b.vy=b.w=0;
        else{
          b.x=x;b.y=y;b.yaw=yaw;b.c=c;b.sn=sn;
          this.reindex(b,this.project(x,y,b.s,this.flat).s);
        }
      }
      b.rock*=Math.exp(-dt/.8);
      if(v<=decel&&Math.abs(b.w)<.01&&b.rock<.02){b.w=0;this.moving.splice(j,1);}
    }
  }

  flatten(car){
    const P=this.pose(car,this.flat),pp=this.pp;
    const s3=pp[3],s4=pp[4],s5=pp[5],s0=pp[0],s1=pp[1],s2=pp[2];
    pp[0]=pp[3]=P.x;pp[1]=pp[4]=P.y;pp[2]=pp[5]=P.yaw;
    const k0=Math.max(0,Math.floor((car.s-6)/BUCKET)),k1=Math.min(this.grid.length-1,Math.floor((car.s+6)/BUCKET));
    for(let k=k0;k<=k1;k++){const list=this.grid[k];for(let j=0;j<list.length;j++){
      const b=list[j];
      if(b.down||b.dynamic||!(b.breakJ<1000))continue;
      if(this.sweep(b)&&this.hit.depth>.02){
        this.fell(b);this.stats.breaks++;car.knocked++;
        this.event(b,car.speed*Math.cos(P.yaw)*.5,car.speed*Math.sin(P.yaw)*.5,.3,0,.3,b.x,b.y);
      }
    }}
    pp[0]=s0;pp[1]=s1;pp[2]=s2;pp[3]=s3;pp[4]=s4;pp[5]=s5;
  }

  // Deepest overlap of the car's box with anything standing, and past the
  // side boundaries. Reuse the result in the solver's post check.
  overlap(car,out={}){
    const P=this.pose(car,this.overlapPose),pp=this.pp;
    this.boxOf(car);
    pp[0]=pp[3]=P.x;pp[1]=pp[4]=P.y;pp[2]=pp[5]=P.yaw;
    let worst=0,what=null;
    const k0=Math.max(0,Math.floor((car.s-6)/BUCKET)),k1=Math.min(this.grid.length-1,Math.floor((car.s+6)/BUCKET));
    for(let k=k0;k<=k1;k++)for(const b of this.grid[k]){
      if(b.down)continue;
      if(this.sweep(b)&&this.hit.depth>worst){worst=this.hit.depth;what=b;}
    }
    if(this.terrain){out.depth=worst;out.what=what;return out;}
    const cy=Math.cos(car.relativeYaw),sy=Math.sin(car.relativeYaw);
    for(let side=-1;side<=1;side+=2)for(let c=0;c<4;c++){
      const lx=c&1?CAR.front:CAR.rear,ly=c&2?CAR.half:-CAR.half;
      const s=car.s+lx*cy-ly*sy,p=side*(car.offset+lx*sy+ly*cy)-this.sideLimit(side<0?0:1,s,this.index(s));
      if(p>worst){worst=p;what='edge';}
    }
    const depth=this.tipDepth(car,cy,sy);
    if(depth>worst){worst=depth;what='edge';}
    out.depth=worst;out.what=what;return out;
  }

  // Stay on the approach side of the median and never gain station.
  // Check the whole footprint along the withdrawal and the first six
  // metres of straight driving. If boxed in, leave Backspace available.
  pinExit(car){
    const side=car.offset<0?-1:1;
    const probe={s:0,offset:0,relativeYaw:0,crushed:car.crushed,give:car.give};
    const near=this.laneExit(car,probe,side,[0,1.5,3,5]);
    if(near)return near;
    const {s,offset,relativeYaw}=car,w=this.frame(s).w;
    if(Math.abs(offset)<=w)return;
    if(side*relativeYaw<0){
      const across=this.acrossExit(car,probe,side,w);
      if(across)return across;
    }
    // Behind a parked row the nearest gap can be several bays back.
    // Only search farther from outside the carriageway, after exhausting
    // the short exits. Keep the same footprint and runout checks.
    if(!this.nearParkedCar(car,12))return;
    // Facing away from the road, withdraw tail first through a gap
    // too narrow to cross broadside. Ease away from the bank while
    // backing so the front corner has room to swing past a post.
    if(side*relativeYaw>=0){
      const across=side*Math.PI/2,inside=side*(w-CAR.half);
      for(const back of [0,3,4,5]){
        const at=s-back,u=offset-side*Math.min(1.5,back);
        if(at<0||back&&!this.clearPath(probe,s,offset,relativeYaw,at,u,relativeYaw)||
           !this.clearPath(probe,at,u,relativeYaw,at,inside,across))continue;
        const exit=this.lanesFrom(car,probe,side,at,inside,[back],across);
        if(exit)return exit;
      }
    }
    const far=this.laneExit(car,probe,side,[6.5,8.5,10.5,12]);
    if(far)return far;
    // A car between a shopfront and the fleet may have no room to
    // swing its tail. Check a path parallel to the row before turning.
    for(const back of [3,5,7]){
      if(s<back||!this.clearPath(probe,s,offset,relativeYaw,s-back,offset,relativeYaw))continue;
      const exit=this.lanesFrom(car,probe,side,s-back,offset,[back,back+1,back+3]);
      if(exit)return exit;
    }
    // Angled into a parked row, the rear corner can clip the previous
    // bay on a parallel retreat. First withdraw along the car axis, then
    // straighten outside the row before crossing at a gap farther back.
    if(side*relativeYaw<0)for(const retreat of [2.5,4]){
      const at=s-retreat*Math.cos(relativeYaw),u=offset-retreat*Math.sin(relativeYaw);
      if(at<0||!this.clearPath(probe,s,offset,relativeYaw,at,u,relativeYaw))continue;
      for(const back of [5,7,8.5,10.5,12]){
        if(s<back||!this.clearPath(probe,at,u,relativeYaw,s-back,u,0))continue;
        const exit=this.lanesFrom(car,probe,side,s-back,u,[back,back+1,back+3],0);
        if(exit)return exit;
      }
    }
  }

  // Only extend the search near a parked vehicle. A tight exit at a
  // lone tree or post should keep the existing short recovery policy.
  nearParkedCar(car,radius){
    const p=this.pose(car,this.overlapPose);
    const lo=Math.max(0,Math.floor((car.s-radius)/BUCKET));
    const hi=Math.min(this.grid.length-1,Math.floor((car.s+radius)/BUCKET));
    for(let i=lo;i<=hi;i++)for(const b of this.grid[i]){
      if(b.kind==='car'&&!b.down&&Math.hypot(b.x-p.x,b.y-p.y)<=radius)return true;
    }
    return false;
  }

  acrossExit(car,probe,side,w){
    const {s,offset,relativeYaw}=car;
    // A post at the nose and a bank at the tail can block both a
    // straight retreat and the swing to road heading. Check a withdrawal
    // end-on through the gap before turning back along the carriageway.
    const across=-side*Math.PI/2,inside=side*(w-CAR.half);
    const lane=car.laneAt?car.laneAt(s):w-1.75;
    for(const back of [.5,1,1.5]){
      if(s<back||!this.clearPath(probe,s,offset,relativeYaw,s-back,offset,relativeYaw)||
         !this.clearPath(probe,s-back,offset,relativeYaw,s,inside,across))continue;
      for(const u of [lane,lane-3.25]){
        if(u<1.2||u>w-1.2)continue;
        if(this.clearPath(probe,s,inside,across,s,side*u,0)&&
           this.clearPath(probe,s,side*u,0,s+6,side*u,0))return {s,offset:side*u};
      }
    }
  }

  laneExit(car,probe,side,backSteps){
    // A corner can swing into the obstacle if we turn on the spot.
    // Try backing out along the incoming heading before straightening.
    for(const retreat of [0,.9,2.5]){
      const fromS=car.s-retreat*Math.cos(car.relativeYaw);
      const fromU=car.offset-retreat*Math.sin(car.relativeYaw);
      if(retreat&&!this.clearPath(probe,car.s,car.offset,car.relativeYaw,fromS,fromU,car.relativeYaw))continue;
      const exit=this.lanesFrom(car,probe,side,fromS,fromU,backSteps);
      if(exit)return exit;
    }
  }

  lanesFrom(car,probe,side,fromS,fromU,backSteps,yaw=car.relativeYaw){
    for(const back of backSteps){
      const s=Math.max(0,car.s-back),target=Math.max(s,car.s-5);
      const w=this.frame(target).w;
      const lane=car.laneAt?car.laneAt(target):w-1.75;
      const inner=lane-3.25;
      // Keep the nearer lane on a parallel scrape. For an oblique stop
      // into a row (over half a car width sideways per 6 m), try the
      // inner lane first to give the damaged car room to pull away.
      const intoRow=side*Math.sin(car.relativeYaw)*6>CAR.half&&this.nearParkedCar(car,12);
      const lanes=intoRow||Math.abs(car.offset)<(lane+inner)/2?[inner,lane]:[lane,inner];
      for(const u of lanes){
        if(u<1.2||u>w-1.2)continue;
        const offset=side*u;
        // The gap may lie farther back than the allowed 5 m reset.
        // Check the whole return along the lane and 6 m past the reset.
        if(this.clearPath(probe,fromS,fromU,yaw,s,offset,0)&&
           this.clearPath(probe,s,offset,0,target+6,offset,0))return {s:target,offset};
      }
    }
  }

  clearPath(probe,s,u,yaw,end,v,heading){
    // Sample at most 10 cm apart including corner travel during rotation.
    const distance=Math.abs(end-s)+Math.abs(v-u)+2.5*Math.abs(heading-yaw);
    const steps=Math.max(1,Math.ceil(distance/.1));
    // A squeeze against a boundary can leave the car embedded. Allow
    // withdrawal only while penetration of that same object decreases.
    probe.s=s;probe.offset=u;probe.relativeYaw=yaw;
    let previous=this.overlap(probe);
    for(let i=1;i<=steps;i++){
      const t=i/steps;
      probe.s=s+(end-s)*t;
      probe.offset=u+(v-u)*t;
      probe.relativeYaw=yaw+(heading-yaw)*t;
      const hit=this.overlap(probe);
      if(hit.depth>0&&(i===steps||hit.what!==previous.what||hit.depth>=previous.depth))return false;
      previous=hit;
    }
    return true;
  }

  // Check the whole car and six metres of runway. Back up along the
  // driving lane if blocked, never skip a split or gain route distance.
  towTarget(car){
    const probe={relativeYaw:0};
    for(let s=car.s;s>=0;s=Math.max(0,s-1)){
      const offset=car.laneAt?.(s)??this.frame(s).w-1.75;
      probe.s=s;probe.offset=offset;
      // Kerbs and raised islands can be climbed, so overlap alone
      // does not guarantee all four wheels start and stay on tarmac.
      let paved=true;
      for(let x=s-2.25;x<=s+8.25;x+=.5){
        const f=this.frame(x),inside=offset-CAR.half;
        if(offset+CAR.half>f.w||this.islandAt(f.x-f.ty*inside,f.y+f.tx*inside,x)){
          paved=false;break;
        }
      }
      if(paved&&!this.overlap(probe).depth&&this.clearPath(probe,s,offset,0,s+6,offset,0))
        return {s,offset};
      if(s===0)break;
    }
  }

  // Back on the road at walking pace, pointing down it (Backspace, or stuck).
  recover(car,{penalty=this.recoverPenalty,s=car.s,offset}={}){
    if(offset==null&&car.bankTime+1e-9>=2.5&&this.grid&&this.nearParkedCar(car,12)){
      const exit=this.pinExit(car);
      if(exit){s=exit.s;offset=exit.offset;}
    }
    car.coast=null;
    car.s=s;
    const f=this.frame(car.s);
    const lane=car.laneAt?car.laneAt(car.s):Math.max(1.6,f.w-1.75);
    car.offset=offset??clamp(lane,-f.w+1.2,f.w-1.2);
    car.relativeYaw=0;
    car.speed=car.wheelSpeed=1.4;
    car.lateral=car.yawRate=0;
    car.steer=car.steerCommand=car.steerAssist=0;
    car.wallScrub=car.scrubRate=car.alignTime=0;
    car.pullHit=car.pullTime=car.dragTime=0;
    car.stuckTime=car.wedgeTime=car.pinGrace=car.pinTime=car.bankTime=0;car.endFace=0;car.inContact=false;car.recovered=(car.recovered||0)+1;
    car.scoredEdge=car.edgeAway=0;
    car.lastContact=null;uncrush(car);
    const R=car.ride;R.lift.fill(0);R.lvl.fill(0);R.prevLvl.fill(0);R.zone.fill(-1);R.z=R.vz=R.p=R.vp=R.r=R.vr=0;
    if(car.timing){
      if(penalty){car.penaltyDue=(car.penaltyDue||0)+penalty;car.recoverPenalty=(car.recoverPenalty||0)+penalty;}
      car.contacts=(car.contacts||0)+this.recoverHits;car.wallTime=Math.max(car.wallTime||0,.5);
    }
  }
}

// Ray (a → b) against an axis-aligned box: -1 for no contact, else 0 with
// the entry fraction in out.ray (0 if a is already inside: then the
// shallowest face of b) and the entry face's outward normal in out.mx,
// out.my. (A returned fraction would be a boxed number per call.)
function rayBox(R,out){
  const ax=R[0],ay=R[1],bx=R[2],by=R[3],x0=R[4],x1=R[5],y0=R[6],y1=R[7];
  if(ax>x0&&ax<x1&&ay>y0&&ay<y1){
    if(!(bx>x0&&bx<x1&&by>y0&&by<y1)){
      // Left the box during the step: no contact at the end.
      return -1;
    }
    const d0=bx-x0,d1=x1-bx,d2=by-y0,d3=y1-by,m=Math.min(d0,d1,d2,d3);
    out.mx=m===d0?-1:m===d1?1:0;out.my=out.mx?0:m===d2?-1:1;
    out.ray=0;return 0;
  }
  const dx=bx-ax,dy=by-ay;
  let t0=0,t1=1,mx=0,my=0;
  if(Math.abs(dx)<1e-12){if(ax<=x0||ax>=x1)return -1;}
  else{
    let ta=(x0-ax)/dx,tb=(x1-ax)/dx,n=-1;
    if(ta>tb){const q=ta;ta=tb;tb=q;n=1;}
    if(ta>t0){t0=ta;mx=n;my=0;}
    if(tb<t1)t1=tb;
  }
  if(Math.abs(dy)<1e-12){if(ay<=y0||ay>=y1)return -1;}
  else{
    let ta=(y0-ay)/dy,tb=(y1-ay)/dy,n=-1;
    if(ta>tb){const q=ta;ta=tb;tb=q;n=1;}
    if(ta>t0){t0=ta;mx=0;my=n;}
    if(tb<t1)t1=tb;
  }
  if(t0>t1||t0>1)return -1;
  out.mx=mx;out.my=my;out.ray=t0;
  return 0;
}
export {rayBox};
