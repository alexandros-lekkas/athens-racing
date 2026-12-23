import * as T from 'three';
import {clusterFont, tabular, clusterPainter, centrePainter, surface, CLUSTER_SIZE, CENTRE_SIZE, LOW_CLUSTER_SIZE, LOW_CENTRE_SIZE, TRACKS, PAGES} from './screens.js';
import {cabinGlow} from './cabin-glow.js';

// The car's two screens: canvases painted by Tools/screens.js on planes that
// sit just above the moulded glass in Art/roadster.py. The cluster keeps the
// model's .190 × .0717 m glass, clear of the wheel's hub (owner 4512). The centre display is the dash lane's flush
// glass slab: an exactly 8:3 lit panel of 243.2 × 91.2 mm (1920 × 720
// canvas); the black glass round it belongs to the housing.
// docs/screens.md has the measured layouts.
//
// navigation.json (drawn by screens.js) uses metres (west, north) from
// 37.8077092, 23.7841975; see Tools/road-audit.md for the projection. Local
// athens-racing/data/raw roads, buildings, coast and features © OpenStreetMap
// contributors, ODbL https://www.openstreetmap.org/copyright.
//
// Rates: the cluster redraws at 30 Hz (needles and digits), its centre map at
// 10 Hz; the centre display at 8 Hz and only the regions whose content changed.
export const RATES = {cluster: 30, clusterMap: 10, centre: 8, outside: 4};
// On Low and Potato (phones) the screens are a few hundred pixels wide: fewer
// redraws, one canvas a frame, and none from outside, where the whole cluster
// is some 16 pixels wide.
export const LOW_RATES = {cluster: 15, clusterMap: 4, centre: 4, outside: 0};
// Screen brightness per light state (the cabin is dark at dusk, so the
// screens dim as the real ones do with the headlights on).
const LEVEL = {sunrise: .84, day: 1, golden: .84, dusk: .8, night: .72};
// Clock time shown at the start of a run for each light state; it then runs
// with real time.
const CLOCK = {sunrise: 6 * 60 + 25, day: 14 * 60 + 10, golden: 19 * 60 + 25, dusk: 20 * 60 + 40, night: 23 * 60 + 15};
const OUTSIDE = {sunrise: '+22.5', day: '+29.5', golden: '+26.0', dusk: '+24.0', night: '+21.5'};

