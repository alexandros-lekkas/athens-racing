// Settings › Controls › Buttons, build a (feel lane hill climb, round 1): one table.
// Every driving action is a row with Key 1, Key 2 and Button cells. Pick a
// cell and it listens in place; Esc, B or Start cancel. A key or button that
// another action used swaps with it, and both rows say so for a moment. The
// keys and buttons nobody can rebind sit in a quiet strip under the table.
// The wheel and pedals are a second screen, reached from the Wheel plate at
// the foot, with the calibration as a third.
//
// No physical wheel or pedals have been tested. Calibration, the live
// readouts and the wheel settings were tried only with synthetic Gamepad API
// devices (Tests/feel-shots.mjs, scenario ctla).
//
// The run rules note of the old key list (hit +0.5 s, the fee limit) is left
// out here: it is a rule of the run, not a control. The two keys that cost
// time say so beside themselves (Recover in the table, Tow in the strip).
import {ACTIONS,bindings,assignKey,assignButton,clearKey,defaultBindings,saveBindings,rebuild,keyName,RESERVED_KEYS} from './bindings.js';
import {connectedPad,padLabels,buttonName} from './gamepad.js';
import {calibrate,steerFrom,readWheel,WHEEL_OPTIONS,WHEEL_DEFAULTS,saveWheel,wheel,wheelCandidates} from './wheel.js';
import {RULES} from './settings.js';

// Keys and buttons that keep their own job, with the job named when refused.
const FIXED_KEYS={Escape:'Pause',Enter:'Select',NumpadEnter:'Select',Tab:'Menus',KeyM:'Sound',KeyL:'Time of day',KeyH:'Main beam',
  KeyT:'Tow',KeyG:'Selector',KeyV:'DSC',KeyX:'Drive mode',KeyI:'Centre screen',KeyP:'Photo',F5:'Browser',F11:'Browser',F12:'Browser',
  MetaLeft:'System',MetaRight:'System'};
const FIXED_BUTTONS={1:'Back',8:'Selector',9:'Pause',12:'Drive mode',13:'DSC',14:'Menus',15:'Menus',16:'System'};
const LISTEN_MS=7000,TAG_MS=2600;

const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const LINE='fill="none" stroke="currentColor"';
const ICONS={
  keyboard:`<rect x="1.5" y="5" width="21" height="14" ${LINE} stroke-width="2"/><path d="M5 9h2m2 0h2m2 0h2m2 0h2M5 12h2m2 0h2m2 0h2m2 0h2M8 15h8" stroke="currentColor" stroke-width="2"/>`,
  controls:`<path d="M6 5H18L22.5 17 20 20 15.5 15H8.5L4 20 1.5 17Z M6 10H10M8 8V12" ${LINE} stroke-width="2.5"/><circle cx="15.5" cy="10" r="1.9"/>`,
  wheel:`<circle cx="12" cy="12" r="9.6" ${LINE} stroke-width="2.6"/><path d="M2.6 10.6 9 10h6l6.4.6v2.6L15 13.6H9l-6.4-.4zM10.6 14h2.8l-.4 8h-2z"/><circle cx="12" cy="12.2" r="2.9"/>`,
  reset:`<path d="M12.5 4.6a7.7 7.7 0 1 0 7.2 10.2" ${LINE} stroke-width="3"/><path d="M11.6 0 18.6 4.6l-7 4.6z"/>`,
  swap:`<path d="M3 8h15M14 3.5 18.5 8 14 12.5M21 16H6M10 11.5 5.5 16l4.5 4.5" ${LINE} stroke-width="2.4"/>`,
  no:`<circle cx="12" cy="12" r="9" ${LINE} stroke-width="2.6"/><path d="M5.6 18.4 18.4 5.6" ${LINE} stroke-width="2.6"/>`,
  mouse:`<rect x="6" y="2" width="12" height="20" rx="6" ${LINE} stroke-width="2.2"/><path d="M12 5.5v4" stroke="currentColor" stroke-width="2.2"/>`,
  left:'<path d="M16.5 2.5 5.5 12l11 9.5z"/>',
  right:'<path d="M7.5 2.5 18.5 12l-11 9.5z"/>',
  check:`<path d="M3 12.5l6 6L21 6" ${LINE} stroke-width="3.2"/>`,
};
const icon=n=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const head=(art,title)=>`<div class="headbar"><span class="blk">${icon(art)}</span><h2>${title}</h2></div>`;
// The prompt bar's vocabulary, as Tools/trial.js draws it.
const dpad=axis=>`<svg class="dpad" viewBox="0 0 28 28" aria-hidden="true"><g transform="rotate(${axis==='v'?90:0} 14 14)">
<path fill="${axis==='all'?'white':'#697b92'}" d="M9 0H19V28H9Z"/><path fill="white" d="M0 7H28V21H0Z"/><path fill="#0c1015" d="M1 14l11-6v12zm26 0-11-6v12z"/>${axis==='all'?'<path fill="#0c1015" d="M14 1 8 12h12zm0 26-6-11h12z"/>':''}</g></svg>`;
const btn=k=>`<i class="key" data-button="${k}" data-k="${k}"></i>`,cap=k=>`<i class="cap" data-k="${k}"></i>`;
const pb=(pad,keys,word)=>`<span class="pb"><span class="gp">${pad}</span><span class="kb">${keys}</span>${word}</span>`;
const kbOnly=(keys,word)=>`<span class="kb"><span class="pb">${keys}${word}</span></span>`;
const NAV=pb(dpad('all'),cap('↑ ↓ ← →'),'Navigate'),NAV_V=pb(dpad('v'),cap('↑ ↓'),'Navigate');
const backPb=word=>`<span class="pb"><span class="gp">${btn('B')}</span><span class="kb">${cap('Esc')}</span>${word}</span>`;

// A key as a key cap; a pad button as the pad draws it, with its own legend.
const keyCap=code=>{const n=keyName(code);return `<i class="ca-cap${n.length>4?' long':''}">${esc(n)}</i>`;};
const NONE='<i class="ca-none">—</i>';
function padGlyph(i,labels){
  if(i==null||i<0)return NONE;
  if(i<4){const k='ABXY'[i];return `<i class="key" data-button="${k}" data-k="${esc(labels[k])}"></i>`;}
  const name=esc(buttonName(i,labels));
  if(i===4||i===5)return `<i class="ca-bump ${i===4?'l':'r'}">${name}</i>`;
  if(i===6||i===7)return `<i class="ca-trig ${i===6?'l':'r'}">${name}</i>`;
  if(i===10||i===11)return `<i class="ca-stick">${name}</i>`;
  return `<i class="ca-pill">${name}</i>`;
}
const stick=(side,dir='')=>`<i class="ca-stick">${side}</i>${dir?`<span class="ca-dir">${dir}</span>`:''}`;

