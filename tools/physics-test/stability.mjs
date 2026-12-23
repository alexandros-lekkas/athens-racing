// Is the model sound? Frame rates, bad numbers, free energy, twitchiness,
// random driving over the real course, and the AI's lap. Own checks, on the
// public controls. node tools/physics-test/stability.mjs [--root DIR] [--deep] [--json FILE]
import {readFileSync,writeFileSync} from 'node:fs';
import {STEP,DEG,KMH,clamp,load,straight,car,run,hold,slip,path} from './manoeuvres.mjs';

export const random=seed=>()=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
// The player's car on the real course with its solid world, as play.js sets it up.
export function courseCar(M,{weather='clear',stability=.5,world=true}={}){
  const {course}=M, d=M.courseDrive(M.Drive,course);
  if(world){
    const w=new M.ContactWorld(course.points,{urban:s=>s<1208||s>=3964&&s<5545,shore:course.shore});
    w.finish();d.attachWorld(w);d.finishS=course.finish;d.reset();
  }
  d.stability=stability;d.weather=M.PRESETS[weather];
  return d;
}
// The first number anywhere in the car's state that is not finite.
function bad(o,name='car',depth=0){
  if(typeof o==='number')return Number.isFinite(o)||o===Infinity&&/Until|best/i.test(name)?null:`${name}=${o}`;
  if(!o||typeof o!=='object'||depth>3||ArrayBuffer.isView(o)&&o.length>64||Array.isArray(o)&&o.length>64)return null;
  for(const k of Object.keys(o)){if(k==='world'||k==='knots'||k==='weather')continue;const b=bad(o[k],`${name}.${k}`,depth+1);if(b)return b;}
  return null;
}

