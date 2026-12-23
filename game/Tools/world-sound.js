// All continuous voices use Motor's AudioParam slots. Only discrete events
// create sources after decode. See docs/audio-sources.md for the recordings.
import {tune} from './rear-drive.js';
import {Z4, brakeDemand} from './z4.js';

const unit = x => Math.max(0, Math.min(1, x));
const ramp = (x, a, b) => { const t = unit((x-a)/(b-a)); return t*t*(3-2*t); };
const empty = {};

// The sea, made here: no recordings. A heavy flat slap, water falling back
// and running off, and five seconds under the surface: big bubbles, each a
// short tone that rises as it nears the top, over a dull roar. Each at the
// lowest rate that carries it, and made one at a time between two tasks.
export async function seaSounds(c, rest = () => new Promise(r => setTimeout(r))) {
  const make = async (seconds, rate, fill) => {
    await rest();
    const buffer = c.createBuffer(1,Math.round(rate*seconds),rate);
    fill(buffer.getChannelData(0),rate);
    return buffer;
  };
  const noise = () => Math.random()*2-1;
  const slap = await make(.9, 24000, (x, rate) => {
    let low = 0, body = 0, phase = 0;
    for (let i=0; i<x.length; i++) {
      const t = i/rate, n = noise();
      low += (n-low)*(.1+.6*Math.exp(-t/.02));
      body += (low-body)*.3;
      phase += 2*Math.PI*(38+62*Math.exp(-t/.05))/rate;
      x[i] = ramp(t,0,.003)*(.5*Math.sin(phase)*Math.exp(-t/.13) + .6*low*Math.exp(-t/.035) + .8*body*Math.exp(-t/.2))*(1-ramp(t,.6,.9));
    }
  });
  const rush = await make(2.8, 24000, (x, rate) => {
    let a = 0, b = 0, swell = 0;
    for (let i=0; i<x.length; i++) {
      const t = i/rate, n = noise();
      // It opens into spray, then darkens as the last of it runs off.
      a += (n-a)*(.19+.6*ramp(t,.03,.35)*Math.exp(-t/1.1));
      b += (a-b)*.024;
      swell += (noise()-swell)*.0022;
      x[i] = 1.2*(a-b)*ramp(t,.01,.12)*Math.exp(-t/.95)*(1-ramp(t,2.2,2.8))*(1+9*swell);
    }
  });
  const under = await make(5, 8000, (x, rate) => {
    let a = 0, b = 0;
    for (let i=0; i<x.length; i++) {
      const t = i/rate;
      a += (noise()-a)*.17; b += (a-b)*.17;
      x[i] = 1.1*b*ramp(t,0,.4)*(1-.55*ramp(t,1,4));
    }
    for (let t=.05; t<4.6; t+=.02+Math.random()*(.05+.05*t)) {
      const size = Math.random(), f = 120+520*(1-Math.sqrt(size)), n = Math.round(rate*(.035+.12*size)), at = Math.round(t*rate);
      const level = (.1+.3*size)*(1-.5*ramp(t,1.5,4.5));
      let phase = 0;
      for (let i=0; i<n && at+i<x.length; i++) {
        const u = i/n;
        phase += 2*Math.PI*f*(1+.55*u*u)/rate;
        x[at+i] += level*Math.sin(phase)*ramp(u,0,.08)*Math.pow(1-u,1.6);
      }
    }
    for (let i=0, n=Math.round(.25*rate); i<n; i++) x[x.length-1-i] *= i/n;
  });
  return {slap, rush, under};
}

// rear-drive.js keeps sxF local. Approximate its rising branch with the
// measured longitudinal load transfer and nominal brake bias. ABS caps it.
// Prefer solver telemetry when present (also useful for offline renders).
function frontRatio(p) {
  if (p.frontSlipRatio != null) return p.frontSlipRatio;
  if (p.abs) return tune.peakSlip * (p.absPulse ? .78 : .91);
  if (!p.brake) return 0;
  const load = 9.81*(1-Z4.cgFront/Z4.wheelbase) - (p.accel || 0)*tune.height/Z4.wheelbase;
  const force = brakeDemand(p.brake)*(1-tune.rearShare);
  const fraction = unit(force / (Math.max(1, load)*tune.frontGrip*tune.brakeGrip));
  return tune.peakSlip*Math.tan(Math.asin(fraction)/tune.shape)/Math.tan(Math.PI/(2*tune.shape));
}

