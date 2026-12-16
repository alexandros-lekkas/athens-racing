// Tiles on the other screens (results, leaderboard, runs, credits, controls,
// overlays; the multiplayer room styles itself in Tools/rooms.js), from the tokens in Tools/interface.js.
// One language: the title top left, content on one tinted rounded panel, list
// rows split by a hairline, actions as tiles, one coloured focus; nothing moves.
// Numerals in --t-num. No slants, no italic condensed. Desktop placement under
// html:not([data-touch]); the phone keeps its flow and takes only the tokens.
// Selectors repeat #trial to outrank trial.js, scoreboard.js and rooms.js
// (whose <style> comes later in the document).
const S='#trial#trial#trial';
const D='html:not([data-touch]) #trial#trial#trial';
const T='html[data-touch] #trial#trial#trial';
const LISTS=':is(#trial-rooms,#trial-keys-screen,#trial-runs,#trial-board-screen,#trial-credits)';
const PANELS=':is(#trial-keys,#trial-history,#trial-credit-list,#trial-board-list,#trial-board)';
const panel='background:var(--t-panel);-webkit-backdrop-filter:var(--t-panel-filter);backdrop-filter:var(--t-panel-filter);box-shadow:var(--t-tb);border-radius:var(--t-r)';
const NUM='font-family:var(--t-num);font-weight:var(--t-numw);font-style:normal;letter-spacing:0';
// The disc alone takes the metal colour. Cut the A out with a mask.
const notch=(n,r0,r1)=>Array.from({length:n*2},(_,i)=>{const a=(i+.5)*Math.PI/n,r=i%2?r0:r1;return (50+r*Math.sin(a)).toFixed(1)+','+(50-r*Math.cos(a)).toFixed(1);}).join(' ');
const MEDAL=`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><mask id='m'><rect width='100' height='100' fill='#fff'/><g transform='translate(26.5 25) scale(.76)'><path d='M27.5 9H40.5L53 55H41.2L34.4 22.4L20.2 55H8Z'/><path d='M17 37.6L46.2 32.4L47.9 40.4L14 46.4Z'/></g></mask><polygon points='${notch(16,44,49)}' mask='url(#m)'/></svg>`)}")`;
const glyph=`-webkit-mask:${MEDAL} center/contain no-repeat;mask:${MEDAL} center/contain no-repeat;clip-path:none;filter:none;animation:none;overflow:visible`;
// The left column every list screen shares: x, the panel's top, and its width.
const X='4.8rem',TOP='11.4rem';

