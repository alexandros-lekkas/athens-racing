// node Tests/shots-settings.mjs <round> [page] on the PC, after npm run build.
// The scene runs at 8 fps for stills. Cost uses live High frames at 1080p.
import {chromium} from 'playwright';
import {measure as uiMetrics} from './ui-metrics.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const out=path.join('.scratch/interface-shots',process.argv[2]||'settings');
mkdirSync(out,{recursive:true});
const url=pathToFileURL(path.resolve(process.argv[3]||'dist/index.html')).href;
const browser=await chromium.launch({args:['--ignore-gpu-blocklist','--use-angle=gl']});
const errors=[],report={states:{}};

async function open(width,height,light,{live=false,setup=false}={}){
 const touch=width===844,quality=live?'high':'medium';
 const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,
  ...(touch?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
 await context.addInitScript(({quality,light,live,setup})=>{
  localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({light,quality,padReady:!setup}));
  if(!live){
   const raf=window.requestAnimationFrame.bind(window);
   window.requestAnimationFrame=f=>setTimeout(()=>raf(f),125);
  }
  const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
  window.pad={id:'Xbox 360 Controller (XInput STANDARD GAMEPAD)',index:0,connected:true,mapping:'standard',axes:[0,0,0,0],buttons,timestamp:0,vibrationActuator:null};
  navigator.getGamepads=()=>[window.pad,null,null,null];
 },{quality,light,live,setup});
 const page=await context.newPage();
 page.setDefaultTimeout(30000);
 page.on('pageerror',e=>{console.error('page error',e.message);errors.push(e.message);});
 await page.goto(url+'#debug&quality='+quality,{timeout:240000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:240000});
 await page.waitForTimeout(1400);
 if(setup)await pad(page,5);
 else await page.evaluate(()=>document.querySelector('#trial-open').click());
 await page.waitForFunction(()=>document.body.dataset.view==='settings');
 await page.waitForTimeout(650);
 return page;
}

async function pad(page,i){
 for(const pressed of [true,false]){
  await page.evaluate(([i,pressed])=>{
   window.pad.buttons[i]={pressed,touched:pressed,value:Number(pressed)};window.pad.timestamp++;
  },[i,pressed]);
  await page.waitForTimeout(275);
 }
}

async function shot(page,name,delay=260){
 if(delay)await page.waitForTimeout(delay);
 await page.screenshot({path:path.join(out,name+'.jpg'),quality:88});
 report.states[name]=await uiMetrics(page,'#trial-settings');
 console.log('shot',name);
}

async function measure(page,name){
 report[name]=await page.evaluate(()=>{
  const root=document.querySelector('#trial-settings'),cols=root.querySelector('.cols'),box=cols.getBoundingClientRect();
  const rect=el=>el.getBoundingClientRect(),round=n=>+n.toFixed(1),rows=[...root.querySelectorAll('.panel>.item')].filter(el=>el.getClientRects().length);
  const focus=document.activeElement.closest('.item'),overflow=[],outside=[],widths=[],gaps=[];
  for(const row of rows){
   const b=rect(row),id=row.dataset.id||row.id;
   if(b.bottom>box.bottom+1||b.top<box.top-1||b.right>box.right+1||b.left<box.left-1)outside.push(id);
   const control=row.querySelector('.opts,.value');
   if(control&&id!=='quality'){widths.push(round(rect(control).width));gaps.push(round(rect(control).left-rect(row.querySelector('.n')).right));}
   for(const el of row.querySelectorAll('.ctl,.seg i,.step b,.opts'))if(el.scrollWidth>el.clientWidth+1)overflow.push([id,el.className,el.scrollWidth-el.clientWidth]);
  }
  const hint=root.querySelector('.desc'),head=focus.closest('.panel').querySelector('.group-head');
  const prompts=rect(document.querySelector('#trial-prompts')),graphics=root.querySelector('[data-id=quality]');
  const first=root.querySelector('.panel'),style=getComputedStyle(first),marker=root.querySelector('.knob');
  return {focus:focus?.dataset.id||focus?.id,count:rows.length,icons:rows.filter(r=>r.querySelector('.id .ic')).length,
   overflow,outside,minGap:Math.min(...gaps),widths:[...new Set(widths)],heights:[...new Set(rows.filter(r=>r!==graphics).map(r=>round(rect(r).height)))],
   damageIcons:[...root.querySelectorAll('[data-id=damage] .seg svg')].map(el=>round(rect(el).width)),
   graphicsHeight:round(rect(graphics).height),options:graphics.querySelectorAll('.seg i').length,lesson:!!root.querySelector('[data-panel=controls] #trial-lesson:not([hidden])'),
   columns:[...root.querySelectorAll('.col')].map(c=>round(rect(c).height)),scroll:cols.scrollHeight-cols.clientHeight,
   marker:marker&&[round(rect(marker).width),round(rect(marker).height)],filter:style.backdropFilter,
   label:getComputedStyle(first.querySelector('.n')).fontSize,option:getComputedStyle(first.querySelector('.step b')).fontSize,
   control:round(rect(first.querySelector('.ctl')).height),
   chevrons:[...new Set([...root.querySelectorAll('.ar svg')].filter(el=>el.getClientRects().length).map(el=>round(rect(el).width)))],
   hintFits:head.contains(hint)&&rect(hint).height<=rect(head).height&&rect(hint).left>=rect(head.querySelector('h3')).right,promptGap:round(prompts.top-box.bottom),baseSpread:round(Math.max(...[...root.querySelectorAll('.col')].map(c=>rect(c).bottom))-Math.min(...[...root.querySelectorAll('.col')].map(c=>rect(c).bottom)))};
 });
 const m=report[name],touch=name.startsWith('844');
 console.log(name,JSON.stringify(m));
 if(m.overflow.length||m.minGap<0||m.heights.length>1||m.chevrons.length>1||m.icons!==m.count||m.filter==='none'||!m.hintFits||!m.lesson||m.options!==5||m.damageIcons.some(px=>px>0&&px<22)
    ||(!touch&&(m.scroll>1||m.outside.length||m.promptGap<0))||(touch&&m.control<44))
  errors.push('Grid geometry or styling: '+name);
}

