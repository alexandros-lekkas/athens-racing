// A star of direct browser links. The directory never receives driving data.
// Only palette indices travel over the wire. The host draws without replacement.
export const PAINTS=['#fa3832','#2386ff','#ffd034','#00d8ac','#bf77ff','#ff821e','#f0f5ff','#ff62ae'];
export function choosePaint(players,preferred){
  const free=PAINTS.map((_,i)=>i).filter(i=>!players.some(p=>p.paint===i));
  if(free.includes(preferred))return preferred;
  return free[Math.floor(Math.random()*free.length)];
}
export const codeOK = code => typeof code==='string' && /^[0-9A-F]{6}$/.test(code);
export const nickname = name => String(name||'').replace(/[^\p{L}\p{N} ._-]/gu,'').trim().slice(0,16)||'Driver';
const uid = () => crypto.randomUUID();
const socket = () => new WebSocket((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/play/api/rooms');
const send = (s,m) => {if(s?.readyState===1)s.send(JSON.stringify(m));};
const failure='No direct connection. Try a different host or network.';
export function discover(update){
  const ws=socket(),timer=setTimeout(()=>ws.close(),8000);
  let got=false;
  ws.onopen=()=>send(ws,{type:'list'});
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
function link(open,receive,closed){
  const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]});
  const control=pc.createDataChannel('race',{negotiated:true,id:0});
  const motion=pc.createDataChannel('poses',{negotiated:true,id:1,ordered:false,maxRetransmits:0});
  motion.binaryType='arraybuffer';
  let done=false,since=0,count=0;
  const peer={pc,close,accepted(){clearTimeout(timer);},post(m,fast=false){
    const ch=fast?motion:control;
    if(done||ch.readyState!=='open')return;
    if(ch.bufferedAmount>(fast?1024:65536)){if(!fast)close();return;}
    ch.send(fast?m:JSON.stringify(m));
  }};
  function close(){
    if(done)return;
    done=true;clearTimeout(timer);pc.close();closed(peer);
  }
  const timer=setTimeout(close,18000);
  control.onopen=()=>open(peer);
  pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')close();};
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
const STRIDE=17, ANGLE=32768/Math.PI;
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
}
function readPose(v,i){
  return [v.getUint16(i+1),(v.getInt32(i+3)>>8)/100,(v.getInt32(i+6)>>8)/100,
    v.getInt16(i+9)/100,v.getInt16(i+11)/ANGLE,v.getInt8(i+13)/100,
    v.getInt8(i+14)/100,v.getUint16(i+15)/5-50];
}
export class PeerRoom {
  constructor(name,hooks){
    this.name=nickname(name);this.hooks=hooks;this.id=uid();
    this.peers=new Set();this.players=[];this.poses=new Map();
    this.offset=0;this.sequence=0;this.lastSend=-Infinity;
  }
  get leader(){return this.host===this.id;}
  get me(){return this.players.find(p=>p.id===this.id);}
  get canStart(){return this.leader&&this.players.length>=2&&this.players.every(p=>p.ready);}
  change(){this.hooks.change(this);}
  broadcast(m,fast=false){for(const c of this.peers)if(c.id)c.post(m,fast);}
  fail(message){if(!this.closed){this.close();this.hooks.error(message);}}
  create(listed,code=uid().slice(0,6).toUpperCase()){
    this.code=code;this.listed=listed;this.host=this.id;
    this.players=[{id:this.id,name:this.name,ready:true,paint:choosePaint([])}];
    this.publish();
  }
  publish(){
    const ws=this.ws=socket();
    ws.onopen=()=>this.advertise();
    ws.onmessage=e=>{
      if(this.closed)return;
      const m=JSON.parse(e.data);
      if(m.type==='published'){this.live=true;this.change();}
      if(m.type==='error')this.fail(m.message);
      if(m.type==='offer'&&this.peers.size<12)this.accept(m,ws);
    };
    ws.onclose=()=>{
      if(this.closed)return;
      if(!this.live)return this.fail('Room service unavailable.');
      this.retry=setTimeout(()=>this.publish(),5000);
    };
  }
  advertise(){
    send(this.ws,{type:'publish',code:this.code,public:this.listed,name:this.name,size:this.players.length,started:!!this.round});
  }
  roster(){
    this.broadcast({type:'players',host:this.id,players:this.players,round:this.round,listed:this.listed});
    this.change();
  }
  accept(offer,ws){
    const c=link(()=>{},(peer,m)=>{
      if(!peer.id){
        if(m.type!=='join'||m.version!==2||typeof m.id!=='string'||!/^[a-f0-9-]{36}$/.test(m.id))return peer.close();
        if(this.players.length>=8||this.players.some(p=>p.id===m.id)||this.round&&!this.returning?.has(m.id)){
          peer.post({type:'error',message:'Room full or already racing.'});return;
        }
        const paint=choosePaint(this.players,this.returning?.get(m.id));
        this.returning?.delete(m.id);
        peer.id=m.id;peer.accepted();
        this.players.push({id:m.id,name:nickname(m.name),ready:false,paint});
        this.advertise();this.roster();
        if(this.startAt)peer.post({type:'go',round:this.round,at:this.startAt});
        return;
      }
      const player=this.players.find(p=>p.id===peer.id);
      if(!player)return;
      if(m instanceof ArrayBuffer)return this.motion(m,player);
      if(m.type==='ping')peer.post({type:'pong',sent:m.sent,now:Date.now()});
      if(m.type==='ready'&&!this.round&&player.ready!==!!m.ready){player.ready=!!m.ready;this.roster();}
      if(!this.round||m.round!==this.round)return;
      if(m.type==='warm'){player.warm=true;this.launch();}
      if(m.type==='finish')this.finishPlayer(player,m.time);
    },peer=>{
      this.peers.delete(peer);
      if(this.closed||!peer.id)return;
      const previous=this.players.find(p=>p.id===peer.id);
      this.players=this.players.filter(p=>p.id!==peer.id);
      this.poses.delete(peer.id);
      (this.returning??=new Map()).set(peer.id,previous?.paint);
      setTimeout(()=>this.returning.delete(peer.id),30000);
      this.advertise();this.roster();this.launch();
    });
    this.peers.add(c);
    describe(c.pc,offer.sdp).then(sdp=>send(ws,{type:'answer',id:offer.id,code:this.code,sdp})).catch(c.close);
  }
  join(code){
    this.code=code;
    const ws=this.ws=socket();
    let answered=false;
    const c=this.upstream=link(peer=>{
      peer.post({type:'join',version:2,id:this.id,name:this.name});
      peer.post({type:'ping',sent:Date.now()});
    },(peer,m)=>{
      if(m instanceof ArrayBuffer)return this.motion(m);
      if(m.type==='error')return this.fail(m.message);
      if(m.type==='pong'&&Number.isFinite(m.now)&&Number.isFinite(m.sent))this.offset=m.now-(Date.now()+m.sent)/2;
      if(m.type==='players'){
        if(!Array.isArray(m.players)||!m.players.every(p=>typeof p?.id==='string'&&typeof p.name==='string'&&Number.isInteger(p.paint)&&PAINTS[p.paint]))return peer.close();
        if(new Set(m.players.map(p=>p.paint)).size!==m.players.length||m.players.length>8||!m.players.some(p=>p.id===this.id)||m.host===this.id)return peer.close();
        peer.accepted();this.attempt=0;this.live=true;
        this.players=m.players;this.host=m.host;this.listed=m.listed;
        if(m.round!==this.round)this.setRound(m.round);
        else if(this.warm&&!this.startAt)peer.post({type:'warm',round:this.round});
        this.change();
      }
      if(m.type==='go'&&m.round===this.round&&Number.isFinite(m.at))this.startAt=m.at-this.offset;
      if(m.type==='transfer'&&this.live&&this.upstream===peer&&this.players.some(p=>p.id===m.next)){
        this.upstream=null;peer.close();
        if(m.next===this.id){
          this.returning=new Map(this.players.map(p=>[p.id,p.paint]));
          this.offset=0;this.live=false;
          this.host=this.id;this.players=[{...this.me,ready:true}];
          this.poses.clear();this.change();this.launch();
          this.retry=setTimeout(()=>this.publish(),300);
        }else this.retry=setTimeout(()=>this.join(code),800);
      }
    },peer=>{
      ws.close();
      if(this.closed||this.upstream!==peer)return;
      if(this.live&&(this.attempt=(this.attempt||0)+1)<=3){
        this.retry=setTimeout(()=>this.join(code),1000*this.attempt);
      }else this.fail(failure);
    });
    ws.onopen=()=>describe(c.pc).then(sdp=>send(ws,{type:'offer',code,sdp})).catch(c.close);
    ws.onmessage=e=>{
      const m=JSON.parse(e.data);
      if(m.type==='error'){if(this.live)c.close();else this.fail(m.message);}
      if(m.type==='answer'){answered=true;c.pc.setRemoteDescription({type:'answer',sdp:m.sdp}).catch(c.close);}
    };
    ws.onclose=()=>{if(!answered)c.close();};
  }
  ready(){this.upstream?.post({type:'ready',ready:!this.me?.ready});}
  start(){
    if(!this.canStart||this.round)return;
    this.setRound(uid());this.advertise();this.roster();
  }
  setRound(round){
    this.lastPacket=null;this.lastSend=-Infinity;
    this.tag=round?parseInt(round.slice(0,8),16):0;
    this.round=round;this.startAt=null;this.warm=false;this.poses.clear();
    if(round)this.hooks.start();else this.hooks.lobby();
  }
  lobby(){
    if(!this.leader)return;
    for(const p of this.players){p.ready=p.id===this.id;delete p.warm;delete p.time;}
    this.setRound(null);this.roster();this.advertise();
  }
  launch(){
    if(this.round&&!this.startAt&&this.players.every(p=>p.warm)){
      this.startAt=Date.now()+3400;
      this.broadcast({type:'go',round:this.round,at:this.startAt});
    }
  }
  countdown(){
    if(!this.warm){
      this.warm=true;
      if(this.leader){this.me.warm=true;this.launch();}
      else this.upstream.post({type:'warm',round:this.round});
    }
    return this.startAt?Math.min(3,(this.startAt-Date.now())/1000):3;
  }
  finishPlayer(p,time){
    if(!Number.isFinite(time)||time<=0||time>86400||p.time)return;
    p.time=time;this.roster();
  }
  finish(time){
    if(this.leader)this.finishPlayer(this.me,time);
    else this.upstream?.post({type:'finish',round:this.round,time});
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
        if((!advance||advance>=32768)&&performance.now()-last.at<5000)continue;
      }
      const pose=readPose(v,i);
      if(pose[7]>=12000)continue;
      this.poses.set(player.id,{pose,previous:last?.pose||pose,at:performance.now()});
    }
  }
  frame(t,p){
    if(!this.round||t-this.lastSend<50)return;
    this.lastSend=t;
    const me=this.me;
    if(!me)return;
    const relay=this.leader&&this.players.length>2;
    const v=new DataView(new ArrayBuffer(4+STRIDE*(relay?this.players.length:1)));
    v.setUint32(0,this.tag);
    writePose(v,4,me.paint,[++this.sequence,p.x,p.y,p.z,p.yaw,p.pitch,p.groundRoll,p.s]);
    // A parked car only needs a periodic refresh for losses and reconnects.
    // In bigger rooms the host must still forward the other cars' movement.
    if(!relay){
      const bytes=new Uint8Array(v.buffer);
      if(this.lastPacket&&t-this.sentAt<1000&&bytes.subarray(7).every((n,i)=>n===this.lastPacket[i+7]))return;
      this.lastPacket=bytes;this.sentAt=t;
    }
    if(!this.leader)return this.upstream?.post(v.buffer,true);
    let end=4+STRIDE;
    if(relay)for(const player of this.players){
      const data=this.poses.get(player.id);
      if(data&&player!==me){writePose(v,end,player.paint,data.pose);end+=STRIDE;}
    }
    this.broadcast(end===v.byteLength?v.buffer:v.buffer.slice(0,end),true);
  }
  close(){
    if(this.closed)return;
    this.closed=true;clearTimeout(this.retry);this.ws?.close();this.upstream?.close();
    const next=this.players.find(p=>p.id!==this.id);
    if(this.leader&&next)this.broadcast({type:'transfer',next:next.id});
    for(const c of this.peers)setTimeout(c.close,next?3000:0);
  }
}