const shared=`
/* ---- List screens: no slanted glass, the title and one panel ---- */
${S} ${LISTS}{background:var(--t-scrim2);font-family:var(--t-ui);text-transform:none}
${S} ${LISTS}::before,${S} ${LISTS}::after{content:none;display:none}
${S} ${LISTS} .headbar .blk{display:none}
${S} ${PANELS}{margin:0;${panel};clip-path:none;font-family:var(--t-ui);font-style:normal;text-transform:none;animation:none}
${S} :where(${PANELS})>*{background:none;clip-path:none;box-shadow:none;border:0;font-style:normal}
${S} ${LISTS} h2{text-shadow:0 .12rem .65rem #0009}
${D} ${LISTS} .headbar{left:${X};top:4.32rem}
${D} ${LISTS} ${PANELS}{position:absolute;left:${X};top:${TOP}}

/* Red is the accent; better and worse take the muted semantic pair (no purple:
   a best sector is good); a medal's metal colours its disc only, its name stays white. */
${S} :is(#trial-results,#trial-runs,#trial-keys-screen,#trial-board-screen){--purple:var(--t-good);--ahead:var(--t-good);--behind:var(--t-bad)}
${S} :is(#trial-verdict,#trial-history,#trial-results .facts) .author{--m:var(--t-author)}
${S} :is(#trial-verdict,#trial-history,#trial-results .facts) .gold{--m:var(--t-gold)}
${S} :is(#trial-verdict,#trial-history,#trial-results .facts) .silver{--m:var(--t-silver)}
${S} :is(#trial-verdict,#trial-history,#trial-results .facts) .bronze{--m:var(--t-bronze)}
${S} :is(#trial-verdict,#trial-results .facts) .medal{color:var(--t-tfg)}
${S} :is(#trial-verdict .medal i,#trial-results .facts .medal i,#trial-history .mb){${glyph};background:var(--m,var(--t-tfg))}
${S} #trial-history .mb{display:inline-block;flex:none;width:1em;height:1em;font-size:2rem}
${S} :is(#trial-verdict .medal i,#trial-results .facts .medal i,#trial-history .mb)>*{display:none}
${S} :is(#trial-verdict .medal i,#trial-results .facts .medal i,#trial-history .mb)::before,${S} :is(#trial-verdict .medal i,#trial-results .facts .medal i,#trial-history .mb)::after{content:none;display:none}

/* Back and the other plates: tiles; focus takes the colour, nothing moves. */
${S} :is(.back,#trial-runs .act,#trial-device){clip-path:none;border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);
 font:var(--t-tf);font-size:calc(var(--t-tsz)*.72);letter-spacing:var(--t-tls);text-transform:var(--t-case);font-style:normal;text-shadow:none;
 transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease)}
${S} :is(.back,#trial-runs .act,#trial-device):is(:focus,:focus-within){background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh);clip-path:none;border-radius:var(--t-r)}
${S} :is(.back,#trial-runs .act) .ico{color:var(--t-icon)}
${S} :is(.back,#trial-runs .act):is(:focus,:focus-within) :is(.ico,.num){color:var(--t-onicon)}
${S} .back .pb{gap:1rem}
/* The list screens use interface.js's footer prompt. Rooms has its own Back nav. */
${D} #trial-rooms .room-body>.tower:has(#peer-close){display:none}
`;

const controls=`
/* ---- Controls: the bindings on the panel, the device switch a tile beside the title ---- */
${S} #trial-keys{width:60rem;padding:1rem 2.4rem;row-gap:0;font:600 1.8rem/1 var(--t-ui)}
${S} #trial-keys>*{height:3.6rem;font:600 1.8rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:none;box-shadow:inset 0 1px var(--t-line)}
${S} #trial-keys>:nth-child(-n+3){box-shadow:none}
${S} #trial-keys span{padding:0;color:rgba(255,255,255,.62)}
${S} #trial-keys kbd{padding:0 0 0 1.4rem;font:700 1.8rem/1 var(--t-ui);color:var(--t-tfg);text-transform:var(--t-kcase)}
${S} #trial-keys[data-device=keys] :is(.pair+kbd,.second+kbd){padding:0}
${S} #trial-keys[data-device=keys] .second{padding-left:1.4rem}
${S} #trial-keys :is(em,time){${NUM};font-size:.9em;color:rgba(255,255,255,.5)}
${S} #trial-keys time{color:rgba(255,255,255,.62)}
${S} #trial-keys .key{width:2.7rem;height:2.7rem;font-size:1.4rem}
${S} #trial-device{gap:1rem;justify-content:space-between;padding:0 1.2rem}
${S} #trial-device svg{width:2rem;height:2rem;color:var(--t-icon)}
${S} #trial-device:focus svg{color:var(--t-onicon)}
${D} #trial-device{position:absolute;right:auto;left:calc(${X} + 60rem - 26rem);top:3.84rem;width:26rem;height:5.2rem}
${S} #trial-rules{background:none;clip-path:none;box-shadow:none;padding:0;margin:0;color:rgba(255,255,255,.8);text-shadow:0 .1rem .4rem #000;font:500 1.4rem/1.3 var(--t-ui);letter-spacing:var(--t-uls);text-transform:none;white-space:normal}
${S} #trial-rules .limit{display:none}
${S} #trial-rules::before{content:none;display:none}
${S} #trial-rules .fees{font-weight:600;color:inherit;border:0;margin:0;padding:0}
${D} #trial-rules{position:absolute;left:${X};bottom:7.2rem;top:auto;width:auto;height:4.8rem;display:flex;align-items:center}
`;

