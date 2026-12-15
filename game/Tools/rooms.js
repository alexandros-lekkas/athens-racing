import {PAINTS,PeerRoom,discover,codeOK,nickname} from './peer-room.js';

export function installRooms({trial,scene,exterior,T}){
  const invite=new URLSearchParams(location.search).get('room')?.toUpperCase();
  const invited=codeOK(invite);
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
      <small>Up to 8 drivers · No collisions<br>Direct connections may reveal your IP to peers.</small>
    </section>
    <section id="peer-lobby" hidden>
      <strong id="peer-key"></strong>
      <nav class="tower">${button('action','start','Ready')}${button('copy','runs','Copy invite')}${button('leave','menu','Leave room')}</nav>
      <div id="peer-drivers"></div>
    </section>
    <nav class="tower">${button('close','menu','Back')}</nav>
    <div id="peer-status" role="status"></div>
  </div>`);
  const gapLabel=document.createElement('div');
  gapLabel.id='peer-gap';document.getElementById('trial-hud').append(gapLabel);
  let listed=false;
  el('public').onclick=()=>{
    listed=!listed;
    el('public').querySelector('.lab').textContent=listed?'Public room':'Private room';
  };
  if(invited)el('code').value=invite;
  let room,browse;
  const cars=new Map();
  const body=new Map(),trim=new Map();
  exterior.traverse(o=>{
    if(!o.isMesh)return;
    o.castShadow=o.receiveShadow=false;
    for(const m of [o.material].flat()){
      if(m.name==='Z4_CarbonBlack'&&!body.has(m))body.set(m,m.color.clone());
    }
  });
  function rival(index){
    const car=exterior.clone(true);
    const paint=new T.MeshStandardMaterial({color:PAINTS[index],roughness:.32,metalness:.12});
    function material(source){
      if(body.has(source))return paint;
      if(!trim.has(source))trim.set(source,source.clone());
      return trim.get(source);
    }
    car.traverse(o=>{
      if(!o.isMesh)return;
      // The third brake light and its housing share a mesh with two groups.
      const source=o.material;
      o.material=Array.isArray(source)?source.map(material):material(source);
    });
    return {car,paint,index};
  }
  function clean(){
    for(const [id,{car,paint,index}] of cars)if(!room?.round||!room.players.some(p=>p.id===id&&p.paint===index)){
      scene.remove(car);paint.dispose();cars.delete(id);
    }
    if(!room){for(const m of trim.values())m.dispose();trim.clear();}
    for(const [m,black] of body){
      if(room?.me)m.color.set(PAINTS[room.me.paint]);else m.color.copy(black);
    }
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
    action.querySelector('.lab').textContent=room.round?'End race':room.leader?'Start race':room.me?.ready?'Unready':'Ready';
    el('drivers').replaceChildren(...[...room.players].sort((a,b)=>(a.time||Infinity)-(b.time||Infinity)).map(p=>{
      const line=document.createElement('div');
      line.classList.toggle('mine',p.id===room.id);
      line.style.setProperty('--paint',PAINTS[p.paint]);
      line.textContent=nickname(p.name)+(p.id===room.id?' (you)':'');
      const state=document.createElement('span');
      state.textContent=
        (p.time?Number(p.time).toFixed(3)+' s':room.round?'Racing':p.id===room.host?'Host':p.ready?'Ready':'Waiting');
      line.append(state);return line;
    }));
    status(room.live?'':'Connecting…');
    trial.roomFocus('action');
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
    room=new PeerRoom(el('name').value,{
      change(){
        if(!entered&&room.live){entered=true;trial.menu();trial.roomOpen();}
        render();
      },
      error(message){open();leave(message);},
      start(){trial.roomStart();},
      lobby(){trial.menu();open();}
    });
    render();
    if(host)room.create(listed);else room.join(code);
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
  el('action').onclick=()=>room.round?room.lobby():room.leader?room.start():room.ready();
  el('copy').onclick=async()=>{
    const link=location.origin+'/play?room='+room.code;
    try{await navigator.clipboard.writeText(link);status('Invite copied');}catch{status(link);}
  };
  addEventListener('pagehide',()=>room?.close());
  function frame(t,p){
    if(!room?.round)return;
    room.frame(t,p);
    let nearest=Infinity,label='';
    for(const player of room.players){
      if(player.id===room.id)continue;
      const data=room.poses.get(player.id);
      if(!data)continue;
      let entry=cars.get(player.id);
      if(!entry){
        entry=rival(player.paint);
        scene.add(entry.car);cars.set(player.id,entry);
      }
      const {car}=entry;
      const {pose:b,previous:a,at}=data;
      const f=Math.min(1,Math.max(0,(t-at)/60)),mix=i=>a[i]+(b[i]-a[i])*f;
      const delta=b[4]-a[4],yaw=a[4]+Math.atan2(Math.sin(delta),Math.cos(delta))*f;
      // Membership tracks disconnects. A slow frame alone must not hide a parked car.
      car.visible=Math.hypot(b[1]-p.x,b[2]-p.y)>4.7;
      if(car.visible){
        car.position.set(mix(1),mix(3)+.012,mix(2));
        car.rotation.set(mix(6),-yaw,mix(5),'YXZ');
      }
      const gap=Math.round(b[7]-p.s);
      if(Math.abs(gap)<nearest){
        nearest=Math.abs(gap);
        gapLabel.style.borderLeftColor=PAINTS[player.paint];
        label=nickname(player.name)+'  '+(player.time?'Finished':(gap>0?'+':'')+gap+' m');
      }
    }
    if(gapLabel.textContent!==label)gapLabel.textContent=label;
  }
  return {open,frame,invited,get active(){return !!room;},get modal(){return trial.view==='rooms';},
    countdown:()=>room?.round?room.countdown():null,finish:time=>room?.round&&room.finish(time)};
}
