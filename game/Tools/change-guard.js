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
const line=(c,how)=>`${label(c.kind,c.to)} ${how} · back to ${label(c.kind,c.from)}`;
// What an undo put back, for the in-memory copy of the settings (Tools/trial.js).
const undone=c=>c.kind==='tier'?{quality:c.saved??'auto'}:{resolution:c.from};

// At start-up, before the stored tier, resolution or multisampling are read
// (startupAntialias calls it first). Undoes once; later calls return the same line.
let recovered=null;
// Tests start several pages in one process.
export function forgetRecovery(){recovered=null;}
export function recoverChange(){
 if(recovered!=null)return recovered;
 const open=read(NOTE,null);
 write(NOTE,null);
 const list=open&&typeof open==='object'?Object.values(open).filter(c=>c?.kind):[];
 for(const c of list){if(c.kind==='tier')fail(c.to);restore(c);}
 return recovered=list.map(c=>line(c,'stopped the page')).join(' · ');
}

// control: Tools/quality.js qualityControl(). Call once it is built. Only
// changes the player makes are guarded; Auto's own drops to a lighter tier are not.
export function guardChanges({control,renderer,say=show}){
 const canvas=renderer.domElement,gl=renderer.getContext();
 // Open changes by kind, each keeping the setting from before its first step.
 let open={},timer=0,checks=0;
 // What is in force now, and the tier choice saved before the last change
 // (so an undo restores the player's choice, or Auto).
 let tier=control.tier,resolution=control.resolution,saved=currentSaved();
 function begin(c){
  const was=open[c.kind];
  open[c.kind]={...c,from:was?.from??c.from,saved:was?was.saved:c.saved,at:performance.now()};
  write(NOTE,open);
  applied();
 }
 function applied(){
  if(!Object.keys(open).length)return;
  clearTimeout(timer);timer=setTimeout(()=>{if(!control.changing)settle();},SETTLE);
  // The new buffers are allocated on the next frames; ask the driver once each.
  checks=3;requestAnimationFrame(check);
 }
 function settle(){clearTimeout(timer);open={};write(NOTE,null);}
 function check(){
  if(control.changing||!Object.keys(open).length||--checks<0)return;
  if(gl.getError?.()===gl.OUT_OF_MEMORY)return undo('ran out of graphics memory');
  requestAnimationFrame(check);
 }
 function undo(how){
  const list=Object.values(open);if(!list.length)return;
  settle();
  for(const c of list){
   restore(c);
   if(c.kind==='tier'){fail(c.to);tier=c.from;control.apply(c.from);saved=currentSaved();}
   else{resolution=c.from;control.setResolution(c.from);}
   try{dispatchEvent(new CustomEvent('settingsundo',{detail:undone(c)}));}catch{}
   try{globalThis.report?.('changeUndone',{kind:c.kind,from:c.from,to:c.to,how});}catch{}
  }
  say(list.map(c=>line(c,how)).join(' · '));
 }
 function tierChanged(name,chosen){
  if(!name||name===tier)return;
  if(chosen)begin({kind:'tier',from:tier,to:name,saved});
  tier=name;saved=currentSaved();
 }
 addEventListener('resize',()=>{
  if(control.resolution===resolution)return;
  begin({kind:'resolution',from:resolution,to:control.resolution});
  resolution=control.resolution;
 });
 // Ordinary reloads and navigation are not crashes.
 addEventListener('pagehide',settle);
 canvas.addEventListener('webglcontextlost',e=>{if(!Object.keys(open).length)return;e.preventDefault();undo('lost the graphics context');});
 return {get open(){return open;},undo,tierChanged,applied};
}
function currentSaved(){
 const s=read(SETTINGS,null);
 if(s&&'quality' in s)return s.quality;
 try{return localStorage.getItem(STORE)??'auto';}catch{return 'auto';}
}

// A non-interactive status, styled alongside the pause menu in tiles-pause.js.
export function show(text){
 if(!text||typeof document==='undefined')return;
 // Wait for the first drawn frame so a note from the last visit is seen.
 if(document.body?.dataset.ready!=='1'){setTimeout(()=>show(text),500);return;}
 let box=document.getElementById('change-note');
 if(!box){
  box=document.createElement('div');
  box.id='change-note';box.setAttribute('role','status');
  box.style.cssText='position:fixed;z-index:31;pointer-events:none;color:white';
  document.body.append(box);
 }
 // Pause has room for a single status row. Keep the full live announcement
 // on the page so it also survives leaving pause before the notice expires.
 const row=document.getElementById('trial-pause-note');
 if(row){
  const restored=Array.from(text.matchAll(/ · back to ([^·]+)/g),m=>m[1].trim());
  const reason=restored.length===1&&text.includes('ran out of graphics memory')?'Memory full · ':'';
  row.textContent=restored.length?reason+'Restored '+restored.join(' · '):text;
 }
 box.textContent=text;box.style.opacity='1';
 clearTimeout(show.timer);show.timer=setTimeout(()=>{
  box.style.opacity='0';
  if(row)row.textContent='';
 },5000);
}
