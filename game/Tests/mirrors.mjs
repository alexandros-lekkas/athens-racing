import assert from 'node:assert/strict';
import * as T from 'three';
import {sideMirrors} from '../Tools/mirrors.js';
import {outputOnly} from '../Tools/high-output.js';
import {lamps} from '../Tools/lamps.js';
import {cullWorld,TIERS} from '../Tools/quality.js';

for (const software of [false,true]) {
  const shell=new T.Group(), scene=new T.Scene();
  scene.add(shell);
  for(const name of ['Interior','Steering','Body']){
    const group=new T.Group();
    group.name=name;
    shell.add(group);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([-2,.7,-.8],3));
  geometry.setAttribute('_guide',new T.Float32BufferAttribute([1.85],1));
  const core=new T.MeshStandardMaterial();
  core.name='Z4_TailCore';
  shell.getObjectByName('Body').add(new T.Mesh(geometry,core));
  const updateLamps=lamps(shell);
  const glow=shell.children.find(o=>o.isPoints);
  assert.ok(glow?.geometry.attributes.position.count);
  const lenses=()=>shell.children.filter(o=>o.material?.map);

  const camera=new T.PerspectiveCamera(18,1,.08,8000);
  camera.position.set(-.765,1.095,-.362);
  // Only the driver's lens is in this narrow field of view.
  camera.lookAt(.145,.986,-.884);
  const passes=[];
  const renderer={
    shadowMap:{autoUpdate:true},
    target:null,
    getDrawingBufferSize(size){return size.set(1920,1080);},
    getRenderTarget(){return this.target;},
    setRenderTarget(target){this.target=target;},
    render(world,eye){
      assert.equal(world,scene);
      assert.equal(this.shadowMap.autoUpdate,false);
      scene.onBeforeRender(this,world,eye,this.target);
      assert.equal(glow.visible,false,'lamp glow leaked into offscreen pass');
      assert.ok(lenses().every(glass=>!glass.visible));
      passes.push([Math.sign(eye.position.z),this.target.texture]);
    }
  };
  const update=sideMirrors(shell,renderer,scene,software);
  const world=cullWorld({scene,renderer,road:new T.Group(),control:{settings:TIERS.high,onChange(){}}});
  const probe=new T.WebGLCubeRenderTarget(16);
  world.suspend(true);
  for(const target of [probe,new T.WebGLRenderTarget(192,96),null]){
    renderer.setRenderTarget(target);
    glow.onBeforeRender(renderer,scene);
    assert.equal(glow.geometry.drawRange.count,target?0:1);
  }
  // The direct night render needs headroom for the pedal. Offscreen
  // targets and daylight keep the original running lamp radiance.
  const blade=shell.getObjectByName('Body').children[0].material;
  function lampFrame(light,brake,target=null){
    scene.userData.daylight=light;
    renderer.setRenderTarget(target);
    updateLamps(brake);
    blade.onBeforeRender(renderer,scene);
    glow.onBeforeRender(renderer,scene);
    return blade.emissiveIntensity;
  }
  for(const light of ['dusk','night']){
    const full=lampFrame(light,true);
    const running=lampFrame(light,false);
    assert.ok(running>0&&running*1.85<1);
    assert.ok(full>1);
    assert.equal(lampFrame(light,false,probe),.87);
    assert.equal(lampFrame(light,false),running);
    assert.equal(glow.geometry.drawRange.count,1);
    assert.equal(lampFrame('day',true),full);
    assert.equal(glow.geometry.drawRange.count,0);
    assert.equal(lampFrame('day',false),.87);
  }
  world.suspend(false);
  scene.onBeforeRender(renderer,scene,camera,probe);
  assert.equal(glow.visible,false);
  scene.onBeforeRender(renderer,scene,camera,null);
  assert.equal(glow.visible,true);
  update(0,true,camera,false,16);
  assert.deepEqual(passes.map(([side])=>side),[-1,1]);
  for (const [i,glass] of lenses().entries()) {
    assert.equal(glass.visible,true);
    assert.equal(passes[i][1],glass.material.map);
  }
  assert.equal(renderer.target,null);
  scene.onBeforeRender(renderer,scene,camera,null);
  assert.equal(glow.visible,true);
  assert.equal(renderer.shadowMap.autoUpdate,true);
  update(10,true,camera,false,16);
  assert.equal(passes.length,2);
  update(550,true,camera,false,16);
  assert.deepEqual(passes.map(([side])=>side),[-1,1,-1]);
  update(551,false,camera,false,16);
  assert.ok(lenses().every(glass=>!glass.visible));
  update(552,true,camera,false,16);
  assert.equal(passes.length,5);
}
console.log('PASS both lenses on entry, glow excluded from mirrors and probe, offscreen culling, cadence, exit and re-entry');

