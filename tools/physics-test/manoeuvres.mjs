// Independent road test of the game's own `Drive` (browser-drive.js). It uses
// only the controls a player has (throttle, brake, steer, lever, paddles) and
// what an instrumented car would log. Results are keyed as in targets.json.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export const STEP=1/120, G=9.81, DEG=180/Math.PI, KMH=1/3.6;
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const LENGTH=4.324, WIDTH=1.864, WHEELBASE=2.47;

// The model under test: a repo root (default this one) or an export of an
// older commit, so a half-saved working file never decides a result.
export async function load(root=resolve(import.meta.dirname,'../..')){
  const at=p=>import(pathToFileURL(resolve(root,'game/Tools',p)).href);
  const [drive,rear,contact,weather,ai]=await Promise.all(
    ['browser-drive.js','rear-drive.js','contact.js','weather.js','ai-driver.js'].map(at));
  return {root,Drive:drive.Drive,lockAt:rear.lockAt,ContactWorld:contact.ContactWorld,PRESETS:weather.PRESETS,...ai,
    course:JSON.parse(readFileSync(resolve(root,'game/Content/Course.json'),'utf8'))};
}

export const straight=(metres=9000)=>Array.from({length:Math.round(metres/10)+1},(_,i)=>[10*i,0,0,6]);
export const circle=(R,laps)=>{
  const n=Math.round(Math.PI*R), out=[];
  for(let i=0;i<=n*laps;i++){const a=i/n*2*Math.PI;out.push([R*Math.sin(a),R-R*Math.cos(a),0,6]);}
  return out;
};
// A car on an open flat road, cruising at v (m/s) in the gear D picks.
export function car(M,points,{v=0,stability=1,weather,mode,offset=0,s=20}={}){
  const d=new M.Drive(points);
  d.courseWidth=()=>1e3;
  d.startS=s;d.startOffset=offset;d.reset();
  d.stability=stability;
  if(mode)d.mode=mode;
  if(weather){d.weather=M.PRESETS[weather];d.puddles=[];}
  d.speed=d.wheelSpeed=v;
  return d;
}
export const run=(d,seconds,control,until)=>{
  const n=Math.round(seconds/STEP);
  for(let i=0;i<n;i++){
    d.tick(STEP,control(i*STEP));
    if(until?.(i*STEP+STEP))return i*STEP+STEP;
  }
  return NaN;
};
export const path=d=>Math.hypot(d.speed,d.lateral);
export const slip=d=>Math.atan2(-d.lateral,Math.max(1,d.speed))*DEG;
export const hold=(d,v,ff=.12)=>{const e=v-d.speed;return e>-.8 ? {throttle:clamp(ff+.5*e,0,1)} : {brake:clamp(-.12*e,0,.4)};};
const mu=d=>d.wet?.mu??1;

