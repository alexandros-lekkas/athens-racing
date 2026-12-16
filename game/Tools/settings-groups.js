// All panels share a row layout. DOM order is the keyboard and pad order.
import {uiIcon, ROW_ICON, OPT_ICON} from './ui-icons.js';
import {PAGES} from './settings.js';

const groups = {
  display:'Display', sound:'Sound', race:'Race',
  ...Object.fromEntries(PAGES.map(page => [page.id,page.label])),
};
const mainGroup = {quality:'display',resolution:'display',volume:'sound',mute:'sound'};

// Long choice lists need one full-width reading. A scale always shows its level.
export function kindOf(row, dynamic) {
  if (row.clamp || row.id === 'vibration') return 'slider';
  if (row.id === 'quality') return 'segmented';
  if (dynamic || row.values.length > 3 || ['palette','hands'].includes(row.id)) return 'stepper';
  if (row.values.length === 2 && row.values.every(v => typeof v === 'boolean'
    || ['On','Off'].includes(row.format ? row.format(v) : row.names?.[v]))) return 'switch';
  return 'segmented';
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'})[c]);
const CHEV = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? 'M15 5 8 12l7 7' : 'M9 5l7 7-7 7'}"/></svg>`;

const art = name => name ? uiIcon(name) : '';
const short = {gearbox:{auto:'Auto'},quality:{auto:'Auto'}};

// Offsets index the original list, even when the visual order is Off then On.
export function controlHtml(row, value, text, {name = String, sub, dynamic} = {}) {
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
  if (kind === 'segmented' || kind === 'switch') {
    const items = [...values];
    if (kind === 'switch') items.sort((a,b) => Number(isOn(a))-Number(isOn(b)));
    return `<span class="ctl seg">${items.map(v =>
      `<i data-step="${values.indexOf(v)-i}"${v === value ? ' class="on"' : ''}>${symbol(v)}${label(v)}</i>`
    ).join('')}</span>`;
  }
  return `<span class="ctl step"><i class="ar prev" data-step="-1">${CHEV(-1)}</i><b>${symbol(value)}${esc(text)}${sub ? ` <em>${esc(sub)}</em>` : ''}</b><i class="ar next" data-step="1">${CHEV(1)}</i></span>`;
}

// The active hint shares the panel heading. Keep it to two short lines.
const ABOUT = {
  quality:'Auto picks a preset for your device.',
  resolution:'Native matches your screen.',
  pedals:'Choose how to accelerate and brake.',
  padLabels:'Match prompts to your controller.',
  controls:'View or change your bindings.',
  lesson:'Drive a short practice run.',
  gearbox:'Manual lets you shift gears.',
  line:'Follow the line. Brake on red.',
  autobrake:'Auto brake rules out posting a time.',
  steerhelp:'Steady the car on keyboard.',
  stability:'Traction allows some rear slip.',
  abs:'Prevent wheel lock under braking.',
  shake:'Reduce road shake and menu motion.',
  palette:'Adjust red and green HUD cues.',
  hud:'Resize the gauges and map.',
  contrast:'Darken the HUD background.',
  throttle:'Toggle holds the accelerator.',
  hands:'Remap driving keys for one hand.',
  goal:'Leave blank for no target.',
  volume:'Set the overall sound level.',
  mute:'Silence all game audio.',
  light:'Choose the light for this run.',
  weather:'Rain and storms reduce grip.',
  ghost:'Choose a run to chase.',
};
const DAMAGE = {
  full:'Impacts can dent the car and reduce power.',
  cosmetic:'Impacts leave dents but no power loss.',
  off:'Impacts count without damage.',
};
export function settingHint(row,value) {
  return (row.id === 'damage' && DAMAGE[value]) || ABOUT[row.id] || row.about || '';
}
const labelHtml = (id,label) =>
  `<span class="id">${art(ROW_ICON(id) || ({goal:'target',ghost:'ghost',lesson:'start'})[id])}<span class="n">${esc(label)}</span></span>`;

// With Race there are nine row heights in each column, including two for Graphics.
function columnsFor(race) {
  return [['display','access'],race ? ['driving','sound'] : ['driving'],['controls',race?'race':'sound']];
}

// Modes can install raceSetup after trialMenu has created the target input.
// Move existing panels so input values, handlers and cached readings survive.
export function arrangeGrid(screen, race) {
  const panel = id => screen.querySelector(`[data-panel="${id}"]`);
  const group = panel('race');
  const hideRace = !race;
  if (group.hidden === hideRace) return;
  group.hidden = hideRace;
  for (const row of group.querySelectorAll('.item')) row.toggleAttribute('data-off',hideRace);
  const cols = screen.querySelectorAll('.col');
  columnsFor(race).forEach((col,i) => {
    for (const id of col) cols[i].append(panel(id));
  });
}

