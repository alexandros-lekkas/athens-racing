// The mode-select screen (lane "modes"): one screen listing every way to
// drive, opened from the title's Modes tile. Tools/trial.js owns the screen
// machinery (focus, the prompt bar, keyboard, pad and touch); this module
// supplies markup, styles and how an entry is drawn.
//
// Contract:
//   modeSelect(kit) -> {html, css, touchCss, render(entries, current, root)}
//   kit: {icon(name), ico(name), head(art, titleHtml), back (the Back prompt
//         markup), GO (the A-button chip), word(id, art, label), formatTime(seconds),
//         shortTime(seconds), medalDisc(tier) (an inline medal disc), touch (phone layout)}
//   html: the inside of <div class="screen" id="trial-modes">. Every
//         selectable entry is a <button class="item" data-run="<run id>">; the
//         Back tile (touch) is <button class="item" id="trial-modes-back">. Up/Down
//         move focus through the .item buttons in DOM order; A, Enter, a click or
//         a tap opens the run's race setup (#trial-setup, Tools/race-setup.js);
//         B, Esc or Back leaves (from setup: back to the list).
//   render(entries, current) fills the entries in, every time the screen opens.
//   entries: [{id, kind:'full'|'stage'|'daily'|'reverse'|'drift', name,
//              stage (1-4 for stages), km, best (seconds or null), points (drift),
//              medal ({id,name} won by the best, or null), next, note (the
//              daily's stage and light), soon (true: shown but not selectable yet)}]
//   current: the id of the run the title will start.
// Desktop sizes are rem (one rem is 1/120 of the window width); `touchCss`
// is the phone layer (px, unlayered, Tools/trial.js touchCss conventions).
import {setupHtml,setupCss,setupTouchCss} from './race-setup.js';

const S='#trial#trial#trial #trial-modes#trial-modes';
const D='html:not([data-touch]) '+S;
const T='html[data-touch] '+S;

// A stage's mark: the course's four sectors, its own lit (no repeated glyph on the screen).
const sectorMark=n=>`<i class="ico sec"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${
  [0,1,2,3].map(i=>`<rect x="${1.5+i*5.5}" y="${i+1===n?5:8}" width="4" height="${i+1===n?14:8}" rx="1"${i+1===n?'':' opacity=".32"'}/>`).join('')}</svg></i>`;
const ART={full:'flag',daily:'time',reverse:'restart',drift:'driving'};

