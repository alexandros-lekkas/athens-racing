import {PeerRoom,discover,codeOK,nickname} from './peer-room.js';

export function installRooms({trial,scene,phantom,T}){
  const invite=new URLSearchParams(location.search).get('room')?.toUpperCase();
  const invited=codeOK(invite);
  const panel=document.createElement('div');
  panel.id='peer';
  panel.innerHTML=`<style>
  #peer{font:600 15px system-ui;color:white}
  #peer button,#peer input{font:inherit;border:1px solid #ffffff38;background:#ffffff10;color:white;padding:10px 14px;border-radius:5px}
  #peer button{cursor:pointer}
  #peer button:hover,#peer button:focus-visible{background:#ffffff30}
  #peer button:disabled{opacity:.45;cursor:default}
  #peer .go{background:#c93531}
  #peer .go:hover{background:#ed493e}
  #peer-open,#peer-gap{position:fixed;z-index:200;display:none;background:#10141de6;right:max(3vw,env(safe-area-inset-right));top:4vh}
  #peer #peer-open{top:15vh;right:4vw;font:italic 800 clamp(16px,3.6vh,26px) "Barlow Condensed",system-ui;text-transform:uppercase;transform:skew(-9deg);border-radius:0;border-left:4px solid #ef3833;padding:7px 16px}
  body[data-view=menu] #peer #peer-open{top:auto;right:auto;left:4vw;bottom:max(9vh,env(safe-area-inset-bottom))}
  @media(max-aspect-ratio:1/1){body[data-view=menu] #peer #peer-open{bottom:auto;top:15vh}}
  body[data-ready="1"]:is([data-view=menu],[data-view=paused],[data-view=finished]) #peer-open{display:block}
  body[data-view=drive] #peer-gap:not(:empty){display:block;top:30%;padding:8px 12px;font-size:13px;border-left:3px solid #7cd4fb}
  #peer dialog{width:min(390px,85vw);max-height:82dvh;box-sizing:border-box;overflow:auto;border:1px solid #ffffff30;background:#10151dfa;color:white;border-radius:10px;padding:20px;box-shadow:0 16px 64px #0008}
  #peer dialog::backdrop{background:#06091277}
  #peer h2{font:italic 900 29px "Barlow Condensed",system-ui;text-transform:uppercase;margin:0}
  #peer section:not([hidden]){display:grid;gap:12px;margin-top:14px}
  #peer .row{display:flex;gap:8px;align-items:center;justify-content:space-between}
  #peer input:not([type=checkbox]){min-width:0;width:100%;box-sizing:border-box}
  #peer input[type=checkbox]{accent-color:#dc443d}
  #peer small,#peer label{font-size:13px;color:#c1cbd7}
  #peer-code{text-transform:uppercase;letter-spacing:2px}
  #peer-key{font-size:23px;letter-spacing:3px}
  #peer-list button{display:block;width:100%;margin-top:6px;text-align:left}
  #peer-status:not(:empty){margin-top:12px;color:#ffca98}
  #peer-drivers div{padding:8px 0;border-bottom:1px solid #ffffff20}
  </style>
  <button id="peer-open">Multiplayer</button><div id="peer-gap"></div>
  <dialog aria-labelledby="peer-title">
  <div class="row"><h2 id="peer-title">Multiplayer</h2><button id="peer-close" aria-label="Close">×</button></div>
  <section id="peer-home">
    <input id="peer-name" maxlength="16" aria-label="Driver name" placeholder="Driver name" autocomplete="off">
    <div class="row"><button id="peer-host" class="go">Host race</button><label><input id="peer-public" type="checkbox"> Public room</label></div>
    <div class="row"><input id="peer-code" maxlength="6" aria-label="Room code" placeholder="Code" autocomplete="off"><button id="peer-join">Join</button></div>
    <button id="peer-find">Browse public rooms</button><div id="peer-list"></div>
    <small>Direct connection · Up to 8 drivers · No collisions. Other players may see your IP address.</small>
  </section>
  <section id="peer-lobby" hidden>
    <div class="row"><strong id="peer-key"></strong><button id="peer-copy">Copy invite</button></div>
    <div id="peer-drivers"></div>
    <button id="peer-action" class="go"></button><button id="peer-leave">Leave room</button>
  </section>
  <div id="peer-status" role="status"></div></dialog>`;
  document.body.append(panel);
  const el=id=>panel.querySelector('#peer-'+id), dialog=panel.querySelector('dialog');
  const status=text=>{el('status').textContent=text;};
  if(invited)el('code').value=invite;
  let room,browse;
  const cars=new Map();
  const paint=new T.MeshBasicMaterial({color:0x9ddcff,transparent:true,opacity:.64});
  function clean(){
    for(const [id,car] of cars)if(!room?.round||!room.players.some(p=>p.id===id)){
      scene.remove(car);cars.delete(id);
    }
    el('gap').textContent='';
  }
  function render(){
    clean();
    el('home').hidden=!!room;el('lobby').hidden=!room;
    el('open').textContent=room?'Race room':'Multiplayer';
    if(!room)return;
    el('key').textContent=room.live?room.code:'…';
    el('copy').disabled=!room.live;
    const action=el('action');
    action.hidden=!room.live||!!room.round&&!room.leader;
    action.disabled=room.leader&&!room.round&&!room.canStart;
    action.textContent=room.round?'End race for everyone':room.leader?'Start race':room.me?.ready?'Unready':'Ready';
    el('drivers').replaceChildren(...[...room.players].sort((a,b)=>(a.time||Infinity)-(b.time||Infinity)).map(p=>{
      const line=document.createElement('div');
      line.textContent=nickname(p.name)+(p.id===room.id?' (you)':'')+' · '+
        (p.time?Number(p.time).toFixed(3)+' s':room.round?'Racing':p.id===room.host?'Host':p.ready?'Ready':'Waiting');
      return line;
    }));
    status(room.live?'':'Connecting…');
  }
  function open(){
    if(!dialog.open)dialog.showModal();
    render();
  }
  function leave(message=''){
    const live=room?.live;
    room?.close();room=null;
    if(live)trial.menu();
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
        if(!entered&&room.live){entered=true;trial.menu();}
        render();
      },
      error(message){open();leave(message);},
      start(){dialog.close();trial.roomStart();},
      lobby(){trial.menu();open();}
    });
    render();
    if(host)room.create(el('public').checked);else room.join(code);
  }
  el('open').onclick=open;
  el('close').onclick=()=>dialog.close();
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
        button.textContent=nickname(r.name)+' · '+r.size+'/8';
        button.disabled=r.size>=8;
        button.onclick=()=>{el('code').value=r.code;connect(false);};
        el('list').append(button);
      }
    });
  };
  el('leave').onclick=()=>leave();
  el('action').onclick=()=>room.round?room.lobby():room.leader?room.start():room.ready();
  el('copy').onclick=async()=>{
    const link=location.origin+'/play?room='+room.code;
    try{await navigator.clipboard.writeText(link);status('Invite copied');}catch{status(link);}
  };
  addEventListener('pagehide',()=>room?.close());
  function frame(t,p,clock){
    if(!room?.round)return;
    room.frame(t,p,clock);
    let nearest=Infinity,label='';
    for(const player of room.players){
      if(player.id===room.id)continue;
      const data=room.poses.get(player.id);
      if(!data)continue;
      let car=cars.get(player.id);
      if(!car){
        car=phantom.clone(true);car.traverse(o=>{if(o.isMesh)o.material=paint;});
        scene.add(car);cars.set(player.id,car);
      }
      const {pose:b,previous:a,at}=data;
      const f=Math.min(1,Math.max(0,(t-at)/60)),mix=i=>a[i]+(b[i]-a[i])*f;
      const delta=b[4]-a[4],yaw=a[4]+Math.atan2(Math.sin(delta),Math.cos(delta))*f;
      car.visible=t-at<1600&&Math.hypot(b[1]-p.x,b[2]-p.y)>4.7;
      if(car.visible){
        car.position.set(mix(1),mix(3)+.012,mix(2));
        car.rotation.set(mix(6),-yaw,mix(5),'YXZ');
      }
      const gap=Math.round(b[7]-p.s);
      if(Math.abs(gap)<nearest){
        nearest=Math.abs(gap);
        label=nickname(player.name)+'  '+(player.time?'Finished':t-at>1600?'Disconnected':(gap>0?'+':'')+gap+' m');
      }
    }
    if(el('gap').textContent!==label)el('gap').textContent=label;
  }
  return {open,frame,invited,get active(){return !!room;},get modal(){return dialog.open;},
    countdown:()=>room?.round?room.countdown():null,finish:time=>room?.round&&room.finish(time)};
}
