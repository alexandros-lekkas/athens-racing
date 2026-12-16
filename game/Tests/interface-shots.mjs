// Screenshots, a focus video and a cost measurement of the menus over the drawn game,
// for the interface review rounds (docs/interface.md).
//   node Tests/interface-shots.mjs [round] [page]   (default page: dist/index.html; npm run build first)
// Writes to .scratch/interface-shots/<round>/:
//  - <size>-<day|night>-title, -title-hover (mouse on Leaderboard/Settings), -title-keys (focus moved
//    by the arrow keys), -title-pad (pad prompts), -settings, -pause, at 1920x1080, 1366x768 and
//    960x540, by day and at night, on High graphics;
//  - 1366x768-potato-title and -pause (Potato graphics: no blur);
//  - 844x390-phone-title, -settings and -pause (touch, phone landscape);
//  - <tag>-title-glide-0..7 and -pause-glide-0..7: the highlight moving, slowed to a tenth; -title-pressed,
//    844x390-phone-title-touch: a held press; rooms, practice, leaderboard, runs, credits, controls, confirm;
//  - focus.webm: 1280x720, the mouse and then the keys moving the highlight between title items;
//  - cost.json: the title screen's frame time (median and p95 of rAF intervals over 4 s) as shipped
//    and with every backdrop-filter switched off, and the blurred area as a share of the window.
// Stills at the Medium preset (SHOT_QUALITY to change), the scene drawn at 8 fps; the cost run at High, uncapped.
// The real GPU where there is one (Georgie's PC, --use-angle=gl); software rendering elsewhere.
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readdirSync,renameSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const round=process.argv[2]||'r0',file=process.argv[3]||'dist/index.html';
const out=path.join('.scratch/interface-shots',round);
mkdirSync(out,{recursive:true});
const win=process.platform==='win32';
const browser=await chromium.launch({args:win?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const url=hash=>pathToFileURL(path.resolve(file)).href+'#'+hash;
const KEY='vouliagmeni.settings.v1';
const errors=[];
const files=[];

async function open({w,h,light='day',quality=process.env.SHOT_QUALITY||'medium',touch=false,video=null,live=false}){
 const context=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,hasTouch:touch,isMobile:touch,
  ...(touch?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{}),
  ...(video?{recordVideo:{dir:video,size:{width:w,height:h}}}:{})});
 await context.addInitScript(([KEY,s])=>{try{localStorage.setItem(KEY,JSON.stringify({...JSON.parse(localStorage.getItem(KEY)||'{}'),...s}));}catch{}},[KEY,{light,quality,padReady:true}]);
 // Cheap to draw (the PC is someone's daily machine): the 3D scene renders at 8 frames a second
 // while stills are taken; CSS transitions and animations still run at full rate on the compositor.
 // The cost measurement opens with live:true and draws normally.
 if(!live)await context.addInitScript(()=>{const raf=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=f=>setTimeout(()=>raf(f),125);});
 const page=await context.newPage();
 page.setDefaultTimeout(180000);
 page.on('pageerror',e=>{errors.push(e.message);console.log('page error:',e.message);});
 await page.goto(url('debug&quality='+quality+(process.env.SHOT_UI?'&ui='+process.env.SHOT_UI:'')),{timeout:240000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:400000});
 await page.waitForTimeout(2500);
 return {context,page};
}
const shot=async(page,name)=>{await page.waitForTimeout(700);const f=path.join(out,name+'.jpg');await page.screenshot({path:f,quality:84,timeout:180000});files.push(f);console.log('shot',name);};
const centre=(page,sel)=>page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||!e.getClientRects().length)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};},sel);
const click=async(page,sel)=>{const ok=await page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||e.hidden||!e.getClientRects().length)return false;e.click();return true;},sel);await page.waitForTimeout(600);return ok;};
const hover=async(page,sel)=>{const p=await centre(page,sel);if(p){await page.mouse.move(p.x,p.y,{steps:8});await page.waitForTimeout(500);}return !!p;};
const press=async(page,key,n=1)=>{for(let i=0;i<n;i++){await page.keyboard.press(key);await page.waitForTimeout(260);}};
const pad=page=>page.evaluate(()=>{const t=document.getElementById('trial');if(t)t.dataset.input='pad';window.dispatchEvent(new Event('gamepadconnected'));});
const keys=page=>page.evaluate(()=>{const t=document.getElementById('trial');if(t)t.dataset.input='keys';});

