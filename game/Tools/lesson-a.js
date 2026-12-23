// The first drive teaches by doing. A new player gets small pictures of the
// controls in hand over the normal run, from the count on: no words, no pause,
// nothing to dismiss.
//   gas, steer, brake   the one to try next moves; each goes once it is used
//   restart             after those, at the latest 17 s into the run
// What a player has used is stored per device and never shown again. A picture
// ignored in two runs counts as known. Settings can bring them all back.
//
//   keys   the four driving keys as they lie on the keyboard (the player's own)
//   pad    the stick and the triggers (or the player's own buttons)
//   touch  a thumb on the real control; for restart, Pause and what it holds
//
// frame() only adds up numbers; the page is touched when a picture changes.
import {buttonName} from './gamepad.js';
import {uiIcon} from './ui-icons.js';

const KEY='vouliagmeni.lesson.v1',OLD='vouliagmeni.intro.v1';
const DRIVE=['gas','steer','brake'],ALL=[...DRIVE,'restart'];
const NAME={gas:'Accelerate',steer:'Steer',brake:'Brake',restart:'Restart'};
const DRIVE_FOR=16,RESTART_FOR=6,GAP=.6; // seconds of running
const NEED={gas:.4,steer:.3,brake:.2};   // seconds of use

const css=`
#first-drive{--fd-l:var(--t-f3,2.2rem);--fd-s:var(--t-f5,1.5rem);--fd-tx:var(--t-tx,#f4f4f6);--fd-dim:var(--t-tx2,rgba(255,255,255,.68));position:fixed;inset:0;z-index:5;pointer-events:none;color:var(--fd-tx);font:700 var(--fd-l)/1 var(--t-ui)}
#first-drive[hidden],body:not([data-view=drive]) #first-drive,body:not(:is([data-trial=countdown],[data-trial=running])) #first-drive{display:none}
#first-drive .say{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
#first-drive .row{position:absolute;left:50%;bottom:var(--t-s5);transform:translateX(-50%);display:flex;align-items:center;gap:var(--t-s4)}
body[data-camera=chase] #first-drive .row{left:calc(50% - 5rem)}
/* Clear of the Recover prompt, which stands on the same foot. */
#first-drive.up .row{transform:translate(-50%,-6.4rem)}
#first-drive .keys{display:grid;grid-template-columns:repeat(3,auto);gap:var(--t-s1)}
#first-drive [data-c]{transition:opacity .25s}
#first-drive [data-c].used{opacity:0}
#first-drive .cap,#first-drive .btn{box-sizing:border-box;display:grid;place-items:center;min-width:4.6rem;height:4.6rem;padding:0 var(--t-s2);border-radius:var(--t-r);background:var(--t-hud);box-shadow:var(--t-kb);color:var(--fd-tx);font:700 var(--fd-l)/1 var(--t-ui);text-transform:uppercase}
#first-drive .long{font-size:var(--fd-s)}
#first-drive .next .cap,#first-drive .next .btn{background:var(--fd-tx);color:#0d0e11;box-shadow:none}
#first-drive .pair{display:flex;align-items:center;gap:var(--t-s2);height:6.2rem;padding:0 var(--t-s3) 0 var(--t-s2);border-radius:var(--t-r);background:var(--t-hud)}
#first-drive .pair .ic{width:3rem;height:3rem;color:var(--fd-tx)}
#first-drive .btn{border-radius:50%;padding:0;background:var(--t-kbg)}
#first-drive .btn.trig{border-radius:1.8rem 1.8rem var(--t-r) var(--t-r)}
#first-drive .btn.wide{border-radius:2.3rem;padding:0 var(--t-s3)}
#first-drive .stick{display:flex;align-items:center;gap:var(--t-s1)}
#first-drive .stick .ic{width:1.8rem;height:1.8rem}
#first-drive .stick.tall{flex-direction:column;gap:0}
#first-drive .stick.tall .ic{rotate:90deg;width:1.4rem;height:1.4rem}
#first-drive .stick.tall .btn{min-width:3rem;height:3rem;font-size:var(--fd-s)}
/* Touch: a thumb reaching in from the lower corner, its tip on the control. */
#first-drive .thumb{position:absolute;width:0;height:0}
#first-drive .thumb svg{position:absolute;left:-30px;top:-22px;width:60px;height:300px;transform-origin:30px 22px;transform:rotate(28deg)}
#first-drive .thumb.right svg{transform:rotate(-28deg)}
/* Its tip under the knob, whose arrows stay in sight. */
#first-drive .thumb.slide svg{top:6px}
#first-drive .chip{position:absolute;display:flex;align-items:center;gap:8px;height:44px;padding:0 12px;border-radius:var(--t-r);background:var(--t-hud)}
#first-drive .chip .ic{width:22px;height:22px}
#first-drive .chip .ic.then{width:14px;height:14px;color:var(--fd-dim)}
@media(prefers-reduced-motion:no-preference){
 #first-drive .row,#first-drive .chip,#first-drive .thumb{animation:fd-in .2s ease-out both}
 #first-drive .next :is(.cap,.btn){animation:fd-press 1.1s ease-in-out infinite}
 #first-drive .next.b .cap{animation-delay:.55s}
 #first-drive .next .stick .btn{animation-name:fd-tilt}
 #first-drive .thumb i{position:absolute;animation:fd-press 1.1s ease-in-out infinite}
 #first-drive .thumb.slide i{animation:fd-slide 1.8s ease-in-out infinite}
}
@keyframes fd-in{from{opacity:0}}
@keyframes fd-press{0%,45%,100%{transform:none}65%,80%{transform:translateY(.4rem)}}
@keyframes fd-tilt{0%,50%,100%{transform:none}25%{transform:translateX(-.4rem)}75%{transform:translateX(.4rem)}}
@keyframes fd-slide{0%,50%,100%{transform:none}25%{transform:translateX(-26px)}75%{transform:translateX(26px)}}
`;

