# Forearms and hands for the driver (Tools/driver.js), from the MakeHuman
# hm08 base mesh, its default skeleton and weights. Those three assets are
# CC0 (released by Data Collection AB, Joel Palmius and Jonas Hauquier,
# September 2020; see LICENSING.md). No MakeHuman code is used.
#
# Fetch the assets (they are not committed):
#   mkdir -p ~/mh && cd ~/mh && B=https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data
#   curl -LO $B/3dobjs/base.obj -LO $B/rigs/default.mhskel -LO $B/rigs/default_weights.mhw
#   curl -L -o cauc.target $B/targets/macrodetails/caucasian-male-young.target
# Run with Blender 4.3 as a Python module (README.md):
#   ~/bvenv/bin/python Art/hands.py ~/mh Generated/hands.glb [.scratch/hands/bake]
#
# Output: one skinned mesh holding both forearms and hands (from just below
# the elbow), the MakeHuman bones from the forearm down (lowerarm01/02,
# wrist, four metacarpals, three bones per finger, the thumb's saddle joint
# finger1-1 and its two phalanges), a 1024 px skin albedo and a 1024 px
# tangent-space normal map baked from a sculpted high-resolution copy
# (knuckle creases, palm creases, nail plates and cuticles, veins on the back
# of the hand), WebP inside the GLB. Metres, glTF Y up, MakeHuman's own pose.
import bpy, bmesh, json, math, os, sys
import numpy as np
from mathutils import Vector, Matrix

src, out = sys.argv[1], sys.argv[2]
bakedir = sys.argv[3] if len(sys.argv) > 3 else None
HAND_LENGTH = .190            # wrist crease to middle fingertip, adult man
TEX = 1024

# ---- MakeHuman data ----------------------------------------------------------
verts, uvs, faces, face_uv = [], [], [], []
group = None
for line in open(os.path.join(src, 'base.obj')):
    if line.startswith('v '):
        verts.append([float(x) for x in line.split()[1:4]])
    elif line.startswith('vt '):
        uvs.append([float(x) for x in line.split()[1:3]])
    elif line.startswith('g '):
        group = line.split()[1]
    elif line.startswith('f ') and group == 'body':
        faces.append([int(t.split('/')[0]) - 1 for t in line.split()[1:]])
        face_uv.append([int(t.split('/')[1]) - 1 for t in line.split()[1:]])
UV = np.array(uvs)
V = np.array(verts)
target = os.path.join(src, 'cauc.target')
if os.path.exists(target):
    for line in open(target):
        if line[0].isdigit():
            i, dx, dy, dz = line.split()
            V[int(i)] += [float(dx), float(dy), float(dz)]
skel = json.load(open(os.path.join(src, 'default.mhskel')))
weights = json.load(open(os.path.join(src, 'default_weights.mhw')))['weights']
joint = lambda n: V[skel['joints'][n]].mean(axis=0)

KEEP = ['lowerarm01', 'lowerarm02', 'wrist'] + ['metacarpal%d' % i for i in range(1, 5)] + \
       ['finger%d-%d' % (f, j) for f in range(1, 6) for j in range(1, 4)]
bones = [b + s for s in ('.L', '.R') for b in KEEP]
head = {b: joint(skel['bones'][b]['head']) for b in bones}
tail = {b: joint(skel['bones'][b]['tail']) for b in bones}

# Per-vertex weights for the kept bones (others fold into lowerarm01).
W = {}
for b, lst in weights.items():
    for i, w in lst:
        W.setdefault(i, {})[b] = w

def side_of(b): return b[-2:]
# Keep faces from just below the elbow to the fingertips.
keep_faces, keep_uv = [], []
for s in ('.L', '.R'):
    e, w = head['lowerarm01' + s], head['wrist' + s]
    axis = (w - e) / np.linalg.norm(w - e)
    L = np.linalg.norm(w - e)
    def inside(i):
        p = V[i] - e
        t = p @ axis / L
        radial = np.linalg.norm(p - axis * (p @ axis))
        if t > 1.0:
            return any(k in W.get(i, {}) for k in bones if k.endswith(s))
        return t > .13 and radial < .55
    for f, fu in zip(faces, face_uv):
        if all(inside(i) for i in f) and all(V[i][0] * (1 if s == '.L' else -1) > 0 for i in f):
            keep_faces.append(f); keep_uv.append((fu, s))
