"""Original summer tread. Run via wheels.py in Blender (bundled NumPy).

The mould is unrolled in millimetres. U runs along the circumference,
V across the crown and down both sidewalls. Repeat three times per turn.
"""
import gzip
from math import pi
from pathlib import Path
import numpy as np

LENGTH = 700
# Channel centre and mouth width on a nominal 255 section, inboard first.
CHANNELS = [(-73, 8), (-27, 11), (21, 10), (64, 7)]


def casing(w, part, bead, radius, width, mid):
    # Third coordinate is distance on the unrolled mould. Keep the shoulder
    # slots the same length on both diameters and stretch the sidewall band.
    def side(sign):
        edge = mid + sign*width/2
        return [(bead+9, mid*2 if sign < 0 else -4, 199*sign),
                (bead+19, edge-sign*10, 193*sign),
                (bead+24, edge-sign, 186*sign),
                (bead+26, edge-sign, 184*sign),
                (bead+29, edge-sign*3, 181*sign),
                ((bead+radius)/2+2, edge, 162*sign),
                (radius-30, edge-sign, 146*sign),
                (radius-19, edge-sign*3, 135*sign),
                (radius-11, edge-sign*7, 126*sign),
                (radius-5, edge-sign*13, 117*sign),
                (radius-2, edge-sign*23, 105*sign)]

    rows = side(-1)
    # Keep the banks separate from the channel walls so their normals
    # don't pull the entire contact patch into four shiny ridges.
    cuts = []
    for centre, span in CHANNELS:
        cuts.extend([len(rows), len(rows)+3])
        for x, depth in [(-span/2, 0), (1.5-span/2, 6.5),
                         (span/2-1.5, 6.5), (span/2, 0)]:
            d = centre+x
            rows.append((radius-depth-(d/90)**2, mid+d*width/255, d))
    rows += side(1)[::-1]
    count = 80
    part.mould = {}
    for a, b in zip([0]+cuts, cuts+[len(rows)-1]):
        start = len(part.vertices)
        w.lathe(part, w.rubber, [(r, d) for r, d, _ in rows[a:b+1]], count)
        for i, (_, _, across) in enumerate(rows[a:b+1]):
            for j in range(count):
                part.mould[start+i*count+j] = (j/count, .5-across/400)


def unwrap(mesh, mould):
    # Blender's glTF exporter flips V. Split U only at the loop seam.
    uv = mesh.uv_layers.new().data
    for poly in mesh.polygons:
        if poly.vertices[0] not in mould:
            continue
        seam = mould[poly.vertices[0]][0] > .9
        for loop in poly.loop_indices:
            u, v = mould[mesh.loops[loop].vertex_index]
            uv[loop].uv = (3*(1 if seam and u == 0 else u), v)


# Hand-drawn strokes in an 8 x 12 cell, origin at the lower left.
LETTERS = {
    'A': '0,0 3,12 5,12 8,0|1,4 7,4',
    'B': '0,0 0,12 6,12 8,10 8,8 6,6 0,6|6,6 8,4 8,2 6,0 0,0',
    'D': '0,0 0,12 5,12 8,9 8,3 5,0 0,0',
    'E': '8,0 0,0 0,12 8,12|0,6 6,6',
    'G': '8,10 6,12 2,12 0,10 0,2 2,0 8,0 8,5 5,5',
    'I': '4,0 4,12', 'L': '0,12 0,0 8,0',
    'O': '2,0 0,2 0,10 2,12 6,12 8,10 8,2 6,0 2,0',
    'P': '0,0 0,12 6,12 8,10 8,7 6,5 0,5',
    'R': '0,0 0,12 6,12 8,10 8,7 6,5 0,5|4,5 8,0',
    'S': '8,12 2,12 0,10 0,8 2,6 6,6 8,4 8,2 6,0 0,0',
    'T': '0,12 8,12|4,12 4,0', 'U': '0,12 0,2 2,0 6,0 8,2 8,12',
}


