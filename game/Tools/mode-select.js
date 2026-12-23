// The mode-select screen (lane "modes"): one screen listing every way to
// drive, opened from the title's Modes tile. Tools/trial.js owns the screen
// machinery (focus, the prompt bar, keyboard, pad and touch); this module
// supplies markup, styles and how an entry is drawn.
//
// Contract:
//   modeSelect(kit) -> {html, css, touchCss, render(entries, current, root)}
//   kit: {icon(name), ico(name), head(art, titleHtml), back (the Back prompt
//         markup), GO (the A-button chip), word(id, art, label), formatTime(seconds),
//         touch (phone layout)}
//   html: the inside of <div class="screen" id="trial-modes">. Every
//         selectable entry is a <button class="item" data-run="<run id>">; the
//         Back tile (touch) is <button class="item" id="trial-modes-back">. Up/Down
//         move focus through the .item buttons in DOM order; A, Enter, a click or
//         a tap opens the run's race setup (#trial-setup, Tools/race-setup.js);
//         B, Esc or Back leaves (from setup: back to the list).
//   render(entries, current) fills the entries in, every time the screen opens.
//   entries: [{id, kind:'full'|'stage'|'daily'|'reverse'|'drift', name,
//              stage (1-4 for stages), km, best (seconds or null), points (drift),
//              note (the daily's stage and light), soon (true: shown but not selectable yet)}]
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
  const {head,ico,formatTime}=kit;
  const html=`${head('race','<h2>Modes</h2>')}
 <nav class="tower" id="trial-mode-list"></nav>
 ${setupHtml(kit)}`;
  // One entry: its mark, its name, then its distance and its record on the right.
  const entry=(e,lead)=>{
    const mark=e.kind==='stage'?sectorMark(e.stage):ico(ART[e.kind]??'race');
    const sub=e.kind==='daily'?e.note:e.kind==='drift'?e.note:`${e.km.toFixed(1)} km`;
    const rec=e.best!=null?`<b class="rec">${formatTime(e.best)}</b>`
      :e.points!=null?`<b class="rec">${Math.round(e.points).toLocaleString('en')}</b>`:'';
    return `<button class="item${e.kind==='full'?' big':''}${lead?' lead':''}" id="trial-run-${e.id}" data-run="${e.id}" data-kind="${e.kind}"${e.soon?' disabled':''}>`+
      `${mark}<span class="lab">${e.name}</span><small class="sub">${sub}</small>${rec}</button>`;
  };
  const css=`
${D}{left:0;right:0;background:var(--t-scrim2);overflow:visible}
${D} .headbar{position:absolute;left:var(--t-s6);top:var(--t-s6)}
${D} .headbar .blk{display:none}
${D} .tower{position:absolute;left:var(--t-s6);top:12rem!important;width:44rem;display:flex;flex-direction:column;gap:var(--t-s2);padding:0;margin:0;background:none}
${D} .tower .item{display:grid;grid-template-columns:3.6rem minmax(0,1fr) auto auto;align-items:center;column-gap:1.4rem;
 width:100%;height:5rem;min-height:0;margin:0;padding:0 1.8rem 0 1.5rem;clip-path:none;animation:none}
${D} .tower .item.lead{margin-top:var(--t-s2)}
${D} .tower .item.big{height:6.8rem}
${D} .tower .item .ico{position:static;grid-column:1;justify-self:center;font-size:2.3rem;width:auto;margin:0}
${D} .tower .item.big .ico{font-size:2.9rem}
${D} .tower .item .lab,${D} .tower .item:is(:focus,:focus-within) .lab{grid-column:2;grid-row:1;font-size:calc(var(--t-tsz)*.78)}
${D} .tower .item.big .lab,${D} .tower .item.big:is(:focus,:focus-within) .lab{font-size:calc(var(--t-tsz)*.9)}
${D} .tower .item .lab{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${D} .tower .item .sub{grid-column:3;grid-row:1;margin:0;font:500 1.7rem/1 var(--t-num);letter-spacing:.02em;text-transform:none;opacity:.78}
${D} .tower .item:not(:has(.rec)) .sub{grid-column:3/5}
${D} .tower .item:is([data-kind=daily],[data-kind=drift]) .sub{font-family:var(--t-ui)}
${D} .tower .item .rec{grid-column:4;grid-row:1;display:flex;align-items:center;gap:.9rem;font:var(--t-numw) 2rem/1 var(--t-num);letter-spacing:.02em;color:inherit}
${D} .tower .item.big:has(.rec) .sub{display:none}
${D} #trial-modes-back{display:none}
/* Setup open: its panel takes the column, so one thing is on the screen and the car stays clear. */
${D}[data-stage=setup] :is(.headbar,.tower){display:none}
/* The title's Modes tile (moved from Tools/tiles-lanes.js). */
html:not([data-touch]) #trial#trial#trial #trial-menu .tower #trial-modes-open{flex-grow:.62}
${setupCss(D)}`;
  const touchCss=`
${T}{background:var(--t-scrim2);gap:10px}
${T} .headbar{display:block;font:var(--t-disp);font-size:24px;letter-spacing:var(--t-dls);text-transform:var(--t-case)}
${T} .headbar h2{font:inherit;font-size:24px}
${T} .tower{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%;max-width:460px}
${T} .tower .item{display:grid;grid-template-columns:22px minmax(0,1fr) auto;align-items:center;column-gap:10px;min-height:52px;padding:0 12px;clip-path:none;
 border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);font:var(--t-tf);text-transform:uppercase;letter-spacing:var(--t-tls)}
${T} .tower .item.big{grid-column:1/-1;min-height:56px;background:var(--t-tile);color:var(--t-tfg)}
${T} .tower .item .ico{display:block;position:static;font-size:20px;color:var(--t-icon)}
${T} .tower .item .lab{font-size:14px;overflow:hidden;text-overflow:ellipsis}
${T} .tower .item.big .lab{font-size:17px}
@media(max-width:480px){${T} .tower .item:not(.big,[data-kind=daily]){grid-template-columns:minmax(0,1fr) auto}${T} .tower .item:not(.big,[data-kind=daily]) .ico{display:none}${T} .tower .item .sub{grid-column:auto}${T} .tower [data-kind=daily] .sub{grid-column:3}}
${T} .tower .item .sub{display:block;grid-column:3;margin:0;font:500 14px/1 var(--t-num);letter-spacing:.02em;text-transform:none;color:var(--t-segfg)}
${T} .tower .item:has(.rec) .sub{display:none}
${T} .tower .item[data-kind=daily]{grid-column:1/-1}
${T} .tower .item[data-kind=daily] .sub{font-family:var(--t-ui)}
${T} .tower .item .rec{display:flex;align-items:center;gap:6px;font:600 15px/1 var(--t-num);letter-spacing:.02em}
${T} .tower .item:active{background:#24262c;box-shadow:inset 0 0 0 2px var(--t-red);color:#fff}
${T}[data-stage=setup] :is(.headbar,.tower){display:none}
/* Upright, what you press sits by the thumb and the car stands above it, as on the title and in the garage. */
@media(orientation:portrait){${T} .tower{margin-top:auto}}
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
