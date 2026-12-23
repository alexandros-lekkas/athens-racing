// The replay screen, as television shows it: the picture, and the run's clock in
// the corner. A move, a tap or a key brings the transport over the foot of the
// picture: the timeline across it (sector lines, hits), under it play, the clock
// and, at the right, camera, speed, photo, hide and Back. It fades 2.5 s after the
// last input while playing; H (View on a pad) takes the clock away as well.
// Drives Tools/theatre.js's `replay` only; Tools/play.js does the camera.
import {formatTime} from './trial.js';
import {shareLink,api as ghostApi} from './ghost-link.js';

const IDLE=2.5,SEEK=5;
const RATE_TEXT={.25:'¼×',.5:'½×',1:'1×',2:'2×'};
const CAM_TEXT={auto:'Auto',chase:'Chase',cockpit:'Cockpit',trackside:'Trackside',drone:'Drone'};
const STROKE='fill="none" stroke="currentColor"';
// One 24-unit grid, as Tools/trial.js draws its icons.
const PATHS={
  play:'<path d="M5.5 2.5 21.5 12l-16 9.500z"/>',
  pause:'<path d="M4.500 3h5.500v18H4.500zM14 3h5.500v18H14z"/>',
  again:`<path d="M12.500 4.600a7.700 7.700 0 1 0 7.200 10.200" ${STROKE} stroke-width="3"/><path d="M11.600 0 18.600 4.600l-7 4.600z"/>`,
  hide:`<path d="M1.500 12S5.400 5.400 12 5.400 22.500 12 22.500 12 18.600 18.600 12 18.600 1.500 12 1.500 12z" ${STROKE} stroke-width="2.300"/><circle cx="12" cy="12" r="3.300"/><path d="M3.500 21.800 21.800 3.500" stroke="#0c1015" stroke-width="5"/><path d="M3.500 21.800 21.800 3.500" stroke="currentColor" stroke-width="2.400"/>`,
  auto:'<path fill-rule="evenodd" d="M1.400 5 20.300 1.300l1 5-18.900 3.700zM6.200 4.500l3 3.200 2.700-.5-3-3.200zM12.600 3.300l3 3.200 2.700-.5-3-3.200z"/><path d="M2.200 11h19.600v10.400H2.200z"/>',
  chase:'<path fill-rule="evenodd" d="M6.200 4.400h11.600l2.700 6.400H22v7.400h-2V21h-3.600v-2.800H7.600V21H4v-2.800H2v-7.400h1.500zM7.700 6.700l-1.700 4.100h12l-1.700-4.100zM4.300 12.900v2.200h3.400v-2.200zm12 0v2.200h3.400v-2.200z"/>',
  cockpit:`<circle cx="12" cy="12" r="9.200" ${STROKE} stroke-width="2.600"/><path d="M3 10.900c3.100-1.500 14.900-1.500 18 0v2.600h-6.600l-1.200 7.900h-2.400l-1.200-7.900H3z"/>`,
  trackside:'<path d="M2.500 3.500h12v8.300h-12zM15.700 6.300l5.800-3v9.300l-5.800-3z"/><path d="M7.600 11.800h2v3.300l4.900 6.100-1.600 1.300-3.300-4.100V23h-2v-4.600L4.300 22.500l-1.600-1.300 4.900-6.100z"/>',
  drone:`<path d="M9 9h6v6H9z"/><path d="M5.500 5.500 9.400 9.400M18.500 5.500l-3.900 3.900M5.500 18.500l3.900-3.900M18.500 18.500l-3.900-3.900" stroke="currentColor" stroke-width="2.400"/><g ${STROKE} stroke-width="2"><circle cx="5" cy="5" r="3.600"/><circle cx="19" cy="5" r="3.600"/><circle cx="5" cy="19" r="3.600"/><circle cx="19" cy="19" r="3.600"/></g>`,
};
const svg=(name,cls='ic')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
const P='#trial#trial#trial #trial-replay-screen',T='html[data-touch] '+P;
const NUM='font-family:var(--t-num);font-weight:var(--t-numw);font-style:normal;font-variant-numeric:tabular-nums;letter-spacing:0;text-transform:none';

