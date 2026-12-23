import * as T from 'three';
import {groundAt} from './course-terrain.js';
import {lampOn} from './course-street.js';

// Night-side light: the Z4's dipped and main beams and tail lamps, the cabin
// glow, the street lamps along the route, traffic signals, the petrol
// canopy, kiosks and the spill of lit shop fronts onto the pavement. None of
// these are three.js lights. One shared uniform block (`night`, world space)
// drives a short block that Tools/daylight.js adds to every built-in lit
// material after its direct lights, so the cost is a few uniform branches by
// day and a bounded loop at dusk and night, with no extra programs, passes
// or shadow maps. The same block carries the twilight sky and grade
// (Tools/night.js), so sea, sky and land read one set of numbers.
//
//  night[0] = headlamp centre, dipped gain    night[1] = car forward, tail gain
//  night[2] = car up, pools on                night[3] = tail lamp centre, main-beam gain
//  night[4 ..]       POINTS pools: position, intensity (0 off)
//  night[COLOURS ..] their colour (linear) and radius: > 0 a lamp hanging
//                    over the ground (wide batwing), < 0 an open spill
//  night[SKY ..]     twilight sky, sea and grade (see Tools/night.js)
//  night[WEATHER ..] two vectors of weather (see Tools/weather.js)
export const POINTS = 24;
export const COLOURS = 4 + POINTS;
export const SKY = COLOURS + POINTS;
export const WEATHER = SKY + 8;
export const night = Array.from({length: WEATHER + 2}, () => new T.Vector4());

export const glsl = `
#ifndef NIGHT_BLOCK
#define NIGHT_BLOCK
uniform vec4 night[ ${WEATHER + 2} ];
#endif
`;

