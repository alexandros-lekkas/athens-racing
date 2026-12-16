// Graphics and Resolution switched back and forth while driving, on a 14-inch Retina sized window
// at 2x: no lost context, no page error, the buffer inside MAX_PIXELS, and GPU objects that do not
// keep growing. Then a context forced lost in the middle of a change: the previous preset returns
// with one line, and the game draws again once the context is back. A #quality=ultra link opens High.
//   node Tests/switch-stress.mjs [page=dist/index.html] [feel]
// With feel, exercise the new settings during both successful changes and rollback.
// Windows draws through ANGLE OpenGL on the GPU; elsewhere SwiftShader (slow).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {chromium} from 'playwright';
import {MAX_PIXELS} from '../Tools/quality.js';
import {SETTLE} from '../Tools/change-guard.js';

const file=process.argv[2]||'dist/index.html',html=fs.readFileSync(file);
const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});r.end(html);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const args=process.platform==='win32'?['--use-angle=gl','--ignore-gpu-blocklist','--enable-gpu']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args});
try{
 const ctx=await browser.newContext({viewport:{width:1512,height:982},deviceScaleFactor:2});
 const p=await ctx.newPage();p.setDefaultTimeout(240000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{
  window.__lost=0;
  addEventListener('webglcontextlost',()=>window.__lost++,true);
 });
 const feel=process.argv.includes('feel')?{gearbox:'manual',steerhelp:true,autobrake:true,line:'on',
  shake:0,palette:'cb',hud:1.15,contrast:true}:null;
 if(feel)await p.addInitScript(settings=>localStorage.setItem('vouliagmeni.settings.v1',
  JSON.stringify({...settings,quality:'high'})),feel);
 const checkFeel=async()=>{
  if(!feel)return;
  const copies=await p.evaluate(()=>[window.__debug.settings,JSON.parse(localStorage.getItem('vouliagmeni.settings.v1'))]);
  for(const copy of copies)for(const [key,value] of Object.entries(feel))assert.equal(copy[key],value,key+' survived graphics change');
 };
 await p.goto(origin+'/play#quality=ultra&debug');
 await p.waitForFunction(()=>document.body.dataset.ready==='1');
 assert.equal(await p.evaluate(()=>window.quality.tier),'high','#quality=ultra opens High');
 await p.keyboard.press('Enter');
 await p.waitForFunction(()=>document.body.dataset.trial==='running');
 const sample=()=>p.evaluate(()=>{const r=window.__debug.renderer,c=r.domElement,m=r.info.memory;
  return {w:c.width,h:c.height,textures:m.textures,geometries:m.geometries,lost:window.__lost,tier:window.quality.tier,res:window.quality.resolution};});
 await checkFeel();
 const steps=[['tier','low'],['res','native'],['tier','medium'],['res','1440'],['tier','high'],['res','auto']];
 const seen=[];
 for(let round=0;round<3;round++){
  for(const [kind,v] of steps){
   await p.evaluate(([kind,v])=>kind==='tier'?window.quality.set(v,{save:false}):window.quality.setResolution(v),[kind,v]);
   await p.waitForTimeout(1200);
   const s=await sample();
   assert.equal(s.lost,0,'no lost context after '+kind+' '+v);
   assert.ok(s.w*s.h<=MAX_PIXELS*1e6*1.01,`buffer ${s.w}x${s.h} over the pixel budget`);
   seen.push(s);
  }
 }
 await checkFeel();
 const first=seen.slice(0,steps.length),last=seen.slice(-steps.length);
 for(let i=0;i<steps.length;i++)
  assert.ok(last[i].textures<=first[i].textures+4&&last[i].geometries<=first[i].geometries+40,'GPU objects keep growing: '+JSON.stringify([first[i],last[i]]));
 const native=seen.find(s=>s.res==='native');
 console.log('native buffer',native.w+'x'+native.h,(native.w*native.h/1e6).toFixed(2)+' MP; textures',first.at(-1).textures,'->',last.at(-1).textures,'geometries',first.at(-1).geometries,'->',last.at(-1).geometries);

 // Lose the context in the middle of a change, once the switches above have settled.
 await p.waitForTimeout(SETTLE+1000);
 const result=await p.evaluate(async()=>{
  const gl=window.__debug.renderer.getContext(),ext=gl.getExtension('WEBGL_lose_context');
  window.quality.set('medium',{save:false});
  ext.loseContext();
  await new Promise(r=>setTimeout(r,400));
  const tier=window.quality.tier,note=document.getElementById('change-note')?.textContent;
  ext.restoreContext();
  return {tier,note};
 });
 assert.equal(result.tier,'high');
 await checkFeel();
 if(feel)assert.deepEqual(await p.evaluate(()=>[window.__debug.settings.quality,
  JSON.parse(localStorage.getItem('vouliagmeni.settings.v1')).quality]),['high','high']);
 assert.equal(result.note,'Medium lost the graphics context · back to High');
 await p.waitForTimeout(3000);
 const drawn=await p.evaluate(()=>new Promise(r=>{const c=window.__debug.renderer.info.render.frame;setTimeout(()=>r(window.__debug.renderer.info.render.frame-c),1000);}));
 assert.ok(drawn>5,'draws again after the context returns: '+drawn+' frames');
 assert.deepEqual(JSON.parse(await p.evaluate(()=>localStorage.getItem('vouliagmeni.failedTiers'))),['medium']);
 await p.screenshot({path:'.scratch/switch-stress.jpg',type:'jpeg',quality:70});
 // An old Ultra link beats a saved Low, as Ultra did before: it opens High.
 const q=await ctx.newPage();
 await q.addInitScript(()=>{if(!sessionStorage.seeded){sessionStorage.seeded=1;localStorage.clear();localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({quality:'low',resolution:'auto'}));}});
 await q.goto(origin+'/play#quality=ultra');
 await q.waitForFunction(()=>document.body.dataset.ready==='1');
 await q.waitForTimeout(1000);
 assert.equal(await q.evaluate(()=>window.quality.tier),'high','#quality=ultra over a saved Low');
 assert.deepEqual(errors,[]);
 console.log('PASS High, Low, Medium and Native, 1440p, Auto switched three times at 2x without a lost context or growth; a context lost mid-change reverts with one line and draws again; #quality=ultra is High');
}finally{await browser.close();server.close();}