used = sorted({i for f in keep_faces for i in f})
remap = {o: n for n, o in enumerate(used)}
P = V[used] * .1                                    # decimetres to metres
F = [[remap[i] for i in f] for f in keep_faces]

# Scale so the hand is a man's hand.
mid_tip = tail['finger3-3.R'] * .1
wrist = head['wrist.R'] * .1
scale = HAND_LENGTH / np.linalg.norm(mid_tip - wrist)
P = P * scale
for b in bones:
    head[b] = head[b] * .1 * scale
    tail[b] = tail[b] * .1 * scale
print('faces kept', len(F), 'verts', len(P), 'scale', round(scale, 3))
# A man's fingers: about 10 % more girth round each phalanx, a little for the palm.
inv = {n: o for o, n in remap.items()}
for n_i in range(len(P)):
    ws = W.get(inv[n_i], {})
    if not ws: continue
    b, w = max(ws.items(), key=lambda kv: kv[1])
    if b not in head: continue
    g = 1.10 if b.startswith('finger') else 1.05 if b.startswith('metacarpal') else 1.0
    if g == 1.0: continue
    h, t = head[b], tail[b]
    ax = (t - h) / np.linalg.norm(t - h)
    r = P[n_i] - h
    along = r @ ax
    P[n_i] = h + ax * along + (r - ax * along) * (1 + (g - 1) * min(1, w * 1.4))

# ---- Wrist and forearm girth --------------------------------------------------------
# The base mesh's forearm is a slim tube for this hand. A man's wrist just
# above the wrist bone is about 58 mm across by 42 mm deep (17 to 18 cm round,
# about 0.75 of the width across the knuckles); the forearm widens steadily
# to 27 to 29 cm round below the elbow, fullest on the thumb side (the
# brachioradialis). Each forearm vertex is scaled out from the forearm's
# axis to those sizes, blended across the wrist joint into the heel of the
# hand, with the ulnar styloid (the wrist bone on the little-finger side).
def section_frame(s):
    e, w = head['lowerarm01' + s], head['wrist' + s]
    k2, k5 = head['finger2-1' + s], head['finger5-1' + s]
    ax = (w - e) / np.linalg.norm(w - e)
    acr = k2 - k5; acr -= ax * (acr @ ax); acr /= np.linalg.norm(acr)   # toward the thumb side
    dep = np.cross(ax, acr); dep /= np.linalg.norm(dep)
    return e, w, ax, acr, dep
def measure(s, t_at):
    e, w, ax, acr, dep = section_frame(s)
    L = np.linalg.norm(w - e)
    side_v = [i for i in range(len(P)) if (P[i][0] > 0) == (s == '.L')]
    q = P[side_v] - e
    t = q @ ax / L
    m = np.abs(t - t_at) < .06
    if m.sum() < 8: return 0, 0
    x, y = q[m] @ acr, q[m] @ dep
    return np.percentile(x, 98) - np.percentile(x, 2), np.percentile(y, 98) - np.percentile(y, 2)
def knuckle_width(s):
    e, w, ax, acr, dep = section_frame(s)
    side_v = [i for i in range(len(P)) if (P[i][0] > 0) == (s == '.L')]
    k = (head['finger2-1' + s] + head['finger5-1' + s]) / 2
    q = P[side_v] - k
    # Across the four finger knuckles only (not the thumb): index to little.
    m = (np.abs(q @ ax) < .006) & (np.abs(q @ dep) < .03)
    x = q[m] @ acr
    k5 = (head['finger5-1' + s] - k) @ acr; k2 = (head['finger2-1' + s] - k) @ acr
    x = x[(x > k5 - .015) & (x < k2 + .015)]
    return x.max() - x.min()
for s in ('.L', '.R'):
    print('before', s, 'knuckles %.1f mm' % (knuckle_width(s) * 1000),
          'wrist %.1f x %.1f mm' % tuple(np.array(measure(s, .97)) * 1000),
          'mid forearm %.1f x %.1f' % tuple(np.array(measure(s, .5)) * 1000),
          'below elbow %.1f x %.1f' % tuple(np.array(measure(s, .18)) * 1000))