// Inserted at the top of lights_fragment_end, where the material's direct
// light is done and its indirect light is about to be added. Pools go
// through the material's own direct-light function, so paint, wet patches
// and glass catch the lamps as highlights, not only as a diffuse wash.
export const shading = `
#if defined( RE_Direct )
if ( night[ 0 ].w + night[ 3 ].w + night[ 1 ].w + night[ 2 ].w > 0. ) {
  vec3 nightPoint = ( vec4( geometryPosition, 0. ) * viewMatrix ).xyz + cameraPosition;
  vec3 nightNormal = ( vec4( geometryNormal, 0. ) * viewMatrix ).xyz;
  vec3 nightEye = finiteUnit( cameraPosition - nightPoint );
  vec3 nightDiffuse = vec3( 0. );
  vec3 forward = night[ 1 ].xyz, up = night[ 2 ].xyz, right = cross( forward, up );
  IncidentLight nightLight;
  nightLight.visible = true;
  if ( night[ 0 ].w + night[ 3 ].w > 0. ) {
    vec3 toLamp = night[ 0 ].xyz - nightPoint;
    float d2 = max( dot( toLamp, toLamp ), 1e-6 ), d = sqrt( d2 );
    vec3 l = toLamp / d, ray = -l;
    float ahead = dot( ray, forward );
    float range = night[ 3 ].w > 0. ? 240. : 150.;
    if ( ahead > .05 && d < range ) {
      // ECE dipped beam for right-hand traffic, in tangents of the lamp's
      // own frame: a flat cut-off .6 degrees down on the oncoming side that
      // steps up 15 degrees to the right, a hot spot just under it and a
      // broad low foreground spread.
      float a = dot( ray, right ) / ahead, b = dot( ray, up ) / ahead;
      float cut = -.0105 + .27*clamp( a, 0., .07 );
      float below = 1. - smoothstep( cut - .007, cut + .005, b );
      // The beam angles are signed. GLSL pow is undefined for negative bases.
      float hot = 1.35*exp( -pow2( ( a - .03 )/.22 ) - pow2( ( b + .018 )/.026 ) );
      float broad = exp( -pow2( a/.7 ) )*( .075*exp( -pow2( ( b + .05 )/.085 ) ) + .015*smoothstep( -.5, -.1, b ) );
      // Stray light above the cut-off picks out signs and reflectors.
      float stray = .018*exp( -pow2( a/.35 ) - pow2( max( b, 0. )/.12 ) );
      float candela = night[ 0 ].w*( ( hot + broad )*below + stray );
      // Main beam: a long pencil on the axis just above the dip, and a
      // wider fill that lights the verges.
      candela += night[ 3 ].w*( exp( -pow2( a/.09 ) - pow2( ( b - .002 )/.03 ) )
        + .05*exp( -pow2( a/.3 ) - pow2( ( b + .015 )/.07 ) ) );
      float reach = pow( clamp( 1. - pow( d/range, 4. ), 0., 1. ), 2. )*smoothstep( .8, 6., d );
      // Eased near the car, as a reflector's foreground is, so the pool
      // fades in ahead of the bumper instead of starting at an edge.
      vec3 beamColour = vec3( 1., .95, .88 )*candela*reach/( d2 + 28. );
      nightLight.direction = ( viewMatrix*vec4( l, 0. ) ).xyz;
      nightLight.color = beamColour;
      RE_Direct( nightLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      float nl = clamp( dot( nightNormal, l ), 0., 1. );
      // Rough ground lit and seen at grazing angles from near the lamp throws
      // light back toward it (road-lighting r-tables), so the pool reads far
      // brighter than a Lambert surface would.
      float away = 1. - nl;
      float grazing = away*away*away*pow( clamp( dot( l, nightEye ), 0., 1. ), 40. )*smoothstep( .6, .9, nightNormal.y );
      nightDiffuse += beamColour*nl*9.*grazing;
      #ifdef NIGHT_RETRO
        // Retroreflective sheeting and reflectors return the beam to the eye
        // within a couple of degrees of the lamp.
        float retro = exp( -( 1. - dot( l, nightEye ) )*700. );
        reflectedLight.directSpecular += beamColour*max( dot( nightNormal, l ), .25 )*retro*NIGHT_RETRO*material.diffuseColor;
      #endif
    }
  }
  if ( night[ 1 ].w > 0. ) {
    // Tail and brake lamps: a faint red pool behind the car.
    vec3 toLamp = night[ 3 ].xyz - nightPoint;
    float d2 = max( dot( toLamp, toLamp ), 1e-6 );
    vec3 l = toLamp*inversesqrt( d2 );
    // The two plate lamps under the boot lip.
    vec3 q = -toLamp;
    if ( d2 < .16 && dot( nightNormal, forward ) < -.6 ) {
      float drop = -dot( q, up );
      nightDiffuse += vec3( 1., .97, .9 )*.32*smoothstep( .06, .12, drop )*exp( -4.*drop )*( 1. - smoothstep( .3, .38, abs( dot( q, right ) ) ) );
    }
    float behind = max( dot( l, forward ), 0. );
    float reach = pow( clamp( 1. - d2*d2/20736., 0., 1. ), 2. );
    nightDiffuse += vec3( 1., .045, .02 )*night[ 1 ].w*behind*reach*max( dot( nightNormal, l ), 0. )/( d2 + .4 );
  }
  if ( night[ 2 ].w > 0. ) {
    // The body, screen frame and dash shade the cabin from lamps outside
    // the car (pools cast no shadows): only the cabin's own glow is full.
    float sheltered = 0.;
    if ( night[ 0 ].w > 0. ) {
      vec3 c = nightPoint - .5*( night[ 0 ].xyz + night[ 3 ].xyz ) + .45*forward;
      vec3 q = vec3( dot( c, forward )/1.25, dot( c, right )/.85, ( dot( c, up ) + .05 )/.55 );
      sheltered = .75*( 1. - smoothstep( .8, 1., length( q ) ) );
    }
    // The car's own shadow from each lamp: ground points near it look toward
    // the lamp through a slab the size of the body, and the ground right
    // under it keeps little light of any kind.
    vec3 fromCar = nightPoint - .5*( night[ 0 ].xyz + night[ 3 ].xyz );
    vec3 bodyAt = vec3( dot( fromCar, forward ), dot( fromCar, right ), dot( fromCar, up ) );
    bool besideCar = night[ 0 ].w > 0. && dot( fromCar, fromCar ) < 64. && bodyAt.z < -.5 && nightNormal.y > .8;
    float under = 1.;
    if ( besideCar ) {
      under = smoothstep( -.1, .6, length( max( abs( bodyAt.xy ) - vec2( 1.85, .66 ), 0. ) ) );
      under = .12 + .88*under;
      #if defined( RE_IndirectDiffuse )
        irradiance *= under;
      #endif
      #if defined( RE_IndirectSpecular )
        iblIrradiance *= under;
        radiance *= under;
      #endif
      reflectedLight.directDiffuse *= under;
    }
    vec3 nightFace = ( vec4( nonPerturbedNormal, 0. )*viewMatrix ).xyz;
    for ( int i = 0; i < ${POINTS}; i ++ ) {
      vec4 pool = night[ 4 + i ];
      // update() packs the lit pools first.
      if ( pool.w <= 0. ) break;
      vec4 tint = night[ ${COLOURS} + i ];
      vec3 toLamp = pool.xyz - nightPoint;
      float d2 = max( dot( toLamp, toLamp ), 1e-6 ), r2 = tint.w*tint.w;
      if ( d2 > r2 ) continue;
      vec3 l = toLamp*inversesqrt( d2 );
      // A bump cannot catch a lamp behind the surface it sits on: bark
      // sparkled in broken lines on the dark side of a trunk.
      float facing = dot( nightFace, l );
      if ( tint.w > 2. && facing < -.1 ) continue;
      // The short cabin pool also bounces off the dash and door trim.
      // Centre its falloff on the steering hub in car space (metres
      // relative to CABIN). Fade out before the door skin and scuttle.
      if ( abs( tint.w ) < 2. ) {
        vec3 hub = vec3( dot( toLamp, forward ) + .09,
                         dot( toLamp, up ) + .185,
                         dot( toLamp, right ) - .242 );
        vec3 p = hub / vec3( .39, .36, .34 );
        float bounce = pool.w * ( 1. - smoothstep( .22, 1., dot( p, p ) ) );
        // Broad neutral return on the top and driver-facing edges,
        // with a cooler grazing reflection from the ambient strips.
        float top = dot( nightNormal, up );
        float face = -dot( nightNormal, forward );
        float key = max( 0., .24 + .62*top + .42*face );
        #ifdef STANDARD
          // Keep the fill on leather and skin. The dial derives its
          // lacquer sheen from indirect irradiance, so a full diffuse
          // return here would bring it up to daylight brightness.
          reflectedLight.indirectDiffuse += bounce * ( 1. - metalnessFactor )
            * ( .12 + .48*key ) * vec3( 1.18, 1., .82 ) * BRDF_Lambert( material.diffuseColor );
          // Soft reflection of the illuminated trim. Leave the dark
          // leather visible between the highlight and the rim silhouette.
          float glint = pow2( pow2( max( 0., .8*top + .6*face ) ) );
          // Smooth instrument glass reflects the probe alone. Limit
          // this broad lobe on polished switch surrounds and steel.
          float broad = smoothstep( .10, .32, material.roughness );
          reflectedLight.indirectSpecular += bounce * broad * min( material.specularColor, vec3( .095 ) )
            * ( vec3( .23, .23, .26 )*key + tint.rgb*( .14 + 1.25*glint ) );
        #endif
      }
      float q = d2/r2;
      float reach = ( 1. - q*q )*( 1. - q*q );
      // Street lamps throw a wide batwing down and across the road; shop
      // windows, signals and the cabin spill out in the open.
      float shape = tint.w > 0. ? smoothstep( .32, .7, l.y )/max( l.y, .3 ) : 1.;
      nightLight.direction = ( viewMatrix*vec4( l, 0. ) ).xyz;
      nightLight.color = tint.rgb*pool.w*shape*reach/( d2 + ( abs( tint.w ) < 2. ? 1.5 : 7. ) )*( abs( tint.w ) < 2. ? 1. : ( 1. - sheltered )*( tint.w > 2. ? smoothstep( -.1, .3, facing ) : 1. ) );
      if ( besideCar ) {
        float rise = max( dot( l, up ), .12 );
        vec2 through = bodyAt.xy + vec2( dot( l, forward ), dot( l, right ) )*( .62/rise );
        float spread = .12 + .3/rise*.2;
        nightLight.color *= under*( .1 + .9*smoothstep( -spread, spread, length( max( abs( through ) - vec2( 1.8, .6 ), 0. ) ) - .28 ) );
      }
      #ifdef WET_OWN
        // Weather lane: on a wet road a lamp out of view (overhead, behind
        // the eye) keeps its pool but leaves no mirror hot spot of its own.
        PhysicalMaterial poolMaterial = material;
        if ( night[ ${WEATHER} ].y > 0. ) {
          vec3 poolView = ( viewMatrix*vec4( pool.xyz, 1. ) ).xyz;
          float poolSeen = 1. - smoothstep( .5, 1., poolView.y/max( -poolView.z, .1 ) );
          poolMaterial.roughness = mix( max( material.roughness, .55 ), material.roughness, poolSeen );
          #ifdef WET_STREAKS
          // Under a water film most of a lamp's light is mirrored on, not
          // scattered back: the road stays dark and glossy in its pool.
          poolMaterial.diffuseColor *= 1. - .5*night[ ${WEATHER} ].y;
          // Its mirror image is wetStreaks' (Tools/weather-look.js).
          if ( night[ ${WEATHER+1} ].x > 0. && tint.w > 2. ) poolMaterial.roughness = max( material.roughness, .55 );
          #endif
        }
        RE_Direct( nightLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, poolMaterial, reflectedLight );
      #else
        RE_Direct( nightLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      #endif
    }
  }
  reflectedLight.directDiffuse += nightDiffuse*BRDF_Lambert( material.diffuseColor );
}
#endif
`;

