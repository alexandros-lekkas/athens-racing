// First-run lesson, build a: a coach in the car. One compact plate sits low
// and centre on the dash line, under the windscreen: a drawn control and one
// word, shown only when it is needed, ticked off when it is done.
//   Gas      until the car rolls (> 6 m/s)
//   Steer    0.6 s of steering while moving (skipped if already done)
//   Pause    in the quiet stretch after the second bend, or after Recover
//   Brake    three marker bars count down to a speed-based brake point, then
//            the plate turns red; a firm press near the point completes it
//   Recover  after the brake corner, or at once whenever the car is in trouble
// Skip: hold Enter (or Tab), the pad's B position, or tap Skip on touch.
import {connectedPad,buttonName} from './gamepad.js';

const K=.1763; // tan 10 degrees
const ICON={
  left:'<path d="m15 5-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',
  recover:'<path d="M3 4v6h6M3 10a9 9 0 1 1 2 8M9 15l3-6 3 6-3-1Z"/>',
  pause:'<path stroke-width="4" d="M8 5v14M16 5v14"/>',
  upright:'<path d="M7 17 17 7M9 7h8v8"/>',
  tick:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  menu:'<path d="M6 8h12M6 12h12M6 16h12"/>',
};
const svg=(d,cls='')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

const css=`
#la{--glass:linear-gradient(165deg,#314459ee,#132233ed 27%,#070d16ec 75%);position:absolute;left:50%;top:calc(50% + 4.6rem);font-size:1rem;pointer-events:none;
 text-transform:uppercase;font-variant-numeric:tabular-nums}
body[data-camera=chase] #la{top:auto;bottom:calc(var(--la-chase,26vh))}
body:not(:is([data-trial=running],[data-trial=countdown])) #la,body:not([data-view=drive]) #la{display:none}
#la .p{--h:4.7em;position:absolute;left:0;top:0;translate:-50% 0;height:var(--h);display:flex;align-items:center;gap:1.05em;white-space:nowrap;
 padding:0 calc(var(--h)*${K} + 1.7em);background:var(--glass);color:#fff;
 box-shadow:inset 0 .2em #e8f6ffb0,inset 0 -.28em #03080feb,inset 0 -.6em .5em #0005;
 clip-path:polygon(calc(var(--h)*${K}) 0,100% 0,calc(100% - var(--h)*${K}) 100%,0 100%);transition:opacity .2s ease-out}
#la .p.gone{opacity:0}
#la .w{font:italic 900 3.15em/1 var(--display);letter-spacing:.01em}
#la .x{font:italic 800 2.2em/1 var(--display);color:var(--mute);text-transform:none}
#la .p[data-tone=hot]{background:linear-gradient(110deg,var(--accent),#fc6759);box-shadow:inset 0 .2em #fff8,inset 0 -.28em #6a0c06cc}
#la .p[data-tone=hot] .w{text-shadow:.04em .05em 0 rgba(120,10,4,.45)}
#la .p[data-tone=hot] .x{color:#fff}
#la .p[data-tone=ready]{opacity:.82}
#la .p[data-tone=done] .g{display:none}
#la .ok{display:none;width:3.1em;height:3.1em;border-radius:50%;background:var(--ahead);color:var(--ink)}
#la .ok svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:3.2;stroke-linecap:round;stroke-linejoin:round}
#la .p[data-tone=done] .ok{display:block}
#la .p[data-tone=done]{box-shadow:inset 0 .2em #e8f6ffb0,inset 0 -.32em var(--ahead)}
#la .g{display:flex;align-items:center;gap:.45em}
/* Brake marker boards: three slanted bars go out at 100, 50 and 0 m. */
#la .bars{display:flex;gap:.42em;margin-left:.2em}
#la .bars i{width:.62em;height:2.5em;background:#fff;transform:skewX(-10deg)}
#la .bars i.off{background:#ffffff24}
/* Keyboard caps, as on the title's prompt bar. */
:is(#la,#la-skip) .cap{display:grid;place-items:center;min-width:1.42em;height:1.42em;padding:0 .3em;background:#fff;color:var(--ink);font:800 2.1em/1 var(--display);font-style:normal;letter-spacing:.02em;
 clip-path:polygon(0 0,100% 0,100% calc(100% - .32em),calc(100% - .32em) 100%,0 100%)}
:is(#la,#la-skip) .cap.sm{font-size:1.55em}
/* Molded controller parts. */
:is(#la,#la-skip) .mold{position:relative;display:grid;place-items:center;flex:none;box-sizing:border-box;color:#fff;font:850 1.45em/1 var(--face);font-style:normal;text-shadow:0 .08em .1em #000;
 background:radial-gradient(ellipse at 44% 0%,#596573 0,#2b333f 38%,#131925 75%);border:.08em solid #9ca9ba;
 box-shadow:inset 0 .12em .08em #ffffff42,inset 0 -.18em .14em #020610a1,0 .14em 0 #070b11,0 .2em .3em #0008}
:is(#la,#la-skip) .face{width:2.25em;height:2.25em;border-radius:50%}
:is(#la,#la-skip) .face.dot::before{content:"";width:.5em;height:.5em;border-radius:50%;background:#fff;box-shadow:0 -1.15em #ffffff55,.58em -.58em #ffffff55,-.58em -.58em #ffffff55;transform:translateY(.58em) rotate(0)}
:is(#la,#la-skip) .face.dot{rotate:-90deg}
:is(#la,#la-skip) .trig{width:2.6em;height:2.05em;border-radius:1.2em 1.2em .35em .35em/1.35em 1.35em .35em .35em;font-size:1.3em}
:is(#la,#la-skip) .trig::after{content:"";position:absolute;left:.4em;right:.4em;top:.22em;height:.16em;border-radius:1em;background:#ffffff40}
:is(#la,#la-skip) .stk{width:2.35em;height:2.35em;border-radius:50%;font-size:1.3em;
 background:radial-gradient(circle,#3a4452 0 52%,#1a212c 54% 62%,#2d3643 64%,#121822 78%)}
:is(#la,#la-skip) .stk::before,:is(#la,#la-skip) .stk::after{content:"";position:absolute;top:50%;width:0;height:0;border:.32em solid transparent;margin-top:-.32em}
:is(#la,#la-skip) .stk[data-dir=lr]::before{right:calc(100% + .14em);border-right:.42em solid #fff;border-left:0}
:is(#la,#la-skip) .stk[data-dir=lr]::after{left:calc(100% + .14em);border-left:.42em solid #fff;border-right:0}
:is(#la,#la-skip) .stk[data-dir=lr]{margin:0 .75em}
:is(#la,#la-skip) .stk[data-dir=up]::before{top:auto;bottom:calc(100% + .12em);left:50%;margin:0 0 0 -.32em;border-bottom:.42em solid #fff;border-top:0}
:is(#la,#la-skip) .stk[data-dir=down]::before{top:calc(100% + .12em);left:50%;margin:0 0 0 -.32em;border-top:.42em solid #fff;border-bottom:0}
:is(#la,#la-skip) .stk[data-dir=up],:is(#la,#la-skip) .stk[data-dir=down]{margin:.5em 0}
:is(#la,#la-skip) .stk[data-dir=press]{--p:0;box-shadow:0 0 0 .16em #0009,0 0 0 .3em #ffffff30}
:is(#la,#la-skip) .stk[data-dir=press]::before{top:auto;bottom:calc(100% + .1em);left:50%;margin:0 0 0 -.32em;border-top:.42em solid #fff;border-bottom:0}
:is(#la,#la-skip) .stk[data-dir=press]::after{inset:-.3em;width:auto;height:auto;margin:0;border:0;border-radius:50%;top:-.3em;
 background:conic-gradient(var(--ahead) calc(var(--p)*1turn),transparent 0);-webkit-mask:radial-gradient(circle,transparent 62%,#000 64%);mask:radial-gradient(circle,transparent 62%,#000 64%)}
:is(#la,#la-skip) .stk[data-dir=press]{margin-top:.5em}
:is(#la,#la-skip) .start{width:1.75em;height:1.75em;border-radius:50%;font-size:1.3em}
:is(#la,#la-skip) .start.pill{width:2.5em;height:1.25em;border-radius:.7em}
:is(#la,#la-skip) .start svg{width:62%;height:62%;fill:none;stroke:#fff;stroke-width:2.6;stroke-linecap:round}
:is(#la,#la-skip) .start.pill svg{width:1.05em;height:1.05em}
:is(#la,#la-skip) .start b{font:850 .62em/1 var(--face);letter-spacing:.04em}
:is(#la,#la-skip) .start i{font:400 1.35em/1 var(--face);font-style:normal}
/* Touch: a small copy of the on-screen button and a chevron towards it. */
#la .tb{display:grid;place-items:center;min-width:2.9em;height:2.9em;padding:0 .5em;border-radius:23%;border:.1em solid #ffffffcc;background:#ffffff1a;font:italic 700 1.35em/1 var(--display);color:#fff}
#la .tb.round{border-radius:50%;padding:0;width:2.9em}
#la .tb svg{width:1.4em;height:1.4em;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
#la .to{width:1.6em;height:1.6em;fill:none;stroke:#fff;stroke-width:3;stroke-linecap:round;stroke-linejoin:round;opacity:.9}
#touch-drive button[data-la]{border-color:#fff!important;background:#ffffff33!important;box-shadow:0 0 0 3px #fff6,0 0 18px #fff5!important}
html:has(#trial[data-lesson]) body[data-intro] #touch-drive button:not([data-la]){animation:none;border-color:#ffffff4d}
html:has(#trial[data-lesson]) body[data-intro] #touch-drive [data-tip]::after{content:none}
/* Skip: quiet, top right, held for half a second; a tap on touch. */
#la-skip{position:absolute;right:3.4rem;top:3rem;display:flex;align-items:center;gap:.8rem;font:italic 800 1.8rem/1 var(--display);letter-spacing:.05em;color:#dfe5ecb0;pointer-events:none;
 border:0;background:none;padding:0;text-transform:uppercase}
#la-skip .mold{font-size:.85rem}
#la-skip .cap{font-size:1.45rem;background:#dfe5ec}
#la-skip .fill{position:absolute;left:0;right:0;bottom:-.7rem;height:.28rem;background:#fff;transform-origin:0 50%;transform:scaleX(var(--s,0))}
body:not(:is([data-trial=running],[data-trial=countdown])) #la-skip,body:not([data-view=drive]) #la-skip{display:none}
#trial[data-input=pad] #la-skip .kb,#trial:not([data-input=pad]) #la-skip .gp{display:none}
html[data-touch] #la-skip{right:auto;left:50%;translate:-50% 0;top:calc(env(safe-area-inset-top) + 8px);min-height:36px;padding:0 16px;border-radius:18px;border:1px solid #ffffff4d;background:#0a0d1299;
 font:italic 800 15px/1 var(--display);color:#fff;pointer-events:auto;cursor:pointer;-webkit-tap-highlight-color:transparent}
html[data-touch] #la-skip :is(.kb,.gp,.fill){display:none}
html[data-touch] #la{font-size:8.6px;top:calc(50% + 14px)}
@media(orientation:portrait){html[data-touch] #la{top:auto;bottom:calc(env(safe-area-inset-bottom) + 210px)}}
/* The run underneath is untimed: no clock, gap, splits or hit charges. The plate carries the help and Recover. */
#trial[data-lesson] :is(#trial-top,#trial-pen,#trial-banner,#trial-help,#trial-rescue,#trial-hold){display:none!important}
@media(prefers-reduced-motion:no-preference){
 #la .p.in{animation:la-in .2s cubic-bezier(.2,.9,.2,1) both}
 #la .p[data-tone=hot].in{animation:la-slam .24s cubic-bezier(.3,1.5,.5,1) both}
 #la .p[data-tone=hot] .g>*{animation:la-press .5s ease-in-out infinite alternate}
 #la .p[data-tone=done] .ok{animation:la-pop .26s cubic-bezier(.3,1.6,.5,1) both}
 #touch-drive button[data-la]{animation:la-glow .7s ease-in-out infinite alternate!important}
}
@keyframes la-in{from{opacity:0;transform:translateY(.9em)}to{opacity:1;transform:none}}
@keyframes la-slam{from{transform:scale(1.16)}to{transform:none}}
@keyframes la-press{to{transform:translateY(.12em) scale(.94);filter:brightness(1.25)}}
@keyframes la-pop{from{transform:scale(.4)}to{transform:none}}
@keyframes la-glow{to{box-shadow:0 0 0 6px #fff3,0 0 26px #fff7}}
`;

