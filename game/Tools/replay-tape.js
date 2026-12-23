// Full-run replays: the recorder that runs beside the drive, and the compact
// binary format shared by the game, the share links and the Worker
// (Tools/leaderboard/ghost-store.js checks uploaded runs with decodeTape).
//
// A tape samples the displayed car 20 times a second of physical time (the
// drive clock minus penalty seconds served, so a replay moves at the speed
// the car did). Each sample is a row of integers (CHANNELS: road station and
// offset in cm, angles in fractions of a radian, and so on). Angles and
// heights are stored relative to the road at that station, so they stay
// small. Sparse events (impacts, damage, knocked objects, rail dents) carry
// their own times.
//
// The file: "ART" + version byte, then a deflate-raw stream of a u32 JSON
// length, the JSON {meta, events}, then each channel in turn as zigzag
// varints of its first or second differences. Column order and differences
// keep a ten-minute run near 100 KB before compression and a fraction of it
// after (Tests/replay-tape.mjs measures it).
export const RATE=20;
export const VERSION=1;
const MAGIC=[65,82,84];
// [name, scale (units per stored step), difference order]
export const CHANNELS=[
  ['s',100,2],['offset',100,2],['yaw',4000,2],['z',1000,1],['pitch',2000,1],['roll',2000,1],
  ['bodyPitch',4000,1],['bodyRoll',4000,1],['axleUp',1000,1],['axlePitch',4000,1],['axleForward',1000,1],
  ['groundLift',1000,1],['lift0',1000,1],['lift1',1000,1],['lift2',1000,1],['lift3',1000,1],
  ['steer',2000,1],['speed',100,1],['rpm',.1,1],['gear',1,1],['throttle',100,1],['flags',1,1],
  ['clock',1000,2],['rearSlip',1000,1],['frontSlipAngle',1000,1],['rearSlipAngle',1000,1],
  ['lockup',100,1],['scrape',100,1],['lateral',100,1],['yawRate',1000,1],['surface',1,1],
];
export const CH=Object.fromEntries(CHANNELS.map(([name],i)=>[name,i]));
const WIDTH=CHANNELS.length;
// flags
export const BRAKE=1,HANDBRAKE=2,SUBMERGED=4,CUT=8,TOUCHING=16;
// Sanity limits for anything decoded (a shared link or an upload).
export const LIMITS={maxBytes:256*1024,maxFrames:RATE*60*25,maxEvents:4000};

const wrap=x=>x-2*Math.PI*Math.round(x/(2*Math.PI));

