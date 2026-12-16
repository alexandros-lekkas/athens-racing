"""G29 19-inch 799 M. A turned rail runs from one bolt bay to the next."""

from math import asin, pi, sqrt

# Distances along a bolt axis, offsets to the edges of the diamond cut,
# face depth, offsets to the cast wings, back depth (mm). The inner wing
# continues under the dog-leg in the cut and folds away near the barrel.
RAIL = [
    (43.5, 18.6, 26.3, -12.5, 16.0, 29.8, -28),
    (46,   17.9, 27.2, -11.8, 15.0, 31.0, -29),
    (66,   18.8, 29.7,  -7.2, 13.0, 39.5, -30),
    (85,   19.8, 32.3,  -2.8,  5.0, 45.0, -26),
    (105,  20.6, 35.1,   1.8,  6.2, 46.5, -22),
    (108,  21.3, 35.5,   2.5,  6.4, 46.8, -22),
    (112,  27.8, 36.0,   3.4,  6.6, 47.1, -22),
    (114,  28.6, 36.2,   3.8,  6.7, 47.3, -22),
    (178,  33.7, 43.1,   6.3, 10.3, 53.0, -20),
    (208,  36.1, 46.6,   5.6, 31.0, 56.0, -22),
    (240,  39.0, 50.6,   4.1, 34.0, 59.5, -27),
    (243,  38.3, 51.0,   3.9, 33.3, 60.0, -27),
    (251,  34.4, 51.5,   3.5, 30.0, 60.5, -27),
]
# The last section follows the inside of the machined lip.
LIP = 251
TIP = asin(RAIL[-1][2] / LIP)
HALF = pi / 5


def rail(w, p, a, sign, low):
    # At the root, turn through the bisector to meet the neighbouring
    # rail. The same section is shared by the two halves of the elbow.
    elbow = [(39, -28), (40, -22), (41, -18), (44.5, -14.8),
             (45.7, -13.4), (52, -12.0), (53, -13.2), (54, -18),
             (55, -21), (54, -28)]
    rows = [[w.point(a + sign*HALF, r, d) for r, d in elbow]]
    for i, (r, lo, hi, d, wing, skirt, back) in enumerate(RAIL):
        if low and i in (0, 5, 7, 11):
            continue

        def vertex(u, h):
            run = sqrt(LIP**2 - u**2) if r == LIP else r
            return w.point(a, run, h, sign*u)

        rows.append([vertex(wing+1, back), vertex(wing, d-11),
                     vertex(wing + .16*(lo-wing), d-7),
                     vertex(lo-.9, d-1.1), vertex(lo, d), vertex(hi, d),
                     vertex(hi+1, d-1.2), vertex(hi + .8*(skirt-hi), d-9),
                     vertex(skirt, d-13), vertex(skirt-1, back)])

    # Split the normals at the land, the inner ridge and the underside.
    bands = [(0, 4), (4, 5), (5, 9)] if low else [
        (0, 2), (2, 4), (4, 5), (5, 8), (8, 9)]
    for first, last in bands:
        p.grid(w.cut if first == 4 else w.paint,
               [[row[first], row[last]] if low else row[first:last+1] for row in rows],
               rev=sign > 0)
    p.grid(w.paint, [[row[-1], row[0]] for row in rows], rev=sign > 0)


def flange(w, p, a, sign, low):
    # Half a bay. The first arc bridges the paired tips. A sunk black
    # slot cuts through the rolled edge before the longer outer arc.
    if low:
        arc = [(0, 0), (TIP/2, 0), (TIP, 0), (TIP+.04, 0),
               (.375, 0), (.5, 0), (HALF, 0)]
        profile = [(252, -14), (258, 3.5), (LIP, 3.5), (234, -14), (220.3, -47)]
        bands = [(0, 1), (1, 2), (2, 4)]
        cuts = (2, 3)
    else:
        arc = [(0, 0), (TIP/3, 0), (asin(RAIL[-1][1]/LIP), 0), (TIP, 0),
               (TIP+.007, 3.5), (TIP+.033, 3.5), (TIP+.04, 0)]
        arc += [(t, 0) for t in w.line(TIP+.04, HALF, 5)[1:]]
        profile = [(251, -14), (258, -3), (258, 2), (256, 3.5), (LIP, 3.5),
                   (249, 2.5), (243, -7), (234, -14), (233, -32), (230, -36), (220.3, -47)]
        bands = [(0, 2), (2, 4), (4, 7), (7, 10)]
        cuts = (3, 6)

    rows = [[w.point(a + sign*t, r, d-drop if d >= 2 else d) for t, drop in arc]
            for r, d in profile]
    for start, end in bands:
        if start == bands[1][0]:
            left, right = cuts
            for i, j, mat in [(0, left, w.cut), (left, right, w.paint), (right, len(arc)-1, w.cut)]:
                p.grid(mat, [row[i:j+1] for row in rows[start:end+1]], rev=sign < 0)
        else:
            p.grid(w.paint, rows[start:end+1], rev=sign < 0)


def pocket(w, p, a):
    # Tapered casting pad and the small recess behind the root corner.
    frames = []
    for r, s, u, v, depth in [(53, 84, 5.5, 12, -27), (54, 82, 5, 10, -14.5),
                              (56, 80, 3.5, 8, -16)]:
        frames.append([w.point(a, t, depth, h) for t, h in
                       [(r, -u), (s, -v), (s, v), (r, u)]])
    p.grid(w.paint, frames, loop=True, smooth=False)
    p.emit(w.ink, frames[-1], [(3, 2, 1, 0)])
    x, _, z = w.point(a, 58.5, 0)
    w.lathe(p, w.paint, [(5.3, -17), (4.7, -13.7), (4, -14.4)], 10, (x, z))
    w.circle(p, w.recess, (x, -.0145, z), 4.1, 10)


def build(w, low):
    p = w.Part()
    collar = [(87, -35), (83, -15), (68, -27)] if low else [
        (87, -35), (85, -17), (76, -15), (68, -27)]
    w.lathe(p, w.paint, collar, 25 if low else 50)
    for i in range(5):
        a = w.phase + 2*HALF*i
        if not low:
            pocket(w, p, a)
        for sign in (-1, 1):
            rail(w, p, a+HALF, sign, low)
            flange(w, p, a+HALF, sign, low)
    if not low:
        p.tube(w.satin, [w.point(pi/2, r, d) for r, d in [(235, -24), (224, -18), (219, -11)]],
               [.006, .005, .004], 8)
    return p
