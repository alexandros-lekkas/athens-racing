# Skin maps for the driver's forearms and hands (Art/hands.py), painted in
# texel space with numpy: every texel of the 1024 px atlas is mapped back to
# its point on the low mesh (UV rasterisation), and colour, relief and
# roughness are computed from that point's place on the hand: which bone,
# how far along it, whether it faces the back of the hand or the palm.
#
#   albedo RGBA: linear-light skin colour stored sRGB; alpha = cavity (1 open
#                skin, darker in creases, wrinkles and round the nails)
#   normal RGBA: tangent-space relief (+X along U, +Y along Blender V, as
#                Blender bakes it); alpha = roughness
#
# Relief that is finer than a texel (pores, the fine diamond lines, hair) is
# left to the shader in Tools/driver.js, which draws it from the bind-pose
# position at any distance.
#
# Light-olive Mediterranean skin, reddening over the knuckles and fingertips,
# paler and pinker on the palm, nail beds, lunulae and free edges, the dorsal
# venous network and the extensor tendons on the back of the hand, the
# dorsal wrinkles over each finger joint and the palmar flexion creases.
import math
import numpy as np


def srgb(c):
    return (np.asarray(c, float) / 255.) ** 2.2


def to_srgb8(c):
    return (np.clip(c, 0, 1) ** (1 / 2.2) * 255 + .5).astype(np.uint8)


# ---- Rasterise the atlas -------------------------------------------------------------
def raster(tri_uv, size):
    """Per texel: the triangle that covers it (-1 for none) and barycentrics."""
    tid = np.full((size, size), -1, np.int32)
    bary = np.zeros((size, size, 3), np.float32)
    for t in range(len(tri_uv)):
        a, b, c = tri_uv[t] * size - .5          # texel centres at integer coords
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int)
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, size - 1), min(y1, size - 1)
        if x1 < x0 or y1 < y0:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12:
            continue
        l0 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
        l1 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
        l2 = 1 - l0 - l1
        m = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
        tid[Y[m], X[m]] = t
        bary[Y[m], X[m]] = np.stack([l0[m], l1[m], l2[m]], -1)
    return tid, bary


def dilate(arr, mask, steps):
    """Grow covered texels outward (so filtering never reads the background)."""
    arr = arr.copy()
    mask = mask.copy()
    for _ in range(steps):
        acc = np.zeros_like(arr, dtype=np.float64)
        cnt = np.zeros(mask.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            m = np.roll(np.roll(mask, dy, 0), dx, 1)
            v = np.roll(np.roll(arr, dy, 0), dx, 1)
            acc += np.where(m[..., None] if arr.ndim == 3 else m, v, 0)
            cnt += m
        grow = (~mask) & (cnt > 0)
        if arr.ndim == 3:
            arr[grow] = (acc[grow] / cnt[grow][:, None]).astype(arr.dtype)
        else:
            arr[grow] = (acc[grow] / cnt[grow]).astype(arr.dtype)
        mask = mask | grow
    return arr


def blur(img, r):
    """Separable box blur, applied twice (close to a Gaussian)."""
    out = img.astype(np.float64)
    for _ in range(2):
        for ax in (0, 1):
            acc = np.zeros_like(out)
            for k in range(-r, r + 1):
                acc += np.roll(out, k, ax)
            out = acc / (2 * r + 1)
    return out


# ---- Noise ---------------------------------------------------------------------------
def value_noise(p, freq, seed):
    """Smooth 3D value noise in [-1, 1] at points p (N,3), `freq` cells per metre."""
    rng = np.random.default_rng(seed)
    perm = rng.permutation(256)
    vals = rng.uniform(-1, 1, 256)
    q = p * freq + rng.uniform(0, 100, 3)
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)

    def h(dx, dy, dz):
        return vals[perm[(perm[(perm[(i[:, 0] + dx) & 255] + i[:, 1] + dy) & 255] + i[:, 2] + dz) & 255]]
    x00 = h(0, 0, 0) * (1 - f[:, 0]) + h(1, 0, 0) * f[:, 0]
    x10 = h(0, 1, 0) * (1 - f[:, 0]) + h(1, 1, 0) * f[:, 0]
    x01 = h(0, 0, 1) * (1 - f[:, 0]) + h(1, 0, 1) * f[:, 0]
    x11 = h(0, 1, 1) * (1 - f[:, 0]) + h(1, 1, 1) * f[:, 0]
    y0 = x00 * (1 - f[:, 1]) + x10 * f[:, 1]
    y1 = x01 * (1 - f[:, 1]) + x11 * f[:, 1]
    return y0 * (1 - f[:, 2]) + y1 * f[:, 2]


