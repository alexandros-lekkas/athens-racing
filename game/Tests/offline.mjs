// The service worker (Tools/site/sw.js) on the packaged pages behind the local Worker:
//  1. it installs after the first visit and saves the game page and every file it names;
//  2. with the network off, /play still loads and a solo run starts and drives;
//  3. online, a changed page is served fresh, never the saved one (no stale build after a release);
//  4. a release whose new file is missing is not saved: the previous page and its files stay and
//     still load offline (Tests/service-worker.mjs covers corrupt and partial files in node);
//  5. a missing static file is retried, answered 404 and not saved.
//   node Tests/offline.mjs   (npm run build first; uses port 9658)
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {startWorker} from './local-worker.mjs';

// Logic only (#norender): headless Chromium's D3D11 path on Windows compiles shaders for seconds per frame.
const gpu=false;
const {base,stop}=await startWorker(9658);
const browser=await chromium.launch({args:gpu?['--ignore-gpu-blocklist']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page_='.scratch/play-release/assets/play.html',original=fs.readFileSync(page_,'utf8');
try{
 const context=await browser.newContext({viewport:{width:960,height:540}});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.type()+':',m.text().slice(0,300));});
 page.setDefaultTimeout(180000);
 const hash='#debug&quality=low&swdelay=500'+(gpu?'':'&norender');
 await page.goto(base+'/play'+hash);
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
 const sw=await page.evaluate(async()=>{const r=await fetch('/sw.js');return {status:r.status,type:r.headers.get('content-type'),cache:r.headers.get('cache-control')};});
 console.log('/sw.js',JSON.stringify(sw));
 assert.equal(sw.status,200);
 // Game pages are revalidated on every load, like /sw.js, so a release is never hidden by a cached copy.
 for(const path of ['/play','/play/embed'])
  assert.match(await page.evaluate(async p=>(await fetch(p,{cache:'no-store'})).headers.get('cache-control')??'',path),/no-cache/,path+' Cache-Control');
 await page.waitForFunction(()=>navigator.serviceWorker.controller,null,{timeout:120000,polling:2000}).catch(async e=>{
  console.log('registration',await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();return JSON.stringify(r&&{installing:r.installing?.state,waiting:r.waiting?.state,active:r.active?.state,scope:r.scope});}));
  throw e;});
 const saved=await page.waitForFunction(async()=>{
  const pages=await (await caches.open('athens-pages-v1')).keys(),files=await (await caches.open('athens-static-v1')).keys();
  return pages.length>=1&&files.length>=8&&{pages:pages.map(r=>new URL(r.url).pathname),files:files.length};
 },null,{timeout:120000,polling:1000}).then(h=>h.jsonValue());
 const named=new Set(original.match(/\/play\/static\/[\w-]+-[a-f0-9]{24}\.(?:bin|js|webp)/g));
 assert.equal(saved.files,named.size,'every file the page names, and nothing else');
 console.log('saved',JSON.stringify(saved));

 // Player settings live in localStorage; the service worker only ever touches its own caches.
 await page.evaluate(()=>{localStorage.setItem('vouliagmeni.touch.v1',JSON.stringify({mode:'wheel',sens:1,size:1,left:false,pos:{}}));
  localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({...JSON.parse(localStorage.getItem('vouliagmeni.settings.v1')||'{}'),light:'dusk'}));});
 // 2. Offline: the saved page and files, a run that starts and drives.
 await context.setOffline(true);
 // about:blank first: a goto that changes only the hash would not load the page again.
 await page.goto('about:blank');
 const t0=Date.now();
 await page.goto(base+'/play'+hash.replace('swdelay=500','swdelay=99999'));
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
 await page.waitForFunction(()=>['countdown','running'].includes(document.body.dataset.trial),null,{timeout:120000});
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:120000});

 const kept=await page.evaluate(()=>[JSON.parse(localStorage.getItem('vouliagmeni.touch.v1'))?.mode,JSON.parse(localStorage.getItem('vouliagmeni.settings.v1'))?.light]);
 assert.deepEqual(kept,['wheel','dusk'],'settings survive the service worker and an offline reload');
 await page.keyboard.down('KeyW');await page.waitForTimeout(1500);await page.keyboard.up('KeyW');
 const moved=await page.evaluate(()=>__debug.drive.speed);
 assert.ok(moved>1,'drives offline (speed '+moved+')');
 console.log('offline start to running',Date.now()-t0,'ms');
 await context.setOffline(false);

 // 3. A release: the page changes on the server; online, the new one is served.
 fs.writeFileSync(page_,original.replace('<title>','<meta name="release-check" content="new"><title>'));
 await new Promise(r=>setTimeout(r,1500));
 await page.goto('about:blank');
 await page.goto(base+'/play'+hash);
 assert.equal(await page.evaluate(()=>document.querySelector('meta[name=release-check]')?.content),'new','the new page, not the saved one');
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
 const savedPage=()=>page.evaluate(async()=>(await (await (await caches.open('athens-pages-v1')).match('/play'))?.text())?.match(/name="release-check" content="(\w+)"/)?.[1]??null);
 await page.waitForFunction(async()=>/name="release-check" content="new"/.test(await (await (await caches.open('athens-pages-v1')).match('/play'))?.text()),null,{timeout:60000,polling:500});

 // 4. A broken release: the page names an app file that never arrives. Served online, never saved.
 const app=[...named].find(f=>/\/app-/.test(f)),gone='/play/static/app-ffffffffffffffffffffffff.js';
 fs.writeFileSync(page_,original.replace('<title>','<meta name="release-check" content="broken"><title>').replaceAll(app,gone));
 await new Promise(r=>setTimeout(r,1500));
 await page.goto('about:blank');
 const quiet=errors.length;
 await page.goto(base+'/play'+hash);
 assert.equal(await page.evaluate(()=>document.querySelector('meta[name=release-check]')?.content),'broken');
 // The page's own request and the save each retry the missing file for about 5 s.
 for(let i=0;i<30&&await savedPage()==='new';i++)await page.waitForTimeout(500);
 assert.equal(await savedPage(),'new','the broken release is not saved over the last good page');
 const files=await page.evaluate(async()=>(await (await caches.open('athens-static-v1')).keys()).map(r=>new URL(r.url).pathname));
 assert.deepEqual([...named].filter(f=>!files.includes(f)),[],'every file of the last good build is kept');
 assert.ok(!files.includes(gone));
 errors.splice(quiet); // the broken page itself fails without its app
 fs.writeFileSync(page_,original);
 await context.setOffline(true);
 await page.goto('about:blank');
 await page.goto(base+'/play'+hash.replace('swdelay=500','swdelay=99999'));
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
 assert.equal(await page.evaluate(()=>document.querySelector('meta[name=release-check]')?.content),'new','offline, the last good build loads');
 await context.setOffline(false);

 // 5. A missing static file: retried, 404, not saved.
 const missing=await page.evaluate(async()=>{const t=performance.now(),r=await fetch('/play/static/model-9-000000000000000000000000.bin');
  return {status:r.status,ms:Math.round(performance.now()-t),saved:!!await (await caches.open('athens-static-v1')).match('/play/static/model-9-000000000000000000000000.bin')};});
 assert.equal(missing.status,404);assert.ok(missing.ms>=4000,'retried before giving up ('+missing.ms+' ms)');assert.equal(missing.saved,false);
 assert.deepEqual(errors.filter(e=>!/Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED/.test(e)),[]);
 console.log('PASS offline',JSON.stringify(missing));
}finally{fs.writeFileSync(page_,original);await browser.close();stop();}