def bake():
    cols, rows = 1024, 512
    x = (np.arange(cols)+.5)*LENGTH/cols
    y = ((np.arange(rows)[:, None]+.5)/rows-.5)*400
    clip = lambda t: np.clip(t, 0, 1)
    # Vary pitch and stagger left, centre and right cuts independently.
    pitch = np.array([31, 35, 32, 29, 36, 34, 30, 32, 36, 31,
                      34, 35, 30, 37, 34, 31, 34, 36, 32, 33, 34])
    starts = np.cumsum(np.r_[0, pitch])*LENGTH/pitch.sum()
    def slot(start, end, offset, sweep, bow, mouth, tip):
        t = clip((y-start)/(end-start))
        u = (x-offset-sweep*t-bow*t*(1-t)) % LENGTH
        distance = np.abs(np.interp(u, starts, np.arange(len(starts))))
        distance = np.abs(distance-np.round(distance))*LENGTH/len(pitch)
        radius = (mouth+(tip-mouth)*t)*.5
        return clip((radius+.65-np.hypot(distance, y-start-t*(end-start)))/1.3)

    cuts = np.maximum.reduce([
        slot(67, 137, 0, 13, 22, 4.8, 2.2),
        slot(82, 130, 17, 9, 11, 1.65, .85),
        slot(-76, -133, 11, -8, -21, 5, 2.2),
        slot(-96, -122, 25, -6, -11, 1.7, .8),
        slot(-69, -40, 13, 13, 8, 4.2, 1.1),
        slot(-32, -49, 5, -8, 3, 1.7, .8),
        slot(-22, 9, 24, 21, 14, 3.8, 1.1),
        slot(61, 33, 6, -19, 12, 4, 1),
        slot(25, 40, 9, 8, 4, 1.2, .6)])
    channels = np.maximum.reduce([clip((span/2+.6-abs(y-d))/2.2) for d, span in CHANNELS])
    flank = abs(y)
    crown = clip((135-flank)/29)
    rings = sum(clip((width-abs(flank-d))/.85) for d, width in
                [(140, 1.3), (144, 1), (179, 1.4), (182, .95), (191, 1.1)])
    text = np.zeros((rows, cols))
    def stamp(word, left, top, scale, weight):
        for char in word:
            # Bound work to this letter.
            rect = np.ix_(np.where(abs(y[:, 0]-top)<30)[0],
                          np.where(abs(x-left)<26)[0])
            for path in LETTERS.get(char, '').split('|'):
                points = [(left+(a+.17*b)*scale, top+(12-b)*scale)
                          for a, b in (map(int, p.split(',')) for p in path.split())]
                for (a, b), (c, d) in zip(points, points[1:]):
                    u, v = x[rect[1]]-a, y[rect[0], 0]-b
                    dx, dy = c-a, d-b
                    t = clip((u*dx+v*dy)/(dx*dx+dy*dy))
                    relief = clip(weight+.55-np.hypot(u-t*dx, v-t*dy))
                    text[rect] = np.maximum(text[rect], relief)
            left += 12*scale

    stamp('SPORT GT', 27, 151, 1.7, 2.35)
    stamp('RADIAL', 243, 150, .92, 1.1)
    stamp('TUBELESS', 243, 166, .63, .85)
    stamp('OUTSIDE', 466, 155, 1.05, 1.35)
    # Raised hash marks in the gaps between legends.
    hashes = clip((11-abs(y-161))*.8)*clip((42-abs(x-610))*.5)
    hashes = hashes*clip(1.6-abs((x+.6*y)%5-2.5))
    height = -1.2*cuts + .42*rings + .63*text + .28*hashes
    dx = (np.roll(height, 1, axis=1)-np.roll(height, -1, axis=1))*(cols/(2*LENGTH))
    dy = -np.gradient(height, 400/rows, axis=0)
    # B is rubber reflectance in linear light, A is perceptual roughness.
    # Quantise the fine scuffing to keep the gzip block small.
    dust = np.sin(.45*y+np.sin(x*2*pi/LENGTH))*.023 + np.sin(2.1*y)*.018
    grain = np.random.RandomState(71).randn(rows, cols)
    albedo = (105+55*crown)*(1+dust+.038*grain)
    albedo *= (1-.85*channels)*(1-.78*cuts)*(1+.47*text+.16*rings+.11*hashes)
    rough = .62+.17*crown+.06*cuts+.08*channels-.09*text
    data = np.stack([128+120*dx, 128+120*dy, 6*np.round(albedo/6),
                     np.round(rough*255)], axis=-1)
    raw = np.clip(data, 0, 255).astype('uint8').tobytes()
    path = Path(__file__).resolve().parent.parent/'Generated'/'tyre.rgba.gz'
    with gzip.GzipFile(str(path), 'wb', mtime=0) as stream:
        stream.write(raw)
    print('Tyre atlas:', len(raw), 'bytes, gzip', path.stat().st_size)
