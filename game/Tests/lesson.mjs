// The first-run lesson's host rules in a real browser without drawing:
// automated browsers skip it unless #lesson; the first Start runs it untimed
// with the ghost off and Skip lesson in the pause menu; Menu mid-lesson does
// not mark it done; skipping marks it done and starts the real run with the
// full count; Settings › Controls › Lesson replays it.
// Usage: node Tests/lesson.mjs [page]   (default dist/index.html)
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const page=process.argv[2]||'dist/index.html';
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const KEY='vouliagmeni.lesson.v1';
try{
 const p=await b.newPage({viewport:{width:960,height:540}});p.setDefaultTimeout(90000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1};
  window.ok=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#boot[aria-valuenow="100"]')&&document.querySelector('#trial-clock'));
  window.advance=(seconds,hz=30)=>{for(let i=0;i<seconds*hz;i++){if(!n)n=performance.now();fn(n+=1000/hz);}};
  document.hasFocus=()=>true;
 });
 const q=sel=>p.evaluate(sel=>{const el=document.querySelector(sel);return !!el&&!el.closest('[hidden]');},sel);
 const lesson=()=>p.evaluate(()=>document.querySelector('#trial').hasAttribute('data-lesson'));
 const state=()=>p.evaluate(()=>document.body.dataset.trial);
 const step=s=>p.evaluate(s=>advance(s),s);
 const load=async hash=>{await p.goto('file://'+process.cwd()+'/'+page+'#'+hash);await p.reload();await p.waitForFunction(()=>window.ok(),null,{polling:100});await step(.2);};
 const start=async()=>{await p.click('#trial-start');await step(.2);};
 // Automation without #lesson: straight into the real run.
 await load('norender&debug');
 await start();
 assert.equal(await lesson(),false,'automated browsers skip the lesson');
 // With #lesson the first Start runs it: one quick beat, untimed run, ghost off.
 await load('norender&debug&lesson');
 assert.equal(await p.evaluate(k=>localStorage.getItem(k),KEY),null);
 await start();
 assert.equal(await lesson(),true,'the first Start runs the lesson');
 await step(2.5);
 assert.equal(await state(),'running','one beat, then running');
 assert.equal(await p.evaluate(()=>window.__debug.game.ghosts.disabled),true,'no ghost in the lesson');
 // Pause: Skip lesson replaces Multiplayer.
 await p.keyboard.press('Escape');await step(.2);
 assert.equal(await q('#trial-skip-lesson'),true);
 assert.equal(await q('#trial-online-pause'),false);
 // Menu mid-lesson does not mark it done; the next Start runs it again.
 await p.click('#trial-quit');await step(.2);
 if(await q('#trial-erase'))await p.click('#trial-erase');
 await step(.3);
 assert.equal(await state(),'menu');
 assert.equal(await p.evaluate(k=>localStorage.getItem(k),KEY),null,'leaving is not finishing');
 await start();
 assert.equal(await lesson(),true);
 // Skipping marks it done and starts the real run with the full count.
 await step(2.5);
 await p.keyboard.press('Escape');await step(.2);
 await p.click('#trial-skip-lesson');await step(.2);
 assert.equal(await lesson(),false);
 assert.equal(await p.evaluate(k=>localStorage.getItem(k),KEY),'1','skipped counts as done');
 assert.equal(await state(),'countdown');
 await step(2.5);
 assert.equal(await state(),'countdown','the real run has the full count');
 assert.equal(await q('#trial-skip-lesson'),false);
 // Settings › Controls › Lesson replays it.
 await p.keyboard.press('Escape');await step(.2);
 await p.click('#trial-psettings');await step(.2);
 await p.click('[data-page=controls]');await step(.2);
 assert.equal(await q('#trial-lesson'),true,'Lesson is on the Controls page');
 await p.click('#trial-lesson');await step(.2);
 assert.equal(await lesson(),true,'replayed from Settings');
 // Done once: a fresh Start after a replay that was skipped stays a real run.
 await p.reload();await p.waitForFunction(()=>window.ok(),null,{polling:100});await step(.2);
 await start();
 assert.equal(await lesson(),false,'never shown again by itself');
 assert.deepEqual(errors,[]);
 console.log('PASS lesson: automation skip, first Start, untimed one beat, no ghost, pause Skip, Menu keeps it due, skip marks done, full count after, replay from Settings');
}finally{await b.close();}
