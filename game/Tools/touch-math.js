// Touch driving maths, kept free of the DOM so Tests/touch-controls.mjs can run it in plain node.
// Steer is in [-1,1] (positive is right), pedals in [0,1], lengths in CSS px, angles in degrees.
export const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const D=Math.PI/180;

// ---- Saved choices --------------------------------------------------------------------------
export const TOUCH_KEY='vouliagmeni.touch.v1';
export const MODES=['slider','wheel','buttons','tilt'];
export const SENS=[.7,.85,1,1.2,1.45];
export const SIZES=[.85,1,1.15,1.3];
export const GROUPS=['steer','pedals','utility'];
// Group centres as fractions of the safe viewport; the corners, pulled in by clamping.
export const HOME={steer:[0,1],pedals:[1,1],utility:[1,0]};
export const defaults=()=>({mode:'slider',sens:1,size:1,left:false,pos:{}});
const fraction=v=>Number.isFinite(v)?clamp(v,0,1):null;
// Anything unreadable falls back to the default for that field alone.
export function sanitize(raw){
  const s=defaults();
  if(!raw||typeof raw!=='object')return s;
  if(MODES.includes(raw.mode))s.mode=raw.mode;
  if(SENS.includes(raw.sens))s.sens=raw.sens;
  if(SIZES.includes(raw.size))s.size=raw.size;
  s.left=raw.left===true;
  for(const g of GROUPS){
    const p=raw.pos?.[g];
    if(Array.isArray(p)&&p.length===2&&fraction(p[0])!=null&&fraction(p[1])!=null)s.pos[g]=[fraction(p[0]),fraction(p[1])];
  }
  return s;
}
export function loadTouch(storage){
  try{return sanitize(JSON.parse(storage?.getItem(TOUCH_KEY)??'null'));}catch{return defaults();}
}
export function saveTouch(settings,storage){
  try{if(!storage)return false;storage.setItem(TOUCH_KEY,JSON.stringify(sanitize(settings)));return true;}catch{return false;}
}

// ---- Steering -------------------------------------------------------------------------------
// Slider: horizontal travel from touch-down. Full lock at 70 px x size / sensitivity, a 4% dead
// zone and a gentle centre (slope .55) that steepens towards the ends.
export const sliderFull=(size=1,sens=1)=>70*size/sens;
const shape=t=>.55*t+.45*t*t*t;
export function sliderSteer(dx,full,dead=.04){
  const u=dx/full,a=Math.abs(u);
  if(!(a>dead))return 0;
  return Math.sign(u)*shape(Math.min(1,(a-dead)/(1-dead)));
}
// The slider's centre once the thumb is more than 30% past full lock.
export const dragOrigin=(x0,x,full)=>x0+clamp(x-x0-1.3*full,0,Infinity)+clamp(x-x0+1.3*full,-Infinity,0);
// Wheel: a rim turned around its hub; about 100 degrees is full lock.
export const wrap180=a=>{a=((a+180)%360+360)%360-180;return a===-180?180:a;};
export const angleAt=(x,y,cx,cy)=>Math.atan2(x-cx,cy-y)/D; // 0 at 12 o'clock, clockwise positive
export function wheelSteer(deg,sens=1,dead=3){
  const full=100/sens,a=Math.abs(deg);
  if(!(a>dead))return 0;
  return Math.sign(deg)*Math.min(1,(a-dead)/(full-dead));
}

// ---- Pedals ---------------------------------------------------------------------------------
// By finger height: .25 at the bottom edge, full by 70% of the height and above.
export function pedalLevel(y,top,bottom){
  const h=(bottom-y)/Math.max(1,bottom-top);
  return clamp(.25+.75*h/.7,.25,1);
}
// Which pedal a finger is over: the nearer column inside the group, with some slack around it so
// a thumb can roll between them and slide a little off the edge. Null once it has left.
export function pedalAt(x,y,{gas,brake},slack){
  const inside=b=>x>=b.x-slack&&x<=b.x+b.w+slack&&y>=b.y-slack*2&&y<=b.y+b.h+slack;
  if(!inside(gas)&&!inside(brake))return null;
  const split=(brake.x+brake.w+gas.x)/2;
  return (brake.x<gas.x)===(x<split)?'brake':'gas';
}