// The wheel drawn from above with its top marker, two pedal bars, and the
// steering response: wheel angle across, steering out up.
const RIM=`<figure class="cw-wheel"><svg class="cw-rim" viewBox="-50 -50 100 100" aria-hidden="true"><g class="rot">
<circle r="43" fill="none" stroke="#e5edf6" stroke-width="7"/>
<path d="M-40-4.5-12-6.5H12L40-4.5V4.5L12 7.5H-12L-40 4.5Z" fill="#8a9bb0"/><path d="M-6.5 9H6.5L4.5 40H-4.5Z" fill="#8a9bb0"/>
<circle r="12.5" fill="#1b2836" stroke="#e5edf6" stroke-width="3"/><rect x="-2.6" y="-50" width="5.2" height="9" style="fill:var(--accent)"/>
</g></svg><figcaption class="cw-ang">0°</figcaption></figure>`;
const ped=(id,label)=>`<span class="cw-ped ${id}"><i><b></b><u></u></i>${label}</span>`;
const PEDS=`<div class="cw-peds">${ped('gas','Gas')}${ped('brake','Brake')}</div>`;
const GX=n=>130+n*118,GY=s=>72-s*60;
const GRAPH=`<svg class="cw-graph" viewBox="0 0 260 150" aria-hidden="true">
<rect class="dead" x="130" y="8" width="0" height="128"/>
<path class="grid" d="M12 72H248M130 8V136"/><path class="lock" d=""/>
<path class="curve" d=""/><circle class="dot" r="6" cx="130" cy="72"/>
<text class="lo" x="12" y="148">−450°</text><text x="130" y="148" text-anchor="middle">0°</text><text class="hi" x="248" y="148" text-anchor="end">+450°</text>
<text x="252" y="${GY(1)+4}">1</text><text x="252" y="${GY(-1)+4}">−1</text></svg>`;
const OPTIONS=[['rotation','Rotation'],['range','Steering range'],['linearity','Linearity'],['steerDead','Steering dead zone'],['pedalDead','Pedal dead zone']];
const optionText=(k,v)=>k==='rotation'||k==='range'?v+'°':k==='linearity'?(v===1?'Linear':v.toFixed(2).replace(/0$/,'')):Math.round(v*100)+'%';
const STEPS=[['centre','Centre','Hands off, pedals up'],['steer','Lock to lock','Turn the wheel lock to lock'],
  ['gas','Gas','Press the gas fully, then let go'],['brake','Brake','Press the brake fully, then let go']];