// Time to each speed from the first movement, as the magazines' satellite
// logger does, and C/D's one-foot roll-out.
export function launch(M,{control=true,stability=.5,mode,to=[50,100,130,160,180,200,220],weather}={}){
  const d=car(M,straight(),{stability,mode,weather}), hit={}, shifts=[];
  if(control){d.selector='S';run(d,1.2,()=>({brake:1,throttle:1}));}
  else run(d,.5,()=>({brake:1}));
  let t0=NaN,s0=d.s,foot=NaN,was=0,span=0,quarter=NaN,trap=0,sixty=NaN;
  run(d,60,()=>({throttle:1}),t=>{
    if(!(t0>=0)&&d.speed>.05){t0=t;s0=d.s;}
    if(!(foot>=0)&&d.s-s0>=.3048)foot=t;
    for(const k of to)if(!(k in hit)&&d.speed>=k*KMH)hit[k]=t-t0;
    if(!(sixty>=0)&&d.speed>=60*.44704)sixty=t-foot;
    if(!(quarter>=0)&&d.s-s0>=402.336){quarter=t-foot;trap=d.speed/.44704;}
    const p=d.pose();
    if(p.shifting>0){if(!was)shifts.push({from:p.shiftFrom,to:p.shiftTo,kmh:d.speed*3.6,time:0});span+=STEP;shifts.at(-1).time=span;}
    else span=0;
    was=p.shifting>0;
    return hit[to.at(-1)]!==undefined;
  });
  return {hit,quarter,trap,sixty,shifts};
}
export function topSpeed(M){
  const d=car(M,straight(12000),{v:60});
  run(d,120,()=>({throttle:1}),()=>d.s>11900);
  return d.speed*3.6;
}
// From `from` to `to` km/h on a floored pedal: D with kickdown, or held in a gear.
// `squeeze`: seconds the pedal takes to reach the floor (a trigger or a foot, not a key).
export function overtake(M,from,to,gear=0,squeeze=0){
  const d=car(M,straight(),{v:from*KMH,stability:.5});
  if(gear){
    run(d,.1,()=>hold(d,from*KMH));
    d.selector='M';
    for(let i=0;i<20&&d.pose().gear!==gear;i++){const k=d.pose().gear<gear?'shiftUp':'shiftDown';run(d,.1,()=>({...hold(d,from*KMH),[k]:true}));run(d,.4,()=>hold(d,from*KMH));}
    if(d.pose().gear!==gear)return NaN;
  }
  run(d,4,()=>hold(d,from*KMH));
  let a=NaN;
  return run(d,30,t=>({throttle:squeeze?Math.min(1,.25+t/squeeze):1}),t=>{if(!(a>=0)&&d.speed>=from*KMH)a=t;return d.speed>=to*KMH;});
}
// `pedal`: the clock starts when the driver hits the pedal (Car and Driver);
// otherwise when the braking car crosses the speed (AMS, ADAC, Auto Bild).
export function brakes(M,from,{to=0,pedal=false,weather,stability=1}={}){
  const v=from*KMH, d=car(M,straight(),{v:pedal?v:v+3,weather,stability});
  run(d,1.5,()=>hold(d,pedal?v:v+3));
  let s0=pedal?d.s:NaN;
  run(d,30,()=>({brake:1}),()=>{if(!(s0>=0)&&d.speed<=v)s0=d.s;return d.speed<=to*KMH;});
  return d.s-s0;
}

// Path following on a circle: feed-forward, integral, offset and its rate.
export function follower(M,d,R){
  let integral=0;
  return ()=>{
    const e=d.offset, rate=d.speed*Math.sin(d.relativeYaw)+d.lateral*Math.cos(d.relativeYaw);
    integral=clamp(integral-e*STEP,-60,60);
    return clamp((WHEELBASE/R+.004*integral-.03*e-.06*rate)/M.lockAt(d.speed,mu(d)),-1,1);
  };
}
// SAE J266 / ISO 4138 constant radius: speed creeps up, everything logged
// against lateral acceleration. Understeer gradient: road-wheel angle past
// the kinematic angle, least squares from 0.1 to 0.5 g.
export function constantRadius(M,R,{stability=1,weather,rate=.12}={}){
  const d=car(M,circle(R,30),{v:Math.sqrt(.08*G*R),stability,weather}), steer=follower(M,d,R), rows=[];
  let target=d.speed, win=[], best=0, limit=null;
  run(d,8,()=>({...hold(d,target),steer:steer()}));
  run(d,500,()=>{target+=rate*STEP;return {...hold(d,target,.2),steer:steer()};},t=>{
    const ay=path(d)**2/(R-d.offset)/G;
    win.push([ay,d.steer,Math.abs(d.offset),d.bodyRoll,d.frontSlipAngle*DEG,d.rearSlipAngle*DEG,slip(d)]);
    if(win.length>=120){
      const m=win[0].map((_,k)=>win.reduce((a,w)=>a+w[k],0)/win.length);
      if(win.every(w=>w[2]<1.5)){rows.push(m);if(m[0]>best){best=m[0];limit=m;}}
      win=[];
    }
    return Math.abs(d.offset)>6||d.s>d.length-60;
  });
  const fit=(lo,hi,y)=>{
    const p=rows.filter(r=>r[0]>=lo&&r[0]<=hi), n=p.length;
    if(n<3)return NaN;
    const mx=p.reduce((a,r)=>a+r[0],0)/n,my=p.reduce((a,r)=>a+y(r),0)/n;
    return p.reduce((a,r)=>a+(r[0]-mx)*(y(r)-my),0)/p.reduce((a,r)=>a+(r[0]-mx)**2,0);
  };
  const under=r=>Math.abs(r[1])*DEG-Math.atan(WHEELBASE/R)*DEG;
  return {R,g:best,gradient:fit(.1,.5,under),gradientHigh:fit(.7*best,.95*best,under),
    roll:fit(.1,.8,r=>Math.abs(r[3])*DEG),front:limit&&Math.abs(limit[4]),rear:limit&&Math.abs(limit[5]),
    beta:limit&&Math.abs(limit[6]),extra:limit&&under(limit),rows};
}
// Kerb-to-kerb circle at walking pace on full lock.
export function turningCircle(M){
  const d=car(M,straight(2000),{v:1.5,s:900});
  run(d,4,()=>({...hold(d,1.5,.05),steer:1}));
  let r=0,v=0,n=0;
  run(d,2,()=>({...hold(d,1.5,.05),steer:1}),()=>{r+=Math.abs(d.yawRate);v+=path(d);n++;return false;});
  const R=Math.sqrt(Math.max(0,(v/r)**2-1.23**2));
  return 2*Math.hypot(R+1.594/2+.13,WHEELBASE);
}

