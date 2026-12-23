// Race setup (lane "modes"): Conditions on the mode screen, for those who want to
// change them: rivals, time of day, weather and ghost, then Start. Rows are the Settings rows: the same
// setting ids and storage, the controls from Tools/settings-groups.js
// controlHtml (a row of options up to five, a stepper beyond), and the same
// anatomy and focus (label left, control right, the focused row's label red).
// Tools/trial.js fills the panel (panelHtml) and handles changes; this module
// is markup and styles only.
//
// Option icons come from Tools/ui-icons.js (OPT_ICON(id, value): an icon name or null). Read through the
// namespace so a build without them still loads; an option without an icon shows none.
import * as UI from './ui-icons.js';

const named=(n,cls)=>n&&UI.UI_ICONS?.[n]?UI.uiIcon(n,cls):'';
// A row of options (controlHtml's segments, in `values` order) with each option's symbol before its name.
export function optIcons(id,html,values){
  let k=0;
  return html.replace(/<i data-step="-?\d+"(?: class="on")?>/g,m=>m+named(UI.OPT_ICON?.(id,values[k++]),'ic oi'));
}

export const setupHtml=()=>`<section id="trial-setup" hidden></section>`;

// rows: [{id, label, control (controlHtml markup)}]. Start is the primary tile;
// Back is a tile on touch only (desktop: the Esc / B prompt).
// `note`: the daily's stage and light, on the heading's line ("Daily  Lomvarda · Dusk").
export function panelHtml({name,note,rows}){
  return `<h3 id="trial-setup-name">${name}${note?`<span class="note">${note}</span>`:''}</h3>
 <div class="rows">${rows.map(r=>`<button class="item row" data-id="${r.id}"><span class="n">${r.label}</span><span class="opts">${r.control}</span></button>`).join('')}</div>
 <div class="go-row"><button class="item act" id="trial-setup-back"><span>Back</span></button><button class="item big" id="trial-setup-start"><span class="lab">Start</span></button></div>`;
}

// Desktop (rem, `D` the screen's prefix).
export const setupCss=D=>`
${D} #trial-setup{position:absolute;left:calc(var(--t-s6) - 1.2rem);top:10.4rem;width:54rem;box-sizing:border-box;display:flex;flex-direction:column;gap:var(--t-s3);padding:0;
 background:none;font-family:var(--t-ui);color:var(--t-tfg)}
/* The name stands where every screen's heading stands, so it does not jump from the modes list. */
${D} #trial-setup h3{position:absolute;left:1.2rem;top:calc(var(--t-s6) - 10.4rem);margin:0;white-space:nowrap;font:var(--t-disp);font-size:var(--t-f2);letter-spacing:var(--t-dls);text-transform:var(--t-case);color:#fff}
${D} #trial-setup h3 .note{margin-left:1.4rem;font:600 var(--t-f4)/1 var(--t-ui);letter-spacing:var(--t-uls);color:rgba(255,255,255,.72)}
${D} #trial-setup .rows{display:flex;flex-direction:column}
${D} #trial-setup .row{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;column-gap:1.7rem;min-height:5.5rem;padding:.6rem 1rem .6rem 1.2rem;margin:0;
 border-radius:calc(var(--t-r)*.6);background:none;clip-path:none;animation:none;transform:none;font:600 var(--t-f4)/1.2 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase;color:var(--t-tfg);
 transition:background var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${D} #trial-setup .row:not(:focus){transition:none}
${D} #trial-setup .row+.row{box-shadow:inset 0 1px 0 var(--t-line)}
${D} #trial-setup .row:focus,${D} #trial-setup .row:focus+.row{box-shadow:none}
${D} #trial-setup .row:focus{background:var(--t-segbg)}
${D} #trial-setup .row:focus .n{color:var(--t-red)}
${D} #trial-setup .row::before,${D} #trial-setup .row::after{display:none}
${D} #trial-setup .n{white-space:nowrap}
${D} #trial-setup .ctl.seg i .oi{width:1.5rem;height:1.5rem;margin:-.2rem .55rem -.2rem 0;vertical-align:middle;color:inherit}
${D} #trial-setup .opts{display:flex;align-items:center;justify-content:flex-end}
${D} #trial-setup .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
${D} #trial-setup .ctl.seg{display:grid;grid-template-columns:repeat(var(--n),auto);gap:.35em;padding:0}
${D} #trial-setup .ctl.seg i{font:500 var(--t-f5)/1 var(--t-ui);font-style:normal;letter-spacing:var(--t-uls);text-transform:uppercase;padding:.85rem 1.05rem;border-radius:var(--t-sr);white-space:nowrap;
 background:none;color:var(--t-tx2)}
${D} #trial-setup .ctl.seg i.on{color:var(--t-tx);background:rgba(255,255,255,.16)}
${D} #trial-setup .ctl.step{display:grid;grid-template-columns:3.4rem minmax(10rem,auto) 3.4rem;align-items:center}
${D} #trial-setup .ctl.step b{font:600 var(--t-f4)/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase;text-align:center;white-space:nowrap}
${D} #trial-setup .ctl .ar{display:grid;place-items:center;width:3.4rem;height:3.4rem;color:rgba(255,255,255,.5)}
${D} #trial-setup .row:focus .ctl .ar{color:var(--t-tx)}
${D} #trial-setup .ctl .ar svg{width:1.9rem;height:1.9rem;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
${D} #trial-setup .go-row{display:flex;margin-top:.6rem}
${D} #trial-setup #trial-setup-back{display:none}
${D} #trial-setup #trial-setup-start{position:relative;flex:1;display:flex;align-items:center;gap:1.4rem;height:6rem;padding:0 1.2rem;margin:0;clip-path:none;animation:none;
 border-radius:var(--t-r);background:var(--t-segbg);color:var(--t-tx);font:var(--t-tf);letter-spacing:var(--t-tls);text-transform:var(--t-case);
 transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${D} #trial-setup #trial-setup-start:not(:focus){transition:none}
${D} #trial-setup #trial-setup-start::before,${D} #trial-setup #trial-setup-start::after{display:none}
${D} #trial-setup #trial-setup-start .lab{font:inherit;font-size:var(--t-f3);line-height:1}
${D} #trial-setup #trial-setup-start:focus{background:var(--t-on);color:var(--t-onfg)}
`;

