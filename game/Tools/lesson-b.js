// First-run lesson, build b: a step rail. Four slabs off the left edge
// (steer, brake, recover, pause); the active one opens to its drawn
// buttons and ticks off when done, so progress and the next skill are
// always in view. The brake step counts down three boards with beeps
// to the brake point, then flashes. Trouble on the road pulls Recover
// forward. A step that is ignored moves on after a while (hollow mark).
import {connectedPad} from './gamepad.js';

const STEPS=['steer','brake','recover','pause'];
const VERB={steer:'Steer',brake:'Brake',recover:'Recover',pause:'Pause',gas:'Gas'};
// Brake for the corner that tightens from 1050 m; if that is missed, the 1550 m one.
const CORNERS=[{entry:1050,from:820,end:1275},{entry:1550,from:1390,end:1620}];
const SLOW=14;          // m/s (50 km/h): slow enough for the corner
const WAIT=15;          // seconds an ignored recover/pause step waits before moving on
const u=n=>`calc(var(--u)*${n})`;

const css=`
#lesson-b{--u:1rem;--k:.1763;position:absolute;left:0;top:${u(17)};display:flex;flex-direction:column;align-items:flex-start;gap:${u(.4)};
 font:italic 800 ${u(2.3)}/1 var(--display);color:#b9c4d0;text-transform:uppercase;letter-spacing:.02em;white-space:nowrap;pointer-events:none;
 transition:transform .3s var(--out),opacity .3s var(--out)}
#lesson-b.off{transform:translateX(-105%);opacity:0;transition-duration:.2s}
#lesson-b[hidden]{display:none}
body[data-trial=paused] #lesson-b,body:not([data-view=drive]) #lesson-b{visibility:hidden}
html[data-touch] #lesson-b{--u:clamp(5.5px,1.85vh,9px);top:calc(env(safe-area-inset-top) + ${u(7)})}
/* The run underneath is untimed: no clock, splits, wall charges or first-run strip. */
#trial[data-lesson] :is(#trial-top,#trial-banner,#trial-pen,#trial-help,#trial-rescue){display:none!important}
body:has(#trial[data-lesson]) #touch-drive button{animation:none}
body:has(#trial[data-lesson]) #touch-drive [data-tip]::after{display:none}
/* A step: a slab off the left edge, its far end cut at 10 degrees. */
.lb-st{--lh:${u(3.4)};position:relative;isolation:isolate;display:flex;align-items:center;gap:${u(1.1)};height:var(--lh);min-width:${u(17)};
 padding:0 calc(var(--lh)*var(--k) + ${u(2.2)}) 0 ${u(2.6)};background:linear-gradient(90deg,rgba(10,13,18,.8),rgba(10,13,18,.58));
 clip-path:polygon(0 0,100% 0,calc(100% - var(--lh)*var(--k)) 100%,0 100%)}
.lb-st>b{font:inherit}
.lb-mk{position:relative;flex:none;width:${u(1.5)};height:${u(1.9)};transform:skewX(-10deg);box-shadow:inset 0 0 0 ${u(.22)} #7d8b9c}
.lb-st.ok{color:#dfe6ee}
.lb-st.ok .lb-mk{background:var(--ahead);box-shadow:none}
.lb-st.ok .lb-mk::after{content:"";position:absolute;left:28%;top:16%;width:30%;height:52%;border:solid var(--ink);border-width:0 ${u(.28)} ${u(.28)} 0;transform:skewX(10deg) rotate(42deg)}
.lb-st.miss{color:#8f9bab}
.lb-st.miss .lb-mk::after{content:"";position:absolute;left:25%;right:25%;top:calc(50% - ${u(.12)});height:${u(.24)};background:#7d8b9c}
.lb-st.just .lb-mk{animation:lb-pop .4s var(--over)}
@keyframes lb-pop{from{transform:skewX(-10deg) scale(1.9)}}
/* The active step opens: a taller plate, the verb, the device's own buttons. */
.lb-st.on{--lh:${u(6.6)};gap:${u(1.5)};padding-left:${u(3)};background:var(--plate);color:#fff;font-size:${u(3.8)};font-weight:900}
.lb-st.on::before{content:"";position:absolute;left:0;top:0;bottom:0;width:${u(.55)};background:var(--accent)}
.lb-st.on .lb-mk{box-shadow:inset 0 0 0 ${u(.22)} #fff}
.lb-st.on:not(.ok,.miss) .lb-mk{background:var(--accent);box-shadow:none}
.lb-do{display:none;align-items:center;gap:${u(.7)}}
.lb-st.on .lb-do{display:flex;animation:lb-in .22s var(--out) both}
.lb-st.on>b{animation:lb-in .18s var(--out) both}
@keyframes lb-in{from{opacity:0;transform:translateX(${u(-1.2)})}}
.lb-do em{margin-left:${u(.3)};font:italic 800 ${u(2.3)}/1 var(--display);color:var(--mute);text-transform:none;letter-spacing:.01em}
/* The brake point: three boards go out with the beeps, then the plate flashes. */
.lb-bd{display:none;gap:${u(.45)};margin-left:${u(.6)}}
.lb-st.on .lb-bd{display:flex}
.lb-bd i{width:${u(.85)};height:${u(3.2)};background:#ffffff2b;transform:skewX(-10deg)}
.lb-bd i.lit{background:#fff}
.lb-st.now::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,var(--accent),var(--deep));animation:lb-flash .3s ease-in-out infinite alternate}
@keyframes lb-flash{from{opacity:1}to{opacity:.35}}
/* Skip: quiet, under the rail. */
.lb-skip{display:flex;align-items:center;gap:${u(.8)};height:${u(3.4)};margin-top:${u(.5)};padding:0 ${u(2.2)} 0 ${u(2.6)};border:0;background:rgba(10,13,18,.55);
 clip-path:polygon(0 0,100% 0,calc(100% - ${u(.6)}) 100%,0 100%);
 font:italic 800 ${u(2)}/1 var(--display);color:#a6b2bf;text-transform:uppercase;letter-spacing:.04em;opacity:.85}
.lb-skip .lb-cap{min-width:${u(2.6)};height:${u(2.6)};font-size:${u(1.9)};background:#c3ceda}
.lb-skip :is(.lb-face,.lb-tb){scale:.72}
body[data-mouse=on] .lb-skip{pointer-events:auto;cursor:pointer}
html[data-touch] .lb-skip{pointer-events:auto;-webkit-tap-highlight-color:transparent}
/* Keys: white caps with a cut corner, as on the prompt bar. */
.lb-cap{position:relative;display:grid;place-items:center;flex:none;min-width:${u(3.7)};height:${u(3.7)};padding:0 ${u(.85)};background:#fff;color:var(--ink);
 font:normal 800 ${u(2.7)}/1 var(--display);letter-spacing:.02em;clip-path:polygon(0 0,100% 0,100% calc(100% - ${u(.8)}),calc(100% - ${u(.8)}) 100%,0 100%);transition:transform 60ms,background-color 60ms}
.lb-cap.wide{font-size:${u(2.2)};letter-spacing:.04em}
.lb-cap.got{background:var(--ahead)}
.lb-cap.down{background:#aebccb;transform:translateY(${u(.22)})}
/* Pad: molded parts. Sticks, triggers, face buttons, the menu button. */
.lb-stk{position:relative;flex:none;width:${u(5.2)};height:${u(5.2)};border-radius:50%;margin:0 ${u(1.5)};
 background:radial-gradient(circle,#0b0f15 0 58%,#2c3440 61% 64%,#0e131a 66% 86%,#68778b 88% 93%,#1b222c 95%)}
.lb-stk b{position:absolute;inset:16%;display:grid;place-items:center;border-radius:50%;color:#fff;font:normal 850 ${u(1.9)}/1 var(--face);text-shadow:0 ${u(.1)} ${u(.14)} #000;
 background:radial-gradient(circle at 46% 32%,#69778a 0,#313a47 40%,#161c26 78%);box-shadow:inset 0 0 0 ${u(.36)} #0a0e14aa,inset 0 0 0 ${u(.5)} #4b5767,0 ${u(.18)} ${u(.3)} #000a;
 transform:translate(var(--x,0),var(--y,0));transition:transform 70ms}
.lb-stk::before,.lb-stk::after{position:absolute;width:${u(1.2)};height:${u(1.6)};background:#fff;opacity:.9}
.lb-stk.lr::before,.lb-stk.lr::after{content:"";top:calc(50% - ${u(.8)})}
.lb-stk.lr::before{left:${u(-1.45)};clip-path:polygon(0 50%,100% 0,100% 100%)}
.lb-stk.lr::after{right:${u(-1.45)};clip-path:polygon(100% 50%,0 0,0 100%)}
.lb-stk.up::before,.lb-stk.down::before{content:"";left:calc(50% - ${u(.65)});width:${u(1.3)};height:${u(1.05)}}
.lb-stk.up::before{top:${u(-1.25)};clip-path:polygon(50% 0,100% 100%,0 100%)}
.lb-stk.down::before{bottom:${u(-1.25)};clip-path:polygon(50% 100%,100% 0,0 0)}
.lb-stk.press::before{content:"";left:calc(50% - ${u(.65)});top:${u(-1.3)};width:${u(1.3)};height:${u(1.05)};clip-path:polygon(0 0,50% 55%,100% 0,100% 40%,50% 100%,0 40%)}
.lb-stk.got::before,.lb-stk.got::after{background:var(--ahead)}
.lb-stk.l-got::before,.lb-stk.r-got::after{background:var(--ahead)}
.lb-ring{position:absolute;inset:${u(-.45)};border-radius:50%;background:conic-gradient(var(--ahead) calc(var(--p,0)*1turn),transparent 0);
 mask:radial-gradient(circle,transparent 62%,#000 64%);-webkit-mask:radial-gradient(circle,transparent 62%,#000 64%)}
.lb-trg{position:relative;flex:none;width:${u(4.1)};height:${u(4.5)};overflow:hidden;display:grid;place-items:end center;padding-bottom:${u(.75)};box-sizing:border-box;
 border-radius:${u(2)} ${u(2)} ${u(.6)} ${u(.6)};border:${u(.12)} solid #9ca9ba;color:#fff;font:normal 850 ${u(1.7)}/1 var(--face);text-shadow:0 ${u(.1)} ${u(.14)} #000;
 background:linear-gradient(180deg,#5d6879,#2a323e 45%,#131925);box-shadow:inset 0 ${u(.2)} ${u(.12)} #ffffff42,inset 0 ${u(-.26)} ${u(.2)} #020610a1}
.lb-trg b{position:relative;font:inherit}
.lb-trg s{position:absolute;inset:0;background:linear-gradient(#ffffff70,#ffffff30);transform-origin:bottom;transform:scaleY(var(--v,0))}
.lb-face{position:relative;display:grid;place-items:center;flex:none;width:${u(3.8)};height:${u(3.8)};border-radius:50%;box-sizing:border-box;
 background:radial-gradient(ellipse at 44% 0%,#596573 0,#2b333f 38%,#131925 75%);border:${u(.12)} solid #9ca9ba;
 box-shadow:inset 0 ${u(.18)} ${u(.12)} #ffffff42,inset 0 ${u(-.26)} ${u(.2)} #020610a1,0 ${u(.21)} 0 #070b11;
 color:var(--c,#fff);font:normal 850 ${u(2.2)}/1 var(--face);text-shadow:0 ${u(.1)} ${u(.16)} #000}
.lb-face svg{width:62%;height:62%;fill:none;stroke:var(--c);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.lb-face.dots::before{content:"";width:${u(.72)};height:${u(.72)};border-radius:50%;background:#fff;transform:translateX(${u(.82)});
 box-shadow:${u(-1.64)} 0 #ffffff55,${u(-.82)} ${u(-.82)} #ffffff55,${u(-.82)} ${u(.82)} #ffffff55}
.lb-menu{display:grid;place-items:center;flex:none;width:${u(3.2)};height:${u(3.2)};border-radius:50%;box-sizing:border-box;border:${u(.12)} solid #9ca9ba;
 background:radial-gradient(ellipse at 44% 0%,#596573 0,#2b333f 45%,#131925 80%);box-shadow:inset 0 ${u(.16)} ${u(.1)} #ffffff3a,0 ${u(.2)} 0 #070b11;color:#fff;font:normal 850 ${u(2.2)}/1 var(--face)}
.lb-menu.pill{width:${u(2.5)};height:${u(4)};border-radius:${u(1.25)}}
.lb-menu.word{width:auto;height:${u(2.8)};padding:0 ${u(1)};border-radius:${u(1.4)};font-size:${u(1.45)};letter-spacing:.04em}
.lb-menu svg{width:${u(1.5)};height:${u(1.5)};stroke:#fff;stroke-width:2.6;stroke-linecap:round;fill:none}
/* Touch: small copies of the on-screen buttons, and the real ones light up. */
.lb-tb{display:grid;place-items:center;flex:none;width:${u(4)};height:${u(4)};border-radius:23%;border:max(1px,${u(.14)}) solid #fff;background:#ffffff1f;
 color:#fff;font:italic 700 ${u(1.45)}/1 var(--display);letter-spacing:.02em}
.lb-tb.ped{height:${u(4.6)};width:${u(5.2)};border-radius:${u(1)}}
.lb-tb.rnd{border-radius:50%}
.lb-tb svg{width:52%;height:52%;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.lb-tb.down{background:#ffffff59}
body:has(#trial[data-lb]) #touch-drive :is(.steer,.pedals,.utility) button{opacity:.55}
body:has(#trial[data-lb=steer]) #touch-drive .steer button,
body:has(#trial[data-lb=gas]) #touch-drive [data-control=ArrowUp],
body:has(#trial[data-lb=brake]) #touch-drive [data-control=ArrowDown],
body:has(#trial[data-lb=recover]) #touch-drive [data-control=recover],
body:has(#trial[data-lb=pause]) #touch-drive [data-control=pause]{opacity:1;border-color:#fff;border-width:2px;animation:lb-touch 1s ease-in-out infinite}
@keyframes lb-touch{50%{background:#ffffff38;box-shadow:0 0 0 6px #ffffff40}}
@media(prefers-reduced-motion:reduce){
 #lesson-b,#lesson-b *{animation:none!important;transition:none!important}
 body:has(#trial[data-lb]) #touch-drive button{animation:none!important}
 .lb-st.now::after{opacity:.8}
}`;