const lens = new T.Color(0xeee7ce);
// The lamp posts are instanced by Tools/course-scenery.js, which keeps no
// list. Read the lamp lenses back from its instance colours and sizes.
export function lampHeads(road) {
  const heads = [], m = new T.Matrix4(), c = new T.Color(), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
  road.traverse(o => {
    if (!o.isInstancedMesh || !o.instanceColor || o.material?.name !== 'Attica_Course scenery') return;
    for (let i = 0; i < o.count; i++) {
      o.getColorAt(i, c);
      if (Math.abs(c.r - lens.r) + Math.abs(c.g - lens.g) + Math.abs(c.b - lens.b) > .003) continue;
      o.getMatrixAt(i, m);
      m.decompose(p, q, s);
      if (Math.abs(s.x - .29) > .01 || Math.abs(s.y - .045) > .01) continue;
      heads.push({position: p.clone().applyMatrix4(o.matrixWorld), quaternion: q.clone(), scale: s.clone()});
    }
  });
  // Audited lamp posts (Tools/course-street.js) light their own pools where
  // course-scenery.js lamps are switched off. Their lit lens is in the street
  // mesh; the glow box stays small inside it.
  for (const [x, y, z] of road.userData.street?.lamps ?? [])
    heads.push({position: new T.Vector3(x, y, z), quaternion: new T.Quaternion(), scale: new T.Vector3(.18, .045, .18)});
  return heads;
}

