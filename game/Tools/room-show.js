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
  '<text x="12" y="16.6" text-anchor="middle" font-size="12.5" font-weight="900" font-style="italic" font-family="Barlow Condensed,sans-serif" stroke="none" fill="currentColor">GG</text>'
];
export const HORN_ICON='<path d="M3 10v4h3l6 4V6L6 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>';
const svg=(path,cls='')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const BUBBLE_S=2.6;   // seconds a reaction stays up
const HORN_RANGE=160; // metres at which a remote horn fades out

export function roomShow({panel,trial,T,tracks,room,cars,course}){
  const $=id=>panel.querySelector('#peer-'+id);
  panel.querySelector('.room-body').insertAdjacentHTML('beforeend',`
    <section id="peer-spectate" hidden>
      <div id="peer-target"><i></i><b></b><span></span></div>
      <div id="peer-order"></div>
    </section>
    <section id="peer-podium" hidden></section>`);
  const bubbles=document.createElement('div');
  bubbles.id='peer-bubbles';
  document.body.append(bubbles);
  let watching=null,position=null,init=false,hornKey=false,hornTouch=false,mine=null;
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
    }).sort((a,b)=>a.rank-b.rank||(a.rank===0?a.p.time-b.p.time:b.s-a.s));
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
    const now=performance.now()/1000;
    for(const el of bubbles.children){
      const id=el.dataset.id,entry=cars().get(id),b=r&&tracks.at(id,r.now());
      const shown=entry?.car.visible&&b&&(el.classList.contains('honk')?el.dataset.on==='1':reactions.get(id)?.until>now);
      if(!shown){el.hidden=true;continue;}
      screen.set(b.x,b.z+1.75,b.y).project(cam);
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
    if(id===room()?.id)mine={r,until:performance.now()/1000+BUBBLE_S};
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
  function hud(p){
    const r=room(),list=order(p.s),i=list.findIndex(x=>x.p.id===watching);
    if(i<0)return;
    const x=list[i],ahead=list.slice(0,i).reverse().find(y=>y.rank===1);
    const target=$('target');
    target.querySelector('i').style.background=PAINTS[x.p.paint];
    const name=nickname(x.p.name),pos=`P${i+1}`;
    if(target.querySelector('b').textContent!==name)target.querySelector('b').textContent=name;
    const gap=ahead?`${pos}  −${Math.max(0,Math.round(ahead.s-x.s))} m`:pos;
    if(target.querySelector('span').textContent!==gap)target.querySelector('span').textContent=gap;
    const rows=$('order');
    const html=list.map((y,k)=>`<div class="${y.p.id===watching?'on':''}${y.rank===2?' out':''}"><i style="background:${PAINTS[y.p.paint]}"></i><b>${k+1}</b>${reactionMark(y.p.id)}</div>`).join('');
    if(rows.dataset.html!==html){rows.innerHTML=html;rows.dataset.html=html;}
  }
  function reactionMark(id){
    const e=reactions.get(id);
    return e&&e.until>performance.now()/1000?svg(REACTION_ICONS[e.r],'react'):'';
  }
  const clock=t=>{const m=Math.floor(t/60),s=t-m*60;return `${m}:${s.toFixed(3).padStart(6,'0')}`;};
  function podium(){
    const r=room(),list=order(-Infinity),best=list[0]?.p.time;
    return list.map((y,k)=>{
      const p=y.p,mine=p.id===r.id;
      const result=p.time?(k===0?clock(p.time):`+${(p.time-best).toFixed(3)}`):p.retired?'Retired':'DNF';
      const flag=p.flag?`<i class="flag" title="Unverified result"></i>`:'';
      return `<div class="${mine?'mine':''}${k<3&&p.time?' top':''}" style="--paint:${PAINTS[p.paint]}"><b>${p.time?k+1:'–'}</b><span class="name">${nickname(p.name)}${reactionMark(p.id)}</span><span class="result">${result}${flag}</span></div>`;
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
