// Captures of the Modes surface (mode select, the day's challenge, race setup) for the
// interface hill climb (docs/interface.md).
//   node Tests/shots-modes.mjs [round] [page]   (default page: dist/index.html; npm run build first)
// Writes .scratch/interface-shots/modes-<round>/:
//  - <size>-<day|night>-modes (as opened), -modes-keys (focus moved by the arrows), -modes-hover,
//    -modes-pad (pad prompts), -modes-daily (the day's challenge focused), at 1366x768 and
//    1920x1080 by day and 1366x768 at night, with records (a full-course best, two stage medals);
//  - 1366x768-day-modes-empty (no records), -modes-extra (#extra-modes: reverse and drift listed),
//    -modes-pressed (a held press), -modes-glide-0..7 (the highlight moving, a tenth of the speed);
//  - race setup (#trial-setup, when the build has one): -setup (as opened), -setup-row (a row
//    focused), -setup-change (after Right), -setup-pad, -setup-daily, -setup-glide-0..7, -setup-back;
//  - 844x390-phone-modes, -modes-touch (a held touch), -setup, -setup-scrolled.
// Stills at the Medium preset (Low on the phone), the scene drawn at 8 fps. The real GPU on
// Georgie's PC (--use-angle=gl); software rendering elsewhere.
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const round=process.argv[2]||'r0',file=process.argv[3]||'dist/index.html';
const out=path.join('.scratch/interface-shots','modes-'+round);
mkdirSync(out,{recursive:true});
const win=process.platform==='win32';
const browser=await chromium.launch({args:win?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const KEY='vouliagmeni.settings.v1';
const errors=[],files=[],measure={};
const RECORDS={
 'vouliagmeni.lomvarda.v1.10307':[112.4,226.9,341.2],
 'vouliagmeni.splits.v1.10307':[84.9,171.6,240.8,341.2],
 'vouliagmeni.sectors.v2.10307':[84.1,86.0,69.2,100.4],
 'vouliagmeni.best.stage-varkiza.v1':[88.42],
 'vouliagmeni.best.stage-ribas.v1':[61.07],
};

async function open({w,h,light='day',quality='medium',touch=false,records=true,hash=''}){
 const context=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,hasTouch:touch,isMobile:touch,
  ...(touch?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
 await context.addInitScript(([KEY,s,rec])=>{try{
  localStorage.setItem(KEY,JSON.stringify({...JSON.parse(localStorage.getItem(KEY)||'{}'),...s}));
  for(const [k,v] of Object.entries(rec))localStorage.setItem(k,JSON.stringify(v));}catch{}
  // The scene at 8 fps (the PC is someone's daily machine); CSS still runs at full rate.
  const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>setTimeout(()=>raf(f),125);
 },[KEY,{light,quality,padReady:true},records?RECORDS:{}]);
 const page=await context.newPage();
 page.setDefaultTimeout(180000);
 page.on('pageerror',e=>{errors.push(e.message);console.log('page error:',e.message);});
 await page.goto(pathToFileURL(path.resolve(file)).href+'#debug&quality='+quality+hash,{timeout:240000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:400000});
 await page.waitForTimeout(2000);
 return {context,page};
}
const shot=async(page,name)=>{await page.waitForTimeout(650);const f=path.join(out,name+'.jpg');await page.screenshot({path:f,quality:84,timeout:180000});files.push(f);console.log('shot',name);};
const centre=(page,sel)=>page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||!e.getClientRects().length)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};},sel);
const press=async(page,key,n=1)=>{for(let i=0;i<n;i++){await page.keyboard.press(key);await page.waitForTimeout(240);}};
const pad=page=>page.evaluate(()=>{const t=document.getElementById('trial');if(t)t.dataset.input='pad';window.dispatchEvent(new Event('gamepadconnected'));});
const keys=page=>page.evaluate(()=>{const t=document.getElementById('trial');if(t)t.dataset.input='keys';});
const hasSetup=page=>page.evaluate(()=>!!document.querySelector('#trial-setup'));
const inSetup=page=>page.evaluate(()=>document.querySelector('#trial-modes')?.dataset.stage==='setup');
async function openModes(page){
 await page.evaluate(()=>document.querySelector('#trial-modes-open').click());
 await page.waitForFunction(()=>document.body.dataset.view==='modes',null,{timeout:30000});
 await page.waitForTimeout(500);
}
// Focus a run by its id (keys only, as a player would: Down until it is focused).
// Focus a run by its id (keys only, as a player would: Up, then Down, until it is focused).
async function focusRun(page,id){
 const at=()=>page.evaluate(()=>document.activeElement?.closest?.('[data-run]')?.dataset.run??document.activeElement?.id);
 for(const key of ['ArrowUp','ArrowDown']){
  let was=null;
  for(let i=0;i<12;i++){
   const now=await at();if(now===id)return true;if(now===was)break;was=now;
   await press(page,key);
  }
 }
 return false;
}
async function glide(page,name,key='ArrowDown'){
 const c=await page.context().newCDPSession(page);
 await c.send('Animation.enable');await c.send('Animation.setPlaybackRate',{playbackRate:.1});
 await page.keyboard.press(key);
 for(let i=0;i<8;i++){const f=path.join(out,`${name}-glide-${i}.jpg`);await page.screenshot({path:f,quality:80});files.push(f);}
 await c.send('Animation.setPlaybackRate',{playbackRate:1});await page.waitForTimeout(600);await c.detach();
 console.log('frames',name);
}
async function pressed(page,sel,name){
 const p=await centre(page,sel);if(!p)return;
 await page.mouse.move(p.x,p.y,{steps:6});await page.waitForTimeout(400);await page.mouse.down();await page.waitForTimeout(250);
 await shot(page,name);await page.mouse.move(2,2,{steps:4});await page.mouse.up();await page.waitForTimeout(300);
}
// Boxes of the screen's parts, for checking fixes moved (getBoundingClientRect).
const boxes=page=>page.evaluate(()=>{
 const r=e=>{if(!e)return null;const b=e.getBoundingClientRect();return [Math.round(b.x),Math.round(b.y),Math.round(b.width),Math.round(b.height)];};
 const s=document.querySelector('#trial-modes');
 const f=document.activeElement?.closest?.('.item');
 return {stage:s?.dataset.stage??null,items:[...s.querySelectorAll('.item')].filter(e=>e.getClientRects().length).map(e=>({id:e.dataset.run??e.dataset.id??e.id,box:r(e),bg:getComputedStyle(e).backgroundColor,border:getComputedStyle(e).borderColor})),
  focused:f?.dataset.run??f?.dataset.id??f?.id??null,setup:r(document.querySelector('#trial-setup')),prompts:document.querySelector('#trial-prompts')?.innerText?.replace(/\s+/g,' ')};
});
// Race setup: Enter on the focused run opens it (where the build has one).
async function setupTour(page,tag,full){
 if(!await hasSetup(page))return;
 await focusRun(page,'full');
 await press(page,'Enter');
 await page.waitForTimeout(500);
 if(!await inSetup(page)){console.log('setup did not open');return;}
 await shot(page,tag+'-setup');measure[tag+'-setup']=await boxes(page);
 if(!full)return;
 await press(page,'ArrowUp',2);await shot(page,tag+'-setup-row');
 await press(page,'ArrowRight');await shot(page,tag+'-setup-change');
 await press(page,'ArrowLeft');
 await pad(page);await shot(page,tag+'-setup-pad');await keys(page);
 await glide(page,tag+'-setup','ArrowDown');
 await press(page,'Escape');await shot(page,tag+'-setup-back');measure[tag+'-setup-back']=await boxes(page);
 if(await focusRun(page,'daily')){await press(page,'Enter');await page.waitForTimeout(500);if(await inSetup(page)){await shot(page,tag+'-setup-daily');await press(page,'Escape');}}
 // A stage's setup (no Target row), and Esc back onto it.
 if(await focusRun(page,'stage-ribas')){await press(page,'Enter');await page.waitForTimeout(500);
  if(await inSetup(page)){await shot(page,tag+'-setup-stage');await press(page,'Escape');await page.waitForTimeout(300);measure[tag+'-setup-stage-back']=await boxes(page);await shot(page,tag+'-setup-stage-back');}}
}

