// Settings › Controls › Buttons, build b ("device first"). One device at a
// time: Keyboard, Controller or Wheel, switched in the head (← → on it, the
// bumpers anywhere, or a click). Each view lists only its own column of
// driving actions; a quiet column beside it names that device's fixed
// controls, and on the Wheel view that column is the live readout.
//  - Rebinding: Enter / A on an action listens for one key or button. A key
//    or button another action used is swapped with it and the note says
//    which action now has what. Reserved and fixed ones are refused with the
//    reason. Defaults restores the shown device and turns into Undo.
//  - Wheel: calibration (hands off → lock to lock → gas → brake) with the
//    wheel drawn at the angle read and both pedals as bars, then its five
//    settings with the steering response drawn live.
// No physical wheel or pedals have been tested: only synthetic gamepads
// (Tests/feel-shots.mjs). The run rules note of the old key list is left out
// on purpose: it is a rule of the run, not a control; the costs that matter
// here stay beside Recover and Tow.
import {ACTIONS,bindings,assignKey,assignButton,clearKey,defaultBindings,saveBindings,rebuild,keyName,RESERVED_KEYS,RESERVED_BUTTONS} from './bindings.js';
import {connectedPad,padLabels,buttonName} from './gamepad.js';
import {calibrate,steerFrom,readWheel,WHEEL_OPTIONS,WHEEL_DEFAULTS,saveWheel,wheel,wheelCandidates} from './wheel.js';
import {RULES} from './settings.js';

const NAME='controls-b';
const DEVICES=['keys','pad','wheel'];
const TABS={keys:'Keyboard',pad:'Controller',wheel:'Wheel'};
// Keys the game reads directly: never offered for driving, with the reason.
const FIXED_KEYS={KeyT:'Tow',KeyG:'the selector',KeyX:'Driving mode',KeyV:'DSC',KeyH:'Main beam',KeyL:'Time of day',KeyM:'Sound',KeyI:'Centre screen',KeyP:'Photo'};
// Browser keys pass straight through, even while listening.
const BROWSER=new Set(['F5','F11','F12','MetaLeft','MetaRight']);
const passThrough=e=>BROWSER.has(e.code)||(e.ctrlKey||e.metaKey||e.altKey)&&!/^(Control|Alt|Meta)/.test(e.code);
const OPTION_LABELS={rotation:'Rotation',range:'Steering range',linearity:'Linearity',steerDead:'Steering dead zone',pedalDead:'Pedal dead zone'};
const fmt=(k,v)=>k==='rotation'||k==='range'?v+'°':k==='linearity'?(v===1?'Linear':String(v)):v===0?'Off':Math.round(v*100)+'%';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=v=>Number.isFinite(v)?v:0;

// ---- Glyphs ----------------------------------------------------------------------------
const LINE='fill="none" stroke="currentColor"';
const svg=(body,cls='ic')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON={
  keys:svg(`<rect x="1.5" y="5" width="21" height="14" ${LINE} stroke-width="2"/><path d="M5 9h2m2 0h2m2 0h2m2 0h2M5 12h2m2 0h2m2 0h2m2 0h2M8 15h8" stroke="currentColor" stroke-width="2"/>`),
  pad:svg(`<path d="M6 5H18L22.5 17 20 20 15.5 15H8.5L4 20 1.5 17Z M6 10H10M8 8V12" ${LINE} stroke-width="2.5"/><circle cx="15.5" cy="10" r="1.9"/>`),
  wheel:svg(`<circle cx="12" cy="12" r="9.3" ${LINE} stroke-width="2.6"/><path d="M3.5 11.2h6l1.2 2h2.6l1.2-2h6M12 15.2v6" ${LINE} stroke-width="2.6"/>`),
  reset:svg(`<path d="M5.2 8.6A8 8 0 1 1 4 13" ${LINE} stroke-width="2.6"/><path d="M2.6 3.4 3.4 10l6.4-1.6z"/>`),
  undo:svg(`<path d="M8 9h8a5 5 0 0 1 0 10h-5" ${LINE} stroke-width="2.6"/><path d="M9.4 3.6 3 9l6.4 5.4z"/>`),
  swap:svg(`<path d="M3 8h15M21 16H6" ${LINE} stroke-width="2.4"/><path d="M15 3.5 21.5 8 15 12.5zM9 11.5 2.5 16 9 20.5z"/>`),
  warn:svg('<path fill-rule="evenodd" d="M12 1.500 23 21.500H1zM10.700 8.500v7h2.600v-7zM10.700 17.200v2.500h2.600v-2.500z"/>'),
  ok:svg(`<path d="M3.5 12.5 9.5 18 20.5 6" ${LINE} stroke-width="3"/>`),
  left:svg('<path d="M16.500 2.500 5.500 12l11 9.500z"/>'),
  right:svg('<path d="M7.500 2.500 18.500 12l-11 9.500z"/>'),
  mouse:svg(`<rect x="6" y="2" width="12" height="20" rx="6" ${LINE} stroke-width="2.2"/><path d="M12 5.5v4" stroke="currentColor" stroke-width="2.4"/>`),
};
// The host's prompt-bar parts (Tools/trial.js), so the bar reads the same.
const btn=k=>`<i class="key" data-button="${k}" data-k="${k}"></i>`;
const cap=k=>`<i class="cap" data-k="${esc(k)}"></i>`;
const pb=(pad,keys,word)=>`<span class="pb"><span class="gp">${pad}</span><span class="kb">${keys}</span>${word}</span>`;
const gpOnly=(pad,word)=>`<span class="gp"><span class="pb">${pad}${word}</span></span>`;
const kbOnly=(keys,word)=>`<span class="kb"><span class="pb">${keys}${word}</span></span>`;
const dpadBar=`<svg class="dpad" viewBox="0 0 28 28" aria-hidden="true"><path fill="#697b92" d="M9 0H19V28H9Z"/><path fill="white" d="M0 7H28V21H0Z"/><path fill="#0c1015" d="M1 14l11-6v12zm26 0-11-6v12z"/></svg>`;
// A key cap, drawn as a real key: light top, a darker lip below.
const keycap=(code,cls='')=>code?`<i class="cb-cap${keyName(code).length>3?' w':''}${cls}">${esc(keyName(code))}</i>`:`<i class="cb-none${cls}">—</i>`;
const ARM={12:'M9 0H19V9.5H9Z',13:'M9 18.5H19V28H9Z',14:'M0 9H9.5V19H0Z',15:'M18.5 9H28V19H18.5Z'};
// A pad button as the pad has it: face buttons molded with the pad's own
// legend (filled in by the host's labelButtons), bumpers, triggers, sticks,
// the small View and Start buttons, and the d-pad with its arm lit.
function padGlyph(i,L,cls=''){
  if(i==null||i<0)return `<i class="cb-cap none${cls}"></i>`;
  if(i<4)return btn('ABXY'[i]);
  if(i===4||i===5)return `<i class="cb-pb bump${cls}">${esc(L[i===4?'LB':'RB'])}</i>`;
  if(i===6||i===7)return `<i class="cb-pb trig${cls}">${esc(L[i===6?'LT':'RT'])}</i>`;
  if(i===8||i===9)return `<i class="cb-pb menu${cls}">${esc(L[i===8?'View':'Start'])}</i>`;
  if(i===10||i===11)return `<i class="cb-pb stick${cls}">${i===10?'L':'R'}</i>`;
  if(ARM[i])return `<svg class="cb-dpad${cls}" viewBox="0 0 28 28" aria-hidden="true"><path fill="#556479" d="M9 0H19V28H9ZM0 9H28V19H0Z"/><path fill="#fff" d="${ARM[i]}"/></svg>`;
  return `<i class="cb-pb menu${cls}">${esc(buttonName(i,L))}</i>`;
}
const bumps=L=>`<i class="cb-pb bump">${esc(L.LB)}</i><i class="cb-pb bump">${esc(L.RB)}</i>`;
// A wheel rim with three spokes and the top marker, turned by the readout.
const WHEEL_SVG=`<svg class="cb-wheel" viewBox="-50 -50 100 100" aria-hidden="true"><g class="rim">
<circle r="41" fill="none" stroke="#dfe8f2" stroke-width="8"/><circle r="45.5" fill="none" stroke="#ffffff22" stroke-width="1"/>
<path d="M-37 -2H-13L-8 8H8L13 -2H37M0 11V39" fill="none" stroke="#9fb0c3" stroke-width="7" stroke-linejoin="round"/><circle r="10" fill="#0c1520" stroke="#9fb0c3" stroke-width="4"/>
<rect x="-3.2" y="-46" width="6.4" height="10" fill="var(--accent)"/></g></svg>`;

