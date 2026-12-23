// Touch driving: analog steering (slider, wheel or tilt; arrow keys as an option), pedals fed by
// finger height, a handbrake, and recover, camera and pause. Steering arrows still go through the
// fixed-tick key queue (Arrow aliases keep touch releases separate from physical WASD); the
// analog values are read once per frame by Tools/play.js. The maths is in touch-math.js.
import {safeStorage} from './settings.js';
import {loadTouch,saveTouch,defaults,sliderFull,sliderSteer,wheelSteer,angleAt,wrap180,pedalLevel,pedalAt,
  dragOrigin,tiltSteer,smooth,unitFor,pedalBoxes,groupSizes,place,fractionFor,clamp} from './touch-math.js';
import {tiltSensor} from './tilt.js';
import {touchSetup} from './touch-setup.js';
import {orientGuard} from './touch-orient.js';
import {uiIcon} from './ui-icons.js';

// A three-spoke rim with a red top marker, drawn for the wheel and as the tilt gauge.
export const RIM=`<svg class="rim" viewBox="-50 -50 100 100" aria-hidden="true">
 <circle r="41" fill="none" stroke="#0a0b0e" stroke-opacity=".42" stroke-width="12"/>
 <path d="M-34 4C-22 3-14 9-9 12M34 4C22 3 14 9 9 12M0 13V34" stroke="#0a0b0e" stroke-opacity=".42" stroke-width="7" stroke-linecap="round" fill="none"/>
 <path d="M-34 4C-22 3-14 9-9 12M34 4C22 3 14 9 9 12M0 13V34" stroke="#fff" stroke-opacity=".5" stroke-width="1.4" stroke-linecap="round" fill="none"/>
 <circle r="47" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.2"/><circle r="35" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="1"/>
 <circle r="9" fill="#0a0b0e" fill-opacity=".5" stroke="#fff" stroke-opacity=".5" stroke-width="1.2"/>
 <rect x="-3" y="-47" width="6" height="12" rx="1" fill="#ff3b2f"/></svg>`;

