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
// Design "c": a pit wall. On the left a timing tower, one slab per way to
// drive, the full run above its four stages and the other modes below; every
// slab ends on the screen's 10 degree diagonal. On the right, across a
// parallel gutter, a card for the focused entry runs off the right edge: its
// name on a red block, where it lies on the coast, the best and the next
// medal. Its lines sit on the tower's own row grid. The current run carries a
// white chip. Coming modes are hatched and cannot take focus.
const K=Math.tan(10*Math.PI/180);
// Tower: top, the diagonal at the screen's top edge, row heights, gaps.
const TOP=13,E=66,TALL=6.6,ROW=4.8,GAP=.4,GROUP=2.2,GUTTER=4.5;
const LIGHT={day:'sun',golden:'lowsun',dusk:'sunset',night:'moon'};
const fix=v=>+v.toFixed(3);

export function modeSelect(kit){
  const {icon,head,back,GO,formatTime,shortTime,medalDisc}=kit;
  // The card's lines share the tower's grid: the name beside the full run,
  // then the coast, the best and the next medal beside the first stages.
  const lines=[['name',TALL]];
  for(const id of ['coast','best','next'])lines.push([id,ROW]);
  let y=TOP;
  const card=lines.map(([id,h])=>{const top=y;y+=h+GAP;return {id,top,h,foot:top+h};});
  const L0=E+GUTTER,left=L0-K*card.at(-1).foot;
  const cardHtml=card.map(l=>`<div class="ml ml-${l.id}" style="top:${fix(l.top)}rem;--h:${l.h}rem;--o:${fix(L0-K*l.foot-left)}rem"></div>`).join('');
  const html=`${head('flag','<h2>Modes</h2>')}
 <nav class="mtower" id="trial-mode-list"></nav>
 <div class="mcard" style="left:${fix(left)}rem" aria-hidden="true">${cardHtml}</div>
 <button class="item mback" id="trial-modes-back">${back}</button>
 <span class="mgo" hidden>${GO}</span>`;

  const time=(e,t)=>e.kind==='drift'?Math.round(t).toLocaleString('en-US'):formatTime(t);
  const target=(e,t)=>e.kind==='drift'?Math.round(t).toLocaleString('en-US'):shortTime(t);
  const lightOf=e=>Object.keys(LIGHT).find(k=>new RegExp('\\b'+k+'\\b','i').test(e.note||''));
  // The chip names the entry without words: a stage's number, or a drawing.
  const chip=e=>e.kind==='stage'?`<b>${e.stage}</b>`:icon(e.kind==='full'?'flag':e.kind==='reverse'?'back':e.kind==='drift'?'slip':LIGHT[lightOf(e)]??'sun');
  // The tower's record: the best and its medal, else the next medal's time.
  const record=e=>{
    if(e.soon)return '<b class="t">Soon</b><span class="d"></span>';
    if(Number.isFinite(e.best))return `<b class="t">${time(e,e.best)}</b><span class="d">${e.medal?medalDisc(e.medal):''}</span>`;
    if(e.next)return `<b class="t aim">${target(e,e.next.time)}</b><span class="d aim">${medalDisc(e.next)}</span>`;
    return '<b class="t"></b><span class="d"></span>';
  };
  let byId=new Map(),stages=[];
  // Which stretches of the coast an entry drives, as stage numbers.
  const stretch=e=>{
    if(e.kind==='full'||e.kind==='reverse')return stages.map(s=>s.stage);
    if(e.stage)return [e.stage];
    const s=stages.find(s=>new RegExp('\\b'+s.name+'\\b','i').test(e.note||''));
    return s?[s.stage]:[];
  };
  function paint(root,e){
    const ml=id=>root.querySelector('.ml-'+id);
    ml('name').innerHTML=`<span class="blk">${chip(e)}</span><span class="nm">${e.name}</span>`;
    const lit=stretch(e);
    ml('coast').innerHTML=`<span class="bar${e.kind==='reverse'?' rev':''}">${stages.map(s=>`<i class="${lit.includes(s.stage)?'on':''}" style="flex:${s.km}"></i>`).join('')}</span>`+
      (e.km?`<span class="km">${e.km.toFixed(1)} km</span>`:'');
    const has=Number.isFinite(e.best);
    ml('best').innerHTML=`<span class="lb">Best</span><b class="t${has?'':' none'}">${has?time(e,e.best):'—'}</b>`+
      (e.medal?`<span class="medal ${e.medal.id}">${medalDisc(e.medal)}${e.medal.name}</span>`:'');
    const next=ml('next');
    next.hidden=!e.next;
    if(e.next)next.innerHTML=`<span class="lb medal ${e.next.id}">${medalDisc(e.next)}${e.next.name}</span><b class="t aim">${target(e,e.next.time)}</b>`+
      (has?`<span class="gap behind">+${Math.abs(e.best-e.next.time).toFixed(3)}</span>`:'');
  }
  return {html,css,touchCss,render(entries,current,root){
    const list=root.querySelector('#trial-mode-list'),go=root.querySelector('.mgo');
    // The A chip moves onto the focused row; keep it out of the rebuild.
    go.append(...root.querySelectorAll('.mgo .go,.mrow .go'));
    byId=new Map(entries.map(e=>[e.id,e]));
    stages=entries.filter(e=>e.kind==='stage').sort((a,b)=>a.stage-b.stage);
    const main=entries.filter(e=>e.kind==='full'||e.kind==='stage'),more=entries.filter(e=>!main.includes(e));
    let y=TOP;
    const row=(e,i,group)=>{
      if(group&&!i)y+=GROUP-GAP;
      const h=e.kind==='full'?TALL:ROW,top=y;y+=h+GAP;
      const tag=e.soon?'div':'button',cls=`mrow ${e.kind}${e.soon?' soon':' item'}${e.id===current?' cur':''}`;
      return `<${tag} class="${cls}"${e.soon?'':` data-run="${e.id}"`} style="top:${fix(top)}rem;--h:${h}rem;--w:${fix(E-K*top)}rem">`+
        `<span class="chip">${chip(e)}</span><span class="nm">${e.name}${e.note?`<small>${e.note}</small>`:''}</span>`+
        `<span class="rec">${record(e)}<span class="gos"></span></span></${tag}>`;
    };
    list.innerHTML=main.map((e,i)=>row(e,i,false)).join('')+more.map((e,i)=>row(e,i,true)).join('');
    paint(root,byId.get(current)??main[0]);
    if(!root.dataset.modeWired){
      root.dataset.modeWired='1';
      root.addEventListener('focusin',ev=>{
        const item=ev.target.closest?.('[data-run]'),e=item&&byId.get(item.dataset.run);
        if(!e)return;
        paint(root,e);
        const key=root.querySelector('.go');
        if(key)item.querySelector('.gos').append(key);
      });
    }
  }};
}