// The head-up display: speed, then a smaller gear, floating at the foot of
// the windscreen. Like the cluster, it moves with the sprung shell and
// depth-tests against the driver and trim. Laid out in units of 0.6 mm (a
// digit is 70 tall, 42 mm) and painted at twice its drawn size in a 1080
// row window, so the first mip level lands on the pixels.
function windshieldHUD(body) {
  const UNIT = .0006, W = 304, H = 128, BASE = 104;
  let px, g, view = null, speed = -1;
  const material = new T.MeshBasicMaterial({transparent: true, depthWrite: false, toneMapped: false, fog: false});
  // `small`: Low and Potato, see screenTexture().
  function size(small) {
    view?.map.dispose();
    px = small ? .6875 : 1.375; speed = -1;
    view = screenTexture([W * px, H * px], small);
    material.map = view.map; g = view.g;
  }
  // It grows from its foot, so it never reaches down to the bonnet.
  const mesh = new T.Mesh(new T.PlaneGeometry(W * UNIT, H * UNIT).translate(0, H * UNIT / 2, 0), material);
  mesh.name = 'WindshieldHUD';
  mesh.position.set(.32, .9725, -.381);
  mesh.rotation.y = -Math.PI / 2;
  mesh.userData.mirror = false;
  body.add(mesh);

  // The projection can only be seen from near the driver's eye. Fade on
  // the way into the seat and keep the image out of exterior views.
  const eye = new T.Vector3(-.765, 1.095, -.362), local = new T.Vector3();
  let letter, number, leds = -1;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    body.worldToLocal(camera.getWorldPosition(local));
    const seen = 1 - T.MathUtils.smoothstep(local.distanceToSquared(eye), .01, .04);
    material.opacity = seen;
    mesh.userData.unseen = !seen; // not drawn at all (Tools/draw-order.js)
    if (!seen) return;
    // Pixels per metre at the image. Small windows and phones get it larger.
    const rows = renderer.domElement.height * camera.projectionMatrix.elements[5] / 2 / (mesh.position.x - eye.x);
    const scale = T.MathUtils.clamp(620 * renderer.getPixelRatio() / rows, 1, 1.4);
    if (Math.abs(mesh.scale.x - scale) > .01) {
      mesh.scale.set(scale, scale, 1);
      mesh.updateMatrixWorld();
    }
  };
  clusterFont.then(() => { speed = -1; });
  // Ten LEDs fill green, amber, red from 5,500 rpm to the cut (z4.js
  // shiftLights); on the limiter they all flash. The canvas is redrawn only
  // when the lit count or the flash changes.
  const LED = ['#3ddc84', '#3ddc84', '#3ddc84', '#3ddc84', '#ffc233', '#ffc233', '#ffc233', '#ff3b2f', '#ff3b2f', '#ff3b2f'];
  function draw(s) {
    const lit = s.shift > 0 ? (s.limiter ? (s.flash ? 11 : 0) : Math.ceil(s.shift * 10)) : -1;
    if (speed === s.kmh && letter === s.gear && number === s.gearNo && lit === leds) return false;
    speed = s.kmh; letter = s.gear; number = s.gearNo; leds = lit;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W * px, H * px);
    // A soft shade, fading to nothing, keeps white figures clear of pale
    // road and headlight spill. It follows the number of digits.
    const text = String(speed), left = 178 - 53 * text.length, wide = 280 - left;
    g.setTransform(wide * .55 * px, 0, 0, 52 * px, (left + wide / 2) * px, (BASE - 35) * px);
    const shade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    shade.addColorStop(0, '#060b1284'); shade.addColorStop(.4, '#060b126e'); shade.addColorStop(.75, '#060b1226'); shade.addColorStop(1, '#060b1200');
    g.fillStyle = shade; g.fillRect(-1, -1, 2, 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (lit >= 0) for (let i = 0; i < 10; i++) {
      g.fillStyle = lit === 11 ? '#ff3b2f' : i < lit ? LED[i] : '#ffffff40';
      g.fillRect(Math.round((38 + i * 23) * px), Math.round(4 * px), Math.round(18 * px), Math.round(11 * px));
    }
    g.shadowColor = '#04080ecc'; g.shadowBlur = 7 * px;
    tabular(g, text, 178 * px, BASE * px, `600 ${Math.round(100 * px)}px "Cluster Semi Condensed"`, '#ffffff', 'right');
    // A flat stem and round bowl distinguish D from the squared speed zero.
    tabular(g, letter, 218 * px, BASE * px, `700 ${Math.round(54 * px)}px Inter`, '#dff3ff', 'center');
    tabular(g, number, 257 * px, BASE * px, `600 ${Math.round(58 * px)}px "Cluster Semi Condensed"`, '#dff3ff', 'center');
    g.shadowBlur = 0; g.shadowColor = 'transparent';
    view.dirty(0, 0, W * px, H * px);
    return true;
  }
  return {draw, size, get view() { return view; }};
}

