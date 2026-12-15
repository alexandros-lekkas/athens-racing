// Host-side sanity checks for self-reported room results. They never drop a
// result: they return a short flag the room shows beside the time.
//   'fast'      faster than the Z4 can cover the course
//   'distance'  the car skipped part of the course (a jump, or a stretch never seen)
//   'time'      the reported time is shorter than the time the host watched the car move
// Every check is lenient: packet loss, pauses, tows and a late host takeover must not flag
// an honest run.
const BUCKET=100;        // metres of road per coverage cell
const TOP=78;            // m/s: above the Z4's top speed, with slipstream-free margin
export function roomChecks({start,finish}){
  const length=finish-start;
  // A flat-out run at TOP from the line is impossible to beat.
  const fastest=length/TOP;
  let go=null;
  const tracks=new Map();
  return {
    reset(at){go=Number.isFinite(at)?at:null;tracks.clear();},
    // The start time arrived after the round (a guest that may later take over).
    start(at){if(Number.isFinite(at))go=at;},
    // s: the car's road distance; now: room clock in ms.
    observe(id,s,now){
      if(!Number.isFinite(s)||!Number.isFinite(now))return;
      let t=tracks.get(id);
      if(!t)tracks.set(id,t={first:now,firstS:s,lastS:s,last:now,moving:0,jumps:0,seen:new Set(),done:false});
      if(t.done)return;
      if(go==null||now<go){t.lastS=s;t.last=now;t.first=now;t.firstS=s;return;}
      const dt=(now-t.last)/1000,ds=s-t.lastS;
      // Forward faster than any car could go between two packets, beyond tow and loss slack.
      if(ds>TOP*dt+30)t.jumps++;
      // Time the car spent moving forward counts; parked, paused or reversing time does not.
      if(ds>.05*dt)t.moving+=Math.min(dt,1.5);
      const a=Math.floor((Math.min(t.lastS,s)-start)/BUCKET),b=Math.floor((Math.max(t.lastS,s)-start)/BUCKET);
      // Cells between two close packets count as covered; a long gap covers nothing.
      if(dt<1.6)for(let k=a;k<=b;k++)t.seen.add(k);else t.seen.add(b);
      t.lastS=s;t.last=now;
      if(s>=finish)t.done=true;
    },
    judge(id,time,now){
      if(time<fastest)return 'fast';
      const t=tracks.get(id);
      if(!t||go==null)return null;
      if(t.jumps)return 'distance';
      // Coverage from where this host began watching (a takeover starts mid-course).
      const from=Math.max(0,Math.floor((t.firstS-start)/BUCKET)+1),to=Math.floor(length/BUCKET)-1;
      let missing=0;
      for(let k=from;k<=to;k++)if(!t.seen.has(k))missing++;
      if(to-from>10&&missing>Math.max(3,(to-from)*.04))return 'distance';
      // Only when this host watched from the start: the car moved for longer than it claims.
      if(t.first<=go+2000&&t.moving>time*1.03+4)return 'time';
      return null;
    },
    track:id=>tracks.get(id)
  };
}
