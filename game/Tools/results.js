// Every finished run, for other parts of the game (lane 4's profile, medals
// and unlocks) without reaching into the timing code. Two ways to read it:
//
//  1. The event `athens:result` on window, once per finished run:
//       addEventListener('athens:result', e => e.detail)
//     detail = {v:1, run, category, date, time, counted, record, medal,
//               sectors, hits, light, streak}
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
//       medal     'author' | 'gold' | 'silver' | 'bronze' | null, earned by this time
//       sectors   landmark sector times in seconds (full course only), else null
//       hits      hard hits; light 'day' | 'golden' | 'dusk' | 'night'
//       streak    the daily streak after this run (daily runs only), else null
//
//  2. The summary in localStorage key `athens.results.v1` (JSON), kept up to
//     date before the event fires:
//       {v:1, runs:{[category, or run for the full course]: {best, medal, count, last}},
//        daily:{streak, longest, last (YYYY-MM-DD of the last counted daily)}}
//       best   seconds of the best counted time (drift: the most points); medal the best medal held
//       count  finished runs, counted or not; last  Date.now() of the latest
//     A missing or unreadable key reads as no results yet.
export const RESULTS_KEY='athens.results.v1';
const ORDER=['author','gold','silver','bronze'];

export function readResults(store){
  try{
    const v=JSON.parse(store?.getItem(RESULTS_KEY));
    if(v&&v.v===1&&v.runs&&typeof v.runs==='object')return {v:1,runs:v.runs,daily:{streak:0,longest:0,last:null,...v.daily}};
  }catch{}
  return {v:1,runs:{},daily:{streak:0,longest:0,last:null}};
}

// The day before a YYYY-MM-DD day.
const before=day=>new Date(Date.parse(day+'T12:00:00Z')-864e5).toISOString().slice(0,10);

// Record a finished run and announce it. `daily` is the YYYY-MM-DD day when
// the run was the day's challenge. Returns the detail sent.
export function recordResult(store,result,{daily=null,target=globalThis}={}){
  const all=readResults(store);
  const id=result.category||result.run;
  const entry=all.runs[id]??={best:null,medal:null,count:0,last:0};
  entry.count++;entry.last=result.date;
  if(result.counted){
    // Drift keeps its most points; everything else its least time.
    const value=result.points??result.time,better=result.points!=null?value>entry.best:value<entry.best;
    if(entry.best==null||better)entry.best=value;
    if(result.medal&&(entry.medal==null||ORDER.indexOf(result.medal)<ORDER.indexOf(entry.medal)))entry.medal=result.medal;
  }
  let streak=null;
  if(daily&&result.counted){
    const d=all.daily;
    if(d.last!==daily){d.streak=d.last===before(daily)?d.streak+1:1;d.last=daily;}
    d.longest=Math.max(d.longest,d.streak);
    streak=d.streak;
  }
  // Daily boards older than a week leave the summary.
  if(daily){const old='daily-'+new Date(Date.parse(daily+'T12:00:00Z')-7*864e5).toISOString().slice(0,10);for(const k of Object.keys(all.runs))if(k.startsWith('daily-')&&k<old)delete all.runs[k];}
  try{store?.setItem(RESULTS_KEY,JSON.stringify(all));}catch{}
  const detail={v:1,...result,streak};
  try{target.dispatchEvent?.(new CustomEvent('athens:result',{detail}));}catch{}
  return detail;
}

// The streak to show today: it lapses once a whole day has been missed.
export function currentStreak(store,today){
  const {daily}=readResults(store);
  return daily.last===today||daily.last===before(today)?daily.streak:0;
}