const CSS=`
html[data-touch]{overscroll-behavior:none}
html[data-touch] body>canvas{height:100%;position:fixed;inset:0;touch-action:none}
html[data-touch] body{height:100dvh;user-select:none;-webkit-user-select:none}
html[data-touch] aside{bottom:calc(10px + env(safe-area-inset-bottom));right:50%;translate:50% 0;transform-origin:center bottom;scale:.62;pointer-events:none}
@media(orientation:portrait),(max-width:560px){html[data-touch] aside{bottom:calc(var(--touch-pedals,170px) + 22px + env(safe-area-inset-bottom));scale:.9}}
#touch-probe{position:fixed;inset:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
/* One material for every control: a light smoked glass, so the road shows through, with a fine bright
   edge that a dark hairline outside keeps visible on pale road and sea. A press lights the glass up.
   No filters, no group opacity and no fades: each would be composited again over every frame. */
#touch-drive{display:none;position:fixed;inset:0;z-index:4;pointer-events:none;
 --glass:rgba(10,11,14,.36);--edge:inset 0 0 0 1px rgba(255,255,255,.28),0 0 0 1px rgba(0,0,0,.2);
 --lit:rgba(255,255,255,.34);--litedge:inset 0 0 0 1.5px #fff,0 0 0 1px rgba(0,0,0,.2);
 font:700 13px/1 "Tile Chakra",Inter,sans-serif;color:#fff;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
body:is([data-trial=countdown],[data-trial=running])[data-view=drive] #touch-drive,#touch-drive:is(.edit,.preview){display:block}
#touch-drive .group{position:absolute}
#touch-drive button{appearance:none;position:absolute;display:grid;place-items:center;padding:0;margin:0;border:0;color:#fff;pointer-events:auto;touch-action:none;
 border-radius:var(--t-hr);background:var(--glass);box-shadow:var(--edge);font:inherit;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
#touch-drive button svg{width:26px;height:26px;pointer-events:none}
#touch-drive button.held{background:var(--lit);box-shadow:var(--litedge)}

/* Steering zone: the thumb lands anywhere in it; the slider floats to the thumb. */
#touch-drive .zone{position:absolute;inset:0;pointer-events:auto;touch-action:none}
#touch-drive:is([data-mode=buttons],[data-mode=tilt]) .zone{pointer-events:none}
#touch-drive[data-mode=buttons] .zone,#touch-drive:not([data-mode=buttons]) .arrows,
#touch-drive:not([data-mode=slider]) .slider,#touch-drive[data-mode=slider] .rim{display:none}
#touch-drive .slider{position:absolute;left:0;top:0;width:var(--track);height:var(--knob);margin:calc(var(--knob)/-2) 0 0 calc(var(--track)/-2);transition:transform .22s cubic-bezier(.2,.9,.3,1)}
#touch-drive .zone.held .slider{transition:none}
/* The rail ends where the knob stands at full lock. */
#touch-drive .track{position:absolute;inset:calc(50% - 5px) 0;border-radius:5px;background:var(--glass);box-shadow:var(--edge)}
#touch-drive .fill{position:absolute;left:50%;top:calc(50% - 2px);width:1px;height:4px;transform-origin:0 50%;transform:scaleX(0);background:#fff;will-change:transform}
#touch-drive .knob{position:absolute;left:50%;top:0;box-sizing:border-box;width:var(--knob);height:var(--knob);margin-left:calc(var(--knob)/-2);border-radius:50%;display:grid;place-items:center;
 background:rgba(10,11,14,.5);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.8),0 0 0 1px rgba(0,0,0,.2);transition:transform .22s cubic-bezier(.2,.9,.3,1);will-change:transform}
#touch-drive .knob svg{width:62%;height:62%;fill:none;stroke:#fff;stroke-width:2.2}
#touch-drive .zone.held .knob{transition:none;background:rgba(244,244,246,.94);box-shadow:0 0 0 1px rgba(0,0,0,.3)}
#touch-drive .zone.held .knob svg{stroke:#0a0b0e}
#touch-drive .rim{position:absolute;left:50%;top:50%;width:var(--rim);height:var(--rim);margin:calc(var(--rim)/-2) 0 0 calc(var(--rim)/-2);overflow:visible;transition:transform .25s cubic-bezier(.2,.9,.3,1);will-change:transform}
#touch-drive .zone.held .rim,#touch-drive[data-mode=tilt] .rim{transition:none}
#touch-drive[data-mode=tilt] .rim{--rim:calc(var(--u)*1.5)}
#touch-drive .arrows button{width:var(--u);height:var(--u);bottom:0}
#touch-drive .arrows button{left:0}
#touch-drive .arrows button+button{left:calc(var(--u)*1.18)}

/* Pedals: pads with rubber ribs. The ribs are the gauge: they light up from the bottom with the pressure,
   whole ribs at a time, so the lit pattern lies exactly on the dark one. The brake lights
   up red and gets a red foot, only while it is pressed. */
#touch-drive .pedal{--ribs:8}
#touch-drive .brake{--ribs:4}
#touch-drive .gauge{position:absolute;inset:12px 20% 13px;overflow:hidden}
#touch-drive :is(.gauge,.gauge .lvl){background:linear-gradient(0deg,transparent 30%,rgba(255,255,255,.34) 30% 70%,transparent 70%) 0 0/100% calc(100%/var(--ribs))}
#touch-drive .gauge .lvl{position:absolute;inset:0;transform:translateY(100%);will-change:transform;background-image:linear-gradient(0deg,transparent 30%,#fffffff0 30% 70%,transparent 70%)}
#touch-drive .brake .gauge .lvl{background-image:linear-gradient(0deg,transparent 30%,#ff3b2ff5 30% 70%,transparent 70%)}
#touch-drive .pedal.held{background:rgba(10,11,14,.56)}
#touch-drive .brake.held{box-shadow:var(--litedge),inset 0 -4px 0 #ff3b2f}
#touch-drive .hand.held{background:rgba(229,38,28,.5)}
/* The three small buttons: 44 px to touch, 36 px to see. Twice the id: Tools/tiles-hud.js still has an older look for them. */
#touch-drive#touch-drive .utility button{width:44px;height:44px;top:0;left:0;border-radius:50%;background:none;box-shadow:none}
#touch-drive#touch-drive .utility button::before{content:"";position:absolute;inset:4px;border-radius:50%;background:var(--glass);box-shadow:var(--edge)}
#touch-drive#touch-drive .utility button:is(.held,:focus-visible)::before{background:var(--lit);box-shadow:var(--litedge)}
#touch-drive#touch-drive .utility button:nth-child(2){left:56px}
#touch-drive#touch-drive .utility button:nth-child(3){left:112px}
#touch-drive#touch-drive .utility svg{position:relative;width:20px;height:20px}

/* Until a first run is finished, the countdown lights the controls up and names them (Tools/trial.js sets data-intro). */
body[data-intro] #touch-drive :is(button,.slider){animation:touch-intro .9s ease-in-out 3}
@keyframes touch-intro{50%{opacity:.4}}
body[data-intro] #touch-drive [data-tip]::after{content:attr(data-tip);position:absolute;left:50%;top:-18px;translate:-50% 0;color:#fff;text-shadow:0 0 3px #000,0 1px 2px #000;
 letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;pointer-events:none}
body[data-intro] #touch-drive .zone[data-tip]::after{top:calc(50% - var(--knob)*.5 - 18px)}
body[data-intro] #touch-drive[data-mode=wheel] .zone[data-tip]::after{top:calc(50% - var(--rim)*.5 - 18px)}
body[data-intro] #touch-drive#touch-drive [data-tip]::after{font:700 var(--t-f5,13px)/1 var(--t-ui)}
body[data-intro] #touch-drive#touch-drive .utility [data-tip]::after{top:calc(100% + 3px);padding:0;background:none}
/* The handbrake stands on the brake, so the pedals carry their names inside. */
body[data-intro] #touch-drive .pedal[data-tip]::after{top:calc(50% - 7px)}
body[data-intro] #touch-drive .pedal:not(.held) .gauge{opacity:0}
body[data-intro] #touch-drive .pedal.held::after{opacity:0}

/* Setup: a live preview under the panel; then every group can be dragged to a new place. */
#touch-drive.preview{z-index:7}
#touch-drive.preview *{pointer-events:none!important}
#touch-drive.edit{z-index:9}
#touch-drive.edit .group{pointer-events:auto;cursor:grab;touch-action:none;outline:1.5px dashed #ffffff8c;outline-offset:5px;border-radius:14px}
#touch-drive.edit .group.on{outline-color:#fff;cursor:grabbing}
#touch-drive.edit .group *{pointer-events:none!important}
@media(prefers-reduced-motion:reduce){#touch-drive *{transition:none!important;animation:none!important}}
`;

