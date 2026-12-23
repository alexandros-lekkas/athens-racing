// "Race this ghost" links: upload a finished run's tape (Tools/replay-tape.js)
// to /play/api/ghosts (Tools/leaderboard/ghost-store.js) and fetch one back.
// The button is Tools/replay-screen.js's. Nothing identifies the driver: the id is random, made on the
// device for each upload, so the score can name it before the upload lands.
//
//   const id=newGhostId();
//   uploadGhost(bytes,id)   -> {id, verdict} or null (5 s, never throws)
//   fetchGhost(id)          -> Uint8Array or null (10 s a try, three tries; any answer but a ghost is final)
//   ghostUrl(id)            -> https://athensracing.com/play#ghost=<id>
//   ghostIdFrom(hash)       -> the id in a #ghost= link, or null
//   shareLink(url,sheet)    -> 'shared' | 'copied' | 'closed', or null when the browser refused
//
// Without the API (a file URL) uploads and fetches resolve null, like
// Tools/scoreboard.js.
export const GHOST_ID=/^[A-Za-z0-9_-]{22}$/;
const SITE='https://athensracing.com';
const web=()=>typeof location!=='undefined'&&/^https?:$/.test(location.protocol);
export const api=()=>web()?location.origin+'/play/api/ghosts':null;

// 16 random bytes (128 bits), base64url without padding: 22 characters.
export function newGhostId(){
  const b=crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

async function call(url,options,ms){
  const control=new AbortController(),timer=setTimeout(()=>control.abort(),ms);
  try{
    const res=await fetch(url,{...options,signal:control.signal,credentials:'same-origin'});
    return {res,body:options.method==='POST'?await res.json().catch(()=>null):res.ok?new Uint8Array(await res.arrayBuffer()):null};
  }catch{return null;}
  finally{clearTimeout(timer);}
}

export async function uploadGhost(bytes,id=newGhostId()){
  const base=api();
  if(!base||!GHOST_ID.test(id)||!(bytes instanceof Uint8Array))return null;
  const r=await call(base+'?id='+id,{method:'POST',headers:{'content-type':'application/octet-stream'},body:bytes},5000);
  const d=r?.body;
  return r?.res.ok&&d&&d.id===id&&(d.verdict==='ok'||d.verdict==='suspect')?{id,verdict:d.verdict}:null;
}

// A page frozen by its own start-up can use up the 10 s with the answer already waiting,
// so no answer is asked for again, twice. An answer without a ghost (404) is final.
export async function fetchGhost(id,wait=1000){
  const base=api();
  if(!base||!GHOST_ID.test(id))return null;
  for(let tries=3;;){
    const r=await call(base+'/'+id,{method:'GET'},10000);
    if(r)return r.body?.length?r.body:null;
    if(!--tries)return null;
    await new Promise(done=>setTimeout(done,wait));
  }
}

export const ghostUrl=id=>(web()?location.origin:SITE)+'/play#ghost='+id;

export function ghostIdFrom(hash=typeof location!=='undefined'?location.hash:''){
  const id=/(?:^#|[#&])ghost=([^&]*)/.exec(hash)?.[1];
  return id&&GHOST_ID.test(id)?id:null;
}

// A phone gets its share sheet, everything else the clipboard. Closing the sheet is an answer, not a failure.
export async function shareLink(url,sheet){
  if(sheet&&navigator.share)try{await navigator.share({url});return 'shared';}
  catch(e){if(e?.name==='AbortError')return 'closed';}
  try{await navigator.clipboard.writeText(url);return 'copied';}catch{return null;}
}