const css=`
body[data-trial] #trial #trial-modes{left:0;background:linear-gradient(90deg,#050910b8,#05091066 42%,#0509102e 58%,#050910a6),linear-gradient(180deg,#050910a0,transparent 26%,transparent 72%,#050910b0)}
/* ---- The tower: slabs off the left edge, ending on the diagonal ---- */
#trial-modes .mtower{position:absolute;inset:0;pointer-events:none}
#trial-modes .mrow{position:absolute;left:0;height:var(--h);width:var(--w);padding:0;display:flex;align-items:center;pointer-events:auto;
 background:linear-gradient(90deg,#0a1019e8,#0e1824d9 70%,#13213199);color:var(--soft);white-space:nowrap;
 clip-path:polygon(0 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);box-shadow:inset 0 .1rem #d8ecff1c}
#trial #trial-modes .mrow.item{animation:none}
#trial-modes .chip{position:absolute;left:6rem;top:.8rem;bottom:.8rem;width:4.4rem;display:grid;place-items:center;background:var(--ink);color:#c4cbd2;
 clip-path:polygon(calc((var(--h) - 1.6rem)*var(--k)) 0,100% 0,calc(100% - (var(--h) - 1.6rem)*var(--k)) 100%,0 100%)}
#trial-modes .chip b{font:italic 900 3rem/1 var(--display)}
#trial-modes .chip svg{font-size:2.3rem}
#trial-modes .mrow .nm{position:absolute;left:12.4rem;display:flex;align-items:baseline;gap:1.4rem;font:italic 800 3rem/1 var(--display);letter-spacing:.01em}
#trial-modes .mrow .nm small{font:italic 800 1.9rem/1 var(--display);letter-spacing:.04em;color:var(--mute)}
#trial-modes .mrow.full .nm{font-size:3.4rem;font-weight:900;color:#fff}
#trial-modes .rec{position:absolute;left:37rem;top:0;bottom:0;display:flex;align-items:center}
#trial-modes .rec .t{width:12rem;text-align:right;font:italic 800 2.8rem/1 var(--display);color:#fff;letter-spacing:0}
#trial-modes .rec .t.aim{color:var(--mute);font-size:2.5rem}
#trial-modes .rec .d{width:5rem;display:grid;place-items:center}
#trial-modes .rec .mdi{font-size:2.6rem}
#trial-modes .rec .d.aim .mdi{opacity:.5}
#trial-modes .gos{width:3.6rem;display:grid;place-items:center}
#trial #trial-modes .gos .go{margin:0}
#trial[data-input=pad] #trial-modes .mrow:focus .gos .go{display:grid}
/* Current: a white chip. Focus: the slab steps past the diagonal on the selection glass. */
#trial-modes .mrow.cur .chip{background:#fff;color:var(--ink)}
#trial #trial-modes .mrow.item:focus{width:calc(var(--w) + 2rem);background:var(--selection);box-shadow:inset 0 .12rem #e2f2ff61,inset 0 -.16rem #02081352;color:#fff}
#trial-modes .mrow.item:focus .nm small{color:#d5dee8}
/* Coming: hatched, dimmed, never focused. */
#trial-modes .mrow.soon{pointer-events:none;color:#6c7886;box-shadow:none;
 background:repeating-linear-gradient(100deg,#0a101ab3 0 .9rem,#121a25b3 .9rem 1.05rem)}
#trial-modes .mrow.soon .chip{background:#0c1015a6;color:#56616e}
#trial-modes .mrow.soon .nm small{color:#56616e}
#trial-modes .mrow.soon .t{font:italic 800 1.9rem/1 var(--display);letter-spacing:.08em;color:#6c7886}
/* ---- The card: lines off the right edge, starting on a parallel diagonal ---- */
#trial-modes .mcard{position:absolute;top:0;right:0;bottom:0;pointer-events:none}
#trial-modes .ml{position:absolute;left:0;right:0;height:var(--h);display:flex;align-items:center;padding-left:5rem;
 background:linear-gradient(90deg,#0a1019eb,#0e1824dd 45%,#0e182499);box-shadow:inset 0 .1rem #d8ecff1c;
 clip-path:polygon(calc(var(--o) + var(--h)*var(--k)) 0,100% 0,100% 100%,var(--o) 100%)}
#trial-modes .ml-name{padding-left:var(--o);background:linear-gradient(90deg,#161c25f2,#161c25d9 55%,#161c2599)}
#trial-modes .ml-name .blk{flex:none;width:9rem;height:100%;display:grid;place-items:center;background:var(--accent);color:#fff;
 clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%)}
#trial-modes .ml-name .blk b{font:italic 900 4.4rem/1 var(--display)}
#trial-modes .ml-name .blk svg{font-size:3.2rem}
#trial-modes .ml-name .nm{margin-left:1.8rem;font:italic 900 4.2rem/1 var(--display);letter-spacing:.005em;color:#fff}
#trial-modes .ml-coast{gap:2.2rem}
#trial-modes .bar{width:33rem;height:1.25rem;display:flex;gap:.4rem}
#trial-modes .bar i{height:100%;background:#33404f;transform:skewX(-10deg)}
#trial-modes .bar i.on{background:#fff}
#trial-modes .bar.rev{flex-direction:row-reverse}
#trial-modes .km{font:italic 800 2.4rem/1 var(--display);letter-spacing:.03em;color:var(--soft)}
#trial-modes .ml .lb{width:13rem;display:flex;align-items:center;gap:.8rem;font:italic 800 2.2rem/1 var(--display);letter-spacing:.04em;color:var(--mute)}
#trial-modes .ml .lb.medal{color:var(--m)}
#trial-modes .ml .mdi{font-size:2.6rem}
#trial-modes .ml .t{width:13rem;text-align:right;font:italic 900 3.6rem/1 var(--display);color:#fff;letter-spacing:0}
#trial-modes .ml .t.aim{font-size:3.1rem;font-weight:800;color:var(--soft)}
#trial-modes .ml .t.none{color:#5d6875}
#trial-modes .ml>.medal,#trial-modes .ml .gap{margin-left:2.6rem;font:italic 800 2.4rem/1 var(--display);letter-spacing:.03em;gap:.8rem}
#trial-modes .ml .gap{letter-spacing:0}
/* ---- Back: a short slab off the left edge, below the tower ---- */
#trial #trial-modes .mback{position:absolute;left:0;bottom:2.3rem;height:4.6rem;width:24rem;padding-left:6rem;--h:4.6rem;
 background:linear-gradient(90deg,#0a1019e8,#0e1824d9);color:var(--soft);font:italic 800 2.4rem/1 var(--display);letter-spacing:.04em;
 clip-path:polygon(0 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%)}
#trial #trial-modes .mback:focus{width:26rem;background:var(--selection);color:#fff;box-shadow:inset 0 .12rem #e2f2ff61}
@media(prefers-reduced-motion:no-preference){
 #trial-modes .mtower{animation:trial-in .18s var(--out) both}
 #trial-modes .mcard{animation:mode-card .2s var(--out) .03s both}
}
@keyframes mode-card{from{transform:translateX(1.4rem);opacity:.7}}
`;

