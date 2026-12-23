// The garage: the driver's own Z4 on the start grid, and one quiet column beside
// it: the parts, the name of what the car wears, the choices, Drive. The camera
// moves to the part being changed. Every choice is on the car and saved at once;
// Drive (Enter or A on a choice) goes straight to the road. Only what BMW sold
// for the G29 is offered (Tools/z4-paints.js).
//
// Cost: DOM only. Choices go to the car through look.apply (material values
// and uniforms, no new programs). With the garage closed, frame() compares
// two strings and returns.
import {uiIcon} from './ui-icons.js';
import {PAINTS,WHEEL_OPTIONS,CALIPERS,plateText,plateGreek,PLATE_MAX} from './car-look.js';
import {titlePose} from './title.js';
import {padLabels} from './gamepad.js';
import {rude} from './leaderboard/worker.js';

const NAME='garage';
const svg=(body,cls='ic',box='0 0 24 24')=>`<svg class="${cls}" viewBox="${box}" aria-hidden="true">${body}</svg>`;
const CATS=[
 {key:'paint',label:'Paint',list:PAINTS},
 {key:'wheels',label:'Wheels',list:WHEEL_OPTIONS},
 {key:'calipers',label:'Calipers',list:CALIPERS},
 {key:'plate',label:'Plate',list:null},
];

// ---- Drawings --------------------------------------------------------------------
// The parts, by the rules of the game's icons (Tools/ui-icons.js): a 24 grid,
// one line of 2 units, butt ends, mitred corners.
const at=(r,deg)=>{const a=deg*Math.PI/180;return `${(12+r*Math.sin(a)).toFixed(2)} ${(12-r*Math.cos(a)).toFixed(2)}`;};
const hoop=r=>`M${12-r} 12a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0z`;
const ICONS={
 paint:'M12 3 17.6 9.4A7.2 7.2 0 1 1 6.4 9.4z',
 wheels:hoop(9.5)+hoop(2.25)+[0,72,144,216,288].map(a=>`M${at(3.25,a)}L${at(8.5,a)}`).join(''),
 calipers:`M${at(8.5,96)}A8.5 8.5 0 1 1 ${at(8.5,-6)}`+hoop(2.25)+`M${at(10.5,10)}A10.5 10.5 0 0 1 ${at(10.5,80)}L${at(5.75,80)}A5.75 5.75 0 0 0 ${at(5.75,10)}z`,
 plate:'M4 7H20L21.5 8.500V15.500L20 17H4L2.5 15.500V8.500zM7.5 7V17',
};
const partIcon=key=>svg(`<path d="${ICONS[key]}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" stroke-miterlimit="6"/>`);
// The choices: flat, all seen square on, all one size. A paint is a disc of its colour.
// One mirrored half of each real casting, repeated round five axes.
const SPOKES={
 standard:'M.4-3 1.4-10 3.8-12 4.9-16.5 6-16 5-12 3.6-10 1.7-3Z',
 '772':'M1-3 2-8 4-15 4-17 7-15 5.5-14 3-8 1.8-3Z',
 '798m':'M.1-2.4 .8-8 1.7-16 3.8-15.6 2.3-8 1.2-3Z',
 '799m':'M1-3 1.5-7 2-7.5 2.5-17 3.7-17 2.2-3Z'
};
function wheelArt({design,id,swatch}){
 const dark=id==='jet-black',face=dark?swatch:design==='standard'&&id!=='bicolour'?'#b9bcbf':'#d8dbe0',half=`<path d="${SPOKES[design]}"/>`;
 const star=[0,72,144,216,288].map(a=>`<g transform="rotate(${a})">${half}<g transform="scale(-1 1)">${half}</g></g>`).join('');
 // The barrel behind, the casting in its own finish, then its face: burnished on the bicolour wheels.
 return svg(`<circle r="24" fill="#1b1d21"/><circle r="18" fill="${dark?'#7b8087':'#2f3237'}"/><g fill="${swatch}" stroke="${swatch}" stroke-width="1.8">${star}</g><circle r="17.8" fill="none" stroke="${face}" stroke-width="1.6"/><g fill="${face}">${star}<circle r="4.2"/></g>`,'sw','-24 -24 48 48');
}
const caliperArt=color=>svg(`<circle r="22" fill="#8d9298"/><circle r="9" fill="#1b1d21"/><path d="M3.990-22.650A23 23 0 0 1 22.650-3.990L12.8-2.260A13 13 0 0 0 2.260-12.800z" fill="${color}"/>`,'sw','-24 -24 48 48');
const art=(key,item)=>key==='paint'?`<i class="sw" style="background:${item.swatch}"></i>`:key==='wheels'?wheelArt(item):caliperArt(item.swatch);
// BMW's own wording: "metallic" follows a metallic paint's name, a frozen one says so itself.
// A wheel's drawing shows its spokes: the size, the number and the finish are enough.
const nameOf=(key,item)=>key==='wheels'?item.name.replace(/ (Double|V)-spoke/,''):key==='paint'&&item.finish==='metallic'?item.name+' metallic':item.name;
const partIndex=(key,list,look)=>Math.max(0,list.findIndex(x=>x.id===look[key]&&(key!=='wheels'||x.design===look.design)));

