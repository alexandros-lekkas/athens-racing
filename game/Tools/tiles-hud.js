// Driving instruments use solid ink over the scene. The clock, ghost delta and
// split share an axis. Reserve the other corners for opponents, route and speed.
import {S,D} from './interface.js';
const P='html[data-touch] #trial#trial#trial';
const T='html[data-touch] body';
const chip='background:var(--t-hud);border-radius:var(--t-hr);clip-path:none;box-shadow:var(--t-tb);-webkit-backdrop-filter:none;backdrop-filter:none';
const num='font-family:var(--t-num);font-weight:var(--t-numw);font-style:normal;font-variant-numeric:tabular-nums;letter-spacing:0;text-transform:none';
const lit='background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb)';
const fade='opacity var(--t-d) var(--t-ease)';

const clock=`
${S} #trial-hud{--purple:var(--t-good);--ahead:var(--t-good);--behind:var(--t-bad);
 --edge:var(--t-s5);--clock:20rem;--secondary:14rem;--slot:calc(var(--edge) + var(--clock)*.32 + var(--gutter));--event:2.16rem;--label:1.6rem;--row:3.6rem;--gutter:var(--t-s2)}
${D} #trial-hud{inset:0}
${P} #trial-hud{--edge:var(--t-s2);--clock:136px;--secondary:var(--clock);--slot:calc(var(--edge) + var(--clock)*.32 + var(--gutter));--event:18px;--label:13px;--row:28px;--gutter:var(--t-s2)}
${T} :is(#trial-hud,aside,#touch-drive){--t-hr:5px}
${S} #trial-top{top:var(--edge);left:50%;width:var(--clock);height:calc(var(--clock)*.32);margin-left:calc(var(--clock)*-.5);scale:none;${chip};transition:opacity var(--t-d) var(--t-ease)}
body[data-trial=countdown] #trial-top{transform:none}
${S} #trial-top>svg{inset:0;width:100%;height:100%;filter:none}
${S} #trial-line rect{y:57px;height:6px;rx:1px}
${S} #trial-line .track{fill:var(--t-tfg);fill-opacity:.32}
${S} #trial-fill,${S} #trial-ghostmark{fill:var(--t-tfg);stroke:none}
${S} #trial-line .tick.k{fill:var(--t-hud);rx:0}
${S} #trial-line .gate{stroke:var(--t-tfg);stroke-width:1.5}
${S} #trial-top.stage .gate{display:none}
${S} #trial-position{fill:var(--t-red-hi);stroke:var(--t-hud);stroke-width:1.2}
${S} #trial-clock{top:9%;font-size:calc(var(--clock)*.177);line-height:1;color:var(--t-tfg);${num}}
${S} #trial-clock .f{font-size:.8em;margin-left:0;color:var(--t-segfg)}
${S} #trial-gap{top:calc(var(--slot) - var(--edge));height:var(--row);${chip};${num};font-size:var(--event);line-height:var(--row)}
${S} #trial-top:not(.solo) #trial-gap:not(.void,:empty){width:var(--secondary);margin-left:calc(var(--secondary)*-.5);padding-left:var(--t-s5)}
${S} #trial-gap-ghost{top:calc(var(--slot) - var(--edge) + var(--row)*.25);left:calc(50% - var(--row)*1.32);font-size:calc(var(--row)*.5);color:var(--t-segfg)}
${P} #trial-top:not(.solo) #trial-gap:not(.void,:empty)+#trial-gap-ghost{display:block}
${S} #trial-gap.void{width:9em;margin-left:-4.5em;font:700 var(--label)/var(--row) var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase}
${S} #trial-hud:has(#trial-banner:not(.off)) :is(#trial-gap,#trial-gap-ghost){visibility:hidden}
`;

