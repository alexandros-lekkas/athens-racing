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
import {STAGES} from './modes.js';

// Design "a": an event list drawn as a timing tower. One slab per run, all the
// same width and height, the whole tower leaning on the game's 10 degree
// diagonal (both slab ends and every column run parallel to it). Each slab:
// a hard block (stage number or the mode's glyph), the name over a strip of
// the coast with the run's stretch lit, the distance, and one record column
// (the best and its medal, or the next medal's target, dimmed). The course
// family (full run and four stages) sits above the other modes. Focus turns
// the block red, lights the slab and punches it past the diagonal; the run
// the title will start carries a white bar beside its block.
const K=.1763;            // tan 10 degrees
const Y0=12.4,H=4.8,GAP=.42,GROUP=1.3,BACK_GAP=1.86,X0=1.2;
const LIGHT={day:'sun',golden:'lowsun',dusk:'sunset',night:'moon'};
const svg=d=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
// A chequered flag for the full run; a padlock for a mode still to come.
const CHEQUER=svg('<path d="M3 1.5h2.4v21H3z"/><path fill-rule="evenodd" d="M6.6 3H21v10H6.6zM6.6 3h4.8v3.33H6.6zm4.8 3.33h4.8v3.34h-4.8zM16.2 3H21v3.33h-4.8zM6.6 9.67h4.8V13H6.6zm9.6 0H21V13h-4.8z"/>');
const LOCK=svg('<path d="M7 10V7.5a5 5 0 0 1 10 0V10" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M4.5 10h15v11.5h-15z"/>');

