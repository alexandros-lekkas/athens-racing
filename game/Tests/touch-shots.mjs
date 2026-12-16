// Screenshots of the touch interface over the drawn game, for review rounds.
//   node Tests/touch-shots.mjs [round] [page]   (default page: dist/index.html; run npm run build first)
// Writes JPEGs to .scratch/touch-shots/<round>/: the title, the first countdown (controls named),
// driving with a thumb on the gas and one steering, the pause menu and settings, at four sizes:
// iPhone 14 landscape both ways round (844x390), iPhone SE landscape (667x375), iPhone 14 portrait
// (390x844) and a 10th generation iPad (1180x820), plus the social-app embed card (390x220 and
// 220x390). If the game offers a touch setup screen (game.touchSetup) it is captured too, and a
// rotate prompt if it shows one. Safe areas cannot be emulated in Chromium; a debug outline
// (--notch) marks where an iPhone 14's notch and home indicator would sit.
// It also audits tap targets on every menu (title, settings, practice, credits, runs, rooms, touch
// setup, pause, confirm, results) at 844x390, 667x375, 390x844, 390x220 and 220x390: anything under
// 44x44 CSS px or closer than 6 px to a neighbour is listed in <round>/audit.json.
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const round=process.argv[2]||'r0',file=process.argv[3]||'dist/index.html';
const out=path.join('.scratch/touch-shots',round);
mkdirSync(out,{recursive:true});
// The real GPU where there is one to use (Georgie's PC); software rendering elsewhere, which is slow.
const browser=await chromium.launch({args:process.platform==='win32'?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const context=await browser.newContext({viewport:null});
const page=await context.newPage(),c=await context.newCDPSession(page);
const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('page error:',e.message);});
page.setDefaultTimeout(120000);
const wait=ms=>page.waitForTimeout(ms);
const SIZES=[['844x390',844,390],['667x375',667,375],['390x844',390,844],['1180x820',1180,820],['390x220',390,220]];
const AUDIT=[['844x390',844,390],['667x375',667,375],['390x844',390,844],['390x220',390,220],['220x390',220,390]];
const size=async(w,h)=>{await c.send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:2,mobile:true});await wait(900);};
// A notch and home indicator drawn on top (Chromium has no safe-area emulation).
const notch=async on=>page.evaluate(on=>{
 document.getElementById('shot-notch')?.remove();if(!on)return;
 const d=document.createElement('div');d.id='shot-notch';const land=innerWidth>innerHeight;
 d.style.cssText='position:fixed;inset:0;z-index:99;pointer-events:none';
 d.innerHTML=land?'<i style="position:absolute;left:0;top:50%;width:30px;height:160px;translate:0 -50%;background:#000;border-radius:0 18px 18px 0"></i><i style="position:absolute;left:50%;bottom:8px;width:140px;height:5px;translate:-50% 0;background:#fff8;border-radius:3px"></i>'
  :'<i style="position:absolute;top:0;left:50%;width:160px;height:30px;translate:-50% 0;background:#000;border-radius:0 0 18px 18px"></i><i style="position:absolute;left:50%;bottom:8px;width:140px;height:5px;translate:-50% 0;background:#fff8;border-radius:3px"></i>';
 document.body.append(d);
},on);
const shot=async name=>{await wait(500);await page.screenshot({path:path.join(out,name+'.jpg'),quality:82,scale:'css',timeout:180000});console.log('shot',name);};
const touch=(type,...touchPoints)=>c.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints});
const centre=sel=>page.evaluate(sel=>{const e=document.querySelector(sel);if(!e)return null;const r=e.getBoundingClientRect();return r.width?{x:r.x+r.width/2,y:r.y+r.height/2}:null;},sel);
const tap=async sel=>{const p=await centre(sel);if(!p)throw new Error('no '+sel);await touch('Start',p);await touch('End');await wait(400);};
const state=()=>page.evaluate(()=>({trial:document.body.dataset.trial,view:document.body.dataset.view,steer:+(__debug.drive.steerInput||0).toFixed(2),speed:+__debug.drive.speed.toFixed(1),held:document.querySelectorAll('#touch-drive .held,#touch-drive [data-held]').length}));
// The rotate or small-screen prompt, if this build has one: capture it, then carry on here.
async function prompt(tag){
 // Upright or tiny viewports: give a slow renderer time to put the prompt up.
 const expect=await page.evaluate(()=>innerHeight>innerWidth&&Math.min(screen.width,screen.height)<600||Math.min(innerWidth,innerHeight)<300);
 if(expect)await page.locator('#touch-rotate:not([hidden]) .stay').waitFor({timeout:8000}).catch(()=>{});
 if(!await centre('#touch-rotate:not([hidden]) .stay'))return false;
 await shot(tag+'-rotate');await tap('#touch-rotate .stay');
 if(await centre('#trial-resume')&&await page.evaluate(()=>document.body.dataset.trial==='paused'))await tap('#trial-resume');
 await wait(500);return true;
}
// A thumb on the gas and one steering right: the steering control a design offers, else the left half of the screen.
async function drive(name){
 const gas=await centre('[data-control=ArrowUp]');
 const steer=await centre('[data-control=steer]')??await centre('[data-control=ArrowRight]')??await page.evaluate(()=>({x:innerWidth*.16,y:innerHeight*.78}));
 if(!gas)throw new Error('no gas control');
 const g={...gas,id:1},s={...steer,id:2};
 await touch('Start',g);await wait(500);await touch('Start',g,s);
 for(let i=1;i<=6;i++){await touch('Move',g,{...s,x:s.x+i*7});await wait(40);}
 await wait(400);console.log(name,await state());
 await shot(name);
 await touch('End');await wait(300);
}
async function pauseShots(tag){
 await tap('[data-control=pause]');await shot(tag+'-pause');
 if(await centre('#trial-psettings')){await tap('#trial-psettings');await shot(tag+'-settings');await tap('#trial-back');}
 await tap('#trial-resume');await wait(700);
}

