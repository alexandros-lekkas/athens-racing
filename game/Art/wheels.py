"""G29 wheel library. From game/ run blender -b --factory-startup -P Art/wheels.py

Sections in millimetres, looking at the left wheel (+Y out, Z up). The
front lip is the depth datum. Tools/wheel-batch.js seats it on either axle
and turns the entire assembly around for the right side. One face per
casting, a shared brake/hub and separate staggered barrels and rubber.
"""
from math import cos, sin, pi, sqrt
from pathlib import Path
import sys
import bpy

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here))
from roadster import TAU, Part, finish, line

bpy.ops.wm.read_factory_settings(use_empty=True)
rubber = finish('Tire', (.012, .013, .015), 0, .64)
iron = finish('Rotor', (.19, .2, .21), .74, .46)
disc = finish('BrakeGrey', (.26, .265, .275), .72, .34)
satin = finish('Graphite', (.028, .033, .042), .72, .33)
ink = finish('GlossBlack', (.006, .008, .012), .35, .18, coat=.45)
recess = finish('Recess', (.002, .0025, .003), 0, .84)
silver = finish('Turned', (.72, .75, .8), .87, .2)
white = finish('Enamel', (.83, .84, .88), .17, .32)
blue = finish('Blue', (.012, .113, .47), .47, .27)
paint = finish('Casting', (.09, .095, .1), .6, .32)
cut = finish('DiamondCut', (.69, .7, .72), .78, .265)

# The two 798 M options have different widths and offsets. Keep the
# outside of the casting clear of the fixed M brake bridge on both.
SIZES = {'19': ((9, 255, 35), (10, 275, 35)),
         '18': ((9, 255, 40), (10, 275, 40)),
         '18N': ((8, 225, 45), (9, 255, 40))}
phase = -pi/2


def point(a, r, d, u=0):
    return ((r*cos(a)-u*sin(a))*.001, d*.001, (r*sin(a)+u*cos(a))*.001)


def lathe(part, mat, section, n, centre=(0, 0), smooth=True):
    # Trace down from the outer edge towards the cap for an outward face.
    x, z = centre
    part.grid(mat, [[(x + r*cos(t)*.001, d*.001, z + r*sin(t)*.001)
                     for t in line(0, TAU, n)[:-1]] for r, d in section],
              loop=True, smooth=smooth)


def circle(part, mat, centre, r, n):
    x, y, z = centre
    part.emit(mat, [(x+r*.001*cos(t), y, z+r*.001*sin(t))
                    for t in line(0, TAU, n)[:-1]], [tuple(reversed(range(n)))])


def tyre(size, axle, low):
    part = Part()
    j, width, aspect = SIZES[size][axle]
    bead = int(size[:2])*12.7
    radius = bead + width*aspect/100
    back = -j*25.4
    mid = back/2
    outside = mid + width/2
    inside = mid - width/2
    # Back flange rolls into the drop centre. The front return meets
    # the step of the face, leaving a dark recess behind each window.
    lathe(part, satin, [(bead+6, back+3), (bead+9, back-5), (bead-10, back-6),
                        (bead-18, back+8), (bead-21, -47)], 32 if low else 72)
    if low:
        profile = [(bead+6, back), (radius-20, inside+4), (radius, inside+25),
                   (radius, outside-25), (radius-12, outside-4),
                   (radius-35, outside), (bead+6, 1)]
    else:
        profile = [(bead+6, back), (bead+42, inside), (radius-17, inside+4),
                   (radius-6, inside+11), (radius-1, inside+22)]
        for k in (-.29, -.09, .09, .29):
            d = mid + width*k
            profile += [(radius, d-5), (radius-6, d-3), (radius-6, d+3), (radius, d+5)]
        profile += [(radius-1, outside-24), (radius-4, outside-15),
                    (radius-10, outside-8), (radius-18, outside-3),
                    (radius-31, outside-1), (radius-45, outside),
                    (bead+27, outside-2), (bead+16, outside-5), (bead+8, 1)]
        for r, d in [(bead+31, outside-2), (radius-38, outside-.4)]:
            lathe(part, rubber, [(r+2, d), (r, d+1.5), (r-1, d)], 72)
        # Mould the size into the sidewall between the two raised ribs.
        strokes = {'2':'789654123', '5':'98745632', '3':'7896321 56', '4':'7456 93',
                   '0':'789632147', 'R':'1478965 53', '1':'852', '9':'4569874 63',
                   '/':'159', '7':'9875 52', '8':'789632147 46'}
        text = '%d/%d R%s' % (width, aspect, size[:2])
        for i, char in enumerate(text):
            for stroke in strokes.get(char, '').split():
                pts = []
                for k in stroke:
                    v, u = divmod(int(k)-1, 3)
                    a = pi/2 + .048*(i-len(text)/2) + (u-1)*.014
                    pts.append(point(a, bead+43+5*(v-1), outside-.2))
                part.tube(rubber, pts, .95e-3, 4)
    lathe(part, rubber, profile, 36 if low else 80)
    return part


