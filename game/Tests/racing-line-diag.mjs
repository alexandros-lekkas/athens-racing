// Racing line diagnosis on a GPU (not part of npm test):
//   node Tests/racing-line-diag.mjs
// Drives a real run with the line on and reports, per step, whether Three
// submits the line's draw (object hooks and the GL draw call), then repeats
// with an unmistakable magenta material and a magenta card ahead of the car.
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
const out='.scratch/racing-line-diag';mkdirSync(out,{recursive:true});
const browser=await chromium.launch({args:['--use-angle=gl','--ignore-gpu-blocklist','--enable-gpu-rasterization']});
const errors=[];
const init=()=>{
  document.hasFocus=()=>true;
  setInterval(()=>{
    const ask=document.querySelector('#trial-ask');
    if(ask&&!ask.closest('[hidden]')&&/FPS/.test(ask.textContent)){
      document.querySelector('#trial-cancel')?.click();
      setTimeout(()=>{if(document.body.dataset.trial==='paused')document.querySelector('#trial-resume')?.click();},200);
    }
  },300);
  for(const t of [window,document])t.addEventListener(t===window?'blur':'visibilitychange',e=>e.stopImmediatePropagation(),true);
  const keyEvent=(code,down)=>dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,key:code,bubbles:true,cancelable:true}));
  const held=new Set(),hold=(code,on)=>{if(on===held.has(code))return;on?held.add(code):held.delete(code);keyEvent(code,on);};
  window.bot={on:false,speed:15,start(speed=15){Object.assign(this,{on:true,speed});tick();},stop(){this.on=false;for(const c of [...held])hold(c,false);}};
  function tick(){
    const b=window.bot;if(!b.on)return;requestAnimationFrame(tick);
    const d=window.__debug?.drive;if(!d||document.body.dataset.trial!=='running')return;
    const p=d.pose(),look=Math.max(9,p.speed*.9),t=d.at(p.s+look),lane=d.laneAt?.(p.s+look)??4;
    const err=Math.atan2(t.y+Math.cos(t.yaw)*lane-p.y,t.x-Math.sin(t.yaw)*lane-p.x)-p.yaw;
    const e=Math.atan2(Math.sin(err),Math.cos(err));
    hold('KeyW',p.speed<b.speed-1);hold('KeyS',p.speed>b.speed+3);hold('KeyD',e<-.04);hold('KeyA',e>.04);
  }
};
const context=await browser.newContext({viewport:{width:1280,height:720}});
const page=await context.newPage();page.setDefaultTimeout(180000);
page.on('pageerror',e=>errors.push(e.message));
page.on('console',e=>{if(e.type()==='error')errors.push(e.text());if(/^DIAG/.test(e.text()))console.log(e.text());});
await page.addInitScript(()=>{
  localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({line:'on',light:'day'}));
  localStorage.setItem('vouliagmeni.lesson.v1','1');
});
await page.addInitScript(init);
await page.goto('file://'+process.cwd()+'/dist/index.html#debug&quality=medium&chase',{timeout:180000});
await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:180000});
await page.waitForTimeout(1500);
console.log('gpu',await page.evaluate(()=>{const gl=__debug.renderer.getContext(),x=gl.getExtension('WEBGL_debug_renderer_info');return x?gl.getParameter(x.UNMASKED_RENDERER_WEBGL):'?';}));

