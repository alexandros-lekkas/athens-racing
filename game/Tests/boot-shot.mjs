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
const r=await p.evaluate(()=>{const b=document.querySelector('#load-bar').getBoundingClientRect(),n=document.querySelector('#boot .name').getBoundingClientRect();return {left:Math.round(b.left),right:Math.round(innerWidth-b.right),bottom:Math.round(innerHeight-b.bottom),name:Math.round(n.left),top:Math.round(n.top),stage:document.querySelector('#load-stage').textContent};});
console.log(JSON.stringify(r));
await b.close();
if(r.left!==r.right||r.name!==r.left||r.bottom<16||r.bottom>90||r.top<16||r.top>90||!r.stage){console.error('FAIL');process.exit(1)}
console.log('PASS the name top left and the bar along the foot, on the same margins');
