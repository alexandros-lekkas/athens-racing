// Phones held upright and viewports too small to drive (the /play/embed card in a social app is
// about 390x220): a nearly wordless way forward. A rotating phone when turning it will help, Full
// screen where the page can take the screen (or a new tab from the embed), and one small button to
// carry on here. Tablets (shortest screen side 600 px or more) never get the rotate prompt.
const CSS=`
#touch-rotate{position:fixed;inset:0;z-index:20;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;
 padding:calc(12px + env(safe-area-inset-top)) calc(12px + env(safe-area-inset-right)) calc(12px + env(safe-area-inset-bottom)) calc(12px + env(safe-area-inset-left));
 background:#070b11f2;color:#fff;font:italic 800 20px/1 "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.03em;
 -webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;touch-action:manipulation}
#touch-rotate[hidden],#touch-rotate [hidden]{display:none!important}
#touch-rotate .phone{width:min(92px,24vmin);height:min(92px,24vmin);fill:none;stroke:#fff;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
#touch-rotate .phone .body{transform-origin:32px 32px;animation:touch-turn 2.6s cubic-bezier(.6,0,.3,1) infinite}
#touch-rotate .phone .arc{stroke:#ff3b2f}
@keyframes touch-turn{0%,22%{transform:none}48%,78%{transform:rotate(-90deg)}100%{transform:none}}
#touch-rotate button{appearance:none;border:0;margin:0;color:#fff;font:inherit;text-transform:inherit;letter-spacing:inherit;cursor:pointer;
 display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 22px;clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);-webkit-tap-highlight-color:transparent}
#touch-rotate .full{background:#ff3b2f;font-size:22px}
#touch-rotate .stay{min-height:44px;background:none;color:#ffffffb3;font-size:17px}
#touch-rotate button:active{background:#fff;color:#0c1015}
#touch-rotate svg.ic{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
#touch-rotate.tiny{flex-direction:row;flex-wrap:wrap;gap:6px 14px}
@media(prefers-reduced-motion:reduce){#touch-rotate .phone .body{animation:none;transform:rotate(-90deg)}}
`;
const PHONE=`<svg class="phone" viewBox="0 -2 64 64" aria-hidden="true"><g class="body"><rect x="21" y="8" width="22" height="48" rx="4"/><path d="M29 13h6"/></g><path class="arc" d="M47 6A30 30 0 0 0 21.7 3.8M26.6 1.2 21.7 3.8l3.4 4.3"/></svg>`;
const FULL='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';

// What the overlay should show for a viewport, or null. Pure, for Tests/touch-controls.mjs.
export function orientState({W,H,screenShort,devicePortrait,embed,fullscreen,canFullscreen,dismissed}){
  const phone=screenShort<600,portrait=H>W,small=Math.min(W,H)<300;
  if(!(phone&&portrait)&&!small)return null;
  const kind=phone&&portrait?'portrait':'small';
  // Dismissed for the session: everything (true) or one kind (a Set of kinds).
  if(dismissed===true||dismissed?.has?.(kind))return null;
  return {kind,
    // An upright viewport on a phone always gains from turning; a small card only if the phone is upright.
    rotate:phone&&(portrait||devicePortrait),
    full:!fullscreen&&(canFullscreen||embed)};
}

export function orientGuard(trial){
  const embed=location.pathname==='/play/embed';
  const dismissed=new Set();let shown='',kind='';
  const el=document.createElement('div');
  el.id='touch-rotate';el.hidden=true;el.setAttribute('role','dialog');el.setAttribute('aria-label','Turn your phone sideways');
  el.innerHTML=`<style>${CSS}</style>${PHONE}<button type="button" class="full">${FULL}<span>Full screen</span></button><button type="button" class="stay"></button>`;
  document.body.append(el);
  const devicePortrait=()=>{
    const type=screen.orientation?.type;
    if(type)return type.startsWith('portrait');
    if(typeof window.orientation==='number')return window.orientation%180===0;
    return screen.height>screen.width;
  };
  function check(){
    const s=orientState({W:innerWidth,H:innerHeight,screenShort:Math.min(screen.width,screen.height),devicePortrait:devicePortrait(),
      embed,fullscreen:!!document.fullscreenElement,canFullscreen:!!(document.fullscreenEnabled&&document.documentElement.requestFullscreen),dismissed});
    const key=s?`${s.kind}${s.rotate}${s.full}`:'';
    if(key===shown)return;
    shown=key;el.hidden=!s;
    // The loading bar stands on the upright screen too (Tools/player.html); a small card has no room for it.
    document.body.toggleAttribute('data-turn',s?.kind==='portrait');
    if(!s){goOn();return;}
    kind=s.kind;
    el.querySelector('.phone').toggleAttribute('hidden',!s.rotate);
    el.querySelector('.full').hidden=!s.full;
    el.querySelector('.stay').textContent='Play here';
    el.classList.toggle('tiny',innerHeight<260);
    // A solo run waits behind the prompt; a race room's clock does not stop.
    wait();
  }
  // The page's own first count can begin while the prompt is still up (the public /play starts by
  // itself). It waits too, and goes on by itself once the phone is turned: no third press. The start
  // gate's loading screen (data-gate) is left to finish first.
  let counting=false;
  function wait(){
    if(el.hidden||trial.game.rooms?.active||!['running','countdown'].includes(trial.state)||document.body.dataset.gate)return;
    counting=trial.state==='countdown';
    document.getElementById('trial-pausebtn')?.click();
  }
  function goOn(){
    if(!counting)return;
    counting=false;
    if(document.body.dataset.view==='paused')document.getElementById('trial-resume')?.click();
  }
  new MutationObserver(wait).observe(document.body,{attributes:true,attributeFilter:['data-trial','data-gate']});
  el.querySelector('.stay').addEventListener('click',()=>{dismissed.add(kind);check();});
  el.querySelector('.full').addEventListener('click',()=>{
    const openTab=()=>window.open('/play'+location.hash,'_blank');
    const go=document.fullscreenEnabled&&document.documentElement.requestFullscreen?.({navigationUI:'hide'});
    if(!go){openTab();return;}
    go.then(()=>screen.orientation?.lock?.('landscape')?.catch?.(()=>{})).catch(()=>{if(embed)openTab();});
  });
  addEventListener('resize',check);
  screen.orientation?.addEventListener?.('change',check);
  document.addEventListener('fullscreenchange',check);
  check();
}