const runs=`
/* ---- Runs: the history as rows, the time and sectors in numerals ---- */
${S} #trial-runs{--run-pitch:3.55rem;--run-end:calc(${TOP} + 5rem + var(--records,0)*var(--run-pitch))}
${S} #trial-history{padding:1rem 2.4rem;row-gap:0;font:600 2rem/1 var(--t-ui)}
${S} #trial-history>span{height:var(--run-pitch);padding:0 0 0 2.4rem;justify-content:flex-end;color:var(--t-tfg);${NUM};font-size:2rem;min-width:0;box-shadow:inset 0 1px var(--t-line)}
${S} #trial-history>span:nth-child(8n+1){padding-left:0;justify-content:flex-start;font:500 1.6rem/1 var(--t-ui);color:rgba(255,255,255,.62)}
${S} #trial-history>span:nth-child(8n+2){gap:.8rem;min-width:13rem;font-size:2.3rem}
${S} #trial-history>span:nth-child(8n){padding-right:0;justify-content:flex-start;color:rgba(255,255,255,.62)}
${S} #trial-history>span.head{height:3rem;box-shadow:none;background:none!important;font:600 1.4rem/1 var(--t-ui)!important;letter-spacing:var(--t-uls);text-transform:var(--t-kcase);color:rgba(255,255,255,.5)!important}
${S} #trial-history>span:only-child{padding:0;font:500 1.8rem/1 var(--t-ui);color:rgba(255,255,255,.62);box-shadow:none}
${S} #trial-history>span.best{color:var(--t-good);text-shadow:none;font-weight:var(--t-numw)}
${S} #trial-history>.void{color:rgba(255,255,255,.45)!important}
${S} #trial-history>span.purple{color:var(--t-good)}
${S} #trial-history .ic{color:inherit}
${S} #trial-history>span:nth-child(8n) .ic{font-size:2rem}
${S} #trial-history .item{height:2.9rem;padding:0 .8rem;margin-right:-.8rem;gap:.7rem;border-radius:calc(var(--t-r)*.5);color:inherit;font:inherit;background:none;box-shadow:none}
${S} #trial-history .item:focus{background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} #trial-runs .acts{background:none;clip-path:none;box-shadow:none;gap:1.2rem}
${S} #trial-runs .act{height:4.8rem;padding:0 1.8rem;gap:1rem}
${S} #trial-runs .num{margin-left:.8rem;${NUM};font-size:1em;color:inherit}
${D} #trial-runs .acts{left:${X};top:calc(var(--run-end) + 1.6rem);bottom:auto}
`;

const credits=`
/* ---- Credits: name and line, a hairline between ---- */
${S} #trial-credit-list{width:92rem;padding:.4rem 2.4rem;row-gap:0;grid-template-columns:15rem 1fr}
${S} #trial-credit-list>*{padding:.84rem 0;box-shadow:inset 0 1px var(--t-line)}
${S} #trial-credit-list>:nth-child(-n+2){box-shadow:none}
${S} #trial-credit-list dt{display:block;font:700 1.5rem/1.3 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase);color:var(--t-tfg)}
${S} #trial-credit-list dd{font:400 1.45rem/1.3 var(--t-ui);color:rgba(255,255,255,.72)}
${S} #trial-credit-list .link{font:600 1.45rem/1.3 var(--t-ui);color:var(--t-accent);letter-spacing:0}
`;

