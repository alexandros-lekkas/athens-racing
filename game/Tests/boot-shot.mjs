// Capture the loading screen part-way through a load: node Tests/boot-shot.mjs [out.png]
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const out=process.argv[2]||'.scratch/boot-shot.png';
const b=await chromium.launch({args:['--use-angle=gl']});
const p=await b.newPage({viewport:{width:1366,height:768}});
p.goto(pathToFileURL(resolve('dist/index.html')).href).catch(()=>{});
await p.waitForFunction(()=>Number(document.querySelector('#boot')?.getAttribute('aria-valuenow'))>=20,null,{timeout:120000});
await p.screenshot({path:out});
const r=await p.evaluate(()=>{const l=document.querySelector('#boot .load').getBoundingClientRect();return {cx:Math.round(l.x+l.width/2),cy:Math.round(l.y+l.height/2),stage:document.querySelector('#load-stage').textContent,h:document.querySelector('#load-stage').getBoundingClientRect().height}});
console.log(JSON.stringify(r));
await b.close();
if(Math.abs(r.cx-683)>2||r.cy<560||r.cy>730||!r.stage||r.h<8){console.error('FAIL');process.exit(1)}
console.log('PASS loading screen bar centred near the foot with its stage shown');
