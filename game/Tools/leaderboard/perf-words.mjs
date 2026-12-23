// One session of the performance log (Tools/leaderboard/perf.js) in plain words, for perf-report.mjs.
import {TIERS,WORK,diagnose,validTiming} from './diagnose.mjs';

const CAUSE={shader:'new shaders',upload:'new models or textures',script:"the game's own code",task:'browser busy outside the game\'s frame',
  outside:'not the game\'s code: graphics card, browser or another program',unknown:'cause unknown'};
const AFTER={go:'GO',resume:'resuming',camera:'a camera change','first camera':'the first use of that camera',recover:'a recovery',quality:'a quality change',
  size:'a change of picture size',rhythm:'the switch to every second picture',light:'a change of light',focus:'the window losing or getting focus'};
const LIMIT={'60 fps budget met':'nothing, it reached 60 a second','GPU pressure':'the graphics card','long callback':"the game's own code",
  mixed:"the graphics card and the game's own code",unattributed:"neither the game's own code nor the graphics card by itself",'GPU timing unavailable':'not known, the graphics card gives no times',
  'GPU timing invalid':'not known, the graphics card gave impossible times','GPU timing disjoint':'not known, the graphics card\'s times were interrupted',unknown:'not measured'};
const LEVEL={potato:'Potato',low:'Low',medium:'Medium',high:'High'};
const seconds=ms=>ms>=1000?(ms/1000).toFixed(1)+' s':Math.round(ms)+' ms';
const clock=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
const fps=ms=>ms>0?Math.round(1000/ms):'?';

// Higher is worse. Killed or a lost graphics card first, then low frame rate, unevenness and long pauses, each capped so that
// one freeze does not hide a drive that was slow throughout.
export function badness(s){
  const t=s.timing??{},drove=s.frames>0;
  return (t.end==='killed'?200:0)+(s.context_lost?150:0)+(s.title_ms==null?100:0)+
    (drove?Math.max(0,60-(s.fps_median??60))*1.5+Math.max(0,40-(s.fps_p5??40))+Math.min(60,(t.uneven??0)*2)+Math.min(60,s.worst_ms/25):0)+Math.min(20,s.errors*2);
}

export function pauseWords(p){
  const where=[p.m!=null&&`${(p.m/1000).toFixed(1)} km`,p.kmh!=null&&`${p.kmh} km/h`,p.at!=null&&`${p.at.toFixed(1)} s after GO${p.run>1?` of run ${p.run}`:''}`,
    p.camera&&(p.camera==='cockpit'?'driver\'s seat':'camera behind')].filter(Boolean).join(', ');
  const facts=[CAUSE[p.cause]??CAUSE.unknown];
  if(p.cpu!=null)facts.push(`own code ${seconds(p.cpu)}`);
  if(p.busy)facts.push(`browser busy ${seconds(p.busy)}`);
  const made=(p.made??[]).map((n,i)=>n&&`${n} new ${['shader','model','texture'][i]}${n>1?'s':''}`).filter(Boolean);
  if(made.length)facts.push(made.join(', '));
  const work=WORK.filter((_,i)=>p.work>>i&1);
  if(work.length)facts.push('redrawing '+work.join(' and '));
  if(p.after)facts.push('just after '+(AFTER[p.after]??p.after));
  return `${seconds(p.ms)}${where?' at '+where:''}: ${facts.join('; ')}`;
}

export function sessionWords(s){
  const t=validTiming(s.timing)??{},out=[];
  const when=new Date(s.created).toISOString().slice(0,16).replace('T',' ')+' UTC';
  out.push(`${when}  ${s.device}, ${s.os} ${s.browser}, ${s.gpu==='unknown'?'unknown graphics card':s.gpu}, ${LEVEL[s.tier]??'no level'}${s.tier_auto===0?' (chosen)':''}, ${s.render_h||'?'} lines, build ${s.build||'?'}, id ${s.id.slice(0,6)}`);
  const late=t.late?` It was sent ${t.late} h later, so the time above may be that of the next visit.`:'';
  if(t.end==='killed')out.push(`THE PAGE WAS KILLED on screen, ${s.title_ms==null?'while loading':s.frames?`after ${clock(s.driven_s)} of driving`:'before driving'}.${late}`);
  else if(t.end==='unsent')out.push(`Played without a network.${late}`);
  if(s.context_lost)out.push(`The graphics card was lost ${s.context_lost} time${s.context_lost>1?'s':''}.`);
  if(s.title_ms==null&&t.end!=='killed')out.push('Never finished loading.');
  if(s.frames){
    out.push(`Drove ${clock(s.driven_s)}, as far as ${(s.distance_m/1000).toFixed(1)} km${s.finished?', finished':''}. Usually ${Math.round(s.fps_median)} pictures a second, in the slowest 5% ${Math.round(s.fps_p5)}${
      t.uneven!=null?`; ${t.uneven}% came late (over 1.5 times the usual wait)`:''}. ${s.over_50ms} pauses over 50 ms, ${s.over_250ms} over 250 ms, longest ${seconds(s.worst_ms)}.`);
    const limit=diagnose(t),gpu=t.gpu>0?`, graphics card ${t.gpu} of ${t.wall} ms`:'';
    out.push(`Held back by: ${LIMIT[limit]??limit}${gpu}${t.every>1?'; every second picture left out':''}${t.scale<1?`; picture size at ${Math.round(100*t.scale)}%`:''}.`);
  }else if(t.end!=='killed')out.push('Did not drive.');
  if(t.gate!=null)out.push(`The first start waited ${t.gate} s${t.gateBy==='limit'?`, until the time was up${t.left!=null?` with ${t.left}% of the preparation left`:''}`:''}.`);
  if(t.lines?.length)out.push('Each 30 s, usual/slowest 5% in pictures a second: '+t.lines.map((l,i)=>{
    const level=TIERS[l[4]],before=i?TIERS[t.lines[i-1][4]]:null;
    return `${clock(((t.first??0)+i)*30)} ${fps(l[0])}/${fps(l[1])}${level!==before?' '+(LEVEL[level]??''):''}`;
  }).join(' · '));
  if(t.pauses?.length)out.push('Longest pauses:',...t.pauses.map(p=>'  '+pauseWords(p)));
  if(s.errors)out.push(`${s.errors} error${s.errors>1?'s':''} (--tables lists them).`);
  return out;
}
// The latest `last` sessions that say something about driving, worst first.
export function report(sessions,last=20){
  const list=sessions.filter(s=>s.frames>0||s.timing?.end==='killed'||s.title_ms==null||s.context_lost).sort((a,b)=>b.updated-a.updated).slice(0,last)
    .sort((a,b)=>badness(b)-badness(a));
  return list.map((s,i)=>{const [head,...rest]=sessionWords(s);return [`${i+1}. ${head}`,...rest.map(l=>'   '+l)].join('\n');}).join('\n\n');
}
