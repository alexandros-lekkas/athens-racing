// What a room shows beyond your own car: watching the drivers still racing after
// you finish or retire, the final order, quick reactions over the cars, and the horn.
// Lives in the room panel (Tools/rooms.js); styled to match Tools/trial.js.
import {PAINTS,nickname,REACTIONS,FLAG} from './peer-room.js';

// Four reactions, drawn (no emoji font is guaranteed). Order matches keys 1-4 and the d-pad ↑ → ↓ ←.
export const REACTION_ICONS=[
  // Thumbs up
  '<path d="M7 11v9H4v-9zM7 11l4-7c1.6 0 2.4 1.1 2 2.6L12.3 10H18a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7"/>',
  // Sorry: an open palm
  '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6.5 7S5 17.5 4 15l-1.3-3a1.5 1.5 0 0 1 2.6-1.4L8 13"/>',
  // Laugh
  '<circle cx="12" cy="12" r="9"/><path d="M7.5 9.5l2 1-2 1M16.5 9.5l-2 1 2 1M7.5 14.5h9a4.5 4.5 0 0 1-9 0z"/>',
  // GG
  '<text x="12" y="17.8" text-anchor="middle" font-size="16" font-weight="900" font-style="italic" font-family="Barlow Condensed,sans-serif" stroke="none" fill="currentColor">GG</text>'
];
// A trumpet horn with its flare, not a loudspeaker (which reads as volume).
export const HORN_ICON='<path d="M3 11.2v1.6h3.2l1.2 1.4H11L20 19V5l-9 4.8H7.4l-1.2 1.4zM11 9.8v4.4M20.5 9.5c1 .7 1 4.3 0 5"/>';
const svg=(path,cls='')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
// A chequered flag for drivers who have finished.
const FLAG_ICON='<path d="M5 21V4" stroke-width="2"/><path d="M5 4h14v9H5z" fill="none"/><path d="M5 4h3.5v3H5zM12 4h3.5v3H12zM8.5 7H12v3H8.5zM15.5 7H19v3h-3.5zM5 10h3.5v3H5zM12 10h3.5v3H12z" fill="currentColor" stroke="none"/>';
const BUBBLE_S=2.6;   // seconds a reaction stays up
const HORN_RANGE=160; // metres at which a remote horn fades out


