# The driver's figure (Tools/driver.js): head, hair, shirt, trousers, seat belt
# and sunglasses, seated in the Z4 with both hands on the wheel. Head, hair and
# clothes come from MakeHuman's CC0 base mesh and system assets, morphed into
# an invented face and posed on MakeHuman's own skeleton (Art/figure_parts.py);
# the belt, the glasses, the stubble, the tan and the cloth colours are made
# here. LICENSING.md lists every source; the source files are not committed.
#
#   src/      base.obj default.mhskel default_weights.mhw targets/<group>/<name>.target
#             (raw.githubusercontent.com/makehumancommunity/makehuman, makehuman/data)
#   system/   the unpacked "MakeHuman system assets" pack
#             (files.makehumancommunity.org/asset_packs/makehuman_system_assets)
#   bind-folder  bind.json, the driver's arm bones and joints in the rest pose, and
#             cabin.*, the seat round them: node Art/figure-bind.mjs <folder>
# Run: blender -b -t 4 --python-exit-code 1 -P Art/figure.py -- src system bind-folder out.glb
# Then node Art/figure-merge.mjs out.glb puts it into Generated/hands.glb.
#
# Output: meshes in the car shell's axes (X forward, Y up, Z right, metres),
# `Figure` (head, hair, glasses) and `Limbs` (shirt, belt, trousers: what the
# driver sees of their own body too),
# with one 2048x1024 albedo (alpha: hair cut-out) and one half-size map holding
# the folds (RG), so both draw with one program. Attributes: skinIndex and
# skinWeight into the driver's bones (names and rest matrices in the node's
# extras), COLOR_0 the albedo seen from afar (rival cars, Tools/rival-cars.js),
# _KIND (what the surface is, ambient occlusion, wind). `FigureFar`, `LimbsFar`
# and `HandsFar` are the light versions for distance and for rival cars.
import bpy, bmesh, json, math, os, struct, sys, io
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import figure_parts as P

src, system, bindir, out = sys.argv[sys.argv.index('--') + 1:][:4]
bind = json.load(open(os.path.join(bindir, 'bind.json')))
rng = np.random.default_rng(5)
Z0 = -.362
W, H = 2048, 1024
SKIN, CLOTH, HAIR, FRAME, LENS, EYE, BELT, DENIM = range(8)

FACE = [('macrodetails/universal-male-young-averagemuscle-averageweight', 1), ('macrodetails/caucasian-male-young', 1),
        ('head/head-age-incr', .3), ('head/head-rectangular', .2), ('chin/chin-width-incr', .15), ('chin/chin-bones-incr', .3),
        ('chin/chin-prominent-incr', .25), ('nose/nose-hump-incr', .3), ('nose/nose-width3-decr', .35), ('nose/nose-volume-decr', .25),
        ('nose/nose-point-up', .2), ('cheek/l-cheek-bones-incr', .3), ('cheek/r-cheek-bones-incr', .3),
        ('cheek/l-cheek-inner-decr', .25), ('cheek/r-cheek-inner-decr', .25), ('eyebrows/eyebrows-trans-down', .25),
        ('eyebrows/eyebrows-trans-forward', .2), ('mouth/mouth-angles-up', .45), ('mouth/mouth-lowerlip-volume-incr', .2),
        ('ears/l-ear-wing-decr', .6), ('ears/r-ear-wing-decr', .6), ('ears/l-ear-scale-decr', .25), ('ears/r-ear-scale-decr', .25),
        ('neck/neck-scale-horiz-incr', .3), ('neck/neck-scale-depth-incr', .25),
        ('eyes/l-eye-height2-decr', .3), ('eyes/r-eye-height2-decr', .3)]
body = P.Body(src, FACE, 1)


# ---- Pose: hips in the seat, a relaxed back, the head upright ------------------------
def pose():
    mh = lambda R: P.S.T @ R @ P.S
    tip = lambda deg: mh(P.turn([0, 0, 1], math.radians(deg)))       # positive leans back
    w = {}
    hip = np.array([-.638, .468, Z0])
    mid = (body.head['upperleg01.L'] + body.head['upperleg01.R']) / 2
    w['root'] = tip(20); w['@root'] = P.unshell(hip) - tip(20) @ (mid - body.head['root'])
    for n, a in zip(['spine05', 'spine04', 'spine03', 'spine02', 'spine01'], [17, 13, 8, 3, 0]): w[n] = tip(a)
    w['neck01'] = tip(-7); w['neck02'] = tip(-5); w['neck03'] = tip(-2); w['head'] = tip(2)

    def frame(u, f):
        x = u / np.linalg.norm(u); y = f - x * (f @ x); y /= np.linalg.norm(y)
        return np.stack([x, y, np.cross(x, y)], 1)

    def stretch(r, k):
        a = r / np.linalg.norm(r); return np.eye(3) + (k - 1) * np.outer(a, a)
    h, aim = body.head, {}
    for s, side, hand in (('.L', -1, bind['hands'][0]), ('.R', 1, bind['hands'][1])):
        S, E, Wr = [P.unshell(np.array(hand[k])) for k in 'SEW']; aim[s] = S
        u0, f0, u, f = h['lowerarm01' + s] - h['upperarm01' + s], h['wrist' + s] - h['lowerarm01' + s], E - S, Wr - E
        n = np.linalg.norm
        A = frame(u, f) @ frame(u0, f0).T @ stretch(u0, n(u) / n(u0))
        G = frame(f, -u) @ frame(f0, -u0).T @ stretch(f0, n(f) / n(f0))
        w['upperarm01' + s] = w['upperarm02' + s] = A; w['@upperarm01' + s] = S
        w['@upperarm02' + s] = S + A @ (h['upperarm02' + s] - h['upperarm01' + s])
        w['lowerarm01' + s] = w['lowerarm02' + s] = G; w['@lowerarm01' + s] = E
        J = [P.unshell(np.array(p)) for p in ([-.638, .468, Z0 + side * .092], [-.30, .567, Z0 + side * .125], [.02, .30, Z0 + side * .13])]
        for (a, b), end, p, q in ((('upperleg01', 'upperleg02'), 'lowerleg01', J[0], J[1]), (('lowerleg01', 'lowerleg02'), 'foot', J[1], J[2])):
            r = h[end + s] - h[a + s]; R = P.align(r, q - p) @ stretch(r, n(q - p) / n(r))
            w[a + s] = w[b + s] = R; w['@' + a + s] = p; w['@' + b + s] = p + R @ (h[b + s] - h[a + s])
    M = body.pose(w)
    # The collarbones reach for the posed shoulders.
    for s in ('.L', '.R'):
        i = body.names.index('clavicle' + s); R0 = M[i][:3, :3]; p = R0 @ h['clavicle' + s] + M[i][:3, 3]
        w['clavicle' + s] = w['shoulder01' + s] = P.align(R0 @ (h['upperarm01' + s] - h['clavicle' + s]), aim[s] - p) @ R0
    return body.pose(w)


M = pose()
at = lambda n: P.shell(M[body.names.index(n)][:3, :3] @ body.head[n] + M[body.names.index(n)][:3, 3])
posed = lambda v, w: P.shell(P.skin(v, w, M))
print('eyes', at('eye.L').round(3), at('eye.R').round(3), 'head', at('head').round(3), 'neck', at('neck01').round(3))

# The body's joints, upright in the car's axes (the legs stay as they are bound); the arms' come from the driver.
for n, j in (('pelvis', [-.70, .555, Z0]), ('chest', [-.665, .82, Z0]), ('neck', at('neck01')), ('head', at('head')), ('shades', at('head')),
             ('thigh-1', [-.68, .555, Z0 - .092]), ('thigh1', [-.68, .555, Z0 + .092]), ('shin-1', [-.335, .605, Z0 - .125]), ('shin1', [-.335, .605, Z0 + .125])):
    bind['bones'][n] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, *[round(float(x), 6) for x in j], 1]

# ---- MakeHuman's bones to the driver's ----------------------------------------------
JS = ['pelvis', 'chest', 'neck', 'head', 'shades', 'upperL', 'upperR', 'fore0L', 'fore0R', 'thigh-1', 'thigh1', 'shin-1', 'shin1']


