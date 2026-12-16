// Stills and short videos of the mobile lane's features for the owner, drawn on the real GPU.
//   node Tests/showcase.mjs [outDir]   (npm run build first; Windows uses ANGLE OpenGL)
// touch-*: driving a phone by touch (slider steering, feathered gas, the setup screen, the wheel);
// rotate-*: an upright phone and the X embed card; landing-*: athensracing.com; context-*: a lost
// WebGL context mid-run and the same run carrying on; lowfps-1: the lower-graphics offer by touch.
import {chromium} from 'playwright';
import {mkdirSync,renameSync,existsSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {startWorker} from './local-worker.mjs';

const out=process.argv[2]||'.scratch/showcase';
mkdirSync(out,{recursive:true});
const page_=pathToFileURL(path.resolve('dist/index.html')).href;
const browser=await chromium.launch({args:process.platform==='win32'?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const phone=(w,h,video)=>({viewport:{width:w,height:h},deviceScaleFactor:2,isMobile:true,hasTouch:true,userAgent:IPHONE,...(video?{recordVideo:{dir:out,size:{width:w,height:h}}}:{})});
const jpg=(p,name)=>p.screenshot({path:path.join(out,name+'.jpg'),quality:86,timeout:180000}).then(()=>console.log('saved',name+'.jpg'));
async function keep(context,p,name){const v=p.video();await context.close();if(v){const f=await v.path();renameSync(f,path.join(out,name+'.webm'));console.log('saved',name+'.webm');}}
const ready=p=>p.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
const running=p=>p.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:300000});
const centre=(p,sel)=>p.evaluate(sel=>{const e=document.querySelector(sel);if(!e)return null;const r=e.getBoundingClientRect();return r.width?{x:r.x+r.width/2,y:r.y+r.height/2}:null;},sel);
const step=async(name,fn)=>{try{await fn();}catch(e){console.log('FAILED',name,e.message.split('\n')[0]);}};

// 1. Touch driving on a landscape phone: slider steering and a feathered throttle, video and stills.
await step('touch',async()=>{
 const context=await browser.newContext(phone(844,390,true)),p=await context.newPage(),c=await context.newCDPSession(p);
 const touch=(type,...pts)=>c.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:pts});
 // Saved choices from earlier steps never apply here (each context starts empty).
 await p.goto(page_+'#debug&quality=high&chase',{timeout:180000});await ready(p);
 await p.locator('#trial-start').tap();
 await p.waitForTimeout(1500);await jpg(p,'touch-1');           // the first countdown names the controls
 await running(p);
 const gas=await centre(p,'[data-control=ArrowUp]'),zone=await centre(p,'[data-control=steer]')??{x:150,y:300};
 const g={x:gas.x,y:gas.y+20,id:1},s={...zone,id:2};
 await touch('Start',g);
 for(let i=0;i<40;i++){await touch('Move',{...g,y:g.y-Math.min(60,i*4)});await p.waitForTimeout(50);}
 await touch('Start',{...g,y:g.y-60},s);
 // Gentle lane changes with the thumb: small travel, small steer.
 for(let i=0;i<160;i++){const x=s.x+Math.sin(i/14)*34;await touch('Move',{...g,y:g.y-60},{...s,x});await p.waitForTimeout(50);if(i===70)await jpg(p,'touch-2');}
 await touch('End');await p.waitForTimeout(500);
 // The setup screen: steering mode, sensitivity, size, sides and positions.
 await p.locator('[data-control=pause]').tap();await p.waitForTimeout(600);
 await p.evaluate(()=>__debug.game.touchSetup?.());await p.waitForTimeout(800);await jpg(p,'touch-3');
 await keep(context,p,'touch');
});

// 2. The wheel: a second steering mode, chosen in setup and saved per device.
await step('wheel',async()=>{
 const context=await browser.newContext(phone(844,390,false)),p=await context.newPage(),c=await context.newCDPSession(p);
 const touch=(type,...pts)=>c.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:pts});
 await p.addInitScript(()=>{try{localStorage.setItem('vouliagmeni.touch.v1',JSON.stringify({mode:'wheel'}));}catch{}});
 await p.goto(page_+'#debug&quality=high',{timeout:180000});await ready(p);
 await p.locator('#trial-start').tap();await running(p);
 const gas=await centre(p,'[data-control=ArrowUp]'),zone=await centre(p,'[data-control=steer]')??{x:150,y:280};
 await touch('Start',{...gas,id:1});await p.waitForTimeout(1500);
 await touch('Start',{...gas,id:1},{x:zone.x+40,y:zone.y-40,id:2});
 for(let i=1;i<=8;i++){await touch('Move',{...gas,id:1},{x:zone.x+40+i*3,y:zone.y-40+i*6,id:2});await p.waitForTimeout(40);}
 await p.waitForTimeout(300);await jpg(p,'wheel-1');await touch('End');
 await context.close();
});

