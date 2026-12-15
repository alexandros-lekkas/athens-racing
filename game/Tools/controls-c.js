// Settings › Controls › Buttons, build c: the drawn device (feel lane, hill climb round 1).
// One screen with three devices: Keyboard, Controller, Wheel. The left list of
// actions is the focus path; beside it a large drawing of the active device
// labels every bound key or button with its action, lights the focused
// action's keys in the accent and pulses the one being replaced while the
// screen listens. Fixed keys and buttons (Esc, M, L, the sticks...) sit on the
// same drawing in a quiet grey, so they are shown without a second list.
//
// The run rules note of the old screen (hit +0.5 s, the limit) is left out: it
// is a rule of the run, not a control, and the lesson and results carry it.
// The recovery fee stays beside Recover, because it is the price of that key.
//
// Wheel: calibrated with Tools/wheel.js, then rotation, range, linearity and
// dead zones with a live response curve. NO PHYSICAL WHEEL WAS TESTED: the
// calibration and the readouts were tried only with synthetic gamepads
// (Tests/feel-shots.mjs, scenario controls-c).
import {ACTIONS,bindings,assignKey,assignButton,clearKey,defaultBindings,saveBindings,rebuild,keyName,RESERVED_KEYS,RESERVED_BUTTONS} from './bindings.js';
import {connectedPad,padLabels,buttonName} from './gamepad.js';
import {calibrate,readWheel,steerFrom,WHEEL_OPTIONS,WHEEL_DEFAULTS,saveWheel,wheel,wheelCandidates} from './wheel.js';
import {RULES} from './settings.js';

const NAME='buttons';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const LINE='fill="none" stroke="currentColor"';
const ICON={
  controls:`<path d="M6 5H18L22.5 17 20 20 15.5 15H8.5L4 20 1.5 17Z M6 10H10M8 8V12" ${LINE} stroke-width="2.5"/><circle cx="15.5" cy="10" r="1.9"/>`,
  keys:`<rect x="1.5" y="5" width="21" height="14" ${LINE} stroke-width="2"/><path d="M5 9h2m2 0h2m2 0h2m2 0h2M5 12h2m2 0h2m2 0h2m2 0h2M8 15h8" stroke="currentColor" stroke-width="2"/>`,
  wheel:`<circle cx="12" cy="12" r="9.6" ${LINE} stroke-width="2.6"/><path d="M2.8 11h6.4l1.6 3h2.4l1.6-3h6.4M12 14v7.4" ${LINE} stroke-width="2.6"/>`,
  reset:'<path d="M9 1.600h6V4h5.200v2.500H3.800V4H9zM5.400 8.200h13.200L17.300 22.400H6.700z"/>',
  undo:`<path d="M9 4 3 10l6 6" ${LINE} stroke-width="3"/><path d="M4 10h10a6.5 6.5 0 0 1 0 13h-3" ${LINE} stroke-width="3"/>`,
  mouse:`<rect x="5.5" y="1.5" width="13" height="21" rx="6.5" ${LINE} stroke-width="2.2"/><path d="M12 2v7" stroke="currentColor" stroke-width="2.2"/>`,
};
const icon=n=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
// The host's prompt glyphs (Tools/trial.js): pad legends are filled in by trial.labelButtons.
const dpad=axis=>`<svg class="dpad" viewBox="0 0 28 28" aria-hidden="true"><g transform="rotate(${axis==='v'?90:0} 14 14)"><path fill="#697b92" d="M9 0H19V28H9Z"/><path fill="white" d="M0 7H28V21H0Z"/><path fill="#0c1015" d="M1 14l11-6v12zm26 0-11-6v12z"/></g></svg>`;
const btnK=k=>`<i class="key" data-button="${k}" data-k="${k}"></i>`,capK=k=>`<i class="cap" data-k="${esc(k)}"></i>`;
const pb=(pad,keys,word)=>`<span class="pb"><span class="gp">${pad}</span><span class="kb">${keys}</span>${word}</span>`;
const kbOnly=(keys,word)=>`<span class="kb"><span class="pb">${keys}${word}</span></span>`;
const pill=t=>`<i class="bt-pill">${esc(t)}</i>`;

// ---- Keyboard drawing: the main block and a laptop arrow cluster, 15.5 keys wide ----
const letters=s=>[...s].map(c=>['Key'+c]);
const BOARD=[
  [['Backquote'],...[...'1234567890'].map(d=>['Digit'+d]),['Minus'],['Equal'],['Backspace',2.5]],
  [['Tab',1.5],...letters('QWERTYUIOP'),['BracketLeft'],['BracketRight'],['Backslash',2]],
  [['CapsLock',1.75],...letters('ASDFGHJKL'),['Semicolon'],['Quote'],['Enter',2.75]],
  [['ShiftLeft',2.25],...letters('ZXCVBNM'),['Comma'],['Period'],['Slash'],['ShiftRight',1.25],['ArrowUp']],
  [['ControlLeft',1.5],['MetaLeft',1.25],['AltLeft',1.25],['Space',5.5],['AltRight',1.25],['ControlRight',1.25],['ArrowLeft',1,.5],['ArrowDown'],['ArrowRight']],
];
const ON_BOARD=new Set(BOARD.flat().map(k=>k[0]));
const DRAWN={ShiftRight:'Shift',ControlRight:'Ctrl',MetaLeft:'Win',Space:'',AltRight:'Alt Gr'};
// Keys the game keeps for itself: drawn quiet, refused with their reason.
const FIXED={KeyM:['Sound','Sound'],KeyL:['Light','Time of day'],KeyH:['Beam','Main beam'],KeyT:['Tow','Tow & repair'],KeyG:['D / S','the selector'],
  KeyV:['DSC','DSC'],KeyX:['Mode','Driving mode'],KeyI:['Centre','Centre screen'],KeyP:['Photo','Photo'],Enter:['Select','Select'],NumpadEnter:['Select','Select'],
  Escape:['Pause','Pause'],Tab:['','Menus']};
const SHORT={handbrake:'P-brake',down:'Shift −',up:'Shift +',left:'Left',right:'Right'};
const label=id=>ACTIONS.find(a=>a.id===id)?.label??id;
// Text that would overflow its key is squeezed to fit rather than cut.
const fit=(text,size,room)=>{const w=[...text].length*size*.47;return w>room?` textLength="${room.toFixed(1)}" lengthAdjust="spacingAndGlyphs"`:'';};

// ---- Controller drawing: positions on a 320 x 150 board, the pad in the middle ----
function padMap(kind){
  const ps=kind==='ps';
  const P={ls:ps?[140,95]:[118,64],rs:ps?[180,95]:[182,91],dp:ps?[118,64]:[138,91],face:[202,64],view:ps?[131,45]:[146,62],start:ps?[189,45]:[174,62],home:ps?[160,103]:[160,48]};
  const [fx,fy]=P.face,s=9.5,[dx,dy]=P.dp;
  P.at={0:[fx,fy+s],1:[fx+s,fy],2:[fx-s,fy],3:[fx,fy-s],4:[110,36],5:[210,36],6:[115,27],7:[205,27],8:P.view,9:P.start,10:P.ls,11:P.rs,
    12:[dx,dy-6.5],13:[dx,dy+6.5],14:[dx-6.5,dy],15:[dx+6.5,dy],16:P.home};
  return P;
}
const BODY='M120 38C135 34 185 34 200 38C220 40 232 46 238 62C246 82 254 112 250 126C246 140 228 142 220 132C212 122 206 112 196 108L124 108C114 112 108 122 100 132C92 142 74 140 70 126C66 112 74 82 82 62C88 46 100 40 120 38Z';
const layoutKind=L=>L.A==='×'?'ps':L.A==='↓'?'generic':L.A==='B'?'switch':'xbox';
// The pad's buttons the menus and pause own, with what they do.
const PAD_FIXED={1:'Back',8:'D / S · Photo',9:'Pause',12:'Driving mode',13:'DSC',14:'Menus',15:'Menus',16:'System'};

