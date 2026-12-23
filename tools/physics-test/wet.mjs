// Weather lane: wet grip and puddles (game/Tools/wet-grip.js). Plain Node.
// Usage: node tools/physics-test/wet.mjs [--table] [--full]
// (--full adds the long cornering-load and pedal sweeps in both drive modes.)
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Drive} from '../../game/Tools/browser-drive.js';
import {ContactWorld} from '../../game/Tools/contact.js';
import {lockAt} from '../../game/Tools/rear-drive.js';
import {PRESETS} from '../../game/Tools/weather.js';
import {WET, wetMu, puddleZones, puddleDepth, puddleUniforms, puddleSide} from '../../game/Tools/wet-grip.js';

const G=9.81, deg=180/Math.PI, table=process.argv.includes('--table'), full=process.argv.includes('--full');
const course=JSON.parse(readFileSync(new URL('../../game/Content/Course.json',import.meta.url),'utf8'));
// Routes: [x, y, z, lanes] (lanes × 3.25 m is the contact world's half width,
// with banks 12 m beyond).
const straight=(lanes=2)=>Array.from({length:2001},(_,i)=>[2*i,0,0,lanes]);
const circle=(R,laps,lanes=6)=>{
  const n=Math.round(Math.PI*R), pts=[];
  for(let i=0;i<=n*laps;i++){const a=i/n*2*Math.PI;pts.push([R*Math.sin(a),R-R*Math.cos(a),0,lanes]);}
  return pts;
};
// A car in a weather with its own puddles: on a wide open road, or with the
// contact world attached as play.js always has it (kerbs, verges, the split
// pulls of contact.js).
function car(points,weather,{stability=1,puddles=[],world=false,s=10,offset=0}={}){
  const d=new Drive(points);
  if(world)d.attachWorld(new ContactWorld(points,{urban:()=>false,limit:points[0][3]*3.25+12}));
  else d.courseWidth=()=>60;
  if(weather)d.weather=PRESETS[weather];
  d.puddles=puddles;
  d.stability=stability;
  d.s=s;d.offset=offset;
  return d;
}
const signedSlip=d=>Math.atan2(-d.lateral,Math.max(1,d.speed))*deg;
const slip=d=>Math.abs(signedSlip(d));
// Controls decided at each fixed step, so every frame rate drives alike.
const drive=(d,hz,seconds,control,until=()=>false)=>{
  for(let i=0;i<seconds*hz && !until();i++)d.tick(1/hz,control);
};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// Path following on a circle of radius R: feed-forward, offset and its rate.
function follow(d,R,line=0){
  let integral=0;
  return ()=>{
    const e=d.offset-line, rate=d.speed*Math.sin(d.relativeYaw)+d.lateral*Math.cos(d.relativeYaw);
    integral-=e/120;
    return clamp((2.47/R+.004*integral-.03*e-.06*rate)/lockAt(d.speed,d.wet?.mu??1),-1,1);
  };
}
// Lane keeping on a straight.
const keep=(d,lane)=>clamp(-.08*(d.offset-lane)-1.5*d.relativeYaw,-1,1);
const cruise=(d,v)=>clamp((v-d.speed)*.8+.3,0,1);

// 0-100 km/h, full throttle, DSC on (seconds).
function launch(weather){
  const d=car(straight(),weather);
  let t=0;
  drive(d,120,20,()=>{t+=1/120;return {throttle:1};},()=>d.speed>=100/3.6);
  return t;
}
// 100-0 km/h on the brakes, DSC on.
function braking(weather,hz=120){
  const d=car(straight(),weather);
  let start=null;
  drive(d,hz,40,()=>{
    if(start===null && d.speed>=100/3.6)start=d.s;
    return start===null ? {throttle:1} : {brake:1};
  },()=>start!==null && d.speed===0);
  return d.s-start;
}
// Steady cornering: a 120 m circle, the speed ramped slowly; the most
// lateral acceleration held for two seconds within a metre of the line.
function skidpad(weather){
  const R=120, d=car(circle(R,24),weather), steer=follow(d,R);
  let target=20, best=0;
  const window=[];
  drive(d,120,400,()=>{
    target+=.12/120;
    return {steer:steer(),throttle:clamp((target-d.speed)*.8+.3,0,1)};
  },()=>{
    window.push([Math.abs(d.offset),d.speed*d.speed/(R-d.offset)]);
    if(window.length>240)window.shift();
    if(window.length===240 && window.every(w=>w[0]<1))best=Math.max(best,window.reduce((a,w)=>a+w[1],0)/240);
    return Math.abs(d.offset)>8 || d.s>d.length-50;
  });
  return best/G;
}
// In a steady bend of radius R at `g` of lateral acceleration, then `then`
// (controls given the held steering) for `seconds`. Most body slip, degrees.
function bendThen(weather,stability,R,g,then,{seconds=4,world=false,settle=8,mode='SPORT'}={}){
  const d=car(circle(R,10),weather,{stability,world}), steer=follow(d,R), v=Math.sqrt(g*G*R);
  d.mode=mode;
  d.speed=d.wheelSpeed=v;d.yawRate=v/R;
  let held=0, t=0, most=0;
  drive(d,120,settle+seconds,()=>{
    t+=1/120;
    if(t<settle){held=steer();return {steer:held,throttle:clamp((v-d.speed)*.8+.2,0,1)};}
    most=Math.max(most,slip(d));
    return then(held);
  });
  return most;
}
// Power oversteer: floored (keyboard: 0.3 to 1 at once) in a 100 m bend at
// 0.5 g, steering held, for 5 s. Slip counts to 60° (past that it has spun).
const floored=(weather,stability,R,g,throttle=1,{world=false,mode='SPORT'}={})=>
  Math.min(60,bendThen(weather,stability,R,g,steer=>({steer,throttle}),{world,mode,seconds:5,settle:4}));
