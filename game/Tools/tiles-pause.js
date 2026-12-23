// Pause, confirm (and so the low-FPS offer), and the overlays over a paused run.
// Tiles with cockpit, red (game/docs/interface.md). Tokens and shared components
// live in Tools/interface.js and belong to the interface lead; this file belongs
// to the pause climb (.scratch/lanes/interface/climbs/pause.md).
import {S,D} from './interface.js';
import {uiIcon} from './ui-icons.js';

// Share the same graphics symbol on the panel and the persistent status.
const display=uiIcon('set-quality').replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ');
const touch='html[data-touch] '+S+' :is(#trial-pause,#trial-confirm)';
const phonePause='html[data-touch] '+S+' #trial-pause';
// The remaining seconds use the offer's clock. One fixed tick per second,
// with the 0, 5 and 10 marks longer. No separate animation or timer.
const sweep='M10 38 A20 20 0 1 1 38 38';
const ticks=Array.from({length:11},(_,i)=>
 `<path transform="rotate(${i*27-135} 24 24)" d="M24 7v${i%5?2:4}"/>`).join('');
export const offerDial=`<span class="num countdown">Applies in <span class="dial">
 <svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor">
  <path d="${sweep}" stroke-width="3" opacity=".22"/>
  <g stroke-width="1.4">${ticks}</g>
  <path class="sweep" d="${sweep}" stroke-width="3" pathLength="10" stroke-dasharray="10 10" stroke-dashoffset="0"/>
 </svg><b>10</b><span>s</span></span></span>`;

// Everything is here, first things first: back to the road, then where else to
// go, then the rest. Order in the page is the order of the keys and the pad.
// On a phone these two are icons alone, so their names are given outright.
const spoken=(item,name)=>item.replace('<button ',`<button aria-label="${name}" `);
export const pauseItems=word=>[
 word('resume','resume','Resume',' big'),word('restart','restart','Restart',' big second'),
 word('skip-lesson','right','Skip lesson'),
 word('pmodes','flag','Modes'),word('pgarage','garage','Garage'),word('online-pause','multiplayer','Multiplayer'),spoken(word('pboard','leaderboard','Leaderboard'),'Leaderboard'),
 spoken(word('psettings','settings','Settings',' last'),'Settings'),word('pphoto','photo','Photo'),word('quit','menu','Menu'),
].join('');

// Touch browsers can release :active before the finger lifts. Keep the rim
// until the press ends, even if the browser takes over for scrolling.
export function pausePress(screen){
 let held;
 function release(){
  held?.removeAttribute('data-held');
  held=null;
 }
 screen.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='touch'||!e.isPrimary)return;
  release();
  held=e.target.closest('.tower .item:enabled');
  held?.setAttribute('data-held','');
 });
 for(const name of ['pointerup','pointercancel','lostpointercapture']){
  screen.addEventListener(name,e=>{if(e.isPrimary&&e.pointerType==='touch')release();});
 }
}