// A split temporarily replaces the ghost delta. Charges can coexist with both.
const events=`
${S} #trial-banner{left:50%;right:auto;top:var(--slot);width:max-content;min-width:var(--secondary);height:var(--row);justify-content:center;
 padding:0 var(--t-s3);box-sizing:border-box;scale:none;translate:-50% 0;${chip};${num};font-size:var(--event);transition:${fade}}
${S} #trial-banner.off{transform:none;opacity:0;transition:none}
${S} #trial-banner>div::before{content:none}
${S} #trial-banner>div{gap:var(--gutter)}
${S} #trial-banner b{align-self:auto;width:auto;margin:0;padding:0;background:none;clip-path:none;flex-direction:row;align-items:baseline;gap:var(--t-s2);
 font:700 var(--label)/1 var(--t-ui);letter-spacing:var(--t-uls);color:var(--t-segfg)}
${S} #trial-banner b[data-vs]::after{display:block;font:inherit;color:inherit;margin:0}
${S} #trial-banner em[data-vs]::after{content:none}
${S} #trial-banner :is(span,em,small){margin:0;${num};font-size:inherit;color:var(--t-tfg)}
${S} #trial-banner em.ahead{color:var(--ahead)}
${S} #trial-banner em.behind{color:var(--behind)}
${S} #trial-banner em.gh :is(.ic,.md){width:1em;height:1em}
${S} #trial-banner small{display:none}
${S} :is(#trial-pen,#trial-hold){left:calc(50% + var(--clock)*.5 + var(--gutter));top:var(--edge);height:var(--row);padding:0 var(--t-s3);gap:var(--gutter);scale:none;${chip};
 font-size:var(--event);color:var(--t-tfg);${num}}
${S} #trial-pen::before{content:none}
${S} #trial-pen .ic{font-size:1em;color:var(--t-red)}
${S} #trial-pen small,${S} #trial-pen span:not(:has(small))::after,${S} #trial-hold small{margin-left:var(--t-s1);font:600 var(--label)/1 var(--t-ui);letter-spacing:var(--t-uls);color:var(--t-segfg);text-transform:uppercase}
/* A charge reads as a number and a lowercase unit; the reason stays for screen readers. */
${S} #trial-pen small.u{text-transform:none}
${S} #trial-pen small.why{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
${S} #trial-hold span{font:600 1.74rem/1 var(--t-ui);letter-spacing:var(--t-uls)}
${S} #trial-hold:not(:empty)::after{left:1.32rem;right:1.32rem;bottom:.4rem;height:.3rem;border-radius:0;background:var(--t-red)}
${S} #trial-pen.off{transform:none;transition:none}
${S} #trial-pen:not(.off){transform:none;animation:t-fade var(--t-d) var(--t-ease) both}
@media(max-width:740px){
 ${P} #trial-pen{left:var(--edge);top:var(--edge)}
 ${P} #trial-hud:has(#race-place:not(:empty)) #trial-pen{top:86px}
}
@media(max-width:500px){
 ${P} #trial-top,${P} #trial-banner{left:var(--edge);margin-left:0;translate:none}
 ${P} #trial-pen{top:90px}
}
`;