// ---- Recorder ---------------------------------------------------------------
// One per page. begin() at the start of a run, frame() every drawn frame while
// the clock runs, end() at the line. Nothing is allocated per frame: values go
// into a growing Int32Array and the previous frame's raw values are kept for
// interpolation onto the 20 Hz grid.
export class Tape {
  constructor(){
    this.prev=new Float64Array(WIDTH);
    this.cur=new Float64Array(WIDTH);
    this.data=new Int32Array(WIDTH*RATE*120);
    this.reset();
  }
  reset(){
    this.n=0;this.events=[];this.on=false;this.prevT=-1;this.meta=null;this.cut=false;
    this.seen=null;this.lastS=null;
  }
  // drive: the Drive; meta: anything to keep with the run (paint, light...).
  begin(drive,meta={}){
    this.reset();
    this.on=true;
    // start and finishAt: the course's stations (the caller's); from: where this run began.
    this.meta={course:meta.course??'',from:drive.s,...meta};
    const D=drive.damage,W=drive.world;
    // Serial numbers seen so far: only what happens during the run is kept.
    this.seen={impact:drive.impact?.id??0,damage:D?.serial??0,reset:D?.reset??0,
      event:W?.eventSerial??0,mark:W?.markSerial??0};
  }
  // Physical seconds since the start: the drive clock without penalty time served.
  static physical(drive){
    const {wallPenalty=0,recoverPenalty=0,penaltyDue=0}=drive;
    return drive.clock-(wallPenalty+recoverPenalty-penaltyDue);
  }
  frame(drive,p,brake=0,throttle=0){
    if(!this.on)return;
    // Physical time never runs back (the trial clears penaltyDue at the line).
    const t=Math.max(Tape.physical(drive),this.prevT);
    if(!(t>=0))return;
    const c=this.cur,f=drive.at(p.s),chord=drive.axleChord(p.s);
    c[0]=p.s;c[1]=drive.offset;c[2]=wrap(p.yaw-f.yaw);c[3]=p.z-chord.z;
    c[4]=p.pitch+(p.groundPitch||0)-chord.pitch;c[5]=p.groundRoll||0;
    c[6]=p.bodyPitch||0;c[7]=p.bodyRoll||0;c[8]=p.axleUp||0;c[9]=p.axlePitch||0;c[10]=p.axleForward||0;
    c[11]=p.groundLift||0;
    const L=p.wheelLift;c[12]=L?.[0]||0;c[13]=L?.[1]||0;c[14]=L?.[2]||0;c[15]=L?.[3]||0;
    c[16]=p.steer||0;c[17]=p.speed||0;c[18]=p.rpm||0;c[19]=p.speed<-.01?-1:(p.gear??0);c[20]=throttle||0;
    c[21]=(brake>0?BRAKE:0)|(p.handbrake?HANDBRAKE:0)|(p.submerged?SUBMERGED:0)|(p.touching?TOUCHING:0);
    c[22]=drive.clock;c[23]=p.rearSlip||0;c[24]=p.frontSlipAngle||0;c[25]=p.rearSlipAngle||0;
    c[26]=p.lockup||0;c[27]=p.scrape||0;c[28]=p.lateral||0;c[29]=p.yawRate||0;
    const S=p.surface;c[30]=S?(S[0]&15)|(S[1]&15)<<4|(S[2]&15)<<8|(S[3]&15)<<12:0;
    // A recover or tow moves the car without driving there: don't blend across.
    const jump=this.lastS!=null&&Math.abs(p.s-this.lastS)>Math.max(8,Math.abs(p.speed)*.5+4);
    this.lastS=p.s;
    this.poll(drive,t);
    // A jump between two samples still marks the next one.
    if(jump)this.cut=true;
    if(this.cut)c[21]|=CUT;
    if(this.prevT<0||jump){
      while(this.on&&this.n<=t*RATE+1e-9)this.push(c,c,1);
    }else{
      const a=this.prevT,span=t-a;
      while(this.on&&this.n/RATE<=t+1e-9){
        const u=span>1e-9?(this.n/RATE-a)/span:1;
        this.push(this.prev,c,Math.max(0,Math.min(1,u)));
      }
    }
    this.prevT=t;
    this.prev.set(c);
  }
  push(a,b,u){
    // The cap ends the recording (the loops in frame() stop when it is off).
    if(this.n>=LIMITS.maxFrames){this.on=false;return;}
    if((this.n+1)*WIDTH>this.data.length){
      const grown=new Int32Array(this.data.length*2);grown.set(this.data);this.data=grown;
    }
    const o=this.n*WIDTH;
    for(let k=0;k<WIDTH;k++){
      const [,scale]=CHANNELS[k];
      let v;
      if(k===2||k===4||k===5)v=a[k]+wrap(b[k]-a[k])*u;   // yaw, and a car that rolls over
      else if(k===19||k===21||k===30)v=u<.5?a[k]:b[k];
      else v=a[k]+(b[k]-a[k])*u;
      this.data[o+k]=Math.round(v*scale);
    }
    // One sample carries the jump; the ones after it blend again.
    if(this.data[o+21]&CUT){this.cut=false;a[21]&=~CUT;b[21]&=~CUT;}
    this.n++;
  }
  // Sparse events, by serial number, each stamped with physical seconds.
  poll(drive,t){
    const s=this.seen,E=this.events;
    if(E.length>=LIMITS.maxEvents)return;
    const r=x=>Math.round(x*1000)/1000;
    const I=drive.impact;
    if(I&&I.id!==s.impact){
      s.impact=I.id;
      E.push({t:r(t),type:'impact',kind:I.kind,material:I.material,strength:r(I.strength),dv:r(I.dv),x:r(I.x),y:r(I.y),z:r(I.z)});
    }
    const D=drive.damage;
    if(D){
      if(D.reset!==s.reset){s.reset=D.reset;s.damage=D.serial;E.push({t:r(t),type:'repair'});}
      if(D.serial!==s.damage){
        const first=Math.max(s.damage+1,D.serial-D.events.length+1);
        for(let id=first;id<=D.serial;id++){
          const e=D.events[(id-1)%D.events.length];
          if(e.id!==id)continue;
          E.push({t:r(t),type:'damage',zone:e.zone,lx:r(e.lx),ly:r(e.ly),nx:r(e.nx),ny:r(e.ny),dv:r(e.dv),slide:r(e.slide),kind:e.kind,
            // The state the dents module reads, after this event.
            lamp:[...D.lamp],mirror:[...D.mirror],crack:[...D.crack],wobble:[...D.wobble].map(r),loose:D.loose,bonnet:r(D.bonnet),steam:r(D.steam)});
        }
        s.damage=D.serial;
      }
    }
    const W=drive.world;
    if(W?.events&&W.eventSerial!==s.event){
      const first=Math.max(s.event+1,W.eventSerial-W.events.length+1);
      for(let id=first;id<=W.eventSerial;id++){
        const e=W.events[(id-1)%W.events.length];
        if(e.id!==id)continue;
        const body=W.bodies.indexOf(e.body);
        E.push({t:r(t),type:'knock',body,vx:r(e.vx),vy:r(e.vy),vz:r(e.vz),spin:r(e.spin),strength:r(e.strength),x:r(e.x),y:r(e.y)});
      }
      s.event=W.eventSerial;
    }
    if(W?.marks&&W.markSerial!==s.mark){
      const first=Math.max(s.mark+1,W.markSerial-W.marks.length+1);
      for(let id=first;id<=W.markSerial;id++){
        const e=W.marks[(id-1)%W.marks.length];
        if(e.id!==id)continue;
        E.push({t:r(t),type:'mark',mark:e.type,x:r(e.x),y:r(e.y),z:r(e.z),dx:r(e.dx),dy:r(e.dy),a:r(e.a),b:r(e.b)});
      }
      s.mark=W.markSerial;
    }
  }
  // At the line: the last sample, the official time and the run's facts.
  end(drive,p,extra={}){
    if(!this.on)return null;
    this.frame(drive,p);
    // The line itself: one more sample unless the last one already is the line.
    if(this.n&&this.data[(this.n-1)*WIDTH]!==Math.round(p.s*100))this.push(this.cur,this.cur,1);
    this.on=false;
    Object.assign(this.meta,extra,{end:Tape.physical(drive),finish:drive.s});
    return this.snapshot();
  }
  // A decoded-shape copy of what is recorded so far (for playback without encoding).
  snapshot(){
    const n=this.n,ch=CHANNELS.map(()=>new Int32Array(n));
    for(let i=0;i<n;i++)for(let k=0;k<WIDTH;k++)ch[k][i]=this.data[i*WIDTH+k];
    return {version:VERSION,rate:RATE,n,ch,meta:{...this.meta},events:this.events.slice()};
  }
  // Bytes in use while recording (the Int32 rows and the events).
  get bytes(){return this.data.byteLength+this.events.length*160;}
}