const power=(weather,stability,world=false)=>floored(weather,stability,100,.5,1,{world});
// Trail braking: a 100 m bend at 80% of the limit, then the brakes at
// `relative` of 5.6 m/s² times the road's friction, steering held.
function trail(weather,stability){
  const mu=wetMu(PRESETS[weather]), demand=5.6*mu, pedal=.03+.92*(demand/13.5)**(1/1.3);
  return bendThen(weather,stability,100,.8*.99*mu,steer=>({steer,brake:pedal}),{seconds:2.5});
}
// A puddle under the right-hand wheels (or as given) at a steady speed,
// hands off: heading change and its sign (degrees, + towards positive
// offset), drift (m), speed lost against the same run without it (km/h),
// deepest water, most aquaplaning.
function puddle(kmh,{stability=.5,weather='storm',hz=120,world=false,zones=[{s:400,u:.8,len:12,half:.8,depth:1}]}={}){
  const run=puddles=>{
    const d=car(straight(),weather,{stability,puddles,world}), v=kmh/3.6, end=430+2*v;
    let heading=0, deepest=0, aqua=0, start=null, wet=0, done=null;
    // Measured at every fixed step (the controls), so frame rates agree.
    drive(d,hz,60,()=>{
      if(d.s<370)return {throttle:cruise(d,v),steer:keep(d,0)};
      start??=d.offset;
      const p=d.pose();
      if(Math.abs(d.relativeYaw)*deg>Math.abs(heading))heading=d.relativeYaw*deg;
      deepest=Math.max(deepest,p.puddle);aqua=Math.max(aqua,p.aquaplane);wet=p.wet;
      if(d.s>end)done??={speed:d.speed,drift:d.offset-start};
      return {throttle:.3};
    },()=>done!==null);
    return {heading,deepest,aqua,wet,...done};
  };
  const a=run(zones), b=run([]);
  return {...a,loss:(b.speed-a.speed)*3.6,clean:b};
}
// Through a lane puddle (right-hand wheels, the course's Storm depth) from
// its edge, lane keeping: flooring it, or full braking. Most heading change.
function through(kmh,stability,act,{depth=WET.laneDepth,world=true}={}){
  const lane=4.75, d=car(straight(),'storm',{stability,world,puddles:[{s:600,u:4.3,len:16,half:.9,depth}],s:520,offset:lane}), v=kmh/3.6;
  d.speed=d.wheelSpeed=v;
  let heading=0;
  drive(d,120,12,()=>{
    if(d.s<590)return {throttle:Math.min(.6,cruise(d,v)),steer:keep(d,lane)};
    heading=Math.max(heading,Math.abs(d.relativeYaw)*deg);
    return act==='floor' ? {throttle:1,steer:keep(d,lane)} : {brake:1,steer:keep(d,lane)};
  },()=>d.s>720 || d.speed<.1);
  return heading;
}
// Water across both wheel tracks in a steady bend of radius R at speed:
// how far the car runs wide of its line (m) and its most body slip.
function across(kmh,R,depth){
  const d=car(circle(R,2),'storm',{puddles:depth?[{s:600,u:0,len:20,half:3,depth}]:[]}), steer=follow(d,R), v=kmh/3.6;
  d.s=400;d.speed=d.wheelSpeed=v;d.yawRate=v/R;
  let wide=0, most=0;
  drive(d,120,30,()=>({steer:steer(),throttle:cruise(d,v)}),()=>{
    if(d.s>580){wide=Math.max(wide,Math.abs(d.offset));most=Math.max(most,slip(d));}
    return d.s>700;
  });
  return {wide,slip:most};
}
// Braking from speed through a puddle under the right-hand wheels, hands
// off, the contact world attached: the heading change (+ towards the water).
function brakeThrough(kmh,stability){
  const d=car(straight(),'storm',{stability,world:true,puddles:[{s:600,u:.8,len:16,half:.9,depth:WET.laneDepth}],s:520}), v=kmh/3.6;
  d.speed=d.wheelSpeed=v;
  let heading=0;
  drive(d,120,10,()=>{
    if(d.s<592)return {throttle:Math.min(.6,cruise(d,v)),steer:keep(d,0)};
    if(Math.abs(d.relativeYaw)*deg>Math.abs(heading))heading=d.relativeYaw*deg;
    return {brake:1};
  },()=>d.s>720 || d.speed<.1);
  return heading;
}
// A puddle in a long bend (radius R) at speed, the driver following the line.
function bend(kmh,stability,u,{R=1200,world=false}={}){
  const d=car(circle(R,2),'storm',{stability,world,puddles:[{s:2050,u,len:16,half:.9,depth:WET.laneDepth}]}), steer=follow(d,R), v=kmh/3.6;
  let most=0, wide=0;
  drive(d,120,90,()=>({steer:steer(),throttle:cruise(d,v)}),()=>{
    if(d.s>2000){most=Math.max(most,slip(d));wide=Math.max(wide,Math.abs(d.offset));}
    return d.s>2250;
  });
  return {slip:most,wide};
}
// A sharp lane change at 120 km/h, off the throttle: full lock one way for
// 0.6 s, the other for 0.8 s, then 0.4 s back and hands off.
function laneChange(weather,stability){
  const d=car(straight(),weather,{stability}), v=120/3.6;
  let t=null, most=0;
  drive(d,120,60,()=>{
    if(t===null){if(d.speed<v)return {throttle:1,steer:keep(d,0)};t=0;}
    t+=1/120;
    most=Math.max(most,slip(d));
    return {steer:t<.6?1:t<1.4?-1:t<1.8?.4:0,throttle:0};
  },()=>t>4);
  return most;
}