def js_weights(w):
    """MakeHuman weights gathered onto the driver's few bones."""
    o = np.zeros((len(w), len(JS))); J = JS.index
    for i, b in enumerate(body.names):
        s = 'L' if b.endswith('.L') else 'R'; q = '-1' if s == 'L' else '1'; k = b.split('.')[0]
        if k in ('root', 'pelvis', 'spine05'): to = {'pelvis': 1}
        elif k == 'spine04': to = {'pelvis': .75, 'chest': .25}
        elif k == 'spine03': to = {'pelvis': .35, 'chest': .65}
        elif k in ('spine02', 'spine01', 'clavicle', 'breast'): to = {'chest': 1}
        elif k == 'shoulder01': to = {'chest': .6, 'upper' + s: .4}
        elif k.startswith('upperarm'): to = {'upper' + s: 1}
        elif k == 'neck01': to = {'chest': .35, 'neck': .65}
        elif k in ('neck02', 'neck03'): to = {'neck': 1}
        elif k.startswith('upperleg'): to = {'thigh' + q: 1}
        elif k.startswith('lowerleg') or k.startswith(('foot', 'toe')): to = {'shin' + q: 1}
        elif k.startswith(('lowerarm', 'wrist', 'metacarpal', 'finger')): to = {'fore0' + s: 1}
        else: to = {'head': 1}
        for n, x in to.items(): o[:, J(n)] += w[:, i] * x
    return o


# ---- Parts ----------------------------------------------------------------------------
IMG = {}


def image(path, size=None):
    """RGBA bytes, first row at the top."""
    if path not in IMG:
        im = bpy.data.images.load(os.path.join(system, path)); im.alpha_mode = 'CHANNEL_PACKED'
        a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a)
        IMG[path] = a.reshape(im.size[1], im.size[0], 4)[::-1].copy()
        bpy.data.images.remove(im)
    return IMG[path]


class Part:
    """Triangles with positions in the shell, source UVs per corner, weights."""

    def __init__(self, v, t, uv, w, kind, albedo, folds=None, density=1., wind=None):
        self.v, self.t, self.uv, self.w = np.asarray(v, float), np.asarray(t, int), np.asarray(uv, float), np.asarray(w, float)
        self.kind, self.albedo, self.folds, self.density = kind, albedo, folds, density
        self.wind = np.zeros(len(self.v)) if wind is None else wind
        self.n = None                 # shading normals, when the part was cut from a larger one


def fan(faces, uv):
    t = [[f[1][0], f[1][i], f[1][i + 1]] for f in faces for i in range(1, len(f[1]) - 1)]
    u = [[f[2][0], f[2][i], f[2][i + 1]] for f in faces for i in range(1, len(f[2]) - 1)]
    return np.array(t), uv[np.array(u)]


def compact(p):
    ids = np.unique(p.t); m = np.full(len(p.v), -1); m[ids] = np.arange(len(ids))
    p.v, p.w, p.wind, p.t = p.v[ids], p.w[ids], p.wind[ids], m[p.t]
    if p.n is not None: p.n = p.n[ids]
    return p


def reduce(p, target):
    """Collapse to about `target` triangles, keeping UV seams and weights."""
    if len(p.t) <= target: return p
    me = bpy.data.meshes.new('r'); me.from_pydata(p.v.tolist(), [], p.t.tolist()); me.update()
    layer = me.uv_layers.new(name='uv'); layer.data.foreach_set('uv', p.uv.reshape(-1))
    ob = bpy.data.objects.new('r', me); bpy.context.scene.collection.objects.link(ob)
    for j in range(p.w.shape[1]):
        g = ob.vertex_groups.new(name=str(j))
        for i in np.nonzero(p.w[:, j] > 1e-4)[0]: g.add([int(i)], float(p.w[i, j]), 'REPLACE')
    d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = target / len(p.t); d.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get(); m2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg)); m2.calc_loop_triangles()
    n = len(m2.vertices); v = np.empty(n * 3); m2.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
    w = np.zeros((n, p.w.shape[1]))
    for x in m2.vertices:
        for g in x.groups: w[x.index, g.group] = g.weight
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    t = np.array([list(x.vertices) for x in m2.loop_triangles]); l = np.array([list(x.loops) for x in m2.loop_triangles])
    uv = np.empty(len(m2.loops) * 2); m2.uv_layers['uv'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)[l]
    near = BVHTree.FromPolygons(p.v.tolist(), p.t.tolist())
    wind = np.zeros(n)
    if p.wind.any():
        for i, q in enumerate(v):
            _, _, f, _ = near.find_nearest(Vector(q)); wind[i] = p.wind[p.t[f]].mean()
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(m2)
    return Part(v, t, uv, w, p.kind, p.albedo, p.folds, p.density, wind)


def wear(folder, name, kind, albedo, folds=None, density=1., keep=None):
    v, uv, faces, w = body.wear(os.path.join(system, folder), name)
    if keep: faces = [f for f in faces if keep(v[f[1]].mean(0), uv[f[2]].mean(0))]
    t, u = fan(faces, uv)
    return compact(Part(posed(v, w), t, u, js_weights(w), kind, albedo, folds, density))


lum = lambda c: c[..., :3] @ np.array([.3, .59, .11])
lin = lambda c: np.asarray(c) ** 2.2
srgb = lambda c: np.clip(c, 0, 1) ** (1 / 2.2)
smooth = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))


def noise(p, k, seed=0):
    """Value noise of points p (n,3) at k cells per metre."""
    q = p * k; i = np.floor(q).astype(np.int64); f = q - i; f = f * f * (3 - 2 * f); r = 0
    for d in range(8):
        o = np.array([d & 1, d >> 1 & 1, d >> 2 & 1]); c = i + o
        h = np.sin(c @ np.array([12.9898, 78.233, 37.719]) + seed) * 43758.5453; h -= np.floor(h)
        r = r + h * np.prod(np.where(o, f, 1 - f), axis=1)
    return r


eyeL, eyeR = at('eye.L'), at('eye.R'); face = (eyeL + eyeR) / 2
head0 = lambda p: p - face                       # from the point between the eyes, metres


# Albedo of each surface at (source uv, shell position), sRGB in and out.
def sample(img, uv):
    h, w = img.shape[:2]; x, y = uv[:, 0] * w - .5, (1 - uv[:, 1]) * h - .5
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    g = lambda a, b: img[np.clip(b, 0, h - 1), np.clip(a, 0, w - 1)]
    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy


BROW = None


def skin_colour(uv, p):
    a = sample(image('skins/young_caucasian_male2/young_lightskinned_male_diffuse2.png'), uv)
    b = sample(image('skins/young_caucasian_male_special_suit/young_caucasian_male_special_suit.png'), uv)
    c = lin(a[:, :3]); q = head0(p) * 1000; x, y, z = q[:, 0], q[:, 1], np.abs(q[:, 2])
    # A summer tan: warmer and darker, most on the forehead, nose and cheekbones.
    c = c * np.array([.77, .69, .62])
    # The source texture's red nose, brought back to the cheeks' colour.
    red = np.clip(c[:, 0] / np.maximum(c[:, 1], 1e-4) - 1.95, 0, 1) * np.exp(-(z / 24) ** 2 - ((y + 28) / 26) ** 2); c[:, 0] *= 1 - .3 * np.clip(red, 0, 1); c[:, 1:] *= 1 + .12 * np.clip(red[:, None], 0, 1)
    sun = np.exp(-((y - 30) / 22) ** 2) * smooth(-40, 0, x) + .45 * np.exp(-(z / 17) ** 2 - ((y + 28) / 20) ** 2) + .8 * np.exp(-((z - 45) / 18) ** 2 - ((y + 28) / 16) ** 2) * smooth(-60, -10, x)
    c *= 1 - np.clip(sun, 0, 1)[:, None] * np.array([.03, .11, .13])
    # Short beard over the jaw, chin, upper lip and upper throat, clear of the
    # lips and the cheeks; grain about a hair wide.
    line = -46 - .30 * np.clip(z - 22, 0, 60) + .95 * np.clip(z - 38, 0, 60)        # the cheek line rises to the sideburn
    beard = smooth(6, -8, y - line) * smooth(-150, -118, y + .35 * x) * smooth(-112, -88, x)
    mouth = np.exp(-((y + 73) / 9) ** 2) * smooth(33, 20, z) * smooth(-30, -5, x); c = c * (1 - mouth[:, None] * np.array([.12, -.10, -.06]))
    lips = np.exp(-(np.clip(np.abs(y + 73) - 7, 0, 99) / 4) ** 2) * smooth(33, 23, z) * smooth(-30, -5, x)
    beard = beard * (1 - lips)
    grain = noise(p, 2600) * .6 + noise(p, 1500, 3) * .4
    beard = np.clip(beard * (.62 + .5 * smooth(.3, .75, grain)), 0, 1) * .52
    c = c * (1 - beard[:, None]) + beard[:, None] * np.array([.052, .042, .036])
    # The painted scalp under the edge of the hair.
    k = smooth(.30, .16, lum(b)) * smooth(18, 40, y + np.clip(-x - 45, 0, 60) * .9)
    c = c * (1 - .85 * k[:, None]) + .85 * k[:, None] * np.array([.03, .02, .014])
    c = hairline(p, c)
    if BROW is not None: c = BROW(p, c)
    return np.concatenate([srgb(c), np.ones((len(c), 1))], 1)


