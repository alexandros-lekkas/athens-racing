// First-run lesson, build c: show, don't tell. One large drawn control near
// the eyes (key caps, the controller's own trigger, stick or button, or the
// touch button itself, lit in place) acts the move out with one word beside
// it. The player's own input lights and fills the drawing, and each step
// ends by doing it: steer both ways, brake into the tightening corner,
// recover, pause. A row of four icons replaces the clock (untimed).
import {connectedPad} from './gamepad.js';

const ORDER=['steer','pause','recover','brake'];  // as usually met
const WORD={gas:'Gas',steer:'Steer',brake:'Brake',recover:'Recover',pause:'Pause'};
const TARGET=12.5;            // m/s (45 km/h): the brake gauge's mark
const GAUGE=30;               // m/s at a full gauge
const ZONES=[[1030,1200,1285],[1320,1400,1450]]; // brake point, give up after, corner exit
const PATIENCE=20;            // seconds a prompt may stay unanswered before it retires
const END=2100;               // past this the lesson ends whatever is left
const HOLD=.75;               // R3 hold time (Tools/gamepad.js)
const lead=v=>Math.max(140,Math.min(320,v*6)); // brake card about 6 s before the brake point
const EARLY=330;              // brake presses count from this far before the point

const ICON={
 steer:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.3"/><path d="M3.4 11h6.3M14.3 11h6.3M12 14.3V21"/>',
 brake:'<circle cx="12" cy="12" r="6.2"/><path d="M5.2 5.6a9.3 9.3 0 0 0 0 12.8M18.8 5.6a9.3 9.3 0 0 1 0 12.8M12 8.6v4.1M12 15.1v.4"/>',
 recover:'<path d="M3 4v6h6M3 10a9 9 0 1 1 2 8M9 15l3-6 3 6-3-1Z"/>',
 pause:'<path stroke-width="3.4" d="M8.5 5v14M15.5 5v14"/>'
};
const svg=(cls,box,body)=>`<svg class="${cls}" viewBox="${box}" aria-hidden="true">${body}</svg>`;
const TRIG='M7 82V31C7 14 19 4 32 4s25 10 25 27v51z';
const cap=(k,cls='')=>`<i class="lc-cap ${cls}"><b>${k}</b></i>`;
const trigger=label=>svg('lc-trig','0 0 64 88',
 `<g class="lc-press"><path class="lc-body" d="${TRIG}"/><g clip-path="url(#lc-clip)"><rect class="lc-fill" x="0" y="0" width="64" height="88"/></g>`+
 `<path class="lc-rim" d="${TRIG}"/><path class="lc-grip" d="M17 22h30M14 29h36"/><text x="32" y="64">${label}</text></g>`);
const knob=(label,cls='')=>`<g class="lc-knob ${cls}"><circle class="o" r="27"/><circle class="i" r="19"/>${label?`<text y="7">${label}</text>`:''}</g>`;
// Left stick: dir 'x' (steer) tilts left and right; 'up'/'down' are pedals on the stick.
const stickArt=dir=>svg('lc-stick '+dir,'-60 -60 120 120',`<circle class="lc-well" r="47"/>`+
 (dir==='x'?'<path class="lc-arr l" d="M-56 0l9-7v14z"/><path class="lc-arr r" d="M56 0l-9-7v14z"/>'
  :dir==='up'?'<path class="lc-arr u" d="M0-56l-7 9h14z"/>':'<path class="lc-arr d" d="M0 56l-7-9h14z"/>')+knob('L'));
const r3Art=()=>svg('lc-stick r3','-60 -60 120 120',`<circle class="lc-well" r="47"/><circle class="lc-track" r="54"/>`+
 `<circle class="lc-ring" r="54" pathLength="1"/>${knob('R3')}`);