// Phone (px, `T` the screen's prefix): the panel takes the screen; Back and Start share the last row.
export const setupTouchCss=T=>`
${T} #trial-setup{display:flex;flex-direction:column;gap:8px;width:100%;max-width:460px}
${T} #trial-setup[hidden]{display:none}
@media(orientation:portrait){${T} #trial-setup{flex:1 0 auto}${T} #trial-setup .rows{margin-top:auto}}
${T} #trial-setup h3{display:block;margin:8px 0 0;font:var(--t-disp);font-size:var(--t-f2);letter-spacing:var(--t-dls);text-transform:var(--t-case);color:#fff}
${T} #trial-setup h3 .note{margin-left:10px;font:600 var(--t-f5)/1 var(--t-ui);letter-spacing:var(--t-uls);color:rgba(255,255,255,.72)}
${T} #trial-setup .rows{display:flex;flex-direction:column;background:none;padding:0}
${T} #trial-setup .row{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;column-gap:12px;min-height:50px;padding:3px 0;clip-path:none;background:none;
 font:600 var(--t-f4)/1.2 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase;color:var(--t-tfg)}
${T} #trial-setup .row+.row{box-shadow:inset 0 1px 0 var(--t-line)}
${T} #trial-setup .n{white-space:nowrap}
${T} #trial-setup .ctl.seg i{grid-auto-flow:column;gap:5px}
${T} #trial-setup .ctl.seg i .oi{width:14px;height:14px}
${T} #trial-setup .opts{display:flex;justify-content:flex-end}
${T} #trial-setup .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
${T} #trial-setup .ctl.seg{display:grid;grid-template-columns:repeat(var(--n),auto);gap:4px}
${T} #trial-setup .ctl.seg i{display:grid;place-items:center;min-height:44px;padding:0 10px;border-radius:var(--t-sr);background:none;color:var(--t-tx2);font:500 var(--t-f5)/1 var(--t-ui);letter-spacing:.04em;text-transform:uppercase;white-space:nowrap}
${T} #trial-setup .ctl.seg i.on{color:var(--t-tx);background:rgba(255,255,255,.16)}
${T} #trial-setup .ctl.step{display:grid;grid-template-columns:44px minmax(110px,auto) 44px;align-items:center}
${T} #trial-setup .ctl.step b{display:block;text-align:center;font:600 var(--t-f5)/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase}
${T} #trial-setup .ctl .ar{display:grid;place-items:center;width:44px;height:44px;color:var(--t-icon)}
${T} #trial-setup .ctl .ar svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
${T} #trial-setup .go-row{display:grid}
/* Back stands where it does on every phone screen: top right. */
${T} #trial-setup .go-row #trial-setup-back{position:fixed;z-index:2;top:calc(10px + env(safe-area-inset-top));right:calc(18px + env(safe-area-inset-right));min-width:88px;min-height:44px;padding:0 14px;font-size:var(--t-f4)}
${T} #trial-setup .go-row .item{grid-column:auto;width:auto;margin:0}
${T} #trial-setup .go-row .item{display:flex;align-items:center;justify-content:center;gap:8px;min-height:52px;clip-path:none;border-radius:var(--t-r);
 background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);font:var(--t-tf);font-size:15px;letter-spacing:var(--t-tls);text-transform:uppercase}
${T} #trial-setup #trial-setup-start{justify-content:flex-start;padding:0 14px;background:var(--t-on);color:#fff;box-shadow:var(--t-onb);font-size:18px}
${T} #trial-setup .go-row .item:active{filter:brightness(.9)}
`;
