// A lost WebGL context (phones drop it under memory pressure, after a long time in the background
// or when the GPU process restarts) must not cost the run. Three.js keeps the scene and uploads
// everything again once the browser restores the context; this pauses a run in progress, covers
// the frozen picture until then, and asks for the views Three cannot know are stale (the sky
// probe, the mirrors). If the browser never restores it, a Reload button appears.
export function contextGuard({canvas,trial,refresh=()=>{},patience=8000}){
 const box=document.createElement('div');
 box.id='gl-lost';box.hidden=true;box.setAttribute('role','status');
 box.innerHTML=`<style>
 #gl-lost{position:fixed;inset:0;z-index:30;display:grid;place-items:center;background:#070b11d9;color:#fff;
  font:600 clamp(15px,2.4vh,20px)/1.2 "Inter",system-ui,sans-serif;letter-spacing:.02em;text-align:center}
 #gl-lost[hidden]{display:none}
 #gl-lost div{display:grid;justify-items:center;gap:1.1em}
 #gl-lost svg{width:3em;height:3em;animation:gl-lost 1.2s ease-in-out infinite alternate}
 @keyframes gl-lost{to{opacity:.35}}
 @media (prefers-reduced-motion:reduce){#gl-lost svg{animation:none}}
 #gl-lost button{display:none;min-width:9em;min-height:48px;padding:0 1.4em;border:0;border-radius:0;background:#ff3b2f;color:#fff;
  font:italic 800 1.25em/1 "Barlow Condensed","Inter",sans-serif;letter-spacing:.04em;text-transform:uppercase;cursor:pointer}
 #gl-lost.stuck button{display:block}
 #gl-lost button:focus-visible{outline:3px solid #fff;outline-offset:3px}
 </style><div><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M27.5 9H40.5L53 55H41.2L34.4 22.4L20.2 55H8Z" fill="#fff"/><path d="M17 37.6L46.2 32.4L47.9 40.4L14 46.4Z" fill="#ff3b2f"/></svg>
 <span>Restoring graphics</span><button type="button">Reload</button></div>`;
 document.body.append(box);
 const reload=box.querySelector('button');
 reload.addEventListener('click',()=>location.reload());
 let timer=0,lostAt=0;
 const setInert=on=>{const menus=document.getElementById('trial');if(menus)menus.inert=on;};
 canvas.addEventListener('webglcontextlost',e=>{
  // Without this the browser never offers the context back.
  e.preventDefault();
  lostAt=performance.now();
  if(trial.state==='running'||trial.state==='countdown')document.getElementById('trial-pausebtn')?.click();
  document.body.dataset.gl='lost';
  box.hidden=false;
  clearTimeout(timer);
  // The menus underneath go inert, so keys and pad buttons reach Reload and nothing else.
  timer=setTimeout(()=>{box.classList.add('stuck');setInert(true);reload.focus({preventScroll:true});},patience);
 });
 // Keys and pad buttons still reach the pause menu underneath: no driving blind until it is back.
 new MutationObserver(()=>{if(!box.hidden&&trial.state==='running')document.getElementById('trial-pausebtn')?.click();})
  .observe(document.body,{attributes:true,attributeFilter:['data-trial']});
 canvas.addEventListener('webglcontextrestored',()=>{
  clearTimeout(timer);
  box.hidden=true;box.classList.remove('stuck');setInert(false);
  delete document.body.dataset.gl;
  refresh();
  try{window.report?.('contextrestored',{ms:Math.round(performance.now()-lostAt)});}catch{}
 });
}