// Blend two patches of the same mono recording once at decode. A circular
// 90 ms RMS window tames the recorded driver's changes of load, leaving
// the game to supply the envelope. Keep the loop's original mean power
// as the reference and limit the boost in quiet sections.
function steadyRubber(buffer, item, sampleRate) {
  const start = Math.round(item.pad*buffer.sampleRate);
  const n = Math.round(item.samples*buffer.sampleRate/sampleRate);
  const loop = buffer.getChannelData(0).subarray(start,start+n);
  const half = Math.round(.045*buffer.sampleRate);
  // Mirror the circular window at both ends once, keeping the hot loops
  // linear and the original accumulation order (including at the seam).
  const pair = new Float32Array(n+2*half);
  const power = blendRubber(loop,pair,n,half);
  if (!power) return;
  if (item.name !== 'scrub') filterTread(pair,n,half,buffer.sampleRate,item.name);
  levelRubber(loop,pair,n,half,power);
}

function blendRubber(loop,pair,n,half) {
  let power = 0, j = Math.round(.47*n);
  for (let i=0; i<n; i++) {
    const x = loop[i];
    pair[i+half] = (x+loop[j])*Math.SQRT1_2;
    power += x*x;
    if (++j === n) j = 0;
  }
  return power;
}

function filterTread(pair,n,half,rate,name) {
  // Reinforce the native tread resonance before levelling. A 6 dB
  // peaking EQ (Q=5) follows playback speed without extra audio nodes.
  // Warm up on the tail so the filter state wraps across the seam.
  const w = 2*Math.PI*(name === 'light' ? 938 : 996)/rate;
  const alpha = Math.sin(w)/10, a = Math.SQRT2;
  const feedback = 2*Math.cos(w);
  let y1 = 0, y2 = 0, x1 = 0, x2 = 0;
  const warmup = Math.round(.025*rate);
  const gain = alpha*(a-1/a), decay = 1-alpha/a, scale = 1+alpha/a;
  pair.copyWithin(half-warmup,n+half-warmup,n+half);
  for (let i=half-warmup; i<n+half; i++) {
    const x = pair[i];
    const y = (gain*(x-x2) + feedback*y1 - decay*y2)/scale;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
    pair[i] = x+y;
  }
}

function levelRubber(loop,pair,n,half,power) {
  const reference = power/n * (2*half);
  pair.copyWithin(0,n,n+half);
  pair.copyWithin(n+half,half,2*half);
  let local = 0;
  for (let i=0; i<2*half; i++) local += pair[i]*pair[i];
  for (let i=0; i<n; i++) {
    loop[i] = pair[i+half]*Math.sqrt(reference/(.85*local+.15*reference));
    const enter = pair[i+2*half], leave = pair[i];
    local += enter*enter - leave*leave;
  }
}

// Solver impulses can be several frames apart during a single collision.
// Track walls separately so a parked car pinned against a bank still speaks.
class ImpactGate {
  constructor() { this.reset(); }

  reset() {
    this.peak = this.until = this.last = 0;
    this.touching = false;
  }

  update(now, touching) {
    if (now >= this.until && !(this.touching && touching)) this.peak = 0;
    if (this.peak && touching) this.until = now + .32;
    this.touching = touching;
  }

  strike(now, dv, floor = .3) {
    if (dv < floor) return false;
    this.until = now + .32;
    // Ease the required increase for a later blow, without ever
    // retriggering an equal or weaker impulse while still pinned.
    const margin = .45 - .25*ramp(now-this.last,.4,.8);
    if (this.peak && dv <= this.peak + margin) return false;
    this.last = now;
    this.peak = dv;
    return true;
  }
}