// Probe: object hooks, the GL draw issued between them, and line updates.
await page.evaluate(()=>{
  const {renderer,scene,camera}=__debug,gl=renderer.getContext(),m=scene.getObjectByName('Racing line');
  const st=window.__probe={found:!!m,frames:0,updates:0,before:0,after:0,gl:0,glCount:0,cams:{},targets:{}};
  if(!m)return;
  let inLine=false;
  m.onBeforeRender=function(r,s,c){st.before++;inLine=true;const k=c===camera?'main':(c.name||c.type);st.cams[k]=(st.cams[k]||0)+1;const t=r.getRenderTarget();const tk=t?(t.isWebGLCubeRenderTarget?'cube':t.courseCamera?'course':'rt'+t.width+'x'+t.height):'screen';st.targets[tk]=(st.targets[tk]||0)+1;};
  m.onAfterRender=function(){st.after++;inLine=false;};
  for(const fn of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','drawRangeElements']){
    const f=gl[fn];if(!f)continue;
    gl[fn]=function(...a){if(inLine){st.gl++;st.glCount=a[1];st.glFn=fn;}return f.apply(this,a);};
  }
  const sdr=m.geometry.setDrawRange.bind(m.geometry);
  m.geometry.setDrawRange=(a,b)=>{st.updates++;return sdr(a,b);};
  const loop=()=>{st.frames++;requestAnimationFrame(loop);};loop();
});
const reset=()=>page.evaluate(()=>{const s=window.__probe;Object.assign(s,{frames:0,updates:0,before:0,after:0,gl:0,cams:{},targets:{}});});
const info=()=>page.evaluate(()=>{
  const {scene,camera,drive}=__debug,m=scene.getObjectByName('Racing line'),g=m.geometry;
  m.updateWorldMatrix(true,false);g.computeBoundingBox();
  const b=g.boundingBox.clone().applyMatrix4(m.matrixWorld),p=drive.pose();
  const chain=[];for(let o=m;o;o=o.parent)chain.push((o.type)+':'+(o.name||'')+(o.visible?'':'(hidden)'));
  const mat=m.material;
  return {probe:{...window.__probe},trial:document.body.dataset.trial,view:document.body.dataset.view,quality:document.body.dataset.quality,
    verts:g.attributes.position.count,draw:{...g.drawRange},index:g.index?.count,
    box:[b.min.x,b.min.y,b.min.z,b.max.x,b.max.y,b.max.z].map(v=>+v.toFixed(1)),car:[p.x,p.z,p.y].map(v=>+v.toFixed(1)),speed:+p.speed.toFixed(1),
    cam:[camera.position.x,camera.position.y,camera.position.z].map(v=>+v.toFixed(1)),chain,isRendered:scene===__debug.scene,
    mat:{type:mat.type,visible:mat.visible,transparent:mat.transparent,opacity:mat.opacity,depthTest:mat.depthTest,depthWrite:mat.depthWrite,side:mat.side,
      vertexColors:mat.vertexColors,blending:mat.blending,colorWrite:mat.colorWrite,alphaTest:mat.alphaTest,version:mat.version,polygonOffset:mat.polygonOffset},
    layers:m.layers.mask,camLayers:camera.layers.mask,renderOrder:m.renderOrder,frustumCulled:m.frustumCulled,
    alpha:Array.from(g.attributes.color.array.slice(3,40,4)).map(v=>+v.toFixed(2)),colorItem:g.attributes.color.itemSize,
    attrs:Object.keys(g.attributes),firstPos:Array.from(g.attributes.position.array.slice(0,6)).map(v=>+v.toFixed(2))};
});
// Count pixels near a colour in a real screenshot (the canvas has no preserved buffer).
async function shot(name){
  const buf=await page.screenshot({path:`${out}/${name}.png`});
  return page.evaluate(async b64=>{
    const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const x=c.getContext('2d');x.drawImage(img,0,0);
    const d=x.getImageData(0,0,c.width,c.height).data;let magenta=0;
    for(let i=0;i<d.length;i+=4)if(d[i]>180&&d[i+1]<90&&d[i+2]>180)magenta++;
    return {magenta};
  },buf.toString('base64'));
}

await page.click('#trial-start');
await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:120000});
await page.evaluate(()=>window.bot.start(22));
await page.waitForTimeout(9000);
await reset();await page.waitForTimeout(2000);
console.log('STEP base',JSON.stringify(await info()));
console.log('STEP base pixels',JSON.stringify(await shot('1-base')));

// Magenta material, no depth test, drawn last, lifted 0.5 m.
await page.evaluate(()=>{
  const m=__debug.scene.getObjectByName('Racing line'),M=m.material.constructor;
  window.__lineMat=m.material;
  const mg=new M({color:0xff00ff,depthTest:false,depthWrite:false,side:2,toneMapped:false,fog:false});mg.name='Racing line magenta';
  m.material=mg;m.renderOrder=1e6;m.position.y=.5;m.frustumCulled=false;
});
await reset();await page.waitForTimeout(2000);
console.log('STEP magenta',JSON.stringify(await info()));
console.log('STEP magenta pixels',JSON.stringify(await shot('2-magenta')));

// A magenta card 12 m ahead of the car, 2 m up, facing back along the road.
await page.evaluate(()=>{
  const {scene,drive}=__debug,m=scene.getObjectByName('Racing line');
  const G=m.geometry.constructor,A=m.geometry.attributes.position.constructor,Mesh=m.constructor;
  const p=drive.pose(),a=drive.at(p.s+12),ux=Math.cos(a.yaw),uy=Math.sin(a.yaw);
  const g=new G();const w=3,h=3,cx=a.x,cy=a.y,cz=a.z+2;
  // Route (x,y,z) is scene (x,z,y); the card spans the road's cross direction.
  const rx=-uy,ry=ux;
  g.setAttribute('position',new A(new Float32Array([cx-rx*w,cz-h,cy-ry*w, cx+rx*w,cz-h,cy+ry*w, cx+rx*w,cz+h,cy+ry*w, cx-rx*w,cz+h,cy-ry*w]),3));
  g.setIndex([0,1,2,0,2,3]);
  const card=new Mesh(g,m.material.clone());card.name='Diag card';card.frustumCulled=false;card.renderOrder=1e6;
  scene.add(card);window.__card=card;
  const st=window.__probe;card.onBeforeRender=()=>{st.card=(st.card||0)+1;};
});
await reset();await page.waitForTimeout(1500);
console.log('STEP card',JSON.stringify(await page.evaluate(()=>({...window.__probe}))));
console.log('STEP card pixels',JSON.stringify(await shot('3-card')));
await page.evaluate(()=>{__debug.scene.remove(window.__card);});

// Back to the real material, one property at a time from the magenta one.
const variants=[
  ['real',`m.material=window.__lineMat;m.renderOrder=1;m.position.y=0;`],
];
for(const [name,code] of variants){
  await page.evaluate(code=>{const m=__debug.scene.getObjectByName('Racing line');new Function('m',code)(m);},code);
  await reset();await page.waitForTimeout(1500);
  console.log('STEP '+name,JSON.stringify(await info()));
  console.log('STEP '+name+' pixels',JSON.stringify(await shot('4-'+name)));
}
await page.evaluate(()=>window.bot.stop());
await browser.close();
console.log(errors.length?'errors:\n'+errors.slice(0,20).join('\n'):'no page errors');
