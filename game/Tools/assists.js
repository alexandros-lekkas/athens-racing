// Driving assists (feel lane): a racing line with a target-speed profile,
// automatic braking for beginners and steering help for keyboard players.
// Pure logic: no DOM, no three. The game builds the line once (lazily) and
// calls apply() once per fixed 120 Hz step after the player's controls, as
// play.js feeds Drive.tick:
//   drive.tick(dt,(remaining,step)=>assists.apply(driver.sample(...),drive,step,on))
// Tests/assists.mjs checks the contract; Tests/assist-evidence.mjs measures
// what each assist does to lap times.
import {Z4} from './z4.js';
import {lockAt,rearTravel} from './rear-drive.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const G=9.81, WB=Z4.wheelbase, TOP=Z4.topSpeed, TAU=2*Math.PI;
const wrap=a=>a-TAU*Math.round(a/TAU);
// Piecewise linear lookup. Indexed, not destructured: destructuring
// allocates an iterator per call in the hot path.
const table=(t,x)=>{
  if(x<=t[0][0])return t[0][1];
  for(let i=1;i<t.length;i++)if(x<=t[i][0]){const a=t[i-1],b=t[i];return a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);}
  return t[t.length-1][1];
};

// What the car model can do, measured on it (Drive on flat synthetic roads;
// Tests/assist-evidence.mjs re-measures and prints both):
// - lateral: m/s² held on a circle by a feedforward tracker while the speed
//   creeps up, by speed. Load sensitivity, aero lift and the throttle that
//   holds the speed take it from 1.08 g at 15 m/s to 0.82 g at the limiter.
// - drive: net full-throttle acceleration in D (SPORT), drag and shifts included.
// - brake: full pedal on ABS holds 12-12.5 m/s² (z4.js asks for 13.5).
export const CAR={
  lateral:[[0,10.7],[15,10.5],[22,10],[30,9.4],[37,9],[42,8.8],[51,8.55],[58,8.4],[70,8]],
  drive:[[0,6.2],[10,7.8],[18,6.3],[25,4.3],[30,3.9],[35,3],[40,2.7],[45,2.25],[50,1.85],[55,1.4],[60,1.12],[65,.8],[69.4,0]],
  brake:12,
  // Steer beyond the kinematic angle per m/s² of cornering (front minus rear
  // slip at the limit), so a commanded curvature is the one the car follows.
  understeer:.0022,
};

// Keep the car body (1.1 m half width) 0.3 m inside the asphalt edge.
export const MARGIN=1.4;

// The lowest drivable offset at s for Content/Course.json points
// [x,y,z,lanes,div,shoulder]: the median's right face where a two-way road
// is divided, else the left asphalt edge. In the game the medians are solid
// or unwise to cross: raised kerbed islands with lamp posts and palms
// (Tools/course-street.js, colliders.js islands), New Jersey barriers
// 5385-5560 and 6280-6710 (solid), W-beam rails 5560-6280. The headless
// ContactWorld has none of them, so the line must keep right by itself.
// Single-lane stations (the cape, 9324-9568: our one-way roadway, the
// centreline moved onto it) use their whole width.
export function courseInside(points){
  const n=points.length;
  return s=>{
    const p=points[clamp(Math.round(s/2),0,n-1)], lanes=p[3]??1, div=p[4]??0;
    return lanes>=1.5&&div>.05 ? div : -Math.max(3.5,lanes*3.25+div);
  };
}

// Pentadiagonal symmetric solve (LDLᵀ, bandwidth 2) in place: d diagonal,
// e first and f second off-diagonal, b right-hand side -> b solution.
function solve5(d,e,f,b,n){
  for(let i=0;i<n;i++){
    // Row i of L: l1 = L[i][i-1], l2 = L[i][i-2], stored back into e[i-1], f[i-2].
    if(i>=2){f[i-2]/=d[i-2];}
    if(i>=1){
      let v=e[i-1];
      if(i>=2)v-=f[i-2]*d[i-2]*e[i-2];
      e[i-1]=v/d[i-1];
    }
    let di=d[i];
    if(i>=1)di-=e[i-1]*e[i-1]*d[i-1];
    if(i>=2)di-=f[i-2]*f[i-2]*d[i-2];
    d[i]=di;
  }
  for(let i=0;i<n;i++){
    if(i>=1)b[i]-=e[i-1]*b[i-1];
    if(i>=2)b[i]-=f[i-2]*b[i-2];
  }
  for(let i=n-1;i>=0;i--){
    b[i]/=d[i];
    if(i+1<n)b[i]-=e[i]*b[i+1];
    if(i+2<n)b[i]-=f[i]*b[i+2];
  }
  return b;
}

