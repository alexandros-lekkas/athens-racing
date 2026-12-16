"""19-inch 772 V-spoke. Five grooved stems, each splitting into two paddles."""

from math import pi, sin, sqrt


# True radius, tangential offsets of the two machined edges, face depth,
# and the outside edge of the cast return (mm). The last few stations
# turn the *outside* edge sharply towards the bolt to form the broad pad.
PROFILE = [
    (33,   1.3, 17.9, -19,   19.3),
    (36,   1.5, 19.1, -15,   21.1),
    (41,   1.8, 14.8, -13,   19.8),
    (49,   2.3, 13.2, -11,   17.5),
    (52,   3.1, 13.6, -10,   17.9),
    (53.2, 4.8, 13.9, -9.7,  18.3),
    (56,   5.6, 14.6, -9,    19.2),
    (58.8, 4.8, 15.1, -8.2,  20.5),
    (60,   3.1, 15.4, -7.9,  21.5),
    (70,   2.6, 17,   -5,    33),
    (79,   2.9, 18.3, -2.5,  46.4),
    (90,   3.3, 19.8,  0.6,  40),
    (103,  4.1, 21.6,  4,    35),
    (110,  5.5, 23.6,  5.6,  32),
    (116,  7.8, 26.2,  6.4,  33),
    (123, 10.9, 29,    6.8,  35),
    (188, 38.5, 55.4,  6.5,  61),
    (201, 43.8, 61,    6.1,  67),
    (209, 46.4, 65.7,  5.8,  73),
    (252, 252*sin(13*pi/180), 252*sin(23*pi/180), 4, 105),
]


def flange(w, p, low):
    # Align the turned perimeter to the cropped ends at 13 and 23 degrees.
    # A narrow bright rim overhangs a recessed ferric shelf in each window.
    sector = [0, 6.5, 13, 23, 29.5] if low else [
        0, 3.25, 6.5, 9.75, 13, 18, 23, 26.25, 29.5, 32.75]
    angles = [w.phase + (36*i+t)*pi/180 for i in range(10) for t in sector]

    def turn(material, section):
        p.grid(material, [[w.point(a, r, d) for a in angles] for r, d in section],
               loop=True)

    turn(w.paint, [(249, -16), (258, 1.8)])
    turn(w.cut, [(258, 1.8), (252, 4)] if low else [(258, 1.8), (256.7, 4), (252, 4)])
    if low:
        turn(w.paint, [(252, 4), (231, -10), (230, -30), (220.3, -47)])
    else:
        # Keep the shelf's normals separate from the steep return and
        # the shadow line at the bottom of the drop.
        turn(w.paint, [(252, 4), (249, 1.5), (246, -5)])
        turn(w.paint, [(246, -5), (232, -8)])
        turn(w.paint, [(232, -8), (230, -11), (230, -30)])
        turn(w.satin, [(230, -30), (227, -33)])
        turn(w.paint, [(227, -33), (223, -35), (220.3, -47)])
        a = w.phase + pi/5
        p.tube(w.satin, [w.point(a, r, d) for r, d in [(232, -24), (220, -17), (216, -13)]],
               [.006, .005, .004], 8)


def build(w, low):
    p = w.Part()
    flange(w, p, low)
    profile = [PROFILE[i] for i in (0, 1, 3, 8, 9, 10, 12, 14, 17, 19)] if low else PROFILE
    for i in range(5):
        a = w.phase + i*w.TAU/5
        for sign in (-1, 1):
            rows = []
            rear = []
            for r, lo, hi, d, heel in profile:
                def vertex(u, depth):
                    return w.point(a, sqrt(r*r-u*u), depth, sign*u)

                # The two halves share the groove floor until it rolls
                # underneath the Y. Five little sockets interrupt that seam.
                back = max(-31, min(-21, d-25))
                throat = max(0, lo-6) if r > 116 else 0
                floor = d-3 if r < 103 else {103: d-4, 110: d-9}.get(r, back)
                gap = 0 if low else {53.2: 2.8, 56: 4, 58.8: 2.8}.get(r, 0)
                inner = vertex(throat+gap, floor)
                outer = vertex(heel, back)
                rear.append([outer, vertex(throat, back)])
                if low:
                    rows.append([inner, vertex(lo, d), vertex(hi, d), outer])
                    continue

                # A sharp cut line, then a chamfer and a wider painted
                # cheek that wraps around the adjacent wheel bolt.
                crown = vertex(r*sin(pi/10), d) if r == 252 else vertex((lo+hi)/2, d+.23)
                rows.append([inner, vertex(lo-1, d-1.3), vertex(lo, d), crown,
                             vertex(hi, d), vertex(hi+1, d-1.3),
                             vertex(hi+.78*(heel-hi), d-8), outer])

            bands = [(0, 1, w.paint), (1, 2, w.cut), (2, 3, w.paint)] if low else [
                (0, 2, w.paint), (2, 4, w.cut), (4, 6, w.paint), (6, 7, w.paint)]
            for first, last, material in bands:
                p.grid(material, [row[first:last+1] for row in rows], rev=sign > 0)
            p.grid(w.paint, rear, rev=sign > 0)

            if not low:
                mouth = [row[0] for row in rows[4:9]]
                bottom = [(x, y-.005, z) for x, y, z in mouth]
                p.grid(w.satin, [mouth, bottom], rev=sign > 0)
                p.emit(w.recess, bottom, [tuple(range(5))], reverse=sign < 0)
    return p
