// The service worker (Tools/site/sw.js, served at /sw.js) on the hosted pages only: never from
// file:, a local preview without the Worker, or before the game has drawn and settled, so saving
// the game for the next visit never competes with this one.
export function registerOffline({delay=15000}={}){
 const sw=navigator.serviceWorker;
 if(!sw||!/^\/play(\/embed)?$/.test(location.pathname))return;
 if(location.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(location.hostname))return;
 // For the performance log: whether the game was being saved during a pause.
 const saving=({installing:job})=>{
  if(!job)return;
  const say=()=>globalThis.report?.('saving',{on:job.state==='installing'});
  say();job.addEventListener('statechange',say);
 };
 // A page that draws every frame may never be idle: wait at most 5 s more for a quiet moment.
 const go=()=>{const idle=globalThis.requestIdleCallback??(f=>setTimeout(f,0));idle(()=>sw.register('/sw.js',{scope:'/'}).then(saving).catch(e=>console.warn('service worker:',e?.message??e)),{timeout:5000});};
 const later=()=>setTimeout(go,delay);
 if(document.body.dataset.ready)later();
 else new MutationObserver((m,o)=>{if(document.body.dataset.ready){o.disconnect();later();}}).observe(document.body,{attributes:true,attributeFilter:['data-ready']});
}
