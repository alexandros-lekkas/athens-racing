// The garage: the driver's own Z4 on the start grid, turned like a car on a
// showroom turntable, with the parts as a row of tabs along the foot and the
// open part's choices, with the chosen one named, just above. Every choice is
// open from the first visit.
//
// Cost: DOM only. Choices go to the car through look.apply (material values
// and uniforms, no new programs). With the garage closed, frame() compares
// two strings and returns.
import {uiIcon} from './ui-icons.js';
import {PAINTS,WHEEL_OPTIONS,CALIPERS,LIVERIES,plateText,plateGreek,PLATE_MAX} from './car-look.js';
import {titlePose} from './title.js';
import {padLabels} from './gamepad.js';
import {rude} from './leaderboard/worker.js';

const NAME='garage';
const svg=(body,cls='ic',box='0 0 24 24')=>`<svg class="${cls}" viewBox="${box}" aria-hidden="true">${body}</svg>`;
const GLYPH={
 garage:'<path d="M12 2.2 23 8.4v13.4h-3.4V10.6H4.4v11.2H1V8.4z"/><path d="M6.4 12.6h11.2v2.2H6.4zM6.4 16.2h11.2v2.2H6.4zM6.4 19.8h11.2V22H6.4z"/>',
};
const glyph=(n,cls='ic')=>svg(GLYPH[n],cls);

// The dock. Stripe and Pinstripe belong to the livery: they show only while
// it has a layout.
const CATS=[
 {key:'paint',label:'Paint',list:PAINTS},
 {key:'livery',label:'Livery',list:LIVERIES},
 {key:'stripe',label:'Stripe',list:PAINTS,sub:true},
 {key:'pin',label:'Pinstripe',list:PAINTS,sub:true},
 {key:'wheels',label:'Wheels',list:WHEEL_OPTIONS},
 {key:'calipers',label:'Calipers',list:CALIPERS},
 {key:'plate',label:'Plate',list:null},
];
const paintHex=id=>(PAINTS.find(p=>p.id===id)??PAINTS[0]).swatch;

