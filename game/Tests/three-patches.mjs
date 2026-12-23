// The packed three.js (Tools/instanced-fallback.mjs) must draw exactly what the
// original draws, with fewer calls. Small scenes that hit every patched path:
// plain, instanced, batched and double-sided parts of one material, shadows,
// shared and swapped textures, a mirror drawn in the middle of the main view
// with lights of its own, and lights, fog and sky that change between frames.
//   node Tests/three-patches.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {adaptRenderer} from '../Tools/instanced-fallback.mjs';

const page=`
import * as T from 'three';
const SIZE=96,renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
renderer.setSize(SIZE,SIZE,false);renderer.shadowMap.enabled=true;renderer.toneMapping=T.ACESFilmicToneMapping;
const scene=new T.Scene(),camera=new T.PerspectiveCamera(50,1,.1,60);camera.position.set(0,3,9);camera.lookAt(0,0,0);
const noise=(seed,n=16)=>{const a=new Uint8Array(4*n*n);for(let i=0;i<a.length;i++)a[i]=i%4===3?255:seed=(seed*16807+i)%2147483647&255;const t=new T.DataTexture(a,n,n);t.wrapS=t.wrapT=T.RepeatWrapping;t.needsUpdate=true;return t;};
const maps=Array.from({length:14},(_,i)=>noise(i*97+13)),sky=n=>{const s=new T.Scene();s.background=new T.Color(n?0x334466:0xffcc88);const p=new T.PMREMGenerator(renderer),t=p.fromScene(s).texture;return t;};
const skies=[sky(0),sky(1)];scene.environment=skies[0];
const sun=(x,color)=>{const l=new T.DirectionalLight(color,2);l.position.set(x,8,4);l.castShadow=true;l.shadow.mapSize.set(128,128);for(const [k,v] of [['left',-6],['right',6],['top',6],['bottom',-6]])l.shadow.camera[k]=v;scene.add(l);return l;};
const lights=[sun(5,0xffeecc),sun(-5,0x88aaff)],fill=new T.HemisphereLight(0xaaccff,0x443322,.5);scene.add(fill);
const box=new T.BoxGeometry(1,1,1),ball=new T.SphereGeometry(.6,12,8);
const shared=new T.MeshStandardMaterial({map:maps[0],roughnessMap:maps[1]});
const add=(o,x,y,z)=>{o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;scene.add(o);return o;};
add(new T.Mesh(new T.PlaneGeometry(14,14).rotateX(-Math.PI/2),new T.MeshStandardMaterial({map:maps[2],normalMap:maps[3]})),0,-1,0);
add(new T.Mesh(box,shared),-3,0,0);add(new T.Mesh(ball,shared),3,0,0).receiveShadow=false;
const many=add(new T.InstancedMesh(box,shared,3),0,0,-2);for(let i=0;i<3;i++)many.setMatrixAt(i,new T.Matrix4().makeTranslation(2*i-2,1.4,0));
const tinted=add(new T.InstancedMesh(ball,shared,2),0,0,1);for(let i=0;i<2;i++){tinted.setMatrixAt(i,new T.Matrix4().makeTranslation(2*i-1,0,0));tinted.setColorAt(i,new T.Color(i?0xff8080:0x80ff80));}
const batch=m=>{const b=new T.BatchedMesh(4,400,800,m),a=b.addGeometry(box),c=b.addGeometry(ball);for(let i=0;i<4;i++)b.setMatrixAt(b.addInstance(i%2?a:c),new T.Matrix4().makeTranslation(1.5*i-2.2,-.4,2.4).scale(new T.Vector3(.5,.5,.5)));return b;};
const batches=[add(batch(shared),0,0,0),add(batch(shared),0,2.2,-1),add(batch(new T.MeshStandardMaterial({map:maps[4]})),0,3,-2)];
for(let i=0;i<9;i++)add(new T.Mesh(box,new T.MeshPhysicalMaterial({map:maps[4+i],emissiveMap:maps[13-i],emissive:0x222222,clearcoat:i%3/2,roughnessMap:i%2?maps[1]:null})),i-4,1.6+.1*i,-3).scale.setScalar(.6);
{const none=ball.clone();none.setIndex([]);add(new T.Mesh(none,new T.MeshStandardMaterial()),0,2,2);} // an empty triangle list
const glass=new T.MeshPhysicalMaterial({color:0x88ccff,transparent:true,opacity:.4,side:T.DoubleSide});add(new T.Mesh(ball,glass),1,1,3).castShadow=false;add(new T.Mesh(ball,glass),-1,1,3.4).castShadow=false;
// A mirror whose view is drawn from inside the main view, with the lights as seen from there.
const target=new T.WebGLRenderTarget(48,48),back=new T.PerspectiveCamera(70,1,.1,60);back.position.set(0,2,-8);back.lookAt(0,0,2);
const mirror=add(new T.Mesh(new T.PlaneGeometry(2.4,2.4),new T.MeshBasicMaterial({map:target.texture})),-2.6,2,1);
let inside=false;mirror.renderOrder=0;
mirror.onBeforeRender=()=>{if(inside)return;inside=true;mirror.visible=false;const auto=renderer.shadowMap.autoUpdate;renderer.shadowMap.autoUpdate=false;renderer.setRenderTarget(target);renderer.render(scene,back);renderer.setRenderTarget(null);renderer.shadowMap.autoUpdate=auto;mirror.visible=true;inside=false;};
const fogs=[null,new T.Fog(0x99aabb,4,20),new T.FogExp2(0x223344,.06)];
const gl=renderer.getContext(),calls={};for(const k of ['bindTexture','activeTexture','uniform3f','uniform1f']){const f=gl[k];gl[k]=function(){calls[k]=(calls[k]??0)+1;return f.apply(gl,arguments);};}
// Texture data sent after a pass has begun to draw: a phone's chip pays for each.
let drawing=false;calls.midPass=0;for(const [k,v] of Object.entries({clear:false,drawElements:true,drawArrays:true,drawElementsInstanced:true,texSubImage2D:null,texImage2D:null})){const f=gl[k];gl[k]=function(){if(v===null){if(drawing)calls.midPass++;}else drawing=v;return f.apply(gl,arguments);};}
window.run=()=>{const frames=[];let bytes=new Uint8Array(4*SIZE*SIZE);
 for(let n=0;n<24;n++){
  camera.position.x=Math.sin(n*.4)*2;camera.lookAt(0,0,0);
  lights[0].position.x=5-n*.3;lights[0].intensity=1+n%3;lights[1].visible=n%8<6;fill.color.setHSL(n/24,.5,.6);
  scene.fog=fogs[(n>>2)%3];scene.environment=skies[(n>>3)%2];scene.environmentIntensity=.4+.1*(n%4);
  batches[0].setVisibleAt(n%4,n%3>0);batches[1].setVisibleAt(2,n%5>0);batches[2].setMatrixAt(1,new T.Matrix4().makeTranslation(n*.1,0,0));renderer.skipEmpty=n>5;
  shared.color.setHSL(n/24,.6,.7);if(n===7)shared.map=maps[9];if(n===9)shared.needsUpdate=true;if(n===12)maps[2].needsUpdate=true;
  if(n===15){maps[5].dispose();maps[1].dispose();}if(n===18){renderer.shadowMap.type=T.BasicShadowMap;scene.traverse(o=>{if(o.material)o.material.needsUpdate=true;});}
  renderer.render(scene,camera);
  gl.readPixels(0,0,SIZE,SIZE,gl.RGBA,gl.UNSIGNED_BYTE,bytes);frames.push(Array.from(bytes));
 }
 return {frames,calls,error:gl.getError(),programs:renderer.info.programs.length};};
`;
async function bundle(patched){
 return (await build({stdin:{contents:page,resolveDir:new URL('.',import.meta.url).pathname,loader:'js'},bundle:true,write:false,format:'iife',plugins:[{name:'three',setup(b){
  b.onLoad({filter:/three\.module\.js$/},({path})=>({contents:patched?adaptRenderer(readFileSync(path,'utf8')):readFileSync(path,'utf8'),loader:'js'}));
 }}]})).outputFiles[0].text;
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
try{
 const out=[];
 for(const patched of [false,true]){
  const p=await browser.newPage(),said=[];
  p.on('pageerror',e=>said.push(e.message));p.on('console',m=>{if(/GL_|WebGL: |THREE/.test(m.text()))said.push(m.text());});
  await p.setContent('<body></body>');await p.addScriptTag({content:await bundle(patched)});
  out.push(await p.evaluate(()=>run()));
  assert.deepEqual(said,[],patched?'patched':'original');assert.equal(out.at(-1).error,0);await p.close();
 }
 const [a,b]=out;
 a.frames.forEach((f,n)=>{let worst=0,count=0;f.forEach((v,i)=>{const d=Math.abs(v-b.frames[n][i]);if(d){count++;worst=Math.max(worst,d);}});assert.equal(count,0,'frame '+n+': '+count+' values differ, by up to '+worst);});
 assert.ok(new Set(a.frames.map(f=>f.join())).size>20,'the frames show different things');
 assert.ok(b.calls.bindTexture<.75*a.calls.bindTexture,'textures stay where they are: '+b.calls.bindTexture+' binds against '+a.calls.bindTexture);
 console.log('PASS packed three.js draws the original picture, 24 frames; calls '+Object.keys(a.calls).map(k=>k+' '+a.calls[k]+' > '+b.calls[k]).join(', ')+'; programs '+a.programs+' and '+b.programs);
}finally{await browser.close();}
