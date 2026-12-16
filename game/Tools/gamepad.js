/*! gamepad-wrapper 1.3.4
MIT License

Copyright (c) 2022 Felix (Tianrui) Zhang

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
import {GamepadWrapper,STANDARD_AXES as A} from './vendor/gamepad-wrapper/index.js';
import {padButton as button} from './bindings.js';
import {wheel,connectedWheel,readWheel} from './wheel.js';

// The standard Gamepad API reports positions. The legends printed at
// those positions differ, and USB adapters can hide the controller name.
const layouts={
  xbox:{A:'A',B:'B',X:'X',Y:'Y',RT:'RT',LT:'LT',RB:'RB',LB:'LB',Start:'Start',View:'View'},
  switch:{A:'B',B:'A',X:'Y',Y:'X',RT:'ZR',LT:'ZL',RB:'R',LB:'L',Start:'+',View:'−'},
  ps:{A:'×',B:'○',X:'□',Y:'△',RT:'R2',LT:'L2',RB:'R1',LB:'L1',Start:'Options',View:'Share'},
  generic:{A:'↓',B:'→',X:'←',Y:'↑',RT:'RT',LT:'LT',RB:'RB',LB:'LB',Start:'Start',View:'View'}
};
// The printed name of a standard-mapping button index for this layout.
const POSITIONS=['A','B','X','Y','LB','RB','LT','RT','View','Start'];
export function buttonName(index,labels){
  if(index==null||index<0)return '—';
  if(index<10)return labels[POSITIONS[index]];
  return ['L3','R3','D-pad ↑','D-pad ↓','D-pad ←','D-pad →','Home'][index-10]??'#'+index;
}
export function padLabels(id='',choice='auto'){
  if(choice!=='auto'&&Object.hasOwn(layouts,choice))return layouts[choice];
  if(/mora[ _-]*2|nintendo|switch|joy-con|057e/i.test(id))return layouts.switch;
  if(/dualsense|dualshock|playstation|054c/i.test(id))return layouts.ps;
  if(/xbox|xinput|045e/i.test(id))return layouts.xbox;
  return layouts.generic;
}

// Some browsers hand out a fresh snapshot on every poll. Keep button
// history across snapshots, but never across disconnects or device swaps.
export function controllerReader(){
  let state,device,index,id;
  return pad=>{
    if(!pad){state=null;return null;}
    if(!state||index!==pad.index||id!==pad.id||device.buttons.length!==pad.buttons.length){
      index=pad.index;id=pad.id;
      device={mapping:'standard',buttons:Array.from(pad.buttons,()=>({value:0}))};
      state=new GamepadWrapper(device,{buttonPressValueMin:.5});
    }
    device.axes=pad.axes;
    for(let i=0;i<device.buttons.length;i++){
      const b=pad.buttons[i];
      device.buttons[i].value=i===6||i===7?b?.value:Number(!!b?.pressed);
    }
    state.update();
    return state;
  };
}

// Match CoastGame.cpp's Axis response for the left stick and both triggers.
function axis(value) {
  if (!Number.isFinite(value) || Math.abs(value) <= .12) return 0;
  return Math.sign(value) * Math.min(1, (Math.abs(value) - .12) / .88);
}

export function connectedPad() {
  if (globalThis.document && !document.hasFocus()) return;
  try {
    return globalThis.navigator?.getGamepads?.().find(p => p?.connected && p.mapping === 'standard');
  } catch (error) {
    // An embedded preview can deny the Gamepad API through Permissions Policy.
    if (error.name !== 'SecurityError') throw error;
  }
}

export function gamepadControls(pressed,settings={}) {
  const down = (a,b) => Number(pressed.has(a) || pressed.has(b));
  const sample=controllerReader();
  let previousIndex, previousId;
  let recoveryArmed = false, heldSince;
  const wheelInput={steer:0,gas:0,brake:0};
  let latched=false,wasSqueezed=false;
  return function readControls(now = performance.now()) {
    const pad = connectedPad();
    // Feel lane: a calibrated wheel and pedals (Tools/wheel.js) drive alongside any pad.
    const rig = globalThis.document && !document.hasFocus() ? undefined : connectedWheel();
    const w = readWheel(rig, rig && wheel.profile, wheelInput);
    const input=sample(pad);
    const stick=rig?w.steer:axis(input?.getAxis(A.THUMBSTICK_LEFT_X));
    const pedals=settings.pedals==='stick'?axis(input?.getAxis(A.THUMBSTICK_LEFT_Y)):0;
    // Feel lane: every driving button comes from Tools/bindings.js (defaults:
    // RT gas, LT brake, A parking brake, X restart, Y camera, LB RB paddles, R3 recover).
    const gas=settings.pedals==='stick'?Math.max(0,-pedals):Math.max(0,axis(input?.getButtonValueByIndex(button('gas'))));
    const brake=settings.pedals==='stick'?Math.max(0,pedals):Math.max(0,axis(input?.getButtonValueByIndex(button('brake'))));
    const handbrake=!!input?.getButtonByIndex(button('handbrake'));
    let gasIn=Math.max(gas,w.gas);const brakeIn=Math.max(brake,w.brake);
    // Settings › Accessibility › Throttle: a squeeze latches full throttle, another or the brake lets go.
    if(settings.throttle==='toggle'){
      const squeezed=gasIn>.5,live=globalThis.document?.body?.dataset.trial==='running';
      if(squeezed&&!wasSqueezed&&live)latched=!latched;
      // ...and lets go when its device is gone (no pad and no wheel) or the brake is pressed.
      if(brakeIn>.3||!live||(!pad&&!rig))latched=false;
      wasSqueezed=squeezed;gasIn=latched?1:0;
    }else latched=false;
    const restart=!!input?.getButtonByIndex(button('restart'));
    // Round 7 (handling): bumpers are the paddles (LB down, RB up), View
    // the selector lever, D-pad up Driving Experience Control, D-pad down DSC.
    const shiftDown = !!pad?.buttons[button('down')]?.pressed, shiftUp = !!pad?.buttons[button('up')]?.pressed;
    const gearLever = !!pad?.buttons[8]?.pressed, modeButton = !!pad?.buttons[12]?.pressed, dscButton = !!pad?.buttons[13]?.pressed;
    const same = pad?.index === previousIndex && pad?.id === previousId;
    // R3 is separate from the look axes. Require a release in live driving
    // after a menu, photo, focus loss, controller change or completed hold.
    const ui = globalThis.document?.body?.dataset;
    const driving = ui?.trial === 'running' && ui.view === 'drive' && !document.hidden;
    if (!pad || !same || !driving || restart || pad.buttons[9]?.pressed) {
      recoveryArmed = false;
      heldSince = undefined;
    }
    if (pad && driving && !pad.buttons[button('recover')]?.pressed) {
      recoveryArmed = true;
      heldSince = undefined;
    } else if (recoveryArmed) {
      heldSince ??= now;
      if (now - heldSince >= 750) {
        recoveryArmed = false;
        // Use the existing Backspace path in play.js, including timed charges.
        for (const type of ['keydown', 'keyup']) {
          window.dispatchEvent(new KeyboardEvent(type, {code:'Backspace', key:'Backspace', cancelable:true}));
        }
      }
    }
    const controls = {
      throttle: down('KeyW','ArrowUp') || gasIn,
      brake: down('KeyS','ArrowDown') || brakeIn,
      steer: stick,
      keySteer: down('KeyD','ArrowRight') - down('KeyA','ArrowLeft'),
      handbrake: pressed.has('Space') || handbrake,
      shiftUp: pressed.has('KeyE') || shiftUp, shiftDown: pressed.has('KeyQ') || shiftDown,
      gearLever: pressed.has('KeyG') || gearLever, modeButton: pressed.has('KeyX') || modeButton,
      dscButton: pressed.has('KeyV') || dscButton,
      active: !!(stick || gasIn || brakeIn || handbrake),
      camera: !!input?.getButtonDownByIndex(button('camera')),
      restart: !!input?.getButtonDownByIndex(button('restart')),
    };
    previousIndex = pad?.index;
    previousId = pad?.id;
    return controls;
  };
}

// Match the progressive visual rack used by the native cockpit. Road wheel
// angles come from the simulation and are independent of the rim rotation.
export function rimAngle(steer) {
  const u = steer / .55;
  return steer * (15.1 + (2 * Math.PI / .55 - 15.1) * u * u);
}