// 3. An upright phone gets the rotate prompt; the X embed card gets full screen or a new tab.
await step('rotate',async()=>{
 const context=await browser.newContext(phone(390,844,false)),p=await context.newPage();
 await p.goto(page_+'#quality=high',{timeout:180000});await ready(p);
 await p.locator('#touch-rotate:not([hidden])').waitFor({timeout:20000});await p.waitForTimeout(800);await jpg(p,'rotate-1');
 await context.close();
});

// 4. The public pages behind the local Worker: the landing page, and the embed at X's card size.
await step('landing',async()=>{
 const {base,stop}=await startWorker(9658);
 try{
  const context=await browser.newContext({viewport:{width:1280,height:720},recordVideo:{dir:out,size:{width:1280,height:720}}}),p=await context.newPage();
  await p.goto(base+'/');await p.waitForTimeout(2500);await jpg(p,'landing-1');
  await p.keyboard.press('Tab');await p.waitForTimeout(1200);
  await p.locator('a[href="/play"]').first().hover();await p.waitForTimeout(1500);
  await p.locator('a[href="/play"]').first().click();await p.waitForTimeout(8000);
  await keep(context,p,'landing');
  const m=await browser.newContext(phone(390,844,false)),q=await m.newPage();
  await q.goto(base+'/');await q.waitForTimeout(2500);await jpg(q,'landing-2');await m.close();
  const e=await browser.newContext(phone(390,220,false)),r=await e.newPage();
  await r.goto(base+'/play/embed#quality=high');await ready(r);
  await r.locator('#touch-rotate:not([hidden])').waitFor({timeout:30000}).catch(()=>{});await r.waitForTimeout(800);await jpg(r,'rotate-2');await e.close();
 }finally{stop();}
});

// 5. A lost WebGL context mid-run: the run pauses under a cover, the context returns, the same run goes on.
await step('context',async()=>{
 const context=await browser.newContext({viewport:{width:1280,height:720},recordVideo:{dir:out,size:{width:1280,height:720}}}),p=await context.newPage();
 await p.goto(page_+'#debug&quality=high&chase',{timeout:180000});await ready(p);
 await p.locator('#trial-start').click();await running(p);
 await p.keyboard.down('KeyW');await p.waitForTimeout(4000);
 await p.evaluate(()=>{window.__lose=__debug.renderer.getContext().getExtension('WEBGL_lose_context');window.__lose.loseContext();});
 await p.keyboard.up('KeyW');await p.waitForTimeout(1500);await jpg(p,'context-1');
 await p.waitForTimeout(1500);
 await p.evaluate(()=>window.__lose.restoreContext());
 await p.locator('#gl-lost').waitFor({state:'hidden',timeout:30000});await p.waitForTimeout(1500);
 await p.locator('#trial-resume').click();await running(p);
 await p.keyboard.down('KeyW');await p.waitForTimeout(5000);await jpg(p,'context-2');await p.keyboard.up('KeyW');
 await keep(context,p,'context');
});

// 6. The low frame rate offer, answered by touch (frames slowed on purpose).
await step('lowfps',async()=>{
 const context=await browser.newContext(phone(844,390,false)),p=await context.newPage();
 await p.addInitScript(()=>{const raf=window.requestAnimationFrame.bind(window);window.__slow=0;
  window.requestAnimationFrame=f=>raf(t=>{const u=performance.now()+window.__slow;while(performance.now()<u);f(t);});});
 await p.goto(page_+'#debug&quality=high&chase',{timeout:180000});await ready(p);
 await p.locator('#trial-start').tap();await running(p);
 await p.evaluate(()=>{window.__slow=70;});
 await p.waitForFunction(()=>document.body.dataset.trial==='paused',null,{timeout:120000});
 await p.evaluate(()=>{window.__slow=0;});await p.waitForTimeout(1000);await jpg(p,'lowfps-1');
 await context.close();
});

for(const f of ['touch','landing','context'])if(!existsSync(path.join(out,f+'.webm')))console.log('no video',f);
await browser.close();
console.log('showcase done');