// ---- Styles ----------------------------------------------------------------------------
const CSS=`
#trial #trial-cb{--e:68rem;--pitch:4.1rem}
#trial #trial-cb .headbar{clip-path:none;min-width:0;padding-right:0}
#trial #trial-cb .headbar .blk{width:8.6rem;padding-left:2.6rem;color:#d8e6f4}
#trial #trial-cb .headbar .blk .ic{width:1em;height:1em}
#trial #trial-cb .cb-tabs{height:5rem;padding:0 1.8rem 0 1.4rem;gap:2.2rem;color:#7d8fa4;border-radius:1.8rem}
#trial #trial-cb .cb-tabs:focus{background:var(--selection);box-shadow:inset 0 .13rem .09rem #fff9,inset 0 -.1rem .1rem #d3f1ff66}
#trial #trial-cb .cb-tabs .t{position:relative;font:italic 900 3rem/1 var(--display);letter-spacing:.01em;transition:color var(--quick)}
#trial #trial-cb .cb-tabs .t.on{color:#fff}
#trial #trial-cb .cb-tabs .t.on::after{content:"";position:absolute;left:.2rem;right:.5rem;bottom:-.95rem;height:.34rem;background:var(--accent);transform:skewX(-10deg)}
#trial #trial-cb .cb-tabs .hint{align-items:center;color:#c9d6e4}
#trial #trial-cb .cb-tabs .hint:not([hidden]){display:flex}
#trial[data-input=pad] #trial-cb .cb-tabs .hint.kb,#trial:not([data-input=pad]) #trial-cb .cb-tabs .hint.gp{display:none}
#trial #trial-cb .cb-tabs .hint .ic{width:2.1rem;height:2.1rem;opacity:.55}
#trial #trial-cb .cb-tabs:focus .hint .ic{opacity:1}
#trial #trial-cb .cb-rows{position:absolute;left:0;top:12.4rem;width:43rem}
#trial #trial-cb .cb-rows.in-r{animation:cb-in-r .2s var(--out) both}
#trial #trial-cb .cb-rows.in-l{animation:cb-in-l .2s var(--out) both}
@keyframes cb-in-r{from{transform:translateX(2.4rem);opacity:.4}}
@keyframes cb-in-l{from{transform:translateX(-2.4rem);opacity:.4}}
#trial #trial-cb .cb-row{width:43rem;height:calc(var(--pitch) - .25rem);margin-bottom:.25rem;padding:0 1rem 0 4rem;border-radius:1.8rem;transition:opacity var(--snap)}
#trial #trial-cb .cb-row:focus{background:var(--selection);box-shadow:inset 0 .13rem .09rem #fff9,inset 0 -.1rem .1rem #d3f1ff66;color:#fff}
#trial #trial-cb .cb-row .n{flex:0 0 16.6rem;font:italic 800 2.65rem/1 var(--display);overflow:hidden}
#trial #trial-cb .cb-row .n em{margin-left:.5rem;font:italic 800 2.1rem/1 var(--display);color:var(--behind);text-transform:none}
#trial #trial-cb .cb-row .s{flex:0 0 10.4rem;height:100%;display:flex;align-items:center;gap:.8rem;padding-left:.6rem}
#trial #trial-cb .cb-row .s small{font:600 1.75rem/1 var(--display);color:var(--mute);letter-spacing:.03em}
#trial #trial-cb .cb-row:not(:focus):not(.on) .s :is(.cb-cap,.cb-pb,.key){filter:brightness(.86)}
#trial #trial-cb .cb-row:focus .s.sel :is(.cb-cap,.cb-pb,.key,.cb-dpad){outline:.22rem solid #fff;outline-offset:.32rem}
#trial #trial-cb[data-device=pad] .cb-row:focus .s.sel .key{outline-offset:.2rem}
#trial #trial-cb.listening .cb-row:not(.on),#trial #trial-cb.listening .cb-side,#trial #trial-cb.listening .cb-foot{opacity:.38}
#trial #trial-cb .cb-row.flash{animation:cb-flash 1.6s ease-out both}
/* Judges: red means focus only; a swapped row flashes neutral. */
@keyframes cb-flash{0%,30%{background:linear-gradient(100deg,transparent 1.1rem,#e8eef5 1.13rem 1.75rem,#ffffff1f 1.78rem,transparent 70%)}100%{background:transparent}}
#trial #trial-cb .cb-none{font:italic 800 2.6rem/1 var(--display);color:var(--mute);opacity:.6;font-style:normal}
#trial #trial-cb .cb-listen{display:grid;place-items:center;height:3.5rem;padding:0 1.1rem;border:.2rem solid var(--accent);border-radius:.5rem;
 font:italic 800 1.9rem/1 var(--display);color:#fff;letter-spacing:.02em;white-space:nowrap;animation:cb-pulse 1s ease-in-out infinite alternate}
@keyframes cb-pulse{from{box-shadow:0 0 0 0 #ff3b2f00}to{box-shadow:0 0 1.1rem .1rem #ff3b2f99}}
#trial #trial-cb .cb-listen.no{animation:cb-no .3s ease-out}
@keyframes cb-no{25%{transform:translateX(-.5rem)}75%{transform:translateX(.5rem)}}
#trial .cb-cap{display:inline-grid;place-items:center;flex:none;min-width:3.9rem;height:3.5rem;padding:0 .9rem .3rem;border-radius:.45rem;
 background:linear-gradient(#fbfdff,#d9e2ec 78%);color:var(--ink);font:800 2.3rem/1 var(--display);font-style:normal;letter-spacing:.02em;text-transform:none;
 box-shadow:inset 0 -.34rem #9aa9ba,0 .16rem .3rem #000a}
#trial .cb-cap.w{font-size:1.85rem}
#trial .cb-cap.none{background:none;box-shadow:inset 0 0 0 .14rem #8ea0b566;width:3.9rem}
#trial .cb-cap.sm{min-width:2.9rem;height:2.7rem;padding:0 .6rem .22rem;font-size:1.8rem;box-shadow:inset 0 -.24rem #93a3b5;background:linear-gradient(#dfe7f0,#b8c6d5 80%)}
#trial .cb-cap.sm.w{font-size:1.5rem}
#trial .cb-pb{display:inline-grid;place-items:center;flex:none;box-sizing:border-box;padding:0 .7rem;color:#fff;font:850 1.55rem/1 var(--face);font-style:normal;letter-spacing:0;text-transform:none;
 background:radial-gradient(ellipse at 44% 0%,#596573 0,#2b333f 38%,#131925 75%);border:.12rem solid #9ca9ba;text-shadow:0 .12rem .16rem #000;
 box-shadow:inset 0 .18rem .12rem #ffffff42,inset 0 -.26rem .2rem #020610a1,0 .21rem 0 #070b11}
#trial .cb-pb.bump{min-width:4.6rem;height:2.6rem;border-radius:1.4rem 1.4rem .5rem .5rem}
#trial .cb-pb.trig{min-width:3.8rem;height:3.5rem;border-radius:1.9rem 1.9rem .6rem .6rem}
#trial .cb-pb.menu{min-width:3.4rem;height:2.4rem;border-radius:1.2rem;font-size:1.35rem}
#trial .cb-pb.stick{width:3.35rem;height:3.35rem;padding:0;border-radius:50%;box-shadow:inset 0 0 0 .45rem #1b2330,inset 0 0 0 .58rem #8d9bad66,0 .21rem 0 #070b11}
#trial .cb-dpad{width:3.3rem;height:3.3rem;flex:none}
#trial .cb-pb.sm{transform:scale(.86)}
#trial .cb-dpad.sm{width:2.8rem;height:2.8rem}
#trial-prompts .cb-pb.bump{height:2.7rem}
#trial-prompts .pb .cb-pb+.cb-pb{margin-left:-.2rem}
#trial #trial-cb .cb-side{position:absolute;left:44.6rem;top:12.6rem;width:16.6rem;padding-left:1.5rem;border-left:.12rem solid #b2cfe137;transition:opacity var(--snap)}
#trial #trial-cb .cb-fx{display:flex;align-items:center;gap:.9rem;height:3.42rem;font:600 1.85rem/1 var(--display);color:var(--mute);letter-spacing:.02em;white-space:nowrap}
#trial #trial-cb .cb-fx .g{flex:0 0 3.9rem;display:flex;align-items:center}
#trial #trial-cb .cb-fx .g .ic{width:2.5rem;height:2.5rem;color:#c9d6e4}
#trial #trial-cb .cb-fx em{margin-left:.4rem;color:var(--behind);font-style:normal}
#trial #trial-cb .cb-foot{position:absolute;left:0;top:calc(12.4rem + 10*var(--pitch) + .9rem);display:flex;gap:.4rem}
#trial #trial-cb .cb-foot .act{--h:4.6rem;padding:0 2.6rem 0 4rem;gap:1.3rem;background:none;clip-path:none;font:italic 800 2.6rem/1 var(--display);color:var(--soft);border-radius:1.8rem;transform:none}
#trial #trial-cb .cb-foot .act .ic{width:2.4rem;height:2.4rem;color:#e1ebf6}
#trial #trial-cb .cb-foot .act:focus{background:var(--selection);box-shadow:inset 0 .13rem .09rem #fff9,inset 0 -.1rem .1rem #d3f1ff66;color:#fff;transform:none}
#trial #trial-cb .cb-foot .act:focus .ic{color:#fff}
#trial #trial-cb .cb-foot .act.dim:not(:focus){opacity:.5}
#trial #trial-cb .cb-foot .act[aria-disabled=true]{opacity:.45}
#trial #trial-cb .cb-foot .act .pb{gap:1.2rem}
#trial #trial-cb .cb-note{position:absolute;left:4rem;top:calc(12.4rem + 10*var(--pitch) + 6rem);height:3.6rem;margin:0;display:flex;align-items:center;gap:1rem;max-width:56rem;
 font:italic 800 2.35rem/1 var(--display);color:#fff;letter-spacing:.01em;white-space:nowrap;opacity:0;transition:opacity .25s}
#trial #trial-cb .cb-note.show{opacity:1;transition:none}
#trial #trial-cb .cb-note::before{content:"";flex:none;width:.5rem;height:2.6rem;background:#e7f1fb;transform:skewX(-10deg)}
#trial #trial-cb .cb-note.warn{color:#ffd9a3}
#trial #trial-cb .cb-note.warn::before{background:var(--behind)}
#trial #trial-cb .cb-note .ic{width:2.3rem;height:2.3rem}
#trial #trial-cb .cb-note .cb-cap{height:3rem;min-width:3.3rem;font-size:2rem}
/* Wheel view */
#trial #trial-cb .cb-row.opt .n{flex:1 1 auto}
#trial #trial-cb .cb-row .v{flex:0 0 16rem;display:flex;align-items:center;justify-content:space-between}
#trial #trial-cb .cb-row .v b{font:italic 800 3rem/1 var(--display);color:#fff;text-transform:uppercase}
#trial #trial-cb .cb-row.opt .v b{flex:1;text-align:center}
#trial #trial-cb .cb-row .v b.need{color:var(--behind)}
#trial #trial-cb .cb-row .ar{width:3rem;display:grid;place-items:center;color:#fff}
#trial #trial-cb .cb-row .ar .ic{width:2.4rem;height:2.4rem}
#trial #trial-cb .cb-row:not(:focus) .ar{visibility:hidden}
#trial #trial-cb .cb-row .v.end{justify-content:flex-end;gap:1rem;padding-right:2rem}
#trial #trial-cb .cb-empty{position:absolute;left:4rem;top:13.6rem;display:flex;align-items:center;gap:2.6rem}
#trial #trial-cb .cb-empty .cb-wheel{width:10rem;height:10rem;opacity:.42}
#trial #trial-cb .cb-empty b{display:block;font:italic 900 3.4rem/1 var(--display);color:#fff}
#trial #trial-cb .cb-empty span{display:block;margin-top:1rem;font:600 2.2rem/1.2 var(--display);color:var(--soft);text-transform:none;letter-spacing:.01em}
#trial #trial-cb .cb-side .cb-wheel{width:12.4rem;height:12.4rem;margin:0 auto}
#trial #trial-cb .cb-side .rim{transition:none}
#trial #trial-cb .cb-deg{display:block;margin-top:.9rem;text-align:center;font:italic 900 3.3rem/1 var(--display);color:#fff}
#trial #trial-cb .cb-meter{display:grid;grid-template-columns:5.6rem 1fr;align-items:center;gap:.9rem;margin-top:1.15rem;font:600 1.9rem/1 var(--display);color:var(--mute);letter-spacing:.03em}
#trial #trial-cb .cb-bar{position:relative;height:1.5rem;background:#0b131dcc;box-shadow:inset 0 0 0 .1rem #b2cfe140;transform:skewX(-10deg);overflow:hidden}
#trial #trial-cb .cb-bar i{position:absolute;top:0;bottom:0;left:0;width:0;background:linear-gradient(#fff,#bdcfe0)}
#trial #trial-cb .cb-bar.c::before{content:"";position:absolute;left:50%;top:0;bottom:0;width:.14rem;background:#b2cfe180}
#trial #trial-cb .cb-bar.c i{left:50%}
#trial #trial-cb .cb-curve{display:block;width:13.2rem;height:9.2rem;margin:1.5rem auto 0}
#trial #trial-cb .cb-name{display:block;margin-top:1.3rem;font:600 1.7rem/1.15 var(--display);color:var(--mute);text-transform:none;letter-spacing:.01em;white-space:normal}
#trial #trial-cb .cb-axes{display:flex;gap:.45rem;height:5rem;align-items:flex-end;margin-top:1.4rem}
#trial #trial-cb .cb-axes i{flex:1;background:linear-gradient(#fff,#bdcfe0);min-height:.2rem}
/* Calibration */
#trial #trial-cb .cb-step{display:flex;align-items:center;gap:1.5rem;width:43rem;height:calc(var(--pitch)*1.25);padding-left:4rem;color:#8b9bb0;
 font:italic 800 2.65rem/1 var(--display);position:relative}
#trial #trial-cb .cb-step .k{flex:none;width:3.2rem;height:3.2rem;display:grid;place-items:center;font:italic 900 2.2rem/1 var(--display);font-style:italic;box-shadow:inset 0 0 0 .14rem currentColor;transform:skewX(-10deg)}
#trial #trial-cb .cb-step .k .ic{width:2rem;height:2rem;transform:skewX(10deg)}
#trial #trial-cb .cb-step .n{flex:0 0 14.6rem;white-space:nowrap}
#trial #trial-cb .cb-step .d{display:none;font:600 2rem/1.05 var(--display);color:#eef4fa;text-transform:none;letter-spacing:.01em;white-space:normal;max-width:18.5rem}
#trial #trial-cb .cb-step.done{color:#c9d6e4}
#trial #trial-cb .cb-step.done .k{box-shadow:none;color:var(--ahead)}
#trial #trial-cb .cb-step.now{color:#fff;background:linear-gradient(100deg,#ffffff14,transparent 85%);border-radius:1.8rem}
#trial #trial-cb .cb-step.now .k{background:var(--accent);box-shadow:none;color:#fff}
#trial #trial-cb .cb-step.now .d{display:block}
#trial #trial-cb .cb-step .p{position:absolute;left:4rem;right:3rem;bottom:.35rem;height:.3rem;background:#b2cfe126;display:none}
#trial #trial-cb .cb-step.now .p{display:block}
#trial #trial-cb .cb-step .p i{display:block;height:100%;width:0;background:#fff}
#trial #trial-cb .cb-step .p i.full{background:var(--ahead)}
/* Where the glass sits: as Settings on the title, as Controls in the pause. */
body[data-trial=menu] #trial #trial-cb{left:calc(50% - 3rem);--e:64rem;background:none;overflow:visible}
body[data-trial=menu] #trial #trial-cb::before{top:0;bottom:0;left:-8rem;width:calc(var(--e) + 8rem);clip-path:none;
 background:linear-gradient(154deg,#91b6dc44,transparent 37%),linear-gradient(110deg,#08101bf7,#0f2030e6 70%,#273c519a);
 mask-image:linear-gradient(95deg,transparent 5.8rem,#000 16.3rem);box-shadow:inset 0 1px #d3ecff82}
body[data-trial=paused] #trial #trial-cb::before{width:76rem;clip-path:none;border:0;
 background:linear-gradient(100deg,#101d30 52%,#07111dea 80%,transparent);mask-image:linear-gradient(96deg,#000 64rem,transparent 75rem)}
body[data-trial=paused][data-camera=chase][data-view=${NAME}]>canvas{transform:translateX(min(22vw,26rem))}
@media(prefers-reduced-motion:no-preference){
 body[data-trial=paused][data-camera=chase][data-view=${NAME}] #trial::before{opacity:1;transition:none}
 #trial #trial-cb :is(.cb-rows,.cb-side,.cb-foot){animation:menu-reveal .21s var(--out) backwards}
 #trial #trial-cb .headbar{animation:menu-enter .21s var(--out) backwards}
}
@media(max-aspect-ratio:8/5){#trial #trial-cb{--pitch:4.5rem}}
body[data-view=${NAME}] #trial-prompts{z-index:2}
`;

