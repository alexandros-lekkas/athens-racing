// The Z4 against its road tests: node tools/physics-test/road-test.mjs
//   [--root DIR]     test another copy of the repo (an exported commit)
//   [--json FILE]    also write the numbers
//   [--against FILE] show the change from earlier numbers
//   [--quick]        leave out the slalom, figure eight and feel table (as npm test does)
import {readFileSync,writeFileSync} from 'node:fs';
import {load,roadTest,feel} from './manoeuvres.mjs';

export const targets=JSON.parse(readFileSync(new URL('targets.json',import.meta.url),'utf8'));
const f=(x,n=2)=>Number.isFinite(x)?x.toFixed(Math.abs(x)>=100?1:n):String(x);
// Distance outside the target, as a share of its middle (or its width near zero).
export function miss(row,x){
  if(!Number.isFinite(x))return Infinity;
  const [a,b]=row.target, scale=Math.max(Math.abs(a+b)/2,b-a);
  return x<a?(x-a)/scale:x>b?(x-b)/scale:0;
}
export function report(now,before){
  const lines=[];
  for(const row of targets.rows)if(row.id in now){
    const x=now[row.id], m=miss(row,x), was=before?.[row.id];
    lines.push([row.label.padEnd(52),f(x).padStart(8),row.unit.padEnd(6),`${row.target[0]}-${row.target[1]}`.padEnd(13),row.kind.padEnd(10),
      (m===0?'ok':(m>0?'+':'')+(100*m).toFixed(0)+'%').padEnd(6),was===undefined?'':`${f(was)} -> ${f(x)}${Math.abs(m)<Math.abs(miss(row,was))-.002?'  better':Math.abs(m)>Math.abs(miss(row,was))+.002?'  WORSE':''}`].join(' '));
  }
  return lines.join('\n');
}
export const broken=now=>targets.rows.filter(r=>r.gate&&r.id in now&&!(now[r.id]>=r.gate[0]&&now[r.id]<=r.gate[1]))
  .map(r=>`${r.label}: ${f(now[r.id])} ${r.unit}, allowed ${r.gate.join(' to ')}`);

if(process.argv[1]===import.meta.filename){
  const arg=k=>{const i=process.argv.indexOf(k);return i>0?process.argv[i+1]:undefined;};
  const M=await load(arg('--root')), quick=process.argv.includes('--quick'), now=roadTest(M,{quick});
  const before=arg('--against')&&JSON.parse(readFileSync(arg('--against'),'utf8'));
  console.log(report(now,before));
  if(!quick){
    now.feel=feel(M);
    console.log('\nNo published figure:');
    for(const [k,x] of Object.entries(now.feel))console.log(k.padEnd(52),f(x).padStart(8),before?.feel?`  was ${f(before.feel[k])}`:'');
  }
  if(arg('--json'))writeFileSync(arg('--json'),JSON.stringify(now,null,1));
  const bad=broken(now);
  if(bad.length){console.error('OUTSIDE THE GATE\n'+bad.join('\n'));process.exitCode=1;}
}
