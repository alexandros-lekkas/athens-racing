// Captures for the pause climb (.scratch/lanes/interface/climbs/pause.md): pause, confirm, the
// low-FPS offer (the confirm screen with a countdown) and the change notice (#change-note).
//   node Tests/shots-pause.mjs [round] [page]   (default page: dist/index.html; npm run build first)
// Writes .scratch/interface-shots/pause-<round>/:
//  - <size>-<day|night>-pause, -pause-focus (keys), -pause-hover (mouse), -pause-pad, -pause-pressed,
//    -confirm, -confirm-focus, -offer, -offer-focus, -note, at 1366x768 and 1920x1080;
//  - 844x390-phone[-night]-pause, -pause-touch (a held press), -confirm, -offer, -note;
//  - 1366x768-day-pause-glide-0..7 and -confirm-glide-0..7: one key press at a tenth of the speed.
//  - Day lesson pause, released touch and the offer halfway through the countdown.
// The Photo item is shown (the replay lane installs photo mode; this branch may not have it).
// Medium preset, the scene drawn at 8 fps. The low-FPS offer comes from that throttle itself:
// ten seconds of driving at 8 fps is what the real offer waits for.
// The real GPU where there is one (Georgie's PC, --use-angle=gl); software rendering elsewhere.
import {chromium} from 'playwright';
import {measure as uiMetrics} from './ui-metrics.mjs';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const round=process.argv[2]||'r0',file=process.argv[3]||'dist/index.html';
const out=path.join('.scratch/interface-shots','pause-'+round);
mkdirSync(out,{recursive:true});
const win=process.platform==='win32';
const browser=await chromium.launch({args:win?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const KEY='vouliagmeni.settings.v1';
const errors=[],files=[];

async function open({w,h,light='day',touch=false,lesson=false}){
 const quality='medium';
 const context=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,hasTouch:touch,isMobile:touch,
  ...(touch?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
 await context.addInitScript(([KEY,s])=>{try{localStorage.setItem(KEY,JSON.stringify({...JSON.parse(localStorage.getItem(KEY)||'{}'),...s}));}catch{}},[KEY,{light,quality,padReady:true}]);
 await context.addInitScript(()=>localStorage.setItem('vouliagmeni.lomvarda.v1.10307','[105,209,321.084]'));
 // The scene draws at 8 frames a second (the PC is someone's daily machine); CSS runs at full rate.
 await context.addInitScript(()=>{const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>setTimeout(()=>raf(f),125);});
 const page=await context.newPage();
 page.setDefaultTimeout(180000);
 page.on('pageerror',e=>{errors.push(e.message);console.log('page error:',e.message);});
 await page.goto(pathToFileURL(path.resolve(file)).href+'#debug&quality='+quality+(lesson?'&lesson':''),{timeout:240000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:400000});
 await page.waitForTimeout(2000);
 return {context,page};
}
async function metrics(page,name){
 const root='#trial :is(#trial-pause,#trial-confirm):not([hidden])';
 console.log('CLEAN',name,JSON.stringify(await uiMetrics(page,root)));
}
const shot=async(page,name,wait=600)=>{await page.waitForTimeout(wait);const f=path.join(out,name+'.jpg');await page.screenshot({path:f,quality:84,timeout:180000});files.push(f);console.log('shot',name);await metrics(page,name);};
const centre=(page,sel)=>page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||!e.getClientRects().length)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};},sel);
const click=async(page,sel)=>{const ok=await page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||e.hidden||!e.getClientRects().length)return false;e.click();return true;},sel);await page.waitForTimeout(600);return ok;};
const hover=async(page,sel)=>{const p=await centre(page,sel);if(p){await page.mouse.move(p.x,p.y,{steps:8});await page.waitForTimeout(500);}return !!p;};
const press=async(page,key,n=1)=>{for(let i=0;i<n;i++){await page.keyboard.press(key);await page.waitForTimeout(260);}};
// A single D-pad up, through pollPad and the automatic device label selection.
async function pad(page){
 const from=await page.evaluate(()=>{
  const buttons=Array.from({length:17},(_,i)=>({pressed:i===12,value:Number(i===12)}));
  navigator.getGamepads=()=>[{id:'Xbox Wireless Controller',mapping:'standard',connected:true,index:0,axes:[0,0,0,0],buttons}];
  return document.activeElement.id;
 });
 await page.waitForFunction(id=>document.activeElement.id!==id,from,{polling:30,timeout:3000});
 await page.evaluate(()=>delete navigator.getGamepads);
}
const photo=page=>page.evaluate(()=>{const p=document.getElementById('trial-pphoto');if(p)p.hidden=false;});
const trial=(page,s,timeout=60000)=>page.waitForFunction(s=>document.body.dataset.trial===s,s,{timeout});
async function measure(page,tag){
 const result=await page.evaluate(()=>{
  const screen=document.querySelector('#trial :is(#trial-pause,#trial-confirm):not([hidden])');
  if(!screen)return null;
  const rect=e=>{
   const {x,y,width,height}=e.getBoundingClientRect();
   return [x,y,width,height].map(Math.round);
  };
  const panel=screen.querySelector('.pause-panel'),heading=screen.querySelector('h2');
  const tiles=[...screen.querySelectorAll('.tower .item:not([hidden])')];
  const note=document.getElementById('change-note'),hud=document.getElementById('trial-hud');
  const row=screen.querySelector('#trial-pause-note:not(:empty)'),footer=document.getElementById('trial-prompts');
  const focus=document.activeElement,style=getComputedStyle(focus);
  const dial=screen.querySelector('.dial');
  const lit=tiles.filter(e=>getComputedStyle(e).backgroundImage.includes('rgb(229, 38, 28)'));
  return {screen:screen.id,quality:document.body.dataset.quality,heading:[heading.textContent,rect(heading)],
   panel:rect(panel),blur:getComputedStyle(panel).backdropFilter,focus:document.activeElement.id,
   lit:lit.map(e=>e.id),hud:hud.checkVisibility({visibilityProperty:true,opacityProperty:true}),
   held:focus.hasAttribute('data-held'),
   dial:dial?[rect(dial),Number(dial.querySelector('b').textContent),Number(dial.querySelector('.sweep').getAttribute('stroke-dashoffset'))]:null,
   press:[focus.matches(':active'),style.filter,style.boxShadow],footer:rect(footer),
   status:row?[rect(row),getComputedStyle(row).fontSize,row.textContent,getComputedStyle(note).clipPath]:null,
   note:note?.style.opacity==='1'?[rect(note),getComputedStyle(note).fontSize,note.textContent]:null,
   items:tiles.map(e=>{
    const l=e.querySelector('.lab'),n=e.querySelector('.num'),i=e.querySelector('.ico svg');
    return [e.id,rect(e),e.scrollWidth>e.clientWidth||l.scrollWidth>l.clientWidth?'overflow':'',
     rect(l),n&&[n.textContent,rect(n),getComputedStyle(n).clipPath],i?.childElementCount?rect(i)[2]:0];
   })};
 });
 console.log('MEASURE',tag,JSON.stringify(result));
 if(tag.endsWith('-pause-touch')&&(!result?.held||!result.press[2].includes('2px inset')))errors.push(tag+' rim');
 if(tag.endsWith('-released')&&(result?.held||result?.focus!=='trial-restart'))errors.push(tag+' release');
 if(tag.includes('-offer')){
  const dial=result?.dial;
  if(!dial||dial[1]+dial[2]!==10||dial[0][3]>result.items[1][1][3])errors.push(tag+' timer');
 }
 if(tag.endsWith('-note')){
  const [row,,message,clip]=result?.status??[];
  if(!row||!message.includes('Restored Medium')||clip==='none'||row[1]+row[3]>result.panel[1]+result.panel[3]||
   result.footer[3]&&result.panel[1]+result.panel[3]>=result.footer[1])errors.push(tag+' status');
 }
 if(!result||result.lit.length!==1||result.lit[0]!==result.focus||result.items.some(i=>i[2]||!i[5]))errors.push(tag);
}

