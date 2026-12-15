import {autopilot} from './lap.js';
import {sectorSpans} from './modes.js';
import {ROLL} from './ghosts.js';

// One landmark sector on its own (Tools/modes.js): a stage. The first starts
// from the grid like the full run; the others roll up to their first timed
// metre on the autopilot at ROLL m/s and time from there.
export class Practice {
  constructor(course){this.course=course;this.spans=sectorSpans(course);}
  start(sector){
    const span=this.spans[sector-1];
    if(!Number.isInteger(sector)||!span)throw RangeError('Sector must be 1 to '+this.spans.length);
    this.sector=sector;
    this.entry=span.from;
    this.exit=span.to;
    this.standing=span.from<=this.course.start+1e-6;
  }
  // A run from Tools/modes.js RUNS: a stage starts its sector, the full course clears it.
  use(run){
    if(run?.stage)this.start(run.stage);
    else this.sector=null;
  }
  reset(drive){
    this.previous=drive.s;
    this.last=0;
    // From the grid the clock starts on GO, as in the full run.
    this.zero=this.standing?0:null;
    if(this.standing)return;
    drive.s=this.entry-200;
    drive.offset=drive.laneAt(drive.s);
    drive.speed=drive.wheelSpeed=ROLL;
    drive.world?.clearCar(drive);
    this.previous=drive.s;
  }
  roll(drive,dt){
    const controls={...autopilot(drive,ROLL),brake:0};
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