// A single body material wraps both flanks. Keep a crossing triangle even
// when all three vertices miss the frustum, then move the vertices (damage).
{
  const scene=new T.Scene(),shell=new T.Group(),body=new T.Group();
  scene.add(shell);shell.add(body);body.name='Body';
  const geometry=new T.BufferGeometry(),positions=[],indices=[];
  for(const z of [5,-1.3,5]){
    const i=positions.length/3,reach=z<0?2:.1;
    positions.push(-1,1-reach,z-reach,-1,1-reach,z+reach,-1,1+reach,z);
    for(let j=0;j<16;j++)indices.push(i,i+1,i+2);
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  const mesh=new T.Mesh(geometry);
  body.add(mesh);
  const passes=[];
  const renderer={
    shadowMap:{autoUpdate:true},target:null,
    getRenderTarget(){return this.target;},
    setRenderTarget(t){this.target=t;},
    render(world,eye){
      assert.deepEqual([this.target.width,this.target.height],[192,96]);
      assert.deepEqual([eye.fov,eye.aspect,eye.near,eye.far],[24,2,.08,8000]);
      passes.push(mesh.visible?{...geometry.drawRange}:null);
    }
  };
  const update=sideMirrors(shell,renderer,scene,false);
  const camera=new T.PerspectiveCamera();
  update(0,true,camera,false,16);
  assert.deepEqual(passes[0],{start:0,count:48});
  assert.ok(mesh.visible);
  assert.deepEqual(geometry.drawRange,{start:0,count:Infinity});
  update(1,false,camera,false,16);
  geometry.translate(0,0,10);
  update(2,true,camera,false,16);
  assert.deepEqual(passes.slice(2),[null,null]);
  assert.ok(mesh.visible);
}
console.log('PASS door frustum trimming, crossed lens, damage invalidation and main-pass restoration');

// The rigid ghost is assembled after sideMirrors, before priming.
{
  const scene=new T.Scene(),shell=new T.Group();
  scene.add(shell);
  const camera=new T.PerspectiveCamera();
  const renderer={
    shadowMap:{autoUpdate:false},target:null,
    getRenderTarget(){return this.target;},
    setRenderTarget(t){this.target=t;},
    render(world,eye){
      world.onBeforeRender(this,world,eye,this.target);
      assert.equal(ghost.getObjectByName('Mirror ghost').visible,true);
      assert.ok(parts.every(part=>!part.visible));
      world.onAfterRender(this,world,eye);
    }
  };
  const update=sideMirrors(shell,renderer,scene,false);
  const ghost=new T.Group(),material=new T.MeshBasicMaterial({transparent:true,opacity:.2,depthWrite:false});
  scene.add(ghost);
  const parts=['Body','Wheel_FL'].map((name,i)=>{
    const mesh=new T.Mesh(new T.BoxGeometry(),material);
    const part=i?new T.Group().add(mesh):mesh;
    part.name=name;part.position.x=i;
    ghost.add(part);
    return part;
  });
  update(0,true,camera,false,16);
  const batch=ghost.getObjectByName('Mirror ghost');
  assert.equal(batch.instanceCount,2);
  assert.equal(batch.getMatrixAt(1,new T.Matrix4()).elements[12],1);
  assert.equal(batch.material.opacity,.2);
  assert.equal(batch.material.depthWrite,false);
  const rim=parts[1].children[0];
  rim.geometry=new T.CylinderGeometry(1,1,.5,32);
  parts[1].rotation.z=.5;ghost.updateMatrixWorld();
  const mirror=new T.WebGLRenderTarget(384,96);
  scene.onBeforeRender(renderer,scene,camera,mirror);
  scene.onAfterRender(renderer,scene,camera);
  assert.equal(batch.getGeometryRangeAt(1,{}).count,rim.geometry.index.count);
  assert.ok(Math.abs(batch.getMatrixAt(1,new T.Matrix4()).elements[1]-Math.sin(.5))<1e-6);
  for(const target of [null,new T.WebGLCubeRenderTarget(16)]){
    scene.onBeforeRender(renderer,scene,camera,target);
    assert.ok(!batch.visible&&parts.every(p=>p.visible));
    scene.onAfterRender(renderer,scene,camera);
  }
  ghost.visible=false;
  scene.onBeforeRender(renderer,scene,camera,new T.WebGLRenderTarget(384,96));
  assert.ok(!batch.visible&&!ghost.visible);
}
console.log('PASS mirror ghost batching, transforms, material and visibility outside mirrors');

// play.js constructs the rear glass after sideMirrors, then discovers the
// door targets with an empty prime. Neither that nor initRenderTarget fills
// the rear texture. The mesh can be shown for several frames before it draws.
{
  const scene=new T.Scene(),shell=new T.Group(),camera=new T.PerspectiveCamera();
  scene.add(shell);
  const draws=[];
  const renderer={
    shadowMap:{autoUpdate:false},target:null,
    getActiveCubeFace(){return 0;},
    getRenderTarget(){return this.target;},
    setRenderTarget(t){this.target=t;},
    render(world,eye){
      world.onBeforeRender(this,world,eye,this.target);
      draws.push(this.target);
      world.onAfterRender(this,world,eye);
    }
  };
  const update=sideMirrors(shell,renderer,scene,false);
  const rear=new T.WebGLRenderTarget(384,96);
  const glass=new T.Mesh(new T.CircleGeometry(1,48),new T.MeshBasicMaterial({map:rear.texture}));
  shell.add(glass);
  update(1,true,camera,false,16);
  update(0,false,camera);
  const doors=draws.slice();
  assert.equal(doors.length,2);
  const lenses=shell.children.filter(o=>o!==glass);
  for(const target of [null,new T.WebGLCubeRenderTarget(16),new T.WebGLRenderTarget(384,96)]){
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    assert.equal(glass.material.visible,false,'unwritten rear texture exposed');
  }
  renderer.setRenderTarget(rear);
  assert.equal(glass.material.visible,false);
  renderer.render(scene,camera);
  assert.equal(glass.material.visible,true);
  renderer.setRenderTarget(null);
  update(100,true,camera,false,16);
  assert.ok(lenses.every(o=>o.visible));
  rear.setSize(576,144);
  for(const target of doors)target.setSize(288,144);
  assert.ok(!glass.material.visible&&lenses.every(o=>!o.visible));
  const before=draws.length;
  update(101,true,camera,false,16);
  assert.deepEqual(draws.slice(before),doors);
  assert.ok(!glass.material.visible&&lenses.every(o=>o.visible));
  renderer.setRenderTarget(rear);
  renderer.render(scene,camera);
  assert.equal(glass.material.visible,true);
}
console.log('PASS rear glass waits for its own render and all three lenses invalidate on resize');

// Reproduce the title's empty discovery pass, then hold all refreshes as
// the shader warmer does. The main view still has the current cube probe.
{
  const scene=new T.Scene(),car=new T.Group(),sprung=new T.Group(),shell=new T.Group();
  scene.add(car);car.add(sprung);sprung.add(shell);
  const camera=new T.PerspectiveCamera(),probe=new T.WebGLCubeRenderTarget(256);
  scene.environment=probe.texture;
  scene.userData.daylight='golden';
  const draws=[],compiled=[],lit=[];
  scene.userData.lightCycle={lamps:{update(eye,vehicle){
    assert.equal(eye.position,car.position);
    assert.equal(vehicle,car);
    lit.push(scene.userData.daylight);
  }}};
  const renderer={
    getActiveCubeFace(){return this.face;},
    compile(mesh,eye,world){
      assert.equal(eye,camera);
      assert.equal(world,scene);
      assert.ok(mesh.material.isRawShaderMaterial);
      assert.equal(mesh.material.uniforms.night.value,outputOnly);
      compiled.push(mesh.material);
    },
    shadowMap:{autoUpdate:true},target:null,
    getRenderTarget(){return this.target;},
    setRenderTarget(t){this.target=t;},
    getScissorTest(){return this.upload;},
    render(world,eye){
      world.updateMatrixWorld();
      world.onBeforeRender(this,world,eye,this.target);
      draws.push(this.target);
      world.onAfterRender(this,world,eye);
    }
  };
  const update=sideMirrors(shell,renderer,scene,true);
  const rear=new T.WebGLRenderTarget(576,144);
  const glass=new T.Mesh(new T.CircleGeometry(),new T.MeshBasicMaterial({map:rear.texture}));
  shell.add(glass);
  const lenses=shell.children,original=lenses.map(o=>o.material);
  car.visible=false;
  update(1,true,camera,false,16);
  update(0,false,camera);
  car.visible=true;
  const check=(expected,inspect)=>{
    renderer.setRenderTarget(null);
    scene.updateMatrixWorld();
    scene.onBeforeRender(renderer,scene,camera,null);
    assert.deepEqual(lenses.map(o=>!o.visible||!o.material.visible?'hidden':o.material.isShaderMaterial?'probe':'live'),expected);
    inspect?.();
    scene.onAfterRender(renderer,scene,camera);
    for(const [i,o] of lenses.entries())assert.equal(o.material,original[i]);
  };
  camera.position.set(-.765,1.095,-.362);
  camera.lookAt(.145,.986,-.884);
  const cold=['probe','probe','probe'],hot=['live','live','live'];
  renderer.upload=true;
  check(['hidden','hidden','hidden']);
  renderer.upload=false;
  check(cold,()=>{
    const dirs=lenses.map(o=>{
      const {sky,rays}=o.material.uniforms;
      assert.equal(sky.value,probe.texture);
      return new T.Vector3(0,0,1).applyMatrix3(rays.value);
    });
    assert.ok(dirs.every(v=>v.x<-.9&&v.y<0));
    assert.ok(dirs[0].z<-.3&&dirs[1].z>.3&&dirs[2].z===0);
  });
  assert.equal(draws.length,2,'cold view added world passes');
  assert.equal(compiled.length,1);
  const fill=()=>{
    renderer.setRenderTarget(rear);
    car.visible=false;
    renderer.render(scene,new T.PerspectiveCamera());
    car.visible=true;
    renderer.setRenderTarget(null);
  };
  check(cold,()=>{
    assert.equal(glass.material.uniforms.reflection.value,null);
    glass.material.onBeforeRender();
  });
  fill();
  for(const amount of [.25,.5,.75])check(cold,()=>{
    assert.equal(glass.material.uniforms.reflection.value,rear.texture);
    assert.equal(glass.material.uniforms.blend.value,amount);
    glass.material.onBeforeRender();
  });
  check(['probe','probe','live']);
  update(100,true,camera,false,16);
  check(['live','probe','live']);
  assert.equal(draws.length,4,'skipped passenger door on entry');
  camera.lookAt(.145,.986,.884);
  update(599,true,camera,false,16);
  check(['live','probe','live']);
  assert.equal(draws.length,4,'software cadence changed');
  update(600,true,camera,false,16);
  check(hot);
  assert.equal(draws.length,5);
  // A preset change can reach the driver before any mirror is due.
  // Never blend the previous golden-hour image into the night probe.
  scene.userData.daylight='night';
  check(cold,()=>{
    for(const lens of lenses){
      const {reflection,blend,night}=lens.material.uniforms;
      assert.equal(reflection.value,null);
      assert.equal(blend.value,0);
      assert.equal(night.value,outputOnly);
    }
  });
  assert.equal(draws.length,5,'relight forced an extra mirror pass');
  scene.userData.daylight='golden';
  fill();
  check(['probe','probe','live']);
  car.rotation.y=Math.PI/2;
  check(cold,()=>assert.ok(glass.material.uniforms.rays.value.elements[8]>.9));
  fill();
  car.position.x=100;
  check(cold);
  fill();
  // A full capture starts before the main view selects nearby lamps.
  // Refresh them exactly once. Rolling faces keep the normal frame update.
  assert.deepEqual(lit,[]);
  for(const light of ['night','day','dusk','night']){
    scene.userData.daylight=light;
    scene.environment=null;
    for(let i=0;i<6;i++){
      renderer.setRenderTarget(probe);
      renderer.face=i;
      scene.onBeforeRender(renderer,scene,camera,probe);
      assert.equal(lit.at(-1),light);
      scene.onAfterRender(renderer,scene,camera);
    }
    scene.environment=probe.texture;
    renderer.face=0;
    scene.onBeforeRender(renderer,scene,camera,probe);
    scene.onAfterRender(renderer,scene,camera);
  }
  assert.deepEqual(lit,['night','day','dusk','night']);
  check(cold,()=>{
    assert.equal(compiled.length,1);
    assert.equal(glass.material,compiled[0]);
    for(const lens of lenses){
      assert.equal(lens.material.vertexShader,compiled[0].vertexShader);
      assert.equal(lens.material.fragmentShader,compiled[0].fragmentShader);
    }
  });
  fill();
  rear.setSize(384,96);
  check(cold);
  // Paused manual draws can either retain the previous cube or have
  // no environment. Never accumulate attenuation on shared clearcoat.
  const paint=new T.MeshStandardMaterial({envMap:probe.texture,envMapIntensity:1.05});
  car.add(new T.Mesh(undefined,paint),new T.Mesh(undefined,paint));
  scene.fog=new T.FogExp2(0xffffff);
  scene.userData.daylight='golden';
  scene.environment=null;
  renderer.setRenderTarget(probe);
  renderer.face=5;
  renderer.render(scene,probe);
  scene.environment=probe.texture;
  renderer.face=0;
  renderer.render(scene,probe);
  scene.userData.daylight='night';
  scene.fog.color.setRGB(.003,.005,.01);
  scene.environmentIntensity=.7;
  for(let i=0;i<3;i++){
    check(cold,()=>{
      assert.equal(glass.material.uniforms.sky.value,probe.texture);
      assert.equal(glass.material.uniforms.haze.value.w,1);
      assert.equal(scene.environmentIntensity,.7*.005);
      assert.equal(paint.envMapIntensity,1.05*.005);
    });
    assert.equal(scene.environment,null);
    assert.equal(scene.environmentIntensity,.7);
    assert.equal(paint.envMapIntensity,1.05);
  }
  glass.visible=false;
  update(600,false,camera);
  check(['hidden','hidden','hidden']);
}
console.log('PASS cold probe, per-lens handoff, camera turn, jump, relight, resize and exit');

// Long batches straddle the frustum several times. Check the actual
// indices (including order), reuse, a changed source LOD and restoration.
for(const name of ['Street furniture 4800','Shore_Limestone_Rocks','Mainland','Riviera buildings massing',
                   'Course asphalt 5120','Course kerbs 5120','Course markings 5120','Course edges 5120']){
  const scene=new T.Scene(),shell=new T.Group(),street=new T.Group();
  scene.add(shell,street);street.name='Street';
  const geometry=new T.BufferGeometry(),positions=[],indices=[];
  for(const x of [0,60,1,120]){
    const i=positions.length/3;
    positions.push(x,0,-5,x+.1,0,-5,x,.1,-5);
    for(let j=0;j<32;j++)indices.push(i,i+1,i+2);
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  const mesh=new T.Mesh(geometry),source=geometry.index;
  mesh.name=name;
  (name.startsWith('Street')?street:scene).add(mesh);
  const camera=new T.PerspectiveCamera(),rear=new T.WebGLRenderTarget(384,96);
  const renderer={
    target:null,shadowMap:{autoUpdate:false},
    getRenderTarget(){return this.target;},
    setRenderTarget(t){this.target=t;},
    render(){}
  };
  const update=sideMirrors(shell,renderer,scene,false);
  shell.add(new T.Mesh(new T.CircleGeometry(),new T.MeshBasicMaterial({map:rear.texture})));
  update(1,true,camera,false,16);
  function draw(target){
    const original=geometry.index;
    renderer.setRenderTarget(target);
    mesh.onBeforeRender(renderer,scene,camera,geometry);
    const {index,drawRange:{count}}=geometry;
    mesh.onAfterRender(renderer,scene,camera,geometry);
    assert.equal(geometry.index,original);
    assert.deepEqual(geometry.drawRange,{start:0,count:Infinity});
    return {index,count};
  }
  const first=draw(rear),version=first.index.version;
  assert.equal(first.count,192);
  assert.deepEqual([...first.index.array.slice(0,192)],indices.slice(0,96).concat(indices.slice(192,288)));
  assert.equal(draw(rear).index,first.index);
  assert.equal(first.index.version,version);
  for(const target of [null,new T.WebGLCubeRenderTarget(16),new T.WebGLRenderTarget(16,16)])
    assert.equal(draw(target).index,source);
  geometry.setIndex(indices.slice(0,192));
  assert.equal(draw(rear).count,96);
  geometry.setIndex(source);
  // A small move needs no new list; what comes into view later does.
  draw(rear);const sent=first.index.version;
  camera.position.x=1;camera.updateMatrixWorld();
  assert.equal(draw(rear).count,192);assert.equal(first.index.version,sent);
  camera.position.x=60;camera.updateMatrixWorld();
  assert.equal(draw(rear).count,96);
  geometry.translate(0,0,10);
  assert.equal(draw(rear).count,0);
}
console.log('PASS mirror world index order, reuse, main/probe isolation, LOD, camera and damage');

// Simulate the High hardware slots offered by play.js. Both doors fit at
// entry. Then the driver looks left and the other door leaves the frame.
{
  const scene=new T.Scene(),car=new T.Group(),sprung=new T.Group(),shell=new T.Group();
  scene.add(car);car.add(sprung);sprung.add(shell);
  scene.environment=new T.WebGLCubeRenderTarget(16).texture;
  scene.userData.daylight='golden';
  const camera=new T.PerspectiveCamera(80,2,.08,8000);
  camera.position.set(-.765,1.095,-.362);
  camera.lookAt(.145,.986,0);
  const draws=[];
  const renderer={
    shadowMap:{autoUpdate:false},target:null,
    getRenderTarget(){return this.target;},
    setRenderTarget(t){this.target=t;},
    render(world,eye){
      world.updateMatrixWorld();
      world.onBeforeRender(this,world,eye,this.target);
      draws.push(this.target);
      world.onAfterRender(this,world,eye);
    }
  };
  const update=sideMirrors(shell,renderer,scene,false);
  const rear=new T.WebGLRenderTarget(576,144);
  shell.add(new T.Mesh(new T.CircleGeometry(),new T.MeshBasicMaterial({map:rear.texture})));
  const ghost=new T.Group();
  scene.add(ghost);
  for(const name of ['Body','Wheel_FL']){
    const part=new T.Group();
    part.name=name;ghost.add(part);
  }
  ghost.visible=false;
  const slot=(time,count)=>{
    draws.length=0;
    update(time,true,camera,false,16);
    assert.equal(draws.length,count,'slot '+time);
    return draws[0];
  };
  car.visible=false;
  slot(1,2);
  update(2,false,camera);
  car.visible=true;
  const left=slot(100,1);
  scene.onBeforeRender(renderer,scene,camera,null);
  assert.ok(shell.children[1].material.isShaderMaterial);
  scene.onAfterRender(renderer,scene,camera);
  assert.notEqual(slot(150,1),left);
  camera.fov=18;camera.aspect=1;camera.updateProjectionMatrix();
  camera.lookAt(.145,.986,-.884);
  assert.equal(slot(200,1),left);
  car.position.x=.002;
  slot(250,0);
  slot(300,1); // bounded even at rest
  car.position.x=.02;
  slot(350,1);
  car.rotation.y=.002;
  slot(400,1);
  scene.userData.daylight='night';
  slot(450,1);
  left.setSize(288,144);
  slot(500,1);
  slot(550,0);
  update(551,false,camera);
  slot(552,1);
  ghost.visible=true;
  slot(602,1);
  slot(652,1);
  ghost.visible=false;
  slot(702,1); // clear the disappearing ghost before reusing a frame
  slot(752,0);
}
console.log('PASS staggered hardware entry, bounded quiet reuse, motion, yaw, light, resize, re-entry, ghost');
