// What a room shows beyond your own car: watching the drivers still racing after
// you finish or retire, the final order, quick reactions over the cars, and the horn.
// Lives in the room panel (Tools/rooms.js); styled in the tile language (docs/interface.md).
import {nickname,REACTIONS,FLAG} from './peer-room.js';
import {ROOM_PAINTS} from './z4-paints.js';
import {hornVoices} from './horn.js';

// Four reactions, drawn (no emoji font is guaranteed). Order matches keys 1-4 and the d-pad ↑ → ↓ ←.
export const REACTION_ICONS=[
  // Thumbs up
  '<path d="M7 11v9H4v-9zM7 11l4-7c1.6 0 2.4 1.1 2 2.6L12.3 10H18a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7"/>',
  // Sorry: an open palm
  '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6.5 7S5 17.5 4 15l-1.3-3a1.5 1.5 0 0 1 2.6-1.4L8 13"/>',
  // Laugh
  '<circle cx="12" cy="12" r="9"/><path d="M7.5 9.5l2 1-2 1M16.5 9.5l-2 1 2 1M7.5 14.5h9a4.5 4.5 0 0 1-9 0z"/>',
  // GG
  '<text x="12" y="16.6" text-anchor="middle" font-size="13" font-weight="700" letter-spacing=".5" font-family="Tile Chakra,Chakra Petch,sans-serif" stroke="none" fill="currentColor">GG</text>'
];
// A trumpet horn with its flare, not a loudspeaker (which reads as volume).
export const HORN_ICON='<path d="M3 11.2v1.6h3.2l1.2 1.4H11L20 19V5l-9 4.8H7.4l-1.2 1.4zM11 9.8v4.4M20.5 9.5c1 .7 1 4.3 0 5"/>';
// Seconds a spectator stays on a driver who has just finished before moving to one still racing.
const FINISH_HOLD=3;
const svg=(path,cls='')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
// A chequered flag for drivers who have finished.
const FLAG_ICON='<path d="M5 21V4" stroke-width="2"/><path d="M5 4h14v9H5z" fill="none"/><path d="M5 4h3.5v3H5zM12 4h3.5v3H12zM8.5 7H12v3H8.5zM15.5 7H19v3h-3.5zM5 10h3.5v3H5zM12 10h3.5v3H12z" fill="currentColor" stroke="none"/>';
const BUBBLE_S=2.6;   // seconds a reaction stays up
const HORN_RANGE=160; // metres at which a remote horn fades out


