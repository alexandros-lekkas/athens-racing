import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
// node Tests/mobile.mjs ROUND [local page or remote URL]. Supply CDP for drawing.
// Use a dedicated browser context to keep tests independent of saved choices.
const round=process.argv[2]||'logic',baseline=round==='baseline',out='.scratch/mobile/'+round;
mkdirSync(out,{recursive:true});
const local=!process.env.CDP;
const b=local?await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}):await chromium.connectOverCDP(process.env.CDP);
const context=await b.newContext({viewport:null});
const page=await context.newPage();
const c=await page.context().newCDPSession(page);
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
page.setDefaultTimeout(15000);
const wait=ms=>page.waitForTimeout(ms);
const shot=async name=>{await wait(450);await page.screenshot({path:out+'/'+name+'.jpg',quality:84,scale:'css'});};
const size=async(width,height)=>{await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});await wait(400)};
const tap=async selector=>{const {x,y}=await point(selector);await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait(350)};
const point=async selector=>page.locator(selector).evaluate(el=>{const {x,y,width,height}=el.getBoundingClientRect();return {x:x+width/2,y:y+height/2}});
const button=id=>'[data-control="'+id+'"]';
const state=async()=>page.evaluate(()=>{const d=window.__debug.drive;return {state:document.body.dataset.trial,view:document.body.dataset.view,tier:quality.tier,camera:__debug.game.mode(),speed:d.speed,steer:d.steerInput,s:d.s,held:document.querySelectorAll('#touch-drive .held').length}});
try{
 await c.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
 await c.send('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36'});
 await size(390,844);
 const url=process.argv[3]??(local?'file://'+process.cwd()+'/dist/index.html':'file:///C:/ProgramData/vouli/'+(baseline?'launch56':'touch')+'.html');
 await page.goto(url+(local?'#debug&norender':'#debug'),{timeout:120000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:90000});
 await wait(900);console.log(await state());
 assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight]),[390,844]);
 if(!baseline)assert.equal((await state()).tier,'low');await shot('menu');
 await size(844,390);await shot('landscape');
 await tap('#trial-start');await shot('lights');
 if(!baseline)assert.ok(await page.evaluate(()=>document.body.hasAttribute('data-intro')),'the first countdown lights up and names the controls');
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:26000});
 await shot('drive');
 if(!baseline){
 const gas={...await point(button('ArrowUp')),id:1},right={...await point(button('ArrowRight')),id:2};
 const touch=(type,...touchPoints)=>c.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints});
 await touch('Start',gas);await wait(1100);await touch('Start',gas,right);await wait(220);
 const moving=await state();console.log(moving);
 await Promise.all([shot('steering'),wait(600).then(()=>touch('Cancel'))]);
 assert(moving.speed>0&&moving.held===2&&moving.steer>0);
 await wait(300);assert.equal((await state()).held,0);
 if(local){
  const brake={...await point(button('ArrowDown')),id:1};
  await touch('Start',gas);await touch('Move',brake);
  await page.locator(button('ArrowDown')+'.held').waitFor({timeout:2000});
  await touch('Move',{x:420,y:180,id:1});await page.locator('#touch-drive .held').waitFor({state:'detached',timeout:2000});
  await touch('End');
 }
 await tap(button('recover'));await wait(400);
 console.log('recovery',await state());
 await tap(button('pause'));await shot('pause');console.log(await state());
 await tap('#trial-psettings');await shot('settings');
 await tap('#trial-back');await tap('#trial-resume');await wait(650);
 await tap(button('camera'));await shot('cockpit');console.log(await state());
 assert.equal((await state()).camera,1);
 await tap(button('camera'));await size(390,844);await shot('portrait');
 await tap(button('pause'));await shot('portrait-pause');
 await tap('#trial-psettings');await shot('portrait-settings');
 await tap('#trial-back');await tap('#trial-resume');assert.equal((await state()).state,'running');
 }
 if(local&&!baseline){
  await page.goto(url+'#debug&norender&m=10450');await page.reload();
  await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:90000});
  await tap('#trial-start');
  await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:25000});
  await tap(button("recover"));
  const gas=await point(button('ArrowUp'));
  await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[gas]});
  await page.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:40000});
  await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.equal((await state()).held,0);
  for(const [width,height] of [[390,844],[844,390]]){
   await size(width,height);
   await shot('finish-'+width);assert.equal((await state()).state,'finished');
   assert.ok(await page.locator('#trial-post').isHidden(),'no name field without the leaderboard API (Tests/leaderboard.mjs covers it)');
   const details=page.locator('#trial-details');
   if(await details.isVisible()){
    for(const value of ['true','false']){
     await details.scrollIntoViewIfNeeded();await tap('#trial-details');
     assert.equal(await details.getAttribute('aria-expanded'),value);
    }
    console.log('details',width,'passed');
   }
  }
 }
 assert.deepEqual(errors,[]);console.log('PASS',round);
} catch(e){await shot('error');console.log(await state().catch(()=>null));throw e}
finally{await context.close();await b.close()}