// ---- Keyboard capture ahead of every other listener ------------------------------------
// Registered when the module loads, before Tools/play.js adds its own
// window listeners (its B bench hotkey on the title would take B first),
// and before Tools/trial.js's menu keys. Only acts while this screen listens.
let early=null;
if(typeof addEventListener==='function')addEventListener('keydown',e=>{
  if(!early||passThrough(e))return;
  if(early(e)){e.preventDefault();e.stopImmediatePropagation();}
},true);

export function installControls(trial){
  if(!globalThis.document||document.getElementById('trial-cb'))return;
  const style=document.createElement('style');style.textContent=CSS;document.head.append(style);
  const root=document.getElementById('trial');
  const el=document.createElement('div');
  el.className='screen dark';el.id='trial-cb';
  el.innerHTML=`<div class="headbar"><span class="blk"></span><button class="item cb-tabs" id="trial-cb-dev">
 <span class="hint gp lb"></span><span class="hint kb">${ICON.left}</span>
 ${DEVICES.map(d=>`<span class="t" data-d="${d}">${TABS[d]}</span>`).join('')}
 <span class="hint gp rb"></span><span class="hint kb">${ICON.right}</span></button></div>
<div class="cb-rows sheet"></div><div class="cb-side"></div>
<div class="cb-foot sheet"></div><p class="cb-note" aria-live="polite"></p>`;
  trial.addScreen(NAME,{element:el,horizontal,prompt});
  const $=s=>el.querySelector(s);
  const tabs=$('.cb-tabs'),rows=$('.cb-rows'),side=$('.cb-side'),foot=$('.cb-foot'),noteEl=$('.cb-note');
  const cost=()=>(trial.game.drive?.world?.recoverHits??20)*RULES.penalty;

  let device='keys',col=0,labels=padLabels('',trial.settings.padLabels),padSeen='';
  let listen=null,cal=null,undo=null,noteTimer=0,raf=0,down=new Set(),rigId='',calView=null;

  // ---- Small helpers -------------------------------------------------------------------
  const action=id=>ACTIONS.find(a=>a.id===id);
  const focusEl=node=>node?.focus({preventScroll:true});
  const current=()=>document.activeElement?.closest?.('#trial-cb .item');
  const commit=()=>{saveBindings(bindings);rebuild(bindings);trial.relabel();};
  const rig=()=>{const c=wheelCandidates();return c.find(g=>g.id===wheel.profile?.id)??c[0];};
  const profileFor=r=>wheel.profile&&(!r||wheel.profile.id===r.id)?wheel.profile:null;
  const padRows=()=>ACTIONS.filter(a=>a.id!=='left'&&a.id!=='right'&&!(trial.settings.pedals==='stick'&&(a.id==='gas'||a.id==='brake')));
  const pressedSet=pad=>{const s=new Set();pad?.buttons.forEach((b,i)=>{if(i===6||i===7?(b?.value??0)>.5:b?.pressed)s.add(i);});return s;};
  const isDefault=d=>{
    const def=defaultBindings();
    if(d==='keys')return ACTIONS.every(a=>a.keys.every((c,i)=>bindings.keys[a.id][i]===c));
    if(d==='pad')return ACTIONS.every(a=>bindings.pad[a.id]===def.pad[a.id]);
    const p=profileFor(rig());return !p||Object.keys(WHEEL_DEFAULTS).every(k=>p[k]===WHEEL_DEFAULTS[k]);
  };
  function note(html,kind='ok',ms=3200){
    clearTimeout(noteTimer);
    noteEl.className='cb-note show '+kind;
    noteEl.innerHTML=html;trial.labelButtons(noteEl);
    noteTimer=setTimeout(()=>noteEl.classList.remove('show'),ms);
  }
  function flash(id){
    const r=$(`.cb-row[data-a="${id}"]`);if(!r)return;
    r.classList.remove('flash');void r.offsetWidth;r.classList.add('flash');
  }
  const capture=on=>{trial.setCapture(on?e=>!passThrough(e):null);early=on?onKey:null;};

  // ---- Views ---------------------------------------------------------------------------
  function renderHead(){
    for(const t of tabs.querySelectorAll('.t'))t.classList.toggle('on',t.dataset.d===device);
    $('.blk').innerHTML=ICON[device];
    tabs.querySelector('.hint.lb').innerHTML=`<i class="cb-pb bump">${esc(labels.LB)}</i>`;
    tabs.querySelector('.hint.rb').innerHTML=`<i class="cb-pb bump">${esc(labels.RB)}</i>`;
    tabs.setAttribute('aria-label',`${TABS[device]}. Switch device`);
    el.dataset.device=device;
  }
  const fx=(g,label)=>`<div class="cb-fx"><span class="g">${g}</span>${label}</div>`;
  function renderSide(){
    if(device==='keys'){
      const c=k=>keycapFixed(k);
      side.innerHTML=[[c('Esc'),'Pause'],[c('Enter'),'Select'],[ICON.mouse,'Look'],[c('T'),`Tow <em>+${cost()} s</em>`],[c('G'),'Selector'],[c('X'),'Driving mode'],
        [c('V'),'DSC'],[c('H'),'Main beam'],[c('L'),'Time of day'],[c('M'),'Sound'],[c('I'),'Centre screen'],[c('P'),'Photo']].map(([g,l])=>fx(g,l)).join('');
    }else if(device==='pad'){
      const L=labels,stick=trial.settings.pedals==='stick';
      side.innerHTML=[[padGlyph(10,L,' sm'),'Steer'],...(stick?[[padGlyph(10,L,' sm'),'Gas · brake']]:[]),[padGlyph(11,L,' sm'),'Look'],[padGlyph(9,L,' sm'),'Pause'],
        [btn('A'),'Select'],[btn('B'),'Back'],[padGlyph(8,L,' sm'),'Selector'],[padGlyph(12,L,' sm'),'Driving mode'],[padGlyph(13,L,' sm'),'DSC']].map(([g,l])=>fx(g,l)).join('');
    }else renderWheelSide();
    trial.labelButtons(side);
  }
  const keycapFixed=k=>`<i class="cb-cap sm${k.length>3?' w':''}">${esc(k)}</i>`;
  function slotHtml(a,slot){
    if(listen&&listen.id===a.id&&listen.slot===slot)return `<i class="cb-listen">${listen.dev==='keys'?'Press a key':'Press a button'}</i>`;
    if(device==='keys')return keycap(bindings.keys[a.id][slot]);
    const i=bindings.pad[a.id];
    return padGlyph(i,labels)+(a.id==='recover'&&i!=null?'<small>Hold</small>':'');
  }
  function renderRows(dir=0){
    rows.classList.remove('in-l','in-r');
    if(dir){void rows.offsetWidth;rows.classList.add(dir>0?'in-r':'in-l');}
    if(cal){renderCal();return;}
    if(device==='wheel'){renderWheel();return;}
    const list=device==='keys'?ACTIONS:padRows();
    rows.innerHTML=list.map(a=>`<button class="item cb-row" id="trial-cb-${a.id}" data-a="${a.id}"><span class="n">${a.label}${a.id==='recover'?` <em>+${cost()} s</em>`:''}</span>`+
      (device==='keys'?[0,1]:[0]).map(s=>`<span class="s" data-slot="${s}"></span>`).join('')+'</button>').join('');
    refresh();
    renderFoot();
  }
  // Fill the slots in place, so focus never moves under the player.
  function refresh(){
    el.classList.toggle('listening',!!listen);
    for(const r of rows.querySelectorAll('.cb-row[data-a]')){
      const a=action(r.dataset.a);
      r.classList.toggle('on',!!listen&&listen.id===a.id);
      for(const s of r.querySelectorAll('.s')){
        const slot=+s.dataset.slot,html=slotHtml(a,slot);
        if(s.dataset.html!==html){s.dataset.html=html;s.innerHTML=html;}
        s.classList.toggle('sel',device!=='keys'||slot===col);
      }
      const k=device==='keys'?bindings.keys[a.id].map(keyName).filter(Boolean).join(' or ')||'none':buttonName(bindings.pad[a.id],labels);
      r.setAttribute('aria-label',`${a.label}: ${k}`);
    }
    trial.labelButtons(rows);
    renderFoot();
  }
  function renderFoot(){
    let html;
    if(cal){
      const ready=cal.state.step==='centre'||cal.ready();
      html=`<button class="item act" id="trial-cb-next" aria-disabled="${!ready}">${pb(btn('A'),cap('Enter'),cal.state.step==='centre'?'Start':'Next')}</button><button class="item act" id="trial-cb-cancel">${pb(btn('B'),cap('Esc'),'Cancel')}</button>`;
    }else{
      const showDef=device!=='wheel'||!!profileFor(rig());
      const isUndo=undo?.device===device;
      html=(showDef?`<button class="item act${!isUndo&&isDefault(device)?' dim':''}" id="trial-cb-def">${isUndo?ICON.undo:ICON.reset}<span>${isUndo?'Undo':'Defaults'}</span></button>`:'')+
        `<button class="item act" id="trial-cb-back">${pb(btn('B'),cap('Esc'),'Back')}</button>`;
    }
    if(foot.dataset.html===html)return;
    const had=current()?.id;
    foot.dataset.html=html;foot.innerHTML=html;trial.labelButtons(foot);
    // Rebuilt under the focus: put it back on the same button.
    if(had&&!el.contains(document.activeElement))focusEl(document.getElementById(had)??$(cal?'#trial-cb-next':'#trial-cb-back'));
  }

  // ---- Wheel ---------------------------------------------------------------------------
  function renderWheel(){
    const r=rig(),p=profileFor(r);
    rigId=r?.id??'';
    if(!r&&!p){
      rows.innerHTML=`<div class="cb-empty">${WHEEL_SVG}<div><b>No wheel found</b><span>Plug in a wheel or pedals, then turn the wheel.</span></div></div>`;
    }else{
      rows.innerHTML=`<button class="item cb-row" id="trial-cb-cal"><span class="n">Calibrate</span><span class="v end"><b class="${p?'':'need'}">${p?'Done':'Needed'}</b>${p?ICON.ok.replace('class="ic"','class="ic" style="width:2.4rem;height:2.4rem;color:var(--ahead)"'):''}</span></button>`+
        (p?Object.keys(OPTION_LABELS).map(k=>`<button class="item cb-row opt" id="trial-cb-o-${k}" data-o="${k}"><span class="n">${OPTION_LABELS[k]}</span><span class="v"><i class="ar" data-x="-1">${ICON.left}</i><b></b><i class="ar" data-x="1">${ICON.right}</i></span></button>`).join(''):'');
      refreshOptions();
    }
    renderFoot();
  }
  function refreshOptions(){
    const p=profileFor(rig());if(!p)return;
    for(const r of rows.querySelectorAll('.cb-row.opt')){
      const k=r.dataset.o,b=r.querySelector('b'),t=fmt(k,p[k]);
      if(b.textContent!==t)b.textContent=t;
      r.setAttribute('aria-label',`${OPTION_LABELS[k]}: ${t}`);
    }
    drawCurve();
  }
  function renderWheelSide(){
    const r=rig(),p=profileFor(r);
    if(!r&&!p){side.innerHTML='';return;}
    const name=r?r.id.replace(/\s*\(.*$/,'').trim()||r.id:'Not connected';
    const meter=(k,label,c='')=>`<div class="cb-meter"><span>${label}</span><div class="cb-bar ${c}" data-k="${k}"><i></i></div></div>`;
    side.innerHTML=WHEEL_SVG+`<b class="cb-deg">—</b>`+
      (p||cal?meter('steer','Steer','c')+(p&&!cal?`<svg class="cb-curve" viewBox="0 0 132 92" aria-hidden="true"><path d="M2 46H130M66 2V90" stroke="#b2cfe140" stroke-width="1"/><path class="cv" fill="none" stroke="#fff" stroke-width="2.6"/><circle class="dot" r="4.2" fill="var(--accent)"/></svg>`:'')
        +meter('gas','Gas')+meter('brake','Brake'):'<div class="cb-axes"></div>')+
      `<small class="cb-name">${esc(name)}</small>`;
    drawCurve();
  }
  // Steering out (-1..1) against the wheel's position (-1..1 of half its rotation).
  function drawCurve(){
    const p=profileFor(rig()),path=side.querySelector('.cv');if(!p||!path)return;
    const q={...p,steer:{centre:0,left:-1,right:1}},pts=[];
    for(let i=0;i<=64;i++){const x=-1+i/32;pts.push(`${(66+x*64).toFixed(1)},${(46-steerFrom(x,q)*44).toFixed(1)}`);}
    path.setAttribute('d','M'+pts.join('L'));
  }
  const setBar=(k,v,centre=false)=>{
    const i=side.querySelector(`.cb-bar[data-k=${k}] i`);if(!i)return;
    if(centre){i.style.width=Math.abs(v)*50+'%';i.style.left=(v<0?50+v*50:50)+'%';}
    else i.style.width=clamp(v,0,1)*100+'%';
  };
  const setAngle=deg=>{
    const g=side.querySelector('.rim'),t=side.querySelector('.cb-deg');
    if(g)g.setAttribute('transform',deg==null?'':`rotate(${deg.toFixed(1)})`);
    if(t){const s=deg==null?'—':`${Math.round(deg)}°`;if(t.textContent!==s)t.textContent=s;}
  };
  const frac=(v,s)=>{const x=finite(v)-s.centre;return x/((x>=0?s.right-s.centre:s.centre-s.left)||1);};
  function wheelReadout(){
    const r=rig(),p=profileFor(r);
    if(!r){setAngle(null);return;}
    if(!p){
      const box=side.querySelector('.cb-axes');if(!box)return;
      const a=Array.from(r.axes,finite).slice(0,8);
      if(box.children.length!==a.length)box.innerHTML=a.map(()=>'<i></i>').join('');
      a.forEach((v,i)=>{box.children[i].style.height=(8+46*(v+1))+'%';});
      setAngle(null);return;
    }
    const out=readWheel(r,p),f=clamp(frac(r.axes[p.steer.axis],p.steer),-1.2,1.2);
    setAngle(f*p.rotation/2);
    setBar('steer',out.steer,true);setBar('gas',out.gas);setBar('brake',out.brake);
    const dot=side.querySelector('.dot');
    if(dot){const x=clamp(f,-1,1);dot.setAttribute('cx',(66+x*64).toFixed(1));dot.setAttribute('cy',(46-out.steer*44).toFixed(1));}
  }
  function stepOption(k,x,wrap=false){
    const p=profileFor(rig());if(!p)return;
    let vals=WHEEL_OPTIONS[k];
    // The steering range can never be more than the wheel turns.
    if(k==='range')vals=vals.filter(v=>v<=p.rotation);
    let i=vals.indexOf(p[k]);if(i<0)i=0;
    const n=wrap?(i+x+vals.length)%vals.length:clamp(i+x,0,vals.length-1);
    if(n===i)return;
    p[k]=vals[n];
    if(k==='rotation'&&p.range>p.rotation)p.range=[...WHEEL_OPTIONS.range].reverse().find(v=>v<=p.rotation)??WHEEL_OPTIONS.range[0];
    if(undo?.device==='wheel')undo=null;
    saveWheel(p);refreshOptions();renderFoot();
  }

  // ---- Calibration (Tools/wheel.js calibrate) --------------------------------------------
  const STEPS=[['centre','Centre','Hands off, feet off the pedals'],['steer','Lock to lock','Turn fully left and right, then centre'],
    ['gas','Gas','Press fully, then let go'],['brake','Brake','Press fully, then let go']];
  function startCal(){
    const r=rig();
    if(!r){note(`${ICON.warn}Connect the wheel first`,'warn');return;}
    cal=calibrate(r);calView={base:Array.from(r.axes,finite),lo:[],hi:[],settle:0};
    capture(true);
    renderRows();renderSide();
    focusEl($('#trial-cb-next'));trial.refocus();
  }
  function renderCal(){
    const at=STEPS.findIndex(s=>s[0]===cal.state.step);
    rows.innerHTML=STEPS.map(([id,label,how],i)=>`<div class="cb-step${i<at?' done':i===at?' now':''}" data-s="${id}"><i class="k">${i<at?ICON.ok:i+1}</i><span class="n">${label}</span><span class="d">${how}</span><span class="p"><i></i></span></div>`).join('');
    renderFoot();
  }
  function endCal(message,kind){
    cal=null;calView=null;capture(false);
    renderRows();renderSide();
    focusEl($('#trial-cb-cal')??tabs);trial.refocus();
    if(message)note(message,kind);
  }
  function calNext(){
    if(!cal)return;
    const r=rig();if(!r||r.id!==cal.state.id){endCal(`${ICON.warn}Wheel disconnected`,'warn');return;}
    cal.feed(r);
    const step=cal.state.step;
    if(!cal.next()){note(`${ICON.warn}${step==='steer'?'Turn it further both ways':'Press it all the way'}`,'warn',2200);return;}
    if(cal.state.step==='done'){
      const p=cal.profile(),old=wheel.profile;
      if(old&&old.id===p.id)for(const k of Object.keys(WHEEL_DEFAULTS))p[k]=old[k];
      wheel.profile=p;saveWheel(p);
      endCal(`${ICON.ok}Wheel calibrated`);return;
    }
    calView.lo=[];calView.hi=[];calView.settle=0;
    if(step==='centre')calView.base=Array.from(r.axes,finite);
    renderCal();trial.refocus();
  }
  function calFrame(dt){
    const r=rig();
    if(!r||r.id!==cal.state.id){endCal(`${ICON.warn}Wheel disconnected`,'warn');return;}
    const wasReady=cal.ready();
    cal.feed(r);
    const st=cal.state,v=calView,a=Array.from(r.axes,finite);
    a.forEach((x,i)=>{v.lo[i]=Math.min(v.lo[i]??v.base[i],x);v.hi[i]=Math.max(v.hi[i]??v.base[i],x);});
    // The axis moving most this step (the steering axis is not a pedal).
    let ax=-1,most=0;
    if(st.step!=='centre')a.forEach((x,i)=>{if(st.step!=='steer'&&i===st.steer?.axis)return;const d=Math.max(v.hi[i]-v.base[i],v.base[i]-v.lo[i]);if(d>most){most=d;ax=i;}});
    // Live readouts: the wheel at the angle read, each pedal as far as it went.
    const rot=wheel.profile?.rotation??WHEEL_DEFAULTS.rotation;
    const s=st.steer??(st.step==='steer'&&ax>=0?{axis:ax,centre:v.base[ax],left:Math.min(v.lo[ax],v.base[ax]-.05),right:Math.max(v.hi[ax],v.base[ax]+.05)}:null);
    if(s){const f=clamp(frac(a[s.axis],s),-1.2,1.2);setAngle(f*rot/2);setBar('steer',clamp(f,-1,1),true);}else{setAngle(0);setBar('steer',0,true);}
    // A pedal resting at one end of its axis travels to the other (2); one resting at 0 travels 1.
    const span=ax>=0?Math.max(v.hi[ax]-v.base[ax],v.base[ax]-v.lo[ax]):0;
    const full=ax>=0&&Math.abs(v.base[ax])>.5?1+Math.abs(v.base[ax]):1;
    const ped=(k,end)=>{
      if(end)setBar(k,(a[end.axis]-end.rest)/((end.full-end.rest)||1));
      else setBar(k,st.step===k&&ax>=0?Math.abs(a[ax]-v.base[ax])/Math.max(span,full):0);
    };
    ped('gas',st.gas);ped('brake',st.brake);
    const bar=rows.querySelector('.cb-step.now .p i');
    if(bar){bar.style.width=(st.step==='centre'?0:st.progress*100)+'%';bar.classList.toggle('full',st.step!=='centre'&&cal.ready());}
    if(cal.ready()!==wasReady){renderFoot();trial.refocus();}
    // Moves on by itself once the wheel is back at centre, or a pedal pressed
    // near its end is up again. A shorter press waits for Next.
    if(st.step!=='centre'&&cal.ready()&&ax>=0&&(st.step==='steer'||span>=.8*full)){
      const back=Math.abs(a[ax]-v.base[ax])<span*(st.step==='steer'?.12:.15);
      v.settle=back?v.settle+dt:0;
      if(v.settle>.35)calNext();
    }
  }

  // ---- Listening for a key or button ---------------------------------------------------
  function startListen(id,slot){
    if(device==='pad'&&!connectedPad()){note(`${ICON.warn}Connect a controller`,'warn');return;}
    listen={dev:device,id,slot};
    // Buttons already down (the A that chose this) count only once released.
    down=pressedSet(connectedPad());
    capture(true);refresh();trial.refocus();
  }
  function stopListen(){
    if(!listen)return;
    listen=null;capture(false);refresh();trial.refocus();
  }
  function refuse(text){
    note(`${ICON.warn}${text}`,'warn',2600);
    const l=rows.querySelector('.cb-listen');if(l){l.classList.remove('no');void l.offsetWidth;l.classList.add('no');}
  }
  function tryKey(code){
    const {id,slot}=listen,a=action(id);
    if(code==='Escape'){stopListen();return;}
    if(code==='Delete'){
      if(clearKey(bindings,id,slot)){commit();stopListen();note(`${a.label} keeps ${keycap(bindings.keys[id].find(Boolean))}`);}
      else refuse(`${a.label} needs a key`);
      return;
    }
    if(RESERVED_KEYS.includes(code)){refuse(`${keyName(code)} stays for menus`);return;}
    if(FIXED_KEYS[code]){refuse(`${keyName(code)} is ${FIXED_KEYS[code]}`);return;}
    if(!/^[A-Za-z0-9]{1,24}$/.test(code)){refuse('That key cannot be used');return;}
    if(bindings.keys[id][slot]===code){stopListen();return;}
    // Try it on a copy: a swap may not leave another action without a key.
    const copy={keys:Object.fromEntries(ACTIONS.map(x=>[x.id,[...bindings.keys[x.id]]])),pad:{...bindings.pad}};
    const old=copy.keys[id][slot],sameOther=copy.keys[id][1-slot]===code;
    const r=assignKey(copy,id,slot,code);
    if(!r.ok){refuse('That key cannot be used');return;}
    if(sameOther)copy.keys[id][1-slot]=old;
    const bare=ACTIONS.find(x=>!copy.keys[x.id].some(Boolean));
    if(bare){refuse(`${keyName(code)} is ${bare.label}'s only key`);return;}
    for(const x of ACTIONS)bindings.keys[x.id]=copy.keys[x.id];
    if(undo?.device==='keys')undo=null;
    commit();stopListen();
    if(r.swapped){
      const o=action(r.swapped.id);flash(o.id);
      note(r.swapped.code?`${ICON.swap}${o.label} now ${keycap(r.swapped.code)}`:`${ICON.swap}Moved from ${o.label}`);
    }
  }
  function tryButton(i){
    const {id}=listen;
    if(i===1||i===9){stopListen();return;}
    if(RESERVED_BUTTONS.includes(i)){refuse(i===8?`${labels.View} is the selector`:i>=12&&i<=15?'The d-pad stays for menus':`${buttonName(i,labels)} stays for menus`);return;}
    if(bindings.pad[id]===i){stopListen();return;}
    const r=assignButton(bindings,id,i);
    if(!r.ok){refuse('That button cannot be used');return;}
    if(undo?.device==='pad')undo=null;
    commit();stopListen();
    if(r.swapped){
      const o=action(r.swapped.id);flash(o.id);
      note(r.swapped.button!=null?`${ICON.swap}${o.label} now ${padGlyph(r.swapped.button,labels)}`:`${ICON.swap}Moved from ${o.label}`);
    }
  }
  // Keys while listening or calibrating; true consumes the key.
  function onKey(e){
    if(el.hidden){capture(false);return false;}
    if(e.repeat)return true;
    if(cal){
      if(e.code==='Escape'||e.code==='Backspace')endCal();
      else if(e.code==='Enter'||e.code==='NumpadEnter'||e.code==='Space')calNext();
      return true;
    }
    if(!listen)return false;
    if(listen.dev==='keys')tryKey(e.code);
    else if(e.code==='Escape'||e.code==='Backspace')stopListen();
    else refuse('Press a button on the controller');
    return true;
  }

  // ---- Device switching, defaults ------------------------------------------------------
  function switchDevice(x,to){
    if(listen||cal)return;
    const i=DEVICES.indexOf(device);
    const next=to??DEVICES[(i+x+DEVICES.length)%DEVICES.length];
    if(next===device)return;
    const dir=to?Math.sign(DEVICES.indexOf(to)-i):x;
    const was=current(),keep=was?.dataset.a;
    device=next;col=0;noteEl.classList.remove('show');
    renderHead();renderRows(dir);renderSide();
    if(!el.contains(document.activeElement)||was&&!was.isConnected)focusEl((keep&&$(`#trial-cb-${keep}`))||rows.querySelector('.item')||tabs);
    trial.refocus();
  }
  function snapshot(d){
    if(d==='keys')return Object.fromEntries(ACTIONS.map(a=>[a.id,[...bindings.keys[a.id]]]));
    if(d==='pad')return {...bindings.pad};
    const p=profileFor(rig());return p?Object.fromEntries(Object.keys(WHEEL_DEFAULTS).map(k=>[k,p[k]])):null;
  }
  function restore(d,data){
    if(d==='keys')for(const a of ACTIONS)bindings.keys[a.id]=[...data[a.id]];
    else if(d==='pad')Object.assign(bindings.pad,data);
    else{const p=profileFor(rig());if(p){Object.assign(p,data);saveWheel(p);}}
    if(d!=='wheel')commit();
  }
  function defaults(){
    if(undo?.device===device){
      clearTimeout(undo.timer);restore(device,undo.data);undo=null;
      note(`${ICON.undo}Undone`);
    }else if(isDefault(device)){note('Already the defaults');return;}
    else{
      const data=snapshot(device),d=device;
      const def=defaultBindings();
      restore(d,d==='keys'?def.keys:d==='pad'?def.pad:WHEEL_DEFAULTS);
      undo={device:d,data,timer:setTimeout(()=>{if(undo?.data===data){undo=null;renderFoot();}},8000)};
      note(`${ICON.reset}Defaults restored`);
    }
    if(device==='wheel')refreshOptions();else refresh();
    renderFoot();focusEl($('#trial-cb-def'));trial.refocus();
  }

  // ---- Host hooks: horizontal input and the prompt bar ---------------------------------
  function horizontal(item,x,repeating){
    if(listen||cal||!item)return;
    if(item===tabs){if(!repeating)switchDevice(x);return;}
    if(item.matches('.cb-row.opt')){stepOption(item.dataset.o,x);return;}
    if(item.matches('.cb-foot .act')){focusEl(item[x>0?'nextElementSibling':'previousElementSibling']);return;}
    if(device==='keys'&&item.dataset.a){if(col!==(x>0?1:0)){col=x>0?1:0;refresh();}return;}
    if(!repeating)switchDevice(x);
  }
  function prompt(item){
    const L=labels,dev=pb(bumps(L),cap('← →'),'Device'),devPad=gpOnly(bumps(L),'Device');
    const ok=w=>pb(btn('A'),cap('Enter'),w),cancel=pb(btn('B'),cap('Esc'),'Cancel');
    if(cal)return (cal.state.step==='centre'||cal.ready()?ok(cal.state.step==='centre'?'Start':'Next'):'')+cancel;
    if(listen)return cancel+(listen.dev==='keys'&&bindings.keys[listen.id].filter(Boolean).length>1&&bindings.keys[listen.id][listen.slot]?kbOnly(cap('Del'),'Clear'):'');
    if(!item)return dev;
    if(item===tabs)return dev;
    if(item.matches('.cb-row.opt'))return pb(dpadBar,cap('← →'),'Change')+devPad;
    if(item.id==='trial-cb-cal')return ok('Calibrate')+dev;
    if(item.matches('.cb-foot .act'))return ok('Select')+devPad;
    if(device==='keys')return ok('Change')+pb(dpadBar,cap('← →'),'Key 1 · 2')+devPad;
    return ok('Change')+dev;
  }

  // ---- Pointer and clicks --------------------------------------------------------------
  // While listening, hovering must not move focus off the row being set.
  el.addEventListener('pointermove',e=>{if(listen||cal)e.stopPropagation();});
  el.addEventListener('pointerdown',e=>{if(listen&&!e.target.closest('.cb-row.on'))stopListen();},true);
  el.addEventListener('click',e=>{
    const t=e.target;
    if(cal){
      if(t.closest('#trial-cb-cancel'))endCal();
      else if(t.closest('#trial-cb-next'))calNext();
      return;
    }
    const tab=t.closest('.cb-tabs .t');
    if(tab){switchDevice(0,tab.dataset.d);return;}
    if(t.closest('.cb-tabs')){switchDevice(1);return;}
    if(t.closest('#trial-cb-back')){trial.back();return;}
    if(t.closest('#trial-cb-def')){defaults();return;}
    if(t.closest('#trial-cb-cal')){startCal();return;}
    const opt=t.closest('.cb-row.opt');
    if(opt){const ar=t.closest('.ar');stepOption(opt.dataset.o,ar?+ar.dataset.x:1,!ar);return;}
    const row=t.closest('.cb-row[data-a]');
    if(row&&!listen){
      const s=t.closest('.s');
      if(s&&device==='keys')col=+s.dataset.slot;
      startListen(row.dataset.a,device==='keys'?col:0);
    }
  });

  // ---- Each frame while open: the pad, the wheel, live legends ---------------------------
  let last=0;
  function frame(now){
    raf=0;
    if(el.hidden){if(listen){listen=null;refresh();}if(cal){cal=null;calView=null;}capture(false);return;}
    raf=requestAnimationFrame(frame);
    const dt=last?Math.min(.1,(now-last)/1000):0;last=now;
    const pad=connectedPad(),id=pad?.id??'';
    const L=padLabels(id,trial.settings.padLabels);
    if(L!==labels||id!==padSeen){labels=L;padSeen=id;renderHead();if(device==='pad'){refresh();renderSide();}trial.refocus();}
    const held=pressedSet(pad),fresh=[...held].filter(i=>!down.has(i));down=held;
    if(listen?.dev==='pad'){
      if(!pad){if(document.hasFocus()){stopListen();note(`${ICON.warn}Controller disconnected`,'warn');}}
      else if(fresh.length)tryButton(fresh[0]);
    }else if(listen){
      if(fresh.includes(1)||fresh.includes(9))stopListen();
    }else if(cal){
      if(fresh.includes(0))calNext();else if(fresh.includes(1))endCal();
      if(cal)calFrame(dt);
    }else{
      if(fresh.includes(4))switchDevice(-1);
      else if(fresh.includes(5))switchDevice(1);
    }
    if(device==='wheel'&&!cal){
      const r=rig();
      if((r?.id??'')!==rigId){const had=current()?.id;renderWheel();renderSide();focusEl((had&&document.getElementById(had))||rows.querySelector('.item')||tabs);trial.refocus();}
      wheelReadout();
    }
  }

  function open(){
    if(listen||cal){listen=null;cal=null;calView=null;capture(false);}
    labels=padLabels(connectedPad()?.id??'',trial.settings.padLabels);
    device=root?.dataset.input==='pad'&&connectedPad()?'pad':'keys';col=0;
    noteEl.classList.remove('show');
    renderHead();renderRows();renderSide();
    trial.openScreen(NAME,rows.querySelector('.item')?.id??'trial-cb-dev');
    last=0;down=pressedSet(connectedPad());
    if(!raf)raf=requestAnimationFrame(frame);
  }
  trial.game.openControls=open;
}