const THUMB='<svg viewBox="0 0 60 300" aria-hidden="true"><path fill="#fff" d="M9 300V29a21 21 0 0 1 42 0v271z"/><path fill="none" stroke="#0d0e11" stroke-width="2" d="M19 33v-6a11 11 0 0 1 22 0v6z"/></svg>';
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');

// host: touch, store, enabled (false in automated browsers), device() 'keys' |
// 'pad' | 'touch', labels(), stick() (gas and brake on the left stick),
// keys(id) printed names, button(id) pad index.
export function createLesson(host){
  let box=null,row=null,say=null;
  let live=false,ran=false,device='',phase='',todo=[],clock=0,phaseFor=0,held={},up=false,arrows=false,look=null,due=false;

  // ---- What the player knows: {keys:['gas',...], missed:{keys:1}}; '1' (the
  // old lesson) or a finished run from before this file means everything.
  let memory=null;
  function known(){
    if(memory)return memory;
    memory={};
    try{
      const raw=host.store?.getItem(KEY);
      if(raw==='1'||!raw&&host.store?.getItem(OLD))memory={all:true};
      else if(raw){const m=JSON.parse(raw);if(m&&typeof m==='object')memory=m;}
    }catch{}
    return memory;
  }
  const save=()=>{try{host.store?.setItem(KEY,JSON.stringify(memory));}catch{}};
  const knows=c=>{const m=known();return !!m.all||Array.isArray(m[device])&&m[device].includes(c);};
  function learn(c){
    if(knows(c))return;
    const m=known();(Array.isArray(m[device])?m[device]:m[device]=[]).push(c);save();
  }

  // ---- Pictures --------------------------------------------------------------
  const keyOf=id=>{const k=host.keys(id)??[];return (arrows&&k[1]?k[1]:k[0])??'';};
  const cap=n=>`<span class="cap${n.length>2?' long':''}">${esc(n)}</span>`;
  const mark=c=>`data-c="${c}"`;
  function keysArt(){
    const at=(id,c,col,line,cls='')=>`<span ${mark(c)} class="${cls}" style="grid-area:${line}/${col}">${cap(keyOf(id))}</span>`;
    const has=c=>todo.includes(c);
    return `<div class="keys">${has('gas')?at('gas','gas',2,1):''}${has('steer')?at('left','steer',1,2)+at('right','steer',3,2,'b'):''}${has('brake')?at('brake','brake',2,2):''}</div>`;
  }
  function padButton(id){
    const i=host.button(id),n=buttonName(i,host.labels())??'';
    return `<span class="btn${i===6||i===7?' trig':n.length>2?' wide long':''}">${esc(n)}</span>`;
  }
  const stick=tall=>`<span class="stick${tall?' tall':''}">${uiIcon('left')}<span class="btn">L</span>${uiIcon('right')}</span>`;
  function padArt(){
    // In the order of the hands: the stick, then the left and the right trigger.
    return ['steer','brake','gas'].filter(c=>todo.includes(c)).map(c=>
      `<span ${mark(c)} class="pair">${c==='steer'?stick(false):(host.stick()?stick(true):padButton(c))+uiIcon(c)}</span>`).join('');
  }
  const touchEl=c=>{
    const q=s=>{const e=document.querySelector('#touch-drive '+s);return e&&e.getClientRects().length?e:null;};
    if(c==='steer')return q('.arrows [data-control=ArrowRight]')??q('[data-control=steer]');
    if(c==='gas')return q('[data-control=ArrowUp]');
    if(c==='brake')return q('[data-control=ArrowDown]');
    return q('[data-control=restart]')??q('[data-control=pause]');
  };
  function touchArt(){
    // Two thumbs, two controls: steer and gas first, the brake when the gas is known.
    const show=phase==='restart'?['restart']:todo.filter(c=>c!=='brake'||!todo.includes('gas')||held.gas>=NEED.gas);
    return show.map(c=>{
      const e=touchEl(c);if(!e)return '';
      const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(c!=='restart')return `<span ${mark(c)} class="thumb${c==='steer'&&!e.matches('.arrows *')?' slide':''}${x>innerWidth/2?' right':''}" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px"><i>${THUMB}</i></span>`;
      const direct=e.dataset.control==='restart',side=x>innerWidth/2?`right:${(innerWidth-r.right).toFixed(0)}px`:`left:${r.x.toFixed(0)}px`;
      return `<span ${mark(c)} class="chip" style="${side};top:${(r.bottom+8).toFixed(0)}px">${direct?'':uiIcon('pause')+uiIcon('right','ic then')}${uiIcon('restart')}</span>`;
    }).join('');
  }
  function words(){
    const names=phase==='restart'?['restart']:todo;
    const by=c=>device==='touch'?'':device==='pad'?(c==='steer'?'left stick':host.stick()&&c!=='restart'?'left stick':buttonName(host.button(c),host.labels())??'')
      :c==='steer'?keyOf('left')+' '+keyOf('right'):keyOf(c);
    return names.map(c=>c==='restart'&&device==='touch'?'Restart: Pause, then Restart':`${NAME[c]} ${by(c)}`.trim()).join('. ');
  }
  function draw(){
    if(!box){
      box=document.createElement('div');box.id='first-drive';
      box.innerHTML=`<style>${css}</style><div class="say" role="status"></div>`;
      say=box.querySelector('.say');document.body.append(box);
    }
    row?.remove();
    row=document.createElement('div');row.setAttribute('aria-hidden','true');
    if(device==='touch')row.innerHTML=touchArt();
    else{
      row.className='row';
      row.innerHTML=phase==='restart'?`<span ${mark('restart')} class="pair">${device==='pad'?padButton('restart'):cap(keyOf('restart'))}${uiIcon('restart')}</span>`
        :device==='pad'?padArt():keysArt();
    }
    box.append(row);box.hidden=false;box.classList.toggle('up',up);
    say.textContent=words();
    look=host.labels();
    point();
  }
  // The control to try next stands out; the used ones are gone.
  function point(){
    if(!row)return;
    const next=phase==='restart'?'restart':todo.find(c=>!(held[c]>=NEED[c]));
    for(const e of row.querySelectorAll('[data-c]')){
      const c=e.dataset.c;
      e.classList.toggle('next',c===next);
      e.classList.toggle('used',phase==='drive'&&held[c]>=NEED[c]);
    }
  }
  function clear(){row?.remove();row=null;if(box)box.hidden=true;}

  // ---- The run ---------------------------------------------------------------
  function begin(){
    device=host.device();held={gas:0,steer:0,brake:0};clock=phaseFor=0;
    todo=DRIVE.filter(c=>!knows(c));
    phase=todo.length?'drive':knows('restart')?'':'wait';
    live=!!phase;
    host.root.toggleAttribute('data-lesson',live);
    clear();due=phase==='drive'; // drawn in the first frame, when the controls on the glass stand
  }
  function drove(){ // the driving pictures are over
    const m=known();
    if(todo.length){ // ignored: once more in the next run, then never
      const missed=(m.missed??={});missed[device]=(missed[device]??0)+1;
      if(missed[device]>1)m[device]=[...new Set([...(m[device]??[]),...DRIVE])];
      save();
    }
    phase=knows('restart')?'':'wait';phaseFor=0;clear();
    if(!phase)end();
  }
  function end(){live=false;phase='';host.root.removeAttribute('data-lesson');clear();}
  function onKey(e){
    const a=e.code.startsWith('Arrow'),w=/^Key[WASD]$/.test(e.code);
    if(!a&&!w||a===arrows)return;
    arrows=a;if(live&&device==='keys'&&row&&phase==='drive')draw();
  }
  if(!host.touch)addEventListener('keydown',onKey,true);
  if(host.touch)addEventListener('resize',()=>{if(live&&row)draw();});

  return {
    // Every start and restart of a run.
    start(){
      if(!host.enabled)return;
      // Restarting a run under way is knowing how to.
      if(ran){device=host.device();learn('restart');}
      ran=false;begin();
    },
    // Settings: all pictures once more, over the run in progress if there is one.
    again(){memory={};save();host.enabled=true;ran=false;begin();},
    // The run was left for the menu.
    stop(){ran=false;end();},
    frame(dt,state,trouble,c){
      if(state==='running')ran=true;
      if(!live||state==='paused')return;
      if(host.device()!==device)begin();
      else if(row&&device==='pad'&&host.labels()!==look)draw();
      if(due){due=false;draw();}
      if(trouble!==up){up=trouble;box?.classList.toggle('up',up);}
      if(state!=='running')return;
      clock+=dt;
      if(phase==='drive'){
        const on={gas:c.throttle>.1,steer:Math.abs(c.steer||0)>.12||!!c.keySteer,brake:c.brake>.1};
        let change=false;
        for(const k of todo){
          if(!on[k]||held[k]>=NEED[k])continue;
          held[k]+=dt;
          if(held[k]>=NEED[k]){change=true;learn(k);}
        }
        const left=todo.filter(k=>held[k]<NEED[k]);
        if(change){
          // The thumb for the brake comes when the gas is known.
          if(device==='touch'&&left.length){todo=left;draw();}else point();
        }
        // Without the gas nothing starts, so its picture waits for it.
        if(!left.length||clock>DRIVE_FOR&&!left.includes('gas')){
          phaseFor+=dt;
          if(phaseFor>.3||left.length){todo=left;drove();}
        }
      }else if(phase==='wait'){
        if((phaseFor+=dt)>GAP){phase='restart';phaseFor=0;draw();}
      }else if(phase==='restart'&&(phaseFor+=dt)>RESTART_FOR){learn('restart');end();}
    },
  };
}