// The highlight in slow motion: animations at a tenth of their speed, eight frames after one key press.
async function glideFrames(page,name,key='ArrowRight'){
 const c=await page.context().newCDPSession(page);
 await c.send('Animation.enable');await c.send('Animation.setPlaybackRate',{playbackRate:.1});
 await page.keyboard.press(key);
 for(let i=0;i<8;i++){const f=path.join(out,`${name}-glide-${i}.jpg`);await page.screenshot({path:f,quality:80});files.push(f);}
 await c.send('Animation.setPlaybackRate',{playbackRate:1});await page.waitForTimeout(600);await c.detach();
 console.log('frames',name);
}
// Held down on an item (pointer pressed, not released), then moved off so no click fires.
async function pressed(page,sel,name){
 const p=await centre(page,sel);if(!p)return;
 await page.mouse.move(p.x,p.y,{steps:6});await page.waitForTimeout(400);await page.mouse.down();await page.waitForTimeout(250);
 await shot(page,name);await page.mouse.move(2,2,{steps:4});await page.mouse.up();await page.waitForTimeout(300);
}
// Other screens reachable from the title, at one size by day.
// A file URL has no leaderboard API: show the entry and fill the list with sample rows to style it.
const SAMPLE_BOARD=()=>{const t=['5:21.084','5:24.310','5:24.310','5:29.902','5:33.517','5:38.020','5:41.775','5:47.130'],n=['Nikos','Eleni','M. Papadakis','Kostas','Danae','Yiannis','Sofia','Alex'];
 return t.map((x,i)=>`<li${i===5?' class="me"':''}><b>${i===2?2:i+1}</b><span>${n[i]}</span><em>${x}</em><i></i></li>`).join('');};
async function screensTour(page,tag){
 await page.evaluate(()=>{const b=document.getElementById('trial-board-open');if(b)b.hidden=false;});
 for(const [sel,name] of [['#trial-online','rooms'],['#trial-practice-open','practice'],['#trial-board-open','leaderboard'],['#trial-runs-open','runs'],['#trial-credits-open','credits']]){
  if(await click(page,sel)){await page.waitForTimeout(500);
   if(name==='leaderboard')await page.evaluate(h=>{const l=document.getElementById('trial-board-list');if(l)l.innerHTML=h;},await page.evaluate(SAMPLE_BOARD));
   await shot(page,`${tag}-${name}`);
   if(name==='leaderboard'){
    await page.evaluate(()=>{
     const list=document.getElementById('trial-board-list');
     for(let i=9;i<=20;i++)list.insertAdjacentHTML('beforeend',`<li><b>${i}</b><span>Driver ${i}</span><em>5:${i+39}.210</em><i></i></li>`);
    });
    await shot(page,tag+'-leaderboard-full');
   }
   if(name==='rooms'&&await hover(page,'#peer-code')){
    await shot(page,tag+'-rooms-field');await page.mouse.move(2,2);
    await page.evaluate(()=>document.activeElement.blur());
   }
   await press(page,'Escape');await page.waitForTimeout(400);}
 }
 if(await click(page,'#trial-open')){
  await click(page,'#trial-tabs [data-group=controls]');
  if(await click(page,'#trial-controls')){await shot(page,`${tag}-controls`);await press(page,'Escape');}
  await press(page,'Escape');
 }
}

