// From game/ after npm run build: node Tests/shots-hud.mjs [round]
// Draw the real run at 8 fps. Only the offline peer and ghost samples are
// fixtures. Freeze the scene while comparing controls and measuring fades.
import {measure} from './ui-metrics.mjs';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const out=path.resolve('.scratch/interface-shots/hud-'+(process.argv[2]||'r1'));
mkdirSync(out,{recursive:true});
const url=pathToFileURL(path.resolve('dist/index.html')).href+'#debug&chase&quality=medium';
const browser=await chromium.launch({args:process.platform==='win32'?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[],metrics={};
const selectors=['#trial-top','#trial-clock','#trial-gap','#trial-banner','#trial-pen','#trial-lights','#trial-help','#trial-help kbd',
  '#race-place','#race-place span','#peer-gap','#trial-map','#trial-rescue','#trial-pausebtn','aside','#gear','aside b','#unit',
  '#touch-drive [data-control=pause]','#touch-drive [data-control=recover]','#trial-hold','#touch-drive .utility button'];
// Every plate should take its corner from --t-hr: one radius per viewport.
const plates=['#trial-top','#trial-gap','#trial-banner','#trial-pen','#trial-hold','#race-place','#peer-gap','#trial-map','#trial-rescue','#trial-pausebtn','aside','#touch-drive .utility button'];

async function capture(touch,light,race){
  const viewport=touch?{width:844,height:390}:light==='day'?{width:1366,height:768}:{width:1920,height:1080};
  const context=await browser.newContext({viewport,deviceScaleFactor:1,hasTouch:touch,isMobile:touch,
    ...(touch?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
  await context.addInitScript(light=>{
    localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({light,quality:'medium',padReady:true}));
    localStorage.setItem('vouliagmeni.lomvarda.v1.10307','[112.4,226.9,341.2]');
    localStorage.setItem('vouliagmeni.splits.v1.10307','[84.9,171.6,240.8,341.2]');
    localStorage.setItem('vouliagmeni.sectors.v2.10307','[84.1,86.0,69.2,100.4]');
    const raf=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=f=>setTimeout(function draw(){
      if(window.freezeHud)setTimeout(draw,125);else raf(f);
    },125);
  },light);
  const p=await context.newPage();
  p.setDefaultTimeout(180000);
  p.on('pageerror',err=>{console.error(err.message);errors.push(err.message);});
  const wait=ms=>p.waitForTimeout(ms);
  const freeze=async(on=true)=>{await p.evaluate(on=>{window.freezeHud=on;},on);await wait(on?180:450);};
  const shot=async(name,clip)=>{
    const {width,height}=p.viewportSize(),tag=width+'x'+height+'-'+light+'-'+name;
    metrics[tag]=await p.evaluate(selectors=>{
      const boxes={};
      for(const sel of selectors){
        const el=document.querySelector(sel);
        if(!el||!el.getClientRects().length)continue;
        const {x,y,width,height}=el.getBoundingClientRect(),s=getComputedStyle(el);
        if(s.visibility==='hidden'||+s.opacity===0)continue;
        boxes[sel]=[x,y,width,height,parseFloat(s.fontSize),+s.opacity,parseFloat(s.borderTopLeftRadius)||0].map(v=>+v.toFixed(2));
        if(s.backdropFilter!=='none')throw Error(sel+' has blur');
      }
      return boxes;
    },selectors);
    metrics[tag].ui=await measure(p,'#trial-hud');
    metrics[tag].radii=[...new Set(plates.filter(sel=>metrics[tag][sel]).map(sel=>metrics[tag][sel][6]))];
    if(!name.startsWith('count-'))assert.ok(metrics[tag]['#trial-clock'],tag+' lost the running HUD');
    if(name==='split')assert.ok(metrics[tag]['#trial-banner'],tag+' missing sector split');
    if(name==='penalty')assert.ok(metrics[tag]['#trial-pen'],tag+' missing charge');
    if(name.startsWith('race'))assert.ok(metrics[tag]['#race-place'],tag+' missing position');
    await p.screenshot({path:path.join(out,tag+'.jpg'),quality:87,clip});
    console.log('shot',tag);
  };
  const camera=async n=>{await p.evaluate(n=>game.mode(n),n);await wait(650);};
  const input=kind=>p.evaluate(kind=>{document.querySelector('#trial').dataset.input=kind;},kind);
  const cdp=await context.newCDPSession(p);
  const sequence=async(name,trigger,clip)=>{
    await cdp.send('Animation.enable');
    await cdp.send('Animation.setPlaybackRate',{playbackRate:.1});
    await trigger();
    for(let i=0;i<8;i++){await shot(name+'-'+i,clip);await wait(145);}
    await cdp.send('Animation.setPlaybackRate',{playbackRate:1});
  };
  console.log('open',viewport,light,race);
  await p.goto(url+(race?'&race=medium&field=5':''),{timeout:240000});
  await p.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:400000});
  await wait(1200);
  await p.evaluate(()=>document.querySelector('#trial-start').click());
  await p.waitForFunction(()=>document.querySelector('#trial-lights[data-n]:not(.off)'),null,{polling:80});
  await wait(210);
  if(!race){
    await shot('count-keys');
    if(!touch){await input('pad');await shot('count-pad');await input('keys');}
  }
  await p.waitForFunction(()=>document.body.dataset.trial==='running',null,{polling:40});
  if(!race&&light==='day')await shot('go');
  await p.keyboard.down('KeyW');
  await p.waitForFunction(()=>document.querySelector('#trial-help').hidden,null,{timeout:25000,polling:150});
  await p.keyboard.up('KeyW');
  await camera(0);
  if(race){
    await p.waitForSelector('#race-place:not(:empty)');
    await shot('race');
    // Put the player between two rivals for a two-sided interval.
    await p.evaluate(()=>{
      const [d,...cars]=__race.cars;
      d.s=cars[2].s+3;d.offset=d.laneAt(d.s);d.relativeYaw=0;d.speed=d.wheelSpeed=cars[2].speed;
    });
    await wait(650);await shot('race-pack');
    await camera(1);await shot('race-cockpit');
    await context.close();return;
  }
  await shot('chase');
  await camera(1);await shot('cockpit');
  if(!touch){
    await p.setViewportSize(light==='day'?{width:1920,height:1080}:{width:1366,height:768});
    await wait(800);await shot('cockpit');
    await camera(0);await shot('chase');
    await p.setViewportSize(viewport);await wait(700);
  }else await camera(0);
  await freeze();
  if(!touch&&light==='day'){
    const pause=p.locator('#trial-pausebtn');
    await p.mouse.move(5,5);await wait(250);
    await shot('pause-rest');
    await pause.hover();await wait(250);await shot('pause-hover');
    await p.mouse.down();await shot('pause-press');await p.mouse.move(5,5);await p.mouse.up();
    await pause.blur();
    await p.keyboard.press('Shift');await pause.focus();await wait(230);await shot('pause-focus');await pause.blur();
  }else if(touch){
    const {x,y,width,height}=await p.locator('#touch-drive [data-control=pause]').boundingBox();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
    await wait(240);await shot('pause-touch');
    await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  }
  await p.evaluate(()=>{
    const peer=document.querySelector('#peer-gap')||document.createElement('div');
    peer.id='peer-gap';peer.textContent='Alexandros  +124 m';document.querySelector('#trial-hud').append(peer);
  });
  await shot('peer');
  await p.evaluate(()=>{
    document.querySelector('#peer-gap').textContent='';
    document.querySelector('#trial-top').classList.remove('solo');
    const gap=document.querySelector('#trial-gap');gap.textContent='−0.8';gap.className='ahead';
  });
  await shot('ghost');
  await p.evaluate(light=>{
    const d=__debug.drive;
    d.s=__debug.game.gates[0]-5;d.offset=d.laneAt(d.s);d.relativeYaw=0;d.speed=d.wheelSpeed=30;d.clock=light==='day'?83.5:86.3;
  },light);
  await freeze(false);
  await p.waitForSelector('#trial-banner:not(.off)',{timeout:12000});
  await wait(200);await shot('split');
  if(!touch&&light==='day'){
    await sequence('charge',()=>p.keyboard.press('Backspace'),{x:440,y:0,width:710,height:188});
  }else await p.keyboard.press('Backspace');
  await wait(260);await shot('penalty');
  await p.evaluate(()=>{const d=__debug.drive;d.relativeYaw=Math.PI;d.speed=d.wheelSpeed=0;});
  await p.waitForSelector('#trial-rescue:not([hidden])',{timeout:18000});
  await freeze();
  await shot('recover');
  if(!touch){
    await input('pad');await shot('recover-pad');await input('keys');
    await p.keyboard.press('Shift');await p.focus('#trial-rescue');await wait(230);await shot('recover-focus');
  }
  await p.locator('#trial-rescue').click();
  await freeze(false);
  await p.waitForSelector('#trial-rescue',{state:'hidden',timeout:12000});
  await context.close();
}

// Unthrottled paired windows on the same moving Potato scene, separate
// from the 8 fps stills. Hide both instrument roots on alternate passes.
// Keep all game-side work running, isolating the cost of drawing the HUD.
async function timing(){
  const p=await browser.newPage({viewport:{width:1366,height:768}});
  p.setDefaultTimeout(180000);
  await p.goto(url.replace('medium','potato'));
  await p.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu');
  await p.evaluate(()=>document.querySelector('#trial-start').click());
  await p.waitForFunction(()=>document.body.dataset.trial==='running');
  await p.keyboard.down('w');
  await p.waitForFunction(()=>Number(document.querySelector('aside b').textContent)>5);
  await p.keyboard.up('w');
  const result=await p.evaluate(async()=>{
    game.mode(0);
    const off=document.createElement('style');
    off.textContent='#trial-hud,aside{display:none!important}';
    document.head.append(off);
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const d=__debug.drive,start=d.s;
    const run=async enabled=>{
      off.disabled=enabled;
      d.s=start;d.offset=d.laneAt(start);d.relativeYaw=0;d.speed=d.wheelSpeed=20;
      for(let i=0;i<30;i++)await frame();
      if(!!document.querySelector('aside').getClientRects().length!==enabled)throw Error('HUD visibility');
      const times=[];
      let prev=await frame();
      for(let i=0;i<120;i++){
        const next=await frame();
        times.push(next-prev);prev=next;
      }
      return times;
    };
    const results={on:[],off:[]};
    for(const enabled of [true,false,false,true,false,true,true,false]){
      results[enabled?'on':'off'].push(...await run(enabled));
    }
    return results;
  });
  const summary={};
  for(const [name,values] of Object.entries(result)){
    const times=values.slice().sort((a,b)=>a-b);
    summary[name]={frames:times.length,mean:times.reduce((a,b)=>a+b,0)/times.length,
      median:times[times.length/2],p95:times[Math.floor(times.length*.95)]};
  }
  console.log('Potato frame times in ms',summary);
  writeFileSync(path.join(out,'potato.json'),JSON.stringify({summary,result}));
  await p.close();
}

try{
  for(const args of [[false,'day',false],[true,'day',false],[false,'night',true],[true,'night',true],[false,'night',false],[true,'night',false]]){
    try{await capture(...args);}catch(e){console.error('capture failed',args,e);errors.push(e.message);}
    finally{
      for(const context of browser.contexts())await context.close();
      writeFileSync(path.join(out,'metrics.json'),JSON.stringify(metrics));
    }
  }
  await timing();
}finally{await browser.close();}
assert.deepEqual(errors,[]);
