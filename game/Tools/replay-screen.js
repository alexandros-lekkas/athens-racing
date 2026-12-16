// The replay screen: a broadcast replay strap over the live picture.
// One slim slanted plate along the bottom: play/pause in the red block, the
// timeline as its spine (sector lines, hits, the run clock riding the
// playhead), the camera and the speed as chips at the right end, then photo,
// hide and Back. It recedes 2.5 s after the last input while playing and
// leaves a hairline of progress; H (View, a tap on phones) hides it entirely.
// Drives Tools/theatre.js's `replay` only; Tools/play.js does the camera.
import {formatTime} from './trial.js';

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
// Prompts: the pad's molded buttons or a keyboard cap, whichever was used last.
const pad=b=>`<i class="key gp" data-button="${b}" data-k="${b}"></i>`;
const shoulder=b=>`<i class="sh gp" data-button="${b}" data-k="${b}"></i>`;
const cap=k=>`<i class="kc kb" data-k="${k}"></i>`;

const css=`
#trial #trial-replay-screen{--bh:5.6rem;--pad:calc(var(--bh)*var(--k));background:linear-gradient(0deg,rgba(7,10,15,.6),rgba(7,10,15,0) 20%);transition:background .3s}
#trial #trial-replay-screen:is([data-ui=receded],[data-ui=hidden]){background:none}
#trial #trial-replay-screen[data-ui=receded]{cursor:none}
#trial:has(#trial-replay-screen:not([hidden])) #trial-prompts{display:none!important}
#trial-replay-screen .rp-bar{position:absolute;left:6rem;right:6rem;bottom:3.4rem;height:var(--bh);display:flex;align-items:stretch;
 font:italic 800 2.5rem/1 var(--display);transition:transform .26s var(--out),opacity .2s;animation:rp-in .22s var(--out) both}
@keyframes rp-in{from{transform:translateY(2.2rem);opacity:0}}
#trial-replay-screen:is([data-ui=receded],[data-ui=hidden]) .rp-bar{transform:translateY(calc(var(--bh) + 4rem));opacity:0;pointer-events:none}
#trial-replay-screen .rp-plate{position:absolute;inset:0;pointer-events:none;
 background:linear-gradient(95deg,rgba(8,15,25,.9),rgba(20,32,48,.8));box-shadow:inset 0 .14rem #d0e7ff52,inset 0 -.16rem #040912;
 clip-path:polygon(var(--pad) 0,100% 0,calc(100% - var(--pad)) 100%,0 100%);-webkit-backdrop-filter:blur(.8rem) saturate(.85);backdrop-filter:blur(.8rem) saturate(.85)}
/* Buttons on the plate: each is a slanted cut; hover or keyboard focus lights it with a red foot. */
#trial-replay-screen .rp-bar .item{position:relative;height:100%;gap:.8rem;padding:0 1.2rem;justify-content:center;color:var(--soft);font:inherit;
 clip-path:polygon(var(--pad) 0,100% 0,calc(100% - var(--pad)) 100%,0 100%);transition:background var(--quick),color var(--quick)}
#trial-replay-screen .rp-bar .item .ic{font-size:2.5rem}
#trial-replay-screen .rp-bar .item:hover,#trial-replay-screen.kbnav .rp-bar .item:focus{background:rgba(255,255,255,.1);color:#fff;box-shadow:inset 0 -.42rem var(--accent)}
#trial-replay-screen .rp-bar .rp-play{flex:none;width:9.6rem;padding:0 var(--pad) 0 calc(var(--pad) + .6rem);background:linear-gradient(172deg,#ff6b5e,var(--accent) 52%,#e3322a);color:#fff}
#trial-replay-screen .rp-bar .rp-play .ic{font-size:2.6rem;filter:drop-shadow(.14rem .14rem 0 rgba(120,10,4,.5))}
#trial-replay-screen .rp-bar .rp-play:hover,#trial-replay-screen.kbnav .rp-bar .rp-play:focus{background:linear-gradient(172deg,#ff8072,var(--accent) 52%,#ed352c);box-shadow:inset 0 -.42rem #fff}
/* The spine: rail, progress, sector lines, hits, the playhead and the clock on it. */
#trial-replay-screen .rp-line{position:relative;flex:1;min-width:0;display:flex;align-items:center;gap:1.3rem;padding:0 1.6rem 0 2.2rem}
#trial-replay-screen .rp-track{position:relative;flex:1;align-self:stretch;cursor:pointer;touch-action:none}
#trial-replay-screen .rp-rail,#trial-replay-screen .rp-fill{position:absolute;left:0;top:50%;height:.5rem;margin-top:-.25rem}
#trial-replay-screen .rp-rail{right:0;background:rgba(255,255,255,.24)}
#trial-replay-screen .rp-fill{width:calc(var(--p)*100%);background:#fff}
#trial-replay-screen .rp-sec,#trial-replay-screen .rp-hit,#trial-replay-screen .rp-head{position:absolute;top:50%;transform:translate(-50%,-50%) skewX(-10deg)}
#trial-replay-screen .rp-sec{width:.26rem;height:2.6rem;background:rgba(255,255,255,.75)}
#trial-replay-screen .rp-hit{width:.42rem;height:1.3rem;background:var(--behind);box-shadow:0 0 0 .12rem rgba(8,12,18,.7)}
#trial-replay-screen .rp-head{left:calc(var(--p)*100%);width:.62rem;height:3.6rem;background:#fff;box-shadow:0 0 .7rem rgba(0,0,0,.55)}
#trial-replay-screen .rp-clock{position:absolute;bottom:calc(100% + .55rem);left:clamp(6.4rem,calc(var(--p)*100%),calc(100% - 6.4rem));width:12.8rem;height:4rem;margin-left:-6.4rem;
 display:grid;place-items:center;background:var(--ink);color:#fff;font:italic 900 2.9rem/1 var(--display);letter-spacing:.01em;
 clip-path:polygon(calc(4rem*var(--k)) 0,100% 0,calc(100% - 4rem*var(--k)) 100%,0 100%);box-shadow:inset 0 -.3rem var(--accent);pointer-events:none}
#trial-replay-screen .rp-total{flex:none;color:var(--mute);font:italic 800 2.2rem/1 var(--display)}
#trial-replay-screen .rp-chips{flex:none;display:flex;align-items:stretch;padding-right:calc(var(--pad) * .4)}
#trial-replay-screen .rp-chips{position:relative}
#trial-replay-screen .rp-chips::before{content:"";position:absolute;left:0;top:1.3rem;bottom:1.3rem;width:.13rem;background:rgba(255,255,255,.18);transform:skewX(-10deg)}
#trial-replay-screen :is(.rp-pi,.rp-ci){display:grid;place-items:center}
#trial-replay-screen .rp-cam .lab{display:block;width:8.4rem;text-align:left;font-size:2.2rem}
#trial-replay-screen .rp-rate .lab{display:block;min-width:3.2rem;text-align:center}
#trial-replay-screen[data-slow] .rp-rate{color:#ff6d62}
/* Prompts: molded face buttons (Tools/trial.js), bumpers and triggers, small keyboard caps. */
#trial-replay-screen .key[data-button]{width:2.9rem;height:2.9rem;font-size:1.8rem}
#trial-replay-screen .sh{display:grid;place-items:center;flex:none;min-width:3.7rem;height:2.4rem;padding:0 .55rem;box-sizing:border-box;
 border-radius:1.2rem 1.2rem .45rem .45rem;border:.12rem solid #9ca9ba;background:radial-gradient(ellipse at 44% 0%,#596573 0,#2b333f 45%,#131925 85%);
 box-shadow:inset 0 .16rem .1rem #ffffff40,0 .18rem 0 #070b11;color:#fff;font:800 1.35rem/1 var(--face);font-style:normal;letter-spacing:.02em;text-shadow:0 .1rem .14rem #000}
#trial-replay-screen .sh::before{content:attr(data-k)}
#trial-replay-screen .sh:is([data-button=LT],[data-button=RT]){height:2.9rem;border-radius:1.6rem 1.6rem .4rem .4rem}
#trial-replay-screen .sh[data-button=View]{border-radius:1.2rem;height:2.3rem;font-size:1.2rem}
#trial-replay-screen .kc{display:grid;place-items:center;flex:none;min-width:2.5rem;height:2.5rem;padding:0 .55rem;background:#dfe7f0;color:var(--ink);
 font:800 1.9rem/1 var(--display);font-style:normal;letter-spacing:.02em;clip-path:polygon(0 0,100% 0,100% calc(100% - .6rem),calc(100% - .6rem) 100%,0 100%)}
#trial-replay-screen .kc::before{content:attr(data-k)}
#trial-replay-screen .rp-play .kc{background:#fff}
#trial-replay-screen .rp-track~.kb,#trial-replay-screen .rp-line>.kb{opacity:.85}
/* Receded: a hairline of progress along the bottom edge. */
#trial-replay-screen .rp-hair{position:absolute;left:0;right:0;bottom:0;height:.32rem;background:rgba(255,255,255,.18);opacity:0;transition:opacity .3s;pointer-events:none}
#trial-replay-screen .rp-hair i{display:block;height:100%;width:calc(var(--p)*100%);background:rgba(255,255,255,.85)}
#trial-replay-screen[data-ui=receded] .rp-hair{opacity:1}
@media (prefers-reduced-motion:reduce){#trial-replay-screen .rp-bar{transition:opacity .12s}}
`;
// Phones: px, a 52 px plate; the timeline gets its own row in portrait.
// Tapping the picture shows or hides the controls, so no hide button.
const touchCss=`
html[data-touch] #trial #trial-replay-screen{display:block;padding:0;overflow:hidden;touch-action:none;font-size:16px;background:linear-gradient(0deg,rgba(7,10,15,.55),rgba(7,10,15,0) 30%)}
html[data-touch] #trial #trial-replay-screen:is([data-ui=receded],[data-ui=hidden]){background:none}
html[data-touch] #trial-replay-screen .rp-bar{--bh:52px;--pad:9px;display:flex;flex-wrap:nowrap;align-items:stretch;position:absolute;width:auto;
 left:calc(10px + env(safe-area-inset-left));right:calc(10px + env(safe-area-inset-right));bottom:calc(10px + env(safe-area-inset-bottom));height:var(--bh);font:italic 800 19px/1 var(--display)}
html[data-touch] #trial-replay-screen :is(.rp-plate,.rp-hair){display:block;position:absolute}
html[data-touch] #trial-replay-screen .rp-plate{inset:0}
html[data-touch] #trial-replay-screen .rp-bar .item{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;min-width:48px;padding:0 12px;background:none;color:var(--soft);font:inherit}
html[data-touch] #trial-replay-screen .rp-bar .item .ic{font-size:21px}
html[data-touch] #trial-replay-screen .rp-bar .rp-play{width:68px;padding:0 9px 0 13px;background:linear-gradient(172deg,#ff6b5e,var(--accent) 52%,#e3322a);color:#fff}
html[data-touch] #trial-replay-screen .rp-bar .item:active{background:rgba(255,255,255,.22)}
html[data-touch] #trial-replay-screen .rp-line{display:flex;align-items:center;gap:10px;padding:0 12px 0 16px}
html[data-touch] #trial-replay-screen .rp-track{display:block;position:relative}
html[data-touch] #trial-replay-screen :is(.rp-rail,.rp-fill,.rp-sec,.rp-hit,.rp-head){display:block;position:absolute}
html[data-touch] #trial-replay-screen :is(.rp-rail,.rp-fill){height:5px;margin-top:-2.5px}
html[data-touch] #trial-replay-screen .rp-sec{width:2.5px;height:22px}
html[data-touch] #trial-replay-screen .rp-hit{width:4px;height:12px}
html[data-touch] #trial-replay-screen .rp-head{width:6px;height:30px}
html[data-touch] #trial-replay-screen .rp-clock{display:grid;position:absolute;width:96px;height:30px;margin-left:-48px;left:clamp(48px,calc(var(--p)*100%),calc(100% - 48px));bottom:calc(100% + 6px);font:italic 900 21px/1 var(--display);clip-path:polygon(5px 0,100% 0,calc(100% - 5px) 100%,0 100%);box-shadow:inset 0 -3px var(--accent)}
html[data-touch] #trial-replay-screen .rp-total{display:block;font-size:16px}
html[data-touch] #trial-replay-screen .rp-chips{display:flex;position:relative;padding-right:4px}
html[data-touch] #trial-replay-screen .rp-chips::before{content:"";display:block;position:absolute;left:0;top:13px;bottom:13px;width:1.5px;background:rgba(255,255,255,.18);transform:skewX(-10deg)}
html[data-touch] #trial-replay-screen :is(.kb,.gp){display:none}
html[data-touch] #trial-replay-screen :is(.rp-pi,.rp-ci){display:grid;place-items:center}
html[data-touch] #trial-replay-screen .rp-cam .lab{display:block;width:auto;min-width:74px}
html[data-touch] #trial-replay-screen .rp-rate .lab{display:block;min-width:26px;text-align:center}
html[data-touch] #trial-replay-screen .rp-hide{display:none}
html[data-touch] #trial-replay-screen .rp-ico{min-width:50px}
html[data-touch] #trial-replay-screen .rp-hair{left:0;right:0;bottom:0;width:auto;height:3px}
html[data-touch] #trial-replay-screen .rp-hair i{display:block}
@media (orientation:portrait){
 html[data-touch] #trial-replay-screen .rp-bar{flex-wrap:wrap;height:auto;--pad:0px}
 html[data-touch] #trial-replay-screen .rp-line{order:-1;flex:1 0 100%;height:46px;padding:0 14px}
 html[data-touch] #trial-replay-screen .rp-bar .rp-play{height:52px;width:72px;clip-path:polygon(0 0,100% 0,calc(100% - 9px) 100%,0 100%)}
 html[data-touch] #trial-replay-screen .rp-chips{flex:1;justify-content:flex-end;height:52px}
 html[data-touch] #trial-replay-screen .rp-cam .lab{min-width:0}
 html[data-touch] #trial-replay-screen .rp-clock{bottom:calc(100% + 4px)}
}
`;

