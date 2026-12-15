import {Ghost,encode,decode,medalGhost} from './ghost.js';
import {TIERS} from './settings.js';
import author from '../Content/ghosts/author.json' with {type:'json'};
import gold from '../Content/ghosts/gold.json' with {type:'json'};
import silver from '../Content/ghosts/silver.json' with {type:'json'};
import bronze from '../Content/ghosts/bronze.json' with {type:'json'};

const recordings={author,gold,silver,bronze};
export const ghostRow={id:'ghost',options:['Best','Last','Next medal','Off']};
const kinds=['best','last','next','off'];

export class Ghosts extends Ghost {
  constructor(drive,storage){
    super('vouliagmeni.lomvarda.ghost.v1',storage);
    this.drive=drive;
    this.medals={};
    this.recent=[];
    this.row=ghostRow;
    try{
      const data=JSON.parse(storage?.getItem(this.key+'.recent')??'[]');
      for(const r of data.slice(0,3)){
        if(Number.isFinite(r.time)&&Array.isArray(r.walls)&&r.walls.every(Number.isFinite))
          this.recent.push({...r,samples:decode(r.samples)});
      }
      const kind=storage?.getItem(this.key+'.choice');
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
    const {clock,s}=this.drive;
    const fraction=(gate-this.lastStation)/Math.max(1e-6,s-this.lastStation);
    const stamp=(from,to)=>from+(to-from)*fraction;
    this.motionEnd=stamp(this.lastClock,clock);
    this.camera.finish(stamp(this.lastPhysical,this.physicalTime(clock)),this.drive.pose(),false);
  }
  sync(total,walls){
    // Use the official (penalised) time, including ties at display precision.
    this.tier=TIERS.findLast(t=>total==null||Math.round(total*1000)>t.time*1000)??TIERS[0];
    this.bestWalls=walls;
    this.cursor=0;
  }
  get kind(){return this.preference??(this.best?'best':'next');}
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
    if(this.disabled)return null;
    if(this.pinned)return this.pinned;
    if(this.kind==='best')return this.best;
    if(this.kind==='last')return this.recent[0];
    if(this.kind==='next'){
      const id=this.tier.id;
      return this.medals[id]??=medalGhost(recordings[id],this.drive);
    }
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