// ---- Drawn buttons ------------------------------------------------------------------
const svg=(d,v='0 0 24 24')=>`<svg viewBox="${v}" aria-hidden="true">${d}</svg>`;
const cap=(k,cls='')=>`<i class="lb-cap${cls}">${k}</i>`;
const stick=(side,mode)=>`<i class="lb-stk ${mode}"><b>${side}</b></i>`;
const trigger=t=>`<i class="lb-trg"><s></s><b>${t}</b></i>`;
const LINES=svg('<path d="M5 7h14M5 12h14M5 17h14"/>');
const PS={'×':['#8fb4ff','<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'],'○':['#ff7d88','<circle cx="12" cy="12" r="6"/>'],
  '□':['#f3a0d9','<rect x="6.5" y="6.5" width="11" height="11"/>'],'△':['#4fd8b0','<path d="M12 5.8l6.6 11.4H5.4Z"/>']};
const XBOX={A:'#7fd04b',B:'#ff5d55',X:'#4ea8ff',Y:'#ffd33d'};
const family=L=>L.A==='×'?'ps':L.A==='↓'?'generic':L.A==='B'?'switch':'xbox';
function face(pos,L){
  const k=L[pos],f=family(L);
  if(f==='ps'){const [c,d]=PS[k];return `<i class="lb-face" style="--c:${c}">${svg(d)}</i>`;}
  if(f==='generic')return `<i class="lb-face dots" style="rotate:${{B:0,A:90,X:180,Y:270}[pos]}deg"></i>`;
  return `<i class="lb-face" style="--c:${f==='xbox'?XBOX[k]:'#fff'}">${k}</i>`;
}
function menuButton(L){
  const f=family(L);
  if(f==='switch')return `<i class="lb-menu">${svg('<path d="M12 6v12M6 12h12"/>')}</i>`;
  if(f==='ps')return `<i class="lb-menu pill">${LINES}</i>`;
  if(f==='xbox')return `<i class="lb-menu">${LINES}</i>`;
  return `<i class="lb-menu word">${L.Start}</i>`;
}
const TOUCH={
  gas:'<i class="lb-tb ped">GAS</i>',
  steer:`<i class="lb-tb" data-d="l">${svg('<path d="m15 5-7 7 7 7"/>')}</i><i class="lb-tb" data-d="r">${svg('<path d="m9 5 7 7-7 7"/>')}</i>`,
  brake:'<i class="lb-tb ped">BRAKE</i>',
  recover:`<i class="lb-tb rnd">${svg('<path d="M3 4v6h6M3 10a9 9 0 1 1 2 8M9 15l3-6 3 6-3-1Z"/>')}</i>`,
  pause:`<i class="lb-tb rnd">${svg('<path stroke-width="4" d="M8 5v14M16 5v14"/>')}</i>`,
};
// The buttons for one step on one device, as HTML.
function glyphs(step,dev,L,stk,cost){
  if(dev==='touch')return TOUCH[step];
  if(dev==='pad')switch(step){
    case 'gas':return stk?stick('L','up'):trigger(L.RT);
    case 'steer':return stick('L','lr');
    case 'brake':return stk?stick('L','down'):trigger(L.LT);
    case 'recover':return `<em>hold</em><i class="lb-stk press"><i class="lb-ring"></i><b>R</b></i><em>+${cost} s</em>`;
    case 'pause':return menuButton(L);
  }
  switch(step){
    case 'gas':return cap('W');
    case 'steer':return cap('A',' l')+cap('D',' r');
    case 'brake':return cap('S');
    case 'recover':return cap('Backspace',' wide')+`<em>+${cost} s</em>`;
    case 'pause':return cap('Esc',' wide');
  }
}
const skipGlyph=(dev,L)=>dev==='pad'?face('B',L):dev==='touch'?'':cap('Tab');

