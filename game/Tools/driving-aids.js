// The game's side of the driving assists (feel lane): Settings › Driving rows
// switch them; the racing line is built the first time anything needs it
// (about 0.1 s, once). Tools/assists.js holds the logic and its evidence.
import {racingLine,createAssists,courseInside} from './assists.js';

// What each assist means for the leaderboard (Tests/assist-evidence.mjs):
// automatic braking turns a held throttle into a fast clean lap, so a run that used
// it never posts; the drawn line, keyboard steering help and the manual
// gearbox post with a tag.
export const POSTS_TAGGED=['line','steer','manual'];
export function usedAssists(settings){
  const used=[];
  if(settings.line&&settings.line!=='off')used.push('line');
  if(settings.steerhelp)used.push('steer');
  if(settings.gearbox==='manual')used.push('manual');
  if(settings.autobrake)used.push('autobrake');
  return used;
}

export function drivingAids(drive,settings){
  let line=null,aids=null;
  const on={autoBrake:false,steerHelp:false};
  function ensure(){
    if(line)return;
    drive.inside??=courseInside(drive.points??[]);
    line=racingLine(drive);
    aids=createAssists(line);
  }
  return {
    get line(){ensure();return line;},
    // Once per 120 Hz step, after the player's controls (Tools/play.js).
    apply(c,step){
      on.autoBrake=!!settings.autobrake;on.steerHelp=!!settings.steerhelp;
      if(!on.autoBrake&&!on.steerHelp)return c;
      ensure();
      return aids.apply(c,drive,step,on);
    },
    get braking(){return aids?.state.braking??0;},
    reset(){aids?.reset();},
  };
}
