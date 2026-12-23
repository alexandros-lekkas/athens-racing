// A star of direct browser links. The directory never receives driving data.
// Only paint slots travel over the wire: an integer that indexes ROOM_PAINTS
// (Tools/z4-paints.js), the BMW paint a driver's car falls back to. The host
// draws slots without replacement.
import {ROOM_PAINTS} from './z4-paints.js';
export const SLOTS=ROOM_PAINTS.length;
export function choosePaint(players,preferred){
  const free=ROOM_PAINTS.map((_,i)=>i).filter(i=>!players.some(p=>p.paint===i));
  if(free.includes(preferred))return preferred;
  return free[Math.floor(Math.random()*free.length)];
}
// Garage lane: a driver's chosen look rides along in the join message and the
// roster (part ids, Tools/car-look.js wireLook). Optional: older clients send
// none and ignore it. Only short strings under known keys are relayed.
const LOOK_KEYS=['p','f','w','c','t','n','d'];
export const lookOK=l=>l&&typeof l==='object'&&!Array.isArray(l)?
  Object.fromEntries(LOOK_KEYS.filter(k=>typeof l[k]==='string'&&l[k].length<=24).map(k=>[k,l[k]])):undefined;
export const codeOK = code => typeof code==='string' && /^[0-9A-F]{6}$/.test(code);
export const nickname = name => String(name||'').replace(/[^\p{L}\p{N} ._-]/gu,'').trim().slice(0,16)||'Driver';
const uid = () => crypto.randomUUID();
const socket = () => new WebSocket((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/play/api/rooms');
const send = (s,m) => {if(s?.readyState===1)s.send(JSON.stringify(m));};
// STUN only unless the Worker is configured with a relay (Tools/leaderboard/relay.js).
const STUN=[{urls:'stun:stun.cloudflare.com:3478'}];
let ice=null;
export function iceServers(){
  ice??=fetch('/play/api/rooms/ice',{method:'POST',cache:'no-store'}).then(r=>r.ok?r.json():null)
    .then(j=>Array.isArray(j?.iceServers)&&j.iceServers.length?j.iceServers:STUN,()=>STUN)
    .then(list=>{setTimeout(()=>{ice=null;},10*60000);return list;});
  return ice;
}
const failure='No direct connection. Try a different host or network.';
// Protocol 3 added velocity, a clock stamp and flags to each pose, the Contact
// room option and host recovery. Both ends must match; a mismatch says who reloads.
export const VERSION=3;
export const OUTDATED='This room runs a newer version of the game. Reload the page to join.';
export const HOST_OUTDATED='The host runs an older version of the game. Ask them to reload the page.';
const clock16=ms=>Math.round(ms)&65535;
export function discover(update){
  const ws=socket(),timer=setTimeout(()=>ws.close(),8000);
  let got=false;
  ws.onopen=()=>send(ws,{type:'list',version:VERSION});
  ws.onmessage=e=>{got=true;update(JSON.parse(e.data).rooms);};
  ws.onclose=()=>{clearTimeout(timer);if(!got)update(null);};
  return ws;
}
async function describe(pc,sdp){
  if(sdp)await pc.setRemoteDescription({type:'offer',sdp});
  await pc.setLocalDescription(sdp?await pc.createAnswer():await pc.createOffer());
  if(pc.iceGatheringState!=='complete')await new Promise(resolve=>{
    const done=()=>{clearTimeout(timer);pc.onicegatheringstatechange=null;resolve();};
    const timer=setTimeout(done,2500);
    pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')done();};
  });
  return pc.localDescription.sdp;
}
function link(open,receive,closed,servers=STUN){
  const pc=new RTCPeerConnection({iceServers:servers});
  const control=pc.createDataChannel('race',{negotiated:true,id:0});
  const motion=pc.createDataChannel('poses',{negotiated:true,id:1,ordered:false,maxRetransmits:0});
  motion.binaryType='arraybuffer';
  let done=false,since=0,count=0;
  const peer={pc,close,opened:false,accepted(){clearTimeout(timer);},post(m,fast=false){
    const ch=fast?motion:control;
    if(done||ch.readyState!=='open')return;
    if(ch.bufferedAmount>(fast?1024:65536)){if(!fast)close();return;}
    ch.send(fast?m:JSON.stringify(m));
  }};
  function close(){
    if(done)return;
    done=true;clearTimeout(timer);clearTimeout(lapse);pc.close();closed(peer);
  }
  const timer=setTimeout(close,18000);
  control.onopen=()=>{peer.opened=true;open(peer);};
  // A peer that vanished (crashed tab, lost network) shows as disconnected within
  // seconds but only fails after about half a minute. Give it three seconds.
  let lapse=null;
  pc.onconnectionstatechange=()=>{
    const state=pc.connectionState;
    if(state==='failed')return close();
    clearTimeout(lapse);
    if(state==='disconnected')lapse=setTimeout(close,3000);
  };
  for(const ch of [motion,control]){
    ch.onclose=close;
    ch.onmessage=e=>{
      const now=performance.now();
      if(now-since>1000){count=0;since=now;}
      if(++count>180)return close();
      try{
        if(ch===motion){
          if(!(e.data instanceof ArrayBuffer)||e.data.byteLength>4+8*STRIDE)return close();
          receive(peer,e.data);
        }else{
          if(typeof e.data!=='string'||e.data.length>8192)return close();
          receive(peer,JSON.parse(e.data));
        }
      }catch{close();}
    };
  }
  return peer;
}

// A round tag followed by independent, absolute poses. No delta chains to
// lose on the unordered channel. The roster already gives each car a unique paint.
// Per car: paint slot, sequence, position, heading, attitude and road distance
// as in protocol 2, then ground velocity (cm/s), yaw rate (0.05 rad/s), flags
// and the sender's clock in host milliseconds, so a receiver can age the pose.
const STRIDE=25, ANGLE=32768/Math.PI;
export const FLAG={horn:1,ghost:2,paused:4};
// A pose has room for 73 degrees of lean each way. A car past that (Tools/flight.js) is sent lying as far over as
// fits, its middle where it is, so on the other screens it lies on its side and never hovers.
const LEAN=1.27,round=x=>x-2*Math.PI*Math.round(x/(2*Math.PI)),lying={yaw:0,pitch:0,roll:0,z:0};
export function lie(p){
  let yaw=p.yaw,pitch=round(p.pitch),roll=round(p.groundRoll);
  if(Math.abs(pitch)>Math.PI/2){yaw+=Math.PI;pitch=round(pitch+Math.PI);roll=round(Math.PI-roll);}
  lying.yaw=round(yaw);lying.pitch=Math.max(-LEAN,Math.min(LEAN,pitch));lying.roll=Math.max(-LEAN,Math.min(LEAN,roll));
  lying.z=p.air.z-.47*Math.cos(lying.pitch)*Math.cos(lying.roll);
  return lying;
}
const i16=n=>Math.max(-32768,Math.min(32767,Math.round(n)));
const i8=n=>Math.max(-128,Math.min(127,Math.round(n)));
function writePose(v,i,slot,p){
  v.setUint8(i,slot);v.setUint16(i+1,p[0]);
  // Signed 24-bit centimetres. The fourth byte is overwritten by the next field.
  v.setInt32(i+3,Math.round(p[1]*100)<<8);
  v.setInt32(i+6,Math.round(p[2]*100)<<8);
  v.setInt16(i+9,Math.round(p[3]*100));
  v.setInt16(i+11,Math.round(p[4]*ANGLE));
  v.setInt8(i+13,Math.max(-128,Math.min(127,Math.round(p[5]*100))));
  v.setInt8(i+14,Math.max(-128,Math.min(127,Math.round(p[6]*100))));
  v.setUint16(i+15,Math.round((p[7]+50)*5));
  v.setInt16(i+17,i16(p[8]*100));v.setInt16(i+19,i16(p[9]*100));
  v.setInt8(i+21,i8(p[10]*20));v.setUint8(i+22,p[11]&255);v.setUint16(i+23,p[12]&65535);
}
function readPose(v,i){
  return [v.getUint16(i+1),(v.getInt32(i+3)>>8)/100,(v.getInt32(i+6)>>8)/100,
    v.getInt16(i+9)/100,v.getInt16(i+11)/ANGLE,v.getInt8(i+13)/100,
    v.getInt8(i+14)/100,v.getUint16(i+15)/5-50,
    v.getInt16(i+17)/100,v.getInt16(i+19)/100,v.getInt8(i+21)/20,v.getUint8(i+22),v.getUint16(i+23)];
}
// The seat a reloaded page can take back (same driver id) for a short while.
const SEAT='athens.room.v1',SEAT_MS=90000;
export function savedSeat(){
  try{
    const s=JSON.parse(sessionStorage.getItem(SEAT)||'null');
    if(s&&codeOK(s.code)&&/^[a-f0-9-]{36}$/.test(s.id)&&typeof s.key==='string'&&s.seat?.d&&Date.now()-s.at<SEAT_MS)return s;
  }catch{}
  return null;
}
// Each driver holds a private key. The roster carries only its SHA-256 (`lock`), so a
// host, or a member who later takes over, can check a rejoin without learning the key.
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
export const lockOf=async key=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))).slice(0,32);
// A seat is a P-256 signing key made on this device. The host sends a fresh nonce on
// every connection; the join carries the public key and a signature over the nonce and
// driver id. The roster carries only the public key's hash (`lock`), so neither a host
// nor a member ever holds anything that could claim another driver's seat.
const EC={name:'ECDSA',namedCurve:'P-256'},SIGN={name:'ECDSA',hash:'SHA-256'};
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))),unb64=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
const said=text=>new TextEncoder().encode(text);
const pubOk=p=>p&&typeof p.x==='string'&&typeof p.y==='string'&&p.x.length<64&&p.y.length<64;
async function seatKeys(jwk){
  let priv;
  if(jwk?.d)priv=await crypto.subtle.importKey('jwk',jwk,EC,true,['sign']);
  else priv=(await crypto.subtle.generateKey(EC,true,['sign','verify'])).privateKey;
  const full=await crypto.subtle.exportKey('jwk',priv),pub={x:full.x,y:full.y};
  return {priv,pub,jwk:full,lock:await lockOf(pub.x+'.'+pub.y)};
}
export async function seatSigned(pub,sig,text){
  if(!pubOk(pub)||typeof sig!=='string'||sig.length>200)return false;
  try{
    const k=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:pub.x,y:pub.y,ext:true},EC,false,['verify']);
    return await crypto.subtle.verify(SIGN,k,unb64(sig),said(text));
  }catch{return false;}
}
// A dropped driver's seat (paint, result) is held this long between races.
const AWAY_MS=30000;
// Give up recovering a room after this long without a host.
const RECOVER_MS=100000;
export const REACTIONS=4;
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
const validPlayer=p=>typeof p?.id==='string'&&typeof p.name==='string'&&Number.isInteger(p.paint)&&p.paint>=0&&p.paint<SLOTS&&(p.grid==null||Number.isInteger(p.grid)&&p.grid>=0&&p.grid<8)&&(p.lock==null||typeof p.lock==='string'&&p.lock.length<=64);

