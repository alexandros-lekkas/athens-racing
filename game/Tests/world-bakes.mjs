// The world the build ships (Tools/pack.mjs, Tools/bake.js) is the world the game would work out itself.
// Fails when a shipped plan is stale: a town, road or plant edit that the build and the page see differently.
//  1. plans made for another build are dropped and worked out afresh;
//  2. the built page ships its plans, and with #bakecheck works each one out again: all must match.
//   node Tests/world-bakes.mjs [page]   (npm run build first; default dist/index.html)
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {pack,encodeValue,useBakes,baked} from '../Tools/bake.js';

const bytes=pack(new Map([['plan',encodeValue([1,2,3])],['world-bakes',encodeValue({key:'this build',names:['plan']})]]),'page');
const warn=console.warn;let warned=0;console.warn=()=>warned++;
useBakes(bytes,()=>'page','another build');
assert.deepEqual(baked('plan',()=>'fresh'),'fresh','a plan from another build was used');
console.warn=warn;assert.equal(warned,1);
assert.throws(()=>useBakes(bytes,()=>'other content','this build'),/stale bake/);
useBakes(bytes,()=>'page','this build');
assert.deepEqual([...baked('plan',()=>'fresh')],[1,2,3]);

const page=process.argv[2]??'dist/index.html';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
try{
 // Both directions, and the two ends of the presets: they place and hide plants differently.
 for(const hash of ['quality=potato','quality=high&reverse']){
  const tab=await browser.newPage({viewport:{width:320,height:180}}),lines=[],errors=[];
  tab.on('console',m=>{if(/^bake |^world bakes/.test(m.text()))lines.push(m.text());});
  tab.on('pageerror',e=>errors.push(e.message));
  await tab.goto(pathToFileURL(path.resolve(page)).href+'#norender&bakecheck&'+hash);
  await tab.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:600000,polling:500});
  const wrong=lines.filter(l=>!/: matches a fresh computation/.test(l));
  assert.deepEqual(errors,[]);
  assert.deepEqual(wrong,[],`${hash}: shipped plans differ from the page's own`);
  for(const name of ['flora-plan','shore-map'])assert(lines.some(l=>l.startsWith('bake '+name+':')),`${hash}: ${name} was not shipped (build into dist/, or set PACK_WORLD=1)`);
  console.log(`PASS ${hash}: ${lines.length} shipped plans match`);
  await tab.close();
 }
}finally{await browser.close();}