// 18 m slalom, ten cones of 0.3 m base, flying approach, a square-edged body
// swept past each cone. One driver algorithm; its line width, lead and
// quickness are searched, because the published speed is the best a skilled
// driver found. Returns longitudinal distance over time between the first
// and last cone, km/h, or 0 for a hit cone or a lost car.
export function slalom(M,kmh,{A,lead,gain,sharp=0,stability=1,gap=18,cones=10,weather,mirror=1,trace}){
  const v=kmh*KMH, first=160, last=first+gap*(cones-1), d=car(M,straight(700),{v,stability,weather,s:20});
  const w=Math.PI/gap, y=s=>{
    const fade=clamp((s-first+1.5*gap)/gap,0,1)*clamp((last+1.5*gap-s)/gap,0,1);
    return mirror*A*fade*(Math.cos((s-first)*w)+sharp*Math.cos(3*(s-first)*w));
  };
  let t0=NaN,t1=NaN,clear=9,worst=0;
  run(d,40,()=>{
    const L=lead*v, s=d.s+L, e=1;
    const curve=(y(s+e)-2*y(s)+y(s-e))/(e*e);
    // Where the car will be if it goes on as now, against the line there.
    const rate=d.speed*Math.sin(d.relativeYaw)+d.lateral*Math.cos(d.relativeYaw), slope=(y(d.s+e)-y(d.s-e))/(2*e);
    const fix=gain*((y(d.s)-d.offset)*.03+(slope-rate/v)*.45);
    const steer=clamp((WHEELBASE*curve*(1+.0022*v*v)+fix)/M.lockAt(d.speed,mu(d)),-1,1);
    trace?.push([d.s,d.offset,steer,d.yawRate,slip(d)]);
    return {...hold(d,v,.2),steer};
  },t=>{
    if(d.s>=first&&!(t0>=0))t0=t;
    if(d.s>=last&&!(t1>=0))t1=t;
    worst=Math.max(worst,Math.abs(slip(d)));
    const k=Math.round((d.s-first)/gap);
    for(let i=Math.max(0,k-1);i<=Math.min(cones-1,k+1);i++){
      // Cone i in the body's frame. The car passes on the side its line bulges to.
      const side=mirror*(i%2?-1:1), dx=first+i*gap-d.s, dy=-d.offset, c=Math.cos(d.relativeYaw), n=Math.sin(d.relativeYaw);
      const fx=dx*c+dy*n, fy=-dx*n+dy*c;
      if(Math.abs(fx)<LENGTH/2+.15)clear=Math.min(clear,-fy*side-WIDTH/2-.15);
    }
    return d.s>last+15||clear<0||Math.abs(d.offset)>4;
  });
  return {speed:clear>=0&&t1>0 ? (last-first)/(t1-t0)*3.6 : 0,clear,slip:worst,reach:d.s};
}
// Seeded random search for the driver that gets furthest and then clears the
// cones by most, carried from one speed to the next. A lower bound on the car.
export function slalomBest(M,{stability=1,from=60,to=84,mirror=1,weather,tries=160}={}){
  let seed=9;const r=()=>(seed=seed*16807%2147483647)/2147483647, g=()=>(r()+r()+r()-1.5)*1.4;
  const low={A:.7,lead:0,gain:.2,sharp:-.15}, high={A:2.4,lead:.6,gain:8,sharp:.15}, size={A:.2,lead:.06,gain:1.2,sharp:.05};
  let p={A:1.3,lead:.2,gain:2.5,sharp:0}, best={speed:0,kmh:0};
  for(let kmh=from;kmh<=to;kmh++){
    let x=slalom(M,kmh,{...p,stability,mirror,weather});
    for(let i=0;i<tries&&!(x.speed>0);i++){
      const q={}, wide=i%4===0?2:1-.7*i/tries;
      for(const k in p)q[k]=clamp(p[k]+g()*size[k]*wide,low[k],high[k]);
      const y=slalom(M,kmh,{...q,stability,mirror,weather});
      if(y.speed>0||y.reach>x.reach+2||y.reach>x.reach-2&&y.clear>x.clear){x=y;p=q;}
    }
    if(x.speed>best.speed)best={...x,...p,kmh};else if(kmh>best.kmh+3)break;
  }
  return best;
}

