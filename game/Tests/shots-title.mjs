// Title climb captures (.scratch/lanes/interface/climbs/title.md): the title menu, the loading
// screen's hand-off to it, and the first-run keys strip during the first countdown.
//   node Tests/shots-title.mjs <round> [page]   (default page: dist/index.html; npm run build first)
// Set SHOT_PHONE_ONLY=1 to recheck just the touch layout.
// Writes to .scratch/interface-shots/title-<round>/:
//  - <size>-<day|night>-title (as opened, Start focused), -title-keys (focus moved right twice by the
//    arrow keys), -title-pad (pad prompts), -title-hover (mouse on Settings), at 1920x1080 and 1366x768;
//  - <size>-<light>-title-back: a returning player with a saved best. Also -title-offline on the laptop;
//  - 1366x768-day-title-pressed (mouse held on Settings), -title-glide-0..7 (one ArrowRight from Start,
//    animations at a tenth of their speed);
//  - 1366x768-day-boot-load (mid-load), -boot-0..7 (the hand-off to the title, slowed to a tenth);
//  - <size>-day-help-keys / -help-pad: the first-run keys strip in the first countdown;
//  - 844x390-phone[-night]-title, -title-touch (Settings), -title-touch-start, -title-back, -help.
//  - measure.json (bounds and input state), metrics.json (all stills and frames).
// Medium preset, the scene drawn at 8 fps; --use-angle=gl on Windows (Georgie's PC).
import {measure as uiMetrics} from './ui-metrics.mjs';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const round=process.argv[2]||'r0',file=process.argv[3]||'dist/index.html';
const out=path.join('.scratch/interface-shots','title-'+round);
mkdirSync(out,{recursive:true});
const win=process.platform==='win32',phoneOnly=process.env.SHOT_PHONE_ONLY==='1';
const browser=await chromium.launch({args:win?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const url=hash=>pathToFileURL(path.resolve(file)).href+'#'+hash;
const KEY='vouliagmeni.settings.v1',BEST='vouliagmeni.lomvarda.v1.10307';
const errors=[],files=[],measure={},metrics={};
const PHONE_UA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';

async function context({w,h,light='day',touch=false,back=false}){
 const c=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,hasTouch:touch,isMobile:touch,...(touch?{userAgent:PHONE_UA}:{})});
 await c.addInitScript(([KEY,s,BEST,back])=>{try{localStorage.setItem(KEY,JSON.stringify({...JSON.parse(localStorage.getItem(KEY)||'{}'),...s}));
  if(back)localStorage.setItem(BEST,JSON.stringify([108.512,214.006,321.084]));}catch{}},[KEY,{light,quality:'medium',padReady:true},BEST,back]);
 // The PC is someone's daily machine: the 3D scene draws at 8 frames a second; CSS runs at full rate.
 await c.addInitScript(()=>{const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>setTimeout(()=>raf(f),125);});
 const page=await c.newPage();
 page.setDefaultTimeout(180000);
 page.on('pageerror',e=>{errors.push(e.message);console.log('page error:',e.message);});
 return {c,page};
}
const ready=page=>page.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:400000});
async function open(o){
 const {c,page}=await context(o);
 await page.goto(url('debug&quality=medium'),{timeout:240000});
 await ready(page);
 await page.waitForTimeout(2500);
 return {c,page};
}
// A file: page has no leaderboard endpoint. Expose its tile without touching
// the game's saved times, text, focus, or layout.
const online=page=>page.evaluate(()=>document.getElementById('trial-board-open').hidden=false);
async function capture(page,name,quality){
 const f=path.join(out,name+'.jpg');
 // Include the footer (a sibling of the title), but exclude the driving HUD
 // when measuring the first-countdown strip. Touch hides the entire strip.
 const root=name.endsWith('-boot-load')?'#boot':name.includes('-help')?'#trial-help':'#trial';
 metrics[name]=await uiMetrics(page,root);
 await page.screenshot({path:f,quality,timeout:180000});
 files.push(f);
}
const shot=async(page,name,q=84)=>{await page.waitForTimeout(700);await capture(page,name,q);console.log('shot',name);};
const centre=(page,sel)=>page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||!e.getClientRects().length)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};},sel);
const press=async(page,key,n=1)=>{for(let i=0;i<n;i++){await page.keyboard.press(key);await page.waitForTimeout(260);}};
// Hold a simulated D-pad direction until the game polls it, then release. A generic
// mapping on the laptop and an Xbox at 1080p exercise both prompt styles.
async function pad(page,id,button,destination){
 await page.evaluate(([id,button])=>{
  const buttons=Array.from({length:17},(_,i)=>({pressed:i===button,value:Number(i===button)}));
  const device={id,index:0,connected:true,mapping:'standard',buttons,axes:[0,0,0,0]};
  navigator.getGamepads=()=>[device];
 },[id,button]);
 await page.waitForFunction(dest=>document.activeElement.id===dest&&document.getElementById('trial').dataset.input==='pad',destination,{polling:20,timeout:10000});
 await page.evaluate(()=>{for(const b of navigator.getGamepads()[0].buttons){b.pressed=false;b.value=0;}});
}
// Geometry for the log: every visible title element's box, and the focused tile.
const boxes=page=>page.evaluate(()=>{const r=e=>{const b=e.getBoundingClientRect();return [Math.round(b.x),Math.round(b.y),Math.round(b.width),Math.round(b.height)];};
 const o={};for(const s of ['#trial-head h1','#trial-event','#trial-facts','#trial-prompts','#trial-help'])
  {const e=document.querySelector(s);if(e&&e.getClientRects().length)o[s]=r(e);}
 o.tiles=[...document.querySelectorAll('#trial-menu .tower .item')].filter(e=>e.getClientRects().length).map(e=>[e.id.replace('trial-',''),...r(e)]);
 o.focus=document.activeElement?.id||null;
 o.insets={};o.labels={};
 for(const e of document.querySelectorAll('#trial-menu .tower .item:not([hidden])')){
  if(!e.getClientRects().length)continue;
  const label=e.querySelector('.lab'),b=e.getBoundingClientRect(),l=label.getBoundingClientRect();
  o.labels[e.id]={bottom:Math.round(l.bottom),width:label.scrollWidth,filter:getComputedStyle(e).filter};
  o.insets[e.id]=[Math.round(l.left-b.left),Math.round(b.right-l.left-label.scrollWidth)];
 }
 if(o.tiles.length){
  const {camera,scene}=window.__debug,body=scene.getObjectByName('Body');
  let bottom=0;
  body?.traverseVisible(m=>{
   const a=m.geometry?.attributes.position;if(!a)return;
   const p=m.position.clone();
   for(let i=0;i<a.count;i++){
    p.fromBufferAttribute(a,i).applyMatrix4(m.matrixWorld).project(camera);
    bottom=Math.max(bottom,(1-p.y)*innerHeight/2);
   }
  });
  o.bodyBottom=Math.round(bottom);
 }
 return o;});

