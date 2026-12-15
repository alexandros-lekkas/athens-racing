// Weather lane: wet grip and puddles (game/Tools/wet-grip.js). Plain Node.
// Usage: node tools/physics-test/wet.mjs [--table]
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Drive} from '../../game/Tools/browser-drive.js';
import {lockAt} from '../../game/Tools/rear-drive.js';
import {PRESETS} from '../../game/Tools/weather.js';
import {WET, wetMu, puddleZones, puddleDepth} from '../../game/Tools/wet-grip.js';

const G=9.81, deg=180/Math.PI, table=process.argv.includes('--table');
const straight=Array.from({length:2001},(_,i)=>[5*i,0,0]);
const circle=(R,laps)=>{
  const n=Math.round(Math.PI*R), pts=[];
  for(let i=0;i<=n*laps;i++){const a=i/n*2*Math.PI;pts.push([R*Math.sin(a),R-R*Math.cos(a),0]);}
  return pts;
};
// A car on a wide road (no barrier), in a weather, with its own puddles.
function car(points,weather,{stability=1,puddles=[]}={}){
  const d=new Drive(points);
  d.courseWidth=()=>60;
  if(weather)d.weather=PRESETS[weather];
  d.puddles=puddles;
  d.stability=stability;
  d.s=10;d.offset=0;
  return d;
}
const slip=d=>Math.abs(Math.atan2(-d.lateral,Math.max(1,d.speed)))*deg;
// Controls decided at each fixed step, so every frame rate drives alike.
const drive=(d,hz,seconds,control,until=()=>false)=>{
  for(let i=0;i<seconds*hz && !until();i++)d.tick(1/hz,control);
};
// Path following on a circle of radius R: feed-forward, offset and its rate.
function follow(d,R){
  let integral=0;
  return ()=>{
    const e=d.offset, rate=d.speed*Math.sin(d.relativeYaw)+d.lateral*Math.cos(d.relativeYaw);
    integral-=e/120;
    return Math.max(-1,Math.min(1,(2.47/R+.004*integral-.03*e-.06*rate)/lockAt(d.speed,d.wetMu??1)));
  };
}

