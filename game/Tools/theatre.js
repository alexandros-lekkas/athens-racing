// Replays and photo mode. Tools/play.js calls the hooks below once a frame;
// Tools/trial.js shows this module's screens over the results and the pause
// menu (trial.addScreen). While neither is open the only per-frame work is the
// recorder (Tools/replay-tape.js), a few hundred nanoseconds.
//
//   record(p,brake,throttle)  every frame, after the car is placed
//   finish(time,date,record)  at the line (from the trial's finish hook)
//   reset()                   a new run, the title
//   tick(dt)                  before the physics; true while the view is held
//   pose(p)                   overwrite the drawn pose with the replayed one
//   wheel(i)                  {steer, roll} for wheel i while replaying
//   camera(camera,p,dt)       last word on the camera
//
// Stored on the device: the last run and the best run's tapes
// (vouliagmeni.replay.v1.last / .best, base64), nothing else.
import {Tape,encodeTape,decodeTape,toBase64,fromBase64,ghostSamples,CH,value} from './replay-tape.js';
import {ReplayPlayer} from './replay-player.js';
import {replayWorld} from './replay-world.js';
import {newGhostId,uploadGhost,fetchGhost,ghostIdFrom,ghostUrl} from './ghost-link.js';

export const CAMERAS=['auto','chase','cockpit','trackside','drone'];
export const RATES=[.25,.5,1,2];
const KEY='vouliagmeni.replay.v1.';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