export function gridHtml(rows, touch) {
  const by = {};
  for (const row of rows) (by[row.page ?? mainGroup[row.id] ?? 'race'] ??= []).push(row);
  // Keep the two three-way choices together, ahead of the switches.
  const priority = {stability:2,damage:1};
  by.driving.sort((a,b) => (priority[b.id] || 0) - (priority[a.id] || 0));
  const columns = columnsFor(true);
  const goal = `<label class="item field" id="trial-goal" data-group="race" data-about="${ABOUT.goal}">
    ${labelHtml('goal','Target')}<span class="value"><i class="ar" data-adjust="-1">${CHEV(-1)}</i>
    <input aria-label="Target time" id="trial-target" placeholder="None" autocomplete="off" spellcheck="false" maxlength="10" inputmode="decimal">
    <i class="ar" data-adjust="1">${CHEV(1)}</i></span></label>`;
  const controls = `<button class="item act" id="trial-controls" data-group="controls" data-about="${touch?'Adjust the touch layout.':ABOUT.controls}">
    ${labelHtml('controls',touch?'Touch controls':'Controller and keys')}<i class="ar">${CHEV(1)}</i></button>`;
  const lesson = `<button class="item act" id="trial-lesson" data-group="controls" data-about="${ABOUT.lesson}" hidden>
    ${labelHtml('lesson','Lesson')}<i class="ar">${CHEV(1)}</i></button>`;
  function panel(id) {
    const items = (by[id] || []).map(row =>
      `<button class="item row" data-id="${row.id}" data-group="${id}">
        ${labelHtml(row.id,row.label)}<span class="body"><span class="opts"></span></span></button>`
    ).join('');
    return `<section class="list panel t-panel" data-panel="${id}"><div class="group-head" data-page="${id}"><h3>${groups[id]}</h3></div>${items}${id==='race'?goal:id==='controls'?controls+lesson:''}</section>`;
  }
  return `<div class="cols sheet">${columns.map(col => `<div class="col">${col.map(panel).join('')}</div>`).join('')}</div>
    <span class="desc" id="trial-desc" aria-live="polite"></span>`;
}

export function panelStep(screen, item, direction) {
  const panels = [...screen.querySelectorAll('.panel:not([hidden])')].filter(p => p.querySelector('.item:not([hidden])'));
  if (!panels.length) return null;
  const at = panels.indexOf(item?.closest('.panel'));
  return panels[at < 0 ? 0 : (at + direction + panels.length) % panels.length].querySelector('.item:not([hidden])');
}

