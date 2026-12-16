// Screenshots of the touch interface over the drawn game, for review rounds.
//   node Tests/touch-shots.mjs [round] [page]   (default page: dist/index.html; run npm run build first)
// Writes JPEGs to .scratch/touch-shots/<round>/: the title, the first countdown (controls named),
// driving with a thumb on the gas and one steering, the pause menu and settings, at four sizes:
// iPhone 14 landscape both ways round (844x390), iPhone SE landscape (667x375), iPhone 14 portrait
// (390x844) and a 10th generation iPad (1180x820). If the game offers a touch setup screen
// (game.touchSetup) it is captured too. Safe areas cannot be emulated in Chromium; a debug outline
// (--notch) marks where an iPhone 14's notch and home indicator would sit.
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const round=process.argv[2]||'r0',file=process.argv[3]||'dist/index.html';
const out=path.join('.scratch/touch-shots',round);
mkdirSync(out,{recursive:true});
// The real GPU where there is one to use (Georgie's PC); software rendering elsewhere, which is slow.
// On Windows, ANGLE's default Direct3D 11 backend has no parallel shader compile in headless Chromium and
// frames take seconds while shaders warm; OpenGL on the same GPU runs at 60 fps.
const browser=await chromium.launch({args:process.platform==='win32'?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const context=await browser.newContext({viewport:null});
const page=await context.newPage(),c=await context.newCDPSession(page);
const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('page error:',e.message);});
page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.type()+':',m.text().slice(0,300));});
page.setDefaultTimeout(120000);
const wait=ms=>page.waitForTimeout(ms);
const SIZES=[['844x390',844,390],['667x375',667,375],['390x844',390,844],['1180x820',1180,820]];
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
try{
 await c.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
 await c.send('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'});
 await size(844,390);
 await page.goto(pathToFileURL(path.resolve(file)).href+'#debug&quality=low',{timeout:180000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
 await wait(2500);await shot('844x390-title');
 await size(390,844);await shot('390x844-title');await size(844,390);
 await tap('#trial-start');
 await page.waitForFunction(()=>document.body.dataset.trial==='countdown'&&document.body.hasAttribute('data-intro'),null,{timeout:60000}).catch(()=>{});
 await wait(1200);await notch(true);await shot('844x390-countdown');await notch(false);
 const t=Date.now();
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:180000,polling:500});
 console.log('countdown to running',Date.now()-t,'ms',await page.evaluate(()=>JSON.stringify(window.game?.count)));
 await wait(800);
 for(const [tag,w,h] of SIZES){
  await size(w,h);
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
   await page.keyboard.press('Escape');await wait(400);
   if(await centre('#trial-resume'))await tap('#trial-resume');
  }
 }
 console.log(errors.length?'page errors: '+errors.length:'no page errors');
}catch(e){await shot('error').catch(()=>{});console.log('FAILED',e.message,await state().catch(()=>null));process.exitCode=1;}
finally{await browser.close();}