// Styles: tiles with cockpit (docs/interface.md), from the tokens in Tools/interface.js. Units follow
// Tools/trial.js (1rem = 16 px at 1080p); touch screens get pixel floors. Selectors repeat #trial
// to outrank trial.js and interface.js. Nothing moves: bubbles and tags fade in.
const S='#trial#trial#trial',D='html:not([data-touch]) '+S,T='html[data-touch] '+S;
const HUD='border:0;border-radius:var(--t-hr);clip-path:none;background:var(--t-hud);box-shadow:var(--t-tb);color:#fff;-webkit-backdrop-filter:none;backdrop-filter:none';
const TILE='border:0;border-radius:var(--t-r);clip-path:none;background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg)';
const PANEL='background:var(--t-panel);-webkit-backdrop-filter:var(--t-panel-filter);backdrop-filter:var(--t-panel-filter);box-shadow:var(--t-tb);border-radius:var(--t-r)';
const LABEL='font-family:var(--t-ui);font-style:normal;font-weight:700;text-transform:uppercase;letter-spacing:var(--t-tls);text-shadow:none';
const NUM='font-family:var(--t-num);font-style:normal;font-weight:var(--t-numw);letter-spacing:0;text-shadow:none';
const CSS=`
#trial #trial-rooms.watching,html[data-touch] #trial #trial-rooms.watching{background:none;overflow:hidden}
html #trial #trial-rooms.watching .room-body,${S} #trial-rooms.watching .room-body,${T} #trial-rooms.watching .room-body{position:absolute;inset:0;width:auto;max-width:none;padding:0}
#trial #trial-rooms.watching::before,#trial #trial-rooms.watching>:not(.room-body){display:none!important}
#trial #trial-rooms.watching .room-body>:not(#peer-spectate){display:none!important}
#trial-rooms.watching ~ #trial-prompts{display:none!important}
${S} :is(#trial-rooms,#peer-spectate,#peer-podium) .chip{display:block;flex:none;width:1.4rem;height:1.4rem;border-radius:50%;background:var(--paint);transform:none}
${S} #trial-rooms svg.fin{width:1.9rem;height:1.9rem;fill:none;stroke:currentColor;stroke-width:1.6}
${S} #trial-rooms .tag{display:inline-flex;align-items:center;height:2.6rem;padding:0 .8rem;${HUD};border-radius:var(--t-kr);animation:peer-in var(--t-d) var(--t-ease) both}
#trial-rooms .tag svg,#peer-bubbles svg,#peer-own svg,#peer-touch svg{width:2rem;height:2rem;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
@keyframes peer-in{from{opacity:0}to{opacity:1}}
/* Live order, top left: one HUD row per driver; the watched one fills red, yours has a red name. */
${S} #peer-tower{position:absolute;left:4.8rem;top:4.32rem;width:36rem}
${S} #peer-tower>div{position:relative;display:grid;grid-template-columns:4rem 3rem minmax(0,1fr) auto 3.6rem;align-items:center;height:3.6rem;margin-bottom:.3rem;padding-right:1.2rem;
 ${HUD};${LABEL};font-weight:600;font-size:1.7rem}
${S} #peer-tower b{height:100%;display:grid;place-items:center;${NUM};font-size:2rem;color:rgba(255,255,255,.6)}
${S} #peer-tower .chip{justify-self:center}
${S} #peer-tower .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:1rem}
${S} #peer-tower .v{display:flex;align-items:center;justify-content:flex-end;${NUM};font-size:1.8rem;color:rgba(255,255,255,.7)}
${S} #peer-tower .x{justify-self:end}
/* The watched driver is a selection, not focus: a red outline and red position, never a fill. */
${S} #peer-tower .on{box-shadow:inset 0 0 0 1px var(--t-red)}
${S} #peer-tower .on b{color:var(--t-red)}
/* You: a small muted tag after your name; red stays for focus and selection. */
${S} :is(#peer-tower,#peer-podium) .you{margin-left:.6em;font-style:normal;font-size:.62em;letter-spacing:var(--t-uls);color:rgba(255,255,255,.55);vertical-align:.12em}
${S} #peer-tower .out>:not(.x){opacity:.6}
/* The watched driver: a lower-left strap above the prompts, and the car ahead. */
${S} #peer-strap{position:absolute;left:4.8rem;bottom:8.4rem;height:6.4rem;display:flex;align-items:center;gap:1.6rem;padding-right:2.4rem;${HUD}}
${S} #peer-strap .p{align-self:stretch;min-width:8.8rem;display:flex;align-items:center;justify-content:center;padding:0 1.6rem;border-radius:var(--t-hr) 0 0 var(--t-hr);
 box-shadow:inset -1px 0 var(--t-line);color:var(--t-red);${NUM};font-size:3.6rem}
${S} #peer-strap>.chip{width:1.8rem;height:1.8rem}
${S} #peer-strap .nm{${LABEL};font-size:3rem;white-space:nowrap;max-width:36rem;overflow:hidden;text-overflow:ellipsis}
${S} #peer-strap .ahead{display:flex;align-items:center;gap:.9rem;margin-left:.8rem;padding-left:1.8rem;border-left:1px solid var(--t-line);${NUM};font-size:2.6rem;color:rgba(255,255,255,.72)}
${S} #peer-strap .ahead[hidden]{display:none}
${S} #peer-strap .sw{display:none}
/* Prompts: the game's footer, bottom left, keys first. */
${S} #peer-keys{position:absolute;left:4.8rem;bottom:3.12rem;display:flex;align-items:center;gap:2.2rem;
 font:600 1.62rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase);color:rgba(255,255,255,.86);text-shadow:0 .1rem .5rem rgba(0,0,0,.5)}
${S} #peer-keys .pb{display:inline-flex;align-items:center;gap:.9rem}
${S} #peer-keys .key.bump{width:auto;min-width:4rem;padding:0 .6rem;border-radius:1.4rem 1.4rem .5rem .5rem;font-size:1.3rem}
${S} #peer-keys .bump+.bump{margin-left:.4rem}
#trial[data-input=pad] #peer-keys .gp{display:inline-flex;align-items:center}
${S} #peer-keys .gp .dpad{width:2.6rem;height:2.6rem;margin-right:.6rem}
#trial#trial:not([data-input=pad]) #peer-keys .kb{display:inline-flex;align-items:center;gap:.4rem}
${S} #peer-keys .to{opacity:.6}
#peer-touch{display:none}
/* Reaction and horn marks over the other cars, and your own reaction's confirmation. */
#peer-bubbles{position:fixed;inset:0;pointer-events:none;z-index:5}
html body #peer-bubbles .bubble,html body #peer-own{position:absolute;left:0;top:0;display:grid;place-items:center;width:4.4rem;height:4rem;${HUD};border-radius:var(--t-kr)}
#peer-bubbles .bubble svg,#peer-own svg{width:2.4rem;height:2.4rem}
html body #peer-bubbles .honk{width:3.8rem;height:3.4rem}
#peer-bubbles .honk svg{width:2.1rem;height:2.1rem}
#peer-bubbles .bubble[hidden],#peer-own[hidden]{display:none}
html body #peer-own{position:fixed;left:auto;top:auto;right:4.8rem;bottom:8.4rem;z-index:6;pointer-events:none}
#peer-own.pop{animation:peer-in var(--t-d) var(--t-ease) both}
/* Final order: one panel over the blurred scene, rows in the game's numerals, the winner largest, your name in red. */
#trial #trial-rooms.podium #peer-drivers{display:none}
${S} #peer-podium{position:absolute;left:62rem;top:0;width:min(58rem,calc(100vw - 71.6rem));padding:0 1.2rem;${PANEL}}
${S} #peer-podium>div{position:relative;display:grid;grid-template-columns:5.6rem 3rem minmax(0,1fr) auto 4.4rem;align-items:center;height:5.2rem;padding:0 1.2rem 0 0;
 box-shadow:inset 0 1px var(--t-line);color:var(--t-tfg);${LABEL};font-weight:600;font-size:2rem}
${S} #peer-podium>div:first-child{box-shadow:none}
${S} #peer-podium b{text-align:center;${NUM};font-size:2.4rem;color:rgba(255,255,255,.55)}
${S} #peer-podium .chip{justify-self:center}
${S} #peer-podium .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:1rem}
${S} #peer-podium .t{display:flex;align-items:center;gap:.6rem;justify-self:end;${NUM};font-size:2.2rem}
${S} #peer-podium .x{justify-self:end}
${S} #peer-podium .r1{height:8.4rem;font-size:3.2rem}
${S} #peer-podium .r1 b{font-size:5.2rem;color:#fff}
${S} #peer-podium .r1 .t{font-size:3.4rem}
${S} #peer-podium :is(.r2,.r3){height:6rem;font-size:2.4rem}
${S} #peer-podium :is(.r2,.r3) b{font-size:3.2rem;color:#fff}
${S} #peer-podium .out>:not(.x){opacity:.6}
${S} #peer-podium .flagged{display:inline-grid;place-items:center;width:2rem;height:2rem;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(255,255,255,.6)}
${S} #peer-podium .flagged::before{content:"?";color:#fff;font:700 1.2rem/1 var(--t-ui)}
/* Phones in landscape: the order is the right-hand column beside the room (Tools/rooms.js), scrolling on its own. */
@media(min-aspect-ratio:5/4){
 ${T} #peer-podium{left:calc(50% + 6px);right:0;width:auto;max-height:calc(100dvh - 84px - env(safe-area-inset-bottom));overflow:auto;padding:0 8px}
}
@media(max-aspect-ratio:5/4){
 #trial #trial-rooms.podium .room-body{display:flex;flex-direction:column}
 #trial #trial-rooms.podium #peer-podium{order:-1;margin:0 0 10px}
 ${S} #peer-podium{position:static;width:100%;margin-top:8px;padding:0 8px}
}
@media(max-aspect-ratio:5/4),(pointer:coarse){
 ${S} #peer-podium>div{height:38px;font-size:15px;grid-template-columns:34px 22px minmax(0,1fr) auto 34px}
 ${S} #peer-podium b{font-size:18px}
 ${S} #peer-podium .t{font-size:16px}
 ${S} #peer-podium .r1{height:50px;font-size:20px}${S} #peer-podium .r1 b{font-size:30px}${S} #peer-podium .r1 .t{font-size:22px}
 ${S} #peer-podium :is(.r2,.r3){height:42px;font-size:17px}${S} #peer-podium :is(.r2,.r3) b{font-size:22px}
 ${S} :is(#trial-rooms,#peer-spectate,#peer-podium) .chip{width:10px;height:10px}
}
${T} #peer-tower{left:calc(10px + env(safe-area-inset-left));top:calc(12px + env(safe-area-inset-top));width:clamp(190px,34vw,300px)}
${T} #peer-tower>div{height:28px;margin-bottom:3px;font-size:13px;grid-template-columns:28px 20px minmax(0,1fr) auto 30px}
${T} #peer-tower b{font-size:15px}
${T} #peer-tower .v{font-size:14px}
${T} #peer-tower .far{display:none}
${T} #peer-strap{left:calc(10px + env(safe-area-inset-left));bottom:calc(12px + env(safe-area-inset-bottom));height:52px;gap:10px;padding-right:8px}
${T} #peer-strap .p{min-width:52px;font-size:24px;padding:0 10px}
${T} #peer-strap .nm{font-size:20px;max-width:30vw}
${T} #peer-strap .ahead{font-size:17px;padding-left:10px;margin-left:2px}
${T} #peer-strap .sw{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:var(--t-kr);background:var(--t-kbg);box-shadow:var(--t-kb);color:var(--t-icon)}
${T} #peer-strap .sw svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
${T} #peer-keys{display:none}
${T} #peer-touch{display:flex;position:absolute;right:calc(12px + env(safe-area-inset-right));bottom:calc(12px + env(safe-area-inset-bottom));gap:10px;align-items:flex-end}
${T} #peer-touch button{display:grid;place-items:center;min-width:52px;height:52px;padding:0 16px;${TILE};${LABEL};font-size:15px;transition:background var(--t-d) var(--t-ease)}
${T} #peer-touch button:active{background:var(--t-on);box-shadow:var(--t-onb);color:#fff}
${T} #peer-touch svg{width:24px;height:24px;color:var(--t-icon)}
${T} #peer-touch button:active svg{color:#fff}
${T} #peer-touch .fan{display:flex;flex-direction:column;gap:8px}
${T} #peer-touch .fan[hidden]{display:none}
html[data-touch] body #peer-own{right:16px;bottom:76px}
#peer-horn{display:none}
html[data-touch] body:is([data-trial=countdown],[data-trial=running])[data-view=drive] #peer-horn.on{display:grid}
html body #peer-horn{position:fixed;z-index:4;top:calc(60px + env(safe-area-inset-top));right:calc(clamp(10px,3vw,24px) + env(safe-area-inset-right));place-items:center;width:48px;height:48px;padding:0;
 ${HUD};border-radius:50%;color:var(--t-icon);touch-action:none;pointer-events:auto}
#peer-horn svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
html body #peer-horn.held{background:var(--t-on);box-shadow:var(--t-onb);color:#fff}
`;

