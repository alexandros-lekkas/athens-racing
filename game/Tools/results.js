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
