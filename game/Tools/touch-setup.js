// The touch setup screen: steering mode, sensitivity, size, side swap, moving the groups, reset.
// Opened from Settings > Controls on touch devices (game.touchSetup). Real buttons, so keys and a
// pad reach them; Escape, Backspace or pad B steps back. Tools/trial.js leaves keys and the pad
// alone while body[data-touch-setup] is set.
import {MODES,SENS,SIZES} from './touch-math.js';
import {connectedPad,controllerReader} from './gamepad.js';

const icon=body=>`<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const MODE_ART={
  slider:'<path d="M3 12h18"/><circle cx="14.5" cy="12" r="3.4" fill="currentColor"/>',
  wheel:'<circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="2.4"/><path d="M3.6 11.2 9.7 12M20.4 11.2 14.3 12M12 14.4v6"/>',
  buttons:'<path d="m9.5 6-5 6 5 6M14.5 6l5 6-5 6"/>',
  tilt:'<rect x="8" y="3.5" width="8" height="17" rx="1.8" transform="rotate(24 12 12)"/><path d="M3 9.5a9.5 9.5 0 0 0 1.8 7.8M21 14.5a9.5 9.5 0 0 0-1.8-7.8"/>'
};
const NAMES={slider:'Slider',wheel:'Wheel',buttons:'Arrows',tilt:'Tilt'};
const ART={
  minus:'<path d="M6 12h12"/>',plus:'<path d="M6 12h12M12 6v12"/>',
  swap:'<path d="M4 8.5h15l-3.5-3.5M20 15.5H5l3.5 3.5"/>',
  move:'<path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>',
  reset:'<path d="M4 4v6h6M4 10a8.5 8.5 0 1 1 1.6 6.6"/>'
};

const CSS=`
#touch-setup{position:fixed;inset:0;z-index:8;display:grid;place-items:start center;
 padding:calc(10px + env(safe-area-inset-top)) calc(10px + env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) calc(10px + env(safe-area-inset-left));
 background:#070b11b8;color:#fff;font:italic 800 18px/1 "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.02em;
 -webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;touch-action:manipulation}
#touch-setup[hidden],#touch-setup [hidden]{display:none!important}
#touch-setup .panel{display:grid;gap:8px;width:min(100%,380px);max-height:100%;overflow:auto;overscroll-behavior:contain;scrollbar-width:none;padding:2px}
#touch-setup h2{margin:0 0 2px;font:italic 900 30px/1 "Barlow Condensed",sans-serif;letter-spacing:-.01em}
#touch-setup button{appearance:none;border:0;margin:0;color:inherit;font:inherit;text-transform:inherit;letter-spacing:inherit;cursor:pointer;
 display:flex;align-items:center;justify-content:center;gap:6px;min-height:46px;min-width:46px;padding:0 10px;
 background:#141e2bee;clip-path:polygon(7px 0,100% 0,calc(100% - 7px) 100%,0 100%);touch-action:manipulation;-webkit-tap-highlight-color:transparent}
