import {PAINTS,PeerRoom,discover,codeOK,nickname,VERSION,FLAG,savedSeat} from './peer-room.js';
import {attachCarContact} from './car-contact.js';
import {remoteCars} from './remote-cars.js';
import {roomChecks} from './room-checks.js';
import {roomShow} from './room-show.js';
import {roomLooks,paintRoom,wireLook} from './car-look.js';
import {ROOM_PAINTS} from './z4-paints.js';
import {rude} from './leaderboard/worker.js';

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
  panel.insertAdjacentHTML('beforeend',`<style>
  #trial #trial-rooms{--e:63rem}
  #trial-rooms .room-body{position:absolute;top:13rem;left:0;width:55rem}
  #trial #trial-rooms :is(.list,.tower){position:relative;inset:auto;--pitch:5.75rem}
  #trial #trial-rooms .list .item{width:53rem;padding-right:3rem}
  #trial #trial-rooms input{width:24rem;text-transform:none}
  #trial #trial-rooms #peer-code{text-transform:uppercase;letter-spacing:.12em}
  #trial #trial-rooms .tower .item{--w:49rem;animation:none}
  #trial #trial-rooms .tower .item:focus{background:linear-gradient(163deg,var(--accent),#bd1714 55%,#961016)}
  #trial #trial-rooms .tower .item:focus :is(.lab,.ico){color:white;font-size:3.2rem}
  #trial-rooms .item:disabled{opacity:.48}
  #peer-key{display:block;margin:0 0 1.5rem 5.7rem;font:italic 900 6rem/1 var(--display);letter-spacing:.08em}
  #peer-status,#peer-home small{display:block;margin:1.3rem 3rem 0 6rem;font:600 1.8rem/1.2 var(--face);text-transform:none;color:#ced8e5}
  #peer-status{color:#ffcc99}
  #peer-drivers,#peer-list{position:absolute;left:62rem;top:0;width:min(49rem,calc(100vw - 65rem));max-height:44rem;overflow:auto}
  #peer-drivers div,#trial #peer-list .item{display:flex;align-items:center;justify-content:space-between;padding:0 2.5rem;border-bottom:.12rem solid #ffffff30;height:5.3rem;background:#0a1320df;font:italic 800 2.7rem/1 var(--display)}
  #peer-drivers div::before{content:"";width:2.4rem;height:1.55rem;background:var(--paint);transform:skew(-12deg);margin-right:1.5rem}
  #peer-drivers span{margin-left:auto;color:#c5d6e9;font-size:2.25rem}
  #peer-drivers div.mine{border-left:.5rem solid var(--accent);background:#243347ed}
  #peer-drivers div.away{opacity:.55}
  #peer-drivers span.flagged::after{content:"?";display:inline-block;margin-left:.6rem;width:2rem;height:2rem;border-radius:50%;background:#ffcc99;color:#101929;font:800 1.5rem/2rem var(--face);text-align:center;vertical-align:.15em}
  #trial #peer-list .item{width:100%}
  #trial #peer-list .item:focus{background:var(--accent)}
  #peer-gap:not(:empty){position:absolute;right:4rem;top:30%;background:#101929dc;padding:1rem 2rem;font:italic 800 2.5rem/1 var(--display);border-left:.4rem solid var(--accent)}
  html[data-touch] #trial #trial-rooms .room-body{position:relative;inset:auto;width:100%}
  html[data-touch] #trial #trial-rooms :is(.list,.tower,.item){width:100%;max-width:100%;grid-template-columns:1fr}
  html[data-touch] #trial #trial-rooms input{width:55%;font-size:18px}
  html[data-touch] #trial #trial-rooms .item:focus .lab{font-size:22px}
  html[data-touch] #trial #trial-rooms .list .item{justify-content:space-between}
  html[data-touch] #trial #trial-rooms .list+.tower{margin-top:7px}
  html[data-touch] #peer-key{font-size:32px;margin:0 0 8px}
  html[data-touch] #peer-status,html[data-touch] #peer-home small{font-size:14px;margin:10px}
  @media(max-aspect-ratio:5/4),(pointer:coarse){
    #trial #trial-rooms{overflow:auto;background:#08101de8}
    #trial-rooms .room-body{padding-bottom:8rem}
    #peer-drivers,#peer-list{position:static;width:100%;max-height:20vh;overflow:auto}
    #peer-drivers div,#trial #peer-list .item{min-height:36px;font-size:18px}
  #peer-drivers span{margin-left:auto;font-size:16px}
  }
  </style>
  <div class="room-body sheet">
    <section id="peer-home">
      <div class="list">${field('name','Driver',16,'Driver')}${field('code','Room code',6,'ABC123')}</div>
      <nav class="tower">
        ${button('join','start','Join room')}${button('host','flag','Host race')}
        ${button('public','settings','Private room')}${button('find','rank','Browse rooms')}
      </nav>
      <div id="peer-list"></div>
      <small>Up to 8 drivers<br>Direct connections may reveal your IP to peers.</small>
    </section>
    <section id="peer-lobby" hidden>
      <strong id="peer-key"></strong>
      <nav class="tower">${button('action','start','Ready')}${button('watch','start','Watch race')}${button('retire','flag','Retire')}${button('mode','settings','Ghost cars')}${button('copy','runs','Copy invite')}${button('leave','menu','Leave room')}</nav>
      <div id="peer-drivers"></div>
    </section>
    <nav class="tower">${button('close','menu','Back')}</nav>
    <div id="peer-status" role="status"></div>
  </div>`);
  const gapLabel=document.createElement('div');
  gapLabel.id='peer-gap';document.getElementById('trial-hud').append(gapLabel);
  // Room options this host prefers, kept in this browser: {listed, contact}.
  const PREFS='athens.rooms.v1';
  const prefs=(()=>{try{const v=JSON.parse(localStorage.getItem(PREFS)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}})();
  const keep=()=>{try{localStorage.setItem(PREFS,JSON.stringify({listed,contact:contactMode}));}catch{}};
  let listed=prefs.listed===true,contactMode=prefs.contact===true;
  const publicLabel=()=>{el('public').querySelector('.lab').textContent=listed?'Public room':'Private room';};
  publicLabel();
  el('public').onclick=()=>{listed=!listed;publicLabel();keep();};
  if(codeOK(invite))el('code').value=invite;
  else if(seat){el('code').value=seat.code;el('name').value=seat.name;}
  if(!seat&&profile?.name)el('name').value=profile.name;
  let room,browse;
  const cars=new Map(),tracks=remoteCars();
  const checks=course?roomChecks({start:course.start,finish:course.finish}):null;
  // Spectating, the podium, reactions and the horn (Tools/room-show.js).
  const show=roomShow({panel,trial,T,tracks,room:()=>room,cars:()=>cars,course,render:()=>render(),swatch:p=>p?lookOf(p).swatch:ROOM_PAINTS[0]});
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
  const lookOf=p=>looks.get(p.id)??{look:null,swatch:ROOM_PAINTS[p.paint],own:false};
  const signature=p=>{const e=lookOf(p);return e.swatch+(e.own?'':'r')+JSON.stringify(e.look);};
  exterior.traverse(o=>{
    if(!o.isMesh)return;
    o.castShadow=o.receiveShadow=false;
    for(const m of [o.material].flat())if(m.name==='Z4_CarbonBlack')body.add(m);
  });
  function rival(player){
    const car=exterior.clone(true),entry=lookOf(player);
    const paint=new T.MeshStandardMaterial({color:ROOM_PAINTS[player.paint],roughness:.32,metalness:.12});
    if(entry.look)paintRoom(paint,entry);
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
    const made=style&&entry.look?style.dress(car,entry.look):[];
    const wheels=car.children.filter(o=>o.name.startsWith('Wheel_'));
    return {car,paint,fade,wheels,sig:signature(player),dispose(){ghost.dispose();paint.dispose();for(const x of made)x.dispose();}};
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
  function render(){
    clean();
    el('home').hidden=!!room;el('lobby').hidden=!room;
    trial.roomLabels(!!room);
    if(!room){trial.roomFocus(invited?'join':'host');return;}
    el('key').textContent=room.live?room.code:'…';
    el('copy').disabled=!room.live;
    const action=el('action');
    action.hidden=!room.live||!!room.round&&!room.leader;
    action.disabled=room.leader&&!room.round&&!room.canStart;
    action.querySelector('.lab').textContent=room.round?(room.done?'Rematch':'End race'):room.leader?'Start race':room.me?.ready?'Unready':'Ready';
    // The host's room option. Guests see it but cannot change it.
    const mode=el('mode');
    mode.hidden=!room.live||!!room.round;
    mode.disabled=!room.leader||!!room.round;
    mode.querySelector('.lab').textContent=room.contact?'Contact':'Ghost cars';
    const me=room.me,over=!!room.round&&(room.spectator||!!me?.time||!!me?.retired);
    el('watch').hidden=!room.live||!over||!show.racers().length;
    el('retire').hidden=!room.live||!room.round||over||!room.startAt;
    if(room.done&&show.watching)show.stop();
    el('drivers').replaceChildren(...[...room.players].sort((a,b)=>(a.time||Infinity)-(b.time||Infinity)).map(p=>{
      const line=document.createElement('div');
      line.classList.toggle('mine',p.id===room.id);
      line.style.setProperty('--paint',lookOf(p).swatch);
      line.textContent=nickname(p.name)+(p.id===room.id?' (you)':'');
      const state=document.createElement('span');
      state.textContent=
        (p.time?Number(p.time).toFixed(3)+' s':p.retired?'Retired':p.away?'Away':room.round?'Racing':p.id===room.host?'Host':p.ready?'Ready':'Waiting');
      // A result the host could not verify keeps its place and gets a mark.
      if(p.flag){state.classList.add('flagged');state.title={fast:'Faster than the course allows',distance:'Part of the course was skipped',time:'Shorter than the time seen driving'}[p.flag]||'Unverified';}
      line.classList.toggle('away',!!p.away);
      line.append(state);return line;
    }));
    status(room.recovering?'Reconnecting…':room.live?'':'Connecting…');
    show.render();
    trial.roomFocus(over&&!el('watch').hidden?'watch':'action');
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
  el('host').onclick=()=>connect(true);
  el('join').onclick=()=>connect(false);
  el('find').onclick=()=>{
    if(!/^https?:$/.test(location.protocol))return status('Open the hosted game to browse.');
    browse?.close();el('list').replaceChildren();status('Looking for rooms…');
    const request=browse=discover(list=>{
      if(request!==browse||room)return;
      status(!list?'Room service unavailable.':list.length?'':'No open public rooms.');
      for(const r of list||[]){
        const button=document.createElement('button');
        button.className='item';button.textContent=nickname(r.name)+' · '+r.size+'/8';
        button.disabled=r.size>=8;
        button.onclick=()=>{el('code').value=r.code;connect(false);};
        el('list').append(button);
      }
      trial.roomFocus('find');
    });
  };
  el('leave').onclick=()=>leave();
  el('watch').onclick=()=>show.watch();
  el('retire').onclick=()=>{room?.retire();trial.menu();open();};
  el('mode').onclick=()=>{
    if(!room?.leader||room.round)return;
    contactMode=!room.contact;room.setContact(contactMode);keep();
  };
  el('action').onclick=()=>room.round?room.lobby():room.leader?room.start():room.ready();
  el('copy').onclick=async()=>{
    const link=location.origin+'/play?room='+room.code;
    try{await navigator.clipboard.writeText(link);status('Invite copied');}catch{status(link);}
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
        car.position.set(b.x,b.z+.012,b.y);
        car.rotation.set(b.roll,-b.yaw,b.pitch,'YXZ');
        // Station already travels with every pose, including during a tow.
        for(const hub of entry.wheels)hub.rotation.z=-b.s/.335;
      }
      const gap=Math.round(b.s-p.s);
      if(Math.abs(gap)<nearest){
        nearest=Math.abs(gap);
        gapLabel.style.borderLeftColor=lookOf(player).swatch;
        label=nickname(player.name)+'  '+(player.time?'Finished':(gap>0?'+':'')+gap+' m');
      }
    }
    if(gapLabel.textContent!==label)gapLabel.textContent=label;
    show.frame(t,p,clock);
  }
  return {open,frame,invited,get active(){return !!room;},get modal(){return trial.view==='rooms';},
    camera:(camera,dt)=>show.camera(camera,dt),key:(code,repeat)=>show.key(code,repeat),pad:e=>show.pad(e),
    // Contact changes lap times: such runs stay off the public leaderboard and the local best.
    get unranked(){return !!room?.round&&!!room.contact;},
    get room(){return room;},
    // Tests: the contact pairs and the remote car estimates.
    debug:{contact,tracks,solidCar,get clock(){return clock;},get carHits(){return carHits;}},
    countdown:()=>room?.round?room.countdown():null,finish:time=>room?.round&&room.finish(time)};
}