export function modeSelect(kit){
  const {head,back,icon,GO,formatTime,shortTime,medalDisc}=kit;
  const html=`${head('flag','<h2>Modes</h2>')}
 <nav id="trial-mode-list" class="ms-list"><button class="item ms-back" id="trial-modes-back">${back}</button></nav>`;

  // The lit stretch of the coast: four sector cells, proportional to length.
  const strip=on=>`<span class="ms-strip">${STAGES.map((s,i)=>`<i${on(i)?' class="on"':''} style="flex:${s.length}"></i>`).join('')}</span>`;
  const stageOf=e=>{
    if(e.stage)return e.stage;
    const n=(e.note||'').toLowerCase();
    const i=STAGES.findIndex(s=>n.includes(s.name.toLowerCase()));
    return i<0?null:i+1;
  };
  const lightOf=e=>{
    const n=(e.note||'').toLowerCase();
    return Object.keys(LIGHT).find(k=>n.includes(k))??'day';
  };
  function block(e){
    if(e.kind==='stage')return `<b>${e.stage}</b>`;
    if(e.kind==='full')return CHEQUER;
    if(e.kind==='daily')return icon(LIGHT[lightOf(e)]);
    if(e.kind==='reverse')return `<span class="ms-flip">${icon('mode')}</span>`;
    return icon('slip');
  }
  function record(e){
    if(e.soon)return `<span class="ms-rec ms-lock">${LOCK}</span>`;
    const value=t=>e.kind==='drift'?Math.round(t).toLocaleString('en-US')+'<small>pts</small>':formatTime(t);
    if(Number.isFinite(e.best))return `<span class="ms-rec"><span class="ms-md">${e.medal?medalDisc(e.medal):'<i class="ms-ring"></i>'}</span><b>${value(e.best)}</b></span>`;
    if(e.next)return `<span class="ms-rec ms-next"><span class="ms-md">${medalDisc(e.next)}</span><b>${e.kind==='drift'?value(e.next.time):shortTime(e.next.time)}</b></span>`;
    return '<span class="ms-rec"></span>';
  }
  function name(e){
    const words=e.name.split(' ');
    return e.kind==='full'&&words.length>1?`${words.slice(0,-1).join(' ')} <span class="ms-lt">${words.at(-1)}</span>`:e.name;
  }
  function row(e,i,y,current){
    const stage=e.kind==='stage'?e.stage:e.kind==='daily'?stageOf(e):null;
    const lit=e.kind==='full'||e.kind==='reverse'?()=>true:stage?k=>k===stage-1:()=>false;
    const km=e.km??(stage?+(STAGES[stage-1].length/1000).toFixed(1):null);
    const cls=`ms-ev ms-${e.kind}${e.id===current?' ms-cur':''}${e.soon?' ms-soon':''}`;
    const inner=`<i class="ms-b">${block(e)}</i><i class="ms-c"></i>
<span class="ms-name"><span class="ms-t">${name(e)}</span>${strip(lit)}</span>
<span class="ms-km">${km==null?'':km.toFixed(1)+'<small>km</small>'}</span>${record(e)}`;
    const style=`style="--y:${y.toFixed(2)};--i:${i}"`;
    return e.soon?`<div class="${cls}" aria-disabled="true" ${style}>${inner}</div>`
      :`<button class="item ${cls}" data-run="${e.id}" ${style}>${inner}${GO}</button>`;
  }

  const css=`
/* Design a: the timing tower. Placed right of the car on the title. */
body[data-trial=menu] #trial #trial-modes{left:calc(50% - 3rem);
 background:linear-gradient(90deg,transparent,#050a1240 16rem,#050a1270)}
#trial #trial-modes{--W:48rem;--h:${H}rem;--pop:3.8rem;--x0:${X0}}
#trial #trial-modes .headbar{left:calc((var(--x0) + (var(--yb,57) - 3.6)*${K})*1rem);min-width:0;padding-right:0;text-shadow:0 .2rem .6rem #000b}
#trial #trial-modes .headbar .blk{width:5rem;padding-left:0;font-size:3.1rem}
#trial #trial-modes h2{margin-left:1.4rem;font-size:4.6rem}
#trial .ms-list{position:absolute;inset:0;margin:0}
#trial #trial-modes .ms-ev{position:absolute;top:calc(var(--y)*1rem);left:calc((var(--x0) + (var(--yb) - var(--y))*${K})*1rem);
 width:var(--W);height:var(--h);margin:0;padding:0;display:flex;align-items:center;
 background:linear-gradient(90deg,#0a1019eb,#0c1521e0 62%,#111d2bd6);box-shadow:inset 0 .1rem #d6ebff1c;
 clip-path:polygon(calc(var(--h)*${K}) 0,100% 0,calc(100% - var(--h)*${K}) 100%,0 100%);
 -webkit-backdrop-filter:blur(.6rem);backdrop-filter:blur(.6rem);color:#e6ecf3;white-space:nowrap;text-transform:uppercase;
 transition:width .12s var(--out);animation:ms-in .2s var(--out) calc(var(--i)*16ms) backwards}
@keyframes ms-in{from{translate:-1.4rem 0}}
/* The block: a stage's number or the mode's glyph. */
#trial-modes .ms-b{flex:none;width:5rem;height:100%;display:grid;place-items:center;padding-left:calc(var(--h)*${K}*.5);
 background:#1d2835;color:#c6d0db;font:italic 900 3rem/1 var(--display);font-style:normal;
 clip-path:polygon(calc(var(--h)*${K}) 0,100% 0,calc(100% - var(--h)*${K}) 100%,0 100%)}
#trial-modes .ms-b b{font:italic 900 3rem/1 var(--display);margin-right:.2rem}
#trial-modes .ms-b svg.ic{width:2.5rem;height:2.5rem}
#trial-modes .ms-flip svg{transform:scaleX(-1)}
/* The run the title will start: a white bar beside its block. */
#trial-modes .ms-c{flex:none;width:.45rem;height:100%;margin:0 .45rem 0 .1rem;transform:skewX(-10deg)}
#trial-modes .ms-cur .ms-c{background:#fff}
/* Name over the coast strip; the strip's cells are the four stages. */
#trial-modes .ms-name{flex:none;width:19.4rem;display:flex;flex-direction:column;justify-content:center;gap:.5rem;margin-left:.5rem}
#trial-modes .ms-t{font:italic 800 2.6rem/1 var(--display);letter-spacing:.01em}
#trial-modes .ms-lt{font-weight:600;color:#cfd9e4}
#trial-modes .ms-strip{display:flex;gap:.22rem;width:17.6rem;height:.32rem}
#trial-modes .ms-strip i{display:block;height:100%;background:#ffffff1f}
#trial-modes .ms-strip i.on{background:#cfdbe8}
#trial-modes .ms-km{flex:none;width:5.4rem;display:flex;align-items:baseline;justify-content:flex-end;font:italic 800 2.4rem/1 var(--display);color:#c9d3de}
#trial-modes small{margin-left:.3rem;font:600 1.45rem/1 var(--display);color:var(--mute);letter-spacing:.03em}
/* The record: a medal disc at a fixed place, the time right-aligned. */
#trial-modes .ms-rec{flex:none;width:12.4rem;margin-left:2.4rem;display:flex;align-items:center}
#trial-modes .ms-md{flex:none;width:2.6rem;display:grid;place-items:center}
#trial-modes .ms-md .mdi{font-size:2.5rem}
#trial-modes .ms-rec b{flex:1;text-align:right;font:italic 800 2.9rem/1 var(--display);color:#fff;letter-spacing:0}
#trial-modes .ms-next .ms-md{opacity:.5}
#trial-modes .ms-next b{font-weight:600;font-size:2.5rem;color:var(--mute)}
#trial-modes .ms-ring{display:block;width:2.1rem;height:2.1rem;border-radius:50%;box-shadow:inset 0 0 0 .2rem #ffffff38}
#trial-modes .ms-lock{justify-content:flex-end;color:#7a8696}
#trial-modes .ms-lock svg.ic{width:2rem;height:2rem}
/* Focus: a red block, a lit slab, punched past the diagonal. */
#trial #trial-modes .ms-ev:focus{width:calc(var(--W) + var(--pop));color:#fff;
 background:radial-gradient(ellipse 60% 120% at 20% 0,#cfeaff30,transparent),linear-gradient(158deg,#34506aee,#11253aef);box-shadow:inset 0 .12rem #e2f2ff70}
#trial #trial-modes .ms-ev:focus .ms-b{background:linear-gradient(163deg,var(--accent),#c3171a);color:#fff}
#trial #trial-modes .ms-ev:focus .ms-t{font-weight:900}
#trial #trial-modes .ms-ev:focus .ms-lt{font-weight:600;color:#e8f0f8}
#trial #trial-modes .ms-ev:focus .ms-strip i.on{background:#fff}
#trial #trial-modes .ms-ev:focus .ms-next b{color:#c3cdd8}
#trial #trial-modes .ms-ev:focus .ms-next .ms-md{opacity:.8}
#trial #trial-modes .ms-ev .go{position:absolute;right:calc(var(--h)*${K} + .4rem);top:50%;margin:0;translate:0 -50%}
#trial[data-input=pad] #trial-modes .ms-ev:focus .go{display:grid}
/* Still to come: a quieter slab, the glyph and name dimmed, a padlock for the record. */
#trial #trial-modes .ms-soon{background:linear-gradient(90deg,#0a101999,#0c152180);box-shadow:none;color:#8d99a7;cursor:default}
#trial-modes .ms-soon .ms-b{background:#151d27b3;color:#6e7b8a}
#trial-modes .ms-soon .ms-strip i{background:#ffffff12}
#trial-modes .ms-soon .ms-strip i.on{background:#ffffff40}
#trial-modes .ms-soon .ms-km{color:#7d8896}
/* Back: a short plate on the same diagonal. */
#trial #trial-modes .ms-back{position:absolute;top:calc(var(--yb)*1rem);left:calc(var(--x0)*1rem);height:4.4rem;padding:0 2.4rem 0 2.2rem;
 background:#0a1019d9;clip-path:polygon(calc(4.4rem*${K}) 0,100% 0,calc(100% - 4.4rem*${K}) 100%,0 100%);
 font:italic 800 2.4rem/1 var(--display);color:#e6ecf3;animation:ms-in .2s var(--out) .14s backwards}
#trial #trial-modes .ms-back .pb{gap:1rem}
#trial #trial-modes .ms-back:focus{background:var(--selection);box-shadow:inset 0 .12rem #e2f2ff61;color:#fff}
@media(prefers-reduced-motion:reduce){#trial #trial-modes .ms-ev{transition:none}}
`;

  // Phone (844x390 landscape): two columns, the course family left, the
  // other modes and Back right; every row a 48 px tap target.
  const touchCss=`
#trial-modes .ms-list{display:grid;width:100%;max-width:none;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(5,auto);grid-auto-flow:column;gap:6px 10px}
#trial-modes .ms-ev{display:grid;grid-template-columns:30px 4px minmax(0,1fr) 48px 96px;align-items:center;gap:0;min-height:48px;padding:0 12px 0 0;
 background:#101924ee;color:#e6ecf3;clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);touch-action:manipulation;cursor:pointer}
#trial-modes .ms-b{display:grid;place-items:center;align-self:stretch;padding-left:4px;background:#1d2835;color:#c6d0db;font:italic 900 21px/1 var(--display);
 clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%)}
#trial-modes .ms-b b{font:inherit}
#trial-modes .ms-b svg.ic{width:17px;height:17px}
#trial-modes .ms-flip{display:block}
#trial-modes .ms-flip svg{transform:scaleX(-1)}
#trial-modes .ms-c{display:block;align-self:stretch;transform:skewX(-10deg)}
#trial-modes .ms-cur .ms-c{background:#fff}
#trial-modes .ms-name{display:flex;flex-direction:column;gap:4px;min-width:0;padding-left:9px}
#trial-modes .ms-t{display:block;font:italic 800 19px/1 var(--display);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#trial-modes .ms-lt{font-weight:600;color:#cfd9e4}
#trial-modes .ms-strip{display:flex;gap:2px;width:min(100%,120px);height:3px}
#trial-modes .ms-strip i{display:block;height:100%;background:#ffffff24}
#trial-modes .ms-strip i.on{background:#cfdbe8}
#trial-modes .ms-km{display:flex;align-items:baseline;justify-content:flex-end;font:italic 800 17px/1 var(--display);color:#c9d3de}
#trial-modes small{display:inline;margin-left:2px;font:600 11px/1 var(--display);color:var(--mute)}
#trial-modes .ms-rec{display:flex;align-items:center;justify-content:flex-end;gap:5px}
#trial-modes .ms-md{display:block}
#trial-modes .mdi{display:block;font-size:16px}
#trial-modes .ms-rec b{font:italic 800 18px/1 var(--display);color:#fff}
#trial-modes .ms-next .ms-md{opacity:.5}
#trial-modes .ms-next b{font-weight:600;font-size:17px;color:var(--mute)}
#trial-modes .ms-ring{display:block;width:13px;height:13px;border-radius:50%;box-shadow:inset 0 0 0 2px #ffffff38}
#trial-modes .ms-lock{color:#7a8696}
#trial-modes .ms-lock svg.ic{width:14px;height:14px}
#trial-modes .ms-ev:focus{background:linear-gradient(158deg,#34506a,#11253a)}
#trial-modes .ms-ev:focus .ms-b{background:var(--accent);color:#fff}
#trial-modes .ms-ev:active{background:#fff;color:var(--ink)}
#trial-modes .ms-soon{background:#0d141d99;color:#8d99a7;cursor:default}
#trial-modes .ms-soon .ms-b{background:#151d27b3;color:#6e7b8a}
#trial-modes .ms-soon .ms-strip i.on{background:#ffffff40}
#trial-modes .ms-back{display:flex;align-items:center;justify-content:center;min-height:48px;background:#283646;
 clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);font:italic 800 19px/1 var(--display)}
@media(orientation:portrait){#trial-modes .ms-list{grid-template-columns:1fr;grid-template-rows:none;grid-auto-flow:row}}
`;

  return {html,css,touchCss,render(entries,current,root){
    const list=root.querySelector('#trial-mode-list'),backBtn=root.querySelector('#trial-modes-back');
    // The course family first, then the other modes, a small gap between.
    let y=Y0,last=null;
    const rows=entries.map((e,i)=>{
      const family=e.kind==='full'||e.kind==='stage';
      if(last!=null&&family!==last)y+=GROUP;
      last=family;
      const html=row(e,i,y,current);
      y+=H+GAP;
      return html;
    });
    const yb=y-GAP+BACK_GAP;
    root.style.setProperty('--yb',yb.toFixed(2));
    for(const el of list.querySelectorAll('.ms-ev'))el.remove();
    backBtn.insertAdjacentHTML('beforebegin',rows.join(''));
    // Match the pad's face buttons to the prompt bar (A may be a cross).
    const ref=root.parentElement?.querySelector('[data-button=A]:not(#trial-modes *)');
    if(ref)for(const go of list.querySelectorAll('.go')){
      go.dataset.k=ref.dataset.k;go.classList.toggle('position',ref.classList.contains('position'));
      if(ref.hasAttribute('aria-label'))go.setAttribute('aria-label',ref.getAttribute('aria-label'));
    }
  }};
}
