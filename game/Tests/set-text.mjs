// The driving display's text changes inside its own node: swapping the node
// restyles the whole page (Tools/set-text.js). Usage: node Tests/set-text.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setText} from '../Tools/set-text.js';
const element=text=>{
 let swaps=0,nodes=text?[{nodeType:3,nextSibling:null,data:text}]:[];
 return {get firstChild(){return nodes[0]??null;},get swaps(){return swaps;},
  get textContent(){return nodes.map(n=>n.data).join('');},
  set textContent(t){swaps++;nodes=t?[{nodeType:3,nextSibling:null,data:t}]:[];}};
};
const el=element('99'),node=el.firstChild;
for(const t of ['99','100','101'])setText(el,t);
assert.equal(el.textContent,'101');assert.equal(el.firstChild,node,'the same text node');assert.equal(el.swaps,0);
// :empty rules need a real swap in both directions.
setText(el,'');assert.equal(el.firstChild,null);setText(el,'');assert.equal(el.swaps,1);
setText(el,'-0.2');assert.equal(el.textContent,'-0.2');assert.equal(el.swaps,2);
// The numbers written while driving go through it.
const play=fs.readFileSync(new URL('../Tools/play.js',import.meta.url),'utf8');
for(const s of ['aside b','#gear'])assert.ok(play.includes(`setText(hud('${s}'),`)&&!play.includes(`hud('${s}').textContent=`),s+' changes in place');
for(const f of fs.readdirSync(new URL('../Tools/',import.meta.url)).filter(f=>/\.js$/.test(f)&&f!=='set-text.js')){
 const source=fs.readFileSync(new URL('../Tools/'+f,import.meta.url),'utf8');
 if(/\bsetText\(/.test(source))assert.match(source,/import \{setText\} from '\.\/set-text\.js'/,f+' imports it');
}
console.log('PASS set-text');