// Ground-floor shop windows and lit lobbies from the town's glow attribute
// (Tools/course-town.js): one spill point per bay, a metre outside it.
export function shopFronts(road) {
  const fronts = [], a = new T.Vector3(), n = new T.Vector3(), v = new T.Vector3();
  // SHOP in town-kit.js at any strength: each shop front has its own.
  const shop = (r, g, b) => r > 12 && Math.abs(g/r - .706) < .055 && Math.abs(b/r - .4) < .055;
  road.traverse(o => {
    const g = o.isMesh && /^Riviera buildings detail/.test(o.name) && o.geometry.attributes.glow;
    if (!g) return;
    o.updateWorldMatrix(true, false);
    const pos = o.geometry.attributes.position, nor = o.geometry.attributes.normal, arr = g.array;
    for (let i = 0; i + 3 < g.count; i += 4) {
      const k = i*3;
      if (!shop(arr[k], arr[k+1], arr[k+2])) continue;
      a.set(0,0,0);
      let low = Infinity;
      for (let j = 0; j < 4; j++) {
        v.fromBufferAttribute(pos, i + j).applyMatrix4(o.matrixWorld);
        a.add(v);
        low = Math.min(low, v.y);
      }
      a.multiplyScalar(.25);
      // Street-level bays only.
      if (low - groundAt(a.x, a.z) > 1.4) continue;
      n.fromBufferAttribute(nor, i).transformDirection(o.matrixWorld);
      n.y = 0;
      if (n.lengthSq() < .1) continue;
      n.normalize();
      const at = a.clone().addScaledVector(n, 1.1);
      at.y = low + 2.1;
      if (fronts.some(f => f.distanceToSquared(at) < 9)) continue;
      fronts.push(at);
    }
  });
  return fronts;
}

