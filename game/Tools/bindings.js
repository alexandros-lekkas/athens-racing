// Rebindable keys and buttons (feel lane). One chokepoint each:
//  - keys: while driving, a capture listener installed before the game's own
//    turns the player's key into the game's canonical key for that action
//    (Tools/play.js and driver-input.js keep listening for W, A, S, D, Q, E...).
//    Menus always get the real key, so Enter, Esc and the arrows keep working.
//  - buttons: Tools/gamepad.js reads each driving action's button index here.
// Saved under vouliagmeni.bindings.v1; every prompt reads its labels here.
import {safeStorage} from './settings.js';

const KEY='vouliagmeni.bindings.v1';
// The game's actions, each with its canonical key (what the game listens for),
// two keyboard slots and one pad button (standard mapping index; null = none).
export const ACTIONS=[
  {id:'gas', label:'Gas', code:'KeyW', keys:['KeyW','ArrowUp'], pad:7},
  {id:'brake', label:'Brake', code:'KeyS', keys:['KeyS','ArrowDown'], pad:6},
  {id:'left', label:'Steer left', code:'KeyA', keys:['KeyA','ArrowLeft'], pad:null},
  {id:'right', label:'Steer right', code:'KeyD', keys:['KeyD','ArrowRight'], pad:null},
  {id:'handbrake', label:'Parking brake', code:'Space', keys:['Space',null], pad:0},
  {id:'down', label:'Shift down', code:'KeyQ', keys:['KeyQ',null], pad:4},
  {id:'up', label:'Shift up', code:'KeyE', keys:['KeyE',null], pad:5},
  {id:'recover', label:'Recover', code:'Backspace', keys:['Backspace',null], pad:11},
  {id:'camera', label:'Camera', code:'KeyC', keys:['KeyC',null], pad:3},
  {id:'restart', label:'Restart', code:'KeyR', keys:['KeyR',null], pad:2},
];
// Keys and buttons the menus and pause own: never offered for driving.
export const RESERVED_KEYS=['Escape','Enter','NumpadEnter','Tab','F5','F11','F12','MetaLeft','MetaRight'];
export const RESERVED_BUTTONS=[1,8,9,12,13,14,15,16];

export function defaultBindings(){
  return {keys:Object.fromEntries(ACTIONS.map(a=>[a.id,[...a.keys]])),pad:Object.fromEntries(ACTIONS.map(a=>[a.id,a.pad]))};
}
const validCode=c=>c===null||typeof c==='string'&&/^[A-Za-z0-9]{1,24}$/.test(c)&&!RESERVED_KEYS.includes(c);
const validButton=b=>b===null||Number.isInteger(b)&&b>=0&&b<=19&&!RESERVED_BUTTONS.includes(b);
export function loadBindings(storage=safeStorage()){
  const b=defaultBindings();
  try{
    const saved=JSON.parse(storage?.getItem(KEY));
    for(const a of ACTIONS){
      const k=saved?.keys?.[a.id];
      if(Array.isArray(k)&&k.length===2&&k.every(validCode))b.keys[a.id]=[...k];
      if(saved?.pad&&a.id in saved.pad&&validButton(saved.pad[a.id]))b.pad[a.id]=saved.pad[a.id];
    }
  }catch{}
  // A hand-edited save must not leave one key on two actions.
  const seen=new Set();
  for(const a of ACTIONS)b.keys[a.id]=b.keys[a.id].map(c=>c&&!seen.has(c)?(seen.add(c),c):null);
  // ...nor an action with no key at all: it gets back its own free defaults.
  for(const a of ACTIONS)if(!b.keys[a.id].some(Boolean))b.keys[a.id]=a.keys.map(c=>c&&!seen.has(c)?(seen.add(c),c):null);
  const pads=new Set();
  for(const a of ACTIONS){const p=b.pad[a.id];if(p!=null){if(pads.has(p))b.pad[a.id]=null;else pads.add(p);}}
  return b;
}
export function saveBindings(b,storage=safeStorage()){
  try{storage?.setItem(KEY,JSON.stringify(b));return true;}catch{return false;}
}
// Put `code` in an action's key slot. A key used elsewhere moves here and the
// other action takes this slot's old key (a swap), so nothing is lost silently.
// Returns the action that changed too, or null.
export function assignKey(b,id,slot,code){
  if(!validCode(code)||code===null)return {ok:false};
  const old=b.keys[id][slot];
  let swapped=null;
  for(const a of ACTIONS){
    const i=b.keys[a.id].indexOf(code);
    if(i<0||a.id===id&&i===slot)continue;
    b.keys[a.id][i]=a.id===id?null:old??null;
    if(a.id!==id)swapped={id:a.id,slot:i,code:old??null};
  }
  b.keys[id][slot]=code;
  return {ok:true,swapped};
}
export function assignButton(b,id,button){
  if(!validButton(button)||button===null)return {ok:false};
  const old=b.pad[id];let swapped=null;
  for(const a of ACTIONS)if(a.id!==id&&b.pad[a.id]===button){b.pad[a.id]=old;swapped={id:a.id,button:old};}
  b.pad[id]=button;
  return {ok:true,swapped};
}
export function clearKey(b,id,slot){
  // Every action keeps at least one key, so the car stays drivable.
  if(b.keys[id].filter(Boolean).length<2)return false;
  b.keys[id][slot]=null;return true;
}