const board=`
/* ---- Leaderboard (its screen and the list on the results) ---- */
${S} .board{font:600 1.9rem/1 var(--t-ui);text-transform:none}
${S} ${PANELS}.board{padding:.6rem 2.4rem}
${S} .board li{height:3.6rem;margin:0;padding:0;gap:1.2rem;grid-template-columns:3.6rem minmax(0,1fr) auto 2.4rem;background:none;color:var(--t-tfg);box-shadow:inset 0 1px var(--t-line)}
${S} .board:has(.ghosted) li{grid-template-columns:3.6rem minmax(0,1fr) auto 2.4rem 3.4rem}
${S} .board li .race{background:none;color:var(--t-tfg);border-radius:var(--t-kr)}
${S} .board li .race:focus{background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} .board li:first-child,${S} .board li.gap+li{box-shadow:none}
${S} .board li b{background:none;color:rgba(255,255,255,.55);${NUM};place-items:center start}
${S} .board li em{${NUM};color:var(--t-tfg)}
${S} .board li i{color:rgba(255,255,255,.45);font-size:1.6rem}
${S} .board li.me{background:none}
${S} .board li.me :is(b,span,em){color:white}
${S} .board li.me b{position:relative}
${S} .board li.me b::before{content:"";position:absolute;inset:18% auto 18% -1.3rem;width:max(3px,.32rem);background:var(--t-accent);border-radius:var(--t-kr)}
${S} .board li.me i{color:var(--t-accent)}
${S} .board li.gap{height:1.2rem;box-shadow:none}
${S} #trial-board-list:empty{display:none}
/* Keyboard focus uses preventScroll. Fit all 20 ranks above the prompts. */
${D} #trial-board-list:not(:empty){display:flex;flex-direction:column;width:58rem;font-size:2rem;max-height:calc(100% - ${TOP} - 8.8rem)}
${D} #trial-board-list li{min-height:0}
${D} #trial-board-list:has(li:nth-child(15)){font-size:1.7rem}
`;

