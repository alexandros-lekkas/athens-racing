// The low frame rate offer on a phone: ten seconds of slow frames while driving pause the run and
// offer lower graphics; a tap on Keep settings keeps them, and on a second offer the countdown
// applies the suggestion (Potato from Low).
//   node Tests/low-fps-touch.mjs [page]   (default dist/index.html; npm run build first)
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const file=process.argv[2]||'dist/index.html';
const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const context=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:2,isMobile:true,hasTouch:true,
 userAgent:'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36'});
const page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(120000);
// Frames are made slow on demand: each animation frame busy-waits window.__slow milliseconds.
await page.addInitScript(()=>{
 const raf=window.requestAnimationFrame.bind(window);window.__slow=0;
 window.requestAnimationFrame=f=>raf(t=>{const until=performance.now()+window.__slow;while(performance.now()<until);f(t);});
});
const trial=s=>page.waitForFunction(s=>document.body.dataset.trial===s,s);
const tap=async sel=>{await page.locator(sel).first().tap();await page.waitForTimeout(300);};
try{
 await page.goto(pathToFileURL(path.resolve(file)).href+'#debug&norender');
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
 assert.ok(await page.evaluate(()=>document.documentElement.hasAttribute('data-touch')),'touch layout');
 assert.equal(await page.evaluate(()=>quality.tier),'low','phones start on Low');
 await tap('#trial-start');await trial('running');
 await page.evaluate(()=>{window.__slow=70;});
 await trial('paused');
 const ask=await page.locator('#trial-ask').innerText();
 assert.match(ask,/\d+ FPS · Lower graphics\?/i);
 const keep=page.locator('#trial-cancel');
 assert.match(await keep.innerText(),/Keep settings/i);
 const box=await keep.boundingBox();assert.ok(box.height>=44&&box.width>=44,'Keep settings is a full-size target');
 await page.evaluate(()=>{window.__slow=0;});
 await tap('#trial-cancel');
 assert.equal(await page.evaluate(()=>quality.tier),'low','kept');
 console.log('offer shown and declined by tap:',ask.replace(/\s+/g,' '));
 // One offer per page load: reload, and this time let the countdown apply it.
 await page.reload();
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
 await tap('#trial-start');await trial('running');
 await page.evaluate(()=>{window.__slow=70;});
 await trial('paused');
 await page.evaluate(()=>{window.__slow=0;});
 await page.waitForFunction(()=>quality.tier==='potato',null,{timeout:20000});
 console.log('applied after the countdown:',await page.evaluate(()=>({tier:quality.tier,resolution:quality.resolution})));
 assert.deepEqual(errors,[]);
 console.log('PASS low fps offer by touch');
}finally{await browser.close();}
