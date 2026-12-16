// Settings groups (Tools/settings-groups.js) in the built game: every group is
// reachable by keys, by the pad's bumpers, by row and by click; values
// change and persist across a reload, as does the last group. Ultra is never offered.
// node Tests/settings-groups.mjs [dist/index.html]
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const file=process.argv[2]||'dist/index.html';
const win=process.platform==='win32';
const browser=await chromium.launch({args:win?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const KEY='vouliagmeni.settings.v1';
const errors=[];
try{
 const context=await browser.newContext({viewport:{width:1366,height:768}});
 await context.addInitScript(KEY=>{
  if(!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','1');localStorage.clear();localStorage.setItem(KEY,JSON.stringify({padReady:true,quality:'medium'}));}
  const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
  window.__pad={id:'Xbox 360 Controller (XInput STANDARD GAMEPAD)',index:0,connected:true,mapping:'standard',axes:[0,0,0,0],buttons,timestamp:0,vibrationActuator:null};
  navigator.getGamepads=()=>[window.__pad,null,null,null];
 },KEY);
 const p=await context.newPage();
 p.setDefaultTimeout(120000);
 p.on('pageerror',e=>errors.push(e.message));
 let loaded=false;
 const load=async()=>{
  if(loaded)await p.reload({timeout:240000});else await p.goto(pathToFileURL(path.resolve(file)).href+'#debug&quality=medium',{timeout:240000});
  loaded=true;
  await p.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:400000});
  await p.waitForTimeout(800);
  await p.evaluate(()=>document.querySelector('#trial-open').click());
  await p.waitForFunction(()=>document.body.dataset.view==='settings');
  await p.waitForTimeout(300);
 };
 const group=()=>p.evaluate(()=>document.querySelector('#trial-settings').dataset.group);
 const focused=()=>p.evaluate(()=>{const a=document.activeElement?.closest('.item');return a?.dataset.id??a?.id;});
 const stored=()=>p.evaluate(KEY=>JSON.parse(localStorage.getItem(KEY)||'{}'),KEY);
 const key=async(k,n=1)=>{for(let i=0;i<n;i++){await p.keyboard.press(k);await p.waitForTimeout(120);}};
 const pad=async index=>{
  await p.evaluate(i=>{__pad.buttons[i]={pressed:true,touched:true,value:1};__pad.timestamp++;},index);await p.waitForTimeout(160);
  await p.evaluate(i=>{__pad.buttons[i]={pressed:false,touched:false,value:0};__pad.timestamp++;},index);await p.waitForTimeout(160);
 };
 const visibleRows=()=>p.evaluate(()=>[...document.querySelectorAll('#trial-settings .list>.item')].filter(el=>el.getClientRects().length).map(el=>el.dataset.id??el.id));

 await load();
 const order=await p.locator('#trial-settings .panel:visible').evaluateAll(panels=>panels.map(el=>el.dataset.panel));
 console.log('groups',order);
 assert.deepEqual(order,['display','access','driving','sound','controls','race']);
 const originalRows=await visibleRows();
 assert.equal(originalRows.length,26);
 assert.ok(originalRows.includes('ghost')&&originalRows.includes('trial-goal')&&originalRows.includes('line'));
 assert.equal(await p.locator('[data-panel=controls] #trial-lesson:visible').count(),1);
 assert.equal(await p.locator('[data-id=damage] .seg svg:visible').count(),0);
 for(const id of ['mute','line','abs','autobrake','steerhelp','contrast']){
  assert.deepEqual(await p.locator('[data-id='+id+'] .seg i').allTextContents(),['Off','On']);
 }
 const options=p.locator('[data-id=quality] .seg i');
 assert.deepEqual(await options.allTextContents(),['Auto','Potato','Low','Medium','High']);
 await options.first().click();assert.equal((await stored()).quality,'auto');
 await options.last().click();assert.equal((await stored()).quality,'high');
 await options.nth(3).click();assert.equal((await stored()).quality,'medium');
 // A graphics change makes the menu inert while it applies (Tools/apply-graphics.js), then focus returns to the first row.
 const settle=async()=>{await p.waitForFunction(()=>!window.quality?.changing);await p.waitForTimeout(200);};
 await settle();
 assert.equal(await p.locator('#trial-settings .cols').evaluate(el=>el.scrollHeight-el.clientHeight),0);
 assert.equal(await group(),'display');
 assert.deepEqual((await visibleRows()).slice(0,2),['quality','resolution']);
 assert.equal(await focused(),'quality','opens on the first row');
 // Ultra is not offered; stepping never lands on it.
 assert.ok(!(await p.locator('#trial-settings [data-id=quality]').textContent()).includes('Ultra'));
 const seen=new Set();
 for(let i=0;i<6;i++){await key('ArrowRight');seen.add((await stored()).quality);await settle();}
 assert.ok(!seen.has('ultra'),'ultra skipped: '+[...seen]);
 assert.deepEqual([...seen].sort(),['auto','high','low','medium','potato']);
 for(let i=0;i<5&&(await stored()).quality!=='medium';i++){await key('ArrowRight');await settle();}

 // Keys: E / Q, Tab / Shift+Tab.
 const walk=[];
 for(const _ of order){
  walk.push(await group());
  assert.equal(await p.locator('#trial-desc').evaluate(el=>el.closest('.panel')?.dataset.panel),await group());
  await key('e');
 }
 assert.deepEqual(walk,order,'E visits every group');
 assert.equal(await group(),order[0],'E wraps');
 await key('q');assert.equal(await group(),order.at(-1));
 await key('Tab');assert.equal(await group(),order[0]);
 await key('Tab');assert.equal(await group(),'access');
 await key('Shift+Tab');assert.equal(await group(),'display');

 // Sound: the slider steps the volume.
 await key('e',3);assert.equal(await focused(),'volume');
 await key('ArrowLeft');assert.equal((await stored()).volume,.9);

 await key('ArrowDown');assert.equal(await focused(),'mute');
 await key('ArrowRight');assert.equal((await stored()).mute,true);
 assert.equal(await p.locator('[data-id=volume] .val').textContent(),'Muted');
 await key('m');assert.equal((await stored()).mute,false);
 assert.equal(await p.locator('[data-id=volume] .val').textContent(),'90%');
 assert.equal(await p.locator('[data-id=mute]').getAttribute('aria-label'),'Mute, Off');

 // The bumpers jump between panels without hiding any rows.
 await pad(4);assert.equal(await group(),'driving','LB');
 assert.equal(await focused(),'stability');
 await pad(15);
 const dsc=(await stored()).stability;assert.equal(dsc,0);
 await pad(5);assert.equal(await group(),'sound','RB');
 await pad(5);assert.equal(await group(),'controls');
 assert.equal(await focused(),'pedals');
 await key('ArrowRight');assert.equal((await stored()).pedals,'stick');
 await p.locator('[data-id=pedals] .seg i').first().click();
 assert.equal((await stored()).pedals,'triggers');
 await p.locator('[data-id=vibration] .hits i').nth(2).click();
 assert.equal((await stored()).vibration,.5);
 await key('ArrowDown',2);assert.equal(await focused(),'trial-lesson');
 await key('Tab');assert.equal(await group(),'race');
 assert.deepEqual(await visibleRows(),originalRows);
 const light=p.locator('#trial-settings [data-id=light]');
 for(let i=0;i<5&&(await stored()).light!=='night';i++)await light.locator('.next').click();
 assert.equal((await stored()).light,'night');
 await p.locator('#trial-target').fill('bad');await key('Enter');
 assert.ok(await p.locator('#trial-goal.bad').count());
 assert.equal(await p.locator('#trial-target').getAttribute('aria-invalid'),'true');
 assert.match(await p.locator('#trial-desc').textContent(),/Seconds must be under 60/);
 await p.locator('#trial-target').fill('530');await key('Enter');
 assert.equal(await p.locator('#trial-goal.bad').count(),0);
 // Hover moves focus.
 const box=await p.locator('#trial-settings [data-id=ghost]').boundingBox();
 await p.mouse.move(box.x+20,box.y+box.height/2,{steps:4});await p.waitForTimeout(200);
 assert.equal(await focused(),'ghost');

 // Reload: values and the last group stay.
 await load();
 assert.equal(await group(),'race','last group remembered');
 const s=await stored();
 assert.deepEqual([s.volume,s.light,s.quality,s.pedals,s.stability],[.9,'night','medium','triggers',dsc]);
 assert.equal(await light.locator('.step b').textContent(),'Night');
 await key('Escape');assert.equal(await p.evaluate(()=>document.body.dataset.view),'menu');
 // Modes installs its own race setup after trialMenu has initialized.
 await p.evaluate(()=>{window.__debug.game.raceSetup={};document.querySelector('#trial-open').click();});
 assert.equal(await p.locator('[data-panel=race]:visible').count(),0);
 assert.equal(await focused(),'quality');
 await key('Shift+Tab');assert.equal(await group(),'sound');
 await key('ArrowUp');assert.equal(await focused(),'trial-lesson');
 await key('Enter');
 assert.ok(await p.locator('#trial[data-lesson]').count(),'Lesson launches from the Controls panel');
 assert.deepEqual(errors,[]);
 console.log('settings groups ok');
}finally{await browser.close();}