// MotorTrend's figure eight: two 200 ft circles, centres 500 ft apart, driven
// round the outside, a flying lap. Brake late, hold the limit, floor it out.
export function figureEight(M,{grip=.95,brake=9.5,stability=0}={}){
  const r=30.48+1.3, c=152.4/2, a=Math.acos(r/c), pts=[];
  // Angle a: where the crossing tangent leaves each circle.
  const arc=(cx,from,to,n)=>{for(let i=0;i<=n;i++){const t=from+(to-from)*i/n;pts.push([cx+r*Math.cos(t),r*Math.sin(t)]);}};
  const line=(p,q)=>{const n=Math.round(Math.hypot(q[0]-p[0],q[1]-p[1])/2);for(let i=1;i<n;i++)pts.push([p[0]+(q[0]-p[0])*i/n,p[1]+(q[1]-p[1])*i/n]);};
  const on=(cx,t)=>[cx+r*Math.cos(t),r*Math.sin(t)], sweep=2*Math.PI-2*a, n=Math.round(sweep*r/2);
  for(let k=0;k<4;k++){
    // Right circle anticlockwise from below the axis to above, then the left clockwise.
    arc(c,-(Math.PI-a),-(Math.PI-a)+sweep,n);
    line(on(c,-(Math.PI-a)+sweep),on(-c,-a));
    arc(-c,-a,-a-sweep,n);
    line(on(-c,-a-sweep),on(c,-(Math.PI-a)));
  }
  const d=car(M,pts.map(([x,y])=>[x,y,0,6]),{v:15,stability}), N=Math.floor(d.length), v=new Float64Array(N+1), bend=new Float64Array(N+1);
  const wrap=x=>x-2*Math.PI*Math.round(x/2/Math.PI);
  for(let s=0;s<=N;s++){bend[s]=wrap(d.at(s+3).yaw-d.at(s-3).yaw)/6;v[s]=Math.min(60,Math.sqrt(grip*G/Math.max(1e-4,Math.abs(bend[s]))));}
  for(let s=N-1;s>=0;s--)v[s]=Math.min(v[s],Math.sqrt(v[s+1]**2+2*brake*Math.sqrt(Math.max(.05,1-(v[s+1]**2*bend[s]/(1.05*G))**2))));
  const lap=d.length/4, marks=[];
  let wide=0,integral=0;
  run(d,140,()=>{
    const s=clamp(Math.round(d.s+d.speed*.12),0,N), e=d.offset, rate=d.speed*Math.sin(d.relativeYaw)+d.lateral*Math.cos(d.relativeYaw);
    const k=bend[clamp(Math.round(d.s+d.speed*.15),0,N)], x=v[s]-d.speed;
    const steer=clamp((WHEELBASE*k*(1+.0022*d.speed**2)-.035*e-.075*rate)/M.lockAt(d.speed),-1,1);
    const free=clamp(1.25-Math.abs(d.yawRate*d.speed)/(1.1*G),.15,1);
    return {steer,throttle:x>-.1?clamp(.25+x,0,free):0,brake:x<-.5?clamp(-.5*x,0,1):0};
  },t=>{
    if(d.s>=lap*(marks.length+1))marks.push(t);
    if(marks.length>=1&&marks.length<3)wide=Math.max(wide,Math.abs(d.offset));
    return marks.length>=3||Math.abs(d.offset)>9;
  });
  return {time:marks.length>=3 ? marks[2]-marks[1] : Infinity,wide};
}
export function figureEightBest(M,opts={}){
  let best={time:Infinity};
  for(const grip of [.85,.89,.93,.97,1.01])for(const brake of [7.5,9,10.5]){
    const r=figureEight(M,{grip,brake,...opts});
    if(r.wide<1.6&&r.time<best.time)best={...r,grip,brake};
  }
  return best;
}