// Dry is untouched, bit for bit: a dry run on the course (with and without
// the contact world, DSC On, TRACTION and Off, kickdowns, braking, keys and
// the parking brake switch) matches the trace recorded from 316bbd6a, the
// last commit before the weather reached the car.
{
  const out=[];
  for(const world of [false,true]){
    const d=new Drive(course.points);
    if(world)d.attachWorld(new ContactWorld(course.points,{urban:()=>false}));
    d.s=course.start;
    for(const stability of [1,.5,0]){
      d.stability=stability;
      for(let i=0;i<1800;i++){
        const t=i/120;
        d.tick(1/120,{throttle:t%6<4?(t%6<1?.5:1):0,brake:t%6>=4.5?.8:0,steer:Math.sin(t*1.3)*.8,keySteer:t%9>8.5?1:0,handbrake:t%11>10.6});
        if(i%15===0){const p=d.pose();out.push(p.x,p.y,p.yaw,p.speed,p.slip,p.dsc,p.gear,p.rpm,d.yawRate,d.lateral,d.wheelSpeed,d.clock);}
      }
    }
  }
  const hash=createHash('sha256').update(Buffer.from(new Float64Array(out.map(Number)).buffer)).digest('hex').slice(0,16);
  // (591edf972f6b75b7 at 316bbd6a, 1c4a97bc09689a7a once the gearbox stopped
  // hunting, 47d03da82a4e10c8 with the quicker stick, 5ef97935d7dd0148 once braking
  // in a bend stopped swinging the tail out, this one since the self-steer lets a held stick be.)
  // Recorded on Linux x64 under Node 24. Other platforms' libm, and other V8
  // versions (CI runs Node 22), round a few transcendental results differently
  // and the 45 s trace amplifies the last bit, so there the hash is only
  // printed; Clear-vs-none below still holds everywhere.
  const golden=process.platform==='linux'&&process.arch==='x64'&&process.versions.node.split('.')[0]==='24';
  if(golden)assert.equal(hash,'4f1a260c033960d4','dry drives bit for bit as recorded (the model changed: record it again)');
  else console.log('dry trace hash on '+process.platform+'-'+process.arch+' node '+process.versions.node+': '+hash+' (golden recorded on linux-x64, Node 24)');
}
// Clear and Overcast drive exactly as no weather at all, with and without
// the contact world.
for(const world of [false,true]){
  const trace=weather=>{
    const d=new Drive(course.points);
    if(world)d.attachWorld(new ContactWorld(course.points,{urban:()=>false}));
    d.s=course.start;
    if(weather)d.weather=PRESETS[weather];
    const out=[];
    for(const stability of [1,.5,0]){
      d.stability=stability;
      for(let i=0;i<1200;i++){
        const t=i/120;
        d.tick(1/120,{throttle:t%7<5?1:0,brake:t%7>=5.5?1:0,steer:Math.sin(t*1.3)*.7});
        if(i%30===0){const p=d.pose();out.push(p.x,p.y,p.yaw,p.speed,p.slip,p.dsc,p.gear,d.yawRate,d.lateral,p.wet,p.puddle,p.aquaplane);}
      }
    }
    return out;
  };
  const none=trace();
  assert.deepEqual(trace('clear'),none,'Clear drives exactly as before');
  assert.deepEqual(trace('overcast'),none,'Overcast drives exactly as before');
  assert.notDeepEqual(trace('rain'),none);
}
assert.equal(wetMu(PRESETS.clear),1);
assert.equal(wetMu(PRESETS.rain),WET.mu);

