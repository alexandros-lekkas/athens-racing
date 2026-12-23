// Race setup (lane "modes"): the pre-race step on the mode screen. Choosing a
// run opens this panel beside the list: time of day, weather and ghost, then
// Start. Rows are the Settings rows: the same
// setting ids and storage, the controls from Tools/settings-groups.js
// controlHtml (a row of options up to five, a stepper beyond), and the same
// anatomy and focus (label left, control right, the focused row's label red).
// Tools/trial.js fills the panel (panelHtml) and handles changes; this module
// is markup and styles only.
//
// Row and option icons come from Tools/ui-icons.js (ROW_ICON(id), OPT_ICON(id,
// value): an icon name or null). Read through the namespace so a build without
// them still loads; a row or option without an icon shows none.
import * as UI from './ui-icons.js';

const named=(n,cls)=>n&&UI.UI_ICONS?.[n]?UI.uiIcon(n,cls):'';
// Ghost has no set- icon yet: the shared ghost glyph stands in.
const ROW_STAND_IN={ghost:'ghost'};
export const rowIcon=id=>named(UI.ROW_ICON?.(id)??ROW_STAND_IN[id],'ic ri');
// A row of options (controlHtml's segments, in `values` order) with each option's symbol before its name.
export function optIcons(id,html,values){
  let k=0;
  return html.replace(/<i data-step="-?\d+"(?: class="on")?>/g,m=>m+named(UI.OPT_ICON?.(id,values[k++]),'ic oi'));
}

export const setupHtml=()=>`<section id="trial-setup" hidden></section>`;

// rows: [{id, label, control (controlHtml markup)}]. Start is the primary tile;
// Back is a tile on touch only (desktop: the Esc / B prompt).
// `note`: the daily's stage and light, on the heading's line ("Daily  Lomvarda · Dusk").
export function panelHtml({ico,name,note,rows}){
  return `<h3 id="trial-setup-name">${name}${note?`<span class="note">${note}</span>`:''}</h3>
 <div class="rows">${rows.map(r=>`<button class="item row" data-id="${r.id}"><span class="n">${rowIcon(r.id)}<span>${r.label}</span></span><span class="opts">${r.control}</span></button>`).join('')}</div>
 <div class="go-row"><button class="item act" id="trial-setup-back">${ico('back')}<span>Back</span></button><button class="item big" id="trial-setup-start">${ico('flag')}<span class="lab">Start</span></button></div>`;
}

// Desktop (rem, `D` the screen's prefix).
export const setupCss=D=>`
${D} #trial-setup{position:absolute;left:var(--t-s6);top:12rem;width:51.6rem;box-sizing:border-box;display:flex;flex-direction:column;gap:var(--t-s3);padding:var(--t-s4);
 border-radius:var(--t-r);background:var(--t-panel);-webkit-backdrop-filter:var(--t-panel-filter);backdrop-filter:var(--t-panel-filter);box-shadow:var(--t-tb);font-family:var(--t-ui);color:var(--t-tfg)}
/* The name stands where every screen's heading stands, so it does not jump from the modes list. */
${D} #trial-setup h3{position:absolute;left:0;top:calc(var(--t-s6) - 12rem);margin:0;white-space:nowrap;font:var(--t-disp);font-size:calc(var(--t-dsz)*.62);letter-spacing:var(--t-dls);text-transform:var(--t-case);color:#fff}
${D} #trial-setup h3 .note{margin-left:1.4rem;font:600 1.7rem/1 var(--t-ui);letter-spacing:var(--t-uls);color:rgba(255,255,255,.72)}
${D} #trial-setup .rows{display:flex;flex-direction:column}
${D} #trial-setup .row{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;column-gap:1.7rem;min-height:5.5rem;padding:.6rem 1rem .6rem 1.2rem;margin:0;
 border-radius:calc(var(--t-r)*.6);background:none;clip-path:none;animation:none;transform:none;font:600 1.6rem/1.2 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase;color:var(--t-tfg);
 transition:background var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${D} #trial-setup .row:not(:focus){transition:none}
${D} #trial-setup .row+.row{box-shadow:inset 0 1px 0 var(--t-line)}
${D} #trial-setup .row:focus,${D} #trial-setup .row:focus+.row{box-shadow:none}
${D} #trial-setup .row:focus{background:var(--t-on);box-shadow:var(--t-onb);color:var(--t-onfg)}
${D} #trial-setup .row:focus :is(.n,.ri){color:var(--t-onfg)}
${D} #trial-setup .row::before,${D} #trial-setup .row::after{display:none}
${D} #trial-setup .n{display:flex;align-items:center;gap:1.1rem;white-space:nowrap}
${D} #trial-setup .n .ri{flex:none;width:2rem;height:2rem;color:var(--t-icon)}
${D} #trial-setup .ctl.seg i .oi{width:1.5rem;height:1.5rem;margin:-.2rem .55rem -.2rem 0;vertical-align:middle;color:inherit}
${D} #trial-setup .opts{display:flex;align-items:center;justify-content:flex-end}
${D} #trial-setup .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
${D} #trial-setup .ctl.seg{display:grid;grid-template-columns:repeat(var(--n),auto);gap:.35em;padding:0}
${D} #trial-setup .ctl.seg i{font:500 1.42rem/1 var(--t-ui);font-style:normal;letter-spacing:var(--t-uls);text-transform:uppercase;padding:.85rem 1.05rem;border-radius:var(--t-sr);white-space:nowrap;
 background:#141519;color:var(--t-segfg);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}
${D} #trial-setup .ctl.seg i.on{color:#fff;background:#34363d;box-shadow:inset 0 0 0 1px rgba(255,255,255,.42)}
${D} #trial-setup .row:focus .ctl.seg i.on{color:#fff;box-shadow:inset 0 0 0 1px #fff}
${D} #trial-setup .ctl.step{display:grid;grid-template-columns:3.4rem minmax(10rem,auto) 3.4rem;align-items:center;margin-right:-1rem}
${D} #trial-setup .ctl.step b{font:600 1.6rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase;text-align:center;white-space:nowrap}
${D} #trial-setup .ctl .ar{display:grid;place-items:center;width:3.4rem;height:3.4rem;color:rgba(255,255,255,.5)}
${D} #trial-setup .row:focus .ctl .ar{color:var(--t-onfg)}
${D} #trial-setup .ctl .ar svg{width:1.9rem;height:1.9rem;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
${D} #trial-setup .go-row{display:flex;margin-top:.6rem}
${D} #trial-setup #trial-setup-back{display:none}
${D} #trial-setup #trial-setup-start{position:relative;flex:1;display:flex;align-items:center;gap:1.4rem;height:6.8rem;padding:0 2rem;margin:0;clip-path:none;animation:none;
 border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);font:var(--t-tf);letter-spacing:var(--t-tls);text-transform:var(--t-case);
 transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${D} #trial-setup #trial-setup-start:not(:focus){transition:none}
${D} #trial-setup #trial-setup-start::before,${D} #trial-setup #trial-setup-start::after{display:none}
${D} #trial-setup #trial-setup-start .ico{position:static;width:auto;margin:0;font-size:2.9rem;color:var(--t-icon)}
${D} #trial-setup #trial-setup-start .lab{font:inherit;font-size:var(--t-tsz);line-height:1}
${D} #trial-setup #trial-setup-start:focus{background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${D} #trial-setup #trial-setup-start:focus .ico{color:var(--t-onicon)}
`;

