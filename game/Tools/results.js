// Every finished run, for other parts of the game (lane 4's profile) without
// reaching into the timing code. Two ways to read it:
//
//  1. The event `athens:result` on window, once per finished run:
//       addEventListener('athens:result', e => e.detail)
//     detail = {v:1, run, category, date, time, counted, record,
//               sectors, hits, light}
//       run       'full' | 'stage-limanakia' | 'stage-varkiza' | 'stage-ribas' |
//                 'stage-lomvarda', 'reverse', 'drift' (Tools/modes.js); a daily
//                 gives the run it drew
//       category  '' for the full course, else its leaderboard category
//                 ('stage-varkiza', 'daily-2026-12-15', ...)
//       date      Date.now() at the line
//       time      seconds, hit and recovery charges included
//       counted   false for a run over the hit limit (#m= practice starts send nothing)
//       points    drift only: the points scored
//       record    true when it beat the stored best for this run (or category)
//       sectors   landmark sector times in seconds (full course only), else null
//       hits      hard hits; light 'day' | 'golden' | 'dusk' | 'night'
//
//  2. The summary in localStorage key `athens.results.v1` (JSON), kept up to
//     date before the event fires:
//       {v:1, runs:{[category, or run for the full course]: {best, count, last}}}
//       best   seconds of the best counted time (drift: the most points)
//       count  finished runs, counted or not; last  Date.now() of the latest
//     A missing or unreadable key reads as no results yet. Fields of older
//     builds (each run's medal, the daily streak) are left as stored and unused.
export const RESULTS_KEY='athens.results.v1';

export function readResults(store){
  try{
    const v=JSON.parse(store?.getItem(RESULTS_KEY));
    if(v&&v.v===1&&v.runs&&typeof v.runs==='object')return v;
  }catch{}
  return {v:1,runs:{}};
}

// Record a finished run and announce it. `daily` is the YYYY-MM-DD day when
// the run was the day's challenge. Returns the detail sent.
export function recordResult(store,result,{daily=null,target=globalThis}={}){
  const all=readResults(store);
  const id=result.category||result.run;
  const entry=all.runs[id]??={best:null,count:0,last:0};
  entry.count++;entry.last=result.date;
  if(result.counted){
    // Drift keeps its most points; everything else its least time.
    const value=result.points??result.time,better=result.points!=null?value>entry.best:value<entry.best;
    if(entry.best==null||better)entry.best=value;
  }
  // Daily boards older than a week leave the summary.
  if(daily){const old='daily-'+new Date(Date.parse(daily+'T12:00:00Z')-7*864e5).toISOString().slice(0,10);for(const k of Object.keys(all.runs))if(k.startsWith('daily-')&&k<old)delete all.runs[k];}
  try{store?.setItem(RESULTS_KEY,JSON.stringify(all));}catch{}
  const detail={v:1,...result};
  try{target.dispatchEvent?.(new CustomEvent('athens:result',{detail}));}catch{}
  return detail;
}