// Face-button legend colours by family, at the B position (the skip button).
const TINT={xbox:'#ff6b5e',ps:'#ff8a93',switch:'#fff',generic:'#fff'};
const family=l=>l.RT==='R2'?'ps':l.RT==='ZR'?'switch':l.A==='A'?'xbox':'generic';

export function createLesson(host){
  let box=null,plate=null,skipEl=null,skipFill=null,style=null;
  const done={gas:0,steer:0,pause:0,brake:0,recover:0};
  let steerTime=0,brakeTime=0,bp=1090,seenRecoveries=-1,shown=null,showFor=0;
  let tick=0,tickStep=null,finishIn=-1,stallFor=0,gasHint=false,litSounded=false;
  let skipHold=0,skipKeys=false,skipPadArmed=false,skipTapped=false,r3Hold=0,arrows=false;
  // What the plate shows now; render() compares against these.
  let rStep=null,rTone='',rDevice='',rLabels=null,rStick=false,rArrows=false,rBars=-1,rP=-1,rSkipS=-1,rSkipDev='';
  let hot=[];

  function build(){
    style=document.createElement('style');style.textContent=css;
    box=document.createElement('div');box.id='la';box.setAttribute('role','status');box.setAttribute('aria-live','polite');
    skipEl=document.createElement(host.touch?'button':'div');skipEl.id='la-skip';
    if(host.touch){skipEl.type='button';skipEl.tabIndex=-1;skipEl.addEventListener('click',e=>{e.preventDefault();skipTapped=true;});}
    host.root.append(style,box,skipEl);
  }
  function onKey(e){
    if(e.code==='Enter'||e.code==='NumpadEnter'||e.code==='Tab'){
      if(e.type==='keyup'){skipKeys=false;return;}
      const live=document.body.dataset.trial;
      if(live!=='running'&&live!=='countdown'||document.body.dataset.view!=='drive')return;
      if(e.code==='Tab')e.preventDefault();
      if(!e.repeat)skipKeys=true;
      return;
    }
    if(e.type!=='keydown')return;
    const a=e.code.startsWith('Arrow'),w=e.code==='KeyW'||e.code==='KeyA'||e.code==='KeyS'||e.code==='KeyD';
    if(a||w)arrows=a;
  }

  // ---- Drawn controls --------------------------------------------------------
  function padGlyph(step,l,stick){
    const fam=family(l);
    // The player's own buttons for gas and brake (Tools/bindings.js through the host).
    const bn=id=>buttonName(host.button?.(id)??(id==='gas'?7:6),l);
    if(step==='gas')return stick?`<i class="mold stk" data-dir="up">L</i>`:`<i class="mold trig">${bn('gas')}</i>`;
    if(step==='brake')return stick?`<i class="mold stk" data-dir="down">L</i>`:`<i class="mold trig">${bn('brake')}</i>`;
    if(step==='steer')return `<i class="mold stk" data-dir="lr">L</i>`;
    if(step==='recover')return `<i class="mold stk" data-dir="press">R</i>`;
    if(step==='pause'){
      if(fam==='switch')return `<i class="mold start"><i>+</i></i>`;
      if(fam==='xbox')return `<i class="mold start">${svg(ICON.menu)}</i>`;
      if(fam==='ps')return `<i class="mold start pill">${svg(ICON.menu)}</i>`;
      return `<i class="mold start pill"><b>START</b></i>`;
    }
    return '';
  }
  function faceB(l){
    const fam=family(l);
    return fam==='generic'?`<i class="mold face dot"></i>`:`<i class="mold face" style="color:${TINT[fam]}">${l.B}</i>`;
  }
  // The player's own keys (Tools/bindings.js through the host): the arrow set when
  // they drive on it, else the first key of each action.
  const kn=id=>{const k=host.keys?.(id)??[];return (arrows&&k[1]?k[1]:k[0])??'';};
  const capOf=id=>{const n=kn(id);return `<i class="cap${n.length>3?' sm':''}">${n}</i>`;};
  function keyGlyph(step){
    if(step==='gas')return capOf('gas');
    if(step==='brake')return capOf('brake');
    if(step==='steer')return capOf('left')+capOf('right');
    if(step==='recover')return capOf('recover');
    if(step==='pause')return `<i class="cap sm">Esc</i>`;
    return '';
  }
  const pointer=dir=>svg(dir==='left'?ICON.left:dir==='up'?ICON.upright:ICON.right,'to');
  function touchGlyph(step){
    // Judges: the word already names the pedal; the arrow points at the real, glowing button.
    if(step==='gas'||step==='brake')return pointer('right');
    if(step==='steer')return `${pointer('left')}<i class="tb">${svg(ICON.left)}</i><i class="tb">${svg(ICON.right)}</i>`;
    if(step==='recover')return `<i class="tb round">${svg(ICON.recover)}</i>${pointer('up')}`;
    if(step==='pause')return `<i class="tb round">${svg(ICON.pause)}</i>${pointer('up')}`;
    return '';
  }
  const WORD={gas:'Gas',steer:'Steer',brake:'Brake',recover:'Recover',pause:'Pause'};
  const TOUCH={gas:['ArrowUp'],brake:['ArrowDown'],steer:['ArrowLeft','ArrowRight'],recover:['recover'],pause:['pause']};

  function lightTouch(step){
    for(const b of hot)b.removeAttribute('data-la');
    hot=[];
    if(!host.touch||!step)return;
    for(const c of TOUCH[step]){
      const b=document.querySelector(`#touch-drive [data-control="${c}"]`);
      if(b){b.setAttribute('data-la','');hot.push(b);}
    }
  }

  // ---- Rendering: touch the DOM only when something changed ---------------------
  function render(step,tone,bars){
    const device=host.device(),l=device==='pad'?host.labels():rLabels,stick=device==='pad'?host.stick():rStick;
    const fresh=step!==rStep,restyle=fresh||device!==rDevice||l!==rLabels||stick!==rStick||arrows!==rArrows;
    if(!step){
      if(plate&&!plate.classList.contains('gone'))plate.classList.add('gone');
      if(rStep)lightTouch(null);
      rStep=null;rTone='';
      return;
    }
    if(restyle||tone!==rTone&&(tone==='hot'||rTone==='hot'&&tone!=='done')){
      const glyph=device==='pad'?padGlyph(step,l,stick):device==='touch'?touchGlyph(step):keyGlyph(step);
      const extra=step==='brake'||bars>=0?`<span class="bars"><i></i><i></i><i></i></span>`:'';
      const next=document.createElement('div');
      next.className='p'+(fresh||tone==='hot'&&rTone!=='hot'?' in':'');
      next.innerHTML=`<span class="g">${glyph}</span><span class="ok">${svg(ICON.tick)}</span><span class="w">${WORD[step]}</span>${extra}`;
      next.dataset.tone=tone;
      if(plate)plate.replaceWith(next);else box.append(next);
      plate=next;rBars=-2;rP=-1;
      if(step!==rStep||device!==rDevice)lightTouch(device==='touch'||host.touch?step:null);
    }else if(tone!==rTone)plate.dataset.tone=tone;
    rStep=step;rTone=tone;rDevice=device;rLabels=l;rStick=stick;rArrows=arrows;
    if(bars!==rBars){
      const b=plate.querySelector('.bars');
      if(b){b.hidden=bars<0;for(let i=0;i<3;i++)b.children[i].classList.toggle('off',i>=bars);}
      rBars=bars;
    }
  }
  function renderSkip(device,s){
    const l=device==='pad'?host.labels():null;
    const key=device+(l?l.B:'');
    if(key!==rSkipDev){
      rSkipDev=key;
      skipEl.innerHTML=host.touch?'Skip':`<span class="kb"><i class="cap">Enter</i></span><span class="gp">${faceB(l??host.labels())}</span>Skip<i class="fill"></i>`;
      skipFill=skipEl.querySelector('.fill');rSkipS=-1;
    }
    const q=Math.round(s*20)/20;
    if(skipFill&&q!==rSkipS){skipFill.style.setProperty('--s',q);rSkipS=q;}
  }

  function reset(){
    for(const k in done)done[k]=0;
    steerTime=brakeTime=showFor=tick=stallFor=skipHold=r3Hold=0;bp=1090;seenRecoveries=-1;shown=null;
    tickStep=null;finishIn=-1;gasHint=false;litSounded=false;skipTapped=false;skipKeys=false;skipPadArmed=false;
    rStep=null;rTone='';rDevice='';rBars=-1;rSkipDev='';
    if(plate){plate.remove();plate=null;}
    lightTouch(null);
  }
  // 1: done with a tick on the plate; 2: passed quietly.
  function complete(step,ticked){
    if(done[step])return;
    done[step]=ticked?1:2;
    if(ticked){tick=.62;tickStep=step;host.sound('move');}
  }

  return {
    start(){
      if(!box)build();
      reset();
      box.hidden=false;skipEl.hidden=false;
      removeEventListener('keydown',onKey,true);removeEventListener('keyup',onKey,true);
      addEventListener('keydown',onKey,true);addEventListener('keyup',onKey,true);
    },
    frame(dt,info,c){
      if(!box)return null;
      const st=info.state,s=info.s,v=info.speed,device=host.device();
      if(seenRecoveries<0||st==='countdown'||info.recoveries<seenRecoveries)seenRecoveries=info.recoveries;
      // ---- Skip -------------------------------------------------------------------
      let padB=false,padR3=false;
      if(device==='pad'&&st!=='paused'){
        const pad=connectedPad();
        if(pad){padB=!!pad.buttons[1]?.pressed;padR3=!!pad.buttons[11]?.pressed;}
        if(!padB)skipPadArmed=true;
      }else skipPadArmed=false;
      const holding=st!=='paused'&&(skipKeys||padB&&skipPadArmed);
      skipHold=holding?skipHold+dt:0;
      renderSkip(device,Math.min(1,skipHold/.55));
      if(skipTapped||skipHold>=.55){skipTapped=false;return 'skip';}

      // ---- Progress -------------------------------------------------------------
      if(st==='paused'){
        if(!done.pause)complete('pause',shown==='pause');
        return null;
      }
      if(st==='running'){
        const moving=Math.abs(v)>2;
        // Judges: show the steering keys for a second before ticking them.
        if(moving&&shown==='steer'&&showFor>=1&&(Math.abs(c.steer||0)>.3||c.keySteer))steerTime+=dt;
        if(!done.gas&&v>6)complete('gas',true);
        if(done.gas&&!done.steer&&steerTime>=.6)complete('steer',shown==='steer');
        if(info.recoveries>seenRecoveries){seenRecoveries=info.recoveries;complete('recover',shown==='recover');}
        // The brake point: where a firm stop gets the car to 40 km/h by the
        // tight part of the corner. It only moves earlier as the car speeds up.
        if(!done.brake&&s>700){
          const u=Math.max(v,11),at=1125-(u*u-121)/13-.35*u;
          if(s<bp)bp=Math.min(bp,Math.max(990,Math.min(1090,at)));
          if(s>bp-45&&v>1.5&&c.brake>.35)brakeTime+=dt;
          if(brakeTime>=.25)complete('brake',true);
          else if(s>1285)complete('brake',false);
        }
        if(done.steer!==1&&s>1285)done.steer||=2;
        stallFor=done.gas&&Math.abs(v)<1.5&&!info.trouble&&!(c.throttle>.1)?stallFor+dt:0;
      }

      // ---- What the plate shows --------------------------------------------------
      let step=null,tone='',bars=-1;
      if(tick>0){
        tick-=dt;step=tickStep;tone='done';
        if(tick<=0)tickStep=null;
      }
      if(!step){
        const brakeZone=!done.brake&&s>=bp-150&&s<1285;
        const late=s>=1230;
        if(info.trouble&&st==='running'){step='recover';tone='hot';}
        else if(!done.gas)step='gas',tone=st==='countdown'?'ready':'';
        else if(stallFor>3){step='gas';}
        else if(!done.steer)step='steer';
        else if(brakeZone){
          const left=bp-s;
          if(left<=0){step='brake';tone='hot';
            if(!litSounded){litSounded=true;host.sound('count');}}
          else{
            // Too slow to need the brake: ask for speed first, not near the point.
            if(left<60||v>16)gasHint=false;else if(v<13)gasHint=true;
            step=gasHint?'gas':'brake';bars=left>100?3:left>50?2:1;
          }
        }
        else if(!done.pause&&s>=560&&s<bp-190)step='pause';
        else if(!done.recover&&late)step='recover';
        else if(!done.pause&&late)step='pause';
      }
      // A late step that is ignored for nine seconds is let go: never stall.
      if(step&&step===shown&&tone!=='done'){
        showFor+=st==='running'?dt:0;
        if(showFor>9&&s>=1230&&(step==='pause'||step==='recover')&&!info.trouble){done[step]=2;step=null;}
      }else if(tone!=='done')showFor=0;
      if(tone!=='done')shown=step;
      render(step,tone,bars);
      // Recover on a pad is a hold: fill the ring while R3 is down.
      if(step==='recover'&&device==='pad'&&plate){
        r3Hold=padR3?r3Hold+dt:0;
        const q=Math.round(Math.min(1,r3Hold/.75)*20)/20;
        if(q!==rP){rP=q;plate.querySelector('.stk')?.style.setProperty('--p',q);}
      }

      // ---- Finish -----------------------------------------------------------------
      if(st==='running'&&tick<=0){
        const all=done.gas&&done.steer&&done.brake&&done.recover&&done.pause;
        if(all||s>1750){
          if(finishIn<0)finishIn=.35;
          if((finishIn-=dt)<=0)return 'done';
        }
      }
      return null;
    },
    stop(){
      removeEventListener('keydown',onKey,true);removeEventListener('keyup',onKey,true);
      if(!box)return;
      lightTouch(null);
      if(plate){plate.remove();plate=null;}
      rStep=null;rTone='';
      box.hidden=true;skipEl.hidden=true;
    },
  };
}
