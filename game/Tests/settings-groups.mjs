// Settings (Tools/settings-groups.js) and the ways out of a pause (Tools/tiles-pause.js) in
// the built game: every setting is on one short list, reached by keys, bumpers and clicks;
// values and the last tab persist; back goes one step back and never ends a drive.
// node Tests/settings-groups.mjs [dist/index.html]
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const file=process.argv[2]||'dist/index.html';
const win=process.platform==='win32';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:win?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const KEY='vouliagmeni.settings.v1';
const errors=[];
try{
 const context=await browser.newContext({viewport:{width:1366,height:768}});
 await context.addInitScript(KEY=>{
  if(!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','1');localStorage.clear();localStorage.setItem(KEY,JSON.stringify({padReady:true,quality:'medium'}));}
  const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
  window.__pad={id:'Xbox 360 Controller (XInput STANDARD GAMEPAD)',index:0,connected:true,mapping:'standard',axes:[0,0,0,0],buttons,timestamp:0,vibrationActuator:null};
  navigator.getGamepads=()=>[window.__pad,null,null,null];
  // Software drawing takes seconds a frame and this is about the menus: once the game is ready its picture stands still.
  const gl=WebGL2RenderingContext.prototype;
  const still=(o,k)=>{const draw=o[k];o[k]=function(...a){if(!window.__still)draw.apply(this,a);};};
  for(const k of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','drawRangeElements'])still(gl,k);
  const extension=gl.getExtension,seen=new WeakSet();
  gl.getExtension=function(name){
   const e=extension.call(this,name);
   if(e&&name==='WEBGL_multi_draw'&&!seen.has(e)){seen.add(e);for(const k in e)if(k.startsWith('multiDraw'))still(e,k);}
   return e;
  };
 },KEY);
 const p=await context.newPage();
 p.setDefaultTimeout(120000);
 p.on('pageerror',e=>errors.push(e.message));
 let loaded=false;
 const load=async()=>{
  if(loaded)await p.reload({timeout:240000});else await p.goto(pathToFileURL(path.resolve(file)).href+'#debug&quality=medium',{timeout:240000});
  loaded=true;
  await p.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:400000});
  await p.evaluate(()=>{window.__still=true;});
  await p.waitForTimeout(800);
  await p.evaluate(()=>document.querySelector('#trial-open').click());
  await p.waitForFunction(()=>document.body.dataset.view==='settings');
  await p.waitForTimeout(300);
 };
 const group=()=>p.evaluate(()=>document.querySelector('#trial-settings').dataset.group);
 const focused=()=>p.evaluate(()=>{const a=document.activeElement?.closest('.item');return a?.dataset.id??a?.id;});
 const stored=()=>p.evaluate(KEY=>JSON.parse(localStorage.getItem(KEY)||'{}'),KEY);
 const key=async(k,n=1)=>{for(let i=0;i<n;i++){await p.keyboard.press(k);await p.waitForTimeout(120);}};
 // A press is held for whole frames: the pad is read once a frame, however slow the machine.
 const frames=n=>p.evaluate(n=>new Promise(r=>{const f=()=>n--?requestAnimationFrame(f):r();f();}),n);
 const pad=async index=>{
  for(const on of [true,false]){
   await p.evaluate(([i,on])=>{__pad.buttons[i]={pressed:on,touched:on,value:+on};__pad.timestamp++;},[index,on]);await frames(3);await p.waitForTimeout(60);
  }
 };
 const visibleRows=()=>p.evaluate(()=>[...document.querySelectorAll('#trial-settings .list>.item')].filter(el=>el.getClientRects().length).map(el=>el.dataset.id??el.id));

 await load();
 const tabs=p.locator('#trial-settings .tab');
 const order=await tabs.evaluateAll(l=>l.map(el=>el.dataset.tab));
 assert.deepEqual(order,['display','sound','driving','controls','race','access']);
 // One short list at a time, and every setting is on exactly one of them.
 const seenRows=[];
 for(const id of order){
  await p.locator(`[data-tab=${id}]`).click();await p.waitForTimeout(120);
  assert.equal(await group(),id);
  assert.equal(await tabs.evaluateAll(l=>l.filter(el=>el.getAttribute('aria-selected')==='true').map(el=>el.dataset.tab).join()),id);
  const rows=await visibleRows();
  assert.ok(rows.length>=2&&rows.length<=6,id+' is a short list: '+rows);
  assert.equal(await focused(),rows[0],'a tab opens on its first row');
  assert.equal(await p.locator('#trial-settings .cols').evaluate(el=>el.scrollHeight-el.clientHeight),0,id+' fits');
  seenRows.push(...rows);
 }
 const every=['quality','resolution','volume','mute','gearbox','line','autobrake','steerhelp','abs','stability','trial-controls','pedals','padLabels','vibration','trial-lesson','light','weather','damage','ghost','shake','palette','hud','contrast','throttle','hands'];
 assert.deepEqual([...seenRows].sort(),[...every].sort(),'every setting can be reached');
 for(const id of ['mute','line','abs','autobrake','steerhelp','contrast'])
  assert.deepEqual(await p.locator('[data-id='+id+'] .seg i').allTextContents(),['Off','On']);

 // Quality: the list stays open while it applies, and says what is drawn.
 const settle=async()=>{await p.waitForFunction(()=>!window.quality?.changing);await p.waitForTimeout(200);};
 await p.locator('[data-tab=display]').click();
 const options=p.locator('[data-id=quality] .seg i');
 assert.deepEqual(await options.allTextContents(),['Auto','Potato','Low','Medium','High']);
 const draws=()=>p.locator('#trial-desc').textContent();
 await options.nth(1).click();await settle();
 assert.equal((await stored()).quality,'potato');assert.equal(await draws(),'No shadows, 650 m view, few plants');
 assert.equal(await p.evaluate(()=>document.body.dataset.view),'settings','settings stay open');
 await options.nth(3).click();await settle();
 assert.equal((await stored()).quality,'medium');assert.equal(await draws(),'Sharp shadows, 3 km view, most plants');
 await p.locator('[data-id=quality]').focus();
 const seen=new Set();
 for(let i=0;i<5;i++){await key('ArrowRight');seen.add((await stored()).quality);await settle();assert.equal(await focused(),'quality','focus stays');}
 assert.deepEqual([...seen].sort(),['auto','high','low','medium','potato']);
 assert.equal((await stored()).quality,'medium');

 // Keys: E / Q, Tab / Shift+Tab.
 const walk=[];
 for(const _ of order){walk.push(await group());await key('e');}
 assert.deepEqual(walk,order,'E visits every tab');
 assert.equal(await group(),order[0],'E wraps');
 await key('q');assert.equal(await group(),order.at(-1));
 await key('Tab');assert.equal(await group(),order[0]);
 await key('Shift+Tab');assert.equal(await group(),order.at(-1));
 await key('Tab',2);assert.equal(await focused(),'volume');
 await key('ArrowLeft');assert.equal((await stored()).volume,.9);
 await key('ArrowDown');assert.equal(await focused(),'mute');
 await key('ArrowDown');assert.equal(await focused(),'volume','the arrows stay on the list');
 await key('ArrowDown');await key('ArrowRight');assert.equal((await stored()).mute,true);
 assert.equal(await p.locator('[data-id=volume] .val').textContent(),'Muted');
 await key('m');assert.equal((await stored()).mute,false);
 assert.equal(await p.locator('[data-id=volume] .val').textContent(),'90%');
 assert.equal(await p.locator('[data-id=mute]').getAttribute('aria-label'),'Mute, Off');

 // The bumpers change tab, the d-pad changes the value.
 await pad(5);assert.equal(await group(),'driving','RB');
 assert.equal(await focused(),'gearbox');
 await pad(15);assert.equal((await stored()).gearbox,'manual');
 await pad(14);assert.equal((await stored()).gearbox,'auto');
 await p.locator('[data-id=stability] .seg i').nth(2).click();assert.equal((await stored()).stability,0);
 await pad(5);assert.equal(await group(),'controls');
 assert.equal(await focused(),'trial-controls');
 await key('ArrowDown');assert.equal(await focused(),'pedals');
 await key('ArrowRight');assert.equal((await stored()).pedals,'stick');
 await p.locator('[data-id=pedals] .seg i').first().click();
 assert.equal((await stored()).pedals,'triggers');
 await p.locator('[data-id=vibration] .hits i').nth(2).click();
 assert.equal((await stored()).vibration,.5);
 await pad(4);assert.equal(await group(),'driving','LB');
 await pad(5);await pad(5);assert.equal(await group(),'race');
 const light=p.locator('#trial-settings [data-id=light]');
 for(let i=0;i<5&&(await stored()).light!=='night';i++)await light.locator('.next').click();
 assert.equal((await stored()).light,'night');
 // Hover moves focus.
 const box=await p.locator('#trial-settings [data-id=ghost]').boundingBox();
 await p.mouse.move(box.x+20,box.y+box.height/2,{steps:4});await p.waitForTimeout(200);
 assert.equal(await focused(),'ghost');

 // Reload: values and the last tab stay.
 await load();
 assert.equal(await group(),'race','last tab remembered');
 const s=await stored();
 assert.deepEqual([s.volume,s.light,s.quality,s.pedals,s.stability],[.9,'night','medium','triggers',0]);
 assert.equal(await light.locator('.step b').textContent(),'Night');
 await key('Escape');assert.equal(await p.evaluate(()=>document.body.dataset.view),'menu');

 // Pause: each place one press away, and back always one step back, to the same drive.
 const view=()=>p.evaluate(()=>document.body.dataset.view+'/'+document.body.dataset.trial);
 await p.locator('#trial-start').click();
 await p.waitForFunction(()=>['running','countdown'].includes(document.body.dataset.trial));
 await key('Escape');assert.equal(await view(),'paused/paused');
 assert.equal(await focused(),'trial-resume','resume is the first choice');
 const camera=await p.evaluate(()=>window.game.mode());
 for(const [id,name] of [['pmodes','modes'],['pgarage','garage'],['online-pause','rooms'],['psettings','settings']]){
  await p.locator('#trial-'+id).click();assert.equal(await view(),name+'/paused');
  if(name==='garage')assert.equal(await p.evaluate(()=>window.game.mode()),0,'the garage shows the car');
  await key('Escape');assert.equal(await view(),'paused/paused',name+' goes back to the pause');
  assert.equal(await focused(),'trial-'+id);
  assert.equal(await p.evaluate(()=>window.game.mode()),camera);
 }
 await p.locator('#trial-psettings').click();await p.locator('[data-tab=controls]').click();
 await p.locator('#trial-controls').click();assert.equal(await view(),'controls-b/paused');
 await key('Escape');assert.equal(await view(),'settings/paused');
 assert.equal(await focused(),'trial-controls');
 await key('Escape');
 // Leaving asks first, and staying is the first choice.
 await p.locator('#trial-quit').click();assert.equal(await view(),'confirm/paused');
 assert.equal(await focused(),'trial-cancel');
 await key('Enter');assert.equal(await view(),'paused/paused');
 await key('Escape');assert.match(await view(),/^drive\//,'Esc goes back to the road');
 assert.deepEqual(errors,[]);
 console.log('settings groups ok');
}finally{await browser.close();}
