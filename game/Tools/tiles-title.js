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
${D} #trial-menu #trial-head{left:var(--t-s6);top:var(--t-s6);right:auto;bottom:auto;transform:none;text-align:left}
${D} #trial-menu h1{font:var(--t-disp);font-size:var(--t-dsz);line-height:1;letter-spacing:var(--t-dls);text-transform:var(--t-case)}
${D} #trial-menu h1 span+span{font:inherit;color:inherit;letter-spacing:inherit}
${S} #trial-menu #trial-event{display:block;margin-top:var(--t-s2);gap:0;height:auto;color:#f1f1f3;font:600 1.8rem/1.2 var(--t-ui);
 letter-spacing:var(--t-uls);text-transform:none;text-shadow:0 .1em .32em #000}
${S} #trial-menu #trial-event b{font:var(--t-numw) 1.12em/1 var(--t-num);letter-spacing:.03em}

/* Keep one horizontal focus order. Only Start gets a wider column. */
${D} #trial-menu .tower{position:absolute;inset:auto var(--t-s6) calc(var(--t-s5) + var(--t-s6) + var(--t-s4));
 width:auto;height:auto;transform:none;padding:0;margin:0;background:none;box-shadow:none;
 display:grid;grid-auto-flow:column;grid-template-columns:1.3fr;grid-auto-columns:1fr;gap:var(--t-s2);
 --t-tsz:1.9rem;--title-inset:var(--t-s3)}
${D} #trial-menu .tower:has(:nth-child(7 of .item:not([hidden]))){--t-tsz:1.76rem;--t-tls:var(--t-uls);--title-inset:var(--t-s2)}
${D} #trial-menu .tower:has(:nth-child(8 of .item:not([hidden]))){--t-tsz:1.5rem}
${D} #trial-menu .tower .item{
 position:relative;inset:auto;width:auto;height:10.8rem;padding:var(--t-s4) var(--title-inset)}
${D} #trial-menu .tower .item .lab{text-box:trim-both cap alphabetic}
${D} #trial-menu .tower #trial-start .lab{font-size:2.7rem}
${D} #trial-menu .tower .item .ico{top:var(--t-s3);left:var(--title-inset);font-size:3.4rem}
${S} #trial-menu .tower .item .ico{color:#c2c4c9;transition:none}
${S} #trial-menu .tower .item:focus .ico{color:var(--t-onicon)}
${S} #trial-menu .tower .item:is(:active,[data-held]){filter:brightness(.78)}
/* The same slot fits keyboard, Xbox and the larger generic pad glyph. */
${D} #trial-prompts[data-set=menu]:not(:empty){left:var(--t-s6);margin-left:0;bottom:var(--t-s5);height:var(--t-s6);
 padding:0 var(--t-s3);gap:var(--t-s5)}
${D} #trial-prompts[data-set=menu] .pb{gap:var(--t-s2)}
${D} #trial-prompts[data-set=menu] .cap{padding:0 var(--t-s2)}
${D} #trial-prompts[data-set=menu] .dpad{width:3rem;height:3rem}

/* Fade the first draw and its controls together. Skip the fade on return. */
@media(prefers-reduced-motion:no-preference){
 body[data-ready]:has(#boot) ${S} #trial-menu{animation:title-road .22s var(--t-ease) both}
 body[data-ready]:has(#boot) ${S} #trial-menu .tower,body[data-ready]:has(#boot) ${S} #trial-prompts[data-set=menu]{animation:title-fade .22s var(--t-ease) both}
}
@keyframes title-road{from{background-color:#0d0e11}to{background-color:transparent}}
@keyframes title-fade{from{opacity:0}to{opacity:1}}

/* Touch focus comes from the same pointerdown as desktop. Clear the default
   primary fill when another control owns focus, including during a hold. */
${T} #trial-menu{padding:calc(var(--t-s5) + env(safe-area-inset-top)) calc(var(--t-s5) + env(safe-area-inset-right))
 calc(var(--t-s5) + env(safe-area-inset-bottom)) calc(var(--t-s5) + env(safe-area-inset-left));gap:var(--t-s4)}
${T} #trial-menu #trial-head h1{font-size:clamp(20px,3.35vw,28px);line-height:1.08}
${T} #trial-menu #trial-event{font-size:clamp(12px,1.66vw,14px);margin-top:var(--t-s3)}
${T} #trial-menu .tower{gap:var(--t-s3)}
${T} #trial-menu .tower .item{padding:0 var(--t-s4);gap:var(--t-s3)}
/* Pair Start with Multiplayer when the count is even. Credits never has
   to span the last row, and every target keeps its minimum height. */
${T} #trial-menu .tower #trial-credits-open{grid-column:auto}
${T} #trial-menu .tower:has(#trial-credits-open:nth-child(even of .item:not([hidden]))) #trial-start{grid-column:auto}
${T} #trial-menu .tower #trial-start{min-height:58px}
${T} #trial-menu .tower #trial-start .ico{font-size:25px}
${T} #trial-menu .tower .item.big:not(:focus){background:var(--t-tile);color:var(--t-tfg);box-shadow:var(--t-tb)}
${T} #trial-menu .tower .item:focus{background:var(--t-on);box-shadow:var(--t-onb),var(--t-onsh);color:var(--t-onfg)}
@media(orientation:landscape){
 ${T} #trial-menu{justify-content:safe center;gap:var(--t-s5);background:radial-gradient(ellipse 560px 168px at 84% 22%,#06070acd,#06070a73 52%,transparent)}
 ${T} #trial-menu .tower{margin-top:0}
}
@media(orientation:portrait){
 ${T} #trial-menu{background:radial-gradient(ellipse 110% 32% at 22% 4%,#06070acc,transparent)}
}
@media(orientation:landscape) and (max-height:370px){
 ${T} #trial-menu{gap:var(--t-s3)}
 ${T} #trial-menu .tower{gap:var(--t-s2)}
 ${T} #trial-menu .tower .item,${T} #trial-menu .tower #trial-start{min-height:44px}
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
