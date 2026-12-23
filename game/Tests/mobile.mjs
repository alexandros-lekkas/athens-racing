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
// Settings is a long list on a phone: a control below the fold is scrolled to first, as a player would.
const point=async selector=>page.locator(selector).evaluate(el=>{const q=el.getBoundingClientRect();if(q.bottom>innerHeight||q.top<0)el.scrollIntoView({block:'center'});const {x,y,width,height}=el.getBoundingClientRect();return {x:x+width/2,y:y+height/2}});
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
 if(!baseline)assert.equal((await state()).tier,'low');
 // A phone held upright gets the rotate prompt over the title; turning it removes the prompt.
 if(!baseline)assert.ok(await page.locator('#touch-rotate').isVisible(),'rotate prompt in portrait');
 await shot('menu');
 await size(844,390);await shot('landscape');
 if(!baseline)assert.ok(await page.locator('#touch-rotate').isHidden(),'no prompt in landscape');
 await tap('#trial-start');await shot('lights');
 if(!baseline)assert.ok(await page.evaluate(()=>document.body.hasAttribute('data-intro')),'the first countdown lights up and names the controls');
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:26000});
 await shot('drive');
 if(!baseline){
 // Gas held, then a thumb lands in the steering zone and slides 45 px right.
 const gas={...await point(button('ArrowUp')),id:1},steer={...await point(button('steer')),id:2};
 const touch=(type,...touchPoints)=>c.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints});
 const pad=()=>page.evaluate(()=>__debug.game.touchPad.read());
 await touch('Start',gas);await wait(1100);await touch('Start',gas,steer);await touch('Move',gas,{...steer,x:steer.x+45});await wait(220);
 const moving=await state(),analog=await pad();console.log(moving,analog);
 await Promise.all([shot('steering'),wait(600).then(()=>touch('Cancel'))]);
 assert(moving.speed>0&&moving.held===2&&moving.steer>0);
 assert(analog.steer>.3&&analog.steer<.9&&analog.throttle>.5&&analog.active,'analog steer and gas');
 await wait(300);assert.equal((await state()).held,0);
 assert.deepEqual(await pad(),{steer:0,steering:false,throttle:0,brake:0,handbrake:false,active:false},'released');
 // A thumb resting in the centre owns the steer at 0, so a deflected gamepad stick does not leak through.
 await touch('Start',steer);const centred=await pad();await touch('End');
 assert.equal(centred.steering,true,'a centred thumb is steering');assert.equal(centred.steer,0);
 if(local){
  // Feathering: light at the bottom edge, full by 70% of the height.
  const g=await page.locator(button('ArrowUp')).evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x+r.width/2,top:r.y,bottom:r.bottom}});
  await touch('Start',{x:g.x,y:g.bottom-2,id:1});const light=(await pad()).throttle;
  await touch('Move',{x:g.x,y:g.bottom-(g.bottom-g.top)*.4,id:1});const half=(await pad()).throttle;
  await touch('Move',{x:g.x,y:g.top+4,id:1});const floor=(await pad()).throttle;
  console.log('gas',light,half,floor);
  assert(light>.2&&light<.35&&half>.55&&half<.8&&floor===1,'gas feathers with finger height');
  // One finger rolls from gas onto the brake, then slides away and lets go.
  const brake={...await point(button('ArrowDown')),id:1};
  await touch('Move',brake);
  await page.locator(button('ArrowDown')+'.held').waitFor({timeout:2000});
  const rolled=await pad();assert(rolled.throttle===0&&rolled.brake>.5,'rolled onto the brake');
  await touch('Move',{x:420,y:180,id:1});await page.locator('#touch-drive .held').waitFor({state:'detached',timeout:2000});
  await touch('End');
  // Two fingers: gas and brake together, then the handbrake held.
  await touch('Start',{...gas,id:1},{...brake,id:2});const both=await pad();await touch('End');
  assert(both.throttle>0&&both.brake>0,'multi-touch pedals');
  await touch('Start',{...await point(button('handbrake')),id:3});const hand=await pad();await touch('End');
  assert(hand.handbrake&&hand.active,'handbrake held');
  assert.equal((await pad()).handbrake,false);
  // The viewport changes under a held gas pedal (browser bars, rotation): the finger stays down
  // and keeps working against the new layout.
  await touch('Start',{...gas,id:1});await size(844,340);
  const held=(await pad()).throttle;
  await touch('Move',{...await point(button('ArrowUp')),id:1});const moved=(await pad()).throttle;
  await touch('End');await size(844,390);
  console.log('gas through a resize',held,moved);
  assert(moved>0,'a held pedal survives a resize');
  // Opaque level fills, white and red; the brake's red foot shows only while it is pressed.
  const look=await page.evaluate(()=>{const st=s=>getComputedStyle(document.querySelector(s));
   return {foot:st('#touch-drive .brake').boxShadow,gas:st('#touch-drive .gas .lvl').backgroundImage,brake:st('#touch-drive .brake .lvl').backgroundImage};});
  assert.doesNotMatch(look.foot,/rgb\(255, 59, 47\)/,'no red on the brake at rest');
  await touch('Start',{...brake,id:1});
  assert.match(await page.evaluate(()=>getComputedStyle(document.querySelector('#touch-drive .brake')).boxShadow),/rgb\(255, 59, 47\)/,'red foot while braking');
  await touch('End');
  assert.match(look.gas,/rgba\(255, 255, 255, 0\.94/,'solid gas fill');
  assert.match(look.brake,/rgba\(255, 59, 47, 0\.96/,'solid brake fill');
 }
 await tap(button('recover'));await wait(400);
 console.log('recovery',await state());
 await tap(button('pause'));await shot('pause');console.log(await state());
 await tap('#trial-psettings');await shot('settings');
 await tap('#trial-back');await tap('#trial-resume');await wait(650);
 // The run starts in the camera last used (cockpit on a first visit); the button switches it.
 const before=(await state()).camera;
 await tap(button('camera'));await shot('cockpit');console.log(await state());
 assert.equal((await state()).camera,before===1?0:1);
 // Upright: the prompt pauses the solo run; Play upright dismisses it for the session.
 await tap(button('camera'));await size(390,844);
 await page.locator('#touch-rotate').waitFor({timeout:3000});assert.equal((await state()).state,'paused');
 await shot('portrait-rotate');await tap('#touch-rotate .stay');await tap('#trial-resume');await wait(500);
 assert.ok(await page.locator('#touch-rotate').isHidden());await shot('portrait');
 await tap(button('pause'));await shot('portrait-pause');
 await tap('#trial-psettings');await shot('portrait-settings');
 await tap('#trial-back');await tap('#trial-resume');assert.equal((await state()).state,'running');
 // Touch setup from Settings > Controls: choices persist, Escape steps back to Settings.
 await size(844,390);
 const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vouliagmeni.touch.v1')));
 await tap(button('pause'));await tap('#trial-psettings');await tap('#trial-controls');
 await page.locator('#touch-setup').waitFor({timeout:3000});await shot('setup');
 await tap('#touch-setup [data-mode=wheel]');assert.equal((await saved()).mode,'wheel');
 await tap('#touch-setup [data-row=size] [data-step="1"]');assert.equal((await saved()).size,1.15);
 await tap('#touch-setup [data-act=swap]');assert.equal((await saved()).left,true);
 await page.keyboard.press('Escape');await wait(300);
 assert.ok(await page.locator('#touch-setup').isHidden());assert.equal((await state()).view,'settings');
 assert.equal(await page.evaluate(()=>document.querySelector('[data-control=steer]').closest('#touch-drive').dataset.mode),'wheel');
 // Keys reach it too: focus opens on the chosen mode, arrows move, Enter picks.
 await tap('#trial-controls');await wait(400);
 await page.keyboard.press('ArrowLeft');await wait(150);await page.keyboard.press('ArrowLeft');await wait(150);await page.keyboard.press('Enter');await wait(200);
 assert.equal((await saved()).mode,'slider','keyboard picks a steering mode');
 assert.equal(await page.evaluate(()=>document.activeElement?.closest('#touch-setup')!=null),true,'focus stays in the setup');
 await tap('#touch-setup [data-act=reset]');
 assert.deepEqual(await saved(),{mode:'slider',sens:1,size:1,left:false,pos:{}});
 // Leave the wheel chosen: it must still be the steering after a reload (browser storage only).
 await tap('#touch-setup [data-mode=wheel]');assert.equal((await saved()).mode,'wheel');
 await tap('#touch-setup [data-act=done]');assert.ok(await page.locator('#touch-setup').isHidden());
 await tap('#trial-back');await tap('#trial-resume');assert.equal((await state()).state,'running');
 }
 if(local&&!baseline){
  await page.goto(url+'#debug&norender&m=10450');await page.reload();
  await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:90000});
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('vouliagmeni.touch.v1')).mode),'wheel','touch settings survive a reload');
  assert.equal(await page.evaluate(()=>document.getElementById('touch-drive').dataset.mode),'wheel','and steer the next run');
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
   // A fresh page: upright gets the prompt again, over the results.
   if(width<height){await page.locator('#touch-rotate').waitFor({timeout:3000});await tap('#touch-rotate .stay');}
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