// The pause button as printed on each family: Xbox's round Menu, the
// DualSense's Options pill, Switch's +, a plain pill elsewhere.
function startArt(kind){
 const lines='<path class="lc-glyph" d="M-9-6h18M-9 0h18M-9 6h18"/>';
 const body=kind==='switch'?'<circle class="o" r="26"/><path class="lc-glyph plus" d="M-11 0h22M0-11v22"/>'
  :kind==='xbox'?`<circle class="o" r="26"/>${lines}`
  :`<rect class="o" x="-30" y="-18" width="60" height="36" rx="18"/>${lines}`;
 return svg('lc-stick lc-start','-60 -60 120 120',`<g class="lc-knob">${body}</g>`);
}
const padKind=L=>L.A==='×'?'ps':L.RT==='ZR'?'switch':L.A==='↓'?'generic':'xbox';
const TICK=svg('lc-tick','0 0 24 24','<path d="M4 12.6l5 5L20 6.4"/>');

const CSS=`
#lc{position:absolute;inset:0;pointer-events:none;z-index:3;--lc-press:.7rem}
#lc[hidden],body[data-trial=paused] #lc{display:none}
#trial[data-lesson] :is(#trial-top,#trial-help,#trial-rescue,#trial-pen,#trial-banner,#trial-hold){display:none!important}
#lc .lc-card{--h:9.8rem;position:absolute;left:50%;top:52.5%;height:var(--h);display:flex;align-items:center;gap:2.4rem;
 padding:0 calc(var(--h)*var(--k) + 2.6rem) 0 calc(var(--h)*var(--k) + 2.2rem);translate:-50% 0;
 background:linear-gradient(var(--accent) 0 .32rem,var(--plate) .32rem);box-shadow:inset 0 -.26rem #02060bf0;
 clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);
 transition:opacity .16s var(--out),transform .2s var(--out)}
#lc .lc-card.off{opacity:0;transform:translateY(1.4rem);transition-duration:.12s}
body[data-camera=chase] #lc .lc-card{top:auto;bottom:5.5rem}
#lc .lc-art{display:flex;align-items:center;gap:1.3rem}
#lc .lc-txt{display:grid;gap:1.3rem;justify-items:start}
#lc .lc-word{font:italic 900 4.2rem/1 var(--display);letter-spacing:.02em;color:#fff}
#lc .lc-tick{display:none;width:4.2rem;height:4.2rem;fill:none;stroke:var(--ahead);stroke-width:3.2;stroke-linecap:round;stroke-linejoin:round}
#lc .ok .lc-tick{display:block;animation:lc-pop .28s var(--over) both}
#lc .ok .lc-txt{display:none}
#lc .ok .lc-cap b{transform:translateY(var(--lc-press));background:var(--accent);color:#fff}
#lc .ok .lc-knob .o,#lc .ok .lc-body{stroke:var(--accent);stroke-width:3.4}
#lc .ok .lc-fill{transform:none}
#lc .ok .lc-ring{stroke-dashoffset:0}
@keyframes lc-pop{from{transform:scale(.4);opacity:0}}
/* Key caps: a white face over a darker side; pressing sinks the face. */
#lc .lc-cap{position:relative;display:grid;padding-bottom:var(--lc-press);font-style:normal}
#lc .lc-cap::before{content:"";position:absolute;inset:var(--lc-press) 0 0;background:#6d7b8b;clip-path:var(--cut)}
#lc .lc-cap b{--cut:polygon(0 0,100% 0,100% calc(100% - 1.3rem),calc(100% - 1.3rem) 100%,0 100%);position:relative;display:grid;place-items:center;min-width:6rem;height:5.8rem;padding:0 1.5rem;
 background:#fff;color:var(--ink);font:800 3.8rem/1 var(--display);letter-spacing:.02em;clip-path:var(--cut);transition:transform 50ms,background 50ms,color 50ms}
#lc .lc-cap::before{--cut:polygon(0 0,100% 0,100% calc(100% - 1.3rem),calc(100% - 1.3rem) 100%,0 100%)}
#lc .lc-cap.wide b{min-width:15.5rem;font-size:3.1rem;letter-spacing:.05em}
#lc .lc-cap.on b{transform:translateY(var(--lc-press));background:var(--accent);color:#fff}
#lc .demo .lc-cap b{animation:lc-key 1.5s var(--out) infinite}
#lc .demo .lc-cap.r b{animation-delay:-.75s}
#lc .demo:not(.steer) .lc-cap b{animation-name:lc-key1}
@keyframes lc-key{0%,6%,46%,100%{transform:none;background:#fff}12%,38%{transform:translateY(var(--lc-press));background:#cfd8e2}}
@keyframes lc-key1{0%,14%,72%,100%{transform:none;background:#fff}22%,62%{transform:translateY(var(--lc-press));background:#cfd8e2}}
/* Controller parts in the game's molded-button finish. */
#lc svg{overflow:visible}
#lc .lc-trig{width:5.8rem;height:7.9rem}
#lc .lc-stick{width:7.8rem;height:7.8rem}
#lc .lc-body,#lc .lc-knob .o{fill:url(#lc-mold);stroke:#9ca9ba;stroke-width:2.2}
#lc .lc-rim{fill:none;stroke:#9ca9ba;stroke-width:2.2}
#lc .lc-grip{fill:none;stroke:#ffffff30;stroke-width:2;stroke-linecap:round}
#lc .lc-fill{fill:var(--accent);transform-box:fill-box;transform-origin:50% 100%;transform:scaleY(var(--v,0))}
#lc .lc-press{transform:translateY(calc(var(--v,0)*6px));transition:transform 40ms}
#lc text{font:italic 900 23px var(--display);fill:#fff;text-anchor:middle;letter-spacing:.02em}
#lc .lc-well{fill:#0a0f16;stroke:#9ca9baaa;stroke-width:2.4}
#lc .lc-knob .i{fill:none;stroke:#ffffff26;stroke-width:2}
#lc .lc-knob{transition:transform 40ms}
#lc .lc-stick.x .lc-knob{transform:translateX(calc(var(--x,0)*16px))}
#lc .lc-stick.up .lc-knob{transform:translateY(calc(var(--v,0)*-16px))}
#lc .lc-stick.down .lc-knob{transform:translateY(calc(var(--v,0)*16px))}
#lc .lc-arr{fill:#ffffff8c}
#lc .on .lc-arr.u,#lc .on .lc-arr.d,#lc .sl .lc-arr.l,#lc .sr .lc-arr.r{fill:var(--accent)}
#lc .on .lc-knob .o{stroke:var(--accent);stroke-width:3.4}
#lc .lc-track{fill:none;stroke:#ffffff22;stroke-width:5}
#lc .lc-ring{fill:none;stroke:var(--accent);stroke-width:5;stroke-dasharray:1 1;stroke-dashoffset:calc(1 - var(--v,0));transform:rotate(-90deg)}
#lc .r3.on .lc-knob,#lc .lc-start.on .lc-knob{transform:scale(.86)}
#lc .lc-glyph{fill:none;stroke:#fff;stroke-width:3.2;stroke-linecap:round}
#lc .lc-glyph.plus{stroke-width:5}
#lc .demo .lc-trig .lc-press{animation:lc-squeeze 1.5s var(--out) infinite}
#lc .demo .lc-trig .lc-fill{fill:#ffffff45;animation:lc-fill 1.5s var(--out) infinite}
#lc .demo .lc-stick.x .lc-knob{animation:lc-tilt 1.7s ease-in-out infinite}
#lc .demo .lc-stick.up .lc-knob{animation:lc-up 1.5s var(--out) infinite}
#lc .demo .lc-stick.down .lc-knob{animation:lc-down 1.5s var(--out) infinite}
#lc .demo .r3 .lc-knob,#lc .demo .lc-start .lc-knob{animation:lc-push 1.9s var(--out) infinite}
#lc .demo .r3 .lc-ring{stroke:#ffffffb0;animation:lc-hold 1.9s linear infinite}
@keyframes lc-squeeze{0%,14%,72%,100%{transform:none}24%,62%{transform:translateY(6px)}}
@keyframes lc-fill{0%,14%,72%,100%{transform:scaleY(0)}24%,62%{transform:scaleY(1)}}
@keyframes lc-tilt{0%,100%{transform:translateX(-16px)}50%{transform:translateX(16px)}}
@keyframes lc-up{0%,14%,72%,100%{transform:none}24%,62%{transform:translateY(-16px)}}
@keyframes lc-down{0%,14%,72%,100%{transform:none}24%,62%{transform:translateY(16px)}}
@keyframes lc-push{0%,8%,80%,100%{transform:none}14%,74%{transform:scale(.86)}}
@keyframes lc-hold{0%,14%{stroke-dashoffset:1}54%,74%{stroke-dashoffset:0}80%,100%{stroke-dashoffset:1}}
/* The brake gauge: speed shrinks toward the red mark. */
#lc .lc-gauge{position:relative;display:block;width:15rem;height:1.1rem;background:#ffffff24;transform:skewX(-10deg)}
#lc .lc-gauge i{position:absolute;display:block}
#lc .lc-gf{inset:0;background:#fff;transform-origin:0 50%;transform:scaleX(var(--s,1));transition:transform 60ms linear}
#lc .under .lc-gf{background:var(--ahead)}
#lc .lc-gt{top:-.55rem;bottom:-.55rem;left:${(TARGET/GAUGE*100).toFixed(1)}%;width:.45rem;background:var(--accent)}
/* Steps: four icons where the clock sits. */
#lc .lc-pips{--h:4.8rem;position:absolute;left:50%;top:0;height:var(--h);translate:-50% 0;display:flex;align-items:center;gap:.4rem;padding:0 calc(var(--h)*var(--k) + 1.4rem);
 background:linear-gradient(var(--accent) 0 .32rem,var(--plate) .32rem);clip-path:polygon(0 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,calc(var(--h)*var(--k)) 100%)}
#lc .lc-pip{position:relative;display:grid;place-items:center;width:4.4rem;height:3.6rem;color:#ffffff47;transition:color .2s}
#lc .lc-pip svg{width:2.6rem;height:2.6rem;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
#lc .lc-pip.now,#lc .lc-pip.done{color:#fff}
#lc .lc-pip.now::after{content:"";position:absolute;left:.9rem;right:.9rem;bottom:-.2rem;height:.36rem;background:var(--accent);transform:skewX(-10deg)}
#lc .lc-pip.done svg{animation:lc-pop .28s var(--over)}
#lc .lc-pip.done::before{content:"";position:absolute;right:.35rem;top:.2rem;width:.7rem;height:.7rem;border-radius:50%;background:var(--ahead)}
/* Skip: quiet, top right. */
#lc .lc-skip{--h:4rem;position:absolute;right:0;top:1.4rem;height:var(--h);display:flex;align-items:center;gap:1rem;padding:0 2.2rem 0 calc(var(--h)*var(--k) + 1.4rem);
 border:0;background:var(--plate);color:#c9d4e0;font:600 2rem/1 var(--display);letter-spacing:.06em;text-transform:uppercase;pointer-events:auto;cursor:pointer;
 clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,100% 100%,0 100%)}
#lc .lc-skip .cap{min-width:2.4rem;height:2.4rem;font-size:2rem;padding:0 .6rem}
#lc .lc-skip .key[data-button]{width:2.9rem;height:2.9rem;font-size:1.8rem}
#lc .lc-skip svg{width:1.6rem;height:1.6rem;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
@media (prefers-reduced-motion:reduce){#lc .lc-card{transition:opacity .12s}#lc .lc-card.off{transform:none}}
/* Touch: the real buttons are the drawing. Ring the one to use, name it, fill it when held. */
html[data-touch] #lc .lc-card{display:none}
html[data-touch] #lc .lc-pips{--h:30px;top:calc(env(safe-area-inset-top) + 4px);gap:2px;padding:0 14px}
html[data-touch] #lc .lc-pip{width:28px;height:24px}
html[data-touch] #lc .lc-pip svg{width:17px;height:17px}
html[data-touch] #lc .lc-pip.now::after{left:6px;right:6px;bottom:-1px;height:3px}
html[data-touch] #lc .lc-pip.done::before{width:5px;height:5px;right:2px;top:1px}
html[data-touch] #lc .lc-skip{--h:32px;right:auto;left:calc(env(safe-area-inset-left) + 8px);top:calc(env(safe-area-inset-top) + 8px);gap:6px;
 padding:0 14px;border-radius:16px;clip-path:none;background:#00000040;border:1px solid #ffffff4d;font:italic 800 15px/1 var(--display);color:#fff}
html[data-touch] #lc .lc-skip svg{width:12px;height:12px}
html[data-lc] body[data-intro] #touch-drive button{animation:none}
html[data-lc] body[data-intro] #touch-drive [data-tip]::after{content:none}
html[data-lc=gas] #touch-drive [data-control=ArrowUp],html[data-lc=brake] #touch-drive [data-control=ArrowDown],html[data-lc=steer] #touch-drive .steer button,
html[data-lc=recover] #touch-drive [data-control=recover],html[data-lc=pause] #touch-drive [data-control=pause]{border:3px solid #fff;box-shadow:0 0 0 4px #ffffff4d,0 2px 10px #0008;animation:lc-call 1.2s ease-in-out infinite}
html[data-lc=steer] #touch-drive [data-control=ArrowRight]{animation-delay:-.6s}
html[data-lc] #touch-drive button.held{background:var(--accent,#ff3b2f);border-color:#fff;color:#fff;animation:none}
@keyframes lc-call{50%{box-shadow:0 0 0 11px #ffffff2e,0 2px 10px #0008;background:#ffffff38}}
html[data-lc=steer] #touch-drive .steer::before,
html[data-lc=recover] #touch-drive [data-control=recover]::before,html[data-lc=pause] #touch-drive [data-control=pause]::before{
 position:absolute;left:50%;bottom:calc(100% + 10px);translate:-50% 0;color:#fff;text-shadow:0 1px 4px #000c;pointer-events:none;
 font:italic 900 19px/1 "Barlow Condensed",sans-serif;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap}
html[data-lc=steer] #touch-drive .steer::before{content:"${WORD.steer}"}
html[data-lc=recover] #touch-drive [data-control=recover]::before{content:"${WORD.recover}";bottom:auto;top:calc(100% + 8px)}
html[data-lc=pause] #touch-drive [data-control=pause]::before{content:"${WORD.pause}";bottom:auto;top:calc(100% + 8px);left:auto;right:0;translate:none}
@media (prefers-reduced-motion:reduce){html[data-lc] #touch-drive button{animation:none!important}}
`;

