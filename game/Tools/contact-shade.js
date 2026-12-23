import * as T from 'three';
import {frameAt, location, CHUNK} from './road-kit.js';

// Contact shade along the road: the soft darkness where the kerb meets the
// asphalt and where a guard rail stands on its verge. Baked once from the
// road frames into flat strips with per-vertex strength, drawn as one blended
// mesh per stretch, so it costs no pass and no texture.
const GUTTER = [[.55, 0], [.2, .16], [.0, .5]];

export function contactShade(road) {
  const R = road.userData.courseRoad;
  if (!R?.frames?.length) return [];
  const {frames, mouths = [], bays = [], rails = [], urban = () => false} = R;
  const material = new T.MeshBasicMaterial({
    name: 'Contact shade', color: 0x000000, vertexColors: true, transparent: true,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5
  });
  const chunks = new Map();
  const chunk = s => {
    const k = Math.floor(s/2/CHUNK);
    if (!chunks.has(k)) chunks.set(k, {at: [], shade: [], index: []});
    return chunks.get(k);
  };
  // A ribbon between two stations: rows of [offset, height, strength].
  function ribbon(s, a, b, left, right) {
    const c = chunk(s), k = c.at.length/3, n = left.length;
    for (const [f, row] of [[a, left], [b, right]]) for (const [u, h, v] of row) {
      c.at.push(...location(f, u, h));
      c.shade.push(0, 0, 0, v);
    }
    for (let j = 0; j + 1 < n; j++) {
      const p = k + j, up = left[j + 1][0] > left[j][0];
      if (up) c.index.push(p, p + 1, p + n + 1, p, p + n + 1, p + n);
      else c.index.push(p, p + n + 1, p + 1, p, p + n, p + n + 1);
    }
  }
  const open = (s, side) => [...mouths, ...bays].some(m => m.side === side && s > (m.k0 ?? m.e0) - 1 && s < (m.k1 ?? m.e1) + 1);
  const last = frames.length - 1;
  for (let i = 0; i < last; i++) {
    const s = i*2, a = frames[i], b = frames[i + 1];
    // The hand-modelled opening stretch has its own road and kerbs.
    if (a.join > .02 || b.join > .02) continue;
    for (const side of [-1, 1]) {
      if (open(s + 1, side) || side < 0 && a.cape > 0) continue;
      const low = urban(s) ? 1 : .6;
      const row = f => GUTTER.map(([d, v]) => [side*(f.w - d), .009, v*low]);
      ribbon(s, a, b, row(a), row(b));
    }
  }
  // Under a rail the kerb top loses the sky the beam and its posts hide.
  for (const r of rails) {
    if (r.side !== 1) continue;
    for (let s = r.from + 4; s + 2 <= r.to - 4; s += 2) {
      if (frameAt(frames, s).join > .02) continue;
      const row = t => { const f = frameAt(frames, t), h = (urban(t) ? .105 : .035) + .006;
        return [f, [[f.w + .045, h, .12], [f.w + .3, h, .5], [f.w + .475, h, .42]]]; };
      const [a, l] = row(s), [b, q] = row(s + 2);
      ribbon(s, a, b, l, q);
    }
  }
  const meshes = [];
  for (const [k, c] of chunks) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(c.at, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(c.shade, 4));
    g.setIndex(c.index);
    const m = new T.Mesh(g, material);
    m.name = 'Contact shade ' + k*CHUNK*2;
    m.renderOrder = -2;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    road.add(m);
    meshes.push(m);
  }
  return meshes;
}
