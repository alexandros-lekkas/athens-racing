// The interface face, registered from bytes with the FontFace API (as
// clusterFont in Tools/screens.js does), so the page needs no change. CSS
// family name: "Tile Chakra" (Chakra Petch 500 600 700). Numerals use the
// existing Cluster face. Source and licence: chakra-face.js and LICENSING.md.
import chakra from './chakra-face.js';

export const TILE_FACES = {'Tile Chakra': chakra};

// Resolves once every face has loaded (or failed; failure falls back quietly).
export const tileFonts = (() => {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return Promise.resolve();
  const loads = [];
  for (const [family, weights] of Object.entries(TILE_FACES)) for (const [weight, b64] of Object.entries(weights)) {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const face = new FontFace(family, bytes, {weight, display: 'block'});
    document.fonts.add(face);
    loads.push(face.load().catch(() => {}));
  }
  return Promise.all(loads).then(() => {});
})();
export default tileFonts;