// ---- Chip art ------------------------------------------------------------------
function wheelArt({design,id,swatch}){
 // One mirrored half of the real casting, repeated around five axes.
 const paths={
  standard:'M.4-3 1.4-10 3.8-12 4.9-16.5 6-16 5-12 3.6-10 1.7-3Z',
  '772':'M1-3 2-8 4-15 4-17 7-15 5.5-14 3-8 1.8-3Z',
  '798m':'M.1-2.4 .8-8 1.7-16 3.8-15.6 2.3-8 1.2-3Z',
  '799m':'M1-3 1.5-7 2-7.5 2.5-17 3.7-17 2.2-3Z'
 };
 const bright=id==='jet-black'||design==='standard'&&id!=='bicolour'?swatch:'#d8dbe0';
 const radius=design==='798m'?16:17.4;
 const spokes=[0,72,144,216,288].map(a=>`<g transform="rotate(${a})"><path d="${paths[design]}"/><path d="${paths[design]}" transform="scale(-1 1)"/></g>`).join('');
 return svg(`<circle r="23.5" fill="#0c0e11"/><circle r="${radius}" fill="#50545a" stroke="${bright}" stroke-width="1.2"/><circle r="12" fill="#34383c"/><g style="fill:${bright};stroke:${swatch};stroke-width:.55">${spokes}<circle r="4.4"/></g><circle r="1.9" fill="#0c0e11"/>`,'sw wheel','-24 -24 48 48');
}
function caliperArt(color){
 const holes=Array.from({length:10},(_,i)=>`<circle r="1.1" cx="0" cy="-14" transform="rotate(${i*36})"/>`).join('');
 return svg(`<circle r="21.5" fill="#6b7179"/><circle r="21.5" fill="none" stroke="#9aa1a9" stroke-width="1"/><g fill="#41464d">${holes}</g><circle r="8.4" fill="#262a30"/><path d="M8.6-19.6A21.5 21.5 0 0 1 21.3 3.2" fill="none" style="stroke:${color}" stroke-width="10" stroke-linecap="round"/><path d="M11.4-15.4A17 17 0 0 1 17.2 0" fill="none" stroke="#ffffff55" stroke-width="1.6" stroke-linecap="round"/>`,'sw caliper','-24 -24 48 48');
}
// A layout drawn on the car seen from above (centre, twin) or from the side.
function liveryArt(id,look){
 const body=paintHex(look.paint),band=paintHex(look.stripe),pin=paintHex(look.pin);
 if(id==='side')return svg(`<path d="M3 30h42l2-6-6-3-9-1-7-6H16l-6 6-6 1-2 4z" fill="${body}" stroke="#ffffff59" stroke-width=".8"/><path d="M5 25.2h38" stroke="${pin}" stroke-width="3.6"/><path d="M5 25.2h38" stroke="${band}" stroke-width="2"/><circle cx="12" cy="30" r="4.2" fill="#0c0e11"/><circle cx="37" cy="30" r="4.2" fill="#0c0e11"/>`,'sw livery','0 0 48 40');
 // From above, nose to the right: the bands run nose to tail, under the open cabin.
 const lanes=id==='twin'?[16.6,23.4]:id==='centre'?[20]:[];
 const w=id==='twin'?3.4:6;
 const bands=lanes.map(y=>`<rect x="2" y="${y-w/2-.9}" width="44" height="${w+1.8}" fill="${pin}"/><rect x="2" y="${y-w/2}" width="44" height="${w}" fill="${band}"/>`).join('');
 const shape='M5 12q0-4 5-4.6l26-.4q7 .4 9 4.5 1 4.5 1 8.5t-1 8.5q-2 4.1-9 4.5l-26-.4q-5-.6-5-4.6z';
 return svg(`<defs><clipPath id="gx-top-${id}"><path d="${shape}"/></clipPath></defs><path d="${shape}" fill="${body}" stroke="#ffffff59" stroke-width=".8"/><g clip-path="url(#gx-top-${id})">${bands}</g><path d="M17 12.6h8l2.6 2v10.8l-2.6 2h-8q-1.6-7.4 0-14.8z" fill="#0b0f14"/>`,'sw livery','0 0 48 40');
}
function art(key,item,look){
 if(key==='paint'||key==='stripe'||key==='pin')return `<i class="sw paint" style="--c:${item.swatch}"></i>`;
 if(key==='finish')return `<i class="sw paint ${item.id}" style="--c:${paintHex(look.paint)}"></i>`;
 if(key==='wheels')return wheelArt(item);
 if(key==='calipers')return caliperArt(item.swatch);
 if(key==='tint')return `<i class="sw tint" style="--o:${(item.opacity*1.25).toFixed(2)}"></i>`;
 if(key==='livery')return liveryArt(item.id,look);
 return '';
}

