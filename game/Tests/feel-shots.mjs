// Screenshots for the feel lane's hill climbs (not part of npm test).
//   node Tests/feel-shots.mjs ROUND [scenario,...]
// Writes JPEGs to .scratch/feel/ROUND/. GPU=1 uses the installed Chrome with
// its GPU (Georgie's PC) instead of Playwright's SwiftShader.
import {chromium} from 'playwright';
import {mkdirSync,existsSync} from 'node:fs';
const round=process.argv[2]||'r0',only=process.argv[3]?.split(',');
const out='.scratch/feel/'+round;mkdirSync(out,{recursive:true});
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const gpu=process.env.GPU==='1'&&existsSync(chrome);
const browser=await chromium.launch(gpu?{executablePath:chrome,args:['--ignore-gpu-blocklist','--enable-gpu-rasterization']}
  :{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
console.log('renderer',gpu?'chrome gpu':'swiftshader');
const page_=process.env.PAGE||'dist/index.html';
const errors=[];
// A synthetic controller: window.pad, switched on with window.padOn.
const init=()=>{
  const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,id:window.padId??'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',axes:[0,0,0,0],buttons,timestamp:0,
    vibrationActuator:{type:'dual-rumble',effects:['dual-rumble','trigger-rumble'],playEffect(type,e){(window.rumbleLog??=[]).push([type,e.strongMagnitude??0,e.weakMagnitude??0,e.leftTrigger??0,e.rightTrigger??0]);return Promise.resolve('complete');},reset(){return Promise.resolve('complete');}}};
  window.padOn=false;
  const real=navigator.getGamepads?.bind(navigator);
  navigator.getGamepads=()=>window.padOn?[window.pad]:real?real():[];
  document.hasFocus=()=>true;
  window.press=(i,v=1)=>{const b=window.pad.buttons[i];b.pressed=v>.5;b.value=v;};
};
async function open(name,{width=1920,height=1080,touch=false,hash='',store={},pad=null}={}){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:touch?2:1,hasTouch:touch,isMobile:touch,
    userAgent:touch?'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36':undefined});
  const page=await context.newPage();page.setDefaultTimeout(120000);
  page.on('pageerror',e=>errors.push(name+': '+e.message));
  page.on('console',e=>{if(e.type()==='error')errors.push(name+': '+e.text());});
  await page.addInitScript(([store,pad])=>{
    for(const [k,v] of Object.entries(store))localStorage.setItem(k,typeof v==='string'?v:JSON.stringify(v));
    if(pad)window.padId=pad;
  },[store,pad]);
  await page.addInitScript(init);
  await page.goto('file://'+process.cwd()+'/'+page_+'#debug'+hash,{timeout:180000});
  await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:180000});
  await page.waitForTimeout(1200);
  const shot=async(label,delay=350)=>{await page.waitForTimeout(delay);await page.screenshot({path:`${out}/${name}-${label}.jpg`,quality:82,scale:'css'});console.log('shot',`${name}-${label}`);};
  const key=async(code,ms=80)=>{await page.keyboard.down(code);await page.waitForTimeout(ms);await page.keyboard.up(code);await page.waitForTimeout(150);};
  const btn=async(i,ms=120)=>{await page.evaluate(i=>{window.padOn=true;window.press(i,1);},i);await page.waitForTimeout(ms);await page.evaluate(i=>window.press(i,0),i);await page.waitForTimeout(200);};
  const state=()=>page.evaluate(()=>({trial:document.body.dataset.trial,view:document.body.dataset.view,s:Math.round(__debug.drive.s),speed:+__debug.drive.speed.toFixed(1)}));
  const until=(fn,arg,t=60000)=>page.waitForFunction(fn,arg,{timeout:t,polling:100});
  return {page,context,shot,key,btn,state,until};
}
const done=()=>{};
// Each scenario opens its own context so saved choices never leak between them.
const SCENES={
  async keys(){
    const g=await open('keys');
    await g.shot('menu');
    await g.key('Enter');await g.shot('countdown',900);
    await g.until(()=>document.body.dataset.trial==='running');
    await g.page.keyboard.down('KeyW');await g.shot('drive',1500);
    await g.page.keyboard.down('KeyA');await g.shot('steer',900);await g.page.keyboard.up('KeyA');
    await g.page.keyboard.up('KeyW');
    await g.key('Escape');await g.shot('pause');
    await g.key('ArrowDown');await g.key('ArrowDown');await g.key('Enter');await g.shot('settings');
    await g.context.close();
  },
  async controls(){
    const g=await open('controls');
    await g.key('ArrowDown');await g.key('ArrowDown');await g.key('ArrowDown');await g.key('ArrowDown');
    await g.page.click('#trial-open');await g.shot('settings');
    await g.page.click('#trial-controls');await g.shot('keys');
    await g.page.click('#trial-device');await g.shot('pad');
    await g.context.close();
  },
  async pad(){
    const g=await open('pad',{store:{'vouliagmeni.settings.v1':{padReady:true}}});
    await g.btn(0);await g.shot('menu');
    await g.btn(9);await g.shot('countdown',900);
    await g.until(()=>document.body.dataset.trial==='running');
    await g.page.evaluate(()=>window.press(7,1));await g.shot('drive',1500);
    await g.page.evaluate(()=>{window.pad.axes[0]=-.8;});await g.shot('steer',900);
    await g.page.evaluate(()=>{window.pad.axes[0]=0;window.press(7,0);});
    await g.btn(9);await g.shot('pause');
    await g.context.close();
  },
  async switchpad(){
    const g=await open('switch',{pad:'Nintendo Switch Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)',store:{'vouliagmeni.settings.v1':{padReady:true}}});
    await g.btn(0);await g.btn(9);await g.shot('countdown',900);
    await g.context.close();
  },
  async laptop(){
    const g=await open('laptop',{width:1366,height:768});
    await g.shot('menu');await g.key('Enter');await g.shot('countdown',900);
    await g.context.close();
  },
  async phone(){
    const g=await open('phone',{width:844,height:390,touch:true});
    await g.shot('menu');await g.page.tap('#trial-start');await g.shot('countdown',900);
    await g.until(()=>document.body.dataset.trial==='running');await g.shot('drive',600);
    await g.context.close();
  },
};
try{
  for(const [name,fn] of Object.entries(SCENES)){
    if(only&&!only.includes(name))continue;
    try{await fn();}catch(e){errors.push(name+' failed: '+e.message.split('\n')[0]);}
  }
}finally{await browser.close();}
console.log(errors.length?'errors:\n'+errors.join('\n'):'no page errors');
done();