export function touchDrive(driver,trial){
  if(!document.documentElement.hasAttribute('data-touch'))return null;
  const store=safeStorage();
  let settings=loadTouch(store);
  const tilt=tiltSensor();
  let tiltFailed=false;
  const mode=()=>settings.mode==='tilt'&&tiltFailed?'slider':settings.mode;

  const root=document.createElement('div');
  root.id='touch-drive';
  const key=(id,label,icon,tip,cls='')=>`<button type="button" data-control="${id}" aria-label="${label}"${tip?` data-tip="${tip}"`:''}${cls?` class="${cls}"`:''}>${icon}</button>`;
  root.innerHTML=`<style>${CSS}</style><div id="touch-probe"></div>
<div class="group steer" data-group="steer">
 <div class="zone" data-control="steer" data-tip="Steer" role="slider" aria-label="Steering" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0">
  <div class="slider"><i class="track"></i><i class="fill"></i><i class="knob"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 7 2.5 12l5 5M16.5 7l5 5-5 5"/></svg></i></div>${RIM}</div>
 <div class="arrows">${key('ArrowLeft','Steer left',uiIcon('left'))}${key('ArrowRight','Steer right',uiIcon('right'))}</div>
</div>
<div class="group pedals" data-group="pedals">
 ${key('handbrake','Handbrake',uiIcon('handbrake'),'Handbrake','hand')}
 ${key('ArrowDown','Brake and reverse','<i class="gauge"><i class="lvl"></i></i>','Brake','pedal brake')}
 ${key('ArrowUp','Accelerate','<i class="gauge"><i class="lvl"></i></i>','Gas','pedal gas')}
</div>
<div class="group utility" data-group="utility">
 ${key('recover','Recover car',uiIcon('recover'),'Recover')}${key('camera','Switch camera',uiIcon('camera'))}${key('pause','Pause',uiIcon('pause'),'Pause')}
</div>`;
  document.body.append(root);
  const $=s=>root.querySelector(s);
  const groups={steer:$('.steer'),pedals:$('.pedals'),utility:$('.utility')};
  const zone=$('.zone'),slider=$('.slider'),knob=$('.knob'),fill=$('.fill'),rimEl=$('.rim');
  const els={gas:$('.gas'),brake:$('.brake'),hand:$('.hand')},levels={gas:$('.gas .lvl'),brake:$('.brake .lvl')};
  const arrows=[...root.querySelectorAll('.arrows button')];

  // ---- Layout: only on start, resize and setup changes ----------------------------------------
  let view,u=60,sizes,boxes,pedalAbs,arrowAbs,full=70,rim=130;
  function layout(){
    const cs=getComputedStyle($('#touch-probe'));
    const inset=side=>parseFloat(cs['padding'+side])||0;
    view={W:innerWidth,H:innerHeight,top:inset('Top'),right:inset('Right'),bottom:inset('Bottom'),left:inset('Left')};
    u=unitFor(view.W,view.H,settings.size);
    full=sliderFull(settings.size,settings.sens);
    rim=2.2*u;
    sizes=groupSizes(u,view);
    boxes=place(view,settings,sizes);
    root.dataset.mode=mode();
    root.style.cssText=`--u:${u.toFixed(1)}px;--knob:${(.72*u).toFixed(1)}px;--track:${Math.min(2*full+.72*u,boxes.steer.w).toFixed(1)}px;--rim:${rim.toFixed(1)}px`;
    for(const [g,el] of Object.entries(groups)){
      const b=boxes[g];
      el.style.cssText=`left:${b.x.toFixed(1)}px;top:${b.y.toFixed(1)}px;width:${b.w.toFixed(1)}px;height:${b.h.toFixed(1)}px`;
    }
    // Left-handed play mirrors the pedal group too: gas stays on the outside.
    const sub=pedalBoxes(u),P=boxes.pedals;pedalAbs={};
    for(const name of ['gas','brake','handbrake']){
      const s=sub[name],x=settings.left?sub.w-s.x-s.w:s.x;
      pedalAbs[name]={x:P.x+x,y:P.y+s.y,w:s.w,h:s.h};
      els[name==='handbrake'?'hand':name].style.cssText=`left:${x.toFixed(1)}px;top:${s.y.toFixed(1)}px;width:${s.w.toFixed(1)}px;height:${s.h.toFixed(1)}px`;
    }
    const S=boxes.steer;
    arrowAbs=[0,1].map(i=>({x:S.x+i*1.18*u,y:S.y+S.h-u,w:u,h:u}));
    // Room above the pedals for the speed readout in portrait.
    document.documentElement.style.setProperty('--touch-pedals',(view.H-P.y).toFixed(0)+'px');
    restSlider();
  }
  const restSlider=()=>{if(boxes)slider.style.transform=`translate(${(boxes.steer.w/2).toFixed(1)}px,${(boxes.steer.h/2).toFixed(1)}px)`;};

  // ---- Fingers ---------------------------------------------------------------------------------
  // id -> {kind:'slider'|'wheel'|'pedal'|'hand'|'key', ...}. Only pointer events touch this map.
  const fingers=new Map();
  const out={steer:0,steering:false,throttle:0,brake:0,handbrake:false,active:false};
  const shown={steer:NaN,gas:NaN,brake:NaN,hand:null,zone:null,rim:NaN};
  const keyHeld=new Map(); // arrow element -> finger count
  function keyEdge(el,down){
    const n=(keyHeld.get(el)||0)+(down?1:-1);
    keyHeld.set(el,Math.max(0,n));
    if(down&&n===1||!down&&n===0){el.classList.toggle('held',down);driver.edge(el.dataset.control,down,performance.now());}
  }
  function fingerSteer(f){
    if(f.kind==='slider')return sliderSteer(f.x-f.x0,full);
    if(f.kind==='wheel')return wheelSteer(f.acc,settings.sens);
    return 0;
  }
  function update(){
    let steer=0,steerFinger=null,gas=0,brake=0,hand=false;
    for(const f of fingers.values()){
      if(f.kind==='slider'||f.kind==='wheel'){steerFinger=f;steer=fingerSteer(f);}
      else if(f.kind==='pedal'&&f.which==='gas')gas=Math.max(gas,f.level);
      else if(f.kind==='pedal'&&f.which==='brake')brake=Math.max(brake,f.level);
      else if(f.kind==='hand')hand=true;
    }
    out.steer=steer;out.steering=!!steerFinger;out.throttle=gas;out.brake=brake;out.handbrake=hand;
    out.active=false;
    for(const f of fingers.values())if(f.kind!=='tap')out.active=true;
    // Visuals, written only when something changed.
    const zoneOn=!!steerFinger;
    if(shown.zone!==zoneOn){
      shown.zone=zoneOn;zone.classList.toggle('held',zoneOn);
      if(!zoneOn){restSlider();shown.steer=NaN;}
    }
    if(steerFinger?.kind==='slider'&&steerFinger.moved){steerFinger.moved=false;slider.style.transform=`translate(${(steerFinger.x0-boxes.steer.x).toFixed(1)}px,${(steerFinger.y0-boxes.steer.y).toFixed(1)}px)`;}
    if(shown.steer!==steer||steerFinger?.kind==='slider'){
      shown.steer=steer;
      const kx=steerFinger?.kind==='slider'?clamp(steerFinger.x-steerFinger.x0,-full,full):0;
      knob.style.transform=`translateX(${kx.toFixed(1)}px)`;
      fill.style.transform=`translateX(${Math.min(0,kx).toFixed(1)}px) scaleX(${Math.abs(kx).toFixed(1)})`;
      if(mode()==='wheel')setRim(steerFinger?clamp(steerFinger.acc,-110/settings.sens,110/settings.sens):0);
      zone.setAttribute('aria-valuenow',Math.round(steer*100));
    }
    level('gas',gas);level('brake',brake);
    if(shown.hand!==hand){shown.hand=hand;els.hand.classList.toggle('held',hand);}
  }
  function level(name,v){
    if(shown[name]===v)return;
    shown[name]=v;
    els[name].classList.toggle('held',v>0);
    const ribs=name==='gas'?8:4;
    levels[name].style.transform=`translateY(${100-100*Math.round(v*ribs)/ribs}%)`;
  }
  function setRim(deg){
    if(Math.abs(shown.rim-deg)<.4)return;
    shown.rim=deg;rimEl.style.transform=`rotate(${deg.toFixed(1)}deg)`;
  }
  function clear(){
    for(const f of fingers.values()){if(f.kind==='key'&&f.el)keyEdge(f.el,false);if(f.kind==='tap')f.el.classList.remove('held');}
    fingers.clear();
    update();
  }

  // Pedal under a finger: the nearer column, by height; a finger that slides away lets go.
  function pedalFinger(f,x,y){
    f.x=x;f.y=y;
    f.which=pedalAt(x,y,pedalAbs,.3*u);
    const b=f.which&&pedalAbs[f.which];
    f.level=b?pedalLevel(y,b.y,b.y+b.h):0;
  }
  const arrowAt=(x,y)=>{
    const i=arrowAbs.findIndex(b=>x>=b.x-8&&x<=b.x+b.w+8&&y>=b.y-u*.6&&y<=b.y+b.h+u*.4);
    return i<0?null:arrows[i];
  };

  // ---- Setup drags -------------------------------------------------------------------------
  let editing=false,drag=null;
  function dragDown(e){
    const el=e.target.closest('.group');if(!el)return;
    e.preventDefault();
    const g=el.dataset.group,b=boxes[g];
    drag={id:e.pointerId,g,el,dx:e.clientX-b.x,dy:e.clientY-b.y,x:b.x,y:b.y};
    el.classList.add('on');
    try{el.setPointerCapture(e.pointerId);}catch{}
  }
  function dragMove(e){
    if(drag?.id!==e.pointerId)return;
    const m=12,b=boxes[drag.g];
    drag.x=clamp(e.clientX-drag.dx,view.left+m,Math.max(view.left+m,view.W-view.right-m-b.w));
    drag.y=clamp(e.clientY-drag.dy,view.top+m,Math.max(view.top+m,view.H-view.bottom-m-b.h));
    drag.el.style.left=drag.x.toFixed(1)+'px';drag.el.style.top=drag.y.toFixed(1)+'px';
  }
  function dragUp(e){
    if(drag?.id!==e.pointerId)return;
    drag.el.classList.remove('on');
    settings.pos[drag.g]=fractionFor(view,settings,sizes[drag.g],drag.x,drag.y);
    drag=null;
    saveTouch(settings,store);layout();
  }

  // ---- Pointer events ----------------------------------------------------------------------
  // If a pedal disappears under a held finger at the finish, a synthetic
  // tap can otherwise activate the results button that took its place. The same for pause and the menu.
  for(const g of Object.values(groups))g.addEventListener('touchstart',e=>e.preventDefault(),{passive:false});
  root.addEventListener('pointerdown',e=>{
    if(editing){dragDown(e);return;}
    const el=e.target.closest('[data-control]');
    if(!el||e.button!==0)return;
    e.preventDefault();
    try{el.setPointerCapture(e.pointerId);}catch{}
    const c=el.dataset.control,x=e.clientX,y=e.clientY;
    let f;
    if(c==='steer'){
      if(mode()==='wheel'){
        const S=boxes.steer;f={kind:'wheel',cx:S.x+S.w/2,cy:S.y+S.h/2,acc:0,x,y};
        f.last=angleAt(x,y,f.cx,f.cy);
      }else f={kind:'slider',x0:x,y0:y,x,moved:true};
    }else if(c==='ArrowUp'||c==='ArrowDown'){f={kind:'pedal'};pedalFinger(f,x,y);}
    else if(c==='handbrake')f={kind:'hand'};
    else if(c==='ArrowLeft'||c==='ArrowRight'){f={kind:'key',el};keyEdge(el,true);}
    else{f={kind:'tap',el};el.classList.add('held');}
    fingers.set(e.pointerId,f);
    update();
  });
  root.addEventListener('pointermove',e=>{
    if(editing){dragMove(e);return;}
    const f=fingers.get(e.pointerId);if(!f)return;
    const x=e.clientX,y=e.clientY;
    if(f.kind==='slider'){
      // A thumb far past full lock drags the slider along, as the wheel does, so easing back steers at once.
      const x0=dragOrigin(f.x0,x,full);
      if(x0!==f.x0){f.x0=x0;f.moved=true;}
      f.x=x;
    }
    else if(f.kind==='wheel'){
      f.x=x;f.y=y;
      // Near the hub the angle is meaningless; hold it there.
      if(Math.hypot(x-f.cx,y-f.cy)>.18*rim){const a=angleAt(x,y,f.cx,f.cy);f.acc=clamp(f.acc+wrap180(a-f.last),-130,130);f.last=a;}
    }else if(f.kind==='pedal')pedalFinger(f,x,y);
    else if(f.kind==='key'){
      const hit=arrowAt(x,y);
      if(hit!==f.el){if(f.el)keyEdge(f.el,false);f.el=hit;if(hit)keyEdge(hit,true);}
    }else return;
    update();
  });
  const lift=e=>{
    if(editing){dragUp(e);return;}
    const f=fingers.get(e.pointerId);if(!f)return;
    if(f.kind==='key'&&f.el)keyEdge(f.el,false);
    if(f.kind==='tap')f.el.classList.remove('held');
    fingers.delete(e.pointerId);update();
    // A finger that slid off the button, or that the browser took away, does nothing.
    if(f.kind==='tap'&&e.type==='pointerup'&&on(f.el,e))act(f.el.dataset.control);
  };
  for(const event of ['pointerup','pointercancel','lostpointercapture'])root.addEventListener(event,lift);
  for(const event of ['blur','pagehide'])addEventListener(event,clear);
  document.addEventListener('visibilitychange',clear);
  let resizing=0;
  // A viewport change (rotation, browser bars) keeps the fingers still down: the layout is rebuilt
  // and each pedal and wheel finger is read again against it. A finger the browser drops gets
  // pointercancel, which lets go as usual.
  function refit(){
    for(const f of fingers.values()){
      if(f.kind==='pedal')pedalFinger(f,f.x,f.y);
      else if(f.kind==='wheel'){const S=boxes.steer;f.cx=S.x+S.w/2;f.cy=S.y+S.h/2;f.last=angleAt(f.x,f.y,f.cx,f.cy);}
      else if(f.kind==='slider')f.moved=true;
    }
    update();
  }
  addEventListener('resize',()=>{cancelAnimationFrame(resizing);resizing=requestAnimationFrame(()=>{layout();refit();});});
  new MutationObserver(()=>{if(!['running','countdown'].includes(document.body.dataset.trial))clear();})
    .observe(document.body,{attributes:true,attributeFilter:['data-trial']});
  // Pause, camera and recover act when the finger lifts from them, read from its own pointer: iOS sends
  // no click for a tap while another finger is down, and here one nearly always holds the gas.
  function on(el,e){
    const b=el.getBoundingClientRect();
    return e.clientX>=b.left-6&&e.clientX<=b.right+6&&e.clientY>=b.top-6&&e.clientY<=b.bottom+6;
  }
  function act(action){
    if(action==='pause'){clear();document.getElementById('trial-pausebtn').click();}
    if(action==='camera')trial.game.mode(trial.game.mode()===1?0:1);
    if(action==='recover'&&trial.state==='running'){clear();trial.game.drive.recover();}
  }
  // Keys and Tools/trial.js's recovery prompt press the buttons without a pointer.
  groups.utility.addEventListener('click',e=>{if(!editing&&e.detail===0)act(e.target.closest('button')?.dataset.control);});

  // ---- Tilt --------------------------------------------------------------------------------
  let tiltValue=0,lastRead=0;
  function startTilt(){
    return tilt.start().then(ok=>{
      if(!ok&&settings.mode==='tilt'){tiltFailed=true;layout();}
      if(ok)tiltFailed=false;
      return ok;
    });
  }
  if(settings.mode==='tilt'){
    // iOS asks from a tap; elsewhere the events simply start.
    if(typeof globalThis.DeviceOrientationEvent?.requestPermission==='function'){
      const first=()=>{removeEventListener('touchend',first,true);removeEventListener('click',first,true);startTilt();};
      addEventListener('touchend',first,true);addEventListener('click',first,true);
    }else startTilt();
  }

  // ---- Setup and orientation -----------------------------------------------------------------
  const api={
    get settings(){return settings;},
    get tiltNote(){return settings.mode==='tilt'&&tiltFailed;},
    set(patch){
      settings={...settings,...patch,pos:{...settings.pos,...patch.pos}};
      if(patch.mode==='tilt'){tiltFailed=false;startTilt().then(()=>api.onchange?.());}
      else if(patch.mode)tilt.stop();
      saveTouch(settings,store);layout();
    },
    reset(){tilt.stop();tiltFailed=false;settings=defaults();saveTouch(settings,store);layout();},
    // Setup views: null (off), 'preview' (shown under the panel) or 'edit' (drag the groups).
    view(name){
      editing=name==='edit';clear();drag=null;
      root.classList.toggle('edit',editing);root.classList.toggle('preview',name==='preview');
      layout();
    },
    onchange:null
  };
  trial.game.touchSetup=touchSetup(api);
  orientGuard(trial);
  layout();

  const pad={
    // Analog touch input for this frame. No layout reads; the tilt gauge is written only when it moves.
    read(now=performance.now()){
      const dt=clamp((now-lastRead)/1000,0,.1);lastRead=now;
      // steering: touch owns the steer this frame, 0 included (a centred thumb, a level phone).
      let steer=out.steer,steering=out.steering;
      if(mode()==='tilt'){
        const a=tilt.angle;
        steering=a!=null;
        tiltValue=smooth(tiltValue,a==null?null:tiltSteer(a,settings.sens),dt);
        if(Math.abs(tiltValue)<.002)tiltValue=0;
        steer=tiltValue;
        setRim(tiltValue*100);
      }
      return {steer,steering,throttle:out.throttle,brake:out.brake,handbrake:out.handbrake,active:out.active};
    }
  };
  trial.game.touchPad=pad; // for Tests/mobile.mjs
  return pad;
}