// The interface's tokens (docs/interface.md): one left edge, one row of choices with the
// chosen one named above it, the parts as tabs under it, the car left alone above both.
const S='#trial#trial#trial #trial-garage',D='html:not([data-touch]) '+S,T='html[data-touch] '+S;
const fade='transition:background var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease)';
const css=`
${S}{background:linear-gradient(180deg,rgba(4,5,8,.5),transparent 9rem),linear-gradient(0deg,rgba(4,5,8,.8),transparent 27rem);touch-action:none;cursor:grab;overflow:hidden}
${S}.drag{cursor:grabbing}
${S} .item{outline:none}
${S} .headbar{pointer-events:none}
${S} .headbar .blk{display:none}
${D} .headbar{left:var(--t-s6);top:var(--t-s6)}
${S} h2{text-shadow:0 .12rem .65rem #000a}
${S} .gx-strip{position:absolute;display:flex;flex-direction:column-reverse;align-items:flex-start;gap:var(--t-s3);width:auto;height:auto;min-height:0;padding:0;margin:0;background:none;box-shadow:none;clip-path:none;cursor:default}
${D} .gx-strip{left:var(--t-s6);bottom:calc(var(--t-s5) + var(--t-s6) + var(--t-s4) + 4.8rem + var(--t-s3))}
${S} .gx-track{display:flex;gap:var(--t-s2)}
${S} .gx-chip{flex:none;width:6rem;height:6rem;display:grid;place-items:center;cursor:pointer;border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);${fade}}
${S} .gx-chip:hover{box-shadow:inset 0 0 0 1px rgba(255,255,255,.5)}
${S} .gx-chip.cur{box-shadow:inset 0 0 0 .2rem #fff}
${S} .gx-strip:is(:focus,:focus-within) .gx-chip.cur{box-shadow:inset 0 0 0 .2rem var(--t-red-hi),var(--t-onsh)}
${S} .sw{display:block;flex:none}
/* Paint as a flat sample under one light: the colour is the information. */
${S} .sw.paint{width:4.4rem;height:4.4rem;border-radius:calc(var(--t-r)*.6);background:linear-gradient(155deg,color-mix(in srgb,var(--c) 72%,#fff) 0,var(--c) 42%,color-mix(in srgb,var(--c) 82%,#000) 100%);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)}
${S} .sw:is(.wheel,.caliper){width:5rem;height:5rem;border-radius:50%}
${S} .sw.livery{width:5rem;height:4.2rem}
${S} .gx-label{min-height:1em;color:#fff;font:var(--t-tf);font-size:2.2rem;line-height:1;letter-spacing:var(--t-uls);text-transform:none;white-space:nowrap;text-shadow:0 .1rem .5rem #000c}
${S} .gx-strip.bad .gx-label{color:var(--t-bad)}
/* The plate: printed as the car wears it, typed straight onto. */
${S} .gx-plate{width:27rem;height:6rem;display:flex;align-items:stretch;border-radius:.4rem;background:#f4f4ef;box-shadow:inset 0 0 0 .24rem #202226;cursor:text}
${S} .gx-eu{flex:none;width:3.2rem;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:.6rem;margin:.24rem 0 .24rem .24rem;border-radius:.2rem 0 0 .2rem;background:#1d4fb0;color:#fff;font:600 1.4rem/1 var(--t-ui)}
${S} .gx-eu::before{content:"";width:1.5rem;height:1.5rem;margin:.7rem 0 auto;border-radius:50%;border:.2rem dotted #f5cf2a}
${S} .gx-plate input{all:unset;flex:1;min-width:0;text-align:center;font:600 4.2rem/1 var(--t-num);letter-spacing:.06em;color:#16181b;text-transform:uppercase;caret-color:var(--t-red-fill)}
${S} .gx-plate input::placeholder{color:#5d636b;font:600 2.4rem/1 var(--t-ui);letter-spacing:.06em}
${S} .gx-strip:focus .gx-plate,${S} .gx-plate:focus-within{box-shadow:inset 0 0 0 .24rem #202226,0 0 0 .24rem var(--t-red-hi),var(--t-onsh)}
${S} .gx-strip.bad .gx-plate{box-shadow:inset 0 0 0 .24rem #202226,0 0 0 .24rem var(--t-bad)}
${S} .gx-strip:not(.plate) .gx-plate,${S} .gx-strip.plate .gx-rail{display:none}
/* The parts. The open one is lit; it fills red while the row has focus. */
${S} .gx-dock{display:flex;align-items:stretch;gap:var(--t-s1);width:auto;min-height:0;margin:0;padding:var(--t-s1);border-radius:var(--t-r);clip-path:none;background:var(--t-tile);box-shadow:var(--t-tb);cursor:default}
${D} .gx-dock{position:absolute;left:var(--t-s6);bottom:calc(var(--t-s5) + var(--t-s6) + var(--t-s4));height:4.8rem}
${S} .gx-tab{display:flex;align-items:center;gap:var(--t-s2);padding:0 var(--t-s4);border-radius:var(--t-sr);color:#dcdde1;font:var(--t-tf);font-size:1.9rem;letter-spacing:var(--t-uls);text-transform:uppercase;cursor:pointer;${fade}}
${S} .gx-tab.off{display:none}
${S} .gx-tab.sub::before{content:"";width:1.2rem;height:1.2rem;border-radius:.2rem;background:var(--c);box-shadow:0 0 0 1px rgba(255,255,255,.4)}
${S} .gx-tab:hover{color:#fff}
${S} .gx-tab.on{color:#fff;background:rgba(255,255,255,.14)}
${S} .gx-dock:focus .gx-tab.on{background:var(--t-on);box-shadow:var(--t-onb)}
/* Back is the footer's prompt on the desktop, a tile on touch. */
${D} .gx-back{display:none}
${T} .gx-back{position:absolute;left:auto;top:calc(10px + env(safe-area-inset-top));right:calc(18px + env(safe-area-inset-right));width:max-content;height:44px;padding:0 14px 0 8px;display:flex;align-items:center;gap:8px;border:0;border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);font:var(--t-tf);font-size:15px;letter-spacing:var(--t-uls);text-transform:uppercase}
${T} .gx-back:active{background:var(--t-on);color:#fff}
${T} .gx-back .pb{display:flex;align-items:center;gap:8px}
${T} .gx-back .pb :is(.kb,.gp){display:none}
${T} .gx-back .gx-chev{display:grid;font-size:18px;color:var(--t-icon)}
${T} .gx-back:active .gx-chev{color:#fff}

/* ---- Phones: the same composition in pixels. ---- */
/* clip, not hidden: focusing the plate must not scroll the whole screen sideways. */
${T}{--t-r:6px;--t-sr:4px;display:block;padding:0;overflow:clip;background:linear-gradient(0deg,rgba(4,5,8,.82),transparent 190px)}
${T} .headbar{display:flex;align-items:center;position:absolute;left:calc(18px + env(safe-area-inset-left));top:calc(10px + env(safe-area-inset-top));height:44px;padding:0;min-width:0;clip-path:none;background:none}
${T} .headbar h2{margin:0;font:var(--t-disp);font-size:24px;letter-spacing:var(--t-dls);text-transform:var(--t-case);color:#fff;text-shadow:0 1px 8px #0009}
${T} .gx-strip{left:0;right:0;bottom:calc(68px + env(safe-area-inset-bottom));align-items:center;gap:10px}
${T} .gx-rail{max-width:100%;overflow-x:auto;scrollbar-width:none;touch-action:pan-x;padding:0 calc(12px + env(safe-area-inset-right)) 0 calc(12px + env(safe-area-inset-left))}
${T} .gx-track{gap:8px}
${T} .gx-chip{width:52px;height:52px}
${T} .gx-chip.cur{box-shadow:inset 0 0 0 2px #fff}
${T} .gx-strip:is(:focus,:focus-within) .gx-chip.cur{box-shadow:inset 0 0 0 2px var(--t-red-hi)}
${T} .sw.paint{width:38px;height:38px}
${T} .sw:is(.wheel,.caliper){width:42px;height:42px}
${T} .sw.livery{width:42px;height:35px}
${T} .gx-label{font-size:16px;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis}
${T} .gx-plate{width:min(230px,70vw);height:52px;border-radius:4px}
${T} .gx-eu{width:26px;font-size:12px;padding-bottom:5px}
${T} .gx-eu::before{width:12px;height:12px;margin-top:6px;border-width:2px}
${T} .gx-plate input{font-size:34px;user-select:text;-webkit-user-select:text}
${T} .gx-plate input::placeholder{font-size:20px}
${T} .gx-dock{position:absolute;left:0;right:0;bottom:calc(10px + env(safe-area-inset-bottom));height:48px;padding:2px;gap:2px;width:max-content;max-width:calc(100% - 24px - env(safe-area-inset-left) - env(safe-area-inset-right));margin:0 auto;overflow-x:auto;scrollbar-width:none;touch-action:pan-x}
${T} .gx-tab{flex:none;min-height:44px;padding:0 11px;gap:6px;font-size:15px;letter-spacing:.03em}
@media(max-width:500px){${T} .gx-tab{padding:0 7px;font-size:13px}}
${T} .gx-tab.sub::before{width:10px;height:10px}
/* Upright: every choice at once, up to six a row. */
@media (orientation:portrait){
 ${T} .gx-track{flex-wrap:wrap;justify-content:center;width:352px;max-width:100%}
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
 el.innerHTML=`<div class="headbar"><span class="blk">${glyph('garage')}</span><h2>Garage</h2></div>