// Rain then Clear: from the next step the car drives exactly as a dry car
// in the same state (one that never had the wet fields).
{
  const control=i=>{const t=i/120;return {throttle:t%5<3.5?1:0,brake:t%5>=4?.6:0,steer:Math.sin(t*1.1)*.6};};
  const zones=[{s:150,u:.8,len:12,half:.8,depth:1},{s:400,u:-.8,len:12,half:.8,depth:1}];
  const dry=car(straight(),'clear',{stability:.5,puddles:zones}), wet=car(straight(),'rain',{stability:.5,puddles:zones});
  for(let i=0;i<1200;i++){dry.tick(1/120,control(i));wet.tick(1/120,control(i));}
  wet.weather=PRESETS.clear;
  // The dry twin: the wet car's state, only in the fields a dry car has.
  const twin=car(straight(),'clear',{stability:.5,puddles:zones});
  for(const k of Object.keys(dry))if(k!=='knots' && typeof wet[k]!=='function')twin[k]=structuredClone(wet[k]);
  twin.weather=PRESETS.clear;
  for(let i=1200;i<2400;i++){
    wet.tick(1/120,control(i));twin.tick(1/120,control(i));
    assert.ok(wet.s===twin.s && wet.yawRate===twin.yawRate && wet.speed===twin.speed && wet.steer===twin.steer,`Rain then Clear step ${i}`);
  }
  assert.ok(Object.keys(wet).every(k=>k in dry || !wet[k] || k==='wheelGrip' || k==='wetState' || k==='puddleCache'),'no wet state left in the dry');
}

// Braking: 100-0 km/h is 25-45% longer in the wet, alike at every frame rate.
const brake={clear:braking('clear'),rain:braking('rain'),storm:braking('storm')};
assert.ok(Math.abs(brake.clear-braking())<1e-9,'no weather brakes as Clear');
const brakeRatio=brake.rain/brake.clear;
assert.ok(brakeRatio>=1.25 && brakeRatio<=1.45,`wet braking ${brakeRatio.toFixed(3)} times dry`);
for(const hz of [30,60,144])assert.ok(Math.abs(braking('rain',hz)-brake.rain)<1e-6,`wet braking at ${hz} Hz`);

assert.equal(brake.storm,brake.rain,'Storm brakes as Rain');
// Cornering: about a quarter less grip (0.7-0.8 of dry); Storm as Rain.
const corner={clear:skidpad('clear'),rain:skidpad('rain')};
assert.equal(skidpad('storm'),corner.rain,'Storm corners as Rain');
assert.ok(corner.clear>.95 && corner.clear<1.05,`dry skidpad ${corner.clear.toFixed(3)} g`);
const cornerRatio=corner.rain/corner.clear;
assert.ok(cornerRatio>=.7 && cornerRatio<=.8,`wet skidpad ${cornerRatio.toFixed(3)} of dry`);

