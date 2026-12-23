// How far another driver's car leans on its springs, from its motion alone (rooms send no body angles).
// The same steady angles as Tools/browser-drive.js: 1.5 degrees of dive or squat and 2.4 of roll per g.
const G=9.81,PITCH=.0027,ROLL=.0042,RATE=11;
// along, across: acceleration in m/s², forward and to the right. state: {pitch, roll, vp, vr}, kept per car.
export function bodyLean(state,along,across,dt){
  const most=1.2*G,hold=v=>Number.isFinite(v)?Math.max(-most,Math.min(most,v)):0;
  const step=(value,rate,goal)=>{
    // Critically damped, exact for any frame length.
    const e=Math.exp(-RATE*dt),x=state[value]-goal,s=state[rate]+RATE*x;
    state[value]=goal+(x+s*dt)*e;state[rate]=(state[rate]-RATE*s*dt)*e;
  };
  if(!(dt>0))return state;
  step('pitch','vp',PITCH*hold(along));step('roll','vr',-ROLL*hold(across));
  return state;
}
export const leaning=()=>({pitch:0,roll:0,vp:0,vr:0});