// ---- Encoding ---------------------------------------------------------------
function varint(out,v){
  v=v<0?(-v*2-1):v*2;
  while(v>=128){out.push((v%128)|128);v=Math.floor(v/128);}
  out.push(v);
}
export function packColumns(tape){
  const out=[];
  for(let k=0;k<CHANNELS.length;k++){
    const a=tape.ch[k],order=CHANNELS[k][2];
    let p1=0,p2=0;
    for(let i=0;i<tape.n;i++){
      const v=a[i];
      const d=order===2?v-2*p1+p2:v-p1;
      varint(out,d);
      p2=p1;p1=v;
    }
  }
  return Uint8Array.from(out);
}
async function stream(bytes,make){
  const s=new Blob([bytes]).stream().pipeThrough(make);
  return new Uint8Array(await new Response(s).arrayBuffer());
}
export async function encodeTape(tape){
  const json=new TextEncoder().encode(JSON.stringify({n:tape.n,rate:tape.rate,meta:tape.meta,events:tape.events}));
  const cols=packColumns(tape);
  const body=new Uint8Array(4+json.length+cols.length);
  new DataView(body.buffer).setUint32(0,json.length,true);
  body.set(json,4);body.set(cols,4+json.length);
  const packed=await stream(body,new CompressionStream('deflate-raw'));
  const out=new Uint8Array(4+packed.length);
  out.set(MAGIC);out[3]=VERSION;out.set(packed,4);
  return out;
}
// Throws on anything malformed. The caller limits the input size.
export async function decodeTape(bytes){
  bytes=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(bytes.length<8||bytes.length>LIMITS.maxBytes)throw Error('replay size');
  if(bytes[0]!==MAGIC[0]||bytes[1]!==MAGIC[1]||bytes[2]!==MAGIC[2])throw Error('replay magic');
  if(bytes[3]!==VERSION)throw Error('replay version');
  // Inflate with a ceiling, so a small upload can't expand without bound.
  const reader=new Blob([bytes.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts=[];let total=0;
  const ceiling=CHANNELS.length*LIMITS.maxFrames*5+LIMITS.maxEvents*400+4096;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    total+=value.length;
    if(total>ceiling){reader.cancel();throw Error('replay size');}
    parts.push(value);
  }
  const body=new Uint8Array(total);let at=0;
  for(const p of parts){body.set(p,at);at+=p.length;}
  const length=new DataView(body.buffer).getUint32(0,true);
  if(length>body.length-4)throw Error('replay json');
  const head=JSON.parse(new TextDecoder().decode(body.subarray(4,4+length)));
  const n=head?.n;
  if(!Number.isSafeInteger(n)||n<2||n>LIMITS.maxFrames||head.rate!==RATE)throw Error('replay frames');
  if(!Array.isArray(head.events)||head.events.length>LIMITS.maxEvents)throw Error('replay events');
  if(!head.meta||typeof head.meta!=='object')throw Error('replay meta');
  const ch=CHANNELS.map(()=>new Int32Array(n));
  let i=4+length;
  for(let k=0;k<CHANNELS.length;k++){
    const order=CHANNELS[k][2],a=ch[k];
    let p1=0,p2=0;
    for(let j=0;j<n;j++){
      let v=0,mul=1,b;
      do{
        if(i>=body.length)throw Error('replay truncated');
        b=body[i++];v+=(b&127)*mul;mul*=128;
        if(mul>2**49)throw Error('replay varint');
      }while(b&128);
      const d=v%2?-(v+1)/2:v/2;
      const x=order===2?d+2*p1-p2:d+p1;
      if(!Number.isSafeInteger(x)||x>2**31-1||x<-(2**31))throw Error('replay value');
      a[j]=x;p2=p1;p1=x;
    }
  }
  if(i!==body.length)throw Error('replay trailing');
  return {version:VERSION,rate:RATE,n,ch,meta:head.meta,events:head.events};
}

// ---- Text for storage and links ---------------------------------------------
export function toBase64(bytes){
  let s='';
  for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
}
export function fromBase64(text){
  const raw=atob(text),out=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
  return out;
}

// ---- Reading a tape ---------------------------------------------------------
// The value of channel k at frame i, in its own units.
export const value=(tape,k,i)=>tape.ch[k][i]/CHANNELS[k][1];
export const duration=tape=>(tape.n-1)/tape.rate;

// The ghost the game already races (Tools/ghost.js): [clock, x, y, z, yaw, s]
// at 10 Hz of clock time, rebuilt against the same road. drive: anything with
// at(s) and axleChord(s).
export function ghostSamples(tape,drive){
  const out=[],step=tape.rate/10,clock=tape.ch[CH.clock];
  const push=i=>{
    const s=value(tape,CH.s,i),f=drive.at(s),o=value(tape,CH.offset,i);
    out.push(clock[i]/1000,f.x-Math.sin(f.yaw)*o,f.y+Math.cos(f.yaw)*o,drive.axleChord(s).z+value(tape,CH.z,i),
      f.yaw+value(tape,CH.yaw,i),s);
  };
  for(let i=0;i<tape.n;i+=step)push(i);
  if((tape.n-1)%step)push(tape.n-1);
  // The ghost format wants strictly increasing times; a recover at rest can repeat one.
  for(let j=6;j<out.length;j+=6)if(!(out[j]>out[j-6]))out[j]=out[j-6]+1e-3;
  return {time:(tape.meta.ms??clock[tape.n-1])/1000,samples:Float32Array.from(out)};
}