// Printed key names, short enough for a key cap.
const NAMES={Space:'Space',Backspace:'Backspace',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',ShiftLeft:'Shift',ShiftRight:'R Shift',
  ControlLeft:'Ctrl',ControlRight:'R Ctrl',AltLeft:'Alt',AltRight:'Alt Gr',CapsLock:'Caps',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',
  Backslash:'\\',BracketLeft:'[',BracketRight:']',Minus:'-',Equal:'=',Backquote:'`',Delete:'Del',Insert:'Ins',PageUp:'PgUp',PageDown:'PgDn',Home:'Home',End:'End'};
export function keyName(code){
  if(!code)return '';
  if(NAMES[code])return NAMES[code];
  let m=/^Key([A-Z])$/.exec(code);if(m)return m[1];
  m=/^Digit(\d)$/.exec(code);if(m)return m[1];
  m=/^Numpad(.+)$/.exec(code);if(m)return 'Num '+(NAMES[m[1]]??m[1].replace('Add','+').replace('Subtract','-').replace('Multiply','*').replace('Divide','/').replace('Decimal','.'));
  return code.replace(/(Left|Right)$/,'');
}
// The names to print for an action: its keys in slot order.
export const keysFor=(b,id)=>(b.keys[id]??[]).filter(Boolean).map(keyName);

// The live bindings every module shares, and the keyboard translation.
export const bindings=loadBindings();
const canonical=Object.fromEntries(ACTIONS.map(a=>[a.id,a.code]));
const defaultCodes=new Set(ACTIONS.flatMap(a=>a.keys).filter(Boolean));
// The canonical codes the game drives on, by the player's key.
let table=new Map();
export function rebuild(b=bindings){
  table=new Map();
  // A second key lands on the action's second alias (the arrow) where it has
  // one, so holding both of an action's keys and letting one go keeps it held.
  for(const a of ACTIONS)b.keys[a.id].forEach((c,i)=>{if(c)table.set(c,i===1&&a.keys[1]?a.keys[1]:a.code);});
}
rebuild();
const isDefault=b=>ACTIONS.every(a=>a.keys.every((c,i)=>b.keys[a.id][i]===c));
// Translate one key event. Returns the code the game should see: the same
// code (pass through), another code (replace), or null (swallow).
export function translate(code,driving,b=bindings){
  if(!driving||isDefault(b))return code;
  if(table.has(code))return table.get(code);
  // A default driving key the player moved away from does nothing while driving.
  return defaultCodes.has(code)?null:code;
}
const synthetic=new WeakSet();
// Events another input module makes itself (Tools/access.js) are already the game's codes.
export const markSynthetic=e=>{synthetic.add(e);return e;};
const down=new Map();
const driving=()=>{const d=globalThis.document?.body?.dataset;return !!d&&(d.trial==='running'||d.trial==='countdown')&&(d.view??'drive')==='drive';};
export function installKeyboard(scope=globalThis){
  if(!scope.addEventListener||scope.__bindings)return;
  scope.__bindings=true;
  const send=(type,code,e)=>{
    const out=new KeyboardEvent(type,{code,key:e.key,repeat:e.repeat,bubbles:true,cancelable:true,shiftKey:e.shiftKey,ctrlKey:e.ctrlKey,altKey:e.altKey,metaKey:e.metaKey});
    synthetic.add(out);
    (e.target??scope).dispatchEvent(out);
    if(out.defaultPrevented)e.preventDefault();
  };
  for(const type of ['keydown','keyup'])scope.addEventListener(type,e=>{
    if(synthetic.has(e)||e.isComposing||e.target?.matches?.('input,textarea,select')||e.target?.isContentEditable)return;
    // A key keeps the meaning it had when it went down, even if a menu opened since.
    let code;
    if(type==='keydown'){code=e.repeat&&down.has(e.code)?down.get(e.code):translate(e.code,driving());if(!e.repeat)down.set(e.code,code);}
    else{code=down.has(e.code)?down.get(e.code):translate(e.code,driving());down.delete(e.code);}
    if(code===e.code)return;
    e.stopImmediatePropagation();
    if(code===null){e.preventDefault();return;}
    send(type,code,e);
  },true);
  scope.addEventListener('blur',()=>down.clear());
}
// Pad button for an action (Tools/gamepad.js), or -1 if unbound.
export const padButton=(id,b=bindings)=>b.pad[id]??-1;