// The same proportions in every column. Desktop rem follows the shorter
// viewport dimension. Touch uses fixed hit sizes inside one scrolling sheet.
const S = '#trial#trial#trial #trial-settings';
const T = 'html[data-touch] ' + S;
export const settingsCss = `
${S} .sheet,${S} .headbar{animation:none}
body[data-view=settings] #trial#trial::before,${S}::before,${S}::after{display:none}
body[data-view=settings][data-trial=paused][data-camera=chase]>canvas{transform:none;transition:none}
${S}{--row:3.95rem;--hit:3.05rem;--gap:1.2rem;--pad:.65rem;--label:1.31rem;--option:1.17rem;--head:1.79rem;
 position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:2rem 3.6rem 7.5rem;overflow:hidden;
 background:var(--t-scrim2);color:white;font:600 var(--label)/1.1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:uppercase}
${S} .glass{display:flex;flex-direction:column;gap:var(--gap);width:min(100%,113rem);max-height:100%;min-width:0}
${S} .top{display:flex;align-items:center;justify-content:space-between}
${S} .headbar{position:static;display:flex;align-items:center;gap:.32em;font-size:3.35rem;filter:drop-shadow(0 2px 4px #000a)}
${S} .headbar h2{font-size:inherit;text-shadow:0 1px 3px #000b}
${S} .headbar .blk{display:grid;place-items:center;font-size:.8em}
${S} .cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--gap);align-items:start;overflow:auto;overscroll-behavior:contain}
html:not([data-touch]) ${S} .cols:has([data-panel=race][hidden]){align-items:center}
${S} .col{display:flex;flex-direction:column;gap:var(--gap);min-width:0}
${S} .panel{position:static;display:block;padding:var(--pad);background:linear-gradient(#06080c33,#06080c33),var(--t-panel)}
${S} .panel:not(:has(>.item:not([hidden]):not([data-off]))){display:none}
${S} .group-head{display:flex;align-items:center;justify-content:space-between;gap:.8rem;height:3.85rem;padding:0 var(--pad);border-bottom:1px solid #ffffff30}
${S} h3{margin:0;font:700 var(--head)/1 var(--t-ui);letter-spacing:.08em}
${S} .desc{min-width:0;text-align:right;text-wrap:balance;text-transform:none;font:500 1.23rem/1.15 var(--t-ui);letter-spacing:0;color:#eee}
${S} .desc:empty{display:none}
${S} .panel>.item{position:relative;display:grid;grid-template-columns:41% minmax(0,1fr);align-items:center;justify-content:normal;
 width:100%;height:var(--row);min-height:0;margin:0;padding:0 var(--pad);gap:0;border:0;clip-path:none;border-radius:var(--t-sr);
 background:none;box-shadow:none;outline:none;color:#ebebee;font:600 var(--label)/1.1 var(--t-ui);text-transform:uppercase;
 letter-spacing:.035em;text-align:left;cursor:pointer;animation:none;transition:none}
${S} .panel>.item+.item{box-shadow:inset 0 1px var(--t-line)}
${S} .panel>.item:focus-within{color:white;background-color:var(--t-red-lo);background-image:linear-gradient(#ff432f44,transparent);
 box-shadow:var(--t-onb);transition:background-color var(--t-d) var(--t-ease)}
${S} .panel>.item:active{filter:brightness(.8)}
${S} .panel .id{position:static;display:flex;align-items:center;min-width:0;height:auto;gap:.48em;margin:0;padding:0;background:none;clip-path:none;color:inherit}
${S} .panel .id::before,${S} .panel .id::after,${S} .panel .n::after{content:none}
${S} .panel .id .ic{font-size:1.33em;color:var(--t-icon)}
${S} :is([data-id=shake],[data-id=vibration],[data-id=abs],[data-id=autobrake]) .id .ic{font-size:1.52em;margin-inline:-.063em}
${S} .item:focus-within .id .ic{color:var(--t-onicon)}
${S} .panel .n{font:inherit;white-space:nowrap}
${S} .panel .body{display:block;min-width:0;margin:0;width:100%}
${S} .opts{display:flex;align-items:center;justify-content:flex-end;gap:.65em;width:100%}
${S} .ctl,${S} .value{display:flex;align-items:center;width:100%;height:var(--hit);background:#101115de;
 border-radius:var(--t-sr);box-shadow:inset 0 0 0 1px #ffffff2b;font:600 var(--option)/1 var(--t-ui);letter-spacing:.025em}
${S} .ctl i,${S} .ctl b,${S} .ctl em{font:inherit;letter-spacing:inherit}
${S} .ctl .ic{font-size:1.38em}
${S} [data-id=padLabels] .ctl .ic{font-size:min(32px,calc(var(--hit)*.92))}
${S} [data-id=padLabels] .ctl .auto{font-size:1.55em}
${S} .seg i,${S} .step b{display:flex;align-items:center;justify-content:center;gap:.4em;flex:1 auto;height:100%;white-space:nowrap;color:#d8d9df}
${S} .seg:not(:has(i:nth-child(3))){display:grid;grid-template-columns:1fr 1fr}
${S} .seg i.on{color:var(--t-red-hi);box-shadow:inset 0 0 0 1px var(--t-red);border-radius:var(--t-sr)}
${S} .step b{color:white}
${S} .step em{color:#ddd}
${S} .item:focus-within .seg i.on{color:white;box-shadow:inset 0 0 0 1px white}
${S} .panel .ar{font-size:var(--option);display:grid;place-items:center;width:var(--hit);height:var(--hit);margin:0;flex:none;opacity:1;visibility:visible;color:#dedfe5}
${S} .ar svg{width:1.3em;height:1.3em;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
${S} .panel>.act{grid-template-columns:1fr auto}
${S} .panel>[data-id=quality]{grid-template-columns:1fr;grid-template-rows:1fr 1fr;height:calc(2 * var(--row));padding-block:.3rem}
${S} [data-id=quality] .seg{display:grid;grid-template-columns:repeat(5,1fr)}
/* Keep the scratch visible at 22px or larger. Smaller controls show just the names. */
${S} [data-id=damage] .seg{container:damage / inline-size;display:grid;grid-template-columns:1fr 1.5fr 1fr}
${S} [data-id=damage] .seg .ic{display:none}
@container damage (min-width:300px){
 ${S} [data-id=damage] .seg .ic{display:block;font-size:max(22px,1.25em)}
}
${S} .slider{position:relative;flex:1;background:none;box-shadow:none}
${S} .track{position:absolute;inset:auto .22em;height:.24em;background:#ffffff55;border-radius:2px}
${S} .fill{position:absolute;inset:0 auto 0 0;width:calc(100% * var(--v));background:var(--t-red)}
${S} .item:focus-within .fill{background:white}
${S} .knob{position:absolute;top:50%;left:calc(100% * var(--v));width:.28em;height:1.24em;margin:-.62em 0 0 -.14em;border-radius:1px;background:white;box-shadow:0 0 3px #0008}
${S} .hits{position:absolute;inset:0;display:flex}
${S} .hits i{flex:1}
${S} .hits i:first-child,${S} .hits i:last-child{flex:.5}
${S} .val,${S} .value input{font:var(--t-numw) calc(var(--label)*1.15)/1 var(--t-num);text-align:right;letter-spacing:0}
${S} .val{min-width:3.3em}
${S} .silent .val{font:600 var(--option)/1 var(--t-ui);color:#eee}
${S} .value{margin:0;gap:0}
${S} .value input{width:100%;min-width:0;margin:0;padding:0;outline:none;border:none;box-shadow:none;clip-path:none;background:none;color:white;text-align:center;caret-color:white}
${S} .value input::placeholder{text-transform:uppercase;font:600 var(--option)/1 var(--t-ui);color:#eee}
${S} .field.bad .value::before{content:none}
${S} .field.bad .value{box-shadow:inset 0 0 0 2px var(--t-red-hi)}
${S} .field.bad .n::after{content:"Invalid";margin-left:.4em;font-size:.86em}
html:not([data-touch]) body[data-view=settings] #trial#trial#trial #trial-prompts{bottom:1.9rem;left:max(3.6rem,50% - 56.5rem);min-height:4.4rem;margin-left:0;padding:.7rem 1.1rem;gap:1.9rem;font-size:1.45rem}
body[data-view=settings] #trial-prompts .shoulders{display:flex;gap:.28em}
body[data-view=settings] #trial#trial#trial #trial-prompts .shoulders .cap{border-radius:.75rem .75rem var(--t-kr) var(--t-kr);padding:0 .52rem}
${S} .acts{display:flex;position:static;background:none;box-shadow:none}
${S} .acts:not(:has(.item:not([hidden]):not([data-off]))){display:none}
${S}.setup .glass{max-width:54rem}
${S}.setup .cols{display:block}
${S}.setup .group-head{display:none}
${S} #trial-pad-preview{position:static;font:600 1.55rem/1 var(--t-ui);padding:1.1rem 1.4rem;border:none;border-radius:var(--t-r);background:var(--t-panel-flat)}
${S} #trial-pad-done{width:auto}
${T}{--row:52px;--hit:44px;--label:16px;--option:15px;--head:19px;--gap:10px;--pad:8px;
 padding:max(8px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
${T} .glass{height:100%;width:min(100%,720px);gap:14px}
${T} .headbar{font-size:26px}
${T} .cols{grid-template-columns:minmax(0,1fr);scrollbar-width:thin;touch-action:pan-y}
${T} .col{display:contents}
${T} .cols::after{content:"";position:sticky;bottom:0;height:16px;margin-top:calc(-1 * var(--gap));pointer-events:none;background:linear-gradient(transparent,#05060888)}
${T} .group-head{height:46px;gap:14px}
${T} .desc{font-size:15px}
${T} #trial-back .pb :is(.kb,.gp){display:none}
${T} #trial-back{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;font-size:16px}
${T} #trial-back .ic{font-size:20px;color:var(--t-red)}
${T} #trial-back:focus .ic{color:white}
@media(min-width:531px){
 ${T} .panel>[data-id=quality]{grid-template-columns:41% minmax(0,1fr);grid-template-rows:1fr;height:var(--row);padding-block:0}
}
@media(max-width:530px){
 ${T} .group-head{height:56px}
 ${T} .desc{font-size:13px}
 ${T} [data-id=quality] .seg{font-size:12px}
 ${T} .panel>.row,${T} .panel>.field{grid-template-columns:1fr;gap:5px;height:auto;padding-block:8px}
}
`;
