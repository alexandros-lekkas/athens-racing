// The mode-select screen (lane "modes"): one screen listing every way to
// drive, opened from the title's Modes word. Tools/trial.js owns the screen
// machinery (focus, the prompt bar, keyboard, pad and touch); a design here
// only supplies markup, styles and how an entry is drawn.
//
// Contract, shared by every design:
//   modeSelect(kit) -> {html, css, touchCss, render(entries, current)}
//   kit: {icon(name), ico(name), head(art, titleHtml), back (the Back prompt
//         markup), GO (the A-button chip), word(id, art, label) (a tower slab
//         button with the id trial-<id>), formatTime(seconds), shortTime(seconds),
//         medalDisc(tier) (an inline medal disc), touch (phone layout)}
//   html: the inside of <div class="screen" id="trial-modes">. Every
//         selectable entry is a <button class="item" data-run="<run id>">; the
//         Back control is <button class="item" id="trial-modes-back">. Up/Down
//         and Left/Right move focus through the .item buttons in DOM order; A,
//         Enter, a click or a tap selects; B, Esc or Back leaves.
//   render(entries, current) fills the entries in, every time the screen opens.
//   entries: [{id, kind:'full'|'stage'|'daily'|'reverse'|'drift', name,
//              stage (1-4 for stages), km, best (seconds or null),
//              medal ({id,name} won by the best, or null), next ({id,name,time}
//              the next medal to reach, or null), note (short extra, e.g. the
//              daily's light), soon (true: shown but not selectable yet)}]
//   current: the id of the run the title will start.
// Choosing an entry starts that run at once (Tools/trial.js).
// Desktop sizes are rem (one rem is 1/120 of the window width); `touchCss`
// is the phone layer (px, unlayered, Tools/trial.js touchCss conventions).
//
// Design "course strip". The full run is one long slab; the four stages sit
// beneath it as equal cards in road order, and the slab's foot is a route bar
// cut into four at exactly the cards' seams, so the stages visibly tile the
// course. Every edge and seam lies on the game's one 10 degree diagonal,
// continued from row to row. The daily, reverse and drift runs are a lower,
// smaller row. A route segment and a card's foot are lit white for the run the
// title will start and red for the focused one. A best shows its medal and
// time; with no best, the next medal's disc and time stand in, in grey.
//
// Left/Right: Tools/trial.js horizontalInput moves focus only for `.acts .act`
// items on this screen, so the list is an `.acts` and each entry an `.act`
// (their generic styles are overridden below). A `ui==='modes'` case there
// would let this drop the classes.
const K=Math.tan(10*Math.PI/180);
const rem=v=>+v.toFixed(3)+'rem';
// Rows, in rem from the top of the strip: y, height. The top edges all run
// `TOP` long; the strip's top-left corner is `LEFT` from the screen's left.
const TOP=58,LEFT=56,Y0=12.6,GAP=.5,ROUTE=.8;
const ROW={full:{y:0,h:10},stages:{y:10.6,h:13},more:{y:25,h:6.6},back:{y:33,h:4.8}};
// A row's box sits on the left diagonal; its parallelogram top edge is TOP.
const box=r=>({left:-K*(r.y+r.h),width:TOP+K*r.h});
// n equal parallelograms across a row with GAP between them along the row.
const cells=(r,n)=>{const c=GAP-K*r.h,w=(box(r).width-(n-1)*c)/n;return {w,c};};
// Lines inside a slab keep a constant inset from its slanted left edge.
const inset=(h,y,pad)=>rem((h-y)*K+pad);

