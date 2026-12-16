import {Ghost,encode,decode} from './ghost.js';

// The player's own runs only. A stored choice this build no longer offers
// (the retired 'next') reads as the default, the best run.
export const ghostRow={id:'ghost',options:['Best','Last','Off']};
const kinds=['best','last','off'];

export class Ghosts extends Ghost {
  constructor(drive,storage){
    super('vouliagmeni.lomvarda.ghost.v1',storage);
    this.drive=drive;
    this.offset=0;
    this.loadRecent();
  }
  // Lane modes: the records of another run (Tools/modes.js RUNS). A stage's
  // recordings start at zero on its first timed metre.
  use(run){
    if(this.course===run)return;
    this.course=run;
    this.key=run.id==='full'?'vouliagmeni.lomvarda.ghost.v1':`vouliagmeni.ghost.${run.store??run.id}.v1`;
    // Only today's challenge keeps a ghost: earlier days' recordings go.
    if(run.store?.startsWith('daily-'))try{
      for(let i=this.storage.length;i--;){const k=this.storage.key(i);if(k?.startsWith('vouliagmeni.ghost.daily-')&&!k.startsWith(this.key))this.storage.removeItem(k);}
    }catch{}
    this.best=null;this.preference=undefined;this.pinned=null;
    try{
      const saved=JSON.parse(this.storage?.getItem(this.key));
      if(saved&&Number.isFinite(saved.time))this.best={time:saved.time,samples:decode(saved.samples),motionEnd:saved.motionEnd};
    }catch{}
    this.loadRecent();
    this.begin();
  }
  loadRecent(){
    this.recent=[];
    this.row=ghostRow;
    try{
      const data=JSON.parse(this.storage?.getItem(this.key+'.recent')??'[]');
      for(const r of data.slice(0,3)){
        if(Number.isFinite(r.time)&&Array.isArray(r.walls)&&r.walls.every(Number.isFinite))
          this.recent.push({...r,samples:decode(r.samples)});
      }
      const kind=this.storage?.getItem(this.key+'.choice');
      if(kinds.includes(kind))this.preference=kind;
    }catch{}
    this.sync(this.best?.time,[]);
  }
  begin(){
    super.begin();
    this.camera=new Ghost('',null);
    this.motionEnd=undefined;
  }
  // The drive clock includes crash charges served so far. The roadside
  // camera needs actual seconds, even during the accelerated part of the clock.
  physicalTime(clock){
    const {wallPenalty=0,recoverPenalty=0,penaltyDue=0}=this.drive;
    return clock-(wallPenalty+recoverPenalty-penaltyDue);
  }
  record(time,pose){
    super.record(time,pose);
    this.lastClock=time;
    this.lastPhysical=this.physicalTime(time);
    this.lastStation=pose.s;
    this.camera.record(this.lastPhysical,pose);
    // Keep at least eight seconds plus the sample before the first pan.
    if(this.camera.run.length>180*6)this.camera.run.splice(0,90*6);
  }
  // Called before trial.tick settles outstanding charges and clears penaltyDue.
  cross(gate){
    if(!this.camera.run.length)return;
    const {s}=this.drive,clock=this.drive.clock-this.offset;
    const fraction=(gate-this.lastStation)/Math.max(1e-6,s-this.lastStation);
    const stamp=(from,to)=>from+(to-from)*fraction;
    this.motionEnd=stamp(this.lastClock,clock);
    this.camera.finish(stamp(this.lastPhysical,this.physicalTime(clock)),this.drive.pose(),false);
  }
  sync(total,walls){
    this.bestWalls=walls;
    this.cursor=0;
  }
  get kind(){return this.preference??'best';}
  choose(kind){
    const index=ghostRow.options.indexOf(kind);
    if(index>=0)kind=kinds[index];
    if(!kinds.includes(kind))throw RangeError('Unknown ghost');
    this.preference=kind;
    this.pinned=null;
    this.cursor=0;
    try{this.storage?.setItem(this.key+'.choice',kind);}catch{}
  }
  // A Runs row is identified by its history timestamp, even after a reload.
  selectRun(date){
    const run=this.recent.find(r=>r.date===date);
    if(!run)return false;
    this.pinned=run;
    this.cursor=0;
    return true;
  }
  get reference(){
    // Drift races no ghost.
    if(this.disabled||this.course?.drift)return null;
    if(this.pinned)return this.pinned;
    if(this.kind==='best')return this.best;
    if(this.kind==='last')return this.recent[0];
    return null;
  }
  get walls(){return this.reference?.walls??(this.kind==='best'?this.bestWalls:[]);}
  complete(time,pose,record,walls,date){
    const motionEnd=this.motionEnd<time-1e-8?this.motionEnd:undefined;
    super.finish(time,pose,record,motionEnd);
    const samples=record?this.best.samples:Float32Array.from(this.run);
    this.recent.unshift({time,samples,walls,date,motionEnd});
    this.recent.length=Math.min(3,this.recent.length);
    this.cursor=0;
    try{
      this.storage?.setItem(this.key+'.recent',JSON.stringify(this.recent.map(r=>({...r,samples:encode(r.samples)}))));
    }catch{}
  }
}

// A stage's rolling start: the autopilot brings the car to its first timed
// metre at `ROLL` m/s (Tools/practice.js).
export const ROLL=25;