// A screen's canvas, its texture, and what of it still has to be sent.
// Changes add up until the texture is next used (it may be culled for several
// ticks). Three owns initial allocation, context restore and full refreshes.
//
// `small` (Low and Potato): on a phone every copy from a canvas can make the
// GPU wait. The canvas stays in ordinary memory, a redraw is one rectangle of
// plain pixels, and it is small enough to need no smaller sizes (mipmaps).
function screenTexture([W, H], small) {
  const [canvas, g] = surface(W, H, small);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  if (small) { map.generateMipmaps = false; map.minFilter = T.LinearFilter; }
  const boxes = Array.from({length: small ? 1 : 10}, () => ({x: 0, y: 0, r: 0, b: 0}));
  let count = 0, full = false;
  function dirty(x, y, w, h) {
    if (full) return;
    let r = Math.min(W, Math.ceil(x + w)), b = Math.min(H, Math.ceil(y + h));
    x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
    // Merge nearby patches only if the bounding box wastes little space.
    for (let i = count - 1; i >= 0; i--) {
      const q = boxes[i];
      const l = Math.min(x, q.x), t = Math.min(y, q.y), u = Math.max(r, q.r), v = Math.max(b, q.b);
      if (!small && (u - l) * (v - t) > (r - x) * (b - y) + (q.r - q.x) * (q.b - q.y) + 4096) continue;
      x = l; y = t; r = u; b = v;
      boxes[i] = boxes[--count]; boxes[count] = q;
    }
    if (!small && (count === boxes.length || (r - x) * (b - y) >= W * H * .9)) {
      full = true;
      map.needsUpdate = true;
      return;
    }
    const q = boxes[count++];
    q.x = x; q.y = y; q.r = r; q.b = b;
  }
  map.onUpdate = () => { count = 0; full = false; };
  const flush = renderer => {
    if (!count || full) return;
    const texture = renderer.properties.get(map).__webglTexture;
    if (!texture) { map.needsUpdate = true; return; }
    // Three r170 copyTextureToTexture regenerates the entire mip chain per
    // rectangle. Batch canvas subimages on its cached binding instead.
    const gl = renderer.getContext(), target = gl.TEXTURE_2D;
    renderer.state.bindTexture(target, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (small) {
      const {x, y, r, b} = boxes[0];
      gl.texSubImage2D(target, 0, x, H - b, r - x, b - y, gl.RGBA, gl.UNSIGNED_BYTE, g.getImageData(x, y, r - x, b - y).data);
    } else {
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W);
      for (let i = 0; i < count; i++) {
        const {x, y, r, b} = boxes[i];
        // WebGL applies the row skip to the flipped canvas.
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, H - b);
        gl.texSubImage2D(target, 0, x, H - b, r - x, b - y, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      }
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.generateMipmap(target);
    }
    renderer.state.unbindTexture();
    count = 0;
  };
  return {canvas, g, map, dirty, flush};
}