export function modeSelect(kit){
  const {head,ico,formatTime,medalDisc}=kit;
  const html=`${head('race','<h2>Modes</h2>')}
 <nav class="tower" id="trial-mode-list"></nav>
 ${setupHtml(kit)}`;
  // One entry: its mark, its name, one quiet line under it, and its record on the right.
  const entry=(e,lead)=>{
    const mark=e.kind==='stage'?sectorMark(e.stage):ico(ART[e.kind]??'race');
    const sub=e.kind==='daily'?e.note:e.kind==='drift'?e.note:`${e.km.toFixed(1)} km`;
    const rec=e.best!=null?`<b class="rec">${formatTime(e.best)}${e.medal?medalDisc(e.medal):''}</b>`
      :e.points!=null?`<b class="rec">${Math.round(e.points).toLocaleString('en')}</b>`:'';
    return `<button class="item${e.kind==='full'?' big':''}${lead?' lead':''}" id="trial-run-${e.id}" data-run="${e.id}" data-kind="${e.kind}"${e.soon?' disabled':''}>`+
      `${mark}<span class="lab">${e.name}</span><small class="sub">${sub}</small>${rec}</button>`;
  };
  const css=`
${D}{left:0;right:0;background:var(--t-scrim2);overflow:visible}
${D} .headbar{position:absolute;left:4.8rem;top:4.32rem}
${D} .headbar .blk{display:none}
${D} .tower{position:absolute;left:4.8rem;top:12rem!important;width:44rem;display:flex;flex-direction:column;gap:.5rem;padding:0;margin:0;background:none}
${D} .tower .item{display:grid;grid-template-columns:3.6rem minmax(0,1fr) auto;grid-template-rows:auto auto;align-items:center;column-gap:1.2rem;row-gap:.42rem;
 width:100%;height:5rem;min-height:0;margin:0;padding:0 1.8rem 0 1.5rem;clip-path:none;animation:none}
${D} .tower .item.lead{margin-top:.9rem}
${D} .tower .item.big{height:6.8rem}
${D} .tower .item .ico{position:static;grid-row:1/3;grid-column:1;justify-self:center;font-size:2.3rem;width:auto;margin:0}
${D} .tower .item.big .ico{font-size:2.9rem}
${D} .tower .item .lab,${D} .tower .item:is(:focus,:focus-within) .lab{grid-column:2;grid-row:1;align-self:end;font-size:calc(var(--t-tsz)*.78)}
${D} .tower .item.big .lab,${D} .tower .item.big:is(:focus,:focus-within) .lab{font-size:var(--t-tsz)}
${D} .tower .item .lab{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${D} .tower .item .sub{grid-column:2;grid-row:2;align-self:start;margin:0;font:500 1.5rem/1 var(--t-num);letter-spacing:.04em;text-transform:none;opacity:.6}
${D} .tower .item:is([data-kind=daily],[data-kind=drift]) .sub{font-family:var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase}
${D} .tower .item .rec{grid-column:3;grid-row:1/3;display:flex;align-items:center;gap:.9rem;font:var(--t-numw) 2rem/1 var(--t-num);letter-spacing:.02em;color:inherit}
/* The full course: its name takes the whole first line, the record sits on the distance line. */
${D} .tower .item.big .lab,${D} .tower .item.big:is(:focus,:focus-within) .lab{grid-column:2/4}
${D} .tower .item.big .rec{grid-row:2;align-self:start;font-size:2rem}
${D} .tower .item .rec .mdi{font-size:2.1rem}
${D} #trial-modes-back{display:none}
/* Setup open: the chosen run keeps a red outline and red text; the others step back (their tiles stay solid, only the ink dims). */
${D}[data-stage=setup] .tower .item:not(:focus):not(.chosen){color:rgba(255,255,255,.38)}
${D}[data-stage=setup] .tower .item:not(:focus):not(.chosen) :is(.ico,.mdi){opacity:.4}
${D}[data-stage=setup] .tower .item.chosen:not(:focus){box-shadow:inset 0 0 0 .14rem var(--t-red);color:var(--t-tfg)}
/* The title's Modes tile (moved from Tools/tiles-lanes.js). */
html:not([data-touch]) #trial#trial#trial #trial-menu .tower #trial-modes-open{flex-grow:.62}
${S} .mdi.author{--m:var(--t-author)}${S} .mdi.gold{--m:var(--t-gold)}${S} .mdi.silver{--m:var(--t-silver)}${S} .mdi.bronze{--m:var(--t-bronze)}
${setupCss(D)}`;
  const touchCss=`
${T}{background:var(--t-scrim2);gap:10px}
${T} .headbar{display:block;font:var(--t-disp);font-size:24px;letter-spacing:var(--t-dls);text-transform:var(--t-case)}
${T} .headbar h2{font:inherit;font-size:24px}
${T} .tower{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%;max-width:none}
${T} .tower .item{display:grid;grid-template-columns:22px minmax(0,1fr) auto;align-items:center;column-gap:10px;min-height:52px;padding:0 12px;clip-path:none;
 border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);font:var(--t-tf);text-transform:uppercase;letter-spacing:var(--t-tls)}
${T} .tower .item.big{grid-column:1/-1;min-height:56px;background:var(--t-tile);color:var(--t-tfg)}
${T} .tower .item .ico{display:block;position:static;font-size:20px;color:var(--t-red)}
${T} .tower .item .lab{font-size:14px;overflow:hidden;text-overflow:ellipsis}
${T} .tower .item.big .lab{font-size:17px}
${T} .tower .item .sub{display:none}
${T} .tower .item .rec{display:flex;align-items:center;gap:6px;font:600 15px/1 var(--t-num);letter-spacing:.02em}
${T} .tower .item .rec .mdi{display:block;font-size:16px}
${T} .tower .item:active{background:#24262c;box-shadow:inset 0 0 0 2px var(--t-red);color:#fff}
${T} #trial-modes-back{grid-column:1/-1;justify-content:center;grid-template-columns:auto auto}
${T}[data-stage=setup] :is(.headbar,.tower){display:none}
${setupTouchCss(T)}`;
  return {html,css,touchCss,render(entries,current,root){
    const list=root.querySelector('#trial-mode-list');
    // Groups: the full course, its stages, then the day's challenge and the other ways to drive.
    let last=null;
    list.innerHTML=entries.map(e=>{
      const group=e.kind==='full'?0:e.kind==='stage'?1:2,lead=last!=null&&group!==last;last=group;
      return entry(e,lead);
    }).join('')+`<button class="item" id="trial-modes-back">${ico('back')}<span class="lab">Back</span></button>`;
  }};
}