// ---- Tap-target audit ------------------------------------------------------------------------
const audit={};
async function measure(tag,screen){
 const r=await page.evaluate(()=>{
  const shown=el=>{const r=el.getBoundingClientRect();if(r.width<1||r.height<1)return false;
   if(el.checkVisibility&&!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return false;
   if(getComputedStyle(el).pointerEvents==='none')return false;
   // Covered by something else (a prompt or another screen): not reachable, not counted.
   const x=Math.min(innerWidth-1,Math.max(0,r.x+r.width/2)),y=Math.min(innerHeight-1,Math.max(0,r.y+r.height/2));
   const hit=document.elementFromPoint(x,y);
   if(r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth)return !!hit&&(el.contains(hit)||hit.contains(el)||!!hit.closest('label')?.contains(el));
   // Scrolled out of view: counted when its screen is the top layer.
   const box=el.closest('.screen,#touch-setup,#touch-rotate')?.getBoundingClientRect();if(!box)return false;
   const top=document.elementFromPoint(Math.min(innerWidth-1,box.x+box.width/2),Math.min(innerHeight-1,Math.max(0,box.y+Math.min(box.height,innerHeight)/2)));
   return !!top&&el.closest('.screen,#touch-setup,#touch-rotate').contains(top);};
  let list=[...document.querySelectorAll('button,.item,a,input,[role=button]')].filter(shown);
  // An input inside a tappable label counts as the label.
  list=list.filter(el=>!list.some(o=>o!==el&&o.contains(el)));
  const name=el=>el.id?'#'+el.id:(el.dataset.control?`[data-control=${el.dataset.control}]`:el.dataset.mode?`[data-mode=${el.dataset.mode}]`:el.dataset.act?`[data-act=${el.dataset.act}]`:el.dataset.id?`[data-id=${el.dataset.id}]`:el.dataset.step?`${el.closest('[data-row]')?.dataset.row}${el.dataset.step}`:'')+(el.className&&typeof el.className==='string'?'.'+el.className.trim().split(/\s+/).join('.'):'')||el.tagName.toLowerCase()+':'+(el.textContent||'').trim().slice(0,16);
  const boxes=list.map(el=>{const r=el.getBoundingClientRect();return {n:name(el),x:r.x,y:r.y,w:r.width,h:r.height,el};});
  const small=boxes.filter(b=>b.w<43.5||b.h<43.5).map(b=>({n:b.n,w:+b.w.toFixed(1),h:+b.h.toFixed(1)}));
  const close=[];
  for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
   const a=boxes[i],b=boxes[j];
   const gx=Math.max(b.x-(a.x+a.w),a.x-(b.x+b.w)),gy=Math.max(b.y-(a.y+a.h),a.y-(b.y+b.h));
   const gap=Math.max(gx,gy);
   if(gap<5.5)close.push({a:a.n,b:b.n,gap:+gap.toFixed(1)});
  }
  return {count:boxes.length,small,close};
 });
 (audit[tag]??={})[screen]=r;
 writeFileSync(path.join(out,'audit.json'),JSON.stringify(audit,null,1));
 console.log('audit',tag,screen,r.count,'targets',r.small.length,'small',r.close.length,'close');
}
const press=async key=>{await page.keyboard.press(key);await wait(450);};
const click=async sel=>{const ok=await page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||e.hidden||!e.getClientRects().length)return false;e.click();return true;},sel);await wait(500);return ok;};
async function auditTitle(tag){
 await measure(tag,'title');
 if(await click('#trial-open')){await measure(tag,'settings');
  if(await click('#trial-controls')&&await centre('#touch-setup:not([hidden])')){await measure(tag,'touch-setup');await press('Escape');}
  await press('Escape');}
 if(await click('#trial-practice-open')){await measure(tag,'practice');await press('Escape');}
 if(await click('#trial-credits-open')){await measure(tag,'credits');await press('Escape');}
 if(await click('#trial-runs-open')){await measure(tag,'runs');await press('Escape');}
 if(await click('#trial-online')){await wait(600);await measure(tag,'rooms');await press('Escape');}
}
async function auditPause(tag){
 await page.evaluate(()=>document.getElementById('trial-pausebtn').click());await wait(500);await measure(tag,'pause');
 if(await click('#trial-quit')){await measure(tag,'confirm');await press('Escape');}
 await click('#trial-resume');await wait(600);
}

