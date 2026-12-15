import {autopilot} from './lap.js';
import {sectorSpans} from './modes.js';

// A rolling start into one landmark sector (Tools/modes.js).
export class Practice {
  constructor(course){this.course=course;this.spans=sectorSpans(course);}
  start(sector){
    const span=this.spans[sector-1];
    if(!Number.isInteger(sector)||!span)throw RangeError('Sector must be 1 to '+this.spans.length);
    this.sector=sector;
    this.entry=span.from;
    this.exit=span.to;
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
