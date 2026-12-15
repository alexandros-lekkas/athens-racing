import * as T from 'three';

// Ultra = High plus one cheap post pass (owner, 13 December: "ultra should
// just be high with like motion blur and all of that other stuff tacked on").
// Same sky, light states, shadows, draw distances and vegetation as High;
// nothing here changes how the scene itself is lit or drawn.
//
//   const film = cinema({renderer, scene, camera, car});
//   await film.set(true)              // Ultra: allocate and compile (a few frames)
//   film.render(scene, camera, frame) // instead of renderer.render while film.active
//   await film.set(false)             // any other tier: everything freed, hooks removed
//   film.effects.bloom = false        // each effect switches alone (window.quality.effects)
//
// A frame at Ultra:
//  1. scene   The same single scene render High does, into a 4× multisampled
//             RGBA8 target that three treats like the canvas (tone mapping and
//             sRGB output in the materials, `isXRRenderTarget`), so every
//             program is High's own: nothing recompiles, shading is identical.
//             Its depth is resolved into a texture only while motion blur runs.
//  2. bloom   Quarter resolution: a thresholded 16-texel prefilter, then a
//             9-tap blur across and one down (three small passes).
//  3. final   One full-resolution shader to the canvas: FXAA on top of the
//             MSAA, motion blur by depth reprojection (camera motion; the
//             car's own box and the cockpit never blur), bloom added as a
//             screen blend, a mild grade that keeps the look, a soft vignette.
// No extra scene passes, no float targets, no depth of field, flare,
// aberration or grain. Medium and Low never allocate any of it.

export const EFFECTS = ['msaa', 'fxaa', 'bloom', 'grade', 'vignette', 'motion', 'motionCockpit'];