WRIST_W, WRIST_D = float(os.environ.get('WRIST_W', 58)), float(os.environ.get('WRIST_D', 42))
FORE_W, FORE_D = 92., 76.        # below the elbow: about 27.5 cm round
for s in ('.L', '.R'):
    e, w, ax, acr, dep = section_frame(s)
    L = np.linalg.norm(w - e)
    # Current half sizes along the forearm, sampled, for a smooth scale profile.
    ts = np.linspace(.2, 1.02, 12)
    cur = np.array([measure(s, t) for t in ts])
    ok = cur[:, 0] > 1e-3
    ts, cur = ts[ok], cur[ok]
    want = np.array([[np.interp(t, [.15, .55, .97, 1.08], [FORE_W, (FORE_W + WRIST_W) / 2 + 6, WRIST_W, WRIST_W]),
                      np.interp(t, [.15, .55, .97, 1.08], [FORE_D, (FORE_D + WRIST_D) / 2 + 4, WRIST_D, WRIST_D * 1.02])] for t in ts]) / 1000
    k = np.where(cur > 1e-4, want / np.maximum(cur, 1e-4), 1)
    k = np.clip(k, 1, 1.6)
    for i in range(len(P)):
        if (P[i][0] > 0) != (s == '.L'): continue
        q = P[i] - e
        t = q @ ax / L
        if t < .05: continue
        # Blend to nothing across the heel of the hand (t 1.0 to 1.16).
        fade = 1 - np.clip((t - 1.0) / .16, 0, 1) ** 1.5
        if fade <= 0: continue
        kx = 1 + (np.interp(t, ts, k[:, 0]) - 1) * fade
        ky = 1 + (np.interp(t, ts, k[:, 1]) - 1) * fade
        x, y = q @ acr, q @ dep
        c = e + ax * (q @ ax)
        # The section's own centre (not the bone line) stays put.
        P[i] = c + acr * x * kx + dep * y * ky
    # Muscle on the thumb side of the upper forearm, the ulnar styloid at the wrist.
    for i in range(len(P)):
        if (P[i][0] > 0) != (s == '.L'): continue
        q = P[i] - e
        t = q @ ax / L
        x, y = q @ acr, q @ dep
        r = np.hypot(x, y) + 1e-9
        c = e + ax * (q @ ax)
        bulge = .0045 * np.exp(-((t - .3) / .2) ** 2) * max(0, x / r) ** 2
        # Styloid: back and little-finger side, just above the wrist crease.
        dorsal = -y / r if True else 0
        sty = .0028 * np.exp(-((t - .93) / .04) ** 2) * np.exp(-((np.arctan2(y, -x) - .6) / .45) ** 2)
        P[i] = P[i] + (np.array([x, y]) / r) @ np.array([acr, dep]) * (bulge + sty)
for s in ('.L', '.R'):
    print('after ', s, 'knuckles %.1f mm' % (knuckle_width(s) * 1000),
          'wrist %.1f x %.1f mm' % tuple(np.array(measure(s, .97)) * 1000),
          'mid forearm %.1f x %.1f' % tuple(np.array(measure(s, .5)) * 1000),
          'below elbow %.1f x %.1f' % tuple(np.array(measure(s, .18)) * 1000))

# Bring the distal joint toward the thumb knuckle. Keep the same
# hierarchy, rolls and weight groups. The driver measures both lengths
# from the exported hand when solving the contact arcs.
THUMB_TRIM = .0065
for s in ('.L', '.R'):
    prox, tip = 'finger1-2'+s, 'finger1-3'+s
    axis = tail[prox] - head[prox]
    shift = THUMB_TRIM * axis / np.linalg.norm(axis)
    tail[prox] -= shift
    head[tip] -= shift
    tail[tip] -= shift

# ---- Blender scene -------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
to_b = lambda p: Vector((p[0], -p[2], p[1]))        # MakeHuman Y up → Blender Z up
mesh = bpy.data.meshes.new('Hands')
mesh.from_pydata([tuple(to_b(p)) for p in P], [], F)
mesh.update()
# MakeHuman's own UVs for the arms and hands, each side's islands scaled
# to fill half of the atlas (left hand on the left half).
uvl = mesh.uv_layers.new(name='UVMap')
for s, x0 in (('.L', 0.), ('.R', .5)):
    ids = sorted({u for fu, ss in keep_uv if ss == s for u in fu})
    lo, hi = UV[ids].min(axis=0), UV[ids].max(axis=0)
    k = min(.49 / (hi[0] - lo[0]), .98 / (hi[1] - lo[1]))
    for poly, (fu, ss) in zip(mesh.polygons, keep_uv):
        if ss != s: continue
        for li, u in zip(poly.loop_indices, fu):
            uvl.data[li].uv = (x0 + .005 + (UV[u][0] - lo[0]) * k, .01 + (UV[u][1] - lo[1]) * k)