// DSC still matters in the wet. Flooring it in a 100 m bend at 0.5 g:
// nothing in the dry; in the wet On holds the slip near 5°, TRACTION lets
// it slide further, Off spins. The same with the contact world.
const dsc={};
for(const w of ['clear','rain'])dsc[w]=[1,.5,0].map(s=>power(w,s));
assert.ok(dsc.clear.every(b=>b<3),'dry: no slide at any DSC setting');
for(const [on,traction,off] of [dsc.rain,[1,.5,0].map(s=>power('rain',s,true))]){
  assert.ok(on<8,`wet DSC On holds ${on.toFixed(1)}°`);
  assert.ok(traction-on>5 && off-traction>20,`wet TRACTION ${traction.toFixed(1)}° between On and Off`);
  assert.ok(off>=60,`wet DSC Off ${off.toFixed(1)}° spins`);
}
// No cliff in the wet: slip never falls (by more than 2°) as the pedal or
// the cornering load rises, at any DSC setting, whatever gear the box picks
// (the wet throttle map holds the drive to what the rears can take). Off
// slides more than On. Default: SPORT, 60 and 100 m; --full adds COMFORT
// and the finer steps.
const rising=(list,what)=>{for(let i=1;i<list.length;i++)assert.ok(list[i]>=list[i-1]-2,`${what}: ${list.map(x=>x.toFixed(1)).join(' ')}`);};
const sweep={};
for(const mode of full ? ['SPORT','COMFORT'] : ['SPORT'])for(const R of [60,100])for(const s of [1,.5,0]){
  const loads=(full ? [.3,.35,.4,.45,.5,.55,.6,.65] : [.3,.45,.6]).map(g=>floored('rain',s,R,g,1,{mode}));
  const pedals=(full ? [.5,.6,.7,.8,.85,.9,.93,.95,.97,1] : [.8,.9,.95,1]).map(p=>floored('rain',s,R,.4,p,{mode}));
  rising(loads,`${mode} R${R} DSC ${s}, load`);
  rising(pedals,`${mode} R${R} DSC ${s}, pedal`);
  sweep[`${mode} R${R} ${s}`]={loads,pedals};
}
for(const mode of full ? ['SPORT','COMFORT'] : ['SPORT'])for(const R of [60,100]){
  const on=sweep[`${mode} R${R} 1`].loads, off=sweep[`${mode} R${R} 0`].loads, traction=sweep[`${mode} R${R} 0.5`].loads;
  assert.ok(Math.max(...off)>Math.max(...on)+30 && Math.max(...traction)>Math.max(...on)+5,`${mode} R${R}: Off > TRACTION > On`);
}
// Trail braking: braking into a bend as hard for the wet road as for the
// dry turns the car in about as much (at least 0.8 of dry, On and TRACTION).
const rotate={clear:[1,.5].map(s=>trail('clear',s)),rain:[1,.5].map(s=>trail('rain',s))};
rotate.rain.forEach((r,i)=>assert.ok(r>=.8*rotate.clear[i],`trail braking: wet ${r.toFixed(1)}° against dry ${rotate.clear[i].toFixed(1)}°`));
// A sharp lift-off lane change in the rain: DSC On slides least, and
// under 2° (its yaw ceilings follow the wet road's grip).
const lanes=[1,.5,0].map(s=>laneChange('rain',s));
assert.ok(lanes[0]<lanes[2] && lanes[0]<=lanes[1] && lanes[0]<2,`lane change On ${lanes[0].toFixed(1)}° Off ${lanes[2].toFixed(1)}°`);
// A full steering key asks the front tyres for the same slip in the wet as
// in the dry (the lock follows the road's grip).
for(const kmh of [60,100]){
  const front=weather=>{
    const R=200, d=car(circle(R,3),weather,{stability:1});
    d.speed=d.wheelSpeed=kmh/3.6;d.yawRate=d.speed/R;
    let most=0;
    drive(d,120,4,()=>{most=Math.max(most,Math.abs(d.frontSlipAngle));return {keySteer:1,throttle:.3};});
    return most*deg;
  };
  const wet=front('rain'), dry=front('clear');
  assert.ok(Math.abs(wet-dry)<.3,`full key at ${kmh} km/h: front slip ${wet.toFixed(1)}° wet, ${dry.toFixed(1)}° dry`);
}
// Lifting with full lock in a wet 120 m bend at 0.68 g: DSC On holds it
// under 4°, TRACTION lets it rotate more.
const liftLock=[1,.5].map(s=>bendThen('rain',s,120,.68,()=>({steer:1}),{seconds:3}));
assert.ok(liftLock[0]<4 && liftLock[1]>liftLock[0],`lift with full lock: On ${liftLock[0].toFixed(1)}°, TRACTION ${liftLock[1].toFixed(1)}°`);