try{
 for(const [w,h,light] of [[1366,768,'day'],[1366,768,'night'],[1920,1080,'day']]){
  const tag=`${w}x${h}-${light}`,full=w===1366&&light==='day';
  const {context,page}=await open({w,h,light});
  await page.mouse.move(2,2);
  await openModes(page);
  await shot(page,tag+'-modes');measure[tag+'-modes']=await boxes(page);
  await press(page,'ArrowDown',2);await shot(page,tag+'-modes-keys');
  if(full){
   const sel='#trial-modes [data-run="stage-ribas"]';
   const p=await centre(page,sel);if(p){await page.mouse.move(p.x,p.y,{steps:8});await page.waitForTimeout(500);await shot(page,tag+'-modes-hover');}
   await page.mouse.move(2,2);
   await pressed(page,'#trial-modes [data-run="stage-limanakia"]',tag+'-modes-pressed');
  }
  await keys(page);
  await pad(page);await shot(page,tag+'-modes-pad');await keys(page);
  if(await focusRun(page,'daily'))await shot(page,tag+'-modes-daily');
  if(full)await glide(page,tag+'-modes','ArrowUp'); // from the daily up to Lomvarda
  await setupTour(page,tag,full);
  await context.close();
 }
 {
  const {context,page}=await open({w:1366,h:768,records:false});
  await openModes(page);await shot(page,'1366x768-day-modes-empty');
  await context.close();
 }
 {
  const {context,page}=await open({w:1366,h:768,hash:'&extra-modes'});
  await openModes(page);await shot(page,'1366x768-day-modes-extra');measure['1366x768-day-modes-extra']=await boxes(page);
  await context.close();
 }
 {
  const P='844x390-phone';
  const {context,page}=await open({w:844,h:390,touch:true,quality:'low'});
  await openModes(page);await shot(page,P+'-modes');measure[P+'-modes']=await boxes(page);
  const p=await centre(page,'#trial-modes [data-run="stage-varkiza"]');
  if(p){const c=await page.context().newCDPSession(page);
   await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});await page.waitForTimeout(350);
   await shot(page,P+'-modes-touch');await c.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await page.waitForTimeout(300);}
  if(await hasSetup(page)){
   await page.evaluate(()=>document.querySelector('#trial-modes [data-run="full"]').click());await page.waitForTimeout(700);
   if(await inSetup(page)){await shot(page,P+'-setup');measure[P+'-setup']=await boxes(page);
    await page.evaluate(()=>{const s=document.querySelector('#trial-modes');s.scrollTop=s.scrollHeight;const p=document.querySelector('#trial-setup');if(p)p.scrollTop=p.scrollHeight;});
    await shot(page,P+'-setup-scrolled');}
  }
  await context.close();
 }
}finally{
 await browser.close();
}
writeFileSync(path.join(out,'measure.json'),JSON.stringify(measure,null,1));
console.log('files',files.length);console.log(files.map(f=>path.basename(f)).join('\n'));
if(errors.length){console.log('page errors:',errors.length);process.exitCode=1;}