// Styles. Units follow Tools/trial.js (1rem = 16 px at 1080p); touch screens get pixel floors.
const GLASS='linear-gradient(165deg,#314459ee,#132233ed 27%,#070d16ec 75%)',RIM='inset 0 .22rem #e8f6ffb0,inset 0 -.3rem #03080feb';
const CSS=`
#trial #trial-rooms.watching,html[data-touch] #trial #trial-rooms.watching{background:none;overflow:hidden}
html #trial #trial-rooms.watching .room-body{position:absolute;inset:0;width:auto;padding:0}
#trial #trial-rooms.watching::before,#trial #trial-rooms.watching>:not(.room-body){display:none!important}
#trial #trial-rooms.watching .room-body{position:absolute;inset:0;width:auto;padding:0}
#trial #trial-rooms.watching .room-body>:not(#peer-spectate){display:none!important}
body:has(#trial-rooms.watching) #trial-prompts{display:none!important}
#trial .chip{display:block;flex:none;width:2.4rem;height:1.55rem;background:var(--paint);transform:skew(-12deg)}
#trial-rooms svg.fin{width:1.9rem;height:1.9rem;fill:none;stroke:currentColor;stroke-width:1.6}
#trial-rooms .tag{display:inline-flex;align-items:center;margin-left:.8rem;height:2.6rem;padding:0 1rem;background:${GLASS};box-shadow:${RIM};
 clip-path:polygon(.45rem 0,100% 0,calc(100% - .45rem) 100%,0 100%);border-bottom:.3rem solid var(--paint);animation:peer-pop .26s var(--out) both}
#trial-rooms .tag svg,#peer-bubbles svg,#peer-own svg,#peer-touch svg{width:2rem;height:2rem;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
@keyframes peer-pop{0%{opacity:0;transform:translateY(.8rem) scale(.7)}60%{opacity:1;transform:translateY(-.2rem) scale(1.06)}100%{transform:none}}
/* Live order: rows off the left edge on one straight edge. Watched lit, yours with the lobby's red edge. */
#peer-tower{position:absolute;left:0;top:3.4rem;width:36rem}
#peer-tower>div{position:relative;display:grid;grid-template-columns:4.2rem 3.6rem minmax(0,1fr) auto 4.4rem;align-items:center;height:3.2rem;margin-bottom:.22rem;padding-right:2rem;
 background:${GLASS};box-shadow:${RIM};clip-path:polygon(0 0,100% 0,calc(100% - .56rem) 100%,0 100%);font:italic 800 2.3rem/1 var(--display)}
#peer-tower b{height:100%;display:grid;place-items:center;background:#0c1015c0;font:italic 900 2.4rem/1 var(--display)}
#peer-tower .chip{justify-self:center;width:2.1rem;height:1.35rem}
#peer-tower .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:1rem}
#peer-tower .v{display:flex;align-items:center;justify-content:flex-end;color:var(--soft);font:italic 800 2.2rem/1 var(--display)}
#peer-tower .on{background:linear-gradient(110deg,#f4f8fc,#dfe8f1);box-shadow:inset 0 .14rem #fff,inset 0 -.2rem #8ea3b8;color:var(--ink)}
#peer-tower .on b{background:var(--ink);color:#fff}
#peer-tower .on .v{color:var(--ink)}
#peer-tower .mine::before{content:"";position:absolute;left:0;top:0;bottom:0;width:.5rem;background:var(--accent);z-index:1}
#peer-tower .out>:not(.x){opacity:.78}
/* The watched driver: a lower-third strap with the car ahead. */
#peer-strap{position:absolute;left:0;bottom:7rem;height:6.6rem;display:flex;align-items:center;gap:1.8rem;padding-right:3.6rem;
 background:${GLASS};box-shadow:${RIM};clip-path:polygon(0 0,100% 0,calc(100% - 1.16rem) 100%,0 100%)}
#peer-strap .p{align-self:stretch;min-width:11rem;display:flex;align-items:center;justify-content:center;padding:0 2rem;background:#f4f8fc;color:var(--ink);
 font:italic 900 4.6rem/1 var(--display);clip-path:polygon(0 0,100% 0,calc(100% - 1.16rem) 100%,0 100%)}
#peer-strap>.chip{width:3rem;height:2rem}
#peer-strap .nm{font:italic 900 4.8rem/1 var(--display);white-space:nowrap;max-width:36rem;overflow:hidden;text-overflow:ellipsis}
#peer-strap .ahead{display:flex;align-items:center;gap:.9rem;margin-left:1.2rem;padding-left:2rem;border-left:.2rem solid #ffffff33;font:italic 800 3.2rem/1 var(--display);color:var(--soft)}
#peer-strap .ahead .chip{width:2.2rem;height:1.45rem}
#peer-strap .ahead[hidden]{display:none}
#peer-strap .sw{display:none}
/* Prompts: the game's bar, keys first. */
#peer-keys{position:absolute;right:0;bottom:0;height:4.45rem;padding:0 6rem 0 9rem;display:flex;align-items:center;justify-content:flex-end;gap:3.4rem;
 font:700 2.33rem/1 var(--face);letter-spacing:-.015em;color:#eef2f6;background:linear-gradient(90deg,transparent,#081321d9 5rem,#091422e6)}
#peer-keys .cap{background:#d8e3ef}
#peer-keys .bump{width:auto;min-width:4.4rem;padding:0 .6rem;border-radius:1.5rem 1.5rem .5rem .5rem;font-size:1.6rem}
#peer-keys .bump+.bump{margin-left:.4rem}
#trial[data-input=pad] #peer-keys .gp{display:inline-flex;align-items:center}
#peer-keys .gp .dpad{margin-right:.9rem}
#peer-touch{display:none}
#peer-keys .rk{display:inline-flex;align-items:center;gap:.5rem;margin-right:1.2rem}
#peer-keys .rk svg{width:2.6rem;height:2.6rem;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
/* Reaction and horn bubbles over the other cars, and your own reaction's confirmation. */
#peer-bubbles{position:fixed;inset:0;pointer-events:none;z-index:5}
#peer-bubbles .bubble,#peer-own{position:absolute;left:0;top:0;display:grid;place-items:center;width:4.6rem;height:4rem;color:#fff;
 background:${GLASS};box-shadow:${RIM};clip-path:polygon(.7rem 0,100% 0,calc(100% - .7rem) 100%,0 100%);border-bottom:.35rem solid var(--paint);
}
#peer-bubbles .bubble svg,#peer-own svg{width:2.6rem;height:2.6rem}
#peer-bubbles .honk{width:4rem;height:3.4rem}
#peer-bubbles .honk svg{width:2.2rem;height:2.2rem}
#peer-bubbles .bubble[hidden],#peer-own[hidden]{display:none}
#peer-own{position:fixed;left:auto;top:auto;right:6rem;bottom:7rem;z-index:6;pointer-events:none}
#peer-own.pop{animation:peer-pop .26s cubic-bezier(.2,.9,.2,1) both}
/* Final order: the game's numerals, top three weighted, one red edge for you. */
#trial #trial-rooms.podium #peer-drivers{display:none}
#peer-podium{position:absolute;left:62rem;top:-2rem;width:min(62rem,calc(100vw - 64rem))}
#peer-podium>div{position:relative;display:grid;grid-template-columns:6rem 3.6rem minmax(0,1fr) auto 5rem;align-items:center;height:4.4rem;margin-bottom:.3rem;padding:0 1rem 0 0;
 background:#0b131dd8;box-shadow:inset 0 .12rem #d3ecff2a;clip-path:polygon(0 0,100% 0,calc(100% - .8rem) 100%,0 100%);font:italic 800 2.6rem/1 var(--display)}
#peer-podium b{text-align:center;font:italic 900 3rem/1 var(--display);color:var(--soft)}
#peer-podium .chip{justify-self:center;width:2.2rem;height:1.45rem}
#peer-podium .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:1rem}
#peer-podium .t{display:flex;align-items:center;gap:.6rem;justify-self:end}
#peer-podium .x{justify-self:end}
#peer-podium .r1,#peer-podium .r2,#peer-podium .r3{background:${GLASS};box-shadow:${RIM}}
#peer-podium .r1{height:8rem;font-size:4.4rem}
#peer-podium .r1 b{font-size:7.2rem;color:#fff}
#peer-podium .r2,#peer-podium .r3{height:5.6rem;font-size:3.3rem}
#peer-podium .r2 b,#peer-podium .r3 b{font-size:4.6rem;color:#fff}
#peer-podium .mine::before{content:"";position:absolute;left:0;top:0;bottom:0;width:.5rem;background:var(--accent)}
#peer-podium .mine{background:#243347ed}
#peer-podium .out>:not(.x){opacity:.72}
#peer-podium .flagged{display:inline-block;width:2.2rem;height:2.2rem;border-radius:50%;border:.2rem solid #ffffffcc}
#peer-podium .flagged::before{content:"?";display:block;color:#fff;font:800 1.4rem/1.8rem var(--face);text-align:center;font-style:normal}
/* Phones and narrow windows: pixel floors, the order trimmed to what matters, thumb-sized buttons. */
@media(max-aspect-ratio:5/4),(pointer:coarse){
 #trial #trial-rooms.podium .room-body{display:flex;flex-direction:column}
 #trial #trial-rooms.podium #peer-podium{order:-1;margin:0 0 10px}
 #peer-podium{position:static;width:100%;margin-top:8px}
 #peer-podium>div{height:38px;font-size:17px;grid-template-columns:34px 26px minmax(0,1fr) auto 34px}
 #peer-podium b{font-size:20px}
 #peer-podium .r1{height:52px;font-size:24px}#peer-podium .r1 b{font-size:36px}
 #peer-podium .r2,#peer-podium .r3{height:44px;font-size:20px}#peer-podium .r2 b,#peer-podium .r3 b{font-size:26px}
}
html[data-touch] #peer-tower{top:calc(6px + env(safe-area-inset-top));width:clamp(190px,34vw,300px)}
html[data-touch] #peer-tower>div{height:28px;font-size:17px;grid-template-columns:28px 22px minmax(0,1fr) auto 30px}
html[data-touch] #peer-tower b{font-size:16px}
html[data-touch] #peer-tower .v{font-size:14px}
html[data-touch] #peer-tower .far{display:none}
html[data-touch] #peer-strap{bottom:calc(12px + env(safe-area-inset-bottom));height:52px;gap:10px;padding-right:20px}
html[data-touch] #peer-strap .p{min-width:56px;font-size:28px;padding:0 12px}
html[data-touch] #peer-strap .nm{font-size:26px;max-width:34vw}
html[data-touch] #peer-strap .ahead{font-size:18px;padding-left:10px;margin-left:4px}
html[data-touch] #peer-strap .sw{display:grid;place-items:center;width:48px;height:48px;border:1px solid #ffffff4d;border-radius:50%;background:#00000040;color:#fff;padding:0}
html[data-touch] #peer-strap .sw svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
html[data-touch] #peer-keys{display:none}
html[data-touch] #peer-touch{display:flex;position:absolute;right:calc(12px + env(safe-area-inset-right));bottom:calc(12px + env(safe-area-inset-bottom));gap:10px;align-items:flex-end}
html[data-touch] #peer-touch button{display:grid;place-items:center;min-width:48px;height:48px;padding:0 14px;border:1px solid #ffffff4d;border-radius:24px;background:#000000a0;color:#fff;font:italic 800 18px/1 var(--display);text-transform:uppercase}
html[data-touch] #peer-touch svg{width:24px;height:24px}
html[data-touch] #peer-touch .fan{display:flex;flex-direction:column;gap:8px}
html[data-touch] #peer-touch .fan[hidden]{display:none}
html[data-touch] #peer-own{right:16px;bottom:72px}
#peer-horn{display:none}
html[data-touch] body:is([data-trial=countdown],[data-trial=running])[data-view=drive] #peer-horn.on{display:grid}
#peer-horn{position:fixed;z-index:4;top:calc(60px + env(safe-area-inset-top));right:calc(clamp(10px,3vw,24px) + env(safe-area-inset-right));place-items:center;width:44px;height:44px;border-radius:50%;
 border:1px solid #ffffff4d;background:#00000030;color:#ffffffdb;padding:0;touch-action:none;pointer-events:auto}
#peer-horn svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#peer-horn.held{background:#00000059;border-color:#fff;color:#fff}
`;