// Keyboard: full brake with a steering key held at 100 km/h: in the rain
// DSC On holds it as in the dry, and so does Off (cornering brake control
// is part of the ABS; it used to spin). Off still spins on the power, above.
{
  const keyed=(stability,weather='rain')=>{
    const d=car(straight(),weather,{stability}), v=100/3.6;
    d.speed=d.wheelSpeed=v;
    let most=0;
    drive(d,120,3,()=>{most=Math.max(most,slip(d));return {brake:1,keySteer:1};},()=>d.speed<1);
    return most;
  };
  const [on,off,dry]=[keyed(1),keyed(0),keyed(1,'clear')];
  assert.ok(on<dry+2 && off<dry+2,`brake=1 with a key held: On ${on.toFixed(1)}° (dry ${dry.toFixed(1)}°), Off ${off.toFixed(1)}°`);
}
// Aquaplaning sets in smoothly from 86 km/h: no water taken below, the
// share rising steadily to 108 km/h and the pull with it.
{
  const onset=[80,85,90,95,100,105,110,115].map(kmh=>puddle(kmh,{stability:0}));
  onset.forEach((p,i)=>{
    if(i===0)return assert.equal(p.aqua,0);
    const q=onset[i-1];
    assert.ok(p.aqua>=q.aqua && p.aqua-q.aqua<.4 && Math.abs(p.heading)>=Math.abs(q.heading)*.8,`aquaplaning onset at ${80+5*i} km/h: ${onset.map(x=>x.aqua.toFixed(2)).join(' ')}`);
  });
}
// The water deepens without a step across a puddle's edges.
{
  const zone=[{s:100,u:2,len:12,half:.8,depth:1}];
  let jump=0, prev=puddleDepth(zone,93,2.3);
  for(let s=93;s<=107;s+=.001){const d=puddleDepth(zone,s,2.3);jump=Math.max(jump,Math.abs(d-prev));prev=d;}
  prev=puddleDepth(zone,100,0);
  for(let u=0;u<=4;u+=.001){const d=puddleDepth(zone,100,u);jump=Math.max(jump,Math.abs(d-prev));prev=d;}
  assert.ok(jump<.01,`depth steps ${jump.toFixed(4)} per mm`);
}
// A reset or a tow (which starts from resetMotion) in a puddle leaves no
// water in the pose.
for(const how of ['reset','resetMotion']){
  const d=car(straight(),'storm',{world:true,puddles:[{s:400,u:0,len:30,half:3,depth:1}],s:395});
  d.speed=d.wheelSpeed=30;
  drive(d,120,.2,{throttle:.3});
  assert.ok(d.pose().puddle>.5 && d.pose().aquaplane>.5);
  d[how]();
  assert.ok(d.pose().puddle===0 && d.pose().aquaplane===0 && !d.wet,`${how} clears the water`);
}
// Aquaplaning: one-sided water at 120 km/h aquaplanes those wheels, takes a
// little speed and pulls the car a little towards the water (to positive
// offset for a puddle on the right, to negative on the left); at 50 km/h
// there is no aquaplaning and next to no pull. DSC brakes some pull away.
// With and without the contact world.
const p120=puddle(120), p50=puddle(50), p120on=puddle(120,{stability:1}), p120off=puddle(120,{stability:0});
assert.equal(p120.wet,1);
assert.ok(p120.deepest>.9 && p120.aqua>.9,'aquaplaning at 120 km/h');
for(const world of [false,true])for(const u of [.8,-.8]){
  const p=puddle(120,{world,zones:[{s:400,u,len:12,half:.8,depth:1}]});
  assert.ok(Math.sign(p.heading)===Math.sign(u) && Math.sign(p.drift)===Math.sign(u),`pulled towards the water (world ${world}, side ${u})`);
  assert.ok(Math.abs(p.heading)>.2 && Math.abs(p.heading)<3,`pull at 120 km/h: ${p.heading.toFixed(2)}°`);
  assert.ok(p.loss>1 && p.loss<5,`speed lost at 120 km/h: ${p.loss.toFixed(2)} km/h`);
  assert.ok(Math.abs(p.drift)<1.5,'a gentle drift');
}
assert.equal(p50.aqua,0,'no aquaplaning at 50 km/h');
assert.ok(Math.abs(p50.heading)<.5 && Math.abs(p50.heading)<Math.abs(p120.heading)/2,`next to no pull at 50 km/h: ${p50.heading.toFixed(2)}°`);
assert.ok(Math.abs(p120on.heading)<Math.abs(p120.heading) && Math.abs(p120.heading)<Math.abs(p120off.heading),'DSC On < TRACTION < Off pull');
assert.ok(Math.abs(p120.clean.heading)<.01,'no puddle, no pull');
for(const hz of [30,60,144])for(const world of [false,true]){
  const a=puddle(120,{world}), q=puddle(120,{hz,world});
  assert.ok(Math.abs(q.heading-a.heading)<1e-6 && Math.abs(q.loss-a.loss)<1e-6,`aquaplaning at ${hz} Hz (world ${world})`);
}
// Water across both wheel tracks: drag, no pull.
const both=puddle(120,{zones:[{s:400,u:0,len:12,half:2,depth:1}]});
assert.ok(Math.abs(both.heading)<.01 && both.loss>p120.loss);
// ... and in a 400 m bend it takes the tyres' side grip for a moment at
// 120 km/h (the car runs wide, then recovers); at 60 km/h nothing happens.
const aqua={fast:across(120,400,WET.laneDepth),fastDry:across(120,400,0),slow:across(60,400,WET.laneDepth),slowDry:across(60,400,0)};
assert.ok(aqua.fast.wide>aqua.fastDry.wide+.4 && aqua.fast.slip>2 && aqua.fast.slip<8 && aqua.fast.wide<4,`aquaplaning in a bend: ${aqua.fast.wide.toFixed(2)} m wide, ${aqua.fast.slip.toFixed(1)}°`);
assert.ok(aqua.slow.wide<aqua.slowDry.wide+.05,'no aquaplaning in a bend at 60 km/h');
// Braking through one-sided water: the dry side brakes harder, which
// offsets the water's drag; even with DSC Off the car stays straight.
const brakePull=[1,.5,0].map(s=>brakeThrough(120,s));
assert.ok(brakePull.every(h=>Math.abs(h)<1),`braking through a puddle from 120 km/h: ${brakePull.map(h=>h.toFixed(2)).join(' / ')}°`);
// Through a Storm lane puddle, lane keeping, with the contact world:
// flooring it at 90-130 km/h stays tidy on DSC On and TRACTION; full
// braking from 170 km/h does not spin the car even with DSC Off.
const floors=[90,100,110,120,130].map(kmh=>({kmh,on:through(kmh,1,'floor'),traction:through(kmh,.5,'floor')}));
for(const f of floors)assert.ok(f.on<3 && f.traction<5,`floored through a puddle at ${f.kmh} km/h: On ${f.on.toFixed(1)}°, TRACTION ${f.traction.toFixed(1)}°`);
const stops=[1,.5,0].map(s=>through(170,s,'brake'));
assert.ok(stops[2]<15,`braking from 170 km/h through a puddle, DSC Off: ${stops[2].toFixed(1)}°`);
// Moderation: a puddle in a long fast bend never spins the car with DSC On.
const fast=[];
for(const world of [false,true])for(const [kmh,s,u] of [[200,1,.8],[200,1,-.8],[230,1,.8],[230,1,-.8],[200,.5,.8],[200,.5,-.8]])
  fast.push({kmh,s,u,world,...bend(kmh,s,u,{world})});