obj = bpy.data.objects.new('Hands', mesh)
bpy.context.scene.collection.objects.link(obj)

arm_data = bpy.data.armatures.new('Arms')
arm = bpy.data.objects.new('Arms', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = {}
for b in bones:
    e = arm_data.edit_bones.new(b)
    e.head, e.tail = to_b(head[b]), to_b(tail[b])
    eb[b] = e
for b in bones:
    parent = skel['bones'][b]['parent']
    if parent in eb:
        eb[b].parent = eb[parent]
        eb[b].use_connect = False
# Rolls: a consistent palm-facing frame per side (not needed for skinning,
# kept tidy for inspection in Blender).
bpy.ops.armature.select_all(action='SELECT')
bpy.ops.armature.calculate_roll(type='GLOBAL_NEG_Z')
bpy.ops.object.mode_set(mode='OBJECT')

# Vertex groups.
for b in bones:
    obj.vertex_groups.new(name=b)
for o_i, n_i in remap.items():
    ws = {k: v for k, v in W.get(o_i, {}).items()}
    s = '.L' if P[n_i][0] > 0 else '.R'
    kept = {}
    for k, v in ws.items():
        name = k if k in bones else 'lowerarm01' + s
        if name.endswith(s):
            kept[name] = kept.get(name, 0) + v
    if not kept:
        kept = {'lowerarm01' + s: 1}
    top = sorted(kept.items(), key=lambda kv: -kv[1])[:4]
    tot = sum(v for _, v in top)
    for k, v in top:
        obj.vertex_groups[k].add([n_i], v / tot, 'REPLACE')

# ---- Low mesh: one Catmull-Clark level, then decimate ---------------------------
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
sub = obj.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 1
bpy.ops.object.modifier_apply(modifier='sub')
dec = obj.modifiers.new('dec', 'DECIMATE'); dec.ratio = .39; dec.use_symmetry = False
bpy.ops.object.modifier_apply(modifier='dec')
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.object.mode_set(mode='OBJECT')
for p in mesh.polygons:
    p.use_smooth = True
print('low triangles', len(mesh.polygons))
# MakeHuman's UV islands, packed into one atlas for both arms.
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, margin=.006)
bpy.ops.object.mode_set(mode='OBJECT')


# ---- Skin maps: painted in texel space (Art/skin.py) ---------------------------------
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skin
from PIL import Image
mesh = obj.data
n = len(mesh.vertices)
co = np.zeros(n * 3); mesh.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
vn = np.zeros(n * 3); mesh.vertices.foreach_get('normal', vn); vn = vn.reshape(-1, 3)
gnames = [g.name for g in obj.vertex_groups]
vbone = np.zeros(n, int)
for v in mesh.vertices:
    best, bw = 0, -1
    for g in v.groups:
        if g.weight > bw: bw, best = g.weight, g.group
    vbone[v.index] = best
mesh.calc_loop_triangles()
tris = np.array([t.vertices[:] for t in mesh.loop_triangles])
uvl = mesh.uv_layers.active.data
tri_uv = np.array([[uvl[l].uv[:] for l in t.loops] for t in mesh.loop_triangles])
H = {b: np.array(to_b(head[b])) for b in bones}
T = {b: np.array(to_b(tail[b])) for b in bones}
frames = {}
for s in ('.L', '.R'):
    wr = H['wrist' + s]; midk = H['finger3-1' + s]
    fwd = (midk - wr) / np.linalg.norm(midk - wr)
    across = H['finger2-1' + s] - H['finger5-1' + s]; across -= fwd * (across @ fwd); across /= np.linalg.norm(across)
    palm = np.cross(fwd, across); palm /= np.linalg.norm(palm)
    th = T['finger1-3' + s] - wr
    if th @ palm < 0: palm = -palm
    frames[s] = (fwd, across, palm)