try{
 await c.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
 await c.send('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'});
 await size(844,390);
 await page.goto(pathToFileURL(path.resolve(file)).href+'#debug&quality=low',{timeout:180000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
 await wait(2500);await shot('844x390-title');
 // Title-screen prompts first, before any is dismissed for the session.
 for(const [tag,w,h] of [['390x844',390,844],['390x220',390,220],['220x390',220,390]]){await size(w,h);await shot(tag+'-title');}
 await size(844,390);
 await tap('#trial-start');
 await page.waitForFunction(()=>document.body.dataset.trial==='countdown'&&document.body.hasAttribute('data-intro'),null,{timeout:60000}).catch(()=>{});
 await wait(1200);await notch(true);await shot('844x390-countdown');await notch(false);
 // The first start waits at the gate while the scene warms, which can take minutes here.
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:400000});
 await wait(800);
 for(const [tag,w,h] of SIZES){
  await size(w,h);
  await prompt(tag);
  if(tag==='844x390')await notch(true);
  await drive(tag+'-drive');
  await notch(false);
  if(tag!=='1180x820')await pauseShots(tag);
 }
 // The other landscape: notch on the right (Chromium cannot rotate the insets; the outline is moved).
 await size(844,390);
 await page.evaluate(()=>{const n=document.createElement('div');n.id='shot-notch';n.style.cssText='position:fixed;right:0;top:50%;width:30px;height:160px;translate:0 -50%;background:#000;border-radius:18px 0 0 18px;z-index:99;pointer-events:none';document.body.append(n);});
 await drive('844x390-right-notch-drive');await notch(false);
 const setup=await page.evaluate(()=>typeof __debug.game.touchSetup==='function');
 if(setup){
  for(const [tag,w,h] of SIZES.slice(0,3)){
   await size(w,h);
   await tap('[data-control=pause]');
   await page.evaluate(()=>__debug.game.touchSetup());await shot(tag+'-setup');
   if(tag==='844x390'){
    // Moving the groups, then the other steering modes and left-handed play, driven as before.
    await tap('#touch-setup [data-act=move]');await shot(tag+'-setup-move');await tap('#touch-setup .finish');
    for(const m of ['wheel','buttons','tilt']){
     await tap(`#touch-setup [data-mode=${m}]`);await wait(1700);await shot(`${tag}-setup-${m}`);
     await press('Escape');
     await tap('#trial-resume');await wait(600);await drive(`${tag}-drive-${m}`);
     await tap('[data-control=pause]');await page.evaluate(()=>__debug.game.touchSetup());
    }
    await tap('#touch-setup [data-act=swap]');await press('Escape');
    await tap('#trial-resume');await wait(600);await drive(tag+'-drive-left');
    await tap('[data-control=pause]');await page.evaluate(()=>__debug.game.touchSetup());
    await tap('#touch-setup [data-act=reset]');
   }
   await press('Escape');
   if(await centre('#trial-resume'))await tap('#trial-resume');
  }
 }
 // Tap-target audit on a page that skips drawing (fast on any GPU): every menu before a run,
 // the in-run menus, then the results after a rolling start near the line held on the gas.
 const plain=async hash=>{await page.goto(pathToFileURL(path.resolve(file)).href+'#debug&norender&quality=low'+hash);await page.reload();
  await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});await wait(1200);};
 await size(844,390);await plain('');
 for(const [tag,w,h] of AUDIT){
  await size(w,h);
  if(await centre('#touch-rotate:not([hidden])')){await measure(tag,'prompt');await tap('#touch-rotate .stay');}
  await auditTitle(tag);
 }
 await size(844,390);await tap('#trial-start');
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:120000});
 for(const [tag,w,h] of AUDIT){await size(w,h);await auditPause(tag);}
 await size(844,390);await plain('&m=10450');
 await tap('#trial-start');
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:120000});
 const gas=await centre('[data-control=ArrowUp]');
 await touch('Start',{...gas,id:1});
 await page.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:120000});
 await touch('End');await wait(1500);
 for(const [tag,w,h] of AUDIT){
  await size(w,h);
  if(await centre('#touch-rotate:not([hidden])'))await tap('#touch-rotate .stay');
  await measure(tag,'results');
 }
 writeFileSync(path.join(out,'audit.json'),JSON.stringify(audit,null,1));
 let small=0,close=0;for(const t of Object.values(audit))for(const s of Object.values(t)){small+=s.small.length;close+=s.close.length;}
 console.log('audit totals: small',small,'close',close);
 console.log(errors.length?'page errors: '+errors.length:'no page errors');
}catch(e){await shot('error').catch(()=>{});console.log('FAILED',e.message,await state().catch(()=>null));process.exitCode=1;}
finally{await browser.close();}