for(const b of fast)assert.ok(b.slip<3 && b.wide<1,`bend ${b.kmh} km/h DSC ${b.s} puddle ${b.u} world ${b.world}: ${b.slip.toFixed(1)}°, ${b.wide.toFixed(2)} m`);

// The course's puddles: a handful, the same every time, inside the timed
// range clear of the grid, on near-straight road with no tight bend just
// ahead or behind, inside the edges, deeper in a Storm.
{
  for(const world of [false,true]){
    const d=new Drive(course.points);
    if(world)d.attachWorld(new ContactWorld(course.points,{urban:()=>false}));
    else d.courseWidth=s=>{const [,,,lanes,div]=course.points[clamp(Math.round(s/2),0,course.points.length-1)];return Math.max(3.5,lanes*3.25+div);};
    d.startS=course.start-4;d.finishS=course.finish;
    const rain=puddleZones(d,PRESETS.rain), storm=puddleZones(d,PRESETS.storm);
    const width=s=>world ? d.world.W[d.world.index(s)] : d.courseWidth(s);
    assert.deepEqual(puddleZones(d,PRESETS.rain),rain);
    assert.deepEqual(puddleZones(d,PRESETS.clear),[]);
    assert.ok(rain.length>=4 && storm.length>rain.length && storm.length<=WET.count,`${rain.length} rain, ${storm.length} storm puddles`);
    // Rain's lane puddles are shallower than Storm's.
    const laneDepth=list=>Math.max(...list.filter(z=>z.half===WET.lane[1]).map(z=>z.depth));
    assert.ok(laneDepth(rain)<laneDepth(storm) && laneDepth(storm)<=WET.laneDepth);
    // Built once per course and weather: the same list until the preset changes.
    const timer=performance.now();puddleZones(d,PRESETS.storm);
    assert.ok(performance.now()-timer<200,'puddles build in a moment');
    const tight=s=>Math.abs(d.at(s+5).yaw-d.at(s-5).yaw)*WET.bend>10;
    for(const z of storm){
      assert.ok(z.s>=d.startS+WET.grid && z.s<=course.finish-WET.finish,'inside the timed range, clear of the grid');
      assert.ok(Math.abs(z.u)+z.half<=width(z.s)+1e-9,'inside the road');
      assert.ok(Math.abs(d.at(z.s+WET.straight).yaw-d.at(z.s-WET.straight).yaw)*WET.radius<=2*WET.straight,'on near-straight road');
      for(let x=-WET.behind;x<=WET.ahead;x+=5)assert.ok(!tight(z.s+x),'no tight bend near');
      assert.ok(z.half!==WET.lane[1] || z.depth<=WET.laneDepth,'lane puddles no deeper than laneDepth');
      assert.equal(Math.sign(z.u),puddleSide(z.s));
      assert.ok(Math.abs(puddleDepth(storm,z.s,z.u)-z.depth)<1e-9,'deepest at its middle');
      assert.equal(puddleDepth(storm,z.s+z.len/2,z.u),0);
    }
    for(const z of rain)assert.ok(storm.some(t=>t.s===z.s && t.u===z.u && t.depth>=z.depth),'a Rain puddle is a Storm puddle, no deeper');
    // The shader's copy: every puddle, the rest zero; it decodes to the same.
    const u=puddleUniforms(storm);
    assert.equal(u.length,4*WET.most);
    storm.forEach((z,i)=>{
      assert.ok(Math.abs(u[4*i]-z.s)<.01 && Math.abs(u[4*i+1]-z.u)<1e-4 && u[4*i+2]===z.len/2);
      assert.ok(Math.abs(Math.floor(u[4*i+3])/100-z.half)<1e-6 && Math.abs(u[4*i+3]%1-z.depth)<1e-3);
    });
    assert.ok(u.subarray(4*storm.length).every(x=>x===0));
  }
  assert.equal(puddleDepth([{s:100,u:0,len:0,half:0,depth:1}],100,0),0,'an empty puddle is dry');
  // A dip just after the grid holds no puddle; the same dip further on does.
  // (A climbing road, so the dip is its only low spot past the start.)
  const dip=at=>Array.from({length:1001},(_,i)=>[2*i,0,.01*2*i-.5*Math.exp(-(((2*i-at)/20)**2)),2]);
  for(const [at,count] of [[200,0],[900,1]]){
    const d=new Drive(dip(at));d.startS=0;d.courseWidth=()=>6.5;
    assert.equal(puddleZones(d,PRESETS.storm).length,count,`dip at ${at} m`);
  }
  // Attaching the contact world after a wet step moves the puddles to its
  // road edges (the cache knows the world).
  {
    const d=new Drive(course.points);d.startS=course.start-4;d.finishS=course.finish;d.weather=PRESETS.storm;d.s=course.start;
    d.courseWidth=()=>3.5;
    d.tick(1/120,{});
    const before=d.puddleCache.zones;
    d.attachWorld(new ContactWorld(course.points,{urban:()=>false}));
    d.s=course.start;d.tick(1/120,{});
    assert.notDeepEqual(d.puddleCache.zones,before);
    assert.deepEqual(d.puddleCache.zones,puddleZones(d,PRESETS.storm));
  }
  // The side matches the documented shader hash, in unsigned 32-bit maths.
  for(const s of [0,1,2,3,700,701,5664,7232.4,10000])
    assert.equal(puddleSide(s),Number((BigInt(Math.round(s))*2654435761n%2n**32n)>>15n&1n) ? 1 : -1);
}