export class WorldSound {
  constructor(motor) {
    this.motor = motor;
    this.buffers = {};
    this.voices = {};
    const c = motor.ctx, buses = motor.buses;
    for (const name of ['contact','place']) {
      buses[name] = c.createGain();
      buses[name].connect(motor.mix);
    }
    // A short, damped body knock from the attack of the crunch recording.
    const knock = this.knock = c.createBiquadFilter();
    knock.type = 'lowpass';
    knock.frequency.value = 620;
    knock.connect(buses.contact);
    // Pause just the driving soundscape. Interface beeps live separately.
    const route = c.createGain();
    route.connect(motor.mix);
    this.route = motor.slot(route.gain,.035);
    this.output = route; // Weather lane: Tools/weather-sound.js joins the route.
    for (const bus of [buses.contact,buses.place,buses.tyres,buses.wind,buses.turbo,buses.crackle]) {
      bus.disconnect();
      bus.connect(route);
    }
    this.active = new Set();
    this.wall = new ImpactGate();
    this.body = new ImpactGate();
    const add = (name, bus, pan = 0, key = name, tau = .04) => {
      const source = c.createBufferSource(), gain = c.createGain(), side = c.createStereoPanner();
      gain.gain.value = 0;
      side.pan.value = pan;
      source.connect(gain); gain.connect(side); side.connect(buses[bus]);
      if (name === 'squeal') motor[key.startsWith('rear') ? 'rear' : 'front'] = {envelope:gain};
      this.voices[key] = {name, source, level:motor.slot(gain.gain, tau),
        rate:motor.slot(source.playbackRate, .06), pan:motor.slot(side.pan, .1)};
    };
    for (const name of ['slow','roll','fast','gravel','dirt','kerb']) add(name,'tyres');
    for (const name of ['scrub','light','squeal']) {
      add(name,'tyres',-.24,'front'+name,.033);
      add(name,'tyres',.24,'rear'+name,.016);
    }
    add('spool','turbo',.12);
    add('wind','wind',0,'wind',.12);
    add('scrape','contact');
    for (const name of ['sea','town','cicadas']) add(name,'place',0,name,.35);
    this.reset();
  }

  reset() {
    for (const source of this.active) source.stop();
    this.active.clear();
    this.hit = this.charge = this.barking = 0; this.popping = false;
    this.wall.reset();
    this.body.reset();
    this.nextKerb = this.nextProp = this.nextVent = this.nextPass = 0;
    this.station = null;
    if (this.inWater) this.water(empty);
    this.inWater = false;
  }

  async decode(get) {
    const {world, sampleRate} = this.motor.data;
    await Promise.all(Object.values(world).map(async item => {
      const buffer = await get(item);
      if (['scrub','light','squeal'].includes(item.name)) steadyRubber(buffer,item,sampleRate);
      this.buffers[item.name] = buffer;
    }));
    this.buffers.kerbHit = this.buffers.crunch;
    // A damped chassis pulse under the recorded debris. Sweep down from
    // 115 Hz to 52 Hz as the initial shock dies away.
    const c = this.motor.ctx;
    const pulse = this.buffers.pulse = c.createBuffer(1,Math.round(c.sampleRate*.15),c.sampleRate);
    const samples = pulse.getChannelData(0);
    for (let i=0; i<samples.length; i++) {
      const t = i/c.sampleRate;
      const phase = 2*Math.PI*(52*t+2.52*(1-Math.exp(-t/.04)));
      samples[i] = (Math.sin(phase)+.18*Math.sin(3*phase))*ramp(t,0,.008)*(1-ramp(t,.056,.145));
    }
    // A short, dark slap opening into finer spray.
    const splash=this.buffers.splash=c.createBuffer(1,c.sampleRate,c.sampleRate);
    const spray=splash.getChannelData(0);
    let low=0;
    for(let i=0;i<spray.length;i++){
      const t=i/c.sampleRate;
      low+=(Math.random()*2-1-low)*(.08+.35*ramp(t,.04,.3));
      spray[i]=low*ramp(t,0,.009)*(1-ramp(t,.02,.99))*(1.5-ramp(t,.02,.24));
    }
    Object.assign(this.buffers,await seaSounds(c));
    const at = this.motor.ctx.currentTime;
    for (const [key, {source, name}] of Object.entries(this.voices)) {
      const item = world[name], duration = item.samples/sampleRate;
      source.buffer = this.buffers[name];
      source.loop = true;
      source.loopStart = item.pad;
      source.loopEnd = item.pad + duration;
      source.start(at, item.pad + (key.startsWith('rear') ? duration*.41 : 0));
    }
  }