def strands():
    """The hair sheet evened out: only the strands are kept, not its broad dark
    and light patches (the light here is the game's), and their relief."""
    a = image('hair/short01/short01_diffuse.png'); l = lum(a) * a[..., 3]; m = a[..., 3]; r = 14

    def box(x):
        for ax in (0, 1):
            c = np.cumsum(np.concatenate([np.zeros_like(x.take([0], ax)), np.pad(x, [(r, r) if k == ax else (0, 0) for k in (0, 1)], mode='edge')], ax).astype(np.float64), ax)
            n = c.shape[ax]; x = (np.take(c, range(2 * r, n), ax) - np.take(c, range(0, n - 2 * r), ax)) / (2 * r)
            x = np.take(x, range(0, a.shape[ax]), ax)
        return x
    mean = box(box(l)) / np.maximum(box(box(m)), .02); s = np.clip(lum(a) / np.maximum(mean, .015), 0, 3)
    IMG['strands'] = np.concatenate([np.repeat(s[..., None], 3, 2), a[..., 3:4]], 2).astype(np.float32)
    h = np.minimum(s, 2); gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)); gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0))
    n = np.stack([-gx, -gy], 2) * .45; n /= np.sqrt(1 + (n ** 2).sum(2))[..., None]
    IMG['strand relief'] = np.concatenate([n * .5 + .5, np.ones_like(n)], 2).astype(np.float32)


strands()


def hair_colour(uv, p):
    a = sample(image('strands'), uv); y = head0(p)[:, 1] * 1000
    s = np.clip(a[:, 0], .55, 2.2) ** 1.3
    # Dark brown, bleached a little by the sun on top.
    top = smooth(40, 110, y)
    c = np.array([.034, .0215, .0135]) * (1 + top[:, None] * np.array([.75, .62, .5])) * s[:, None]
    # Close to the skin the sheet frays into single locks, over the painted roots.
    d = np.array([htop.find_nearest(Vector(q))[3] or 0 for q in p]); q = p - [face[0] - .125, face[1] + .105, face[2] + .008]
    lock = noise(np.stack([np.arctan2(q[:, 2], q[:, 0]) * .14, np.linalg.norm(q, axis=1) * .16, np.zeros(len(q))], 1), 900, 21)
    fray = smooth(.0, .22, lock - .72 + 1.0 * smooth(.0, .005, d))
    # No gaps in the sheet itself over the back and sides: nothing is drawn under it.
    h = head0(p); whole = smooth(.006, .009, d) * (uv[:, 0] < .70) * smooth(-.035, -.055, h[:, 0]) * smooth(-.075, -.06, h[:, 1])
    return np.concatenate([srgb(c), (np.maximum(a[:, 3], whole) * fray)[:, None]], 1)


def shirt_colour(uv, p):
    a = sample(image('clothes/male_casualsuit01/male_casualsuit01_diffuse.png'), uv)
    o = sample(image('clothes/male_casualsuit01/male_casualsuit01_ao.png'), uv)
    l = lin(lum(a)); s = np.clip(l / .042, .45, 1.7)[:, None] ** .8
    button = smooth(.35, .5, lum(a))[:, None]
    # Washed linen, a pale sea blue.
    c = np.array([.40, .475, .53]) * s * (.55 + .45 * lum(o)[:, None])
    c = c * (1 - button) + button * np.array([.72, .69, .62])
    return np.concatenate([srgb(c), np.ones((len(c), 1))], 1)


def denim_colour(uv, p):
    a = sample(image('clothes/male_casualsuit01/male_casualsuit01_diffuse.png'), uv)
    c = lin(a[:, :3]); g = lum(c)[:, None]
    return np.concatenate([srgb((g * .45 + c * .55) * np.array([.62, .68, .85])), np.ones((len(c), 1))], 1)


def eye_colour(uv, p):
    a = sample(image('eyes/materials/brown_eye.png'), uv); c = lin(a[:, :3]); l = lum(c)[:, None]
    c = np.where(c[:, :1] > 1.7 * c[:, 1:2], l * np.array([1.5, .95, .55]), c)          # hazel rather than red
    return np.concatenate([srgb(c * np.array([.72, .69, .66])), np.ones((len(c), 1))], 1)


flat = lambda c: (lambda uv, p: np.tile(np.append(srgb(np.array(c)), 1), (len(uv), 1)))
FOLDS = 'clothes/male_casualsuit01/male_casualsuit01_normal.png'

hair = wear('hair/short01', 'short01', HAIR, hair_colour, 'strand relief', density=1.9)
htree = BVHTree.FromPolygons(hair.v.tolist(), hair.t[hair.uv[:, :, 0].mean(1) < .70].tolist()); hedge = hair.uv[hair.uv[:, :, 0].mean(1) < .70]


def hairline(p, c):
    """Short hair thins out onto the skin at the edge instead of ending in a cut line."""
    q = head0(p) * 1000; k = np.zeros(len(p))
    for i in np.nonzero((q[:, 1] > -75) & (q[:, 0] < 12))[0]:
        h, _, f, d = htree.find_nearest(Vector(p[i]), .016)
        if h is not None: k[i] = d
        else: k[i] = 1
    k[(q[:, 1] <= -75) | (q[:, 0] >= 12)] = 1
    fine = noise(p, 2200, 5) * .5 + noise(p * np.array([1, .35, 1]), 1500, 9) * .5
    near = smooth(.0125, .0005, k) * (1 - smooth(73, 78, np.abs(q[:, 2])) * smooth(20, 10, q[:, 1]))             # not onto the ears
    k = smooth(.0, .6, fine * .9 - .9 + near)
    return c * (1 - .9 * k[:, None]) + .9 * k[:, None] * np.array([.034, .0215, .0135])

suit_uv = lambda c, u: u
sleeve_t = {}
suit = body.wear(os.path.join(system, 'clothes/male_casualsuit01'), 'male_casualsuit01')


def suit_part(pick, kind, colour, density):
    v, uv, faces, w = suit
    # Connected pieces, told apart by where they lie on the texture sheet.
    faces = [f for f in faces if pick(uv[f[2]].mean(0))]
    t, u = fan(faces, uv)
    return compact(Part(posed(v, w), t, u, js_weights(w), kind, colour, FOLDS, density))


is_shoe = lambda u: u[1] > .70 and (u[0] < .34 or .70 < u[0] < .90) and u[1] > .72 and not (.70 < u[0] and u[1] < .80)
is_leg = lambda u: .36 < u[0] < .72
shirt = suit_part(lambda u: not is_leg(u) and not is_shoe(u), CLOTH, shirt_colour, .5)
trousers = suit_part(is_leg, DENIM, denim_colour, .34)
print('hair', len(hair.t), 'shirt', len(shirt.t), 'trousers', len(trousers.t))

# ---- The body under the clothes ------------------------------------------------------
hv = posed(body.v, body.w)
inside = lambda u: (u[0] > .74 and u[1] < .15) or (u[0] < .16 and .52 < u[1] < .66)          # mouth bag, eye sockets
faces = [f for f in body.faces if f[0] == 'body' and body.v[f[1]][:, 1].min() > .56 and np.abs(body.v[f[1]][:, 0]).max() < .13
         and not inside(body.uv[f[2]].mean(0))]
t, u = fan(faces, body.uv)
head = compact(Part(hv, t, u, js_weights(body.w), SKIN, skin_colour, density=1.4))


def bvh(p, grow=0.):
    return BVHTree.FromPolygons(p.v.tolist(), p.t.tolist())


