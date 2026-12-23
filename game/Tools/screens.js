// The car's two screens, painted to canvases: the 10.25 inch instrument
// cluster (the angular "Operating System 7" layout) and the 10.25 inch centre
// display (CarPlay dashboard, CarPlay map, iDrive home, iDrive navigation).
// Layouts, sizes and colours are the measurements in docs/screens.md, as
// fractions of the screen. Static parts are SVG artwork (Tools/screen-art.js)
// rasterised once; live values are canvas calls. No image files.
//
// Each painter keeps static layers in offscreen canvases built once, and its
// per-update path draws with beginPath/lineTo and cached strings so a redraw
// allocates next to nothing (Tests/screens.mjs measures it).
import {minimap, finishFlag} from './minimap.js';
import local from './navigation.json' with {type:'json'};
import clusterFace from './fonts/cluster-face.js';
import * as A from './screen-art.js';

// The cluster's face: a narrow, squared technical grotesque (Saira Semi
// Condensed, renamed; see Tools/fonts/cluster-face.js and docs/screens.md for
// the choice). Registered from bytes, so it needs no change to the page.
const CF = '"Cluster Semi Condensed",' + '"Barlow Condensed",Inter,sans-serif';
export const clusterFont = (() => {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return Promise.resolve();
  return Promise.all(Object.entries(clusterFace).map(([weight, b64]) => {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const face = new FontFace('Cluster Semi Condensed', bytes, {weight});
    document.fonts.add(face);
    return face.load();
  })).catch(() => {});
})();

// At the driver's eye at 1920 × 1080: cluster 3.3 and centre display 4.4
// canvas pixels per screen pixel (docs/screens.md).
export const CLUSTER_SIZE = [1280, 480], CENTRE_SIZE = [1920, 720];
// Low and Potato: a phone shows them some 140 and 160 pixels wide.
export const LOW_CLUSTER_SIZE = [320, 120], LOW_CENTRE_SIZE = [480, 180];
const UI = 'Inter,system-ui,sans-serif', COND = '"Barlow Condensed",Inter,sans-serif';
const TAU = 2 * Math.PI, SIDES = [false, true];
const NUM = Array.from({length: 1000}, (_, i) => String(i));
const PAD2 = Array.from({length: 60}, (_, i) => String(i).padStart(2, '0'));

// `memory`: a canvas in ordinary memory, for pictures sent to the GPU as plain
// pixels (Low and Potato). What is drawn into one must be in memory as well.
export function surface(w, h, memory = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', memory ? {willReadFrequently: true} : undefined)];
}

// A finished layer in memory becomes plain pixels, or a browser may keep the
// drawing (an SVG with its filters) and draw it again at every copy.
function settle(canvas, memory) {
  if (memory) { const c = canvas.getContext('2d'), {width: w, height: h} = canvas; c.putImageData(c.getImageData(0, 0, w, h), 0, 0); }
  return canvas;
}

// Rounded polyline through `points` (px), corner radius per interior vertex,
// resampled every 2 px.
function rounded(points, radii) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1], [x, y] = points[i], [nx, ny] = points[i + 1];
    const a = Math.hypot(x - px, y - py), b = Math.hypot(nx - x, ny - y);
    const r = Math.min(radii[i - 1], a / 2, b / 2);
    const ax = x + (px - x) * r / a, ay = y + (py - y) * r / a, bx = x + (nx - x) * r / b, by = y + (ny - y) * r / b;
    for (let k = 0; k <= 16; k++) {
      const t = k / 16, u = 1 - t;
      out.push([u * u * ax + 2 * u * t * x + t * t * bx, u * u * ay + 2 * u * t * y + t * t * by]);
    }
  }
  out.push(points.at(-1));
  const res = [out[0]];
  for (let i = 1; i < out.length; i++) {
    const [x0, y0] = out[i - 1], [x1, y1] = out[i];
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2);
    for (let k = 1; k <= n; k++) res.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n]);
  }
  return res;
}

// Arc-length track with unit normals pointing into the gauge.
function track(samples) {
  const n = samples.length, xs = new Float32Array(n), ys = new Float32Array(n);
  const nx = new Float32Array(n), ny = new Float32Array(n), s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    xs[i] = samples[i][0]; ys[i] = samples[i][1];
    if (i) s[i] = s[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3);
    const tx = xs[b] - xs[a], ty = ys[b] - ys[a], l = Math.hypot(tx, ty) || 1;
    nx[i] = -ty / l; ny[i] = tx / l;
  }
  const out = new Float32Array(4);
  // Point at arc length u, offset d along the inward normal: out = [x, y, nx, ny].
  function at(u, d = 0) {
    u = Math.max(0, Math.min(s[n - 1], u));
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] <= u) lo = m; else hi = m; }
    const t = (u - s[lo]) / Math.max(1e-6, s[hi] - s[lo]);
    const qx = nx[lo] + (nx[hi] - nx[lo]) * t, qy = ny[lo] + (ny[hi] - ny[lo]) * t;
    out[0] = xs[lo] + (xs[hi] - xs[lo]) * t + qx * d;
    out[1] = ys[lo] + (ys[hi] - ys[lo]) * t + qy * d;
    out[2] = qx; out[3] = qy;
    return out;
  }
  function nearest(x, y) {
    let best = Infinity, u = 0;
    for (let i = 0; i < n; i++) {
      const d = (xs[i] - x) ** 2 + (ys[i] - y) ** 2;
      if (d < best) { best = d; u = s[i]; }
    }
    return u;
  }
  // Trace from u0 to u1 at offset d into the current path (no allocation).
  function trace(g, u0, u1, d, move = true) {
    const step = u1 >= u0 ? 5 : -5;
    at(u0, d); move ? g.moveTo(out[0], out[1]) : g.lineTo(out[0], out[1]);
    for (let u = u0 + step; step > 0 ? u < u1 : u > u1; u += step) { at(u, d); g.lineTo(out[0], out[1]); }
    at(u1, d); g.lineTo(out[0], out[1]);
  }
  return {at, nearest, trace, total: s[n - 1], out};
}

function lerpTable(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys.at(-1);
}

