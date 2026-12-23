// Vector artwork for the car's screens: SVG authored here, rasterised once
// into canvases at the full texture resolution (Tools/screens.js draws the
// live values over it). Every icon is a path drawn for this game on a 24-unit
// grid; no icon or logo files. Text stays in canvas calls, where the page's
// fonts are available (an SVG image cannot reach document fonts).

// Rasterise an SVG string (viewBox in logical units) into a new canvas of
// w × h pixels. Resolves to the canvas. `memory`: see surface() in Tools/screens.js.
export function rasterise(svg, w, h, memory = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const img = new Image();
  img.width = w; img.height = h;
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  return img.decode().then(() => { c.getContext('2d', memory ? {willReadFrequently: true} : undefined).drawImage(img, 0, 0, w, h); return c; });
}

export const svg = (vw, vh, w, h, body, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${vw} ${vh}" shape-rendering="geometricPrecision"><defs>${defs}</defs>${body}</svg>`;

// Icon set: path data on a 24 × 24 grid, stroked (s) or filled (f).
export const ICON = {
  search: {s: 'M10.5 4a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13zM15.3 15.3L20.5 20.5'},
  pin: {f: 'M12 2.5c-3.9 0-7 3-7 6.9c0 5.1 7 12.1 7 12.1s7-7 7-12.1c0-3.9-3.1-6.9-7-6.9zm0 4.2a2.8 2.8 0 1 1 0 5.6a2.8 2.8 0 1 1 0-5.6z'},
  note: {f: 'M9 17.2V6.6l10-2.4v10.6a2.6 2.1 -15 1 1-1.6-1.9V8.1L10.6 9.8v8.6a2.6 2.1 -15 1 1-1.6-1.2z'},
  phone: {f: 'M6.6 3.4l2.6-.6l2 4.6l-1.9 1.4a11 11 0 0 0 5.9 5.9l1.4-1.9l4.6 2l-.6 2.6c-.3 1.2-1.4 2-2.6 1.9C10.4 18.8 5.2 13.6 4.7 6c-.1-1.2.7-2.3 1.9-2.6z'},
  car: {s: 'M3.5 15.5v-3.2l2.2-4.6c.3-.6.9-1 1.6-1h9.4c.7 0 1.3.4 1.6 1l2.2 4.6v3.2zM3.5 12.3h17M6.5 15.5v2.2M17.5 15.5v2.2', d: 'M7 13.9h.01M17 13.9h.01'},
  compass: {s: 'M12 2.8a9.2 9.2 0 1 1 0 18.4a9.2 9.2 0 1 1 0-18.4z', f: 'M12 6.2l3.1 9.6L12 13.6l-3.1 2.2z'},
  apps: {s: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z'},
  com: {s: 'M4 5.5h16v10.5H11l-5 3.5v-3.5H4z'},
  flag: {s: 'M6 21V4M6 4.5h11l-2.4 3.7L17 12H6'},
  clock: {s: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18zM12 7v5.3l3.4 2.1'},
  route: {s: 'M6 20c0-4 4-4 6-8s6-4 6-8M6 20h.01M18 4h.01', d: 'M6 20h.01M18 4h.01'},
  stop: {s: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18z', f: 'M8.6 8.6h6.8v6.8H8.6z'},
  back: {f: 'M11.5 6v12L3 12zM21 6v12l-8.5-6z'},
  play: {f: 'M7 4.5v15l12.5-7.5z'},
  fwd: {f: 'M12.5 6v12L21 12zM3 6v12l8.5-6z'},
  arrowUp: {f: 'M12 2.5l7 8h-4.6v11h-4.8v-11H5z'},
  speaker: {s: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11'},
  fuel: {f: 'M5 3.5h8v17H5zM6.6 5.2v4.6h4.8V5.2zM14 8.5l2.5 1.6v7.4a1 1 0 0 0 2 0V8l-2.2-2.6l1-1l2.6 3.1v10a2.6 2.6 0 0 1-5.2 0v-6.6L14 10.4z'},
  coolant: {s: 'M12 3v11M12 5.5h3M12 8.5h3M12 11.5h3M4 18.5c2-1.2 4 1.2 6 0s4 1.2 6 0s4 1.2 4 0M4 21.5c2-1.2 4 1.2 6 0s4 1.2 6 0s4 1.2 4 0', f: 'M12 13.3a2.4 2.4 0 1 1 0 4.8a2.4 2.4 0 1 1 0-4.8z'},
  grid: {f: 'M3 7h4v4H3zM8.7 7h4v4H8.7zM14.4 7h4v4h-4zM20.1 7h4v4h-4zM3 13h4v4H3zM8.7 13h4v4H8.7zM14.4 13h4v4h-4zM20.1 13h4v4h-4z'},
};
// An icon at (x, y) with size s (logical units), in colour c.
export function icon(name, x, y, s, c, w = 1.8) {
  const i = ICON[name], k = s / 24;
  let out = `<g transform="translate(${x} ${y}) scale(${k})">`;
  if (i.f) out += `<path d="${i.f}" fill="${c}"/>`;
  if (i.s) out += `<path d="${i.s}" fill="none" stroke="${c}" stroke-width="${w / k}" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (i.d) out += `<path d="${i.d}" fill="none" stroke="${c}" stroke-width="${2.6 / k}" stroke-linecap="round"/>`;
  return out + '</g>';
}

// App marks, suggested by shape and colour: a map, music, a phone.
export function appMarks(x, y, s, gap) {
  const r = s * .225;
  const tile = (i, id, body) => `<g transform="translate(${x} ${y + i * (s + gap)})"><rect width="${s}" height="${s}" rx="${r}" fill="url(#${id})"/>${body}<rect x=".5" y=".5" width="${s - 1}" height="${s - 1}" rx="${r}" fill="none" stroke="#ffffff22"/></g>`;
  const k = s / 24;
  return tile(0, 'appMap', `<clipPath id="mapClip"><rect width="${s}" height="${s}" rx="${r}"/></clipPath><g clip-path="url(#mapClip)">
      <path d="M0 0H${s * .58}L0 ${s * .52}z" fill="#7fd08a"/><path d="M${s} ${s * .5}V${s}H${s * .46}z" fill="#f6cf4a"/>
      <path d="M${s * .2} ${s}L${s * .72} 0" stroke="#fff" stroke-width="${s * .13}"/><path d="M${s * .2} ${s}L${s * .72} 0" stroke="#f0b33c" stroke-width="${s * .03}"/></g>
      <circle cx="${s * .42}" cy="${s * .58}" r="${s * .17}" fill="#1a7cf2" stroke="#fff" stroke-width="${s * .03}"/>
      <path d="M${s * .42} ${s * .46}l${s * .08} ${s * .19}l-${s * .08} -${s * .045}l-${s * .08} ${s * .045}z" fill="#fff"/>`)
    + tile(1, 'appMusic', `<g transform="scale(${k})"><path d="${ICON.note.f}" fill="#fff"/></g>`)
    + tile(2, 'appPhone', `<g transform="translate(${s * .17} ${s * .17}) scale(${k * .66})"><path d="${ICON.phone.f}" fill="#fff"/></g>`);
}
export const appDefs = `
  <linearGradient id="appMap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7f4ee"/><stop offset="1" stop-color="#e6e1d6"/></linearGradient>
  <linearGradient id="appMusic" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6680"/><stop offset="1" stop-color="#f0213f"/></linearGradient>
  <linearGradient id="appPhone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#63ef7c"/><stop offset="1" stop-color="#1cb944"/></linearGradient>`;

// Cover art for the made-up tracks: a sun over the sea, hills, in each
// track's two hues. Drawn in a 100 × 100 box.
export function cover(h0, h1) {
  return svg(100, 100, 256, 256, `
    <rect width="100" height="100" fill="url(#sky)"/>
    <circle cx="50" cy="60" r="21" fill="url(#sun)"/>
    <path d="M0 60C18 50 30 54 42 60H0z" fill="hsl(${h1},45%,18%)"/>
    <path d="M58 60c14-9 28-12 42-6v6z" fill="hsl(${h1},45%,14%)"/>
    <rect y="60" width="100" height="40" fill="url(#sea)"/>
    ${[0, 1, 2, 3, 4].map(k => `<rect x="${36 + k * 2.5}" y="${64 + k * 6}" width="${28 - k * 5}" height="1.6" rx=".8" fill="hsl(${h0},95%,75%)" opacity="${.7 - k * .1}"/>`).join('')}
    <rect width="100" height="100" fill="url(#grain)" opacity=".18"/>`,
  `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${h1},55%,16%)"/><stop offset=".6" stop-color="hsl(${h0},85%,58%)"/></linearGradient>
   <radialGradient id="sun"><stop offset="0" stop-color="hsl(${h0},100%,88%)"/><stop offset="1" stop-color="hsl(${h0},95%,66%)"/></radialGradient>
   <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${h1},50%,26%)"/><stop offset="1" stop-color="hsl(${h1},60%,9%)"/></linearGradient>
   <radialGradient id="grain" cx=".3" cy=".2" r=".9"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`);
}

// Shared definitions for the centre display's pages.
export const centreDefs = `
  <linearGradient id="cpBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#101114"/><stop offset="1" stop-color="#08080a"/></linearGradient>
  <linearGradient id="cpSide" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1d21"/><stop offset="1" stop-color="#121316"/></linearGradient>
  <linearGradient id="cpCard" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2e2f34"/><stop offset="1" stop-color="#232428"/></linearGradient>
  <linearGradient id="cpField" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3c3d43"/><stop offset="1" stop-color="#35363b"/></linearGradient>
  <linearGradient id="idBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d1f23"/><stop offset=".55" stop-color="#121316"/><stop offset="1" stop-color="#0a0a0c"/></linearGradient>
  <linearGradient id="idPanel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".075"/><stop offset=".6" stop-color="#ffffff" stop-opacity=".02"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
  <linearGradient id="idSel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7a1208"/><stop offset=".55" stop-color="#420905"/><stop offset="1" stop-color="#1a0402"/></linearGradient>
  <linearGradient id="idMenu" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1b1c20"/><stop offset="1" stop-color="#141518"/></linearGradient>
  <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".07"/><stop offset=".35" stop-color="#ffffff" stop-opacity=".015"/><stop offset=".36" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
  <filter id="shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="#000" flood-opacity=".6"/></filter>
  ${appDefs}`;

// An angular BMW panel: a rectangle with the top-right and bottom-left
// corners cut at 45°.
export const chamfer = (x, y, w, h, c) => `M${x} ${y}H${x + w - c}L${x + w} ${y + c}V${y + h}H${x + c}L${x} ${y + h - c}z`;