// ---- Shots -----------------------------------------------------------------------
// Where the camera stands for each part. The target (f, l, y) is metres ahead of
// the car, to its left and up; a the angle round it from ahead towards the car's
// left; r and h the eye's distance and height; w and tall half the width and
// height that must fit in the free part of the picture (the whole car's width follows
// from the angle); arc how far a drag turns.
// The grid's right-hand side is barriers, a lamp post and cones within the orbit:
// round the whole car the arc runs from the front, by the left flank, to the tail.
const ROUND=[.05,3.45];
const SHOTS={
 paint:{f:0,l:0,y:.46,a:.62,r:6.8,h:1.2,tall:.78,arc:ROUND},
 wheels:{f:1.265,l:.93,y:.33,a:1.16,r:2.3,h:.6,w:.55,tall:.34,arc:[.75,2]},
 calipers:{f:1.24,l:.93,y:.33,a:1.36,r:1.9,h:.5,w:.4,tall:.26,arc:[.95,1.8]},
 plate:{f:2.18,l:0,y:.38,a:.34,r:2.9,h:.8,w:.5,tall:.25,arc:[-.2,1]},
};
// The camera for a shot in a picture of this shape. free: the part of the picture
// the controls leave clear, as shares of its width and height.
export function shotPose(name,aspect,free={left:0,right:0,top:.06,bottom:.24},turn=0,lift=0,zoom=1){
 const s=SHOTS[name],wide=1-free.left-free.right,high=1-free.top-free.bottom;
 const r=s.r*(1+Math.max(0,Math.min(.35,(1.2-aspect)*.5)));
 const a=Math.max(s.arc[0],Math.min(s.arc[1],s.a+turn));
 // The near end of the car looks longer than the far end: keep the whole car, not its middle, centred.
 const round=s.arc===ROUND,near=round?4.6*Math.sin(a)*Math.cos(a)/r:0;
 const w=round?2.6*Math.abs(Math.sin(a))+1.38*Math.abs(Math.cos(a)):s.w;   // broadside it is widest
 const v=Math.max(s.tall/high/.86,w/(aspect*wide)/(.94-Math.max(0,free.right-.45)*2))*zoom;   // half the height in view at the car
 return {f:s.f,l:s.l,y:s.y-(free.bottom-free.top)*v,a,r,
  h:Math.max(.32,s.h*(r/s.r)+lift*s.r/6.8),side:near-(free.right-free.left)*.88*v*aspect,v};
}