  shot(name, bus, level, rate, pan, delay = 0) {
    this.playSample(name,bus,level,rate,pan,delay);
  }

  playSample(name, bus, level, rate, pan, delay) {
    const m = this.motor, c = m.ctx;
    if (!this.buffers[name] || level < .001) return null;
    const source = c.createBufferSource(), gain = c.createGain(), side = c.createStereoPanner();
    source.buffer = this.buffers[name];
    source.playbackRate.value = rate;
    gain.gain.value = level;
    side.pan.value = pan;
    source.connect(gain); gain.connect(side);
    const kerb = name === 'kerbHit';
    side.connect(kerb ? this.knock : m.buses[bus]);
    this.active.add(source);
    source.onended = () => { this.active.delete(source); source.disconnect(); gain.disconnect(); side.disconnect(); };
    const at = m.now + delay;
    if (kerb) {
      gain.gain.setTargetAtTime(0,at+.075,.016);
      source.start(at,.08,.2);
    } else source.start(at);
    return {source,gain};
  }

  // Into the sea and out of it. The engine goes behind a wall of water within
  // a third of a second and dies; none of this is in the graph while dry.
  water(p, inside) {
    const m = this.motor, c = m.ctx, engine = [m.buses.exhaust,m.buses.intake];
    this.inWater = !!p.submerged;
    const now = c.currentTime;
    if (!this.inWater) {
      for (const {source, gain} of this.sea || []) {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0,now,.04);
        source.stop(now+.25);
      }
      this.sea = null;
      if (this.muffle) {
        engine[0].disconnect(); engine[1].disconnect();
        engine[0].connect(m.mix); engine[1].connect(m.mix);
        this.muffle.lid.disconnect(); this.muffle.fade.disconnect();
        this.muffle = null;
      }
      return;
    }
    const e = p.entry || empty, along = Math.abs(e.speed ?? m.v), down = Math.max(0,e.down ?? 2);
    const hard = unit(Math.hypot(1.5*down,.5*along)/20);
    this.shot('slap','contact',.45+1.15*hard,1.18-.4*hard,0);
    if (hard > .4) this.shot('pulse','contact',.9*hard,.7,0);
    const rush = this.playSample('rush','place',(.5+1.1*hard)*(inside ? .8 : 1),1.12-.3*hard,0,.03);
    const under = this.playSample('under','place',.05,1,0,.25);
    under?.gain.gain.setTargetAtTime(.95,now+.5,.35);
    this.sea = [rush,under].filter(Boolean);
    const lid = c.createBiquadFilter(), fade = c.createGain();
    lid.type = 'lowpass'; lid.Q.value = .6;
    lid.frequency.setValueAtTime(9000,now);
    lid.frequency.setTargetAtTime(240,now+.05,.12);
    fade.gain.setValueAtTime(1,now);
    fade.gain.setTargetAtTime(0,now+1.7,.35);
    lid.connect(fade); fade.connect(m.mix);
    engine[0].disconnect(); engine[1].disconnect();
    engine[0].connect(lid); engine[1].connect(lid);
    this.muffle = {lid,fade};
  }

  contact(I, edge, side) {
    const m=this.motor, kind=I.kind, material=I.material||kind;
    const dv=I.dv, rate=.94+.03*(I.id%5);
    const soft=material==='bank'||material==='shrub';
    if(kind==='kerb'||soft){
      // A tyre over a lip or a bumper in soil. Keep the short, low-passed
      // thump separate from the long metal folding recording.
      if(dv<.3||m.now<this.nextKerb)return;
      this.nextKerb=m.now+.13;
      this.shot('kerbHit','contact',.06+.42*ramp(dv,.3,6),rate*(soft?.74:1),side);
      if(soft&&dv>2)this.playSample('pulse','contact',.65*ramp(dv,2,8),.85,side,0);
      return;
    }
    if(kind==='post'||kind==='bollard'||kind==='plastic'){
      if(m.now<this.nextProp||dv<=0)return;
      this.nextProp=m.now+.12;
      // A loose prop absorbs very little momentum, even when sent flying.
      const metal=kind==='post';
      this.shot(metal?'post':'plastic','contact',.09+.31*ramp(m.v,1,24)+.16*ramp(dv,0,3),
        rate*(metal?.79:1.05),side);
      if(dv<3)return;
    }
    const wall=kind==='wall';
    if(!(wall?this.wall:this.body).strike(m.now,dv,.35))return;
    const rail=material==='rail'||(!I.material&&edge==='rail');
    const body=kind==='car'||kind==='glass';
    // Tangential speed belongs to the scrape loop. A grazing contact
    // should not sound like a high-energy collision at motorway speed.
    if(dv<3||kind==='tree')
      this.shot(rail?'post':'kerbHit','contact',.07+.29*ramp(dv,.35,3),rate*(rail?.68:.88),side);
    const crush=ramp(dv,body?1.2:2.4,body?7:10);
    if(crush>0)this.shot('crunch','contact',(.27+.55*crush)*(kind==='tree'?.57:1),rate,side);
    if(dv>1)this.playSample('pulse','contact',1.15*m.volume*ramp(dv,1,7),rate,side,0);
  }

  set(voice, level, rate, pan) {
    const T = this.motor.target;
    T[voice.level] = level;
    T[voice.rate] = rate;
    if (pan != null) T[voice.pan] = pan;
  }

  axle(scrub, light, heavy, slip, level, pitch, lateral, spin = 0, burn = 0, slide = 0) {
    // One unit is peak grip. Keep the first warning on the broad scrub
    // recording alone. Even the "light" loop carries a strong 940 Hz tone.
    const front = scrub === this.voices.frontscrub;
    const warning = ramp(slip,.56,.9);
    // Understeer builds progressively. The driven axle bites more abruptly
    // through breakaway, then climbs with the angle of the drift.
    const skid = front ? ramp(slip,1.12,1.84) : ramp(slip,1.04,1.52);
    const depth = ramp(lateral,1.25,3.35);
    // Keep following the rear patch through a 20–36 degree drift, after
    // the initial crossfade has finished. Narrow tones recede on the catch.
    const howl = front ? .14 + .16*depth + .05*ramp(slip,3,7) : .162 + .069*depth + .23*slide;
    const bend = front ? 1.08 + .09*depth : .87 + .11*depth + .13*slide;
    const rasp = .255 + .22*slide - skid*(.12 + .052*depth + .04*spin);
    this.set(scrub, level*warning*(rasp+.15*burn), pitch*(.92+.19*spin+.28*burn));
    // Straight overspeed keeps the tread rasp. Reserve the brighter light
    // layer for excess tread travel, even when the ratio spikes at launch.
    const edge = ramp(slip,1,1.29)*(.13-skid*(.072+.038*depth))*(1-.5*spin);
    this.set(light, level*(edge+.43*burn), pitch*(bend*(1-spin)+.88*spin+.37*burn));
    this.set(heavy, level*skid*howl*(1-.96*spin), pitch*bend);
  }

  update(inside, pose, pops) {
    const p = pose || empty, m = this.motor, v = m.v, a = this.voices;
    m.target[this.route] = p.environment?.paused ? 0 : 1;
    if (!!p.submerged !== this.inWater) this.water(p,inside);
    const speed = unit(v/60), moving = p.submerged?0:ramp(v,0,4)*(p.air?p.air.touch:1); // silent off the ground
    let gravel = 0, dirt = 0, kerb = 0, front = 0, rear = 0;
    let gSide = 0, dSide = 0, kSide = 0;
    // ContactWorld wheel order FL FR RL RR. Paving still rolls, sand and
    // grass use the softer dirt bed. Keep split surfaces on their own side.
    for (let i=0; i<4; i++) {
      const s = p.surface?.[i] ?? 0, side = i%2 ? 1 : -1;
      if (s === 1) { kerb++; kSide += side; }
      if (s === 3) { gravel++; gSide += side; }
      if (s >= 4) { dirt++; dSide += side; }
      if (s <= 2) { if (i<2) front++; else rear++; }
    }
    const low = ramp(v,6,22), high = ramp(v,22,39);
    const roll = moving*(.043+.208*speed)*(inside ? .88 : 1)*Math.sqrt((front+rear)/4)*(1-.5*unit(p.lockup||0));
    this.set(a.slow,roll*.77*Math.sqrt(1-low),.82+.6*unit(v/14));
    this.set(a.roll,roll*1.09*Math.sqrt(low-high),.77+.59*unit(v/37));
    this.set(a.fast,roll*Math.sqrt(high),.78+.38*speed);
    const rough = moving*(.15+.16*speed);
    this.set(a.gravel,rough*Math.sqrt(gravel/4),.67+.88*speed,.35*gSide);
    this.set(a.dirt,rough*Math.sqrt(dirt/4),.72+.67*speed,.35*dSide);
    this.set(a.kerb,1.25*rough*Math.sqrt(kerb/4),.43+1.35*speed,.35*kSide);

    const legacy = pose ? 0 : m.slip;
    const ratio = p.rearSlipRatio ?? (p.wheelSpeed == null ? Math.max(p.rearSlip||0,p.lockup||0,legacy)
      : (p.wheelSpeed-(p.speed??v))/Math.max(v,tune.slipFloor));
    const f = Math.hypot(Math.tan(p.frontSlipAngle||0),frontRatio(p))/tune.peakSlip;
    const lateral = Math.abs(Math.tan(p.rearSlipAngle||0))/tune.rearPeakSlip;
    const longitudinal = ratio/tune.rearPeakSlip;
    const r = Math.hypot(lateral,longitudinal);
    // Aggregate legacy slip has no direction. Use signed wheel telemetry
    // when available, reversing its sign for backwards travel.
    const driven = (p.speed < 0 ? -1 : 1)*longitudinal;
    const signed = p.rearSlipRatio != null || p.wheelSpeed != null;
    const spin = !signed ? 0
      : ramp(driven,.65,1.4)*(1-ramp(lateral,.35,1.55));
    // Separate wheel overspeed from lateral breakaway. A normal launch
    // can hit 3–4 times peak briefly. Require actual tread travel as well
    // as ratio so the low-speed denominator alone cannot light it up.
    const excess = driven*tune.rearPeakSlip*Math.max(v,tune.slipFloor);
    const rearLoad = (p.lift ?? 1)*(Z4.cgFront + (p.accel||0)*tune.height/9.81)/Z4.wheelbase;
    const burn = spin*ramp(excess,2.1,5.3)*(.78*ramp(driven,2,6)+.22*ramp(driven,4,20))
      *Math.sqrt(unit(rearLoad/.65))*(inside ? 1.15 : 1);
    // At power-on turn-in the loaded engine masks the first scrub just
    // as the two axles start sharing the level budget. Follow smoothed
    // load, tapering out as the rear howl takes over. Leave straight
    // wheelspin, braking and the separate high-speed correction alone.
    const entry = ramp(m.load,.45,.9)*ramp(f,.6,.85)*ramp(r,.3,.85)
      *(1-ramp(lateral,.8,1.6))*(1-ramp(v,22,32))*(1-unit(p.brake||0));
    const rubber = (inside ? .81 : 1)*(1+entry*(inside ? 1.08 : .65))
      /Math.sqrt(Math.max(1,unit(f)+unit(r)));
    this.axle(a.frontscrub,a.frontlight,a.frontsqueal,f,rubber*moving*Math.sqrt(front/2),.97+.26*speed,1.35*f);
    // A loaded engine masks moderate rear slides at highway speed.
    // Restore presence only after lateral breakaway. Taper the extra
    // gain as the deep slide develops its own stronger howl.
    const slide = ramp(lateral,2,7.5);
    const presence = 1 + .85*ramp(v,22,32)*ramp(m.gas,.45,.85)*ramp(lateral,1,1.5)/(1+slide);
    this.axle(a.rearscrub,a.rearlight,a.rearsqueal,r,rubber*presence*Math.max(moving,p.wheelSpeed == null ? 0 : p.rearSlip||0)*Math.sqrt(rear/2),
      .76+.24*speed-.12*unit(p.lockup||0), signed ? Math.max(lateral,-driven) : r, spin, burn, slide);

    const boost = unit(m.boost);
    this.set(a.wind,(inside ? .39 : .18)*speed**1.72,.79+.33*speed);
    this.set(a.spool,(inside ? .069 : .046)*boost*m.load,.68+1.1*boost);
    if (m.gas>.32) this.charge = boost;
    else if (m.gas>=.12) this.charge = Math.min(this.charge, boost);
    if (m.gas<.12 && this.charge>.24 && m.now>=this.nextVent) {
      const gain = this.charge*(inside ? .15 : .1);
      this.shot('vent','turbo',gain,1.09,.15);
      this.shot('vent','turbo',gain*.42,.88,.15,.082);
      this.shot('vent','turbo',gain*.19,.73,.15,.19);
      this.nextVent = m.now+.42;
      this.charge = 0;
    }
    if (pops>.04 && !this.popping) {
      this.shot('pop','crackle',pops*.35,.87,.08);
      if (pops>.24) this.shot('pop','crackle',pops*.21,1.1,-.08,.157);
      if (pops>.45) this.shot('pop','crackle',pops*.14,.96,.08,.428);
    }
    this.popping = pops>.04;
    if (m.bark && !this.barking) this.shot('pop','crackle',.17*m.bark,1.38,0);
    this.barking = m.bark;

    const I=p.impact, edge=p.edge, side=Math.sign(p.offset||0)*.51;
    const scrape=Math.sqrt(unit(p.scrape||0));
    const metal=edge==='rail';
    const rub = edge === "bank" ? 0 : metal ? .34 : (edge || p.touching) ? .14 : 0;
    this.set(a.scrape,rub*moving*scrape,.77+.52*speed-.13*scrape,side);
    this.wall.update(m.now,!!edge);
    this.body.update(m.now,!!p.touching);
    if(I&&I.id!==this.hit&&I.age<.25){
      this.hit=I.id;
      // The hit can be on the left of a car in the right lane.
      const across=(I.y-p.y)*Math.cos(p.yaw)-(I.x-p.x)*Math.sin(p.yaw);
      this.contact(I,edge,Number.isFinite(across)?Math.max(-.65,Math.min(.65,across*.6)):side);
    }

    const env = p.environment || empty;
    const town = env.town||0, sideSea = env.seaSide??1;
    const air = (env.paused ? 0 : 1)/(1+(v/13)**2)*(1-.54*m.load);
    const distance = Math.max(12,env.shoreDistance??Infinity);
    this.set(a.sea,.17*air*Math.sqrt(12/distance)*(1-ramp(distance,65,155)),1,.65*sideSea);
    this.set(a.cicadas,.057*air*(env.pines||0)*(env.daylight ? 1 : .26),.98,-.38*sideSea);
    this.set(a.town,.126*air*town,1,-.21*sideSea);
    // Off-screen traffic on the town side. Never trigger on a teleport.
    if (this.station!=null && p.s>this.station && p.s-this.station<15 && town>.42 &&
        v>6 && !env.paused && m.now>=this.nextPass) {
      this.shot('pass','place',.13*town,1+.42*speed,-.68*sideSea);
      this.nextPass = m.now+13;
    }
    this.station = p.s;
  }
}