// Phone: the tower becomes a grid (the full run across, the stages in pairs,
// the other modes in threes) with each record inline. Taps start at once.
const touchCss=`
#trial #trial-modes{left:0}
#trial-modes .mcard,#trial-modes .mgo,#trial-modes .gos{display:none}
#trial-modes .mtower{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;width:min(100%,820px)}
#trial-modes .mrow{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 12px 0 6px;grid-column:span 3;
 background:#141e2bee;clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);font:italic 800 19px/1 var(--display);color:var(--soft);white-space:nowrap;overflow:hidden}
#trial-modes .mrow.full{grid-column:1/-1;min-height:50px;font-size:23px;color:#fff}
#trial-modes .mrow:is(.daily,.reverse,.drift){grid-column:span 2}
#trial-modes .chip{display:grid;place-items:center;flex:none;width:30px;height:30px;margin-left:4px;background:var(--ink);color:#c4cbd2;
 clip-path:polygon(4px 0,100% 0,calc(100% - 4px) 100%,0 100%)}
#trial-modes .chip b{font:italic 900 20px/1 var(--display)}
#trial-modes .chip svg{width:17px;height:17px}
#trial-modes .mrow.cur .chip{background:#fff;color:var(--ink)}
#trial-modes .mrow.item:active{background:#fff;color:var(--ink)}
#trial-modes .nm{display:flex;align-items:baseline;gap:6px;min-width:0;overflow:hidden}
#trial-modes .nm small{font-size:14px;color:var(--mute);letter-spacing:.03em}
#trial-modes .rec{display:flex;align-items:center;gap:5px;margin-left:auto;flex:none}
#trial-modes .rec .t{font:italic 800 19px/1 var(--display);color:#fff}
#trial-modes .rec .t.aim{color:var(--mute)}
#trial-modes .rec .d{display:grid;place-items:center;width:18px}
#trial-modes .rec .mdi{display:grid;width:18px;height:18px}
#trial-modes .rec .mdi svg{width:18px;height:18px}
#trial-modes .rec .d.aim{opacity:.5}
#trial-modes .rec .d:empty{display:none}
#trial-modes .mrow.soon{color:#6c7886;background:repeating-linear-gradient(100deg,#0a101ab3 0 9px,#121a25b3 9px 11px)}
#trial-modes .mrow.soon .chip{color:#56616e}
#trial-modes .mrow.soon .t{font-size:14px;letter-spacing:.08em;color:#6c7886}
#trial-modes .mback{position:sticky;bottom:0;z-index:1;width:150px;display:flex;align-items:center;justify-content:center;min-height:44px;
 background:#283646;clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);font:italic 800 20px/1 var(--display)}
#trial-modes .mback .gp,#trial-modes .mback .kb{display:none}
`;
