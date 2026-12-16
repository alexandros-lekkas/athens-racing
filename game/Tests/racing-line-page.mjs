// Shared by Tests/racing-line.mjs and Tests/racing-line-shots.mjs: a real
// run of the built game in Chromium on the GPU (SOFT=1: SwiftShader), with a
// scripted driver and a reader for the main view's own pixels.
import {chromium} from 'playwright';

export const init=()=>{
  document.hasFocus=()=>true;
  // A busy PC trips the low-FPS offer, which pauses solo runs: decline it and resume.
  setInterval(()=>{
    const ask=document.querySelector('#trial-ask');
    if(ask&&!ask.closest('[hidden]')&&/FPS/.test(ask.textContent)){
      document.querySelector('#trial-cancel')?.click();
      setTimeout(()=>{if(document.body.dataset.trial==='paused')document.querySelector('#trial-resume')?.click();},200);
    }
  },300);
  for(const t of [window,document])t.addEventListener(t===window?'blur':'visibilitychange',e=>e.stopImmediatePropagation(),true);
  // A scripted driver on a synthetic pad: pure pursuit at `speed` m/s on the right-hand lane or the racing line.
  const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,id:'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',axes:[0,0,0,0],buttons,timestamp:0};
  window.padOn=false;
  const real=navigator.getGamepads?.bind(navigator);
  navigator.getGamepads=()=>window.padOn?[window.pad]:real?real():[];
  const press=(i,v)=>{const b=window.pad.buttons[i];b.pressed=v>.5;b.value=v;};
  window.bot={on:false,speed:20,path:'lane',beside:0,start(speed=20,path='lane',beside=0){Object.assign(this,{on:true,speed,path,beside});window.padOn=true;tick();},stop(){this.on=false;window.pad.axes[0]=0;press(7,0);press(6,0);}};
  function tick(){
    const b=window.bot;if(!b.on)return;requestAnimationFrame(tick);
    const d=window.__debug?.drive;if(!d||document.body.dataset.trial!=='running'||document.body.dataset.view!=='drive')return;
    // path 'line': on the racing line itself, as a player following it.
    const p=d.pose(),look=Math.max(9,p.speed*.9),t=d.at(p.s+look),line=b.path==='line'&&window.__debug.game?.aids?.line;
    const lane=line?line.at(p.s+look,{}).offset+b.beside:d.laneAt?.(p.s+look)??4;
    const err=Math.atan2(t.y+Math.cos(t.yaw)*lane-p.y,t.x-Math.sin(t.yaw)*lane-p.x)-p.yaw;
    const e=Math.atan2(Math.sin(err),Math.cos(err));
    const lock=Math.min(.55,Math.atan(12.5*2.47/(1+p.speed*p.speed)));
    window.pad.axes[0]=Math.max(-1,Math.min(1,Math.atan(2*2.47*Math.sin(e)/look)/lock));
    press(7,p.speed<b.speed-1?1:0);press(6,p.speed>b.speed+3?1:0);
  }
  // Read the main view's own pixels right after it is drawn (the canvas keeps
  // no buffer for a later read): the ribbon's middle, `ds` metres ahead.
  window.readLine=(ds,frames=8)=>new Promise(resolve=>{
    const {renderer,camera,scene}=window.__debug,gl=renderer.getContext(),V=camera.position.constructor;
    const render=renderer.render,out=[],px=new Uint8Array(4),v=new V();
    let left=frames;
    renderer.render=function(s,c){
      const r=render.apply(this,arguments);
      if(s===scene&&c===camera&&!this.getRenderTarget()){
        const W=gl.drawingBufferWidth,H=gl.drawingBufferHeight;
        for(const p of window.__debug.racingLineA.sample(ds)){
          if(!p)continue;
          v.set(p.x,p.y,p.z).project(camera);
          if(Math.abs(v.x)>.98||Math.abs(v.y)>.98||v.z>1)continue;
          const x=Math.round((v.x+1)/2*W),y=Math.round((v.y+1)/2*H);
          gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
          out.push({d:p.d,heat:+p.heat.toFixed(2),rgb:[px[0],px[1],px[2]]});
        }
        if(--left<=0){renderer.render=render;resolve(out);}
      }
      return r;
    };
  });
};

export async function launch(){
  const soft=process.env.SOFT==='1';
  return chromium.launch({args:soft?['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']:['--use-angle=gl','--ignore-gpu-blocklist']});
}

// Opens dist/index.html at the Medium preset with `store` in localStorage
// (seeded once per context, so a reload keeps what the page saved).
export async function openGame(browser,{store={},hash='',width=1280,height=720,errors=[]}={}){
  const context=await browser.newContext({viewport:{width,height}});
  const page=await context.newPage();page.setDefaultTimeout(180000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
  await page.addInitScript(store=>{
    if(sessionStorage.getItem('seeded'))return;
    for(const [k,v] of Object.entries(store))localStorage.setItem(k,typeof v==='string'?v:JSON.stringify(v));
    sessionStorage.setItem('seeded','1');
  },{'vouliagmeni.lesson.v1':'1',...store});
  await page.addInitScript(init);
  await page.goto('file://'+process.cwd()+'/dist/index.html#debug&quality=medium'+hash,{timeout:180000});
  await ready(page);
  return {context,page};
}
export async function ready(page){
  await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:180000});
  await page.waitForTimeout(1200);
}
// Start a run (optionally from route station `from`) and drive at `speed` m/s.
// beside: metres to the right of the racing line (path 'line').
export async function drive(page,speed,from,path='lane',beside=0){
  if(from!=null)await page.evaluate(s=>{__debug.drive.startS=s;},from);
  await page.click('#trial-start');
  await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:120000});
  await page.evaluate(([v,path,beside])=>window.bot.start(v,path,beside),[speed,path,beside]);
}
