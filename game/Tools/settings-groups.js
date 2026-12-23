// Settings: one short list at a time. The tabs stand beside the list (above it on
// an upright phone). Every row reads the same way: name, then its control.
// DOM order is the keyboard and pad order.
import {uiIcon, OPT_ICON} from './ui-icons.js';
import {PAGES, pageOf} from './settings.js';

// A scale always shows its level; long lists step through one value at a time.
export function kindOf(row, dynamic) {
  if (row.clamp || row.id === 'vibration') return 'slider';
  if (row.id === 'quality') return 'segmented';
  if (dynamic || row.values.length > 3) return 'stepper';
  if (row.values.length === 2 && row.values.every(v => typeof v === 'boolean'
    || ['On','Off'].includes(row.format ? row.format(v) : row.names?.[v]))) return 'switch';
  return 'segmented';
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'})[c]);
const CHEV = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? 'M15 5 8 12l7 7' : 'M9 5l7 7-7 7'}"/></svg>`;

const short = {gearbox:{auto:'Auto'},quality:{auto:'Auto'}};

// What each preset draws, from TIERS in Tools/quality.js: sun shadows, how far the
// town and hills reach (`view`), how much of the planting stays (`flora`).
const DRAWS = {
  potato:'No shadows, 650 m view, few plants',
  low:'Simple shadows, 1.8 km view, some plants',
  medium:'Sharp shadows, 3 km view, most plants',
  high:'Sharpest shadows, full view, all plants',
};
// The line under the list. On Auto it starts with the preset the game picked.
export const qualityHint = (tier, picked) => [picked, DRAWS[tier]].filter(Boolean).join(' · ');

// Offsets index the original list, even when the visual order is Off then On.
export function controlHtml(row, value, text, {name = String, sub, dynamic, segments} = {}) {
  const values = row.values, i = values.indexOf(value), kind = kindOf(row, dynamic);
  const symbol = v => {
    const icon = OPT_ICON(row.id,v);
    return icon ? uiIcon(icon,v==='auto'?'ic auto':'ic') : '';
  };
  const label = v => esc(short[row.id]?.[v] ?? name(v));
  const isOn = v => v === true || name(v) === 'On';
  if (kind === 'slider') {
    const n = values.length - 1;
    const hits = values.map((_, k) => `<i data-step="${k-i}"></i>`).join('');
    return `<span class="ctl slider" style="--v:${i/n}"><i class="track"><i class="fill"></i><i class="knob"></i></i><span class="hits">${hits}</span></span><b class="val">${esc(text)}</b>`;
  }
  if (segments || kind === 'segmented' || kind === 'switch') {
    const items = [...values];
    if (kind === 'switch') items.sort((a,b) => Number(isOn(a))-Number(isOn(b)));
    return `<span class="ctl seg">${items.map(v =>
      `<i data-step="${values.indexOf(v)-i}"${v === value ? ' class="on"' : ''}>${symbol(v)}${label(v)}</i>`
    ).join('')}</span>`;
  }
  return `<span class="ctl step"><i class="ar prev" data-step="-1">${CHEV(-1)}</i><b>${symbol(value)}${esc(text)}${sub ? ` <em>${esc(sub)}</em>` : ''}</b><i class="ar next" data-step="1">${CHEV(1)}</i></span>`;
}

// The line under the list tells only what a choice costs. Labels explain themselves.
const COST = {
  line:{on:'Your time carries a mark'},
  steerhelp:{true:'Your time carries a mark'},
  autobrake:{true:'Your time is not posted'},
  weather:{rain:'Less grip. Wet times have their own board',storm:'Less grip. Wet times have their own board'},
};
export const settingHint = (row, value) => COST[row.id]?.[value] ?? '';

export function gridHtml(rows, touch) {
  const link = (id,label) => `<button class="item act" id="trial-${id}" data-group="controls">
    <span class="n">${label}</span><i class="ar">${CHEV(1)}</i></button>`;
  const panel = ({id,label}) => {
    const items = rows.filter(row => pageOf(row) === id).map(row =>
      `<button class="item row" data-id="${row.id}" data-group="${id}"><span class="n">${esc(row.label)}</span><span class="opts"></span></button>`).join('');
    const links = id === 'controls' ? link('controls',touch ? 'Touch controls' : 'Keys and buttons') : '';
    return `<section class="list panel" role="tabpanel" aria-label="${label}" data-panel="${id}">${links}${items}${id === 'controls' ? link('lesson','Lesson') : ''}</section>`;
  };
  return `<nav class="tabs" role="tablist">${PAGES.map(({id,label,icon}) =>
    `<button class="tab" role="tab" tabindex="-1" data-tab="${id}" data-page="${id}" aria-label="${label}">${uiIcon(icon)}<span>${label}</span></button>`).join('')}</nav>
  <div class="cols">${PAGES.map(panel).join('')}</div>
  <p class="desc" id="trial-desc" aria-live="polite"></p>`;
}

