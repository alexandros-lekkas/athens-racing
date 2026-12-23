// Three's patched program lookup (Tools/instanced-fallback.mjs): one long
// lookup per kind of draw, and a new one whenever something that shapes the
// program changes. No browser.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {adaptRenderer} from '../Tools/instanced-fallback.mjs';

const src=adaptRenderer(readFileSync(new URL('../node_modules/three/build/three.module.js',import.meta.url),'utf8'));
const from=src.indexOf('const KNOWN = '),to=src.indexOf('function getUniformList( materialProperties )');
assert.ok(from>0&&to>from);
const env={long:0};
const make=new Function('env',`let _currentRenderTarget=null;const LinearSRGBColorSpace='linear',clipping={numPlanes:0},_this={shadowMap:{enabled:true,type:2}};
 const getUniformList=p=>p.uniformsList??=[];
 function getProgram(m,scene,o){env.long++;const p=env.p;p.uniforms??={};p.currentProgram={id:env.long};p.uniformsList=null;p.instancing=!!o.isInstancedMesh;p.toneMapping=env.tone;p.fog=scene.fog;p.envMap=env.envMap;return p.currentProgram;}
 ${src.slice(from,to)}
 return {call:rememberedProgram,target:t=>{_currentRenderTarget=t;},shadow:_this.shadowMap,clipping};`)(env);
const material={version:1,side:0},scene={fog:{}},lights={state:{version:3}},probe={};
const plain={},instanced={isInstancedMesh:true,instanceColor:null},tinted={isInstancedMesh:true,instanceColor:{}},batch={isBatchedMesh:true,_colorsTexture:null};
env.p={};env.tone=4;
const ask=(o,{envMap=probe,tone=4,space='srgb',morphs=0}={})=>{env.tone=tone;env.envMap=envMap;return make.call(env.p,material,scene,o,lights,envMap,space,tone,false,false,morphs);};
const first=[plain,instanced,tinted,batch].map(o=>ask(o));
assert.equal(new Set(first).size,4);assert.equal(env.long,4);
for(let i=0;i<20;i++)[plain,instanced,tinted,batch].forEach((o,k)=>{assert.equal(ask(o),first[k]);assert.equal(env.p.instancing,!!o.isInstancedMesh);assert.equal(env.p.currentProgram,first[k]);});
assert.equal(env.long,4,'the same draws again ask Three nothing');
// Back and front of a double-sided transparent part.
material.side=1;const back=ask(plain);material.side=0;
assert.notEqual(back,first[0]);assert.equal(ask(plain),first[0]);assert.equal(env.long,5);
// A mirror: another target, colour space and tone mapping; a multisampled one is its own case.
make.target({samples:0});const glass=ask(plain,{tone:0,space:'linear'});assert.equal(env.p.toneMapping,0);
make.target({samples:4});assert.notEqual(ask(plain,{tone:0,space:'linear'}),glass);
make.target(null);assert.equal(ask(plain),first[0]);assert.equal(env.p.toneMapping,4);assert.equal(env.long,7);
// Whatever shapes the program is asked for again.
const again=(name,change)=>{const n=env.long;change();ask(plain);assert.equal(env.long,n+1,name);ask(plain);assert.equal(env.long,n+1,name+', once');};
again('material version',()=>{material.version++;});
again('light count',()=>{lights.state.version++;});
again('fog',()=>{scene.fog={};});
again('shadows off',()=>{make.shadow.enabled=false;});
again('shadow type',()=>{make.shadow.type=1;});
again('uniforms rebuilt by another program',()=>{env.p.uniforms={};});
{const n=env.long;ask(plain,{envMap:{}});assert.equal(env.long,n+1,'environment');}
{const n=env.long;ask({isSkinnedMesh:true});ask({isSkinnedMesh:true});ask(plain,{morphs:2});assert.equal(env.long,n+3,'skins and morph targets always go the long way');}
console.log('PASS remembered programs: one lookup per kind of draw, renewed by version, lights, fog, environment, shadows and uniforms');
