import {bodyLean,leaning,hubHeight} from './car-lean.js';
import {PeerRoom,discover,codeOK,nickname,VERSION,FLAG,savedSeat} from './peer-room.js';
import {attachCarContact} from './car-contact.js';
import {remoteCars} from './remote-cars.js';
import {roomChecks} from './room-checks.js';
import {roomShow} from './room-show.js';
import {roomLooks,paintRoom,wireLook,cleanLook} from './car-look.js';
import {ROOM_PAINTS} from './z4-paints.js';
import {rude} from './leaderboard/worker.js';
import {uiIcon} from './ui-icons.js';
import {setText} from './set-text.js';

// Styles: tiles with cockpit (docs/interface.md), from the tokens in Tools/interface.js.
// Selectors repeat #trial to outrank trial.js and interface.js. Desktop placement under D
// (the left column every list screen shares); phones keep the flow with pixel floors.
const S='#trial#trial#trial',D='html:not([data-touch]) '+S,T='html[data-touch] '+S;
const NUM='font-family:var(--t-num);font-weight:var(--t-numw);font-style:normal;letter-spacing:0';
// Panels over the scene blur it behind a light tint (flat on Potato and Low: Tools/interface.js).
const PANEL='background:var(--t-panel);-webkit-backdrop-filter:var(--t-panel-filter);backdrop-filter:var(--t-panel-filter);box-shadow:var(--t-tb);border-radius:var(--t-r)';
const SMALL='font-family:var(--t-ui);font-style:normal;font-weight:600;text-transform:uppercase;letter-spacing:var(--t-uls)';
const CSS=`
#trial #trial-rooms{--e:63rem}
${D} #trial-rooms .room-body{position:absolute;left:4.8rem;top:11.4rem;width:58rem}
${S} #trial-rooms :is(.list,.tower){position:relative;inset:auto;width:auto}
/* The two fields: settings rows on one panel; the focused row a quiet fill, a red rim and a red label. */
${S} #trial-rooms .list{display:block;padding:0 1.2rem;${PANEL}}
${S} #trial-rooms .list .item{display:flex;flex-direction:row;align-items:center;justify-content:space-between;width:100%;height:5.6rem;margin:0;padding:0 1.2rem;
 clip-path:none;background:none;border-radius:calc(var(--t-r)*.6);animation:none;box-shadow:none}
${S} #trial-rooms .list .item+.item{box-shadow:inset 0 1px var(--t-line)}
${S} #trial-rooms .list .item:focus-within{background:var(--t-segbg);box-shadow:inset 0 0 0 1px var(--t-red)}
${S} #trial-rooms .list .id{padding:0;min-width:0;background:none;clip-path:none}
${S} #trial-rooms .list .n{font:600 1.9rem/1 var(--t-ui);font-style:normal;letter-spacing:var(--t-uls);text-transform:var(--t-kcase);color:rgba(255,255,255,.72)}
${S} #trial-rooms .list .item:focus-within .n{color:var(--t-red)}
${S} #trial-rooms input{margin-left:auto;width:24rem;height:4rem;padding:0 1.2rem;border:0;border-radius:calc(var(--t-r)*.5);background:rgba(0,0,0,.4);clip-path:none;box-shadow:inset 0 0 0 1px rgba(255,255,255,.16);
 font:700 2.1rem/1 var(--t-ui);font-style:normal;text-transform:none;color:var(--t-tfg);text-align:right;caret-color:var(--t-red);outline:0}
${S} #trial-rooms #peer-code{${NUM};font-size:2.2rem;letter-spacing:.12em;text-transform:uppercase}
${S} #trial-rooms input::placeholder{color:rgba(255,255,255,.5)}
/* The choices: one row of tiles, the next step wider. */
${S} #trial-rooms section>.tower{display:flex;gap:1.2rem;margin-top:1.8rem}
${S} #trial-rooms section>.tower .item{flex:1 1 0;min-width:0;width:auto;height:9.6rem;margin:0;padding:1.2rem 1.44rem;white-space:normal}
${S} #trial-rooms section>.tower .item.big{flex-grow:1.7;order:-1}
${S} #trial-rooms section>.tower .item.last{order:1}
${D} #trial-rooms section>.tower .item:not(.big){max-width:16rem}
${S} #trial-rooms section>.tower .item .ico{top:1.2rem;left:1.44rem;font-size:2.64rem}
${S} #trial-rooms .tower .item .lab,${S} #trial-rooms .tower .item:is(:focus,:focus-within) .lab{font-size:calc(var(--t-tsz)*.8);line-height:1.1;white-space:nowrap}
${S} #trial-rooms .tower .item.sel:not(:focus){box-shadow:inset 0 0 0 1px var(--t-red)}
${S} #trial-rooms .tower .item.sel:not(:focus) .lab{color:var(--t-red)}
${S} #trial-rooms .tower .item:disabled{opacity:1}
/* Join waits for a code: quiet until one is typed. Pressing it still says what is missing. */
${S} #peer-home:has(#peer-code:placeholder-shown) #peer-join:not(:focus)>*{opacity:.55}
${S} #trial-rooms .tower .item:disabled>*{opacity:.4}
/* Back is the Esc/B prompt on desktop, a tile on touch. */
${D} #trial-rooms .room-body>.tower{display:none}
${T} #trial-rooms .room-body>.tower{display:flex;margin-top:12px}
${T} #trial-rooms .room-body>.tower .item{flex-direction:row;align-items:center;justify-content:flex-start;gap:10px;width:auto;height:44px;padding:0 16px}
${T} #trial-rooms .room-body>.tower .item .ico{position:static;font-size:20px}
/* The room code, the status line and the privacy note. */
${S} #peer-key{display:block;margin:0 0 .4rem;${NUM};font-size:6rem;line-height:1;letter-spacing:.08em;color:#fff}
${S} #peer-key.wait{display:flex;align-items:center;height:6rem;font:600 2.4rem/1 var(--t-ui);letter-spacing:var(--t-tls);text-transform:uppercase;color:rgba(255,255,255,.72)}
${T} #peer-key.wait{height:30px;font-size:16px}
${S} #peer-status{display:block;margin:1.4rem 0 0;font:500 1.5rem/1.35 var(--t-ui);font-style:normal;text-transform:none;letter-spacing:.02em}
${S} #trial-rooms .list small{display:block;padding:1.1rem 1.2rem 1.3rem;box-shadow:inset 0 1px var(--t-line);font:500 1.4rem/1.3 var(--t-ui);letter-spacing:.02em;color:rgba(255,255,255,.55)}
${S} #peer-status{color:var(--t-tfg)}
${S} #peer-status:empty{display:none}
/* Drivers and open rooms: one panel of rows beside the column. */
${S} :is(#peer-drivers,#peer-list){position:absolute;left:62rem;top:0;width:min(49rem,calc(100vw - 71.6rem));max-height:44rem;overflow:auto}
${S} :is(#peer-drivers,#peer-list):not(:empty){padding:0 1.2rem;${PANEL}}
${S} :is(#peer-drivers,#peer-list):empty{display:none}
${S} #peer-drivers div,${S} #peer-list .item{display:flex;flex-direction:row;align-items:center;justify-content:flex-start;width:100%;height:5.2rem;margin:0;padding:0 1.2rem;
 border:0;border-radius:0;clip-path:none;background:none;box-shadow:inset 0 1px var(--t-line);font:600 1.8rem/1 var(--t-ui);font-style:normal;letter-spacing:var(--t-uls);text-transform:uppercase;color:var(--t-tfg);animation:none}
${S} #peer-drivers div:first-child,${S} #peer-list .item:first-child{box-shadow:none}
/* The panel's head line: what the room waits for and how full it is; browse messages use it too. */
${S} :is(#peer-drivers,#peer-list) .state{display:flex;align-items:center;height:4.4rem;padding:0 1.2rem;${SMALL};font-size:1.4rem;color:rgba(255,255,255,.6)}
${S} :is(#peer-drivers,#peer-list) .state .n{margin-left:auto;${NUM};font-size:1.6rem}
${S} :is(#peer-drivers,#peer-list) .state+*{box-shadow:inset 0 1px var(--t-line)}
${S} #peer-drivers .state::before{content:none}
${S} #peer-list .state:only-child{height:5.2rem;color:var(--t-tfg)}
${S} #peer-drivers div::before{content:"";flex:none;width:1.6rem;height:1.6rem;margin-right:1.4rem;border-radius:50%;background:var(--paint);transform:none}
${S} #peer-drivers span{margin-left:auto;${SMALL};font-size:1.5rem;color:rgba(255,255,255,.5)}
${S} #peer-drivers span.live{color:#fff}
${S} #peer-drivers span.t{${NUM};font-size:1.9rem;color:#fff}
${S} #peer-drivers .you{margin-left:.8rem;font-style:normal;font-size:1.3rem;color:rgba(255,255,255,.55)}
${S} #peer-drivers div.away{opacity:.5}
${S} #peer-drivers span.flagged::after{content:"?";display:inline-grid;place-items:center;margin-left:.6rem;width:1.8rem;height:1.8rem;border-radius:50%;
 box-shadow:inset 0 0 0 1px rgba(255,255,255,.6);color:#fff;font:700 1.2rem/1 var(--t-ui);vertical-align:.1em}
${S} #peer-list .item .n{margin-left:auto;${NUM};font-size:1.9rem;color:rgba(255,255,255,.6)}
${S} #peer-list .item:focus .n{color:#fff}
${S} #peer-list .item:focus{background:var(--t-on);color:var(--t-onfg);border-radius:calc(var(--t-r)*.6);box-shadow:var(--t-onb)}
${S} #peer-list .item:disabled{opacity:.45}
/* In the race: the nearest driver and the gap, a HUD chip edged in their paint. */
#peer-gap:not(:empty){position:absolute;right:4rem;top:30%;padding:1rem 1.6rem;border:0;border-left:.4rem solid;border-radius:var(--t-hr);background:var(--t-hud);
 box-shadow:var(--t-tb);${NUM};font-size:2.4rem;line-height:1;color:#fff}
/* Phones: under the timer, clear of the camera, pause and horn buttons. */
html[data-touch] #trial #peer-gap:not(:empty){top:calc(54px + env(safe-area-inset-top));right:auto;left:50%;translate:-50% 0;padding:6px 10px;font-size:15px;border-left-width:3px}
/* Phones in landscape: two columns, the room on the left (code, a 2 x 2 grid of tiles, Back), its list on the right
   scrolling on its own; the primary tile spans the row. Narrow windows: one scrolling column. */
${T} #trial-rooms .room-body{position:relative;inset:auto;width:100%}
${T} #trial-rooms :is(.list,.tower,.item){max-width:100%}
${T} #trial-rooms .list{padding:0}
${T} #trial-rooms .list .item{height:48px;padding:0 12px}
${T} #trial-rooms .list .n{font-size:15px}
${T} #trial-rooms input,${T} #trial-rooms #peer-code{width:55%;height:36px;padding:0 10px;font-size:16px}
${T} #trial-rooms section>.tower{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}
${T} #trial-rooms section>.tower .item{height:48px;padding:0 12px}
${T} #trial-rooms section>.tower .item.big{grid-column:1/-1}
${T} #trial-rooms #peer-home>.tower .item.big{grid-column:auto}
${T} #trial-rooms section>.tower .item .ico{position:static;font-size:20px}
${T} #trial-rooms .tower .item .lab,${T} #trial-rooms .tower .item:is(:focus,:focus-within) .lab{font-size:14px}
${T} #peer-key{font-size:30px;margin:0 0 2px}
${T} #peer-status{font-size:13px;margin:8px 0 0}
${T} #trial-rooms .list small{font-size:13px;line-height:1.3;padding:8px 12px 10px;color:rgba(255,255,255,.65)}
@media(min-aspect-ratio:5/4){
 ${T} #trial-rooms .room-body>:is(.tower,#peer-status),${T} :is(#peer-home,#peer-lobby)>:not(#peer-drivers,#peer-list){width:calc(50% - 6px)}
 ${T} :is(#peer-drivers,#peer-list){position:absolute;left:calc(50% + 6px);right:0;top:0;width:auto;max-height:calc(100dvh - 84px - env(safe-area-inset-bottom));overflow:auto}
 ${T} #peer-drivers div,${T} #peer-list .item{height:40px;font-size:15px}
 ${T} #peer-drivers div::before{width:10px;height:10px;margin-right:10px}
 ${T} #peer-drivers span{font-size:12px}
 ${T} #peer-drivers span.t{font-size:15px}
}
@media(orientation:portrait){${T} #trial-rooms .room-body{margin-top:auto}}
@media(max-aspect-ratio:5/4){
 #trial #trial-rooms{overflow:auto}
 #trial-rooms .room-body{padding-bottom:8rem}
 ${S} :is(#peer-drivers,#peer-list){position:static;width:100%;max-height:none;margin-top:10px}
 ${S} #peer-drivers div,${S} #peer-list .item{height:40px;font-size:16px}
 ${S} #peer-drivers span{font-size:12px}
 ${S} #peer-drivers span.t{font-size:15px}
}
`;

