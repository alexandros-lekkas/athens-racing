// The mode-select screen (lane "modes"): one screen listing every way to
// drive, opened from the title's Modes word. Tools/trial.js owns the screen
// machinery (focus, the prompt bar, keyboard, pad and touch); a design here
// only supplies markup, styles and how an entry is drawn.
//
// Contract, shared by every design:
//   modeSelect(kit) -> {html, css, touchCss, render(entries, current)}
//   kit: {icon(name), ico(name), head(art, titleHtml), back (the Back prompt
//         markup), GO (the A-button chip), word(id, art, label) (a tower slab
//         button with the id trial-<id>), formatTime(seconds), shortTime(seconds),
//         medalDisc(tier) (an inline medal disc), touch (phone layout)}
//   html: the inside of <div class="screen" id="trial-modes">. Every
//         selectable entry is a <button class="item" data-run="<run id>">; the
//         Back control is <button class="item" id="trial-modes-back">. Up/Down
//         and Left/Right move focus through the .item buttons in DOM order; A,
//         Enter, a click or a tap selects; B, Esc or Back leaves.
//   render(entries, current) fills the entries in, every time the screen opens.
//   entries: [{id, kind:'full'|'stage'|'daily'|'reverse'|'drift', name,
//              stage (1-4 for stages), km, best (seconds or null),
//              medal ({id,name} won by the best, or null), next ({id,name,time}
//              the next medal to reach, or null), note (short extra, e.g. the
//              daily's light), soon (true: shown but not selectable yet)}]
//   current: the id of the run the title will start.
// Choosing an entry starts that run at once (Tools/trial.js).
// Desktop sizes are rem (one rem is 1/120 of the window width); `touchCss`
// is the phone layer (px, unlayered, Tools/trial.js touchCss conventions).
import {modeSelect as a} from './mode-select-a.js';
import {modeSelect as b} from './mode-select-b.js';
import {modeSelect as c} from './mode-select-c.js';
// Comparing the competing designs (hill climb, round 1): #modesui=a|b|c.
export function modeSelect(kit){
  const pick=new URLSearchParams(globalThis.location?.hash.slice(1)).get('modesui');
  return ({a,b,c}[pick]??tower)(kit);
}
function tower(kit){
  const {head,back,word}=kit;
  // Baseline: the pause menu's tower, one slab per run (the old Practice screen).
  const html=`<i class="wedge"></i><i class="stripe"></i>
 ${head('flag','<h2>Modes</h2>')}
 <nav class="tower sheet" data-tower="12,43,5.25,5.25,.45,2,1.3" id="trial-mode-list"></nav>`;
  return {html,css:'',touchCss:'',render(entries,current,root){
    const list=root.querySelector('#trial-mode-list');
    list.innerHTML=entries.map(e=>word('run-'+e.id,null,e.name).replace('<button ',`<button data-run="${e.id}" `)).join('')+
      `<button class="item" id="trial-modes-back"><span class="lab">${back}</span></button>`;
  }};
}
