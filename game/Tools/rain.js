// Falling rain (weather lane): one instanced draw of streaks in a box that
// follows the camera. Each drop is a fixed point of a lattice falling with
// the wind, wrapped into the box, so drops stay put in the world while the
// box moves with the eye: nothing swims as the camera turns. A streak is
// the drop's path relative to the camera over a short exposure, so at speed
// the rain rushes past in lines slanted by the car's motion.
//
// Lighting per drop: faint grey from the sky by day; at night the dipped and
// main beams (the same pattern as Tools/night-light.js), the street lamps,
// shops and signals of the night block within their reach, and lightning.
// Drops are hidden in offscreen passes (mirrors, the sky probe) and within
// a metre or so of the eye, and thin to nothing far away, so the road
// stays readable.
//
//   const r = rain(scene, quality);
//   r.update(dt, camera);        every frame, after the final camera is set
//
// Potato draws nothing (count 0, mesh hidden); Low draws a quarter of High.
import * as T from 'three';
import {night, WEATHER, POINTS, COLOURS} from './night-light.js';

export const COUNTS = {potato: 0, low: 1500, medium: 3500, high: 6000};
const MAX = 6000;
// The box: metres across, metres high (from 3 m below the eye). Drops further
// off are too thin to see, so a small box makes denser rain of the same count.
const BOX = 26, TALL = 14, BELOW = 3;
const FALL = 8.5;

// Keep the instanced mesh out of the route warmer on dry runs. One
// display program is enough. Mirrors and probes never show drops.
export function rainOnDemand(scene, quality, renderer) {
  let drops, linking = false;
  return {
    update(dt, camera) {
      if (!drops) {
        if (!(night[WEATHER].z > 0) || !camera || quality.tier === 'potato') return;
        drops = rain(scene, quality);
        linking = true;
        // Leave it hidden during linking. If the weather changes again the
        // next update uses the current amount, not the one at link time.
        const done = () => { linking = false; };
        renderer.compileAsync(drops.mesh, camera, scene).then(done, done);
      }
      if (!linking) drops.update(dt, camera);
    }
  };
}