// 100-0 km/h on the brakes, DSC on.
function braking(weather,hz=120){
  const d=car(straight,weather);
  let start=null;
  drive(d,hz,40,()=>{
    if(start===null && d.speed>=100/3.6)start=d.s;
    return start===null ? {throttle:1} : {brake:1};
  },()=>start!==null && d.speed===0);
  return d.s-start;
}
// 0-100 km/h, full throttle, DSC on (seconds).
function launch(weather){
  const d=car(straight,weather);
  let t=0;
  drive(d,120,20,()=>{t+=1/120;return {throttle:1};},()=>d.speed>=100/3.6);
  return t;
}
// Steady cornering: a 120 m circle, the speed ramped slowly; the most
// lateral acceleration held for two seconds within a metre of the line.
function skidpad(weather){
  const R=120, d=car(circle(R,24),weather), steer=follow(d,R);
  let target=20, best=0;
  const window=[];
  drive(d,120,400,()=>{
    target+=.12/120;
    return {steer:steer(),throttle:Math.max(0,Math.min(1,(target-d.speed)*.8+.3))};
  },()=>{
    window.push([Math.abs(d.offset),d.speed*d.speed/(R-d.offset)]);
    if(window.length>240)window.shift();
    if(window.length===240 && window.every(w=>w[0]<1))best=Math.max(best,window.reduce((a,w)=>a+w[1],0)/240);
    return Math.abs(d.offset)>8 || d.s>d.length-50;
  });
  return best/G;
}
// Power oversteer: a 40 m circle at 0.55 g, then the throttle floored for
// four seconds with the steering held. Most body slip, degrees.
function power(weather,stability){
  const R=40, d=car(circle(R,8),weather,{stability}), steer=follow(d,R), v=Math.sqrt(.55*G*R);
  let held=0, t=0, most=0;
  drive(d,120,29,()=>{
    t+=1/120;
    if(t<25){held=steer();return {steer:held,throttle:Math.max(0,Math.min(1,(v-d.speed)*.8+.2))};}
    most=Math.max(most,slip(d));
    return {steer:held,throttle:1};
  });
  return most;
}
// A puddle under the right-hand wheels (or as given) at a steady speed,
// hands off: heading change (degrees), drift (m), speed lost against the
// same run without it (km/h), deepest water and most grip lost.
function puddle(kmh,{stability=.5,weather='storm',hz=120,zones=[{s:400,u:.8,len:12,half:.8,depth:1}]}={}){
  const run=puddles=>{
    const d=car(straight,weather,{stability,puddles}), v=kmh/3.6, end=430+2*v;
    let heading=0, deepest=0, lost=0, start=null, wet=0, done=null;
    // Measured at every fixed step (the controls), so frame rates agree.
    drive(d,hz,60,()=>{
      if(d.s<370)return {throttle:Math.max(0,Math.min(1,(v-d.speed)*.8+.3)),steer:-.08*d.offset-1.5*d.relativeYaw};
      start??=d.offset;
      const p=d.pose();
      heading=Math.max(heading,Math.abs(d.relativeYaw)*deg);
      deepest=Math.max(deepest,p.puddle);lost=Math.max(lost,p.aquaplane);wet=p.wet;
      if(d.s>end)done??={speed:d.speed,drift:Math.abs(d.offset-start)};
      return {throttle:.3};
    },()=>done!==null);
    return {heading,deepest,lost,wet,...done};
  };
  const a=run(zones), b=run([]);
  return {...a,loss:(b.speed-a.speed)*3.6,clean:b};
}
// A puddle in a long bend (radius R) at speed, the driver following the line.
function bend(kmh,stability,u,R=1200){
  const d=car(circle(R,2),'storm',{stability,puddles:[{s:2050,u,len:16,half:.9,depth:1}]}), steer=follow(d,R), v=kmh/3.6;
  let most=0, wide=0;
  drive(d,120,90,()=>({steer:steer(),throttle:Math.max(0,Math.min(1,(v-d.speed)*.8+.3))}),()=>{
    if(d.s>2000){most=Math.max(most,slip(d));wide=Math.max(wide,Math.abs(d.offset));}
    return d.s>2250;
  });
  return {slip:most,wide};
}

// Dry is untouched: Clear and Overcast drive exactly as no weather at all.
{
  const course=JSON.parse(readFileSync(new URL('../../game/Content/Course.json',import.meta.url),'utf8'));
  const trace=weather=>{
    const d=new Drive(course.points);
    d.s=course.start;
    if(weather)d.weather=PRESETS[weather];
    const out=[];
    for(const stability of [1,.5,0]){
      d.stability=stability;
      for(let i=0;i<1200;i++){
        const t=i/120;
        d.tick(1/120,{throttle:t%7<5?1:0,brake:t%7>=5.5?1:0,steer:Math.sin(t*1.3)*.7});
        if(i%30===0){const p=d.pose();out.push(p.x,p.y,p.yaw,p.speed,p.slip,p.dsc,d.yawRate,d.lateral,p.wet,p.puddle,p.aquaplane);}
      }
    }
    return out;
  };
  const none=trace();
  assert.deepEqual(trace('clear'),none,'Clear drives exactly as before');
  assert.deepEqual(trace('overcast'),none,'Overcast drives exactly as before');
  assert.notDeepEqual(trace('rain'),none);
  assert.equal(wetMu(PRESETS.clear),1);
  assert.equal(wetMu(PRESETS.rain),WET.mu);
}