function roundRect(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

// Tabular figures by construction: every digit sits centred in a cell as
// wide as the widest digit of the font, so readouts never shift as they
// change. Other characters keep their own advance. Baselines and starts are
// rounded to whole pixels.
const CELLS = new Map();
function cellsOf(c, font) {
  let k = CELLS.get(font);
  if (!k) {
    c.font = font; let d = 0;
    for (let i = 0; i < 10; i++) d = Math.max(d, c.measureText(NUM[i]).width);
    k = {digit: d, other: {}};
    CELLS.set(font, k);
  }
  return k;
}
function advance(c, k, ch) {
  return ch >= '0' && ch <= '9' ? k.digit : (k.other[ch] ??= c.measureText(ch).width);
}
export function tabular(c, str, x, y, font, color, align = 'left', outline = false) {
  const k = cellsOf(c, font);
  c.font = font; c.fillStyle = color; c.textAlign = 'center';
  let w = 0;
  for (let i = 0; i < str.length; i++) w += advance(c, k, str.charAt(i));
  let cx = Math.round(align === 'right' ? x - w : align === 'center' ? x - w / 2 : x);
  y = Math.round(y);
  for (let i = 0; i < str.length; i++) {
    const ch = str.charAt(i), a = advance(c, k, ch);
    if (outline) c.strokeText(ch, cx + a / 2, y);
    c.fillText(ch, cx + a / 2, y); cx += a;
  }
  return w;
}

// ---------------------------------------------------------------- cluster
// Mode colours: [lit band outer, lit band core, lit band inner, dim band, needle, glow]
const MODES = {
  comfort: {name: 'COMFORT', edge: '#ff7a1c', core: '#e04a00', deep: '#5a1600', dim: '#2a1509', needle: '#ff7f22', glow: '255,96,16', plate: '#282c40'},
  sport: {name: 'SPORT', edge: '#ff2a3a', core: '#d0001c', deep: '#4a0008', dim: '#6e0c17', needle: '#ffffff', glow: '255,24,40', plate: '#363c55'},
};

// Flat [west, north] pairs use the same station indices as Course.json.
function routeBounds(course) {
  const offset = s => 2 * Math.round(s / (course.step ?? 2));
  return [offset(course.start), offset(course.finish)];
}

// Laid out in the full size's pixels; a smaller canvas (1/2, 1/4) gets the same picture scaled.
export function clusterPainter(canvas, {course, routeXY, memory = false, dirty: upload = () => {}}) {
  const [routeStart, finish] = routeBounds(course);
  const [W, H] = CLUSTER_SIZE, g = canvas.getContext('2d');
  const k = canvas.width / W, dot = 1 / k; // canvas pixels per unit, units per canvas pixel
  g.scale(k, k);
  const layerSurface = () => { const s = surface(W * k, H * k, memory); s[1].scale(k, k); return s; };
  const F = (x, y) => [x * W, y * H];
  // Outer frame of the speedometer, from the base line round to the top end.
  // The tachometer is its mirror image.
  const frame = track(rounded([F(.372, .893), F(.150, .893), F(.046, .50), F(.170, .135), F(.368, .048)],
    [.12 * H, .42 * H, .17 * H]));
  // Numeral centres, measured on the reference (left gauge; right = 1 - x).
  const LABELS = [[.212, .832], [.150, .786], [.117, .637], [.084, .48], [.128, .312], [.197, .192], [.285, .142], [.364, .124]];
  const labelU = LABELS.map(([x, y]) => frame.nearest(x * W, y * H));
  // Numerals sit at one inset from the frame all round, clear of the band.
  const INSET = .124 * H;
  const LP = labelU.map(u => { const q = frame.at(u, INSET); return [q[0] / W, q[1] / H]; });
  const SPEEDS = [0, 20, 40, 60, 100, 140, 200, 260], REVS = [0, 1, 2, 3, 4, 5, 6, 7];
  const speedU = kmh => lerpTable(SPEEDS, labelU, kmh), revU = krpm => lerpTable(REVS, labelU, krpm);
  const BAND = .036 * H, BANDW = .052 * H;

  // Inner plate: a chevron parallel to the frame, with a fine grid. It starts
  // at the inner edge of the band.
  const plateEdge = rounded([F(.405, .872), F(.30, .872), F(.212, .52), F(.300, .205), F(.405, .165)], [.09 * H, .36 * H, .14 * H]);
  const fuel = track(rounded([F(.11, .9), F(.058, .9), F(.02, .665)], [.07 * H]));
  const FUELW = .03 * H;
  const MX = .29 * W, MY = .1 * H, MW = .42 * W, MH = .8 * H;

  // ---- the static artwork as SVG, generated from the same geometry
  const n1 = v => Math.round(v * 10) / 10;
  function path(t, u0, u1, d, move = true) {
    const step = u1 >= u0 ? 4 : -4;
    let out = '';
    t.at(u0, d); out += (move ? 'M' : 'L') + n1(t.out[0]) + ' ' + n1(t.out[1]);
    for (let u = u0 + step; step > 0 ? u < u1 : u > u1; u += step) { t.at(u, d); out += 'L' + n1(t.out[0]) + ' ' + n1(t.out[1]); }
    t.at(u1, d); return out + 'L' + n1(t.out[0]) + ' ' + n1(t.out[1]);
  }
  const MIRROR = `matrix(-1 0 0 1 ${W} 0)`;
  const side = (right, body) => right ? `<g transform="${MIRROR}">${body}</g>` : body;
  // Whole-pixel rule.
  const rule = (x0, x1, y, w = .004 * H, color = '#9c9c9c') => {
    const t = k < 1 ? Math.max(w, .6 * dot) : Math.max(1, Math.round(w)); // on a small canvas soft, or it falls between two rows
    return `<rect x="${Math.round(x0 * W)}" y="${Math.round(y * H - t / 2)}" width="${Math.round((x1 - x0) * W)}" height="${t}" fill="${color}"${k < 1 ? '' : ' shape-rendering="crispEdges"'}/>`;
  };
  // The model lettering's three colour bars: as tall as the capitals, on
  // whole pixels, centred, slanted with the lettering (drawn in canvas text).
  let cap = Math.round(.074 * H * .7);
  const barW = Math.max(3, Math.round(.0052 * W)), bars = 3 * barW + 2;
  function clusterSvg(key) {
    const m = MODES[key];
    const plateD = path(frame, 0, frame.total, BAND + BANDW / 2 - 1) + plateEdge.slice().reverse().map(([x, y]) => 'L' + n1(x) + ' ' + n1(y)).join('') + 'Z';
    const stripD = path(frame, labelU[0] - 4, frame.total, BAND);
    let ticks = '';
    for (let i = 0; i < 8; i++) for (const [f, len] of [[0, .045], [.5, .026], [.25, .014], [.75, .014]]) {
      if (i === 7 && f) continue;
      const u = labelU[i] + (labelU[Math.min(7, i + 1)] - labelU[i]) * f;
      frame.at(u, 0); ticks += 'M' + n1(frame.out[0]) + ' ' + n1(frame.out[1]);
      frame.at(u, len * H); ticks += 'L' + n1(frame.out[0]) + ' ' + n1(frame.out[1]);
    }
    let red = '';
    for (let k = 0; k < 4; k++) red += path(frame, revU(6.5 + k * .125) + 1, revU(6.5 + (k + 1) * .125) - 1, .012 * H);
    const wellD = path(fuel, 0, fuel.total, 0) + path(fuel, fuel.total, 0, -FUELW, false) + 'Z';
    const endD = (a, b) => path(fuel, a, b, -FUELW + .005 * H);
    const g6 = .016 * H;
    const defs = `
      <linearGradient id="plate" gradientUnits="userSpaceOnUse" x1="${.04 * W}" y1="0" x2="${.36 * W}" y2="0"><stop offset="0" stop-color="${m.plate}"/><stop offset="1" stop-color="#1d2338"/></linearGradient>
      <linearGradient id="plateTop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".05"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <pattern id="grid" patternUnits="userSpaceOnUse" width="${g6}" height="${g6}"><path d="M0 .5H${g6}M.5 0V${g6}" stroke="#fff" stroke-opacity=".045" stroke-width="1"/></pattern>
      <linearGradient id="well" gradientUnits="userSpaceOnUse" x1="0" y1="${.6 * H}" x2="0" y2="${.93 * H}"><stop offset="0" stop-color="#1c1c1e"/><stop offset="1" stop-color="#2c2c30"/></linearGradient>
      <linearGradient id="winH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-opacity="0"/><stop offset=".2" stop-opacity="1"/><stop offset=".8" stop-opacity="1"/><stop offset="1" stop-opacity="0"/></linearGradient>
      <linearGradient id="winV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".3" stop-color="#fff"/><stop offset=".88" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <mask id="winFade" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect x="${MX}" y="${MY}" width="${MW}" height="${MH}" fill="url(#winV)"/></mask>
      <mask id="window" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><rect x="${MX}" y="${MY}" width="${MW}" height="${MH}" fill="url(#winH)" mask="url(#winFade)"/></mask>
      <mask id="strip" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>
        ${[false, true].map(r => side(r, `<path d="${stripD}" fill="none" stroke="#000" stroke-width="${BANDW}" stroke-linejoin="round"/>`)).join('')}</mask>
      <linearGradient id="glassSheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".06"/><stop offset=".3" stop-color="#fff" stop-opacity=".012"/><stop offset=".31" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
    const body = `
      <g mask="url(#strip)">
        <rect width="${W}" height="${H}" fill="#14182a" mask="url(#window)"/>
        ${[false, true].map(r => side(r, `<path d="${plateD}" fill="url(#plate)"/><path d="${plateD}" fill="url(#grid)"/><path d="${plateD}" fill="url(#plateTop)"/>`)).join('')}
      </g>
      ${[false, true].map(r => side(r, `
        <path d="${path(frame, 0, frame.total, 0)}" fill="none" stroke="#f4f4f6" stroke-width="${.011 * H}" stroke-linejoin="round"/>
        <path d="${ticks}" stroke="#f4f4f6" stroke-width="${.0075 * H}"/>
        ${r ? `<path d="${red}" fill="none" stroke="#e8001e" stroke-width="${.016 * H}"/>` : ''}
        <path d="${wellD}" fill="url(#well)" stroke="#a5a5a5" stroke-width="${.0045 * H}"/>
        <path d="${endD(2, fuel.total * .14)}" fill="none" stroke="${r ? '#2f7cff' : '#e8001e'}" stroke-width="${.01 * H}"/>
        ${r ? `<path d="${endD(fuel.total * .86, fuel.total - 2)}" fill="none" stroke="#e8001e" stroke-width="${.01 * H}"/>` : ''}`)).join('')}
      ${rule(.205, .392, .582)}${rule(.205, .262, .582, .006 * H, '#e6e6e6')}
      ${rule(.608, .795, .582)}${rule(.738, .795, .582, .006 * H, '#e6e6e6')}
      ${rule(.372, .408, .893, .009 * H, '#f4f4f6')}${rule(.592, .628, .893, .009 * H, '#f4f4f6')}
      ${A.icon('fuel', .002 * W, .858 * H, .062 * H, '#d0d0d0')}
      <path d="M${.024 * W} ${.885 * H}L${.03 * W} ${.897 * H}L${.024 * W} ${.909 * H}z" fill="#d0d0d0"/>
      ${A.icon('coolant', .985 * W - .05 * H, .8 * H, .1 * H, '#d0d0d0', 1.3)}
      ${A.icon('fuel', .052 * W, .918 * H, .06 * H, '#d0d0d0')}
      <g transform="translate(${Math.round(.5 * W)} ${Math.round(.088 * H)}) skewX(-12.4)">
        ${['#3aa7e8', '#1d2f8c', '#e3262e'].map((c, i) => `<rect x="${-Math.round(bars / 2) + i * (barW + 1)}" y="${-cap}" width="${barW}" height="${cap}" fill="${c}"/>`).join('')}
      </g>
      <rect width="${W}" height="${H}" fill="url(#glassSheen)"/>`;
    return A.svg(W, H, W * k, H * k, body, defs);
  }

  // Type: light scale numerals, one size and weight all round both arcs; a
  // heavier readout; small regular units, kerned by the font.
  const px = f => Math.round(f * H);
  const T = {
    scale: `600 ${px(.078)}px ${CF}`, unit: `400 ${px(.054)}px ${CF}`, read: `600 ${px(.175)}px ${CF}`,
    gear: `600 ${px(.205)}px ${CF}`, gearNo: `600 ${px(.14)}px ${CF}`, mode: `600 ${px(.052)}px ${CF}`,
    lapLabel: `400 ${px(.052)}px ${CF}`, lap: `600 ${px(.09)}px ${CF}`, line: `400 ${px(.068)}px ${CF}`,
    lineUnit: `400 ${px(.052)}px ${CF}`, fuel: `400 ${px(.056)}px ${CF}`, mark: `600 ${px(.074)}px ${CF}`,
  };
  // Text over the artwork: units, fuel marks, model lettering. Rebuilt once
  // the face has loaded (it is registered from bytes and normally ready
  // first). Text stays in canvas calls: an SVG image cannot use page fonts.
  const [labels, lb] = layerSurface();
  function buildLabels() {
    lb.clearRect(0, 0, W, H);
    lb.textBaseline = 'alphabetic'; lb.fontKerning = 'normal';
    lb.font = T.unit; lb.fillStyle = '#bdbdbd'; lb.textAlign = 'left';
    lb.fillText('km/h', Math.round((LP[0][0] + .036) * W), Math.round((LP[0][1] + .018) * H));
    lb.textAlign = 'right'; lb.fillText('rpm', Math.round((1 - LP[0][0] - .026) * W), Math.round((LP[0][1] - .024) * H));
    lb.fillText('×1000', Math.round((1 - LP[0][0] - .026) * W), Math.round((LP[0][1] + .022) * H));
    lb.font = T.fuel; lb.fillStyle = '#e8e8e8'; lb.textAlign = 'center';
    lb.fillText('1', Math.round(.036 * W), Math.round(.632 * H)); lb.fillText('½', Math.round(.06 * W), Math.round(.79 * H)); lb.fillText('0', Math.round(.104 * W), Math.round(.87 * H));
    // Model lettering at the top centre: Z4, the colour bars (in the SVG),
    // M40i, slanted as one unit.
    lb.save(); lb.translate(Math.round(.5 * W), Math.round(.088 * H)); lb.transform(1, 0, -.22, 1, 0, 0);
    lb.font = T.mark; lb.fillStyle = '#f4f4f4'; lb.textAlign = 'right';
    cap = Math.round(lb.measureText('M').actualBoundingBoxAscent);
    const gap = Math.round(.004 * W);
    lb.fillText('Z4', -gap - Math.round(bars / 2), 0);
    lb.textAlign = 'left'; lb.fillText('M40i', Math.round(bars / 2) + gap, 0);
    lb.restore();
  }
  buildLabels();
  // Scale numerals: white in every light, as the owner's car shows them with
  // the lights on (4512).
  function numerals(c) {
    c.textBaseline = 'middle';
    LP.forEach(([x, y], i) => {
      tabular(c, NUM[SPEEDS[i]], x * W, y * H, T.scale, '#ffffff', 'center');
      tabular(c, NUM[REVS[i]], (1 - x) * W, y * H, T.scale, '#ffffff', 'center');
    });
    c.textBaseline = 'alphabetic';
  }

  // Centre: a heading-up street map in perspective, drawn to its own canvas
  // at a lower rate and composited under the gauges with soft edges.
  const [map, mg] = surface(Math.round(MW * k), Math.round(MH * k), memory);
  mg.scale(k, k);
  const mapW = map.width * dot, mapH = map.height * dot;
  const mapOrigin = [mapW / 2, mapH * .74];
  function drawMap(p) {
    const c = mg, cw = mapW, ch = mapH;
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#171d2c'; c.fillRect(0, 0, cw, ch);
    const cos = Math.cos(p.yaw), sin = Math.sin(p.yaw), k = H / 272, k1 = k;
    let flagX, flagY;
    function project(ways, color, width, endpoint = -1) {
      c.beginPath();
      for (let w = 0; w < ways.length; w++) {
        const pts = ways[w];
        let first = true;
        for (let i = 0; i < pts.length; i += 2) {
          const x = pts[i] - p.y, y = pts[i + 1] + p.x;
          const ahead = x * sin - y * cos;
          if (ahead < -120 || ahead > 900) { first = true; continue; }
          const scale = 1.25 * k / Math.max(.25, 1 + ahead * .0045);
          const u = mapOrigin[0] + (x * cos + y * sin) * scale, v = mapOrigin[1] - ahead * scale * .8;
          if (i === endpoint) { flagX = u; flagY = v; }
          if (first) { c.moveTo(u, v); first = false; } else c.lineTo(u, v);
        }
      }
      c.strokeStyle = color; c.lineWidth = width * k; c.lineJoin = 'round';
      c.lineCap = endpoint >= 0 ? 'butt' : 'round'; c.stroke();
    }
    // A ground grid every 40 m, anchored to the world, so the map reads as a
    // perspective plane even where the street data runs out.
    c.beginPath();
    const gx0 = Math.floor(p.y / 40) * 40, gy0 = Math.floor(-p.x / 40) * 40;
    for (let axis = 0; axis < 2; axis++) {
      for (let k = -12; k <= 12; k++) {
        let first = true;
        for (let j = -12; j <= 12; j++) {
          const wx = axis ? gx0 + k * 40 : gx0 + j * 40, wy = axis ? gy0 + j * 40 : gy0 + k * 40;
          const x = wx - p.y, y = wy + p.x, ahead = x * sin - y * cos;
          if (ahead < -120 || ahead > 520) { first = true; continue; }
          const scale = 1.25 * k1 / Math.max(.25, 1 + ahead * .0045);
          const u = mapOrigin[0] + (x * cos + y * sin) * scale, v = mapOrigin[1] - ahead * scale * .8;
          if (first) { c.moveTo(u, v); first = false; } else c.lineTo(u, v);
        }
      }
    }
    c.strokeStyle = '#33415a'; c.lineWidth = 1.2; c.stroke();
    project(local.shore, '#2c4a66', 2.5);
    project(local.street, '#3d4a5f', 3);
    project(local.avenue, '#52617a', 4.5);
    // Stations are 2 m apart: the kilometre around the car, not all 11 km.
    const near = Math.max(0, Math.round(p.s / 2) - 100) * 2;
    routeWindow[0] = routeXY.subarray(near, Math.min(routeXY.length, near + 1100));
    project(routeWindow, '#6f809c', 7);
    // Only the inner stripe ends at timing. Keep the run-off road visible.
    if (near >= routeStart && near + 1100 <= finish) {
      // Reuse the projected path anywhere the whole window is timed.
      c.strokeStyle = '#c3d2ea'; c.lineWidth = 2.2 * k; c.stroke();
    } else {
      const from = Math.max(routeStart, near);
      routeWindow[0] = routeXY.subarray(from, Math.min(finish + 2, near + 1100));
      project(routeWindow, '#c3d2ea', 2.2, finish - from);
    }
    if (flagX !== undefined) finishFlag(c, flagX, flagY, 4 * k);
    // Car marker: an orange arrow, as on the reference.
    c.save(); c.translate(mapOrigin[0], mapOrigin[1]); c.scale(k * .9, k * .9);
    c.beginPath(); c.moveTo(0, -14); c.lineTo(-11, 9); c.lineTo(0, 4); c.lineTo(11, 9); c.closePath();
    c.fillStyle = '#ff6a1a'; c.fill(); c.restore();
  }
  const routeWindow = [null];

  // One static layer per mode and light: the SVG artwork for the mode
  // (black glass with the map window and the band strip cut out, plates,
  // lines, gauges, marks), rasterised once at full size, with the text and
  // numerals on top. A redraw is the map, the band ribbons, this layer, the
  // needles and the live text.
  const art = {};
  const ready = clusterFont.then(() => {
    CELLS.clear(); buildLabels();
    return Promise.all(Object.keys(MODES).map(key => A.rasterise(clusterSvg(key), W * k, H * k, memory).then(c => { art[key] = c; })));
  });
  const layers = {};
  function layer(key) {
    if (layers[key]) return layers[key];
    const m = MODES[key];
    const [base, c] = layerSurface();
    c.drawImage(art[key], 0, 0, W, H);
    c.drawImage(labels, 0, 0, W, H);
    numerals(c);
    // Needle glow sprite.
    const [glow, s] = surface(128, 128, memory);
    const grad = s.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, `rgba(${m.glow},.38)`); grad.addColorStop(.45, `rgba(${m.glow},.10)`); grad.addColorStop(1, `rgba(${m.glow},0)`);
    s.fillStyle = grad; s.fillRect(0, 0, 128, 128);
    settle(base, memory); settle(glow, memory);
    return (layers[key] = {base, glow, m});
  }

  // The speed and rev bands share one track. Keep the unlit outline
  // and sample each edge once, leaving only the moving tip to interpolate.
  const start = labelU[0] - 4, outer = BAND - BANDW / 2;
  const dim = new Path2D();
  frame.trace(dim, start, frame.total, outer - 1.5);
  frame.trace(dim, frame.total, start, BAND + BANDW / 2 + 1.5, false);
  dim.closePath();
  function edge(d) {
    const points = [];
    for (let u = start; u < frame.total; u += 5) {
      const [x, y] = frame.at(u, d);
      // Keep straight runs shorter than the dirty margin. Changing the
      // endpoint can change antialiasing along the entire final segment.
      const a = points.at(-2), b = points.at(-1);
      if (a && u - a.u <= 45 && Math.abs((x - b.x) * (b.y - a.y) - (y - b.y) * (b.x - a.x)) < .001) points.pop();
      points.push({u, x, y});
    }
    return {d, points};
  }
  const outside = edge(outer), deep = edge(BAND + BANDW / 2 + 1.5);
  const core = edge(BAND + BANDW * .12), highlight = edge(BAND - BANDW * .26);
  function ribbon(u, inside, color) {
    g.beginPath();
    for (const p of outside.points) {
      if (p.u >= u) break;
      g.lineTo(p.x, p.y);
    }
    frame.at(u, outer); g.lineTo(frame.out[0], frame.out[1]);
    frame.at(u, inside.d); g.lineTo(frame.out[0], frame.out[1]);
    for (let i = inside.points.length - 1; i >= 0; i--) {
      const p = inside.points[i];
      if (p.u < u) g.lineTo(p.x, p.y);
    }
    g.closePath();
    g.fillStyle = color; g.fill();
  }
  function band(u, right, m, alpha) {
    g.save();
    if (right) { g.translate(W, 0); g.scale(-1, 1); }
    g.globalAlpha = alpha;
    g.fillStyle = m.dim; g.fill(dim);
    if (u > start + 1) {
      ribbon(u, deep, m.deep);
      ribbon(u, core, m.core);
      ribbon(u, highlight, m.edge);
    }
    g.restore();
  }
  function needle(u, right, layer, alpha) {
    g.save();
    if (right) { g.translate(W, 0); g.scale(-1, 1); }
    g.globalAlpha = alpha;
    const p = frame.at(u, BAND);
    g.drawImage(layer.glow, p[0] - .2 * H, p[1] - .2 * H, .4 * H, .4 * H);
    frame.at(u, -.012 * H); const x0 = frame.out[0], y0 = frame.out[1];
    frame.at(u, .26 * H);
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(frame.out[0], frame.out[1]);
    g.lineCap = 'round';
    g.strokeStyle = layer.m.needle; g.lineWidth = .016 * H; g.stroke();
    g.restore();
  }
  function level(t, right, color) {
    g.save();
    if (right) { g.translate(W, 0); g.scale(-1, 1); }
    g.beginPath(); fuel.trace(g, fuel.total * .02, fuel.total * Math.max(.03, t), -FUELW / 2);
    g.strokeStyle = color; g.lineWidth = FUELW * .55; g.lineCap = 'butt'; g.stroke();
    fuel.at(fuel.total * t, .004 * H); const x0 = fuel.out[0], y0 = fuel.out[1];
    fuel.at(fuel.total * t, -FUELW - .004 * H);
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(fuel.out[0], fuel.out[1]);
    g.strokeStyle = '#ff7a1c'; g.lineWidth = .009 * H; g.stroke();
    g.restore();
  }

  // Use the same integer bounds for the canvas and the GL update. Without
  // a clip even a distant, stationary ribbon edge can flicker as the rasterizer
  // tessellates a path with a moving endpoint.
  // Canvas clipping still submits every path and glyph. Track the union's
  // extent so a rev-only sweep can skip the opposite dial entirely.
  let minX, maxX, maxY;
  function dirty(x, y, w, h) {
    const l = Math.floor(x * k) * dot, t = Math.floor(y * k) * dot;
    const width = Math.ceil((x + w) * k) * dot - l, height = Math.ceil((y + h) * k) * dot - t;
    minX = Math.min(minX, l);
    maxX = Math.max(maxX, l + width);
    maxY = Math.max(maxY, t + height);
    g.rect(l, t, width, height);
    upload(l * k, t * k, width * k, height * k);
  }
  // Bound both tips, the glow and the swept ribbon. A large jump (reset,
  // downshift) can cross several bends, so invalidate the whole gauge then.
  function sweep(a, b, right) {
    if (Math.abs(a - b) > .2 * H) {
      dirty(right ? W * .54 : 0, 0, W * .46, H);
      return;
    }
    const [x, y] = frame.at(a, BAND), [u, v] = frame.at(b, BAND);
    const pad = .25 * H;
    dirty((right ? W - Math.max(x, u) : Math.min(x, u)) - pad, Math.min(y, v) - pad,
      Math.abs(u - x) + 2 * pad, Math.abs(v - y) + 2 * pad);
  }
  const prev = {};
  let mapChanged = false;
  function changes(s, su, ru, left, right) {
    if (prev.sport !== s.sport) {
      dirty(0, 0, W, H);
      return true;
    }
    let changed = mapChanged;
    if (mapChanged) dirty(MX - 2, MY - 2, MW + 4, MH + 4);
    if (prev.kmh !== s.kmh) {
      sweep(prev.su, su, false);
      dirty(.19 * W, .35 * H, .17 * W, .24 * H);
      changed = true;
    }
    if (prev.ru !== ru) { sweep(prev.ru, ru, true); changed = true; }
    if (prev.gear !== s.gear || prev.gearNo !== s.gearNo) {
      dirty(.69 * W, .33 * H, .15 * W, .26 * H);
      changed = true;
    }
    if (prev.lap !== s.lap) { dirty(.57 * W, .59 * H, .24 * W, .13 * H); changed = true; }
    if (prev.range !== s.range || prev.clock !== s.clock || prev.outside !== s.outside) {
      dirty(0, .89 * H, W, .11 * H);
      changed = true;
    }
    if (left !== prev.left) { dirty(0, .62 * H, .13 * W, .34 * H); changed = true; }
    if (right !== prev.right) { dirty(.87 * W, .62 * H, .13 * W, .34 * H); changed = true; }
    return changed;
  }
  let x, y, yaw, station;
  return {
    drawMap(p) {
      const index = Math.round(p.s / 2);
      if (x === p.x && y === p.y && yaw === p.yaw && station === index) return false;
      x = p.x; y = p.y; yaw = p.yaw; station = index;
      drawMap(p);
      mapChanged = true;
      return true;
    },
    ready, svg: (key = 'comfort') => clusterSvg(key),
    // s: {kmh, krpm, gear, gearNo, sport (0..1), lap, clock, range, outside, fuel, coolant}
    draw(s) {
      if (!art.comfort || !art.sport) return false;
      const su = speedU(s.kmh), ru = revU(s.krpm);
      // A tenth of a source texel on the slow auxiliary gauges. Keep the
      // actual speed and tachometer tracks at their full precision.
      const steps = fuel.total * 10;
      const left = Math.round(s.fuel * steps), right = Math.round(s.coolant * steps);
      g.beginPath();
      minX = W; maxX = maxY = 0;
      if (!changes(s, su, ru, left, right)) return false;
      Object.assign(prev, s, {su, ru, left, right});
      mapChanged = false;
      g.save(); g.clip();
      // Clear before clipping the rounded glass so fractional coverage at
      // the four corners cannot accumulate across successive redraws.
      g.clearRect(0, 0, W, H);
      g.beginPath(); g.roundRect(0, 0, W, H, .04 * H); g.clip();
      // Both tracks and their glow/needle stay within their own half.
      // Leave a margin at the centre and around text for antialiasing.
      const speedSide = minX < .51 * W, revSide = maxX > .49 * W;
      if (maxX > MX - 2 && minX < MX + MW + 2) g.drawImage(map, MX, MY, mapW, mapH);
      const b = s.sport, A = b < 1 ? layer('comfort') : null, B = b > 0 ? layer('sport') : null;
      for (const right of SIDES) {
        if (right ? !revSide : !speedSide) continue;
        const u = right ? ru : su;
        if (b < 1) band(u, right, A.m, 1);
        if (b > 0) band(u, right, B.m, b);
      }
      g.globalAlpha = 1;
      if (b < 1) g.drawImage(A.base, 0, 0, W, H);
      if (b > 0) { g.globalAlpha = b; g.drawImage(B.base, 0, 0, W, H); g.globalAlpha = 1; }
      if (minX < .15 * W) level(left / steps, false, '#6e6e73');
      if (maxX > .85 * W) level(right / steps, true, '#6e6e73');
      if (b < 1) {
        if (speedSide) needle(su, false, A, 1 - b);
        if (revSide) needle(ru, true, A, 1 - b);
      }
      if (b > 0) {
        if (speedSide) needle(su, false, B, b);
        if (revSide) needle(ru, true, B, b);
      }
      g.globalAlpha = 1;
      // Digital speed above the left separator, right-aligned so it never
      // jumps sideways; tabular figures.
      g.textBaseline = 'alphabetic';
      if (speedSide) {
        const kmh = Math.min(399, s.kmh), sx = .352 * W;
        tabular(g, NUM[kmh], sx, .555 * H, T.read, '#ffffff', 'right');
        g.font = T.unit; g.fillStyle = '#c4c4c4'; g.textAlign = 'left'; g.fillText('km/h', Math.round(sx + .007 * W), Math.round(.555 * H));
      }
      if (revSide) {
        // Gear letter and number, drive mode, above the right separator.
        tabular(g, s.gear, .772 * W, .558 * H, T.gear, '#ffffff', 'right');
        if (s.gearNo) tabular(g, s.gearNo, .776 * W, .558 * H, T.gearNo, '#ffffff', 'left');
        g.font = T.mode; g.fillStyle = b > .5 ? '#ffffff' : '#d8d8d8'; g.textAlign = 'left'; g.letterSpacing = '1px';
        g.fillText(b > .5 ? MODES.sport.name : MODES.comfort.name, Math.round(.612 * W), Math.round(.555 * H));
        g.letterSpacing = '0px';
        // Lap clock where the trip computer sits, under the gear line.
        g.font = T.lapLabel; g.fillStyle = '#9c9c9c'; g.fillText('LAP', Math.round(.612 * W), Math.round(.68 * H));
        tabular(g, s.lap, .795 * W, .69 * H, T.lap, '#f0f0f0', 'right');
      }
      if (maxY > .87 * H) {
        // Bottom line: range and clock at left, outside temperature at right.
        const rw = tabular(g, s.range, .085 * W, .975 * H, T.line, '#f2f2f2', 'left');
        g.font = T.lineUnit; g.fillStyle = '#bdbdbd'; g.textAlign = 'left'; g.fillText('km', Math.round(.091 * W + rw), Math.round(.975 * H));
        tabular(g, s.clock, .185 * W, .975 * H, T.line, '#f2f2f2', 'left');
        tabular(g, s.outside, .845 * W, .975 * H, T.line, '#f2f2f2', 'right');
        g.font = T.lineUnit; g.fillStyle = '#bdbdbd'; g.textAlign = 'left'; g.fillText('°C', Math.round(.85 * W), Math.round(.975 * H));
      }
      g.restore();
      return true;
    },
  };
}

// ---------------------------------------------------------------- centre
// The centre display is an exact 8:3 picture (1920 × 720 on the car, 10.25
// inch); the black glass around it belongs to the housing. Everything that
// matters stays inside a 3 % safe margin. Each page is SVG artwork
// (Tools/screen-art.js) rasterised once at full resolution; an update copies
// back the static art under a region that changed and draws the live content
// over it. Drawing uses logical units of 1152 × 432 scaled to the canvas.
export const SAFE = .03;
const LW = 1152, LH = 432;
const TRACKS = [
  {title: 'Salt Line', artist: 'Kavouri Static', album: 'Low Tide Radio', length: 222, hue: [24, 340]},
  {title: 'Lomvarda at Six', artist: 'The Varkiza Tapes', album: 'Coast Road', length: 198, hue: [200, 260]},
  {title: 'Thermal Wind', artist: 'Kavouri Static', album: 'Low Tide Radio', length: 241, hue: [40, 10]},
];
// Map palette, dark in every light as in the owner's car (4508): land and
// roads in blue-greys over a deeper sea, the route in blue.
const MAP = {land: '#1f2a38', land2: '#253243', scrub: '#20303a', water: '#0b1a30', shore: '#3d6694', block: '#2b3b50', street: '#4b5e79', streetCase: '#141d2a', avenue: '#7487a5', avenueCase: '#141d2a', road: '#90a2bd', route: '#3d9bff', glow: '#3d9bff40', label: '#c9d4e4', halo: '#0a1220'};
// Centre display pages, cycled by I.
export const PAGES = ['CarPlay dashboard', 'CarPlay map', 'iDrive home', 'iDrive navigation'];

export function centrePainter(canvas, {course, routeXY, memory = false, dirty = () => {}}) {
  const W = canvas.width, H = canvas.height, g = canvas.getContext('2d');
  const K = W / LW;
  const SX = Math.round(SAFE * LW), SY = Math.round(SAFE * LH);
  const stats = {full: 0, regions: 0, sidebar: 0, map: 0, dest: 0, play: 0, bar: 0, tiles: 0};
  const font = (weight, size, family = UI) => `${weight} ${Math.round(size * LH)}px ${family}`;

  // Map data in navigation metres (west, north): OpenStreetMap layers near
  // Vouliagmeni (see Tools/instruments.js), the route and the coastline.
  const layers = {};
  for (const [key, ways] of Object.entries(local)) {
    const path = new Path2D();
    for (const pts of ways) { path.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]); }
    layers[key] = path;
  }
  const [start, finish] = routeBounds(course);
  function roadPath(a, b) {
    const path = new Path2D();
    path.moveTo(routeXY[a], routeXY[a + 1]);
    for (let i = a + 2; i <= b; i += 2) path.lineTo(routeXY[i], routeXY[i + 1]);
    return path;
  }
  const road = roadPath(0, routeXY.length - 2), route = roadPath(start, finish);
  const sea = new Path2D(), coastLine = new Path2D();
  const coast = (course.mainland ?? []).map(([x, y]) => [y, -x]);
  if (coast.length > 1) {
    coast.forEach(([u, v], i) => { i ? sea.lineTo(u, v) : sea.moveTo(u, v); i ? coastLine.lineTo(u, v) : coastLine.moveTo(u, v); });
    const a = coast[0], b = coast.at(-1);
    sea.lineTo(b[0] + 6000, b[1] - 3000); sea.lineTo(a[0] + 6000, a[1] + 3000); sea.closePath();
  }
  const whole = {...layers, road, route, sea, coastLine};
  // A canvas in memory is drawn by the processor, where the whole coast costs
  // up to some 20 ms: it gets only what is within `reach` metres of the car, renewed
  // every 100 m.
  let near = null, nearU, nearV, nearReach;
  function nearby(u0, v0, reach) {
    if (near && reach === nearReach && Math.hypot(u0 - nearU, v0 - nearV) < 100) return near;
    nearU = u0; nearV = v0; nearReach = reach;
    const inside = (u, v) => Math.hypot(u - u0, v - v0) < reach + 120;
    const line = (n, at) => {
      const path = new Path2D();
      let last = null, on = false;
      for (let i = 0; i < n; i++) {
        const q = at(i), here = inside(q[0], q[1]);
        if (here && !on && last) path.moveTo(last[0], last[1]);
        if (here || on) path.lineTo(q[0], q[1]);
        on = here; last = q;
      }
      return path;
    };
    const along = (a, b) => line(Math.ceil((b - a) / 12) + 1, i => { const j = Math.min(b, a + 12 * i); // every 12 m, 3 pixels
      return [routeXY[j], routeXY[j + 1]]; });
    near = {road: along(0, routeXY.length - 2), route: along(start, finish), coastLine: line(coast.length, i => coast[i]), sea: new Path2D()};
    for (const [key, ways] of Object.entries(local)) {
      const path = near[key] = new Path2D();
      for (const pts of ways) {
        let any = false;
        for (let i = 0; i < pts.length && !any; i += 2) any = inside(pts[i], pts[i + 1]);
        if (any) for (let i = 0; i < pts.length; i += 2) i ? path.lineTo(pts[i], pts[i + 1]) : path.moveTo(pts[0], pts[1]);
      }
    }
    // The sea keeps its whole outline, coarse where it is out of sight.
    if (coast.length > 1) {
      const a = coast[0], b = coast.at(-1);
      coast.forEach((q, i) => { if (i % 16 === 0 || q === b || inside(q[0], q[1])) near.sea.lineTo(q[0], q[1]); });
      near.sea.lineTo(b[0] + 6000, b[1] - 3000); near.sea.lineTo(a[0] + 6000, a[1] + 3000); near.sea.closePath();
    }
    return near;
  }
  // Place names in Greek along the real course, inland of the road for the
  // towns and on the sea side for the beach.
  const place = (s, right) => {
    const P = course.points, i = Math.max(1, Math.min(P.length - 2, Math.round(s / 2)));
    const a = P[i - 1], b = P[i + 1], n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const rx = -(b[1] - a[1]) / n, ry = (b[0] - a[0]) / n, x = P[i][0] + right * rx, y = P[i][1] + right * ry;
    return [y, -x];
  };
  const PLACES = [['Βουλιαγμένη', place(course.start + 300, -380), 1], ['Βάρκιζα', place(course.finish - 1300, -240), 1], ['Λομβάρδα', place(course.finish, 160), 0]];
  // Whole-route overview from the game's own minimap (Tools/minimap.js).
  const overview = minimap(course);
  const [ovW, ovH] = overview.size;
  let overviewCanvas = overview.element.querySelector('canvas');
  if (memory) { const [c, o] = surface(ovW, ovH, true); o.drawImage(overviewCanvas, 0, 0); overviewCanvas = settle(c, true); }

  // ---- layout (logical units)
  const SB = 98, GAP = 13, TOP = SY, BOT = LH - SY, CH = BOT - TOP;
  const MAPX = SB + GAP, MAPR = Math.round(.6 * LW), RX = MAPR + GAP, RR = LW - SX;
  const SEARCH_H = 171, PLAY_Y = TOP + SEARCH_H + GAP, PLAY_H = BOT - PLAY_Y, R = 18;
  const HEAD = 65, IMENU = 86;
  const TX = IMENU + 24, TY = HEAD + 18, TW = 500, TH = BOT - TY;
  const MX2 = TX + TW + 22, MW2 = RR - MX2, HALF = (TH - 20) / 2;
  const LIST_Y = HEAD + 10, LIST_H = BOT - LIST_Y;
  const F = {
    clock: font(600, .052), net: font(600, .038), label: font(500, .048), search: font(400, .056),
    dest: font(600, .062), sub: font(400, .05), title: font(700, .062), artist: font(400, .054), eta: font(600, .058), big: font(600, .1),
    place: font(600, .042), placeSea: `italic 500 ${Math.round(.04 * LH)}px ${UI}`,
  };
  const IF = {title: font(400, .066), clock: font(300, .058), row: font(300, .064), value: font(300, .058), small: font(300, .05), menu: font(400, .034), big: font(200, .12), head: font(400, .046)};
  const LIST = [['Enter destination', '', 'search'], ['Lomvarda', '', 'flag'], ['Arrival', '', 'clock'], ['Route', '', 'route'], ['Stop route guidance', '', 'stop']];
  const MENU = [['MEDIA', 'note'], ['COM', 'com'], ['NAV', 'compass'], ['CAR', 'car'], ['APPS', 'apps']];

  // ---- the SVG pages
  const card = (x, y, w, h, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${R}" fill="url(#cpCard)" filter="url(#shadow)"/><rect x="${x + .5}" y="${y + .5}" width="${w - 1}" height="${h - 1}" rx="${R}" fill="none" stroke="#ffffff14"/>${extra}`;
  const sidebarArt = () => `<rect width="${SB}" height="${LH}" fill="url(#cpSide)"/><rect x="${SB - 1}" width="1" height="${LH}" fill="#ffffff12"/>
    ${A.appMarks(SX + (SB - SX - 50) / 2, SY + 100, 50, 22)}
    ${A.icon('grid', SX + (SB - SX) / 2 - 15, BOT - 34, 30, '#ffffff')}`;
  const sheen = `<rect width="${LW}" height="${LH}" fill="url(#sheen)"/>`;
  function pageSvg(page) {
    let body = '';
    if (page === 0) {
      const w = RR - RX, fx = RX + 16, fw = w - 32;
      body = `<rect width="${LW}" height="${LH}" fill="url(#cpBg)"/>${sidebarArt()}
        <rect x="${MAPX}" y="${TOP}" width="${MAPR - MAPX}" height="${CH}" rx="${R}" fill="#000" filter="url(#shadow)"/>
        ${card(RX, TOP, w, SEARCH_H, `<rect x="${fx}" y="${TOP + 16}" width="${fw}" height="50" rx="14" fill="url(#cpField)"/>${A.icon('search', fx + 14, TOP + 29, 24, '#a1a1a8', 2.2)}
          <rect x="${fx}" y="${TOP + 82}" width="${fw}" height="1" fill="#ffffff10"/>${A.icon('pin', fx + 6, TOP + 100, 30, '#ff453a')}`)}
        ${card(RX, PLAY_Y, w, PLAY_H, `<rect x="${RX + 16}" y="${PLAY_Y + 16}" width="88" height="88" rx="8" fill="#000"/>
          <rect x="${RX + 16}" y="${PLAY_Y + 128}" width="${w - 32}" height="4" rx="2" fill="#ffffff2a"/>
          ${A.icon('back', RX + w * .22 - 17, PLAY_Y + PLAY_H - 56, 34, '#fff')}${A.icon('play', RX + w * .5 - 19, PLAY_Y + PLAY_H - 58, 38, '#fff')}${A.icon('fwd', RX + w * .78 - 17, PLAY_Y + PLAY_H - 56, 34, '#fff')}`)}
        ${sheen}`;
    } else if (page === 1) {
      body = `<rect width="${LW}" height="${LH}" fill="url(#cpBg)"/>${sidebarArt()}`;
    } else {
      // iDrive: graphite, diagonal light panels, orange-red accents.
      body = `<rect width="${LW}" height="${LH}" fill="url(#idBg)"/>
        <path d="M${LW * .35} 0H${LW * .62}L${LW * .4} ${LH}H${LW * .13}z" fill="url(#idPanel)" opacity=".6"/>
        <path d="M${LW * .7} 0H${LW * .86}L${LW * .7} ${LH}H${LW * .54}z" fill="url(#idPanel)" opacity=".35"/>
        <rect x="${(page === 2 ? IMENU : 0) + 22}" y="${HEAD - 2}" width="${RR - (page === 2 ? IMENU : 0) - 22}" height="1" fill="#e8e8e8" opacity=".75"/>
        ${A.icon('speaker', RR - 168, SY + 14, 22, '#ffffff', 1.5)}${A.icon('phone', RR - 138, SY + 14, 22, '#ffffff', 1.5)}`;
      if (page === 2) {
        body += `<rect width="${IMENU}" height="${LH}" fill="url(#idMenu)"/><rect x="${IMENU - 1}" width="1" height="${LH}" fill="#ffffff14"/>
          ${MENU.map(([, ic], i) => A.icon(ic, SX + (IMENU - SX) / 2 - 15, SY + 22 + i * 78, 30, i === 2 ? '#ff5a2a' : '#e6e6e6', 1.6)).join('')}
          <rect x="${IMENU - 3}" y="${SY + 16 + 2 * 78}" width="2" height="64" fill="#ff4a1c"/>
          <path d="${A.chamfer(TX, TY, TW, TH, 16)}" fill="#0b0d10" stroke="#ffffff1c"/>
          ${[[MX2, TY, 'note'], [MX2, TY + HALF + 20, 'car']].map(([x, y, ic]) => `<path d="${A.chamfer(x, y, MW2, HALF, 14)}" fill="url(#idPanel)" stroke="#ffffff1a"/>
            <rect x="${x}" y="${y}" width="${MW2 - 14}" height="1" fill="#ffffff40"/><rect x="${x}" y="${y - 1}" width="70" height="3" fill="#ff4a1c"/>
            ${A.icon(ic, x + MW2 - 40, y + 12, 24, '#bdbdbd', 1.5)}`).join('')}
          <rect x="${MX2 + 16}" y="${TY + HALF - 22}" width="${MW2 * .58}" height="2" fill="#3a3a3a"/>`;
      } else {
        const rh = LIST_H / LIST.length;
        body += LIST.map((row, i) => {
          const y = LIST_Y + i * rh;
          return (i === 1 ? `<rect x="${SX}" y="${y}" width="${RR - SX}" height="${rh}" fill="url(#idSel)"/><rect x="${SX}" y="${y}" width="${RR - SX}" height="2" fill="#ff6a2a"/>`
            : i ? `<rect x="${SX}" y="${y}" width="${RR - SX}" height="1" fill="#ffffff30"/>` : '')
            + A.icon(row[2], SX + 14, y + rh / 2 - 13, 26, '#e8e8e8', 1.5);
        }).join('');
      }
      body += sheen;
    }
    return A.svg(LW, LH, W, H, body, A.centreDefs);
  }
  // Static text over the rasterised art.
  function pageText(c, page) {
    c.save(); c.scale(K, K); c.textBaseline = 'alphabetic';
    const t = (s, x, y, f, color, align = 'left') => { c.font = f; c.fillStyle = color; c.textAlign = align; c.fillText(s, x, y); };
    if (page === 0) {
      t('Search', RX + 64, TOP + 49, F.search, '#a1a1a8');
      t('Lomvarda', RX + 58, TOP + 118, F.dest, '#ffffff');
    } else if (page === 2) {
      MENU.forEach(([name], i) => t(name, SX + (IMENU - SX) / 2, SY + 70 + i * 78, IF.menu, i === 2 ? '#ff5a2a' : '#d0d0d0', 'center'));
      t('Home', IMENU + 22, SY + 40, IF.title, '#ff4a2a');
      t('Vehicle status', MX2 + 16, TY + HALF + 20 + 34, IF.head, '#ffffff');
    } else if (page === 3) {
      t('Navigation', 22, SY + 40, IF.title, '#ff4a2a');
      const rh = LIST_H / LIST.length;
      LIST.forEach(([label], i) => t(label, SX + 58, LIST_Y + i * rh + rh * .64, IF.row, '#ffffff'));
    }
    c.restore();
  }
  const pages = [], covers = [];
  const ready = Promise.all([
    ...PAGES.map((_, i) => A.rasterise(pageSvg(i), W, H, memory).then(c => { pageText(c.getContext('2d'), i); pages[i] = settle(c, memory); })),
    ...TRACKS.map((t, i) => A.rasterise(A.cover(t.hue[0], t.hue[1]), 256, 256, memory).then(c => { covers[i] = settle(c, memory); })),
  ]);

  // ---- helpers (no allocation on the update path)
  let page = 0;
  function text(s, x, y, f, color, align = 'left') { g.font = f; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); }
  // Copy the page's static art back under a region, then clip to it.
  function region(x, y, w, h) {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.drawImage(pages[page], x * K, y * K, w * K, h * K, x, y, w, h);
    // Include the antialiased edge of the fractional canvas clip.
    dirty(x * K - 1, y * K - 1, w * K + 2, h * K + 2);
    stats.regions++;
  }
  function roundClip(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); g.clip(); }
  function toScreen(u, v, p, cx, cy, s, cos, sin) {
    const dx = u - p.y, dy = v + p.x;
    TMP[0] = cx + s * (dx * cos + dy * sin); TMP[1] = cy + s * (-dx * sin + dy * cos);
    return TMP;
  }
  function localMap(p, x, y, w, h, scale, cx, cy, r) {
    g.save();
    roundClip(x, y, w, h, r);
    const pal = MAP;
    const bg = g.createLinearGradient(x, y, x + w, y + h);
    bg.addColorStop(0, pal.land2); bg.addColorStop(1, pal.land);
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    const px = x + w * cx, py = y + h * cy;
    const m = memory ? nearby(p.y, -p.x, Math.hypot(w * Math.max(cx, 1 - cx), h * Math.max(cy, 1 - cy)) / scale) : whole;
    g.save();
    g.translate(px, py); g.rotate(-p.yaw); g.scale(scale, scale); g.translate(-p.y, p.x);
    g.lineJoin = g.lineCap = 'round';
    g.fillStyle = pal.scrub; g.fill(m.scrub);
    g.fillStyle = pal.water; g.fill(m.sea); g.fill(m.water);
    g.strokeStyle = pal.shore; g.lineWidth = 1.6 / scale; g.stroke(m.coastLine);
    g.fillStyle = pal.block; g.fill(m.blocks); g.fill(m.parking);
    g.strokeStyle = pal.streetCase; g.lineWidth = 6 / scale; g.stroke(m.street);
    g.strokeStyle = pal.street; g.lineWidth = 3.4 / scale; g.stroke(m.street);
    g.strokeStyle = pal.avenueCase; g.lineWidth = 8 / scale; g.stroke(m.avenue);
    g.strokeStyle = pal.avenue; g.lineWidth = 5 / scale; g.stroke(m.avenue);
    // The coast road, then the route on it with a soft glow.
    g.strokeStyle = pal.streetCase; g.lineWidth = 9 / scale; g.stroke(m.road);
    g.strokeStyle = pal.road; g.lineWidth = 6.5 / scale; g.stroke(m.road);
    g.lineCap = 'butt';
    g.strokeStyle = pal.glow; g.lineWidth = 11 / scale; g.stroke(m.route);
    g.strokeStyle = pal.route; g.lineWidth = 4.5 / scale; g.stroke(m.route);
    g.restore();
    // Greek place names, upright.
    const cos = Math.cos(p.yaw), sin = Math.sin(p.yaw);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (let i = 0; i < PLACES.length; i++) {
      const [name, [u, v], town] = PLACES[i], q = toScreen(u, v, p, px, py, scale, cos, sin);
      if (q[0] < x + 70 || q[0] > x + w - 70 || q[1] < y + 18 || q[1] > y + h - 18) continue;
      // At iDrive Home's wider zoom, centre alignment puts the first
      // letters of Lomvarda under the position disc at the line.
      g.textAlign = page === 2 && !town ? 'left' : 'center';
      g.font = town ? F.place : F.placeSea;
      if (g.textAlign === 'left' && q[0] + g.measureText(name).width > x + w - 8) continue;
      g.strokeStyle = pal.halo; g.lineWidth = 4; g.strokeText(name, q[0], q[1]);
      g.fillStyle = town ? pal.label : '#7fb6ef'; g.fillText(name, q[0], q[1]);
    }
    g.textBaseline = 'alphabetic';
    const end = toScreen(routeXY[finish], routeXY[finish + 1], p, px, py, scale, cos, sin);
    finishFlag(g, end[0], end[1], 7);
    // Position marker: white ring, blue disc, heading arrow.
    const s = .05 * LH;
    g.fillStyle = '#00000060'; g.beginPath(); g.arc(px, py + 2, s * 1.2, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(px, py, s * 1.12, 0, TAU); g.fill();
    g.fillStyle = '#1a7cf2'; g.beginPath(); g.arc(px, py, s * .9, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(px, py - s * .58); g.lineTo(px + s * .42, py + s * .48); g.lineTo(px, py + s * .26); g.lineTo(px - s * .42, py + s * .48); g.closePath(); g.fill();
    g.restore();
  }
  function limitBadge(x, y, r, n) {
    g.fillStyle = '#00000050'; g.beginPath(); g.arc(x, y + 2, r, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.strokeStyle = '#e3001b'; g.lineWidth = r * .2; g.beginPath(); g.arc(x, y, r * .82, 0, TAU); g.stroke();
    g.textBaseline = 'middle'; text(NUM[n], x, y + r * .05, `700 ${Math.round(r * .9)}px ${UI}`, '#111111', 'center'); g.textBaseline = 'alphabetic';
  }
  function pill(label, cx, y, h, f) {
    g.font = f;
    const w = g.measureText(label).width + h;
    g.fillStyle = '#0c1424d8'; g.beginPath(); g.roundRect(cx - w / 2, y, w, h, h / 2); g.fill();
    g.strokeStyle = '#ffffff22'; g.lineWidth = 1; g.stroke();
    g.textBaseline = 'middle'; text(label, cx, y + h / 2 + 1, f, '#f2f4f8', 'center'); g.textBaseline = 'alphabetic';
  }
  function overviewMap(s, x, y, w, h, r) {
    g.save(); roundClip(x, y, w, h, r);
    g.fillStyle = '#121a26'; g.fillRect(x, y, w, h);
    const k = Math.min(w / ovW, h / ovH), ox = x + (w - ovW * k) / 2, oy = y + (h - ovH * k) / 2;
    g.drawImage(overviewCanvas, ox, oy, ovW * k, ovH * k);
    const q = overview.project(s.x, s.y), cx = ox + q[0] * k, cy = oy + q[1] * k;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, 6, 0, TAU); g.fill();
    g.fillStyle = '#ff5a2a'; g.beginPath(); g.arc(cx, cy, 4.2, 0, TAU); g.fill();
    g.restore();
  }
  function signal(x, y, n, color, u = 5) {
    for (let i = 0; i < 4; i++) { g.fillStyle = i < n ? color : '#ffffff40'; g.fillRect(x + i * u * 1.5, y - u - i * u * .75, u, u + i * u * .75); }
  }

  // ---- CarPlay regions
  function sidebar(s) {
    region(0, 0, SB, SY + 90);
    stats.sidebar++;
    const cx = SX + (SB - SX) / 2;
    text(s.clock, cx, SY + 34, F.clock, '#ffffff', 'center');
    signal(cx - 27, SY + 70, s.bars, '#ffffff');
    text('5G', cx + 18, SY + 70, F.net, '#ffffff', 'center');
    g.restore();
  }
  function mapTile(s, p) {
    const w = MAPR - MAPX;
    region(MAPX - 8, TOP - 6, w + 16, CH + 14); stats.map++;
    localMap(p, MAPX, TOP, w, CH, .62, .5, .78, R);
    pill(s.street, MAPX + w / 2, TOP + 16, 36, F.label);
    limitBadge(MAPR - 40, TOP + 42, 24, s.limit);
    g.restore();
  }
  function searchCard(s) {
    const x = RX, w = RR - RX;
    region(RX + 50, TOP + 125, w - 60, 40);
    stats.dest++;
    text('Arrival ' + s.eta, RX + 58, TOP + 152, F.sub, '#a1a1a8');
    g.restore();
    region(RR - 160, TOP + 92, 144, 34);
    text(s.distance, RR - 16, TOP + 118, F.dest, '#ffffff', 'right');
    g.restore();
  }
  function nowPlaying(s, barOnly) {
    const x = RX, y = PLAY_Y, w = RR - RX, t = TRACKS[s.track];
    const bx = x + 16, by = y + 128, bw = w - 32;
    if (barOnly) region(bx - 2, by - 3, bw + 4, 10);
    else {
      region(x + 12, y + 12, w - 24, 112);
      g.drawImage(covers[s.track], x + 16, y + 16, 88, 88);
      text(t.title, x + 122, y + 52, F.title, '#ffffff');
      text(t.artist, x + 122, y + 86, F.artist, '#b8b8bf');
      g.restore();
      region(bx - 2, by - 3, bw + 4, 10);
    }
    stats[barOnly ? 'bar' : 'play']++;
    g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(bx, by, Math.max(4, bw * s.progress), 4, 2); g.fill();
    g.restore();
  }

  // ---- iDrive regions
  function header(s, x0) {
    region(RR - 120, 0, 120 + SX, HEAD - 4);
    stats.sidebar++;
    text(s.clock, RR, SY + 38, IF.clock, '#ffffff', 'right');
    signal(RR - 106, SY + 34, s.bars, '#ffffff', 4);
    g.restore();
  }
  function idriveMedia(s, barOnly) {
    const t = TRACKS[s.track], x = MX2 + 16, y = TY, w = MW2 - 32, by = TY + HALF - 22, bw = MW2 * .58;
    if (barOnly) region(x - 2, by - 3, bw + 4, 8);
    else {
      region(x - 4, y + 4, w - 40, HALF - 30);
      text(t.title, x, y + 44, IF.row, '#ffffff');
      text(t.artist, x, y + 76, IF.small, '#b0b0b0');
      text(t.album, x, y + 102, IF.small, '#b0b0b0');
      g.drawImage(covers[s.track], x + w - 150, y + 40, 96, 96);
      g.restore();
      region(x - 2, by - 3, bw + 4, 8);
    }
    stats[barOnly ? 'bar' : 'play']++;
    g.fillStyle = '#ff4a1c'; g.fillRect(x, by, bw * s.progress, 2);
    g.restore();
  }
  function idriveVehicle(s) {
    const x = MX2 + 16, y = TY + HALF + 20;
    region(x - 4, y + 44, MW2 - 40, HALF - 48);
    stats.tiles++;
    text(s.range + ' km', x, y + 104, IF.big, '#ffffff');
    text('Range  ·  ' + s.outside + ' °C', x, y + 136, IF.small, '#b0b0b0');
    g.restore();
  }

  // ---- update
  const last = {mode: -1, light: '', clock: '', bars: -1, x: NaN, y: NaN, yaw: NaN, distance: '', eta: '', track: -1, bar: -1, limit: -1, range: '', street: ''};
  g.setTransform(K, 0, 0, K, 0, 0);
  return {
    stats, pages: PAGES, ready, art: {pages, covers, svg: pageSvg},
    // s: {mode 0..3, light, clock, bars, x, y, yaw, s, distance, eta, track, progress, range, outside, street, limit}
    draw(s, p) {
      if (pages.length < PAGES.length || pages.includes(undefined) || covers.length < TRACKS.length) return false;
      const full = s.mode !== last.mode || s.light !== last.light;
      if (full) {
        dirty(0, 0, W, H);
        stats.full++;
        page = s.mode;
        g.drawImage(pages[page], 0, 0, LW, LH);
        last.mode = s.mode; last.light = s.light;
        last.clock = ''; last.bars = -1; last.x = NaN; last.distance = ''; last.track = -1; last.bar = -1; last.limit = -1;
      }
      const street = s.street !== last.street;
      const moved = (page === 0 && street) || (page < 2 && s.limit !== last.limit) ||
        !(Math.abs(p.x - last.x) < .05 && Math.abs(p.y - last.y) < .05 && Math.abs(p.yaw - last.yaw) < .002);
      const side = s.clock !== last.clock || s.bars !== last.bars;
      const dest = s.distance !== last.distance || s.eta !== last.eta;
      const bar = Math.round(s.progress * 400);
      const song = s.track !== last.track, barMoved = bar !== last.bar;
      const vehicle = s.range !== last.range || s.outside !== last.outside;
      const regions = stats.regions;
      if (s.mode === 0) {
        if (side) sidebar(s);
        if (moved) mapTile(s, p);
        if (dest) searchCard(s);
        if (song) nowPlaying(s, false); else if (barMoved) nowPlaying(s, true);
      } else if (s.mode === 1) {
        // CarPlay map full screen: manoeuvre banner, arrival card, overview.
        if (side) sidebar(s);
        if (moved || dest) {
          const x0 = SB, w = LW - SB;
          region(x0, 0, w, LH); stats.map++;
          localMap(p, x0, 0, w, LH, .85, .6, .7, 0);
          const panel = (x, y, w2, h2) => { g.fillStyle = '#14151ae6'; g.beginPath(); g.roundRect(x, y, w2, h2, R); g.fill(); g.strokeStyle = '#ffffff18'; g.lineWidth = 1; g.stroke(); };
          panel(x0 + GAP, TOP, 330, 118);
          const cx = x0 + GAP + 44, cy = TOP + 59;
          finishFlag(g, cx - 14, cy + 32, 8);
          text(s.distance, x0 + GAP + 86, TOP + 58, F.big, '#ffffff');
          text('Λομβάρδα · Lomvarda', x0 + GAP + 86, TOP + 96, F.label, '#d1d1d6');
          panel(x0 + GAP, BOT - 60, 330, 60);
          text('Arrival ' + s.eta, x0 + GAP + 20, BOT - 21, F.eta, '#ffffff');
          limitBadge(RR - 30, TOP + 30, 25, s.limit);
          const ow = 300, oh = ow * ovH / ovW;
          overviewMap(p, RR - ow, BOT - oh, ow, oh, 14);
          g.restore();
        }
      } else if (s.mode === 2) {
        if (side) header(s);
        if (moved) {
          region(TX + 2, TY + 2, TW - 4, TH - 4); stats.map++;
          g.beginPath(); g.moveTo(TX, TY); g.lineTo(TX + TW - 16, TY); g.lineTo(TX + TW, TY + 16); g.lineTo(TX + TW, TY + TH); g.lineTo(TX + 16, TY + TH); g.lineTo(TX, TY + TH - 16); g.closePath(); g.clip();
          localMap(p, TX, TY, TW, TH, .3, .5, .62, 0);
          g.restore();
        }
        if (song) idriveMedia(s, false); else if (barMoved) idriveMedia(s, true);
        if (full || vehicle) idriveVehicle(s);
      } else {
        if (side) header(s);
        if (full || dest || street) {
          const rh = LIST_H / LIST.length;
          for (let i = 1; i < 4; i++) {
            region(RR - 300, LIST_Y + i * rh + 3, 300, rh - 6);
            const v = i === 1 ? s.distance : i === 2 ? s.eta : s.street;
            text(v, RR - 16, LIST_Y + i * rh + rh * .64, IF.value, '#d8d8d8', 'right');
            g.restore();
          }
          stats.dest++;
        }
      }
      if (moved) { last.x = p.x; last.y = p.y; last.yaw = p.yaw; last.limit = s.limit; }
      if (side) { last.clock = s.clock; last.bars = s.bars; }
      if (dest) { last.distance = s.distance; last.eta = s.eta; }
      last.track = s.track; last.bar = bar;
      last.street = s.street; last.range = s.range; last.outside = s.outside;
      return full || stats.regions !== regions;
    },
  };
}
const TMP = new Float32Array(2);
export {TRACKS};
