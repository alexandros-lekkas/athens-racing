// Tilt steering from deviceorientation. The maths is in touch-math.js; this owns the listener, the
// iOS permission (it must be asked from a user gesture) and the 1.5 s wait for a first sample.
import {tiltAngle,screenAngle} from './touch-math.js';

export function tiltSensor(){
  let angle=null,seen=false,listening=false,screen=0,status='off',pending=null;
  const readScreen=()=>{screen=screenAngle(globalThis.screen?.orientation?.angle,globalThis.orientation);};
  const onSample=e=>{
    if(e.beta==null||e.gamma==null)return;
    seen=true;
    angle=tiltAngle(e.beta,e.gamma,screen);
  };
  function listen(){
    if(listening)return;
    listening=true;readScreen();
    addEventListener('deviceorientation',onSample);
    globalThis.screen?.orientation?.addEventListener?.('change',readScreen);
    addEventListener('orientationchange',readScreen);
  }
  function stop(){
    if(!listening)return;
    listening=false;angle=null;
    removeEventListener('deviceorientation',onSample);
    globalThis.screen?.orientation?.removeEventListener?.('change',readScreen);
    removeEventListener('orientationchange',readScreen);
  }
  // Resolves true once samples arrive, false if permission is refused or nothing comes in 1.5 s.
  // Call it synchronously inside a tap handler so iOS can show its prompt.
  function start(){
    if(status==='ok'&&listening)return Promise.resolve(true);
    if(pending)return pending;
    const Event=globalThis.DeviceOrientationEvent;
    if(!Event){status='failed';return Promise.resolve(false);}
    status='asking';
    let ask;
    try{ask=typeof Event.requestPermission==='function'?Event.requestPermission():Promise.resolve('granted');}
    catch{ask=Promise.resolve('denied');}
    pending=Promise.resolve(ask).catch(()=>'denied').then(answer=>{
      if(answer!=='granted')return false;
      listen();
      return new Promise(done=>{
        const t0=performance.now();
        const check=()=>{if(seen)done(true);else if(performance.now()-t0>1500)done(false);else setTimeout(check,100);};
        check();
      });
    }).then(ok=>{
      pending=null;status=ok?'ok':'failed';
      if(!ok)stop();
      return ok;
    });
    return pending;
  }
  return {start,stop,get angle(){return angle;},get status(){return status;}};
}
