// Run against the packed game with Chromium. Counts, independent of GPU speed.
// Usage from game/: node Tests/hud-layout.mjs [dist/index.html]
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:[
 '--use-angle=gl','--ignore-gpu-blocklist','--enable-gpu','--autoplay-policy=no-user-gesture-required'
]});
try{
 const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2});
 p.setDefaultTimeout(180000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const cdp=await p.context().newCDPSession(p);
 await cdp.send('Performance.enable');
 const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
 await p.goto(pathToFileURL(process.argv[2]??'dist/index.html').href+'#quality=potato&m=1241&debug&stats');
 await p.waitForFunction(()=>document.body.dataset.ready==='1');
 await p.keyboard.press('Enter');
 await p.waitForFunction(()=>document.body.dataset.trial==='running');
 await p.waitForTimeout(900);
 // Confirm that the spectator selector still reaches the prompts without a
 // body-wide :has() dependency. Restore the original solo state before driving.
 assert.ok(await p.evaluate(()=>{
  const panel=document.getElementById('trial-rooms'),prompts=document.getElementById('trial-prompts');
  panel.classList.add('watching');
  const matched=prompts.matches('#trial-rooms.watching ~ #trial-prompts')&&getComputedStyle(prompts).display==='none';
  panel.classList.remove('watching');
  return matched;
 }));
 // The bench keeps the counters running with the diagnostic overlay hidden.
 await p.waitForFunction(()=>document.querySelector('#stats')?.textContent);
 await p.addStyleTag({content:'#stats{display:none!important}'});
 await p.waitForTimeout(350);
 await p.evaluate(()=>{
  window.statsWrites=0;
  new MutationObserver(list=>{window.statsWrites+=list.length;}).observe(
   document.querySelector('#stats'),{subtree:true,characterData:true,childList:true});
 });
 await p.waitForTimeout(600);
 assert.equal(await p.evaluate(()=>window.statsWrites),0,'no hidden diagnostic writes');
 await p.keyboard.down('w');
 await p.waitForFunction(()=>Number(document.querySelector('aside b').textContent)>2);
 await p.evaluate(()=>{
  const clock=document.querySelector('#trial-clock');
  const sample=window.hudSample={frames:0,replaced:0,ticks:0,start:clock.textContent};
  new MutationObserver(list=>{
   for(const m of list)if(m.type==='childList')sample.replaced++;else sample.ticks++;
  }).observe(clock,{childList:true,characterData:true,subtree:true});
  function count(){sample.frames++;requestAnimationFrame(count);}
  requestAnimationFrame(count);
 });
 const before=await metrics();
 await p.waitForFunction(()=>window.hudSample.frames>=90);
 const after=await metrics();
 const sample=await p.evaluate(()=>({...window.hudSample,end:document.querySelector('#trial-clock').textContent}));
 await p.keyboard.up('w');
 const per=k=>(after[k]-before[k])/sample.frames;
 const styles=per('RecalcStyleCount'),layouts=per('LayoutCount');
 console.log({sample,styles,layouts});
 await p.evaluate(()=>document.querySelector('#stats').style.setProperty('display','block','important'));
 await p.waitForFunction(()=>window.statsWrites>0);
 assert.deepEqual(errors,[]);
 assert.notEqual(sample.start,sample.end);
 assert.ok(sample.ticks>=sample.frames*.9,'clock must advance at display precision');
 assert.equal(sample.replaced,0,'keep both clock text nodes attached');
 // One rendering lifecycle per display frame plus headroom for CDP sampling.
 assert.ok(styles<=1.1,'extra style flushes per frame: '+styles);
 assert.ok(layouts<=1.1,'extra layouts per frame: '+layouts);
}finally{await browser.close();}
