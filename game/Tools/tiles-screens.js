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
const PANELS=':is(#trial-keys,#trial-history,#trial-credit-list,#trial-board-list,#trial-board)';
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
${S} :is(#trial-results,#trial-runs,#trial-keys-screen,#trial-board-screen){--purple:var(--t-good);--ahead:var(--t-good);--behind:var(--t-bad)}

/* Back and the other plates: tiles; focus takes the colour, nothing moves. */
${S} :is(.back,#trial-runs .act,#trial-device){clip-path:none;border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);
 font:var(--t-tf);font-size:calc(var(--t-tsz)*.8);letter-spacing:var(--t-tls);text-transform:var(--t-case);font-style:normal;text-shadow:none;
 transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease)}
${S} :is(.back,#trial-runs .act,#trial-device):is(:focus,:focus-within){background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh);clip-path:none;border-radius:var(--t-r)}
${S} :is(.back,#trial-runs .act) .ico{color:var(--t-icon)}
${S} :is(.back,#trial-runs .act):is(:focus,:focus-within) :is(.ico,.num){color:var(--t-onicon)}
${S} .back .pb{gap:var(--t-s2)}
/* On a phone the way out is never the loud tile: Back keeps its dark plate, focus is a line. */
${T} :is(.back,#trial-results.expanded #trial-details):not(:active){background:var(--t-tile);color:var(--t-tfg);box-shadow:var(--t-tb)}
${T} :is(.back,#trial-results.expanded #trial-details):not(:active) .ico{color:var(--t-icon)}
${T} :is(.back,#trial-results.expanded #trial-details):focus-visible:not(:active){box-shadow:inset 0 0 0 2px var(--t-red-hi)}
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

const board=`
/* ---- Leaderboard (its screen and the list on the results) ---- */
${S} .board{font:600 1.9rem/1 var(--t-ui);text-transform:none}
${S} ${PANELS}.board{padding:var(--t-s2) var(--t-s5)}
${S} .board li{height:3.6rem;margin:0;padding:0;gap:var(--t-s3);grid-template-columns:3.6rem minmax(0,1fr) auto 2.4rem;background:none;color:var(--t-tfg);box-shadow:none}
${S} .board:has(.ghosted) li{grid-template-columns:3.6rem minmax(0,1fr) auto 2.4rem 3.4rem}
${S} .board li .race:not(:focus,:active){background:none;box-shadow:none;color:var(--t-tfg)}
${S} .board li .race:is(:focus,:active){background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} .board li b{background:none;color:rgba(255,255,255,.55);${NUM};place-items:center start}
${S} .board li em{${NUM};color:var(--t-tfg)}
${S} .board li i{color:rgba(255,255,255,.45);font-size:1.6rem}
${S} .board li.me{background:rgba(255,255,255,.12);border-radius:var(--t-kr)}
${S} .board li.me :is(b,span,em){color:white}
${S} .board li.me b{position:relative}
${S} .board li.me b::before{content:"";position:absolute;inset:18% auto 18% -1.3rem;width:max(3px,.32rem);background:var(--t-accent);border-radius:var(--t-kr)}
${S} .board li.me i{color:#fff}
${S} .board li.gap{height:var(--t-s2)}
${S} .board li.status{display:flex;align-items:center;font:600 1.8rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-case)}
${S} #trial-board-list:empty{display:none}
/* Keyboard focus uses preventScroll. Fit all 20 ranks above the prompts. */
${D} #trial-board-list:not(:empty){display:flex;flex-direction:column;width:58rem;font-size:2rem;max-height:calc(100% - ${TOP} - 8.8rem)}
${D} #trial-board-list li{min-height:0}
`;

const results=`
/* ---- Results: one column on the left, a single width, clear of the car on the right: the time on
   its panel, Retry and the other actions in one row, then the name or the board ---- */
${S} #trial-results{background:var(--t-scrim2);font-family:var(--t-ui);text-transform:none}
${D} #trial-results{--action-top:calc(var(--t-s6) + 17.6rem + var(--t-s3));--col:56rem;--post-top:calc(var(--action-top) + 7.2rem + var(--t-s3))}
${S} #trial-results .bar{${panel};clip-path:none;-webkit-mask-image:none;mask-image:none;animation:none}
${S} #trial-results .bar::before,${S} #trial-results .bar::after{content:none;display:none}
${D} #trial-results .bar{inset:auto;left:${X};top:var(--t-s6);width:max-content;min-width:var(--col);box-sizing:border-box;height:17.6rem;padding:var(--t-s4) var(--t-s5);gap:var(--t-s2);justify-content:center}
${T} #trial-results.expanded .bar,${S} #trial-verdict:empty{display:none}
${S} #trial-verdict .tag{animation:none}
${S} #trial-time{font:var(--t-numw) 10.4rem/1 var(--t-num);font-style:normal;letter-spacing:-.02em}
${S} #trial-time.record::before{text-shadow:none;color:var(--t-tfg)}
${S} #trial-verdict{width:auto;gap:var(--t-s2) var(--t-s5)}
${S} #trial-verdict :is(.tag,.vs){height:auto;padding:0;background:none;clip-path:none;font:700 2.4rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase);font-style:normal;color:var(--t-tfg)}
${S} #trial-verdict .tag.ahead{color:var(--ahead)}
${S} #trial-verdict .tag.behind{color:var(--behind)}
${S} #trial-verdict .tag.muted{color:rgba(255,255,255,.62)}
${S} #trial-verdict :is(.tag,.vs) span{${NUM};font-size:2.4rem;color:var(--t-tfg)}
${S} #trial-verdict .tag.behind span{font:500 1.7rem/1.2 var(--t-ui);color:rgba(255,255,255,.72)}
${S} #trial-verdict .vs.ahead{color:var(--ahead)}
${S} #trial-verdict .vs.behind{color:var(--behind)}
${S} #trial-verdict .vs{${NUM};font-size:2.4rem}
${S} #trial-verdict .vs span::before{font:600 1.6rem/1 var(--t-ui);color:rgba(255,255,255,.55)}
${S} #trial-verdict .chips,${S} #trial-verdict .chips>span,${S} #trial-verdict .chips>span>span,${S} #trial-verdict .chips>.muted{font:500 1.7rem/1 var(--t-ui);font-style:normal;letter-spacing:0;text-transform:none}
${S} #trial-verdict .chips>span{${NUM};font-size:2rem}
${S} #trial-verdict .chips>.muted{color:rgba(255,255,255,.55)}

/* Actions: Retry is the primary tile; every tile has its icon. */
${S} #trial-results .actions{background:none;clip-path:none;box-shadow:none;gap:var(--t-s3);width:auto}
${D} #trial-results .actions{left:${X};top:var(--action-top);width:var(--col);height:auto;flex-wrap:nowrap;align-items:stretch!important}
${D} #trial-results .actions .item{align-self:stretch;margin:0!important}
${S} #trial-results .actions .item{flex:none;position:relative;flex-direction:column;align-items:flex-start;justify-content:flex-end;gap:0;margin:0;
 border-radius:var(--t-r);clip-path:none;background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);text-shadow:none;
 font:var(--t-tf);font-size:calc(var(--t-tsz)*.8);letter-spacing:var(--t-tls);text-transform:var(--t-case);font-style:normal;
 transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${S} #trial-results .actions .item::before,${S} #trial-results .actions .item::after{content:none;display:none}
${S} #trial-results .actions .item .ico{display:block;position:absolute;width:auto;margin:0;color:var(--t-icon);transition:color var(--t-d) var(--t-ease)}
${S} #trial-results .actions .item:is(:focus,:focus-within){background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} #trial-results .actions .item:is(:focus,:focus-within) .ico{color:var(--t-onicon)}
${D} #trial-results .actions .item{flex:1 1 0;width:auto;min-width:0;height:7.2rem;padding:var(--t-s3) .9rem}
${D} #trial-results .actions .item.big{flex:0 0 13rem}
/* Share makes six: the tiles close up so every name still fits. */
${D} #trial-results .actions:has(#trial-share:not([hidden])){gap:var(--t-s2)}
${D} #trial-results .actions:has(#trial-share:not([hidden])) .item{padding-inline:.7rem;font-size:calc(var(--t-tsz)*.7)}
${D} #trial-results .actions:has(#trial-share:not([hidden])) .item.big{flex-basis:9.6rem}
/* The time has the first moment to itself: what comes next fades in once it has counted up. It answers from the start. */
${S} #trial-results :is(.actions,#trial-post){transition:opacity .35s var(--t-ease) .9s}
${S} #trial-results.rolling :is(.actions,#trial-post){opacity:0;transition:none}
${D} #trial-results .actions .item .ico{top:var(--t-s3);left:.9rem;font-size:2.4rem}
/* The split sheet replaces the summary. Back stays in the desktop prompt bar. */
${S} #trial-results.expanded :is(#trial-board,#trial-post),${D} #trial-results.expanded .actions{display:none}
${S} #trial-results .actions .item:active{background:var(--t-red-lo);box-shadow:var(--t-onb)}

/* One timing sheet for the sectors, including S4. Penalties follow in normal flow. */
${D} #trial-results.expanded{display:flex;flex-direction:column;align-items:flex-start;gap:var(--t-s3);padding:var(--t-s6)}
${D} #trial-results.expanded :is(.bar,#trial-table,.facts){position:static}
${D} #trial-results.expanded .bar{flex:none}
${D} #trial-results.expanded :is(#trial-time,#trial-verdict:not(:empty)){display:flex}
/* The breakdown below lists the penalties, so their total and limit are not said twice. */
${D} #trial-results.expanded #trial-charge{display:none}
${S} #trial-table:not(:empty){${panel};padding:var(--t-s2) var(--t-s5);gap:0}
${S} #trial-table>div{padding:var(--t-s3) 0;clip-path:none}
${S} #trial-table>div+div{box-shadow:inset 0 1px var(--t-line)}
${D} #trial-results #trial-table>div{width:auto;grid-template-columns:4rem minmax(0,1fr) auto auto;column-gap:var(--t-s3)}
${S} #trial-results #trial-table span{font:600 1.8rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-case);color:var(--t-tfg)}
${D} #trial-table:has(em:not(:empty)) em{min-width:9rem;text-align:right}
${D} #trial-results.expanded #trial-table{width:var(--col);box-sizing:border-box}
${S} #trial-table .chip,${S} #trial-table em{height:auto;padding:0;background:none;font:700 1.7rem/1 var(--t-ui);letter-spacing:var(--t-uls);font-style:normal}
${S} #trial-results #trial-table .chip{color:rgba(255,255,255,.62)}
${S} #trial-results #trial-table em{${NUM};font-size:2rem;color:rgba(255,255,255,.62)}
${S} #trial-results #trial-table em:is(.purple,.ahead){color:var(--t-good)}
${S} #trial-results #trial-table em.behind{color:var(--t-bad)}
${S} #trial-results #trial-table b{padding:0;${NUM};font-size:3.2rem}
${S} #trial-results .facts span{font:500 1.8rem/1 var(--t-ui);color:rgba(255,255,255,.62);letter-spacing:var(--t-uls)}
${S} #trial-results .facts b{${NUM};font-size:2.4rem}
${S} #trial-results .facts small{font:500 1.6rem/1 var(--t-ui);color:rgba(255,255,255,.62)}
${S} #trial-results .facts em{${NUM};font-size:2rem}
${S} #trial-results.expanded .facts em:not(:empty)::after{font:500 1.6rem/1 var(--t-ui)}
${D} #trial-results.expanded .facts{${panel};display:grid;grid-template-columns:1fr 1fr;gap:var(--t-s3) var(--t-s5);width:var(--col);box-sizing:border-box;padding:var(--t-s4) var(--t-s5)}
${D} #trial-results.expanded .facts>div:not([hidden]){display:flex;align-items:baseline;gap:var(--t-s2);margin:0;grid-area:auto}

/* The name for the board: a field and a Post tile, under the actions. */
${S} #trial-post .item{clip-path:none;border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);
 transition:background var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${S} #trial-name{height:100%;min-width:0;font:600 calc(var(--t-tsz)*.8)/1 var(--t-ui);font-style:normal;color:var(--t-tfg);letter-spacing:0}
${S} #trial-name::placeholder{color:rgba(255,255,255,.7)}
${S} #trial-name-box:focus-within{background:var(--t-on);box-shadow:var(--t-onb),var(--t-onsh)}
${S} #trial-name-box:focus-within #trial-name{color:var(--t-onfg);caret-color:currentColor}
${S} #trial-name:focus::placeholder{color:var(--t-onfg)}
${S} #trial-name-box.bad{box-shadow:inset 0 0 0 2px var(--t-tfg)}
${S} #trial-send{gap:var(--t-s2);font:var(--t-tf);font-size:calc(var(--t-tsz)*.8);letter-spacing:var(--t-tls);text-transform:var(--t-case);font-style:normal}
${S} #trial-send .ic{color:var(--t-icon)}
${S} #trial-send:focus{background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} #trial-send:focus .ic{color:var(--t-onicon)}
${S} #trial-send[aria-disabled=true]{opacity:.5}
${D} #trial-post{left:${X};top:var(--post-top);width:var(--col);gap:var(--t-s3)}
${D} #trial-post .item{height:4.8rem}
${D} #trial-name-box{flex:1;width:auto;padding:0 var(--t-s4)}
${D} #trial-send{width:14.4rem;padding:0 var(--t-s3)}
${D} #trial-board{left:${X};top:var(--post-top);width:var(--col);box-sizing:border-box;font-size:1.8rem;max-height:calc(100% - var(--post-top) - 8.4rem);overflow-y:auto}
${D} #trial-board li:not(.gap){height:2.9rem}
`;


// The rem scale follows screen height. Keep touch targets, labels and gaps legible
// in landscape, and scroll long lists inside the space above their actions.
const phone=`
${T} :is(#trial-results,#trial-board-screen,#trial-runs,#trial-credits){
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
${T} #trial-results :is(.bar,.actions,#trial-post,#trial-board){width:min(100%,340px);max-width:none;box-sizing:border-box}
@media(orientation:portrait){${T} #trial-results :is(.bar,.actions,#trial-post,#trial-board){width:min(100%,420px)}}
${T} #trial-results .bar{padding:var(--t-s3) var(--t-s4)}
${T} #trial-time{font-size:clamp(44px,14vh,60px)}
${T} #trial-verdict :is(.vs,.vs>span,.tag,.tag.ahead>span){margin:0;font-size:16px}
${T} #trial-verdict :is(.tag.ahead,.vs){display:flex;align-items:baseline;gap:10px}
${T} #trial-verdict .vs span::before{content:"PB";margin-right:6px;font-size:13px}
${T} #trial-results .actions{gap:var(--t-s2)}
${T} #trial-results .actions .item{flex-direction:row;align-items:center;justify-content:flex-start;gap:var(--t-s2);font-size:15px;padding:0 var(--t-s3)}
${T} #trial-results .actions .item .ico{position:static;font-size:20px}
${T} #trial-results .actions .item.big{font-size:18px}
${T} #trial-results:not(.expanded) #trial-details{grid-column:auto}
${T} #trial-results .actions .item:active{color:var(--t-onfg);background:var(--t-on)}
${T} #trial-results .actions .item:active .ico{color:var(--t-onicon)}
${T} #trial-name{font-size:18px}
${T} #trial-send{font-size:15px}
${T} #trial-results #trial-table>div{display:grid;grid-template-columns:24px 1fr auto auto;align-items:center;gap:var(--t-s2)}
${T} #trial-results #trial-table em:not(:empty){min-width:58px;text-align:right}
${T} #trial-results #trial-table :is(span,.chip,em),${T} #trial-results .facts :is(span,b,small){font-size:15px}
${T} #trial-results #trial-table b{font-size:21px}
${T} #trial-results.expanded .facts{${panel};padding:var(--t-s3) var(--t-s5)}
${T} #trial-results.expanded .facts>div{gap:var(--t-s1)}
${T} #trial-board{padding:var(--t-s1) var(--t-s3)}
${T} .board li{height:44px;grid-template-columns:22px minmax(0,1fr) auto 16px;gap:var(--t-s2);font:600 16px/1 var(--t-ui)}
${T} .board:has(.ghosted) li{grid-template-columns:22px minmax(0,1fr) auto 16px 44px}
${T} .board li .race{padding:0;min-height:44px;clip-path:none}
${T} .board li.gap{height:var(--t-s2)}
${T} .board li.me b::before{left:-8px}
${T} .board li.status{font-size:16px}
@media(orientation:landscape) and (min-width:720px){
 ${T} #trial-board{position:absolute;inset:calc(14px + env(safe-area-inset-top)) calc(18px + env(safe-area-inset-right)) auto auto;
  width:min(44vw,380px);max-height:calc(100% - 28px - env(safe-area-inset-top) - env(safe-area-inset-bottom));overflow-y:auto;scrollbar-width:none}
}
`;

// Focus and press change colour only (the owner: no movement anywhere).
const still=`
${S} :is(${LISTS},#trial-results) :is(.item,.act,.back,.tile){transform:none!important;scale:none;translate:none}
${S} :is(${LISTS},#trial-results) :is(.item,.act,.back):active{transform:none!important}
@media (prefers-reduced-motion:reduce){${S} :is(${LISTS},#trial-results) :is(.item,.act,.back){transition:none!important}}
`;

export const tilesScreensCss=shared+controls+runs+credits+board+results+phone+still;
