// Run one command N times in a row and count the failures (each run's output is shown).
//   node game/Tests/repeat.mjs 12 node game/Tests/rooms-show.mjs http://127.0.0.1:9731
import {spawnSync} from 'node:child_process';
const [n,...command]=process.argv.slice(2);
if(!(+n>0)||!command.length){console.error('usage: node game/Tests/repeat.mjs <runs> <command...>');process.exit(64);}
const failed=[];
for(let i=1;i<=+n;i++){
  console.log(`\n=== run ${i}/${n}`);
  const r=spawnSync(command[0],command.slice(1),{stdio:'inherit',shell:process.platform==='win32'});
  if(r.status!==0)failed.push(i);
  console.log(`=== run ${i}: ${r.status===0?'PASS':'FAIL'}`);
}
console.log(`\n${n-failed.length}/${n} passed${failed.length?'; failed runs '+failed.join(', '):''}`);
process.exit(failed.length?1:0);
