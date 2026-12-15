// A hibernating WebSocket directory. Only room listings and WebRTC setup
// pass through it. Closing a host socket releases its code.
const valid = code => typeof code==='string' && /^[A-F0-9]{6}$/.test(code);
const send = (ws,m) => ws.send(JSON.stringify(m));
export function signal(ws,raw,connections){
  const reject = message => {send(ws,{type:'error',message});ws.close(1000);};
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
  const code=m.code, host=all.find(([,s])=>s.role==='host'&&s.code===code)?.[0];
  if(m.type==='publish'&&(!a.role||a.role==='host'&&a.code===code)){
    if(host&&host!==ws)return reject('Code in use. Create a new room.');
    const list=m.public===true&&!m.started?{code,name:String(m.name||'Driver').slice(0,16),size:Math.min(8,Math.max(1,m.size|0))}:null;
    ws.serializeAttachment({...a,role:'host',code,list});
    return send(ws,{type:'published'});
  }
  if(typeof m.sdp!=='string'||!m.sdp.startsWith('v=0')||m.sdp.length>14000)return ws.close(1008);
  if(m.type==='offer'&&!a.role){
    if(!host)return reject('Room unavailable. Check the code.');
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
  constructor(ctx){this.ctx=ctx;}
  fetch(request){
    if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')return new Response(null,{status:426});
    if(this.ctx.getWebSockets().length>=512)return new Response(null,{status:503});
    const [client,server]=Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null,{status:101,webSocket:client});
  }
  webSocketMessage(ws,raw){
    try{signal(ws,raw,()=>this.ctx.getWebSockets());}catch{ws.close(1008);}
  }
  webSocketClose(ws){ws.close(1000);}
}
