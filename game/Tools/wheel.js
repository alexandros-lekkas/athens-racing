// Steering wheels and pedals through the Gamepad API (feel lane). Wheels
// usually report no standard mapping, and every make numbers its axes and
// pedal directions differently, so the player calibrates once: centre, turn
// lock to lock, press each pedal. The profile is saved per device id
// (vouliagmeni.wheel.v1) and Tools/gamepad.js reads the wheel through it.
// Tested with synthetic gamepads only: no physical wheel has been tried.
import {safeStorage} from './settings.js';

const KEY='vouliagmeni.wheel.v1';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=v=>Number.isFinite(v)?v:0;

// The player's choices. rotation: the wheel's own lock to lock in degrees (as
// set in its driver); range: the degrees of that which give full steering in
// the game; linearity: the response curve's exponent (1 linear); deadzones
// as a share of travel.
export const WHEEL_OPTIONS={
  rotation:[270,360,540,720,900,1080],
  range:[180,270,360,450,540,720,900],
  linearity:[1,1.25,1.5,2],
  steerDead:[0,.01,.02,.05],
  pedalDead:[0,.03,.06,.1],
};
export const WHEEL_DEFAULTS={rotation:900,range:450,linearity:1,steerDead:.01,pedalDead:.03};

// ---- Calibration ---------------------------------------------------------------------
// calibrate() returns a small state machine fed with live gamepad snapshots.
//   steps: 'centre' (hands off, pedals up), 'steer' (lock to lock), 'gas', 'brake'
//   feed(pad) each frame; next() moves on when ready() is true; profile() at the end.
export function calibrate(pad){
  const n=pad.axes.length,base=Array.from(pad.axes,finite);
  const lo=base.slice(),hi=base.slice();
  const state={step:'centre',id:pad.id,steer:null,gas:null,brake:null,progress:0};
  let peak=null;
  const reset=()=>{for(let i=0;i<n;i++)lo[i]=hi[i]=base[i];peak=null;};
  // The axis that moved furthest from rest, skipping those already taken.
  // `gas` (in the brake step): its axis only counts when it moves the other way
  // from the gas (combined pedals), so a gas pedal still held is never taken for the brake.
  function moved(skip,gas){
    let best=-1,amount=0;
    for(let i=0;i<n;i++){
      if(skip.includes(i))continue;
      const up=hi[i]-base[i],down=base[i]-lo[i];
      const d=gas&&gas.axis===i?(gas.full>gas.rest?down:up):Math.max(up,down);
      if(d>amount){amount=d;best=i;}
    }
    return {axis:best,amount};
  }
  function feed(p){
    if(!p||p.id!==state.id)return state;
    const a=p.axes;
    if(state.step==='centre'){for(let i=0;i<n;i++)base[i]=lo[i]=hi[i]=finite(a[i]);return state;}
    for(let i=0;i<n;i++){const v=finite(a[i]);if(v<lo[i])lo[i]=v;if(v>hi[i])hi[i]=v;}
    if(state.step==='steer'){
      const m=moved([]);
      // Lock to lock: both sides of centre must have travelled.
      state.progress=m.axis<0?0:clamp(Math.min(hi[m.axis]-base[m.axis],base[m.axis]-lo[m.axis])/.6,0,1);
      peak=m.axis<0?null:{axis:m.axis,centre:base[m.axis],left:lo[m.axis],right:hi[m.axis]};
    }else{
      const m=moved([state.steer?.axis],state.step==='brake'?state.gas:null);
      state.progress=clamp(m.amount/.5,0,1);
      if(m.axis>=0){
        const g=state.step==='brake'&&state.gas?.axis===m.axis?state.gas:null;
        const up=g?g.full<g.rest:hi[m.axis]-base[m.axis]>=base[m.axis]-lo[m.axis];
        peak={axis:m.axis,rest:base[m.axis],full:up?hi[m.axis]:lo[m.axis]};
      }
    }
    return state;
  }
  const ready=()=>state.step==='centre'||state.progress>=1;
  function next(){
    if(!ready())return false;
    if(state.step==='centre')state.step='steer';
    else if(state.step==='steer'){state.steer=peak;state.step='gas';}
    else if(state.step==='gas'){state.gas=peak;state.step='brake';}
    else if(state.step==='brake'){state.brake=peak;state.step='done';}
    state.progress=0;reset();
    return true;
  }
  function profile(){
    if(state.step!=='done')return null;
    const {gas,brake}=state;
    // One axis for both pedals (a combined Y axis): gas one way, brake the other.
    const combined=gas.axis===brake.axis;
    return {id:state.id,steer:state.steer,gas,brake,combined,...WHEEL_DEFAULTS};
  }
  return {state,feed,next,ready,profile};
}

