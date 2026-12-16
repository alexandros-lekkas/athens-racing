// Quick Settings captures using the live settings and the three-column grid.
//   node Tests/settings-shots.mjs <round> [page]
// SEQ: comma-separated keys pressed after Settings opens to put focus on a mid-list row
// (default "ArrowDown,ArrowDown,ArrowDown,ArrowDown,ArrowDown"). Writes <round>/1366x768-day-settings.jpg,
// -night-settings.jpg, -day-settings-open.jpg (as opened), 844x390-phone-settings.jpg and -phone-settings-mid.jpg,
// and focus.json: the focused row and how many rows are visible without navigating.
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const round=process.argv[2]||'settings',file=process.argv[3]||'dist/index.html';
const out=path.join('.scratch/interface-shots',round);mkdirSync(out,{recursive:true});
const win=process.platform==='win32';
const browser=await chromium.launch({args:win?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const SEQ=(process.env.SEQ||'ArrowDown,ArrowDown,ArrowDown,ArrowDown,ArrowDown').split(',').filter(Boolean);
const KEY='vouliagmeni.settings.v1';
const report={};
async function run(tag,{w,h,light='day',touch=false}){
 const context=await browser.newContext({viewport:{width:w,height:h},hasTouch:touch,isMobile:touch,
  ...(touch?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
 await context.addInitScript(([KEY,light])=>{try{localStorage.setItem(KEY,JSON.stringify({light,quality:'medium',padReady:true}));}catch{}
  const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>setTimeout(()=>raf(f),125);},[KEY,light]);
 const page=await context.newPage();page.setDefaultTimeout(180000);
 page.on('pageerror',e=>console.log('page error:',e.message));
 await page.goto(pathToFileURL(path.resolve(file)).href+'#debug&quality=medium',{timeout:240000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:400000});
 await page.waitForTimeout(1500);
 await page.evaluate(()=>document.querySelector('#trial-open').click());
 await page.waitForFunction(()=>document.body.dataset.view==='settings');await page.waitForTimeout(800);
 if(tag.endsWith('day')&&!touch)await page.screenshot({path:path.join(out,`${tag}-settings-open.jpg`),quality:84});
 if(touch)await page.screenshot({path:path.join(out,`${tag}-settings.jpg`),quality:84});
 for(const k of SEQ){await page.keyboard.press(k);await page.waitForTimeout(220);}
 await page.waitForTimeout(600);
 await page.screenshot({path:path.join(out,`${tag}-settings${touch?'-mid':''}.jpg`),quality:84});
 report[tag]=await page.evaluate(()=>{
  const scr=document.querySelector('#trial-settings');
  const rows=[...scr.querySelectorAll('[data-id]')].filter(el=>{const r=el.getBoundingClientRect();if(!r.width||!r.height)return false;
   const x=r.x+r.width/2,y=r.y+Math.min(r.height/2,12),hit=document.elementFromPoint(x,y);return r.bottom<=innerHeight+1&&r.top>=-1&&!!hit&&el.contains(hit);});
  const a=document.activeElement?.closest('[data-id],.item');
  return {focused:a?.dataset.id??a?.id??null,visibleRows:rows.map(r=>r.dataset.id)};
 });
 console.log(tag,JSON.stringify(report[tag]));
 await context.close();
}
try{
 await run('1366x768-day',{w:1366,h:768});
 await run('1366x768-night',{w:1366,h:768,light:'night'});
 await run('844x390-phone',{w:844,h:390,touch:true});
}finally{await browser.close();}
writeFileSync(path.join(out,'focus.json'),JSON.stringify(report,null,1));