export function roomShow({panel,trial,T,tracks,room,cars,course}){
  const $=id=>panel.querySelector('#peer-'+id);
  const cap=k=>`<i class="cap" data-k="${k}"></i>`,padKey=k=>`<i class="key" data-button="${k}" data-k="${k}"></i>`;
  const pb=(pad,keys,word)=>`<span class="pb"><span class="gp">${pad}</span><span class="kb">${keys}</span>${word}</span>`;
  const cross='<svg class="dpad" viewBox="0 0 28 28" aria-hidden="true"><path fill="white" d="M9 0H19V9H28V19H19V28H9V19H0V9H9Z"/><path fill="#0c1015" d="M14 2l4 5h-8zm0 24-4-5h8zM2 14l5-4v8zm24 0-5 4v-8z"/></svg>';
  const touchy=document.documentElement.hasAttribute('data-touch');
  panel.insertAdjacentHTML('beforeend',`<style>${CSS}</style>`);
  panel.querySelector('.room-body').insertAdjacentHTML('beforeend',`
    <section id="peer-spectate" hidden>
      <div id="peer-tower"></div>
      <div id="peer-strap"><button type="button" class="sw" data-step="-1" aria-label="Previous driver">${touchy?svg('<path d="m15 5-7 7 7 7"/>'):''}</button><span class="p"></span><i class="chip"></i><b class="nm"></b><span class="ahead"></span><button type="button" class="sw" data-step="1" aria-label="Next driver">${touchy?svg('<path d="m9 5 7 7-7 7"/>'):''}</button></div>
      <nav id="peer-keys">${pb(`<i class="key bump" data-k="LB"></i><i class="key bump" data-k="RB"></i>`,cap('← →'),'Driver')}${pb(cross+'React',REACTION_ICONS.map((icon,i)=>`<span class="rk">${cap(String(i+1))}${svg(icon)}</span>`).join(''),'')}${pb(padKey('B'),cap('Esc'),'Room')}</nav>
      <div id="peer-touch"><div class="fan" hidden>${REACTION_ICONS.map((icon,i)=>`<button type="button" data-react="${i}" aria-label="Reaction ${i+1}">${svg(icon)}</button>`).join('')}</div><button type="button" data-act="react" aria-label="React">${svg(REACTION_ICONS[0])}</button><button type="button" data-act="room" class="room">Room</button></div>
    </section>
    <section id="peer-podium" hidden></section>`);
  for(const b of panel.querySelectorAll('#peer-strap .sw'))b.onclick=()=>step(+b.dataset.step);
  const fan=panel.querySelector('#peer-touch .fan');
  panel.querySelector('#peer-touch [data-act=react]').onclick=()=>{fan.hidden=!fan.hidden;};
  panel.querySelector('#peer-touch [data-act=room]').onclick=()=>stop();
  for(const b of fan.children)b.onclick=()=>{send(+b.dataset.react);fan.hidden=true;};
  const bubbles=document.createElement('div');
  bubbles.id='peer-bubbles';
  const own=document.createElement('div');
  own.id='peer-own';own.className='bubble';own.hidden=true;
  document.body.append(bubbles,own);
  let watching=null,position=null,init=false,hornKey=false,hornTouch=false,hornButton=null;
  const reactions=new Map(); // id -> {r, until}
  const eye=new T.Vector3(),aim=new T.Vector3(),screen=new T.Vector3();

  // --- Standings ------------------------------------------------------------
  // Everyone in race order: finished by time, then the rest by distance, then retired and absent.
  function order(selfS){
    const r=room();
    if(!r)return [];
    const now=r.now();
    return r.players.map(p=>{
      const s=p.id===r.id?selfS:tracks.at(p.id,now)?.s;
      return {p,s:s??-Infinity,rank:p.time?0:p.retired||p.away?2:1};
    }).sort((a,b)=>a.rank-b.rank||(a.rank===0?a.p.time-b.p.time:a.rank===2?(a.p.id<b.p.id?-1:1):b.s-a.s));
  }
  const racing=p=>{const r=room();return p.id!==r.id&&!p.away&&!p.time&&!p.retired&&tracks.has(p.id);};
  function racers(){const r=room();return r?.round?order(-Infinity).filter(x=>racing(x.p)).map(x=>x.p):[];}

  // --- Spectating -------------------------------------------------------------
  function watch(id){
    const list=racers();
    if(!list.length)return;
    watching=id&&list.some(p=>p.id===id)?id:watching&&list.some(p=>p.id===watching)?watching:list[0].id;
    init=false;
    panel.classList.add('watching');
    trial.roomOpen();
    render();
  }
  function stop(){
    if(!watching)return;
    watching=null;panel.classList.remove('watching');
    render();
  }
  function step(dir){
    const list=racers();
    if(!list.length)return stop();
    const i=list.findIndex(p=>p.id===watching);
    watching=list[((i<0?0:i+dir)%list.length+list.length)%list.length].id;
    init=false;render();
  }
  function camera(cam,dt){
    const r=room();
    if(watching&&r?.round){
      const b=tracks.at(watching,r.now());
      if(!b||b.stale&&!racers().some(p=>p.id===watching)){step(1);return;}
      // A chase view of their car: behind, above, looking a little ahead.
      const c=Math.cos(b.yaw),s=Math.sin(b.yaw);
      eye.set(b.x-c*6.2,b.z+2.1,b.y-s*6.2);
      aim.set(b.x+c*4,b.z+.85,b.y+s*4);
      const k=init?1-Math.exp(-Math.min(dt,.1)*5):1;
      if(!init){position=eye.clone();init=true;}
      position.lerp(eye,k);
      cam.position.copy(position);
      if(cam.fov!==56){cam.fov=56;cam.updateProjectionMatrix();}
      cam.lookAt(aim);
    }
    place(cam);
  }
  // Reaction bubbles and horn marks over the other cars, wherever the camera is.
  function place(cam){
    const r=room();
    if(!r?.round||!bubbles.childElementCount)return;
    // Over the 3D view only: a menu or the room list hides the marks (watching keeps them).
    bubbles.hidden=!!trial.view&&!watching;
    if(bubbles.hidden)return;
    cam.updateMatrixWorld();
    const now=performance.now()/1000;
    for(const el of bubbles.children){
      const id=el.dataset.id,entry=cars().get(id),b=r&&tracks.at(id,r.now());
      const shown=entry?.car.visible&&b&&(el.classList.contains('honk')?el.dataset.on==='1':reactions.get(id)?.until>now);
      if(!shown){el.hidden=true;continue;}
      screen.set(b.x,b.z+1.75,b.y).project(cam);
      // (cam.updateMatrixWorld above: the camera moved this frame and has not been drawn yet.)
      const far=Math.hypot(cam.position.x-b.x,cam.position.z-b.y);
      el.hidden=screen.z>1||Math.abs(screen.x)>1.1||Math.abs(screen.y)>1.1||far>220;
      if(el.hidden)continue;
      el.style.transform=`translate(${(screen.x*.5+.5)*innerWidth}px,${(-screen.y*.5+.5)*innerHeight}px) translate(-50%,-100%) scale(${Math.max(.55,Math.min(1.1,14/far))})`;
    }
  }
  function bubble(id,kind){
    let el=[...bubbles.children].find(e=>e.dataset.id===id&&e.classList.contains(kind));
    if(!el){
      el=document.createElement('div');el.className='bubble '+kind;el.dataset.id=id;el.hidden=true;
      bubbles.append(el);
    }
    return el;
  }

  // --- Reactions ---------------------------------------------------------------
  function react(id,r){
    reactions.set(id,{r,until:performance.now()/1000+BUBBLE_S});
    const player=room()?.players.find(p=>p.id===id);
    if(player){
      const el=bubble(id,'react');
      el.style.setProperty('--paint',PAINTS[player.paint]);
      el.innerHTML=svg(REACTION_ICONS[r]);
    }
    if(id===room()?.id){
      // Your own reaction: a short confirmation at the lower right.
      own.innerHTML=svg(REACTION_ICONS[r]);own.style.setProperty('--paint',PAINTS[player?.paint??0]);
      own.hidden=false;own.classList.remove('pop');void own.offsetWidth;own.classList.add('pop');
      clearTimeout(own.timer);own.timer=setTimeout(()=>{own.hidden=true;},1600);
    }
    render();
    setTimeout(render,BUBBLE_S*1000+50);
  }
  const send=r=>{const x=room();if(x&&r>=0&&r<REACTIONS)x.react(r);};
  // Keys in the room view (Tools/trial.js hands them over first).
  function key(code){
    const r=room();
    if(!r)return false;
    const n=/^Digit([1-4])$/.exec(code);
    if(n&&r.live){send(n[1]-1);return true;}
    if(!watching)return false;
    if(code==='ArrowLeft'||code==='ArrowRight'){step(code==='ArrowLeft'?-1:1);return true;}
    if(code==='Escape'||code==='Backspace'){stop();return true;}
    return code==='ArrowUp'||code==='ArrowDown'||code==='Enter'||code==='Space';
  }
  const PAD_REACT={'y-1':0,x1:1,y1:2,'x-1':3};
  function pad({lb,rb,b,dir}){
    if(!watching)return false;
    if(lb||rb)step(lb?-1:1);
    else if(b)stop();
    else if(dir in PAD_REACT)send(PAD_REACT[dir]);
    return true;
  }
  // While driving: N or the pad's B sounds the horn, 1-4 react. Never while typing or in a menu.
  const driving=()=>!!room()?.round&&!trial.view&&!room().spectator;
  addEventListener('keydown',e=>{
    if(e.target?.matches?.('input,textarea')||!driving())return;
    if(e.code==='KeyN'){hornKey=true;e.preventDefault();}
    const n=/^Digit([1-4])$/.exec(e.code);
    if(n&&!e.repeat)send(n[1]-1);
  });
  addEventListener('keyup',e=>{if(e.code==='KeyN')hornKey=false;});
  addEventListener('blur',()=>{hornKey=hornTouch=false;});
  // Touch: a horn button beside the driving controls, shown only in a room race.
  if(document.documentElement.hasAttribute('data-touch')){
    const b=document.createElement('button');
    b.id='peer-horn';b.type='button';b.setAttribute('aria-label','Horn');b.innerHTML=svg(HORN_ICON);
    const set=v=>e=>{e.preventDefault();hornTouch=v;b.classList.toggle('held',v);};
    b.addEventListener('pointerdown',set(true));
    for(const t of ['pointerup','pointercancel','pointerleave'])b.addEventListener(t,set(false));
    document.body.append(b);
    hornButton=b;
  }

  // --- Horn sound ---------------------------------------------------------------
  // A two-note electric horn (roughly the Z4's), made on the game's own audio context.
  const voices=new Map();
  function voice(id){
    let v=voices.get(id);
    const ctx=trial.game.motor?.ctx;
    if(v||!ctx)return v;
    const out=ctx.createGain();out.gain.value=0;
    const tone=ctx.createBiquadFilter();tone.type='lowpass';tone.frequency.value=2600;tone.Q.value=.7;
    const body=ctx.createBiquadFilter();body.type='peaking';body.frequency.value=900;body.gain.value=6;
    const oscs=[415,523].map(f=>{const o=ctx.createOscillator();o.type='square';o.frequency.value=f;const g=ctx.createGain();g.gain.value=.18;o.connect(g).connect(tone);o.start();return o;});
    tone.connect(body).connect(out).connect(ctx.destination);
    voices.set(id,v={out,oscs,ctx,quiet:0});
    return v;
  }
  function sound(id,level,dt){
    const v=level>0?voice(id):voices.get(id);
    if(!v)return;
    const s=trial.settings,master=s?.mute?0:(s?.volume??1)*.5;
    v.out.gain.setTargetAtTime(level*master,v.ctx.currentTime,.012);
    v.quiet=level>0?0:v.quiet+dt;
    // Free the oscillators once a horn has been quiet for a while.
    if(v.quiet>2){for(const o of v.oscs)o.stop();v.out.disconnect();voices.delete(id);}
  }
  let lastT=0;
  function horn(t){
    const dt=Math.min(.1,(t-lastT)/1000||0);lastT=t;
    const pad=(navigator.getGamepads?.()||[]).find(g=>g?.connected);
    hornButton?.classList.toggle('on',driving());
    const on=driving()&&(hornKey||hornTouch||!!pad?.buttons[1]?.pressed);
    sound('me',on?.55:0,dt);
    return on;
  }
  function frame(t,p,now){
    const r=room();
    const dt=Math.min(.1,(t-(frame.t??t))/1000);frame.t=t;
    const at=watching?tracks.at(watching,now):null,listener=at||p;
    for(const player of r.players){
      if(player.id===r.id)continue;
      const b=tracks.at(player.id,now);
      const on=!!b&&!b.stale&&!!(b.flags&FLAG.horn)&&!player.away;
      const d=on?Math.hypot(b.x-listener.x,b.y-listener.y):Infinity;
      sound(player.id,on?Math.max(0,1-d/HORN_RANGE)**2*.6:0,dt);
      const el=bubble(player.id,'honk');
      if(el.dataset.on!==(on?'1':'0')){el.dataset.on=on?'1':'0';el.innerHTML=svg(HORN_ICON);el.style.setProperty('--paint',PAINTS[player.paint]);}
    }
    if(watching)hud(p);
  }

  // --- Panel content ----------------------------------------------------------------
  const esc=t=>t.replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
  const metres=m=>`${Math.max(0,Math.round(m))} m`;
  function hud(p){
    const r=room(),list=order(p.s),i=list.findIndex(x=>x.p.id===watching);
    if(i<0)return;
    const x=list[i],ahead=i>0?list[i-1]:null,lead=list.find(y=>y.rank===1);
    // The strap: position, who, and the car directly ahead (or "Leader").
    const strap=$('strap');
    strap.querySelector('.p').textContent=`P${i+1}`;
    strap.querySelector('.chip').style.setProperty('--paint',PAINTS[x.p.paint]);
    const name=nickname(x.p.name);
    if(strap.querySelector('.nm').textContent!==name)strap.querySelector('.nm').textContent=name;
    const front=ahead?(ahead.rank===0?`<i class="chip" style="--paint:${PAINTS[ahead.p.paint]}"></i>${svg(FLAG_ICON,'fin')}`:`<i class="chip" style="--paint:${PAINTS[ahead.p.paint]}"></i>${metres(ahead.s-x.s)}`):'';
    const box=strap.querySelector('.ahead');
    if(box.dataset.html!==front){box.innerHTML=front;box.dataset.html=front;box.hidden=!front;}
    // The tower: everyone, one straight edge. Finished drivers show a flag, the rest their distance to the leader.
    const rows=list.map((y,k)=>{
      const v=y.rank===0?svg(FLAG_ICON,'fin'):y.rank===2?(y.p.retired?'Retired':'DNF'):y===lead?'':`+${metres(lead.s-y.s)}`;
      const cls=[y.p.id===watching&&'on',y.p.id===r.id&&'mine',y.rank===2&&'out',k>2&&y.p.id!==watching&&y.p.id!==r.id&&'far'].filter(Boolean).join(' ');
      return `<div class="${cls}" style="--paint:${PAINTS[y.p.paint]}"><b>${y.rank===2?'–':k+1}</b><i class="chip"></i><span class="nm">${esc(nickname(y.p.name))}${y.p.id===r.id?' (you)':''}</span><span class="v">${v}</span><span class="x">${reactionMark(y.p.id)}</span></div>`;
    }).join('');
    const tower=$('tower');
    if(tower.dataset.html!==rows){tower.innerHTML=rows;tower.dataset.html=rows;}
  }
  function reactionMark(id){
    const e=reactions.get(id);
    return e&&e.until>performance.now()/1000?`<span class="tag">${svg(REACTION_ICONS[e.r])}</span>`:'';
  }
  const clock=t=>{const m=Math.floor(t/60),s=t-m*60;return `${m}:${s.toFixed(3).padStart(6,'0')}`;};
  function podium(){
    const r=room(),list=order(-Infinity),best=list[0]?.p.time;
    return list.map((y,k)=>{
      const p=y.p,mine=p.id===r.id;
      const result=p.time?(k===0?clock(p.time):`+${(p.time-best).toFixed(3)}`):p.retired?'Retired':'DNF';
      const flag=p.flag?`<i class="flagged" title="Unverified result"></i>`:'';
      const tier=p.time&&k<3?` r${k+1}`:p.time?'':' out';
      return `<div class="${mine?'mine':''}${tier}" style="--paint:${PAINTS[p.paint]}"><b>${p.time?k+1:'–'}</b><i class="chip"></i><span class="nm">${esc(nickname(p.name))}${mine?' (you)':''}</span><span class="t">${result}${flag}</span><span class="x">${reactionMark(p.id)}</span></div>`;
    }).join('');
  }
  function render(){
    const r=room();
    const done=!!r?.done;
    $('spectate').hidden=!watching;
    $('podium').hidden=!done||!!watching;
    panel.classList.toggle('podium',done&&!watching);
    if(done&&!watching){const html=podium();if($('podium').dataset.html!==html){$('podium').innerHTML=html;$('podium').dataset.html=html;}}
    if(!r)stop();
  }
  return {watch,stop,racers,camera,key,pad,horn,frame,react,render,get watching(){return watching;}};
}