def fbm(p, freq, seed, octaves=4):
    s, a, tot = 0, 1, 0
    for o in range(octaves):
        s = s + a * value_noise(p, freq * 2 ** o, seed + o)
        tot += a
        a *= .5
    return s / tot


def gauss(x, w):
    return np.exp(-(x / w) ** 2)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---- Painting -------------------------------------------------------------------------
def paint(co, vnor, tris, tri_uv, vbone, bone_names, H, T, frames, size=1024, seed=7):
    """co, vnor: (V,3) low-mesh positions and normals (Blender, metres).
    tris: (T,3) vertex indices; tri_uv: (T,3,2) UVs. vbone: (V,) dominant bone
    index into bone_names. H, T: bone heads and tails. frames[side] = (fwd,
    across, palm). Returns albedo RGBA, normal RGBA (uint8, row 0 = V 0) and
    per-vertex masks (hair, thin)."""
    tid, bary = raster(tri_uv, size)
    cover = tid >= 0
    ti = np.where(cover, tid, 0)
    # Per-texel attributes (covered texels only, flattened).
    idx = np.nonzero(cover.ravel())[0]
    tsel = ti.ravel()[idx]
    bsel = bary.reshape(-1, 3)[idx].astype(np.float64)
    vi = tris[tsel]                                       # (n,3)
    P = (co[vi] * bsel[..., None]).sum(1)
    N = (vnor[vi] * bsel[..., None]).sum(1)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    corner = bsel.argmax(1)
    B = vbone[vi[np.arange(len(vi)), corner]]
    n = len(idx)
    print('skin texels', n, 'of', size * size)

    # Tangent frame per triangle: dP/du, dP/dv and the gradients of u and v.
    p0, p1, p2 = co[tris[:, 0]], co[tris[:, 1]], co[tris[:, 2]]
    u0, u1, u2 = tri_uv[:, 0], tri_uv[:, 1], tri_uv[:, 2]
    e1, e2 = p1 - p0, p2 - p0
    d1, d2 = u1 - u0, u2 - u0
    det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    det = np.where(np.abs(det) < 1e-14, 1e-14, det)
    Pu = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / det[:, None]
    Pv = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) / det[:, None]
    # Gradients of u and v on the surface: the dual basis of (Pu, Pv).
    g11, g12, g22 = (Pu * Pu).sum(1), (Pu * Pv).sum(1), (Pv * Pv).sum(1)
    gd = g11 * g22 - g12 * g12
    gd = np.where(gd < 1e-20, 1e-20, gd)
    Gu = (Pu * g22[:, None] - Pv * g12[:, None]) / gd[:, None]
    Gv = (Pv * g11[:, None] - Pu * g12[:, None]) / gd[:, None]
    tex_m = np.sqrt(np.abs(det)) / np.sqrt(np.linalg.norm(np.cross(e1, e2), axis=1) + 1e-20)
    print('texel size on the hand (mm):', np.round(np.percentile(1 / (tex_m * size) * 1000, [10, 50, 90]), 3))

    # ---- Regions -----------------------------------------------------------------------
    names = np.array(bone_names)
    bname = names[B]
    side = np.array([s[-2:] for s in bname])
    kind = np.array([s.split('.')[0] for s in bname])
    finger = np.array([int(k[6]) if k.startswith('finger') else 0 for k in kind])
    is_fore = np.char.startswith(kind.astype(str), 'lowerarm')
    is_hand = (kind == 'wrist') | np.char.startswith(kind.astype(str), 'metacarpal')
    is_fing = finger > 0
    palm = np.zeros((n, 3)); fwd = np.zeros((n, 3)); across = np.zeros((n, 3))
    for s in ('.L', '.R'):
        m = side == s
        fwd[m], across[m], palm[m] = frames[s]
    dors = -(N * palm).sum(1)                               # +1 back of the hand, -1 palm

    # Height (metres), colour (linear), roughness, cavity.
    h = np.zeros(n)
    rough = np.full(n, .5)

    BASE = srgb((177, 139, 116))
    FORE = srgb((175, 139, 114))
    INNER = srgb((207, 172, 146))
    PALM = srgb((201, 155, 137))
    KNUCK = srgb((169, 104, 89))
    TIP = srgb((206, 142, 122))
    NAIL = srgb((204, 148, 139))
    LUNULA = srgb((232, 204, 194))
    EDGE = srgb((236, 226, 212))
    VEIN = srgb((132, 140, 148))

    col = np.tile(BASE, (n, 1))
    # Forearm: a little more sun on the back, paler on the inside.
    for s in ('.L', '.R'):
        m = side == s
        along = (P[m] - H['wrist'+s]) @ frames[s][0]
        arm = FORE + (INNER - FORE) * smoothstep(-.1, -.8, dors[m])[:, None]
        col[m] += (arm-BASE) * smoothstep(.02,-.04,along)[:, None]
        # Palm and the palmar side of the fingers.
        weight = smoothstep(-.05, -.6, dors[m]) * smoothstep(-.025,.025,along)
        col[m] += (PALM-col[m]) * weight[:, None]

    joints = {}
    for s in ('.L', '.R'):
        for f in range(1, 6):
            chain = [H['finger%d-%d%s' % (f, j, s)] for j in (1, 2, 3)] + [T['finger%d-3%s' % (f, s)]]
            joints[(s, f)] = np.array(chain)

    redness = np.zeros(n)
    crease_d = np.zeros(n)          # dorsal wrinkles (cavity)
    nail_w = np.zeros(n)
    nail_col = np.zeros((n, 3))
    tipw = np.zeros(n)
    for (s, f), J in joints.items():
        m = (side == s) & (finger == f)
        if not m.any():
            continue
        p = P[m]
        # Segment the texel lies on: nearest segment of the chain.
        best = np.full(len(p), 1e9); along = np.zeros(len(p)); seg = np.zeros(len(p), int)
        radial = np.zeros((len(p), 3)); L = np.zeros(len(p))
        for j in range(3):
            a, b = J[j], J[j + 1]
            ax = (b - a) / np.linalg.norm(b - a)
            t = (p - a) @ ax
            tt = np.clip(t, 0, np.linalg.norm(b - a))
            d = np.linalg.norm(p - (a + tt[:, None] * ax), axis=1)
            better = d < best
            best[better] = d[better]; along[better] = t[better]; seg[better] = j
            radial[better] = (p - (a + t[:, None] * ax))[better]
            L[better] = np.linalg.norm(b - a)
        nn = N[m]
        pl = palm[m]
        if f == 1:
            # The thumb's nail faces away from its pad: its own dorsal axis is
            # perpendicular to the thumb and to the hand's across axis.
            ax = (J[3] - J[1]) / np.linalg.norm(J[3] - J[1])
            dvec = np.cross(ax, frames[s][1])
            # Orient it toward the back of the hand.
            if dvec @ frames[s][2] > 0:
                dvec = -dvec
            dvec -= ax * (dvec @ ax)
            dvec /= np.linalg.norm(dvec)
            # The thumb is pronated about 70° from the fingers: blend toward
            # the lateral direction (away from the index).
            lat = np.cross(ax, dvec)
            if lat @ (J[0] - frames[s][1] * 0 - joints[(s, 2)][0]) < 0:
                lat = -lat
            dvec = dvec * math.cos(math.radians(55)) + lat * math.sin(math.radians(55))
            dd = nn @ dvec
        else:
            dd = -(nn * pl).sum(1)
        u = along / L                                     # 0 at the joint, 1 at the next
        # Joint positions in axial distance: 0 (MCP for seg 0) etc.
        hh = np.zeros(len(p))
        rr = np.zeros(len(p))
        cav = np.zeros(len(p))
        # Distance (m) from the proximal joint of this segment and from the distal one.
        dprox = along
        ddist = L - along
        dors_side = smoothstep(.15, .65, dd)
        palm_side = smoothstep(-.2, -.6, dd)
        # Dorsal wrinkles over PIP (joint at start of seg 1) and DIP (start of seg 2),
        # seen from both segments: the signed axial distance to the joint.
        for jn, nlines, spread, depth in ((1, 5, .0055, .00007), (2, 3, .0035, .00005)):
            dj = np.where(seg == jn, dprox, np.where(seg == jn - 1, -ddist, 1.))
            env = gauss(dj, spread) * dors_side
            # Concentric arcs: lines bend toward the tip off the midline.
            lateral = np.linalg.norm(radial, axis=1) * np.sqrt(np.clip(1 - dd * dd, 0, 1))
            w = dj + 1.2 * lateral ** 2 / .01
            lines = np.cos(w / .0011 * 2 * math.pi) * .5 + .5
            hh -= depth * env * lines ** 3
            cav += .55 * env * lines ** 3
            rr += .35 * env
        # Over the MCP knuckle: a couple of soft lines and redness.
        dj = np.where(seg == 0, dprox, 1.)
        envm = gauss(dj + .002, .006) * dors_side
        hh -= .00004 * envm * (np.cos(dj / .0016 * 2 * math.pi) * .5 + .5) ** 2
        # Palmar flexion creases: one or two deep lines at each joint.
        for jn in (0, 1, 2):
            dj = np.where(seg == jn, dprox, np.where(seg == jn - 1, -ddist, 1.)) - (.0035 if jn == 0 else .0005)
            line = gauss(dj, .0006) + (.6 * gauss(dj - .0022, .0005) if jn > 0 else 0)
            hh -= .00018 * line * palm_side
            cav += .8 * line * palm_side
        # Redness: knuckles (PIP and DIP and MCP) on the back, the whole distal pad.
        rk = (gauss(np.where(seg == 1, dprox, np.where(seg == 0, -ddist, 1.)), .006) +
              .8 * gauss(np.where(seg == 2, dprox, np.where(seg == 1, -ddist, 1.)), .005) +
              .8 * envm) * dors_side
        tipz = np.where(seg == 2, smoothstep(.15, .9, u), 0)
        redness[m] = np.maximum(redness[m], np.clip(rk, 0, 1) * .8)
        tipw[m] = tipz * (1 - .5 * dors_side)
        # Project onto the distal nail bed in mm. A mask from the
        # surface normal alone breaks up over the rolled lateral folds.
        axis = J[3] - J[2]
        axis /= np.linalg.norm(axis)
        lateral = np.cross(frames[s][2], axis)
        lateral /= np.linalg.norm(lateral)
        dorsal = np.cross(lateral, axis)
        if f == 1:
            # The thumb nail faces radially, with a slight dorsal roll.
            radial_out = lateral if s == '.L' else -lateral
            dorsal = .96 * radial_out + .28 * dorsal
            lateral = np.cross(axis, dorsal)
        cross = ((p-J[2]) @ lateral) * 1000
        length = ((p-J[2]) @ axis) * 1000
        width = (7.2, 5.85, 6.05, 5.65, 4.65)[f-1]
        end = (25., 25., 25., 25.5, 19.2)[f-1]
        start = (9., 11.6, 11., 12., 8.8)[f-1]
        u = (length-start)/(end-start)
        v = (cross - .35 * (u-.5)) / width
        # Superellipse with a curved cuticle, squarer trimmed edge and
        # a slight flare at the distal end.
        side_dist = abs(v) / (.94 + .06 * np.clip(u, 0, 1))
        boundary = (1 - (side_dist**3.6 + abs(2*u-1)**3.6)**(1/3.6)) * width
        top = smoothstep(.05, .48, nn @ dorsal) * (seg == 2)
        plate = smoothstep(-.35, .45, boundary) * top
        groove = gauss(boundary+.35, .46) * top
        hh += .00026 * plate * (1 - .34*np.clip(v*v, 0, 1)) - .00012 * groove
        cav += .36 * groove
        rr -= .24 * plate
        lun = smoothstep(.19, .07, u + .16*v*v)
        free = smoothstep(.87, .94, u + .075*v*v)
        nc = NAIL + (LUNULA-NAIL) * (.37*lun[:, None])
        nail_col[m] = nc + (EDGE-nc) * (.72*free[:, None])
        nail_w[m] = plate
        redness[m] = np.maximum(redness[m], groove)
        if np.count_nonzero(plate > .5) < 60:
            raise ValueError(f'Incomplete nail plate on {s} digit {f}')
        h[m] += hh
        rough[m] += rr
        crease_d[m] += cav

    # Back of the hand: extensor tendons from the wrist to each knuckle, the
    # dorsal venous network, and the forearm's superficial veins.
    for s in ('.L', '.R'):
        fw, ac, pl = frames[s]
        wr = H['wrist' + s]
        # Wrist centre and knuckles (MCP) of fingers 2..5.
        knuck = [H['finger%d-1%s' % (f, s)] for f in (2, 3, 4, 5)]
        m = (side == s) & (is_hand | is_fore | ((finger >= 2) & True))
        p = P[m]
        dd = dors[m]
        dside = smoothstep(.2, .7, dd)
        hh = np.zeros(len(p)); vt = np.zeros(len(p))
        # Tendons: segments from a point near the wrist centre fanning to the knuckles.
        base = wr + fw * .012
        for k, kn in enumerate(knuck):
            a = base + ac * (.004 * (1.5 - k))
            b = kn - fw * .004
            ax = (b - a); Ln = np.linalg.norm(ax); ax /= Ln
            t = np.clip((p - a) @ ax / Ln, 0, 1)
            q = a + (t * Ln)[:, None] * ax
            d = p - q
            d -= pl * (d @ pl)[:, None]
            dist = np.linalg.norm(d, axis=1)
            fade = smoothstep(0, .35, t) * (1 - smoothstep(.85, 1.02, t))
            hh += .00055 * gauss(dist, .0024) * fade * dside
        # Veins: a few wandering curves on the back of the hand and up the forearm.
        rng = np.random.default_rng(11 if s == '.L' else 13)
        el = H['lowerarm01' + s]
        fore_ax = (wr - el) / np.linalg.norm(wr - el)
        paths = []
        # Dorsal venous arch across the metacarpals, with branches up toward the wrist.
        k2, k5 = knuck[0], knuck[3]
        mid = (k2 + k5) / 2 - fw * .028
        arch = [k5 - fw * .03 + ac * .002, mid - fw * .006, k2 - fw * .026 - ac * .004]
        paths.append(arch)
        paths.append([mid - fw * .006, mid - fw * .03 + ac * .006, wr + ac * .01 - fw * .005, wr - fore_ax * .05 + ac * .012])
        paths.append([k5 - fw * .03, wr - ac * .016, wr - fore_ax * .06 - ac * .018, wr - fore_ax * .14 - ac * .012])
        paths.append([k2 - fw * .026, k2 - fw * .045 + ac * .01, wr + ac * .02 - fore_ax * .02, wr - fore_ax * .09 + ac * .022, el + fore_ax * .03 + ac * .02])
        paths.append([wr - fore_ax * .06 + ac * .012, wr - fore_ax * .12 + ac * .002, el + fore_ax * .04])
        for path in paths:
            pts = []
            for a, b in zip(path, path[1:]):
                for t in np.linspace(0, 1, 12, endpoint=False):
                    pts.append(a + (b - a) * t)
            pts.append(path[-1])
            pts = np.array(pts)
            # Wiggle the path a little, smoothly.
            ph = rng.uniform(0, 6.3, 3)
            tt = np.linspace(0, 1, len(pts))[:, None]
            pts = pts + .0012 * np.sin(tt * np.array([7., 9., 5.]) + ph)
            best = np.full(len(p), 1e9)
            for a, b in zip(pts, pts[1:]):
                ax = b - a; Ln = np.linalg.norm(ax); ax /= Ln
                t = np.clip((p - a) @ ax, 0, Ln)
                d = p - (a + t[:, None] * ax)
                # Distance across the skin: drop the component along the normal.
                nn = N[m]
                d -= nn * (d * nn).sum(1)[:, None]
                best = np.minimum(best, np.linalg.norm(d, axis=1))
            vw = gauss(best, .0019) * smoothstep(.0, .5, dd)
            hh += .00042 * vw
            vt = np.maximum(vt, gauss(best, .0026) * smoothstep(-.2, .4, dd))
        h[m] += hh
        sub = np.nonzero(m)[0]
        col[sub] = col[sub] + (VEIN - col[sub]) * (vt * .29)[:, None]

        # Broad colour zones cross the bone-weight boundaries. Cooler
        # shadows between tendon heads and warmer flush over bone.
        x, y = (p-wr) @ ac, (p-wr) @ fw
        flush = np.zeros(len(x))
        for kn in knuck:
            dx = x - (kn-wr) @ ac
            dy = y - (kn-wr) @ fw
            flush += gauss(dx, .009) * gauss(dy+.004, .013)
            crease_d[m] += .28 * gauss(dx+.010,.004) * gauss(dy+.008,.016) * dside
        redness[m] = np.maximum(redness[m], .92 * flush * dside)

        # A soft occlusion gradient in the first web and a curved fold at
        # the base of the thumb. Keep it continuous onto the thumb itself.
        hand = side == s
        q = P[hand] - wr
        x, y, z = q @ ac, q @ fw, q @ pl
        web = gauss(x-.042, .014)*gauss(y-.070, .016)*gauss(z-.019, .025)
        fold = gauss(x-.037-.43*(y-.055)+6*(y-.055)**2, .0011)
        fold *= gauss(y-.060, .014)*gauss(z-.008, .016)
        crease_d[hand] += .68*web + .44*fold
        h[hand] -= .00023 * fold
        # Fine extensor ridges diverge toward the wrist. Paint into
        # the same continuous chart over the wrist and thumb root.
        dorsal = smoothstep(.0,.65,dors[hand])
        run = gauss(y-.024,.030)*dorsal
        tendon = (gauss(x-.013-.63*y,.0027) + .75*gauss(x-.027-.37*y,.0022))*run
        hollow = gauss(x-.022-.46*y,.006)*gauss(y-.020,.018)*dorsal
        h[hand] += .00055*tendon - .0006*hollow
        crease_d[hand] += .42*hollow
        col[hand] *= (1+.075*tendon)[:, None]

    # Wrist creases on the palmar side.
    for s in ('.L', '.R'):
        m = (side == s) & (is_hand | is_fore)
        wr = H['wrist' + s]; el = H['lowerarm01' + s]
        ax = (wr - el) / np.linalg.norm(wr - el)
        t = (P[m] - wr) @ ax
        ps = smoothstep(-.2, -.6, dors[m])
        line = gauss(t + .004, .0007) + .7 * gauss(t + .011, .0007)
        h[m] -= .00016 * line * ps
        crease_d[m] += .6 * line * ps
        # Palm lines: three main creases across the palm (rarely seen).
        pm = m & is_hand
        if pm.any():
            q = P[pm] - wr
            fw, ac, pl = frames[s]
            x, y = q @ ac, q @ fw
            ps2 = smoothstep(-.2, -.6, dors[pm]) * smoothstep(.075, .06, y) * smoothstep(.0, .015, y)
            for c0, c1, c2 in ((.062, -.2, 0), (.05, .25, -.002), (.035, -.9, .01)):
                d = y - (c0 + c1 * x + c2)
                ln = gauss(d, .0007)
                h[pm] -= .00015 * ln * ps2
                crease_d[pm] += .5 * ln * ps2

    # Colour: knuckle and fingertip redness, nails, mottling, freckles.
    col = col + (KNUCK - col) * (redness * .55)[:, None]
    col = col + (TIP - col) * (tipw * .55)[:, None]
    col = col + (nail_col - col) * nail_w[:, None]
    mott = fbm(P, 180, seed, 3)
    blot = fbm(P, 60, seed + 9, 2)
    lum = 1 + .085 * mott + .06 * blot
    col = col * lum[:, None]
    col[:, 0] *= 1 + .035 * blot
    col[:, 2] *= 1 - .03 * blot
    # A few freckles and small moles on the forearm and the back of the hand.
    rng = np.random.default_rng(seed + 21)
    spots = np.zeros(n)
    region = (is_fore | is_hand) & (dors > .2)
    cand = np.nonzero(region)[0]
    for k in rng.choice(cand, size=min(len(cand), 26), replace=False):
        r = rng.uniform(.0005, .0011)
        d = np.linalg.norm(P - P[k], axis=1)
        spots = np.maximum(spots, smoothstep(r, r * .5, d) * rng.uniform(.4, 1))
    col = col * (1 - .2 * spots)[:, None]
    col[:, 2] *= 1 - .1 * spots
    import os
    if os.environ.get('DOME'):
        for s_ in ('.L', '.R'):
            c = (H['metacarpal2' + s_] + H['finger3-1' + s_]) / 2
            d = np.linalg.norm(P - c, axis=1)
            h += .003 * np.sqrt(np.clip(1 - (d / .012) ** 2, 0, 1)) * (side == s_) * (dors > 0)
    # Fine mid-scale undulation of the relief (larger than pores).
    h += .00002 * fbm(P, 700, seed + 3, 3)

    # Cavity from the relief: creases darker, a soft AO term.
    cav = np.clip(1 - .45 * np.clip(crease_d, 0, 1), 0, 1)
    # Creases read darker and a little redder.
    col = col * (.75 + .25 * cav)[:, None]
    col[:, 0] *= 1 + .05 * (1 - cav)
    rough = np.clip(rough + .12 * (1 - cav), .2, .85)

    # ---- To images --------------------------------------------------------------------
    def grid(vals, ch):
        g = np.zeros((size * size, ch))
        g[idx] = vals.reshape(n, ch)
        return g.reshape(size, size, ch)
    Hm = grid(h, 1)[..., 0]
    Hm = dilate(Hm, cover, 12)
    # Height gradient in texel space → surface gradient → tangent-space normal.
    hu = (np.roll(Hm, -1, 1) - np.roll(Hm, 1, 1)) * size / 2        # dh/du (u along columns)
    hv = (np.roll(Hm, -1, 0) - np.roll(Hm, 1, 0)) * size / 2        # dh/dv (v along rows)
    huv = np.stack([hu.ravel()[idx], hv.ravel()[idx]], 1)
    gu, gv = Gu[tsel], Gv[tsel]
    mscale = np.maximum(np.linalg.norm(gu, axis=1), np.linalg.norm(gv, axis=1))
    # three.js derives the frame as (∇u, ∇v, N) scaled by 1/max(|∇u|,|∇v|).
    nm = np.stack([-huv[:, 0] * mscale, -huv[:, 1] * mscale, np.ones(n)], 1)
    nm /= np.linalg.norm(nm, axis=1, keepdims=True)
    normal = grid(nm, 3)
    normal = dilate(normal, cover, 12)
    normal[~dilate(cover.astype(float), cover, 12).astype(bool)] = (0, 0, 1)
    col_g = dilate(grid(col, 3), cover, 12)
    cav_g = dilate(grid(cav, 1)[..., 0], cover, 12)
    rough_g = dilate(grid(rough, 1)[..., 0], cover, 12)
    albedo = np.zeros((size, size, 4), np.uint8)
    albedo[..., :3] = to_srgb8(col_g)
    albedo[..., 3] = (np.clip(cav_g, 0, 1) * 255 + .5).astype(np.uint8)
    nmap = np.zeros((size, size, 4), np.uint8)
    nmap[..., :3] = ((normal * .5 + .5) * 255 + .5).astype(np.uint8)
    nmap[..., 3] = (np.clip(rough_g, 0, 1) * 255 + .5).astype(np.uint8)
    nmap[~dilate(cover.astype(float), cover, 12).astype(bool)] = (128, 128, 255, 128)
    return albedo, nmap


def vertex_masks(co, vnor, vbone, bone_names, H, frames):
    """Per vertex: hair density (R) and thinness for light through the skin (G)."""
    names = np.array(bone_names)
    bname = names[vbone]
    hair = np.zeros(len(co)); thin = np.zeros(len(co))
    for i, b in enumerate(bname):
        s = b[-2:]
        fw, ac, pl = frames[s]
        dors = -(vnor[i] @ pl)
        k = b.split('.')[0]
        if k.startswith('lowerarm'):
            hair[i] = .35 + .65 * smoothstep(-.4, .5, dors)
        elif k == 'wrist':
            hair[i] = .6 * smoothstep(.1, .6, dors)
        elif k.startswith('metacarpal'):
            hair[i] = .45 * smoothstep(.2, .7, dors)
            thin[i] = .25 if k in ('metacarpal1', 'metacarpal4') else .1
        elif k.startswith('finger'):
            f, j = int(k[6]), int(k[8])
            hair[i] = (.3 if j == 1 and f > 1 else 0) * smoothstep(.3, .8, dors)
            thin[i] = (.7, .85, 1.)[j - 1] if f > 1 else (.4, .6, .8)[j - 1]
    return hair, thin
