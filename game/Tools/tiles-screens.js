// Tiles on the other screens (results, leaderboard, runs, credits, controls,
// overlays; the multiplayer room styles itself in Tools/rooms.js), from the tokens in Tools/interface.js.
// One language: the title top left, content on one tinted rounded panel, list
// rows split by a hairline, actions as tiles, one coloured focus; nothing moves.
// Numerals in --t-num. No slants, no italic condensed. Desktop placement under
// html:not([data-touch]); the phone uses a column with scrolling lists.
// Selectors repeat #trial to outrank trial.js, scoreboard.js and rooms.js
// (whose <style> comes later in the document).
const S='#trial#trial#trial';
const D='html:not([data-touch]) #trial#trial#trial';
const T='html[data-touch] #trial#trial#trial';
const LISTS=':is(#trial-rooms,#trial-keys-screen,#trial-runs,#trial-board-screen,#trial-credits)';
const PANELS=':is(#trial-keys,#trial-history,#trial-credit-list,#trial-board-list)';
const panel='background:var(--t-panel);-webkit-backdrop-filter:var(--t-panel-filter);backdrop-filter:var(--t-panel-filter);box-shadow:var(--t-tb);border-radius:var(--t-r)';
const NUM='font-family:var(--t-num);font-weight:var(--t-numw);font-style:normal;letter-spacing:0';
// The left column every list screen shares: x, the panel's top, and its width.
const X='var(--t-s6)',TOP='11.4rem';

const shared=`
/* ---- List screens: no slanted glass, the title and one panel ---- */
${S} ${LISTS}{background:var(--t-scrim2);font-family:var(--t-ui);text-transform:none}
${S} ${LISTS}::before,${S} ${LISTS}::after{content:none;display:none}
${S} ${LISTS} .headbar .blk{display:none}
${S} ${PANELS}{margin:0;${panel};clip-path:none;font-family:var(--t-ui);font-style:normal;text-transform:none;animation:none}
${S} :where(${PANELS})>*{background:none;clip-path:none;box-shadow:none;border:0;font-style:normal}
${S} ${LISTS} h2{text-shadow:0 .12rem .65rem #000,0 0 1.2rem #0009}
${D} ${LISTS} .headbar{left:${X};top:var(--t-s6)}
${D} ${LISTS} ${PANELS}{position:absolute;left:${X};top:${TOP}}

/* Red is the accent; better and worse take the muted semantic pair (no purple:
   a best sector is good). */
${S} :is(#trial-runs,#trial-keys-screen){--purple:var(--t-good);--ahead:var(--t-good);--behind:var(--t-bad)}

/* Back and the other plates: tiles; focus takes the colour, nothing moves. */
${S} :is(.back,#trial-runs .act,#trial-device){clip-path:none;border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);
 font:var(--t-tf);font-size:calc(var(--t-tsz)*.8);letter-spacing:var(--t-tls);text-transform:var(--t-case);font-style:normal;text-shadow:none;
 transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease)}
${S} :is(.back,#trial-runs .act,#trial-device):is(:focus,:focus-within){background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh);clip-path:none;border-radius:var(--t-r)}
${S} :is(.back,#trial-runs .act) .ico{color:var(--t-icon)}
${S} :is(.back,#trial-runs .act):is(:focus,:focus-within) :is(.ico,.num){color:var(--t-onicon)}
${S} .back .pb{gap:var(--t-s2)}
/* On a phone the way out is never the loud tile: Back keeps its dark plate, focus is a line. */
${T} .back:not(:active){background:var(--t-tile);color:var(--t-tfg);box-shadow:var(--t-tb)}
${T} .back:not(:active) .ico{color:var(--t-icon)}
${T} .back:focus-visible:not(:active){box-shadow:inset 0 0 0 2px var(--t-red-hi)}
/* The list screens use interface.js's footer prompt. Rooms has its own Back nav. */
${D} #trial-rooms .room-body>.tower:has(#peer-close){display:none}
`;

const controls=`
/* ---- Controls: the bindings on the panel, the device switch a tile beside the title ---- */
${S} #trial-keys{width:60rem;padding:var(--t-s2) var(--t-s5);row-gap:0;font:600 1.8rem/1 var(--t-ui)}
${S} #trial-keys>*{height:3.6rem;font:600 1.8rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:none;box-shadow:inset 0 1px var(--t-line)}
${S} #trial-keys>:nth-child(-n+3){box-shadow:none}
${S} #trial-keys span{padding:0;color:rgba(255,255,255,.62)}
${S} #trial-keys kbd{padding:0 0 0 var(--t-s4);font:700 1.8rem/1 var(--t-ui);color:var(--t-tfg);text-transform:var(--t-kcase)}
${S} #trial-keys[data-device=keys] :is(.pair+kbd,.second+kbd){padding:0}
${S} #trial-keys[data-device=keys] .second{padding-left:var(--t-s4)}
${S} #trial-keys :is(em,time){${NUM};font-size:.9em;color:rgba(255,255,255,.5)}
${S} #trial-keys time{color:rgba(255,255,255,.62)}
${S} #trial-keys .key{width:2.7rem;height:2.7rem;font-size:1.4rem}
${S} #trial-device{gap:var(--t-s2);justify-content:space-between;padding:0 var(--t-s3)}
${S} #trial-device svg{width:2rem;height:2rem;color:var(--t-icon)}
${S} #trial-device:focus svg{color:var(--t-onicon)}
${D} #trial-device{position:absolute;right:auto;left:calc(${X} + 60rem - 26rem);top:3.84rem;width:26rem;height:5.2rem}

`;