// The interface's tokens (docs/interface.md). One column: four parts over a grid of
// four, so parts, name, choices and Drive share both edges. --w is its width, --d a
// choice's size, --n how many stand in a row, --g the gap that leaves, the same
// across and down. --edge is the even ground under the column, --fade how far it
// takes to leave the picture.
const S='#trial#trial#trial #trial-garage',D='html:not([data-touch]) '+S,T='html[data-touch] '+S;
const fade='transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease)';
// Eased at both ends, so the ground has no line where it begins.
const ground=Array.from({length:13},(_,i)=>{const x=1-i/12;return `rgba(8,9,11,${(x*x*x*(x*(6*x-15)+10)).toFixed(3)}) calc(var(--edge) + var(--fade)*${(i/12).toFixed(3)})`;}).join(',');
const css=`
${S}{--g:calc((var(--w) - var(--n)*var(--d))/(var(--n) - 1));background:linear-gradient(to left,${ground});touch-action:none;cursor:grab;overflow:hidden}
${S}.drag{cursor:grabbing}
${S} .item{outline:none}
${S} .headbar{pointer-events:none}
${S} h2{text-shadow:0 .12rem .65rem #000a}
${S} .gx-panel{position:absolute;box-sizing:border-box;width:var(--w);display:grid;grid-template:auto auto 1fr auto/100%;cursor:default}
${S} .gx-label{color:var(--t-tx,#fff);font:var(--t-tf);font-size:var(--t-f4,1.8rem);line-height:1.25;letter-spacing:0;text-transform:none}
${S} .gx-label.bad{color:var(--t-bad)}
${S} .gx-strip{width:auto;height:auto;min-height:0;display:block;padding:0;margin:0;background:none;box-shadow:none;clip-path:none;cursor:default}
/* A choice is a flat disc with one hairline; a thin white ring stands round the chosen one. */
${S} .gx-track{display:grid;grid-template-columns:repeat(var(--n),calc(var(--d) + 10px));gap:calc(var(--g) - 10px);margin:-5px}
${S} .gx-chip{display:block;box-sizing:border-box;width:calc(var(--d) + 10px);height:calc(var(--d) + 10px);padding:5px;border-radius:50%;cursor:pointer}
${S} .gx-chip.cur{box-shadow:inset 0 0 0 2px #fff}
${S} .sw{display:block;width:var(--d);height:var(--d);border-radius:50%;box-shadow:inset 0 0 0 1px rgba(255,255,255,.26)}
/* The plate: printed as the car wears it, typed straight onto. */
${S} .gx-plate{box-sizing:border-box;width:100%;height:6.4rem;display:flex;align-items:stretch;overflow:hidden;border-radius:var(--t-sr);background:#f4f4ef;cursor:text}
${S} .gx-eu{flex:none;width:3.4rem;display:grid;place-items:end center;padding-bottom:.8rem;background:#1d4fb0;color:#fff;font:600 1.5rem/1 var(--t-ui)}
${S} .gx-plate input{all:unset;flex:1;min-width:0;text-align:center;font:600 4rem/1 var(--t-num);letter-spacing:.04em;color:#16181b;text-transform:uppercase;caret-color:var(--t-red-fill)}
${S} .gx-plate input::placeholder{color:#5d636b;opacity:1}
${S} .gx-strip:focus .gx-plate,${S} .gx-plate:focus-within{outline:2px solid #fff;outline-offset:3px}
${S} .gx-strip.bad .gx-plate{outline:2px solid var(--t-bad);outline-offset:3px}
${S} .gx-strip:not(.plate) .gx-plate,${S} .gx-strip.plate .gx-track{display:none}
/* The parts: one line drawing each, its name under it. */
${S} .gx-dock{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;width:auto;height:auto;min-height:0;margin:0;padding:0;clip-path:none;background:none;box-shadow:none;cursor:default}
${S} .gx-tab{display:grid;justify-items:center;align-content:center;gap:.6rem;height:7.2rem;border-radius:var(--t-r);color:var(--t-tx2,#c2c4c9);font:500 var(--t-f5,1.5rem)/1 var(--t-ui);letter-spacing:0;text-transform:none;white-space:nowrap;cursor:pointer;${fade}}
${S} .gx-tab .ic{display:block;width:2.4rem;height:2.4rem;color:inherit}
${S} .gx-tab:hover{color:#fff}
${S} .gx-tab.on{background:rgba(255,255,255,.12);color:#fff}
${S} .gx-dock:focus .gx-tab.on{background:var(--t-on)}
${S} .gx-drive{display:flex;align-items:center;justify-content:center;width:100%;height:5.6rem;margin:0;border:0;border-radius:var(--t-r);clip-path:none;background:rgba(255,255,255,.12);box-shadow:none;color:#fff;font:var(--t-tf);font-size:var(--t-f3,2.2rem);letter-spacing:var(--t-tls);text-transform:uppercase;text-shadow:none;cursor:pointer;${fade}}
${S} .gx-drive:hover{background:rgba(255,255,255,.2)}
${S} .gx-drive:is(:focus,:active){background:var(--t-on)}
${D}{--w:28rem;--n:4;--d:5rem;--edge:calc(var(--w) + var(--t-s6));--fade:16rem}
${D} .gx-panel{right:var(--t-s6);top:50%;height:44.6rem;transform:translateY(-50%)}
${D} .gx-label{margin:var(--t-s5) 0 var(--t-s4)}
/* Back is the footer's prompt on the desktop, a tile on touch. */
${D} .gx-back{display:none}
${T} .gx-back{position:absolute;left:auto;top:calc(10px + env(safe-area-inset-top));right:calc(18px + env(safe-area-inset-right));width:max-content;height:44px;padding:0 14px 0 8px;display:flex;align-items:center;gap:8px;border:0;border-radius:var(--t-r);background:rgba(255,255,255,.12);box-shadow:none;color:#fff;font:var(--t-tf);font-size:15px;letter-spacing:var(--t-uls);text-transform:uppercase}
${T} .gx-back:active{background:var(--t-on)}
${T} .gx-back .pb{display:flex;align-items:center;gap:8px}
${T} .gx-back .pb :is(.kb,.gp){display:none}
${T} .gx-back .gx-chev{display:grid;font-size:18px;color:inherit}

/* ---- Phones, held sideways: the column under the right thumb. ---- */
/* clip, not hidden: focusing the plate must not scroll the whole screen sideways. */
${T}{--t-r:6px;--t-sr:4px;--w:232px;--n:4;--d:44px;--edge:calc(var(--w) + 18px + env(safe-area-inset-right));--fade:150px;display:block;padding:0;overflow:clip}
${T} .headbar{display:flex;align-items:center;position:absolute;left:calc(18px + env(safe-area-inset-left));top:calc(10px + env(safe-area-inset-top));height:44px;padding:0;min-width:0;clip-path:none;background:none}
${T} .headbar h2{margin:0;font:var(--t-disp);font-size:var(--t-f2,22px);letter-spacing:var(--t-dls);text-transform:var(--t-case);color:#fff;text-shadow:0 1px 8px #0009}
${T} .gx-panel{right:calc(18px + env(safe-area-inset-right));bottom:calc(10px + env(safe-area-inset-bottom));width:var(--w);height:318px}
${T} .gx-label{margin:12px 0 11px;font-size:var(--t-f4,15px);line-height:18px}
${T} .gx-tab{gap:5px;height:48px;font-size:var(--t-f5,13px)}
${T} .gx-tab .ic{width:22px;height:22px}
${T} .gx-plate{height:46px}
${T} .gx-eu{width:24px;font-size:11px;padding-bottom:5px}
${T} .gx-plate input{font-size:28px;user-select:text;-webkit-user-select:text}
${T} .gx-drive{height:46px;font-size:var(--t-f3,18px)}
/* A short phone: paint in two rows of six, the drawings larger. */
@media (orientation:landscape) and (max-height:371px){
 ${T}{--w:264px;--n:6;--d:34px;--fade:110px}
 ${T} .gx-track:is(.of-wheels,.of-calipers){--n:4;--d:49px;--g:22.6px;row-gap:2px}
 ${T} .gx-panel{height:264px}
 ${T} .gx-label{margin:8px 0}
}
/* Upright: the same column along the foot. */
@media (orientation:portrait){
 ${T}{--w:calc(100vw - 36px);--n:6;--d:44px;--edge:calc(300px + env(safe-area-inset-bottom));--fade:130px;background:linear-gradient(to top,${ground})}
 ${T} .gx-track.of-wheels{--n:7;--d:36px;--g:calc((var(--w) - 252px)/6)}
 ${T} .gx-panel{height:280px}
 ${T} .gx-tab{height:52px}
}
`;