// ISO 7401 step steer on the stick: the input that settles at `g`, then its
// yaw response. `key` holds a steering key instead (the keyboard player).
export function stepSteer(M,kmh,{g=.4,stability=1,key=false}={}){
  const go=(input,seconds)=>{
    const d=car(M,straight(),{v:kmh*KMH,stability}), rows=[];
    run(d,1,()=>hold(d,kmh*KMH));
    run(d,seconds,()=>({...hold(d,kmh*KMH,.15),...(key?{keySteer:1}:{steer:input})}),()=>{rows.push([Math.abs(d.yawRate),Math.abs(d.yawRate*d.speed/G),slip(d)]);return false;});
    return rows;
  };
  let lo=0,hi=1;
  if(!key)for(let i=0;i<12;i++){const m=(lo+hi)/2;if(go(m,3).at(-1)[1]<g)lo=m;else hi=m;}
  const rows=go(lo,4), end=rows.slice(-60).reduce((a,r)=>a+r[0],0)/60, peak=Math.max(...rows.map(r=>r[0]));
  const first=(f)=>(rows.findIndex(f)+1)*STEP;
  return {input:lo,rise:first(r=>r[0]>=.9*end),overshoot:(peak/end-1)*100,settled:end*kmh*KMH/G,
    half:first(r=>r[1]>=.5),peakG:Math.max(...rows.map(r=>r[1])),slip:Math.max(...rows.map(r=>Math.abs(r[2])))};
}
// Settled in a bend at `g`, wheel held, then `then()`: most slip and how the line changes.
export function inBend(M,R,g,then,{stability=1,seconds=3,weather}={}){
  const v=Math.sqrt(g*G*R), d=car(M,circle(R,12),{v,stability,weather}), steer=follower(M,d,R);
  d.yawRate=v/R;
  let held=0,most=0,k0=0,k1=0,n=0;
  run(d,7,()=>({...hold(d,v,.25),steer:held=steer()}));
  k0=Math.abs(d.yawRate)/path(d);
  run(d,seconds,t=>then(held,t),t=>{const b=Math.abs(slip(d));if(d.speed>3)most=Math.max(most,b);if(t<=1&&d.speed>3){k1+=Math.abs(d.yawRate)/path(d);n++;}return most>75;});
  return {slip:most,tighten:(k1/n/k0-1)*100};
}
// A keyboard swerve: full one way, full the other, let go.
export function swerve(M,kmh,{stability=1,first=.5,second=.6,weather}={}){
  const d=car(M,straight(),{v:kmh*KMH,stability,weather});
  run(d,1,()=>hold(d,kmh*KMH));
  let most=0,quiet=0,settle=NaN;
  run(d,6,t=>({...(t<first+second?{}:hold(d,Math.min(d.speed+.2,kmh*KMH),.1)),keySteer:t<first?1:t<first+second?-1:0}),t=>{
    most=Math.max(most,Math.abs(slip(d)));
    quiet=t>first+second&&Math.abs(d.yawRate)<.03?quiet+STEP:0;
    if(quiet>=.3&&!(settle>=0))settle=t-first-second-.3;
    return false;
  });
  return {slip:most,settle};
}

