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
async function open(name,{width=1920,height=1080,touch=false,hash='',store={},pad=null,extra=null}={}){
  // SMALL=1 (software rendering on the shared server): 1280x720 and the low tier, so runs keep pace.
  if(process.env.SMALL&&width===1920){width=1280;height=720;hash+='&quality=low';}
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
  if(extra)await page.addInitScript(extra);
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
  // Settings and its pages, by keys, pad and touch.
  async pages(){
    const g=await open('pages');
    await g.page.click('#trial-open');await g.shot('main');
    for(const pg of ['driving','controls','access']){
      await g.page.click(`[data-page=${pg}]`);await g.shot(pg);
      await g.key('Escape');
    }
    await g.shot('back-focus');
    // Pad: down to Controls and in with A, then B back.
    await g.page.evaluate(()=>{window.padOn=true;});
    for(let i=0;i<7;i++)await g.btn(13);
    await g.shot('pad-focus');await g.btn(0);await g.shot('pad-controls');await g.btn(1);await g.shot('pad-back');
    await g.context.close();
    const t=await open('pages-phone',{width:390,height:844,touch:true});
    await t.page.tap('#trial-open');await t.shot('main');
    await t.page.tap('[data-page=controls]');await t.shot('controls');
    await t.context.close();
    const l=await open('pages-laptop',{width:1366,height:768});
    await l.page.click('#trial-open');await l.shot('main');await l.page.click('[data-page=controls]');await l.shot('controls');
    await l.context.close();
  },
  // Rebound keys: gas on I, steer on J L; W does nothing while driving; menus keep Enter.
  async bindings(){
    const store={'vouliagmeni.bindings.v1':{keys:{gas:['KeyI','ArrowUp'],left:['KeyJ','ArrowLeft'],right:['KeyL','ArrowRight']}}};
    const g=await open('bindings',{store});
    await g.page.click('#trial-open');await g.page.click('[data-page=controls]');await g.page.click('#trial-controls');await g.shot('keys');
    await g.key('Escape');await g.key('Escape');await g.key('Escape');
    await g.key('Enter');await g.until(()=>document.body.dataset.trial==='running');
    await g.page.keyboard.down('KeyW');await g.page.waitForTimeout(1500);await g.page.keyboard.up('KeyW');
    const w=await g.state();
    await g.page.keyboard.down('KeyI');await g.page.waitForTimeout(1500);
    await g.page.keyboard.down('KeyJ');await g.page.waitForTimeout(500);
    const i=await g.page.evaluate(()=>({speed:__debug.drive.speed,steer:__debug.drive.steerInput}));
    await g.page.keyboard.up('KeyJ');await g.page.keyboard.up('KeyI');
    console.log('W gives',w.speed,'m/s; I gives',i.speed.toFixed(1),'m/s, J steers',i.steer.toFixed(2));
    if(!(w.speed<.5&&i.speed>3&&i.steer<0))errors.push('bindings: rebound keys did not drive as expected');
    await g.shot('rescue',200);
    await g.context.close();
  },
  // Accessibility: colour-blind HUD, large HUD, high contrast, reduced motion; throttle toggle.
  async access(){
    const g=await open('access',{store:{'vouliagmeni.settings.v1':{palette:'cb',hud:1.3,contrast:true,shake:.5,throttle:'toggle'},'vouliagmeni.lesson.v1':'1'}});
    await g.page.click('#trial-open');await g.page.click('[data-page=access]');await g.shot('page');
    await g.key('Escape');await g.key('Escape');
    await g.key('Enter');await g.until(()=>document.body.dataset.trial==='running');
    await g.key('KeyW',60);await g.page.waitForTimeout(2500);
    const latched=await g.state();
    await g.shot('hud',0);
    await g.key('KeyS',60);await g.page.waitForTimeout(2500);
    const released=await g.state();
    console.log('toggle: tap W ->',latched.speed,'m/s; tap S ->',released.speed);
    if(!(latched.speed>8&&released.speed<latched.speed-3))errors.push('access: throttle toggle did not latch and release');
    await g.context.close();
  },
  // Controls build c (#controls=c): the drawn device. Keyboard, Xbox and
  // PlayStation pads, listening, swap, refusal, defaults, a synthetic wheel.
  async controlsc(){
    const wheelInit=()=>{
      window.wheelPad={connected:true,mapping:'',index:1,id:'Synthetic Racing Wheel (Vendor: 046d Product: c24f)',axes:[0,1,1,0,0,0],
        buttons:Array.from({length:12},()=>({pressed:false,touched:false,value:0})),timestamp:0};
      window.wheelOn=false;
      const prev=navigator.getGamepads.bind(navigator);
      navigator.getGamepads=()=>{const l=[...prev()];if(window.wheelOn)l.push(window.wheelPad);return l;};
    };
    const go=async g=>{await g.page.click('#trial-open');await g.page.click('[data-page=controls]');await g.page.click('#trial-controls');};
    const k=await open('cc-keys',{hash:'&controls=c'});
    await go(k);await k.shot('keys');
    await k.key('ArrowDown');await k.shot('brake-focus');
    await k.key('Enter');await k.shot('listen');
    await k.key('KeyW');await k.shot('swap',250);
    await k.key('ArrowDown');await k.key('Enter');await k.key('KeyM');await k.shot('refuse',250);
    await k.key('Escape');
    await k.key('ArrowRight');await k.key('Enter');await k.key('Numpad8');await k.shot('offboard',250);
    for(let i=0;i<8;i++)await k.key('ArrowDown',40);
    await k.shot('reset-focus');await k.key('Enter');await k.shot('defaults',250);
    const kb=await k.page.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('vouliagmeni.bindings.v1')).keys.brake));
    console.log('brake keys after defaults',kb);
    await k.context.close();
    const x=await open('cc-xbox',{hash:'&controls=c',store:{'vouliagmeni.settings.v1':{padReady:true}}});
    await x.page.evaluate(()=>{window.padOn=true;});
    await go(x);await x.btn(5);await x.shot('pad');
    await x.btn(0);await x.shot('listen');
    await x.btn(3);await x.shot('swap',300);
    await x.btn(13);await x.btn(0);await x.btn(13);await x.shot('refuse',300);
    await x.btn(9);await x.shot('cancel',300);
    await x.context.close();
    const ps=await open('cc-ps',{hash:'&controls=c',pad:'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',store:{'vouliagmeni.settings.v1':{padReady:true}}});
    await ps.page.evaluate(()=>{window.padOn=true;});
    await go(ps);await ps.btn(5);await ps.btn(13);await ps.btn(13);await ps.shot('pad');
    await ps.context.close();
    const w=await open('cc-wheel',{hash:'&controls=c',extra:wheelInit});
    await go(w);await w.key('ArrowUp');await w.key('ArrowRight');await w.key('ArrowRight');await w.shot('none');
    await w.page.evaluate(()=>{window.wheelOn=true;});await w.page.waitForTimeout(300);
    await w.key('ArrowDown');await w.shot('found');
    await w.key('Enter');await w.shot('cal-centre',600);
    await w.page.waitForTimeout(1800);
    await w.page.evaluate(()=>{window.wheelPad.axes[0]=-.9;});await w.shot('cal-steer',400);
    await w.page.evaluate(()=>{window.wheelPad.axes[0]=.95;});await w.page.waitForTimeout(300);
    await w.page.evaluate(()=>{window.wheelPad.axes[0]=0;});await w.page.waitForTimeout(1000);
    await w.page.evaluate(()=>{window.wheelPad.axes[1]=-.3;});await w.shot('cal-gas',300);
    await w.page.evaluate(()=>{window.wheelPad.axes[1]=-1;});await w.page.waitForTimeout(300);
    await w.page.evaluate(()=>{window.wheelPad.axes[1]=1;});await w.page.waitForTimeout(1000);
    await w.page.evaluate(()=>{window.wheelPad.axes[2]=-.2;});await w.shot('cal-brake',300);
    await w.page.evaluate(()=>{window.wheelPad.axes[2]=-1;});await w.page.waitForTimeout(300);
    await w.page.evaluate(()=>{window.wheelPad.axes[2]=1;});await w.page.waitForTimeout(1200);
    await w.page.evaluate(()=>{window.wheelPad.axes[0]=.3;window.wheelPad.axes[1]=-.1;});await w.shot('live',400);
    await w.key('ArrowDown');await w.key('ArrowDown');await w.key('ArrowDown');await w.key('ArrowRight');await w.key('ArrowRight');await w.shot('settings',300);
    console.log('wheel profile',await w.page.evaluate(()=>localStorage.getItem('vouliagmeni.wheel.v1')));
    await w.context.close();
    const l=await open('cc-laptop',{width:1366,height:768,hash:'&controls=c'});
    await go(l);await l.shot('keys');await l.key('Enter');await l.shot('listen');
    await l.context.close();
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
