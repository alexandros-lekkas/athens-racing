// Title menu and first-run controls. The shared tiles provide the focus fill,
// keycaps and typography. Only the title needs a single variable-length row.
import {S,D} from './interface.js';
const T='html[data-touch] '+S;
export const tilesTitleCss=`
/* Keep the road bright. The two pools of shade follow the text, not the car. */
${D} #trial-menu{background:
 radial-gradient(ellipse 76rem 24rem at 13rem 4rem,rgba(4,5,8,.67),rgba(4,5,8,.44) 54%,transparent),
 linear-gradient(0deg,rgba(4,5,8,.74),transparent 23rem)}
${S} #trial-menu::before{display:none}
${S} #trial-menu #trial-head{animation:none;text-shadow:0 .14rem .54rem #000a}
${D} #trial-menu #trial-head{left:4.8rem;top:4.32rem;right:auto;bottom:auto;transform:none;text-align:left}
${D} #trial-menu h1{font:var(--t-disp);font-size:var(--t-dsz);line-height:1;letter-spacing:var(--t-dls);text-transform:var(--t-case)}
${D} #trial-menu h1 span+span{font:inherit;color:inherit;letter-spacing:inherit}
${S} #trial-menu #trial-event{display:block;margin-top:.84rem;height:auto;color:#f1f1f3;font:600 1.8rem/1.2 var(--t-ui);
 letter-spacing:var(--t-uls);text-transform:none;text-shadow:0 .1em .32em #000}
${S} #trial-menu #trial-event b,${S} #trial-menu #trial-best{font:var(--t-numw) 1.12em/1 var(--t-num);letter-spacing:.03em}

/* Start and the active mode share one tile. Only long labels can claim more
   than an equal share of the remaining row, even when both online and Runs show. */
${D} #trial-menu .tower{position:absolute;inset:auto 4.8rem 8.15rem;width:auto;height:auto;transform:none;padding:0;margin:0;background:none;box-shadow:none;
 display:flex;flex-direction:row;align-items:flex-end;gap:1.05rem;--t-tsz:2.1rem}
${D} #trial-menu .tower:has(:is(#trial-board-open,#trial-runs-open):not([hidden])){--t-tsz:1.88rem}
${D} #trial-menu .tower:has(:nth-child(8 of .item:not([hidden]))){--t-tsz:1.73rem;gap:.88rem}
${D} #trial-menu .tower #trial-start .route{position:absolute;top:1.1rem;right:1.38rem;width:min(48%,10rem);height:5rem;opacity:.7;pointer-events:none}
${D} #trial-menu .tower #trial-start .route polyline{vector-effect:non-scaling-stroke;stroke-width:.16rem}
${D} #trial-menu .tower .item,${D} #trial-menu .tower :is(#trial-start,#trial-online,#trial-modes-open).item{
 position:relative;flex:1 1 0;min-width:max-content;width:auto;height:11.1rem;padding:1.45rem 1.36rem;inset:auto}
${D} #trial-menu .tower #trial-start.item{flex-grow:1.46;height:13.9rem;padding-inline:1.66rem}
${D} #trial-menu .tower #trial-start .lab{font-size:3.24rem}
${D} #trial-menu .tower .item .ico{top:1.35rem;left:1.34rem;font-size:3.28rem}
${D} #trial-menu .tower .item.big .ico{font-size:4.74rem;left:1.25rem;top:1.06rem}
${S} #trial-menu .tower #trial-start .sub{display:flex;align-items:baseline;gap:.52em;font:600 1.53rem/1.12 var(--t-ui);
 text-transform:uppercase;letter-spacing:var(--t-uls);opacity:.93}
${S} #trial-menu .tower .item .ico{color:#c2c4c9;transition:none}
${S} #trial-menu .tower .item:focus .ico{color:var(--t-onicon)}
${S} #trial-menu .tower .item:active{filter:brightness(.78);box-shadow:inset 0 0 0 2px #fff9}
/* Split the shared prompt panel’s vertical padding above and below the keys. */
${D} #trial-prompts[data-set=menu]{bottom:2.42rem}
${D} #trial-prompts[data-set=menu] .dpad{width:3rem;height:3rem}

/* Let the first draw settle before revealing the road. The title is already
   interactive on that draw. Returning from a sub-menu skips the hand-off. */
@media(prefers-reduced-motion:no-preference){
 body[data-ready]:has(#boot) ${S} #trial-menu{animation:title-road .32s ease-out both}
 body[data-ready]:has(#boot) ${S} #trial-menu .tower,body[data-ready]:has(#boot) ${S} #trial-prompts[data-set=menu]{animation:title-fade .22s var(--t-ease) both}
}
@keyframes title-road{0%,32%{background-color:#0d0e11}100%{background-color:transparent}}
@keyframes title-fade{from{opacity:0}to{opacity:1}}

/* Touch focus comes from the same pointerdown as desktop. Clear the default
   primary fill when another control owns focus, including during a hold. */
${T} #trial-menu{padding-block:calc(16px + env(safe-area-inset-top)) calc(18px + env(safe-area-inset-bottom));
 background:radial-gradient(ellipse 560px 156px at 84% 6%,#06070acd,#06070a73 52%,transparent)}
${T} #trial-menu #trial-head h1{font-size:clamp(20px,3.35vw,28px);line-height:1.08}
${T} #trial-menu #trial-event{font-size:14px;margin-top:6px}
${T} #trial-menu .tower #trial-start{min-height:58px}
${T} #trial-menu .tower #trial-start .sub{margin:0 0 0 auto;font-size:12px}
${T} #trial-menu .tower #trial-start .ico{font-size:25px}
${T} #trial-menu .tower .item.big:not(:focus){background:var(--t-tile);color:var(--t-tfg);box-shadow:var(--t-tb)}
${T} #trial-menu .tower .item:focus{background:var(--t-on);box-shadow:var(--t-onb),var(--t-onsh);color:var(--t-onfg)}
${T} #trial-menu .tower .item:focus:active{box-shadow:inset 0 0 0 2px #fff9}
${T} #trial-menu .tower #trial-credits-open{grid-column:auto}
${T} #trial-menu .tower #trial-credits-open:nth-child(even of :not([hidden])){grid-column:1/-1}
@media(orientation:portrait){
 ${T} #trial-menu{background:radial-gradient(ellipse 110% 32% at 22% 4%,#06070acc,transparent)}
}
@media(orientation:landscape) and (max-height:370px){
 ${T} #trial-menu{padding-block:8px;gap:6px}
 ${T} #trial-menu .tower{gap:5px}
 ${T} #trial-menu .tower .item,${T} #trial-menu .tower #trial-start{min-height:44px}
}

/* Five control pairs in one row beneath the car. On green the chase HUD
   occupies the lower corners, so keep the strip between the instruments. */
${D} #trial-help.intro{left:50%;top:auto;bottom:3rem;transform:translateX(-50%);height:auto;
 grid-template-columns:repeat(5,max-content max-content);gap:.75rem;padding:1.05rem 1.5rem;white-space:nowrap;
 clip-path:none;border-radius:var(--t-hr);background:var(--t-hud);box-shadow:var(--t-tb);
 font:600 1.47rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase)}
body[data-camera=chase][data-trial=running] ${S} #trial-help.intro{left:calc(50% - 5rem)}
${D} #trial-help.intro span:not(:last-child){margin-right:1.2rem}
${D} #trial-help.intro em{margin-left:.26rem;font:var(--t-numw) 1.6rem/1 var(--t-num)}
${D} #trial-help kbd{clip-path:none;border-radius:var(--t-kr);background:var(--t-kbg);color:var(--t-kfg);box-shadow:var(--t-kb);font:700 1.47rem/1 var(--t-ui);letter-spacing:var(--t-uls)}
${D} #trial-help .gp kbd{border-radius:2rem;min-width:3.2rem;height:2.9rem}
`;