def sculpt(co, normals, H, T, frames):
    """Shape the final triangulation in mm. Preserve the bind joints and
    palmar bearing surfaces sampled by the grip solver."""
    unit = lambda v: v / np.linalg.norm(v)
    bell = lambda x: np.exp(-x*x)
    for s in ('.L', '.R'):
        fw, ac, palm = frames[s]
        wrist = H['wrist' + s]
        # Shorten the shaft only, translating the whole tip rigidly.
        joint = H['finger1-2'+s]
        axis = unit(H['finger1-3'+s] - joint)
        d = co-joint
        t = d @ axis
        r = np.linalg.norm(d-t[:, None]*axis, axis=1)
        blend = skin.smoothstep(.002, .035, t) * (1-skin.smoothstep(.021,.031,r))
        co -= (THUMB_TRIM*blend)[:, None]*axis
        q = (co - wrist) * 1000
        x, y, z = q @ ac, q @ fw, q @ palm
        back = skin.smoothstep(.04, .75, -normals @ palm)
        # Separate the metacarpal heads with shallow valleys. Give the
        # index a wider shoulder and let the little finger fall away.
        h = np.zeros(len(q))
        for f, rise in enumerate((2.3, 2.0, 1.65, 1.15), 2):
            k = (H[f'finger{f}-1{s}'] - wrist) * 1000
            dx, dy = x - k @ ac, y - k @ fw
            h += rise * bell((dx + .14*dy)/9) * bell((dy+3)/12)
            h -= 1.25 * bell((dx+10)/5) * bell((dy+8)/17)
            # Narrow the shaft between the first two joints, easing out
            # into the dorsal hood over the bent interphalangeal joint.
            pip = (H[f'finger{f}-2{s}'] - wrist) * 1000
            h += bell((x-pip@ac)/8) * bell((y-pip@fw)/6)
            h -= .8 * bell(dx/8) * bell((dy-14)/7)
        # First dorsal interosseous, web and thenar eminence. Sweep the
        # hollow diagonally back to the wrist instead of a round dimple.
        h += 3.8 * bell((x-30+.22*(y-62))/14) * bell((y-62)/24)
        h -= 1.5 * bell((x-16+.21*(y-54))/6) * bell((y-54)/24)
        # The eye sees the radial side before the knuckles when the
        # hand is high. Cut the hollow behind the first metacarpal
        # between the thumb extensors and flatten the thenar flank.
        radial_side = skin.smoothstep(-.2,.7,normals @ ac)
        valley = bell((x-24-.48*y)/9) * bell((y-20)/17) * bell((z+6)/14)
        flank = bell((x-42)/15) * bell((y-34)/16) * bell((z-9)/20)
        crest = bell((x-18-.54*y)/5) * bell((y-25)/22)
        h += 1.65*crest - 2.4*valley
        side = -2.6*valley - 3.25*flank + 1.5*bell((y-49)/7)*bell((x-49)/12)
        delta = (h*back + side*radial_side)[:, None] * normals
        web = bell((x-39)/13) * bell((y-67)/14) * bell((z-16)/20)
        delta += web[:, None] * (3.4*ac + 3.2*fw - 1.6*palm)
        # Broad thumb root, narrower waist, raised IP and a shorter,
        # rounded pulp. Work in each distal bone's own frame so the
        # finger tips taper across the nail without thinning the pads.
        for f in range(1, 6):
            key = f'finger{f}-3{s}'
            axis = unit(T[key] - H[key])
            r = (co-H[key])*1000
            along = r @ axis
            radial = r - along[:, None]*axis
            radius = np.linalg.norm(radial, axis=1)
            mask = 1 - skin.smoothstep(12, 17, radius)
            lateral = unit(np.cross(palm, axis)) * (1 if s == '.L' else -1)
            if f == 1:
                h = 2.1*bell((along+27)/11) - 1.05*bell((along+12)/6) + 1.2*bell(along/5)
                delta += (mask*h*skin.smoothstep(-.1,.65,normals@lateral))[:, None]*normals
                # Flatten the load-bearing side of the pad just beyond
                # the IP joint, where the paddle squeeze rolls it in.
                load = bell((along-4)/8) * skin.smoothstep(6, 12, -radial@lateral)
                load *= 1 - skin.smoothstep(18, 24, radius)
                delta -= (.34*load)[:, None]*normals
                delta -= (mask*2.35*skin.smoothstep(2,30,along))[:, None]*axis
                lateral = unit(np.cross(axis, lateral))
            taper = skin.smoothstep(2, 20, along) * mask
            delta -= ((.055 if f == 1 else .09)*taper*(radial @ lateral))[:, None]*lateral
        # Blend the thick carpal section into the metacarpal shafts.
        # Flatten mainly the back. Preserve the wrist contour,
        # the distal contact pads, and the relief over the knuckles.
        shaft = skin.smoothstep(-5,30,y)*skin.smoothstep(103,75,y)*skin.smoothstep(43,28,x)
        inset = 6.5*skin.smoothstep(6,-12,z) - 2*skin.smoothstep(5,21,z)*skin.smoothstep(85,62,y)
        delta += (shaft*inset)[:, None]*palm
        co += delta * .001