<div class="item gx-strip" id="trial-garage-strip" tabindex="-1" role="listbox" aria-label="Choices">
 <div class="gx-rail"><div class="gx-track"></div></div>
 <label class="gx-plate"><i class="gx-eu">GR</i><input id="trial-garage-plate" aria-label="Number plate" maxlength="${PLATE_MAX+2}" placeholder="Standard" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done"></label>
 <div class="gx-label" aria-live="polite"></div>
</div>
<div class="item gx-dock" id="trial-garage-dock" tabindex="-1" role="tablist" aria-label="Parts"></div>
<button class="gx-back" type="button">${backMarkup}</button>`;
 const $=s=>el.querySelector(s);
 const strip=$('.gx-strip'),track=$('.gx-track'),label=$('.gx-label'),dock=$('.gx-dock'),input=$('input');

 // ---- State -------------------------------------------------------------------
 let cat=0;                     // index into CATS
 const cursor={};               // key -> index of the choice under the cursor
 const saved=()=>profile.look;
 // Stripe and Pinstripe need a layout; without one they are hidden and skipped.
 const cats=()=>CATS;
 const inert=c=>!!c.sub&&saved().livery==='none';
 const current=()=>cats()[Math.min(cat,cats().length-1)];
 const indexOf=(c,look=saved())=>Math.max(0,c.list.findIndex(x=>x.id===look[c.key]&&(c.key!=='wheels'||x.design===look.design)));

 // ---- Camera: a turntable round the car ------------------------------------------
 let wheelFocus=0,yaw=.62,lift=0,zoom=1,idle=0,age=0,showing=false,bumpers=[false,false],creep=1;
 // The grid's right-hand side is barriers, a lamp post and cones within the
 // orbit: the turntable keeps to the open arc from the front three-quarter
 // round the left flank to the tail (radians from ahead towards the car's left).
 const ARC=[.05,3.45],hold=a=>Math.max(ARC[0],Math.min(ARC[1],a));
 const base=aspect=>6.4+Math.max(0,Math.min(2.4,(1.5-aspect)*2.2));
 const ease=x=>x>=1?1:x*x*(3-2*x);
 // Aim below the car's middle, so it stands clear above the parts along the foot.
 const AIM=.14;
 function pose(){
  return (t,aspect)=>{
   const want={angle:yaw,radius:base(aspect)*zoom,height:Math.max(.7,Math.min(3,1.38+lift)),offset:0,aimY:AIM};
   // Move in smoothly when browsing Wheels. Keep drag, lift and zoom.
   // The cropped view stays on the open side of the front-left hub.
   if(wheelFocus>0){
    const f=ease(wheelFocus),angle=1.16+(yaw-.62)*.48;
    want.forward=1.265*f;want.left=.916*f;want.aimY=AIM-.03*f;
    want.angle+=(angle-want.angle)*f;
    want.radius+=(1.89*zoom-want.radius)*f;
    want.height+=(.59+.38*lift-want.height)*f;
   }
   const k=ease(Math.min(1,age/.75));
   if(k>=1)return want;
   // Ease out of the title's framing as the garage opens.
   const from=titlePose(t,aspect,false);
   return {angle:from.angle+(want.angle-from.angle)*k,radius:from.radius+(want.radius-from.radius)*k,
    forward:(want.forward??0)*k,left:(want.left??0)*k,aimY:.55+(want.aimY-.55)*k,
    height:from.height+(want.height-from.height)*k,offset:from.offset+(want.offset-from.offset)*k};
  };
 }
 // Fit the car's width on narrow panes by widening the vertical angle.
 const fov=aspect=>360/Math.PI*Math.atan(Math.max(Math.tan(19*Math.PI/180),2.6/(base(aspect)*aspect)));
 // The free-look camera (Tools/look.js) must not take the right stick while the garage turns the car.
 const lookCtl=trial.game?.look,muted=lookCtl&&Object.getOwnPropertyDescriptor(lookCtl,'muted');
 if(muted?.set&&muted.configurable)Object.defineProperty(lookCtl,'muted',{get:muted.get,set(v){muted.set.call(this,v||showing);},configurable:true,enumerable:true});

 // Drag the scene (mouse or touch) to turn the car; the wheel zooms.
 let drag=null;
 el.addEventListener('pointerdown',e=>{
  if(e.button>0||e.target.closest('.item,button,input,label'))return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY};
  try{el.setPointerCapture(e.pointerId);}catch{}
  el.classList.add('drag');idle=0;
 });
 el.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const h=Math.max(1,innerHeight);
  yaw=hold(yaw-(e.clientX-drag.x)/h*2.4);
  lift=Math.max(-.68,Math.min(1.6,lift+(e.clientY-drag.y)/h*2.2));
  drag.x=e.clientX;drag.y=e.clientY;idle=0;
 });
 const drop=e=>{if(drag&&e.pointerId===drag.id){drag=null;el.classList.remove('drag');}};
 el.addEventListener('pointerup',drop);el.addEventListener('pointercancel',drop);
 el.addEventListener('wheel',e=>{if(e.target.closest('.gx-dock'))return;e.preventDefault();zoom=Math.max(.78,Math.min(1.32,zoom*Math.exp(e.deltaY*.001)));idle=0;},{passive:false});

 // ---- The parts and their choices ----------------------------------------------------
 function renderDock(){
  const list=cats(),here=current();
  dock.innerHTML=list.map((c,i)=>
   `<span class="gx-tab${c.sub?' sub':''}${c===here?' on':''}${inert(c)?' off':''}" role="tab" aria-selected="${c===here}"${inert(c)?' aria-disabled="true"':''} data-i="${i}"${c.sub?` style="--c:${paintHex(saved()[c.key])}"`:''}>${c.label}</span>`).join('');
  if(touch)dock.querySelector('.gx-tab.on')?.scrollIntoView({inline:'center',block:'nearest'});
 }
 function renderStrip(){
  const c=current();
  strip.classList.toggle('plate',!c.list);
  strip.classList.remove('bad');
  if(!c.list){
   if(document.activeElement!==input)input.value=saved().plate;
   plateLabel();
   return;
  }
  const look=saved();
  cursor[c.key]??=indexOf(c);
  track.innerHTML=c.list.map((item,i)=>
   `<span class="gx-chip" data-i="${i}" role="option" aria-label="${item.name}">${art(c.key,item,look)}</span>`).join('');
  mark();
 }
 // The chosen one and its name. On a phone the row scrolls to it.
 function mark(){
  const c=current();if(!c.list)return;
  const i=cursor[c.key],on=indexOf(c),chips=track.children;
  for(let j=0;j<chips.length;j++){
   chips[j].classList.toggle('cur',j===i);chips[j].classList.toggle('on',j===on);
   chips[j].setAttribute('aria-selected',j===i);
  }
  if(touch)chips[i]?.scrollIntoView({inline:'center',block:'nearest'});
  const item=c.list[i];
  const name=c.key==='wheels'&&innerWidth<480?item.name.replace(/ (Double-spoke|V-spoke)/,''):item.name;
  label.innerHTML=`<span>${name}</span>`;
 }
 function plateLabel(error){
  strip.classList.toggle('bad',!!error);
  label.innerHTML=error?`<span class="why">${error}</span>`:`<span>${saved().plate?plateGreek(saved().plate):'Standard plate'}</span>`;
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
  const was=saved().livery;
  const next=profile.setLook(choice);
  look.apply(next);
  // A layout added or removed shows or hides its two colours in the dock.
  if((was==='none')!==(next.livery==='none'))renderDock();
  else if(c.key==='stripe'||c.key==='pin'||c.key==='paint')renderDock();
  if(c.key==='paint')renderLivery();
  mark();
 }
 // The livery and finish chips are drawn in the car's colours: redraw on paint changes.
 function renderLivery(){if(current().key==='finish'||current().key==='livery')renderStrip();}
 function step(x){
  const c=current();if(!c.list)return;
  const i=Math.max(0,Math.min(c.list.length-1,cursor[c.key]+x));
  if(i===cursor[c.key])return;
  trial.sound('move');choose(i);
 }
 function setCat(i,dir=0){
  const list=cats();
  i=(i+list.length)%list.length;
  // Stepping past a resting stripe tab skips it; a tap on one does nothing.
  while(inert(list[i])){if(!dir)return;i=(i+dir+list.length)%list.length;}
  if(list[i]===current())return;
  cat=i;const c=current();
  if(c.list)cursor[c.key]=indexOf(c);
  trial.sound('move');
  renderDock();renderStrip();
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
  for(const c of raw.normalize('NFC').toLocaleUpperCase('el'))if(plateText(c)==null&&c.trim()&&c!=='-')return `No ${esc(c)} on Greek plates`;
  return `${PLATE_MAX} characters at most`;
 }
 input.addEventListener('input',typed);
 input.addEventListener('blur',()=>{input.value=saved().plate;if(!current().list)plateLabel();});
 input.addEventListener('focus',()=>input.select());

 // ---- Pointer and activation --------------------------------------------------------
 strip.addEventListener('click',e=>{
  if(!current().list){
   if(e.target===input)return;
   // Enter or A: start typing, then keep it.
   if(document.activeElement===input){trial.sound('select');handle.focus(strip);}
   else{input.focus();}
   return;
  }
  const chip=e.target.closest('.gx-chip');
  if(chip&&+chip.dataset.i!==cursor[current().key]){trial.sound('move');choose(+chip.dataset.i);}
 });
 dock.addEventListener('click',e=>{
  const tab=e.target.closest('.gx-tab');
  if(tab)setCat(+tab.dataset.i);
  else handle.focus(strip);    // Enter or A on the dock: up to its choices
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

 const handle=trial.addScreen(NAME,{element:el,focus:'garage-strip',
  menu:{id:'garage-open',art:null,label:'Garage',after:'online'},
  pose:pose(false),fov,
  horizontal(item,x){
   if(item===strip)step(x);
   else if(item===dock)setCat(cats().indexOf(current())+x,x);
  },
  // Q and E change part, as the bumpers do.
  keys(e){
   if((e.code!=='KeyQ'&&e.code!=='KeyE')||e.repeat||e.target===input)return false;
   e.preventDefault();const x=e.code==='KeyQ'?-1:1;
   setCat(cats().indexOf(current())+x,x);return true;
  },
  prompts:item=>item===strip&&!current().list?'actions':'settings',
  render(){
   // Opened from the title: the camera starts its move from the title's framing.
   if(!showing){showing=true;age=0;yaw=.62;lift=0;zoom=1;idle=0;}
   // Every open starts on the saved look.
   look.apply(saved());
   for(const c of CATS)if(c.list)cursor[c.key]=indexOf(c);
   renderAll();relabel(el);
  }});

 function frame(dt){
  const v=trial.view;
  if(v!==NAME){
   if(showing){showing=false;wheelFocus=0;}
   return;
  }
  showing=true;
  age+=dt;idle+=dt;
  const inspect=current().key==='wheels';
  wheelFocus=Math.max(0,Math.min(1,wheelFocus+(inspect?1:-1)*dt/.5));
  // The right stick turns the car and raises the eye; the bumpers change part.
  const pads=navigator.getGamepads?.()??[];
  for(const p of pads){
   if(!p?.connected||p.mapping!=='standard')continue;
   const ax=Math.abs(p.axes[2]??0)>.15?p.axes[2]:0,ay=Math.abs(p.axes[3]??0)>.15?p.axes[3]:0;
   if(ax||ay){yaw=hold(yaw-ax*1.9*dt);lift=Math.max(-.68,Math.min(1.6,lift+ay*1.3*dt));idle=0;}
   const lb=!!p.buttons[4]?.pressed,rb=!!p.buttons[5]?.pressed;
   if(lb&&!bumpers[0])setCat(cats().indexOf(current())-1,-1);
   if(rb&&!bumpers[1])setCat(cats().indexOf(current())+1,1);
   bumpers=[lb,rb];
   break;
  }
  // Left alone, the turntable creeps round.
  if(idle>3&&!drag){
   yaw=hold(yaw+creep*.075*dt*Math.min(1,(idle-3)/2));
   if(yaw>=ARC[1]||yaw<=ARC[0])creep=yaw>=ARC[1]?-1:1;
  }
 }
 return {frame,
  open:()=>{if(trial.view!==NAME)handle.open();},
  // For screenshots and tests: turn the car to an angle.
  spin(a,l=0){yaw=hold(a);lift=l;idle=-1e9;}};
}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);}
