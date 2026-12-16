// Keep the last presented canvas intact. Until the final step all rendering
// is offscreen, and the game loop (including input and the clock) is idle.
export function graphicsChanges({quality,trial,renderer,warm,probe,capture,draw}){
 const box=document.getElementById('applying-graphics');
 const bar=box.querySelector('i'),count=box.querySelector('span');
 const gl=renderer.getContext();
 let active=null;
 const menu=document.getElementById('trial');
 // A new context has a fresh program cache.
 const prepared=new Set();
 renderer.domElement.addEventListener('webglcontextlost',()=>{
  prepared.clear();
  // A driver may never complete the outstanding link after losing its
  // context. Let the guard restore settings and release the input lock.
  active?.cancel();
 });
 quality.transition=async(from,to,configure,chosen)=>{
  trial.pauseForGraphics();
  const job={};
  const interrupted=new Promise(resolve=>{job.cancel=()=>{job.cancelled=true;resolve();};});
  active?.cancel();
  active=job;
  menu.inert=true;
  const timer=setTimeout(()=>{box.hidden=false;},150);
  let done=0;
  const variant=to==='potato'?'simple':'shadows';
  const compile=(from==='potato')!==(to==='potato')&&!prepared.has(variant);
  let total=9;
  function progress(){
   bar.style.transform='scaleX('+done/total+')';
   count.textContent=done+' / '+total;
  }
  function check(){
   if(job.cancelled||active!==job||quality.tier!==to||gl.isContextLost())throw new Error('interrupted');
  }
  const frame=async()=>{
   await Promise.race([new Promise(requestAnimationFrame),interrupted]);
   check();
  };
  try{
   const steps=compile?warm.presetSteps(probe):[];
   total+=steps.length+(compile?1:0);
   progress();
   await frame();
   await Promise.race([configure(frame),interrupted]);
   check();
   quality.world.frame(); // dispose resized mirror targets before allocating
   done++;progress();
   await frame();
   renderer.initRenderTarget(probe);
   done++;progress();
   for(const step of steps){
    await Promise.race([step(frame),interrupted]);
    check();
    done++;progress();
   }
   for(let face=0;face<6;face++){
    await frame();
    capture(face);
    done++;progress();
   }
   if(compile){
    await warm.presetView(frame);
    check();
    prepared.add(variant);
    done++;progress();
   }
   await frame();
   draw();
   done++;progress();
   check();
   // The guard checks the next three frames for a player change. Keep
   // that synchronous query out of the first draw's task. Auto has no
   // guard note, so check once on the next frame for an automatic drop.
   // Restore the menu outside the display draw and its canvas resize.
   if(!chosen||!box.hidden)await frame();
   if(!chosen&&gl.getError()===gl.OUT_OF_MEMORY)throw new Error('ran out of graphics memory');
  }catch(e){
   if(active===job&&quality.tier===to){
    if(!chosen)quality.apply(from);
    else quality.guard.undo(gl.isContextLost()?'lost the graphics context':e.message==='ran out of graphics memory'?e.message:'could not load');
    console.warn('Applying graphics:',e);
   }
  }finally{
   clearTimeout(timer);
   if(active===job){
    active=null;
    box.hidden=true;
    menu.inert=false;
    trial.graphicsReady();
    quality.guard.applied();
   }
  }
 };
 Object.defineProperty(quality,'changing',{get:()=>!!active});
}
