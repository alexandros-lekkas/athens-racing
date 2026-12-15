// ICE servers for room connections. Off by default: STUN only, no relay, no cost.
// A relay (TURN) carries the traffic of players whose networks block direct
// WebRTC. Configure one of these with Worker variables and secrets:
//   RELAY=cloudflare  TURN_KEY_ID, TURN_KEY_API_TOKEN  (Cloudflare Realtime TURN key)
//   RELAY=coturn      TURN_URLS (comma separated turn: URLs), TURN_SECRET (coturn static-auth-secret)
// Credentials live for an hour and are minted per request.
const STUN=[{urls:'stun:stun.cloudflare.com:3478'}];
const TTL=3600;
async function hmac(secret,text){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text)))));
}
export async function relayServers(env,now=Date.now(),fetcher=fetch){
  const mode=env.RELAY;
  if(mode==='cloudflare'&&env.TURN_KEY_ID&&env.TURN_KEY_API_TOKEN){
    const r=await fetcher(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`,{
      method:'POST',headers:{authorization:`Bearer ${env.TURN_KEY_API_TOKEN}`,'content-type':'application/json'},body:JSON.stringify({ttl:TTL})});
    if(!r.ok)return {iceServers:STUN,relay:false};
    const {iceServers}=await r.json();
    const list=(Array.isArray(iceServers)?iceServers:[iceServers]).filter(s=>s&&s.urls);
    return {iceServers:list.length?list:STUN,relay:list.some(s=>[s.urls].flat().some(u=>/^turns?:/.test(u)))};
  }
  if(mode==='coturn'&&env.TURN_SECRET&&env.TURN_URLS){
    // The TURN REST scheme coturn's use-auth-secret expects: expiry:user and base64 HMAC-SHA1.
    const username=`${Math.floor(now/1000)+TTL}:athens`;
    const urls=String(env.TURN_URLS).split(',').map(u=>u.trim()).filter(u=>/^turns?:/.test(u));
    if(!urls.length)return {iceServers:STUN,relay:false};
    return {iceServers:[...STUN,{urls,username,credential:await hmac(env.TURN_SECRET,username)}],relay:true};
  }
  return {iceServers:STUN,relay:false};
}