// ---- Tilt -----------------------------------------------------------------------------------
// deviceorientation beta and gamma give gravity in the screen's plane; the roll is its angle from
// the device's own down, clockwise positive. Adding the screen angle makes it relative to the
// picture: a level phone reads 0 in either landscape and turning it clockwise steers right.
export function roll(beta,gamma){
  const gx=Math.cos(beta*D)*Math.sin(gamma*D),gy=-Math.sin(beta*D);
  return {angle:Math.atan2(gx,-gy)/D,level:Math.hypot(gx,gy)};
}
export const screenAngle=(orientationAngle,legacy)=>{
  const a=Number.isFinite(orientationAngle)?orientationAngle:Number.isFinite(legacy)?legacy:0;
  return ((a%360)+360)%360;
};
// Steering angle, or null when the phone lies too flat for the roll to mean anything (< ~24 deg).
export function tiltAngle(beta,gamma,screen){
  if(!Number.isFinite(beta)||!Number.isFinite(gamma))return null;
  const r=roll(beta,gamma);
  return r.level<.4?null:wrap180(r.angle+screen);
}
export function tiltSteer(deg,sens=1,dead=1.5){
  const full=30/sens,a=Math.abs(deg);
  if(!(a>dead))return 0;
  return Math.sign(deg)*Math.min(1,(a-dead)/(full-dead));
}
// A light low-pass towards the target; with no target (flat) the last value decays to centre.
// The hand's shake stays within 2% of lock and gets the full 50 ms. A real turn moves further and
// is let through in about 12 ms: the delay made the car weave around its lane.
export function smooth(value,target,dt){
  if(target==null)return value*Math.exp(-dt/.8);
  const turn=clamp((Math.abs(target-value)-.02)/.04,0,1);
  return value+(target-value)*(1-Math.exp(-dt/(.05-.038*turn)));
}

// ---- Layout ---------------------------------------------------------------------------------
// One unit sets every control's size: about a fifth of the short side, 50 to 72 px, times the size
// step, but never so wide that the steering zone (2.4 units) and the pedals (2.6) cannot sit side by side.
export const unitFor=(W,H,size=1)=>Math.min(clamp(.18*Math.min(W,H),50,72)*size,(W-36)/5);
export function pedalBoxes(u){
  const gasW=1.1*u,gasH=2*u,brakeW=1.3*u,gap=.2*u,hand=Math.max(44,.62*u),vgap=.12*u;
  return {w:brakeW+gap+gasW,h:gasH,
    brake:{x:0,y:hand+vgap,w:brakeW,h:gasH-hand-vgap},
    handbrake:{x:0,y:0,w:brakeW,h:hand},
    gas:{x:brakeW+gap,y:0,w:gasW,h:gasH}};
}
export function groupSizes(u,view){
  const safeW=view.W-view.left-view.right,margin=12;
  const pedals=pedalBoxes(u);
  // The steering zone gives way to the pedals on narrow (portrait) screens.
  const steerW=clamp(safeW-pedals.w-3*margin,2.4*u,4.2*u);
  return {steer:[steerW,2.4*u],pedals:[pedals.w,pedals.h],utility:[3*44+2*12,44]};
}
// Boxes (top-left x, y, w, h in viewport px) from saved fractions, clamped inside the safe area.
// Left-handed play mirrors every group across the screen.
export function place(view,settings,sizes,margin=12){
  const out={};
  const L=view.left,T=view.top,W=view.W-view.left-view.right,H=view.H-view.top-view.bottom;
  for(const g of GROUPS){
    const [w,h]=sizes[g];
    let [fx,fy]=settings.pos?.[g]??HOME[g];
    if(settings.left)fx=1-fx;
    const free=(span,size)=>Math.max(0,span-2*margin-size);
    out[g]={x:L+margin+free(W,w)*fx+(W-2*margin-w<0?(W-2*margin-w)/2:0),y:T+margin+free(H,h)*fy+(H-2*margin-h<0?(H-2*margin-h)/2:0),w,h};
  }
  return out;
}
// The inverse: a dragged box back to the fraction that place() would put there (unmirrored).
export function fractionFor(view,settings,size,x,y,margin=12){
  const W=view.W-view.left-view.right,H=view.H-view.top-view.bottom;
  const f=(pos,span,s,start)=>{const free=span-2*margin-s;return free>0?clamp((pos-start-margin)/free,0,1):.5;};
  let fx=f(x,W,size[0],view.left);
  if(settings.left)fx=1-fx;
  return [+fx.toFixed(4),+f(y,H,size[1],view.top).toFixed(4)];
}