// The same drive at every frame rate, and with uneven frames, ends the same.
export function frameRates(M,{weather='rain'}={}){
  const go=frame=>{
    const d=courseCar(M,{weather});let n=0,snap=null;
    while(!snap)d.tick(frame(),()=>{
      if(n===3600)snap=[d.s,d.offset,d.speed,d.lateral,d.yawRate,d.pose().rpm];
      const t=n++*STEP;
      return {throttle:t%7<5?1:0,brake:t%7>6?.5:0,steer:.25*Math.sin(t*1.3),keySteer:t%5>4.5?1:0};
    });
    return snap;
  };
  const state={};
  for(const hz of [30,60,120,144,240])state[hz]=go(()=>1/hz);
  const r=random(4);state.uneven=go(()=>.004+.05*r());
  return Math.max(...Object.values(state).map(x=>Math.max(...x.map((v,i)=>Math.abs(v-state[120][i])))));
}
// What a pad player gets: inputs read once a frame. Spread of the end place
// of a lane change over the frame rates, m.
export function sampledInput(M){
  const at=[];
  for(const hz of [30,60,120,144]){
    const d=car(M,straight(),{v:100*KMH});
    // Smooth hands, read at the start of each frame and held through it.
    for(let i=0;i<4*hz;i++){const t=i/hz;d.tick(1/hz,{throttle:.2,steer:t<1?.4*Math.sin(2*Math.PI*t):0});}
    at.push(d.offset);
  }
  return Math.max(...at)-Math.min(...at);
}
// Foot off, on the flat: the car's energy (travel, spin, rear wheels) may
// only fall. Returns the largest gain over a quarter second, % of the energy.
export function energy(M,{runs=12}={}){
  let most=0;
  for(let k=0;k<runs;k++){
    const r=random(100+k), v=15+45*r(), d=car(M,straight(),{v,stability:[0,.5,1][k%3],weather:k%4===3?'rain':undefined});
    run(d,.5,()=>({throttle:.3}));
    d.lateral=(r()-.5)*.5*v;d.yawRate=(r()-.5)*1.6;
    let steer=0,brake=0,log=[];
    run(d,8,t=>{if(Math.floor(t*4)!==Math.floor((t-STEP)*4)){steer=2*r()-1;brake=r()<.3?r():0;}return {steer,brake};},t=>{
      if(t<.4)return false;
      const e=.5*(d.speed**2+d.lateral**2+1.38*d.yawRate**2+.0146*d.wheelSpeed**2);
      log.push(e);
      if(log.length>30)most=Math.max(most,100*(e/log[log.length-31]-1));
      return path(d)<6;
    });
  }
  return most;
}
// Small stick movements: no snap, a proportionate answer, and rest after.
export function smallInputs(M){
  const out={slip:0,uneven:0,rest:0,kick:0};
  for(const kmh of [60,100,140,180,220,245])for(const stability of [1,.5,0]){
    const gain=[];
    for(const steer of [.03,.08,.15]){
      const d=car(M,straight(),{v:kmh*KMH,stability});
      run(d,1,()=>hold(d,kmh*KMH));
      let most=0;
      run(d,2.5,()=>({...hold(d,kmh*KMH,.2),steer}),()=>{most=Math.max(most,Math.abs(slip(d)));return false;});
      gain.push(Math.abs(d.yawRate)/steer);
      out.slip=Math.max(out.slip,most);
      run(d,2,()=>hold(d,kmh*KMH,.2));
      out.rest=Math.max(out.rest,Math.abs(d.yawRate)*DEG);
    }
    out.uneven=Math.max(out.uneven,Math.max(...gain)/Math.min(...gain));
    // A knock (0.2 rad/s of yaw), hands off: how much is left after a second and a half.
    const d=car(M,straight(),{v:kmh*KMH,stability});
    run(d,1,()=>hold(d,kmh*KMH));d.yawRate+=.2;
    run(d,1.5,()=>hold(d,kmh*KMH,.2));
    out.kick=Math.max(out.kick,Math.abs(d.yawRate)/.2);
  }
  return out;
}
// Random driving, all settings and weathers, from random places on the course.
export function fuzz(M,{runs=16,seconds=20,seed=1}={}){
  const faults=[];let steps=0,fastest=0,spins=0,jolt=0,where='';
  for(let k=0;k<runs;k++){
    const r=random(seed*1000+k), weather=['clear','rain','storm'][k%3], d=courseCar(M,{weather,stability:[.5,0,1][(k/3|0)%3]});
    d.mode=['COMFORT','SPORT','SPORT+'][k%3];d.selector=['D','S','M'][(k/2|0)%3];
    d.s=300+r()*(M.course.finish-900);d.offset=(r()*2-1)*2;d.speed=d.wheelSpeed=r()*60;
    let c={},left=0,why=null,last=d.speed,seen=0;
    const label=()=>`seed ${seed} run ${k} ${weather} s=${d.s.toFixed(0)}`;
    run(d,seconds,()=>{
      if(left--<=0){
        left=5+r()*90;
        const x=r();
        c={throttle:x<.6?r():0,brake:x>.75?r():0,steer:r()<.5?2*r()-1:0,keySteer:r()<.3?Math.sign(r()-.5):0,handbrake:r()<.05,
          shiftUp:r()<.1,shiftDown:r()<.1,gearLever:r()<.03,dscButton:r()<.03};
        if(r()<.04)c.steer=[NaN,Infinity,-1e9,undefined][r()*4|0];
        if(r()<.03)c.throttle=[NaN,-Infinity,1e9,null][r()*4|0];
      }
      return c;
    },()=>{
      steps++;
      const jump=Math.abs(d.speed-last);last=d.speed;
      if(!d.inContact&&!(d.impact?.age<.3)&&!d.onEdge&&(d.hits??0)===seen){if(jump/STEP>jolt){jolt=jump/STEP;where=`${label()} t=${(steps*STEP).toFixed(2)} v=${d.speed.toFixed(1)} offset=${d.offset.toFixed(1)}${d.coast?.wet?' in the sea':''}${d.coast?.airborne?' airborne':''}`;}}
      seen=d.hits??0;
      fastest=Math.max(fastest,Math.abs(d.speed));
      if(steps%4===0||!Number.isFinite(d.speed+d.lateral+d.yawRate+d.offset+d.s))why=bad(d);
      if(!why&&(path(d)>76||Math.abs(d.yawRate)>=8||Math.abs(d.offset)>400))why=`runaway v=${path(d).toFixed(1)} yaw=${d.yawRate.toFixed(2)} offset=${d.offset.toFixed(1)}`;
      if(why)faults.push(`${label()}: ${why}`);
      return !!why;
    });
    if(!why){const p=bad(d.pose(),'pose');if(p)faults.push(`${label()}: ${p}`);}
    if(Math.abs(d.relativeYaw)>1.5)spins++;
  }
  return {faults,steps,fastest:fastest*3.6,spins,jolt,where};
}
// The AI alone, standing start to finish. `world` false is the car as
// Tests/ai-driver.mjs races it; true adds kerbs, verges and rails.
export function lap(M,{level='hard',seed=1,weather='clear',world=true}={}){
  const {course}=M, d=courseCar(M,{weather,world}), ai=new M.AIDriver(d,M.racingLine(course,d),{level,seed});
  for(let i=0;i<120;i++)d.tick(STEP,{brake:1});
  d.timing=true;
  let slow=0,stuck=0,time=NaN,most=0,top=0,steps=0,fault=null,wild=0,air=0;
  const control=(rem,step)=>ai.control(step);
  while(steps++<120*900){
    const s=d.s,c=d.clock;
    d.tick(STEP,control);
    if(steps%30===0&&(fault=bad(d)))break;
    slow=d.speed<2&&d.clock>3?slow+STEP:0;stuck=Math.max(stuck,slow);
    if(d.speed>5){const b=Math.abs(slip(d));most=Math.max(most,b);if(b>8)wild+=STEP;}
    top=Math.max(top,d.speed);
    if(d.s>=course.finish){time=c+(d.clock-c)*(course.finish-s)/Math.max(1e-9,d.s-s);break;}
    if(d.finished)break;
  }
  return {level,seed,weather,world,time,contacts:d.contacts,hits:d.hits??0,kerbs:d.kerbs??0,tows:d.timedTows??0,stuck,slip:most,wild,top:top*3.6,mistakes:ai.mistakes,fault,s:d.s};
}