// From Pause: resume, jump the car across the three splits (as Tests/leaderboard.mjs does), and
// capture the results, the name field and list, Details, then Runs with that run in it.
async function resultsTour(page,tag){
 try{
  await click(page,'#trial-resume');
  await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:60000});
  await page.waitForTimeout(800);
  for(const [f,c] of [[1/3+.0005,110.2],[2/3+.0005,220.4],[1.0003,331.4]]){
   await page.evaluate(([f,c])=>{const d=__debug.drive,span=course.finish-course.start;d.s=course.start+span*f;d.clock=c;d.relativeYaw=0;},[f,c]);await page.waitForTimeout(900);}
  await page.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:60000});
  await page.waitForTimeout(1500);
  await shot(page,tag+'-results');
  await page.evaluate(()=>{for(const id of ['trial-post','trial-name-box','trial-send'])document.getElementById(id).hidden=false;});
  await page.focus('#trial-name').catch(()=>{});
  await shot(page,tag+'-results-name');
  await page.evaluate(h=>{const p=document.getElementById('trial-post'),l=document.getElementById('trial-board');p.hidden=true;l.innerHTML=h;l.hidden=false;document.getElementById('trial-retry')?.focus();},await page.evaluate(SAMPLE_BOARD));
  await shot(page,tag+'-results-board');
  await page.evaluate(()=>{document.getElementById('trial-board').hidden=true;});
  if(await click(page,'#trial-details'))await shot(page,tag+'-results-details');
  if(await click(page,'#trial-details')&&await click(page,'#trial-menu-button')){
   await page.waitForFunction(()=>document.body.dataset.view==='menu',null,{timeout:60000}).catch(()=>{});
   await page.waitForTimeout(800);
   if(await click(page,'#trial-runs-open'))await shot(page,tag+'-runs-1');
  }
 }catch(e){console.log('results tour failed:',e.message);}
}

async function pauseRun(page,drive){
 await click(page,'#trial-start');
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:400000});
 await page.waitForTimeout(1500);
 if(drive){await page.keyboard.down('KeyW');await page.waitForTimeout(2500);await shot(page,drive);await page.keyboard.up('KeyW');}
 await page.keyboard.press('Escape');
 await page.waitForFunction(()=>document.body.dataset.trial==='paused',null,{timeout:30000});
 await page.waitForTimeout(900);
}

