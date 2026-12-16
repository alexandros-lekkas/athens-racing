// What the car did to itself and the roadside, replayed in time: dents,
// broken lamps and loose parts (Tools/damage.js reads drive.damage), knocked
// posts and bent rails (Tools/debris.js reads world.events and world.marks).
// Both modules follow serial numbers, so a replay swaps in its own lists and
// moves the serials; a rewind bumps the reset counters, which makes them put
// everything back and apply the list again from the start.
//
// Leaving takes two frames: first everything up to the end of the run is
// applied (the state the results screen showed), then the serials jump to
// the live values over lists that can't match them, so debris and damage
// catch up without repeating anything, then the live lists come back.
export function replayWorld(drive,player){
  const D=drive.damage,W=drive.world;
  const events=player.events;
  // Lists in the shape the modules read; ids from 1. Never empty.
  const damage=[],knocks=[],marks=[];
  const repairs=[];
  for(const e of events){
    if(e.type==='damage')damage.push({...e,id:damage.length+1});
    else if(e.type==='repair')repairs.push({t:e.t,serial:damage.length});
    else if(e.type==='knock'&&W?.bodies[e.body])knocks.push({...e,body:W.bodies[e.body],id:knocks.length+1});
    else if(e.type==='mark')marks.push({type:e.mark,x:e.x,y:e.y,z:e.z,dx:e.dx,dy:e.dy,a:e.a,b:e.b,t:e.t,id:marks.length+1});
  }
  const pad=list=>list.length?list:[{id:-1,t:Infinity}];
  const count=(list,t)=>{let n=0;while(n<list.length&&list[n].t<=t)n++;return n;};
  let saved=null,phase='off',at=-1,pending=null,wait=0,ending=false;
  // Damage fields that the replay overwrites.
  const FIELDS=['zone','lamp','mirror','crack','wobble','loose','bonnet','steam','rub','drivetrain','events','serial'];
  function enter(){
    if(phase!=='off'||!D||!W)return;
    saved={damage:Object.fromEntries(FIELDS.map(k=>[k,D[k]])),
      events:W.events,eventSerial:W.eventSerial,eventCount:W.eventCount,marks:W.marks,markSerial:W.markSerial};
    D.zone=new Float32Array(6);D.lamp=new Uint8Array(4);D.mirror=new Uint8Array(2);D.crack=new Uint8Array(2);D.wobble=new Float32Array(4);
    D.loose=D.bonnet=D.steam=D.rub=D.drivetrain=0;
    D.events=pad(damage);
    W.events=pad(knocks);W.marks=pad(marks);
    phase='on';at=-1;ending=false;
    seek(0,true);
  }
  // Show the state at time t. back: t is earlier than the last call.
  function seek(t,back=t<at){
    if(phase!=='on')return;
    if(back||pending!=null){
      // Everything back to new, applied again from the start (next frame).
      const repair=repairs.findLast(r=>r.t<=t);
      D.serial=repair?repair.serial:0;D.reset++;
      W.eventSerial=W.eventCount=0;W.markSerial=0;W.resetSerial=(W.resetSerial||0)+1;
      D.lamp.fill(0);D.mirror.fill(0);D.crack.fill(0);D.wobble.fill(0);D.loose=D.bonnet=D.steam=0;
      // The modules see the reset on the next update, the events the one after.
      pending=t;at=t;wait=1;
      return;
    }
    at=t;
    const crossed=repairs.find(r=>r.t<=t&&r.serial>D.serial);
    if(crossed){D.serial=crossed.serial;D.reset++;D.lamp.fill(0);D.mirror.fill(0);D.crack.fill(0);D.wobble.fill(0);D.loose=D.bonnet=D.steam=0;return;}
    const n=count(damage,t);
    if(n>D.serial){
      D.serial=n;
      const last=damage[n-1];
      D.lamp.set(last.lamp);D.mirror.set(last.mirror);D.crack.set(last.crack);D.wobble.set(last.wobble);
      D.loose=last.loose;D.bonnet=last.bonnet;D.steam=last.steam;
    }
    W.eventSerial=Math.max(W.eventSerial,count(knocks,t));
    W.markSerial=Math.max(W.markSerial,count(marks,t));
  }
  // Once a frame, before Tools/damage.js and Tools/debris.js update.
  function frame(t){
    if(phase==='on'){
      if(pending!=null){
        if(wait>0){wait--;return;}
        const goal=pending;pending=null;seek(goal,false);
        if(ending)phase='end';
        return;
      }
      seek(t,t<at);
    }else if(phase==='end'){
      // The modules have applied the whole run: hand the live counters back.
      W.eventSerial=saved.eventSerial;W.markSerial=saved.markSerial;
      phase='restore';
    }else if(phase==='restore'){
      W.events=saved.events;W.marks=saved.marks;W.eventCount=saved.eventCount;
      for(const k of FIELDS)if(k!=='serial')D[k]=saved.damage[k];
      saved=null;phase='off';
    }
  }
  // Apply the rest of the run, then give the live state back over two frames.
  function leave(){
    if(phase!=='on')return;
    ending=true;
    if(pending!=null){pending=Infinity;return;}
    seek(Infinity,false);
    phase='end';
  }
  // A reset during or just after a replay: the live lists and counters back
  // now, untouched by the replay, for the drive's reset to clear as usual.
  function abort(){
    if(phase==='off'||!saved)return;
    W.events=saved.events;W.marks=saved.marks;W.eventCount=saved.eventCount;
    W.eventSerial=saved.eventSerial;W.markSerial=saved.markSerial;
    for(const k of FIELDS)D[k]=saved.damage[k];
    saved=null;phase='off';pending=null;ending=false;
  }
  return {enter,leave,abort,frame,seek,get busy(){return phase!=='off';},counts:{damage:damage.length,knocks:knocks.length,marks:marks.length}};
}
