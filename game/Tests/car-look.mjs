// The car-look engine without a browser: calipers found on the real model,
// every finish keeps the paint's shader program, plates and wheels recolour.
// Usage: node Tests/car-look.mjs
import assert from 'node:assert/strict';
import * as T from 'three';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import {caliperMask,carLook,PAINTS,FINISHES,WHEELS,CALIPERS,TINTS,LIVERIES,DEFAULT_LOOK} from '../Tools/car-look.js';

await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read('Generated/car.glb');
const blue=doc.getRoot().listNodes().find(n=>n.getName()==='Body').getMesh().listPrimitives().find(p=>p.getMaterial().getName()==='Z4_Blue');
const g=new T.BufferGeometry();
g.setAttribute('position',new T.BufferAttribute(blue.getAttribute('POSITION').getArray().slice(),3));
g.setIndex(new T.BufferAttribute(blue.getIndices().getArray().slice(),1));
const mask=caliperMask(g);
const n=mask.reduce((a,b)=>a+b,0),p=g.attributes.position;
// Two front and two rear calipers; the plate's EU band and badges stay blue.
let front=0,rear=0,plates=0;
for(let i=0;i<mask.length;i++){const x=p.getX(i);if(mask[i])x>0?front++:rear++;else if(Math.abs(x)>2)plates++;}
assert.ok(front>=900&&rear>=900,`calipers front ${front} rear ${rear}`);
assert.ok(plates>150,'plate bands not marked');
for(let i=0;i<mask.length;i++)if(mask[i])assert.ok(Math.abs(p.getZ(i))>.8&&p.getY(i)<.45);
console.log('calipers',n,'of',mask.length,'vertices');

// A stand-in car with the materials the engine looks for.
const phys=(name,extra={})=>Object.assign(new T.MeshPhysicalMaterial({name,clearcoat:1,...extra}));
const shell=new T.Group(),root=new T.Group();root.add(shell);
const body=new T.Group();body.name='Body';shell.add(body);
const paintMesh=new T.Mesh(new T.BoxGeometry(),phys('Z4_CarbonBlack'));body.add(paintMesh);
const blueMesh=new T.Mesh(g,phys('Z4_Blue',{color:new T.Color().setRGB(.012,.113,.47)}));body.add(blueMesh);
const rim=new T.Mesh(new T.BoxGeometry(),phys('Z4_FerricGrey',{color:new T.Color().setRGB(.16,.15,.14),metalness:.55,roughness:.4}));root.add(rim);
const glass=new T.MeshPhysicalMaterial({name:'Z4_Windscreen',transparent:true,opacity:.32});
globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>new Proxy({},{get:(t,k)=>k==='measureText'?()=>({width:100}):()=>{} ,set:()=>true})})};
const style=carLook(shell,{windscreen:glass});
const paint=paintMesh.material;
// Programs: the cache key and every define-driving property stay put across all choices.
const key=()=>[paint.customProgramCacheKey(),paint.clearcoat>0,paint.vertexColors,!!paint.map,paint.transparent].join();
const k0=key();
let refreshed=0;style.wheels={refresh(){refreshed++;}};
// Each paint brings its own finish (solid, metallic, frozen): every paint
// with every livery covers all three finishes.
const seen=new Set();
for(const paintId of PAINTS)for(const livery of LIVERIES){
 style.apply({paint:paintId.id,livery:livery.id});
 seen.add(style.look.finish);
 assert.equal(key(),k0,paintId.id+' '+livery.id);
}
assert.deepEqual([...seen].sort(),FINISHES.map(f=>f.id).sort(),'all three finishes applied');
// The livery hook wraps the paint once, also after a room's fallback paint
// (a guest sharing an earlier driver's paint) and a return to the garage.
const compiled=()=>{const sh={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>'};paint.onBeforeCompile(sh);return sh;};
const once=sh=>sh.fragmentShader.split('uniform vec3 liveryLayout').length-1;
assert.equal(once(compiled()),1);
style.room({own:false,swatch:'#9c1520',look:{...DEFAULT_LOOK,livery:'twin'}});
style.room(null);
style.room({own:false,swatch:'#2c63b5',look:DEFAULT_LOOK});
style.room(null);
style.apply({livery:'centre'});
const sh=compiled();
assert.equal(once(sh),1,'livery declared once after rooms');
assert.equal(sh.uniforms.liveryLayout.value.x,3,'the garage livery is live again');
assert.equal(key(),k0,'one program after rooms');
style.apply({...DEFAULT_LOOK});
assert.deepEqual(paint.color.toArray().map(v=>+v.toFixed(3)),[.006,.007,.009],'shipped black');
assert.equal(paint.roughness,.5);assert.equal(paint.specularIntensity,.12);
for(const w of WHEELS){style.apply({wheels:w.id});assert.ok(rim.material.color.equals(w.id==='ferric-grey'?new T.Color().setRGB(.16,.15,.14):w.color));}
assert.ok(refreshed>=WHEELS.length,'batched wheels re-read');
const caliper=blueMesh.geometry.attributes.color,at=mask.indexOf(1),off=mask.indexOf(0);
for(const c of CALIPERS){style.apply({calipers:c.id});assert.ok(Math.abs(caliper.getX(at)-c.color.r)<1e-6);assert.ok(Math.abs(caliper.getZ(off)-.47)<1e-6,'badges stay blue');}
for(const t of TINTS){style.apply({tint:t.id});assert.equal(style.exteriorOpacity,t.opacity);}
style.apply({plate:'IKA 2026'});assert.equal(style.plate.geometry.drawRange.count,12);
style.plate.visible=true;style.apply({plate:''});assert.equal(style.plate.geometry.drawRange.count,0,'no plate draw without custom text, whatever visible says');
// A rival copy gets its own calipers and rims, leaving the player's alone.
style.apply({calipers:'gold',wheels:'gold-bronze'});
const copy=root.clone(true);
const made=style.dress(copy,{calipers:'red',wheels:'reflex-silver'});
assert.ok(made.length>=2);
assert.ok(Math.abs(caliper.getX(at)-CALIPERS.find(c=>c.id==='gold').color.r)<1e-6,'player keeps gold');
console.log('car look: calipers, programs, wheels, tint, plate and rivals ok');