export function createLesson(host){
 const touch=!!host.touch;
 let el=null,card=null,pips=null,skip=null,capL=null,capR=null,capMain=null;
 let active=false,skipReq=false,lastState='';
 // Progress
 // learned: done by the player; retired: shown long enough or passed, never ticked.
 let t=0,moving=false,learned=null,retired=null,shownFor=null,zone=0,brakeHeld=0,calmFrom=0,steerL=0,steerR=0,nextAt=0,current='';
 let okStep='',okUntil=0,finishAt=0,pausedSeen=false,rec0=-1,manualAt=-9,pauseAt=-9,stillFor=0,backFor=0;
 // Input read outside the merged controls
 let arrows=false,keyBack=false,keyEsc=false,prevB=true,padStart=false,r3For=0,idleFor=9;
 // What is drawn
 let shown=null,drawnDev='',drawnPad='',drawnStick=false,drawnArrows=false,drawnOk=false,cardOff=true,htmlStep=null;
 let vQ=-1,xQ=-9,sQ=-1,lit=null,demo=null,under=null,sl=null,sr=null,capOn=null,pipKey=-1;

 function build(){
  if(!document.getElementById('lc-style')){
   const style=document.createElement('style');style.id='lc-style';style.textContent=CSS;document.head.append(style);
  }
  el=document.createElement('div');el.id='lc';el.hidden=true;
  el.innerHTML=`<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>`+
   `<radialGradient id="lc-mold" cx=".44" cy="0" r="1"><stop offset="0" stop-color="#596573"/><stop offset=".38" stop-color="#2b333f"/><stop offset=".75" stop-color="#131925"/></radialGradient>`+
   `<clipPath id="lc-clip"><path d="${TRIG}"/></clipPath></defs></svg>`+
   `<div class="lc-pips">${ORDER.map(n=>`<i class="lc-pip" data-step="${n}">${svg('','0 0 24 24',ICON[n])}</i>`).join('')}</div>`+
   `<div class="lc-card off" aria-live="polite"></div><button class="lc-skip" type="button" tabindex="-1"></button>`;
  host.root.append(el);
  card=el.querySelector('.lc-card');pips=[...el.querySelectorAll('.lc-pip')];skip=el.querySelector('.lc-skip');
  skip.addEventListener('pointerdown',e=>{e.preventDefault();if(active)skipReq=true;});
  addEventListener('keydown',onKey,true);addEventListener('keyup',onKey,true);
  // A tap on the touch Recover button counts as asking for it.
  document.addEventListener('pointerdown',e=>{
   if(!active)return;
   if(e.target.closest?.('[data-control=recover],#trial-rescue'))manualAt=t;
   if(e.target.closest?.('[data-control=pause],#trial-pausebtn'))pauseAt=t;
  },true);
 }
 function onKey(e){
  if(!active)return;
  const down=e.type==='keydown';
  switch(e.code){
   case 'ArrowUp':case 'ArrowDown':case 'ArrowLeft':case 'ArrowRight':if(down)arrows=true;break;
   case 'KeyW':case 'KeyA':case 'KeyS':case 'KeyD':if(down)arrows=false;break;
   case 'Backspace':keyBack=down;if(down)manualAt=t;break;
   case 'Escape':keyEsc=down;if(down)pauseAt=t;break;
   case 'Enter':case 'NumpadEnter':
    if(down&&!e.repeat&&t>.6&&(lastState==='running'||lastState==='countdown'))skipReq=true;break;
  }
 }

 function art(step,dev,L,stick){
  if(dev==='pad'){
   if(step==='gas')return stick?stickArt('up'):trigger(L.RT);
   if(step==='brake')return stick?stickArt('down'):trigger(L.LT);
   if(step==='steer')return stickArt('x');
   if(step==='recover')return r3Art();
   return startArt(padKind(L));
  }
  if(step==='gas')return cap(arrows?'↑':'W');
  if(step==='brake')return cap(arrows?'↓':'S');
  if(step==='steer')return cap(arrows?'←':'A','l')+cap(arrows?'→':'D','r');
  if(step==='recover')return cap('Backspace','wide');
  return cap('Esc');
 }
 function skipLabel(dev,L){
  if(touch)return `Skip${svg('','0 0 24 24','<path d="M5 6l6 6-6 6M13 6l6 6-6 6"/>')}`;
  if(dev==='pad'){
   const generic=L.A==='↓';
   return `<i class="key${generic?' position':''}" data-button="B" data-k="${L.B}"></i>Skip`;
  }
  return '<i class="cap" data-k="Enter"></i>Skip';
 }
 // Rebuild the card only when the step, the device or its labels change.
 function draw(step,ok,dev,stick){
  const pid=dev==='pad'?host.padId():'';
  if(step===shown&&ok===drawnOk&&dev===drawnDev&&pid===drawnPad&&stick===drawnStick&&arrows===drawnArrows)return;
  const L=host.labels()||{};
  if(dev!==drawnDev||pid!==drawnPad)skip.innerHTML=skipLabel(dev,L);
  shown=step;drawnOk=ok;drawnDev=dev;drawnPad=pid;drawnStick=stick;drawnArrows=arrows;
  if(touch){
   const want=step&&!ok?step:'';
   if(want!==htmlStep){htmlStep=want;want?document.documentElement.dataset.lc=want:delete document.documentElement.dataset.lc;}
  }
  if(!step){if(!cardOff){card.classList.add('off');cardOff=true;}return;}
  card.className='lc-card '+step+(ok?' ok':'');
  card.innerHTML=`<div class="lc-art">${art(step,dev,L,stick)}</div><div class="lc-txt"><b class="lc-word">${WORD[step]}</b>`+
   (step==='brake'?'<i class="lc-gauge"><i class="lc-gf"></i><i class="lc-gt"></i></i>':'')+`</div>${TICK}`;
  capL=card.querySelector('.lc-cap.l');capR=card.querySelector('.lc-cap.r');capMain=capL?null:card.querySelector('.lc-cap');
  vQ=xQ=sQ=-9;lit=demo=under=sl=sr=capOn=null;
  cardOff=false;
 }
 const flag=(node,cls,on,was)=>{if(on!==was)node?.classList.toggle(cls,on);return on;};
 // Feed the live input into the drawing; touch the DOM only on change.
 function feed(step,c,speed,dt,dev){
  if(!step||touch)return;
  let v=0,x=0;
  if(step==='gas')v=c.throttle||0;
  else if(step==='brake')v=c.brake||0;
  else if(step==='steer')x=dev==='pad'?(c.steer||0):(c.keySteer||c.steer||0);
  else if(step==='recover')v=dev==='pad'?Math.min(1,r3For/HOLD):keyBack?1:0;
  else v=keyEsc||padStart?1:0;
  const on=v>.04||Math.abs(x)>.12;
  idleFor=on?0:idleFor+dt;
  const q=Math.round(v*20)/20,qx=Math.round(x*20)/20;
  if(q!==vQ){vQ=q;card.style.setProperty('--v',q);}
  if(qx!==xQ){xQ=qx;card.style.setProperty('--x',qx);}
  lit=flag(card,'on',on,lit);
  demo=flag(card,'demo',!on&&idleFor>.45,demo);
  if(step==='steer'){
   const l=x<-.12,r=x>.12;
   if(l!==sl){sl=l;card.classList.toggle('sl',l);capL?.classList.toggle('on',l);}
   if(r!==sr){sr=r;card.classList.toggle('sr',r);capR?.classList.toggle('on',r);}
  }else capOn=flag(capMain,'on',on,capOn);
  if(step==='brake'){
   const s=Math.round(Math.max(0,Math.min(1,speed/GAUGE))*60)/60;
   if(s!==sQ){sQ=s;card.style.setProperty('--s',s);}
   under=flag(card,'under',speed<=TARGET+.3,under);
  }
 }
 function setPips(){
  const now=current;
  const key=ORDER.indexOf(now)*16+(learned.steer?1:0)+(learned.brake?2:0)+(learned.recover?4:0)+(learned.pause?8:0);
  if(key===pipKey)return;pipKey=key;
  for(const p of pips){const n=p.dataset.step;p.classList.toggle('done',!!learned[n]);p.classList.toggle('now',n===now&&!learned[n]);}
 }
 function learn(step){
  if(learned[step])return;
  learned[step]=true;okStep=step;okUntil=t+.85;nextAt=t+1.6;
  host.sound?.('select');
 }
 const over=n=>learned[n]||retired[n];
 function retire(step){if(!over(step)){retired[step]=true;nextAt=t+.6;}}

 return {
  start(){
   if(!el)build();
   active=true;skipReq=false;el.hidden=false;
   t=0;moving=false;zone=0;brakeHeld=0;calmFrom=0;nextAt=0;current='';
   learned={steer:false,brake:false,recover:false,pause:false};retired={...learned};shownFor={steer:0,brake:0,recover:0,pause:0};
   steerL=steerR=0;okStep='';okUntil=0;finishAt=0;pausedSeen=false;rec0=-1;manualAt=-9;pauseAt=-9;stillFor=backFor=0;
   keyBack=keyEsc=padStart=false;prevB=true;r3For=0;idleFor=9;lastState='';
   shown=null;drawnDev='';drawnPad='';htmlStep=null;card.classList.add('off');cardOff=true;pipKey=-1;
   setPips();
  },
  frame(dt,info,c){
   if(!active)return null;
   if(skipReq){skipReq=false;return 'skip';}
   const st=info.state;lastState=st;
   const dev=host.device();
   if(dev==='pad'){
    const p=connectedPad();
    const b=!!p?.buttons[1]?.pressed,r3=!!p?.buttons[11]?.pressed;
    if(b&&!prevB&&t>.6&&st!=='paused'){prevB=b;return 'skip';}
    prevB=b;const start=!!p?.buttons[9]?.pressed;if(start&&!padStart)pauseAt=t;padStart=start;
    r3For=r3&&st==='running'?r3For+dt:0;
    if(r3For>=HOLD-.05)manualAt=t;
   }else{prevB=true;r3For=0;}
   // The game also pauses by itself (focus loss, the low-FPS offer): only a pause the player asked for counts.
   if(st==='paused'){if(t-pauseAt<1)pausedSeen=true;return null;}
   t+=dt;
   const s=info.s,v=info.speed;
   if(st==='running'){
    if(rec0<0)rec0=info.recoveries;
    if(info.recoveries>rec0){rec0=info.recoveries;if(t-manualAt<1.5)learn('recover');}
    if(pausedSeen){pausedSeen=false;learn('pause');}
    const sx=Math.abs(c.keySteer||0)>Math.abs(c.steer||0)?c.keySteer:c.steer||0;
    if(sx<-.3)steerL+=dt;else if(sx>.3)steerR+=dt;
    stillFor=Math.abs(v)<.8&&(c.throttle||0)<.1?stillFor+dt:0;
    backFor=v<-.8?backFor+dt:0;
    if(!moving&&v>4)moving=true;
    if(moving&&!over('steer')){
     // Both ways, or a good while one way; past the first bends they can steer.
     if(shownFor.steer>1.2&&(steerL>.2&&steerR>.2||steerL+steerR>1.2&&shownFor.steer>4))learn('steer');
     else if(s>500||shownFor.steer>12)retire('steer');
    }
    // The corner: brake from the approach until well in; one more try at the next corner.
    if(!over('brake')&&s>=ZONES[zone][0]-EARLY){
     if((c.brake||0)>.3)brakeHeld+=dt;
     if(brakeHeld>.3&&(v<=TARGET+1.5||s>ZONES[zone][0]+60)){learn('brake');calmFrom=ZONES[zone][2];}
     else if(s>ZONES[zone][1]){
      brakeHeld=0;
      if(zone+1<ZONES.length)zone++;else{retire('brake');calmFrom=s;}
     }
    }
    for(const n of ORDER)if(!over(n)&&shownFor[n]>PATIENCE&&n!=='brake')retire(n);
    if(!finishAt&&over('steer')&&over('pause')&&over('recover')&&over('brake'))
     finishAt=Math.max(t,okUntil)+(okStep==='brake'&&t<okUntil?2.2:.5);
    if(finishAt&&t>=finishAt||s>END)return 'done';
   }
   // The plan: steer; pause and recover on the quiet stretch (or after the
   // corner for quick drivers); the braking corner last.
   current='';
   if(!moving)current='';
   else if(!over('steer'))current='steer';
   else if(!over('brake')&&s>=ZONES[zone][0]-lead(v))current='brake';
   else if(t>=nextAt&&s>=120&&(over('brake')?s>=calmFrom:s<ZONES[zone][0]-lead(v)-80))
    current=!over('pause')?'pause':!over('recover')?'recover':'';
   // What to show: a step's tick, then trouble, then a stall, then the plan.
   let step='';
   const ok=t<okUntil;
   if(ok)step=okStep;
   else if(st==='countdown'||!moving)step='gas';
   else if(info.trouble)step='recover';
   else if(backFor>1.2||stillFor>2.5&&current!=='pause'&&current!=='recover')step='gas';
   else step=current;
   if(st==='running'&&!ok&&step===current&&step)shownFor[step]+=dt;
   draw(step,ok,dev,!!host.stick());
   if(!ok)feed(step,c,Math.abs(v),dt,dev);
   setPips();
   return null;
  },
  stop(){
   active=false;skipReq=false;
   if(el)el.hidden=true;
   if(htmlStep!==null)delete document.documentElement.dataset.lc;
   htmlStep=null;shown=null;
  }
 };
}