// Phone (px, `T` the screen's prefix): the panel takes the screen; Back and Start share the last row.
export const setupTouchCss=T=>`
${T} #trial-setup{display:flex;flex-direction:column;gap:8px;width:100%;max-width:460px}
${T} #trial-setup[hidden]{display:none}
@media(orientation:portrait){${T} #trial-setup{flex:1 0 auto}${T} #trial-setup .rows{margin-top:auto}}
${T} #trial-setup h3{display:block;margin:0;font:var(--t-disp);font-size:22px;letter-spacing:var(--t-dls);text-transform:var(--t-case);color:#fff}
${T} #trial-setup h3 .note{margin-left:10px;font:600 13px/1 var(--t-ui);letter-spacing:var(--t-uls);color:rgba(255,255,255,.72)}
${T} #trial-setup .rows{display:flex;flex-direction:column;border-radius:var(--t-r);background:var(--t-panel);-webkit-backdrop-filter:var(--t-panel-filter);backdrop-filter:var(--t-panel-filter);box-shadow:var(--t-tb);padding:4px 10px}
${T} #trial-setup .row{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;column-gap:12px;min-height:50px;padding:3px 0;clip-path:none;background:none;
 font:600 13px/1.2 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase;color:var(--t-tfg)}
${T} #trial-setup .row+.row{box-shadow:inset 0 1px 0 var(--t-line)}
${T} #trial-setup .n{display:flex;align-items:center;gap:8px;white-space:nowrap}
${T} #trial-setup .n .ri{flex:none;width:16px;height:16px;color:var(--t-icon)}
${T} #trial-setup .ctl.seg i{grid-auto-flow:column;gap:5px}
${T} #trial-setup .ctl.seg i .oi{width:14px;height:14px}
${T} #trial-setup .opts{display:flex;justify-content:flex-end}
${T} #trial-setup .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
${T} #trial-setup .ctl.seg{display:grid;grid-template-columns:repeat(var(--n),auto);gap:4px}
${T} #trial-setup .ctl.seg i{display:grid;place-items:center;min-height:44px;padding:0 10px;border-radius:var(--t-sr);background:#141519;color:var(--t-segfg);
 box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);font:500 12px/1 var(--t-ui);letter-spacing:.04em;text-transform:uppercase;white-space:nowrap}
${T} #trial-setup .ctl.seg i.on{color:#fff;background:#34363d;box-shadow:inset 0 0 0 1px rgba(255,255,255,.42)}
${T} #trial-setup .ctl.step{display:grid;grid-template-columns:44px minmax(110px,auto) 44px;align-items:center}
${T} #trial-setup .ctl.step b{display:block;text-align:center;font:600 13px/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase}
${T} #trial-setup .ctl .ar{display:grid;place-items:center;width:44px;height:44px;color:var(--t-icon)}
${T} #trial-setup .ctl .ar svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
${T} #trial-setup .go-row{display:grid;grid-template-columns:1fr 2fr;gap:8px}
${T} #trial-setup .go-row .item{grid-column:auto;width:auto;margin:0}
${T} #trial-setup .go-row .item{display:flex;align-items:center;justify-content:center;gap:8px;min-height:52px;clip-path:none;border-radius:var(--t-r);
 background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);font:var(--t-tf);font-size:15px;letter-spacing:var(--t-tls);text-transform:uppercase}
${T} #trial-setup .go-row .ico{display:block;font-size:20px;color:var(--t-icon)}
${T} #trial-setup #trial-setup-start{background:var(--t-on);color:#fff;box-shadow:var(--t-onb);font-size:18px}
${T} #trial-setup #trial-setup-start .ico{color:#fff}
${T} #trial-setup .go-row .item:active{filter:brightness(.9)}
`;