// ---- Reading ---------------------------------------------------------------------------
const pedal=(v,{rest,full},dead)=>{
  const t=(finite(v)-rest)/(full-rest||1);
  return clamp((t-dead)/(1-dead),0,1);
};
// Steering input -1..1 for the game from the wheel's axis, through the range,
// dead zone and curve. A wheel turned past the range stays at full lock.
export function steerFrom(v,profile){
  const {centre,left,right}=profile.steer,x=finite(v)-centre;
  let s=x>=0?x/(right-centre||1):-x/(left-centre||-1);
  s*=profile.rotation/profile.range;
  const a=Math.abs(s),d=profile.steerDead;
  const t=a<=d?0:Math.min(1,(a-d)/(1-d));
  return Math.sign(s)*t**profile.linearity;
}
export function readWheel(pad,profile,out={steer:0,gas:0,brake:0}){
  if(!pad||!profile){out.steer=out.gas=out.brake=0;return out;}
  const a=pad.axes;
  out.steer=steerFrom(a[profile.steer.axis],profile);
  out.gas=pedal(a[profile.gas.axis],profile.gas,profile.pedalDead);
  out.brake=pedal(a[profile.brake.axis],profile.brake,profile.pedalDead);
  return out;
}

// ---- Storage and the connected wheel -------------------------------------------------
const num=Number.isFinite;
// Every endpoint finite, and a pedal's travel and the wheel's lock non-zero, or the profile is refused.
const validEnd=e=>!!e&&Number.isInteger(e.axis)&&e.axis>=0&&e.axis<16&&
  ('centre' in e?num(e.centre)&&num(e.left)&&num(e.right)&&e.left<e.centre&&e.right>e.centre:num(e.rest)&&num(e.full)&&e.full!==e.rest);
export function loadWheel(storage=safeStorage()){
  try{
    const p=JSON.parse(storage?.getItem(KEY));
    if(!p||typeof p.id!=='string'||![p.steer,p.gas,p.brake].every(validEnd))return null;
    for(const [k,values] of Object.entries(WHEEL_OPTIONS))if(!values.includes(p[k]))p[k]=WHEEL_DEFAULTS[k];
    return p;
  }catch{return null;}
}
export function saveWheel(p,storage=safeStorage()){
  try{p?storage?.setItem(KEY,JSON.stringify(p)):storage?.removeItem(KEY);return true;}catch{return false;}
}
export const wheel={profile:loadWheel()};
// The calibrated wheel when it is plugged in (any mapping), else undefined.
export function connectedWheel(scope=globalThis){
  const p=wheel.profile;
  if(!p)return;
  try{return scope.navigator?.getGamepads?.().find(g=>g?.connected&&g.id===p.id);}catch{}
}
// Gamepads that are not standard pads: wheel candidates for calibration.
export function wheelCandidates(scope=globalThis){
  try{return [...(scope.navigator?.getGamepads?.()??[])].filter(g=>g?.connected&&(g.mapping!=='standard'||/wheel|g29|g920|g923|t300|t150|tmx|csl|fanatec|thrustmaster|moza|simagic/i.test(g.id)));}
  catch{return [];}
}