export function soundness(M,{deep=false}={}){
  return {frameSpread:frameRates(M),sampled:sampledInput(M),energy:energy(M,{runs:deep?60:12}),small:smallInputs(M),
    fuzz:fuzz(M,{runs:deep?200:16,seconds:deep?30:15}),
    laps:[lap(M),lap(M,{weather:'rain'}),...(deep?[lap(M,{world:false}),lap(M,{weather:'rain',world:false}),
      ...['easy','medium'].flatMap(level=>[lap(M,{level}),lap(M,{level,weather:'rain'})]),lap(M,{weather:'storm'}),...[2,3].map(seed=>lap(M,{seed}))]:[])]};
}
const laps=JSON.parse(readFileSync(new URL('targets.json',import.meta.url),'utf8')).laps;
// What must hold whatever the tuning, and lap times nobody moved unawares.
export function unsound(x){
  const out=[], need=(ok,text)=>{if(!ok)out.push(text);};
  need(x.frameSpread<1e-6,`frame rates disagree by ${x.frameSpread}`);
  need(x.sampled<.6,`pad read once a frame: places ${x.sampled.toFixed(2)} m apart`);
  need(x.energy<.3,`coasting gained ${x.energy.toFixed(2)}% energy`);
  need(x.small.slip<4,`small stick inputs: ${x.small.slip.toFixed(1)} deg of slip`);
  need(x.small.rest<1.5&&x.small.kick<.35,`does not settle hands off: ${x.small.rest.toFixed(2)} deg/s, ${(100*x.small.kick).toFixed(0)}% of a knock left`);
  need(x.small.uneven<2,`uneven steering gain, x${x.small.uneven.toFixed(2)}`);
  need(!x.fuzz.faults.length,`random driving: ${x.fuzz.faults.slice(0,5).join('; ')}`);
  for(const l of x.laps){
    const who=`AI ${l.level} seed ${l.seed} ${l.weather}${l.world?'':' (plain edge)'}`;
    need(!l.fault&&Number.isFinite(l.time),`${who}: did not finish (${l.fault??'s '+l.s.toFixed(0)})`);
    const ref=l.world&&l.seed===1&&laps[`${l.level} ${l.weather}`]?.reference;
    if(ref&&l.time)need(Math.abs(l.time/ref-1)<=laps.within,`${who}: ${l.time.toFixed(2)} s, reference ${ref} s: the cars' pace moved (targets.json)`);
    need(l.wild<1,`${who}: slides more than 8 degrees for ${l.wild.toFixed(1)} s`);
    if(l.weather==='clear')need(!l.contacts&&!l.tows&&l.stuck<3,`${who}: ${l.contacts} contacts, ${l.tows} tows, still for ${l.stuck.toFixed(1)} s`);
  }
  return out;
}
export const lapLine=l=>`AI ${l.level} seed ${l.seed} ${l.weather}${l.world?'':' plain edge'}: ${l.time.toFixed(2)} s, ${l.contacts} contacts, ${l.hits} hits, ${l.kerbs} kerbs, ${l.tows} tows, still ${l.stuck.toFixed(1)} s, slip max ${l.slip.toFixed(1)} deg, over 8 deg ${l.wild.toFixed(1)} s, top ${l.top.toFixed(0)} km/h, ${l.mistakes} mistakes`;

if(process.argv[1]===import.meta.filename){
  const arg=k=>{const i=process.argv.indexOf(k);return i>0?process.argv[i+1]:undefined;};
  const x=soundness(await load(arg('--root')),{deep:process.argv.includes('--deep')});
  for(const l of x.laps)console.log(lapLine(l));
  console.log(JSON.stringify({...x,laps:undefined},null,1));
  if(arg('--json'))writeFileSync(arg('--json'),JSON.stringify(x,null,1));
  const faults=unsound(x);
  if(faults.length){console.error('UNSOUND\n'+faults.join('\n'));process.exitCode=1;}
}