export function replayScreen({trial,theatre}){
  const R=theatre.replay;
  const el=document.createElement('div');
  el.className='screen';el.id='trial-replay-screen';el.dataset.ui='on';
  el.innerHTML=`<div class="rp-hair"><i></i></div>
<div class="rp-bar">
 <div class="rp-plate"></div>
 <button class="item rp-play" id="trial-rp-play" aria-label="Play">${cap('Space')}${pad('A')}<span class="rp-pi"></span></button>
 <div class="rp-line">
  ${cap('←')}${shoulder('LT')}
  <div class="rp-track" id="trial-rp-track" role="slider" aria-label="Replay position" aria-valuemin="0">
   <div class="rp-rail"></div><div class="rp-fill"></div><div class="rp-marks"></div><div class="rp-head"></div>
   <div class="rp-clock" id="trial-rp-clock"></div>
  </div>
  ${cap('→')}${shoulder('RT')}
  <span class="rp-total" id="trial-rp-total"></span>
 </div>
 <div class="rp-chips">
  <button class="item rp-cam" id="trial-rp-cam">${cap('C')}${shoulder('LB')}<span class="rp-ci"></span><span class="lab"></span>${shoulder('RB')}</button>
  <button class="item rp-rate" id="trial-rp-rate" aria-label="Speed">${cap('S')}${pad('Y')}<span class="lab"></span></button>
  <button class="item rp-ico" id="trial-rp-photo" aria-label="Photo mode" hidden>${cap('P')}${pad('X')}${trial.icon('photo')}</button>
  <button class="item rp-ico rp-hide" id="trial-rp-hide" aria-label="Hide interface">${cap('H')}${shoulder('View')}${svg('hide')}</button>
  <button class="item rp-ico" id="trial-rp-back" aria-label="Back">${cap('Esc')}${pad('B')}${trial.icon('back')}</button>
 </div>
</div>`;
  const style=document.createElement('style');
  style.textContent=css+(trial.touch?touchCss:'');
  document.head.append(style);
  const $=id=>el.querySelector('#trial-rp-'+id);
  const track=$('track'),clockEl=$('clock'),marks=el.querySelector('.rp-marks');

  // ---- Visibility: on, receded (playing, no input for a while), hidden (H) --
  let idle=0,hidden=false,scrubbing=false,over=false,drawn='';
  function ui(){
    const next=hidden?'hidden':R.playing&&!scrubbing&&!over&&idle>=IDLE?'receded':'on';
    if(el.dataset.ui!==next)el.dataset.ui=next;
  }
  function wake(){idle=0;ui();}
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
    if(type==='touch'||trial.touch)setHidden(el.dataset.ui==='on');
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
  trial.labelButtons(el);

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
      el.toggleAttribute('data-slow',R.rate!==1);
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
    live=true;over=false;hidden=false;idle=0;el.classList.remove('kbnav');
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
    trial.labelButtons(el);
    draw();
  }
  return {open,close,wake};
}