const css=`
${P}{display:block;padding:0;overflow:hidden;background:none;--rx:var(--t-s6);--rb:var(--t-s5);--rh:4.4rem;--ri:2.4rem}
#trial:has(#trial-replay-screen:not([hidden])) #trial-prompts{display:none!important}
${P}[data-ui=receded]{cursor:none}
/* One shade under the transport, none while only the picture shows. */
${P} .rp-shade{position:absolute;left:0;right:0;bottom:0;width:auto;height:24rem;background:linear-gradient(transparent,rgba(0,0,0,.44) 45%,rgba(0,0,0,.82));transition:opacity .24s var(--t-ease);pointer-events:none}
${P} .rp-bar{position:absolute;box-sizing:border-box;left:var(--rx);right:var(--rx);bottom:var(--rb);width:auto;height:auto;display:block;font-size:var(--t-f4);line-height:1;color:var(--t-tx);transition:opacity .24s var(--t-ease)}
${P}:is([data-ui=receded],[data-ui=hidden]) :is(.rp-shade,.rp-bar){opacity:0;pointer-events:none}
/* The timeline: a thin rail with a tall target, moved by transforms only. */
${P} .rp-track{position:relative;display:block;height:3.2rem;cursor:pointer;touch-action:none}
${P} :is(.rp-rail,.rp-fill){position:absolute;left:0;right:0;top:50%;height:.4rem;margin-top:-.2rem}
${P} .rp-rail{background:rgba(255,255,255,.3)}
${P} .rp-fill{background:var(--t-red);transform-origin:0 50%;transform:scaleX(var(--p))}
${P} .rp-run{position:absolute;inset:0;transform:translateX(calc(var(--p)*100%));pointer-events:none}
${P} .rp-head{position:absolute;left:-.8rem;top:50%;width:1.6rem;height:1.6rem;margin-top:-.8rem;border-radius:50%;background:#fff}
${P} :is(.rp-sec,.rp-hit){position:absolute;top:50%;width:.3rem;height:1.2rem;margin:-.6rem 0 0 -.15rem;background:#fff}
${P} .rp-hit{height:.4rem;margin-top:-1.2rem;background:var(--t-bad)}
/* Under it: play and the clock left, the rest right. Plain icons and words. */
${P} .rp-row{display:flex;align-items:center;gap:var(--t-s2);height:var(--rh);margin:var(--t-s2) -1rem 0}
${P} .rp-bar .item{position:relative;box-sizing:border-box;flex:none;display:flex;align-items:center;justify-content:center;gap:var(--t-s2);width:auto;min-width:var(--rh);height:var(--rh);min-height:0;margin:0;padding:0 1rem;border:0;border-radius:var(--t-r);clip-path:none;
 background:none;box-shadow:none;color:var(--t-tx);text-shadow:none;cursor:pointer;font:700 var(--t-f4)/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-case);transition:background var(--t-d) var(--t-ease)}
${P} .rp-bar .item::before,${P} .rp-bar .item::after{content:none}
${P} .rp-bar .item .ic{display:block;width:var(--ri);height:var(--ri);color:inherit;filter:none}
${P} .rp-bar .item:hover{background:rgba(255,255,255,.16)}
${P}.kbnav .rp-bar .item:focus,${P} .rp-bar .item:active{background:var(--t-on);color:var(--t-onfg)}
${P} :is(.rp-pi,.rp-ci){display:grid;place-items:center}
${P} .rp-total{margin-right:auto;padding-left:calc(var(--clock) + 1rem);font-size:var(--t-f3);line-height:1;${NUM};color:var(--t-tx2)}
${P} .rp-cam .lab{display:block;min-width:9.6rem;text-align:left}
${P} .rp-rate .lab{display:block;min-width:2.8rem;text-align:center;font-size:var(--t-f3);${NUM}}
/* The clock is the one thing that stays: it steps from the transport's row into the corner. */
${P}{--clock:13.6rem}
${P} .rp-clock{position:absolute;box-sizing:border-box;left:calc(var(--rx) + var(--rh) + .4rem);bottom:var(--rb);width:var(--clock);height:var(--rh);display:flex;align-items:center;font-size:var(--t-f2);line-height:1;${NUM};color:#fff;text-shadow:0 0 .8rem rgba(0,0,0,.6);transition:transform .24s var(--t-ease),opacity .24s var(--t-ease);pointer-events:none}
${P}[data-ui=receded] .rp-clock{transform:translateX(calc(-1*var(--rh) - .4rem)) scale(1.35);transform-origin:0 100%}
${P}[data-ui=hidden] .rp-clock{opacity:0}
@media (prefers-reduced-motion:reduce){${P} :is(.rp-shade,.rp-bar,.rp-clock){transition:none}}
`;
// Phones: px. A tap on the picture shows or hides the transport, so no hide button; Back is where every screen has it.
const touchCss=`
${T}{touch-action:none;--rx:calc(18px + env(safe-area-inset-left));--rb:calc(10px + env(safe-area-inset-bottom));--rh:44px;--ri:22px;--clock:104px}
${T} .rp-shade{height:150px}
${T} .rp-bar{right:calc(18px + env(safe-area-inset-right))}
${T} .rp-track{height:36px}
${T} :is(.rp-rail,.rp-fill){height:4px;margin-top:-2px}
${T} .rp-head{left:-8px;width:16px;height:16px;margin-top:-8px}
${T} :is(.rp-sec,.rp-hit){width:3px;height:12px;margin:-6px 0 0 -1px}
${T} .rp-hit{height:4px;margin-top:-12px}
${T} .rp-row{margin:0 -10px;gap:4px}
${T} .rp-bar .item{min-width:48px;padding:0 10px}
${T} .rp-bar .item:hover:not(:active){background:none}
${T} .rp-cam .lab{min-width:82px}
${T} .rp-rate .lab{min-width:24px}
${T} .rp-hide{display:none}
${T} .rp-clock{left:calc(var(--rx) + 44px)}
${T}[data-ui=receded] .rp-clock{transform:translateX(-44px) scale(1.2)}
${T} #trial-rp-back{position:fixed;top:calc(10px + env(safe-area-inset-top));right:calc(18px + env(safe-area-inset-right));height:44px;min-width:88px;background:var(--t-tile)}
@media(orientation:portrait){${T} .rp-total{display:none}${T} .rp-cam{margin-left:auto}}
`;