def normals(v, t):
    n = np.zeros_like(v); f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3): np.add.at(n, t[:, k], f)
    # Weld for shading: coincident vertices share a normal.
    key = np.round(v * 2e4).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1)
    s = np.zeros((inv.max() + 1, 3)); np.add.at(s, inv, n); n = s[inv]
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def covered(p, tree, cover, alpha=None, reach=.035, rings=2):
    """Drop the triangles of p that lie well under a covering part."""
    n = normals(p.v, p.t); hid = np.zeros(len(p.v), bool)
    for i in range(len(p.v)):
        q, _, f, d = tree.ray_cast(Vector(p.v[i]) - Vector(n[i]) * .002, Vector(n[i]), reach)
        if q is None: continue
        if alpha is not None and (d < .010 or alpha(cover.uv[f].mean(0)[None])[0] < .8): continue       # the hair frays there
        hid[i] = True
    for _ in range(rings):                       # keep a margin under the edge
        edge = np.zeros(len(p.v), bool); show = (~hid[p.t]).any(1); edge[p.t[show].reshape(-1)] = True; hid &= ~edge
    keep = ~hid[p.t].all(1); print('hidden', (~keep).sum(), 'of', len(keep)); p.t, p.uv = p.t[keep], p.uv[keep]
    return compact(p)


shell_uv = lambda uv: sample(image('hair/short01/short01_diffuse.png'), uv)[:, 3]
head = covered(head, bvh(hair), hair, shell_uv)
head = covered(head, bvh(shirt), shirt, reach=.03)
# What stays under the shirt sits a little further in, so it never shows through the cloth.
n_, under = normals(head.v, head.t), bvh(shirt)
for i in range(len(head.v)):
    if head0(head.v[i])[1] < -.12 and under.ray_cast(Vector(head.v[i] - n_[i] * .004), Vector(n_[i]), .03)[0] is not None: head.v[i] -= n_[i] * .0045

# Eyebrows: MakeHuman's brow strips, painted onto the skin under them.
bv, buv, bf, bw = body.wear(os.path.join(system, 'eyebrows/eyebrow009'), 'eyebrow009')
bt, bu = fan(bf, buv); bv = posed(bv, bw); btree = BVHTree.FromPolygons(bv.tolist(), bt.tolist())
bimg = image('eyebrows/eyebrow009/eyebrow009.png')


def brow(p, c):
    q = head0(p) * 1000; near = np.nonzero((q[:, 1] > 2) & (q[:, 1] < 42) & (q[:, 0] > -45))[0]; a = np.zeros(len(p))
    for i in near:
        h, _, f, d = btree.find_nearest(Vector(p[i]), .012)
        if h is None: continue
        A, B, C = bv[bt[f]]; n = np.cross(B - A, C - A); n2 = n @ n + 1e-18; h = np.array(h)
        w0 = np.cross(C - B, h - B) @ n / n2; w1 = np.cross(A - C, h - C) @ n / n2
        a[i] = sample(bimg, (w0 * bu[f][0] + w1 * bu[f][1] + (1 - w0 - w1) * bu[f][2])[None])[0, 3]
    a = np.clip(a * 1.1, 0, 1)[:, None]
    return c * (1 - a) + a * np.array([.022, .014, .009])


BROW = brow
eyes = wear('eyes/low-poly', 'low-poly', EYE, eye_colour, density=.6)

# ---- Sleeves: cut below the elbow where the rolled cuff sits (Tools/driver.js) ---------------
J = JS.index


def split(p, mask):
    r = []
    for m in (mask, ~mask): q = Part(p.v, p.t[m], p.uv[m], p.w, p.kind, p.albedo, p.folds, p.density); q.n = p.n; r.append(compact(q))
    return r


along = np.full(len(shirt.v), -9.)
for s, hand in (('L', bind['hands'][0]), ('R', bind['hands'][1])):
    E, Wr = np.array(hand['E']), np.array(hand['W']); ax = Wr - E; L = np.linalg.norm(ax); m = shirt.w[:, J('fore0' + s)] > .5
    along[m] = (shirt.v[m] - E) @ ax / L ** 2
keep = (along[shirt.t] < .17).any(1); shirt.t, shirt.uv = shirt.t[keep], shirt.uv[keep]; shirt = compact(shirt)
arm = shirt.w[:, [J('upperL'), J('upperR'), J('fore0L'), J('fore0R')]].sum(1)
# The sleeve seam runs over the point of the shoulder.
torso = split(shirt, (arm[shirt.t].mean(1) > .55))[1]


def rolled(hand, bone):
    """The sleeve turned up twice, just below the elbow."""
    E, Wr = np.array(hand['E']), np.array(hand['W']); ax = Wr - E; L = np.linalg.norm(ax); ax /= L
    x = np.cross(ax, [0, 1, 0]); x /= np.linalg.norm(x); y = np.cross(ax, x); m = shirt.w[:, bone] > .5; k = np.abs(((shirt.v - E) @ ax) / L - .13) < .05
    q = shirt.v[m & k] - E; q = q - np.outer(q @ ax, ax); a, b = np.arctan2(q @ y, q @ x), np.linalg.norm(q, axis=1); n = 26; ring = []
    # Follow the sleeve's own section, eased round it.
    for i in range(n):
        d = np.angle(np.exp(1j * (a - i / n * 2 * math.pi))); g = np.exp(-(d / .35) ** 2); ring.append((g @ b) / g.sum() if g.sum() > 1e-6 else b.mean())
    # Along the forearm, how far out from the sleeve: two turns of cloth, then back in to the skin.
    prof = [(.105, -.002), (.112, .0025), (.13, .0042), (.165, .0046), (.178, .0034), (.182, .0050), (.215, .0058), (.25, .0050), (.262, .0030), (.264, .0002), (.25, -.006), (.22, -.010)]
    v, uv, t = [], [], []
    for r, (s, o) in enumerate(prof):
        for i in range(n):
            u = i / n * 2 * math.pi; wob = .0011 * math.sin(3 * u + r * .2) + .0008 * math.sin(7 * u + 1.3 + r * .5); rad = ring[i] * (1 - .10 * max(0, s - .13) / .12) + o + wob * (o > 0)
            v.append(E + ax * (s * L + .002 * math.sin(2 * u + .7)) + (x * math.cos(u) + y * math.sin(u)) * rad)
    for r in range(len(prof) - 1):
        for i in range(n):
            a_, b_ = r * n + i, r * n + (i + 1) % n; t += [[a_, b_, b_ + n], [a_, b_ + n, a_ + n]]; e = lambda j, q: [j / n * .30, q * .012]
            uv += [[e(i, r), e(i + 1, r), e(i + 1, r + 1)], [e(i, r), e(i + 1, r + 1), e(i, r + 1)]]
    v, t = np.array(v), np.array(t); w = np.zeros((len(v), len(JS))); w[:, bone] = 1
    n_ = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); c = v[t].mean(1) - E; c -= np.outer(c @ ax, ax)
    if np.einsum('ij,ij->i', n_, c)[:n * 8].sum() < 0: t = t[:, ::-1]; uv = [q[::-1] for q in uv]
    return Part(v, t, np.array(uv), w, CLOTH, flat([.42, .495, .55]), density=.5)


cuffs = [rolled(bind['hands'][0], J('fore0L')), rolled(bind['hands'][1], J('fore0R'))]
# Legs end in the footwell; nothing sees the shoes.
keep = trousers.v[trousers.t][:, :, 0].min(1) < -.02; trousers.t, trousers.uv = trousers.t[keep], trousers.uv[keep]; trousers = compact(trousers)

# ---- The belt: over the door-side shoulder, across the chest to the buckle ---------------------
tt = bvh(shirt)