async function bestTime(page,tag){
 await click(page,'#trial-runs-open');
 await click(page,'#trial-reset');
 await shot(page,tag+'-reset');await measure(page,tag+'-reset');
 await click(page,'#trial-cancel');
 await press(page,'Escape');
}

async function startRun(page){
 await click(page,'#trial-start');
 await trial(page,'running',400000);
 await page.waitForTimeout(1200);
}
async function pauseNow(page,touch){
 if(touch)await page.evaluate(()=>document.getElementById('trial-pausebtn')?.click());
 else await page.keyboard.press('Escape');
 await trial(page,'paused',30000);
 await photo(page);
 await page.waitForTimeout(800);
}
async function lessonPause(page,tag,touch){
 await pauseNow(page,touch);
 const skip=page.locator('#trial-skip-lesson');
 await skip.focus({timeout:3000});
 await shot(page,tag+'-lesson');await measure(page,tag+'-lesson');
 if(!await click(page,'#trial-skip-lesson'))throw new Error('missing Skip lesson');
 await trial(page,'running');await page.waitForTimeout(500);
}
async function halfway(page,tag){
 await page.waitForFunction(()=>Number(document.querySelector('#trial-erase .dial b')?.textContent)<=5,null,{timeout:9000,polling:60});
 await shot(page,tag+'-offer-half',0);await measure(page,tag+'-offer-half');
}
// The low-FPS offer: drive (the 8 fps scene is slow enough) until the run pauses itself on the offer.
async function offer(page,touch){
 if(!touch)await page.keyboard.down('KeyW');
 const ok=await page.waitForFunction(()=>document.body.dataset.trial==='paused'&&/FPS/.test(document.getElementById('trial-ask')?.textContent||''),null,{timeout:45000}).then(()=>true,()=>false);
 if(!touch)await page.keyboard.up('KeyW');
 if(!ok)errors.push('offer did not appear');
 return ok;
}
// The change notice: a Graphics change the guard undoes (as when the driver runs out of memory).
async function note(page,name){
 const panel=page.locator('#trial-pause .pause-panel'),before=await panel.boundingBox();
 await page.evaluate(()=>{const q=window.quality;if(!q)return;q.set(q.tier==='low'?'medium':'low');setTimeout(()=>q.guard?.undo('ran out of graphics memory'),300);});
 await shot(page,name,1600);await measure(page,name);
 const after=await panel.boundingBox();
 if(before.x!==after.x||Math.abs(before.y-after.y)>1)errors.push(name+' shifted');
}
async function glide(page,name,key){
 const c=await page.context().newCDPSession(page);
 await c.send('Animation.enable');await c.send('Animation.setPlaybackRate',{playbackRate:.1});
 await page.keyboard.press(key);
 for(let i=0;i<8;i++){const f=path.join(out,`${name}-glide-${i}.jpg`);await page.screenshot({path:f,quality:80});files.push(f);await metrics(page,`${name}-glide-${i}`);}
 await c.send('Animation.setPlaybackRate',{playbackRate:1});await page.waitForTimeout(600);await c.detach();
 console.log('frames',name);
}