// Everything targets.json names. `quick` leaves out the searched manoeuvres.
export function roadTest(M,{quick=false}={}){
  const out={}, lc=launch(M), d=launch(M,{control:false,to:[100]});
  for(const k of [50,100,130,160,180,200,220])out['accel.0_'+k]=lc.hit[k];
  out['accel.100_200']=lc.hit[200]-lc.hit[100];
  out['accel.0_100_no_launch_control']=d.hit[100];
  out['accel.quarter_mile']=lc.quarter;out['accel.trap_mph']=lc.trap;
  const ups=lc.shifts.filter(s=>s.to>s.from);
  out['gearbox.upshift']=ups.reduce((a,s)=>a+s.time,0)/ups.length;
  out['accel.top_speed']=topSpeed(M);
  out['overtake.60_100_D']=overtake(M,60,100);
  out['overtake.80_120_D']=overtake(M,80,120);
  out['overtake.60_100_D_squeezed']=overtake(M,60,100,0,.25);
  out['ingear.60_100_5th']=overtake(M,60,100,5);
  out['ingear.80_120_6th']=overtake(M,80,120,6);
  for(const v of [100,130,190,200])out[`brake.${v}_0`]=brakes(M,v);
  out['brake.70mph_0']=brakes(M,112.654,{pedal:true});
  out['brake.wet_100_0']=brakes(M,100,{weather:'rain'});
  const pad=constantRadius(M,45.72,{stability:0});
  out['grip.skidpad_300ft']=pad.g;
  out['balance.limit_front_minus_rear_slip']=pad.front-pad.rear;
  out['balance.rear_slip_at_limit']=pad.rear;
  const wide=constantRadius(M,100,{stability:1});
  out['balance.understeer_gradient']=wide.gradient;
  out['body.roll_per_g']=wide.roll;
  out['steer.turning_circle']=turningCircle(M);
  const step=stepSteer(M,100);
  out['steer.yaw_rise_100']=step.rise;out['steer.yaw_overshoot_100']=step.overshoot;
  const lift=inBend(M,100,.75,steer=>({steer}));
  out['balance.lift_tighten']=lift.tighten;out['balance.lift_slip']=lift.slip;
  for(const [name,stability] of [['dsc_on',1],['traction',.5],['dsc_off',0]])
    out['balance.power_slip_'+name]=inGear(M,30,.7,2,stability);
  if(!quick){
    const sl=['on','off'].map((_,i)=>slalomBest(M,{stability:1-i}));
    out['slalom.18m_dsc_on']=sl[0].speed;out['slalom.18m_dsc_off']=sl[1].speed;
    out['course.figure_eight']=figureEightBest(M).time;
  }
  return out;
}

// What a driver would notice and no magazine prints. Reported, never gated.
export function feel(M){
  const out={};
  for(const v of [60,100,150]){
    const k=stepSteer(M,v,{key:true}), s=stepSteer(M,v);
    out[`steering key at ${v}: s to 0.5 g`]=k.half;
    out[`steering key at ${v}: g held`]=k.settled;
    out[`stick at ${v}, to 0.4 g: s to 90% yaw`]=s.rise;
    out[`stick at ${v}: share of travel for 0.4 g`]=s.input;
  }
  for(const [name,stability] of [['DSC',1],['TRACTION',.5],['off',0]]){
    for(const v of [70,110,160]){const r=swerve(M,v,{stability});out[`key swerve at ${v}, ${name}: slip`]=r.slip;out[`key swerve at ${v}, ${name}: s to settle`]=r.settle;}
    out[`trail brake 0.75 g + 40% pedal, ${name}: slip`]=inBend(M,100,.75,steer=>({steer,brake:.4}),{stability}).slip;
    out[`full brake at 0.75 g, ${name}: slip`]=inBend(M,100,.75,steer=>({steer,brake:1}),{stability}).slip;
    out[`floored in 3rd, 0.7 g, R 60, ${name}: slip`]=inGear(M,60,.7,3,stability);
    out[`floored in D, 0.65 g, R 40, ${name}: slip`]=inBend(M,40,.65,steer=>({steer,throttle:1}),{stability}).slip;
    out[`wet, floored at 0.45 g, R 40, ${name}: slip`]=inBend(M,40,.45,steer=>({steer,throttle:1}),{stability,weather:'rain'}).slip;
  }
  const d=car(M,straight(),{v:30});
  run(d,1,()=>hold(d,30));
  run(d,2,()=>({brake:1}),()=>d.accel<-9);
  out['pitch under full braking, deg']=Math.abs(d.pose().bodyPitch)*DEG;
  return out;
}
// Power oversteer with the gear chosen on the lever, so kickdown plays no part.
export function inGear(M,R,g,gear,stability){
  const v=Math.sqrt(g*G*R), d=car(M,circle(R,14),{v,stability}), steer=follower(M,d,R);
  d.yawRate=v/R;d.selector='M';
  let held=0,most=0;
  run(d,6,t=>({...hold(d,v,.25),steer:held=steer(),[d.pose().gear>gear?'shiftDown':'shiftUp']:d.pose().gear!==gear&&t%.4<.2}));
  if(d.pose().gear!==gear)return NaN;
  run(d,2.5,()=>({steer:held,throttle:1}),()=>{most=Math.max(most,Math.abs(slip(d)));return most>75;});
  return most;
}
