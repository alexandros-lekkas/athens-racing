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
//         a tap starts the run at once with the last settings. The last row
//         (#trial-setup-open) opens those settings (#trial-setup, Tools/race-setup.js);
//         B, Esc or Back leaves (from setup: back to the list).
//   render(entries, current) fills the entries in, every time the screen opens.
//   entries: [{id, kind:'full'|'stage'|'daily'|'reverse'|'race'|'drift', name,
//              stage (1-4 for stages), km, best (seconds or null), points (drift),
//              note (the daily's stage and light, the race's level), soon (true: shown but not selectable yet)}]
//   current: the id of the run the title will start.
//   conditions: the current light and weather, on the settings row.
// Desktop sizes are rem (one rem is 1/120 of the window width); `touchCss`
// is the phone layer (px, unlayered, Tools/trial.js touchCss conventions).
import {setupHtml,setupCss,setupTouchCss} from './race-setup.js';

const S='#trial#trial#trial #trial-modes#trial-modes';
const D='html:not([data-touch]) '+S;
const T='html[data-touch] '+S;

export function modeSelect(kit){
  const {head,ico,formatTime,touch}=kit;
  const html=`${head('race','<h2>Modes</h2>')}
 <nav class="tower" id="trial-mode-list"></nav>
 ${setupHtml(kit)}`;
  // One entry: its name, then its record or its distance on the right.
  const entry=(e,lead)=>{
    const sub=e.note||`${e.km.toFixed(1)} km`;
    const rec=e.best!=null?`<b class="rec">${formatTime(e.best)}</b>`
      :e.points!=null?`<b class="rec">${Math.round(e.points).toLocaleString('en')}</b>`:'';
    return `<button class="item${e.kind==='full'?' big':''}${lead?' lead':''}" id="trial-run-${e.id}" data-run="${e.id}" data-kind="${e.kind}"${e.soon?' disabled':''}>`+
      `<span class="lab">${e.name}</span><small class="sub">${sub}</small>${rec}</button>`;
  };
  // What both layouts share. On a phone the desktop sheet sits in a lower layer, so each sheet carries it.
  const shared=P=>`
${P} .headbar .blk,${P} .tower .item>.ico{display:none}
${P} .tower .item:not(:focus){background:none;box-shadow:none}
${P} .tower .item.lead:not(:focus){box-shadow:inset 0 1px var(--t-line);border-radius:0}
${P} .tower .item .lab{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* On the right: your best time, or the distance while there is none. */
${P} .tower .item .sub,${P} .tower .item .rec{display:block;margin:0;font:var(--t-numw) var(--t-f4)/1 var(--t-num);letter-spacing:0;text-transform:none;color:var(--t-tx2);opacity:1}
${P} .tower .item .rec{color:var(--t-tx)}
${P} .tower .item:focus :is(.sub,.rec){color:#fff}
${P} .tower .item:has(.rec) .sub{display:none}
${P} .tower .item:is([data-kind=daily],[data-kind=drift],[data-kind=race],#trial-setup-open) .sub{font-family:var(--t-ui);font-weight:500;font-size:var(--t-f5)}
`;
  const css=`${shared(D)}
${D}{left:0;right:0;background:var(--t-field);overflow:visible}
${D} .headbar{position:absolute;left:var(--t-s6);top:var(--t-s6)}
/* Rows on the screen's own dark side, a hairline between the groups; the row in focus fills and hangs out past the text's edge. */
${D} .tower{position:absolute;left:calc(var(--t-s6) - var(--t-s3));top:10.4rem!important;width:44rem;box-sizing:border-box;display:flex;flex-direction:column;gap:0;padding:0;margin:0;
 background:none;box-shadow:none}
${D} .tower .item{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:var(--t-s4);
 width:100%;height:4.6rem;min-height:0;margin:0;padding:0 var(--t-s3);clip-path:none;animation:none}
${D} .tower .item.big{height:6rem}
${D} .tower .item .lab,${D} .tower .item:is(:focus,:focus-within) .lab{font-size:var(--t-f4)}
${D} .tower .item.big .lab,${D} .tower .item.big:is(:focus,:focus-within) .lab{font-size:var(--t-f3)}
${D} #trial-modes-back{display:none}
/* Very wide windows are short: two columns. */
@media(min-aspect-ratio:2/1){${D} .tower{display:grid;grid-template-columns:1fr 1fr;column-gap:var(--t-s4);width:76rem}}
/* Conditions open: its panel takes the column, so one thing is on the screen and the car stays clear. */
${D}[data-stage=setup] :is(.headbar,.tower){display:none}
${setupCss(D)}`;
  const touchCss=`${shared(T)}
${T}{background:var(--t-field);gap:8px}
${T} .headbar{display:block}
${T} .tower{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:8px;row-gap:0;width:calc(100% + 10px);max-width:480px;margin:0 0 0 -10px;padding:0;box-sizing:border-box;background:none}
${T} .tower .item{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:8px;min-height:44px;margin:0;padding:0 10px;clip-path:none}
${T} .tower .item.big{grid-column:1/-1}
/* In pairs the line between two groups crosses both columns. */
${T} .tower .item.lead+.item:not(:focus,#trial-modes-back){box-shadow:inset 0 1px var(--t-line);border-radius:0}
${T} .tower #trial-setup-open:not(:focus){box-shadow:none}
${T} .tower .item.big{min-height:52px;color:var(--t-tx)}
${T} .tower .item .lab{font-size:var(--t-f4)}
${T} .tower .item.big .lab{font-size:var(--t-f3)}
${T} .tower .item :is(.sub,.rec){font-size:var(--t-f4)}
${T} .tower .item:is(:active,:focus){background:var(--t-on);box-shadow:none;color:#fff}
${T}[data-stage=setup] :is(.headbar,.tower){display:none}
/* Upright, what you press sits by the thumb and the car stands above it, as on the title and in the garage. */
@media(orientation:portrait){${T}{background:linear-gradient(rgba(8,9,11,.7),transparent 24%,rgba(8,9,11,.8) 46%,rgba(8,9,11,.93) 64%)}${T} .tower{margin-top:auto}
 ${T} .tower .item:is([data-kind=reverse],#trial-setup-open){grid-column:1/-1}}
${setupTouchCss(T)}`;
  return {html,css,touchCss,render(entries,current,root,conditions=''){
    const list=root.querySelector('#trial-mode-list');
    // Groups: the full course, its stages, then the day's challenge and the other ways to drive.
    let last=null;
    list.innerHTML=entries.map(e=>{
      const group=e.kind==='full'?0:e.kind==='stage'?1:2,lead=last!=null&&group!==last;last=group;
      return entry(e,lead);
    }).join('')+`<button class="item lead" id="trial-setup-open"><span class="lab">Conditions</span><small class="sub">${conditions}</small></button>`+(touch?`<button class="item" id="trial-modes-back">${ico('back')}<span class="lab">Back</span></button>`:'');
  }};
}