export function instruments(body, knots, finish, opts = {}) {
  const course = opts.course ?? globalThis.course;
  const drive = opts.drive, scene = opts.scene;
  const finishS = finish ?? knots.at(-1).s;
  // Route in navigation metres (west, north) for both maps.
  const routeXY = new Float32Array(knots.length * 2);
  knots.forEach((k, i) => { routeXY[2 * i] = k.y; routeXY[2 * i + 1] = -k.x; });

  function screen(y, z, w, h, radius = 0) {
    const material = new T.MeshBasicMaterial({toneMapped: false, alphaTest: radius ? .5 : 0});
    // A half-level LOD bias: trilinear filtering at 2.6 : 1 otherwise blends
    // towards the next mip down and softens the type.
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
        T.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, -0.5 )'));
    };
    material.customProgramCacheKey = () => 'screen-lod-bias';
    const mesh = new T.Mesh(new T.PlaneGeometry(w, h), material);
    mesh.rotation.set(0, -Math.PI / 2, -Math.atan(.182), 'ZXY');
    mesh.position.set(-.125, z, -y);
    mesh.name = 'Screen';
    body.add(mesh);
    // Glass: additive, so it only adds the reflection of the probe on top of
    // the picture; black where nothing bright is mirrored.
    const glass = new T.Mesh(mesh.geometry, new T.MeshStandardMaterial({
      color: 0, roughness: .07, metalness: 0, transparent: true, depthWrite: false,
      blending: T.AdditiveBlending, envMapIntensity: radius ? .25 : .45,
    }));
    glass.rotation.copy(mesh.rotation);
    glass.position.copy(mesh.position); glass.position.x -= .0015;
    glass.name = 'ScreenGlass';
    body.add(glass);
    return {material, mesh};
  }
  // BMW's switch legends glow red-orange and the owner's ambient line is a
  // blue violet. The film curve bends both toward yellow and pink, so these
  // finishes skip it.
  const ambient = new Set();
  cabinGlow(body);
  body.traverse(o => {
    const m = o.material, key = /^Z4_(Wheel)?Key$/.test(m?.name);
    if (!key && m?.name !== 'Z4_Ambient') return;
    m.toneMapped = false;
    if (key) { m.emissive.setRGB(1, .085, .03); m.emissiveIntensity = .9; }
    else { m.emissive.setRGB(.17, .055, 1); ambient.add(m); }
  });
  const cluster = screen(.362, .8792, .190, .0717, .0125);
  const centre = screen(-.0215, .8685, .2432, .0912);
  const hud = windshieldHUD(body);
  const {renderer, low = () => false} = opts;
  // The pictures on them: one set for Low and Potato, one for the other tiers.
  function pictures(small) {
    const a = screenTexture(small ? LOW_CLUSTER_SIZE : CLUSTER_SIZE, small), b = screenTexture(small ? LOW_CENTRE_SIZE : CENTRE_SIZE, small);
    // Mipmaps and anisotropy: the texture is 3 to 4 times larger than the
    // screen at 1280 × 720, and the centre display is seen at an angle.
    if (!small) for (const {map} of [a, b]) { map.generateMipmaps = true; map.minFilter = T.LinearMipmapLinearFilter; }
    a.map.anisotropy = b.map.anisotropy = 16;
    const dial = clusterPainter(a.canvas, {course, routeXY, memory: small, dirty: a.dirty});
    const display = centrePainter(b.canvas, {course, routeXY, memory: small, dirty: b.dirty});
    const set = {small, cluster: a, centre: b, dial, display, done: false, ready: Promise.all([dial.ready, display.ready])};
    set.ready.then(() => { set.done = true; });
    return set;
  }
  let now, next = null;
  function show(set) {
    now?.cluster.map.dispose(); now?.centre.map.dispose();
    now = set; next = null;
    cluster.material.map = set.cluster.map; cluster.mesh.onBeforeRender = set.cluster.flush;
    centre.material.map = set.centre.map; centre.mesh.onBeforeRender = set.centre.flush;
    hud.size(set.small);
  }
  show(pictures(low()));

  // State handed to the painters, reused every update.
  const dialState = {shift: 0, limiter: false, flash: false, kmh: 0, krpm: 0, gear: 'D', gearNo: '1', sport: 0, lap: '0:00.0', clock: '00:00', range: '0', outside: '+24.0', fuel: .78, coolant: .5};
  const centreState = {mode: 0, light: 'dusk', clock: '00:00', bars: 4, x: 0, y: 0, s: 0, distance: '', eta: '', track: 0, progress: 0, range: '0', outside: '+24.0', street: 'Leof. Poseidonos', limit: 50};
  const stats = {cluster: 0, clusterMap: 0, clusterMapDraws: 0, clusterDraws: 0, centre: 0, centreUploads: 0, clusterMs: 0, centreMs: 0, mode: 0, sport: 0, level: 1};
  let mode = 0;
  addEventListener('keydown', e => {
    if (e.code !== 'KeyI' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target?.closest?.('input,select,textarea')) return;
    mode = (mode + 1) % PAGES.length;
  });

  // Strings, cached so updates between redraws allocate nothing.
  const HHMM = Array.from({length: 24 * 60}, (_, m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
  let lapTenths = -1, lapText = '0:00.0';
  const lapString = seconds => {
    const t = Math.max(0, Math.floor(seconds * 10));
    if (t !== lapTenths) { lapTenths = t; lapText = Math.floor(t / 600) + ':' + String(Math.floor(t % 600 / 10)).padStart(2, '0') + '.' + t % 10; }
    return lapText;
  };
  let distKey = -1, distText = '', etaKey = -1, etaText = '', rangeKey = -1, rangeText = '';
  const distance = m => {
    const key = m >= 1000 ? Math.round(m / 100) : 10000 + Math.round(m / 10);
    if (key !== distKey) { distKey = key; distText = m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m'; }
    return distText;
  };

  // Each screen keeps its own schedule: the next due time steps by the period,
  // so the average rate holds whatever the frame rate.
  let dueDial = -Infinity, dueMap = -Infinity, dueCentre = -Infinity, lastFrame = -Infinity;
  // Uploads go out before the frame's first pass: in the middle of the main
  // picture one makes a phone's GPU finish what it has drawn so far.
  const sent = new WeakMap();
  let uploads = 0;
  function send({map, flush}) {
    if (!renderer) return;
    uploads++;
    if (sent.get(map) !== map.version) { renderer.initTexture(map); sent.set(map, map.version); }
    flush(renderer);
  }
  let hudDue = false, still = false;
  const due = (at, t, hz) => Math.max(at + 1000 / hz, t - 1000 / hz / 2);
  let clockEl = null, lastShown = '';
  let heat = 0, start = null, fuelUsed = 0, lastS = null, light = '', level = -1;
  // `outside`: seen over the seats from the chase camera. The dials alone, a few times a second.
  // `hold`: nothing drawn or sent in this frame (Tools/frame-turns.js). Returns whether something was sent.
  const update = (t, p, motor, outside = false, hold = false) => {
    const small = low(), rates = small ? LOW_RATES : RATES;
    const dt = Math.min(.25, Math.max(0, (t - lastFrame) / 1000 || 0));
    lastFrame = t;
    start ??= t;
    // Driving intensity for telemetry only. The car always has Sport artwork.
    // High revs, hard cornering or a slide build heat. A calm spell drains it.
    const lateralG = Math.abs(p.speed * (p.yawRate ?? 0)) / 9.81;
    const hard = (motor.load > .8 && motor.rpm > 4800) || lateralG > .65 || Math.abs(p.slip ?? 0) > .12;
    heat = Math.max(0, Math.min(2, heat + (hard ? dt : -dt * .4)));
    if (heat > 1.1) stats.sport = 1; else if (heat <= .05) stats.sport = 0;
    if (lastS != null) fuelUsed += Math.abs(p.s - lastS) * 9.5e-5;
    lastS = p.s;
    const name = scene?.userData?.daylight ?? 'dusk';
    if (name !== light) {
      light = name;
      const l = LEVEL[name] ?? 1;
      for (const m of ambient) m.emissiveIntensity = name === 'day' ? .55 : .95;
      if (l !== level) { level = stats.level = l; cluster.material.color.setScalar(l); centre.material.color.setScalar(l); }
    }
    const minute = (CLOCK[light] ?? CLOCK.dusk) + Math.floor((t - start) / 60000);
    const clock = HHMM[minute % HHMM.length];
    const fuel = Math.max(.05, .78 - fuelUsed / 52);
    const rk = Math.round(fuel * 52 / 9.5 * 100);
    if (rk !== rangeKey) { rangeKey = rk; rangeText = String(rk); }

    // After a change of tier the other pictures are made, and shown once they are ready.
    if (small === now.small) next = null; else if (!next) next = pictures(small);
    if (outside && !rates.outside) { still = true; stats.mode = mode; return false; }
    if (hold && !still) return false;
    const before = uploads;
    const fresh = !!next?.done;
    if (fresh) { show(next); still = true; }
    // Back in the seat after standing still: everything is current in the first frame.
    const spread = small && !still;
    if (still) { still = hudDue = false; dueDial = dueMap = dueCentre = -Infinity; }
    // Low: the head-up readout follows the dials by a frame, the centre screen waits for a free one.
    let busy = false;
    if (hudDue) { hudDue = false; if (hud.draw(dialState)) { busy = true; send(hud.view); } }
    if (t >= dueDial - .5 && !busy) {
      const t0 = performance.now();
      dueDial = due(dueDial, t, outside ? rates.outside : rates.cluster);
      if (!outside && t >= dueMap - .5) { dueMap = due(dueMap, t, rates.clusterMap); if (now.dial.drawMap(p)) stats.clusterMapDraws++; stats.clusterMap++; }
      const s = dialState;
      s.kmh = Math.round(Math.abs(p.speed) * 3.6);
      s.krpm = Math.max(0, Math.min(7.4, motor.rpm / 1000));
      if (small) s.krpm = Math.round(s.krpm * 20) / 20; // steps of 50 rpm, under a pixel there
      // The selector and temporary paddle mode are independent of Sport artwork.
      if (p.gear < 0 || (p.gear == null && p.speed < -.01)) { s.gear = 'R'; s.gearNo = ''; }
      else {
        s.gear = p.manual ? 'M' : (p.selector ?? 'D');
        s.gearNo = NUMS[p.gear ?? (motor.gear + 1)] ?? '';
      }
      s.sport = 1;
      // Shift light (feel lane): manual and paddle driving only, flashing at 8 Hz on the cut.
      s.shift = p.shiftLights || 0; s.limiter = !!p.limiter && s.shift > 0; s.flash = (t / 62.5 | 0) % 2 === 0;
      // The trial's clock (penalties included, Tools/trial.js) to the tenth,
      // so the cluster and the HUD agree; the drive's raw clock without it.
      clockEl ??= document.getElementById('trial-clock');
      const shown = clockEl?.textContent;
      if (shown && /^\d+:\d\d\.\d{3}$/.test(shown)) { if (shown !== lastShown) { lastShown = shown; s.lap = shown.slice(0, -2); } }
      else s.lap = lapString(drive?.clock ?? 0);
      s.clock = clock; s.range = rangeText; s.outside = OUTSIDE[light] ?? OUTSIDE.dusk;
      s.fuel = fuel; s.coolant = Math.min(.5, .32 + (t - start) / 600000);
      if (now.dial.draw(s) !== false) { stats.clusterDraws++; busy = spread; if (!outside) send(now.cluster); }
      if (busy) hudDue = true;
      else if (hud.draw(s)) { busy = spread; if (!outside) send(hud.view); }
      stats.cluster++;
      stats.clusterMs += performance.now() - t0;
    }
    if ((!outside || fresh) && !busy && t >= dueCentre - .5) {
      const t0 = performance.now();
      dueCentre = due(dueCentre, t, rates.centre);
      const c = centreState;
      c.mode = mode; c.light = light; c.clock = clock;
      // Signal drops a bar under the cliffs past Kavouri and in the cuttings.
      c.bars = 3 + ((Math.floor(p.s / 700) % 3) !== 1 ? 1 : 0);
      const remaining = Math.max(0, finishS - p.s);
      c.distance = distance(remaining);
      const etaMin = minute + Math.ceil(remaining / Math.max(13.9, Math.abs(p.speed)) / 60);
      if (etaMin !== etaKey) { etaKey = etaMin; etaText = HHMM[etaMin % HHMM.length]; }
      c.eta = etaText;
      let at = ((t - start) / 1000 + 37) % PLAYLIST, k = 0;
      while (at > TRACKS[k].length) { at -= TRACKS[k].length; k++; }
      c.track = k; c.progress = at / TRACKS[k].length;
      c.range = rangeText; c.outside = OUTSIDE[light] ?? OUTSIDE.dusk;
      // Made-up limits: 50 through Vouliagmeni and Varkiza, 70 on the open coast.
      c.limit = p.s < 1600 || p.s > 9600 ? 50 : 70;
      if (now.display.draw(c, p)) { stats.centreUploads++; send(now.centre); }
      stats.centre++;
      stats.centreMs += performance.now() - t0;
    }
    stats.mode = mode;
    return uploads !== before;
  };
  // How long the next screen has waited, in its own periods (1: due). Low and Potato only.
  update.waited = t => still ? Infinity : Math.max(1 + (t - dueDial)*LOW_RATES.cluster/1000, 1 + (t - dueCentre)*LOW_RATES.centre/1000, hudDue ? 1 + (t - lastFrame)*LOW_RATES.cluster/1000 : 0);
  update.stats = stats;
  update.state = {dial: dialState, centre: centreState};
  const views = pick => ({hud: pick(hud.view), cluster: pick(now.cluster), centre: pick(now.centre)});
  Object.defineProperties(update, {
    regions: {get: () => now.display.stats},
    canvases: {get: () => views(v => v.canvas)},
    textures: {get: () => views(v => v.map)},
    ready: {get: () => (next ?? now).ready},
  });
  update.setMode = m => { mode = ((m % PAGES.length) + PAGES.length) % PAGES.length; };
  update.pages = PAGES;
  if (typeof location !== 'undefined' && /debug|screens/.test(location.hash)) globalThis.__screens = update;
  return update;
}
const PLAYLIST = TRACKS.reduce((a, k) => a + k.length, 0);
const NUMS = Array.from({length: 10}, (_, i) => String(i));