async function frames(page,name,act,n=8){
 const c=await page.context().newCDPSession(page);
 await c.send('Animation.enable');await c.send('Animation.setPlaybackRate',{playbackRate:.1});
 await act();
 for(let i=0;i<n;i++)await capture(page,`${name}-${i}`,80);
 await c.send('Animation.setPlaybackRate',{playbackRate:1});await page.waitForTimeout(600);await c.detach();
 console.log('frames',name);
}
async function pressed(page,sel,name){
 const p=await centre(page,sel);if(!p)return;
 await page.mouse.move(p.x,p.y,{steps:6});await page.waitForTimeout(400);await page.mouse.down();await page.waitForTimeout(250);
 await shot(page,name);await page.mouse.move(2,2,{steps:4});await page.mouse.up();await page.waitForTimeout(300);
}
// The first countdown: the keys strip (and the pad's) while the lights count.
async function help(page,name,withPad){
 if(withPad)await pad(page,'Xbox',14,'trial-start');
 await page.evaluate(()=>document.getElementById('trial-start').click());
 await page.waitForFunction(()=>document.body.dataset.trial==='countdown',null,{timeout:30000});
 await page.waitForTimeout(900);
 await shot(page,name);
 measure[name]=await boxes(page);
 if(!name.includes('phone')){
  const [x,,width]=measure[name]['#trial-help']||[];
  if(!(x>0&&Math.abs(2*x+width-page.viewportSize().width)<=2))errors.push(name+' guide missing or off centre');
 }
}

