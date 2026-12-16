// Judging copy of a builder's capture script (feel lane hill climb; deleted after the climb).
//   node Tests/feel-shots.mjs ROUND [scenario,...]
// Writes JPEGs to .scratch/feel/ROUND/. GPU=1 uses the installed Chrome with
// its GPU (Georgie's PC) instead of Playwright's SwiftShader.
import {chromium} from 'playwright';
import {mkdirSync,existsSync} from 'node:fs';
const round=process.argv[2]||'r0',only=process.argv[3]?.split(',');
const out='.scratch/feel/'+round;mkdirSync(out,{recursive:true});
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const gpu=process.env.GPU==='1'&&existsSync(chrome);
const browser=await chromium.launch(gpu?{executablePath:chrome,args:['--use-angle=gl','--ignore-gpu-blocklist','--enable-gpu-rasterization']}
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
  setInterval(()=>{const ask=document.querySelector('#trial-ask');if(ask&&!ask.closest('[hidden]')&&/FPS/.test(ask.textContent)){document.querySelector('#trial-cancel')?.click();setTimeout(()=>{if(document.body.dataset.trial==='paused')document.querySelector('#trial-resume')?.click();},200);}},300);
  // Headless windows can lose focus between screenshots; a real player's would not.
  for(const t of [window,document])t.addEventListener(t===window?'blur':'visibilitychange',e=>e.stopImmediatePropagation(),true);
  window.press=(i,v=1)=>{const b=window.pad.buttons[i];b.pressed=v>.5;b.value=v;};
  // A scripted driver: pure pursuit on the right-hand lane at `speed` m/s,
  // through the synthetic pad ('pad') or synthetic key events ('keys').
  const keyEvent=(code,down)=>dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,key:code,bubbles:true,cancelable:true}));
  const held=new Set(),hold=(code,on)=>{if(on===held.has(code))return;on?held.add(code):held.delete(code);keyEvent(code,on);};
  window.bot={on:false,mode:'pad',speed:15,start(mode='pad',speed=15){Object.assign(this,{on:true,mode,speed});if(mode==='pad')window.padOn=true;tick();},
    stop(){this.on=false;window.pad.axes[0]=0;window.press(7,0);window.press(6,0);for(const c of [...held])hold(c,false);}};
  function tick(){
    const b=window.bot;if(!b.on)return;requestAnimationFrame(tick);
    const d=window.__debug?.drive;if(!d||document.body.dataset.trial!=='running'||document.body.dataset.view!=='drive')return;
    const p=d.pose(),look=Math.max(9,p.speed*.9),t=d.at(p.s+look),lane=d.laneAt?.(p.s+look)??4;
    const err=Math.atan2(t.y+Math.cos(t.yaw)*lane-p.y,t.x-Math.sin(t.yaw)*lane-p.x)-p.yaw;
    const e=Math.atan2(Math.sin(err),Math.cos(err));
    const lock=Math.min(.55,Math.atan(12.5*2.47/(1+p.speed*p.speed)));
    const steer=Math.max(-1,Math.min(1,Math.atan(2*2.47*Math.sin(e)/look)/lock));
    const gas=p.speed<b.speed-1,brk=p.speed>b.speed+3;
    if(b.mode==='pad'){window.pad.axes[0]=steer;window.press(7,gas?1:0);window.press(6,brk?1:0);}
    else{hold('KeyW',gas);hold('KeyS',brk);hold('KeyD',steer>.25);hold('KeyA',steer<-.25);}
  }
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
  // The first-run lesson: #lesson opts in; LESSON=a|b|c picks the build.
  async lesson(){
    for(const mode of ['keys','pad','touch']){
      const touch=mode==='touch';
      const g=await open('lesson-'+mode,{hash:'&lesson='+(process.env.LESSON||'a'),touch,width:touch?844:1920,height:touch?390:1080,
        store:mode==='pad'?{'vouliagmeni.settings.v1':{padReady:true}}:{}});
      if(mode==='pad')await g.btn(0);
      if(touch)await g.page.tap('#trial-start');else if(mode==='pad')await g.btn(0);else await g.key('Enter');
      await g.shot('countdown',600);
      await g.until(()=>document.body.dataset.trial==='running');
      await g.shot('grid',800);
      if(!touch){
        await g.page.evaluate(m=>window.bot.start(m,12),mode);
        for(const at of [60,300,700,1000,1200]){
          await g.until(at=>__debug.drive.s-241>=at,at,90000).catch(()=>{});
          await g.shot('s'+at,0);console.log(mode,at,await g.state());
        }
        await g.page.evaluate(()=>window.bot.stop());
      }
      await g.context.close();
    }
  },
  // Build a's coach plate, step by step: LESSON=a node Tests/feel-shots.mjs R lessona
  async lessona(){
    const at=(g,m)=>g.until(m=>__debug.drive.s-241>=m,m,120000).catch(()=>console.log('missed',m));
    const runs=[['keys',{}],['ps',{pad:'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'}],
      ['touch',{touch:true,width:844,height:390}],['trouble',{}],['switch',{pad:'Nintendo Switch Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'}]];
    for(const [mode,o] of runs){
      if(!(process.env.LA||'keys,ps,touch,switch').split(',').includes(mode))continue;
      const pad=!!o.pad;
      const g=await open('la-'+mode,{hash:'&lesson='+(process.env.LESSON||'a'),...o,store:pad?{'vouliagmeni.settings.v1':{padReady:true}}:{}});
      if(pad)await g.btn(0);
      if(o.touch)await g.page.tap('#trial-start');else if(pad)await g.btn(0);else await g.key('Enter');
      await g.shot('count',500);
      await g.until(()=>document.body.dataset.trial==='running');
      await g.shot('grid',300);
      if(mode==='trouble'){
        // Drive into the verge and stay there: the plate turns to a red Recover.
        await g.page.keyboard.down('KeyW');await g.page.keyboard.down('KeyD');
        await g.until(()=>document.querySelector('#la .p[data-tone=hot]'),null,40000).catch(()=>console.log('no trouble plate'));
        await g.page.keyboard.up('KeyD');await g.page.keyboard.up('KeyW');
        await g.shot('trouble',200);
        await g.key('Backspace');await g.shot('trouble-tick',150);
        await g.page.keyboard.down('Enter');await g.shot('skiphold',300);await g.page.waitForTimeout(400);await g.page.keyboard.up('Enter');
        await g.shot('skipped',600);console.log(mode,'after skip',await g.state(),await g.page.evaluate(()=>localStorage.getItem('vouliagmeni.lesson.v1')));
        await g.context.close();continue;
      }
      if(mode==='switch'){
        // Hold B position (A on a Switch) to skip.
        await g.page.evaluate(()=>window.press(1,1));await g.shot('skiphold',300);
        await g.page.waitForTimeout(500);await g.page.evaluate(()=>window.press(1,0));
        await g.shot('skipped',600);console.log(mode,'after skip',await g.state(),await g.page.evaluate(()=>localStorage.getItem('vouliagmeni.lesson.v1')));
        await g.context.close();continue;
      }
      await g.page.evaluate(m=>window.bot.start(m,22),pad?'pad':'keys');
      await g.shot('go',900);
      await at(g,150);await g.shot('s150',0);
      if(mode==='keys'){await g.key('KeyC');await g.shot('chase',600);await g.key('KeyC');}
      await at(g,620);await g.shot('pause-ask',0);
      if(o.touch)await g.page.tap('#touch-drive [data-control=pause]');else if(pad)await g.btn(9);else await g.key('Escape');
      await g.shot('paused',500);
      if(o.touch)await g.page.tap('#trial-resume');else if(pad)await g.btn(0);else await g.key('Escape');
      await g.shot('pause-tick',250);
      await at(g,930);await g.shot('bars3',0);
      await at(g,1010);await g.shot('bars',0);
      await g.until(()=>document.querySelector('#la .p[data-tone=hot]'),null,30000).catch(()=>console.log('no hot'));
      await g.shot('brake-hot',0);
      await g.page.evaluate(()=>{window.bot.speed=10;});
      await g.until(()=>document.querySelector('#la .p[data-tone=done]'),null,15000).catch(()=>console.log('no brake tick'));
      await g.shot('brake-tick',0);
      await at(g,1240);await g.shot('recover-ask',300);
      if(pad){await g.page.evaluate(()=>window.press(11,1));await g.shot('r3-hold',350);await g.page.waitForTimeout(500);await g.page.evaluate(()=>window.press(11,0));}
      else if(o.touch)await g.page.tap('#touch-drive [data-control=recover]');else await g.key('Backspace');
      await g.shot('recover-tick',150);
      await g.until(()=>!document.body.dataset.lesson&&!document.querySelector('#trial[data-lesson]'),null,20000).catch(()=>console.log('lesson still on'));
      await g.shot('after',400);
      console.log(mode,'end',await g.state(),await g.page.evaluate(()=>localStorage.getItem('vouliagmeni.lesson.v1')));
      await g.page.evaluate(()=>window.bot.stop());
      await g.context.close();
    }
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
