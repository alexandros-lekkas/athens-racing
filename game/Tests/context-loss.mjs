// A lost WebGL context mid-run pauses the run, keeps it paused until the context is back,
// then the same run resumes and draws again. A context that never returns offers Reload.
//   node Tests/context-loss.mjs [page]         (default dist/index.html; npm run build first)
//   GPU=1 node Tests/context-loss.mjs [page]   on a real GPU: also checks frames are drawn again
// By default SwiftShader with #norender: nothing is drawn, so "draws again" is checked as the
// frame loop calling renderer.render again after the restore, not as pixels.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

// Logic only (#norender): headless Chromium's D3D11 path on Windows compiles shaders for seconds per frame.
const file=process.argv[2]||'dist/index.html',gpu=process.env.GPU==='1';
const browser=await chromium.launch({args:gpu?['--ignore-gpu-blocklist']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:960,height:540}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(120000);
const trial=s=>page.waitForFunction(s=>document.body.dataset.trial===s,s);
const ext=()=>page.evaluate(()=>{window.__lose??=__debug.renderer.getContext().getExtension('WEBGL_lose_context');return !!window.__lose;});
try{
 await page.goto(pathToFileURL(path.resolve(file)).href+'#debug&chase&quality=low'+(gpu?'':'&norender'),{timeout:180000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:300000});
 assert.ok(await ext(),'WEBGL_lose_context available');
 await page.locator('#trial-start').click();
 await trial('running');
 await page.keyboard.down('KeyW');await page.waitForTimeout(1500);
 const before=await page.evaluate(()=>({s:__debug.drive.s,clock:__debug.drive.clock}));
 await page.evaluate(()=>window.__lose.loseContext());
 await trial('paused');
 await page.keyboard.up('KeyW');
 assert.ok(await page.locator('#gl-lost').isVisible(),'the restoring cover is shown');
 // Resuming from the menu underneath is refused while the context is gone.
 await page.keyboard.press('Escape');await page.waitForTimeout(600);
 assert.equal(await page.evaluate(()=>document.body.dataset.trial),'paused','no driving blind');
 const held=await page.evaluate(()=>__debug.drive.clock);
 await page.evaluate(()=>window.__lose.restoreContext());
 await page.locator('#gl-lost').waitFor({state:'hidden',timeout:20000});
 const frames=await page.evaluate(()=>__debug.renderer.info.render.frame);
 // #norender makes render a no-op; count the calls instead.
 if(!gpu)await page.evaluate(()=>{window.__renders=0;__debug.renderer.render=()=>{window.__renders++;};});
 await page.locator('#trial-resume').click();
 await trial('running');
 await page.keyboard.down('KeyW');await page.waitForTimeout(1500);await page.keyboard.up('KeyW');
 const after=await page.evaluate(()=>({s:__debug.drive.s,clock:__debug.drive.clock,lost:__debug.renderer.getContext().isContextLost(),frame:__debug.renderer.info.render.frame,renders:window.__renders}));
 assert.ok(after.clock>held&&held>=before.clock,'the same run carries on: clock '+before.clock.toFixed(2)+' -> '+held.toFixed(2)+' -> '+after.clock.toFixed(2));
 assert.ok(after.s>before.s,'and the car keeps its place');
 assert.equal(after.lost,false);
 if(gpu)assert.ok(after.frame>frames,'frames are drawn again');
 else assert.ok(after.renders>5,'the frame loop draws again ('+after.renders+' render calls)');
 console.log('restored:',JSON.stringify({before,held,after}));
 if(gpu)await page.screenshot({path:'.scratch/context-loss-restored.jpg',quality:80});
 // Never restored: Reload appears and takes focus.
 await page.evaluate(()=>window.__lose.loseContext());
 await page.locator('#gl-lost button').waitFor({state:'visible',timeout:15000});
 assert.ok(await page.evaluate(()=>document.activeElement===document.querySelector('#gl-lost button')),'Reload has focus');
 assert.deepEqual(errors,[]);
 console.log('PASS context loss');
}finally{await browser.close();}
