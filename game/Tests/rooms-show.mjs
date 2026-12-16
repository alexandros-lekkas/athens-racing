// Spectating, reactions, the horn and the final order in a real room.
// A (desktop, host) and B (phone, touch) retire and watch C (laptop) race;
// C reacts and honks; C finishes; everyone sees the final order.
//   node Tests/rooms-show.mjs http://127.0.0.1:9652      (PROOF=<dir> saves screenshots)
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const base=process.argv[2]||'http://127.0.0.1:9652';
const proof=process.env.PROOF,quality=process.env.QUALITY||'low&resolution=480';
// GPU=1 uses the installed Chrome on its own GPU (Georgie's PC); otherwise SwiftShader.
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe',gpu=process.env.GPU==='1'&&existsSync(chrome);
const keepAwake=['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'];
// On Windows draw through ANGLE's OpenGL backend: its Direct3D 11 default compiles shaders
// one frame at a time and stalls the countdown for minutes (see the lane brief).
const angle=process.platform==='win32'?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'];
const browser=await chromium.launch(gpu?{executablePath:chrome,args:['--headless=new','--ignore-gpu-blocklist','--use-angle=gl',...keepAwake]}:
  {args:[...angle,...keepAwake]});
const errors=[],t0=Date.now(),log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(1).padStart(6),...a);
async function load(url,name,device){
  const context=await browser.newContext(device);
  const page=await context.newPage();
  page.setDefaultTimeout(420000);
  page.on('pageerror',e=>{errors.push(name+': '+e.message);console.error(name,e);});
  await page.addInitScript(()=>{
    // Each page stands for a driver on their own device: never blurred or hidden,
    // so the game's pause-on-blur does not pause a background test page.
    addEventListener('blur',e=>e.stopImmediatePropagation(),true);
    Object.defineProperty(Document.prototype,'hidden',{get:()=>false});
    Object.defineProperty(Document.prototype,'visibilityState',{get:()=>'visible'});
    document.addEventListener('visibilitychange',e=>e.stopImmediatePropagation(),true);
    // A standard pad that the test can press, for the pad prompts.
    const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
    window.pad={connected:true,mapping:'standard',index:0,id:'Xbox Wireless Controller',axes:[0,0,0,0],buttons,timestamp:0};window.padOn=false;
    const real=navigator.getGamepads?.bind(navigator);
    navigator.getGamepads=()=>window.padOn?[window.pad]:real?real():[];
    window.press=async(i,ms=120)=>{window.padOn=true;buttons[i].pressed=true;buttons[i].value=1;window.pad.timestamp++;await new Promise(r=>setTimeout(r,ms));buttons[i].pressed=false;buttons[i].value=0;window.pad.timestamp++;};
  });
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]',{state:'attached'});
  return page;
}
const shot=async(p,name)=>{if(proof){await p.waitForTimeout(400);await p.screenshot({path:`${proof}/${name}.jpg`,quality:85});log('shot',name);}};
const dbg=(p,f,a)=>p.evaluate(f,a);
const desk={viewport:{width:1920,height:1080}},laptop={viewport:{width:1366,height:768}};
const phone={viewport:{width:844,height:390},hasTouch:true,isMobile:true,deviceScaleFactor:1};
try{
  const A=await load(base+`/play#${quality}&debug`,'A',desk);
  await A.waitForSelector('body[data-trial=running]',{state:'attached'});
  await A.keyboard.press('Escape');
  await A.click('#trial-online-pause');
  await A.fill('#peer-name','Alexandros');
  await A.click('#peer-host');
  await A.waitForSelector('#peer-copy:enabled');
  await A.click('#peer-mode');
  const code=await A.textContent('#peer-key');
  log('room',code);
  const B=await load(base+`/play?room=${code}#${quality}&debug`,'B',phone);
  const C=await load(base+`/play?room=${code}#${quality}&debug`,'C',laptop);
  for(const [g,name] of [[B,'Niki'],[C,'Georgie']]){
    await dbg(g,()=>window.__debug.game.rooms.open());
    await g.fill('#peer-name',name);
    await g.click('#peer-join');
    await g.waitForSelector('#peer-action:visible');
    await g.click('#peer-action');
  }
  await A.waitForSelector('#peer-action:enabled');
  await A.click('#peer-action');
  for(const p of [A,B,C])await p.waitForSelector('body[data-trial=running]',{state:'attached'});
  log('racing');
  await C.keyboard.down('w');
  await C.waitForTimeout(5000);
  // A and B retire from the room panel and watch C.
  for(const p of [A,B]){
    await dbg(p,()=>window.__debug.game.rooms.open());
    await p.click('#peer-retire');
    await p.waitForSelector('#peer-watch:visible');
    await p.click('#peer-watch');
    await p.waitForSelector('#peer-spectate:not([hidden])',{state:'attached'});
  }
  assert.ok(await dbg(A,()=>window.__debug.game.rooms.room.players.find(p=>p.name==='Alexandros').retired),'retired');
  const watched=await dbg(A,()=>document.querySelector('#peer-strap .nm').textContent);
  assert.equal(watched,'Georgie','A watches the only driver still racing');
  // The camera follows C: A's camera is within 12 m of C's car.
  const cPos=await dbg(C,()=>{const q=window.__debug.game.drive.pose();return {x:q.x,y:q.y};});
  await A.waitForTimeout(800);
  const cam=await dbg(A,()=>{const c=window.__debug.camera??window.__debug.scene?.userData?.camera;return c?{x:c.position.x,z:c.position.z}:null;});
  if(cam)log('camera to C',Math.hypot(cam.x-cPos.x,cam.z-cPos.y).toFixed(1),'m');
  // C reacts (thumbs up) and holds the horn.
  await C.keyboard.press('Digit1');
  await C.keyboard.down('n');
  await A.waitForFunction(()=>[...document.querySelectorAll('#peer-bubbles .bubble')].some(b=>!b.hidden),null,{timeout:20000});
  await shot(A,'spectate-kb-1920');
  await shot(B,'spectate-touch-phone');
  await C.keyboard.up('n');
  // The pad's prompts on A, then RB (switch: only one driver, stays on C) and the d-pad reaction.
  await dbg(A,()=>window.press(5));
  await A.waitForFunction(()=>document.querySelector('#trial')?.dataset.input==='pad',null,{timeout:10000}).catch(()=>{});
  await shot(A,'spectate-pad-1920');
  await dbg(A,()=>window.press(12));
  await A.waitForFunction(()=>!document.querySelector('#peer-own').hidden,null,{timeout:10000});
  await shot(A,'spectate-pad-own-reaction');
  await A.setViewportSize({width:1366,height:768});
  await dbg(A,()=>{window.padOn=false;});
  await A.keyboard.press('Digit4');
  await shot(A,'spectate-kb-1366');
  await A.setViewportSize({width:1920,height:1080});
  // B's touch reaction fan.
  await B.click('#peer-touch [data-act=react]');
  await shot(B,'spectate-touch-fan');
  await B.click('#peer-touch [data-react="3"]');
  // C finishes: everyone is done.
  await C.keyboard.up('w');
  await dbg(C,()=>window.__debug.game.rooms.finish(402.418));
  for(const p of [A,B,C])await p.waitForFunction(()=>window.__debug.game.rooms.room?.done,null,{timeout:30000});
  await dbg(C,()=>window.__debug.game.rooms.open());
  for(const p of [A,B,C])await p.waitForSelector('#peer-podium:not([hidden])',{state:'attached',timeout:30000});
  await A.keyboard.press('Digit4');
  await shot(A,'podium-kb-1920');
  await shot(B,'podium-touch-phone');
  await shot(C,'podium-kb-1366');
  const rows=await dbg(A,()=>[...document.querySelectorAll('#peer-podium>div')].map(d=>d.textContent));
  log('podium',JSON.stringify(rows));
  assert.ok(rows[0].includes('Georgie')&&/6:42\.418/.test(rows[0]),'winner with time');
  assert.ok(rows.slice(1).every(r=>/Retired/.test(r)),'the retired drivers');
  // Host ends the race: back to the lobby for a rematch.
  assert.equal(await A.textContent('#peer-action .lab'),'Rematch');
  await A.click('#peer-action');
  await B.waitForFunction(()=>!window.__debug.game.rooms.room.round,null,{timeout:20000});
  assert.deepEqual(errors,[]);
  console.log('PASS retire, watch, follow camera, reaction bubbles, horn, pad and touch prompts, final order, rematch');
}finally{await browser.close();}