def hub(low):
    p = Part()
    n = 28 if low else 72
    lathe(p, disc, [(182, -80), (183, -55), (178, -53), (99, -53), (81, -57)], n)
    lathe(p, satin, [(95, -56), (87, -34), (82, -31), (1, -31)], n)
    if not low:
        for r in (106, 175):
            lathe(p, iron, [(r+1, -52.9), (r, -52.5), (r-1, -52.9)], n)
        for i in range(30):
            for r, offset in [(166, .036), (148, 0), (130, -.066)]:
                circle(p, recess, point(i*TAU/30+offset, r, -52.4), 2.6, 6)
    # Shallow bowl and five dark countersinks on the 112 mm bolt circle.
    lathe(p, paint, [(78, -32), (70, -24), (45, -21), (33, -19)], 25 if low else 60)
    for i in range(5):
        a = phase + i*TAU/5 + pi/5
        x, _, z = point(a, 56, 0)
        if low:
            circle(p, recess, (x, -.016, z), 14, 8)
            continue
        lathe(p, paint, [(19, -25), (18, -19), (16, -17), (14, -18)], 16, (x, z))
        lathe(p, satin, [(14, -18), (13, -21)], 16, (x, z))
        circle(p, recess, (x, -.0208, z), 13.3, 16)
        lathe(p, iron, [(10, -21), (10, -17), (8.4, -16)], 6, (x, z), False)
        circle(p, satin, (x, -.016, z), 8.4, 6)
    # Same enamel centre treatment as roadster.py.
    m = 16 if low else 40
    lathe(p, paint, [(42, -22), (37, -16), (30, -15)], m)
    lathe(p, silver, [(31, -17), (29, -14), (27, -14)], m)
    circle(p, ink, point(0, 0, -14.3), 28.5, m)
    for i in range(4):
        arc = line(i*pi/2, (i+1)*pi/2, 3 if low else 7)
        pts = [point(0, 0, -13.6)] + [point(a, 18.5, -13.6) for a in arc]
        p.emit(blue if i%2 else white, pts, [tuple(reversed(range(len(pts))))])
    return p


# Spoke stations (axial run from centre, inner and outer edges of the
# turned land, depth, cast shoulder on each side). Each pair is reflected
# in its own centreline. 772 and 799 straddle a bolt, 798 sits between.
SECTIONS = {
    # Splayed Y, a tight throat, bright tapered paddle at the rim.
    '772': [(37, 22, 27, -16, 3, 3), (51, 20, 30, -13, 5, 3),
            (65, 20, 32, -10, 6, 4), (96, 23, 38, -4, 9, 5),
            (110, 25, 41, 1, 10, 4), (121, 28, 44, 4, 9, 4),
            (145, 37, 54, 7, 8, 4), (199, 58, 77, 6, 7, 4),
            (213, 61, 84, 5, 6, 4), (231, 62, 100, 4, 5, 3),
            (251, 62, 114, 3, 4, 2)],
    # High, narrow slot. The channel widens once, halfway up the fork.
    '798': [(32, 1, 10, -17, 1, 5), (48, 3, 18, -12, 3, 7),
            (66, 5, 25, -8, 5, 9), (94, 8, 31, -1, 7, 9),
            (110, 10, 33, 3, 8, 9), (117, 13, 34, 5, 6, 9),
            (125, 18, 35, 6, 5, 8), (161, 21, 40, 7, 6, 7),
            (211, 25, 48, 5, 7, 5), (245, 26, 54, 3, 7, 4)],
    # Five angular windows. Thin milled rails neck down abruptly just
    # above the bolt, then run almost parallel to a bright square bridge.
    '799': [(34, 19, 24, -14, 3, 3), (42, 18, 30, -12, 4, 3),
            (55, 19, 33, -9, 4, 4), (92, 22, 39, -2, 5, 5),
            (109, 23, 41, 2, 6, 6), (114, 29, 42, 3, 12, 6),
            (125, 30, 43, 5, 11, 7), (185, 34, 49, 7, 8, 6),
            (224, 36, 52, 5, 5, 5), (259, 37, 55, 4, 3, 4)],
    # Distant silhouette only. Full-detail 800 M is already in car.glb.
    '800': [(41, 3, 14, -15, 2, 6), (90, 10, 25, -9, 5, 17),
            (155, 19, 39, 4, 6, 26), (179, 32, 60, 7, 9, 20),
            (200, 46, 66, 7, 9, 13), (255, 61, 77, 4, 10, 10)]
}