sculpt(co, vn, H, T, frames)
mesh.vertices.foreach_set('co', co.ravel())
mesh.update()
mesh.vertices.foreach_get('normal', vn.ravel())
albedo_px, normal_px = skin.paint(co, vn, tris, tri_uv, vbone, gnames, H, T, frames, TEX)
hair, thin = skin.vertex_masks(co, vn, vbone, gnames, H, frames)
mask = mesh.color_attributes.new('Mask', 'FLOAT_COLOR', 'POINT')
mask.data.foreach_set('color', np.c_[hair, thin, np.zeros(n), np.ones(n)].ravel())
mesh.color_attributes.active_color = mask
webp = {}
for name, px in (('HandAlbedo', albedo_px), ('HandNormal', normal_px)):
    im = Image.fromarray(px[::-1], 'RGBA')            # PIL row 0 is the top (V = 1)
    if bakedir:
        os.makedirs(bakedir, exist_ok=True); im.save(os.path.join(bakedir, name + '.png'))
    import io
    buf = io.BytesIO(); im.save(buf, 'WEBP', quality=86, alpha_quality=90, method=6); webp[name] = buf.getvalue()
    print(name, len(webp[name]), 'bytes webp')
def image(name, px, colorspace):
    img = bpy.data.images.new(name, TEX, TEX, alpha=True, float_buffer=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set((px.astype(np.float32) / 255).ravel())
    return img
albedo, normal = image('HandAlbedo', albedo_px, 'sRGB'), image('HandNormal', normal_px, 'Non-Color')
ml = bpy.data.materials.new('Skin'); ml.use_nodes = True
lt = ml.node_tree; lb = lt.nodes['Principled BSDF']
lb.inputs['Roughness'].default_value = .5
tex = lt.nodes.new('ShaderNodeTexImage'); tex.image = albedo
ntex = lt.nodes.new('ShaderNodeTexImage'); ntex.image = normal
nm = lt.nodes.new('ShaderNodeNormalMap')
lt.links.new(tex.outputs['Color'], lb.inputs['Base Color'])
lt.links.new(ntex.outputs['Color'], nm.inputs['Color'])
lt.links.new(nm.outputs['Normal'], lb.inputs['Normal'])
obj.data.materials.append(ml)

# ---- Skin and export ---------------------------------------------------------------
mod = obj.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
obj.parent = arm
for o in bpy.context.selected_objects: o.select_set(False)
obj.select_set(True); arm.select_set(True)
bpy.context.view_layer.objects.active = arm
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_skins=True,
                          export_animations=False, export_image_format='WEBP', export_image_quality=82,
                          export_normals=True, export_tangents=False, export_yup=True,
                          export_all_influences=False, export_def_bones=False, export_rest_position_armature=True,
                          export_vertex_color='ACTIVE')
# The exporter writes RGB images; put back the RGBA WebP (cavity and roughness in alpha).
import struct
def patch_images(path, images):
    raw = open(path, 'rb').read()
    jlen = struct.unpack('<I', raw[12:16])[0]
    gl = json.loads(raw[20:20 + jlen])
    bin_ = raw[20 + jlen + 8:]
    views, out = gl['bufferViews'], bytearray()
    img_view = {im['bufferView']: im for im in gl.get('images', [])}
    for i, v in enumerate(views):
        data = bin_[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
        im = img_view.get(i)
        if im is not None and im.get('name') in images:
            data = images[im['name']]; im['mimeType'] = 'image/webp'
        while len(out) % 4: out.append(0)
        v['byteOffset'] = len(out); v['byteLength'] = len(data); out += data
    while len(out) % 4: out.append(0)
    gl['buffers'][0]['byteLength'] = len(out)
    js = json.dumps(gl, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(out)) + b'BIN\x00' + bytes(out))
patch_images(out, webp)
print('wrote', out, os.path.getsize(out), 'bytes')
