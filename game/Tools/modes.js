// Ways to drive the coast (lane "modes"): sectors at landmarks, the course's
// timing gates and the small pure helpers the menus, the timing and the
// leaderboard Worker share. No DOM here: Tools/leaderboard/worker.js imports it.
//
// Stations are Content/Course.json metres (start 241, finish 10548). The
// sector ends are places a driver sees (Content/street/*.json):
//   2750  the end of Limanakia, where the open coast road and its rock cuts begin
//   5375  Varkiza's signalised crossroads, where the dual carriageway starts
//   7600  the end of the Ribas median, past the Ribas junction and beach club
// Four sectors of 2.1 to 3.0 km, about 70 to 100 s each at medal pace.
export const SECTORS=[
  {id:'limanakia',name:'Limanakia',to:2750},
  {id:'varkiza',name:'Varkiza',to:5375},
  {id:'ribas',name:'Ribas',to:7600},
  {id:'lomvarda',name:'Lomvarda',to:null},   // the finish
];

// The sector boundaries of a run from `from` to `to`, as cumulative gate
// stations (the last is the finish).
export function sectorGates(course){
  return SECTORS.map(s=>s.to??course.finish);
}
export function sectorSpans(course){
  const gates=sectorGates(course);
  return gates.map((to,i)=>({...SECTORS[i],from:i?gates[i-1]:course.start,to}));
}

// Every station the full run stamps, in order: the sector gates and the two
// thirds the leaderboard has always stored (Tools/leaderboard/worker.js
// checkRun). `display[i]` is the index into `stations` of sector gate i,
// `board[j]` the index of third j (the finish is shared).
export function timingPlan(course){
  const span=course.finish-course.start;
  const gates=sectorGates(course);
  const thirds=[course.start+span/3,course.start+span*2/3,course.finish];
  const stations=[...new Set([...gates,...thirds])].sort((a,b)=>a-b);
  return {stations,display:gates.map(g=>stations.indexOf(g)),board:thirds.map(t=>stations.indexOf(t)),gates,thirds};
}

// The finish time if every remaining sector matches its best: the stamp at
// gate n (1-based) plus the best of sectors n+1 and on. Null when any is missing.
export function predict(stamp,n,bests){
  const remaining=bests?.slice(n);
  return remaining?.length&&remaining.length===bests.length-n&&remaining.every(Number.isFinite)
    ?remaining.reduce((sum,t)=>sum+t,stamp):null;
}

// Cumulative stamps to sector durations.
export const durations=splits=>splits.map((t,i)=>t-(i?splits[i-1]:0));