// `swatch(player)` is the colour of that driver's car as every client resolves it
// (Tools/rooms.js: their own BMW paint, or the room's fallback for a duplicate).
export function roomShow({panel,trial,T,tracks,room,cars,course,swatch=p=>(ROOM_PAINTS[p?.paint]??ROOM_PAINTS[0]).hex}){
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
      <nav id="peer-keys">${pb(`<i class="key bump" data-k="LB"></i><i class="key bump" data-k="RB"></i>`,cap('← →'),'Driver')}${pb(cross,cap('1')+'<span class="to">–</span>'+cap('4'),'React')}${pb(padKey('B'),cap('Esc'),'Room')}</nav>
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
  let watching=null,doneAt=null,position=null,init=false,hornKey=false,hornTouch=false,hornButton=null;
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
    init=false;doneAt=null;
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
    init=false;doneAt=null;render();
  }
  function camera(cam,dt){
    const r=room();
    if(watching&&r?.round){
      const b=tracks.at(watching,r.now()),list=racers(),still=list.some(p=>p.id===watching);
      // The watched driver stopped racing: someone who retired or left is left at once for the
      // leader of the rest; a finisher after FINISH_HOLD s, seen over the line. Never for nobody.
      const now=performance.now();
      if(still)doneAt=null;else doneAt??=now;
      const p=still?null:r.players.find(p=>p.id===watching);
      const over=!still&&list.length>0&&(!p||!p.time||now-doneAt>=FINISH_HOLD*1000);
      if(!b||b.stale&&!still||over){step(1);return;}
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
      el.style.setProperty('--paint',swatch(player));
      el.innerHTML=svg(REACTION_ICONS[r]);
    }
    if(id===room()?.id){
      // Your own reaction: a short confirmation at the lower right.
      own.innerHTML=svg(REACTION_ICONS[r]);own.style.setProperty('--paint',swatch(player));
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
  const horns=hornVoices(()=>trial.game.motor?.ctx,()=>{const s=trial.settings;return s?.mute?0:(s?.volume??1)*.5;});
  const sound=(id,level,dt)=>horns.sound(id,level,dt);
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
      if(el.dataset.on!==(on?'1':'0')){el.dataset.on=on?'1':'0';el.innerHTML=svg(HORN_ICON);el.style.setProperty('--paint',swatch(player));}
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
    strap.querySelector('.chip').style.setProperty('--paint',swatch(x.p));
    const name=nickname(x.p.name);
    if(strap.querySelector('.nm').textContent!==name)strap.querySelector('.nm').textContent=name;
    const front=ahead?(ahead.rank===0?`<i class="chip" style="--paint:${swatch(ahead.p)}"></i>${svg(FLAG_ICON,'fin')}`:`<i class="chip" style="--paint:${swatch(ahead.p)}"></i>${metres(ahead.s-x.s)}`):'';
    const box=strap.querySelector('.ahead');
    if(box.dataset.html!==front){box.innerHTML=front;box.dataset.html=front;box.hidden=!front;}
    // The tower: everyone, one straight edge. Finished drivers show a flag, the rest their distance to the leader.
    const rows=list.map((y,k)=>{
      const v=y.rank===0?svg(FLAG_ICON,'fin'):y.rank===2?(y.p.retired?'Retired':'DNF'):y===lead?'':`+${metres(lead.s-y.s)}`;
      const cls=[y.p.id===watching&&'on',y.p.id===r.id&&'mine',y.rank===2&&'out',k>2&&y.p.id!==watching&&y.p.id!==r.id&&'far'].filter(Boolean).join(' ');
      return `<div class="${cls}" style="--paint:${swatch(y.p)}"><b>${y.rank===2?'–':k+1}</b><i class="chip"></i><span class="nm">${esc(nickname(y.p.name))}${y.p.id===r.id?'<i class="you">You</i>':''}</span><span class="v">${v}</span><span class="x">${reactionMark(y.p.id)}</span></div>`;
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
      return `<div class="${mine?'mine':''}${tier}" style="--paint:${swatch(p)}"><b>${p.time?k+1:'–'}</b><i class="chip"></i><span class="nm">${esc(nickname(p.name))}${mine?'<i class="you">You</i>':''}</span><span class="t">${result}${flag}</span><span class="x">${reactionMark(p.id)}</span></div>`;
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
  return {watch,stop,racers,camera,key,pad,horn,frame,react,render,silence:()=>{hornKey=hornTouch=false;horns.silence();},get watching(){return watching;}};
}