async function fade(page,tag){
 const c=await page.context().newCDPSession(page);
 await c.send('Animation.enable');await c.send('Animation.setPlaybackRate',{playbackRate:.1});
 await page.keyboard.press('ArrowDown');
 const start=Date.now();
 for(let i=0;i<8;i++)await shot(page,tag+'-fade-'+i,Math.max(0,start+i*200-Date.now()));
 await c.send('Animation.setPlaybackRate',{playbackRate:1});await c.detach();
}

async function desktop(width,height,light,options={}){
 const p=await open(width,height,light,options);
 const tag=width+'x'+height+'-'+light,full=width===1366&&light==='day';
 if(options.setup){await shot(p,tag+'-controller');}
 else{
  if(full)await shot(p,tag+'-open');
  await p.keyboard.press('e');await p.keyboard.press('e');await p.keyboard.press('ArrowDown');
  const name=tag+'-settings';
  await shot(p,name);await measure(p,name);
  if(full){
   if(await p.locator('#trial-desc').textContent()!=='Impacts can dent the car and reduce power.')errors.push('Damage hint');
   await fade(p,tag);
   await pad(p,5);await shot(p,tag+'-pad');
   if(await p.locator('#trial-prompts .shoulders .cap:visible').count()!==2)errors.push('Bumper prompts');
   await p.locator('#trial-lesson').hover();await shot(p,tag+'-lesson');
   await p.locator('[data-id=padLabels] .next').hover();await shot(p,tag+'-hover');
   await p.mouse.down();await shot(p,tag+'-pressed');await p.mouse.up();
   await p.locator('[data-id=vibration] .hits i').nth(2).click();await shot(p,tag+'-slider');
   if(await p.locator('[data-id=vibration] .val').textContent()!=='50%')errors.push('Vibration step');
   await p.locator('#trial-target').fill('7:72');await p.keyboard.press('Enter');await shot(p,tag+'-invalid');
   await p.locator('#trial-target').fill('');await p.keyboard.press('Enter');
   await p.locator('[data-id=mute] .n').click();await shot(p,tag+'-muted');
   await p.keyboard.press('Escape');
   await p.evaluate(()=>{window.__debug.game.raceSetup={};document.querySelector('#trial-open').click();});
   await shot(p,tag+'-without-race');await measure(p,tag+'-without-race');
  }
 }
 await p.context().close();
}

async function phone(light){
 const p=await open(844,390,light),tag='844x390-'+light;
 await shot(p,tag+'-open');await measure(p,tag);
 const touch=await p.context().newCDPSession(p);
 const r=await p.locator('[data-id=resolution] .next').boundingBox();
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+r.height/2}]});
 await shot(p,tag+'-touch');
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await p.waitForTimeout(240);
 if(await p.locator('[data-id=resolution] .step b').textContent()!=='360p')errors.push('Touch step');
 for(const id of light==='day'?['access','driving','controls','race']:['controls']){
  await p.locator('[data-panel='+id+']').evaluate(el=>el.scrollIntoView({block:'start'}));
  await shot(p,tag+'-'+id);
 }
 await p.locator('#trial-back').tap();
 if(await p.evaluate(()=>document.body.dataset.view)!=='menu')errors.push('touch Back');
 await p.context().close();
}

async function cost(){
 const p=await open(1920,1080,'day',{live:true});
 const frames=()=>p.evaluate(()=>new Promise(done=>{
  const t=[];let last=performance.now();const end=last+4000;
  function sample(now){
   t.push(now-last);last=now;
   if(now<end)return requestAnimationFrame(sample);
   t.sort((a,b)=>a-b);done({median:+t[t.length>>1].toFixed(2),p95:+t[Math.floor(t.length*.95)].toFixed(2),n:t.length});
  }
  requestAnimationFrame(sample);
 }));
 const filter=await p.locator('#trial-settings .panel').first().evaluate(el=>getComputedStyle(el).backdropFilter);
 await p.waitForTimeout(1500);
 const withBlur=await frames();
 await p.addStyleTag({content:'*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}'});
 await p.waitForTimeout(800);
 const without=await frames();
 report.cost={filter,withBlur,without};
 console.log('cost',JSON.stringify(report.cost));
 await p.context().close();
}

try{
 await desktop(1366,768,'day');
 await desktop(1366,768,'night');
 for(const light of ['day','night'])await desktop(1920,1080,light);
 for(const light of ['day','night'])await phone(light);
 await desktop(1366,768,'day',{setup:true});
 await cost();
}finally{
 await browser.close();
 writeFileSync(path.join(out,'metrics.json'),JSON.stringify(report,null,1));
}
if(errors.length)throw new Error(errors.join('; '));
