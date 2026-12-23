// Title menu and first-run controls. The shared tiles provide the focus fill,
// keycaps and typography.
import {S,D} from './interface.js';
const T='html[data-touch] '+S;
export const tilesTitleCss=`
/* Keep the coast bright: shade only the column of text. */
${D} #trial-menu{background:linear-gradient(90deg,rgba(4,5,8,.74),rgba(4,5,8,.6) 18rem,rgba(4,5,8,.34) 36rem,rgba(4,5,8,.12) 52rem,transparent 68rem)}
${S} #trial-menu::before{display:none}
${S} #trial-menu #trial-head{animation:none;text-shadow:0 .14rem .54rem #000a}
${D} #trial-menu #trial-head{left:var(--t-s6);top:var(--t-s6);right:auto;bottom:auto;transform:none;text-align:left}
${D} #trial-menu h1{font:var(--t-disp);font-size:var(--t-f1);line-height:1;letter-spacing:var(--t-dls);text-transform:var(--t-case)}
${D} #trial-menu h1 span{display:block}
${D} #trial-menu h1 span+span{font:inherit;color:inherit;letter-spacing:inherit}
${S} #trial-menu #trial-event{display:block;margin-top:var(--t-s3);gap:0;height:auto;color:var(--t-tx);font:600 var(--t-f4)/1.2 var(--t-ui);
 letter-spacing:0;text-transform:none;text-shadow:0 .1em .32em #000}
${S} #trial-menu #trial-event b{font:var(--t-numw) 1em/1 var(--t-num);letter-spacing:0}

/* One short list without boxes: Start, then where else to go; what fewer people want stands smaller under it, on one line.
   The words share the title's left edge and the red fill hangs out past it. */
${S} #trial-menu .tower .item>.ico{display:none}
${D} #trial-menu .tower{position:absolute;inset:auto auto calc(var(--t-s5) + var(--t-s6) + var(--t-s5)) calc(var(--t-s6) - var(--t-s3));
 width:60rem;height:auto;transform:none;padding:0;margin:0;background:none;box-shadow:none;display:flex;flex-flow:row wrap;gap:var(--t-s1) 0}
${S} #trial-menu .tower .item{position:relative;inset:auto;flex-direction:row;align-items:center;justify-content:flex-start;gap:0;transition:none}
${S} #trial-menu .tower .item:not(:focus){background:none;box-shadow:none}
${S} #trial-menu .tower #trial-start:not(:focus){background:var(--t-segbg)}
${D} #trial-menu .tower .item{flex:none;width:36rem;margin:0 24rem 0 0;height:5rem;padding:0 var(--t-s3)}
${D} #trial-menu .tower .item .lab{font-size:var(--t-f3);text-shadow:0 .1em .4em #000a}
${D} #trial-menu .tower .item:focus .lab{text-shadow:none}
${D} #trial-menu .tower #trial-start{height:7.6rem;margin-bottom:var(--t-s2)}
${D} #trial-menu .tower #trial-start .lab{font-size:var(--t-f2)}
${D} #trial-menu .tower .item.small{width:auto;margin:0 var(--t-s2) 0 0;height:4rem}
${D} #trial-menu .tower .item.small .lab{font-size:var(--t-f4)}
${S} #trial-menu .tower .item.small:not(:focus){color:var(--t-tx2)}
${S} #trial-menu .tower .item:is(:active,[data-held]){filter:brightness(.78)}

/* Fade the first draw and its controls together. Skip the fade on return. */
@media(prefers-reduced-motion:no-preference){
 body[data-ready]:has(#boot) ${S} #trial-menu{animation:title-road .22s var(--t-ease) both}
 body[data-ready]:has(#boot) ${S} #trial-menu .tower,body[data-ready]:has(#boot) ${S} #trial-prompts[data-set=menu]{animation:title-fade .22s var(--t-ease) both}
}
@keyframes title-road{from{background-color:#0d0e11}to{background-color:transparent}}
@keyframes title-fade{from{opacity:0}to{opacity:1}}

/* Touch focus comes from the same pointerdown as desktop. */
${T} #trial-menu{padding:calc(16px + env(safe-area-inset-top)) calc(18px + env(safe-area-inset-right))
 calc(16px + env(safe-area-inset-bottom)) calc(18px + env(safe-area-inset-left));gap:14px}
${T} #trial-menu #trial-head h1{font-size:var(--t-f1);line-height:1.04}
${T} #trial-menu #trial-head h1 span{font-size:inherit;line-height:inherit}
${T} #trial-menu #trial-event{font-size:var(--t-f5);margin-top:6px}
${T} #trial-menu .tower{display:flex;flex-flow:row wrap;gap:4px 0}
${T} #trial-menu .tower .item{flex:1 0 100%;width:auto;min-width:0;min-height:48px;margin:0;padding:0 14px}
${T} #trial-menu .tower .item .lab{font-size:var(--t-f3)}
${T} #trial-menu .tower .item.small{flex:1 0 auto;min-height:44px;padding:0 4px 0 14px}
${T} #trial-menu .tower .item.small .lab{font-size:var(--t-f5);letter-spacing:0}
${T} #trial-menu .tower #trial-start{min-height:60px;margin-bottom:4px}
${T} #trial-menu .tower #trial-start .lab{font-size:var(--t-f2)}
${T} #trial-menu .tower .item:focus{background:var(--t-on);box-shadow:none;color:var(--t-onfg)}
@media(orientation:landscape){
 ${T} #trial-menu{justify-content:safe center;background:linear-gradient(270deg,rgba(4,5,8,.8),rgba(4,5,8,.5) 330px,transparent 520px)}
 ${T} #trial-menu .tower{margin-top:0}
 ${T} #trial-menu .tower :is(#trial-modes-open,#trial-online){flex-basis:50%}
 ${T} #trial-menu .tower .item:not(#trial-start){min-height:44px}
 ${T} #trial-menu .tower .item:not(#trial-start,.small) .lab{font-size:var(--t-f4)}
}
@media(orientation:portrait){
 ${T} #trial-menu{background:linear-gradient(rgba(4,5,8,.66),transparent 26%,transparent 42%,rgba(4,5,8,.8) 66%)}
}

/* Five control pairs in one row beneath the car. On green the chase HUD
   occupies the lower corners, so keep the strip between the instruments. */
${D} #trial-help.intro:not([hidden]){left:50%;top:auto;bottom:var(--t-s5);transform:translateX(-50%);height:auto;
 grid-template-columns:repeat(5,max-content max-content);gap:var(--t-s2);padding:var(--t-s3) var(--t-s4);white-space:nowrap;
 clip-path:none;border-radius:var(--t-hr);background:var(--t-hud);box-shadow:var(--t-tb);
 font:600 1.5rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase)}
body[data-camera=chase][data-trial=running] ${S} #trial-help.intro:not([hidden]){left:calc(50% - var(--t-s6))}
${D} #trial-help.intro span{margin-right:var(--t-s3)}
${D} #trial-help.intro span:last-child{margin-right:0}
${D} #trial-help.intro em{margin-left:var(--t-s1);font:var(--t-numw) 1.6rem/1 var(--t-num)}
${D} #trial-help kbd{height:2.9rem;padding:0 var(--t-s2);clip-path:none;border-radius:var(--t-kr);background:var(--t-kbg);color:var(--t-kfg);box-shadow:var(--t-kb);font:700 1.5rem/1 var(--t-ui);letter-spacing:var(--t-uls)}
${D} #trial-help .gp kbd{border-radius:2rem;min-width:3.2rem;height:2.9rem}
`;