export function rain(scene, quality) {
  const geometry = new T.InstancedBufferGeometry();
  // x: across the streak (-1..1), y: from head (0) to tail (1).
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1,0,0, 1,0,0, -1,1,0, 1,1,0], 3));
  // Counter-clockwise on screen for any streak direction (the quad is laid
  // out in screen space with the right side on +x), so it is never culled.
  geometry.setIndex([0,2,1, 2,3,1]);
  const seeds = new Float32Array(MAX*4);
  let s = 90210;
  const random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0)/4294967296);
  for (let i = 0; i < MAX*4; i++) seeds[i] = random();
  geometry.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = 0;
  geometry.boundingSphere = new T.Sphere(new T.Vector3(), 1e9);

  const uniforms = {
    night: {value: night},
    // World offset of the falling lattice, kept within one box.
    drift: {value: new T.Vector3()},
    // Drop velocity relative to the camera (m/s).
    relative: {value: new T.Vector3(0, -FALL, 0)},
    shutter: {value: .034},
    pixels: {value: new T.Vector2(1280, 720)},
    sky: {value: new T.Color(.5, .5, .5)},
    strength: {value: 1},
  };
  const material = new T.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec4 seed;
      uniform vec4 night[ ${WEATHER + 2} ];
      uniform vec3 drift, relative, sky;
      uniform vec2 pixels;
      uniform float shutter, strength;
      varying vec2 vQuad;
      varying vec3 vColour;
      varying float vAlpha;
      float sq( float x ) { return x*x; }
      // Candela of the dipped and main beams toward a point, as the night
      // shading's beam (Tools/night-light.js), without the stray light.
      float beam( vec3 p, out float d2 ) {
        vec3 toLamp = night[ 0 ].xyz - p;
        d2 = max( dot( toLamp, toLamp ), .25 );
        vec3 ray = -toLamp*inversesqrt( d2 );
        vec3 forward = night[ 1 ].xyz, up = night[ 2 ].xyz, right = cross( forward, up );
        float ahead = dot( ray, forward );
        if ( ahead < .05 ) return 0.;
        float a = dot( ray, right )/ahead, b = dot( ray, up )/ahead;
        float cut = -.0105 + .27*clamp( a, 0., .07 );
        float below = 1. - smoothstep( cut - .007, cut + .005, b );
        float hot = 1.35*exp( -sq( ( a - .03 )/.22 ) - sq( ( b + .018 )/.026 ) );
        float broad = exp( -sq( a/.7 ) )*( .075*exp( -sq( ( b + .05 )/.085 ) ) + .015*smoothstep( -.5, -.1, b ) );
        // Light scattered just above the cut-off by the drops themselves.
        float glare = .03*exp( -sq( a/.3 ) - sq( max( b, 0. )/.08 ) );
        float c = night[ 0 ].w*( ( hot + broad )*below + glare );
        c += night[ 3 ].w*( exp( -sq( a/.09 ) - sq( ( b - .002 )/.03 ) ) + .05*exp( -sq( a/.3 ) - sq( ( b + .015 )/.07 ) ) );
        return c;
      }
      void main() {
        vec3 box = vec3( ${BOX.toFixed(1)}, ${TALL.toFixed(1)}, ${BOX.toFixed(1)} );
        vec3 low = vec3( -.5*box.x, -${BELOW.toFixed(1)}, -.5*box.z );
        // World-anchored lattice point, wrapped into the box around the eye.
        vec3 rel = mod( seed.xyz*box + drift - cameraPosition - low, box ) + low;
        vec3 head = cameraPosition + rel;
        float speed = .85 + .3*seed.w;
        vec3 tail = head - relative*shutter*speed;
        vQuad = position.xy;
        vec4 h = projectionMatrix*viewMatrix*vec4( head, 1. );
        vec4 t = projectionMatrix*viewMatrix*vec4( tail, 1. );
        float near = .15;
        if ( h.w < near || t.w < near ) { gl_Position = vec4( 2., 2., 2., 1. ); return; }
        vec2 hs = h.xy/h.w*.5*pixels, ts = t.xy/t.w*.5*pixels;
        vec2 along = ts - hs;
        float len = length( along );
        vec2 dir = len > 1e-3 ? along/len : vec2( 0., 1. );
        // A drop is a couple of millimetres across: at least a pixel wide,
        // fading in proportion when the drop is thinner than that.
        float range = h.w;
        float px = .0022*pixels.y*projectionMatrix[ 1 ][ 1 ]*.5/range;
        float width = max( px, .8 );
        // Short streaks get a minimum length so a slow drop still reads.
        float minimum = 2.;
        vec2 extra = len < minimum ? dir*( minimum - len ) : vec2( 0. );
        vec2 screen = mix( hs, ts + extra, position.y ) + vec2( -dir.y, dir.x )*width*position.x;
        vec4 clip = mix( h, t, position.y );
        gl_Position = vec4( screen/( .5*pixels )*clip.w, clip.z, clip.w );
        // Energy of a thin streak spread over its length and width.
        // (softened: the eye integrates many drops, so thin far streaks
        // still read as rain rather than vanishing).
        float coverage = sqrt( min( 1., px/width ) )*clamp( sqrt( 24./max( len, 24. ) ), .5, 1. );
        float dist = length( rel );
        float top = box.y + low.y;
        float fade = smoothstep( 1.2, 3.2, dist )*( 1. - smoothstep( .34*box.x, .5*box.x, length( rel.xz ) ) )
                   *( 1. - smoothstep( top - 3., top, rel.y ) );
        // Light on the drop: the sky's grey, the lamps, lightning.
        vec3 light = sky*1.15;
        float d2;
        if ( night[ 0 ].w + night[ 3 ].w > 0. ) light += vec3( 1., .95, .88 )*beam( head, d2 )/( d2 + 28. )*.045;
        if ( night[ 2 ].w > 0. ) for ( int i = 0; i < ${POINTS}; i ++ ) {
          vec4 pool = night[ 4 + i ];
          if ( pool.w <= 0. ) continue;
          vec4 tint = night[ ${COLOURS} + i ];
          if ( abs( tint.w ) < 2. ) continue;
          vec3 toLamp = pool.xyz - head;
          float e2 = dot( toLamp, toLamp ), r2 = tint.w*tint.w;
          if ( e2 > r2 ) continue;
          float q = e2/r2;
          light += tint.rgb*pool.w*( 1. - q )*( 1. - q )/( e2 + 1.5 )*.06;
        }
        light += night[ ${WEATHER + 1} ].z*vec3( .8, .86, 1. )*.25;
        vColour = min( light, vec3( 6. ) );
        vAlpha = strength*coverage*fade*( .55 + .45*seed.w );
        if ( vAlpha < .002 ) gl_Position = vec4( 2., 2., 2., 1. );
      }`,
    fragmentShader: `
      varying vec2 vQuad;
      varying vec3 vColour;
      varying float vAlpha;
      void main() {
        float across = 1. - vQuad.x*vQuad.x;
        float along = smoothstep( 0., .25, vQuad.y )*( 1. - smoothstep( .55, 1., vQuad.y ) );
        float a = vAlpha*across*( .35 + .65*along );
        if ( a < .002 ) discard;
        gl_FragColor = vec4( vColour, a );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Rain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.userData.ownShading = true;
  mesh.visible = false;
  let count = 0;
  const size = new T.Vector2();
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    // Mirrors and the sky probe draw into targets: no rain there.
    geometry.instanceCount = renderer.getRenderTarget() ? 0 : count;
    renderer.getDrawingBufferSize(size);
    uniforms.pixels.value.copy(size);
  };
  scene.add(mesh);

  const last = new T.Vector3(), velocity = new T.Vector3(), step = new T.Vector3();
  const wind = new T.Vector3();
  let primed = false, fill = null;
  function update(dt, camera) {
    const amount = night[WEATHER].z;
    const tier = quality?.tier ?? 'high';
    count = amount > 0 ? Math.round((COUNTS[tier] ?? COUNTS.high)*Math.min(1, .3 + .7*amount)) : 0;
    mesh.visible = count > 0;
    if (!camera || !mesh.visible) { primed = false; return; }
    camera.updateMatrixWorld();
    const eye = camera.position;
    // The camera's own velocity, smoothed; a jump resets it.
    if (primed && dt > 0) {
      step.subVectors(eye, last).divideScalar(dt);
      if (step.length() > 120) step.set(0, 0, 0);
      velocity.lerp(step, Math.min(1, dt*12));
    } else if (!primed) velocity.set(0, 0, 0);
    last.copy(eye);
    primed = true;
    // A storm drives the rain at a slant.
    const gust = night[WEATHER].z > .8 ? 3.5 : 1.2;
    wind.set(.8*gust, -FALL*(.9 + .2*amount), .45*gust);
    uniforms.relative.value.copy(wind).sub(velocity);
    const d = uniforms.drift.value.addScaledVector(wind, dt);
    d.set(((d.x % BOX) + BOX) % BOX, ((d.y % TALL) + TALL) % TALL, ((d.z % BOX) + BOX) % BOX);
    // Grey from the sky fill: brighter by day, nearly nothing at night.
    fill ??= scene.children.find(o => o.isHemisphereLight);
    if (fill) uniforms.sky.value.copy(fill.color).multiplyScalar(fill.intensity);
    uniforms.strength.value = .6 + .4*amount;
  }
  return {mesh, update, uniforms, get count() { return count; },
    cost: {drawCalls: 1, max: MAX, counts: COUNTS}};
}
