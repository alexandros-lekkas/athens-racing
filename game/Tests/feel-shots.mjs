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
  // A busy PC trips the low-FPS offer, which pauses solo runs: decline it and resume.
  setInterval(()=>{
    const ask=document.querySelector('#trial-ask');
    if(ask&&!ask.closest('[hidden]')&&/FPS/.test(ask.textContent)){
      document.querySelector('#trial-cancel')?.click();
      setTimeout(()=>{if(document.body.dataset.trial==='paused')document.querySelector('#trial-resume')?.click();},200);
    }
  },300);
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
async function open(name,{width=1920,height=1080,touch=false,hash='',store={},pad=null,video=null}={}){
  // SMALL=1 (software rendering on the shared server): 1280x720 and the low tier, so runs keep pace.
  if(process.env.SMALL&&width===1920){width=1280;height=720;hash+='&quality=low';}
  const opened=Date.now();
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:touch?2:1,hasTouch:touch,isMobile:touch,...(video?{recordVideo:{dir:video,size:{width,height}}}:{}),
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
  return {page,context,shot,key,btn,state,until,opened};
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
    await g.page.click('[data-page=controls]');await g.page.click('#trial-controls');await g.shot('keys');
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
    await g.page.click('#trial-start');await g.until(()=>document.body.dataset.trial==='running');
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
  // Manual gearbox: shift light filling, flashing on the limiter, cockpit and chase.
  async gearbox(){
    const g=await open('gearbox',{store:{'vouliagmeni.settings.v1':{gearbox:'manual'},'vouliagmeni.lesson.v1':'1'}});
    await g.key('Enter');await g.until(()=>document.body.dataset.trial==='running');
    await g.page.keyboard.down('KeyW');
    await g.until(()=>__debug.drive.pose().rpm>6000,null,20000);await g.shot('cockpit-rising',0);
    await g.until(()=>__debug.drive.pose().limiter,null,20000);await g.shot('cockpit-limiter',0);
    const first=await g.page.evaluate(()=>{const p=__debug.drive.pose();return {gear:p.gear,label:p.gearLabel,rpm:p.rpm,lights:p.shiftLights};});
    await g.key('KeyC');await g.shot('chase-limiter',100);
    await g.key('KeyE');await g.page.waitForTimeout(800);
    const second=await g.page.evaluate(()=>{const p=__debug.drive.pose();return {gear:p.gear,label:p.gearLabel,rpm:p.rpm};});
    await g.shot('chase-second',0);
    await g.page.keyboard.up('KeyW');
    console.log('manual',JSON.stringify(first),'->',JSON.stringify(second));
    if(!(first.gear===1&&first.label==='M1'&&second.gear===2))errors.push('gearbox: manual did not hold first and shift on E');
    await g.context.close();
  },
  // Automatic braking: throttle held through the opening stretch, steering by the bot.
  async assists(){
    const peak=async autobrake=>{
      const g=await open('assists-'+(autobrake?'on':'off'),{store:{'vouliagmeni.settings.v1':{autobrake,line:'on'},'vouliagmeni.lesson.v1':'1'}});
      await g.page.click('#trial-start');await g.until(()=>document.body.dataset.trial==='running');
      await g.page.evaluate(()=>{window.bot.start('pad',99);});
      let worst=0;
      for(let i=0;i<120;i++){
        await g.page.waitForTimeout(500);
        const st=await g.page.evaluate(()=>({s:__debug.drive.s-241,v:__debug.drive.speed,hits:__debug.drive.hits??0,brake:__debug.game?.aids?.braking??0}));
        if(st.s>1150&&st.s<1300)worst=Math.max(worst,st.v);
        if(i===24||(st.brake>0&&!g.braked)){g.braked=st.brake>0;await g.shot('t'+i,0);}
        if(st.s>1450){console.log('autobrake',autobrake,'peak in the R41 bend',worst.toFixed(1),'m/s, hits',st.hits);break;}
      }
      await g.page.evaluate(()=>window.bot.stop());
      await g.context.close();
      return worst;
    };
    const off=await peak(false),on=await peak(true);
    if(!(on>0&&on<off-3))errors.push('assists: auto brake did not slow the car for the R41 bend ('+on+' vs '+off+')');
  },
  // The same naive player for every lesson build (LESSONS=a,b,c): gas, follows
  // the lane, pauses at 500 m, brakes hard at 1030 m, recovers at 1300 m, drives on.
  async lessonjudge(){
    const PADS={xbox:'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',ps:'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'};
    for(const v of (process.env.LESSONS||'a,b,c').split(','))for(const mode of (process.env.MODES||'keys,xbox,touch,ps,laptop').split(',')){
      const touch=mode==='touch',pad=PADS[mode],drive=pad?'pad':'keys',short=mode==='ps'||mode==='laptop';
      const g=await open(`L${v}-${mode}`,{hash:'&lesson='+v,touch,width:touch?844:mode==='laptop'?1366:1920,height:touch?390:mode==='laptop'?768:1080,pad,
        store:pad?{'vouliagmeni.settings.v1':{padReady:true}}:{}});
      const at=m=>g.until(m=>__debug.drive.s-241>=m||!document.querySelector('#trial').hasAttribute('data-lesson'),m,120000).catch(()=>console.log(v,mode,'never reached',m));
      const lessonOn=()=>g.page.evaluate(()=>document.querySelector('#trial').hasAttribute('data-lesson'));
      if(pad){await g.btn(0);await g.btn(0);}else if(touch)await g.page.tap('#trial-start');else await g.key('Enter');
      await g.shot('count',400);
      await g.until(()=>document.body.dataset.trial==='running');
      await g.shot('grid',1200);
      if(pad)await g.page.evaluate(()=>window.press(7,.7));else await g.page.keyboard.down('KeyW');
      await g.shot('gas',300);
      if(pad)await g.page.evaluate(()=>window.press(7,0));else await g.page.keyboard.up('KeyW');
      await g.page.evaluate(([m])=>window.bot.start(m,18),[drive]);
      await at(40);await g.shot('s40',0);
      if(short){await at(300);await g.shot('s300',0);await g.context.close();continue;}
      await at(250);await g.shot('s250',0);
      await at(500);await g.shot('s500',0);
      if(touch)await g.page.tap('#touch-drive [data-control=pause]');else if(pad)await g.btn(9);else await g.key('Escape');
      await g.shot('paused',500);
      if(touch)await g.page.tap('#trial-resume');else if(pad)await g.btn(9);else await g.key('Escape');
      await g.shot('resumed',300);
      await g.page.evaluate(()=>{window.bot.speed=24;});
      for(const m of [800,950])if(await lessonOn()){await at(m);await g.shot('s'+m,0);}
      await at(1030);await g.shot('s1030',0);
      await g.page.evaluate(()=>window.bot.stop());
      if(pad)await g.page.evaluate(()=>window.press(6,1));else await g.page.keyboard.down('KeyS');
      await g.shot('braking',300);
      await g.until(()=>__debug.drive.speed<11,null,15000).catch(()=>{});
      await g.shot('braked',0);
      if(pad)await g.page.evaluate(()=>window.press(6,0));else await g.page.keyboard.up('KeyS');
      await g.page.evaluate(([m])=>window.bot.start(m,14),[drive]);
      await at(1300);await g.shot('s1300',0);
      if(touch)await g.page.tap('#touch-drive [data-control=recover]');
      else if(pad){await g.page.evaluate(()=>window.press(11,1));await g.shot('r3',400);await g.page.waitForTimeout(500);await g.page.evaluate(()=>window.press(11,0));}
      else await g.key('Backspace');
      await g.shot('recovered',300);
      for(const m of [1500,1750,2000]){if(!await lessonOn())break;await at(m);await g.shot('s'+m,0);}
      await g.shot('end',1500);
      console.log(v,mode,'end',JSON.stringify(await g.state()),'done',await g.page.evaluate(()=>localStorage.getItem('vouliagmeni.lesson.v1')),'still lesson',await lessonOn());
      await g.page.evaluate(()=>window.bot.stop());
      await g.context.close();
    }
  },
  // Every racing line build (LINEVIEWS=a,b,c) on the same drive: the bot at
  // 22 m/s, then 33 m/s at the R41 approach (braking cue), into the bend at 19,
  // chase and cockpit, day (golden and dusk in the bend) and night.
  async linejudge(){
    for(const v of (process.env.LINEVIEWS||'a,b,c').split(','))for(const light of ['day','night']){
      const g=await open(`line${v}-${light}`,{hash:'&lineview='+v,store:{'vouliagmeni.settings.v1':{line:'on',light},'vouliagmeni.lesson.v1':'1'}});
      await g.page.click('#trial-start');
      await g.shot('countdown',1500);
      await g.until(()=>document.body.dataset.trial==='running');
      await g.page.evaluate(()=>window.bot.start('pad',22));
      const at=async(s,label)=>{await g.until(s=>__debug.drive.s-241>=s,s,120000).catch(()=>console.log(v,light,'never reached',s));await g.shot(label,0);};
      await at(700,'r22-cockpit');
      await g.page.evaluate(()=>{window.bot.speed=33;});
      await at(1150,'straight-cockpit');
      await g.key('KeyC');await at(1210,'straight-chase');
      await at(1290,'brake-chase');
      await g.key('KeyC');await at(1330,'brake-cockpit');
      await g.page.evaluate(()=>{window.bot.speed=19;});
      await at(1400,'bend-cockpit');
      await g.key('KeyC');await at(1430,'bend-chase');
      if(light==='day'){
        await g.page.evaluate(()=>__debug.game.light('golden'));await at(1470,'golden-chase');
        await g.page.evaluate(()=>__debug.game.light('dusk'));await at(1510,'dusk-chase');
        await g.key('KeyC');await at(1550,'dusk-cockpit');
      }
      await g.page.evaluate(()=>window.bot.stop());
      await g.context.close();
    }
  },
  // Showcase for the owner: per feature 1-3 JPEGs and a 15-18 s video at
  // 1280x720 on High, trimmed with Playwright's own ffmpeg (SHOWCASE dir).
  async showcase(){
    const dir='.scratch/feel/showcase',raw=dir+'/raw';mkdirSync(raw,{recursive:true});
    const {readdirSync,existsSync:has,renameSync}=await import('node:fs');
    const {execFileSync}=await import('node:child_process');
    const roots=[process.env.PLAYWRIGHT_BROWSERS_PATH,process.env.LOCALAPPDATA&&process.env.LOCALAPPDATA+'/ms-playwright'].filter(Boolean);
    let ffmpeg=null;
    for(const r of roots)if(has(r))for(const d of readdirSync(r))if(d.startsWith('ffmpeg')){const f=`${r}/${d}/ffmpeg-win64.exe`;if(has(f))ffmpeg=f;}
    console.log('ffmpeg',ffmpeg);
    const feature=async(name,options,run,length=17)=>{
      // FEATURES=racing-line,... limits the run (names match the file names).
      if(process.env.FEATURES&&!process.env.FEATURES.split(',').some(f=>name.startsWith(f)))return;
      const g=await open('sc-'+name,{width:1280,height:720,hash:'&quality=high',video:raw,...options,store:{'vouliagmeni.lesson.v1':'1',...options.store}});
      let begin=(Date.now()-g.opened)/1000;
      g.mark=()=>{begin=(Date.now()-g.opened)/1000;};
      const shoot=async(n,d=300)=>{await g.page.waitForTimeout(d);await g.page.screenshot({path:`${dir}/${name}-${n}.jpg`,quality:86});console.log('showcase',name,n);};
      try{await run(g,shoot);}catch(e){errors.push('showcase '+name+': '+e.message.split('\n')[0]);}
      const video=g.page.video();await g.context.close();
      const src=await video.path(),dst=`${dir}/${name}.webm`;
      if(ffmpeg)try{execFileSync(ffmpeg,['-y','-ss',String(Math.max(0,begin)),'-i',src,'-t',String(length),'-c:v','vp8','-b:v','2500k','-deadline','realtime','-speed','6','-an',dst],{stdio:'ignore'});}catch(e){errors.push('trim '+name+': '+e.message.split('\n')[0]);renameSync(src,dst);}
      else renameSync(src,dst);
    };
    // The racing line (owner's priority): chase view, actually driving, day and night:
    // a straight at 30 m/s, the braking zone before the tight bend, through the bend.
    for(const light of ['day','night'])await feature(light==='day'?'racing-line':'racing-line-night',{store:{'vouliagmeni.settings.v1':{line:'on',light}},hash:'&quality=high&chase'},async(g,shoot)=>{
      await g.page.click('#trial-start');await g.until(()=>document.body.dataset.trial==='running');
      await g.page.evaluate(()=>window.bot.start('pad',26));
      const at=m=>g.until(m=>__debug.drive.s-241>=m,m,120000);
      await at(860);g.mark();
      await g.page.evaluate(()=>{window.bot.speed=31;});
      await at(1000);const st=await g.state();console.log('line',light,JSON.stringify(st),JSON.stringify(await g.page.evaluate(()=>window.__debug.racingLineA)));
      if(st.trial!=='running')errors.push('racing line: not running at 1000 m');
      await shoot(light==='day'?1:'night-1',0);
      await at(1110);await shoot(light==='day'?2:'night-2',0);
      await g.page.evaluate(()=>{window.bot.speed=17;});
      await at(1200);await shoot(light==='day'?3:'night-3',0);
      await g.page.waitForTimeout(4000);await g.page.evaluate(()=>window.bot.stop());
    },16);
    // The first-run lesson, from the grid: gas, steer.
    await feature('lesson',{hash:'&quality=high&lesson',store:{'vouliagmeni.lesson.v1':''}},async(g,shoot)=>{
      await g.page.evaluate(()=>localStorage.removeItem('vouliagmeni.lesson.v1'));
      await g.page.click('#trial-start');await g.until(()=>document.body.dataset.trial==='running');
      await shoot(1,600);
      await g.page.keyboard.down('KeyW');await g.page.waitForTimeout(2500);await shoot(2,0);await g.page.keyboard.up('KeyW');
      await g.page.evaluate(()=>window.bot.start('keys',16));await g.page.waitForTimeout(6000);await shoot(3,0);
      await g.page.waitForTimeout(5000);await g.page.evaluate(()=>window.bot.stop());
    });
    // Settings pages: main, Driving, Controls, Accessibility.
    await feature('settings',{},async(g,shoot)=>{
      await g.page.click('#trial-open');await g.page.mouse.move(2,2);await shoot(1,800);
      for(const [i,pg] of ['driving','controls','access'].entries()){await g.page.click(`[data-page=${pg}]`);await g.page.mouse.move(2,2);await g.page.waitForTimeout(1500);if(i<2)await shoot(i+2,0);for(let k=0;k<3;k++)await g.key('ArrowDown');await g.page.waitForTimeout(1200);await g.key('Escape');await g.page.waitForTimeout(600);}
    });
    // Rebinding on the keyboard and the controller.
    await feature('rebind',{store:{'vouliagmeni.settings.v1':{padReady:true}}},async(g,shoot)=>{
      await g.page.click('#trial-open');await g.page.click('[data-page=controls]');await g.page.click('#trial-controls');await g.page.mouse.move(2,2);
      await shoot(1,900);await g.key('Enter');await shoot(2,400);await g.key('KeyS');await shoot(3,600);
      await g.page.waitForTimeout(1500);await g.page.evaluate(()=>{window.padOn=true;});await g.btn(5);await g.page.waitForTimeout(1200);await g.btn(0);await g.page.waitForTimeout(900);await g.btn(3);await g.page.waitForTimeout(2500);
    });
    // Manual gearbox: the shift light filling and flashing on the limiter, cockpit then chase.
    await feature('gearbox',{store:{'vouliagmeni.settings.v1':{gearbox:'manual'}}},async(g,shoot)=>{
      await g.page.click('#trial-start');await g.until(()=>document.body.dataset.trial==='running');
      await g.page.keyboard.down('KeyW');
      await g.until(()=>__debug.drive.pose().rpm>6200,null,20000);await shoot(1,0);
      await g.until(()=>__debug.drive.pose().limiter,null,20000);await g.page.waitForTimeout(800);await shoot(2,0);
      await g.key('KeyE');await g.page.waitForTimeout(2500);await g.key('KeyC');await g.until(()=>__debug.drive.pose().rpm>6300,null,20000).catch(()=>{});await shoot(3,0);
      await g.key('KeyE');await g.page.waitForTimeout(4000);await g.page.keyboard.up('KeyW');
    });
    // Accessibility: colour-blind HUD, 130 % HUD, high contrast, while driving.
    await feature('accessibility',{store:{'vouliagmeni.settings.v1':{palette:'cb',hud:1.3,contrast:true}},hash:'&quality=high&chase'},async(g,shoot)=>{
      await g.page.click('#trial-start');await g.until(()=>document.body.dataset.trial==='running');
      await g.page.evaluate(()=>window.bot.start('pad',20));await g.page.waitForTimeout(6000);await shoot(1,0);
      await g.page.waitForTimeout(6000);await shoot(2,0);await g.page.evaluate(()=>window.bot.stop());
    });
    // Auto brake: throttle held into the first tight bend, the car brakes itself (chase view).
    await feature('autobrake',{store:{'vouliagmeni.settings.v1':{autobrake:true}},hash:'&quality=high&chase'},async(g,shoot)=>{
      await g.page.evaluate(()=>{__debug.drive.startS=1150;});
      await g.page.click('#trial-start');await g.until(()=>document.body.dataset.trial==='running');
      await g.page.evaluate(()=>window.bot.start('pad',99));
      await g.until(()=>(__debug.game.aids?.braking??0)>0,null,40000).catch(()=>{});await shoot(1,0);
      await g.page.waitForTimeout(2500);await shoot(2,0);await g.page.waitForTimeout(6000);await g.page.evaluate(()=>window.bot.stop());
    });
  },
  // Racing line diagnosis: is the setting on, the mesh drawn near the car, and
  // does the road ahead change colour with the line on versus hidden?
  async linediag(){
   for(const v of ['lift','nodepth']){
    const g=await open('linediag-'+v,{width:1280,height:720,hash:'&quality=high&chase'+(v==='lift'?'&linelift=0.3':'&linedepth=0'),store:{'vouliagmeni.settings.v1':{line:'on',light:'day'},'vouliagmeni.lesson.v1':'1'}});
    await g.page.click('#trial-start');await g.until(()=>document.body.dataset.trial==='running');
    await g.page.evaluate(()=>window.bot.start('pad',20));
    await g.until(()=>__debug.drive.s-241>=500,null,120000);
    await g.page.evaluate(()=>window.bot.stop());
    await g.page.waitForTimeout(2500);
    const info=await g.page.evaluate(()=>{
      const sc=__debug.scene,cam=__debug.camera,m=sc.getObjectByName('Racing line');
      const out={setting:JSON.parse(localStorage.getItem('vouliagmeni.settings.v1')).line,debug:window.__debug.racingLineA,found:!!m,state:document.body.dataset.trial};
      if(!m)return out;
      const T=m.geometry;T.computeBoundingBox();const b=T.boundingBox;
      Object.assign(out,{parent:m.parent?.type,inScene:!!sc.getObjectById(m.id),visible:m.visible,matVisible:m.material.visible,opacity:m.material.opacity,
        transparent:m.material.transparent,depthTest:m.material.depthTest,draw:T.drawRange,count:T.attributes.position.count,layers:m.layers.mask,camLayers:cam.layers.mask,
        box:[b.min.x,b.min.y,b.min.z,b.max.x,b.max.y,b.max.z].map(v=>+v.toFixed(1)),car:[cam.position.x,cam.position.y,cam.position.z].map(v=>+v.toFixed(1)),
        mat:m.material.type,renderOrder:m.renderOrder,frustumCulled:m.frustumCulled,
        first:[0,1,2,30,31,32].map(i=>+T.attributes.position.array[i].toFixed(2)),carPos:(()=>{const p=__debug.drive.pose();return [p.x,p.z,p.y].map(v=>+v.toFixed(2));})(),
        worldZ:+__debug.world.frame(__debug.drive.s+10,{}).z.toFixed(2),routeZ:+__debug.drive.at(__debug.drive.s+10).z.toFixed(2)});
      return out;
    });
    console.log('LINEDIAG',JSON.stringify(info));
    await g.page.screenshot({path:`${out}/linediag-${v}.jpg`,quality:90});
    const pix=async()=>g.page.evaluate(()=>{const c=document.querySelector('body>canvas')??document.querySelector('canvas');const w=c.width,h=c.height;
      const t=document.createElement('canvas');t.width=w;t.height=h;const x=t.getContext('2d');x.drawImage(c,0,0);
      const d=x.getImageData(Math.round(w*.3),Math.round(h*.55),Math.round(w*.4),Math.round(h*.25)).data;let sum=0;for(let i=0;i<d.length;i+=4)sum+=d[i]+d[i+1]+d[i+2];return sum/(d.length/4);});
    const on=await pix();
    await g.page.evaluate(()=>{const m=__debug.scene.getObjectByName('Racing line');m.layers.set(31);});
    await g.page.waitForTimeout(400);
    const off=await pix();
    console.log('LINEDIAG pixels road-ahead mean rgb sum: on',on.toFixed(1),'hidden',off.toFixed(1));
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
