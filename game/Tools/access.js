// Settings › Accessibility (feel lane): motion, HUD colours, HUD size,
// high-contrast text, throttle hold or toggle, one-handed keys. Each applies
// as a data attribute or variable on <html> with its CSS here, or (throttle,
// keys) at the input layer, so the rest of the game needs no changes.
import {ACTIONS,bindings,defaultBindings,saveBindings,rebuild,markSynthetic} from './bindings.js';

// Ahead, behind and best sector in hues that stay apart for the common
// red-green deficiencies (blue, orange, magenta; after Okabe and Ito).
const CSS=`
html[data-palette=cb] #trial{--ahead:#56b4e9;--behind:#e69f00;--purple:#cc79a7}
html[data-contrast] #trial-hud :is(#trial-clock,#trial-gap,#trial-banner,#trial-pen,#trial-hold),html[data-contrast] aside b,html[data-contrast] #gear{text-shadow:0 0 .25rem #000,0 0 .5rem #000}
html[data-contrast] #trial .screen::before{background:#050a12f5!important}
html[data-contrast] #trial{--mute:#e4ebf3;--soft:#fff}
html[data-contrast] #trial .list .item:not(:focus-within) :is(.n,b,.read){color:#fff}
html{--hud:1}
#trial-hud,#trial-help,#trial-rescue{zoom:var(--hud)}
aside{zoom:var(--hud)}
html[data-motion] #trial *,html[data-motion] #trial *::before,html[data-motion] #trial *::after{animation:none!important;transition-property:opacity!important;transition-duration:.12s!important}
html[data-motion] aside{transition:opacity .12s}
`;
let styled=false;
function style(doc){
  if(styled||!doc?.head)return;
  styled=true;
  const s=doc.createElement('style');s.id='access-css';s.textContent=CSS;doc.head.append(s);
}
// The rows' values: shake (Motion) 1 full, .5 reduced, 0 minimal; palette
// 'standard'|'cb'; hud a scale; contrast boolean.
export function applyAccess(settings,doc=globalThis.document){
  const html=doc?.documentElement;
  if(!html)return;
  style(doc);
  const set=(k,v)=>v?html.setAttribute(k,v===true?'':v):html.removeAttribute(k);
  set('data-motion',settings.shake<1&&(settings.shake===0?'minimal':'reduced'));
  set('data-palette',settings.palette==='cb'&&'cb');
  set('data-contrast',!!settings.contrast);
  html.style.setProperty('--hud',String(settings.hud??1));
}

// One-handed keyboard layouts: everything for driving under one hand. Esc and
// Enter stay where they are (menus).
export const HANDS={
  left:{gas:['KeyW',null],brake:['KeyS',null],left:['KeyA',null],right:['KeyD',null],handbrake:['Space',null],
    down:['KeyQ',null],up:['KeyE',null],recover:['KeyF',null],camera:['KeyC',null],restart:['KeyR',null]},
  right:{gas:['ArrowUp',null],brake:['ArrowDown',null],left:['ArrowLeft',null],right:['ArrowRight',null],handbrake:['ControlRight',null],
    down:['Period',null],up:['Slash',null],recover:['ShiftRight',null],camera:['Quote',null],restart:['Semicolon',null]},
};
// Choosing a hand replaces the key bindings with that layout; Off restores the defaults.
export function applyHands(hand,b=bindings,storage){
  const next=hand==='off'?defaultBindings().keys:HANDS[hand];
  if(!next)return false;
  for(const a of ACTIONS)b.keys[a.id]=[...next[a.id]];
  rebuild(b);saveBindings(b,storage);
  return true;
}

// Throttle toggle for keys: a tap latches full throttle, another tap or the
// brake lets go. Runs after Tools/bindings.js, so it sees the game's own codes.
export const access={throttle:'hold'};
const GAS=new Set(['KeyW','ArrowUp']),BRAKE=new Set(['KeyS','ArrowDown']);
export function throttleToggle(scope=globalThis,on=()=>false){
  let latched=null;
  const driving=()=>{const d=scope.document?.body?.dataset;return !!d&&(d.trial==='running'||d.trial==='countdown')&&(d.view??'drive')==='drive';};
  const release=()=>{if(!latched)return;const code=latched;latched=null;scope.dispatchEvent(markSynthetic(new KeyboardEvent('keyup',{code,key:code,bubbles:true})));};
  scope.addEventListener('keydown',e=>{
    if(!on()||!driving()){if(latched&&!on())release();return;}
    if(BRAKE.has(e.code)&&latched){release();return;}
    if(!GAS.has(e.code)||e.repeat)return;
    if(latched){e.stopImmediatePropagation();e.preventDefault();release();return;}
    latched=e.code;
  },true);
  scope.addEventListener('keyup',e=>{
    if(latched&&e.code===latched){e.stopImmediatePropagation();}
  },true);
  // Losing the window lets go, as releasing the key would.
  scope.addEventListener('blur',release);
  return {get latched(){return latched;},release};
}
