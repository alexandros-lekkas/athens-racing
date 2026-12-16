// The driver's local profile: name, totals, best time and the chosen look.
// Every part is open to everyone from the first visit. One versioned localStorage entry; anything missing or corrupt
// falls back to defaults field by field, and the first load seeds the totals
// from what the game already stored (best time, recent runs). Garage lane.
//
// Results come in through record(result). The time trial sends one per
// finished run (Tools/trial.js hooks). Other modes (the modes lane: sectors,
// stages, daily challenge, drift) can send their own:
//   record({mode:'daily', time:412.3, counts:true, clean:false, course:true, extra:{...}})
// `mode` other than 'trial' is kept per mode under results[mode] (runs, best
// time, last extra). Only full-course runs ('trial', or another mode with
// course:true) add to the run and clean-run totals; practice and sector runs
// do not. Distance comes separately through drive(metres) for every mode.
import {cleanLook,DEFAULT_LOOK} from './car-look.js';

export const PROFILE_KEY='athens.profile.v1';
const NAME_KEY='vouliagmeni.name.v1';      // shared with the leaderboard (Tools/scoreboard.js)
const BEST_KEY='vouliagmeni.lomvarda.v1.10307',HISTORY_KEY='vouliagmeni.history.v1.10307';
const COURSE=10300;                        // metres in a full run, for seeding distance

const num=v=>Number.isFinite(v)&&v>=0?v:0;
const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
function blank(){
 return {v:2,totals:{distance:0,runs:0,clean:0},best:null,look:{...DEFAULT_LOOK},results:{},seeded:false};
}
// Read a stored profile into the current shape, keeping every field that reads back.
// Fields of older builds (medals, seen: the retired goals) are ignored.
export function readProfile(raw,rude){
 const p=blank();
 let d=null;
 try{d=typeof raw==='string'?JSON.parse(raw):raw;}catch{}
 if(!d||typeof d!=='object'||Array.isArray(d))return p;
 // Version 2 (December 2026): a look with an option BMW never offered on the
 // G29 takes the nearest real one (cleanLook, Tools/z4-paints.js RETIRED), and
 // the file is saved as version 2. Version 1 files read the same way; a newer
 // file is read for what this build understands.
 const t=d.totals&&typeof d.totals==='object'?d.totals:{};
 p.totals={distance:num(t.distance),runs:count(t.runs),clean:Math.min(count(t.clean),count(t.runs))};
 p.best=Number.isFinite(d.best)&&d.best>0?d.best:null;
 p.look=cleanLook(d.look,rude);
 if(d.results&&typeof d.results==='object')for(const [mode,r] of Object.entries(d.results)){
  if(!/^[a-z][a-z0-9-]{0,23}$/.test(mode)||!r||typeof r!=='object')continue;
  p.results[mode]={runs:count(r.runs),best:Number.isFinite(r.best)&&r.best>0?r.best:null,...(r.extra&&typeof r.extra==='object'?{extra:r.extra}:{})};
 }
 p.seeded=d.seeded===true;
 return p;
}

// The profile bound to a store (localStorage or null). `rude` filters plate text.
export function driverProfile(store,{rude}={}){
 const get=k=>{try{return store?.getItem(k)??null;}catch{return null;}};
 let p=readProfile(get(PROFILE_KEY),rude);
 let dirty=false,lastSave=0;
 // Credit what the game already knew before the profile existed.
 function seed(){
  p.seeded=true;
  let best=null,history=[];
  try{const b=JSON.parse(get(BEST_KEY));if(Array.isArray(b)&&Number.isFinite(b[2])&&b[2]>0)best=b[2];}catch{}
  try{const h=JSON.parse(get(HISTORY_KEY));if(Array.isArray(h))history=h.filter(r=>r&&Number.isFinite(r.time));}catch{}
  const valid=history.filter(r=>r.valid!==false);
  p.totals.runs=Math.max(p.totals.runs,history.length,best?1:0);
  p.totals.clean=Math.max(p.totals.clean,valid.filter(r=>r.impacts===0&&!r.hits).length);
  p.totals.distance=Math.max(p.totals.distance,p.totals.runs*COURSE);
  if(best&&(!p.best||best<p.best))p.best=best;
  save(true);
 }
 function save(now=false){
  dirty=true;
  const t=performance.now?.()??Date.now();
  if(!now&&t-lastSave<10000)return true;
  lastSave=t;dirty=false;
  try{store?.setItem(PROFILE_KEY,JSON.stringify(p));return true;}catch{return false;}
 }
 if(!p.seeded)seed();
 const api={
  get data(){return p;},
  get name(){const n=get(NAME_KEY);return typeof n==='string'&&n.trim()?n.trim():'';},
  get totals(){return p.totals;},
  get best(){return p.best;},
  get look(){return p.look;},
  results:mode=>p.results[mode]??null,
  // Keep the chosen look (any real option; anything else takes the default).
  setLook(look){p.look=cleanLook(look,rude);save(true);return p.look;},
  // Metres driven, any mode. Saved at most every ten seconds (and on finish and page hide).
  drive(metres){if(metres>0&&Number.isFinite(metres)){p.totals.distance+=metres;save();}},
  // One finished run.
  record(r){
   if(!r||typeof r!=='object')return;
   const mode=typeof r.mode==='string'&&/^[a-z][a-z0-9-]{0,23}$/.test(r.mode)?r.mode:'trial';
   const time=Number.isFinite(r.time)&&r.time>0?r.time:null;
   if(mode==='trial'||r.course===true){
    p.totals.runs++;
    if(r.counts&&r.clean)p.totals.clean++;
   }
   if(mode==='trial'){
    // A run driven with automatic braking (feel lane) is never posted and sets no best.
    if(r.counts&&time&&!String(r.assists??'').split(',').includes('autobrake')){
     if(!p.best||time<p.best)p.best=time;
    }
   }else{
    const m=p.results[mode]??={runs:0,best:null};
    m.runs++;
    if(r.counts&&time&&(!m.best||time<m.best))m.best=time;
    if(r.extra&&typeof r.extra==='object')try{m.extra=JSON.parse(JSON.stringify(r.extra));}catch{}
   }
   save(true);
  },
  flush(){if(dirty)save(true);},
 };
 globalThis.addEventListener?.('pagehide',()=>api.flush());
 // A version 1 file is rewritten now, with its look moved to real G29 options.
 if(p.seeded&&(()=>{try{return JSON.parse(get(PROFILE_KEY))?.v!==2;}catch{return false;}})())save(true);
 return api;
}