const results=`
/* ---- Results: the time top left on a panel, the verdict under it, the actions a row of tiles ---- */
${S} #trial-results{background:var(--t-scrim2);font-family:var(--t-ui);text-transform:none}
${D} #trial-results{--action-top:27rem}
${S} #trial-results .bar{${panel};clip-path:none;-webkit-mask-image:none;mask-image:none;animation:none}
${S} #trial-results .bar::before,${S} #trial-results .bar::after{content:none;display:none}
${D} #trial-results .bar{inset:auto;left:${X};top:4.32rem;width:max-content;max-width:70rem;height:auto;padding:1.6rem 2.4rem 2rem;gap:1rem}
${S} #trial-results.expanded .bar,${S} #trial-verdict:empty{display:none}
${S} #trial-verdict :is(.tag,.medal,.medal i){animation:none}
${S} #trial-time{font:var(--t-numw) 9.6rem/1 var(--t-num);font-style:normal;letter-spacing:-.02em}
${S} #trial-time.record::before{text-shadow:none;color:var(--t-tfg)}
${S} #trial-verdict{width:auto;gap:1rem 2.4rem}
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
${S} #trial-verdict .medal{font:700 2.4rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase);font-style:normal;filter:none}
${S} #trial-verdict .medal i{width:3.2rem;height:3.2rem;font-size:3.2rem}
${S} #trial-verdict .chips,${S} #trial-verdict .chips>span,${S} #trial-verdict .chips>span>span,${S} #trial-verdict .chips>.muted{font:500 1.7rem/1 var(--t-ui);font-style:normal;letter-spacing:0;text-transform:none}
${S} #trial-verdict .chips>span{${NUM};font-size:2rem}
${S} #trial-verdict .chips>.muted{color:rgba(255,255,255,.55)}

/* Actions: Retry is the primary tile; every tile has its icon. */
${S} #trial-results .actions{background:none;clip-path:none;box-shadow:none;gap:1.2rem;width:auto}
${D} #trial-results .actions{left:${X};top:var(--action-top);height:9.6rem;align-items:flex-end!important}
${D} #trial-results .actions .item{align-self:flex-end;margin:0!important}
${S} #trial-results .actions .item{flex:none;position:relative;flex-direction:column;align-items:flex-start;justify-content:flex-end;gap:0;margin:0;
 border-radius:var(--t-r);clip-path:none;background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);text-shadow:none;
 font:var(--t-tf);font-size:calc(var(--t-tsz)*.8);letter-spacing:var(--t-tls);text-transform:var(--t-case);font-style:normal;
 transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${S} #trial-results .actions .item::before,${S} #trial-results .actions .item::after{content:none;display:none}
${S} #trial-results .actions .item .ico{display:block;position:absolute;width:auto;margin:0;color:var(--t-icon);transition:color var(--t-d) var(--t-ease)}
${S} #trial-results .actions .item:nth-child(2) .ico{color:var(--t-i2)}
${S} #trial-results .actions .item:nth-child(3) .ico{color:var(--t-i3)}
${S} #trial-results .actions .item:nth-child(4) .ico{color:var(--t-i4)}
${S} #trial-results .actions .item:is(:focus,:focus-within){background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} #trial-results .actions .item:is(:focus,:focus-within) .ico{color:var(--t-onicon)}
${D} #trial-results .actions .item{width:14.4rem;height:8.4rem;padding:1.2rem 1.44rem}
${D} #trial-results .actions .item.big{width:20.4rem;height:9.6rem;font-size:var(--t-tsz)}
${D} #trial-results .actions .item .ico{top:1.2rem;left:1.44rem;font-size:2.64rem}
${D} #trial-results .actions .item.big .ico{font-size:3.24rem}
/* Details has no shared footer. Its own Back action stays clickable at the foot. */
${D} #trial-results.expanded .actions{top:auto;left:calc(${X} - 1.4rem);bottom:3.12rem;height:auto;width:auto}
${D} #trial-results.expanded #trial-details{flex-direction:row;align-items:center;gap:.9rem;width:auto;height:4.3rem;padding:.7rem 1.4rem;${panel};font:600 1.62rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-shadow:none}
${D} #trial-results.expanded #trial-details .ico{position:static;display:grid;place-items:center;font-size:1.9rem;color:var(--t-icon);width:3rem;height:2.9rem;border-radius:var(--t-kr);background:var(--t-kbg);box-shadow:var(--t-kb)}

/* One timing sheet for the sectors, including S4. Penalties follow in normal flow. */
${D} #trial-results.expanded{display:flex;flex-direction:column;align-items:flex-start;gap:1.2rem;padding:4.32rem ${X}}
${D} #trial-results.expanded :is(#trial-table,.facts){position:static}
${S} #trial-table:not(:empty){${panel};padding:.6rem 2.4rem;gap:0}
${S} #trial-table>div{padding:1.2rem 0;clip-path:none}
${S} #trial-table>div+div{box-shadow:inset 0 1px var(--t-line)}
${D} #trial-results #trial-table>div{grid-template-columns:4rem 15rem 13rem auto;column-gap:1.2rem}
${S} #trial-results #trial-table span{font:600 1.8rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-case);color:var(--t-tfg)}
${D} #trial-table:has(em:not(:empty)) em{min-width:9rem}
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
${D} #trial-results.expanded .facts{gap:1.2rem}
${D} #trial-results.expanded .facts:has(#trial-walls-pen:not(:empty),#trial-recovery-box:not([hidden])){${panel};padding:1.4rem 2.4rem}
${D} #trial-results.expanded :is(#trial-board,#trial-post){top:4.32rem;left:auto;right:${X}}

/* The name for the board: a field and a Post tile, under the actions. */
${S} #trial-post .item{clip-path:none;border-radius:calc(var(--t-r)*.72);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);
 transition:background var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${S} #trial-name{font:600 2rem/1 var(--t-ui);font-style:normal;color:var(--t-tfg);letter-spacing:0}
${S} #trial-name::placeholder{color:rgba(255,255,255,.45)}
${S} #trial-name-box:focus-within{background:var(--t-on);box-shadow:var(--t-onb),var(--t-onsh)}
${S} #trial-name-box:focus-within #trial-name{color:var(--t-onfg);caret-color:currentColor}
${S} #trial-name:focus::placeholder{color:var(--t-onfg)}
${S} #trial-name-box.bad{box-shadow:inset 0 0 0 .2rem var(--t-accent)}
${S} #trial-send{gap:.9rem;font:var(--t-tf);font-size:calc(var(--t-tsz)*.72);letter-spacing:var(--t-tls);text-transform:var(--t-case);font-style:normal}
${S} #trial-send .ic{color:var(--t-icon)}
${S} #trial-send:focus{background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} #trial-send:focus .ic{color:var(--t-onicon)}
${S} #trial-send[aria-disabled=true]{opacity:.5}
${D} #trial-post{left:${X};top:calc(var(--action-top) + 11.4rem);gap:1.2rem}
${D} #trial-post .item{height:4.8rem}
${D} #trial-name-box{width:26rem;padding:0 1.8rem}
${D} #trial-send{padding:0 1.8rem}
${D} #trial-board{left:${X};top:calc(var(--action-top) + 11.4rem);width:46rem;font-size:1.8rem;max-height:calc(100% - var(--action-top) - 12rem);overflow-y:auto}
${D} #trial-board li:not(.gap){height:2.9rem}
`;