export function garageScreen({trial,look,profile,touch}){
 const root=document.getElementById('trial');
 const style=document.createElement('style');style.textContent=css;root.append(style);
 const B=(k,cls='key')=>`<i class="${cls}" data-button="${k}" data-k="${k}"></i>`;
 const backMarkup=`<span class="pb"><i class="gx-chev">${uiIcon('back')}</i><span class="gp">${B('B')}</span><span class="kb"><i class="cap" data-k="Esc"></i></span>Back</span>`;

 // ---- The garage screen -------------------------------------------------------
 const el=document.createElement('div');
 el.className='screen';el.id='trial-garage';el.hidden=true;
 el.innerHTML=`<div class="headbar"><h2>Garage</h2></div>
<div class="gx-panel">
<div class="item gx-dock" id="trial-garage-dock" tabindex="-1" role="tablist" aria-label="Parts"></div>
<div class="gx-label" aria-live="polite"></div>
<div class="item gx-strip" id="trial-garage-strip" tabindex="-1" role="listbox" aria-label="Choices">
 <div class="gx-track"></div>
 <label class="gx-plate"><i class="gx-eu">GR</i><input id="trial-garage-plate" aria-label="Number plate" maxlength="${PLATE_MAX+2}" placeholder="Standard" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done"></label>
</div>
<button class="item gx-drive" id="trial-garage-drive" type="button">Drive</button>
</div>
<button class="gx-back" type="button">${backMarkup}</button>`;
 const $=s=>el.querySelector(s);
 const strip=$('.gx-strip'),track=$('.gx-track'),label=$('.gx-label'),dock=$('.gx-dock'),drive=$('.gx-drive'),input=$('input');

 // ---- State -------------------------------------------------------------------
 let cat=0;                     // index into CATS
 const cursor={};               // key -> index of the choice under the cursor
 const saved=()=>profile.look;
 const current=()=>CATS[cat];
 const indexOf=c=>partIndex(c.key,c.list,saved());

 // ---- Camera: a shot for each part, turned by a drag ------------------------------
 let shot='paint',turn=0,lift=0,zoom=1,idle=0,showing=false,bumpers=[false,false],creep=1,padRow=0;
 let from=null,age=0,now=null,view=0;   // the move under way: where it began, its seconds, the last pose, its half height
 const still=globalThis.matchMedia?.('(prefers-reduced-motion:reduce)');
 const MOVE=.9,ease=x=>x>=1?1:x*x*(3-2*x);
 // What the controls leave clear of the picture. Measured when the garage opens and when the window changes.
 let free={left:0,right:0,top:.06,bottom:.24};
 function measure(){
  const W=innerWidth,H=innerHeight,panel=el.querySelector('.gx-panel').getBoundingClientRect();
  if(!panel.width)return;
  // The ground fades out over some way beside the column: the car keeps clear of most of it.
  const fade=parseFloat(getComputedStyle(el).getPropertyValue('--fade'))*(touch?1:parseFloat(getComputedStyle(document.documentElement).fontSize))*.55;
  free=touch&&H>W?{left:0,right:0,top:.09,bottom:Math.min(.6,(H-panel.top+fade*.5)/H)}:{left:0,right:(W-panel.left+fade)/W,top:touch?.05:.08,bottom:touch?.05:.09};
 }
 addEventListener('resize',()=>{if(showing)measure();});
 // Start a move to a part's shot. A shot already open keeps the player's own angle.
 function aim(name){
  if(name===shot)return;
  shot=name;turn=lift=0;zoom=1;idle=0;from=now;age=0;
 }
 const spun=()=>SHOTS[shot].a+turn;
 const hold=t=>{const s=SHOTS[shot];return Math.max(s.arc[0],Math.min(s.arc[1],s.a+t))-s.a;};
 const tan=deg=>Math.tan(deg*Math.PI/360);
 function pose(t,aspect){
  const to=shotPose(shot,aspect,free,turn,lift,zoom);
  if(!from){
   // Opened over the title: the move starts from the title's own framing.
   const p=titlePose(t,aspect,false),angle=aspect>=16/9?38:Math.min(68,360/Math.PI*Math.atan(tan(38)*16/9/aspect));
   from={f:0,l:0,y:.55,a:p.angle,r:p.radius,h:p.height,side:p.offset*p.radius,v:p.radius*tan(angle)};
  }
  const k=still?.matches?1:ease(age/MOVE);
  now={};for(const i in to)now[i]=from[i]+(to[i]-from[i])*k;
  view=360/Math.PI*Math.atan(now.v/now.r);
  return {forward:now.f,left:now.l,aimY:now.y,angle:now.a,radius:now.r,height:now.h,offset:now.side/now.r};
 }
 const fov=()=>Math.max(8,Math.min(75,view));
 // The free-look camera (Tools/look.js) must not take the right stick while the garage turns the car.
 const lookCtl=trial.game?.look,muted=lookCtl&&Object.getOwnPropertyDescriptor(lookCtl,'muted');
 if(muted?.set&&muted.configurable)Object.defineProperty(lookCtl,'muted',{get:muted.get,set(v){muted.set.call(this,v||showing);},configurable:true,enumerable:true});

 // Drag the scene (mouse or touch) to turn the car; the wheel or a pinch zooms.
 const fingers=new Map();let drag=false;
 const tilt=y=>{lift=Math.max(-.7,Math.min(1.6,lift+y));idle=0;};
 const pull=k=>{zoom=Math.max(.7,Math.min(1.25,zoom*k));idle=0;};
 const spread=()=>{const [a,b]=[...fingers.values()];return Math.hypot(a.x-b.x,a.y-b.y);};
 el.addEventListener('pointerdown',e=>{
  if(e.button>0||fingers.size>1||e.target.closest('.gx-chip,.gx-tab,button,input,label'))return;
  fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  try{el.setPointerCapture(e.pointerId);}catch{}
  drag=true;el.classList.add('drag');idle=0;
 });
 el.addEventListener('pointermove',e=>{
  const last=fingers.get(e.pointerId);if(!last)return;
  const h=Math.max(1,innerHeight),apart=fingers.size>1?spread():0,dx=e.clientX-last.x,dy=e.clientY-last.y;
  last.x=e.clientX;last.y=e.clientY;
  if(apart)pull(apart/Math.max(1,spread()));
  else{turn=hold(turn-dx/h*2.4);tilt(dy/h*2.2);}
 });
 const drop=e=>{if(fingers.delete(e.pointerId)&&!fingers.size){drag=false;el.classList.remove('drag');}};
 el.addEventListener('pointerup',drop);el.addEventListener('pointercancel',drop);
 el.addEventListener('wheel',e=>{e.preventDefault();pull(Math.exp(e.deltaY*.001));},{passive:false});

 // ---- The parts and their choices ----------------------------------------------------
 function renderDock(){
  const here=current();
  dock.innerHTML=CATS.map((c,i)=>`<span class="gx-tab${c===here?' on':''}" id="gx-tab-${c.key}" role="tab" aria-selected="${c===here}" data-i="${i}" data-key="${c.key}">${partIcon(c.key)}<span>${c.label}</span></span>`).join('');
  dock.setAttribute('aria-activedescendant','gx-tab-'+here.key);
 }
 function renderStrip(){
  const c=current();
  strip.classList.toggle('plate',!c.list);
  strip.classList.remove('bad');label.classList.remove('bad');
  if(!c.list){
   strip.removeAttribute('aria-activedescendant');
   if(document.activeElement!==input)input.value=saved().plate;
   plateLabel();
   return;
  }
  cursor[c.key]??=indexOf(c);
  track.className='gx-track of-'+c.key;
  track.innerHTML=c.list.map((item,i)=>
   `<span class="gx-chip" id="gx-choice-${i}" data-i="${i}" role="option" aria-label="${nameOf(c.key,item)}">${art(c.key,item)}</span>`).join('');
  mark();
 }
 // The chosen one and its name.
 function mark(){
  const c=current();if(!c.list)return;
  const i=cursor[c.key],chips=track.children;
  for(let j=0;j<chips.length;j++){
   chips[j].classList.toggle('cur',j===i);
   chips[j].setAttribute('aria-selected',j===i);
  }
  strip.setAttribute('aria-activedescendant','gx-choice-'+i);
  label.textContent=nameOf(c.key,c.list[i]);
 }
 function plateLabel(error){
  strip.classList.toggle('bad',!!error);label.classList.toggle('bad',!!error);
  label.textContent=error||(saved().plate?plateGreek(saved().plate):'Standard plate');
 }
 function renderAll(){renderDock();renderStrip();}

 // Put a choice on the car and keep it.
 function choose(i){
  const c=current();if(!c.list)return;
  i=Math.max(0,Math.min(c.list.length-1,i));
  const item=c.list[i];
  cursor[c.key]=i;
  const choice={...saved(),[c.key]:item.id};
  if(c.key==='wheels')choice.design=item.design;
  look.apply(profile.setLook(choice));
  aim(c.key);
  mark();
 }
 function step(x){
  const c=current();if(!c.list)return;
  const i=Math.max(0,Math.min(c.list.length-1,cursor[c.key]+x));
  if(i===cursor[c.key])return;
  trial.sound('move');choose(i);
 }
 // Up or down a row of the grid. False at its edge: the parts are above it, Drive below.
 function stepRow(y){
  const c=current();if(!c.list||document.activeElement!==strip)return false;
  const n=getComputedStyle(track).gridTemplateColumns.split(' ').length,i=cursor[c.key],row=Math.floor(i/n)+y;
  if(row<0||row>Math.floor((c.list.length-1)/n))return false;
  step(Math.min(c.list.length-1,i+y*n)-i);return true;
 }
 function setCat(i){
  i=(i+CATS.length)%CATS.length;
  if(i===cat)return;
  cat=i;const c=current();
  aim(c.key);
  if(c.list)cursor[c.key]=indexOf(c);
  trial.sound('move');
  renderAll();
  handle.refresh();
 }

 // ---- The plate ---------------------------------------------------------------------
 function typed(){
  const raw=input.value,text=plateText(raw,rude);
  if(text==null){plateLabel(plateError(raw));return;}
  look.apply(profile.setLook({...saved(),plate:text}));
  plateLabel();
 }
 // Why typed text cannot be a plate, in the fewest words: the first letter a Greek plate lacks, the length, or a refused word.
 function plateError(raw){
  if(plateText(raw)!=null)return 'Not allowed on a plate';
  for(const c of raw.normalize('NFC').toLocaleUpperCase('el'))if(plateText(c)==null&&c.trim()&&c!=='-')return `No ${c} on Greek plates`;
  return `${PLATE_MAX} characters at most`;
 }
 input.addEventListener('input',typed);
 input.addEventListener('blur',()=>{input.value=saved().plate;if(!current().list)plateLabel();});
 input.addEventListener('focus',()=>input.select());

 // ---- Pointer and activation --------------------------------------------------------
 // Straight to the road, with the car as it is now: from the title a new run, from a pause the same one.
 let openedAt=0;
 function go(){
  if(performance.now()-openedAt<400)return;   // the press that opened the garage, twice
  handle.back();
  if(trial.state==='paused')document.getElementById('trial-resume')?.click();
  else trial.retry();
 }
 drive.addEventListener('click',go);
 strip.addEventListener('click',e=>{
  if(!current().list){
   if(e.target===input)return;
   // Enter or A: start typing, then keep it, with Drive next.
   if(document.activeElement===input){trial.sound('select');handle.focus(drive);}
   else{input.focus();}
   return;
  }
  const chip=e.target.closest('.gx-chip');
  if(chip){if(+chip.dataset.i!==cursor[current().key]){trial.sound('move');choose(+chip.dataset.i);}}
  else if(!e.isTrusted)go();   // Enter or A on the row: the choice is already on the car
 });
 dock.addEventListener('click',e=>{
  const tab=e.target.closest('.gx-tab');
  if(tab)setCat(+tab.dataset.i);
  else if(!e.isTrusted)handle.focus(strip);    // Enter or A on the parts: down to their choices
 });
 el.querySelector('.gx-back').addEventListener('click',()=>handle.back());

 // Pad face-button letters follow the connected pad, like the prompt bar's.
 function relabel(scope){
  const pads=navigator.getGamepads?.()??[],pad=[...pads].find(p=>p?.connected);
  const labels=padLabels(pad?.id??'',trial.settings?.padLabels??'auto');
  const generic=labels.A==='↓',positions={A:'bottom',B:'right',X:'left',Y:'top'};
  for(const b of scope.querySelectorAll('[data-button]')){
   const k=b.dataset.button;b.dataset.k=labels[k]??k;
   if(positions[k]){b.classList.toggle('position',generic);b.setAttribute('aria-label',generic?positions[k]+' face button':labels[k]);}
  }
 }

 // The footer: what the keys or the pad do here.
 const pb=(pad,keys,word)=>`<span class="pb"><span class="gp">${pad}</span><span class="kb">${keys}</span>${word}</span>`,cap=k=>`<i class="cap" data-k="${k}"></i>`;
 const backPrompt=pb(B('B'),cap('Esc'),'Back'),partPrompt=pb('<span class="shoulders"></span>',cap('Q E'),'Part');
 const prompts=item=>pb(B('A'),cap('Enter'),item===dock?'Choose':item===strip&&!current().list?'Type':'Drive')+partPrompt+backPrompt;

 const handle=trial.addScreen(NAME,{element:el,focus:'garage-strip',
  menu:{id:'garage-open',art:null,label:'Garage',after:'online'},
  pose,fov,
  horizontal(item,x){
   if(item===strip)step(x);
   else if(item===dock)setCat(cat+x);
  },
  // Up and down go by the grid's rows. Q and E change part, as the bumpers do.
  keys(e){
   if((e.code==='ArrowUp'||e.code==='ArrowDown')&&stepRow(e.code==='ArrowUp'?-1:1)){e.preventDefault();return true;}
   if((e.code!=='KeyQ'&&e.code!=='KeyE')||e.repeat||e.target===input)return false;
   e.preventDefault();const x=e.code==='KeyQ'?-1:1;
   setCat(cat+x);return true;
  },
  // The same on a pad, one row to a press. A direction held since before the garage opened waits.
  pad(p){
   const ay=p.axes[1]??0,y=(p.buttons[13]?.pressed?1:0)-(p.buttons[12]?.pressed?1:0)||(Math.abs(ay)>.5?Math.sign(ay):0);
   if(!y)padRow=0;
   else if(!padRow)padRow=stepRow(y)?2:1;
   return padRow===2;
  },
  prompt:item=>prompts(item),
  // Esc or B while typing a plate leaves the field, not the garage.
  back(){
   if(document.activeElement!==input)return false;
   handle.focus(strip);return true;
  },
  render(){
   openedAt=performance.now();
   if(!showing){showing=true;from=null;age=0;turn=lift=0;zoom=1;idle=0;shot=current().key;padRow=1;}
   // Every open starts on the saved look.
   look.apply(saved());
   for(const c of CATS)if(c.list)cursor[c.key]=indexOf(c);
   renderAll();relabel(el);measure();
  }});

 function frame(dt){
  if(trial.view!==NAME){
   showing=false;
   return;
  }
  age+=dt;idle+=dt;
  // The right stick turns the car and raises the eye; the bumpers change part.
  const pads=navigator.getGamepads?.()??[];
  for(const p of pads){
   if(!p?.connected||p.mapping!=='standard')continue;
   const ax=Math.abs(p.axes[2]??0)>.15?p.axes[2]:0,ay=Math.abs(p.axes[3]??0)>.15?p.axes[3]:0;
   if(ax||ay){turn=hold(turn-ax*1.9*dt);tilt(ay*1.3*dt);}
   const lb=!!p.buttons[4]?.pressed,rb=!!p.buttons[5]?.pressed;
   if(lb&&!bumpers[0])setCat(cat-1);
   if(rb&&!bumpers[1])setCat(cat+1);
   bumpers=[lb,rb];
   break;
  }
  // Left alone, the turntable creeps round the whole car. A close shot stays where it is.
  if(idle>3&&!drag&&SHOTS[shot].arc===ROUND&&!still?.matches){
   turn=hold(turn+creep*.075*dt*Math.min(1,(idle-3)/2));
   if(spun()>=ROUND[1]||spun()<=ROUND[0])creep=spun()>=ROUND[1]?-1:1;
  }
 }
 return {frame,
  open:()=>{if(trial.view!==NAME)handle.open();},
  // For screenshots and tests: turn the car to an angle.
  spin(a,l=0){turn=hold(a-SHOTS[shot].a);lift=l;idle=-1e9;}};
}