const prompts=`
/* The keys strip and the recovery prompt share one axis from the first countdown frame: the car's centre
   less 5rem in chase (Tests/leaderboard.mjs), clear of the speed plate. */
html:not([data-touch]) body:not([data-camera=cockpit]) #trial#trial#trial #trial-help.intro{left:calc(50% - 5rem)}
${D} #trial-help.intro{padding:var(--t-s3) var(--t-s4);gap:var(--t-s2);transition:${fade}}
${D} #trial-help.intro em,${S} #trial-rescue em{${num};color:var(--t-segfg)}
${D} #trial-help.intro .gp kbd,${D} #trial-rescue .gp kbd{border-radius:2em;min-width:2.6rem}
${S} #trial-rescue{display:flex;align-items:center;border:0;${chip};letter-spacing:var(--t-uls);text-transform:uppercase;color:var(--t-tfg);cursor:pointer;pointer-events:auto;animation:t-fade var(--t-d) var(--t-ease) both}
${D} #trial-rescue{bottom:var(--t-s5);gap:var(--t-s3);height:4.8rem;padding:0 var(--t-s4) 0 var(--t-s3);font:600 1.8rem/1 var(--t-ui)}
${D}[data-input=pad] #trial-rescue .gp{display:flex;align-items:center;gap:var(--t-s2)}
${D} #trial-rescue .gp kbd{padding:0 var(--t-s1);min-width:2.9rem}
${D} #trial-rescue kbd{height:2.9rem;padding:0 var(--t-s2);clip-path:none;border-radius:var(--t-kr);background:var(--t-kbg);color:var(--t-kfg);box-shadow:var(--t-kb);font:700 1.5rem/1 var(--t-ui);letter-spacing:var(--t-uls)}
${P} #trial-rescue.tp{top:calc(env(safe-area-inset-top) + 6px + var(--slot));gap:var(--t-s2);padding:0 var(--t-s3);width:var(--clock);justify-content:center;font:700 15px/1 var(--t-ui)}
${P} #trial-hud:has(#trial-rescue:not([hidden])) :is(#trial-banner,#trial-gap,#trial-gap-ghost){visibility:hidden}
${D} #trial-pausebtn{top:var(--edge);right:calc(15rem + var(--edge) + var(--gutter));width:4.4rem;height:4.4rem;padding:0;display:grid;place-items:center;${chip};color:var(--t-tfg);transition:${fade}}
${D} #trial-pausebtn::before{content:"";width:.65rem;height:1.65rem;border-inline:.43rem solid}
${D} :is(#trial-rescue,#trial-pausebtn):is(:hover,:focus-visible,:active),${P} #trial-rescue:active{opacity:1;${lit}}
${D} #trial-rescue:is(:hover,:focus-visible,:active) em{color:inherit}
${T}[data-view=drive] #touch-drive .utility{opacity:1}
${T}[data-view=drive] #touch-drive .utility [hidden]{display:none}
${T}[data-view=drive] #touch-drive .utility button{border:0;${chip};animation:none}
${T}[data-view=drive] #touch-drive .utility button:is(:active,.held,:focus-visible){${lit}}
${T}[data-view=drive] #touch-drive [data-tip]::after{font:700 12px/1 var(--t-ui)}
${T}[data-intro][data-view=drive] #touch-drive .utility [data-tip]::after{background:var(--t-hud);border-radius:var(--t-hr);padding:var(--t-s1) var(--t-s2)}

/* Count in place: the digit alone; the gantry carries the lamps. A fine dark edge keeps it legible against sky. */
${D} #trial-lights,${D} #trial-lights[data-n=go]{width:30rem;height:22rem;margin-left:-15rem;top:max(10vh,7rem);scale:none}
${P} #trial-lights[data-n=go]{scale:none;top:max(14vh,calc(env(safe-area-inset-top) + 46px))}
${S} #trial-lights svg{filter:drop-shadow(0 .3rem .9rem #0009)}
${S} #trial-lights text{font:var(--t-numw) 196px var(--t-num);fill:#fff;stroke:#0009;stroke-width:4;paint-order:stroke}
${S} #trial-lights[data-n=go] text{fill:#fff}
`;

// The route carries its own dark edge (Tools/minimap.js), like a road on a map, so it needs no plate, only a soft shade behind it for night branches and pale sky.
const map=`
${D} #trial-map{left:auto;right:var(--edge);top:var(--edge);bottom:auto;width:17rem;max-height:none;box-sizing:content-box;padding:0;border:0;
 background:radial-gradient(closest-side,rgba(6,8,12,.5),rgba(6,8,12,.34) 55%,transparent);clip-path:none;box-shadow:none;transition:${fade}}
${D} #trial-map svg{width:100%;height:100%}
body[data-trial=countdown] #trial-map{transform:none;opacity:0}
`;