// A finishing time as the game shows it: 5:31.402.
const laptime=t=>{const m=Math.floor(t/60),r=t-m*60;return m+':'+(r<10?'0':'')+r.toFixed(3);};

// Garage lane: `look` (Tools/car-look.js carLook) dresses rival copies and
// the player's car; `profile` (Tools/profile.js) gives the chosen look and name.
export function installRooms({trial,scene,exterior,T,look:style,profile}){
  const invite=new URLSearchParams(location.search).get('room')?.toUpperCase();
  // A reload during a room offers the same seat back for a short while.
  const seat=savedSeat();
  const invited=codeOK(invite)||!!seat;
  const drive=trial.game.drive,course=window.course;
  const panel=trial.roomPanel;
  const el=id=>panel.querySelector('#peer-'+id);
  const status=text=>{el('status').textContent=text;};
  const button=(id,art,label)=>trial.roomWord(id,art,label);
  const field=(id,label,max,placeholder)=>`<label class="item field"><span class="id"><span class="n">${label}</span></span><input id="peer-${id}" maxlength="${max}" placeholder="${placeholder}" aria-label="${label}" autocomplete="off" spellcheck="false"></label>`;
  panel.insertAdjacentHTML('beforeend',`<style>${CSS}</style>
  <div class="room-body sheet">
    <section id="peer-home">
      <div class="list">${field('name','Driver',16,'Driver')}${field('code','Room code',6,'ABC123')}<small>Direct connections may reveal your IP to other drivers.</small></div>
      <nav class="tower">
        ${button('join','resume','Join')}${button('host','multiplayer','Host')}
        ${button('public','lock','Private')}${button('find','search','Browse')}
      </nav>
      <div id="peer-list"></div>
    </section>
    <section id="peer-lobby" hidden>
      <strong id="peer-key"></strong>
      <nav class="tower">${button('action','check','Ready')}${button('watch','eye','Watch')}${button('retire','close','Retire')}${button('mode','ghost','Ghosts')}${button('copy','link','Invite')}${button('leave','exit','Leave')}</nav>
      <div id="peer-drivers"></div>
    </section>
    <nav class="tower">${button('close','back','Back')}</nav>
    <div id="peer-status" role="status"></div>
  </div>`);
  // Icons that change with the room's state (Tools/ui-icons.js).
  const setArt=(id,name)=>{const b=el(id);if(b.dataset.art!==name){b.dataset.art=name;b.querySelector('.ico').innerHTML=uiIcon(name);}};
  const gapLabel=document.createElement('div');
  gapLabel.id='peer-gap';document.getElementById('trial-hud').append(gapLabel);
  // Room options this host prefers, kept in this browser: {listed, contact}.
  const PREFS='athens.rooms.v1';
  const prefs=(()=>{try{const v=JSON.parse(localStorage.getItem(PREFS)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}})();
  const keep=()=>{try{localStorage.setItem(PREFS,JSON.stringify({listed,contact:contactMode}));}catch{}};
  let listed=prefs.listed===true,contactMode=prefs.contact===true;
  const publicLabel=()=>{el('public').querySelector('.lab').textContent=listed?'Public':'Private';setArt('public',listed?'unlock':'lock');};
  publicLabel();
  el('public').onclick=()=>{listed=!listed;publicLabel();keep();};
  if(codeOK(invite))el('code').value=invite;
  else if(seat){el('code').value=seat.code;el('name').value=seat.name;}
  if(!seat&&profile?.name)el('name').value=profile.name;
  let room,browse,stubFeed;
  const cars=new Map(),tracks=remoteCars();
  const checks=course?roomChecks({start:course.start,finish:course.finish}):null;
  // Spectating, the podium, reactions and the horn (Tools/room-show.js).
  const show=roomShow({panel,trial,T,tracks,room:()=>room,cars:()=>cars,course,render:()=>render(),swatch:p=>p?lookOf(p).swatch:ROOM_PAINTS[0].hex});
  // Room clock at the last drawn frame, advanced per physics step for contact.
  // carHits (debug): car hits this car took, seen here or reported by the other browser.
  let clock=0,carHits=0;
  const racing=()=>!!room?.round&&!room.spectator&&(trial.state==='running'||trial.state==='countdown'||trial.state==='paused');
  const contact=attachCarContact(drive,{
    enabled:()=>!!room?.contact&&racing()&&trial.state!=='paused',
    others(step){
      clock+=step*1000;
      const list=[];
      for(const player of room.players){
        if(player.id===room.id||player.away||player.time||player.retired)continue;
        const p=tracks.at(player.id,clock);
        if(!p)continue;
        // Remote velocities come from the network: never faster than the car can go.
        const v=Math.hypot(p.vx,p.vy),k=v>85?85/v:1;
        list.push({id:player.id,x:p.x,y:p.y,yaw:p.yaw,vx:p.vx*k,vy:p.vy*k,w:Math.max(-6,Math.min(6,p.w)),
          solid:solidCar(player,p),share:.5});
      }
      return list;
    },
    hit(h,o){
      // Sound, shake and rumble come from the car's impact record. No time charge, no damage.
      const dv=Math.hypot(h.dvx,h.dvy);
      if(h.speed>.5)carHits++;
      if((h.speed>.6||dv>.3)&&drive.world)drive.world.impact(drive,'car',dv,h.px,h.py,drive.pose().z+.45,'car');
    },
    send:(id,dvx,dvy)=>room?.sendHit(id,dvx,dvy)
  });
  // A car you can hit: fresh packets, not ghosting after a reset or tow, not paused
  // (a paused car would be a wall nobody can move), not finished or retired.
  const solidCar=(player,p)=>p.solid&&!p.jumped&&!(p.flags&(FLAG.ghost|FLAG.paused))&&!player.time&&!player.retired;
  // The other driver's browser saw a hit this one missed: take the opposite kick now.
  function struck(from,dvx,dvy){
    const sender=room?.players.find(p=>p.id===from),near=sender&&tracks.at(from,room.now());
    if(trial.state==='paused'||!sender||sender.time||sender.retired||!contact.struck(from,dvx,dvy,near))return;
    // Under lag the rammed car usually learns of a hit this way, not from its own overlap: count both.
    carHits++;
    const pose=drive.pose();
    drive.world?.impact(drive,'car',Math.hypot(dvx,dvy),pose.x,pose.y,pose.z+.45,'car');
  }
  const body=new Set(),trim=new Map();
  // Each driver's car by id: their own look, or the host's distinct paint (Tools/car-look.js roomLooks).
  let looks=new Map();
  // Before the roster is read: the room paint of the driver's slot, in its own finish.
  const lookOf=p=>looks.get(p.id)??fallback(p);
  const fallback=p=>{const paint=(ROOM_PAINTS[p.paint]??ROOM_PAINTS[0]);return {look:cleanLook({paint:paint.id}),paint:paint.id,swatch:paint.hex,own:false};};
  const signature=p=>{const e=lookOf(p);return e.swatch+(e.own?'':'r')+JSON.stringify(e.look);};
  exterior.traverse(o=>{
    if(!o.isMesh)return;
    o.castShadow=o.receiveShadow=false;
    for(const m of [o.material].flat())if(m.name==='Z4_CarbonBlack')body.add(m);
  });
  // The body's own probe reflection, for every rival's paint.
  const probe=[...body][0]?.envMap??null;
  function rival(player){
    const car=exterior.clone(true),entry=lookOf(player);
    // The same physical paint as the player's car (Tools/car-look.js paintRoom):
    // the driver's BMW paint in its own finish, clearcoat and probe reflection.
    const paint=new T.MeshPhysicalMaterial({name:'Room paint',envMap:probe});
    paintRoom(paint,entry);
    function material(source){
      if(body.has(source))return paint;
      if(!trim.has(source))trim.set(source,source.clone());
      return trim.get(source);
    }
    const meshes=[];
    car.traverse(o=>{
      if(!o.isMesh)return;
      // The third brake light and its housing share a mesh with two groups.
      const source=o.material;
      o.material=Array.isArray(source)?source.map(material):material(source);
      meshes.push([o,o.material]);
    });
    // Contact rooms draw a car you cannot hit (late packets, after a reset, paused,
    // finished) as a pale shell in its paint, like the solo ghost.
    const ghost=new T.MeshBasicMaterial({color:entry.swatch,transparent:true,opacity:.3,depthWrite:false});
    let pale=false;
    const fade=on=>{
      if(on===pale)return;pale=on;
      for(const [mesh,mat] of meshes)mesh.material=on?(Array.isArray(mat)?mat.map(()=>ghost):ghost):mat;
    };
    const made=style?style.dress(car,entry.look):[];
    const wheels=car.children.filter(o=>o.name.startsWith('Wheel_'));
    // The body leans on its springs over the standing wheels, about the same point as the player's (play.js sprung).
    const body3=car.getObjectByName('Body'),sprung=new T.Group();
    if(body3){sprung.position.y=.42;body3.position.y-=.42;sprung.add(body3);car.add(sprung);}
    return {car,sprung,lean:leaning(),leanAt:0,paint,fade,wheels,sig:signature(player),dispose(){ghost.dispose();paint.dispose();for(const x of made)x.dispose();}};
  }
  function clean(){
    // No race, no horns: a horn held when the race ended or the driver left stops now.
    if(!room?.round)show.silence();
    looks=room?roomLooks(room.players,ROOM_PAINTS,rude):new Map();
    for(const [id,entry] of cars)if(!room?.round||!room.players.some(p=>p.id===id&&signature(p)===entry.sig)){
      scene.remove(entry.car);entry.dispose();cars.delete(id);
    }
    for(const id of [...tracks.ids()])if(!room?.round||!room.players.some(p=>p.id===id&&!p.away))tracks.delete(id);
    if(!room){for(const m of trim.values())m.dispose();trim.clear();}
    // The player's own car: their look, unless an earlier driver has the same paint.
    style?.room(room?.me?lookOf(room.me):null);
    gapLabel.textContent='';
  }
  let lastPhase='',endArmed=0;
  function render(){
    clean();
    el('home').hidden=!!room;el('lobby').hidden=!room;
    trial.roomLabels(!!room);
    // The next step is the wider tile: Join when invited, otherwise Host.
    el('join').classList.toggle('big',invited);el('host').classList.toggle('big',!invited);
    // A new phase lights its own next step, so a room that goes live never leaves you on Leave.
    const phase=!room?'home':!room.live?'connecting':!room.round?'lobby':room.done?'done':room.spectator||room.me?.time||room.me?.retired?'over':'race';
    const fresh=phase!==lastPhase;lastPhase=phase;
    if(!room){trial.roomFocus(invited?'join':'host',fresh);return;}
    el('key').textContent=room.live?room.code:'Connecting';
    el('key').classList.toggle('wait',!room.live);
    el('copy').hidden=!room.live;
    el('leave').querySelector('.lab').textContent=room.live?'Leave':'Cancel';
    const action=el('action');
    action.hidden=!room.live||!!room.round&&!room.leader;
    action.disabled=room.leader&&!room.round&&!room.canStart;
    // Ready is a toggle: on, it keeps a red outline (a selection, not focus). End race ends it for
    // everyone, so it asks once more (Confirm) for a few seconds.
    if(!room.round||room.done||!room.leader)endArmed=0;
    const armed=endArmed>performance.now();
    const [icon,word]=room.round?(room.done?['restart','Rematch']:['start',armed?'End for all':'End race']):room.leader?['start','Start race']:['check','Ready'];
    action.querySelector('.lab').textContent=word;
    const on=!room.round&&!room.leader&&!!room.me?.ready;
    action.classList.toggle('sel',on||armed);
    if(!room.round&&!room.leader)action.setAttribute('aria-pressed',String(on));else action.removeAttribute('aria-pressed');
    setArt('action',icon);
    // The host's room option. Guests see it but cannot change it.
    const mode=el('mode');
    mode.hidden=!room.live||!!room.round;
    mode.disabled=!room.leader||!!room.round;
    mode.querySelector('.lab').textContent=room.contact?'Contact':'Ghosts';
    const me=room.me,over=!!room.round&&(room.spectator||!!me?.time||!!me?.retired);
    el('watch').hidden=!room.live||!over||!show.racers().length;
    // The next step is the wider tile, first in the row: Watch while others race, else the action.
    el('watch').classList.toggle('big',!el('watch').hidden);
    const midRace=!!room.round&&!room.done&&!over;
    action.classList.toggle('big',el('watch').hidden&&!midRace);
    action.classList.toggle('last',midRace);
    el('retire').hidden=!room.live||!room.round||over||!room.startAt;
    if(room.done&&show.watching)show.stop();
    // One line on what the room is waiting for, and how full it is.
    const head=document.createElement('div');head.className='state';
    const what=document.createElement('span'),count=document.createElement('span');
    what.textContent=room.round?(room.done?'Final':'Racing'):room.leader?(room.canStart?'Ready to start':'Waiting for drivers'):room.me?.ready?'Waiting for host':'Ready up';
    count.className='n';count.textContent=room.players.filter(p=>!p.away).length+'/8';
    head.append(what,count);
    el('drivers').replaceChildren(head,...[...room.players].sort((a,b)=>(a.time||Infinity)-(b.time||Infinity)).map(p=>{
      const line=document.createElement('div');
      line.classList.toggle('mine',p.id===room.id);
      line.style.setProperty('--paint',lookOf(p).swatch);
      line.textContent=nickname(p.name);
      if(p.id===room.id){const you=document.createElement('i');you.className='you';you.textContent='You';line.append(you);}
      const state=document.createElement('span');
      state.textContent=
        (p.time?laptime(p.time):p.retired?'Retired':p.away?'Away':room.round?'Racing':p.id===room.host?'Host':p.ready?'Ready':'Waiting');
      state.className=p.time?'t':!p.away&&!p.retired&&(room.round||p.ready||p.id===room.host)?'live':'';
      // A result the host could not verify keeps its place and gets a mark.
      if(p.flag){state.classList.add('flagged');state.title={fast:'Faster than the course allows',distance:'Part of the course was skipped',time:'Shorter than the time seen driving'}[p.flag]||'Unverified';}
      line.classList.toggle('away',!!p.away);
      line.append(state);return line;
    }));
    status(room.recovering?'Reconnecting…':'');
    show.render();
    trial.roomFocus(over&&!el('watch').hidden?'watch':midRace?'copy':'action',fresh);
  }
  function open(){
    trial.roomOpen();
    render();
  }
  function leave(message=''){
    const live=room?.live;
    room?.close();room=null;
    if(live){trial.menu();trial.roomOpen();}
    render();status(message);
  }
  function connect(host){
    if(room)return;
    if(!/^https?:$/.test(location.protocol)||!window.RTCPeerConnection||!crypto.randomUUID)return status('Open the hosted game in a WebRTC browser.');
    const code=el('code').value.trim().toUpperCase();
    if(!host&&!codeOK(code))return status('Enter a six-character room code.');
    browse?.close();browse=null;
    let entered=false;
    // The saved seat only applies to the room it came from.
    const same=!host&&seat&&seat.code===code?seat:null;
    room=new PeerRoom(el('name').value,{look:profile?wireLook(profile.look):undefined,
      change(){
        if(!entered&&room.live){entered=true;trial.menu();trial.roomOpen();}
        render();
      },
      error(message){open();leave(message);},
      start(){trial.roomStart();toGrid();},
      watch(){trial.menu();open();},
      lobby(){trial.menu();open();},
      pose(id,pose,now){tracks.update(id,pose,now);},
      react(id,r){show.react(id,r);},
      hit(from,dvx,dvy){struck(from,dvx,dvy);},
      checks
    },same);
    render();
    if(host)room.create(listed,contactMode);else room.join(code);
  }
  el('close').onclick=trial.roomBack;
  // Desktop: Back is the Esc/B footer prompt, so its tile leaves the focus order too. Touch keeps the tile.
  el('close').hidden=!document.documentElement.hasAttribute('data-touch');
  el('host').onclick=()=>connect(true);
  el('join').onclick=()=>connect(false);
  el('find').onclick=()=>{
    if(!/^https?:$/.test(location.protocol))return note('Rooms list on the hosted game only');
    browse?.close();note('Looking for rooms');
    const request=browse=discover(list=>{
      if(request!==browse||room)return;
      listRooms(list);
    });
  };
  // Browse messages sit in the list's own panel, where the rooms would be.
  function note(text){const n=document.createElement('div');n.className='state';n.textContent=text;el('list').replaceChildren(n);}
  function listRooms(list){
    if(!list||!list.length)return note(list?'No open rooms':'Room service unavailable');
    el('list').replaceChildren();
    let first='';
    for(const [i,r] of (list||[]).entries()){
      const button=document.createElement('button');
      button.className='item';button.id='peer-room'+i;
      const name=document.createElement('span'),size=document.createElement('span');
      name.className='nm';name.textContent=nickname(r.name);size.className='n';size.textContent=r.size+'/8';
      button.append(name,size);
      button.disabled=r.size>=8;
      if(!button.disabled&&!first)first='room'+i;
      button.onclick=()=>{el('code').value=r.code;connect(false);};
      el('list').append(button);
    }
    // Browsing hands focus to the first open room.
    const browsing=document.activeElement===el('find');
    trial.roomFocus(browsing&&first||'find',browsing&&!!first);
  }
  el('leave').onclick=()=>leave();
  el('watch').onclick=()=>show.watch();
  el('retire').onclick=()=>{room?.retire();trial.menu();open();};
  el('mode').onclick=()=>{
    if(!room?.leader||room.round)return;
    contactMode=!room.contact;room.setContact(contactMode);keep();
  };
  el('action').onclick=()=>{
    if(room.round&&!room.done&&room.leader&&endArmed<=performance.now()){endArmed=performance.now()+3000;render();setTimeout(render,3050);return;}
    endArmed=0;room.round?room.lobby():room.leader?room.start():room.ready();
  };
  el('copy').onclick=async()=>{
    const link=location.origin+'/play?room='+room.code;
    try{await navigator.clipboard.writeText(link);status('Invite link copied');}catch{status('Share the code '+room.code);}
  };
  // A reload keeps the seat for a short while (savedSeat); Leave room gives it up.
  addEventListener('pagehide',()=>room?.close(false));
  // Contact rooms line up two by two, 8 m between rows, the right-hand column a car length ahead.
  function toGrid(){
    contact.reset();
    const slot=room?.contact?room.me?.grid??0:0;
    if(!slot)return;
    const row=Math.floor(slot/2),left=slot%2;
    drive.s=drive.startS-row*8-left*4;
    drive.offset=drive.laneAt(drive.s)-left*3.25;
    drive.relativeYaw=0;
    drive.world?.clearCar(drive);
  }
  function frame(t,p){
    if(!room?.round)return;
    clock=room.now();
    room.flags=(show.horn(t,p)?FLAG.horn:0)|(contact.ghosting||p.submerged?FLAG.ghost:0)|(trial.state==='paused'?FLAG.paused:0);
    if(!room.spectator)room.frame(t,p);
    let nearest=Infinity,label='';
    for(const player of room.players){
      if(player.id===room.id||player.away)continue;
      const b=tracks.at(player.id,clock);
      if(!b)continue;
      let entry=cars.get(player.id);
      if(!entry){
        entry=rival(player);
        scene.add(entry.car);cars.set(player.id,entry);
      }
      const {car}=entry;
      // Ghost rooms hide a car sitting on top of ours (the shared grid spot). Contact rooms always draw it.
      car.visible=room.contact&&!room.spectator?!b.stale||Math.hypot(b.x-p.x,b.y-p.y)>4.7:Math.hypot(b.x-p.x,b.y-p.y)>4.7;
      entry.fade(!!room.contact&&!solidCar(player,b));
      if(car.visible){
        car.position.set(b.x,b.z,b.y);
        car.rotation.set(b.roll,-b.yaw,b.pitch,'YXZ');
        const L=bodyLean(entry.lean,b.acc,(b.vx*Math.cos(b.yaw)+b.vy*Math.sin(b.yaw))*b.w,entry.leanAt?Math.min(.1,Math.max(0,(clock-entry.leanAt)/1000)):0);
        entry.leanAt=clock;entry.sprung.rotation.set(L.roll,0,L.pitch,'ZXY');
        // Station already travels with every pose, including during a tow.
        for(const hub of entry.wheels){hub.rotation.z=-b.s/.335;hub.position.y=hubHeight(hub);}
      }
      const gap=Math.round(b.s-p.s);
      if(Math.abs(gap)<nearest){
        nearest=Math.abs(gap);
        gapLabel.style.borderLeftColor=lookOf(player).swatch;
        label=nickname(player.name)+'  '+(player.time?'Finished':(gap>0?'+':'')+gap+' m');
      }
    }
    setText(gapLabel,label);
    show.frame(t,p,clock);
  }
  return {open,frame,invited,get active(){return !!room;},get modal(){return trial.view==='rooms';},
    camera:(camera,dt)=>show.camera(camera,dt),key:(code,repeat)=>show.key(code,repeat),pad:e=>show.pad(e),
    // Contact changes lap times: such runs stay off the public leaderboard and the local best.
    get unranked(){return !!room?.round&&!!room.contact;},
    get room(){return room;},
    // Tests: the contact pairs and the remote car estimates.
    debug:{contact,tracks,solidCar,get clock(){return clock;},get carHits(){return carHits;},
      // Screen captures (Tests/shots-multi.mjs): a room with no network (null: none). state: room fields and
      // players [{id,name,paint,ready,time,retired,away,flag,ahead}] (ahead: metres from your car).
      stub(state,{watch=false,panel=true}={}){
        clearInterval(stubFeed);
        if(!state){room=null;render();return null;}
        const r={code:'K7Q2MP',live:true,id:'me',host:'me',leader:true,canStart:true,round:0,done:false,spectator:false,
          startAt:0,contact:false,recovering:false,flags:0,...state,
          get me(){return this.players.find(p=>p.id===this.id);},now:()=>performance.now(),
          close(){},frame(){},ready(){},start(){},lobby(){},retire(){},setContact(){},sendHit(){},countdown:()=>null,finish(){},
          react(i){show.react(this.id,i);}};
        room=r;
        let seq=0;
        const feed=()=>{
          const now=r.now();
          for(const p of r.players)if(p.ahead!=null){
            const s=drive.s+p.ahead,f=drive.at(s),lat=p.lane??0;
            tracks.update(p.id,[seq++,f.x-Math.sin(f.yaw)*lat,f.y+Math.cos(f.yaw)*lat,drive.axleChord(s).z,f.yaw,0,0,s,0,0,0,0,Math.round(now)&65535],now);
          }
        };
        feed();stubFeed=setInterval(feed,400);
        if(panel)open();else render();if(watch)show.watch();
        return r;
      },
      rooms:list=>{el('list').replaceChildren();listRooms(list);},
      react:(id,i)=>show.react(id,i)},
    countdown:()=>room?.round?room.countdown():null,finish:time=>room?.round&&room.finish(time)};
}