// Phone: the existing flow; colours, radii and type from the tokens.
const phone=`
${T} ${LISTS}::before{content:none;display:none}
${T} :is(#trial-results,${LISTS}){font-family:var(--t-ui)}
${T} :is(#trial-results,${LISTS}) :is(h2,.act,.actions .item,#trial-post .item,#trial-device,.board li,#trial-history>span,#trial-credit-list>*,#trial-keys>*,#trial-verdict *,#trial-table *,.facts *){font-style:normal}
${T} :is(.back,.act,#trial-results .actions .item,#trial-post .item,#trial-device){clip-path:none;border-radius:calc(var(--t-r)*.8);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);font-family:var(--t-ui);text-transform:var(--t-case);letter-spacing:var(--t-tls)}
${T} #trial-results .actions .item.big,${T} :is(.back,.act,#trial-results .actions .item):active{background:var(--t-on);color:var(--t-onfg)}
${T} #trial-results .actions .item.big .ico{color:var(--t-onicon)}
${T} #trial-results .bar{padding:12px 16px;border-radius:6px}
${T} #trial-results .actions .item{flex-direction:row;align-items:center;justify-content:flex-start;gap:8px;font-size:14px}
${T} #trial-results .actions .item .ico{position:static;font-size:20px}
${T} #trial-results .actions .item.big{font-size:18px}
${T} #trial-results:has(#trial-post :focus) .actions .item.big{background:var(--t-tile);color:var(--t-tfg)}
${T} #trial-results:has(#trial-post :focus) .actions .item.big .ico{color:var(--t-icon)}
${T} #trial-results #trial-post .item:focus-within{background:var(--t-on);box-shadow:var(--t-onb),var(--t-onsh)}
${T} #trial-name{font-size:18px}
${T} #trial-send{font-size:15px}
${T} #trial-time::before{font-family:var(--t-num);font-style:normal}
${T} :is(#trial-time,.board em,.board b,#trial-history>span,#trial-table b,.facts b){font-family:var(--t-num);font-style:normal}
${T} ${PANELS}{clip-path:none;border-radius:calc(var(--t-r)*.8)}
${T} :where(${PANELS})>*{background:none;clip-path:none;box-shadow:inset 0 1px var(--t-line)}
${T} .board li b{background:none;color:rgba(255,255,255,.55)}
${T} .board li.me{background:none}
${T} #trial-history>span.best{color:var(--t-good)}
`;

// Focus and press change colour only (the owner: no movement anywhere).
const still=`
${S} :is(${LISTS},#trial-results) :is(.item,.act,.back,.tile){transform:none!important;scale:none;translate:none}
${S} :is(${LISTS},#trial-results) :is(.item,.act,.back):active{transform:none!important}
@media (prefers-reduced-motion:reduce){${S} :is(${LISTS},#trial-results) :is(.item,.act,.back){transition:none!important}}
`;

export const tilesScreensCss=shared+controls+runs+credits+board+results+phone+still;