// Least squared curvature of the points (x,y) + offset·(nx,ny) with lo ≤
// offset ≤ hi, from the guess in x (overwritten). H = WᵀW + εI over every
// triple of points, the tiny ε pulling towards the band's middle where
// straight lines tie. Projected Newton (Bertsekas 1982): offsets at a bound
// the cost pushes against are held, a Newton step moves the rest, projected
// back into the band with a backtracking search. The cost falls every step,
// so unlike a plain active-set swap it cannot cycle.
function minCurvature(X,Y,NX,NY,lo,hi,x,h){
  // ε scales with h⁴ as the curvature term does, so both grids weigh it alike.
  // Fixed step caps keep the build time bounded and the result deterministic.
  const n=x.length,eps=1e-6*h**4/16,cap=h>4?30:10;
  const H0=new Float64Array(n),H1=new Float64Array(n),H2=new Float64Array(n),B=new Float64Array(n);
  for(let i=0;i<n;i++){H0[i]=eps;B[i]=eps*(lo[i]+hi[i])/2;}
  for(let i=1;i<n-1;i++){
    const ax=X[i-1]-2*X[i]+X[i+1], ay=Y[i-1]-2*Y[i]+Y[i+1];
    const wx0=NX[i-1],wy0=NY[i-1],wx1=-2*NX[i],wy1=-2*NY[i],wx2=NX[i+1],wy2=NY[i+1];
    H0[i-1]+=wx0*wx0+wy0*wy0;H0[i]+=wx1*wx1+wy1*wy1;H0[i+1]+=wx2*wx2+wy2*wy2;
    H1[i-1]+=wx0*wx1+wy0*wy1;H1[i]+=wx1*wx2+wy1*wy2;H2[i-1]+=wx0*wx2+wy0*wy2;
    B[i-1]-=wx0*ax+wy0*ay;B[i]-=wx1*ax+wy1*ay;B[i+1]-=wx2*ax+wy2*ay;
  }
  const g=new Float64Array(n),dx=new Float64Array(n),xn=new Float64Array(n);
  const d=new Float64Array(n),e=new Float64Array(n),f=new Float64Array(n),held=new Uint8Array(n);
  const Hv=(v,i)=>H0[i]*v[i]+(i>=1?H1[i-1]*v[i-1]:0)+(i>=2?H2[i-2]*v[i-2]:0)+(i+1<n?H1[i]*v[i+1]:0)+(i+2<n?H2[i]*v[i+2]:0);
  const cost=v=>{let c=0;for(let i=0;i<n;i++)c+=v[i]*(.5*Hv(v,i)-B[i]);return c;};
  let fx=cost(x);
  for(let iter=0;iter<cap;iter++){
    let w=0;
    for(let i=0;i<n;i++){g[i]=Hv(x,i)-B[i];const p=x[i]-clamp(x[i]-g[i],lo[i],hi[i]);w+=p*p;}
    w=Math.sqrt(w);
    const band=Math.min(.05,w);
    for(let i=0;i<n;i++)held[i]=lo[i]===hi[i]||x[i]<=lo[i]+band&&g[i]>0||x[i]>=hi[i]-band&&g[i]<0?1:0;
    for(let i=0;i<n;i++){
      if(held[i]){d[i]=1;e[i]=f[i]=0;dx[i]=0;continue;}
      d[i]=H0[i];e[i]=i+1<n&&!held[i+1]?H1[i]:0;f[i]=i+2<n&&!held[i+2]?H2[i]:0;dx[i]=-g[i];
    }
    solve5(d,e,f,dx,n);
    let a=1,fn=fx;
    for(let k=0;k<30;k++,a*=.5){
      let drop=0;
      for(let i=0;i<n;i++){xn[i]=clamp(x[i]+a*dx[i],lo[i],hi[i]);drop+=g[i]*(xn[i]-x[i]);}
      fn=cost(xn);
      if(fn<=fx+1e-4*drop)break;
    }
    if(!(fn<fx))break;
    // Done when no offset moves by a millimetre.
    let moved=0;
    for(let i=0;i<n;i++)moved=Math.max(moved,Math.abs(xn[i]-x[i]));
    x.set(xn);fx=fn;
    if(moved<1e-3)break;
  }
  return x;
}