export function theatre({T,drive,trial,camera:mainCamera,course,store,game,jumped,mode,paint,light,studio,ghosts}){
  const tape=new Tape();
  const tapes={last:null,best:null};
  let recording=false;
  // ---- Recording -----------------------------------------------------------
  function record(p,brake,throttle){
    const state=trial.state;
    if(state==='running'){
      if(!recording&&!replay.active){
        recording=true;
        tape.begin(drive,{course:course.id??'',light:light?.()??'',paint:paint?.()??'',start:course.start,finishAt:course.finish});
      }
      tape.frame(drive,p,brake,throttle);
    }else if(recording&&state==='finished'){
      // Practice and sector runs: no official time, still a replay.
      finish(drive.clock,Date.now(),false,true);
    }
  }
  // time: the official time (s). record: a new best. practice: not a whole run.
  // raw: the time without the trial's hit and recovery fees.
  function finish(time,date,record,practice,raw=time){
    if(!recording)return;
    recording=false;
    const run=tape.end(drive,drive.pose(),{ms:Math.round(time*1000),fees:Math.round((time-raw)*1000),date,practice:!!practice});
    if(!run||run.n<2){
      // Too long to record (or nothing recorded): don't offer an older run.
      tapes.last=null;
      for(const id of ['replay','share']){const b=document.getElementById('trial-'+id);if(b)b.hidden=true;}
      try{store?.removeItem(KEY+'last');}catch{}
      return;
    }
    tapes.last=run;
    // Share only when the share card is installed (Tools/share-card.js sets api.share).
    for(const id of ['replay','share']){const b=document.getElementById('trial-'+id);if(b)b.hidden=id==='share'&&typeof api.share!=='function';}
    // Five actions fit the results bar: with Share, the photo is P or the pad's View button.
    const photoButton=document.getElementById('trial-photo');
    if(photoButton)photoButton.hidden=typeof api.share==='function';
    trial.refresh?.();
    if(record&&!practice)tapes.best=run;
    run.encoding=encodeTape(run);
    run.encoding.then(bytes=>{
      run.bytes=bytes;
      save('last',bytes);
      if(record&&!practice)save('best',bytes);
    }).catch(()=>{});
  }
  function save(which,bytes){try{store?.setItem(KEY+which,toBase64(bytes));}catch{}}
  async function load(which){
    if(tapes[which])return tapes[which];
    try{
      const text=store?.getItem(KEY+which);if(!text)return null;
      const bytes=fromBase64(text);
      const run=await decodeTape(bytes);run.bytes=bytes;
      return tapes[which]=run;
    }catch{return null;}
  }
  // Before the drive resets (Tools/play.js): the live damage and debris lists
  // come back at once, so the reset clears them and not the replay's.
  function reset(){
    if(replay.active)replay.close(true,true);
    else replay.world?.abort();
    if(photo?.active)photo.close(true);
    recording=false;tape.reset();
  }

  // ---- Trackside cameras ---------------------------------------------------
  // On the road edge opposite the car, every 160 m (high ones every fourth),
  // so none is ever inside a hill or a wall. Built per replay from the run.
  function trackside(player){
    const list=[],T0=player.tape,first=value(T0,CH.s,0),last=value(T0,CH.s,T0.n-1);
    for(let s=first+90,k=0;s<last-10;s+=160,k++){
      const t=player.timeAtStation(s),i=Math.min(T0.n-1,Math.round(t*T0.rate));
      const side=Math.sign(value(T0,CH.offset,i))||1;
      const road=drive.at(s),width=drive.courseWidth?.(s)??5.5;
      const off=-side*(width-.6);
      list.push({s,t,high:k%4===3,x:road.x-Math.sin(road.yaw)*off,y:road.y+Math.cos(road.yaw)*off,z:drive.axleChord(s).z+(k%4===3?5.5:1.05)});
    }
    return list;
  }
  // The director: a fixed schedule from the run, so a scrub always shows the
  // same shot at the same time. Impacts get a trackside view of the moment.
  function direct(player,cams){
    const shots=[],D=player.duration,hits=player.events.filter(e=>e.type==='impact'&&e.strength>.25).map(e=>e.t);
    let t=0,k=0,seed=Math.round(D*1000)%9973||7;
    const rnd=()=>((seed=(seed*16807)%2147483647)/2147483647);
    const order=['chase','trackside','drone','trackside','cockpit','trackside','chase','drone'];
    while(t<D){
      let len=4.5+rnd()*3.5,type=order[k++%order.length];
      const hit=hits.find(h=>h>t+1&&h<t+len+2);
      if(hit!=null){type='trackside';len=Math.max(3,hit-t+2.2);}
      const end=Math.min(D,t+len);
      const shot={from:t,to:end,type};
      if(type==='trackside'){
        // The camera the car reaches two thirds of the way through.
        const s=player.tape.ch[CH.s][Math.min(player.tape.n-1,Math.round((t+(end-t)*.66)*player.rate))]/100;
        let best=null,gap=Infinity;
        for(const c of cams){const g=Math.abs(c.s-(s+12));if(g<gap){gap=g;best=c;}}
        if(!best||gap>140)shot.type='chase';else shot.cam=best;
      }
      shots.push(shot);t=end;
    }
    return shots;
  }

  // ---- Replay --------------------------------------------------------------
  const listeners=new Set();
  const emit=()=>{for(const f of listeners)f();};
  const replay={
    // The replay camera is the player's preference: kept in this browser (vouliagmeni.replay.v1.camera).
    active:false,playing:false,time:0,rate:1,camera:(()=>{try{const c=store?.getItem(KEY+'camera');return CAMERAS.includes(c)?c:'auto';}catch{return 'auto';}})(),player:null,run:null,
    shots:[],cams:[],world:null,savedMode:0,shot:null,lastCut:-1,
    get duration(){return this.player?.duration??0;},
    clock(t=this.time){return this.player?.clock(t)??0;},
    on(f){listeners.add(f);return()=>listeners.delete(f);},
    has(which='last'){return !!tapes[which]||!!store?.getItem?.(KEY+which);},
    async open(which='last'){
      const run=await load(which);
      if(!run)return false;
      if(this.active)this.close(true);
      this.run=run;this.player=new ReplayPlayer(run,drive);
      this.cams=trackside(this.player);this.shots=direct(this.player,this.cams);
      this.world=replayWorld(drive,this.player);this.world.enter();
      this.savedMode=mode();
      this.active=true;this.playing=true;this.time=0;this.rate=1;this.shot=null;
      jumped();emit();
      return true;
    },
    close(quiet,abort){
      if(!this.active)return;
      this.active=false;this.playing=false;
      if(abort)this.world?.abort();else this.world?.leave();
      mode(this.savedMode);
      jumped();
      if(!quiet)emit();
    },
    play(){if(!this.active)return;if(this.time>=this.duration-1e-3)this.seek(0);this.playing=true;emit();},
    pause(){this.playing=false;emit();},
    toggle(){this.playing?this.pause():this.play();},
    seek(t){
      if(!this.active)return;
      const next=clamp(t,0,this.duration);
      if(Math.abs(next-this.time)<1e-6)return;
      this.world?.seek(next);
      this.time=next;this.shot=null;jumped();emit();
    },
    step(frames){this.pause();this.seek(this.time+frames/20);},
    setRate(r){this.rate=RATES.includes(r)?r:1;emit();},
    cycleRate(dir=1){const i=RATES.indexOf(this.rate);this.setRate(RATES[(i+dir+RATES.length)%RATES.length]);},
    setCamera(name){if(CAMERAS.includes(name)){this.camera=name;this.shot=null;try{store?.setItem(KEY+'camera',name);}catch{}jumped();emit();}},
    cycleCamera(dir=1){const i=CAMERAS.indexOf(this.camera);this.setCamera(CAMERAS[(i+dir+CAMERAS.length)%CAMERAS.length]);},
    // Sector lines and hits along the timeline, as fractions of the duration.
    markers(){
      if(!this.player)return [];
      const P=this.player,D=P.duration||1,out=[];
      const span=course.finish-course.start;
      for(const f of [1/3,2/3])out.push({kind:'sector',at:P.timeAtStation(course.start+span*f)/D});
      for(const e of P.events)if(e.type==='impact'&&e.strength>.25)out.push({kind:'hit',at:e.t/D});
      return out;
    },
    // The shot in use now: one of chase, cockpit, trackside, drone.
    view(){
      if(this.camera!=='auto')return this.camera;
      return this.shots.find(s=>this.time>=s.from&&this.time<s.to)?.type??'chase';
    },
  };
  // Physics is off while replaying; the drawn time moves here.
  let dtScaled=0;
  function tick(dt){
    if(photo?.active){dtScaled=0;return true;}
    if(!replay.active){
      // After Back: two more frames hand the live damage and debris lists back.
      if(replay.world?.busy)replay.world.frame(0);
      return false;
    }
    dtScaled=replay.playing?dt*replay.rate:0;
    if(replay.playing){
      replay.time+=dtScaled;
      if(replay.time>=replay.duration){replay.time=replay.duration;replay.playing=false;emit();}
    }
    replay.world?.frame(replay.time);
    return true;
  }
  const impact={id:0,kind:'',material:'',strength:0,dv:0,x:0,y:0,z:0,age:9};
  let shake=0,lastT=0;
  function pose(p){
    if(!replay.active)return;
    replay.player.pose(p,replay.time);
    // Impacts while playing forward: the sound, the sparks and a camera shake.
    if(replay.playing&&replay.time>lastT){
      for(const e of replay.player.between(lastT,replay.time)){
        if(e.type!=='impact')continue;
        Object.assign(impact,{kind:e.kind,material:e.material,strength:e.strength,dv:e.dv,x:e.x,y:e.y,z:e.z,age:0});impact.id++;
        shake=Math.max(shake,clamp(e.dv/10,0,1));
      }
    }
    lastT=replay.time;
    impact.age+=dtScaled;shake=Math.max(0,shake-dtScaled*2.5);
    p.impact=impact;p.shake=shake;
  }
  const wheel=i=>replay.player.wheel[i];
  // ---- Cameras -------------------------------------------------------------
  const eye=new T.Vector3(),aim=new T.Vector3();
  let droneAngle=0;
  // Set the game's own view (chase 0, cockpit 1) before play.js places the
  // camera; the other shots are placed in camera() after it.
  function view(){
    if(!replay.active)return;
    const v=replay.view(),shot=replay.camera==='auto'?replay.shots.find(s=>replay.time>=s.from&&replay.time<s.to):null;
    if(shot!==replay.shot){
      if(replay.shot&&shot)jumped(true);
      replay.shot=shot;
    }
    mode(v==='cockpit'?1:0);
  }
  function placeTrackside(camera,p,cam){
    eye.set(cam.x,cam.z,cam.y);
    camera.position.copy(eye);
    const d=Math.hypot(p.x-cam.x,p.y-cam.y,p.z+.6-cam.z)||1;
    aim.set(p.x+1.1*Math.cos(p.yaw),p.z+.6,p.y+1.1*Math.sin(p.yaw));
    camera.lookAt(aim);
    // Zoom so the car fills about a third of the frame height, within limits.
    const fov=clamp(2*Math.atan(4.2/d)*180/Math.PI,7,55);
    if(Math.abs(camera.fov-fov)>.01){camera.fov=fov;camera.updateProjectionMatrix();}
  }
  function camera(camera,p,dt){
    if(photo?.active){photo.camera(camera,dt);return true;}
    if(!replay.active)return false;
    const v=replay.view();
    if(v==='trackside'){
      let cam=replay.shot?.cam;
      if(!cam){
        // Manual trackside: the next camera the car is approaching (or just passed).
        cam=replay.cams.find(c=>c.s>p.s-22)??replay.cams.at(-1);
      }
      if(cam){placeTrackside(camera,p,cam);return true;}
    }
    if(v==='drone'){
      droneAngle=replay.time*.16;
      const r=15,h=7.5,a=p.yaw+2.4+droneAngle;
      camera.position.set(p.x+r*Math.cos(a),p.z+h,p.y+r*Math.sin(a));
      camera.lookAt(p.x,p.z+.5,p.y);
      if(camera.fov!==40){camera.fov=40;camera.updateProjectionMatrix();}
      return true;
    }
    return false;
  }
  // ---- Shared ghosts (race-this-ghost links, Tools/ghost-link.js) ----------
  const ghost=run=>ghostSamples(run,drive);
  // The leaderboard post names this run's ghost and uploads it alongside; the
  // post never waits for it. Only the run just finished, at exactly that time.
  // Do Not Track or Global Privacy Control: no upload with the score, and the
  // score names no ghost. (A Share the player presses is their own choice.)
  const optedOut=()=>{try{return navigator.doNotTrack==='1'||navigator.globalPrivacyControl===true;}catch{return false;}};
  function ghostFor(ms){
    const run=tapes.last;
    if(!run||run.meta.practice||run.meta.ms!==ms||optedOut())return null;
    if(!run.ghostId){
      run.ghostId=newGhostId();
      run.uploaded=(run.encoding??Promise.resolve(run.bytes)).then(bytes=>uploadGhost(bytes,run.ghostId));
    }
    return run.ghostId;
  }
  // A link for the run just finished (uploads it if the board has not).
  async function linkFor(run=tapes.last){
    if(!run||run.meta.practice)return null;
    if(!run.ghostId){run.ghostId=newGhostId();run.uploaded=(run.encoding??Promise.resolve(run.bytes)).then(bytes=>uploadGhost(bytes,run.ghostId));}
    return (await run.uploaded)?ghostUrl(run.ghostId):null;
  }
  // Make a shared run the ghost to beat, if it is still wanted once it is here.
  async function pinShared(id,wanted=()=>true){
    const bytes=await fetchGhost(id);
    if(!bytes||!wanted())return false;
    try{
      const run=await decodeTape(bytes);
      if(!wanted()||run.meta.course&&course.id&&String(run.meta.course)!==String(course.id))return false;
      ghosts.pinned={...ghostSamples(run,drive),walls:[],date:0,shared:id,run};
      ghosts.cursor=0;
      return true;
    }catch{return false;}
  }
  // From a leaderboard row: race it now.
  let raceToken=0;
  async function race(id){
    const mine=++raceToken,state=trial.state,view=trial.view;
    // Not if the player started something else, or asked for another ghost, meanwhile.
    const wanted=()=>mine===raceToken&&trial.state===state&&trial.view===view;
    if(!await pinShared(id,wanted)||!wanted())return false;
    if(trial.view==='board')trial.leave();
    trial.retry();
    return true;
  }
  // A #ghost= link: the title shows the ghost and Start races it.
  const linked=ghostIdFrom();
  if(linked&&ghosts)pinShared(linked,()=>!raceToken&&!ghosts.pinned).then(ok=>{if(ok)trial.refresh?.();});

  // Photo mode plugs in here (Tools/photo-mode.js sets it).
  let photo=null;
  const api={
    tape,tapes,replay,record,finish,reset,tick,pose,wheel,view,camera,load,ghost,studio,T,drive,trial,jumped,mode,ghostFor,linkFor,race,pinShared,
    get active(){return replay.active||!!photo?.active;},
    get motionDt(){return dtScaled;},
    get brake(){return replay.active?replay.player.brake:0;},
    get throttle(){return replay.active&&replay.playing&&replay.rate===1?replay.player.throttle:0;},
    // Engine and world sounds only at normal speed while playing.
    get audible(){return replay.active&&replay.playing&&replay.rate===1;},
    set photo(v){photo=v;},get photo(){return photo;},
  };
  return api;
}