// Lit parts of the audited street (Tools/course-street.js) from its glow
// attribute (kind, phase): signal lenses (kinds 1 to 5) and lamp diffusers
// (7) that are not the posts' own heads, which are the petrol canopy, park
// globes and shop lamps. Each is the centre of its lit faces.
export function streetLights(road) {
  const signals = [], others = [], v = new T.Vector3();
  const posts = (road.userData.street?.lamps ?? []).map(([x, y, z]) => new T.Vector3(x, y, z));
  road.traverse(o => {
    const g = o.isMesh && o.geometry.attributes.glow;
    if (!g || g.itemSize !== 2 || !/^Street furniture/.test(o.name)) return;
    o.updateWorldMatrix(true, false);
    const pos = o.geometry.attributes.position;
    const groups = new Map();
    for (let i = 0; i < g.count; i++) {
      const kind = Math.round(g.getX(i));
      if (kind < 1 || kind > 7 || kind === 6) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      // Lenses of one head are about 25 cm apart: cells of 20 cm per kind.
      const key = kind + ':' + Math.round(v.x*5) + ':' + Math.round(v.y*5) + ':' + Math.round(v.z*5);
      const e = groups.get(key) ?? groups.set(key, {kind, phase: g.getY(i), sum: new T.Vector3(), n: 0}).get(key);
      e.sum.add(v); e.n++;
    }
    const merged = [];
    for (const e of groups.values()) {
      const p = e.sum.divideScalar(e.n);
      const near = merged.find(m => m.kind === e.kind && m.position.distanceToSquared(p) < (e.kind === 7 ? 1.2 : .06));
      if (near) { near.position.lerp(p, 1/(++near.n)); continue; }
      merged.push({kind: e.kind, phase: e.phase, position: p.clone(), n: 1});
    }
    for (const m of merged) {
      if (m.kind === 7) {
        if (posts.some(p => p.distanceToSquared(m.position) < 1.5)) continue;
        others.push(m);
      } else signals.push(m);
    }
  });
  return {signals, others};
}

// Kiosks of the audited street, from their station and offset.
export function kiosks(road) {
  const frames = road.userData.courseRoad?.frames, built = road.userData.street?.built ?? [];
  if (!frames) return [];
  return built.filter(b => b.type === 'kiosk').map(b => {
    const f = frames[Math.max(0, Math.min(frames.length - 1, Math.round(b.s/2)))];
    const x = f.x + b.u*f.rx, z = f.y + b.u*f.ry;
    return new T.Vector3(x, groundAt(x, z) + 2.4, z);
  });
}

