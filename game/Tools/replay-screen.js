// Baseline replay screen (placeholder until the hill climb's builders land).
export function replayScreen({trial,theatre}){
  const R=theatre.replay;
  const el=document.createElement('div');
  el.className='screen';el.id='trial-replay-screen';
  el.innerHTML=`<div style="position:absolute;left:4rem;right:4rem;bottom:4rem;display:flex;gap:1rem;align-items:center">
   <button class="item" id="trial-rp-back">Back</button><button class="item" id="trial-rp-play">Pause</button>
   <button class="item" id="trial-rp-cam">Auto</button><button class="item" id="trial-rp-rate">1×</button>
   <input id="trial-rp-scrub" type="range" min="0" max="1000" value="0" style="flex:1"><span id="trial-rp-time"></span></div>`;
  const $=id=>el.querySelector('#trial-rp-'+id);
  trial.mount('replay',el,{focus:'trial-rp-play',
    back(){close();return true;},
    horizontal(x){R.seek(R.time+x*2);return true;}});
  $('back').onclick=close;
  $('play').onclick=()=>R.toggle();
  $('cam').onclick=()=>R.cycleCamera(1);
  $('rate').onclick=()=>R.cycleRate(1);
  $('scrub').oninput=e=>R.seek(e.target.value/1000*R.duration);
  function draw(){
    $('play').textContent=R.playing?'Pause':'Play';
    $('cam').textContent=R.camera;
    $('rate').textContent=R.rate+'×';
  }
  R.on(draw);
  setInterval(()=>{if(R.active){$('scrub').value=R.time/R.duration*1000;$('time').textContent=R.clock().toFixed(2);}},100);
  async function open(){
    if(!await R.open('last'))return;
    trial.enter('replay');draw();
  }
  function close(){R.close();trial.leave();}
  return {open,close};
}
