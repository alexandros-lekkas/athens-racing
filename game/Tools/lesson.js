// First-run lesson (feel lane). Hill-climb round 1: three competing builds,
// chosen with #lesson=a|b|c (default a). The winner replaces this file's body.
import {createLesson as a} from './lesson-a.js';
import {createLesson as b} from './lesson-b.js';
import {createLesson as c} from './lesson-c.js';
export function createLesson(host){
  return ({a,b,c}[host.variant]??a)(host);
}
