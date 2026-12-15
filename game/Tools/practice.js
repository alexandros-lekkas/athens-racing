import {autopilot} from './lap.js';

export function predict(stamp,n,bests){
  const remaining=bests?.slice(n);
  return remaining?.length===3-n&&remaining.every(Number.isFinite)
    ?remaining.reduce((sum,t)=>sum+t,stamp):null;
}

export class Practice {
  constructor(course){this.course=course;}
  start(sector){
    if(![1,2,3].includes(sector))throw RangeError('Sector must be 1, 2 or 3');
    this.sector=sector;
    const {start,finish}=this.course;
    const span=(finish-start)/3;
    this.entry=start+span*(sector-1);
    this.exit=start+span*sector;
  }
  reset(drive){
    drive.s=this.entry-150;
    drive.offset=drive.laneAt(drive.s);
    drive.speed=drive.wheelSpeed=18;
    drive.world?.clearCar(drive);
    this.previous=drive.s;
    this.last=0;
    this.zero=null;
  }
  roll(drive,dt){
    const controls={...autopilot(drive),brake:0};
    drive.tick(dt,controls);
    return controls;
  }
  // Interpolate both gates on the drive clock. Reversing over the first
  // gate after arming cannot restart the timer.
  sample({s,clock}){
    const stamp=gate=>this.last+(clock-this.last)*(gate-this.previous)/(s-this.previous);
    if(this.zero==null&&s>=this.entry)this.zero=stamp(this.entry);
    const done=s>=this.exit;
    const seconds=this.zero==null?null:(done?stamp(this.exit):clock)-this.zero;
    this.last=clock;
    this.previous=s;
    return {seconds,done};
  }
}