// Emissive lamp heads and a soft halo, so the lamps read as lit without
// bloom. One instanced draw each.
function lampGlow(heads) {
  const group = new T.Group();
  group.name = 'Street lamp glow';
  if (!heads.length) return group;
  const head = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial({color: new T.Color(3.2,2.25,1.28)}), heads.length);
  head.name = 'Street lamp heads';
  const halo = new T.InstancedMesh(new T.PlaneGeometry(2,2), new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: {strength: {value: 1}},
    vertexShader: `
      varying vec2 spot; varying float fade;
      void main() {
        spot = position.xy;
        vec4 centre = viewMatrix*modelMatrix*vec4( instanceMatrix[3].xyz, 1. );
        float range = -centre.z;
        // The lens and the glow the eye and damp air put around it.
        centre.xy += position.xy*vec2(1.15,.95)*(1. + .009*range);
        fade = smoothstep(0., .055, (instanceMatrix[3].y-cameraPosition.y)/max(range, .01))
             * (1. - smoothstep(100., 550., range));
        gl_Position = projectionMatrix*centre;
      }`,
    fragmentShader: `
      uniform float strength; varying vec2 spot; varying float fade;
      void main() {
        float r2 = dot( spot, spot );
        // Attenuate with alpha after colour conversion. Applying the falloff
        // before sRGB conversion used to brighten the entire billboard.
        float glow = (.5*exp(-110.*r2) + .3*exp(-22.*r2) + .12*exp(-5.*r2))*(1.-smoothstep(.55,1.,r2));
        gl_FragColor = vec4(vec3(1.,.69,.39),glow*strength*fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }), heads.length);
  halo.name = 'Street lamp halos';
  const m = new T.Matrix4(), s = new T.Vector3(), p = new T.Vector3();
  heads.forEach((h, i) => {
    // Just proud of the lens underside, so the lit face is the one seen.
    s.set(h.scale.x*1.04, .03, h.scale.z*1.03);
    p.copy(h.position); p.y -= .012;
    head.setMatrixAt(i, m.compose(p, h.quaternion, s));
    p.y -= .018;
    halo.setMatrixAt(i, m.makeTranslation(p));
  });
  for (const mesh of [head, halo]) {
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = false;
    mesh.userData.ownShading = true;
    mesh.userData.mirror = true;
  }
  group.add(head, halo);
  group.userData.halo = halo;
  return group;
}

// Materials that carry retroreflective sheeting or reflectors. Sign faces are
// sheeting throughout; on the trim batch only the amber reflectors (and the
// rail reflectors' own white) are told apart, by vertex colour.
export function markReflectors(road) {
  const marked = new Set();
  road.traverse(o => {
    const m = o.isMesh && o.material;
    if (!m || marked.has(m)) return;
    if (m.name === 'Galvanised sign face') m.defines = {...m.defines, NIGHT_RETRO: '60.'};
    else if (m.name === 'Galvanised course trim') {
      m.defines = {...m.defines, NIGHT_RETRO: 'nightReflector( vColor )'};
    } else return;
    m.needsUpdate = true;
    marked.add(m);
  });
  return marked.size;
}
export const reflectorKey = `
#ifdef USE_COLOR
float nightReflector( vec3 c ) {
  // Amber delineators and cat's eyes (road-furniture.js), the rail's white.
  float amber = step( length( c - vec3( .95, .42, .05 ) ), .01 );
  float rail = step( length( c - vec3( .86, .86, .81 ) ), .002 );
  return 150.*amber + 20.*rail;
}
#else
float nightReflector( vec3 c ) { return 0.; }
#endif
`;

// Colours (linear) and reach of each kind of pool.
const KINDS = {
  lamp: {colour: [1, .72, .42], radius: 22},
  shop: {colour: [1, .78, .52], radius: -10},
  canopy: {colour: [.9, .95, 1], radius: 16},
  kiosk: {colour: [1, .82, .55], radius: -9},
  cabin: {colour: [.70, .57, .50], radius: -1.4},
  signal: {radius: -6}
};
const SIGNAL_COLOURS = {1: [1, .03, .01], 2: [1, .42, .02], 3: [.05, 1, .45], 4: [1, .05, .02], 5: [.85, .95, 1]};
// Where the cabin glow sits in the car's frame: between the centre screen,
// the console and the driver.
const CABIN = new T.Vector3(-.3, .62, -.12);

// The per-frame side. `nightLights(road, scene)` collects the lamp, shop and
// street lists once; `update(camera, car, braking)` places the beams and
// chooses the pools nearest the camera.
export function nightLights(road, scene) {
  const heads = lampHeads(road), shops = shopFronts(road), street = streetLights(road), stalls = kiosks(road);
  const glow = lampGlow(heads);
  scene.add(glow);
  const reflectors = markReflectors(road);
  // `main` is the main beam switch (H): the lead binds a key to
  // lights.toggleMain(). `cabin` is the gain of the cabin glow.
  const level = {beams: 0, tails: 0, pools: 0, shops: 0, main: 0, cabin: 0, mainBeam: false};
  const front = new T.Vector3(1.86,.68,0), back = new T.Vector3(-2.1,.78,0);
  const v = new T.Vector3();
  const near = [];
  function choose(list, count, from, fade, out, make) {
    near.length = 0;
    for (const p of list) {
      const at = p.position ?? p;
      const d = at.distanceToSquared(from);
      if (d < fade*fade) near.push([d, p]);
    }
    near.sort((x, y) => x[0] - y[0]);
    for (const [d, p] of near) {
      if (out.length >= POINTS || count-- <= 0) break;
      const f = 1 - T.MathUtils.smoothstep(Math.sqrt(d), fade*.75, fade);
      const entry = make(p, f);
      if (entry) out.push(entry);
    }
  }
  const lampPoints = heads.map(h => h.position);
  const chosen = [];
  const pool = (kind, at, gain, colour) => [at, gain, colour ?? KINDS[kind].colour, KINDS[kind].radius];
  function update(camera, car, braking) {
    const lit = level.beams > 0 || level.tails > 0 || level.main > 0;
    if (car && lit) {
      car.updateWorldMatrix(true, false);
      night[0].copy(v.copy(front).applyMatrix4(car.matrixWorld)).setW(level.beams);
      night[1].copy(v.set(1,0,0).transformDirection(car.matrixWorld)).setW(level.tails*(braking ? 4 : 1));
      night[2].copy(v.set(0,1,0).transformDirection(car.matrixWorld));
      night[3].copy(v.copy(back).applyMatrix4(car.matrixWorld)).setW(level.mainBeam ? level.main : 0);
    } else night[0].w = night[1].w = night[3].w = 0;
    night[2].w = level.pools + level.shops + level.cabin > 0 ? 1 : 0;
    for (let i = 0; i < POINTS; i++) night[4 + i].set(0,0,0,0);
    if (!night[2].w) return;
    chosen.length = 0;
    const from = camera.position;
    if (car && level.cabin > 0) chosen.push(pool('cabin', v.copy(CABIN).applyMatrix4(car.matrixWorld).clone(), level.cabin));
    if (level.pools) {
      // Lit signals tint the road around their pole (one lens of a head is
      // on at a time; the cycle is Tools/course-street.js lampOn).
      const time = performance.now()/1000;
      choose(street.signals, 3, from, 110, chosen, (s, f) =>
        lampOn(s.kind, s.phase, time) ? pool('signal', s.position, level.pools*.6*f, SIGNAL_COLOURS[s.kind]) : null);
      choose(street.others, 3, from, 160, chosen, (p, f) => pool('canopy', p.position, level.pools*30*f));
      choose(stalls, 1, from, 120, chosen, (p, f) => pool('kiosk', p, level.pools*10*f));
      choose(lampPoints, 13, from, 260, chosen, (p, f) => pool('lamp', p, level.pools*70*f));
    }
    if (level.shops) choose(shops, POINTS - chosen.length, from, 140, chosen, (p, f) => pool('shop', p, level.shops*12*f));
    // The shader stops at the first unlit slot.
    let i = 0;
    for (const [p, w, colour, radius] of chosen) {
      if (!(w > 1e-4)) continue;
      night[4 + i].set(p.x, p.y, p.z, w);
      night[COLOURS + i++].set(colour[0], colour[1], colour[2], radius);
    }
  }
  function set(light) {
    // Lamps in low sun are seen but light nothing: the ground there has a
    // thousand times their light, so the whole block stays off.
    const dark = light.daylight > 0 && !(light.weather in {rain: 1, storm: 1}) ? 0 : 1;
    level.beams = 5200*dark*(light.beams ?? 0);
    level.main = light.name === 'dusk' || light.name === 'night' ? 14000 : 0;
    level.tails = dark*(light.name === 'night' ? .3 : .18)*(light.beams ?? 0);
    level.pools = light.lamps ?? 0;
    level.shops = light.lamps ?? 0;
    level.cabin = light.cabin ?? 0;
    glow.visible = level.pools > 0;
    glow.userData.halo && (glow.userData.halo.material.uniforms.strength.value = level.pools);
  }
  // Main beam on or off (returns the new state). Only lights at dusk and night.
  const toggleMain = on => (level.mainBeam = on ?? !level.mainBeam);
  return {update, set, level, heads, shops, street, kiosks: stalls, reflectors, glow, toggleMain,
    // Extra cost for the performance lane.
    cost: {drawCalls: heads.length ? 2 : 0, points: POINTS, lamps: heads.length, shops: shops.length,
      signals: street.signals.length, canopies: street.others.length}};
}