async function desktop(w,h,light){
 const tag=`${w}x${h}-${light}`,full=w===1366&&light==='day';
 const {context,page}=await open({w,h,light,lesson:full});
 try{
  await page.mouse.move(2,2);
  if(full)await bestTime(page,tag);
  await startRun(page);
  if(full)await lessonPause(page,tag,false);
  await pauseNow(page);
  await shot(page,tag+'-pause');await measure(page,tag+'-pause');
  await press(page,'ArrowDown');await shot(page,tag+'-pause-focus');await measure(page,tag+'-pause-focus');
  if(full){
   await hover(page,'#trial-psettings');await shot(page,tag+'-pause-hover');await measure(page,tag+'-pause-hover');await page.mouse.move(2,2);
   await pad(page);await shot(page,tag+'-pause-pad');await measure(page,tag+'-pause-pad');
   const p=await centre(page,'#trial-restart');
   if(p){await page.mouse.move(p.x,p.y,{steps:6});await page.waitForTimeout(400);await page.mouse.down();await page.waitForTimeout(250);await shot(page,tag+'-pause-pressed',100);await measure(page,tag+'-pause-pressed');await page.mouse.move(2,2,{steps:4});await page.mouse.up();await page.waitForTimeout(300);}
   await page.evaluate(()=>document.getElementById('trial-resume')?.focus());
   await glide(page,tag+'-pause','ArrowDown');
  }
  await page.evaluate(()=>document.getElementById('trial-quit')?.focus());
  await click(page,'#trial-quit');
  await shot(page,tag+'-confirm');await measure(page,tag+'-confirm');
  if(full){await glide(page,tag+'-confirm','ArrowDown');await shot(page,tag+'-confirm-focus');await measure(page,tag+'-confirm-focus');
   await pad(page);await shot(page,tag+'-confirm-pad');await measure(page,tag+'-confirm-pad');}
  else{await press(page,'ArrowDown');await shot(page,tag+'-confirm-focus');}
  await press(page,'Escape');await page.waitForTimeout(400);
  if(full||w===1920&&light==='day')await note(page,tag+'-note');
  await press(page,'Escape');
  await trial(page,'running',30000).catch(()=>{});
  if(await offer(page)){
   await shot(page,tag+'-offer',300);await measure(page,tag+'-offer');
   await press(page,'ArrowDown');await shot(page,tag+'-offer-focus',200);
   if(full){await pad(page);await shot(page,tag+'-offer-pad',300);await measure(page,tag+'-offer-pad');await halfway(page,tag);}
  }
 }catch(e){errors.push(e.message);console.log(tag,'failed:',e.message);}
 await context.close();
}
async function phone(light){
 const P='844x390-phone'+(light==='night'?'-night':'');
 const {context,page}=await open({w:844,h:390,light,touch:true,lesson:light==='day'});
 try{
  await startRun(page);
  if(light==='day')await lessonPause(page,P,true);
  await pauseNow(page,true);
  await shot(page,P+'-pause');await measure(page,P+'-pause');
  if(light==='day'){
   const p=await centre(page,'#trial-restart');
   if(p){const c=await page.context().newCDPSession(page);
    await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});await page.waitForTimeout(350);
    await shot(page,P+'-pause-touch',100);await measure(page,P+'-pause-touch');await c.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await shot(page,P+'-pause-released',300);await measure(page,P+'-pause-released');await c.detach();}
   await click(page,'#trial-quit');await shot(page,P+'-confirm');await measure(page,P+'-confirm');
   await click(page,'#trial-cancel');
   await note(page,P+'-note');
   await click(page,'#trial-resume');
   await trial(page,'running',30000).catch(()=>{});
   if(await offer(page,true)){await shot(page,P+'-offer',300);await measure(page,P+'-offer');await halfway(page,P);}
  }
 }catch(e){errors.push(e.message);console.log(P,'failed:',e.message);}
 await context.close();
}

try{
 await desktop(1366,768,'day');
 await desktop(1366,768,'night');
 await desktop(1920,1080,'day');
 await desktop(1920,1080,'night');
 await phone('day');
 await phone('night');
}finally{
 await browser.close();
}
console.log('files',files.length);console.log(files.map(f=>path.basename(f)).join('\n'));
if(errors.length){console.log('capture errors:',errors);process.exitCode=1;}