def face(style, low):
    p = Part()
    lip = 245 if style == '798' else 258
    n = 40 if low else 100
    lathe(p, paint, [(lip-7, -22), (lip+1, -3), (lip, 2)], n)
    lathe(p, cut, [(lip, 2), (lip-2, 4), (lip-7, 4)], n)
    step = [(lip-7, 4), (lip-16, -5), (lip-25, -28), (lip-38, -49)]
    if not low:
        step = [(lip-7, 4), (lip-9, 3), (lip-14, -4), (lip-18, -7),
                (lip-24, -12), (lip-26, -16), (lip-26, -34),
                (lip-29, -37), (lip-37, -43), (lip-38, -49)]
        a = phase + (pi/5 if style == '798' else 0)
        p.tube(satin, [point(a, lip-r, d) for r, d in [(25, -24), (36, -18), (41, -13)]],
               [.006, .005, .004], 10)
    lathe(p, paint, step, n)
    for i in range(5):
        a = phase + i*TAU/5 + (pi/5 if style in ('772', '799') else 0)
        for sign in [-1, 1]:
            def section(row):
                r, lo, hi, d, left, right = row
                def vertex(u, h):
                    # Intersect the long corners with the circular flange.
                    return point(a, min(r, sqrt(lip**2-u**2)), h, sign*u)
                floor = max(-29, min(-22, d-15))
                if low:
                    return [vertex(lo-left, floor), vertex(lo, d),
                            vertex(hi, d), vertex(hi+right, floor)]
                return [vertex(lo-left, floor), vertex(lo-left*.85, d-7),
                        vertex(lo-1.2, d-1.7), vertex(lo, d),
                        vertex((lo+hi)/2, d+.45), vertex(hi, d),
                        vertex(hi+1.2, d-1.5), vertex(hi+right*.85, d-8),
                        vertex(hi+right, floor)]
            profile = SECTIONS[style]
            if low:
                profile = profile[::2] + [profile[-1]] if len(profile)%2 == 0 else profile[::2]
            rows = [section(station) for station in profile]
            bands = [(0, 1, paint), (1, 2, cut), (2, 3, paint)] if low else [
                (0, 1, paint), (1, 3, paint), (3, 5, cut), (5, 7, paint), (7, 8, paint)]
            for first, last, material in bands:
                p.grid(material, [row[first:last+1] for row in rows], rev=sign > 0)
            if not low:
                p.grid(paint, [[row[-1], row[0]] for row in rows], rev=sign > 0)
    return p


for low in (False, True):
    def emit(name, p):
        obj = p.object(name + ('Low' if low else ''), None)
        obj.data.calc_loop_triangles()
        print(obj.name, len(obj.data.loop_triangles))
    emit('Hub', hub(low))
    for size in SIZES:
        for axle, end in enumerate('FR'):
            emit('Tyre'+size+end, tyre(size, axle, low))
    for style in SECTIONS:
        if low or style != '800':
            emit('Face'+style, face(style, low))

bpy.ops.export_scene.gltf(filepath=str(here.parent/'Generated'/'wheels.glb'), export_format='GLB',
                          export_animations=False, export_normals=True, export_yup=True)
