// Settings › Controls › Buttons (feel lane): rebinding and wheel calibration.
// Hill-climb round 1: three competing builds, chosen with #controls=a|b|c
// (default a). The winner replaces this file's body.
import {installControls as a} from './controls-a.js';
import {installControls as b} from './controls-b.js';
import {installControls as c} from './controls-c.js';
export function installControls(trial){
  const v=new URLSearchParams(location.hash.slice(1)).get('controls');
  return ({a,b,c}[v]??a)(trial);
}