if(table){
  const f=(x,n=2)=>x.toFixed(n);
  const worst=(list,s,world)=>f(Math.max(...list.filter(b=>b.s===s && b.world===world).map(b=>b.slip)),1);
  console.log(`| metric | dry | rain | storm |
|---|---|---|---|
| 0-100 km/h, DSC On (s) | ${f(launch('clear'))} | ${f(launch('rain'))} | ${f(launch('storm'))} |
| 100-0 km/h braking (m) | ${f(brake.clear)} | ${f(brake.rain)} (${f(brakeRatio,3)}x) | ${f(brake.storm)} |
| skidpad R120 (g) | ${f(corner.clear,3)} | ${f(corner.rain,3)} (${f(cornerRatio,3)}) | same as rain |
| floored in an R100 bend at 0.5 g, On / TRACTION / Off slip (deg) | ${dsc.clear.map(b=>f(b,1)).join(' / ')} | ${dsc.rain.map(b=>f(b,1)).join(' / ')} | same as rain |
| floored, SPORT R60 load ${full?'.3-.65':'.3/.45/.6'} g, On / TRACTION / Off slip (deg, 60 = spun) | - | ${[1,.5,0].map(s=>sweep['SPORT R60 '+s].loads.map(b=>f(b,0)).join(' ')).join(' / ')} | same |
| floored, SPORT R100 load, On / TRACTION / Off | - | ${[1,.5,0].map(s=>sweep['SPORT R100 '+s].loads.map(b=>f(b,0)).join(' ')).join(' / ')} | same |
| SPORT R100 0.4 g pedal ${full?'.5-1':'.8/.9/.95/1'}, On / TRACTION / Off | - | ${[1,.5,0].map(s=>sweep['SPORT R100 '+s].pedals.map(b=>f(b,0)).join(' ')).join(' / ')} | same |
| trail braking R100, On / TRACTION slip (deg) | ${rotate.clear.map(b=>f(b,1)).join(' / ')} | ${rotate.rain.map(b=>f(b,1)).join(' / ')} | same |
| lift-off lane change 120 km/h, On / TRACTION / Off (deg) | - | ${lanes.map(b=>f(b,1)).join(' / ')} | same |
| one-sided puddle 120 km/h, On / TRACTION / Off pull (deg) | - | | ${[p120on,p120,p120off].map(p=>f(p.heading)).join(' / ')} |
| same: speed lost (km/h), drift (m), aquaplaning | - | | ${f(p120.loss)}, ${f(p120.drift)}, ${f(p120.aqua)} |
| puddle 50 km/h pull (deg), aquaplaning | - | | ${f(p50.heading)}, ${f(p50.aqua)} |
| both-track puddle 120 km/h speed lost (km/h) | - | | ${f(both.loss)} |
| both-track puddle in an R400 bend, 120 / 60 km/h: runs wide (m) | - | | ${f(aqua.fast.wide-aqua.fastDry.wide)} / ${f(aqua.slow.wide-aqua.slowDry.wide)} |
| lift with full lock R120 0.68 g, On / TRACTION (deg) | - | ${liftLock.map(x=>f(x,1)).join(' / ')} | same |
| braking from 120 through a one-sided puddle, On / TRACTION / Off (deg) | - | | ${brakePull.map(x=>f(x)).join(' / ')} |
| floored through lane puddle 90-130 km/h, worst On / TRACTION (deg) | - | | ${f(Math.max(...floors.map(x=>x.on)),1)} / ${f(Math.max(...floors.map(x=>x.traction)),1)} |
| braking from 170 through lane puddle, On / TRACTION / Off (deg) | - | | ${stops.map(x=>f(x,1)).join(' / ')} |
| R1200 bend puddle 200-230 km/h, worst slip On / TRACTION, bare / world (deg) | - | | ${worst(fast,1,false)} / ${worst(fast,.5,false)}, ${worst(fast,1,true)} / ${worst(fast,.5,true)} |`);
}
console.log('PASS wet braking, cornering, DSC, pedal and trail braking in the wet, aquaplaning with and without the contact world, Rain to Clear, puddle placement and dry unchanged');