const WHEEL_ROWS=[['rotation','Rotation'],['range','Steering range'],['linearity','Linearity'],['steerDead','Steering dead zone'],['pedalDead','Pedal dead zone']];
const wheelValue=(k,v)=>k==='rotation'||k==='range'?v+'°':k==='linearity'?(v===1?'Linear':String(v)):Math.round(v*100)+' %';
const shortId=id=>(id||'').replace(/\s*\(.*$/,'').replace(/\s+/g,' ').trim().slice(0,30)||'Wheel';
const CAL_STEPS=[['centre','Hands off, pedals up'],['steer','Turn lock to lock'],['gas','Press gas fully'],['brake','Press brake fully']];

const css=`
body[data-view=buttons] #trial #trial-prompts{z-index:2}
#trial #trial-buttons{background:linear-gradient(90deg,#050a1299,#050a1266 60%,#050a1240)}
#trial #trial-buttons::before{width:100%;clip-path:none;backdrop-filter:blur(.7rem) saturate(.8);
 background:linear-gradient(154deg,#91b6dc2a,transparent 34%),linear-gradient(110deg,#08101bf0,#0d1d2de0 44%,#0b1828d4 74%,#223a52a0)}
#trial #trial-bt-device{position:absolute;left:48rem;top:4.2rem;height:5.6rem;padding:0 1.4rem 0 2.2rem;gap:.4rem;background:#08131ecc;color:#8ea2b7;
 clip-path:polygon(1rem 0,100% 0,calc(100% - 1rem) 100%,0 100%)}
#trial-bt-device>span{display:flex;align-items:center;gap:.9rem;height:100%;padding:0 1.8rem;font:italic 800 2.6rem/1 var(--display);letter-spacing:.01em}
#trial-bt-device>span .ic{font-size:2.3rem}
#trial-bt-device>span.on{color:#fff;box-shadow:inset 0 -.3rem #fff}
#trial #trial-bt-device:focus>span:not(.on){color:#a9bacb}
#trial-bt-list{position:absolute;left:0;top:12rem;width:45rem}
#trial #trial-bt-list .bt-row{width:100%;height:4.3rem;margin-bottom:.2rem;padding:0 1.4rem 0 4.2rem;gap:1rem;justify-content:space-between;color:#dfe7f0}
#trial-bt-list .bt-n{font:italic 800 2.55rem/1 var(--display);letter-spacing:.01em;display:flex;align-items:baseline;gap:.7rem}
#trial-bt-list .bt-n em{font:italic 800 2.05rem/1 var(--display);color:var(--behind);text-transform:none}
#trial-bt-list .bt-slots{display:flex;align-items:center;gap:.5rem}
#trial-bt-list .bt-slot{position:relative;width:8.2rem;height:3.9rem;display:grid;place-items:center}
#trial-bt-list .bt-row:focus .bt-slot.sel::after{content:"";position:absolute;left:1.2rem;right:1.2rem;bottom:-.15rem;height:.3rem;background:#fff}
#trial-bt-list .bt-row:focus .bt-slot:not(.sel){opacity:.55}
#trial .bt-cap{display:grid;place-items:center;min-width:3.5rem;height:3.5rem;padding:0 .8rem;background:#e6edf5;color:var(--ink);font:800 2.3rem/1 var(--display);font-style:normal;letter-spacing:.02em;white-space:nowrap;
 clip-path:polygon(0 0,100% 0,100% calc(100% - .7rem),calc(100% - .7rem) 100%,0 100%)}
#trial .bt-cap.wide{font-size:1.9rem}
#trial .bt-none{font:italic 800 2.4rem/1 var(--display);color:#6d7f94;font-style:normal}
#trial-bt-list .bt-ask{font:italic 900 2.5rem/1 var(--display);color:#fff;letter-spacing:.02em;padding:.55rem 1.2rem;box-shadow:inset 0 0 0 .2rem #fff;animation:bt-pulse 1s ease-in-out infinite}
#trial-bt-list .bt-row.hearing{background:linear-gradient(100deg,#ffffff1f,#ffffff08)}
#trial-bt-list .bt-row.off{opacity:.5}
#trial-bt-list .bt-val{display:flex;align-items:center;gap:.6rem;font:italic 800 2.7rem/1 var(--display);color:#fff}
#trial-bt-list .bt-val b{min-width:10rem;text-align:center;font:inherit}
#trial-bt-list .bt-val small{font:600 2.1rem/1 var(--display);color:#9fb0c3;text-transform:none}
#trial-bt-list .bt-ar{width:2.6rem;height:2.6rem;display:grid;place-items:center;font-style:normal;color:#fff;visibility:hidden}
#trial-bt-list .bt-row:focus .bt-ar{visibility:visible}
#trial-bt-list .bt-ar svg{width:1.7rem;height:1.7rem;fill:currentColor}
#trial #trial-bt-list .bt-row:focus,#trial #trial-bt-device:focus,#trial #trial-bt-acts .item:focus{background:var(--selection);color:#fff;clip-path:none;border-radius:1.8rem;
 box-shadow:inset 0 .13rem .09rem #fff9,inset 0 -.1rem .1rem #d3f1ff66}
#trial-bt-acts{position:absolute;left:0;top:58rem;display:flex;gap:.4rem}
#trial #trial-bt-acts .item{height:4.6rem;padding:0 2.6rem 0 4.2rem;gap:1.2rem;font:italic 800 2.5rem/1 var(--display);color:#e3edf8;background:none}
#trial #trial-bt-acts .item .ic{font-size:2.3rem}
#trial #trial-bt-acts .item :is(.key,.cap){background:var(--ink);color:#fff}
#trial-bt-stage{position:absolute;left:48rem;top:12rem;width:69rem;height:45rem;
 background:linear-gradient(155deg,#5e8bb426,#0a142290 42%,#080f1c88 88%,#1d334c50);box-shadow:inset 0 1px #d3ecff70;
 clip-path:polygon(0 0,100% 0,calc(100% - 2.4rem) 100%,0 100%)}
#trial-bt-stage.hear::after{content:"";position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 .22rem #ffffffb0;animation:bt-pulse 1s ease-in-out infinite}
#trial-bt-stage .bt-draw{position:absolute;left:2.6rem;top:2.6rem;width:63.5rem;height:auto}
#trial-bt-stage .bt-draw{top:4.4rem}
#trial-bt-stage[data-device=keys] .bt-draw{top:3.4rem}
#trial .bt-draw text{font-family:var(--display);font-style:italic;font-weight:800;fill:#eef3f8}
#trial .bt-draw .k{cursor:default}
#trial .bt-draw .k rect{fill:#ffffff0b;stroke:#c1e0ff30;stroke-width:.3}
#trial .bt-draw .k .l{fill:#8fa2b7;font-style:normal;font-weight:700}
#trial .bt-draw .k.res rect{fill:none;stroke-dasharray:1.2 .9}
#trial .bt-draw .k.fixed rect{fill:#ffffff17;stroke:#c1e0ff40}
#trial .bt-draw .k.fixed .l{fill:#c9d5e2}
#trial .bt-draw .k :is(.t){font-weight:800}
#trial .bt-draw .k:is(.fixed,.res) .t{fill:#8a9db2;font-weight:600;font-style:normal}
#trial .bt-draw .k.bound{cursor:pointer}
#trial .bt-draw .k.bound rect{fill:#e8eff6;stroke:#fff}
#trial .bt-draw .k.bound :is(.l,.t){fill:#0c1015}
#trial .bt-draw .k.sel rect{fill:var(--accent)}
#trial .bt-draw .k.sel :is(.l,.t){fill:#fff}
#trial .bt-draw .k.slot rect{stroke:#fff;stroke-width:1}
#trial .bt-draw .k.hear rect{stroke:#fff;stroke-width:1.1;animation:bt-pulse .9s ease-in-out infinite}
#trial .bt-draw .flash rect,#trial .bt-draw .flash.btn{animation:bt-flash .7s ease-out}
@keyframes bt-pulse{50%{opacity:.35}}
@keyframes bt-flash{from{fill:#fff}}
#trial .bt-draw .body{fill:url(#bt-body);stroke:#b6cbe066;stroke-width:.6}
#trial .bt-draw .pad-part{fill:#141c28;stroke:#a8bbd0aa;stroke-width:.55}
#trial .bt-draw .btn{fill:#1b2431;stroke:#c2d2e3;stroke-width:.6;cursor:pointer}
#trial .bt-draw .btn.res{stroke:#7f93aa}
#trial .bt-draw .btn.sel{fill:var(--accent);stroke:#fff}
#trial .bt-draw .leg{fill:#fff;font-family:var(--face);font-style:normal;font-weight:800}
#trial .bt-draw .legs{fill:none;stroke:#fff;stroke-width:.9}
#trial .bt-draw .lead{fill:none;stroke:#c1e0ff60;stroke-width:.45}
#trial .bt-draw .lead.fixed{stroke:#c1e0ff2c}
#trial .bt-draw .lead.sel{stroke:var(--accent);stroke-width:.9}
#trial .bt-draw .dot{fill:#d8e6f4}
#trial .bt-draw .dot.fixed{fill:#6f8399}
#trial .bt-draw .dot.sel{fill:var(--accent)}
#trial .bt-draw .co{cursor:pointer}
#trial .bt-draw .co.fixed{fill:#8a9db2;font-weight:600;font-style:normal;cursor:default}
#trial .bt-draw .co.sel{fill:#fff;font-weight:900}
#trial .bt-draw .ring{fill:none;stroke:#fff;stroke-width:1.1;animation:bt-pulse .9s ease-in-out infinite}
#trial .bt-draw .rim{fill:none;stroke:#1c2532;stroke-width:11}
#trial .bt-draw .rim-edge{fill:none;stroke:#b6cbe088;stroke-width:.6}
#trial .bt-draw .spoke,#trial .bt-draw .hub{fill:#273242;stroke:#b6cbe066;stroke-width:.5}
#trial .bt-draw .mark{fill:#fff}
#trial .bt-draw .off :is(.rim,.spoke,.hub,.mark){opacity:.4}
#trial .bt-draw .well{fill:#ffffff0c;stroke:#c1e0ff40;stroke-width:.4}
#trial .bt-draw .fill{fill:#e8eff6}
#trial .bt-draw .dz{stroke:#ffb547;stroke-width:.7}
#trial .bt-draw .axis{stroke:#c1e0ff30;stroke-width:.4;fill:none}
#trial .bt-draw .lock{stroke:#c1e0ff55;stroke-width:.45;stroke-dasharray:1.5 1.2}
#trial .bt-draw .curve{fill:none;stroke:#fff;stroke-width:1.2}
#trial .bt-draw .now{fill:var(--accent);stroke:#fff;stroke-width:.6}
#trial .bt-draw .q{fill:#8a9db2;font-weight:600;font-style:normal}
#trial .bt-draw .step{fill:#7d90a6}
#trial .bt-draw .step.on{fill:#fff;font-weight:900}
#trial .bt-draw .step.done{fill:#b7c6d6}
#trial .bt-draw .pbar{fill:#ffffff18}
#trial .bt-draw .pfill{fill:#fff}
#trial-bt-fixed{position:absolute;left:2.6rem;top:29rem;display:flex;align-items:center;gap:3rem;font:600 2.15rem/1 var(--display);color:#9fb0c3;letter-spacing:.02em}
#trial-bt-fixed>span{display:flex;align-items:center;gap:.8rem}
#trial-bt-fixed .bt-cap{background:#ffffff22;color:#dbe5ef;min-width:3rem;height:3rem;font-size:1.9rem}
#trial-bt-fixed .bt-cap.on{background:#e6edf5;color:var(--ink)}
#trial-bt-fixed .bt-cap.sel{background:var(--accent);color:#fff}
#trial-bt-fixed .ic{font-size:2.6rem;color:#c9d5e2}
#trial-bt-fixed b{color:#fff;font:italic 800 2.15rem/1 var(--display)}
#trial-bt-status{position:absolute;left:2.6rem;bottom:2.3rem;right:5rem;height:3.6rem;display:flex;align-items:center;gap:1.1rem;font:italic 800 2.45rem/1 var(--display);color:#fff;white-space:nowrap}
#trial-bt-status:empty{display:none}
#trial-bt-status::before{content:"";flex:none;width:.6rem;height:2.8rem;background:#fff;transform:skewX(-10deg)}
#trial-bt-status.bad::before{background:var(--behind)}
#trial-bt-status.quiet{color:#c3d0de;font-weight:600;font-style:normal}
#trial-bt-status.quiet::before{background:#8a9db2}
#trial-bt-status .bt-tag{font-weight:900;margin-right:.6rem}
#trial-bt-status .bt-pair{display:flex;align-items:center;gap:.7rem;margin-right:1.6rem}
#trial-bt-status .bt-cap{height:3.2rem;min-width:3.2rem}
#trial .bt-chip{display:grid;place-items:center;min-width:4.4rem;height:3.2rem;padding:0 .8rem;background:#e6edf5;color:var(--ink);font:800 1.95rem/1 var(--face);font-style:normal;letter-spacing:-.01em;border-radius:.6rem}
#trial .bt-chip.trig{border-radius:1.6rem 1.6rem .5rem .5rem}
#trial .bt-chip.stick{min-width:3.6rem;width:3.6rem;height:3.6rem;padding:0;font-size:1.6rem;border-radius:50%;box-shadow:inset 0 0 0 .35rem #9fb0c3}
#trial-bt-status .bt-chip{height:3rem}
#trial .bt-pill{display:grid;place-items:center;min-width:3rem;height:2.7rem;padding:0 .8rem;border-radius:1.35rem;background:#d8e3ef;color:var(--ink);font:800 1.7rem/1 var(--face);font-style:normal;letter-spacing:0}
#trial-bt-list .key[data-button]{width:3.6rem;height:3.6rem}
@media(prefers-reduced-motion:reduce){#trial #trial-buttons *,#trial #trial-buttons{animation:none!important}}
html[data-motion] #trial #trial-buttons .bt-ask{box-shadow:inset 0 0 0 .2rem #fff;outline:.2rem dashed #fff;outline-offset:.35rem}
`;

export function installControls(trial){
  const root=document.getElementById('trial');
  if(!root||!trial?.addScreen)return;
  if(!document.getElementById('trial-bt-css')){const s=document.createElement('style');s.id='trial-bt-css';s.textContent=css;document.head.append(s);}
  const screen=document.createElement('div');
  screen.className='screen dark';screen.id='trial-buttons';
  screen.innerHTML=`<div class="headbar"><span class="blk">${icon('controls')}</span><h2>Controls</h2></div>
<button class="item" id="trial-bt-device" aria-label="Device"><span data-dev="keys">${icon('keys')}Keyboard</span><span data-dev="pad">${icon('controls')}Controller</span><span data-dev="wheel">${icon('wheel')}Wheel</span></button>
<div id="trial-bt-list" class="sheet"></div>
<div id="trial-bt-acts" class="sheet"><button class="item" id="trial-bt-reset"></button><button class="item" id="trial-bt-back">${pb(btnK('B'),capK('Esc'),'Back')}</button></div>
<div id="trial-bt-stage" aria-hidden="false"><div id="trial-bt-draw"></div><div id="trial-bt-fixed"></div><div id="trial-bt-status" aria-live="polite"></div></div>`;
  const $=id=>screen.querySelector('#trial-bt-'+id);
  const tabs=$('device'),list=$('list'),acts=$('acts'),stage=$('stage'),drawBox=$('draw'),fixedBox=$('fixed'),status=$('status'),resetBtn=$('reset');

  let device='keys',listen=null,cal=null,undo=null,message=null,waitRelease=false,running=false;
  let padId='',legendKey='',candidateKey='',flash=null,lastDown=[];
  const live={};
  const recoverCost=()=>(trial.game?.drive?.world?.recoverHits??20)*RULES.penalty;
  const legends=()=>{const p=connectedPad();if(p?.id)padId=p.id;return padLabels(padId,trial.settings?.padLabels??'auto');};
  const stickPedals=()=>trial.settings?.pedals==='stick';
  const focused=()=>{const a=document.activeElement;return screen.contains(a)?a.closest('.item'):null;};
  const rowOf=id=>list.querySelector(`[data-id="${id}"]`);
  const selected=()=>{const r=focused();return r?.dataset.id?{id:r.dataset.id,slot:+(r.dataset.slot||0)}:null;};
  const allPads=()=>{try{return [...(navigator.getGamepads?.()??[])].filter(g=>g?.connected);}catch{return [];}};
  const isDown=(p,i)=>i===6||i===7?(p.buttons[i]?.value??0)>.5:!!p.buttons[i]?.pressed;
  const anyDown=p=>!!p&&[...p.buttons].some((b,i)=>i===6||i===7?(b?.value??0)>.2:b?.pressed);

  // ---- Chips: a key cap or the pad's own button, for the list and the messages ----
  const keyCap=code=>{const n=keyName(code);return `<i class="bt-cap${n.length>2?' wide':''}">${esc(n)}</i>`;};
  function padChip(i,L=legends()){
    if(i==null||i<0)return '<i class="bt-none">—</i>';
    if(i<4)return btnK('ABXY'[i]);
    if(i<8)return `<i class="bt-chip${i>5?' trig':''}">${esc(L[['LB','RB','LT','RT'][i-4]])}</i>`;
    if(i===10||i===11)return `<i class="bt-chip stick">${esc(buttonName(i,L))}</i>`;
    return `<i class="bt-chip">${esc(buttonName(i,L))}</i>`;
  }

  // ---- The list: the focus path ----
  function build(){
    const keepRow=!!focused()?.closest('#trial-bt-list');
    stage.dataset.device=device;
    for(const s of tabs.children)s.classList.toggle('on',s.dataset.dev===device);
    tabs.setAttribute('aria-label','Device: '+{keys:'Keyboard',pad:'Controller',wheel:'Wheel'}[device]);
    const cost=recoverCost();
    const name=a=>`<span class="bt-n">${a.label}${a.id==='recover'?`<em>+${cost} s</em>`:''}</span>`;
    if(device==='keys')list.innerHTML=ACTIONS.map(a=>`<button class="item bt-row" id="trial-bt-${a.id}" data-id="${a.id}" data-slot="0">${name(a)}<span class="bt-slots"><span class="bt-slot" data-slot="0"></span><span class="bt-slot" data-slot="1"></span></span></button>`).join('');
    else if(device==='pad')list.innerHTML=ACTIONS.filter(a=>a.pad!=null).map(a=>`<button class="item bt-row" id="trial-bt-${a.id}" data-id="${a.id}">${name(a)}<span class="bt-slots"><span class="bt-slot" data-slot="0"></span></span></button>`).join('');
    else{
      const arrows=d=>`<i class="bt-ar" data-d="${d}"><svg viewBox="0 0 24 24"><path d="${d<0?'M16.5 2.5 5.5 12l11 9.5z':'M7.5 2.5 18.5 12l-11 9.5z'}"/></svg></i>`;
      list.innerHTML=`<button class="item bt-row" id="trial-bt-calibrate"><span class="bt-n"></span><span class="bt-val"><small></small></span></button>`+
        WHEEL_ROWS.map(([k,l])=>`<button class="item bt-row" id="trial-bt-w-${k}" data-opt="${k}"><span class="bt-n">${l}</span><span class="bt-val">${arrows(-1)}<b></b>${arrows(1)}</span></button>`).join('');
    }
    undo=null;
    paint();renderStage();
    trial.labelButtons(list);
    if(keepRow||!focused())list.querySelector('.item:not([hidden])')?.focus({preventScroll:true});
    trial.refocus();
  }
  function paint(){
    const L=legends();
    if(device==='wheel'){
      const p=wheel.profile,c=wheelCandidates(),w=p&&c.find(g=>g.id===p.id);
      const row=$('calibrate');
      row.querySelector('.bt-n').textContent=cal?`Calibrating ${CAL_STEPS.findIndex(s=>s[0]===cal.m.state.step)+1} / 4`:w?'Recalibrate':'Calibrate';
      row.querySelector('small').textContent=c[0]?shortId((w??c[0]).id):p?shortId(p.id)+' · not connected':'No wheel';
      row.classList.toggle('off',!c.length&&!cal);
      row.classList.toggle('hearing',!!cal);
      for(const [k] of WHEEL_ROWS){const r=$('w-'+k);r.hidden=!p;if(p)r.querySelector('b').textContent=wheelValue(k,p[k]);}
    }else for(const row of list.querySelectorAll('.bt-row[data-id]')){
      const id=row.dataset.id,hearing=listen&&!waitRelease&&listen.id===id;
      row.classList.toggle('hearing',!!hearing);
      const slots=[...row.querySelectorAll('.bt-slot')];
      if(device==='keys'){
        const keys=bindings.keys[id];
        slots.forEach((s,i)=>{
          s.classList.toggle('sel',+row.dataset.slot===i);
          s.hidden=hearing&&listen.slot!==i;
          s.style.width=hearing?'16.9rem':'';
          s.innerHTML=hearing&&listen.slot===i?'<span class="bt-ask">Press a key</span>':keys[i]?keyCap(keys[i]):'<i class="bt-none">—</i>';
        });
        row.setAttribute('aria-label',`${label(id)}: ${keys.filter(Boolean).map(keyName).join(', ')||'no key'}`);
      }else{
        const s=slots[0],stick=stickPedals()&&(id==='gas'||id==='brake');
        s.style.width=hearing?'16.9rem':'';
        s.innerHTML=hearing?'<span class="bt-ask">Press a button</span>':stick?`<i class="bt-chip">L stick ${id==='gas'?'↑':'↓'}</i>`:padChip(bindings.pad[id],L);
        row.classList.toggle('off',stick);
        row.setAttribute('aria-label',`${label(id)}: ${stick?'left stick':buttonName(bindings.pad[id],L)}`);
      }
    }
    trial.labelButtons(list);
    const isUndo=undo?.device===device;
    resetBtn.innerHTML=`${icon(isUndo?'undo':'reset')}<span>${isUndo?'Undo':'Defaults'}</span>`;
    resetBtn.setAttribute('aria-label',isUndo?'Undo restoring defaults':'Restore defaults');
  }

  // ---- The drawing ----
  function renderStage(){
    const L=legends();
    stage.classList.toggle('hear',!!(listen&&!waitRelease));
    drawBox.innerHTML=device==='keys'?keyboardSvg():device==='pad'?padSvg(L):wheelSvg();
    for(const k of ['rim','angle','gas','brake','dot','progress','hint'])live[k]=drawBox.querySelector('#bt-'+k);
    renderFixed();renderStatus();
  }
  function keyboardSvg(){
    const U=10,H=11,sel=selected(),used=new Map();
    for(const a of ACTIONS)bindings.keys[a.id].forEach((c,i)=>{if(c)used.set(c,{id:a.id,slot:i});});
    let out='';
    BOARD.forEach((row,r)=>{
      let x=0;
      for(const [code,w=1,gap=0] of row){
        x+=gap;
        const X=x*U+.45,Y=r*H+.45,W=w*U-.9,Hh=H-.9,b=used.get(code),f=FIXED[code],res=RESERVED_KEYS.includes(code);
        const cls=['k',b?'bound':f?'fixed':res?'res':''];
        if(b&&sel&&b.id===sel.id){cls.push('sel');if(b.slot===sel.slot&&device==='keys')cls.push('slot');}
        if(b&&listen&&!waitRelease&&listen.id===b.id&&listen.slot===b.slot)cls.push('hear');
        if(flash?.codes?.has(code))cls.push('flash');
        const name=DRAWN[code]??keyName(code),word=b?(w>=2?label(b.id):SHORT[b.id]??label(b.id)):f?f[0]:'';
        out+=`<g class="${cls.join(' ')}" data-code="${code}"${b?` data-act="${b.id}" data-slot="${b.slot}"`:''}><rect x="${X}" y="${Y}" width="${W}" height="${Hh}" rx="1.3"/>`+
          (name?`<text class="l" x="${X+1.5}" y="${Y+4.4}" font-size="3.7"${fit(name,3.7,W-3)}>${esc(name)}</text>`:'')+
          (word?`<text class="t" x="${X+1.5}" y="${Y+Hh-1.8}" font-size="2.9"${fit(word.toUpperCase(),2.9,W-3)}>${esc(word.toUpperCase())}</text>`:'')+'</g>';
        x+=w;
      }
    });
    return `<svg class="bt-draw" viewBox="0 0 155 55" aria-hidden="true">${out}</svg>`;
  }
  function padSvg(L){
    const kind=layoutKind(L),P=padMap(kind),at=P.at,sel=selected();
    const selB=sel?bindings.pad[sel.id]:null,hearB=listen&&!waitRelease?bindings.pad[listen.id]:null;
    const bound=new Map();for(const a of ACTIONS){const b=bindings.pad[a.id];if(b!=null&&b>=0)bound.set(b,a.id);}
    const cls=i=>['btn',i===selB&&sel?'sel':'',RESERVED_BUTTONS.includes(i)?'res':'',flash?.buttons?.has(i)?'flash':''].join(' ');
    const data=i=>bound.has(i)?` data-act="${bound.get(i)}"`:'';
    let parts=`<defs><linearGradient id="bt-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34465a"/><stop offset=".5" stop-color="#1a2533"/><stop offset="1" stop-color="#0d141e"/></linearGradient></defs>`;
    // Shoulders first, under the body.
    const trig=(i,x)=>`<path class="${cls(i)}"${data(i)} d="M${x} 34C${x+1} 25 ${x+6} 21 ${x+13} 21C${x+20} 21 ${x+25} 25 ${x+26} 34Z"/><text class="leg" x="${x+13}" y="31" font-size="5" text-anchor="middle">${esc(L[i===6?'LT':'RT'])}</text>`;
    parts+=trig(6,102)+trig(7,192);
    parts+=`<rect class="${cls(4)}"${data(4)} x="96" y="33" width="31" height="6" rx="3"/><rect class="${cls(5)}"${data(5)} x="193" y="33" width="31" height="6" rx="3"/>`;
    parts+=`<path class="body" d="${BODY}"/>`;
    parts+=`<text class="leg" x="111.5" y="37.6" font-size="4.2" text-anchor="middle">${esc(L.LB)}</text><text class="leg" x="208.5" y="37.6" font-size="4.2" text-anchor="middle">${esc(L.RB)}</text>`;
    if(kind==='ps')parts+=`<rect class="pad-part" x="139" y="38" width="42" height="26" rx="3"/>`;
    const under=parts;parts='';
    // Sticks, d-pad, the small centre buttons, the faces.
    const stick=(i,[x,y])=>`<circle class="pad-part" cx="${x}" cy="${y}" r="11.5"/><circle class="${cls(i)}"${data(i)} cx="${x}" cy="${y}" r="7.6"/><circle cx="${x}" cy="${y}" r="5" fill="none" stroke="#ffffff30" stroke-width=".5"/>`;
    parts+=stick(10,P.ls)+stick(11,P.rs);
    const [dx,dy]=P.dp;
    parts+=`<circle class="pad-part" cx="${dx}" cy="${dy}" r="11"/>`+[[12,0,-1],[13,0,1],[14,-1,0],[15,1,0]].map(([i,ax,ay])=>
      `<rect class="${cls(i)}" x="${dx-2.8+ax*5.3}" y="${dy-2.8+ay*5.3}" width="5.6" height="5.6" rx=".6"/>`).join('')+`<rect x="${dx-2.8}" y="${dy-2.8}" width="5.6" height="5.6" fill="#1b2431"/>`;
    const small=(i,[x,y])=>`<rect class="${cls(i)}" x="${x-4}" y="${y-2.4}" width="8" height="4.8" rx="2.4"/>`;
    parts+=small(8,P.view)+small(9,P.start)+`<circle class="${cls(16)}" cx="${P.home[0]}" cy="${P.home[1]}" r="${kind==='ps'?3.6:4.6}"/>`;
    for(let i=0;i<4;i++){
      const [x,y]=at[i],k='ABXY'[i];
      parts+=`<circle class="${cls(i)}"${data(i)} cx="${x}" cy="${y}" r="4.9"/>`;
      if(kind==='ps'){
        const s=2;
        parts+=[`<path class="legs" d="M${x-s} ${y-s}L${x+s} ${y+s}M${x+s} ${y-s}L${x-s} ${y+s}"/>`,`<circle class="legs" cx="${x}" cy="${y}" r="${s}"/>`,
          `<rect class="legs" x="${x-s+.2}" y="${y-s+.2}" width="${2*s-.4}" height="${2*s-.4}"/>`,`<path class="legs" d="M${x} ${y-s-.3}L${x+s+.2} ${y+s-.5}H${x-s-.2}Z"/>`][i];
      }else if(kind==='generic')parts+=[[0,1],[1,0],[-1,0],[0,-1]].map(([ox,oy],j)=>`<circle cx="${x+ox*2}" cy="${y+oy*2}" r=".85" fill="${i===j?'#fff':'#ffffff55'}"/>`).join('');
      else parts+=`<text class="leg" x="${x}" y="${y+1.75}" font-size="5" text-anchor="middle">${esc(L[k])}</text>`;
    }
    // Callouts: bound actions in white, the game's own in grey, the focused one in the accent.
    const R={0:5.4,1:5.4,2:5.4,3:5.4,8:4.2,9:4.2,10:8,11:8,12:3,13:3,14:3,15:3};
    const edge=b=>{
      if(b===4)return [97,36];if(b===5)return [223,36];if(b===6)return [105,28];if(b===7)return [215,28];
      const [x,y]=at[b];return [x+(x<160?-1:1)*(R[b]??0),y];
    };
    const items=[];
    for(const a of ACTIONS){
      const b=bindings.pad[a.id];
      if(b==null||b<0||stickPedals()&&(a.id==='gas'||a.id==='brake'))continue;
      items.push({at:edge(b),text:a.label,id:a.id,b});
    }
    const [lx,ly]=P.ls,[rx,ry]=P.rs;
    items.push({at:[lx-9,ly-6],text:stickPedals()?'Steer · Gas · Brake':'Steer',fixed:true},{at:[rx+9,ry-6],text:'Look',fixed:true});
    for(const [b,t] of Object.entries(PAD_FIXED))if(+b<14)items.push({at:edge(+b),text:t,fixed:true,b:+b});
    let leads='',texts='',dots='';
    for(const side of ['left','right']){
      const mine=items.filter(it=>side==='left'?it.at[0]<160:it.at[0]>=160).sort((a,b)=>a.at[1]-b.at[1]||(side==='left'?a.at[0]-b.at[0]:b.at[0]-a.at[0]));
      const gap=10.5,top=12,bottom=146;
      const ys=[];mine.forEach((it,i)=>ys.push(Math.max(it.at[1],i?ys[i-1]+gap:top)));
      for(let i=ys.length-1;i>=0;i--)ys[i]=Math.min(ys[i],bottom-(ys.length-1-i)*gap);
      mine.forEach((it,i)=>{
        const y=ys[i],x=side==='left'?64:256,on=sel&&it.id===sel.id,c=it.fixed?'fixed':on?'sel':'';
        leads+=`<path class="lead ${c}" d="M${it.at[0]} ${it.at[1]}L${side==='left'?x+4:x-4} ${y-1.6}H${side==='left'?x+1.5:x-1.5}"/>`;
        dots+=`<circle class="dot ${c}" cx="${it.at[0]}" cy="${it.at[1]}" r="${on?1.6:1.1}"/>`;
        texts+=`<text class="co ${c}"${it.id?` data-act="${it.id}"`:''} x="${x}" y="${y+1}" font-size="7.4" text-anchor="${side==='left'?'end':'start'}">${esc(it.text.toUpperCase())}</text>`;
      });
    }
    let ring='';
    if(hearB!=null&&hearB>=0){const [x,y]=at[hearB];ring=`<circle class="ring" cx="${x}" cy="${y}" r="${hearB>=10&&hearB<=11?10.5:hearB>=4&&hearB<=7?9:7}"/>`;}
    return `<svg class="bt-draw" viewBox="0 0 320 150" aria-hidden="true">${under}${leads}${parts}${dots}${ring}${texts}</svg>`;
  }
  function wheelSvg(){
    const p=wheel.profile,c=wheelCandidates(),connected=c.length>0||!!cal;
    const rim=`<circle r="52" class="rim"/><circle r="57.5" class="rim-edge"/><circle r="46.5" class="rim-edge"/>`+
      `<path class="spoke" d="M-47 -5L-15 -7V7L-47 9Z"/><path class="spoke" d="M47 -5L15 -7V7L47 9Z"/><path class="spoke" d="M-7 15H7L9 47H-9Z"/><circle class="hub" r="16"/>`+
      `<rect class="mark" x="-2.6" y="-57.4" width="5.2" height="11"/>`;
    let out=`<g transform="translate(76 70)" class="${connected?'':'off'}"><g id="bt-rim">${rim}</g></g><text id="bt-angle" x="76" y="146" font-size="8" text-anchor="middle">${connected?'0°':'—'}</text>`;
    const pedal=(id,x,word,dead)=>`<rect class="well" x="${x}" y="28" width="18" height="92"/><rect id="bt-${id}" class="fill" x="${x}" y="120" width="18" height="0"/>`+
      (dead?`<path class="dz" d="M${x} ${120-dead*92}h18"/>`:'')+`<text x="${x+9}" y="132" font-size="6.6" text-anchor="middle">${word}</text>`;
    out+=pedal('gas',156,'GAS',p?.pedalDead)+pedal('brake',184,'BRAKE',p?.pedalDead);
    if(cal){
      const at=CAL_STEPS.findIndex(s=>s[0]===cal.m.state.step);
      CAL_STEPS.forEach(([k,t],i)=>{
        const y=34+i*24,c=i<at?'done':i===at?'on':'';
        out+=`<text class="step ${c}" x="218" y="${y}" font-size="${i===at?8.4:7.4}">${i<at?'✓':i+1}  ${esc(t.toUpperCase())}</text>`;
        if(i===at)out+=`<rect class="pbar" x="218" y="${y+4}" width="92" height="2.6"/><rect id="bt-progress" class="pfill" x="218" y="${y+4}" width="0" height="2.6"/><text id="bt-hint" class="q" x="310" y="${y+14}" font-size="6.2" text-anchor="end"></text>`;
      });
    }else{
      // The steering response: wheel angle across, the game's steering up.
      const o=p??WHEEL_DEFAULTS,x0=226,x1=312,y0=112,y1=30,cx=(x0+x1)/2,cy=(y0+y1)/2;
      const fake={steer:{centre:0,left:-1,right:1},rotation:o.rotation,range:o.range,linearity:o.linearity,steerDead:o.steerDead};
      const pts=[];for(let i=0;i<=80;i++){const f=-1+i/40;pts.push(`${(cx+f*(x1-x0)/2).toFixed(2)},${(cy-steerFrom(f,fake)*(y0-y1)/2).toFixed(2)}`);}
      const lock=Math.min(1,o.range/o.rotation)*(x1-x0)/2;
      out+=`<rect class="well" x="${x0}" y="${y1}" width="${x1-x0}" height="${y0-y1}"/><path class="axis" d="M${x0} ${cy}H${x1}M${cx} ${y1}V${y0}"/>`+
        (lock<(x1-x0)/2-.5?`<path class="lock" d="M${cx-lock} ${y1}V${y0}M${cx+lock} ${y1}V${y0}"/>`:'')+
        `<polyline class="curve" points="${pts.join(' ')}"/><circle id="bt-dot" class="now" cx="${cx}" cy="${cy}" r="2.6"${p&&connected?'':' visibility="hidden"'}/>`+
        `<text class="q" x="${x0}" y="${y0+10}" font-size="6.2">−${o.rotation/2}°</text><text class="q" x="${x1}" y="${y0+10}" font-size="6.2" text-anchor="end">${o.rotation/2}°</text>`+
        `<text class="q" x="${cx}" y="${y0+20}" font-size="6.2" text-anchor="middle">${o.range}° = FULL LOCK</text>`;
    }
    return `<svg class="bt-draw" viewBox="0 0 320 150" aria-hidden="true">${out}</svg>`;
  }
  function renderFixed(){
    if(device!=='keys'){fixedBox.innerHTML='';return;}
    const extra=[];
    const sel=selected();
    for(const a of ACTIONS)for(const c of bindings.keys[a.id])if(c&&!ON_BOARD.has(c))extra.push(`<span>${keyCap(c).replace('bt-cap',sel?.id===a.id?'bt-cap sel':'bt-cap on')}<b>${esc(SHORT[a.id]??a.label)}</b></span>`);
    fixedBox.innerHTML=`<span><i class="bt-cap">Esc</i>Pause</span><span><i class="bt-cap">Enter</i>Select</span><span>${icon('mouse')}Look</span>`+extra.join('');
  }
  function renderStatus(){
    let html='',tone='';
    if(message){html=message.html;tone=message.tone;}
    else if(device==='wheel'&&!cal&&!wheelCandidates().length&&!wheel.profile){html='Connect a wheel or pedals, then press a pedal';tone='quiet';}
    if(status.dataset.html!==html||status.className!==tone){status.dataset.html=html;status.className=tone;status.innerHTML=html;trial.labelButtons(status);}
  }
  function say(html,tone='',ms=3600){message={html,tone,until:performance.now()+ms};renderStatus();}

  // ---- Rebinding ----
  function startListen(id,slot){
    if(device==='pad'){
      if(stickPedals()&&(id==='gas'||id==='brake')){say('Gas and brake are on the left stick · Settings › Controls','bad');return;}
      const p=connectedPad();
      if(!p){say('Connect a controller and press a button','bad');return;}
      listen={kind:'button',id,slot:0,held:new Set([...p.buttons.keys()].filter(i=>isDown(p,i)))};
    }else listen={kind:'key',id,slot};
    waitRelease=false;message=null;
    trial.setCapture(onKey);
    paint();renderStage();trial.refocus();
  }
  // Leave listening. After a pad press, the menu waits for the button's release.
  function stopListen(viaPad=false){
    listen=null;
    if(viaPad)waitRelease=true;else trial.setCapture(null);
    paint();renderStage();trial.refocus();
  }
  function commit(){saveBindings(bindings);rebuild(bindings);trial.relabel();}
  function onKey(e){
    if(cal){
      if(!e.repeat&&e.code==='Escape')cancelCal();
      else if(!e.repeat&&(e.code==='Enter'||e.code==='NumpadEnter')&&cal.m.state.step==='centre')cal.stepAt=-1e9;
      return true;
    }
    if(!listen||waitRelease)return false;
    if(['F5','F11','F12','MetaLeft','MetaRight'].includes(e.code))return false;
    if(e.repeat)return true;
    if(e.code==='Escape'){stopListen();return true;}
    if(listen.kind==='button')return true;
    if(e.code==='Delete'){
      const {id,slot}=listen;
      if(!bindings.keys[id][slot])stopListen();
      else if(clearKey(bindings,id,slot)){commit();stopListen();say(`<span class="bt-pair">${esc(label(id))} ${keysHtml(id)}</span>`);}
      else say(`<span>${esc(label(id))} keeps one key</span>`,'bad');
      return true;
    }
    bindKey(listen.id,listen.slot,e.code);
    return true;
  }
  const keysHtml=id=>bindings.keys[id].filter(Boolean).map(keyCap).join('')||'<i class="bt-none">—</i>';
  function bindKey(id,slot,code){
    if(!code)return;
    const f=FIXED[code];
    if(f||RESERVED_KEYS.includes(code)){say(`${keyCap(code)}<span>is ${esc(f?.[1]??'kept for the menus')}</span>`,'bad');return;}
    const before=ACTIONS.map(a=>[...bindings.keys[a.id]]);
    const r=assignKey(bindings,id,slot,code);
    if(!r.ok){say(`${keyCap(code)}<span>can't be used</span>`,'bad');return;}
    // Every action keeps at least one key: a swap that would strand one is undone.
    const bare=ACTIONS.find(a=>!bindings.keys[a.id].some(Boolean));
    if(bare){ACTIONS.forEach((a,i)=>{bindings.keys[a.id]=before[i];});say(`${keyCap(code)}<span>is ${esc(bare.label)}'s only key</span>`,'bad');return;}
    commit();
    flash={codes:new Set([code,r.swapped?.code].filter(Boolean)),buttons:new Set()};
    stopListen();
    if(r.swapped)say(`<span class="bt-tag">Swapped</span><span class="bt-pair">${esc(label(id))} ${keysHtml(id)}</span><span class="bt-pair">${esc(label(r.swapped.id))} ${keysHtml(r.swapped.id)}</span>`);
  }
  function bindButton(id,b){
    const L=legends(),r=assignButton(bindings,id,b);
    if(!r.ok){say(`${padChip(b,L)}<span>can't be used</span>`,'bad');return false;}
    commit();
    flash={codes:new Set(),buttons:new Set([b,r.swapped?.button].filter(v=>v!=null))};
    stopListen(true);
    if(r.swapped)say(`<span class="bt-tag">Swapped</span><span class="bt-pair">${esc(label(id))} ${padChip(b,L)}</span><span class="bt-pair">${esc(label(r.swapped.id))} ${padChip(r.swapped.button,L)}</span>`);
    return true;
  }

  // ---- Defaults, with undo ----
  const snapshot=()=>device==='keys'?JSON.stringify(bindings.keys):device==='pad'?JSON.stringify(bindings.pad):JSON.stringify(Object.fromEntries(WHEEL_ROWS.map(([k])=>[k,wheel.profile?.[k]])));
  function apply(json){
    const v=JSON.parse(json);
    if(device==='keys'){for(const a of ACTIONS)bindings.keys[a.id]=[...v[a.id]];commit();}
    else if(device==='pad'){Object.assign(bindings.pad,v);commit();}
    else if(wheel.profile){Object.assign(wheel.profile,v);saveWheel(wheel.profile);}
  }
  function restore(){
    if(listen||cal)return;
    if(undo?.device===device){apply(undo.json);undo=null;say('<span>Back as you had it</span>');}
    else{
      if(device==='wheel'&&!wheel.profile){say('<span>Calibrate a wheel first</span>','bad');return;}
      const json=snapshot(),d=defaultBindings();
      const def=device==='keys'?JSON.stringify(d.keys):device==='pad'?JSON.stringify(d.pad):JSON.stringify(Object.fromEntries(WHEEL_ROWS.map(([k])=>[k,WHEEL_DEFAULTS[k]])));
      if(json===def){say('<span>Already the defaults</span>','quiet');return;}
      apply(def);undo={device,json,until:performance.now()+9000};
      say('<span class="bt-tag">Defaults</span><span>restored</span>');
    }
    paint();renderStage();
  }

  // ---- Wheel ----
  function startCal(){
    const c=wheelCandidates(),p=wheel.profile;
    const pad=(p&&c.find(g=>g.id===p.id))??c[0];
    if(!pad){say('Connect a wheel or pedals, then press a pedal','bad');return;}
    cal={m:calibrate(pad),id:pad.id,stepAt:performance.now(),readyAt:null,base:null,max:0};
    message=null;trial.setCapture(onKey);
    paint();renderStage();trial.refocus();
  }
  function endCal(){cal=null;trial.setCapture(null);paint();renderStage();trial.refocus();}
  function cancelCal(){endCal();}
  function wheelTick(now){
    const pads=allPads();
    const key=wheelCandidates().map(g=>g.id).join('|');
    if(key!==candidateKey){candidateKey=key;if(!cal){paint();renderStage();}}
    if(cal){
      const pad=pads.find(g=>g.id===cal.id);
      if(!pad){endCal();say('Wheel disconnected','bad');return;}
      const m=cal.m,st=m.state;
      m.feed(pad);
      const a=Array.from(pad.axes,v=>Number.isFinite(v)?v:0);
      let progress=st.progress,angle=0,gas=0,brake=0;
      if(st.step==='centre'){progress=Math.min(1,(now-cal.stepAt)/2000);if(progress>=1)advance(now,a);}
      else{
        const skip=st.step==='steer'?[]:[st.steer?.axis];
        let best=-1,dev=0;
        a.forEach((v,i)=>{const d=Math.abs(v-cal.base[i]);if(!skip.includes(i)&&d>dev){dev=d;best=i;}});
        if(st.step==='steer')angle=best<0?0:(a[best]-cal.base[best])*WHEEL_DEFAULTS.rotation/2;
        else{cal.max=Math.max(cal.max,dev);const v=dev/Math.max(1,cal.max);if(st.step==='gas')gas=v;else brake=v;}
        // Enough travel, then back to rest: a step never ends with a pedal still down,
        // which would hand the next step the same axis.
        const done=m.ready(),back=dev<.12;
        if(live.hint)live.hint.textContent=done&&!back?(st.step==='steer'?'Centre the wheel':'Let go'):'';
        if(done&&back){cal.readyAt??=now;if(now-cal.readyAt>300)advance(now,a);}
        else cal.readyAt=null;
      }
      if(!cal)return;
      if(live.progress)live.progress.setAttribute('width',(92*progress).toFixed(1));
      show(angle,gas,brake,null);
      return;
    }
    const p=wheel.profile,pad=p&&pads.find(g=>g.id===p.id);
    if(pad){
      const r=readWheel(pad,p),v=pad.axes[p.steer.axis],{centre,left,right}=p.steer,x=(Number.isFinite(v)?v:centre)-centre;
      const f=x>=0?x/((right-centre)||1):x/((centre-left)||1);
      show(f*p.rotation/2,r.gas,r.brake,{f:Math.max(-1,Math.min(1,f)),s:r.steer});
    }
  }
  function advance(now,axes){
    const m=cal.m;
    m.next();
    cal.stepAt=now;cal.readyAt=null;cal.max=0;
    if(m.state.step==='steer')cal.base=axes.slice();
    if(m.state.step==='done'){
      const fresh=m.profile(),old=wheel.profile;
      if(old?.id===fresh.id)for(const [k] of WHEEL_ROWS)fresh[k]=old[k];
      wheel.profile=fresh;saveWheel(fresh);
      endCal();
      say('<span class="bt-tag">Wheel</span><span>calibrated</span>');
      return;
    }
    paint();renderStage();
  }
  function show(angle,gas,brake,dot){
    live.rim?.setAttribute('transform',`rotate(${angle.toFixed(1)})`);
    if(live.angle)live.angle.textContent=`${angle<-.5?'−':''}${Math.abs(Math.round(angle))}°`;
    for(const [el,v] of [[live.gas,gas],[live.brake,brake]])if(el){const h=92*Math.max(0,Math.min(1,v));el.setAttribute('y',(120-h).toFixed(1));el.setAttribute('height',h.toFixed(1));}
    if(live.dot&&dot){live.dot.setAttribute('cx',(269+dot.f*43).toFixed(2));live.dot.setAttribute('cy',(71-dot.s*41).toFixed(2));live.dot.setAttribute('visibility','visible');}
  }
  function stepOpt(k,d){
    const p=wheel.profile;if(!p||cal)return;
    const values=WHEEL_OPTIONS[k],i=values.indexOf(p[k]);
    const next=values[Math.max(0,Math.min(values.length-1,(i<0?values.indexOf(WHEEL_DEFAULTS[k]):i)+d))];
    if(next===p[k])return;
    p[k]=next;saveWheel(p);
    paint();renderStage();
  }

  // ---- Device ----
  const ORDER=['keys','pad','wheel'];
  function setDevice(d){
    if(d===device||listen||cal)return;
    device=d;message=null;flash=null;build();
  }

  // ---- The pad, read every frame while the screen is open ----
  function padTick(){
    if(!document.hasFocus())return;
    const p=connectedPad();
    const down=p?[...p.buttons.keys()].map(i=>isDown(p,i)):[];
    const edge=i=>down[i]&&!lastDown[i];
    if(waitRelease){if(!anyDown(p)){waitRelease=false;if(!listen&&!cal)trial.setCapture(null);}}
    else if(listen?.kind==='button'){
      if(!p){listen=null;trial.setCapture(null);say('Controller disconnected','bad');paint();renderStage();trial.refocus();}
      else{
        const released=i=>i===6||i===7?(p.buttons[i]?.value??0)<.2:!p.buttons[i]?.pressed;
        for(const i of [...listen.held])if(released(i))listen.held.delete(i);
        for(let i=0;i<down.length;i++){
          if(!down[i]||listen.held.has(i))continue;
          listen.held.add(i);
          if(i===9||i===1){stopListen(true);break;}
          if(RESERVED_BUTTONS.includes(i)){say(`${padChip(i)}<span>is ${esc(PAD_FIXED[i]??'kept for the menus')}</span>`,'bad');continue;}
          bindButton(listen.id,i);break;
        }
      }
    }else if(p&&(listen||cal)){
      // Start or B leaves listening for a key, or a calibration.
      if(edge(9)||edge(1)){if(cal){cancelCal();trial.setCapture(onKey);waitRelease=true;}else stopListen(true);}
      else if(cal&&edge(0)&&cal.m.state.step==='centre')cal.stepAt=-1e9;
    }else if(p&&!listen&&!cal&&focused()){
      if(edge(4))setDevice(ORDER[(ORDER.indexOf(device)+2)%3]);
      else if(edge(5))setDevice(ORDER[(ORDER.indexOf(device)+1)%3]);
    }
    lastDown=down;
  }
  function frame(now){
    if(screen.hidden){
      running=false;
      if(listen||cal||waitRelease)trial.setCapture(null);
      listen=cal=null;waitRelease=false;undo=null;message=null;flash=null;
      return;
    }
    requestAnimationFrame(frame);
    padTick();
    // A controller plugged in or the labels setting changed: redraw the legends.
    const L=legends(),lk=JSON.stringify(L)+stickPedals();
    if(lk!==legendKey){legendKey=lk;if(device==='pad'&&!listen){paint();renderStage();}}
    if(device==='wheel')wheelTick(now);
    if(message&&now>message.until){message=null;renderStatus();}
    if(undo&&now>undo.until){undo=null;paint();}
    if(flash&&!flash.at)flash.at=now;else if(flash&&now-flash.at>800)flash=null;
  }

  // ---- Pointer, focus and host hooks ----
  screen.addEventListener('pointerdown',e=>{
    if(cal&&!e.target.closest('#trial-bt-calibrate')){cancelCal();return;}
    if(listen&&!waitRelease&&e.target.closest('.bt-row')!==rowOf(listen.id))stopListen();
  },true);
  list.addEventListener('click',e=>{
    const row=e.target.closest('.bt-row');
    if(!row||listen||cal||waitRelease)return;
    if(row.dataset.opt){const d=e.target.closest('[data-d]');stepOpt(row.dataset.opt,d?+d.dataset.d:1);return;}
    if(row.id==='trial-bt-calibrate'){startCal();return;}
    const slot=e.target.closest('.bt-slot');
    if(slot&&device==='keys')row.dataset.slot=slot.dataset.slot;
    startListen(row.dataset.id,+(row.dataset.slot||0));
  });
  tabs.addEventListener('click',e=>{
    const s=e.target.closest('[data-dev]');
    setDevice(s?s.dataset.dev:ORDER[(ORDER.indexOf(device)+1)%3]);
  });
  // Pointing at a key or a callout on the drawing selects that action.
  stage.addEventListener('click',e=>{
    const t=e.target.closest('[data-act]');
    if(!t||listen||cal)return;
    const row=rowOf(t.dataset.act);if(!row)return;
    if(t.dataset.slot!=null)row.dataset.slot=t.dataset.slot;
    row.focus({preventScroll:true});paint();renderStage();
  });
  resetBtn.addEventListener('click',restore);
  $('back').addEventListener('click',()=>{if(!listen&&!cal)trial.back();});
  screen.addEventListener('focusin',()=>{if(!listen&&!cal){paint();renderStage();}});

  function horizontal(x,repeating,item){
    if(listen||cal||!item)return;
    if(item===tabs){if(!repeating)setDevice(ORDER[Math.max(0,Math.min(2,ORDER.indexOf(device)+x))]);return;}
    if(item.dataset.opt){stepOpt(item.dataset.opt,x);return;}
    if(item.dataset.id&&device==='keys'){const s=x<0?0:1;if(+item.dataset.slot!==s){item.dataset.slot=s;paint();renderStage();}return;}
    if(item.parentElement===acts&&!repeating)(x<0?item.previousElementSibling:item.nextElementSibling)?.focus({preventScroll:true});
  }
  function prompt(item){
    const L=legends(),nav=pb(dpad('v'),capK('↑ ↓'),'Navigate'),back=pb(btnK('B'),capK('Esc'),'Back');
    const cancel=pb(pill(L.Start),capK('Esc'),'Cancel');
    if(cal)return cancel+(cal.m.state.step==='centre'?pb(btnK('A'),capK('Enter'),'Skip'):'');
    if(listen&&!waitRelease)return cancel+(listen.kind==='key'&&bindings.keys[listen.id][listen.slot]?kbOnly(capK('Del'),'Clear'):'');
    const dev=pb(pill(L.LB)+pill(L.RB),capK('← →'),'Device');
    if(item===tabs)return dev+nav+back;
    if(item?.dataset.opt)return pb(dpad('h'),capK('← →'),'Change')+nav+back;
    if(item?.id==='trial-bt-calibrate')return pb(btnK('A'),capK('Enter'),'Calibrate')+nav+back;
    if(item?.dataset.id)return pb(btnK('A'),capK('Enter'),'Change')+(device==='keys'?pb(dpad('h'),capK('← →'),'Key'):`<span class="gp">${pb(pill(L.LB)+pill(L.RB),'','Device')}</span>`)+back;
    return pb(btnK('A'),capK('Enter'),'Select')+nav+back;
  }

  trial.addScreen(NAME,screen,{horizontal,prompt});
  trial.game.openControls=()=>{
    if(!running)device=root.dataset.input==='pad'&&connectedPad()?'pad':'keys';
    build();
    trial.openScreen(NAME,list.querySelector('.item')?.id);
    paint();renderStage();
    if(!running){running=true;lastDown=[];requestAnimationFrame(frame);}
  };
}