def belt():
    # Up from the trim behind the seat, through the guide on its shoulder, over the driver's and down to the buckle.
    pts = np.array([[-.985, .815, -.580], [-.880, .950, -.560], [-.755, .985, -.490], [-.62, .93, Z0 - .070], [-.56, .80, Z0 + .02], [-.565, .68, Z0 + .10], [-.63, .57, Z0 + .175], [-.72, .52, Z0 + .235]])
    N = 60; k = np.linspace(0, len(pts) - 1, N); line = np.stack([np.interp(k, range(len(pts)), pts[:, c]) for c in range(3)], 1)
    for _ in range(14): line[1:-1] = (line[:-2] + 2 * line[1:-1] + line[2:]) / 4
    on = np.clip((k - 1.9) / .4, 0, 1) * np.clip((6.6 - k) / .4, 0, 1)                                      # lies on the shirt
    spine = lambda q: np.array([-.70 + .02 * (q[1] - .75), q[1], Z0 + (q[2] - Z0) * .35])

    def outside(q, gap):
        """Pushed off the shirt to at least `gap`."""
        for _ in range(3):
            near, n, _, d = tt.find_nearest(Vector(q)); near, n = np.array(near), np.array(n)
            if n @ (near - spine(near)) < 0: n = -n
            h = (q - near) @ n
            if d < .05 and h < gap: q = q + n * (gap - h)
        return q
    for i, q in enumerate(line):
        c = spine(q); d = q - c; d /= np.linalg.norm(d); hit = tt.ray_cast(Vector(c + d * .6), Vector(-d), .6)[0]
        if hit is not None: line[i] = q + on[i] * (np.array(hit) + d * .004 - q)
    for _ in range(6): line[1:-1] = line[1:-1] * .5 + (line[:-2] + line[2:]) * .25
    top = .005 * np.exp(-((k - 2.1) / .7) ** 2)                                                        # clear of the cloth where it folds over the shoulder
    line = np.array([outside(q, .005 + top[i]) if 0 < i < N - 4 else q for i, q in enumerate(line)])
    v, uv, tr, C = [], [], [], 5
    for i, q in enumerate(line):
        g = line[min(i + 1, N - 1)] - line[max(i - 1, 0)]; g /= np.linalg.norm(g); c = spine(q); d = q - c; d -= g * (d @ g); d /= np.linalg.norm(d); s = np.cross(g, d)
        for j in range(C):
            r = q + s * (j / (C - 1) * 2 - 1) * .0235
            v.append(outside(r, (.0045 if j in (0, C - 1) else .006) + top[i]) if i < N - 4 else r); uv.append([j / (C - 1), i / (N - 1)])
    v = np.array(v).reshape(N, C, 3)
    for _ in range(2):                                                                      # webbing: no wrinkles along it
        v[1:-1] = v[1:-1] * .5 + (v[:-2] + v[2:]) * .25
        v = np.array([[outside(q, .004 + top[i]) if 0 < i < N - 4 else q for q in row] for i, row in enumerate(v)])
    v = v.reshape(-1, 3)
    for i in range(N - 1):
        for j in range(C - 1): a = i * C + j; tr += [[a, a + C, a + 1], [a + 1, a + C, a + C + 1]]
    uv, tr = np.array(uv), np.array(tr)
    # Weights from the shirt under it; the anchored end stays with the car.
    w = np.zeros((len(v), len(JS)))
    for i, q in enumerate(v):
        _, _, f, _ = tt.find_nearest(Vector(q)); f = shirt.w[shirt.t[f]].mean(0); a = smooth(.9, 2.0, k[i // C]); w[i] = f * a; w[i, JS.index('pelvis')] += 1 - a
    centre = np.array([-.69, .75, Z0])
    n = np.cross(v[tr[:, 1]] - v[tr[:, 0]], v[tr[:, 2]] - v[tr[:, 0]]); mid = v[tr].mean(1); out = np.stack([spine(q) for q in mid]); flip = np.einsum('ij,ij->i', n, mid - out) < 0
    tr[flip] = tr[flip][:, ::-1]
    # The guide: a flat loop round the webbing on the seat's shoulder.
    i = int(np.argmin(np.abs(k - 1.0))); row = v[i * C:i * C + C]; m = row.mean(0); s = row[-1] - row[0]; s /= np.linalg.norm(s); g = line[i + 1] - line[i - 1]; g -= s * (g @ s); g /= np.linalg.norm(g); u = np.cross(g, s)
    sec = [(.031, .0045), (.027, .0085), (-.027, .0085), (-.031, .0045), (-.031, -.0045), (-.027, -.0085), (.027, -.0085), (.031, -.0045)]; n0 = len(v); L = len(sec)
    loop = np.array([m + g * e + s * (a * q) + u * (b * q) for e, q in ((-.008, .93), (-.006, 1), (.006, 1), (.008, .93)) for a, b in sec])
    lt = [t for r in range(3) for j in range(L) for t in ([n0 + r * L + j, n0 + r * L + (j + 1) % L, n0 + (r + 1) * L + j], [n0 + (r + 1) * L + j, n0 + r * L + (j + 1) % L, n0 + (r + 1) * L + (j + 1) % L])]
    lt += [[n0, n0 + j + 1, n0 + j] for j in range(1, L - 1)] + [[n0 + 3 * L, n0 + 3 * L + j, n0 + 3 * L + j + 1] for j in range(1, L - 1)]; lt = np.array(lt)
    allv = np.concatenate([v, loop]); fn = np.cross(allv[lt[:, 1]] - allv[lt[:, 0]], allv[lt[:, 2]] - allv[lt[:, 0]]); wrong = np.einsum('ij,ij->i', fn, allv[lt].mean(1) - m) < 0; lt[wrong] = lt[wrong][:, ::-1]
    lw = np.zeros((len(loop), len(JS))); lw[:, JS.index('pelvis')] = 1; v, w, tr = allv, np.concatenate([w, lw]), np.concatenate([tr, lt]); uv = np.concatenate([uv, [[1.2 + .5 * (j % L) / L, .1 * (j // L)] for j in range(4 * L)]])
    return Part(v, tr, uv[tr], w, BELT, lambda u, p: flat([.012, .012, .013])(u, p), density=.05)


strap = belt()


# ---- Sunglasses: an acetate frame round two curved lenses, on their own bone --------------------
def glasses():
    parts = []
    ear = [np.array(P.shell(M[body.names.index('head')][:3, :3] @ p + M[body.names.index('head')][:3, 3])) for p in ()]
    c = face + np.array([.0, -.003, 0.])
    htree = BVHTree.FromPolygons(head.v.tolist(), head.t.tolist())
    # Stand the front off the brow and the lashes.
    front = max(htree.ray_cast(Vector((c[0] + .3, c[1] + dy, c[2] + dz)), Vector((-1, 0, 0)))[0].x for dy in (.012, .018) for dz in (-.030, .030)) + .0065
    nose = htree.ray_cast(Vector((c[0] + .3, c[1] + .002, c[2])), Vector((-1, 0, 0)))[0].x
    print('glasses front', front - c[0], 'bridge', nose - c[0])
    R = .088
    wrap = lambda y, z: np.array([front - (R - math.sqrt(max(R * R - z * z * .55, 0))) - .10 * (y + .004), y, z])         # curved round the face, tilted in at the cheeks
    n = 28; ang = np.arange(n) / n * 2 * math.pi

    def outline(side, k, grow):
        y, z = [], []
        for a in ang:
            ca, sa = math.cos(a), math.sin(a); e = 2 / 2.9
            hz = .0238 * np.sign(ca) * abs(ca) ** e; hy = .0182 * np.sign(sa) * abs(sa) ** e
            # Wayfarer: wide flat brow, rounder and narrower below, corners swept up.
            hz *= 1 + .10 * hy / .0182; hy += .0022 * max(0, ca) * (sa > 0) * 1.0
            z.append(side * (.0316 + hz * k + np.sign(ca) * grow * abs(ca) ** .8)); y.append(-.0035 + hy * k + np.sign(sa) * grow * abs(sa) ** .8)
        return y, z
    for side in (-1, 1):
        rings = []
        for k, grow, dx in ((1, 0, -.0012), (1, .0006, .0014), (1, .0030, .0022), (1, .0040, .0008), (1, .0040, -.0016), (1, .0005, -.0022), (1, 0, -.0012)):
            y, z = outline(side, k, grow); rings.append([wrap(a, b) + np.array([dx, 0, 0]) for a, b in zip(y, z)])
        v = np.array(rings).reshape(-1, 3); t = []
        for i in range(len(rings) - 1):
            for j in range(n):
                a, b = i * n + j, i * n + (j + 1) % n; t += [[a, b, b + n], [a, b + n, a + n]]
        parts.append((v, np.array(t), FRAME))
        # Lens: three rings and a centre, a shallow dome.
        y0, z0 = outline(side, 1, .0004); cy, cz = np.mean(y0), np.mean(z0); v = [wrap(cy, cz) + np.array([.0016, 0, 0])]
        for k in (.5, 1): v += [wrap(cy + (a - cy) * k, cz + (b - cz) * k) + np.array([.0016 * (1 - k * k) - .0004, 0, 0]) for a, b in zip(y0, z0)]
        t = [[0, 1 + j, 1 + (j + 1) % n] for j in range(n)]
        for j in range(n): a, b = 1 + j, 1 + (j + 1) % n; t += [[a, a + n, b + n], [a, b + n, b]]
        parts.append((np.array(v), np.array(t), LENS))
        # Temple: from the hinge back over the ear, following the side of the head.
        side_x = lambda x, y: htree.ray_cast(Vector((c[0] + x, c[1] + y, c[2] + side * .2)), Vector((0, 0, -side)))[0]
        path = [wrap(.0125, side * .0605) + np.array([-.001, 0, 0])]
        for x, y in ((-.02, .012), (-.045, .011), (-.07, .010), (-.092, .008), (-.105, -.001), (-.116, -.016)):
            h = side_x(x, y); z = abs((h.z if h else c[2] + side * .07) - c[2]); path.append(np.array([c[0] + x, y, side * (min(z, .082) + .0022)]))
        path = np.array(path); v, t = [], []
        for i, q in enumerate(path):
            hy = [.0075, .0060, .0045, .0040, .0038, .0036, .0030][i]
            for dy, dz in ((-hy / 2, -.0012), (-hy / 2, .0012), (hy / 2, .0012), (hy / 2, -.0012)): v.append(q + np.array([0, dy, side * dz]))
        for i in range(len(path) - 1):
            for j in range(4): a, b = i * 4 + j, i * 4 + (j + 1) % 4; t += [[a, b, b + 4], [a, b + 4, a + 4]]
        t += [[len(v) - 4, len(v) - 3, len(v) - 2], [len(v) - 4, len(v) - 2, len(v) - 1]]
        parts.append((np.array(v), np.array(t), FRAME))
    # Bridge.
    v, t = [], []
    for i, z in enumerate(np.linspace(-.0095, .0095, 5)):
        q = wrap(.0065 + .002 * math.cos(z / .0095 * math.pi / 2), z)
        for dx, dy in ((-.0018, -.0022), (.0018, -.0022), (.0018, .0026), (-.0018, .0026)): v.append(q + np.array([dx, dy, 0]))
    for i in range(4):
        for j in range(4): a, b = i * 4 + j, i * 4 + (j + 1) % 4; t += [[a, b, b + 4], [a, b + 4, a + 4]]
    parts.append((np.array(v), np.array(t), FRAME))
    res = []
    for v, t, kind in parts:
        w = v.copy(); w[:, 0] += 0; w[:, 1] += c[1]; w[:, 2] += c[2]
        n_ = np.cross(w[t[:, 1]] - w[t[:, 0]], w[t[:, 2]] - w[t[:, 0]])
        # Outward winding: by signed volume for the closed shapes, forward for lenses.
        vol = np.einsum('ij,ij->i', w[t[:, 0]] - w.mean(0), n_).sum() if kind == FRAME else n_[:, 0].sum()
        if vol < 0: t = t[:, ::-1]
        ww = np.zeros((len(w), len(JS))); ww[:, J('shades')] = 1
        res.append(Part(w, t, np.zeros((len(t), 3, 2)), ww, kind, flat([.010, .0075, .006] if kind == FRAME else [.011, .012, .012]), density=.02))
    return res


shades = glasses()

# ---- Wind: how freely each strand moves ----------------------------------------------------------
htop = bvh(head)
for i, q in enumerate(hair.v):
    d = htop.find_nearest(Vector(q))[3]; hair.wind[i] = float(smooth(.010, .032, d) * smooth(.0, .07, head0(q[None])[0, 1]))

# ---- Reduce, light versions, one atlas ------------------------------------------------------------
# The shirt is reduced whole and then cut at the shoulders, so the seam stays shut and its shading runs through.
shirt = reduce(shirt, 3300); shirt.n = normals(shirt.v, shirt.t); arm = shirt.w[:, [J('upperL'), J('upperR'), J('fore0L'), J('fore0R')]].sum(1)
sleeves, torso = split(shirt, arm[shirt.t].mean(1) > .55)
# From the driver's own eyes the head is not drawn: it is cut off at the root of the neck.
head = reduce(head, 3000); head.n = normals(head.v, head.t); throat, head = split(head, head0(head.v)[head.t][:, :, 1].max(1) < -.142)
near = {'Figure': [head, eyes, reduce(hair, 3300)] + shades,
        'Limbs': [sleeves, reduce(trousers, 900), torso, strap, throat] + cuffs}
# The scalp keeps 3 mm under the reduced hair sheet, or it shows through where the two nearly touch.
sheet = near['Figure'][2]; over = BVHTree.FromPolygons(sheet.v.tolist(), sheet.t[sheet.uv[:, :, 0].mean(1) < .70].tolist()); hn = normals(head.v, head.t); sunk = 0
for i in range(len(head.v)):
    if head0(head.v[i])[1] < (.022 if abs(head0(head.v[i])[2]) > .07 else 0): continue                  # not the ears
    q = over.ray_cast(Vector(head.v[i] - hn[i] * .012), Vector(hn[i]), .017)
    if q[0] is not None and q[3] < .015: head.v[i] += hn[i] * (q[3] - .015); sunk += 1
print('scalp moved in at', sunk, 'points')


def pack(parts):
    """Pack every UV island of the near parts into the 2:1 atlas."""
    verts, tris, uvs = [], [], []; n = 0
    for p in parts:
        # Texels should follow size on the body: scale each part's islands to its density per metre.
        e = p.v[p.t]; A = np.linalg.norm(np.cross(e[:, 1] - e[:, 0], e[:, 2] - e[:, 0]), axis=1).sum()
        u = p.uv.copy(); a = np.abs(np.cross(u[:, 1] - u[:, 0], u[:, 2] - u[:, 0])).sum()
        if a < 1e-9:                                         # no source chart: one small patch
            q = e.reshape(-1, 3); q = (q - q.min(0)) / (np.ptp(q, 0).max() + 1e-9); u = q[:, [2, 1]].reshape(-1, 3, 2); a = np.abs(np.cross(u[:, 1] - u[:, 0], u[:, 2] - u[:, 0])).sum()
            p.uv = u.copy()
        k = math.sqrt(A / a) * p.density
        verts.append(p.v); tris.append(p.t + n); uvs.append(u * k * np.array([1., 1.])); n += len(p.v)
    me = bpy.data.meshes.new('atlas'); me.from_pydata(np.concatenate([p for p in verts]).tolist(), [], np.concatenate(tris).tolist()); me.update()
    lay = me.uv_layers.new(name='uv'); u = np.concatenate(uvs).reshape(-1, 2) * np.array([.5, 1.]); lay.data.foreach_set('uv', (u * .5).reshape(-1))
    ob = bpy.data.objects.new('atlas', me); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob
    for x in bpy.context.selected_objects: x.select_set(False)
    ob.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=.0025, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT'); r = np.empty(len(me.loops) * 2); me.uv_layers['uv'].data.foreach_get('uv', r); r = r.reshape(-1, 3, 2)
    bpy.data.objects.remove(ob); i = 0
    for p in parts: p.auv = r[i:i + len(p.t)]; i += len(p.t)
    print('atlas used', np.abs(np.cross(r[:, 1] - r[:, 0], r[:, 2] - r[:, 0])).sum() / 2)


pack([p for k in near for p in near[k]])


def far_of(p, target, pick=None):
    q = Part(p.v, p.t, p.auv, p.w, p.kind, p.albedo, wind=p.wind); q.src = p
    if pick is not None: q.t, q.uv = q.t[pick], q.uv[pick]
    return reduce(compact(q), target)


# From afar: an opaque hair volume (the shell without its loose cards), a plainer face and shirt.
f_, l_ = near['Figure'], near['Limbs']
card = f_[2].uv[:, :, 0].mean(1) >= .70
far = {'Figure': [far_of(f_[0], 560), far_of(f_[1], 40), far_of(f_[2], 420, ~card)] + [far_of(x, 44 if len(x.t) > 100 else 14) for x in f_[3:]],
       'Limbs': [far_of(l_[0], 260), far_of(l_[1], 180), far_of(l_[2], 420), far_of(l_[3], 60), far_of(l_[4], 60)] + [far_of(x, 60) for x in l_[5:]]}
for k in near: print(k, 'near', sum(len(p.t) for p in near[k]), [len(p.t) for p in near[k]], 'far', sum(len(p.t) for p in far[k]), [len(p.t) for p in far[k]])
# Plain hands on the wheel for rival cars and the distance (the real ones are their own mesh).
hands = json.load(open(os.path.join(bindir, 'hands.json')))
hv, ht = np.array(hands['v']).reshape(-1, 3), np.array(hands['t']).reshape(-1, 3)
hw = np.zeros((len(hv), 4)); left = hv[:, 2] < Z0
for s, i in (('L', 0), ('R', 2)):
    h = bind['hands'][i // 2]; E, Wr = np.array(h['E']), np.array(h['W']); d = Wr - E; m = left == (s == 'L')
    k = np.clip(((hv - E) @ d / (d @ d) - .85) / .3, 0, 1); hw[m, i] = 1 - k[m]; hw[m, i + 1] = k[m]
JS += ['handL', 'handR']
pad = lambda p: setattr(p, 'w', np.concatenate([p.w, np.zeros((len(p.v), len(JS) - p.w.shape[1]))], 1))
for q in near, far:
    for k in q:
        for p in q[k]: pad(p)
ww = np.zeros((len(hv), len(JS)))
for c, n in enumerate(['fore0L', 'handL', 'fore0R', 'handR']): ww[:, JS.index(n)] = hw[:, c]
glove = reduce(Part(hv, ht, np.zeros((len(ht), 3, 2)), ww, SKIN, None), 520)


# ---- Paint the atlas --------------------------------------------------------------------------------
def raster(parts):
    """For every atlas texel: which triangle covers it and where in it."""
    who = np.full((H, W), -1, np.int32); bary = np.zeros((H, W, 3), np.float32); tag = np.full((H, W), -1, np.int16)
    for pi, p in enumerate(parts):
        c = p.auv * np.array([W, H]); c[:, :, 1] = H - c[:, :, 1]
        for i, (a, b, d) in enumerate(c):
            x0, x1 = max(int(min(a[0], b[0], d[0]) - 1), 0), min(int(max(a[0], b[0], d[0]) + 2), W)
            y0, y1 = max(int(min(a[1], b[1], d[1]) - 1), 0), min(int(max(a[1], b[1], d[1]) + 2), H)
            den = (b[1] - d[1]) * (a[0] - d[0]) + (d[0] - b[0]) * (a[1] - d[1])
            if abs(den) < 1e-9 or x1 <= x0 or y1 <= y0: continue
            gx, gy = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5)
            w0 = ((b[1] - d[1]) * (gx - d[0]) + (d[0] - b[0]) * (gy - d[1])) / den; w1 = ((d[1] - a[1]) * (gx - d[0]) + (a[0] - d[0]) * (gy - d[1])) / den; w2 = 1 - w0 - w1
            # A little over the edge, so filtering never picks up the background.
            e = .75 / max(math.sqrt(abs(den)), 1); m = (w0 >= -e) & (w1 >= -e) & (w2 >= -e)
            inn = (w0 >= 0) & (w1 >= 0) & (w2 >= 0); m &= inn | (who[y0:y1, x0:x1] < 0)
            who[y0:y1, x0:x1][m] = i; tag[y0:y1, x0:x1][m] = pi; bary[y0:y1, x0:x1][m] = np.stack([w0, w1, w2], -1)[m]
    return who, tag, bary


parts = [p for k in near for p in near[k]]
who, tag, bary = raster(parts)
albedo = np.zeros((H, W, 4)); folds = np.zeros((H, W, 4)); folds[..., :2] = .5; folds[..., 2:] = 1
for pi, p in enumerate(parts):
    y, x = np.nonzero(tag == pi); tri = who[y, x]; b = bary[y, x][..., None]
    uv = (p.uv[tri] * b).sum(1); pos = (p.v[p.t[tri]] * b).sum(1)
    albedo[y, x] = p.albedo(uv, pos)
    if p.folds:
        n = sample(image(p.folds), uv)[:, :2] * 2 - 1
        # Turn the fold directions with the chart (three.js takes its tangents from the atlas UVs).
        s = p.uv[tri]; d = p.auv[tri] * np.array([W, H]) / H
        S = np.stack([s[:, 1] - s[:, 0], s[:, 2] - s[:, 0]], 2); D = np.stack([d[:, 1] - d[:, 0], d[:, 2] - d[:, 0]], 2)
        det = np.linalg.det(S); ok = np.abs(det) > 1e-12; S[~ok] = np.eye(2); Jm = D @ np.linalg.inv(S); Jm /= np.sqrt(np.abs(np.linalg.det(Jm)) + 1e-12)[:, None, None]
        folds[y, x, :2] = np.clip(np.einsum('nij,nj->ni', Jm, n), -1, 1) * .5 + .5
# Folds in the linen: the belt gathers it into short pleats along its edges, and the cloth hangs in a few broad soft ones. Faint: stronger ones read as blotches in the sun.
where = np.zeros((H, W, 3)); lift = np.zeros((H, W)); linen = np.isin(tag, [i for i, p in enumerate(parts) if p.kind == CLOTH and p.folds]); y, x = np.nonzero(linen)
for pi in np.unique(tag[linen]): m = tag == pi; q = parts[pi]; tri = who[m]; where[m] = (q.v[q.t[tri]] * bary[m][..., None]).sum(1)
mid = strap.v[:300].reshape(60, 5, 3)[12:52, 2]; run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(mid, axis=0), axis=1))]); q = where[y, x]
far_, at_belt = np.empty(len(q)), np.empty(len(q))
for i in range(0, len(q), 20000): e = np.linalg.norm(q[i:i + 20000, None] - mid[None], axis=2); j = e.argmin(1); far_[i:i + 20000] = e[np.arange(len(e)), j]; at_belt[i:i + 20000] = run[j]
# Between two points of the line the nearest one steps: ease the run by the direction along the belt.
way = mid[-1] - mid[0]; way /= np.linalg.norm(way); fine_run = q @ way
near_belt = smooth(.016, .030, far_) * np.exp(-np.clip(far_ - .024, 0, 1) / .038)
pleat = (.5 + .5 * np.cos(2 * math.pi * (fine_run / .034 + 1.1 * noise(q, 26, 3) + far_ * 7))) ** 1.6
soft = noise(q * np.array([1., .45, 1.]) + q[:, [1, 2, 0]] * .35, 34, 11)
lift[y, x] = .0016 * near_belt * pleat + .0025 * soft
albedo[y, x, :3] *= (1 - .084 * near_belt * (1 - pleat) - .049 * smooth(.45, .15, soft))[:, None]
inside = linen & np.roll(linen, 1, 0) & np.roll(linen, -1, 0) & np.roll(linen, 1, 1) & np.roll(linen, -1, 1)
for ax, ch, way_ in ((1, 0, 1), (0, 1, -1)):
    step = np.linalg.norm(np.roll(where, -1, ax) - np.roll(where, 1, ax), axis=2); rise = (np.roll(lift, -1, ax) - np.roll(lift, 1, ax)) * way_
    ok = inside & (step > 1e-5) & (step < .012); folds[..., ch][ok] = np.clip(folds[..., ch][ok] - .5 * np.clip(rise[ok] / step[ok], -1, 1), 0, 1)
# Spread the edge colours into the gaps, so mip levels do not bleed the background in.
fill = tag >= 0; rgb = albedo[..., :3].copy()
for _ in range(24):
    acc = np.zeros_like(rgb); cnt = np.zeros((H, W, 1)); fo = np.zeros((H, W, 2))
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        f = np.roll(fill, (dy, dx), (0, 1))[..., None]; acc += np.roll(rgb, (dy, dx), (0, 1)) * f; fo += np.roll(folds[..., :2], (dy, dx), (0, 1)) * f; cnt += f
    new = ~fill & (cnt[..., 0] > 0); rgb[new] = (acc / np.maximum(cnt, 1))[new]; folds[..., :2][new] = (fo / np.maximum(cnt, 1))[new]; fill |= new
albedo[..., :3] = rgb; albedo[..., 3][tag < 0] = 1
print('atlas filled', (tag >= 0).mean())


def webp(a, path, size=None, quality=86):
    im = bpy.data.images.new('o', a.shape[1], a.shape[0], alpha=True); im.alpha_mode = 'CHANNEL_PACKED'; im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.clip(a[::-1], 0, 1).astype(np.float32).reshape(-1))
    if size: im.scale(*size)
    im.filepath_raw = path + '.png'; im.file_format = 'PNG'; im.save(); return path + '.png'


tmp = os.path.splitext(out)[0]
files = [webp(albedo, tmp + '-albedo'), webp(folds[::2, ::2] if False else folds.reshape(H // 2, 2, W // 2, 2, 4).mean((1, 3)), tmp + '-folds')]

# ---- Light reaching each vertex: the figure in its seat -----------------------------------------------
cab_v = np.fromfile(os.path.join(bindir, 'cabin.pos'), np.float32).reshape(-1, 3); cab_t = np.fromfile(os.path.join(bindir, 'cabin.idx'), np.uint32).reshape(-1, 3).astype(int)
occ_v, occ_t, n = [cab_v], [cab_t], len(cab_v)
for p in parts:
    if p.kind in (FRAME, LENS): continue
    t = p.t if p.kind != HAIR else p.t[~card]; occ_v.append(p.v); occ_t.append(t + n); n += len(p.v)
tree = BVHTree.FromPolygons(np.concatenate(occ_v).tolist(), np.concatenate(occ_t).tolist())
N = 56; g = (np.arange(N) + .5) / N; ph = np.arange(N) * 2.399963; dirs = np.stack([np.sqrt(g) * np.cos(ph), np.sqrt(g) * np.sin(ph), np.sqrt(1 - g)], 1)


def light(v, n):
    o = np.empty(len(v))
    for i in range(len(v)):
        z = n[i]; x = np.cross(z, [0, 1, 0] if abs(z[1]) < .9 else [1, 0, 0]); x /= np.linalg.norm(x); y = np.cross(z, x); s = 0; q = Vector(v[i] + z * .004)
        for d in dirs @ np.stack([x, y, z]):
            hit = tree.ray_cast(q, Vector(d), .6); s += 1 if hit[0] is None else min(1, hit[3] / .6) ** 1.5 * .6
        o[i] = s / N
    return o


blur = lambda img, k: img[:img.shape[0] // k * k, :img.shape[1] // k * k].reshape(img.shape[0] // k, k, img.shape[1] // k, k, 4).mean((1, 3))
small = blur(np.concatenate([lin(albedo[..., :3]), albedo[..., 3:]], 2), 8)


def mesh(ps, atlas):
    """One vertex buffer: a vertex per (position, uv), top four weights."""
    V, NN, UV, JO, WE, CO, KI, IX = [], [], [], [], [], [], [], []; n = 0
    allv = np.concatenate([p.v for p in ps]); allt = []; o = 0
    for p in ps: allt.append(p.t + o); o += len(p.v)
    o = 0
    for p in ps:
        if p.kind == HAIR:                                                # the sheet folds under itself: every piece faces out, or the seat shows through
            a, b, d = (p.v[p.t[:, i]] for i in range(3)); inward = (np.cross(b - a, d - a) * ((a + b + d) / 3 - [face[0] - .085, face[1] + .02, face[2]])).sum(1) < 0; print('hair turned out', inward.sum(), 'of', len(inward))
            order = np.where(inward[:, None], [0, 2, 1], [0, 1, 2]); p.t = np.take_along_axis(p.t, order, 1); p.uv = np.take_along_axis(p.uv, order[:, :, None], 1)
            if getattr(p, 'auv', None) is not None: p.auv = np.take_along_axis(p.auv, order[:, :, None], 1)
        vn = normals(p.v, p.t) if p.n is None else p.n
        if p.kind == HAIR:                                                # hair takes light as a volume
            c = np.array([face[0] - .085, face[1] + .02, face[2]]); r = p.v - c; r /= np.linalg.norm(r, axis=1, keepdims=True); f = np.sign((vn * r).sum(1))[:, None]; vn = vn * np.where(f == 0, 1, f) * .45 + r * .75; vn /= np.linalg.norm(vn, axis=1, keepdims=True)
        ao = light(p.v, vn) if p.kind not in (FRAME, LENS) else np.ones(len(p.v))
        if p.kind == SKIN:                                                # roots under the hair's edge: as light as the hair over them, not a dark pit
            for i in range(len(p.v)):
                if head0(p.v[i])[1] > -.09 and htree.find_nearest(Vector(p.v[i]), .014)[0] is not None: ao[i] = max(ao[i], .5)
        key = np.concatenate([p.t.reshape(-1, 1), np.round(atlas(p).reshape(-1, 2) * 16384).astype(int)], 1)
        u, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); vi = u[:, 0]
        uv = atlas(p).reshape(-1, 2)[first]; top = np.argsort(-p.w[vi], 1)[:, :4]; w = np.take_along_axis(p.w[vi], top, 1); w /= w.sum(1, keepdims=True)
        V.append(p.v[vi]); NN.append(vn[vi]); UV.append(uv); JO.append(top); WE.append(w)
        if p.albedo is None: col = np.tile([.27, .165, .12], (len(vi), 1))
        else: col = sample(small, uv)[:, :3]
        CO.append(col * (.35 + .65 * ao[vi, None])); KI.append(np.stack([np.full(len(vi), p.kind), ao[vi], p.wind[vi], np.zeros(len(vi))], 1)); IX.append(inv.reshape(-1) + n); n += len(vi)
    c = np.concatenate
    return dict(POSITION=c(V), NORMAL=c(NN), TEXCOORD_0=c(UV), JOINTS_0=c(JO), WEIGHTS_0=c(WE), COLOR_0=c(CO), _KIND=c(KI)), IX


# Each its own mesh: the packer reorders triangles inside one.
built = {}
for k in near:
    built[k] = mesh(near[k], lambda p: p.auv); built[k + 'Far'] = mesh(far[k], lambda p: p.uv)
built['HandsFar'] = mesh([glove], lambda p: p.uv)
for k, (a, ix) in built.items(): print(k, 'vertices', len(a['POSITION']), 'triangles', sum(map(len, ix)) // 3)

# ---- GLB, written by hand: the attributes are ours --------------------------------------------------------
buf = bytearray(); views, acc = [], []


def view(b):
    while len(buf) % 4: buf.append(0)
    views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(b)}); buf.extend(b); return len(views) - 1


def accessor(a, kind, comp, dtype, lim=False, norm=False):
    a = np.ascontiguousarray(a.astype(dtype)); d = {'bufferView': view(a.tobytes()), 'componentType': comp, 'count': len(a), 'type': kind}
    if lim: d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
    if norm: d['normalized'] = True
    acc.append(d); return len(acc) - 1


meshes, nodes = [], []
for k, (a, ix) in built.items():
    ix = np.concatenate(ix)
    at_ = {'POSITION': accessor(a['POSITION'], 'VEC3', 5126, '<f4', True), 'NORMAL': accessor(a['NORMAL'], 'VEC3', 5126, '<f4'),
           'TEXCOORD_0': accessor(a['TEXCOORD_0'] * [1, -1] + [0, 1], 'VEC2', 5126, '<f4'), 'JOINTS_0': accessor(a['JOINTS_0'], 'VEC4', 5121, 'u1'),
           'WEIGHTS_0': accessor(a['WEIGHTS_0'], 'VEC4', 5126, '<f4'), 'COLOR_0': accessor(a['COLOR_0'], 'VEC3', 5126, '<f4'), '_KIND': accessor(a['_KIND'], 'VEC4', 5126, '<f4')}
    meshes.append({'name': k, 'primitives': [{'attributes': at_, 'indices': accessor(ix.reshape(-1), 'SCALAR', 5123 if len(a['POSITION']) < 65536 else 5125, '<u2' if len(a['POSITION']) < 65536 else '<u4'), 'material': 0}]})
    nodes.append({'name': k, 'mesh': len(meshes) - 1, 'extras': {'bones': JS, 'bind': [[round(x, 6) for x in bind['bones'][b]] for b in JS], 'face': [round(float(x), 5) for x in face]} if k == 'Figure' else {}})
imgs = [{'bufferView': view(open(f, 'rb').read()), 'mimeType': 'image/png', 'name': n} for f, n in zip(files, ('FigureAlbedo', 'FigureFolds'))]
while len(buf) % 4: buf.append(0)
doc = {'asset': {'version': '2.0', 'generator': 'Art/figure.py'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes, 'accessors': acc, 'bufferViews': views,
       'buffers': [{'byteLength': len(buf)}], 'images': imgs, 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}], 'textures': [{'source': 0, 'sampler': 0}, {'source': 1, 'sampler': 0}],
       'materials': [{'name': 'Figure', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0}, 'normalTexture': {'index': 1}}]}
j = json.dumps(doc, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
with open(out, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(buf)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(buf), 0x004E4942) + bytes(buf))
print('wrote', out, len(buf))