try{
 const SIZES=(process.env.SHOT_SIZES||'1920x1080,1366x768,960x540').split(',').map(t=>t.split('x').map(Number));
 const LITE=!!process.env.SHOT_LITE;
 for(const [w,h] of SIZES){
  for(const light of ['day','night']){
   const tag=`${w}x${h}-${light}`;
   const {context,page}=await open({w,h,light});
   await page.mouse.move(2,2);
   await shot(page,tag+'-title');
   if(await hover(page,'#trial-board-open')||await hover(page,'#trial-open'))await shot(page,tag+'-title-hover');
   await page.mouse.move(2,2);
   await press(page,'ArrowDown',2);await shot(page,tag+'-title-keys');
   await press(page,'ArrowUp');await pad(page);await shot(page,tag+'-title-pad');await keys(page);
   if(w===1366&&light==='day'||w===1920&&light==='night')await glideFrames(page,tag+'-title');
   if(w===1366&&light==='day'){await pressed(page,'#trial-open',tag+'-title-pressed');await screensTour(page,tag);}
   if(await click(page,'#trial-open')){await shot(page,tag+'-settings');await press(page,'ArrowDown',2);await shot(page,tag+'-settings-focus');await press(page,'Escape');}
   if(w===1366||light==='day'){await pauseRun(page,w===1366?tag+'-drive':null);await shot(page,tag+'-pause');await press(page,'ArrowDown');await shot(page,tag+'-pause-focus');
    if(w===1366&&light==='day'){await glideFrames(page,tag+'-pause','ArrowDown');await click(page,'#trial-quit');await shot(page,tag+'-confirm');
     await press(page,'Escape');await resultsTour(page,tag);}}
   await context.close();
  }
 }
 if(!LITE){
  const {context,page}=await open({w:1366,h:768,quality:'potato'});
  await shot(page,'1366x768-potato-title');await press(page,'ArrowDown',2);await shot(page,'1366x768-potato-title-keys');
  await pauseRun(page);await shot(page,'1366x768-potato-pause');
  await context.close();
 }
 for(const light of LITE?['day','night']:['day']){
  const P='844x390-phone'+(light==='night'?'-night':'');
  const {context,page}=await open({w:844,h:390,touch:true,quality:'low',light});
  await shot(page,P+'-title');
  {const p=await centre(page,'#trial-open');if(p){const c=await page.context().newCDPSession(page);
   await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});await page.waitForTimeout(350);
   await shot(page,P+'-title-touch');await c.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await page.waitForTimeout(300);}}
  if(await click(page,'#trial-open')){await shot(page,P+'-settings');await press(page,'Escape');}
  if(light==='day'&&await click(page,'#trial-online')){await shot(page,P+'-rooms');await click(page,'#peer-close');}
  await click(page,'#trial-start');
  if(light==='day'){
   await page.waitForFunction(()=>document.querySelector('#trial-lights[data-n]:not(.off)')||document.body.dataset.trial==='running',null,{timeout:400000});
   if(await page.locator('#trial-lights[data-n]:not(.off)').count())await shot(page,P+'-count');
  }
  await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:400000});
  await page.waitForTimeout(1200);
  if(light==='day')await shot(page,P+'-drive');
  await page.evaluate(()=>document.getElementById('trial-pausebtn')?.click());await page.waitForTimeout(800);
  await shot(page,P+'-pause');
  await context.close();
 }
 // The highlight moving: mouse across the items, then the keys.
 if(!LITE){
  const dir=path.join(out,'video');mkdirSync(dir,{recursive:true});
  const {context,page}=await open({w:1280,h:720,video:dir});
  const items=await page.evaluate(()=>[...document.querySelectorAll('#trial-menu .item')].filter(e=>e.getClientRects().length).map(e=>'#'+e.id));
  for(const sel of [...items,...items.slice().reverse()])await hover(page,sel);
  await page.mouse.move(2,2);await page.waitForTimeout(300);
  for(const k of ['ArrowDown','ArrowDown','ArrowRight','ArrowDown','ArrowUp','ArrowLeft','ArrowUp','ArrowUp'])await press(page,k);
  await page.waitForTimeout(400);
  await context.close();
  const v=readdirSync(dir).find(f=>f.endsWith('.webm'));
  if(v){renameSync(path.join(dir,v),path.join(out,'focus.webm'));files.push(path.join(out,'focus.webm'));}
 }
 // Cost: the title's frame time with and without backdrop blur.
 if(!LITE){
  const {context,page}=await open({w:1920,h:1080,quality:'high',live:true});
  const frames=()=>page.evaluate(()=>new Promise(done=>{const t=[];let last=performance.now();const end=last+4000;
   const f=now=>{t.push(now-last);last=now;if(now<end)requestAnimationFrame(f);else{t.sort((a,b)=>a-b);done({median:+t[t.length>>1].toFixed(2),p95:+t[Math.floor(t.length*.95)].toFixed(2),n:t.length});}};requestAnimationFrame(f);}));
  const area=await page.evaluate(()=>{let a=0;for(const e of document.querySelectorAll('#trial *')){const s=getComputedStyle(e);const b=s.backdropFilter||s.webkitBackdropFilter;if(b&&b!=='none'&&e.getClientRects().length){const r=e.getBoundingClientRect();a+=Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0))*Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0));}}return +(a/(innerWidth*innerHeight)).toFixed(3);});
  await page.waitForTimeout(1500);
  const withBlur=await frames();
  await page.addStyleTag({content:'*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}'});
  await page.waitForTimeout(800);
  const without=await frames();
  const cost={gpu:win?'Georgie PC, RTX 3060 Ti, ANGLE GL, headless':'software',size:'1920x1080',blurredShare:area,withBlur,without};
  writeFileSync(path.join(out,'cost.json'),JSON.stringify(cost,null,1));console.log('cost',JSON.stringify(cost));
  await context.close();
 }
}finally{
 await browser.close();
}
console.log('files',files.length);console.log(files.map(f=>path.basename(f)).join('\n'));
if(errors.length){console.log('page errors:',errors.length);process.exitCode=1;}