export function createLesson(host){
  let rail,rows,dos,boards,skipEl,built=false;
  // Progress survives a restart (R) inside one lesson; stop() clears it.
  const done={steer:0,brake:0,recover:0,pause:0};   // 0 to do, 1 done, 2 moved on
  let fresh=true,active=null,shown='',dev='',labels=null,stk=false,prevState='';
  let runT,stillT,leftT,rightT,lastRec,waitT,finT,skip,skipHold,r3Hold,justT,justRow,moved,askT=-1e9;
  let corner,bp,count,braking,brakedEarly,nowOn,liveA,liveB,liveC;

  function build(){
    built=true;
    const style=document.createElement('style');style.textContent=css;
    rail=document.createElement('div');rail.id='lesson-b';rail.hidden=true;
    rail.innerHTML=STEPS.map(k=>`<div class="lb-st" data-k="${k}"><i class="lb-mk"></i><b>${VERB[k]}</b><span class="lb-do"></span>${k==='brake'?'<span class="lb-bd"><i></i><i></i><i></i></span>':''}</div>`).join('')
      +`<button type="button" class="lb-skip" tabindex="-1"><span class="lb-do2"></span>Skip</button>`;
    host.root.append(style,rail);
    rows={};dos={};
    for(const el of rail.querySelectorAll('.lb-st')){rows[el.dataset.k]=el;dos[el.dataset.k]=el.querySelector('.lb-do');}
    boards=[...rows.brake.querySelectorAll('.lb-bd i')];
    skipEl=rail.querySelector('.lb-skip');
    skipEl.addEventListener('pointerdown',e=>{e.preventDefault();skip=true;});
  }
  // Only a pause the player asked for counts (not the game's own on blur or low frame rate).
  function onKey(e){
    if(e.repeat||!(prevState==='running'||prevState==='countdown'))return;
    if(e.code==='Escape')askT=performance.now();
    if(e.code!=='Tab')return;
    e.preventDefault();
    if(runT>.4)skip=true;
  }
  function onTap(e){if(e.target.closest?.('#touch-drive [data-control=pause],#trial-pausebtn'))askT=performance.now();}
  function resetRun(){
    runT=stillT=leftT=rightT=waitT=skipHold=r3Hold=justT=0;finT=-1;lastRec=0;skip=false;moved=false;
    corner=0;bp=CORNERS[0].entry-40;count=4;braking=0;brakedEarly=false;nowOn=false;
    liveA=liveB=liveC=NaN;
    for(const b of boards)b.classList.remove('lit');
    rows.brake.classList.remove('now');
  }
  function tick(k,how=1){
    if(done[k])return;
    done[k]=how;
    const el=rows[k];
    el.classList.add(how===1?'ok':'miss');
    if(how===1){el.classList.add('just');justRow=el;justT=.45;host.sound('split-ahead');}
    if(k==='brake'){el.classList.remove('now');nowOn=false;}
    waitT=0;
  }
  // Open one step: its row expands to the active device's buttons.
  function render(step,shownAs){
    if(active&&active!==step){rows[active].classList.remove('on','now');dos[active].textContent='';}
    active=step;shown=shownAs;
    const row=rows[step];
    row.classList.add('on');
    row.children[1].textContent=VERB[shownAs];
    dos[step].innerHTML=glyphs(shownAs,dev,labels,stk,host.recoveryCost);
    liveA=liveB=liveC=NaN;
    if(dev==='touch')host.root.dataset.lb=shownAs;
  }
  function renderSkip(){
    skipEl.querySelector('.lb-do2').innerHTML=skipGlyph(dev,labels);
  }

  return {
    start(){
      if(!built)build();
      if(fresh){
        fresh=false;
        for(const k of STEPS){done[k]=0;rows[k].className='lb-st';rows[k].children[1].textContent=VERB[k];dos[k].textContent='';}
        active=null;shown='';
      }
      resetRun();
      if(active){rows[active].classList.remove('on');dos[active].textContent='';active=null;shown='';}
      dev='';prevState='';
      rail.hidden=false;rail.classList.remove('off');
      addEventListener('keydown',onKey,true);
      document.addEventListener('pointerdown',onTap,true);
    },
    frame(dt,info,c){
      if(!built||rail.hidden)return null;
      const st=info.state,d=host.device();
      const pad=d==='pad'?connectedPad():null;
      if(pad?.buttons[9]?.pressed)askT=performance.now();
      if(st!==prevState){
        if(st==='paused'&&performance.now()-askT<700)tick('pause');
        prevState=st;
      }
      // The device can change at any moment: redraw the open step when it does.
      const L=host.labels(),k=d==='pad'&&host.stick();
      let redraw=false;
      if(d!==dev||(d==='pad'&&(L!==labels||k!==stk))){
        dev=d;labels=L;stk=k;redraw=true;rail.dataset.dev=d;renderSkip();
        if(d!=='touch')delete host.root.dataset.lb;
      }
      const s=info.s,v=info.speed;
      if(st==='running'){
        runT+=dt;
        if(info.recoveries<lastRec)lastRec=info.recoveries;
        if(info.recoveries>lastRec){lastRec=info.recoveries;tick('recover');}
        // Steer: both ways into the first bend, or anyone who gets through both bends.
        const sv=c.keySteer||c.steer||0;
        if(sv<-.2)leftT+=dt;else if(sv>.2)rightT+=dt;
        if(!done.steer&&(leftT>.2&&rightT>.2&&s>=150||s>=400))tick('steer');
        stillT=Math.abs(v)<1&&(c.throttle??0)<.1?stillT+dt:0;
        if(Math.abs(v)>1.5)moved=true;
        // Brake: three boards and beeps to the brake point, then the plate flashes.
        if(!done.brake&&done.steer){
          const C=CORNERS[corner];
          if(count===4&&s<C.entry-60){
            const vv=Math.max(v,8);
            bp=C.entry-Math.min(140,Math.max(35,25+(vv*vv-SLOW*SLOW)/14));
          }
          const to=(bp-s)/Math.max(v,6);
          const n=s>=bp?0:to<1?1:to<2?2:to<3?3:4;
          if(n<count){
            count=n;
            for(let i=0;i<3;i++)boards[i].classList.toggle('lit',i<n);
            host.sound(n?'count':'go');
            if(!n&&!nowOn){nowOn=true;rows.brake.classList.add('now');}
          }
          if((c.brake??0)>.3&&s>=C.from&&s<=C.end){
            if(s>=bp-120)braking+=dt;else brakedEarly=true;
          }
          if((braking>.25||brakedEarly&&s>=bp)&&v<=SLOW)tick('brake');
          else if(s>C.end){
            if(corner===0){
              corner=1;count=4;braking=0;brakedEarly=false;nowOn=false;rows.brake.classList.remove('now');
              for(const b of boards)b.classList.remove('lit');
            }else tick('brake',2);
          }
        }
        // Recover and pause move on if ignored; trouble always brings Recover back.
        if(!info.trouble&&(active==='recover'&&!done.recover||active==='pause'&&!done.pause)&&(waitT+=dt)>WAIT)tick(active,2);
      }
      // The open step: trouble first, then the first one not done.
      let step=null;
      if(info.trouble&&st==='running')step='recover';
      else for(const k of STEPS)if(!done[k]){step=k;break;}
      if(!step&&finT<0&&st==='running')finT=0;
      if(step){
        const as=(step==='steer'||step==='brake')&&st!=='paused'&&(c.throttle??0)<.1&&(!moved||stillT>2.5)?'gas':step;
        if(step!==active||as!==shown||redraw)render(step,as);
      }else if(active){rows[active].classList.remove('on','now');dos[active].textContent='';active=null;delete host.root.dataset.lb;}
      if(justT>0&&(justT-=dt)<=0)justRow.classList.remove('just');
      // Live feedback on the drawn buttons, touched only when it changes.
      if(active&&st!=='paused'){
        const box=dos[active];
        if(shown==='steer'){
          const sv=c.keySteer||c.steer||0,q=Math.round(sv*4)/4,got=(leftT>.2)+2*(rightT>.2);
          if(q!==liveA){
            liveA=q;
            if(dev==='pad')box.firstChild.style.setProperty('--x',u(q*.9));
            else for(const el of box.children)el.classList.toggle('down',el.matches('.l,[data-d=l]')?q<0:q>0);
          }
          if(got!==liveB){
            liveB=got;
            if(dev==='pad'){box.firstChild.classList.toggle('l-got',!!(got&1));box.firstChild.classList.toggle('r-got',!!(got&2));}
            else for(const el of box.children)el.classList.toggle('got',el.matches('.l,[data-d=l]')?!!(got&1):!!(got&2));
          }
        }else if(shown==='brake'||shown==='gas'){
          const q=Math.round((shown==='brake'?c.brake:c.throttle)*8)/8||0;
          if(q!==liveA){
            liveA=q;const el=box.firstChild;
            if(el.classList.contains('lb-trg'))el.style.setProperty('--v',q);
            else if(el.classList.contains('lb-stk'))el.style.setProperty('--y',u((shown==='brake'?1:-1)*q*.9));
            else el.classList.toggle('down',q>.3);
          }
        }else if(shown==='recover'&&dev==='pad'){
          r3Hold=pad?.buttons[11]?.pressed?r3Hold+dt:0;
          const p=Math.min(1,r3Hold/.75),q=Math.round(p*20)/20;
          if(q!==liveA){liveA=q;box.querySelector('.lb-ring')?.style.setProperty('--p',q);}
        }
      }
      // A pad skips by holding the B position (unbound while driving).
      if(pad&&runT>.4&&(st==='running'||st==='countdown')){
        skipHold=pad.buttons[1]?.pressed?skipHold+dt:0;
        const q=Math.round(Math.min(1,skipHold/.6)*10)/10;
        if(q!==liveC){liveC=q;const el=skipEl.querySelector('.lb-face');if(el)el.style.boxShadow=q?`0 0 0 ${u(.25)} rgba(255,255,255,${.25+q*.6})`:'';}
        if(skipHold>=.6)skip=true;
      }
      if(skip)return 'skip';
      if(finT>=0){
        finT+=dt;
        if(finT>.9&&!rail.classList.contains('off'))rail.classList.add('off');
        if(finT>1.25)return 'done';
      }
      return null;
    },
    stop(){
      fresh=true;
      removeEventListener('keydown',onKey,true);
      document.removeEventListener('pointerdown',onTap,true);
      if(!built)return;
      rail.hidden=true;
      delete host.root.dataset.lb;
    },
  };
}
