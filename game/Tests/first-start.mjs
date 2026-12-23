// The first minute: the front page's Play (one press) must end in a run that has started.
// Desktop: /play counts down by itself. Upright phone: the count waits behind the turn prompt and
// goes on by itself once the phone is turned; "Play here" is the only other press.
// node Tests/first-start.mjs [page.html]   (CHROMIUM=<browser> to use an installed one)
import assert from 'node:assert/strict';import fs from 'node:fs';import http from 'node:http';import {chromium} from 'playwright';
const html=fs.readFileSync(process.argv[2]??'dist/index.html');
const server=http.createServer((q,r)=>{if(q.url.startsWith('/play/')){r.writeHead(404);r.end();return;}r.writeHead(200,{'content-type':'text/html; charset=utf-8'});r.end(html);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/play#debug&norender';
const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--mute-audio','--no-sandbox']});
const at=(p,state)=>p.waitForFunction(s=>document.body.dataset.trial===s,state,{timeout:120000,polling:100});
async function open(options){
 const c=await b.newContext({serviceWorkers:'block',...options}),p=await c.newPage();p.setDefaultTimeout(240000);
 await p.addInitScript(()=>{document.hasFocus=()=>true;});
 await p.goto(url);await p.waitForFunction(()=>document.body.dataset.ready==='1',null,{polling:200});return {c,p};
}
try{
 {const {c,p}=await open({viewport:{width:1280,height:720}});await at(p,'running');console.log('desktop: runs with no press on /play');await c.close();}
 for(const way of ['turn','play here']){
  const {c,p}=await open({viewport:{width:390,height:844},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36'});
  await at(p,'paused');assert.ok(await p.locator('#touch-rotate').isVisible(),'the turn prompt is up');
  await p.waitForTimeout(1500);assert.equal(await p.evaluate(()=>__debug.drive.clock),0,'the clock waits behind the prompt');
  if(way==='turn')await p.setViewportSize({width:844,height:390});else await p.locator('#touch-rotate .stay').tap();
  await at(p,'running');assert.ok(await p.locator('#touch-rotate').isHidden());console.log(`upright phone, ${way}: runs`);await c.close();
 }
}finally{await b.close();server.close();}
console.log('ok first-start');
