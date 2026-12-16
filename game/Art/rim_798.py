"""18-inch 798 M double spoke, with a recessed web between each pair."""

from math import pi, sqrt


# Millimetres along a pair's centreline. From the split outwards each
# half has a throat, a folded cheek, the diamond cut and a cast return.
# The cut steps away from the throat just before the window opens.
# run   throat  fold  cut in  cut out  return  depth
PROFILE = [
    (34,   2.5,  3.5,   5,     10,     14,    -21),
    (42,   4,    5,     7,     13,     16,    -15),
    (54,   5.2,  6.5,   8.5,   15,     18,    -10),
    (67,   5.6,  7.2,   9.5,   20,     26,     -6),
    (82,   6,    8,    10.5,   25,     32,     -2),
    (102,  6.6,  9,    12,     29,     36,      3),
    (107,  6.8,  9.5,  13,     30,     36.5,    4),
    (114,  7,   11,    20,     31,     37.5,    5),
    (119,  9,   11.5,  20.5,   32,     38,      6),
    (151,  9.4, 12,    22.5,   36,     42,      8),
    (163,  9.6, 14,    23,     38,     43.5,    8.3),
    (184, 10,   16,    18.5,   41,     46,      8),
    (213, 10.6, 15,    18.5,   45,     50,      6),
    (227, 11,   15.5,  19,     47,     53,      4.5),
    (242, 15,   16.5,  20,     49,     56,      2),
]


def flange(w, p, low):
    # A thin bright perimeter overhangs the painted ledge in each bay.
    n = 40 if low else 100
    w.lathe(p, w.paint, [(238, -18), (245, 1)], n)
    rim = [(245, 1), (239, 2.7)] if low else [(245, 1), (244, 2.6), (239, 2.7)]
    w.lathe(p, w.cut, rim, n)
    step = [(239, 2.7), (224, -8), (219, -32), (207.6, -47)] if low else [
        (239, 2.7), (237, 1.6), (233, -4), (225, -6.5), (221, -10),
        (220, -15), (219, -35), (207.6, -47)]
    w.lathe(p, w.paint, step, n)
    if not low:
        a = w.phase + pi/5
        p.tube(w.satin, [w.point(a, r, d) for r, d in [(222, -23), (211, -17), (206, -13)]],
               [.006, .005, .004], 8)


def build(w, low):
    p = w.Part()
    flange(w, p, low)
    profile = [PROFILE[i] for i in (0, 2, 4, 6, 7, 8, 10, 11, 14)] if low else PROFILE

    for i in range(5):
        a = w.phase + i*w.TAU/5

        def vertex(r, u, d):
            # Sink all corners of the spoke end into the circular cut.
            return w.point(a, min(r, sqrt(242**2-u**2)), d, u)

        # The dark channel is solid until it rolls under at 114 mm.
        web = []
        for r, throat, _, _, _, _, d in profile:
            if r > 114:
                break
            h = max(-23, d-13)
            web.append([vertex(r, -throat, h), vertex(r, 0, h-1), vertex(r, throat, h)])
        web.append([vertex(114, u, -22) for u in (-7, 0, 7)])
        p.grid(w.satin, web, rev=True)

        for sign in (-1, 1):
            rows = []
            for r, throat, fold, inner, outer, width, d in profile:
                back = max(-31, min(-22, d-17))
                if low:
                    section = [(throat, back), (throat, max(-23, d-13)),
                               (inner, d), (outer, d), (width, back)]
                else:
                    section = [
                        (throat, back), (throat, max(-23, d-13)),
                        (fold, d-5.5), (inner-1, d-1.3), (inner, d),
                        ((inner+outer)/2, d+.35), (outer, d),
                        (outer+1, d-1.1), (width-.8, d-7), (width, back+2),
                        (width-1, back)]
                rows.append([vertex(r, sign*u, h) for u, h in section])

            # Separate normals on the two creases frame the long highlight.
            bands = [(0, 2, w.paint), (2, 3, w.cut), (3, 4, w.paint)] if low else [
                (0, 2, w.paint), (2, 4, w.paint), (4, 6, w.cut),
                (6, 8, w.paint), (8, 10, w.paint)]
            for first, last, material in bands:
                p.grid(material, [row[first:last+1] for row in rows], rev=sign > 0)
            p.grid(w.paint, [[row[-1], row[0]] for row in rows], rev=sign > 0)
    return p