const shortId=id=>{const s=id.replace(/\s*\(.*$/,'').trim()||id;return s.length>40?s.slice(0,39)+'…':s;};

export function installControls(trial){
  // Phones have no Buttons entry and no rebinding: keep the old screen there.
  if(typeof document==='undefined'||document.documentElement.hasAttribute('data-touch'))return;
  const root=document.getElementById('trial');
  const style=document.createElement('style');
  style.textContent=CSS;document.head.append(style);
  const sound=n=>{try{trial.game?.ambience?.ui?.(n);}catch{}};
  const cost=(trial.game?.drive?.world?.recoverHits??20)*RULES.penalty;
  const actionLabel=id=>ACTIONS.find(a=>a.id===id)?.label??id;
  let padId='',labels=padLabels('',trial.settings.padLabels),col=0,listen=null,armedAt=0,raf=0,last=0,sig='',wheelSig='',savedAt=0,cal=null;

  // ---- The table ---------------------------------------------------------------------
  const main=document.createElement('div');
  main.className='screen dark ca-screen';main.id='trial-ca';
  main.innerHTML=`${head('controls','Buttons')}
<div class="ca-table" role="grid" aria-label="Driving controls">
 <div class="ca-head" aria-hidden="true"><span></span><span class="ca-colh" data-cols="01">${icon('keyboard')}Keys</span><span class="ca-colh" data-cols="2">${icon('controls')}Pad</span></div>
 ${ACTIONS.map(a=>`<div class="ca-row" data-id="${a.id}" role="row"><span class="ca-name" role="rowheader">${a.label}${a.id==='recover'?`<em>+${cost} s</em>`:''}</span>${
   [0,1,2].map(c=>`<button class="ca-cell" id="trial-ca-${a.id}-${c}" data-col="${c}" role="gridcell"></button>`).join('')}<span class="ca-tag" aria-live="polite"></span></div>`).join('')}
</div>
<div class="ca-fixed"><div class="kb"><div class="ca-fx">${[['Esc','Pause'],['Enter','Select'],['M','Sound'],['L','Time of day'],['H','Main beam'],['T',`Tow <em>+${cost} s</em>`],
  ['G','Selector'],['V','DSC'],['X','Drive mode'],['I','Centre screen'],['P','Photo']].map(([k,v])=>`<span class="ca-fxi"><i class="ca-cap">${k}</i>${v}</span>`).join('')
  }<span class="ca-fxi">${icon('mouse')}Look</span></div></div><div class="gp"><div class="ca-fx" id="trial-ca-fxpad"></div></div></div>
<div class="ca-foot"><button class="item ca-plate" id="trial-ca-wheelplate">${icon('wheel')}<span>Wheel</span><em></em></button><button class="item ca-plate" id="trial-ca-reset">${icon('reset')}<span>Defaults</span></button><button class="item ca-plate" id="trial-ca-back">${backPb('Back')}</button></div>`;
  const table=main.querySelector('.ca-table'),resetBtn=main.querySelector('#trial-ca-reset');
  const cellOf=(id,c)=>main.querySelector(`#trial-ca-${id}-${c}`);
  const rowOf=id=>main.querySelector(`.ca-row[data-id=${id}]`);
  const onStick=id=>id==='left'||id==='right'||trial.settings.pedals==='stick'&&(id==='gas'||id==='brake');

  function setCol(c){
    col=c;
    for(const cell of main.querySelectorAll('.ca-cell'))cell.classList.toggle('item',+cell.dataset.col===c);
    for(const h of main.querySelectorAll('.ca-colh'))h.classList.toggle('on',h.dataset.cols.includes(String(c)));
  }
  function renderCells(){
    for(const a of ACTIONS)for(const c of [0,1,2]){
      const cell=cellOf(a.id,c);
      if(listen?.cell===cell)continue;
      let html,label;
      const fixed=c===2&&onStick(a.id);
      if(c<2){const code=bindings.keys[a.id][c];html=code?keyCap(code):NONE;label=`${a.label}, key ${c+1}: ${code?keyName(code):'none'}`;}
      else if(fixed){html=stick('L',{left:'←',right:'→',gas:'↑',brake:'↓'}[a.id]);label=`${a.label}: left stick`;}
      else{const b=bindings.pad[a.id];html=padGlyph(b,labels);label=`${a.label}, button: ${b==null?'none':buttonName(b,labels)}`;}
      if(cell.dataset.html!==html){cell.dataset.html=html;cell.innerHTML=html;}
      cell.classList.toggle('fixed',fixed);
      cell.setAttribute('aria-label',label);
    }
    main.querySelector('#trial-ca-fxpad').innerHTML=[[padGlyph(9,labels),'Pause'],[padGlyph(0,labels),'Select'],[padGlyph(1,labels),'Back'],
      [padGlyph(8,labels),'Selector'],[padGlyph(12,labels),'Drive mode'],[padGlyph(13,labels),'DSC'],[stick('R'),'Look']]
      .map(([g,v])=>`<span class="ca-fxi">${g}${v}</span>`).join('');
    trial.labelButtons(main);
  }
  // The pad's legends follow the pad that is plugged in, live.
  function readPad(){
    const pad=connectedPad();
    if(pad)padId=pad.id??'';
    const next=`${padId}|${trial.settings.padLabels}|${trial.settings.pedals}`;
    if(next===sig)return;
    sig=next;labels=padLabels(padId,trial.settings.padLabels);renderCells();
  }

  // Row notes: what changed, what is listening, why a key was refused.
  const tags=new Map(),flashes=new Map();
  function tag(id,html,cls='swap',ms=TAG_MS){
    const el=rowOf(id).querySelector('.ca-tag');
    tags.set(id,{until:performance.now()+ms,cls});
    el.className='ca-tag show '+cls;el.innerHTML=html;trial.labelButtons(el);
  }
  function untag(id){tags.delete(id);const el=rowOf(id).querySelector('.ca-tag');el.className='ca-tag';}
  function flash(id,c){const cell=cellOf(id,c);cell.classList.remove('flash');void cell.offsetWidth;cell.classList.add('flash');flashes.set(cell,performance.now()+1400);}
  const askTag=()=>listen.kind==='key'?'Press a key':'Press a button';

  function commit(){saveBindings(bindings);rebuild(bindings);trial.relabel();renderCells();}

  // ---- Listening ----------------------------------------------------------------------
  const isDown=(b,i)=>i===6||i===7?(b?.value??0)>.6:!!b?.pressed;
  const isUp=(b,i)=>i===6||i===7?(b?.value??0)<.3:!b?.pressed;
  function startListen(cell){
    const id=cell.closest('.ca-row').dataset.id,c=+cell.dataset.col,kind=c<2?'key':'button';
    if(cell.classList.contains('fixed')){tag(id,`${stick('L')}On the stick`,'bad');return;}
    const pad=connectedPad();
    if(kind==='button'&&!pad){tag(id,`${icon('no')}No controller`,'bad');return;}
    listen={id,col:c,kind,cell,start:performance.now(),padId:pad?.id,armed:pad?Array.from(pad.buttons,(b,i)=>isUp(b,i)):null};
    main.classList.add('listening');cell.classList.add('listen');
    cell.innerHTML=`<i class="ca-slot ${kind==='key'?'sk':'sb'}"></i><i class="ca-timer"></i>`;
    cell.setAttribute('aria-label',`${actionLabel(id)}: ${askTag()}`);
    tag(id,askTag(),'ask',Infinity);
    trial.setCapture(onKey);
    trial.refocus();
  }
  function stopListen(){
    if(!listen)return;
    const {cell,id}=listen;
    listen=null;
    trial.setCapture(null);
    main.classList.remove('listening');cell.classList.remove('listen');cell.dataset.html='';
    if(tags.get(id)?.cls==='ask')untag(id);
    renderCells();
    if(!main.hidden)trial.refocus();
  }
  function cancel(note){
    const id=listen?.id;stopListen();
    if(id&&note)tag(id,note,'bad');
    sound('move');
  }
  function refuse(html){tag(listen.id,`${icon('no')}${html}`,'bad');listen.start=performance.now();sound('move');}
  function swapped(id,c,other,oc){
    flash(id,c);
    if(!other)return;
    flash(other,oc);
    tag(id,`${icon('swap')}${actionLabel(other)}`);
    tag(other,`${icon('swap')}${actionLabel(id)}`);
  }
  // While listening every keydown comes here first (trial.setCapture).
  function onKey(e){
    if(!listen)return false;
    if(e.repeat)return true;
    const code=e.code;
    if(code==='Escape'){cancel();return true;}
    if(listen.kind!=='key'||!code||code==='Unidentified')return true;
    const {id,col:slot}=listen;
    if(code==='Delete'){
      if(!bindings.keys[id][slot]){cancel();return true;}
      if(!clearKey(bindings,id,slot)){refuse('Needs a key');return true;}
      commit();stopListen();flash(id,slot);sound('select');
      return true;
    }
    const why=FIXED_KEYS[code]??(RESERVED_KEYS.includes(code)?'Menus':null);
    if(why){refuse(`${keyCap(code)}${why}`);return true;}
    // Try it on a copy first: a swap must never leave the other action without a key.
    const test={keys:structuredClone(bindings.keys),pad:{...bindings.pad}};
    const r=assignKey(test,id,slot,code);
    if(!r.ok){refuse(keyCap(code));return true;}
    if(r.swapped&&!test.keys[r.swapped.id].some(Boolean)){refuse(`${actionLabel(r.swapped.id)} needs ${keyCap(code)}`);return true;}
    assignKey(bindings,id,slot,code);
    commit();stopListen();sound('select');
    swapped(id,slot,r.swapped?.id,r.swapped?.slot);
    return true;
  }
  function pressButton(i){
    const {id}=listen;
    if(FIXED_BUTTONS[i]){refuse(`${padGlyph(i,labels)}${FIXED_BUTTONS[i]}`);return;}
    const was=bindings.pad[id];
    const r=assignButton(bindings,id,i);
    if(!r.ok){refuse(padGlyph(i,labels));return;}
    commit();stopListen();sound('select');
    if(was!==i)swapped(id,2,r.swapped?.id,2);
  }
  // The pad is read here while listening: the menu stops reading it.
  function pollListen(now){
    if(!listen)return;
    if(!document.hasFocus()){cancel();return;}
    const pad=connectedPad();
    if(!pad||listen.padId&&pad.id!==listen.padId){
      if(listen.kind==='button'){listen.lost??=now;if(now-listen.lost>450){cancel(`${icon('no')}Pad lost`);return;}}
    }else{
      listen.lost=null;listen.padId??=pad.id;
      listen.armed??=Array.from(pad.buttons,(b,i)=>isUp(b,i));
      for(let i=0;i<pad.buttons.length;i++){
        const b=pad.buttons[i];
        // A button held when listening began counts only after it is let go.
        if(isUp(b,i)){listen.armed[i]=true;continue;}
        if(!isDown(b,i)||!listen.armed[i])continue;
        listen.armed[i]=false;
        if(i===1||i===9){cancel();return;}
        if(listen.kind==='button'){pressButton(i);return;}
      }
    }
    const t=1-(now-listen.start)/LISTEN_MS;
    if(t<=0){cancel();return;}
    listen.cell.style.setProperty('--t',t.toFixed(3));
    if(!tags.has(listen.id))tag(listen.id,askTag(),'ask',Infinity);
  }

  table.addEventListener('click',e=>{
    const cell=e.target.closest('.ca-cell');
    if(!cell||listen)return;
    if(+cell.dataset.col!==col){setCol(+cell.dataset.col);cell.focus({preventScroll:true});trial.refocus();}
    startListen(cell);
  });
  // The pointer picks a column as it moves over the table.
  table.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch'||listen)return;
    const cell=e.target.closest('.ca-cell');
    if(cell&&+cell.dataset.col!==col){setCol(+cell.dataset.col);cell.focus({preventScroll:true});trial.refocus();}
  });
  // A click anywhere else while listening cancels.
  main.addEventListener('pointerdown',e=>{if(listen&&!listen.cell.contains(e.target))cancel();},true);

  // ---- Foot -----------------------------------------------------------------------------
  function disarm(){
    if(!armedAt)return;
    armedAt=0;resetBtn.classList.remove('armed');resetBtn.querySelector('span').textContent='Defaults';
    if(!main.hidden)trial.refocus();
  }
  resetBtn.addEventListener('click',()=>{
    if(!armedAt){armedAt=performance.now();resetBtn.classList.add('armed');resetBtn.querySelector('span').textContent='Restore all?';trial.refocus();return;}
    const d=defaultBindings(),changed=[];
    for(const a of ACTIONS){
      a.keys.forEach((k,i)=>{if(bindings.keys[a.id][i]!==d.keys[a.id][i])changed.push([a.id,i]);});
      if(bindings.pad[a.id]!==d.pad[a.id])changed.push([a.id,2]);
      bindings.keys[a.id]=[...d.keys[a.id]];bindings.pad[a.id]=d.pad[a.id];
    }
    commit();disarm();
    for(const [id,c] of changed)flash(id,c);
    resetBtn.querySelector('span').textContent='Restored';
    setTimeout(()=>{if(!armedAt)resetBtn.querySelector('span').textContent='Defaults';},1600);
  });
  resetBtn.addEventListener('focusout',disarm);
  main.querySelector('#trial-ca-back').addEventListener('click',()=>trial.back());
  main.querySelector('#trial-ca-wheelplate').addEventListener('click',openWheel);
  const plates=scope=>[...scope.querySelectorAll('.ca-plate:not([hidden])')];
  function platesMove(scope,item,x){const list=plates(scope),next=list[list.indexOf(item)+x];if(next){next.focus({preventScroll:true});sound('move');}}

  trial.addScreen('ca',main,{
    horizontal(x,repeating,item){
      if(listen)return;
      if(item?.classList.contains('ca-cell')){
        const c=Math.max(0,Math.min(2,col+x));
        if(c===col)return;
        setCol(c);cellOf(item.closest('.ca-row').dataset.id,c).focus({preventScroll:true});trial.refocus();sound('move');
      }else if(item?.classList.contains('ca-plate')&&!repeating)platesMove(main,item,x);
    },
    prompt(item){
      if(listen)return listen.kind==='key'
        ?`<span class="gp"><span class="pb">${btn('B')}Cancel</span></span>${kbOnly(cap('Esc'),'Cancel')}${bindings.keys[listen.id][listen.col]&&bindings.keys[listen.id].filter(Boolean).length>1?kbOnly(cap('Del'),'Clear'):''}`
        :pb(btn('B'),cap('Esc'),'Cancel');
      if(item?.classList.contains('ca-cell'))return (item.classList.contains('fixed')?'':pb(btn('A'),cap('Enter'),'Change'))+NAV;
      if(item===resetBtn&&armedAt)return pb(btn('A'),cap('Enter'),'Restore')+NAV;
      return pb(btn('A'),cap('Enter'),'Select')+NAV;
    }});

  // ---- Wheel -----------------------------------------------------------------------------
  const wh=document.createElement('div');
  wh.className='screen dark ca-screen';wh.id='trial-ca-wheel';
  wh.innerHTML=`${head('wheel','Wheel')}
<p class="cw-dev"><b></b><span></span></p>
<div class="cw-live">${RIM}${PEDS}${GRAPH}</div>
<div class="cw-rows">${OPTIONS.map(([k,label])=>`<button class="item cw-row" id="trial-ca-w-${k}" data-key="${k}"><span>${label}</span><span class="cw-v"><i class="ar" data-adjust="-1">${icon('left')}</i><b></b><i class="ar" data-adjust="1">${icon('right')}</i></span></button>`).join('')}</div>
<div class="ca-foot"><button class="item ca-plate" id="trial-ca-calibrate">${icon('wheel')}<span>Calibrate</span></button><button class="item ca-plate" id="trial-ca-wback">${backPb('Back')}</button></div>`;
  const live=wh.querySelector('.cw-live'),graph=wh.querySelector('.cw-graph');
  // The wheel to show: the calibrated one if it is plugged in, else the first candidate.
  function rig(){const list=wheelCandidates();return list.find(g=>g.id===wheel.profile?.id)??list[0];}
  function renderWheel(){
    const dev=rig(),p=wheel.profile,ready=!!(p&&dev&&dev.id===p.id);
    const dv=wh.querySelector('.cw-dev');
    if(!dev&&!p){dv.querySelector('b').textContent='Connect a wheel';dv.querySelector('span').textContent='';}
    else{
      dv.querySelector('b').textContent=shortId(ready||!dev?p.id:dev.id);
      const fresh=performance.now()-savedAt<2400;
      const s=dv.querySelector('span');
      s.textContent=fresh?'Saved':ready?'Ready':dev?'Not calibrated':'Not connected';
      s.className=fresh||ready?'ok':'';
    }
    live.classList.toggle('off',!ready);
    graph.toggleAttribute('hidden',!p);
    wh.querySelector('.cw-rows').toggleAttribute('hidden',!p);
    const calBtn=wh.querySelector('#trial-ca-calibrate');
    calBtn.hidden=!dev;
    calBtn.querySelector('span').textContent=ready?'Recalibrate':'Calibrate';
    if(p){
      for(const row of wh.querySelectorAll('.cw-row')){
        const k=row.dataset.key,vals=WHEEL_OPTIONS[k],i=vals.indexOf(p[k]);
        row.querySelector('b').textContent=optionText(k,p[k]);
        const [lo,hi]=row.querySelectorAll('.ar');lo.classList.toggle('end',i<=0);hi.classList.toggle('end',i>=vals.length-1);
        row.setAttribute('aria-label',`${row.firstElementChild.textContent}: ${optionText(k,p[k])}`);
      }
      drawCurve(p);
    }
    trial.labelButtons(wh);
    if(!wh.hidden)trial.refocus();
  }
  // The steering response for the player's settings, as the game will read it.
  function drawCurve(p){
    const flat={...p,steer:{centre:0,left:-1,right:1}},pts=[];
    for(let i=0;i<=120;i++){const n=-1+i/60;pts.push(GX(n).toFixed(1)+','+GY(steerFrom(n,flat)).toFixed(1));}
    graph.querySelector('.curve').setAttribute('d','M'+pts.join('L'));
    const share=p.range/p.rotation,dz=p.steerDead*share;
    const dead=graph.querySelector('.dead');dead.setAttribute('x',GX(-dz).toFixed(1));dead.setAttribute('width',(GX(dz)-GX(-dz)).toFixed(1));
    graph.querySelector('.lock').setAttribute('d',share<1?`M${GX(-share)} 8V136M${GX(share)} 8V136`:'');
    graph.querySelector('.lo').textContent=`−${p.rotation/2}°`;graph.querySelector('.hi').textContent=`+${p.rotation/2}°`;
  }
  // Raw steering as a share of the calibrated travel each side, before the player's settings.
  function rawSteer(v,p){const {centre,left,right}=p.steer,x=(Number.isFinite(v)?v:0)-centre;return Math.max(-1,Math.min(1,x>=0?x/(right-centre||1):-x/(left-centre||-1)));}
  function drawLive(scope,deg,gas,brake,dead=0){
    scope.querySelector('.rot').setAttribute('transform',`rotate(${deg.toFixed(1)})`);
    scope.querySelector('.cw-ang').textContent=`${Math.round(deg)}°`;
    const [g,b]=scope.querySelectorAll('.cw-ped');
    g.style.setProperty('--v',gas.toFixed(3));b.style.setProperty('--v',brake.toFixed(3));
    g.style.setProperty('--d',dead);b.style.setProperty('--d',dead);
  }
  const reading={steer:0,gas:0,brake:0};
  function wheelFrame(){
    const ids=wheelCandidates().map(g=>g.id).join('|')+'#'+(wheel.profile?.id??'')+(performance.now()-savedAt<2400);
    if(ids!==wheelSig){wheelSig=ids;renderWheel();}
    const dev=rig(),p=wheel.profile;
    const dot=graph.querySelector('.dot');
    if(p&&dev&&dev.id===p.id){
      const r=readWheel(dev,p,reading),n=rawSteer(dev.axes[p.steer.axis],p);
      drawLive(wh,n*p.rotation/2,r.gas,r.brake,p.pedalDead);
      dot.setAttribute('cx',GX(n).toFixed(1));dot.setAttribute('cy',GY(r.steer).toFixed(1));dot.removeAttribute('hidden');
    }else{drawLive(wh,0,0,0,p?.pedalDead??0);dot.setAttribute('hidden','');}
  }
  function change(k,x){
    const p=wheel.profile;if(!p)return;
    const vals=WHEEL_OPTIONS[k],i=vals.indexOf(p[k])+x;
    if(i<0||i>=vals.length)return;
    p[k]=vals[i];saveWheel(p);renderWheel();sound('move');
  }
  wh.querySelector('.cw-rows').addEventListener('click',e=>{
    const row=e.target.closest('.cw-row');if(!row||!wheel.profile)return;
    const adj=e.target.closest('[data-adjust]');
    if(adj){change(row.dataset.key,+adj.dataset.adjust);return;}
    // Enter, A or a click step forward and wrap.
    const k=row.dataset.key,vals=WHEEL_OPTIONS[k],i=vals.indexOf(wheel.profile[k]);
    change(k,i>=vals.length-1?-i:1);
  });
  wh.querySelector('#trial-ca-wback').addEventListener('click',()=>trial.back());
  wh.querySelector('#trial-ca-calibrate').addEventListener('click',startCal);
  trial.addScreen('ca-wheel',wh,{
    horizontal(x,repeating,item){
      if(item?.classList.contains('cw-row'))change(item.dataset.key,x);
      else if(item?.classList.contains('ca-plate')&&!repeating)platesMove(wh,item,x);
    },
    prompt(item){
      if(item?.classList.contains('cw-row'))return pb(dpad('h'),cap('← →'),'Change')+NAV_V;
      return pb(btn('A'),cap('Enter'),'Select')+NAV;
    }});
  function openWheel(){
    wheelSig='';renderWheel();
    const p=wheel.profile,dev=rig();
    trial.openScreen('ca-wheel',p&&dev&&dev.id===p.id||p&&!dev?'trial-ca-w-rotation':'trial-ca-calibrate');
    run();
  }

  // ---- Calibration ---------------------------------------------------------------------
  // Tools/wheel.js finds the axes; this screen draws what it reads and moves on
  // by itself: after a still moment for the centre, once each movement is
  // complete and the wheel or pedal is back at rest for the others.
  const cs=document.createElement('div');
  cs.className='screen dark ca-screen';cs.id='trial-ca-cal';
  cs.innerHTML=`${head('wheel','Calibrate')}
<ol class="cc-steps">${STEPS.map(([id,label],i)=>`<li data-step="${id}"><b><span>${i+1}</span>${icon('check')}</b>${label}</li>`).join('')}</ol>
<p class="cc-say" aria-live="polite"></p>
<div class="cw-live cc-live">${RIM}${PEDS}</div>
<div class="cc-prog"><i></i></div>
<div class="ca-foot"><button class="item ca-plate" id="trial-ca-next">${icon('right')}<span>Next</span></button><button class="item ca-plate" id="trial-ca-cback">${backPb('Cancel')}</button></div>`;
  const nextBtn=cs.querySelector('#trial-ca-next');
  function startCal(){
    const dev=rig();if(!dev)return;
    const axes=Array.from(dev.axes,v=>Number.isFinite(v)?v:0);
    cal={c:calibrate(dev),id:dev.id,base:axes.slice(),lo:axes.slice(),hi:axes.slice(),prev:axes.slice(),still:0,lost:0,step:''};
    trial.openScreen('ca-cal','trial-ca-next');
    renderCal();run();
  }
  function renderCal(){
    const step=cal.c.state.step,at=STEPS.findIndex(s=>s[0]===step);
    cs.querySelectorAll('.cc-steps li').forEach((li,i)=>{li.classList.toggle('on',i===at);li.classList.toggle('done',i<at);});
    cs.querySelector('.cc-say').textContent=cal.lost>.4?'Wheel disconnected':STEPS[at]?.[2]??'';
    cal.step=step;
    trial.labelButtons(cs);
  }
  function advance(){
    if(!cal.c.next())return;
    sound('select');
    const dev=wheelCandidates().find(g=>g.id===cal.id);
    if(dev){const a=Array.from(dev.axes,v=>Number.isFinite(v)?v:0);if(cal.step==='centre')cal.base=a.slice();cal.lo=a.slice();cal.hi=a.slice();}
    cal.still=0;
    if(cal.c.state.step==='done'){finishCal();return;}
    renderCal();trial.refocus();
  }
  function finishCal(){
    const p=cal.c.profile(),old=wheel.profile;
    if(old&&old.id===p.id)for(const k of Object.keys(WHEEL_DEFAULTS))p[k]=old[k];
    wheel.profile=p;saveWheel(p);savedAt=performance.now();cal=null;
    trial.back();wheelSig='';renderWheel();
    // Straight onto the settings, now that there are some.
    wh.querySelector('#trial-ca-w-rotation').focus({preventScroll:true});trial.refocus();
  }
  // The axis that has moved furthest from rest, skipping some.
  function travelled(skip){
    let axis=-1,most=0;
    for(let i=0;i<cal.base.length;i++){if(skip.includes(i))continue;const d=Math.max(cal.hi[i]-cal.base[i],cal.base[i]-cal.lo[i]);if(d>most){most=d;axis=i;}}
    return {axis,most};
  }
  const pedalOf=(v,e,dead)=>{const t=(v-e.rest)/(e.full-e.rest||1);return Math.max(0,Math.min(1,(t-dead)/(1-dead)));};
  function calFrame(dt){
    const dev=wheelCandidates().find(g=>g.id===cal.id);
    if(!dev){cal.lost+=dt;if(cal.lost>.4&&cs.querySelector('.cc-say').textContent!=='Wheel disconnected')renderCal();return;}
    if(cal.lost){cal.lost=0;renderCal();}
    const a=Array.from(dev.axes,v=>Number.isFinite(v)?v:0),st=cal.c.state;
    cal.c.feed(dev);
    for(let i=0;i<a.length;i++){if(a[i]<cal.lo[i])cal.lo[i]=a[i];if(a[i]>cal.hi[i])cal.hi[i]=a[i];}
    let progress=st.progress,deg=0,gas=0,brake=0,back=false;
    const steerAxis=st.steer?.axis;
    if(st.step==='centre'){
      const moved=a.reduce((m,v,i)=>Math.max(m,Math.abs(v-(cal.prev[i]??v))),0);
      cal.still=moved<.015?cal.still+dt:0;
      progress=Math.min(1,cal.still/1.2);back=progress>=1;
    }else if(st.step==='steer'){
      const {axis,most}=travelled([]);
      if(axis>=0){deg=Math.max(-1,Math.min(1,a[axis]-cal.base[axis]))*WHEEL_DEFAULTS.rotation/2;back=Math.abs(a[axis]-cal.base[axis])<Math.max(.06,most*.15);}
    }else{
      const {axis,most}=travelled([steerAxis]);
      const now=axis>=0?Math.abs(a[axis]-cal.base[axis])/Math.max(most,.5):0;
      if(st.step==='gas')gas=now;else brake=now;
      back=axis>=0&&Math.abs(a[axis]-cal.base[axis])<most*.25;
    }
    if(st.steer)deg=rawSteer(a[steerAxis],{steer:st.steer})*WHEEL_DEFAULTS.rotation/2;
    if(st.gas)gas=pedalOf(a[st.gas.axis],st.gas,0);
    if(st.brake&&st.step!=='brake')brake=pedalOf(a[st.brake.axis],st.brake,0);
    drawLive(cs,deg,gas,brake);
    cs.querySelector('.cc-prog').style.setProperty('--p',progress.toFixed(3));
    // Next works whenever Tools/wheel.js has what it needs; the screen moves on by itself
    // once the step is complete and the wheel or pedal is back at rest.
    const can=cal.c.ready(),done=st.step==='centre'?progress>=1:can;
    cs.querySelector('.cc-prog').classList.toggle('ready',done);
    if(nextBtn.classList.contains('wait')===can){nextBtn.classList.toggle('wait',!can);trial.refocus();}
    cal.prev=a;
    if(done&&back)advance();
  }
  nextBtn.addEventListener('click',()=>{if(cal&&(cal.c.ready()))advance();});
  cs.querySelector('#trial-ca-cback').addEventListener('click',()=>trial.back());
  trial.addScreen('ca-cal',cs,{
    horizontal(x,repeating,item){if(item?.classList.contains('ca-plate')&&!repeating)platesMove(cs,item,x);},
    prompt(item){
      if(item===nextBtn)return nextBtn.classList.contains('wait')?NAV:pb(btn('A'),cap('Enter'),'Next')+NAV;
      return pb(btn('A'),cap('Enter'),'Select')+NAV;
    }});

  // ---- One loop while any of these screens is up ------------------------------------
  function loop(now){
    raf=0;
    if(main.hidden&&wh.hidden&&cs.hidden){stopListen();disarm();cal=null;return;}
    const dt=Math.min(.1,last?(now-last)/1000:0);last=now;
    readPad();
    if(!main.hidden){
      pollListen(now);
      for(const [id,t] of tags)if(now>t.until)untag(id);
      for(const [cell,t] of flashes)if(now>t){cell.classList.remove('flash');flashes.delete(cell);}
      if(armedAt&&now-armedAt>4000)disarm();
      const dev=rig(),p=wheel.profile,em=main.querySelector('#trial-ca-wheelplate em');
      const text=dev?(p&&p.id===dev.id?'Ready':'Set up'):'';
      if(em.textContent!==text)em.textContent=text;
    }else if(listen)stopListen();
    if(!wh.hidden)wheelFrame();
    if(!cs.hidden&&cal)calFrame(dt);else if(cs.hidden)cal=null;
    raf=requestAnimationFrame(loop);
  }
  function run(){if(!raf){last=0;raf=requestAnimationFrame(loop);}}

  trial.game.openControls=()=>{
    disarm();sig='';readPad();
    setCol(root?.dataset.input==='pad'?2:0);
    trial.openScreen('ca',`trial-ca-${ACTIONS[0].id}-${col}`);
    run();
  };
}