#touch-setup button:focus{outline:none}
#touch-setup button:focus-visible{box-shadow:inset 0 -3px 0 #ff3b2f}
#touch-setup button:active,#touch-setup button[aria-checked=true]{background:#fff;color:#0c1015}
#touch-setup svg{width:22px;height:22px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#touch-setup .modes{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
#touch-setup .modes button{flex-direction:column;gap:3px;min-height:58px;font-size:15px}
#touch-setup .modes svg{width:26px;height:26px}
#touch-setup .note{margin:0;font:500 14px/1.2 "Inter",sans-serif;text-transform:none;letter-spacing:0;color:#ffb3ad}
#touch-setup .row{display:grid;grid-template-columns:1fr 46px auto 46px;align-items:center;gap:6px;background:#0c1219cc;padding-left:12px;clip-path:polygon(7px 0,100% 0,calc(100% - 7px) 100%,0 100%)}
#touch-setup .pips{display:flex;gap:4px;padding:0 4px}
#touch-setup .pips i{width:9px;height:16px;background:#ffffff38;transform:skewX(-12deg)}
#touch-setup .pips i.on{background:#fff}
#touch-setup .acts{display:grid;grid-template-columns:repeat(3,auto) 1fr;gap:6px}
#touch-setup .acts button{font-size:16px}
#touch-setup .done{background:#ff3b2f;font-size:20px}
#touch-setup .done:active{background:#fff}
body[data-touch-setup] #trial{visibility:hidden}
#touch-setup.moving{background:#070b1152;place-items:start center;pointer-events:none}
#touch-setup.moving .panel{display:none}
#touch-setup .finish{display:none;pointer-events:auto;margin-top:calc(54px + env(safe-area-inset-top));background:#ff3b2f;font-size:20px;padding:0 26px}
#touch-setup.moving .finish{display:flex;position:relative;z-index:10}
@media(max-height:340px){#touch-setup h2{display:none}#touch-setup .modes button{min-height:50px;flex-direction:row;gap:5px}}
@media(max-width:420px){#touch-setup .acts{grid-template-columns:repeat(3,1fr)}#touch-setup .done{grid-column:1/-1}}
`;

export function touchSetup(api){
  let el=null,returnFocus=null,polling=0;
  const readPad=controllerReader();
  let padDir=null,padAt=0,armed=null;
  function build(){
    el=document.createElement('div');
    el.id='touch-setup';el.hidden=true;
    el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','Touch controls');
    const row=(id,label,steps)=>`<div class="row" data-row="${id}"><span>${label}</span><button type="button" data-step="-1" aria-label="Less ${label.toLowerCase()}">${icon(ART.minus)}</button><span class="pips" aria-hidden="true">${steps.map(()=>'<i></i>').join('')}</span><button type="button" data-step="1" aria-label="More ${label.toLowerCase()}">${icon(ART.plus)}</button></div>`;
    el.innerHTML=`<style>${CSS}</style><div class="panel">
 <h2>Controls</h2>
 <div class="modes" role="radiogroup" aria-label="Steering">${MODES.map(m=>`<button type="button" role="radio" data-mode="${m}">${icon(MODE_ART[m])}<span>${NAMES[m]}</span></button>`).join('')}</div>
 <p class="note" hidden>Tilt unavailable on this device</p>
 ${row('sens','Sensitivity',SENS)}${row('size','Size',SIZES)}
 <div class="acts"><button type="button" data-act="swap" aria-pressed="false">${icon(ART.swap)}<span>Swap</span></button><button type="button" data-act="move">${icon(ART.move)}<span>Move</span></button><button type="button" data-act="reset">${icon(ART.reset)}<span>Reset</span></button><button type="button" class="done" data-act="done">Done</button></div>
</div><button type="button" class="finish" data-act="placed">Done</button>`;
    document.body.append(el);
    el.addEventListener('click',onClick);
    addEventListener('keydown',onKey,true);
    api.onchange=()=>{if(!el.hidden)render();};
  }
  function render(){
    const s=api.settings;
    for(const b of el.querySelectorAll('[data-mode]'))b.setAttribute('aria-checked',String(b.dataset.mode===s.mode));
    el.querySelector('.note').hidden=!api.tiltNote;
    for(const [id,list] of [['sens',SENS],['size',SIZES]]){
      const i=list.indexOf(s[id]);
      el.querySelectorAll(`[data-row=${id}] .pips i`).forEach((p,n)=>p.classList.toggle('on',n<=i));
      el.querySelector(`[data-row=${id}] [data-step="-1"]`).disabled=i<=0;
      el.querySelector(`[data-row=${id}] [data-step="1"]`).disabled=i>=list.length-1;
    }
    const swap=el.querySelector('[data-act=swap]');
    swap.setAttribute('aria-pressed',String(s.left));swap.setAttribute('aria-checked',String(s.left));
  }
  function onClick(e){
    const b=e.target.closest('button');if(!b||b.disabled)return;
    const s=api.settings;
    if(b.dataset.mode)api.set({mode:b.dataset.mode});
    else if(b.dataset.step){
      const id=b.closest('[data-row]').dataset.row,list=id==='sens'?SENS:SIZES;
      const i=Math.max(0,Math.min(list.length-1,list.indexOf(s[id])+Number(b.dataset.step)));
      api.set({[id]:list[i]});
    }else if(b.dataset.act==='swap')api.set({left:!s.left});
    else if(b.dataset.act==='reset')api.reset();
    else if(b.dataset.act==='move')moving(true);
    else if(b.dataset.act==='placed')moving(false);
    else if(b.dataset.act==='done')close();
    if(!el.hidden)render();
  }
  function moving(on){
    el.classList.toggle('moving',on);
    api.view(on?'edit':'preview');
    focus(on?el.querySelector('.finish'):el.querySelector('[data-act=move]'));
  }
  const focus=b=>b?.focus({preventScroll:true});
  function open(){
    if(!el)build();
    if(!el.hidden)return;
    returnFocus=document.activeElement;
    el.hidden=false;el.classList.remove('moving');
    document.body.setAttribute('data-touch-setup','');
    api.view('preview');
    render();
    focus(el.querySelector('[aria-checked=true]')??el.querySelector('button'));
    padDir=armed=null;readPad(connectedPad());
    polling=requestAnimationFrame(pollPad);
  }
  function close(){
    if(!el||el.hidden)return;
    el.hidden=true;
    document.body.removeAttribute('data-touch-setup');
    api.view(null);
    cancelAnimationFrame(polling);
    focus(returnFocus);
  }
  function back(){if(el.classList.contains('moving'))moving(false);else close();}
  // Arrow keys and the pad move between visible buttons in reading order.
  function step(dx,dy){
    const list=[...el.querySelectorAll('button')].filter(b=>b.offsetParent&&!b.disabled);
    const at=list.indexOf(document.activeElement);
    if(at<0){focus(list[0]);return;}
    const r=list[at].getBoundingClientRect(),cx=r.x+r.width/2,cy=r.y+r.height/2;
    let best=null,score=Infinity;
    for(const b of list){
      if(b===list[at])continue;
      const q=b.getBoundingClientRect(),x=q.x+q.width/2-cx,y=q.y+q.height/2-cy;
      const along=dx?x*dx:y*dy,across=dx?Math.abs(y):Math.abs(x);
      // Left and right stay in the row; up and down take the nearest in the next row.
      if(along<=4||dx&&across>r.height/2)continue;
      const d=along+across*2.5;
      if(d<score){score=d;best=b;}
    }
    if(best)focus(best);
  }
  function onKey(e){
    if(!el||el.hidden)return;
    const k=e.code;
    if(k==='Escape'||k==='Backspace'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)back();return;}
    const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[k];
    if(dir){e.preventDefault();e.stopImmediatePropagation();step(...dir);return;}
    // Enter and Space act on the focused button natively; nothing reaches the game underneath.
    if(k!=='Tab'&&k!=='Enter'&&k!=='Space'&&k!=='NumpadEnter')e.stopImmediatePropagation();
  }
  function pollPad(){
    polling=requestAnimationFrame(pollPad);
    const pad=connectedPad(),input=readPad(pad);
    if(!pad)return;
    const x=(pad.buttons[14]?.pressed?-1:0)+(pad.buttons[15]?.pressed?1:0)||(Math.abs(pad.axes[0]??0)>.5?Math.sign(pad.axes[0]):0);
    const y=(pad.buttons[12]?.pressed?-1:0)+(pad.buttons[13]?.pressed?1:0)||(Math.abs(pad.axes[1]??0)>.5?Math.sign(pad.axes[1]):0);
    const dir=x?'x'+x:y?'y'+y:null,now=performance.now();
    if(dir&&(dir!==padDir||now>padAt)){padAt=now+(dir===padDir?140:380);step(x,x?0:y);}
    padDir=dir;
    // Act on release: the menus underneath must never see the press that closed this screen.
    if(input.getButtonDown('RC_BOTTOM'))armed='a';else if(input.getButtonDown('RC_RIGHT'))armed='b';
    if(armed==='a'&&!input.getButton('RC_BOTTOM')){armed=null;document.activeElement?.closest?.('#touch-setup button')?.click();}
    else if(armed==='b'&&!input.getButton('RC_RIGHT')){armed=null;back();}
  }
  return open;
}