export function replayScreen({trial,theatre}){
  const R=theatre.replay;
  const el=document.createElement('div');
  el.className='screen';el.id='trial-replay-screen';el.dataset.ui='on';
  el.innerHTML=`<div class="rp-shade"></div>
<div class="rp-bar">
 <div class="rp-track" id="trial-rp-track" role="slider" aria-label="Replay position" aria-valuemin="0">
  <div class="rp-rail"></div><div class="rp-fill"></div><div class="rp-marks"></div><div class="rp-run"><div class="rp-head"></div></div>
 </div>
 <div class="rp-row">
  <button class="item rp-play" id="trial-rp-play" aria-label="Play"><span class="rp-pi"></span></button>
  <span class="rp-total" id="trial-rp-total"></span>
  <button class="item rp-cam" id="trial-rp-cam" aria-keyshortcuts="C"><span class="rp-ci"></span><span class="lab"></span></button>
  <button class="item rp-rate" id="trial-rp-rate" aria-label="Speed" aria-keyshortcuts="S"><span class="lab"></span></button>
  <button class="item rp-ico" id="trial-rp-photo" aria-label="Photo mode" aria-keyshortcuts="P" hidden>${trial.icon('photo')}</button>
  <button class="item rp-ico rp-hide" id="trial-rp-hide" aria-label="Hide interface" aria-keyshortcuts="H">${svg('hide')}</button>
  <button class="item rp-ico" id="trial-rp-back" aria-label="Back"><span>Back</span></button>
 </div>
</div>
<div class="rp-clock" id="trial-rp-clock"></div>`;
  const style=document.createElement('style');
  style.textContent=css+(trial.touch?touchCss:'');
  document.head.append(style);
  const $=id=>el.querySelector('#trial-rp-'+id);
  const track=$('track'),clockEl=$('clock'),marks=el.querySelector('.rp-marks');

  // ---- Visibility: on, receded (playing, no input for a while), hidden (H) --
  let idle=0,hidden=false,away=false,scrubbing=false,over=false,drawn='';
  function ui(){
    const next=hidden?'hidden':away||R.playing&&!scrubbing&&!over&&idle>=IDLE?'receded':'on';
    if(el.dataset.ui!==next)el.dataset.ui=next;
  }
  function wake(){idle=0;away=false;ui();}
  function setHidden(v){hidden=v;idle=0;ui();}

  // ---- Commands -------------------------------------------------------------
  const photo=()=>{if(theatre.openPhoto){R.pause();theatre.openPhoto('replay');}};
  const seekBy=d=>R.seek(R.time+d);
  function close(){
    if(!R.active)return;
    stop();R.close();trial.leave();
  }
  $('play').onclick=()=>{wake();R.toggle();};
  $('cam').onclick=()=>{wake();R.cycleCamera(1);};
  $('rate').onclick=()=>{wake();R.cycleRate(1);};
  $('photo').onclick=photo;
  $('hide').onclick=()=>setHidden(true);
  $('back').onclick=close;

  // ---- Timeline: drag anywhere on the spine; the playhead follows at once ---
  let resume=false,pointer=null;
  const fraction=x=>{const r=track.getBoundingClientRect();return Math.max(0,Math.min(1,(x-r.left)/(r.width||1)));};
  track.addEventListener('pointerdown',e=>{
    if(e.button>0)return;
    e.preventDefault();e.stopPropagation();
    pointer=e.pointerId;track.setPointerCapture?.(e.pointerId);
    resume=R.playing;scrubbing=true;R.pause();
    R.seek(fraction(e.clientX)*R.duration);wake();
  });
  track.addEventListener('pointermove',e=>{if(e.pointerId===pointer){R.seek(fraction(e.clientX)*R.duration);idle=0;}});
  const release=e=>{
    if(e.pointerId!==pointer)return;
    pointer=null;scrubbing=false;
    if(resume&&R.time<R.duration-1e-3)R.play();
    wake();
  };
  track.addEventListener('pointerup',release);
  track.addEventListener('pointercancel',release);

  // ---- The picture: a tap shows or hides the controls; a click plays --------
  let down=null;
  el.addEventListener('pointerdown',e=>{if(e.target===el)down={x:e.clientX,y:e.clientY,type:e.pointerType};});
  el.addEventListener('pointerup',e=>{
    if(!down||e.target!==el)return;
    const tap=Math.hypot(e.clientX-down.x,e.clientY-down.y)<12,type=down.type;down=null;
    if(!tap)return;
    if(type==='touch'||trial.touch){idle=0;hidden=false;away=el.dataset.ui==='on';ui();}
    else if(el.dataset.ui!=='on')setHidden(false);
    else R.toggle();
  });
  const onMouse=e=>{if(e.pointerType==='touch')return;el.classList.remove('kbnav');if(!hidden)wake();};
  // The strap stays while the mouse rests on it.
  const bar=el.querySelector('.rp-bar');
  bar.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')over=true;});
  bar.addEventListener('pointerleave',()=>{over=false;idle=0;});

  // ---- Keyboard (Tools/trial.js hands every key here first) -----------------
  function keys(e){
    const c=e.code;
    if(c==='Tab'||c==='ArrowUp'||c==='ArrowDown'){el.classList.add('kbnav');wake();return false;}
    if(c!=='KeyH'&&!hidden)wake();
    if(c==='Space'){e.preventDefault();if(!e.repeat)R.toggle();return true;}
    if(c==='ArrowLeft'||c==='ArrowRight'){
      e.preventDefault();
      const d=c==='ArrowLeft'?-1:1;
      if(e.shiftKey&&!R.playing)R.step(d);else seekBy(d*SEEK);
      return true;
    }
    if(c==='Home'){e.preventDefault();R.seek(0);return true;}
    if(c==='End'){e.preventDefault();R.seek(R.duration);return true;}
    if(e.repeat&&['KeyC','KeyS','KeyP','KeyH'].includes(c))return true;
    if(c==='KeyC'){R.cycleCamera(e.shiftKey?-1:1);return true;}
    if(c==='KeyS'){R.cycleRate(e.shiftKey?-1:1);return true;}
    if(c==='KeyP'){photo();return true;}
    if(c==='KeyH'){setHidden(!hidden);return true;}
    return false;
  }

  // ---- Gamepad: every button is a command; nothing navigates focus ---------
  let held=0,repeatIn=0;
  function padInput(gp,input,dt){
    if(!R.active)return true;
    el.classList.remove('kbnav');
    const lt=input.getButtonValue('TRIGGER_LEFT')??0,rt=input.getButtonValue('TRIGGER_RIGHT')??0;
    const x=(gp.buttons[14]?.pressed?-1:0)+(gp.buttons[15]?.pressed?1:0)||(Math.abs(gp.axes[0]??0)>.5?Math.sign(gp.axes[0]):0);
    const view=input.getButtonDown('CC_LEFT');
    const any=gp.buttons.some(b=>b?.pressed)||x!==0;
    if(any&&!view&&!hidden)wake();
    if(input.getButtonDown('RC_BOTTOM'))R.toggle();
    if(input.getButtonDown('RC_RIGHT')){close();return true;}
    if(input.getButtonDown('BUMPER_LEFT'))R.cycleCamera(-1);
    if(input.getButtonDown('BUMPER_RIGHT'))R.cycleCamera(1);
    if(input.getButtonDown('RC_TOP'))R.cycleRate(1);
    if(input.getButtonDown('RC_LEFT'))photo();
    if(view)setHidden(!hidden);
    // D-pad or stick: 5 s a press, repeating while held.
    if(x!==held){held=x;repeatIn=.42;if(x)seekBy(x*SEEK);}
    else if(x){repeatIn-=dt;if(repeatIn<=0){repeatIn=.16;seekBy(x*SEEK);}}
    // Triggers: rewind and fast-forward, up to 8x by pressure.
    const shuttle=(rt>.08?rt:0)-(lt>.08?lt:0);
    if(shuttle)seekBy(shuttle*Math.abs(shuttle)*8*dt);
    return true;
  }

  trial.addScreen('replay',{element:el,focus:'rp-play',keys,pad:padInput,back(){close();return true;}});

  // ---- Drawing --------------------------------------------------------------
  function frame(dt){
    idle+=dt;ui();
    const D=R.duration||1,p=Math.max(0,Math.min(1,R.time/D));
    el.style.setProperty('--p',p.toFixed(5));
    track.setAttribute('aria-valuenow',R.time.toFixed(2));
    const text=formatTime(R.clock());
    if(text!==drawn)clockEl.textContent=drawn=text;
  }
  let lastIcon='',lastCam='',lastRate=0;
  function draw(){
    if(!R.active)return;
    const ended=!R.playing&&R.time>=R.duration-1e-3;
    const icon=R.playing?'pause':ended?'again':'play';
    if(icon!==lastIcon){
      lastIcon=icon;
      el.querySelector('.rp-pi').innerHTML=svg(icon);
      $('play').setAttribute('aria-label',R.playing?'Pause':ended?'Play again':'Play');
    }
    if(R.camera!==lastCam){
      lastCam=R.camera;
      el.querySelector('.rp-ci').innerHTML=svg(R.camera);
      $('cam').querySelector('.lab').textContent=CAM_TEXT[R.camera];
      $('cam').setAttribute('aria-label','Camera: '+CAM_TEXT[R.camera]);
    }
    if(R.rate!==lastRate){
      lastRate=R.rate;
      $('rate').querySelector('.lab').textContent=RATE_TEXT[R.rate]??R.rate+'×';
      $('rate').setAttribute('aria-label','Speed: '+(RATE_TEXT[R.rate]??R.rate+'×'));
    }
    el.toggleAttribute('data-playing',R.playing);
    el.toggleAttribute('data-ended',ended);
    wake();
    frame(0);
  }

  // Per-frame work rides on the theatre's tick (no requestAnimationFrame of our own).
  const tick=theatre.tick;
  let live=false,off=null;
  theatre.tick=dt=>{const r=tick(dt);if(live){if(R.active)frame(dt);else stop();}return r;};
  function start(){
    stop();
    live=true;over=hidden=away=false;idle=0;el.classList.remove('kbnav');
    lastIcon=lastCam='';lastRate=0;
    off=R.on(draw);
    addEventListener('pointermove',onMouse,{passive:true});
    marks.innerHTML=R.markers().map(m=>`<i class="rp-${m.kind==='sector'?'sec':'hit'}" style="left:${(m.at*100).toFixed(3)}%"></i>`).join('');
    $('total').textContent=formatTime(R.clock(R.duration));
    track.setAttribute('aria-valuemax',R.duration.toFixed(2));
    $('photo').hidden=!theatre.openPhoto;
    drawn='';
  }
  function stop(){
    live=false;off?.();off=null;
    removeEventListener('pointermove',onMouse);
  }
  async function open(){
    if(!await R.open('last'))return;
    start();
    trial.enter('replay');
    draw();
  }

  // ---- Race my ghost: a link to the run just finished (Tools/ghost-link.js) --
  // The upload can outlive the press that allows a share sheet or the clipboard,
  // so a link that came too late waits on the button for the next press.
  const share=document.getElementById('trial-share'),said=share?.querySelector('span');
  if(share&&ghostApi()){
    let run=null,url=null,busy=false;
    const say=text=>{said.textContent=text;};
    theatre.share=async()=>{
      if(busy)return;
      const mine=theatre.tapes.last;
      if(mine!==run){run=mine;url=null;}
      if(!run)return;
      busy=true;
      if(!url){say('…');url=await theatre.linkFor(run).catch(()=>null);}
      busy=false;
      if(theatre.tapes.last!==run)return;
      if(!url){run.ghostId=null;say('Try again');return;}
      const done=await shareLink(url,trial.touch);
      if(theatre.tapes.last===run)say(done==='copied'?'Link copied':done?'Race my ghost':trial.touch?'Send the link':'Copy the link');
    };
    theatre.shareReset=()=>say('Race my ghost');
  }
  return {open,close,wake};
}