// Show one list. Rows of the others leave the focus order (data-off).
export function showPage(screen, id) {
  const page = PAGES.find(p => p.id === id)?.id ?? PAGES[0].id;
  for (const panel of screen.querySelectorAll('.panel')) {
    const on = panel.dataset.panel === page;
    if (panel.hidden === !on) continue;
    panel.hidden = !on;
    for (const item of panel.querySelectorAll('.item')) item.toggleAttribute('data-off',!on);
  }
  for (const tab of screen.querySelectorAll('.tab')) tab.setAttribute('aria-selected',String(tab.dataset.tab === page));
  screen.dataset.group = page;
  return page;
}
export function nextPage(id, direction) {
  const at = PAGES.findIndex(page => page.id === id);
  return PAGES[(at + direction + PAGES.length) % PAGES.length].id;
}

// Desktop in rem (1/120 of the width), touch in px with 44 px targets.
// The list stands on a dark field that clears to the right, so a change of
// quality or light is seen on the road at once. Nothing here blurs.
const S = '#trial#trial#trial #trial-settings';
const T = 'html[data-touch] ' + S;
export const settingsCss = `
${S} :is(.headbar,.sheet){animation:none}
body[data-view=settings] #trial#trial::before,${S}::before,${S}::after{display:none}
body[data-view=settings][data-trial=paused][data-camera=chase]>canvas{transform:none;transition:none}
${S}{--row:5.4rem;--hit:3.7rem;--label:var(--t-f4);--option:var(--t-f5);--ctl:32rem;--pad:1.6rem;
 position:fixed;inset:0;padding:var(--t-s6);overflow:hidden;
 background:var(--t-field) 0 0/180% 100%;color:var(--t-tx);
 font:600 var(--label)/1.1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase}
${S} .glass{display:grid;grid-template:auto auto 1fr/23rem 62rem;column-gap:var(--t-s6);align-items:start}
${S} .top{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;padding-bottom:var(--t-s5)}
${S} .headbar{position:static}
${S} h2{font-size:var(--t-f2);line-height:1.1}
${S} .tabs{display:flex;flex-direction:column;grid-row:2/4}
${S} .tab{all:unset;box-sizing:border-box;position:relative;display:flex;align-items:center;gap:1.2rem;height:5.4rem;padding:0 1.6rem;border-radius:var(--t-sr);
 color:var(--t-tx2);font:600 var(--t-f4)/1 var(--t-ui);letter-spacing:var(--t-uls);white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent}
${S} .tab .ic{flex:none;width:2rem;height:2rem}
${S} .tab:hover{color:var(--t-tx)}
${S} .tab[aria-selected=true]{color:var(--t-tx);background:var(--t-segbg)}
${S} .cols{min-width:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:none}
${S} .panel{position:static;display:block;padding:0;margin:0;background:none}
${S} .panel[hidden]{display:none}
${S} .panel>.item{position:relative;display:grid;grid-template-columns:minmax(0,1fr) var(--ctl);align-items:center;width:100%;height:auto;min-height:var(--row);margin:0;padding:0 var(--pad);gap:0;
 border:0;clip-path:none;border-radius:var(--t-sr);background:none;box-shadow:none;outline:none;color:var(--t-tx);font:600 var(--label)/1.1 var(--t-ui);text-transform:uppercase;
 letter-spacing:.04em;text-align:left;cursor:pointer;animation:none;transition:none}
${S} .panel>.item[hidden]{display:none}
${S} .panel>.item+.item{box-shadow:inset 0 1px var(--t-line)}
${S} .panel>.item:is(:focus,:focus-within){background:var(--t-segbg);box-shadow:none}
${S} .panel>.item:is(:focus,:focus-within)+.item{box-shadow:none}
${S} .panel>.item:is(:focus,:focus-within) .n{color:var(--t-red-hi)}
${S} .panel .n{white-space:nowrap;font:inherit}
${S} .opts{display:flex;align-items:center;gap:1rem;width:100%;min-width:0}
${S} .ctl{display:flex;align-items:center;flex:1;min-width:0;height:var(--hit);background:#000000a6;border-radius:var(--t-sr);box-shadow:inset 0 0 0 1px #ffffff26;
 font:600 var(--option)/1 var(--t-ui);letter-spacing:.03em}
${S} .ctl :is(i,b,em){font:inherit;letter-spacing:inherit}
${S} .ctl .ic{display:none}
${S} .seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(max-content,1fr)}
${S} :is(.seg i,.step b){display:flex;align-items:center;justify-content:center;height:100%;white-space:nowrap;color:var(--t-tx2);cursor:pointer}
${S} [data-id=quality] .seg i{letter-spacing:0}
${S} .step b{flex:1;gap:.5em;color:white}
${S} .step em{color:var(--t-tx2)}
${S} .seg i.on{color:var(--t-tx);background:#45474e;border-radius:var(--t-sr)}
${S} .panel>.item:is(:focus,:focus-within) .seg i.on{background:#5f626b}
${S} .ar{display:grid;place-items:center;flex:none;width:var(--hit);height:var(--hit);margin:0;opacity:1;visibility:inherit;color:var(--t-tx)}
${S} .ar svg{width:1.7rem;height:1.7rem;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
${S} .panel>.act{grid-template-columns:minmax(0,1fr) auto;padding-right:.6rem}
${S} .slider{position:relative;background:none;box-shadow:none}
${S} .track{position:absolute;inset:auto .3em;height:.3em;background:#ffffff3d;border-radius:2px}
${S} .fill{position:absolute;inset:0 auto 0 0;width:calc(100% * var(--v));background:white;border-radius:2px}
${S} .item:is(:focus,:focus-within) .fill{background:var(--t-red)}
${S} .knob{position:absolute;top:50%;left:calc(100% * var(--v));width:.4em;height:1.5em;margin:-.75em 0 0 -.2em;border-radius:1px;background:white}
${S} .hits{position:absolute;inset:0;display:flex}
${S} .hits i{flex:1}
${S} .hits i:is(:first-child,:last-child){flex:.5}
${S} .val{min-width:3.6em;font:var(--t-numw) calc(var(--label)*1.15)/1 var(--t-num);text-align:right;letter-spacing:0}
${S} .silent .val{font:600 var(--option)/1 var(--t-ui)}
${S} .desc{grid-column:2;min-height:1.2em;margin:1.6rem 0 0;padding:0 var(--pad);text-transform:none;font:500 var(--t-f5)/1.2 var(--t-ui);letter-spacing:0;color:var(--t-tx2)}
body[data-view=settings] #trial-prompts .shoulders{display:flex;gap:.28em}
body[data-view=settings] #trial#trial#trial #trial-prompts .shoulders .cap{border-radius:.75rem .75rem var(--t-kr) var(--t-kr);padding:0 .52rem}
${S} .acts{display:flex;position:static;background:none;box-shadow:none}
${S} .acts:not(:has(.item:not([hidden]))){display:none}
/* A new controller asks two things first. */
${S}.setup .tabs,${S}.setup .panel>.act{display:none}
${S}.setup .glass{grid-template-columns:62rem}
${S}.setup .desc{grid-column:1}
${S} #trial-pad-preview:not([hidden]){display:flex;gap:2.4rem;grid-column:1/-1;position:static;font:600 var(--t-f5)/1 var(--t-ui);margin-top:2rem;padding:0 var(--pad);border:0;background:none}
${S} .done{margin-top:2.4rem}
${S} #trial-pad-done{width:auto}

${T}{--row:48px;--hit:44px;--ctl:min(300px,58%);--pad:12px;
 background:var(--t-field) 0 0/200% 100%;display:block;
 padding:max(10px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
${T} .glass{width:100%;height:100%;grid-template:auto minmax(0,1fr) auto/178px minmax(0,560px);column-gap:18px}
${T} .top{padding-bottom:8px;min-height:44px}
${T} .tabs{grid-row:2/4;height:100%;overflow:auto;scrollbar-width:none}
${T} .tab{flex:none;height:48px;padding:0 12px;gap:10px;letter-spacing:.02em}
${T} .tab .ic{width:18px;height:18px}
${T} .cols{height:100%;touch-action:pan-y}
${T} .panel>.item{font-size:var(--label);min-height:var(--row)}
${T} .panel>.act{padding-right:0}
${T} .opts{gap:8px}
${T} .ar svg{width:20px;height:20px}
${T} .desc{margin:0;padding:4px 12px 0;min-height:20px}
${T} #trial-back .pb :is(.kb,.gp){display:none}
${T} #trial-back{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;font-size:var(--t-f4)}
${T} #trial-back .ic{font-size:18px;color:var(--t-icon)}
@media(orientation:portrait){
 ${T}{--row:54px;--ctl:min(210px,58%);background:#08090beb;padding-bottom:max(20px,env(safe-area-inset-bottom))}
 ${T} .glass{grid-template:auto auto minmax(0,auto) auto/minmax(0,1fr);align-content:start}
 ${T} .cols{height:auto;max-height:100%}
 ${T} .top{padding-bottom:14px}
 ${T} .tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;grid-row:auto;height:auto;margin-bottom:16px}
 ${T} .tab{flex-direction:column;justify-content:center;gap:7px;height:62px;padding:0 2px;font-size:var(--t-f5);letter-spacing:0}
 ${T} .desc{grid-column:1;padding-top:14px}
 ${T} .ctl{letter-spacing:0}
 ${T} [data-id=palette] .seg i{letter-spacing:-.03em}
 ${T} .panel>[data-id=quality]{grid-template-columns:1fr;row-gap:12px;padding-block:14px}
}
`;