// ---- The look of everything after the line: the results and both leaderboards (the
// markup is in Tools/trial.js, the rows in Tools/scoreboard.js). One panel on the left,
// clear of the car: the time, the gain, where it came from, Restart, then the quieter
// actions and the leaderboard. No blur: the finish replay moves behind it.
const S='#trial#trial#trial',D='html:not([data-touch]) #trial#trial#trial',T='html[data-touch] #trial#trial#trial';
const NUM='font-family:var(--t-num);font-weight:var(--t-numw);font-style:normal;font-variant-numeric:tabular-nums;letter-spacing:0;text-transform:none';
const LABEL='font-family:var(--t-ui);font-weight:700;font-style:normal;letter-spacing:var(--t-uls);text-transform:var(--t-case)';
const SMALL='font-family:var(--t-ui);font-weight:500;font-style:normal;letter-spacing:0;text-transform:none';
const FADE='transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease)';
const RES='#trial-results';
export const resultsCss=`
${S} ${RES}{background:none;color:var(--t-tx);font:600 var(--t-f4)/1 var(--t-ui);text-transform:none}
${S} .end{position:relative;box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;background:var(--t-panel-flat);border-radius:var(--t-r)}
${D} .end{position:absolute;left:var(--t-s6);top:var(--t-s6);width:49rem;padding:var(--t-s5)}
${S} ${RES} .bar{position:static;display:block}
/* The time is drawn from data-show while it counts up; its own text keeps the box. */
${S} #trial-time{position:relative;display:block;width:max-content;margin-left:-.04em;font-size:11.6rem;line-height:.84;color:transparent;white-space:nowrap;${NUM};letter-spacing:-.015em}
${S} #trial-time::before{content:attr(data-show);position:absolute;left:0;top:0;color:var(--t-tx)}
${S} #trial-verdict{display:flex;flex-wrap:wrap;align-items:center;gap:var(--t-s2) var(--t-s4);min-height:4.4rem;margin-top:var(--t-s3)}
${S} #trial-verdict:empty{display:none}
${S} #trial-verdict :is(.tag,.vs){display:flex;align-items:baseline;gap:var(--t-s3);font-size:var(--t-f3);line-height:1;${LABEL}}
${S} #trial-verdict .muted{color:var(--t-tx2)}
${S} #trial-verdict .chips{display:flex;gap:var(--t-s3)}
${S} #trial-verdict .chips .muted{font-size:var(--t-f5);${SMALL}}
/* Against the best: the difference in its colour, the best itself beside it. */
${S} #trial-verdict .vs{font-size:var(--t-f2);${NUM};color:var(--t-good)}
${S} #trial-verdict .vs.behind{color:var(--t-bad)}
${S} #trial-verdict .vs span{font-size:var(--t-f3);color:var(--t-tx2)}
${S} #trial-verdict .vs span::before{content:"Best";margin-right:.5em;font-size:var(--t-f5);${SMALL}}
/* A new best: a solid green plate with the gain, and one sweep of light over the time. */
${S} #trial-verdict .tag.ahead{box-sizing:border-box;height:4.4rem;padding:0 var(--t-s3);align-items:center;border-radius:var(--t-r);background:var(--t-good);color:#07130c}
${S} #trial-verdict .tag.ahead span{font-size:var(--t-f2);${NUM};color:inherit}
${S} #trial-verdict .tag.behind{flex-direction:column;gap:var(--t-s2);color:var(--t-bad)}
${S} #trial-verdict .tag.behind span{font-size:var(--t-f5);line-height:1.2;${SMALL};color:var(--t-tx2)}
${S} #trial-basis{display:none}
@keyframes end-in{from{opacity:0}}
@keyframes end-pop{from{opacity:0;transform:scale(.86)}}
@keyframes end-sweep{from{transform:translateX(-110%)}80%{opacity:1}to{transform:translateX(300%);opacity:0}}
@keyframes end-grow{from{transform:scaleX(0)}}
${S} ${RES}.rolling #trial-verdict,${S} ${RES}.rolling #trial-where{visibility:hidden}
${S} ${RES}:not(.rolling) #trial-verdict{animation:end-in .2s var(--t-ease) both}
${S} ${RES}:not(.rolling) #trial-verdict .tag.ahead{transform-origin:0 50%;animation:end-pop .28s var(--t-ease) both}
${S} ${RES}:not(.rolling) #trial-time.record::after{content:"";position:absolute;inset:-.2em auto -.2em 0;width:40%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.34),transparent);pointer-events:none;animation:end-sweep .8s .06s ease-out both}

/* Where: the four landmark sectors in driving order, each with its gain or loss. */
${S} #trial-where{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--t-s2);margin-top:var(--t-s4)}
${S} #trial-where div{display:block;min-width:0;color:var(--t-tx2)}
${S} #trial-where i{display:block;height:.4rem;border-radius:1px;background:rgba(255,255,255,.3);transform-origin:0 50%}
${S} #trial-where .ahead i{background:var(--t-good)}
${S} #trial-where .behind i{background:var(--t-bad)}
${S} #trial-where span{display:block;margin-top:var(--t-s2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--t-f5);line-height:1.1;${SMALL}}
${S} #trial-where b{display:block;margin-top:var(--t-s1);font-size:var(--t-f3);line-height:1;${NUM};color:var(--t-tx)}
${S} #trial-where .ahead b{color:var(--t-good)}
${S} #trial-where .behind b{color:var(--t-bad)}
${S} ${RES}:not(.rolling) #trial-where i{animation:end-grow .24s var(--t-ease) both}
${S} ${RES}:not(.rolling) #trial-where div:nth-child(2) i{animation-delay:.07s}
${S} ${RES}:not(.rolling) #trial-where div:nth-child(3) i{animation-delay:.14s}
${S} ${RES}:not(.rolling) #trial-where div:nth-child(4) i{animation-delay:.21s}

/* Restart across the panel; the rest are words in one row. They answer during the count-up too. */
${S} .end-acts{display:flex;flex-wrap:wrap;gap:var(--t-s2) 0;margin:var(--t-s5) calc(-1*var(--t-s2)) 0}
${S} :where(${RES}) .item{position:relative;box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:auto;min-width:0;height:4.4rem;min-height:0;margin:0;padding:0 var(--t-s2);
 border:0;border-radius:var(--t-r);clip-path:none;background:none;box-shadow:none;color:var(--t-tx2);text-shadow:none;transform:none;white-space:nowrap;cursor:pointer;font-size:var(--t-f4);line-height:1;${LABEL};${FADE}}
${S} :where(${RES}) .item::before,${S} :where(${RES}) .item::after{content:none}
${S} .end-acts .item{flex:1 1 0}
${S} .end-acts .item.big{flex:0 0 calc(100% - 2*var(--t-s2));height:6rem;margin:0 var(--t-s2);background:var(--t-segbg);color:var(--t-tx);font-size:var(--t-f3)}
${S} ${RES} .item:is(:focus,:active){background:var(--t-on);color:var(--t-onfg)}

/* The leaderboard under them: the name and Post, then the places round the player's own. */
${S} .end-board{display:flex;flex-direction:column;gap:var(--t-s2)}
${S} .end-board:has(>:not([hidden])){margin-top:var(--t-s3);padding-top:var(--t-s4);box-shadow:inset 0 1px var(--t-line)}
${S} #trial-post{position:static;display:flex;gap:var(--t-s2)}
${S} #trial-post .item,${S} #trial-share{background:var(--t-segbg);color:var(--t-tx)}
${S} ${RES} #trial-name-box{flex:1 1 0;justify-content:flex-start;padding:0 var(--t-s3);cursor:text}
${S} #trial-name{all:unset;box-sizing:border-box;display:block;width:100%;height:100%;min-width:0;color:inherit;caret-color:currentColor;user-select:text;-webkit-user-select:text;font-size:var(--t-f4);line-height:1;${LABEL};letter-spacing:0;text-transform:none}
${S} #trial-name::placeholder{color:var(--t-tx2);opacity:1}
${S} ${RES} #trial-name-box:focus-within{background:var(--t-segbg);color:var(--t-tx);box-shadow:inset 0 -.24rem var(--t-red)}
${S} ${RES} #trial-name-box.bad{box-shadow:inset 0 -.24rem var(--t-bad)}
${S} ${RES} #trial-send{flex:none;min-width:14rem;padding:0 var(--t-s4)}
${S} ${RES} #trial-send[aria-disabled=true]{color:var(--t-tx3);background:var(--t-segbg);pointer-events:none}
${S} #trial-share{align-self:stretch}

/* Details: the sector times and the run's figures take the place of the rest. */
${S} ${RES}:not(.expanded) :is(#trial-table,.end-facts){display:none}
${S} ${RES}.expanded :is(#trial-where,.end-board,#trial-charge,#trial-retry,#trial-replay,#trial-photo,#trial-menu-button){display:none}
${S} ${RES}.expanded #trial-details{margin:0 var(--t-s2);background:var(--t-segbg);color:var(--t-tx)}
${S} ${RES}.expanded #trial-details:is(:focus,:active){background:var(--t-on);color:var(--t-onfg)}
${S} #trial-table{display:block;margin-top:var(--t-s4)}
${S} #trial-table>div{display:grid;grid-template-columns:minmax(0,1fr) auto 9rem;align-items:center;height:4.4rem;box-shadow:inset 0 1px var(--t-line)}
${S} #trial-table .chip{display:none}
${S} #trial-table span{font-size:var(--t-f4);line-height:1;${LABEL}}
${S} #trial-table b{font-size:var(--t-f3);line-height:1;${NUM}}
${S} #trial-table em{text-align:right;font-size:var(--t-f4);line-height:1;${NUM};color:var(--t-tx2)}
${S} #trial-table em:is(.purple,.ahead){color:var(--t-good)}
${S} #trial-table em.behind{color:var(--t-bad)}
${S} .end-facts{display:grid;grid-template-columns:1fr 1fr;gap:0 var(--t-s5)}
${S} .end-facts>div{display:flex;align-items:baseline;gap:var(--t-s2);height:4rem;padding-top:1.2rem;box-sizing:border-box;box-shadow:inset 0 1px var(--t-line);white-space:nowrap}
${S} .end-facts span{margin-right:auto;font-size:var(--t-f5);line-height:1;${SMALL};color:var(--t-tx2)}
${S} .end-facts b{font-size:var(--t-f4);line-height:1;${NUM};color:var(--t-tx)}
${S} .end-facts small{font-size:var(--t-f5);${SMALL};color:var(--t-tx2)}
${S} .end-facts em{font-size:var(--t-f4);line-height:1;${NUM};color:var(--t-bad)}
${S} .end-facts em:empty{display:none}
${S} .end-facts em:not(:empty)::after{content:" s"}

/* A race against the AI: the finishing order under the time (Tools/race.js). */
${S} #race-board{display:block;margin:var(--t-s3) 0 0;max-width:none;font-size:var(--t-f4);${LABEL}}
${S} #race-board div{display:flex;align-items:center;gap:var(--t-s3);height:3.4rem;padding:0 var(--t-s2);border-radius:var(--t-r);background:none;box-shadow:none}
${S} #race-board div.me{background:var(--t-tx);color:#0d0e11}
${S} #race-board em{margin-left:auto;font-size:var(--t-f4);${NUM};color:inherit}

/* ---- The rows, on the results and on the Leaderboard screen ---- */
${S} .board{display:block;margin:0;padding:0;list-style:none;font-size:var(--t-f4);line-height:1;text-transform:none}
${S} .board li{box-sizing:border-box;display:grid;grid-template-columns:3.2rem minmax(0,1fr) auto 7rem;align-items:center;gap:var(--t-s2);height:3.2rem;margin:0;padding:0 0 0 var(--t-s2);color:var(--t-tx)}
${S} .board b{font-size:inherit;${NUM};color:var(--t-tx2)}
${S} .board li>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:inherit;line-height:1.3;font-family:var(--t-ui);font-weight:600;font-style:normal;letter-spacing:0;text-transform:none}
${S} .board em{font-size:1.1em;${NUM};color:var(--t-tx)}
${S} .board .aid{display:inline-block;width:1em;height:1em;margin-right:.5em;vertical-align:-.12em;color:var(--t-tx2)}
${S} .board .aid svg{display:block;width:100%;height:100%}
/* The player's own row: the one light row on the board. */
${S} .board li.me{border-radius:var(--t-r);background:var(--t-tx);color:#0d0e11}
${S} .board li.me :is(b,em,.aid){color:inherit}
${S} .board li.me>span{font-weight:700}
${S} .board li.gap{height:var(--t-s2)}
${S} .board .race{box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:auto;min-width:0;height:100%;max-height:4rem;min-height:0;margin:0;padding:0 var(--t-s2);border:0;border-radius:var(--t-r);background:none;box-shadow:none;color:var(--t-tx2);cursor:pointer;font-size:var(--t-f5);line-height:1;${LABEL};${FADE}}
${S} .board li.me .race{color:inherit}
${S} .board .race:is(:focus,:active){background:var(--t-on);color:var(--t-onfg)}

/* ---- The Leaderboard screen ---- */
${S} #trial-board-list{box-sizing:border-box;padding:var(--t-s5);background:var(--t-panel);-webkit-backdrop-filter:var(--t-panel-filter);backdrop-filter:var(--t-panel-filter);border-radius:var(--t-r);clip-path:none;animation:none}
${D} #trial-board-list{position:absolute;left:var(--t-s6);top:11.4rem;width:60rem}
${D} #trial-board-list li:not(.gap,.status){height:4rem}
${S} #trial-board-list li.first em{font-size:var(--t-f2)}
${S} #trial-board-list li.first>span{font-size:var(--t-f3)}
${D} #trial-board-list li.first{height:5.6rem}
${S} .board li.status{display:flex;flex-direction:column;align-items:flex-start;gap:var(--t-s5);height:auto;padding:0;font-size:var(--t-f3);line-height:1;${LABEL};color:var(--t-tx)}
${S} .board li.status .item{box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:100%;height:6rem;min-height:0;margin:0;padding:0 var(--t-s5);border:0;border-radius:var(--t-r);clip-path:none;background:var(--t-segbg);box-shadow:none;color:var(--t-tx);cursor:pointer;font-size:var(--t-f3);line-height:1;${LABEL};${FADE}}
${S} .board li.status .item:is(:focus,:active){background:var(--t-on);color:var(--t-onfg)}

/* The prompts stand beside the panel, never under it. */
html:not([data-touch]) body[data-view=finished] #trial#trial#trial #trial-prompts{left:calc(var(--t-s6) + 49rem + var(--t-s5))}

/* ---- Phone: px, 44 px targets; Restart is red from the start, there is no focus to see ---- */
${T} ${RES}{padding:calc(10px + env(safe-area-inset-top)) calc(12px + env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) calc(12px + env(safe-area-inset-left))}
${T} :is(${RES},#trial-board-screen){--t-s1:4px;--t-s2:8px;--t-s3:10px;--t-s4:12px;--t-s5:16px}
${T} .end{width:min(100%,340px);padding:14px 16px 12px}
${T} #trial-time{font-size:78px}
${T} #trial-verdict{min-height:32px;margin-top:8px}
${T} #trial-verdict .tag.ahead{height:32px;padding:0 10px}
${T} #trial-where{margin-top:12px}
${T} #trial-where i{height:4px}
${T} #trial-where span{margin-top:5px}
${T} #trial-where b{font-size:17px}
${T} .end-acts{margin-top:12px;gap:4px 0}
${T} :where(${RES}) .item{height:44px}
${T} .end-acts .item{padding:0 4px}
${T} .end-acts .item.big{height:50px;background:var(--t-on);color:var(--t-onfg)}
${T} .end-acts .item:not(.big):focus:not(:active,:focus-visible){background:none;color:var(--t-tx2)}
${T} .end-board:has(>:not([hidden])){margin-top:4px;padding-top:10px}
${T} ${RES} #trial-send{min-width:112px;padding:0 12px}
${T} #trial-name{font-size:16px}
${T} ${RES} #trial-name-box:focus-within{box-shadow:inset 0 -2px var(--t-red)}
${T} #trial-table{margin-top:10px}
${T} #trial-table>div{height:34px;grid-template-columns:minmax(0,1fr) auto 72px}
${T} .end-facts>div{height:30px;padding-top:9px}
${T} .board li{height:34px;grid-template-columns:26px minmax(0,1fr) auto 52px}
${T} .board li.gap{height:8px}
${T} .board .race{height:44px;max-height:none;margin:-5px 0;padding:0 4px}
${T} #trial-board-screen h2{white-space:normal}
${T} #trial-board-list{width:min(100%,460px);padding:12px 14px}
${T} #trial-board-list li:not(.gap,.status){height:44px}
${T} #trial-board-list .race{margin:0}
${T} .board li.status{height:auto;gap:14px;padding:6px 2px}
${T} .board li.status .item{height:50px;background:var(--t-on);color:var(--t-onfg)}
/* Lying down there is no room for the list under the actions: the same panel grows to the side. */
@media(orientation:landscape){
 ${T} .end{padding:10px 16px 8px}
 ${T} #trial-time{font-size:58px}
 ${T} #trial-verdict{min-height:28px}
 ${T} #trial-verdict .tag.ahead{height:28px}
 ${T} :is(#trial-where,.end-acts,#trial-table){margin-top:8px}
 ${T} .end-acts .item.big{height:44px}
 ${T} #trial-table>div{height:28px}
 ${T} .end-facts>div{height:25px;padding-top:7px}
 ${T} .end.listed{display:grid;grid-template-columns:308px minmax(0,1fr);column-gap:20px;width:min(100%,680px)}
 ${T} .end.listed>*{grid-column:1}
 ${T} .end.listed>.end-board{grid-column:2;grid-row:1/9;margin:0;padding:0 0 0 20px;box-shadow:inset 1px 0 var(--t-line)}
 ${T} ${RES}.expanded .end.listed{display:flex;width:340px}
}
@media(orientation:portrait){
 ${T} .end{width:100%;margin-top:auto}
 ${T} #trial-time{font-size:92px}
}
@media (prefers-reduced-motion:reduce){${S} ${RES} *,${S} ${RES} *::after{animation:none!important;transition:none!important}${S} #trial-time.record::after{content:none!important}}
`;
