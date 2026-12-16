// The benchmark autopilot. Steering input is normalized to the speed-dependent lock.
export function autopilot(drive,cruise=18,look=11){
  const p=drive.pose(), target=drive.at(p.s+look);
  // Weather lane: on a wet road (wet-grip.js) the lock follows its grip, and
  // the cruise drops in time for a bend the wet tyres cannot take at it.
  const mu=drive.wet?.mu;
  if(mu)cruise=Math.min(cruise,wetCruise(drive,p.s,mu));
  const lane=drive.laneAt?.(p.s+look) ?? 4.875+Math.max(0,1-(p.s+look)/54);
  const error=Math.atan2(target.y+Math.cos(target.yaw)*lane-p.y,target.x-Math.sin(target.yaw)*lane-p.x)-p.yaw;
  const lock=Math.min(.55,Math.atan(12.5*(mu??1)*2.47/(1+p.speed*p.speed)));
  // Match the native controller's steady throttle and speed correction.
  const resistance=cruise*(.013+.00031*cruise)+.16+9.81*drive.at(p.s).grade;
  const throttle=Math.max(0,Math.min(1,(resistance+3*(cruise-p.speed))/6.85));
  return {steer:Math.atan(2*2.47*Math.sin(error)/look)/lock, throttle};
}

// The speed for the tightest bend in the next 60 m at 70% of the wet grip.
function wetCruise(drive,s,mu){
  let bend=0;
  for(let x=0;x<=60;x+=5){
    const turn=drive.at(s+x+5).yaw-drive.at(s+x-5).yaw;
    bend=Math.max(bend,Math.abs(turn-2*Math.PI*Math.round(turn/(2*Math.PI)))/10);
  }
  return Math.sqrt(.7*mu*9.81/Math.max(bend,1e-6));
}

export function lapResult(frames,contacts){
  const sorted=frames.slice().sort((a,b)=>a-b);
  const fps=1000*sorted.length/sorted.reduce((a,b)=>a+b,0);
  return fps.toFixed(1)+' FPS  ·  p99 '+sorted[Math.ceil(sorted.length*.99)-1].toFixed(1)+' ms  ·  '+contacts+' contacts';
}

// B-key benchmark: the autopilot drives a fixed 60 s segment in the
// player's camera. It starts at BENCH.start, the heaviest 1.1 km of the
// route on the high tier in Tests/budget.mjs (main plus shadow triangles per
// frame in chase view at dusk; 3200 to 4300 m after round 3, into Varkiza),
// and from rest at the 18 m/s cruise covers about 1.05 km. It waits at its
// start until its first kilometre is warm (Tools/quality.js warmer).
export const BENCH={start:3200,seconds:60};

export class Benchmark{
  constructor(seconds=BENCH.seconds){
    this.limit=seconds*1000;
    // Room for 60 s at 500 Hz without growing.
    this.frames=new Float32Array(Math.ceil(seconds*500));
    this.count=0;this.total=0;this.done=false;
  }
  // Call once per rendered frame with the rAF interval in milliseconds.
  sample(ms){
    if(this.done||!(ms>0))return this.done;
    if(this.count<this.frames.length)this.frames[this.count++]=ms;
    this.total+=ms;
    if(this.total>=this.limit)this.done=true;
    return this.done;
  }
  summary(){
    const sorted=this.frames.slice(0,this.count).sort();
    const n=sorted.length||1;
    return {fps:1000*this.count/(this.total||1),
      p99:sorted[Math.min(n-1,Math.ceil(n*.99)-1)]||0,
      worst:sorted[n-1]||0,frames:this.count,seconds:this.total/1000};
  }
}

// One line the owner can read out, e.g.
// "Bench 60 s: 59.9 fps avg, p99 17.6 ms, worst 24.1 ms · high · 3024×1964 (2×) · chase · Apple M4 Pro"
// The renderer's own name from a WebGL renderer string, e.g.
// "ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)" → "Apple M4 Pro",
// "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002489) Direct3D11 vs_5_0 ps_5_0, D3D11)" → "NVIDIA GeForce RTX 3060 Ti".
export function gpuShort(gpu){
  const inner=String(gpu).replace(/^ANGLE \((.*)\)$/,'$1');
  const parts=inner.split(', ');
  return (parts.length>1?parts[1]:parts[0]).replace(/^ANGLE Metal Renderer: /,'').replace(/\s*\(0x[0-9a-f]+\)/i,'')
    .replace(/\s*Direct3D\d+.*$/,'').replace(/\/PCIe\/SSE2$/,'').trim()||String(gpu);
}
export function benchLine({fps,p99,worst,seconds},{tier,width,height,ratio,view,gpu}){
  const short=gpuShort(gpu);
  return `Bench ${Math.round(seconds)} s: ${fps.toFixed(1)} fps avg, p99 ${p99.toFixed(1)} ms, worst ${worst.toFixed(1)} ms`+
    ` · ${tier} · ${width}×${height} (${+ratio.toFixed(2)}×) · ${view} · ${short}`;
}

// The result line over the game, above the title and settings screens.
// Clipboard writes need a focused page; if the browser refuses, a click on
// the line copies it (a click is a user gesture).
export function benchPanel(doc=globalThis.document){
  const el=doc.createElement('div');
  el.id='bench';
  el.hidden=true;
  el.style.cssText='position:fixed;left:50%;top:2.4vh;transform:translateX(-50%);z-index:6;width:max-content;max-width:94vw;padding:.45em .9em;'+
    'border-radius:.35em;background:#05080de6;color:#f4f6f8;font:500 clamp(11px,1.7vh,17px)/1.35 ui-monospace,Menlo,Consolas,monospace;'+
    'text-align:center;cursor:copy;box-shadow:0 3px 18px #0009';
  doc.body.append(el);
  let line='';
  const label=note=>{el.textContent=line+(note?'  ('+note+')':'');};
  const copy=()=>globalThis.navigator?.clipboard?.writeText(line).then(()=>label('copied'),()=>label('click to copy'))
    ??Promise.resolve(label('click to copy'));
  el.addEventListener('click',e=>{e.stopPropagation();if(line)copy();});
  return {
    get line(){return line;},
    // While the benchmark drives: a quiet countdown in the same place.
    running(seconds){line='';el.hidden=false;el.style.cursor='default';el.textContent='Benchmark · '+Math.ceil(seconds)+' s · Esc to stop';},
    show(text){line=text;el.hidden=false;el.style.cursor='copy';label('');console.log(text);return copy();},
    hide(){if(!line)el.hidden=true;},
    clear(){line='';el.hidden=true;}
  };
}