// The racing line from `from` to `to` (station metres) every `step` m.
// road: at(s) -> {x,y,z,yaw,grade} and courseWidth(s) (asphalt half width),
// optionally inside(s) (lowest drivable offset, default -courseWidth),
// startS/startOffset (the grid: the line starts there at rest) and length.
// A Drive set up as play.js does, plus inside=courseInside(course.points),
// is one. Offsets are metres to the driver's right, as Drive.offset.
//
// Shape: the least squared curvature (second differences of the points)
// inside the band (minCurvature). Speed: the lateral limit at each point's curvature (crests take
// grip away as in the model), then a forward pass with the car's drive and
// a backward pass with its brakes, both sharing grip with the cornering and
// including the grade.
export function racingLine(road,{from=road.startS??0,to=road.length??from+1000,step=2,margin=MARGIN,grip=.9,brake=.85}={}){
  const n=Math.max(3,Math.floor((to-from)/step)+1);
  const X=new Float64Array(n),Y=new Float64Array(n),NX=new Float64Array(n),NY=new Float64Array(n);
  const Z=new Float64Array(n),grade=new Float64Array(n),lo=new Float64Array(n),hi=new Float64Array(n);
  for(let i=0;i<n;i++){
    const s=from+i*step,f=road.at(s),w=road.courseWidth(s);
    X[i]=f.x;Y[i]=f.y;Z[i]=f.z??0;grade[i]=f.grade??0;
    // Drive's lateral axis: x -= sin(yaw)·offset, y += cos(yaw)·offset.
    NX[i]=-Math.sin(f.yaw);NY[i]=Math.cos(f.yaw);
    const inner=road.inside?road.inside(s):-w;
    lo[i]=inner+margin;hi[i]=w-margin;
    if(lo[i]>hi[i])lo[i]=hi[i]=(lo[i]+hi[i])/2;
  }
  // The grid slot, if it is in range, is where the line begins.
  const pinned=road.startOffset!=null&&Math.abs(from-(road.startS??from))<step/2;
  if(pinned)lo[0]=hi[0]=clamp(road.startOffset,-road.courseWidth(from),road.courseWidth(from));

  // Solve on an 8 m grid with the band's narrowest part in each cell, then
  // refine at full resolution from there: a cold start at 2 m took ~70
  // Newton steps, a warm one takes a few.
  const k=Math.max(1,Math.round(8/step)),m=Math.floor((n-1)/k)+1;
  const sub=(a,j)=>a[Math.min(n-1,j*k)];
  const cX=new Float64Array(m),cY=new Float64Array(m),cNX=new Float64Array(m),cNY=new Float64Array(m);
  const cLo=new Float64Array(m),cHi=new Float64Array(m),cx=new Float64Array(m);
  for(let j=0;j<m;j++){
    cX[j]=sub(X,j);cY[j]=sub(Y,j);cNX[j]=sub(NX,j);cNY[j]=sub(NY,j);
    let a=-Infinity,b=Infinity;
    for(let i=Math.max(0,j*k-(k>>1));i<=Math.min(n-1,j*k+(k>>1));i++){a=Math.max(a,lo[i]);b=Math.min(b,hi[i]);}
    if(a>b)a=b=(a+b)/2;
    cLo[j]=a;cHi[j]=b;cx[j]=(a+b)/2;
  }
  if(pinned)cLo[0]=cHi[0]=cx[0]=lo[0];
  minCurvature(cX,cY,cNX,cNY,cLo,cHi,cx,k*step);
  const x=new Float64Array(n);
  for(let i=0;i<n;i++){
    const t=i/k,j=Math.min(m-2,Math.floor(t)),u=t-j;
    x[i]=clamp(cx[j]+(cx[j+1]-cx[j])*u,lo[i],hi[i]);
  }
  minCurvature(X,Y,NX,NY,lo,hi,x,step);
  const offset=new Float32Array(n),speed=new Float32Array(n),curvature=new Float32Array(n);
  for(let i=0;i<n;i++)offset[i]=clamp(x[i],lo[i],hi[i]);

  // Signed path curvature (positive towards positive offset), from the
  // heading change over ±2 samples so survey noise does not set the speed.
  const PX=new Float64Array(n),PY=new Float64Array(n);
  for(let i=0;i<n;i++){PX[i]=X[i]+NX[i]*offset[i];PY[i]=Y[i]+NY[i]*offset[i];}
  const head=i=>{const a=Math.max(0,i-1),b=Math.min(n-1,i+1);return Math.atan2(PY[b]-PY[a],PX[b]-PX[a]);};
  for(let i=0;i<n;i++){
    const a=Math.max(0,i-2),b=Math.min(n-1,i+2);
    let len=0;for(let j=a;j<b;j++)len+=Math.hypot(PX[j+1]-PX[j],PY[j+1]-PY[j]);
    // Positive offset is +90° from the heading in x,y (Drive's mirrored
    // frame), so a turn towards it increases the atan2 heading.
    curvature[i]=len>0?wrap(head(b)-head(a))/len:0;
  }
  // Corner speed: v²·|k| ≤ μ(v)·(1 + v²·kz/g), kz the vertical curvature
  // (the model's crest unloading), solved by bisection.
  const lat=v=>grip*table(CAR.lateral,v);
  const limit=new Float64Array(n);
  for(let i=0;i<n;i++){
    const kz=(grade[Math.min(n-1,i+2)]-grade[Math.max(0,i-2)])/(4*step);
    const k=Math.abs(curvature[i]);
    let a=0,b=TOP;
    for(let it=0;it<24;it++){
      const v=(a+b)/2, load=Math.max(.2,1+v*v*kz/G);
      if(v*v*k<=lat(v)*load)a=v;else b=v;
    }
    limit[i]=a;
  }
  // Share of the grip the corner leaves for the pedals (friction circle).
  const spare=(i,v)=>{const r=v*v*Math.abs(curvature[i])/Math.max(1e-3,lat(v));return Math.sqrt(Math.max(0,1-r*r));};
  speed[0]=pinned?0:limit[0];
  for(let i=1;i<n;i++){
    const v=speed[i-1];
    const a=table(CAR.drive,v)*Math.max(.15,spare(i-1,v))-G*grade[i-1];
    speed[i]=Math.min(limit[i],Math.sqrt(Math.max(0,v*v+2*a*step)));
  }
  for(let i=n-2;i>=0;i--){
    const v=speed[i+1];
    const a=brake*CAR.brake*Math.max(.15,spare(i+1,v))+G*grade[i+1];
    speed[i]=Math.min(speed[i],Math.sqrt(Math.max(0,v*v+2*a*step)));
  }
  if(pinned)speed[0]=0;

  const line={from,to:from+(n-1)*step,step,n,offset,speed,curvature,
    // Interpolated at station s into `out` (no allocation). heading is the
    // line's direction against the road's (rad, towards positive offset).
    at(s,out={}){
      const k=clamp((s-from)/step,0,n-1-1e-9),i=Math.floor(k),t=k-i;
      out.offset=offset[i]+(offset[i+1]-offset[i])*t;
      out.speed=speed[i]+(speed[i+1]-speed[i])*t;
      out.curvature=curvature[i]+(curvature[i+1]-curvature[i])*t;
      out.heading=Math.atan((offset[i+1]-offset[i])/step);
      return out;
    }};
  return line;
}

