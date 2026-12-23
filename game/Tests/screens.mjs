// Every screen the lanes add opens through the one trial menu, in a real
// browser without drawing: the garage, every choice open (Tools/garage.js), the
// Controls screen (Tools/controls-b.js, trial.addScreen), the lesson replayed
// from Settings › Controls, the mode select and the room (Tools/trial.js's
// own). Back returns to where each was opened from. No page errors.
// Usage: node Tests/screens.mjs [page]   (default dist/index.html)
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const page=process.argv[2]||'dist/index.html';
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
try{
 const p=await b.newPage({viewport:{width:960,height:540}});p.setDefaultTimeout(90000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1};
  window.ok=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#boot[aria-valuenow="100"]')&&document.querySelector('#trial-clock'));
  window.advance=(seconds,hz=30)=>{for(let i=0;i<seconds*hz;i++){if(!n)n=performance.now();fn(n+=1000/hz);}};
  document.hasFocus=()=>true;
 });
 const step=(s=.2)=>p.evaluate(s=>advance(s),s);
 const shown=sel=>p.evaluate(sel=>{const el=document.querySelector(sel);return !!el&&!el.closest('[hidden]');},sel);
 // The one visible .screen inside #trial.
 const view=()=>p.evaluate(()=>[...document.querySelectorAll('#trial>.screen')].filter(el=>!el.hidden).map(el=>el.id).join(','));
 const click=async sel=>{assert.ok(await p.evaluate(sel=>{const el=document.querySelector(sel);el?.click();return !!el;},sel),sel+' exists');await step();};
 const key=async code=>{await p.keyboard.press(code);await step();};
 await p.goto('file://'+process.cwd()+'/'+page+'#norender&debug');
 await p.waitForFunction(()=>window.ok(),null,{polling:100});await step();
 assert.equal(await view(),'trial-menu');
 // Garage: a word on the title (addScreen's menu entry). Nothing in it is locked and there are no goals.
 assert.ok(await shown('#trial-garage-open'),'Garage is on the title');
 await click('#trial-garage-open');
 assert.equal(await view(),'trial-garage','garage opens');
 assert.equal(await p.evaluate(()=>document.querySelectorAll('#trial-garage .gx-chip').length>0&&document.querySelectorAll('#trial-garage .lock,#trial-garage .gx-lock,#trial-gxgoals,#gx-toasts').length),0,'no locks, goals or unlock notices');
 await key('KeyG');
 assert.equal(await view(),'trial-garage','G opens nothing');
 await key('Escape');assert.equal(await view(),'trial-menu','back to the title');
 // Modes and the room: the trial menu's own screens.
 await click('#trial-modes-open');
 assert.equal(await view(),'trial-modes','mode select opens');
 assert.ok(await p.evaluate(()=>document.querySelectorAll('#trial-modes [data-run]').length>=5),'the runs are listed');
 await key('Escape');assert.equal(await view(),'trial-menu');
 await click('#trial-online');
 assert.equal(await view(),'trial-rooms','the room opens');
 await key('Escape');assert.equal(await view(),'trial-menu');
 // Settings › Buttons: feel's screen, stacked through addScreen.
 await click('#trial-open');
 assert.equal(await view(),'trial-settings');
 // Settings shows one list at a time (Tools/settings-groups.js): Buttons and Lesson are on the Controls tab.
 await click('#trial-settings [data-tab=controls]');
 assert.ok(await shown('#trial-controls')&&await shown('#trial-lesson'),'Buttons and Lesson in Settings');
 await click('#trial-controls');
 assert.equal(await view(),'trial-cb','the Controls screen opens');
 assert.ok(await p.evaluate(()=>document.querySelectorAll('#trial-cb .cb-row').length>0),'with its rows');
 await key('ArrowRight');assert.equal(await view(),'trial-cb','left and right stay on it (addScreen horizontal)');
 assert.ok(await p.evaluate(()=>!document.querySelector('#trial-prompts').hidden&&document.querySelector('#trial-prompts').innerHTML.length>0),'its own prompt bar');
 await key('Escape');assert.equal(await view(),'trial-settings','back to Settings');
 // Lesson: the first drive's pictures again (Tests/lesson.mjs), over a new run from the title.
 await click('#trial-lesson');
 assert.ok(await p.evaluate(()=>document.querySelector('#trial').hasAttribute('data-lesson')),'the pictures are due');
 assert.ok(['countdown','running'].includes(await p.evaluate(()=>document.body.dataset.trial)));
 assert.deepEqual(errors,[]);
 console.log('screens: garage (all open), modes, room, controls and lesson open; ok');
}finally{await b.close();}