export class PeerRoom {
  constructor(name,hooks,seat=null){
    this.name=nickname(name);this.hooks=hooks;this.id=seat?.id||uid();this.key=seat?.key||uid();this.look=lookOK(hooks.look);
    // `key` proves a reconnecting host to the directory only; `seat` signs joins.
    this.seat=seatKeys(seat?.seat);this.seat.then(k=>{this.seatJwk=k.jwk;},()=>{});
    this.peers=new Set();this.players=[];this.poses=new Map();
    this.offset=0;this.sequence=0;this.lastSend=-Infinity;
    this.contact=false;this.flags=0;this.goAt=null;this.heard=new Map();this.toggles=new Map();
  }
  get leader(){return this.host===this.id;}
  get me(){return this.players.find(p=>p.id===this.id);}
  // Drivers connected now. Away drivers keep their seat, paint and result.
  get here(){return this.players.filter(p=>!p.away);}
  get canStart(){return this.leader&&!this.round&&this.here.length>=2&&this.here.every(p=>p.ready);}
  // The room clock: the host's Date.now() as every member estimates it. It survives a change of host.
  now(){return Date.now()+this.offset;}
  get startAt(){return this.goAt==null?null:this.goAt-this.offset;}
  get recovering(){return !!this.lostAt;}
  // Everyone has a result: a time, a retirement, or they left without one.
  // A driver who left counts as DNF only once their seat window has passed.
  get done(){return !!this.round&&this.players.every(p=>p.time||p.retired||p.away&&Date.now()-(p.left||0)>AWAY_MS);}
  change(){this.save();this.hooks.change(this);}
  save(){
    if(!this.live||!this.code)return;
    try{sessionStorage.setItem(SEAT,JSON.stringify({code:this.code,id:this.id,key:this.key,seat:this.seatJwk,name:this.name,at:Date.now()}));}catch{}
  }
  broadcast(m,fast=false){for(const c of this.peers)if(c.id)c.post(m,fast);}
  fail(message){if(!this.closed){this.close();this.hooks.error(message);}}
  async create(listed,contact=false,code=uid().slice(0,6).toUpperCase()){
    this.code=code;this.listed=!!listed;this.contact=!!contact;this.host=this.id;this.secret=uid();
    this.players=[{id:this.id,name:this.name,ready:true,paint:choosePaint([]),lock:(await this.seat).lock,...(this.look?{look:this.look}:{})}];
    if(!this.closed)this.publish();
  }
  // Register as the room's host with the directory. `takeover` replaces a host
  // that has gone quiet, proven by the room secret every member holds.
  publish(takeover=false){
    clearTimeout(this.retry);clearInterval(this.beat);
    const ws=this.ws=socket();
    ws.onopen=()=>{
      this.advertise(takeover);
      // Answered by the directory without waking it, so it can tell a live host from a lost one.
      this.beat=setInterval(()=>{if(ws.readyState===1)ws.send('ping');},4000);
    };
    ws.onmessage=e=>{
      if(this.closed||this.ws!==ws||e.data==='pong')return;
      const m=JSON.parse(e.data);
      if(m.type==='published'){
        const claimed=this.claiming;
        this.live=true;this.claiming=false;this.lostAt=this.handover=null;
        if(claimed){this.roster();this.launch();}
        this.change();
      }
      if(m.type==='displaced')return this.displaced();
      if(m.type==='error'){
        if(m.busy)return this.claiming?this.claimBusy():this.displaced();
        this.fail(m.message);
      }
      if(m.type==='offer'&&this.peers.size<12)this.accept(m,ws);
    };
    ws.onclose=()=>{
      clearInterval(this.beat);
      if(this.closed||this.ws!==ws||!this.leader)return;
      if(!this.live&&!this.claiming)return this.fail('Room service unavailable.');
      if(this.lostAt&&Date.now()-this.lostAt>RECOVER_MS)return this.fail('Lost the room. Nobody could take over as host.');
      this.retry=setTimeout(()=>this.publish(true),this.claiming?1500:5000);
    };
  }
  advertise(takeover=false){
    if(!this.leader)return;
    send(this.ws,{type:'publish',code:this.code,public:this.listed,name:this.name,size:this.here.length,
      started:!!this.round,contact:this.contact,version:VERSION,secret:this.secret,id:this.id,key:this.key,takeover});
  }
  roster(){
    this.broadcast({type:'players',host:this.id,players:this.players,round:this.round,go:this.goAt,
      listed:this.listed,contact:this.contact,secret:this.secret});
    this.change();
  }
  // Host option, between races: car contact or ghost cars.
  setContact(on){
    if(!this.leader||this.round)return;
    this.contact=!!on;this.advertise();this.roster();
  }
  async accept(offer,ws){
    const servers=await iceServers();
    if(this.closed||!this.leader||this.ws!==ws)return;
    const c=link(peer=>{peer.nonce=uid();peer.post({type:'hello',nonce:peer.nonce});},(peer,m)=>this.hear(peer,m),peer=>this.lost(peer),servers);
    this.peers.add(c);
    describe(c.pc,offer.sdp).then(sdp=>send(ws,{type:'answer',id:offer.id,code:this.code,sdp})).catch(c.close);
  }
  // Host: a message from a guest.
  hear(peer,m){
    if(!peer.id){
      if(m.type==='ping')return peer.post({type:'pong',sent:m.sent,now:this.now()});
      if(m.type!=='join'||typeof m.id!=='string'||!/^[a-f0-9-]{36}$/.test(m.id))return peer.close();
      if(m.version!==VERSION)return peer.post({type:'error',message:m.version>VERSION?HOST_OUTDATED:OUTDATED});
      if(!peer.nonce||!pubOk(m.pub)||peer.checking)return peer.close();
      peer.checking=true;
      // The signature covers this connection's nonce, so a join seen elsewhere cannot be replayed.
      seatSigned(m.pub,m.sig,`${peer.nonce}|${m.id}`).then(async good=>{
        peer.checking=false;
        if(!good)return peer.close();
        const lock=await lockOf(m.pub.x+'.'+m.pub.y);
        if(!this.closed&&this.leader)this.admit(peer,m,lock);
      },()=>peer.close());
      return;
    }
    const player=this.players.find(p=>p.id===peer.id);
    if(!player)return;
    if(m instanceof ArrayBuffer)return this.motion(m,player);
    if(m.type==='ping')return peer.post({type:'pong',sent:m.sent,now:this.now()});
    if(m.type==='react')return this.react(m.r,player);
    if(m.type==='hit')return this.hit(m,player);
    if(m.type==='ready'&&!this.round&&player.ready!==!!m.ready){
      // One toggle every quarter second: each one sends the roster to everyone.
      if(performance.now()-(this.toggles.get(player.id)||0)<250)return;
      this.toggles.set(player.id,performance.now());
      player.ready=!!m.ready;this.roster();
    }
    if(!this.round||m.round!==this.round)return;
    if(m.type==='warm'){player.warm=true;this.launch();}
    if(m.type==='finish')this.finishPlayer(player,m.time);
    if(m.type==='retire')this.retirePlayer(player);
  }
  // Host: seat a joining driver. A returning driver must hold the key behind their lock.
  admit(peer,m,lock){
    {
      let player=this.players.find(p=>p.id===m.id);
      if(player?.lock&&player.lock!==lock){peer.post({type:'error',message:'That seat belongs to someone else.'});return;}
      if(!player&&(this.players.length>=8||this.round)){
        peer.post({type:'error',message:this.round?'Race in progress. Try again after this race.':'Room full.'});return;
      }
      // The same driver on a new connection: the new one wins.
      for(const c of this.peers)if(c!==peer&&c.id===m.id){c.id=null;c.close();}
      peer.id=m.id;peer.accepted();
      const look=lookOK(m.look);
      if(player){player.away=false;delete player.left;player.name=nickname(m.name);player.lock=lock;if(look)player.look=look;else delete player.look;}
      else this.players.push(player={id:m.id,name:nickname(m.name),ready:false,paint:choosePaint(this.players),lock,...(look?{look}:{})});
      this.advertise();this.roster();
      if(this.goAt!=null)peer.post({type:'go',round:this.round,at:this.goAt});
    }
  }
  // Host: a guest's connection closed. Their seat waits for them.
  lost(peer){
    this.peers.delete(peer);
    if(this.closed||!peer.id||[...this.peers].some(c=>c.id===peer.id))return;
    const player=this.players.find(p=>p.id===peer.id);
    this.poses.delete(peer.id);
    if(player){player.away=true;player.left=Date.now();setTimeout(()=>this.prune(),AWAY_MS+50);}
    this.advertise();this.roster();this.launch();
  }
  prune(){
    if(this.closed||!this.leader||this.round)return;
    const keep=this.players.filter(p=>!p.away||Date.now()-p.left<AWAY_MS);
    if(keep.length!==this.players.length){this.players=keep;this.advertise();this.roster();}
  }
  join(code){
    this.code=code;clearTimeout(this.retry);
    const ws=this.ws=socket();
    let answered=false;
    // While recovering a room, an offer that a lost host never answers is abandoned quickly.
    const wait=setTimeout(()=>{if(!answered)ws.close();},this.lostAt?4000:15000);
    const made=iceServers().then(servers=>{
      if(this.closed||this.ws!==ws)return null;
      return this.upstream=link(peer=>{
        // The clock first, so a late arrival knows whether the race already started.
        this.ping(peer);
        clearInterval(this.pinger);this.pinger=setInterval(()=>this.ping(peer),3000);
      },(peer,m)=>this.heardHost(peer,m),peer=>{clearTimeout(wait);this.dropped(peer,ws);},servers);
    });
    ws.onopen=()=>made.then(c=>c&&describe(c.pc).then(sdp=>send(ws,{type:'offer',code,sdp,version:VERSION})).catch(c.close));
    ws.onmessage=e=>{
      const m=JSON.parse(e.data);
      if(m.type==='error'){
        if(m.outdated||!this.live)return this.fail(m.message);
        made.then(c=>c?.close());
      }
      if(m.type==='answer'){answered=true;made.then(c=>c?.pc.setRemoteDescription({type:'answer',sdp:m.sdp}).catch(c.close));}
    };
    ws.onclose=()=>{if(!answered)made.then(c=>c?.close());};
  }
  ping(peer){peer.post({type:'ping',sent:Date.now()});}
  // A join that proves this seat: the public key and a signature over the host's nonce.
  async signedJoin(nonce){
    const k=await this.seat;
    const sig=b64(await crypto.subtle.sign(SIGN,k.priv,said(`${nonce}|${this.id}`)));
    return {type:'join',version:VERSION,id:this.id,name:this.name,pub:k.pub,sig,...(this.look?{look:this.look}:{})};
  }
  // Guest: a message from the host.
  heardHost(peer,m){
    if(m instanceof ArrayBuffer)return this.motion(m);
    if(m.type==='error')return this.fail(m.message);
    if(m.type==='hello'&&typeof m.nonce==='string'&&m.nonce.length<=64){this.signedJoin(m.nonce).then(j=>peer.post(j));return;}
    if(m.type==='pong'&&Number.isFinite(m.now)&&Number.isFinite(m.sent)){
      // Keep the estimate from the quickest round trip on this connection.
      const rtt=Date.now()-m.sent;
      if(rtt>=0&&!(rtt>this.rtt)){this.rtt=rtt;this.offset=m.now-(Date.now()+m.sent)/2;}
      return;
    }
    if(m.type==='players'){
      if(!Array.isArray(m.players)||!m.players.every(validPlayer))return peer.close();
      if(new Set(m.players.map(p=>p.paint)).size!==m.players.length||m.players.length>8||!m.players.some(p=>p.id===this.id)||m.host===this.id)return peer.close();
      peer.accepted();this.live=true;this.lostAt=this.handover=null;this.attempt=0;
      this.players=m.players;this.host=m.host;this.listed=m.listed;this.contact=!!m.contact;
      if(typeof m.secret==='string')this.secret=m.secret;
      if(m.round!==this.round)this.setRound(m.round,Number.isFinite(m.go)?m.go:null);
      else{
        if(Number.isFinite(m.go)){this.goAt=m.go;this.hooks.checks?.start?.(m.go,this.now());}
        if(this.warm&&this.goAt==null)peer.post({type:'warm',round:this.round});
        // A result the previous host never confirmed.
        const me=this.me;
        if(this.round&&this.result&&!me.time&&!me.retired)peer.post(this.result);
      }
      this.change();
    }
    if(m.type==='go'&&m.round===this.round&&Number.isFinite(m.at)){this.goAt=m.at;this.hooks.checks?.start?.(m.at,this.now());}
    if(m.type==='react'&&this.players.some(p=>p.id===m.id))this.reaction(m.id,m.r);
    if(m.type==='hit'&&m.to===this.id&&this.players.some(p=>p.id===m.from))this.struck(m);
    if(m.type==='transfer'&&this.upstream===peer&&this.players.some(p=>p.id===m.next)){
      // The host is leaving on purpose and names the next host.
      this.handover=m.next;peer.close();
    }
  }
  // Guest: the link to the host closed.
  dropped(peer,ws){
    ws.close();
    if(this.closed||this.upstream!==peer)return;
    clearInterval(this.pinger);this.upstream=null;this.rtt=undefined;
    if(!this.live)return this.fail(failure);
    this.recover();
  }
  // Find the room again after losing the host. Every member picks the same
  // successor: the first driver in the roster, other than the lost host, who
  // was still connected. The successor takes the code over; the others rejoin.
  recover(){
    if(this.closed)return;
    if(!this.lostAt){this.lostAt=Date.now();this.lostHost=this.host;this.tried=new Set();this.attempt=0;this.change();}
    if(Date.now()-this.lostAt>RECOVER_MS)return this.fail('Lost the room. Nobody could take over as host.');
    const order=this.players.filter(p=>!p.away&&p.id!==this.lostHost&&!this.tried.has(p.id)).map(p=>p.id);
    const next=this.handover&&!this.tried.has(this.handover)?this.handover:order[0];
    if(!next)return this.fail('Lost the room.');
    if(next===this.id)return this.claim();
    // A successor that never answers is skipped, which can make this driver the next one.
    if(++this.attempt>4){this.tried.add(next);this.attempt=0;return this.recover();}
    this.retry=setTimeout(()=>this.join(this.code),this.attempt===1?400:1200);
  }
  claim(){
    this.claiming=true;this.host=this.id;
    this.secret??=uid();
    // Everyone is away until they reconnect. Kept so a refused claim can put it back.
    this.before=this.players.map(p=>({...p}));
    for(const p of this.players)if(p.id!==this.id&&!p.away){p.away=true;p.left=Date.now();}
    // A result the previous host never confirmed counts now.
    const me=this.me,r=this.result;
    if(this.goAt!=null)this.hooks.checks?.start?.(this.goAt,this.now());
    if(me&&r&&r.round===this.round&&!me.time&&!me.retired){if(r.type==='finish')this.finishPlayer(me,r.time);else this.retirePlayer(me);}
    this.poses.clear();this.change();
    this.publish(true);
  }
  // The directory still hears from the previous host (its network may only now be
  // failing, or only this driver's link broke). Rejoin it; if that fails, claim again.
  claimBusy(){
    this.claiming=false;this.host=this.lostHost;
    if(this.before){this.players=this.before;this.before=null;}
    clearInterval(this.beat);this.ws?.close();
    this.attempt=0;this.change();
    if(Date.now()-this.lostAt>RECOVER_MS)return this.fail('Lost the room. Nobody could take over as host.');
    this.retry=setTimeout(()=>this.join(this.code),1500);
  }
  // Another member took over this room while this host was unreachable: join them.
  displaced(){
    if(!this.leader)return;
    clearInterval(this.beat);this.ws?.close();
    for(const c of this.peers){c.id=null;c.close();}
    this.peers.clear();this.poses.clear();
    this.host=null;this.lostAt=Date.now();this.lostHost=this.id;this.tried=new Set([this.id]);this.attempt=0;
    this.change();
    this.retry=setTimeout(()=>this.join(this.code),500);
  }
  ready(){this.upstream?.post({type:'ready',ready:!this.me?.ready});}
  start(){
    if(!this.canStart)return;
    this.players=this.here;
    // Contact rooms start from a staggered grid, in a new random order each race.
    const order=shuffle(this.players.map(p=>p.id));
    for(const p of this.players){
      for(const k of ['warm','time','retired','flag'])delete p[k];
      p.grid=this.contact?order.indexOf(p.id):0;
    }
    this.setRound(uid());this.advertise();this.roster();
  }
  setRound(round,go=null){
    this.lastPacket=null;this.lastSend=-Infinity;
    this.tag=round?parseInt(round.slice(0,8),16):0;
    this.round=round;this.goAt=go;this.warm=false;this.poses.clear();this.result=null;this.spectator=false;
    this.hooks.checks?.reset(go);
    if(!round)return this.hooks.lobby();
    // A reloaded page that comes back after the start watches the rest of the race.
    if(go!=null&&go-this.offset<Date.now()-1000){
      this.spectator=true;
      const me=this.me;
      if(me&&!me.time&&!me.retired)this.upstream?.post(this.result={type:'retire',round});
      return this.hooks.watch?.();
    }
    this.hooks.start();
  }
  lobby(){
    if(!this.leader)return;
    for(const p of this.players){p.ready=p.id===this.id;for(const k of ['warm','time','retired','flag','grid'])delete p[k];}
    this.setRound(null);this.roster();this.advertise();this.prune();
  }
  launch(){
    if(this.leader&&this.round&&this.goAt==null&&this.here.every(p=>p.warm)){
      this.goAt=this.now()+3400;
      this.hooks.checks?.reset(this.goAt);
      this.broadcast({type:'go',round:this.round,at:this.goAt});
    }
  }
  countdown(){
    if(!this.warm){
      this.warm=true;
      if(this.leader){this.me.warm=true;this.launch();}
      else this.upstream?.post({type:'warm',round:this.round});
    }
    return this.startAt?Math.min(3,(this.startAt-Date.now())/1000):3;
  }
  finishPlayer(p,time){
    if(!Number.isFinite(time)||time<=0||time>86400||p.time)return;
    p.time=time;delete p.retired;
    // Results are self-reported. The host flags implausible ones for everyone to see.
    const flag=this.hooks.checks?.judge(p.id,time,this.now());
    if(flag)p.flag=flag;
    this.roster();
  }
  retirePlayer(p){if(!p.time&&!p.retired){p.retired=true;this.roster();}}
  finish(time){
    this.result={type:'finish',round:this.round,time};
    if(this.leader)this.finishPlayer(this.me,time);
    else this.upstream?.post(this.result);
  }
  retire(){
    if(!this.round||this.me?.time||this.me?.retired)return;
    this.result={type:'retire',round:this.round};
    if(this.leader)this.retirePlayer(this.me);
    else this.upstream?.post(this.result);
  }
  // Quick reactions: an index, never text. The host relays them, one per driver per second.
  react(r,player=this.me){
    if(!Number.isInteger(r)||r<0||r>=REACTIONS||!player)return;
    if(!this.leader)return player===this.me&&this.upstream?.post({type:'react',r});
    const last=this.heard.get(player.id)||0;
    if(performance.now()-last<900)return;
    this.heard.set(player.id,performance.now());
    this.broadcast({type:'react',id:player.id,r});
    this.reaction(player.id,r);
  }
  reaction(id,r){if(Number.isInteger(r)&&r>=0&&r<REACTIONS)this.hooks.react?.(id,r);}
  // Contact both sides agree on: a fresh hit this browser detected goes to the other
  // driver, whose browser applies the opposite kick if it missed the overlap itself.
  // dvx, dvy: the change this browser gave its own car (m/s, ground frame).
  sendHit(to,dvx,dvy){
    if(!this.round||!this.contact)return;
    const m={type:'hit',round:this.round,to,dvx,dvy,at:this.now()};
    if(this.leader)this.hit(m,this.me);else this.upstream?.post(m);
  }
  // Host: check and route a hit report.
  hit(m,from){
    // Only a driver who is in this room and still racing can report a hit.
    if(!from||!this.players.includes(from)||from.time||from.retired||from.away)return;
    if(m.round!==this.round||!this.contact||typeof m.to!=='string'||m.to===from.id)return;
    if(![m.dvx,m.dvy,m.at].every(Number.isFinite)||Math.hypot(m.dvx,m.dvy)>16)return;
    const last=this.hitAt?.get(from.id)||0;
    if(performance.now()-last<60)return;
    (this.hitAt??=new Map()).set(from.id,performance.now());
    const out={type:'hit',from:from.id,to:m.to,dvx:m.dvx,dvy:m.dvy,at:m.at};
    if(m.to===this.id)return this.struck(out);
    for(const c of this.peers)if(c.id===m.to)c.post(out);
  }
  struck(m){
    if(![m.dvx,m.dvy,m.at].every(Number.isFinite)||Math.hypot(m.dvx,m.dvy)>16)return;
    // A report older than half a second would arrive as a kick out of nowhere.
    const age=this.now()-m.at;
    if(age<500&&age>-500)this.hooks.hit?.(m.from,m.dvx,m.dvy);
  }
  motion(buffer,sender){
    const size=buffer.byteLength;
    if(!this.round||size<4+STRIDE||size>4+8*STRIDE||(size-4)%STRIDE||sender&&size!==4+STRIDE)return;
    const v=new DataView(buffer);
    if(v.getUint32(0)!==this.tag)return;
    for(let i=4;i<size;i+=STRIDE){
      const slot=v.getUint8(i),player=sender||this.players.find(p=>p.paint===slot);
      if(!player||player.paint!==slot||player.id===this.id)continue;
      const last=this.poses.get(player.id);
      if(last){
        const advance=(v.getUint16(i+1)-last.pose[0])&65535;
        // A repeated packet is never taken again (it would be re-aged); an older one only
        // after five seconds, when the sender has restarted its count.
        if(!advance||advance>=32768&&performance.now()-last.at<5000)continue;
      }
      const pose=readPose(v,i);
      if(pose[7]>=12000)continue;
      this.poses.set(player.id,{pose,previous:last?.pose||pose,at:performance.now()});
      this.hooks.pose?.(player.id,pose,this.now());
      if(sender)this.hooks.checks?.observe(player.id,pose[7],this.now());
    }
  }
  // p: the local pose (x, y, z, yaw, pitch, groundRoll, s, speed, lateral, yawRate).
  frame(t,p){
    if(!this.round||t-this.lastSend<50)return;
    this.lastSend=t;
    const me=this.me;
    if(!me)return;
    if(this.leader)this.hooks.checks?.observe(me.id,p.s,this.now());
    const relay=this.leader&&this.players.length>2;
    const v=new DataView(new ArrayBuffer(4+STRIDE*(relay?this.players.length:1)));
    v.setUint32(0,this.tag);
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw),speed=p.speed||0,lateral=p.lateral||0;
    // The packet is stamped now, so send where the car is now, not at the last physics step.
    const vx=speed*c-lateral*s,vy=speed*s+lateral*c,ahead=p.ahead||0;
    const q=p.air?lie(p):null;
    writePose(v,4,me.paint,[++this.sequence,p.x+ahead*vx,p.y+ahead*vy,q?q.z:p.z,(q?q.yaw:p.yaw)+ahead*(p.yawRate||0),q?q.pitch:p.pitch,q?q.roll:p.groundRoll,p.s,
      vx,vy,p.yawRate||0,this.flags,this.now()]);
    // A parked car only needs a periodic refresh for losses and reconnects.
    // In bigger rooms the host must still forward the other cars' movement.
    if(!relay){
      // Compare everything but the sequence and the clock stamp.
      const bytes=new Uint8Array(v.buffer),same=(n,i)=>i+7>=4+STRIDE-2||n===this.lastPacket[i+7];
      if(this.lastPacket&&t-this.sentAt<1000&&bytes.subarray(7).every(same))return;
      this.lastPacket=bytes;this.sentAt=t;
    }
    if(!this.leader)return this.upstream?.post(v.buffer,true);
    let end=4+STRIDE;
    if(relay)for(const player of this.players){
      const data=this.poses.get(player.id);
      // A driver whose packets stopped (background tab) is not relayed with an old stamp.
      if(data&&player!==me&&!player.away&&performance.now()-data.at<1600){writePose(v,end,player.paint,data.pose);end+=STRIDE;}
    }
    this.broadcast(end===v.byteLength?v.buffer:v.buffer.slice(0,end),true);
  }
  // forget=false keeps the seat for a reload (pagehide).
  close(forget=true){
    if(this.closed)return;
    this.closed=true;clearTimeout(this.retry);clearInterval(this.pinger);clearInterval(this.beat);
    if(forget)try{sessionStorage.removeItem(SEAT);}catch{}
    this.ws?.close();this.upstream?.close();
    const next=this.leader&&this.players.find(p=>p.id!==this.id&&!p.away);
    if(next)this.broadcast({type:'transfer',next:next.id});
    for(const c of this.peers)setTimeout(c.close,next?3000:0);
  }
}