const W='#trial :is(#trial-ca,#trial-ca-wheel,#trial-ca-cal)',M='#trial #trial-ca',WH='#trial #trial-ca-wheel',CC='#trial #trial-ca-cal';
const FOCUS='background:var(--selection);color:#fff;border-radius:1.8rem;clip-path:none;box-shadow:inset 0 .13rem .09rem #fff9,inset 0 -.1rem .1rem #d3f1ff66';
const MOLD='background:radial-gradient(ellipse at 44% 0%,#596573 0,#2b333f 38%,#131925 75%);border:.12rem solid #9ca9ba;color:#fff;font:850 1.55rem/1 var(--face);letter-spacing:0;font-style:normal;text-shadow:0 .12rem .16rem #000;box-shadow:inset 0 .18rem .12rem #ffffff42,inset 0 -.26rem .2rem #020610a1,0 .21rem 0 #070b11';
const CSS=`
/* Settings › Controls › Buttons (Tools/controls-a.js). The glass, type and
   focus of the Settings screen; the panel sits right of the car on the title
   and on the left over the paused drive. */
${W}{--x:0rem;left:var(--x);overflow:visible;background:linear-gradient(90deg,#070a0fb8,#070a0f70 58rem,transparent 78rem)}
body[data-trial=menu] ${W}{--x:calc(50% - 3rem);background:none}
${W}::before{content:"";position:absolute;inset:auto;left:-8rem;top:1.55rem;width:calc(100% + 8rem);height:61.8rem;border:0;clip-path:none;backdrop-filter:none;pointer-events:none;
 background:linear-gradient(154deg,#91b6dc44,transparent 37%),linear-gradient(110deg,#08101bf7,#0f2030e6 70%,#273c519a);box-shadow:inset 0 1px #d3ecff82;
 mask-image:linear-gradient(95deg,transparent 5.8rem,#000 16.3rem),linear-gradient(#000 93%,transparent);mask-composite:intersect}
body:not([data-trial=menu]) ${W}::before{left:0;width:68rem;mask-image:linear-gradient(96deg,#000 58rem,transparent 68rem),linear-gradient(#000 93%,transparent)}
${W} .ca-cap{display:inline-grid;place-items:center;flex:none;min-width:2.9rem;height:2.9rem;padding:0 .7rem;background:#fff;color:var(--ink);font:800 2.35rem/1 var(--display);font-style:normal;letter-spacing:.02em;
 clip-path:polygon(0 0,100% 0,100% calc(100% - .7rem),calc(100% - .7rem) 100%,0 100%)}
${W} .ca-cap.long{font-size:1.7rem;padding:0 .5rem}
${W} .ca-none{font:italic 800 2.3rem/1 var(--display);color:#5d6d80}
${W} :is(.ca-bump,.ca-trig,.ca-stick,.ca-pill){display:inline-grid;place-items:center;flex:none;box-sizing:border-box;${MOLD}}
${W} .ca-bump{min-width:4.8rem;height:2.5rem;padding:0 .8rem}
${W} .ca-bump.l{border-radius:1.5rem .5rem .45rem .45rem}${W} .ca-bump.r{border-radius:.5rem 1.5rem .45rem .45rem}
${W} .ca-trig{min-width:3.7rem;height:3.4rem;padding:.5rem .6rem 0}
${W} .ca-trig.l{border-radius:1.7rem 1rem .5rem .5rem}${W} .ca-trig.r{border-radius:1rem 1.7rem .5rem .5rem}
${W} .ca-stick{width:3.3rem;height:3.3rem;border-radius:50%;background:radial-gradient(circle,#3d4756 0 44%,#11171f 47% 58%,#2b333f 61%)}
${W} .ca-pill{height:2.5rem;padding:0 .85rem;border-radius:1.25rem;white-space:nowrap}
${W} .ca-dir{font:italic 800 2.2rem/1 var(--display);color:#dfe8f2}
${W} .ca-foot{position:absolute;left:1.6rem;top:58.5rem;display:flex;gap:.5rem}
${W} .ca-plate{height:4.3rem;gap:1rem;padding:0 2.2rem;font:italic 800 2.45rem/1 var(--display);letter-spacing:.01em;color:#dfe8f2;background:#0a1420b8;
 clip-path:polygon(0 0,100% 0,calc(100% - .8rem) 100%,0 100%)}
${W} .ca-plate:focus{${FOCUS}}
${W} .ca-plate .ic{font-size:2.3rem;color:#c5d3e2}
${W} .ca-plate:focus .ic{color:#fff}
${W} .ca-plate em{font:700 1.45rem/1 var(--face);font-style:normal;letter-spacing:.06em;color:#9fb0c3}
${W} .ca-plate:focus em{color:#dfe8f2}
${W} .ca-plate.armed{background:linear-gradient(110deg,var(--accent),#a8120d);color:#fff;border-radius:1.8rem;clip-path:none}
${W} .ca-plate.wait{opacity:.42}
${W} .ca-plate .pb{gap:1rem}
/* The table: actions down, Key 1, Key 2 and Button across. The focused cell
   takes the menu's selection; its row and column light up quietly. */
${M} .ca-table{position:absolute;left:0;top:10.5rem;width:63rem;--cols:17.6rem 9.2rem 9.2rem 8.6rem minmax(0,1fr)}
${M} .ca-head{display:grid;grid-template-columns:var(--cols);height:2.6rem;align-items:start;font:700 1.45rem/1 var(--face);letter-spacing:.08em;color:#8193a8}
${M} .ca-colh{position:relative;display:flex;align-items:center;justify-content:center;gap:.6rem;height:2rem}
${M} .ca-colh .ic{font-size:2rem}
${M} .ca-colh[data-cols="01"]{grid-column:2/4}
${M} .ca-colh.on{color:#fff}
${M} .ca-colh::after{content:"";position:absolute;left:1rem;right:1rem;bottom:-.45rem;height:.14rem;background:#c1e0ff30}
${M} .ca-colh.on::after{background:#fff}
${M} .ca-row{position:relative;display:grid;grid-template-columns:var(--cols);height:3.5rem;align-items:center;box-shadow:inset 0 -1px #c1e0ff17}
${M} .ca-row:focus-within{background:linear-gradient(90deg,#8fc0ee1f,#8fc0ee0b 75%,transparent)}
${M} .ca-name{display:flex;align-items:center;gap:.8rem;padding-left:3.4rem;font:italic 800 2.4rem/1 var(--display);color:#cfd9e4;white-space:nowrap}
${M} .ca-row:focus-within .ca-name{color:#fff}
${M} .ca-name em{font:italic 800 1.85rem/1 var(--display);color:var(--behind)}
${M} .ca-cell{position:relative;display:flex;align-items:center;justify-content:center;gap:.5rem;height:3.25rem;margin:0 .25rem;padding:0;border:0;border-radius:1.5rem;
 background:none;box-shadow:none;outline:none;color:#fff;font:inherit;text-transform:uppercase;cursor:pointer;white-space:nowrap}
${M} .ca-cell:focus{${FOCUS}}
${M} .ca-cell.fixed{cursor:default}
${M} .ca-cell.fixed:not(:focus)>*{opacity:.5}
${M} .ca-cell.flash{box-shadow:inset 0 0 0 .18rem var(--behind);animation:ca-flash .9s ease-out}
@keyframes ca-flash{from{background:#ffb54766}}
${M} .ca-cell.listen{background:#240c0ee8;box-shadow:inset 0 0 0 .2rem var(--accent);animation:ca-pulse 1.1s ease-in-out infinite}
@keyframes ca-pulse{50%{box-shadow:inset 0 0 0 .2rem #ff3b2f4d}}
${M} .ca-slot{width:3rem;height:2.9rem;border:.2rem dashed #ffffffc0}
${M} .ca-slot.sb{width:3.2rem;height:3.2rem;border-radius:50%}
${M} .ca-timer{position:absolute;left:1.4rem;right:1.4rem;bottom:.3rem;height:.2rem;background:var(--accent);transform:scaleX(var(--t,1));transform-origin:left}
${M}.listening .ca-cell:not(.listen),${M}.listening .ca-plate{opacity:.28;pointer-events:none}
${M}.listening .ca-row:not(:has(.listen)) .ca-name{color:#7d8da0}
${M}.listening .ca-row:has(.listen){background:linear-gradient(90deg,#ff3b2f1c,#ff3b2f08 75%,transparent)}
${M} .ca-tag{display:flex;align-items:center;gap:.5rem;padding:0 1rem 0 1rem;min-width:0;overflow:hidden;white-space:nowrap;font:italic 800 1.85rem/1 var(--display);
 letter-spacing:.01em;color:var(--behind);opacity:0;transition:opacity .15s}
${M} .ca-tag.show{opacity:1}
${M} .ca-tag.ask{color:#fff}
${M} .ca-tag.bad{color:#ffaaa2}
${M} .ca-tag .ic{font-size:1.9rem}
${M} .ca-tag .ca-cap{min-width:2.3rem;height:2.3rem;font-size:1.85rem;padding:0 .5rem}
${M} .ca-tag :is(.key[data-button],.ca-stick){width:2.6rem;height:2.6rem;font-size:1.45rem}
${M} .ca-tag :is(.ca-bump,.ca-trig,.ca-pill){height:2.3rem;font-size:1.35rem}
${M} .ca-fixed{position:absolute;left:3.4rem;top:48.6rem;width:57.5rem;padding-top:1rem;border-top:1px solid #c1e0ff24}
${M} .ca-fx{display:flex;flex-wrap:wrap;gap:.55rem 2rem;font:600 1.5rem/1 var(--face);letter-spacing:.04em;color:#93a4b8}
${M} .ca-fxi{display:flex;align-items:center;gap:.6rem;height:2.4rem}
${M} .ca-fxi em{font-style:normal;color:var(--behind)}
${M} .ca-fxi .ic{font-size:2rem;color:#c5d3e2}
${M} .ca-fx .ca-cap{min-width:2.3rem;height:2.3rem;font-size:1.8rem;padding:0 .5rem;background:#b5c3d2}
${M} .ca-fx :is(.key[data-button],.ca-stick){width:2.5rem;height:2.5rem;font-size:1.4rem}
${M} .ca-fx :is(.ca-pill,.ca-bump){height:2.2rem;font-size:1.3rem;padding:0 .6rem}
/* Wheel: what the game reads, then the settings with the response drawn live. */
${W} .cw-dev{position:absolute;left:3.4rem;top:11rem;margin:0;display:flex;align-items:baseline;gap:1.4rem;white-space:nowrap}
${W} .cw-dev b{font:italic 800 2.6rem/1 var(--display);color:#fff}
${W} .cw-dev span{font:700 1.5rem/1 var(--face);letter-spacing:.07em;color:#9fb0c3}
${W} .cw-dev span.ok{color:var(--ahead)}
${W} .cw-live{position:absolute;left:3.4rem;top:15rem;display:flex;align-items:flex-end;gap:3.2rem}
${W} .cw-live.off :is(.cw-wheel,.cw-peds){opacity:.32}
${W} .cw-wheel{margin:0;display:flex;flex-direction:column;align-items:center;gap:.6rem}
${W} .cw-rim{width:14rem;height:14rem}
${W} .cw-ang{font:italic 800 2.2rem/1 var(--display);color:#fff;min-width:7rem;text-align:center}
${W} .cw-peds{display:flex;gap:1.5rem}
${W} .cw-ped{display:flex;flex-direction:column;align-items:center;gap:.7rem;font:700 1.4rem/1 var(--face);letter-spacing:.07em;color:#9fb0c3}
${W} .cw-ped i{position:relative;width:2.6rem;height:13.4rem;background:#08111ccc;box-shadow:inset 0 0 0 .12rem #c1e0ff40;overflow:hidden}
${W} .cw-ped b{position:absolute;left:0;right:0;bottom:0;height:calc(var(--v,0)*100%);background:linear-gradient(#e9f2fb,#9fb5cb)}
${W} .cw-ped u{position:absolute;left:0;right:0;bottom:calc(var(--d,0)*100%);height:.16rem;background:#ffffff90}
${W} .cw-graph{width:27rem;height:15.6rem;margin-left:1rem}
${W} .cw-graph .grid{stroke:#c1e0ff38;stroke-width:1.2;fill:none}
${W} .cw-graph .lock{stroke:#c1e0ff70;stroke-width:1.2;stroke-dasharray:4 4;fill:none}
${W} .cw-graph .dead{fill:#c1e0ff1c}
${W} .cw-graph .curve{fill:none;stroke:#fff;stroke-width:3;stroke-linejoin:round}
${W} .cw-graph .dot{fill:var(--accent);stroke:#fff;stroke-width:2}
${W} .cw-graph text{font:700 10px var(--face);fill:#8fa2b7}
${WH} .cw-rows{position:absolute;left:0;top:33rem;width:63rem}
${W} .cw-row{width:58rem;height:4.5rem;margin-bottom:.2rem;padding:0 1.4rem 0 3.4rem;justify-content:space-between;border-radius:0;color:#cfd9e4;font:italic 800 2.45rem/1 var(--display)}
${W} .cw-row:focus{${FOCUS}}
${W} .cw-v{display:flex;align-items:center;gap:.4rem}
${W} .cw-v b{min-width:10rem;text-align:center;font:italic 800 2.8rem/1 var(--display);color:#fff}
${W} .cw-row .ar{width:2.8rem;font-size:2.1rem;color:#fff}
${W} .cw-row:not(:focus) .ar{visibility:hidden}
${W} .cw-row .ar.end{opacity:.22}
/* Calibration: four steps, one instruction, the live readout and its progress. */
${CC} .cc-steps{position:absolute;left:3.4rem;top:11rem;margin:0;padding:0;list-style:none;display:flex;gap:2.6rem;font:italic 800 2.2rem/1 var(--display);color:#6f8093;white-space:nowrap}
${CC} .cc-steps li{display:flex;align-items:center;gap:.8rem}
${CC} .cc-steps b{display:grid;place-items:center;width:3rem;height:2.8rem;background:#1b2836;color:#9fb0c3;font:italic 900 1.9rem/1 var(--display);clip-path:polygon(.5rem 0,100% 0,calc(100% - .5rem) 100%,0 100%)}
${CC} .cc-steps b>*{grid-area:1/1}
${CC} .cc-steps b .ic{font-size:1.7rem;visibility:hidden}
${CC} .cc-steps li.on{color:#fff}
${CC} .cc-steps li.on b{background:#fff;color:var(--ink)}
${CC} .cc-steps li.done{color:#b7c6d6}
${CC} .cc-steps li.done b{background:#2c3d50;color:#fff}
${CC} .cc-steps li.done b span{visibility:hidden}
${CC} .cc-steps li.done b .ic{visibility:visible}
${CC} .cc-say{position:absolute;left:3.4rem;top:16.4rem;margin:0;font:italic 900 4.3rem/1 var(--display);color:#fff;white-space:nowrap}
${CC} .cc-live{top:23.5rem;gap:4rem}
${CC} .cc-live .cw-rim{width:19rem;height:19rem}
${CC} .cc-live .cw-ped i{height:19rem;width:3rem}
${CC} .cc-prog{position:absolute;left:3.4rem;top:50.6rem;width:52rem;height:.55rem;background:#c1e0ff26}
${CC} .cc-prog i{display:block;height:100%;background:#fff;transform:scaleX(var(--p,0));transform-origin:left}
${CC} .cc-prog.ready i{background:var(--ahead)}
/* Paused over the chase camera: the car moves right of the panel, as for Settings. */
body[data-trial=paused][data-camera=chase]:is([data-view=ca],[data-view=ca-wheel],[data-view=ca-cal])>canvas{transform:translateX(min(22vw,26rem))}
@media(prefers-reduced-motion:no-preference){
 body[data-trial=paused][data-camera=chase]:is([data-view=ca],[data-view=ca-wheel],[data-view=ca-cal]) #trial::before{opacity:1;transition:none}
}
`;
