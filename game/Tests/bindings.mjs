import assert from 'node:assert/strict';
import {ACTIONS,defaultBindings,loadBindings,saveBindings,assignKey,assignButton,clearKey,keyName,keysFor,translate,rebuild,padButton} from '../Tools/bindings.js';
// Rebinding: swaps on conflict, saved and validated, translated only while driving.
const store=new Map(),storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
const b=loadBindings(storage);
assert.deepEqual(b,defaultBindings());
rebuild(b);
assert.equal(translate('KeyW',true,b),'KeyW','defaults pass straight through');
// Gas onto I: W is free and does nothing while driving; I drives as W.
assignKey(b,'gas',0,'KeyI');rebuild(b);
assert.equal(translate('KeyI',true,b),'KeyW');
assert.equal(translate('KeyW',true,b),null);
assert.equal(translate('ArrowUp',true,b),'ArrowUp','the second key keeps its alias');
assert.equal(translate('KeyW',false,b),'KeyW','menus get the real key');
assert.equal(translate('KeyI',false,b),'KeyI');
// A conflict swaps: brake onto I takes gas's I and gives gas brake's old S.
const r=assignKey(b,'brake',0,'KeyI');rebuild(b);
assert.deepEqual(r.swapped,{id:'gas',slot:0,code:'KeyS'});
assert.deepEqual(b.keys.gas,['KeyS','ArrowUp']);
assert.deepEqual(b.keys.brake,['KeyI','ArrowDown']);
assert.equal(translate('KeyS',true,b),'KeyW');
assert.equal(translate('KeyI',true,b),'KeyS');
// Reserved keys are refused; an action never loses its last key.
assert.equal(assignKey(b,'gas',0,'Escape').ok,false);
assert.equal(assignKey(b,'gas',0,'Enter').ok,false);
assert.equal(clearKey(b,'handbrake',0),false);
assert.equal(clearKey(b,'gas',1),true);
assert.deepEqual(keysFor(b,'gas'),['S']);
// Buttons swap too, and the menu buttons are refused.
assignButton(b,'handbrake',3);
assert.equal(padButton('handbrake',b),3);
assert.equal(padButton('camera',b),0,'camera took the old A');
assert.equal(assignButton(b,'gas',9).ok,false,'Start stays pause');
// Saved and read back; a hand-edited save with duplicates is repaired.
saveBindings(b,storage);
assert.deepEqual(loadBindings(storage),b);
store.set('vouliagmeni.bindings.v1',JSON.stringify({keys:{gas:['KeyX','KeyX'],brake:['KeyX',null],left:['Escape',null]},pad:{gas:7,brake:7}}));
const fixed=loadBindings(storage);
assert.deepEqual(fixed.keys.gas,['KeyX',null]);
assert.deepEqual(fixed.keys.brake,['KeyS','ArrowDown'],'brake loses the duplicate and gets its defaults back');
assert.deepEqual(fixed.keys.left,['KeyA','ArrowLeft'],'a reserved key in a save is ignored');
assert.equal(fixed.pad.brake,null);
assert.deepEqual([keyName('KeyQ'),keyName('ArrowLeft'),keyName('Digit4'),keyName('ShiftLeft'),keyName('Numpad5'),keyName('Semicolon')],['Q','←','4','Shift','Num 5',';']);
assert.equal(ACTIONS.length,new Set(ACTIONS.map(a=>a.code)).size);
console.log('Bindings: swaps, reserved keys, last key kept, saved, repaired and driving-only translation passed');
