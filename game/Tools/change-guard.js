// A Graphics or Resolution change that the GPU cannot take must cost one
// setting, not the page, and never twice (owner, 16 December: switching
// presets on a Mac crashed the tab).
//
// While a change settles (SETTLE ms) it is written down in storage. If in
// that time the WebGL context is lost or the driver reports OUT_OF_MEMORY,
// the previous setting comes back at once and the player reads one line.
// If the page itself dies (a GPU process or tab kill), the note is still
// there at the next start: recoverChange() puts the previous setting back
// in storage before the tier is chosen. A tier that failed is remembered,
// and Auto never starts above it on this browser again.
//
// Tools/context-guard.js (mobile lane) owns the lost-context screen and the
// reload button; this only decides which settings to undo, so the two run
// side by side.
const NOTE='vouliagmeni.change',FAILED='vouliagmeni.failedTiers',SETTINGS='vouliagmeni.settings.v1',STORE='vouliagmeni.quality';
export const SETTLE=8000;
const NAMES={potato:'Potato',low:'Low',medium:'Medium',high:'High',auto:'Recommended'};
const label=(kind,v)=>kind==='tier'?NAMES[v]??v:v==='auto'?'Auto resolution':v==='native'?'Native resolution':v+'p';

function read(key,fallback){try{return JSON.parse(localStorage.getItem(key)??'null')??fallback;}catch{return fallback;}}
function write(key,value){try{value==null?localStorage.removeItem(key):localStorage.setItem(key,JSON.stringify(value));}catch{}}

export function failedTiers(){const f=read(FAILED,[]);return Array.isArray(f)?f:[];}
function fail(tier){const f=failedTiers();if(!f.includes(tier))write(FAILED,[...f,tier]);}

// Put a setting back in storage, where Settings and the next start read it.
function restore({kind,from,saved}){
 const s=read(SETTINGS,null);
 if(kind==='tier'){
  if(s&&'quality' in s){s.quality=saved??'auto';write(SETTINGS,s);}
  try{saved&&saved!=='auto'?localStorage.setItem(STORE,saved):localStorage.removeItem(STORE);}catch{}
 }else if(s){s.resolution=from;write(SETTINGS,s);}
}
const line=(c,how)=>`${label(c.kind,c.to)} ${how} · back to ${label(c.kind,c.kind==='tier'?c.saved??c.from:c.from)}`;

// At start-up, before the stored tier and resolution are read. Returns the
// line to show, or ''.
export function recoverChange(){
 const c=read(NOTE,null);
 if(!c)return '';
 write(NOTE,null);
 if(c.kind==='tier')fail(c.to);
 restore(c);
 return line(c,'stopped the page');
}

// control: Tools/quality.js qualityControl(). Call once it is built.
export function guardChanges({control,renderer,say=show}){
 const canvas=renderer.domElement,gl=renderer.getContext();
 let open=null,timer=0,checks=0;
 // What is in force now, and the tier choice saved before the last change
 // (so an undo restores the player's choice, or Auto).
 let tier=control.tier,resolution=control.resolution,saved=currentSaved();
 function begin(c){
  open={...c,at:performance.now()};
  write(NOTE,open);
  clearTimeout(timer);timer=setTimeout(settle,SETTLE);
  // The new buffers are allocated on the next frames; ask the driver once each.
  checks=3;requestAnimationFrame(check);
 }
 function settle(){clearTimeout(timer);open=null;write(NOTE,null);}
 function check(){
  if(!open||--checks<0)return;
  if(gl.getError?.()===gl.OUT_OF_MEMORY)return undo('ran out of graphics memory');
  requestAnimationFrame(check);
 }
 function undo(how){
  const c=open;if(!c)return;
  settle();
  restore(c);
  if(c.kind==='tier'){fail(c.to);tier=c.from;saved=currentSaved();control.apply(c.from);}
  else{resolution=c.from;control.setResolution(c.from);}
  say(line(c,how));
  try{globalThis.report?.('changeUndone',{kind:c.kind,from:c.from,to:c.to,how});}catch{}
 }
 control.onChange((s,name)=>{
  if(!name||name===tier)return;
  begin({kind:'tier',from:tier,to:name,saved});
  tier=name;saved=currentSaved();
 });
 addEventListener('resize',()=>{
  if(control.resolution===resolution)return;
  begin({kind:'resolution',from:resolution,to:control.resolution});
  resolution=control.resolution;
 });
 // Ordinary reloads and navigation are not crashes.
 addEventListener('pagehide',settle);
 canvas.addEventListener('webglcontextlost',e=>{if(!open)return;e.preventDefault();undo('lost the graphics context');});
 return {get open(){return open;},undo};
}
function currentSaved(){
 const s=read(SETTINGS,null);
 if(s&&'quality' in s)return s.quality;
 try{return localStorage.getItem(STORE)??'auto';}catch{return 'auto';}
}

// One line at the top of the screen for a few seconds.
export function show(text){
 if(!text||typeof document==='undefined')return;
 // Wait for the first drawn frame so a note from the last visit is seen.
 if(document.body?.dataset.ready!=='1'){setTimeout(()=>show(text),500);return;}
 let box=document.getElementById('change-note');
 if(!box){
  box=document.createElement('div');
  box.id='change-note';box.setAttribute('role','status');
  box.style.cssText='position:fixed;top:max(14px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:31;padding:.55em 1em;background:#070b11d9;color:#fff;font:600 15px/1.2 "Inter",system-ui,sans-serif;letter-spacing:.02em;pointer-events:none;transition:opacity .4s';
  document.body.append(box);
 }
 box.textContent=text;box.style.opacity='1';
 clearTimeout(show.timer);show.timer=setTimeout(()=>{box.style.opacity='0';},5000);
}