// Braking: 100-0 km/h is 25-45% longer in the wet, alike at every frame rate.
const brake={clear:braking('clear'),rain:braking('rain'),storm:braking('storm')};
assert.ok(Math.abs(brake.clear-braking())<1e-9,'no weather brakes as Clear');
const brakeRatio=brake.rain/brake.clear;
assert.ok(brakeRatio>=1.25 && brakeRatio<=1.45,`wet braking ${brakeRatio.toFixed(3)} times dry`);
for(const hz of [30,60,144])assert.ok(Math.abs(braking('rain',hz)-brake.rain)<1e-6,`wet braking at ${hz} Hz`);

// Cornering: about a quarter less grip (0.7-0.8 of dry).
const corner={clear:skidpad('clear'),rain:skidpad('rain')};
assert.ok(corner.clear>.95 && corner.clear<1.05,`dry skidpad ${corner.clear.toFixed(3)} g`);
const cornerRatio=corner.rain/corner.clear;
assert.ok(cornerRatio>=.7 && cornerRatio<=.8,`wet skidpad ${cornerRatio.toFixed(3)} of dry`);

// DSC still matters in the wet. Flooring it in a second-gear bend: nothing
// in the dry; in the wet On holds the slip under 7°, TRACTION lets it slide
// further, Off spins.
const dsc={};
for(const w of ['clear','rain'])dsc[w]=[1,.5,0].map(s=>power(w,s));
assert.ok(dsc.clear.every(b=>b<3),'dry: no slide at any DSC setting');
const [on,traction,off]=dsc.rain;
assert.ok(on<7,`wet DSC On holds ${on.toFixed(1)}°`);
assert.ok(traction>=on && traction<off,`wet TRACTION ${traction.toFixed(1)}° between On and Off`);
assert.ok(traction-on>5,'TRACTION allows a real slide in the wet');
assert.ok(off>on+30,`wet DSC Off ${off.toFixed(1)}° spins`);

// Aquaplaning: one-sided water at 120 km/h takes most of those wheels'
// grip and a little speed and pulls the car a little towards it; at 50 km/h
// there is no aquaplaning and next to no pull. DSC brakes some pull away.
const p120=puddle(120), p50=puddle(50), p120on=puddle(120,{stability:1}), p120off=puddle(120,{stability:0});
assert.equal(p120.wet,1);
assert.ok(p120.deepest>.9 && p120.lost>.5,'aquaplaning at 120 km/h');
assert.ok(p120.heading>.3 && p120.heading<3,`pull at 120 km/h: ${p120.heading.toFixed(2)}°`);
assert.ok(p120.loss>1 && p120.loss<5,`speed lost at 120 km/h: ${p120.loss.toFixed(2)} km/h`);
assert.ok(p120.drift<1.5,'a gentle drift');
assert.ok(p50.lost<=WET.soak+1e-9,'no aquaplaning at 50 km/h');
assert.ok(p50.heading<.5 && p50.heading<p120.heading/2,`next to no pull at 50 km/h: ${p50.heading.toFixed(2)}°`);
assert.ok(p120on.heading<p120.heading && p120.heading<p120off.heading,'DSC On < TRACTION < Off pull');
assert.ok(p120.clean.heading<.01,'no puddle, no pull');
for(const hz of [30,60,144]){
  const q=puddle(120,{hz});
  assert.ok(Math.abs(q.heading-p120.heading)<1e-6 && Math.abs(q.loss-p120.loss)<1e-6,`aquaplaning at ${hz} Hz`);
}
// Water across both wheel tracks: drag, no pull.
const both=puddle(120,{zones:[{s:400,u:0,len:12,half:2,depth:1}]});
assert.ok(both.heading<.01 && both.loss>p120.loss);
// Moderation: a puddle in a long fast bend never spins the car with DSC On.
const fast=[[200,1,.8],[200,1,-.8],[230,1,.8],[230,1,-.8],[200,.5,.8],[200,.5,-.8]].map(([kmh,s,u])=>({kmh,s,u,...bend(kmh,s,u)}));
for(const b of fast)assert.ok(b.slip<(b.s===1 ? 3 : 4) && b.wide<1,`bend ${b.kmh} km/h DSC ${b.s} puddle ${b.u}: ${b.slip.toFixed(1)}°, ${b.wide.toFixed(2)} m`);