// The speed plate is a chip like the clock: the same width, corner and bar.
// Seven 1,000 RPM segments, the last red, run where the clock's sector bar
// runs; gear sits on the bar's left edge and road speed ends on its right.
// One fixed path for the live sweep, written only when its step changes.
export function installTach(){
  const aside=document.querySelector('aside');
  if(!aside)return ()=>{};
  const x0=27,width=196,at=k=>(x0+width*k/7).toFixed(2);
  const gaps=[1,2,3,4,5,6].map(k=>`<rect class="k" x="${+at(k)-1}" y="17" width="2" height="6"/>`).join('');
  aside.querySelector('svg').outerHTML=`<svg class="tach" viewBox="0 0 250 34" aria-hidden="true">
    <rect class="track" x="${x0}" y="17" width="${width}" height="6"/>
    <rect class="red" x="${at(6)}" y="17" width="${(width/7).toFixed(2)}" height="6"/>
    <path class="sweep" d="M${x0} 20H${x0+width}" stroke-width="6" fill="none" pathLength="70" stroke-dasharray="70" stroke-dashoffset="70"/>
    ${gaps}
  </svg>`;
  const sweep=aside.querySelector('.sweep');
  let previous=-1;
  return (rpm,limiter)=>{
    if(!Number.isFinite(rpm))return;
    const step=limiter?70:Math.max(0,Math.min(70,Math.round(rpm/100)));
    if(step===previous)return;
    if((step>=56)!==(previous>=56))aside.classList.toggle('shift',step>=56);
    sweep.setAttribute('stroke-dashoffset',70-step);
    previous=step;
  };
}

// 1em is one unit of the clock's 250-unit grid, so both chips share edges.
const speed=`
body aside{font-size:.08rem;right:var(--t-s5);bottom:var(--t-s5);width:250em;height:auto;box-sizing:border-box;padding:26em 27em 9em;
 display:flex;align-items:baseline;${chip};scale:none;transition:${fade};contain:layout paint style}
body aside .tach{position:absolute;left:0;top:0;width:250em;height:34em;filter:none;color:var(--t-tfg)}
body aside .tach .track{fill:var(--t-tfg);fill-opacity:.32}
body aside .tach .red{fill:var(--t-red);fill-opacity:.55}
body aside .tach .sweep{stroke:currentColor}
body aside .tach .k{fill:var(--t-hud)}
body aside #gear,body aside b{position:static;inset:auto;width:auto;height:auto;line-height:1;${num}}
body aside #gear{min-width:1ch;margin-right:auto;font-size:44em;color:var(--t-tfg);text-align:left}
body aside b{min-width:3ch;font-size:60em;text-align:right;color:#fff}
body aside #unit{position:static;margin-left:var(--t-s1);font:600 19em/1 var(--t-ui);letter-spacing:0;text-transform:none;color:var(--t-segfg)}
body aside.shift #gear{color:var(--t-red-hi)}
body aside.shift .tach .sweep{stroke:var(--t-red)}
body[data-trial=countdown] aside{transform:none}
body aside[hidden]{display:none}
${T}[data-view=drive] aside{font-size:calc(136px / 250);scale:none}
`;

const rivals=`
${S} :is(#race-place,#peer-gap):not(:empty){position:absolute;top:var(--edge);left:var(--edge);right:auto;border:0;${chip};${num};font-size:var(--event);line-height:1;color:var(--t-tfg);padding:var(--t-s2) var(--t-s3)}
${S} #race-place:not(:empty){width:6.5em}
${S} #race-place b{display:flex;align-items:baseline;font:inherit;font-size:1.75em}
${S} #race-place svg{width:.66em;height:.66em;align-self:center;color:var(--t-segfg);margin-right:var(--t-s1)}
${S} #race-place b small{font-size:.62em;color:var(--t-segfg)}
${S} #race-place span:not([hidden]){display:flex;align-items:baseline;margin-top:var(--t-s2)}
${S} #race-place i{font-size:1em;font-style:normal;color:var(--t-segfg);margin-right:auto}
${S} #peer-gap:not(:empty){translate:none;white-space:pre;text-align:center}
${P} #race-place:not(:empty){font-size:15px}
${P} #peer-gap:not(:empty){font-size:16px;min-width:0}
@media(max-width:500px){
 ${P} :is(#race-place,#peer-gap):not(:empty){top:132px}
}
`;

export const tilesHudCss=clock+events+prompts+map+speed+rivals;
