// A hibernating WebSocket directory. Only room listings and WebRTC setup
// pass through it. Closing a host socket releases its code.
const valid = code => typeof code==='string' && /^[A-F0-9]{6}$/.test(code);
const send = (ws,m) => ws.send(JSON.stringify(m));
// Room protocol. A page without a version speaks protocol 2.
const versionOf = v => Number.isInteger(v)&&v>0&&v<1000?v:2;
const OUTDATED='This room runs a newer version of the game. Reload the page to join.';
const HOST_OUTDATED='The host runs an older version of the game. Ask them to reload the page.';
// Protocol 3 hosts send "ping" every 4 s; the directory answers without waking.
// A host silent for longer than this can be replaced by a member of its room.
// Longer than a hidden tab's timers can stall (Chrome runs them once a minute), so a
// live host in a background tab is never displaced. A closed tab is replaced at once.
export const QUIET=70000;
// Joiners are only turned away from a host silent for much longer: a hidden tab's
// timers can be throttled to once a minute while its room is still fine.
export const GONE=90000;
const silent=(h,now,heard)=>now-Math.max(heard?.()??0,h.beat||0,h.at||0);
const quiet=(h,now,heard,limit=QUIET)=>versionOf(h.version)>=3&&silent(h,now,heard)>limit;
export function signal(ws,raw,connections,heard=()=>null){
  const reject = (message,extra) => {send(ws,{type:'error',message,...extra});ws.close(1000);};
  // Normally answered by the auto-response; this path (local runtimes) records the beat itself.
  if(raw==='ping'){const b=ws.deserializeAttachment()||{};b.beat=Date.now();ws.serializeAttachment(b);return ws.send('pong');}
  if(typeof raw!=='string'||raw.length>16384)return ws.close(1008);
  const m=JSON.parse(raw), a=ws.deserializeAttachment()||{}, now=Date.now();
  if(!a.since||now-a.since>10000){a.since=now;a.count=0;}
  if(++a.count>32)return ws.close(1008);
  ws.serializeAttachment(a);
  const all=connections().filter(s=>s.readyState===1).map(s=>[s,s.deserializeAttachment()||{}]);
  if(!a.role&&m.type==='list'){
    send(ws,{type:'list',rooms:all.flatMap(([,s])=>s.list?[s.list]:[]).slice(0,48)});
    return ws.close(1000);
  }
  if(!valid(m.code))return ws.close(1008);
  const code=m.code, found=all.find(([,s])=>s.role==='host'&&s.code===code), host=found?.[0], h=found?.[1];
  if(m.type==='publish'&&(!a.role||a.role==='host'&&a.code===code)){
    const secret=typeof m.secret==='string'?m.secret.slice(0,64):'';
    if(host&&host!==ws){
      // The same host reconnecting (proved by its private key, which it gives only to
      // this directory, never to players), or a member taking over a quiet host with the room secret.
      const same=typeof m.key==='string'&&!!h.key&&m.key===h.key&&m.id===h.id;
      if(!same){
        if(!m.takeover||!secret||secret!==h.secret)return reject('Code in use. Create a new room.');
        if(!quiet(h,now,()=>heard(host)))return reject('The host is still connected.',{busy:true});
        try{send(host,{type:'displaced'});}catch{}
      }
      host.serializeAttachment({...h,role:'replaced',list:null});
      host.close(1000);
    }
    if(a.role==='host'&&a.secret&&secret!==a.secret)return ws.close(1008);
    const version=versionOf(m.version);
    const list=m.public===true&&!m.started?{code,name:String(m.name||'Driver').slice(0,16),size:Math.min(8,Math.max(1,m.size|0)),version,contact:m.contact===true}:null;
    ws.serializeAttachment({...ws.deserializeAttachment(),role:'host',code,list,version,secret,
      id:typeof m.id==='string'?m.id.slice(0,36):a.id,key:typeof m.key==='string'?m.key.slice(0,64):'',at:a.role==='host'?a.at:now});
    return send(ws,{type:'published'});
  }
  if(typeof m.sdp!=='string'||!m.sdp.startsWith('v=0')||m.sdp.length>14000)return ws.close(1008);
  if(m.type==='offer'&&!a.role){
    if(!host||quiet(h,now,()=>heard(host),GONE))return reject('Room unavailable. Check the code.');
    const mine=versionOf(m.version),theirs=versionOf(h.version);
    if(mine!==theirs)return reject(mine<theirs?OUTDATED:HOST_OUTDATED,{outdated:true});
    const id=crypto.randomUUID();
    ws.serializeAttachment({role:'joining',id,code,since:now,count:1});
    return send(host,{type:'offer',id,sdp:m.sdp});
  }
  if(m.type==='answer'&&host===ws&&typeof m.id==='string'){
    const guest=all.find(([,s])=>s.role==='joining'&&s.id===m.id&&s.code===code&&now-s.since<25000)?.[0];
    if(guest){send(guest,{type:'answer',sdp:m.sdp});guest.close(1000);}
    return;
  }
  ws.close(1008);
}

export class RoomDirectory {
  constructor(ctx){
    this.ctx=ctx;
    // Host heartbeats are answered here without waking the object or billing duration.
    try{ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));}catch{}
  }
  fetch(request){
    if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')return new Response(null,{status:426});
    if(this.ctx.getWebSockets().length>=512)return new Response(null,{status:503});
    const [client,server]=Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null,{status:101,webSocket:client});
  }
  webSocketMessage(ws,raw){
    const heard=s=>this.ctx.getWebSocketAutoResponseTimestamp?.(s)?.getTime()??null;
    try{signal(ws,raw,()=>this.ctx.getWebSockets(),heard);}catch{ws.close(1008);}
  }
  webSocketClose(ws){ws.close(1000);}
}