const runs=`
/* ---- Runs: the history as rows, the time and sectors in numerals ---- */
${S} #trial-runs{--run-pitch:3.6rem;--run-end:calc(${TOP} + 5rem + var(--records,0)*var(--run-pitch))}
${S} #trial-history{padding:var(--t-s2) var(--t-s5);row-gap:0;font:600 2rem/1 var(--t-ui)}
${S} #trial-history>span{height:var(--run-pitch);padding:0 0 0 var(--t-s5);justify-content:flex-end;color:var(--t-tfg);${NUM};font-size:2rem;min-width:0;box-shadow:inset 0 1px var(--t-line)}
${S} #trial-history>span:nth-child(8n+1){padding-left:0;justify-content:flex-start;font:500 1.6rem/1 var(--t-ui);color:rgba(255,255,255,.62)}
${S} #trial-history>span:nth-child(8n+2){gap:var(--t-s2);min-width:13rem;font-size:2.3rem}
${S} #trial-history>span:nth-child(8n){padding-right:0;justify-content:flex-start;color:rgba(255,255,255,.62)}
${S} #trial-history>span.head{height:3rem;box-shadow:none;background:none;font:600 1.4rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase);color:rgba(255,255,255,.5)}
${S} #trial-history>span:only-child{padding:0;font:500 1.8rem/1 var(--t-ui);color:rgba(255,255,255,.62);box-shadow:none}
${S} #trial-history>span.best{color:var(--t-good);text-shadow:none;font-weight:var(--t-numw)}
${S} #trial-history>.void{color:rgba(255,255,255,.5)!important}
${S} #trial-history>span.purple{color:var(--t-good)}
${S} #trial-history .ic{color:inherit}
${S} #trial-history>span:nth-child(8n) .ic{font-size:2rem}
${S} #trial-history .item{height:2.9rem;padding:0 var(--t-s2);margin-right:calc(-1 * var(--t-s2));gap:var(--t-s2);border-radius:calc(var(--t-r)*.5);color:inherit;font:inherit;background:none;box-shadow:none}
${S} #trial-history .item:focus{background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} #trial-runs .acts{background:none;clip-path:none;box-shadow:none;gap:var(--t-s3)}
${S} #trial-runs .act{height:4.8rem;padding:0 var(--t-s4);gap:var(--t-s2)}
${D} #trial-runs .acts{left:${X};top:calc(var(--run-end) + var(--t-s4));bottom:auto}
`;

const credits=`
/* ---- Credits: name and line, a hairline between ---- */
${S} #trial-credit-list{width:92rem;padding:var(--t-s2) var(--t-s5);row-gap:0;grid-template-columns:15rem 1fr}
${S} #trial-credit-list>*{padding:var(--t-s2) 0;box-shadow:inset 0 1px var(--t-line)}
${S} #trial-credit-list>:nth-child(-n+2){box-shadow:none}
${S} #trial-credit-list dt{display:block;font:700 1.5rem/1.3 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase);color:var(--t-tfg)}
${S} #trial-credit-list dd{font:400 1.45rem/1.3 var(--t-ui);color:rgba(255,255,255,.72)}
${S} #trial-credit-list .link{font:600 1.45rem/1.3 var(--t-ui);color:var(--t-tfg);letter-spacing:0}
`;

// The rem scale follows screen height. Keep touch targets, labels and gaps legible
// in landscape, and scroll long lists inside the space above their actions.
const phone=`
${T} :is(#trial-board-screen,#trial-runs,#trial-credits){
 --t-s1:4px;--t-s2:8px;--t-s3:12px;--t-s4:16px;--t-s5:24px;--t-r:6px;--t-kr:4px;
 gap:var(--t-s2);font-family:var(--t-ui);font-style:normal}
${T} #trial-runs .act{position:static;font-size:15px;min-height:44px}
${T} :is(#trial-board-list,#trial-history,#trial-credit-list){
 flex:0 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;
 width:min(100%,420px);padding:var(--t-s1) var(--t-s3)}
${T} #trial-runs .acts{position:static;display:flex;gap:var(--t-s2);background:none;box-shadow:none}
${T} #trial-runs .act{height:44px;padding:0 var(--t-s3)}
${T} #trial-runs .acts:has(#trial-reset[hidden]){height:0}
${T} #trial-history{grid-template-columns:minmax(0,1fr) auto 52px 32px;--run-pitch:44px}
${T} #trial-history>span{padding:0;min-height:0;font-size:16px}
${T} #trial-history>span:nth-child(8n+1){font-size:14px}
${T} #trial-history>span:nth-child(8n+2){min-width:122px;font-size:18px}
${T} #trial-history>span:nth-child(8n){justify-content:center}
${T} #trial-history>span.head{height:32px;font-size:14px}
${T} #trial-history .item{min-height:44px;width:auto;clip-path:none}
${T} #trial-history .mb{font-size:16px}
${T} #trial-credit-list :is(dt,dd,.link){margin:0;padding:var(--t-s1) 0;font-size:15px;box-shadow:none}
${T} #trial-credit-list{padding-bottom:24px;-webkit-mask-image:linear-gradient(#000 calc(100% - 28px),transparent);mask-image:linear-gradient(#000 calc(100% - 28px),transparent)}
${T} #trial-credit-list dt:not(:first-child){padding-top:var(--t-s3)}
`;

// Focus and press change colour only (the owner: no movement anywhere).
const still=`
${S} ${LISTS} :is(.item,.act,.back,.tile){transform:none!important;scale:none;translate:none}
${S} ${LISTS} :is(.item,.act,.back):active{transform:none!important}
@media (prefers-reduced-motion:reduce){${S} ${LISTS} :is(.item,.act,.back){transition:none!important}}
`;

export const tilesScreensCss=shared+controls+runs+credits+phone+still;
