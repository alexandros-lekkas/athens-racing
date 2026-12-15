import assert from 'node:assert/strict';
import {applyAccess,applyHands,HANDS} from '../Tools/access.js';
import {bindings,defaultBindings,translate,ACTIONS} from '../Tools/bindings.js';
import {loadSettings,SETTINGS,DEFAULTS} from '../Tools/settings.js';
// Accessibility: attributes on <html>, one-handed layouts as key bindings.
const attrs=new Map(),vars=new Map();
const doc={head:{append(){}},createElement:()=>({}),documentElement:{setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),style:{setProperty:(k,v)=>vars.set(k,v)}}};
applyAccess({...DEFAULTS},doc);
assert.equal(attrs.size,0,'defaults add nothing');
applyAccess({...DEFAULTS,shake:.5,palette:'cb',contrast:true,hud:1.3},doc);
assert.deepEqual([attrs.get('data-motion'),attrs.get('data-palette'),attrs.get('data-contrast'),vars.get('--hud')],['reduced','cb','','1.3']);
applyAccess({...DEFAULTS,shake:0},doc);
assert.equal(attrs.get('data-motion'),'minimal');
// Every row has a default it accepts, and every access row is on the page.
for(const row of SETTINGS)assert.ok(row.values.includes(DEFAULTS[row.id]),row.id+' default');
assert.deepEqual(SETTINGS.filter(r=>r.page==='access').map(r=>r.id),['shake','palette','hud','contrast','throttle','hands']);
// One-handed: a complete layout with no key twice, applied as bindings, Off restores.
const storage={setItem(){},getItem:()=>null};
for(const [hand,layout] of Object.entries(HANDS)){
  const keys=ACTIONS.map(a=>layout[a.id][0]);
  assert.equal(new Set(keys).size,ACTIONS.length,hand+' has one key per action');
  applyHands(hand,bindings,storage);
  for(const a of ACTIONS)assert.equal(translate(layout[a.id][0],true),a.code,hand+' '+a.id);
}
assert.equal(translate('KeyW',true),null,'WASD is off in the right-hand layout');
applyHands('off',bindings,storage);
assert.deepEqual(bindings,defaultBindings());
assert.equal(loadSettings({getItem:()=>JSON.stringify({hud:1.3,palette:'cb',throttle:'toggle'})}).throttle,'toggle');
console.log('Accessibility: motion, colours, contrast, HUD size, one-handed layouts and saved choices passed');
