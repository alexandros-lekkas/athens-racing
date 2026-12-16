// Render budgets per preset, per frame in the main view plus shadow, mirror and probe passes,
// at the busiest of the start grid, the hill near 1 km and Varkiza, chase or cockpit
// (Tools/perf-bench.mjs). Set 16 December 2026 from the PC baseline (RTX 3060 Ti, ANGLE GL,
// 1440x900 at 2x) with about 15% headroom: Potato peaked at 222 draws, 525k triangles and
// 253 programs, Low at 288 draws, 1.24M triangles and 248 programs. A feature that needs
// more must make room or stay off on that preset. Medium and High are not budgeted yet.
export const BUDGETS={
 potato:{calls:260,triangles:600e3,programs:300},
 low:{calls:330,triangles:1.4e6,programs:300},
};
// Check one Tools/perf-bench.mjs result file; returns the overruns as text.
export function overBudget(bench){
 const out=[];
 for(const r of bench.results){
  const b=BUDGETS[r.tier];
  if(!b)continue;
  if(r.failed){out.push(`${r.tier} ${r.spot}: not measured (${r.failed.slice(0,80)})`);continue;}
  for(const [cam,v] of Object.entries(r.cams))for(const k of ['calls','triangles','programs'])
   if(v[k]>b[k])out.push(`${r.tier} ${r.spot} ${cam}: ${k} ${v[k]} over ${b[k]}`);
 }
 return out;
}
