// Pause, confirm (and so the low-FPS offer), and the overlays over a paused run.
// Tiles with cockpit, red (game/docs/interface.md). Tokens and shared components
// live in Tools/interface.js and belong to the interface lead; this file belongs
// to the pause climb (.scratch/lanes/interface/climbs/pause.md).
import {S,D} from './interface.js';
import {uiIcon} from './ui-icons.js';

// Share the same graphics symbol on the panel and the persistent status.
const display=uiIcon('set-quality').replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ');
const touch='html[data-touch] '+S+' :is(#trial-pause,#trial-confirm)';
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

/* Just the menu blurs. Remove the old full-screen pause spotlight. */
${S} :is(#trial-pause,#trial-confirm){background:var(--t-scrim2)}
${S} #trial-pause::before{content:none}
${S} .pause-panel .headbar{position:static}
${S} .pause-panel .blk{display:none}
${S} .pause-panel .tower{position:static;transition:none;animation:none}
${S} .pause-panel .tower .item .ico{position:static;flex:none;transition:none}
${S} .pause-panel .tower .item:focus{animation:pause-focus var(--t-d) var(--t-ease)}
@keyframes pause-focus{from{filter:brightness(.74)}}
${S} .pause-panel .tower .item:active{filter:brightness(.8);box-shadow:var(--t-onb);transition:none;animation:none}
${S} .pause-panel .tower .item .num{margin-left:auto;flex:none;clip-path:none;background:none;color:inherit;padding:0;font:600 1.48rem/1 var(--t-ui);letter-spacing:var(--t-uls)}
${S} .pause-panel :is(.lab,.fps,.num) b{font:var(--t-numw) 1.08em/1 var(--t-num);letter-spacing:.02em}
${S} .pause-panel .tower .num b{font-size:1.35em}
${S} .pause-panel .countdown{display:flex;align-items:center;gap:.45em}
${S} .pause-panel .dial{display:grid;position:relative;place-items:center;width:3em;aspect-ratio:1}
${S} .pause-panel .dial svg{position:absolute;inset:0;width:100%;height:100%}
${S} .pause-panel .dial span{position:absolute;bottom:0;font-size:.72em}
${S} .pause-panel .sweep{stroke:var(--t-red-hi)}
${S} .pause-panel .item:focus .sweep{stroke:currentColor}
${D} :is(#trial-pause,#trial-confirm){display:flex;align-items:center;padding:0 4.8rem 5rem}
${D} .pause-panel{width:38rem;padding:1.56rem;border-radius:1rem}
${D} .pause-panel h2{font-size:calc(var(--t-dsz)*.66);line-height:1.1;padding:.3rem 0 1.6rem}
${D} #trial-ask{font-size:3.12rem}
${D} #trial-ask:has(.fps){font-size:2.3rem}
${D} .pause-panel .tower{display:flex;flex-direction:column;gap:.84rem}
${D} .pause-panel .tower .item{flex-direction:row;align-items:center;justify-content:flex-start;gap:1.32rem;width:100%;height:5.6rem;padding:0 1.68rem}
${D} .pause-panel .tower .item.big{height:7rem}
${D} .pause-panel .tower .item .ico{font-size:2.4rem}
${D} .pause-panel .tower .item .lab{font-size:calc(var(--t-tsz)*.82)}
${D} .pause-panel .tower .item.big .lab{font-size:var(--t-tsz)}

/* Touch uses real focus, like the pad. The primary stays larger when another tile is lit. */
${touch} .pause-panel{width:min(100%,364px);padding:12px;border-radius:9px}
${touch} .headbar{display:block;padding:0 0 12px}
${touch} h2{display:block;font-size:28px;line-height:1.12}
${touch} #trial-ask:has(.fps){font-size:clamp(18px,2.5vw,21px)}
${touch} .tower .item.big{min-height:56px}
${touch} .tower .item:not(.big) .lab,${touch} .tower .item .num{font-size:15px;letter-spacing:.04em}
${touch} .tower .item .ico{font-size:22px}
${touch} .tower .item.big:not(:focus){background:var(--t-tile);color:var(--t-tfg)}
${touch} .tower .item.big:not(:focus) .ico{color:var(--t-icon)}
${touch} .tower .item:focus{background:var(--t-on);box-shadow:var(--t-onb),var(--t-onsh);color:var(--t-onfg)}
${touch} .tower .item:focus:is(:active,[data-held]){
 box-shadow:inset 0 0 0 2px var(--t-onfg);filter:none;transition:none;animation:none}
${touch} .tower .item:focus .ico{color:var(--t-onicon)}
/* Fill the final row only when an odd number of secondary actions is visible. */
${touch} #trial-quit:nth-child(even of :not([hidden])){grid-column:1/-1}

/* The status extends the panel below its tiles. Compensate for the extra
   height so opening and clearing the message never shifts a focused action. */
${S} #trial-pause-note:empty{display:none}
${S} #trial-pause-note:not(:empty){display:flex;align-items:center;gap:.65em;padding-top:.9rem;
 font:600 1.52rem/1.2 var(--t-ui);text-transform:uppercase;letter-spacing:var(--t-uls);color:white}
${D} .pause-panel:has(#trial-pause-note:not(:empty)){--notice-height:3.2rem;margin-bottom:calc(-1 * var(--notice-height))}
${D} #trial-pause-note:not(:empty){height:var(--notice-height)}
${touch} #trial-pause-note:not(:empty){font-size:15px;padding-top:12px}
body[data-view=paused]:has(#trial-pause-note:not(:empty)) #change-note{clip-path:inset(50%)}

html body #change-note#change-note[role=status]{
 display:flex;align-items:center;gap:.8em;box-sizing:border-box;text-wrap:balance;
 top:max(14px,env(safe-area-inset-top));right:max(18px,env(safe-area-inset-right));
 max-width:min(36em,92vw);font-size:clamp(14px,1.54rem,28px)!important}
${S} #trial-pause-note:not(:empty)::before,#change-note::before{content:"";flex:none;width:1.55em;height:1.55em;background:var(--t-icon);
 mask:url("data:image/svg+xml,${encodeURIComponent(display)}") center/contain no-repeat}
`;