// Pedal travel for a deceleration (the inverse of z4.js brakeDemand).
const pedalFor=a=>{const b=Z4.brakes;return a<=0?0:b.jump+(b.full-b.jump)*Math.pow(clamp(a/b.demand,0,1),1/b.curve);};

export const ASSIST={
  // autoBrake: target = line speed × `margin` (the player is rarely on the
  // line); a comfortable `comfort` m/s² decides when to start; engage when
  // the braking needed passes `on`, let go under `off`; pedal slew per s;
  // never below `floor` m/s (never holds the car).
  brake:{margin:.92,comfort:6.5,on:3.5,off:1.2,most:10,react:.25,rise:5,fall:3,floor:4,reach:260},
  // steerHelp: below `speed` m/s keys keep full lock (hairpins, parking);
  // a held key asks for at least `floor` m/s² (lane changes, tightening)
  // and at most the grip; the line's own bend is boosted by `boost`; `yaw`
  // s of lock per rad/s of yaw rate off the target; key ramp-in `ramp` s like the model's; hands off on a
  // straight, the heading settles over `settle` s with at most `damp` input.
  steer:{speed:9,floor:4,yaw:.2,boost:1.15,ramp:.15,settle:1.2,damp:.15,straight:1/700,slide:.12},
};

// Assists over a racing line. apply() mutates and returns c; with both off
// it returns c untouched.
export function createAssists(line){
  const state={braking:0,steering:false};
  // analog: the player last steered with a stick or wheel (as the model's
  // own car.pad), so a centred stick is not taken for hands off. The held
  // key's time lives in a typed array: a closure variable holding a
  // fraction would box a new number on every step.
  let engaged=false,lastKey=0,analog=false;
  const held=new Float64Array(1);
  const B=ASSIST.brake,S=ASSIST.steer;

  function autoBrake(c,car,dt){
    const v=car.speed,{from,step,n,speed}=line;
    let need=0;
    if(v>B.floor&&car.s<line.to){
      // Deceleration needed to meet each target ahead (the profile's own
      // samples, read directly: no call, no boxing), counting the time a
      // player takes to react as distance covered at speed.
      const reach=Math.min(B.reach,v*v/(2*B.comfort)+v*B.react+10);
      const i0=Math.max(0,Math.ceil((car.s-from)/step)),i1=Math.min(n-1,i0+Math.ceil(reach/step));
      for(let i=i0;i<=i1;i+=2){
        const vt=B.margin*speed[i];
        if(vt>=v)continue;
        const a=(v*v-vt*vt)/(2*(from+i*step-car.s+v*B.react));
        if(a>need)need=a;
      }
    }
    // Hysteresis: engage on a real need, hold until it has nearly gone.
    if(!engaged&&need>B.on)engaged=true;
    else if(engaged&&need<B.off)engaged=false;
    const want=engaged&&v>B.floor?pedalFor(Math.min(B.most,need)):0;
    const b=state.braking;
    state.braking=want>b?Math.min(want,b+B.rise*dt):Math.max(want,b-B.fall*dt);
    if(state.braking>.02){
      c.throttle=0;
      if(!(c.brake>=state.braking))c.brake=state.braking;
    }
  }

  function steerHelp(c,car,dt){
    const key=Math.sign(c.keySteer||0),stick=Math.abs(c.steer||0)>.02;
    state.steering=false;
    held[0]=key&&key===lastKey?held[0]+dt:0;lastKey=key;
    if(key)analog=false;else if(stick)analog=true;
    const v=car.speed;
    // Analog steering, low speed and a sliding car stay the driver's.
    if(stick||analog||v<S.speed||Math.abs(rearTravel(car))>S.slide)return;
    const lock=lockAt(v);
    // Course angle against the road: body heading plus its sideslip.
    const course=car.relativeYaw+Math.atan2(car.lateral||0,v);
    // The line here and its bend half a second ahead, signed, read from the
    // arrays in place: steerHelp is past V8's inlining budget, so a call to
    // at() would box its argument on every step.
    const {from,step,n,offset,curvature}=line;
    const x=clamp((car.s-from)/step,0,n-1-1e-9),i=Math.floor(x),t=x-i;
    const here=offset[i]+(offset[i+1]-offset[i])*t,bend=curvature[i]+(curvature[i+1]-curvature[i])*t;
    const heading=Math.atan((offset[i+1]-offset[i])/step);
    const ahead=curvature[clamp(Math.round((car.s+.5*v-from)/step),0,n-1)];
    if(key){
      // A key against the line's bend keeps full authority (corrections,
      // countersteer): only a key with the bend, or on a straight, is shaped.
      if(key*ahead<0&&Math.abs(ahead)>S.straight)return;
      // What an ideal driver would ask for now: the line's bend plus a
      // pursuit back onto it over a speed-scaled distance.
      const look=Math.max(10,.8*v);
      const pursue=bend+2*((here-car.offset)+look*(heading-course))/(look*look);
      // A yaw rate to hold: that curvature, never past the grip. The lock
      // for it (kinematic angle plus the tyres' slip) is corrected by how far
      // the car's own yaw rate is off it, so a car already rotating faster
      // gets less lock (no over-rotation) and one pushing wide gets more.
      // Never past centre: the key still decides which way.
      const want=Math.min(S.boost*Math.max(key*ahead,key*pursue),table(CAR.lateral,v)/(v*v));
      const k=Math.max(S.floor/(v*v),want),a=k*v*v;
      const input=clamp((Math.atan(WB*k)+CAR.understeer*a+S.yaw*(k*v-key*car.yawRate))/lock,0,1);
      c.steer=key*input*Math.min(1,(held[0]+dt)/S.ramp);
      c.keySteer=0;
      state.steering=true;
      return;
    }
    // Hands off on a straight: settle the heading parallel to the road
    // (the player chose the lane; the help does not pull to the line).
    const road=Math.abs(ahead)<S.straight&&Math.abs(bend)<S.straight;
    if(!road||Math.abs(course)>.2)return;
    const k=-course/(v*S.settle);
    const input=clamp(Math.atan(WB*k)/lock,-S.damp,S.damp);
    if(Math.abs(input)<.021)return;
    c.steer=input;
    state.steering=true;
  }

  return {
    state,
    apply(c,car,dt,on){
      if(!on||!on.autoBrake&&!on.steerHelp){state.braking=0;state.steering=false;engaged=false;return c;}
      if(on.steerHelp)steerHelp(c,car,dt);else state.steering=false;
      if(on.autoBrake)autoBrake(c,car,dt);else{state.braking=0;engaged=false;}
      return c;
    },
    reset(){state.braking=0;state.steering=false;engaged=false;held[0]=0;lastKey=0;analog=false;},
  };
}