// The course's puddles: a handful, the same every time, on near-straight
// road inside the edges, none near the grid, more and deeper in a Storm.
{
  const course=JSON.parse(readFileSync(new URL('../../game/Content/Course.json',import.meta.url),'utf8'));
  const d=new Drive(course.points);
  d.courseWidth=s=>{const [,,,lanes,div]=course.points[Math.max(0,Math.min(course.points.length-1,Math.round(s/2)))];return Math.max(3.5,lanes*3.25+div);};
  d.startS=course.start-4;
  const rain=puddleZones(d,PRESETS.rain), storm=puddleZones(d,PRESETS.storm);
  assert.deepEqual(puddleZones(d,PRESETS.rain),rain);
  assert.deepEqual(puddleZones(d,PRESETS.clear),[]);
  assert.ok(rain.length>=5 && storm.length>=rain.length && storm.length<=WET.count,`${rain.length} rain, ${storm.length} storm puddles`);
  for(const z of storm){
    assert.ok(z.s>d.startS+WET.clear-1);
    assert.ok(Math.abs(z.u)+z.half<=d.courseWidth(z.s)+1e-9,'inside the road');
    const turn=Math.abs(d.at(z.s+WET.straight).yaw-d.at(z.s-WET.straight).yaw);
    assert.ok(turn*WET.radius<=2*WET.straight,'on near-straight road');
    assert.ok(puddleDepth(storm,z.s,z.u)>.6,'deepest at its middle');
    assert.equal(puddleDepth(storm,z.s+z.len/2,z.u),0);
  }
  for(const z of rain)assert.ok(storm.some(t=>t.s===z.s && t.u===z.u && t.depth>z.depth),'a Rain puddle is a shallower Storm puddle');
}

if(table){
  const f=(x,n=2)=>x.toFixed(n);
  console.log(`| metric | dry | rain | storm |
|---|---|---|---|
| 0-100 km/h, DSC On (s) | ${f(launch('clear'))} | ${f(launch('rain'))} | ${f(launch('storm'))} |
| 100-0 km/h braking (m) | ${f(brake.clear)} | ${f(brake.rain)} (${f(brakeRatio,3)}x) | ${f(brake.storm)} |
| skidpad R120 (g) | ${f(corner.clear,3)} | ${f(corner.rain,3)} (${f(cornerRatio,3)}) | same as rain |
| power slip, DSC On/TRACTION/Off (deg) | ${dsc.clear.map(b=>f(b,1)).join(' / ')} | ${dsc.rain.map(b=>f(b,1)).join(' / ')} | same as rain |
| puddle 120 km/h, DSC On/TRACTION/Off pull (deg) | - | | ${[p120on,p120,p120off].map(p=>f(p.heading)).join(' / ')} |
| puddle 120 km/h speed loss (km/h), drift (m), grip lost | - | | ${f(p120.loss)}, ${f(p120.drift)}, ${f(p120.lost)} |
| puddle 50 km/h pull (deg), grip lost | - | | ${f(p50.heading)}, ${f(p50.lost)} |
| both-track puddle 120 km/h speed loss (km/h) | - | | ${f(both.loss)} |
| R1200 bend puddle, worst slip On / TRACTION (deg) | - | | ${f(Math.max(...fast.filter(b=>b.s===1).map(b=>b.slip)),1)} / ${f(Math.max(...fast.filter(b=>b.s===.5).map(b=>b.slip)),1)} |`);
}
console.log('PASS wet braking, cornering, DSC in the wet, aquaplaning, puddle placement and dry unchanged');
