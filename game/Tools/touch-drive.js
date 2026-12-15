// Drive through the same fixed-tick input queue as keys. Arrow aliases keep
// touch releases separate from physical WASD. Multiple fingers can share a key.
export function touchDrive(driver,trial){
 if(!document.documentElement.hasAttribute('data-touch'))return;
 const root=document.createElement('div');
 root.id='touch-drive';
 const button=(id,label,icon,tip)=>`<button type="button" data-control="${id}" aria-label="${label}"${tip?` data-tip="${tip}"`:''}>${icon.startsWith('<')?'<svg viewBox="0 0 24 24" aria-hidden="true">'+icon+'</svg>':icon}</button>`;
 root.innerHTML=`<style>
 html[data-touch]{overscroll-behavior:none}
 html[data-touch] body>canvas{height:100%;position:fixed;inset:0;touch-action:none}
 html[data-touch] body{height:100dvh;user-select:none;-webkit-user-select:none}
 html[data-touch] aside{bottom:calc(14px + env(safe-area-inset-bottom));right:50%;translate:50% 0;transform-origin:center bottom;scale:.68;pointer-events:none}
 #touch-drive{display:none;position:fixed;inset:0;z-index:4;pointer-events:none;--key:clamp(54px,17vw,80px);--margin:clamp(10px,3vw,24px)}
 body:is([data-trial=countdown],[data-trial=running])[data-view=drive] #touch-drive{display:block}
 #touch-drive div{display:flex;position:absolute;gap:7px;align-items:flex-end;bottom:calc(env(safe-area-inset-bottom) + 18px)}
 #touch-drive .steer{left:calc(var(--margin) + env(safe-area-inset-left))}
 #touch-drive .pedals,#touch-drive .utility{right:calc(var(--margin) + env(safe-area-inset-right))}
 #touch-drive .utility{top:calc(8px + env(safe-area-inset-top));bottom:auto}
 #touch-drive button{appearance:none;display:grid;place-items:center;color:#ffffffdb;text-shadow:0 1px 4px #000a;width:var(--key);height:var(--key);
 border-radius:23%;border:1px solid #ffffff4d;box-shadow:0 1px 3px #0002;
 background:#00000030;padding:0;pointer-events:auto;touch-action:none;
 font:italic 600 20px "Barlow Condensed",sans-serif;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
 #touch-drive svg{width:44%;height:44%;filter:drop-shadow(0 1px 2px #0007);fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
 #touch-drive .utility button{width:44px;height:44px;border-radius:50%}
 #touch-drive .pedals button{height:calc(var(--key)*1.22);border-radius:15px}
 #touch-drive .pedals [data-control=ArrowDown]{height:var(--key)}
 #touch-drive button.held,#touch-drive .utility button:active{background:#00000059;border-color:#ffffffcf;color:white;box-shadow:inset 0 0 0 1px #ffffff6b;transform:translateY(2px) scale(.96)}
 #touch-drive .pedals{gap:12px}
 #touch-drive .utility [data-control=recover]{margin-right:12px}
 @media(orientation:portrait),(max-width:560px){html[data-touch] aside{bottom:calc(120px + env(safe-area-inset-bottom));scale:1.1}}
 /* Until a first run is finished, the countdown lights the controls up and names them (Tools/trial.js sets data-intro). */
 #touch-drive button{position:relative}
 body[data-intro] #touch-drive button{border-color:#fff;animation:touch-intro .9s ease-in-out 3}
 @keyframes touch-intro{50%{background:#ffffff2e;box-shadow:0 0 0 4px #ffffff40}}
 body[data-intro] #touch-drive [data-tip]::after{content:attr(data-tip);position:absolute;left:50%;bottom:calc(100% + 8px);translate:-50% 0;color:#fff;text-shadow:0 1px 4px #000c;
  font:italic 800 15px/1 "Barlow Condensed",sans-serif;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;pointer-events:none}
 body[data-intro] #touch-drive .utility [data-tip]::after{bottom:auto;top:calc(100% + 7px)}
 </style>
 <div class="steer" data-tip="Steer">${button('ArrowLeft','Steer left','<path d="m15 5-7 7 7 7"/>')}${button('ArrowRight','Steer right','<path d="m9 5 7 7-7 7"/>')}</div>
 <div class="pedals">${button('ArrowDown','Brake and reverse','BRAKE')}${button('ArrowUp','Accelerate','GAS')}</div>
 <div class="utility">${button('recover','Recover car','<path d="M3 4v6h6M3 10a9 9 0 1 1 2 8M9 15l3-6 3 6-3-1Z"/>','Recover')}${button('camera','Switch camera','<path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/>')}${button('pause','Pause','<path stroke-width="4" d="M8 5v14M16 5v14"/>','Pause')}</div>`;
 document.body.append(root);
 const fingers=new Map();
 function assign(id,button){
  const prev=fingers.get(id);
  if(prev===button)return;
  const edge=(el,down)=>{
   if([...fingers.values()].includes(el))return;
   el.classList.toggle('held',down);
   driver.edge(el.dataset.control,down,performance.now());
  };
  fingers.delete(id);
  if(prev)edge(prev,false);
  if(button)edge(button,true);
  if(button!==undefined)fingers.set(id,button);
 }
 const clear=()=>{for(const id of fingers.keys())assign(id,undefined)};
 // If a pedal disappears under a held finger at the finish, a synthetic
 // tap can otherwise activate the results button that took its place.
 for(const group of root.querySelectorAll('.steer,.pedals'))
  group.addEventListener('touchstart',e=>e.preventDefault(),{passive:false});
 root.addEventListener('pointerdown',e=>{
  const el=e.target.closest('button');
  if(!el||e.button!==0||el.closest('.utility'))return;
  e.preventDefault();
  el.setPointerCapture(e.pointerId);
  assign(e.pointerId,el);
 });
 root.addEventListener('pointermove',e=>{
  if(!fingers.has(e.pointerId))return;
  const group=e.target.parentElement;
  const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest('button');
  assign(e.pointerId,hit?.parentElement===group?hit:null);
 });
 for(const event of ['pointerup','pointercancel','lostpointercapture'])
  root.addEventListener(event,e=>assign(e.pointerId,undefined));
 for(const event of ['blur','resize','pagehide'])window.addEventListener(event,clear);
 document.addEventListener('visibilitychange',clear);
 new MutationObserver(()=>{if(!['running','countdown'].includes(document.body.dataset.trial))clear()})
  .observe(document.body,{attributes:true,attributeFilter:['data-trial']});
 root.querySelector('.utility').addEventListener('click',e=>{
  const action=e.target.closest('button')?.dataset.control;
  if(action==='pause'){clear();document.getElementById('trial-pausebtn').click();}
  if(action==='camera')trial.game.mode(trial.game.mode()===1?0:1);
  if(action==='recover'&&trial.state==='running'){clear();trial.game.drive.recover();}
 });
}