try{
 // Loading and the hand-off, 1366x768 by day.
 if(!phoneOnly){
  const {c,page}=await context({w:1366,h:768});
  await page.goto(url('debug&quality=medium'),{waitUntil:'commit',timeout:240000});
  await page.waitForFunction(()=>+(document.getElementById('boot')?.getAttribute('aria-valuenow')||0)>=40,null,{timeout:400000}).catch(()=>{});
  await shot(page,'1366x768-day-boot-load',84);
  await page.waitForFunction(()=>+(document.getElementById('boot')?.getAttribute('aria-valuenow')||0)>=95||document.body.dataset.ready,null,{timeout:400000}).catch(()=>{});
  await frames(page,'1366x768-day-boot',()=>ready(page));
  await c.close();
 }
 for(const [w,h] of phoneOnly?[]:[[1366,768],[1920,1080]]){
  for(const light of ['day','night']){
   const tag=`${w}x${h}-${light}`;
   const {c,page}=await open({w,h,light});
   await page.mouse.move(2,2);
   await shot(page,tag+'-title');measure[tag+'-title']=await boxes(page);
   const p=await centre(page,'#trial-open');if(p){await page.mouse.move(p.x,p.y,{steps:8});await page.waitForTimeout(500);await shot(page,tag+'-title-hover');}
   await page.mouse.move(2,2);await page.evaluate(()=>document.getElementById('trial-start').focus());
   await press(page,'ArrowRight',2);
   if(!await page.locator('#trial-garage-open:focus .ico .ic path').count())throw Error('Garage tile or icon missing');
   await shot(page,tag+'-title-keys');
   await press(page,'ArrowLeft',2);await pad(page,w===1366?'Generic':'Xbox',15,'trial-online');
   await shot(page,tag+'-title-pad');measure[tag+'-title-pad']=await boxes(page);
   if(tag==='1366x768-day'){
    await press(page,'ArrowLeft');
    await frames(page,tag+'-title-glide',()=>page.keyboard.press('ArrowRight'));
    await press(page,'ArrowLeft');
    await pressed(page,'#trial-open',tag+'-title-pressed');
   }
   if(light==='day')await help(page,tag+'-help-'+(w===1366?'keys':'pad'),w!==1366);
   await c.close();
   if(tag==='1366x768-day'||tag==='1920x1080-night'){
    const r=await open({w,h,light,back:true});
    await r.page.mouse.move(2,2);
    if(w===1366){await shot(r.page,tag+'-title-offline');measure[tag+'-title-offline']=await boxes(r.page);}
    await online(r.page);await shot(r.page,tag+'-title-back');measure[tag+'-title-back']=await boxes(r.page);
    if(w===1366){
     for(const id of ['stage-limanakia','daily','drift']){
      if(!await r.page.evaluate(id=>window.__debug.game.useRun(id),id))throw Error('Unavailable run '+id);
      const name=tag+'-title-'+id;
      await shot(r.page,name);measure[name]=await boxes(r.page);
     }
    }
    await r.c.close();
   }
  }
 }
 for(const light of ['day','night']){
  const P='844x390-phone'+(light==='night'?'-night':'');
  const {c,page}=await open({w:844,h:390,touch:true,light});
  await shot(page,P+'-title');measure[P+'-title']=await boxes(page);
  const holds=light==='day'?['start','open']:['open'];
  for(const id of holds){
   const p=await centre(page,'#trial-'+id),name=P+'-title-touch'+(id==='start'?'-start':'');
   const s=await page.context().newCDPSession(page);
   await s.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});await page.waitForTimeout(350);
   await shot(page,name);measure[name]=await boxes(page);
   if(measure[name].labels['trial-'+id].filter==='none')errors.push(name+' has no press feedback');
   await s.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
   await s.detach();await page.waitForTimeout(300);
   if(await page.locator('#trial-menu [data-held]').count())errors.push(name+' stayed held after cancel');
  }
  if(light==='day'){
   await online(page);
   await shot(page,P+'-title-online');measure[P+'-title-online']=await boxes(page);
   await help(page,P+'-help',false);
  }
  await c.close();
  if(light==='day'){const r=await open({w:844,h:390,touch:true,light,back:true});await online(r.page);await shot(r.page,P+'-title-back');measure[P+'-title-back']=await boxes(r.page);
   await r.c.close();}
 }
}finally{
 await browser.close();
}
writeFileSync(path.join(out,'metrics.json'),JSON.stringify(metrics,null,1));
writeFileSync(path.join(out,'measure.json'),JSON.stringify(measure,null,1));
console.log('files',files.length);console.log(files.map(f=>path.basename(f)).join('\n'));
for(const [name,state] of Object.entries(measure)){
 if(!state.tiles.length)continue;
 const [,x,y]=state.tiles[0];
 if(Object.values(state.insets).some(([l,r])=>l<0||r<0))errors.push(name+' clipped a label');
 if(name.includes('phone')){
  const rows=new Set(state.tiles.map(t=>t[2]));
  if(rows.size!==Math.ceil(state.tiles.length/2))errors.push(name+' has an unpaired tile');
  continue;
 }
 if(state.tiles.some(t=>t[2]!==y)||state['#trial-prompts']?.[0]!==x||state['#trial-head h1']?.[0]!==x)
  errors.push(name+' broke the heading, row or footer alignment');
}
if(errors.length){console.log('capture errors:',errors);process.exitCode=1;}