export const tilesPauseCss=`
/* Practice retains the standalone column. */
${D} #trial-practice{background:var(--t-scrim3)}
${D} #trial-practice .headbar{left:4.8rem;top:calc(50% - 22rem)}
${D} #trial-practice h2{font-size:calc(var(--t-dsz)*.66)}
${D} #trial-practice .headbar .blk{display:none}
${D} #trial-practice .tower{left:4.8rem;top:calc(50% - 15rem)!important;width:28.8rem;display:flex;flex-direction:column;gap:.96rem;padding:0;background:none}
${D} #trial-practice .tower .item{flex-direction:row;align-items:center;justify-content:flex-start;gap:1.32rem;width:100%;height:auto;min-height:5.6rem;padding:1.38rem 1.68rem}
${D} #trial-practice .tower .item .ico{position:static;font-size:2.4rem}
${D} #trial-practice .tower .item .lab,${D} #trial-practice .tower .item:is(:focus,:focus-within) .lab{font-size:calc(var(--t-tsz)*.8)}

/* Pause and the questions that stand in its place: one column on a dark field that
   clears to the right, so the road stays in view. Nothing blurs. */
${S} :is(#trial-pause,#trial-confirm){background:var(--t-field) 0 0/84% 100% no-repeat}
${S} #trial-pause::before{content:none}
${S} .pause-panel{background:none;box-shadow:none;border-radius:0;-webkit-backdrop-filter:none;backdrop-filter:none}
${S} .pause-panel .headbar{position:static}
${S} .pause-panel .blk{display:none}
${S} .pause-panel .tower{position:static;transition:none;animation:none}
${S} .pause-panel .tower .item .ico{position:static;flex:none;transition:none}
${S} .pause-panel .tower .item:active{filter:brightness(.8);transition:none}
${S} .pause-panel .tower .item .num{margin-left:auto;flex:none;clip-path:none;background:none;color:inherit;padding:0;font:600 var(--t-f5)/1 var(--t-ui);letter-spacing:var(--t-uls)}
${S} .pause-panel :is(.lab,.fps,.num) b{font:var(--t-numw) 1.08em/1 var(--t-num);letter-spacing:.02em}
${S} .pause-panel .tower .num b{font-size:1.35em}
${S} .pause-panel .countdown{display:flex;align-items:center;gap:.45em}
${S} .pause-panel .dial{display:grid;position:relative;place-items:center;width:3em;aspect-ratio:1}
${S} .pause-panel .dial svg{position:absolute;inset:0;width:100%;height:100%}
${S} .pause-panel .dial span{position:absolute;bottom:0;font-size:.72em}
${S} .pause-panel .sweep{stroke:var(--t-red-hi)}
${S} .pause-panel .item:focus .sweep{stroke:currentColor}
${D} :is(#trial-pause,#trial-confirm){display:flex;align-items:flex-start;padding:var(--t-s6)}
${D} .pause-panel{width:34rem;padding:0}
${D} .pause-panel h2{font-size:var(--t-f2);line-height:1.1;padding:0 0 var(--t-s5)}
${D} #trial-ask:has(.fps){font-size:var(--t-f3)}
${D} .pause-panel .tower{display:flex;flex-direction:column;gap:.8rem}
${D} .pause-panel .tower .item{flex-direction:row;align-items:center;justify-content:flex-start;gap:1.5rem;width:100%;height:5.6rem;padding:0 1.8rem}
${D} .pause-panel .tower .item.big{height:6.8rem}
${D} .pause-panel .tower .item .ico{font-size:2.3rem}
${D} .pause-panel .tower .item .lab{font-size:var(--t-f4)}
${D} .pause-panel .tower .item.big .lab{font-size:var(--t-f3)}
/* Only the chosen one has a ground. Resume and Restart are larger. */
${D} #trial-pause .tower{gap:0}
${D} #trial-pause .tower .second{margin-top:var(--t-s2)}
${D} #trial-pause .tower .item:not(.big){height:4.7rem}
${D} .pause-panel .tower .item:not(:focus){background:none;box-shadow:none}
${D} #trial-pause .tower :is(#trial-pmodes,.last){margin-top:var(--t-s4)}

/* Phone: two even columns, Resume and Restart first. */
${touch}{padding:max(12px,env(safe-area-inset-top)) max(18px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(18px,env(safe-area-inset-left));
 display:flex;flex-direction:column;justify-content:center;align-items:flex-start;
 background:var(--t-field) 0 0/105% 100% no-repeat}
${touch} .pause-panel{width:min(100%,440px);padding:0}
${touch} .headbar{display:block;padding:0 0 14px}
${touch} h2{display:block;font-size:var(--t-f2);line-height:1.12;min-height:0}
${touch} #trial-ask:has(.fps){font-size:var(--t-f3)}
${touch} .tower{gap:8px;max-width:none}
${touch} .tower .item.big{min-height:60px;grid-column:auto}
${touch} .tower .item .lab{font-size:var(--t-f4);letter-spacing:.03em}
${touch} .tower .item.big .lab{font-size:var(--t-f3)}
${touch} .tower .item .num{font-size:var(--t-f4)}
${touch} .tower .item .ico{font-size:22px}
${touch} .tower .item:not(:focus){background:none;box-shadow:none;color:var(--t-tfg)}
${touch} .tower .item.big:not(:focus) .ico{color:var(--t-icon)}
${touch} .tower .item:focus{background:var(--t-on);box-shadow:var(--t-onb);color:var(--t-onfg)}
${touch} .tower .item:focus:is(:active,[data-held]){box-shadow:inset 0 0 0 2px var(--t-onfg);filter:none}
${touch} .tower .item:focus .ico{color:var(--t-onicon)}
${phonePause} .tower{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
${phonePause} .tower .item{width:auto;min-width:0;min-height:52px}
${phonePause} .tower .item.big{min-height:60px}
${phonePause} .tower .item[hidden]{display:none}
/* Settings and the leaderboard stand beside the heading as icons, so the list is six in even rows. */
${phonePause} .tower :is(#trial-psettings,#trial-pboard){position:absolute;top:-12px;right:0;width:48px;height:48px;min-height:48px;padding:0;margin:0;justify-content:center}
${phonePause} .tower #trial-pboard{right:52px}
${phonePause} .tower :is(#trial-psettings,#trial-pboard):not(:focus) .ico{color:var(--t-tx)}
${phonePause} .tower :is(#trial-psettings,#trial-pboard) .lab{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(orientation:portrait){
 ${touch}{justify-content:flex-end;padding-bottom:max(28px,env(safe-area-inset-bottom));background:linear-gradient(0deg,#08090bf5,#08090be0 36%,#08090b8c 46%,#08090b33 57%,#08090b00 68%)}
 ${phonePause} .tower .item{min-height:56px;padding:0 10px}
 ${phonePause} .tower .item:not(.big) .lab{letter-spacing:.01em}
 ${phonePause} .tower .item.big{min-height:68px}
}

/* A note after the graphics changed by themselves. It hangs under the list, so nothing moves. */
${S} .pause-panel{position:relative}
${S} #trial-pause-note:empty{display:none}
${S} #trial-pause-note:not(:empty){position:absolute;top:100%;left:0;right:0;display:flex;align-items:center;gap:.65em;padding-top:1.4rem;
 font:600 var(--t-f5)/1.2 var(--t-ui);text-transform:uppercase;letter-spacing:var(--t-uls);color:white}
${touch} #trial-pause-note:not(:empty){padding-top:8px}
body[data-view=paused] #change-note{clip-path:inset(50%)}

html body #change-note#change-note[role=status]{
 display:flex;align-items:center;gap:.8em;box-sizing:border-box;text-wrap:balance;
 top:max(14px,env(safe-area-inset-top));right:max(18px,env(safe-area-inset-right));
 max-width:min(36em,92vw);font-size:clamp(14px,1.54rem,28px)!important}
${S} #trial-pause-note:not(:empty)::before,#change-note::before{content:"";flex:none;width:1.55em;height:1.55em;background:var(--t-icon);
 mask:url("data:image/svg+xml,${encodeURIComponent(display)}") center/contain no-repeat}

/* While a new quality is prepared: a slim bar at the foot, the picture and the list stay. */
html body #applying-graphics#applying-graphics:not([hidden]){display:flex;align-items:flex-end;justify-content:center;background:none;cursor:progress;
 padding-bottom:max(3vh,env(safe-area-inset-bottom),14px)}
html[data-touch] body #applying-graphics#applying-graphics:not([hidden]){padding-bottom:calc(36px + env(safe-area-inset-bottom))}
#applying-graphics#applying-graphics div{width:min(22rem,64vw);padding:.95rem 1.2rem 1.05rem;font:600 var(--t-f5)/1 var(--t-ui);letter-spacing:.04em;text-transform:uppercase;color:white;
 min-width:240px;box-sizing:border-box;border-radius:var(--t-r);background:var(--t-panel-flat);box-shadow:var(--t-tb)}
#applying-graphics#applying-graphics span{font:var(--t-numw) 1em/1 var(--t-num);color:var(--t-tx2)}
#applying-graphics#applying-graphics b{height:3px;margin-top:.8em;border-radius:2px;background:#ffffff2e;overflow:hidden}
#applying-graphics#applying-graphics i{background:var(--t-red)}
`;
