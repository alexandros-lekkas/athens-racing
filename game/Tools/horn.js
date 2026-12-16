// Horn voices for room races: a two-note electric horn (roughly the Z4's) per car,
// made on the game's own audio context. silence() stops every voice at once, for
// when a race ends or the driver leaves the room (nothing else will turn them off).
export function hornVoices(getCtx,master=()=>.5){
  const voices=new Map();
  function voice(id){
    let v=voices.get(id);
    const ctx=getCtx();
    if(v||!ctx)return v;
    const out=ctx.createGain();out.gain.value=0;
    const tone=ctx.createBiquadFilter();tone.type='lowpass';tone.frequency.value=2600;tone.Q.value=.7;
    const body=ctx.createBiquadFilter();body.type='peaking';body.frequency.value=900;body.gain.value=6;
    const oscs=[415,523].map(f=>{const o=ctx.createOscillator();o.type='square';o.frequency.value=f;const g=ctx.createGain();g.gain.value=.18;o.connect(g).connect(tone);o.start();return o;});
    tone.connect(body).connect(out).connect(ctx.destination);
    voices.set(id,v={out,oscs,ctx,quiet:0});
    return v;
  }
  function drop(id){
    const v=voices.get(id);
    if(!v)return;
    for(const o of v.oscs)try{o.stop();}catch{}
    v.out.disconnect();voices.delete(id);
  }
  return {
    // level 0..1 for this frame; dt in seconds.
    sound(id,level,dt){
      const v=level>0?voice(id):voices.get(id);
      if(!v)return;
      v.out.gain.setTargetAtTime(level*master(),v.ctx.currentTime,.012);
      v.quiet=level>0?0:v.quiet+dt;
      // Free the oscillators once a horn has been quiet for a while.
      if(v.quiet>2)drop(id);
    },
    silence(){for(const id of [...voices.keys()])drop(id);},
    get count(){return voices.size;}
  };
}