export function modeSelect(kit){
  const {head,back,formatTime,shortTime,medalDisc}=kit;
  const html=`${head('flag','<h2>Modes</h2>')}<div class="mx acts" id="trial-mode-list"></div>`;

  const row=(r,extra='')=>`top:${rem(r.y)};left:${rem(box(r).left)};width:${rem(box(r).width)};height:${rem(r.h)};--h:${rem(r.h)};${extra}`;
  const S=cells(ROW.stages,4),M=cells(ROW.more,3);
  // Route segments at the slab's foot share the cards' seams: same step, the
  // width shortened by the difference in height along the diagonal.
  const segW=S.w-(ROW.stages.h-ROUTE)*K,segM=S.w+S.c-segW;
  const lit=Array.from({length:6},(_,i)=>`#trial #trial-modes .mx:has(.mx-stages>:nth-child(${i+1}):focus) .mx-seg:nth-child(${i+1})`).join(',');
  const css=`
#trial #trial-modes,body[data-trial=menu] #trial #trial-modes{left:0;
 background:linear-gradient(270deg,#050a12f0 0,#060c16cc 40%,#060c1600 70%),linear-gradient(180deg,#040912a0,transparent 22%)}
#trial #trial-modes .headbar{left:${rem(LEFT-10.1)};top:3.6rem}
#trial #trial-modes .mx{position:absolute;left:${rem(LEFT)};top:${rem(Y0)};width:0;height:0;margin:0;padding:0;display:block;background:none;clip-path:none;box-shadow:none}
#trial #trial-modes .mx-row{position:absolute;display:flex}
#trial #trial-modes .mx-card.mx-full{position:absolute;${row(ROW.full)}}
#trial #trial-modes .mx-stages{${row(ROW.stages)}}
#trial #trial-modes .mx-more{${row(ROW.more)}}
#trial #trial-modes .mx-card{--lean:calc(var(--h)*var(--k));position:relative;display:block;flex:none;height:var(--h);margin:0;padding:0;border-radius:0;
 font:inherit;color:var(--soft);text-align:left;transform:none;transition:none;animation:mx-in .2s var(--out) both;
 background:linear-gradient(162deg,#2c3f55d6,#0c1521e8 58%,#0a121cdb);box-shadow:inset 0 .13rem #d3ecff4d;
 clip-path:polygon(var(--lean) 0,100% 0,calc(100% - var(--lean)) 100%,0 100%)}
#trial #trial-modes .mx-stages .mx-card{--h:${rem(ROW.stages.h)};width:${rem(S.w)}}
#trial #trial-modes .mx-more .mx-card{--h:${rem(ROW.more.h)};width:${rem(M.w)}}
#trial #trial-modes .mx-stages .mx-card+.mx-card{margin-left:${rem(S.c)}}
#trial #trial-modes .mx-more .mx-card+.mx-card{margin-left:${rem(M.c)}}
#trial #trial-modes .mx-stages .mx-card:nth-child(2){animation-delay:.02s}
#trial #trial-modes .mx-stages .mx-card:nth-child(3){animation-delay:.04s}
#trial #trial-modes .mx-stages .mx-card:nth-child(4){animation-delay:.06s}
#trial #trial-modes .mx-more .mx-card{animation-delay:.08s}
@keyframes mx-in{from{transform:translateX(-1.2rem);opacity:.6}to{transform:none;opacity:1}}
#trial #trial-modes .mx-card>*{position:absolute;white-space:nowrap}
/* Names, lengths and records: condensed italic, set off the slanted edge. */
#trial #trial-modes .mx-name{font:italic 900 2.9rem/1 var(--display);letter-spacing:.005em;color:inherit}
#trial #trial-modes .mx-km{font:600 1.95rem/1 var(--display);letter-spacing:.04em;color:#93a3b5}
#trial #trial-modes .mx-rec{display:flex;align-items:center;gap:.75rem;font:italic 800 2.8rem/1 var(--display);letter-spacing:0;color:#fff}
#trial #trial-modes .mx-rec .mdi{font-size:2.55rem}
#trial #trial-modes .mx-rec.next b{font-weight:700;color:#8796a8}
#trial #trial-modes .mx-ring{display:block;width:2.55rem;height:2.55rem;border:.2rem solid #8796a866;border-radius:50%}
#trial #trial-modes .mx-rec small{margin-left:.5rem;font:600 1.9rem/1 var(--display);color:#93a3b5}
#trial #trial-modes .mx-stages .mx-name{top:2.1rem;left:${inset(ROW.stages.h,3.5,1.6)}}
#trial #trial-modes .mx-stages .mx-km{top:5.55rem;left:${inset(ROW.stages.h,6.5,1.6)}}
#trial #trial-modes .mx-stages .mx-rec{top:8.2rem;left:${inset(ROW.stages.h,9.7,1.6)}}
#trial #trial-modes .mx-full .mx-name{top:2.3rem;left:${inset(ROW.full.h,4.6,1.6)};display:flex;align-items:baseline;gap:1.6rem;font-size:4.7rem}
#trial #trial-modes .mx-full .mx-name .mx-km{position:static;font-style:normal}
#trial #trial-modes .mx-full .mx-rec{top:2.75rem;right:${inset(4.4,0,2.6)};font-size:4.3rem;gap:1rem}
#trial #trial-modes .mx-full .mx-rec .mdi,#trial #trial-modes .mx-full .mx-ring{font-size:3.3rem;width:3.3rem;height:3.3rem}
#trial #trial-modes .mx-full .mx-rec small{font-size:2.3rem}
#trial #trial-modes .mx-more .mx-name{top:1.35rem;left:${inset(ROW.more.h,2.6,1.6)};font-size:2.6rem}
#trial #trial-modes .mx-more .mx-km{top:4.25rem;left:${inset(ROW.more.h,5,1.6)};font-size:1.8rem;letter-spacing:.03em}
#trial #trial-modes .mx-more .mx-rec{top:50%;translate:0 -50%;right:${inset(3.3,0,2)};font-size:2.6rem}
#trial #trial-modes .mx-more .mx-rec .mdi,#trial #trial-modes .mx-more .mx-ring{font-size:2.2rem;width:2.2rem;height:2.2rem}
/* The route: the full run's foot in four, a card's foot its own stretch. */
#trial #trial-modes .mx-route{left:0;bottom:0;width:100%;height:${rem(ROUTE)};display:flex}
#trial #trial-modes .mx-seg{--lean:${rem(ROUTE*K)};flex:none;width:${rem(segW)};height:100%;background:#9db7d040;
 clip-path:polygon(var(--lean) 0,100% 0,calc(100% - var(--lean)) 100%,0 100%)}
#trial #trial-modes .mx-seg+.mx-seg{margin-left:${rem(segM)}}
#trial #trial-modes .mx-foot{left:0;right:0;bottom:0;height:.5rem;background:#9db7d026}
#trial #trial-modes .mx-seg.on,#trial #trial-modes .on>.mx-foot{background:#fff}
#trial #trial-modes .mx-full:focus .mx-seg,${lit},#trial #trial-modes .mx-card:focus>.mx-foot{background:var(--accent)}
/* Focus: brighter glass and a red foot, as on the title. */
#trial #trial-modes .mx-card:focus{color:#fff;background:linear-gradient(162deg,#4c6b8ef2,#1b2f46f2 55%,#13243af0);box-shadow:inset 0 .15rem #e2f2ffa6,inset 0 -.2rem #02081352}
#trial #trial-modes .mx-card:focus .mx-km{color:#c9d6e4}
#trial #trial-modes .mx-card:focus .mx-rec.next b{color:#b6c3d2}
#trial #trial-modes .mx-card:focus::after{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 30%,#fff3,transparent 65%);animation:glint .44s ease-out both;pointer-events:none}
#trial #trial-modes .mx-card:focus::before{display:none}
/* Coming: flat, hatched and grey; not a button until it exists. */
#trial #trial-modes .mx-card.soon{color:#8592a1;box-shadow:inset 0 .1rem #d3ecff1f;
 background:repeating-linear-gradient(100deg,#ffffff0a 0 .14rem,transparent .14rem .7rem),#0a121ca6}
#trial #trial-modes .mx-card.soon .mx-km{color:#6d7988}
#trial #trial-modes .mx-soon{top:50%;translate:0 -50%;right:${inset(3.3,0,2.2)};font:600 1.9rem/1 var(--display);letter-spacing:.06em;color:#7c8897}
/* Back: a small plate on the same diagonal. */
#trial #trial-modes .mx-back{position:absolute;${row(ROW.back,'width:17rem;')}display:flex;align-items:center;padding:0 0 0 ${inset(ROW.back.h,2.4,1.6)};
 font:italic 800 2.6rem/1 var(--display);color:#e3edf8;background:#0a121cc4;box-shadow:inset 0 .1rem #d3ecff33}
#trial #trial-modes .mx-back .pb{gap:1.2rem}
#trial #trial-modes .mx-back:focus{color:#fff;background:linear-gradient(162deg,#4c6b8ef2,#1b2f46f2)}
#trial #trial-modes .mx-back :is(.key,.cap){background:#d8e3ef;color:var(--ink)}
#trial #trial-modes .mx-back .key[data-button]{background:radial-gradient(ellipse at 44% 0%,#596573 0,#2b333f 38%,#131925 75%);color:#fff}
#trial #trial-modes .mx-back>.mx-foot{position:absolute}
#trial #trial-modes .mx-back:focus>.mx-foot{background:var(--accent)}
`;

  // Phone: the same strip in normal flow, px, the slant kept small.
  const touchCss=`
#trial #trial-modes{gap:8px;background:linear-gradient(100deg,#070b11f2,#070b11d9 70%,#070b11a8)}
#trial-modes .headbar{font:italic 900 26px/1 var(--display)}
#trial-modes .headbar h2{display:block}
#trial-modes .mx{display:grid;gap:6px;width:min(100%,760px);position:static}
#trial-modes .mx-row{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:6px}
#trial-modes .mx-card,#trial-modes .mx-back{position:relative;display:block;padding:9px 12px 10px 16px;min-height:0;background:#141e2bee;color:var(--soft);
 clip-path:polygon(9px 0,100% 0,calc(100% - 9px) 100%,0 100%);touch-action:manipulation;-webkit-tap-highlight-color:transparent}
#trial-modes .mx-card>*{display:block;white-space:nowrap;overflow:hidden;text-overflow:clip}
#trial-modes .mx-name{font:italic 900 19px/1.05 var(--display);color:inherit}
#trial-modes .mx-km{margin-top:2px;font:600 13px/1 var(--display);letter-spacing:.04em;color:#93a3b5}
#trial-modes .mx-rec{display:flex;align-items:center;gap:5px;margin-top:7px;font:italic 800 19px/1 var(--display);color:#fff}
#trial-modes .mx-rec b{display:block}
#trial-modes .mx-rec.next b{font-weight:700;color:#8796a8}
#trial-modes .mx-rec small{display:inline;margin-left:3px;font:600 12px/1 var(--display);color:#93a3b5}
#trial-modes .mx-rec .mdi{display:block;width:16px;height:16px;font-size:16px}
#trial-modes .mx-ring{display:block;width:14px;height:14px;border:2px solid #8796a866;border-radius:50%}
#trial-modes .mx-full{display:grid;grid-template-columns:1fr auto;align-items:center;padding:10px 16px 15px 18px}
#trial-modes .mx-full .mx-name{display:flex;align-items:baseline;gap:9px;font-size:26px}
#trial-modes .mx-full .mx-km{margin:0;font-style:normal}
#trial-modes .mx-full .mx-rec{margin:0;font-size:24px}
#trial-modes .mx-full .mx-rec .mdi{width:20px;height:20px;font-size:20px}
#trial-modes .mx-route{position:absolute;left:0;right:0;bottom:0;height:4px;display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
#trial-modes .mx-seg{display:block;background:#9db7d040}
#trial-modes .mx-foot{position:absolute;left:0;right:0;bottom:0;height:3px;background:#9db7d026}
#trial-modes .mx-seg.on,#trial-modes .on>.mx-foot{background:#fff}
#trial-modes .mx-full:focus .mx-seg,#trial-modes .mx-card:focus>.mx-foot,${lit.replace(/#trial #trial-modes/g,'#trial-modes')}{background:var(--accent)}
#trial-modes .mx-card:focus,#trial-modes .mx-back:focus{color:#fff;background:#2a3f57}
#trial-modes .mx-card:active,#trial-modes .mx-back:active{background:#3c5675}
#trial-modes .mx-more .mx-card{display:grid;grid-template-columns:1fr auto;align-items:center;column-gap:6px;padding:7px 12px 8px 16px}
#trial-modes .mx-more .mx-name{font-size:16px}
#trial-modes .mx-more .mx-km{grid-row:2;font-size:12px}
#trial-modes .mx-more :is(.mx-rec,.mx-soon){grid-row:1/3;grid-column:2;margin:0}
#trial-modes .mx-card.soon{color:#8592a1;background:repeating-linear-gradient(100deg,#ffffff0a 0 2px,transparent 2px 9px),#0a121ca6}
#trial-modes .mx-soon{display:block;font:600 13px/1 var(--display);letter-spacing:.06em;color:#7c8897}
#trial-modes .mx-back{position:sticky;bottom:0;z-index:1;display:flex;align-items:center;width:150px;min-height:42px;padding:0 16px;font:italic 800 19px/1 var(--display);background:#283646}
@media(max-height:420px){#trial-modes .mx-stages .mx-card{padding-top:7px;padding-bottom:8px}#trial-modes .mx-rec{margin-top:5px}}
`;

  const time=e=>e.kind==='drift'?`${Math.round(e.best).toLocaleString('en-US')}<small>pts</small>`:formatTime(e.best);
  // A best with its medal (an empty ring when none is won yet); with no best,
  // the next medal's disc and its time in grey.
  const record=e=>Number.isFinite(e.best)
    ?`<span class="mx-rec best">${e.medal?medalDisc(e.medal):'<i class="mx-ring"></i>'}<b>${time(e)}</b></span>`
    :e.next?`<span class="mx-rec next">${medalDisc(e.next)}<b>${shortTime(e.next.time)}</b></span>`:'';
  const km=e=>Number.isFinite(e.km)?`<span class="mx-km">${e.km.toFixed(1)} km</span>`:'';
  const card=(e,current,cls,inner)=>e.soon
    ?`<div class="mx-card soon ${cls}" data-kind="${e.kind}" aria-disabled="true">${inner}<span class="mx-soon">Soon</span></div>`
    :`<button class="item act mx-card ${cls}${e.id===current?' on':''}" data-run="${e.id}">${inner}${record(e)}<i class="mx-foot"></i></button>`;

  return {html,css,touchCss,render(entries,current,root){
    const full=entries.find(e=>e.kind==='full'),stages=entries.filter(e=>e.kind==='stage').sort((a,b)=>a.stage-b.stage);
    const more=entries.filter(e=>e.kind!=='full'&&e.kind!=='stage');
    const cur=entries.find(e=>e.id===current);
    // The route segments: all four for the full run, one for a stage.
    const segs=stages.map(s=>`<i class="mx-seg${cur?.kind==='full'||s.id===current?' on':''}"></i>`).join('');
    const list=root.querySelector('#trial-mode-list');
    list.innerHTML=(full?`<button class="item act mx-card mx-full${full.id===current?' on':''}" data-run="${full.id}"><span class="mx-name">${full.name}${km(full)}</span>${record(full)}<span class="mx-route">${segs}</span></button>`:'')+
      `<div class="mx-row mx-stages">${stages.map(e=>card(e,current,'',`<span class="mx-name">${e.name}</span>${km(e)}`)).join('')}</div>`+
      (more.length?`<div class="mx-row mx-more">${more.map(e=>card(e,current,'',`<span class="mx-name">${e.name}</span>${e.note?`<span class="mx-km">${e.note}</span>`:''}`)).join('')}</div>`:'')+
      `<button class="item act mx-back" id="trial-modes-back">${back}<i class="mx-foot"></i></button>`;
  }};
}
