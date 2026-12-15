// The racing line drawn on the road (feel lane, Settings › Driving › Racing line).
// Hill-climb round 1: three competing builds, chosen with #lineview=a|b|c
// (default a). The winner replaces this file's body.
import {racingLineView as a} from './racing-line-a.js';
import {racingLineView as b} from './racing-line-b.js';
import {racingLineView as c} from './racing-line-c.js';
export function racingLineView(scene,host){
  const v=new URLSearchParams(globalThis.location?.hash.slice(1)??'').get('lineview');
  return ({a,b,c}[v]??a)(scene,host);
}