const VERT = `varying vec2 vUv;
void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;

// Display-referred colour in, display-referred out (the scene target holds
// the tone-mapped sRGB image, as the canvas would).
const DISPLAYS = `
uniform bool uCockpit;
uniform mat3 uDisplays[2];
varying vec2 vUv;
// Map this pixel back to each display's local [-1,1] square.
bool onDisplay(mat3 inversePlane, vec2 uv){
  vec3 p=inversePlane*vec3(uv*2.-1.,1.);
  return max(abs(p.x),abs(p.y))<p.z;
}
bool displayAt(vec2 uv){
  return uCockpit && (onDisplay(uDisplays[0],uv) || onDisplay(uDisplays[1],uv));
}`;
const BLOOM_GAIN = .85;
const PREFILTER = `
uniform sampler2D tColor; uniform vec2 uTexel; uniform float uThreshold;
${DISPLAYS}
// Match the old four bilinear taps summed at half weight on broad lights.
vec3 bright(vec3 c){
  float m=max(c.r,max(c.g,c.b));
  float knee=smoothstep(uThreshold,1.,m);
  return c*knee*knee*(2./(1.+m));
}
void main(){
  ivec2 base=ivec2(gl_FragCoord.xy)*4;
  vec3 sum=vec3(0.), total=vec3(0.);
  if(!displayAt((vec2(base)+2.)*uTexel)){
    // Zero-pad partial blocks. A corner lamp still contributes once.
    ivec2 extent=min(ivec2(4),textureSize(tColor,0)-base);
    for(int y=0;y<extent.y;y++) for(int x=0;x<extent.x;x++){
      vec3 c=texelFetch(tColor,base+ivec2(x,y),0).rgb;
      sum+=bright(c);
      total+=c;
    }
  }
  // Give isolated glints 75% weight, independent of position in the
  // block. A single hot texel still survives both RGBA8 blur passes.
  // Uniform highlights get the full response from both terms.
  gl_FragColor=vec4(mix(sum/16.,bright(total/16.),.25),1.);
}`;
const BLUR = `
uniform sampler2D tColor; uniform vec2 uTexel, uDirection;
varying vec2 vUv;
void main(){
  // 9-tap Gaussian in 5 bilinear fetches.
  vec2 d=uDirection*uTexel;
  vec3 c=texture2D(tColor,vUv).rgb*.2270;
  c+=(texture2D(tColor,vUv+d*1.3846).rgb+texture2D(tColor,vUv-d*1.3846).rgb)*.3162;
  c+=(texture2D(tColor,vUv+d*3.2308).rgb+texture2D(tColor,vUv-d*3.2308).rgb)*.0703;
  gl_FragColor=vec4(c,1.);
}`;
const FINAL = `
uniform sampler2D tColor, tBloom, tDepth;
uniform vec2 uTexel;
uniform float uFxaa, uBloom, uGrade, uVignette, uBlur, uMaxBlur, uAspect, uFrame;
uniform mat4 uProjInv, uViewInv, uPrevViewProj, uCarInverse;
uniform vec3 uCarHalf;
uniform vec2 uBloomScale;
${DISPLAYS}
float luma(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
vec3 worldAt(vec2 uv,float depth){
  vec4 p=uProjInv*vec4(uv*2.-1.,depth*2.-1.,1.);
  return (uViewInv*vec4(p.xyz/p.w,1.)).xyz;
}
bool inCar(vec3 world){
  vec3 q=abs((uCarInverse*vec4(world,1.)).xyz);
  return all(lessThan(q,uCarHalf));
}
void main(){
  vec3 c=texture2D(tColor,vUv).rgb;
  // The wheel and hands can cover these planes. Skip only FXAA here.
  // FXAA (Lottes, the compact variant) over the resolved MSAA: only on
  // contrasted edges, so textures keep their detail.
  if(uFxaa>0. && !displayAt(vUv)){
    vec3 nw=texture2D(tColor,vUv+vec2(-1.,-1.)*uTexel).rgb, ne=texture2D(tColor,vUv+vec2(1.,-1.)*uTexel).rgb;
    vec3 sw=texture2D(tColor,vUv+vec2(-1.,1.)*uTexel).rgb, se=texture2D(tColor,vUv+vec2(1.,1.)*uTexel).rgb;
    float lNW=luma(nw),lNE=luma(ne),lSW=luma(sw),lSE=luma(se),lM=luma(c);
    float lo=min(lM,min(min(lNW,lNE),min(lSW,lSE))), hi=max(lM,max(max(lNW,lNE),max(lSW,lSE)));
    if(hi-lo>max(.05,hi*.12)){
      vec2 dir=vec2(-((lNW+lNE)-(lSW+lSE)),(lNW+lSW)-(lNE+lSE));
      float reduce=max((lNW+lNE+lSW+lSE)*.03125,1./128.);
      dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),vec2(-8.),vec2(8.))*uTexel;
      vec3 a=.5*(texture2D(tColor,vUv+dir*(1./3.-.5)).rgb+texture2D(tColor,vUv+dir*(2./3.-.5)).rgb);
      vec3 b=a*.5+.25*(texture2D(tColor,vUv-dir*.5).rgb+texture2D(tColor,vUv+dir*.5).rgb);
      float lb=luma(b);
      c=lb<lo||lb>hi?a:b;
    }
  }
  // Motion blur: where this pixel was last frame, from its depth. Short
  // shutter, a few pixels at most, never on the car.
  if(uBlur>0.){
    float d=texture2D(tDepth,vUv).x;
    vec3 world=worldAt(vUv,d);
    if(!inCar(world)){
      vec4 prev=uPrevViewProj*vec4(world,1.);
      vec2 v=(vUv-(prev.xy/prev.w*.5+.5))*uBlur;
      float len=length(v*vec2(uAspect,1.));
      if(len>uMaxBlur) v*=uMaxBlur/len;
      if(len>uTexel.y*.75){
        vec3 sum=c; float n=1.;
        float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
        for(int i=0;i<6;i++){
          vec2 uv=vUv+v*((float(i)+j)/5.-.5);
          if(inCar(worldAt(uv,texture2D(tDepth,uv).x))) continue;
          sum+=texture2D(tColor,uv).rgb; n+=1.;
        }
        c=sum/n;
      }
    }
  }
  // Bloom, as light added through a lens: a screen blend.
  if(uBloom>0.) c=1.-(1.-c)*(1.-min(texture2D(tBloom,vUv*uBloomScale).rgb*uBloom,vec3(1.)));
  // A mild grade that keeps the look: a touch of contrast, cooler shadows,
  // warmer highlights, a little more colour.
  if(uGrade>0.){
    float l=luma(c);
    vec3 g=mix(c,c*c*(3.-2.*c),.14);
    g+=(1.-l)*(1.-l)*vec3(-.008,.0,.01)+l*l*vec3(.012,.004,-.012);
    g=mix(vec3(luma(g)),g,1.05);
    c=mix(c,clamp(g,0.,1.),uGrade);
  }
  if(uVignette>0.){
    vec2 e=(vUv-.5)*vec2(uAspect,1.);
    float r=length(e)/length(vec2(.5*uAspect,.5));
    c*=1.-uVignette*r*r*r;
  }
  // Half a step of dither against banding in the 8-bit target.
  c+=(fract(52.9829189*fract(dot(gl_FragCoord.xy+uFrame,vec2(.06711056,.00583715))))-.5)/255.;
  gl_FragColor=vec4(c,1.);
}`;

export function cinema({renderer, scene, camera, car, onOffer = null}) {
  const gl = renderer.getContext();
  const effects = Object.fromEntries(EFFECTS.map(k => [k, k !== 'motionCockpit']));
  const why = {};
  const caps = {samples: Math.min(4, renderer.capabilities.maxSamples ?? 0), timer: null};
  if (!caps.samples) {effects.msaa = false; why.msaa = 'no multisampled render targets: FXAA only';}

  // ---------------------------------------------------------------- passes
  // Built on first use: other tiers create nothing.
  let ortho = null, P = null;
  function passes() {
    if (P) return P;
    const triangle = new T.BufferGeometry();
    triangle.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3));
    ortho = new T.OrthographicCamera(-1,1,1,-1,0,1);
    const pass = (name, fragment, uniforms) => {
      const material = new T.ShaderMaterial({name: 'Ultra ' + name, uniforms: {uTexel: {value: new T.Vector2()}, ...uniforms},
        vertexShader: VERT, fragmentShader: fragment, depthTest: false, depthWrite: false, toneMapped: false});
      const mesh = new T.Mesh(triangle, material);
      mesh.frustumCulled = false;
      const holder = new T.Scene();
      holder.add(mesh);
      return {name, material, uniforms: material.uniforms, scene: holder};
    };
    const screens = {uCockpit: {value: false}, uDisplays: {value: [new T.Matrix3(), new T.Matrix3()]}};
    P = {
      prefilter: pass('bloom prefilter', PREFILTER, {...screens, tColor: {value: null}, uThreshold: {value: .82}}),
      blur: pass('bloom blur', BLUR, {tColor: {value: null}, uDirection: {value: new T.Vector2(1, 0)}}),
      final: pass('final', FINAL, {
        tColor: {value: null}, tBloom: {value: null}, tDepth: {value: null},
        ...screens, uBloomScale: {value: new T.Vector2()},
        uFxaa: {value: 1}, uBloom: {value: BLOOM_GAIN}, uGrade: {value: 1}, uVignette: {value: .2}, uBlur: {value: 0}, uMaxBlur: {value: .005},
        uAspect: {value: 1}, uFrame: {value: 0}, uProjInv: {value: new T.Matrix4()}, uViewInv: {value: new T.Matrix4()},
        uPrevViewProj: {value: new T.Matrix4()}, uCarInverse: {value: new T.Matrix4()}, uCarHalf: {value: new T.Vector3()}
      })
    };
    P.list = [P.prefilter, P.blur, P.final];
    return P;
  }

  // ---------------------------------------------------------------- targets
  let R = null, width = 0, height = 0, samples = -1;
  const size = new T.Vector2();
  function build(w, h) {
    dispose();
    width = w; height = h; samples = effects.msaa ? caps.samples : 0;
    const target = new T.WebGLRenderTarget(w, h, {type: T.UnsignedByteType, minFilter: T.LinearFilter, magFilter: T.LinearFilter,
      depthBuffer: true, samples, depthTexture: new T.DepthTexture(w, h), generateMipmaps: false});
    // Drawn like the screen: three tone-maps and sRGB-encodes in the
    // materials, so every program is the canvas's own. The storage stays
    // plain RGBA8 holding those sRGB values, exactly as the canvas would.
    target.courseCamera = camera; // Main colour pass for courseBlocks.
    target.isXRRenderTarget = true;
    target.texture.colorSpace = T.SRGBColorSpace;
    target.texture.internalFormat = 'RGBA8';
    target.resolveDepthBuffer = false;
    // Pad the last block and crop on upsample to keep odd sizes aligned.
    const q = [Math.ceil(w/4), Math.ceil(h/4)];
    const small = () => new T.WebGLRenderTarget(q[0], q[1], {type: T.UnsignedByteType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, generateMipmaps: false});
    R = {scene: target, bloom: [small(), small()]};
    R.list = [target, ...R.bloom];
    const s = Math.max(1, samples);
    // Colour samples and resolve, depth samples and resolve, two quarter targets.
    film.bytes = w*h*4*(s + (samples ? 1 : 0)) + w*h*4*(s + (samples ? 1 : 0)) + 2*q[0]*q[1]*4;
  }
  function dispose() {
    if (!R) return;
    for (const t of R.list) {t.depthTexture?.dispose(); t.dispose();}
    R = null; film.bytes = 0;
  }

  // Other modules read "a render target is bound" as "an offscreen pass"
  // (mirrors, the probe): culling, LOD, the cabin, tail-lamp glow, dressing
  // reach. While the film draws the main view, inside the scene's and the
  // objects' render hooks, report the screen. Three's own code keeps the
  // real target. Installed only while Ultra is on; removed after.
  let mainPass = false, inHook = 0, hooks = null;
  function install() {
    if (hooks) return;
    const getTarget = renderer.getRenderTarget;
    const wrap = f => function(...a) {inHook++; try {return f.apply(this, a);} finally {inHook--;}};
    hooks = {getTarget, scene: scene.onBeforeRender, objects: []};
    renderer.getRenderTarget = function() {const t = getTarget.call(this); return mainPass && inHook ? null : t;};
    const before = scene.onBeforeRender;
    scene.onBeforeRender = hooks.sceneHook = wrap(function(r, s, c, target) {return before.call(this, r, s, c, mainPass ? null : target);});
    scene.traverse(o => {
      if (!Object.prototype.hasOwnProperty.call(o, 'onBeforeRender')) return;
      const f = o.onBeforeRender;
      hooks.objects.push([o, f]);
      o.onBeforeRender = wrap(f);
    });
  }
  function uninstall() {
    if (!hooks) return;
    renderer.getRenderTarget = hooks.getTarget;
    if (scene.onBeforeRender === hooks.sceneHook) scene.onBeforeRender = hooks.scene;
    for (const [o, f] of hooks.objects) o.onBeforeRender = f;
    hooks = null;
  }

  // ---------------------------------------------------------------- timers
  // quality.cinema.profile = true where EXT_disjoint_timer_query_webgl2
  // exists: GPU milliseconds per stage in quality.cinema.timings.
  const timings = {}, pending = [];
  let query = null;
  function begin(name) {
    if (!film.profile) return;
    caps.timer ??= gl.getExtension('EXT_disjoint_timer_query_webgl2') || false;
    if (!caps.timer || query) return;
    const q = gl.createQuery();
    gl.beginQuery(caps.timer.TIME_ELAPSED_EXT, q);
    query = {name, q};
  }
  function end() {
    if (!query) return;
    gl.endQuery(caps.timer.TIME_ELAPSED_EXT);
    pending.push(query); query = null;
  }
  function poll() {
    if (!caps.timer || !pending.length) return;
    const disjoint = gl.getParameter(caps.timer.GPU_DISJOINT_EXT);
    for (let i = 0; i < pending.length; i++) {
      const {name, q} = pending[i];
      if (!disjoint && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue;
      if (!disjoint) {const ms = gl.getQueryParameter(q, gl.QUERY_RESULT)/1e6; timings[name] = timings[name] == null ? ms : timings[name]*.9 + ms*.1;}
      gl.deleteQuery(q); pending.splice(i--, 1);
    }
  }
  let passCount = 0;
  function run(p, target, texel) {
    begin(p.name);
    p.uniforms.uTexel.value.copy(texel);
    renderer.setRenderTarget(target);
    renderer.render(p.scene, ortho);
    passCount++;
    end();
  }

  // ---------------------------------------------------------------- quiet line
  let line = null, lineTimer = 0;
  function say(text, actions = []) {
    if (!line) {
      line = document.createElement('div');
      line.id = 'cinema-line';
      line.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:9;font:500 13px/1.4 Inter,system-ui,sans-serif;color:#e9edf2;background:#0b0f14b8;padding:6px 12px;border-radius:4px;white-space:nowrap';
      document.body.append(line);
    }
    line.textContent = text;
    for (const [label, f] of actions) {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = 'margin-left:12px;font:inherit;color:#fff;background:none;border:0;border-bottom:1px solid #fff8;padding:0;cursor:pointer';
      b.onclick = () => {hide(); f();};
      line.append(b);
    }
    line.hidden = false;
    clearTimeout(lineTimer);
  }
  function hide() {if (line) line.hidden = true;}

  // Ultra chosen on a machine that cannot hold 30 fps for five seconds: one
  // quiet line offering Recommended. Once per session; never in automation.
  const frameRate = {since: 0, frames: 0, start: 0, last: 0, offered: false, fps: 0};
  function sampleFrame(now) {
    if (frameRate.offered || document.hidden) {frameRate.last = now; return;}
    if (!frameRate.start) {frameRate.start = now + 3000; frameRate.last = now; return;}
    const dt = now - frameRate.last; frameRate.last = now;
    if (now < frameRate.start || dt > 1000) {frameRate.since = now; frameRate.frames = 0; return;}
    if (!frameRate.since) frameRate.since = now;
    frameRate.frames++;
    if (now - frameRate.since >= 5000) {
      frameRate.fps = frameRate.frames*1000/(now - frameRate.since);
      if (frameRate.fps < 30) {
        frameRate.offered = true;
        console.info(`Ultra: ${frameRate.fps.toFixed(1)} fps over 5 s, offering Recommended`);
        if (!navigator.webdriver) {
          say(`Ultra is running at ${Math.round(frameRate.fps)} fps here.`, [['Back to Recommended', () => onOffer?.()], ['Keep Ultra', () => {}]]);
          lineTimer = setTimeout(hide, 15000);
        }
      }
      frameRate.since = now; frameRate.frames = 0;
    }
  }

  // ---------------------------------------------------------------- the car's box
  // Motion blur never touches the car: its own oriented box, a little larger.
  const carHalf = new T.Vector3(), carCentre = new T.Vector3(), carOffset = new T.Matrix4();
  // The Screen planes from instruments.js move with the sprung shell.
  // Project after the scene draw so the matrices include this frame's pose.
  const displays = [], clip = new T.Matrix4();
  function projectDisplay(camera, mesh, inverse) {
    const {width, height} = mesh.geometry.parameters;
    const m = clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(mesh.matrixWorld).elements;
    // Local z is zero. Keep clip x, y and w to invert the perspective map
    // without a depth resolve or another texture read.
    inverse.set(
      m[0]*width/2, m[4]*height/2, m[12],
      m[1]*width/2, m[5]*height/2, m[13],
      m[3]*width/2, m[7]*height/2, m[15]
    ).invert();
  }
  function measureCar() {
    displays.length = 0;
    if (!car) return;
    car.updateMatrixWorld(true);
    const inverse = car.matrixWorld.clone().invert(), part = new T.Matrix4(), box = new T.Box3(), all = new T.Box3();
    car.traverse(o => {
      if (!o.isMesh || !o.geometry) return;
      if (o.name === 'Screen' && o.geometry.type === 'PlaneGeometry') displays.push(o);
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.copy(o.geometry.boundingBox).applyMatrix4(part.multiplyMatrices(inverse, o.matrixWorld));
      if (box.max.x - box.min.x < 20) all.union(box);
    });
    all.getCenter(carCentre);
    all.getSize(carHalf).multiplyScalar(.5).addScalar(.12);
    carOffset.makeTranslation(carCentre.x, carCentre.y, carCentre.z);
  }

  // ---------------------------------------------------------------- the film
  let revision = 0;
  const film = {
    effects, why, caps, timings, profile: false, active: false, applying: false, bytes: 0, frameRate, mode: null,
    get stats() {return {passes: passCount, blur: P?.final.uniforms.uBlur.value ?? 0, width, height, samples, megabytes: +(film.bytes/1048576).toFixed(1), timings: {...timings}};},
    get allocated() {return !!R;},
    get hooked() {return !!hooks;},
    async set(on) {
      const id = ++revision;
      if (!on) {
        film.applying = false;
        film.active = false;
        dispose(); uninstall(); hide();
        return false;
      }
      if (film.active) return true;
      film.applying = true;
      try {
        passes();
        install();
        measureCar();
        renderer.getDrawingBufferSize(size);
        build(size.x, size.y);
        // Only the post programs are new; the scene's are High's own.
        // A live Settings change can span frames. Restore the screen before
        // yielding and ignore a compile completed after another tier won.
        const previous = renderer.getRenderTarget();
        let compiling;
        try {
          compiling = P.list.map(p => {
            renderer.setRenderTarget(p === P.final ? null : R.bloom[0]);
            return renderer.compileAsync(p.scene, ortho);
          });
        } finally {renderer.setRenderTarget(previous);}
        await Promise.all(compiling);
        if (id !== revision) return false;
        film.active = true;
        reset = true;
        frameRate.start = 0;
      } catch (err) {
        if (id !== revision) return false;
        console.warn('Ultra post pass unavailable, drawing as High:', err);
        why.chain = String(err?.message ?? err);
        film.active = false;
        dispose(); uninstall();
      }
      film.applying = false;
      return film.active;
    },
    render(scene, camera, frame = {}) {
      try {draw(scene, camera, frame);}
      catch (err) {
        console.warn('Ultra post pass failed, drawing as High:', err);
        why.chain = String(err?.message ?? err);
        film.active = false; mainPass = false;
        dispose(); uninstall();
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
      }
    }
  };

  let reset = true, frameIndex = 0;
  const prevViewProj = new T.Matrix4(), texel = new T.Vector2(), quarter = new T.Vector2(), lastCam = new T.Vector3(Infinity, 0, 0);
  function draw(scene, camera, frame) {
    sampleFrame(performance.now());
    poll();
    passCount = 0;
    renderer.getDrawingBufferSize(size);
    if (!R || size.x !== width || size.y !== height || (effects.msaa ? caps.samples : 0) !== samples) build(size.x, size.y);
    frameIndex++;
    const dt = Math.max(1/240, Math.min(.25, frame.dt ?? 1/60));
    camera.updateMatrixWorld();
    if (camera.position.distanceTo(lastCam) > 12 || frame.mode !== film.mode) reset = true;
    lastCam.copy(camera.position); film.mode = frame.mode;

    // Motion blur, restrained: fades in from 90 to 130 km/h, a 1/250 s
    // shutter, at most 0.5% of the height (5 px at 1080p), off in the
    // cockpit unless asked for, never on the title or results.
    const speed = frame.speed ?? 0;
    const blur = effects.motion && !reset && !frame.still && (!frame.cockpit || effects.motionCockpit)
      ? Math.min(1, (1/250)/dt)*T.MathUtils.smoothstep(speed, 25, 36) : 0;
    R.scene.resolveDepthBuffer = blur > 0;

    begin('scene');
    mainPass = true;
    try {
      renderer.setRenderTarget(R.scene);
      renderer.render(scene, camera);
    } finally {mainPass = false;}
    end();

    quarter.set(1/R.bloom[0].width, 1/R.bloom[0].height);
    texel.set(1/width, 1/height);
    const F = P.final.uniforms;
    F.uBloomScale.value.set(width*quarter.x/4, height*quarter.y/4);
    F.uCockpit.value = !!frame.cockpit && displays.length === 2;
    if (F.uCockpit.value) {
      for (let i = 0; i < 2; i++) projectDisplay(camera, displays[i], F.uDisplays.value[i]);
    }
    if (effects.bloom) {
      P.prefilter.uniforms.tColor.value = R.scene.texture;
      run(P.prefilter, R.bloom[0], texel);
      P.blur.uniforms.tColor.value = R.bloom[0].texture; P.blur.uniforms.uDirection.value.set(1, 0);
      run(P.blur, R.bloom[1], quarter);
      P.blur.uniforms.tColor.value = R.bloom[1].texture; P.blur.uniforms.uDirection.value.set(0, 1);
      run(P.blur, R.bloom[0], quarter);
    }
    F.tColor.value = R.scene.texture; F.tBloom.value = R.bloom[0].texture; F.tDepth.value = R.scene.depthTexture;
    F.uFxaa.value = effects.fxaa ? 1 : 0;
    F.uBloom.value = effects.bloom ? BLOOM_GAIN : 0;
    F.uGrade.value = effects.grade ? 1 : 0;
    F.uVignette.value = effects.vignette ? .2 : 0;
    F.uBlur.value = blur;
    F.uMaxBlur.value = .005;
    F.uAspect.value = width/height;
    F.uFrame.value = frameIndex % 64;
    F.uProjInv.value.copy(camera.projectionMatrixInverse);
    F.uViewInv.value.copy(camera.matrixWorld);
    F.uPrevViewProj.value.copy(reset ? prevViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse) : prevViewProj);
    if (car) {
      car.updateMatrixWorld();
      F.uCarInverse.value.multiplyMatrices(car.matrixWorld, carOffset).invert();
      F.uCarHalf.value.copy(carHalf);
    }
    run(P.final, null, texel);
    prevViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    reset = false;
  }

  return film;
}
