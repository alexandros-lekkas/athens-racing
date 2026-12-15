"""Procedural Attica shore for the Poseidonos slice. Run inside Blender 2.92+.

build(points) takes 251 centreline vectors in Blender metres (+Y left, Z up).
Returns linked static meshes with material slots. The road, sea and skyline
are separate. No external image, seed state or add-on is needed.

Coastal distances are derived from OpenStreetMap contributors (ODbL,
https://www.openstreetmap.org/copyright) via athens-racing data/map.json,
blob 669810124de95f741d27c2abdb1ec906eb46b151. Every ten metres from
840 to 1340, take the nearest intersection of the right-hand normal with
coast[9]. Inland profile: original project's road-graded EU-DEM v1.1 via
OpenTopoData (data/terrain.bin, SHA-256 b575235de8e5cfd50717d080129460978fe9ae1f7c302718a6288071ca53a429).
The columns sample bilinear height 10, 20, 30, 40, 60 and 80 m along
the left normal at 20 m intervals. Cliff bands, scrub and parking clearances
follow nearby map.json areas. Microrelief, species, boulders and canopy
locations are illustrative, not a site survey.
"""
import bisect
import math
import random

import approach
import bpy
from mathutils import Vector
from mathutils.noise import noise as field, voronoi

TAU = math.tau
cos, sin = math.cos, math.sin
Z = Vector((0, 0, 1))
SHORE = (
    13.9, 14, 17.1, 20.2, 23.1, 25.9, 28.5, 31.1, 33.8, 35, 33,
    31.2, 29.7, 28.3, 26.9, 25.6, 24.3, 23.1, 22, 20.9, 19.7,
    18.2, 17.6, 18.5, 19, 19.1, 20.6, 25.7, 30.7, 35.7, 38.2,
    39.1, 39.9, 40.8, 41.5, 41.6, 41.8, 41.9, 42.1, 41.8, 41,
    40.2, 39.5, 38.7, 37.9, 37.1, 36.4, 35.8, 34.5, 33, 32,
)


def _clamp(x):
    return max(0., min(1., x))


def _smooth(x):
    x = _clamp(x)
    return x * x * (3. - 2. * x)


# Short, non-driveable road scenery outside the timing gates. Projected x,
# y, height and shore distance sampled every 4 m from the same map revision.
# Keep these separate from the 251 stations used by the simulation.
_LEAD = approach.LEAD + (
    (-19.29,-5.24,6.26,26.29), (-15.46,-4.09,6.14,22.05),
    (-11.61,-3.01,6.02,17.53), (-7.75,-1.97,5.90,15.04),
    (-3.88,-.97,5.78,14.51), (0,0,5.67,13.9))
_TAIL = (
    (493.79,62.69,3.84,32.), (497.72,63.42,3.87,31.77),
    (501.64,64.22,3.90,31.59), (505.54,65.10,3.93,31.50),
    (509.43,66.04,3.97,31.26), (513.30,67.05,4.00,30.83),
    (517.16,68.11,4.04,30.46), (521.00,69.23,4.09,30.15),
    (524.82,70.42,4.13,29.93), (528.62,71.68,4.18,29.79),
    (532.39,73.01,4.23,29.74), (536.12,74.43,4.29,29.80),
    (539.83,75.94,4.35,29.96), (543.50,77.54,4.41,30.25),
    (547.12,79.23,4.48,29.95), (550.70,81.02,4.55,29.65),
    (554.22,82.91,4.62,29.49), (557.69,84.90,4.70,29.47),
    (561.09,87.01,4.78,29.62), (564.42,89.23,4.87,29.94),
    (567.66,91.57,4.96,30.46), (570.80,94.05,5.05,31.24),
    (573.81,96.68,5.15,32.32), (576.68,99.47,5.26,30.96),
    (579.39,102.41,5.36,29.67), (581.90,105.52,5.48,28.78))


def _outside(s):
    table, start = (_LEAD, approach.START) if s <= 0 else (_TAIL, 500)
    t = (s-start)*.25
    i = max(0,min(len(table)-2,math.floor(t)))
    return Vector(table[i]).lerp(Vector(table[i+1]),t-i)


def beyond(s):
    p = _outside(s).xyz
    # Stay on one extension when a rail footing straddles the gate.
    a, b = (s-1, min(0., s+1)) if s <= 0 else (max(500., s-1), s+1)
    step = (_outside(b)-_outside(a)).xyz
    return p, Vector((-step.y,step.x,0)).normalized()


def _mapped_width(s):
    if s < 0 or s > 500:
        return _outside(max(approach.START,min(600,s))).w
    f = max(0., min(50., s * .1))
    i = min(49, int(f))
    return SHORE[i] + (f - i) * (SHORE[i + 1] - SHORE[i])


def _width(s):
    """Seaward distance to the waterline. The mapped widths are 10 m
    samples, so the shore they draw runs parallel to the road and the sea's
    shallows copy that ruled line from the air. Coves and points of up to 3
    metres at 13 to 80 m spacing break it, fading out where the bank is
    narrow and towards both ends, where the procedural coast takes over."""
    w = _mapped_width(s)
    # At most 2.9 m: course.shore (Content/Course.json) stays within 3 m.
    cove = .7*(2.1*sin(s*.083 + 1.3) + 1.3*sin(s*.191 + .4) + .7*sin(s*.47 + 2.1))
    room = _smooth((w - 13.)/8.)
    ends = _smooth((s + 190.)/50.)*_smooth((590. - s)/50.)
    return w + cove*room*ends


INLAND = (
    (5.4, 5.9, 7.4, 9.4, 10.4, 7.2),
    (4.9, 5.4, 7.5, 9.4, 10.2, 10.4),
    (4.5, 5.4, 7.3, 9.2, 10.1, 10.6),
    (4.1, 5.1, 7.2, 9.0, 10.2, 10.8),
    (3.8, 4.9, 7.3, 9.5, 10.8, 11.6),
    (3.6, 4.9, 7.5, 9.7, 11.6, 12.7),
    (3.3, 4.7, 7.7, 10.4, 12.7, 13.8),
    (3.2, 4.2, 6.8, 9.8, 13.5, 14.9),
    (2.9, 3.5, 6.0, 9.5, 14.4, 16.0),
    (2.9, 3.6, 6.0, 9.8, 15.6, 17.2),
    (2.9, 3.7, 7.2, 12.1, 17.6, 19.3),
    (3.0, 4.8, 9.3, 14.7, 20.2, 22.5),
    (3.1, 5.2, 10.7, 16.8, 22.8, 26.0),
    (3.1, 5.7, 12.0, 18.9, 25.4, 29.3),
    (3.2, 6.0, 13.2, 21.0, 28.0, 32.4),
    (3.3, 6.4, 14.3, 23.0, 30.6, 35.5),
    (3.4, 6.4, 14.7, 23.8, 31.2, 36.5),
    (3.4, 6.4, 14.9, 24.4, 31.7, 37.2),
    (3.6, 6.7, 15.0, 24.4, 32.0, 37.9),
    (3.7, 6.6, 14.4, 23.2, 30.4, 36.0),
    (3.8, 6.6, 13.8, 21.8, 28.7, 33.8),
    (3.8, 6.5, 13.1, 20.3, 26.8, 31.7),
    (3.8, 6.3, 12.3, 18.8, 24.5, 28.7),
    (3.8, 6.0, 11.4, 17.1, 22.1, 25.7),
    (3.8, 5.9, 10.8, 15.7, 20.1, 23.2),
    (3.8, 5.8, 10.5, 14.9, 18.7, 21.5),
)
OFFSETS = (10, 20, 30, 40, 60, 80)


def _pchip(xs, ys, x):
    """Monotone cubic through (xs, ys): no creases at the samples, no overshoot."""
    n = len(xs)
    x = min(max(x, xs[0]), xs[-1])
    k = min(n-2, max(0, bisect.bisect_right(xs, x)-1))
    h = [xs[i+1]-xs[i] for i in range(n-1)]
    d = [(ys[i+1]-ys[i])/h[i] for i in range(n-1)]
    def slope(i):
        if i == 0:
            return d[0]
        if i == n-1:
            return d[-1]
        if d[i-1]*d[i] <= 0:
            return 0.
        w1, w2 = 2*h[i]+h[i-1], h[i]+2*h[i-1]
        return (w1+w2)/(w1/d[i-1]+w2/d[i])
    t = (x-xs[k])/h[k]
    t2, t3 = t*t, t*t*t
    return ((2*t3-3*t2+1)*ys[k] + (t3-2*t2+t)*h[k]*slope(k) +
            (-2*t3+3*t2)*ys[k+1] + (t3-t2)*h[k]*slope(k+1))


def _inland(s, d):
    # Smooth across the sampled columns and between the 20 m profiles.
    # Linear interpolation creased the slope along lines parallel to the
    # road, which the course terrain shader drew as ruled rock bands.
    profiles = approach.INLAND if s < 0 else INLAND
    u = min(abs(s)/20, len(profiles)-1)
    i = min(len(profiles)-2, int(u))
    rows = range(max(0, i-1), min(len(profiles), i+3))
    values = [_pchip(OFFSETS, profiles[k], d) for k in rows]
    return _pchip(list(rows), values, u)


_DEM = None


def _dem(x, y):
    """Baked course terrain (Content/Terrain.json) at Blender plan (x, y),
    or None. Three.js x = x, z = -y; heights and plan in centimetres."""
    global _DEM
    if _DEM is None:
        import json
        from pathlib import Path
        data = json.loads((Path(__file__).resolve().parents[1]/'Content/Terrain.json').read_text())
        v = data['vertices']
        grid = {}
        for batch in data['batches']:
            for j in range(0, len(batch), 3):
                a, b, c = (batch[j+k]*5 for k in range(3))
                xs, zs = (v[a], v[b], v[c]), (v[a+2], v[b+2], v[c+2])
                for gx in range(int(min(xs)//2400), int(max(xs)//2400)+1):
                    for gz in range(int(min(zs)//2400), int(max(zs)//2400)+1):
                        grid.setdefault((gx, gz), []).append((a, b, c))
        _DEM = (v, grid)
    v, grid = _DEM
    px, pz = x*100, -y*100
    for a, b, c in grid.get((int(px//2400), int(pz//2400)), ()):
        bx, bz, cx, cz = v[b]-v[a], v[b+2]-v[a+2], v[c]-v[a], v[c+2]-v[a+2]
        det = bx*cz-bz*cx
        if not det:
            continue
        u, w = px-v[a], pz-v[a+2]
        r, q = (u*cz-w*cx)/det, (w*bx-u*bz)/det
        if r >= -1e-7 and q >= -1e-7 and r+q <= 1.0000001:
            return (v[a+1]*(1-r-q)+v[b+1]*r+v[c+1]*q)/100
    return None


def _verge(s, side):
    # Flat gravel apron to the outer edges of mapped service and parking areas.
    if side > 0:
        return 8.8 + 14.2*_smooth((s-99)/11)*_smooth((181-s)/11)
    return (8.8 + 8.05*_smooth((s-239)/12)*_smooth((473-s)/12) +
            3.45*_smooth((s-267)/15)*_smooth((425-s)/15))


def _v(angle, radius=1., z=0.):
    return Vector((radius * cos(angle), radius * sin(angle), z))


def _material(name, rgb, grain=0):
    mat = bpy.data.materials.new('Attica_' + name)
    # Linear albedo doubles as a fallback for mesh importers without nodes.
    mat.diffuse_color = (*rgb, 1.)
    mat.roughness = .86
    mat.use_nodes = True
    tree = mat.node_tree
    bs = tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = mat.diffuse_color
    bs.inputs['Roughness'].default_value = mat.roughness
    if grain:
        tex = tree.nodes.new('ShaderNodeTexNoise')
        tex.inputs['Scale'].default_value = grain
        tex.inputs['Detail'].default_value = 5.
        coords = tree.nodes.new('ShaderNodeTexCoord')
        tree.links.new(coords.outputs['Object'], tex.inputs['Vector'])
        ramp = tree.nodes.new('ShaderNodeValToRGB')
        for i, (value, fac) in enumerate(((.28, .47), (.75, 1.38))):
            stop = ramp.color_ramp.elements[i]
            stop.position = value
            stop.color = (*[c * fac for c in rgb], 1.)
        tree.links.new(tex.outputs['Fac'], ramp.inputs[0])
        # A second scale breaks up distant triangular slopes. All adjacent
        # meshes share the same object origin so bands do not jump at seams.
        if name in ('CrushedStone', 'Thyme', 'DryEarth'):
            large = tree.nodes.new('ShaderNodeTexNoise')
            large.inputs['Scale'].default_value = .29
            large.inputs['Detail'].default_value = 6.
            tree.links.new(coords.outputs['Object'], large.inputs['Vector'])
            tint = tree.nodes.new('ShaderNodeValToRGB')
            stops = tint.color_ramp.elements
            stops[0].position = .34
            stops[0].color = (.088, .074, .036, 1.)
            stops[1].position = .63
            stops[1].color = (.396, .309, .215, 1.)
            tree.links.new(large.outputs['Fac'], tint.inputs[0])
            mix = tree.nodes.new('ShaderNodeMixRGB')
            mix.inputs[0].default_value = .56
            tree.links.new(ramp.outputs[0], mix.inputs[1])
            tree.links.new(tint.outputs[0], mix.inputs[2])
            tree.links.new(mix.outputs[0], bs.inputs['Base Color'])
        else:
            tree.links.new(ramp.outputs[0], bs.inputs['Base Color'])
        bump = tree.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = .62
        bump.inputs['Distance'].default_value = .12 / grain
        tree.links.new(tex.outputs['Fac'], bump.inputs['Height'])
        tree.links.new(bump.outputs['Normal'], bs.inputs['Normal'])
    # Open the crowns with world-scale gaps between boughs. The exported
    # mesh still has explicit branch and leaf cluster geometry.
    if name in ('PineShadow','Aleppo','NewGrowth','Carob','Sage','Olive','Heather'):
        mask = tree.nodes.new('ShaderNodeTexNoise')
        mask.inputs['Scale'].default_value = 8.4 if name in ('PineShadow','Aleppo','NewGrowth') else 15.
        mask.inputs['Detail'].default_value = 3.
        tree.links.new(coords.outputs['Object'], mask.inputs['Vector'])
        cutoff = tree.nodes.new('ShaderNodeMath')
        cutoff.operation = 'GREATER_THAN'
        cutoff.inputs[1].default_value = .435
        tree.links.new(mask.outputs['Fac'], cutoff.inputs[0])
        tree.links.new(cutoff.outputs[0], bs.inputs['Alpha'])
        if bpy.app.version < (4,2,0):
            mat.blend_method = 'CLIP'
            mat.shadow_method = 'CLIP'
    return mat


class _Batch:
    """One indexed mesh per layer, one material slot per distinct surface."""
    def __init__(self, name, palette):
        self.name = name
        self.palette = palette
        self.vertices, self.faces, self.ids = [], [], []
        self.facets = []

    def add(self, verts):
        start = len(self.vertices)
        self.vertices.extend(verts)
        return start

    def face(self, mat, *indices):
        self.faces.append(indices)
        self.ids.append(mat)

    def join_rings(self, m, a, b, n):
        for j in range(n):
            k = (j + 1) % n
            self.face(m, a+j, a+k, b+k, b+j)

    def link(self, smooth=False, shade=None):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.vertices, [], self.faces)
        for m in self.palette:
            me.materials.append(m)
        me.polygons.foreach_set('material_index', self.ids)
        if smooth:
            me.polygons.foreach_set('use_smooth', [True]*len(self.ids))
            for index in self.facets:
                me.polygons[index].use_smooth = False
        # Static indirect shade is useful even on the preview's no-shadow
        # rendering path. Leave Blender 2.92 on its procedural materials.
        if shade is not None and hasattr(me, 'color_attributes'):
            attr = me.color_attributes.new(name='Contact', type='BYTE_COLOR', domain='POINT')
            # The rock cut carries a mineral tint in the same RGB channel
            # as the neutral contact shadows on the surrounding ground.
            rgba = (x if isinstance(x, tuple) else (x,x,x,1.) for x in shade)
            attr.data.foreach_set('color', [c for colour in rgba for c in colour])
            me.color_attributes.active_color = attr
            for mat in self.palette:
                tree = mat.node_tree
                base = tree.nodes.get('Principled BSDF').inputs['Base Color']
                old = base.links[0].from_socket
                tint = tree.nodes.new('ShaderNodeVertexColor')
                tint.layer_name = attr.name
                mix = tree.nodes.new('ShaderNodeMixRGB')
                mix.blend_type = 'MULTIPLY'
                mix.inputs[0].default_value = .62
                tree.links.new(old, mix.inputs[1])
                tree.links.new(tint.outputs[0], mix.inputs[2])
                tree.links.new(mix.outputs[0], base)
        me.update()
        obj = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(obj)
        return obj


class _Bank:
    """A triangulated strip with exact barycentric contact for plant roots."""
    def __init__(self, points, side, batch, rng, shade):
        self.shade = shade
        self.start = len(batch.vertices)
        self.side = side
        self.rows = []
        self.min_s = approach.START
        self.max_s = 600
        extra = random.Random(771+side)
        lead = random.Random(923+side)
        for s in range(self.min_s, self.max_s + 1, 2):
            noise = lead if s < -56 else rng if s <= 562 else extra
            n = max(0, min(250, s // 2))
            step = (points[min(250, n+1)] - points[max(0, n-1)])
            normal = Vector((-step.y, step.x, 0)).normalized() * side
            p = points[n] + Vector((step.x, step.y, 0)).normalized() * (s - 2*n)
            fixed_normal = normal
            if s < 0 or s > 500:
                p, normal = beyond(s)
                normal *= side
            width = _width(s)
            flat = _verge(s, side)
            if side > 0 and s < 0:
                # Grade the two inland junction branches behind the gate.
                flat += 22*_smooth((s+56)/12)*_smooth((-s-5)/9)
            # Terrain starts slightly under the pavement. No slot can break
            # through either carriageway or through the graded service lanes.
            ds = [6.68, 7.1, 7.8, 8.4, flat]
            if side > 0:
                ds.extend(flat + a*min(1.,(36-flat)/13) for a in (.65, 1.3, 2, 3, 4.2, 5.8, 7.5, 10, 13))
                ds.extend((37, 42, 48, 55, 62, 70, 80))
                # Two rows on the baked terrain beyond the 85 m within which
                # the bake tucks it under this bank, so the back edge lands
                # on the land behind it instead of over a trench.
                ds.extend((88, 96))
            else:
                ds.extend(flat + (width-flat)*i/13 for i in range(1,14))
                ds.extend([width + .95, width + 4.5])
            # Grade loose scree into the foot of each cut. Keep the
            # roadside samples fixed and move only the back of the apron.
            scree = side > 0 and (240 <= s <= 370 or 432 <= s <= 548)
            if scree:
                fan = _smooth(.44+field((s*.31,3.,4.)))
                ds[3] -= .35*fan
            row = []
            for j, d in enumerate(ds):
                # Keep the far inland bank from folding over itself where
                # the road turns left past the finish or right before the start.
                reach = min(24., d) if (side>0 and s>500) or (side<0 and s<0) else d
                q = p + normal*reach + fixed_normal*(d-reach)
                t = max(0., d-flat)
                # The rows on the baked terrain draw no random numbers, so
                # every later placement keeps its seed sequence.
                behind = side > 0 and d > 80
                relief = (sin(q.x*.31 + .7*q.y)*.23 +
                          sin(q.x*.129 - q.y*.28)*.52 +
                          sin(q.x*.064 + q.y*.13) + (0. if behind else noise.uniform(-.33,.33)))
                q.z = p.z - .045
                if side > 0:
                    if scree and 3 <= j <= 5:
                        q.z += (.015,.14,.09)[j-3]*fan
                    # Resolve the inland profile beyond the paved road grading.
                    # Warp the sampled offsets by several metres beyond 14 m so the
                    # profile's breaks of slope wander instead of running
                    # parallel to the road for the whole stretch.
                    warp = 16*field((q.x*.013, q.y*.013, 2.3))*_smooth((d-14)/10)
                    q.z += _smooth(t/5) * (_inland(s,max(0.,d+warp))-q.z + relief*.55)
                    # The inland cut opposite the car park rises faster than
                    # the graded DEM. Fade back into its broad slope by 23 m.
                    cut = _smooth((s-225)/30)*_smooth((379-s)/29)
                    q.z += cut*(4.1 + .74*relief)*_smooth((t-.6)/2.3)*(1-_smooth((t-4)/10))
                    # Additional mapped cliff at the south end, 10–12 m.
                    q.z += 2.8*_smooth((s-424)/19)*_smooth((t-.66)/1.7)*(1-_smooth((t-3)/12))
                    if behind:
                        dem = _dem(q.x, q.y)
                        if dem is not None and abs(dem-row[-1].z) < 12:
                            q.z = dem
                elif t > 0:
                    u = t / (width-flat)
                    q.z *= 1 - _smooth(u)
                    # The profile above flattens into the water, so the
                    # waterline wandered with every centimetre of relief and
                    # read as a sandy shelf from the air. Give the beach a
                    # 1 in 10 face over its last 2.5 m, and south of it
                    # (t > 368, course 1208 m) a low limestone lip, 0.8 m.
                    lip = .25 + .55*_smooth((s-352.)/32.)
                    q.z += lip*min(1., max(0., (width-d)/2.5))*_smooth((width-d)/6.)
                    q.z += relief*.21*_smooth(t/2)*(1.-.72*_smooth((u-.72)/.28))
                    q.z -= max(0., d-width)*.65
                # The first metre of compacted gravel is stained by road dust.
                # Outside it, break the even albedo into sun-bleached bands.
                margin = d - 6.74 - max(0., 1.-max(0,s)/54)
                shade.append((.87+.09*sin(s*.79+d)+.04*cos(s*.23-d*2)) *
                             (.44+.56*_smooth(margin/.87)))
                row.append(q)
            start = batch.add(row)
            self.rows.append((ds, row))
            if s == self.min_s:
                continue
            for j in range(1, len(row)):
                i = start + j - 1
                prev = i - len(row)
                m = 0 if j <= 4 or (scree and j == 5) else 1
                if side > 0 and j > 15:
                    m = 2
                if side < 0 and j >= 17:
                    m = 3
                if side > 0:
                    batch.face(m, prev, i, i+1)
                    batch.face(m, prev, i+1, prev+1)
                else:
                    batch.face(m, prev, i+1, i)
                    batch.face(m, prev, prev+1, i+1)

    def contact(self, s, p, radius, strength):
        """Darken nearby terrain vertices under the projected canopy or rock."""
        center = (s-self.min_s)*.5
        reach = 1 + int(radius*.75)
        for i in range(max(0,int(center)-reach), min(len(self.rows),int(center)+reach+1)):
            row = self.rows[i][1]
            for j,q in enumerate(row):
                distance = (q-p).length_squared/(radius*radius)
                if distance < 1:
                    k = self.start+i*len(row)+j
                    self.shade[k] = min(self.shade[k], 1.-strength*(1.-distance)**2)

    def sample(self, s, d):
        # Keep the approach clutter outside the inland road bed, without
        # altering the random stream used to dress the playable stretch.
        if self.side > 0 and -54 < s < -5 and d < 34:
            d += (34-.72*d)*_smooth((s+54)/10)*_smooth((-s-5)/8)
        along = (s - self.min_s) * .5
        i = int(along)
        u = along - i
        da, a = self.rows[i]
        db, b = self.rows[i+1]
        j = max(0, min(len(a)-2, bisect.bisect_right(da, d) - 1))
        def interpolated(k):
            return da[k] + u*(db[k]-da[k])
        while j and interpolated(j) > d:
            j -= 1
        while j < len(a)-2 and interpolated(j+1) < d:
            j += 1
        v = _clamp((d - interpolated(j))/(interpolated(j+1)-interpolated(j)))
        if u > v:
            return a[j]*(1-u) + b[j]*(u-v) + b[j+1]*v
        return a[j]*(1-v) + a[j+1]*(v-u) + b[j+1]*u


# Land stones sit this fraction of their height into the ground, so they
# read as weathered outcrops emerging from the soil (as the procedural
# hills' limestone) rather than loose boulders resting on it. Waterline
# plates (drowned colour or near sea level) keep their seat: the shore
# shader traces the waterline from them.
ROCK_SINK = .34


def _rock(b, p, size, r, mat, bearing=None):
    """A common tilted bedding plane breaks into eroded and split shelves."""
    x, y, z = size
    if mat != 3 and p.z > .9 and x > .3:
        p = p - Z*z*ROCK_SINK
    a = r.uniform(0, TAU) if bearing is None else bearing
    h = _v(a,x)
    k = _v(a + math.pi/2,y)
    pitch, dip = r.uniform(-.35,.35), r.uniform(-.44,.44)
    n = 8 if x > .45 else 6 if x > .18 else 4
    ring = []
    for i in range(n):
        angle = TAU * (i + r.uniform(-.24,.24)) / n
        width = r.uniform(.74,1.15)
        u,v = width*cos(angle), width*sin(angle)
        ring.append((u*h+v*k, pitch*u + dip*v))
    # Wider weathered foot, recessed fracture and chipped pale upper edge.
    levels = [(-1.04,.87),(.14,1.),(.63,.76),(.86,.58)]
    if n == 8:
        levels.insert(2,(.34,.91))
    elif n == 4:
        levels = [(-.64,.96),(.52,.56)]
    for j,(rise,scale) in enumerate(levels):
        idx = b.add(p + q*scale*r.uniform(.83,1.12) + k*(rise*.18) +
                    Z*z*(rise + tilt + r.uniform(-.093,.093))
                    for q,tilt in ring)
        if j:
            b.join_rings(mat if j > 1 or mat == 3 else 0, prev, idx, n)
        prev = idx
    # Explicit top triangles avoid ambiguous triangulation of concave caps on export.
    if n > 4:
        top = b.add((p + Z*z*.97,))
        for i in range(n):
            b.face(mat,idx+i,idx+(i+1)%n,top)
    else:
        b.face(mat,*range(idx,idx+n))


def _stem(b, p, q, bottom, top, sides=5):
    axis = (q - p).normalized()
    h = axis.cross(Vector((1, 0, 0))).normalized()
    k = axis.cross(h)
    ring = [h*cos(TAU*i/sides) + k*sin(TAU*i/sides) for i in range(sides)]
    base = b.add(p + v*bottom for v in ring)
    cap = b.add(q + v*top for v in ring)
    b.join_rings(0, base, cap, sides)


def _spray(b, p, radius, a, m, r):
    """A folded cluster of needles on a spreading pine branch or dry shrub."""
    f = _v(a,radius)
    v = _v(a+math.pi/2,radius*r.uniform(.29,.66))
    z = Z * radius
    mid = p + f*.38 + z*r.uniform(.06,.26)
    tip = p + f + z*r.uniform(.05,.43)
    base = b.add((p - f*.24 - z*.12, mid+v, mid+z*.32, mid-v,
                  tip-v*.37, tip+v*.46, tip+f*.19))
    for tri in ((0,3,2),(0,2,1),(1,2,5),(2,3,4),(2,4,6),(2,6,5)):
        b.face(m,*(base+i for i in tri))


def _bough(b, p, radius, a, r, dense, pine, olive=False):
    """Offset sub-branches share a stem, with gaps for the sky behind."""
    # Give the crown a shaded interior. A thin fan of leaf sprays alone
    # looked transparent from the road, particularly on the skyline. The
    # lopsided rim follows the branch direction and catches a lighter crest.
    n = 8 if pine else 6
    # Crown tufts have a deeper, broken outline than ground cover. Tilt
    # each tuft as a whole so its outer sprays still meet the branch.
    depth = r.uniform(1.4,2.1) if olive else r.uniform(1.05,1.76) if pine else 1.
    slope = r.uniform(-.38,.32) if pine else 0.
    rim = []
    for i in range(n):
        t = a + TAU*i/n
        width = .86 + .12*cos(3*t+a) + .07*sin(5*t)
        z = .11+.12*cos(t*3)
        if pine:
            width *= r.uniform(.74,1.17)
            z += slope*cos(t-a) + r.uniform(-.19,.19)
        rim.append(p + _v(t,width*radius,radius*z))
    base = b.add(rim + [p+_v(a,.23*radius,.56*depth*radius), p-Z*(.31*depth*radius)])
    for i in range(n):
        j = (i+1)%n
        b.face(4 if olive else 2 if pine else 3, base+i, base+j, base+n)
        b.face(1, base+j, base+i, base+n+1)
    n = 13 if dense else 6
    for i in range(n):
        u = i/(n-1)
        angle = a + i*2.39996 + r.uniform(-.29,.29)
        level = depth*(.39-.49*u)+slope*u*cos(angle-a)
        origin = p + _v(angle, u*radius*.79, radius*level)
        size = radius*r.uniform(.39,.78)
        if olive:
            m = r.choice((2,4,4))
        elif pine:
            m = r.choice((2,3,3)) if i < 5 else r.choice((1,2,2))
        else:
            m = r.choice((0,1,2,3,3)) if i < 5 else r.choice((0,1,1,3))
        _spray(b,origin,size,angle,m,r)
        if dense and i%2 == 0:
            _spray(b,origin+_v(angle,size*.59),size*.62,
                   angle+r.uniform(-1.3,1.3),m,r)


def _cypress(b, p, h, r, close):
    """Tapered, slightly bent column with an irregular fringe."""
    lean = _v(r.random()*TAU, h*r.uniform(.015,.06))
    width = h*r.uniform(.068,.113)
    _stem(b,p-Z*.21,p+Z*(.37*h),h*.017,h*.009)
    count = 9 if close else 6
    for i, (u,scale) in enumerate(((.13,.28),(.21,.76),(.37,1.),(.55,.91),
                                   (.73,.72),(.92,.36),(1.,.025))):
        axis = p+lean*u*u+Z*(h*u)+_v(.57*i,width*.21*sin(3.14*u))
        rim = []
        for j in range(count):
            a = TAU*j/count + .21*i
            root = axis + _v(a,width*scale*r.uniform(.77,1.16),width*scale*r.uniform(-.52,.52))
            rim.append(root)
            if i and i<6 and (close or j%2):
                _spray(b,root,width*scale*r.uniform(.27,.69),a,r.choice((1,1,2)),r)
        ring = b.add(rim)
        if i:
            b.join_rings(2 if i>4 else 1,prev,ring,count)
        else:
            b.face(1,*reversed(range(ring,ring+count)))
        prev = ring
    b.face(2,*range(prev,prev+count))


def _pine(b, p, h, r, close, species='pine'):
    # Keep all tree shapes in the same detail batch and LOD bucket.
    if species=='cypress':
        return _cypress(b,p,h,r,close)
    olive = species=='olive'
    # A short twisted bole splits low on an olive. Mature umbrella pines
    # carry most of their mass at the outer ends of long bare limbs.
    umbrella = not olive and r.random()<.47
    length = (r.uniform(.21,.34) if olive else r.uniform(.51,.68)
              if umbrella else r.uniform(.32,.53))
    wind = _v(r.uniform(.4, 2.7), h*r.uniform(.05,.24))
    bend = _v(r.random()*TAU,h*r.uniform(.014,.067))
    kink = p + .22*wind + bend + Z*(.33*length*h)
    mid = p + .72*wind + bend*.54 + Z*(.61*length*h)
    fork = p + wind + Z*(length*h)
    girth = h*(1.88 if olive else 1.)
    _stem(b, p-Z*.32, kink, .031*girth, .021*girth, 7)
    _stem(b, kink, mid, .021*girth, .018*girth, 6)
    _stem(b, mid, fork, .018*girth, .014*girth, 6)
    a = r.random()*TAU
    count = r.randint(8,11) if close else r.randint(6,8)
    spread = (r.uniform(.39,.56) if olive else r.uniform(.33,.51)
              if umbrella else r.uniform(.22,.37))
    # A flatter pine roof or a low spreading olive, opening on the
    # exposed side. Keep some weight halfway up the leeward branches.
    roof = r.uniform(.66,.78) if olive else r.uniform(.79,.87)
    density = r.uniform(.89,1.18)
    if olive:
        density *= 1.24
    for i in range(count):
        a += 2.39996+r.uniform(-.45,.45)
        u = i/count
        reach = 1.-(.68 if umbrella or olive else .88)*u
        v = _v(a,h*spread*reach*r.uniform(.66,1.18)) + wind*(1-u)*.58
        foot = mid.lerp(fork,u)
        rise = length + (roof-length)*u + r.uniform(-.055,.073)
        crown = fork + v + Z*(h*(rise-length+.055))
        elbow = foot.lerp(crown,r.uniform(.38,.64)) + _v(a+1.57,h*r.uniform(-.045,.045),h*.048)
        _stem(b, foot, elbow, girth*.012, girth*.007)
        _stem(b, elbow, crown, girth*.007, girth*.003)
        size = r.uniform(.17,.27)*h*density
        _bough(b, crown, size, a, r, close, True, olive)
        if close and (olive or not umbrella or i%3==0):
            lower = elbow + _v(a+.83,size*.91,h*r.uniform(.045,.14))
            _stem(b, elbow, lower, h*.004,h*.002,4)
            _bough(b,lower,size*.56,a+.83,r,False,True,olive)
    if close:
        for i in range(6):
            stump = kink.lerp(mid,r.random())
            _stem(b,stump,stump+_v(i*2.4,h*r.uniform(.013,.072),h*.027),
                  h*.006,h*.002,4)


def _agave(b, p, h, r):
    # Fold each lance along a midrib, inner blades upright and tips recurved.
    for i in range(23):
        u = (i+.5)/23
        a = i*2.4 + r.uniform(-.1,.1)
        v = _v(a, h*(1.1-u)*r.uniform(.8,1.15))
        w = _v(a+math.pi/2, h*.086)
        end = p + v + Z*(h*(.21+.94*u))
        mid = p + v*.39 + Z*(h*(.23+.48*u))
        leaf = (p-Z*.035, mid+w, mid-Z*(h*.078), mid-w, end)
        base = b.add(leaf + leaf)
        m = r.choice((3,4))
        for f in ((0,2,1),(0,3,2),(1,2,4),(2,3,4)):
            ids = [base + k for k in f]
            b.face(m, *ids)
            b.face(m, *(index + len(leaf) for index in reversed(ids)))


def _tuft(b, p, h, r):
    m = r.choice((0,0,1,1,1,2))
    for i in range(7):
        a = r.random()*TAU
        foot = p + _v(a, r.random()*h*.32, -h*.15)
        across = _v(a+math.pi/2, h*r.uniform(.026,.062))
        end = p + _v(a, h*r.uniform(.2,.78), h*r.uniform(.52,1.15))
        idx = b.add((foot-across, foot+across, end))
        b.face(m, idx, idx+1, idx+2)


def _fennel(b, p, height, r):
    """Wind-bent dry stalks with sparse gold seed heads against the water."""
    a = r.uniform(0,TAU)
    base = p - Z*.052
    bend = p + _v(a,.08,.58)*height
    tip = p + _v(a,.24,1.)*height
    # Crossed ribbons keep the stem visible from either carriageway.
    for angle in (a, a+math.pi/2):
        v = _v(angle,.009*height)
        first = b.add((base-v,base+v,bend-v*.7,bend+v*.7,tip))
        b.face(1, first,first+1,first+3,first+2)
        b.face(1, first+2,first+3,first+4)
    for j in range(4):
        angle = a+j*2.4
        stem = bend.lerp(tip,j/3.)
        flower = stem + _v(angle,.165,.162)*height
        v = _v(angle+math.pi/2,.032*height)
        i = b.add((stem-v*.18,stem+v*.18,flower-v,flower+v,
                   flower+Z*(height*.028),flower-v*.09,flower+v*.09))
        b.face(1,i,i+1,i+6,i+5)
        b.face(3,i+2,i+3,i+4)


def _rail_planting(bank, canopy, scrub, grass):
    """Partial screens in the March 2025 views at 200, 350 and 400 m."""
    # Illustrative species and heights. Leave views through the bend and
    # keep the crossing wires visible over the last, wind-pruned tree.
    for s,d,h,species in ((215,11.2,4.7,'olive'),(229,12.1,6.1,'pine'),
                          (415,8.23,3.95,'pine')):
        p = bank.sample(s,d)
        bank.contact(s,p,h*.69,.74)
        first = len(canopy.vertices)
        _pine(canopy,p,h,random.Random(s),True,species)
        if s == 415:
            # The service lane bends inwards here. Prune across the strip,
            # retaining the branch spread parallel to the rail.
            across = (p-bank.sample(s,d-1)).normalized()
            radius = max(abs((v-p).dot(across)) for v in canopy.vertices[first:])
            for v in canopy.vertices[first:]:
                v -= across*((v-p).dot(across)*(1-.72/radius))

    # Build uneven two-tier crowns. Stretch the foliage vertically so
    # taller patches can fit behind the beam without spreading onto gravel.
    r = random.Random(2164)
    for begin,end,height in ((207,213,1.52),(215,221,1.62),(224,233,1.24),
                             (354,364,1.72),(367,371,1.14),(375,383,1.46),
                             (390,395,.98),(403,409,1.61),(410,416,1.85),
                             (417,421,1.31)):
        s = begin
        while s < end:
            flowers = s < 240
            d = 9.4 if flowers else 8.57-max(0,s-402)*.029
            p = bank.sample(s,d+r.uniform(-.09,.09))
            w = min(.82 if flowers else .71,d-7.76)*r.uniform(.78,1.)
            taper = min(1.,.54+.35*min(s-begin,end-s))
            h = height*taper*r.uniform(.71,1.13)
            bank.contact(s,p,w*2.4,.78)
            first = len(scrub.vertices)
            a = r.uniform(0,TAU)
            _bough(scrub,p+Z*w*.27,w,a,r,False,False)
            top = p+_v(a,.19*w,.83*w)
            crown = len(scrub.vertices)
            _bough(scrub,top,w*r.uniform(.63,.92),a+1,r,False,False)
            if not flowers:
                # Soften the pointed crown with a low broken fan of new
                # growth. A separate seed keeps the clump spacing fixed.
                tips = random.Random(int(s*100))
                for v in scrub.vertices[crown:]:
                    dz = v.z-top.z
                    if dz > 0:
                        v.z -= .46*dz
                for j in (0,2,4):
                    t = a+1+j*TAU/6
                    q = scrub.vertices[crown+j].lerp(scrub.vertices[crown+6],.66)
                    _spray(scrub,q,w*tips.uniform(.26,.46),t,tips.choice((2,3)),tips)
            for v in scrub.vertices[first:]:
                v.z = p.z+(v.z-p.z)*h/(1.25*w)
            if flowers and r.random()<.74:
                for j in range(6):
                    t = a+j*2.4
                    # Anchor the blossom sprays on the upper crown.
                    q = scrub.vertices[crown+j].lerp(scrub.vertices[crown+6],r.uniform(.28,.83))
                    _spray(grass,q,r.uniform(.17,.32),t,3,r)
            s += w*r.uniform(.98,1.57)


def _seafront(bank, stone, scrub, grass):
    """Low wind-pruned pockets along the outer roll of the service apron."""
    r = random.Random(3106)
    # Station and offset envelopes in metres from the service lane and
    # parking polygons in scene.road. Both parking edges end before 19.2 m.
    # Stay seaward of the merges. Keep a gap between the two parking pads.
    for a,b,edge in ((252,282,14.9),(289,355,20.2),(369,405,20.2),(410,450,14.9)):
        s = a
        while s < b:
            span = min(b-s,r.uniform(2.,7.))
            width = r.uniform(.24,.54)
            for j in range(int(span*1.5)):
                u = s+j/1.5
                d = edge+r.uniform(.08,1.19)
                p = bank.sample(u,d)
                w = width*r.uniform(.71,1.18)
                bank.contact(u,p,1.14,.64)
                if r.random()<.46:
                    _rock(stone,p,(w*1.38,w*.77,w*.62),r,r.randrange(3),r.uniform(-.34,.34))
                else:
                    _bough(scrub,p+Z*w*.24,w,u,r,False,False)
                _tuft(grass,bank.sample(u,d-.42),w*.84,r)
            s += span+r.uniform(1.8,6.2)

    # Feather the broad sand at the two ends of the apron. Trace the
    # outer shoulder beyond the angled links, leaving the gravel access
    # by the pole guard and both parking surfaces open.
    fringe = random.Random(1631)
    for begin,end in ((238,267),(430,451),(463,478)):
        for i in range(begin,end):
            if sin(i*.52)+fringe.random()<.19:
                continue
            for j in range(4):
                s = i+fringe.random()
                d = fringe.uniform(10.6,14.8) if s<267 or s>462 else fringe.uniform(13.1,14.8)
                p = bank.sample(s,d)
                w = fringe.uniform(.19,.58)
                bank.contact(s,p,w*2.5,.66)
                if j == 0:
                    _bough(scrub,p+Z*w*.2,w,s,fringe,False,False)
                else:
                    _tuft(grass,p,w,fringe)

    # March 2025 views at 268 and 350 m show scrub behind the rail.
    # Widen from the kerbed nose, break for the sign at 316 and thin out
    # before the return. Heights and individual clumps are illustrative.
    hedge = random.Random(2743)
    for start,end,height in ((282.5,288,.64),(290,297,.85),(304,307,.46),
                             (318,325,.59),(337,342,.79),(347,350,.54)):
        s = start
        while s < end:
            d = min(8.48,7.92+.2*(s-282.5))
            d += hedge.uniform(-.09,.09)
            p = bank.sample(s,d)
            taper = min(1.,.46+.23*(s-282.5),.46+.52*(end-s))
            w = min(.62,height)*hedge.uniform(.71,1.)*taper
            bank.contact(s,p,w*2.6,.84)
            _bough(scrub,p+Z*w*.22,w,s,hedge,False,False)
            if hedge.random() < .75:
                top = p+_v(s,w*.24,height*taper*hedge.uniform(.58,.89))
                _bough(scrub,top,w*.84,s+.9,hedge,True,False)
            s += hedge.uniform(.84,1.63)*w

    # On natural ground outside the apron, let taller hummocks trail
    # off into limestone and straw. The pocket at 359–364 m occupies
    # the gap between the two gravel polygons in scene.road.
    drift = random.Random(1306)
    for s,d,radius in ((271,13.8,.63),(278,15.4,1.03),(283,17.6,.74),
                       (295,20.7,.85),(329,21.2,1.16),(345,21,.58),
                       (361,16.3,.89),(363,18.5,1.12),(377,21.3,.92),
                       (400,21.2,.74),(413,16.4,.94),(428,15.2,.64)):
        for j in range(-2,4):
            u = s + j*radius*.82
            v = d + drift.uniform(-.38,.38)
            p = bank.sample(u,v)
            w = radius*(1-.21*abs(j))*drift.uniform(.76,1.)
            bank.contact(u,p,w*2.5,.72)
            if j in (-2,2) or drift.random()<.21:
                _rock(stone,p,(w*1.26,w*.71,w*.68),drift,drift.randrange(3),.12)
            else:
                _bough(scrub,p+Z*w*.24,w,u,drift,False,False)
                if j == 0:
                    _bough(scrub,p+Z*w*.69,w*.75,u+.8,drift,True,False)
            for k in range(4):
                q = bank.sample(u+drift.uniform(-.38,.38),v-drift.uniform(.3,.86))
                _tuft(grass,q,drift.uniform(.15,.52),drift)

    # Between rail and driveway, taper away from the angled return. Use
    # the measured driveway centre and leave its 1.87 m rolled edge clear.
    for i in range(288,434):
        s = i+r.random()
        inner = 11.76-max(0,s-402.56)*2.34/41.57-1.87
        if inner < 8.12:
            break
        d = r.uniform(7.51,inner-.37)
        p = bank.sample(s,d)
        if i>390 and sin(s*.41)>.05:
            _tuft(grass,p,r.uniform(.14,.37),r)
            if inner>8.9:
                _bough(scrub,bank.sample(s,8.07)+Z*.094,.34,s,r,False,False)
        # Windrows of chipped limestone at the verge, thinning onto dust.
        if r.random()<.54:
            for j in range(r.randint(3,7)):
                u = s+r.uniform(-.44,.44)
                q = bank.sample(u,d+r.uniform(-.18,.18))
                w = r.uniform(.028,.138)
                _rock(stone,q,(w,w*.69,w*.49),r,r.randrange(3))


def haze_normals(obj, tilt):
    """Keep some local relief while reducing contrast over kilometres of air."""
    # Browser daylight lights these meshes directly, outside the normal fog.
    # Large changes of slope otherwise cast vertical bands down to sea level.
    normals = []
    for v in obj.data.vertices:
        inland = Vector((-v.co.x,-v.co.y,0.)).normalized()
        broad = (Z+inland*tilt).normalized()
        normals.append(broad.lerp(v.normal,.15).normalized())
    obj.data.normals_split_custom_set_from_vertices(normals)
    return obj


def headlands():
    """Illustrative limestone spurs in front of the distant island chain."""
    # A second depth plane leaves channels of open water between the ridges.
    # Keep the same Hazy prefix for the browser's time-of-day controls.
    mat = _material('Headlands',(.205,.232,.261))
    mat.name = 'Hazy headlands'
    tree = mat.node_tree
    glow = tree.nodes.new('ShaderNodeEmission')
    glow.inputs[0].default_value = (.283,.282,.306,1.)
    mix = tree.nodes.new('ShaderNodeMixShader')
    mix.inputs[0].default_value = .81
    tree.links.new(tree.nodes.get('Principled BSDF').outputs[0],mix.inputs[1])
    tree.links.new(glow.outputs[0],mix.inputs[2])
    tree.links.new(mix.outputs[0],tree.nodes.get('Material Output').inputs[0])
    batch = _Batch('Coastal spurs',[mat])
    # Only the land-facing surface is visible from the road. At kilometre
    # distances a reverse slope can win depth ties along the skyline.
    for center,arc,reach,peak,phase in ((-.58,.38,2410,83,2.069),
                                        (-.12,.28,1890,49,4.698),
                                        (.24,.37,2800,175,2.858)):
        for i in range(97):
            u = i/96
            a = center+arc*(u-.5)
            radius = reach+53*sin(u*16+phase)+16*sin(43*u)
            relief = .84+.21*sin(9*u+phase)+.11*cos(27*u)+.039*sin(84*u)
            z = peak*sin(math.pi*u)**.64*relief
            k = batch.add((_v(a,radius-203+31*cos(29*u),-2),
                           _v(a,radius-117,z*(.42+.17*sin(u*37))),
                           _v(a,radius,z)))
            if i:
                for j in (k,k+1):
                    batch.face(0,j-3,j-2,j+1,j)
    return haze_normals(batch.link(True),.63)


def _return_detail(s):
    # Northbound near the parking area the outer lane hugs the tall cut.
    return _smooth((s-270)/12)*_smooth((355-s)/10)


def _road_cut(bank, ground, scrub, grass, r, mat, begin, end, rise):
    """Continuous limestone beds above the loose talus at the inland cut."""
    # Keep the cliff in the graded terrain mesh. Its Contact attribute
    # carries the undercut shade into the preview along with the gravel.
    plants = random.Random(begin)
    beds = (.0,.23,.34,.59,.76,1.)
    # Weathered ledges interrupt the long vertical cuts. Each follows one
    # bed for a few metres, thinning to zero before the next intact face.
    # Keep this distribution independent of the cliff and tree seeds.
    shelves = random.Random(begin+17)
    crevice = random.Random(begin+37)
    foliage = random.Random(begin+47)
    ledges = []
    for _ in beds[1:]:
        spans = []
        s = begin+shelves.uniform(7,19)
        while s < end-8:
            length = shelves.uniform(2.5,10.5)
            spans.append((s,length,shelves.uniform(.32,.84)))
            s += length+shelves.uniform(4.,18.)
        ledges.append(spans)
    # Oblique faults divide the face into blocks. A slab tilts as a
    # single plane between joints, feathering into a worn joint.
    joints = [begin-5.]
    while joints[-1] < end+5:
        joints.append(joints[-1]+r.uniform(1.13,4.48))
    slopes = [r.uniform(-.21,.21) for _ in joints]
    # The bedding dips across several fractures. Interpolate its elevation
    # and bed thicknesses between widely spaced outcrops, independently of
    # the much shorter blocks in the exposed face.
    throws = [r.uniform(-.14,.14) for _ in joints]
    widths = [[r.uniform(.52,1.48) for _ in beds[1:]] for _ in joints]
    outcrops = list(range(0,len(joints)-1,4))+[len(joints)-1]
    stations = [joints[i] for i in outcrops]
    previous = None
    count = round((end-begin)/.345)
    # On the long return cut the camera passes within four metres.
    # Interleave finer sections there without shifting the existing
    # planting, roofline or the random stream for the next cut.
    sections = []
    for i in range(count+1):
        s = begin+i*(end-begin)/count+r.uniform(-.056,.056)
        jitter = r.uniform(-.11,.11)
        if sections and _return_detail(s):
            last,prior,_ = sections[-1]
            sections.append(((s+last)*.5,(prior+jitter)*.5,False))
        sections.append((s,jitter,True))
    for s,jitter,plant in sections:
        detail = _return_detail(s)
        fade = _smooth((s-begin)/21)*_smooth((end-s)/24)
        toe = bank.sample(s,9.12)
        cap = bank.sample(s,12.45)
        height = max(.4,cap.z-toe.z+fade*(.55+.21*sin(s*.48)+.18*cos(1.1*s)))
        crest = toe.z+height
        # Take the short-scale terrain noise out of the bedding planes.
        height = height*.13 + .87*(.4+rise*fade)
        burial = (1.-fade)*.76
        index = bisect.bisect_right(stations,s)-1
        a,b = outcrops[index:index+2]
        blend = (s-joints[a])/(joints[b]-joints[a])
        dip = throws[a]+(throws[b]-throws[a])*blend
        scales = [x+(y-x)*blend for x,y in zip(widths[a],widths[b])]
        rib = .46*field((s*.091, 1., 0.))
        # Pinch individual layers out around a thicker neighbour. Keep
        # the widths positive so the seam lines never cross.
        thickness = [(hi-lo)*scale*max(.34,1.+1.23*field((s*.36,lo*7.,.68)))
                     for lo,hi,scale in zip(beds,beds[1:],scales)]
        total = sum(thickness)
        boundaries = [0.]
        for width in thickness:
            boundaries.append(boundaries[-1]+width/total)
        rows = [(toe-Z*.48,.36)]
        roots = []
        facets = set()
        for j,(lo,hi) in enumerate(zip(boundaries,boundaries[1:])):
            # Exposed seams die out along the face, leaving intact panels.
            # Break the long horizontal highlights with diagonal joints.
            exposure = field((s*.12,j*2.,.5))
            split = _smooth(.13+exposure*1.34+1.1*field((s*.51,j*.92,6.1)))
            shelf = 0.
            for a,length,depth in ledges[j]:
                if a < s < a+length:
                    shelf = depth*_smooth((s-a)/1.45)*_smooth((a+length-s)/1.08)
                    break
            # Break up the regular shelves with chipped and sloping rims.
            broken = field((s*1.41,j*.81,4.18))
            # Three points per bed. Leave a long planar face between the
            # narrow basal undercut and the projecting upper arris. Facet
            # only exposed lips so intact rock keeps its continuous normals.
            fracture = split*_smooth(.52+1.9*field((s*.77,j*2.4,9.41)))
            if fade*fracture > .49:
                facets.update((len(rows),len(rows)+2))
            for f,step,relief in ((0.,-.115,-.04),(.155,.053,.32),(.84,.112,.67)):
                u = lo+(hi-lo)*(f+.085*broken if f else 0.)
                t = u+dip*sin(math.pi*u)
                z = height*t
                # A raking joint has a long abraded shoulder on one side,
                # a short fresh break on the other. Vary the rake down
                # the cut and let individual joints peter out within it.
                x = s+(u-.5)*(1.05+2.31*sin(s*.14))+.18*broken
                x += .29*field((s*.51,z*.65,3.6))
                k = bisect.bisect_right(joints,x)-1
                left,right = x-joints[k],joints[k+1]-x
                joint = k if left < right else k+1
                strength = _smooth(.47+3.6*slopes[joint]+.31*field((joint*.73,z*.42,1.)))
                gap = left if left < right else right*1.93
                # Intact beds bridge a joint. Keep the deep shadow
                # confined to short exposed stretches of the fracture.
                exposed = _smooth(.46+1.55*field((joint*.82,z*.92,8.63)))
                crack = strength*max(0.,1.-gap/.51)*(.28+.72*exposed)
                fault = .31*slopes[k]*(left-right)*_smooth(min(left,right)/.83)
                # Keep broad intact faces between joints. Wind abrasion
                # shows up mostly as mineral mottling, with fine relief
                # concentrated around the fractured lips.
                weather = field((s*.47,z*.73,2.1))
                iron = field((s*.37,z*.56,5.4))
                grain = field((s*2.48,z*2.3,13.7))
                # Runoff widens an exposed joint into a recess. Pocketed
                # patches flake away much faster than the intact faces.
                wash = field((s*.74+z*.18,z*.19,6.71))
                pocket = _smooth(1.52*weather+.61*wash+.34*crack)*_smooth(t*6.)
                reach = .78+rib+1.37*fault-.19*pocket+(.016+.035*pocket)*grain
                # Trace the softer bedding through neighbouring joints.
                # Recess the weathered bands, leaving scattered hard ribs
                # with a shallower bevel where two mineral faces meet.
                layer = z+.19*s+.25*weather+.21*wash
                band = field((s*.24,layer*1.05,8.3))
                # A difference of squared distances is linear between
                # sites. Cut slanted bevels into the wall, clipping each at
                # a different depth to leave broad, intact mineral planes.
                distances,sites = voronoi(((s+.28*z)*.67,(z+.14*s)*.94,.43),
                                           distance_metric='DISTANCE_SQUARED')
                gap = distances[1]-distances[0]
                mineral = field(sites[0])
                depth = .18+.14*mineral
                reach += min(.57*gap,depth)+.10*band-.086
                # Keep the sharp shading local to chipped edges. Avoid
                # tracing an entire bedding course with a hard normal.
                if fade > .65 and gap < .23 and mineral+.5*wash > .09:
                    facets.add(len(rows))
                ledge = step*fracture+shelf*relief*(.63+.57*broken)*(1.-.6*pocket)
                setback = 9.96+1.21*t-fade*(reach+ledge-.29*crack)
                # The graded bank rises steeply behind the talus. Ease
                # recesses forward at the toe to keep soil below the ledge.
                setback -= fade*(1.-_smooth(t/.55))*.87*max(0.,setback-9.24)
                # Stagger vertices across beds to keep diagonal fractures
                # from exposing the rectangular sampling grid.
                q = bank.sample(s+grain*(.11-.058*detail),max(8.56,setback))
                q.z = toe.z+z-burial+fade*grain*.026
                seam = fracture if f==0. else 0.
                stain = _smooth(.36+iron+.58*wash+.31*pocket+.24*crack)
                light = (.85+.37*grain+.26*mineral+.43*band)*(1.-.31*crack)*(1.-.31*pocket-.18*seam)
                if shelf>.19 and f==.84:
                    light *= 1.-.24*shelf
                    if plant and fade>.61 and plants.random()<shelf*.48:
                        roots.append(len(rows))
                rows.append((q,(light*(1.-.09*stain),light*(1.-.25*stain),
                                light*(1.-.42*stain),1.)))
        # A deep pocket beside a thin layer can turn the face back on
        # itself. Blunt those knife edges before rooting plants so opposing
        # smooth normals don't cancel after export. Keep the bed height.
        for i in range(2,len(rows)-1):
            low,p,high = rows[i-1][0],rows[i][0],rows[i+1][0]
            if (p-low).normalized().dot((high-p).normalized()) < -.45 and low.z < p.z < high.z:
                chord = low.lerp(high,(p.z-low.z)/(high.z-low.z))
                p[:] = p.lerp(chord,.45)
        # Short beds can lean out faster than they rise. Share the
        # excess overhang across both shoulders without altering elevation.
        inland = (cap-toe).xy.to_3d().normalized()
        for order in (range(2,len(rows)),range(len(rows)-1,1,-1)):
            for i in order:
                low,high = rows[i-1][0],rows[i][0]
                dz = high.z-low.z
                excess = (low-high).dot(inland) - .36*dz
                if dz > 0. and excess > 0.:
                    shift = inland*(.5*excess)
                    high += shift
                    low -= shift
                    facets.discard(i-1)
        # Roll over a broken upper lip, then bury the back edge in the bank.
        crown = bank.sample(s,11.48+.28*sin(.86*s)+.33*broken)
        crown.z = max(crest,toe.z+height*.98)-burial+fade*(jitter+.18*broken)
        rows.extend(((crown,.94),(cap-Z*.35,.63)))
        # Set roots into the actual rock fold, partway back from the
        # projecting lip. Use smaller clumps here than on the skyline.
        for j in roots:
            lip = rows[j][0]
            # A projecting seam can still be a sheer wall. Require a
            # road-facing shelf with soil depth under the whole root ball.
            back = rows[j+1][0]
            run = (back-lip).dot((cap-toe).xy.to_3d().normalized())
            if run < .38 or abs(back.z-lip.z) > .46*run:
                continue
            root = lip.lerp(back,plants.uniform(.39,.57))
            rows[j] = (lip,tuple(.72*x for x in rows[j][1][:3])+(1.,))
            w = plants.uniform(.16,.5)*(1.-.25*detail)
            if plants.random()<.59:
                w = min(w,.54*run)
                _mastic(scrub,root,w,.69*w,foliage,lobes=3)
            _tuft(grass,root,w*1.15,plants)
            if detail>.5 and crevice.random()<.5:
                # Drier shoulders collect narrow fans of straw either side
                # of the broadleaf cover, following the same rock seam.
                _tuft(grass,lip.lerp(root,.26),w*.83,crevice)
                _tuft(grass,root.lerp(rows[j+1][0],.46),w*1.39,crevice)
        # Root the crest scrub on the road-facing edge of the crown.
        cover = field((s*.13,3.9,.25))+.37*field((s*.42,.8,1.))
        if plant and fade>.35 and cover>plants.uniform(-.19,.61):
            w = plants.uniform(.36,.89)
            root = rows[-3][0].lerp(crown,plants.uniform(.12,.59))
            _mastic(scrub,root,w,.73*w,foliage,lobes=3)
            _tuft(grass,root,w*.77,plants)
            rows[-2] = (crown,.52)
        start = ground.add(q for q,_ in rows)
        bank.shade.extend(value for _,value in rows)
        if previous is not None:
            for j in range(len(rows)-1):
                a,b,c,d = previous+j,start+j,start+j+1,previous+j+1
                # A short chip can border a tall slab next door. Limit
                # flat shading to the chips so a hard normal cannot
                # streak all the way down a long, narrow quad.
                if j in facets:
                    heights = [ground.vertices[k].z for k in (a,b,c,d)]
                    if max(heights)-min(heights) < .39:
                        ground.facets.append(len(ground.faces))
                ground.face(mat,a,b,c,d)
        previous = start


def _flake(stone, p, w, bearing, mat, r):
    """A buried heel and two sloping faces meeting at an offset ridge."""
    h = _v(bearing,w)
    k = _v(bearing+math.pi/2,w*r.uniform(.34,.80))
    height = w*r.uniform(.26,.63)
    # Keep eleven draws per stone so the next gravel pocket stays put.
    pitch, lean = r.uniform(-.32,.32), r.uniform(-.27,.27)
    outline = [(-1,-r.uniform(.07,.59)),(r.uniform(-.31,.53),-1),
               (1,r.uniform(-.46,.28)),(r.uniform(.26,.84),.82),
               (-r.uniform(.32,.79),r.uniform(.46,.94))]
    base = stone.add(p+h*u+k*v-Z*height for u,v in outline)
    tip = r.uniform(.37,.84)
    # Split across vertices 0 and 2. Lower the other corners unevenly
    # into the gravel and leave one chipped shoulder beside the ridge.
    rim = ((.82,1.-pitch),(.93,.12+lean),(tip,1.+pitch),
           (.72,.48-lean),(.96,.03-lean))
    cap = stone.add(p+(h*u+k*v)*scale+Z*height*z
                    for (u,v),(scale,z) in zip(outline,rim))
    stone.join_rings(mat,base,cap,len(outline))
    for j in range(1,len(outline)-1):
        stone.face(mat,cap,cap+j,cap+j+1)


def _mastic(scrub, p, w, h, r, lobes=None):
    """Low spreading branches with broken, leafy edges."""
    angle = r.random()*TAU
    lean = _v(angle,w*r.uniform(.04,.22))
    count = lobes or r.randint(4,7)
    for j in range(count):
        a = angle+j*2.4+r.uniform(-.4,.4)
        run = 0. if not j else r.uniform(.31,.78)
        height = h*(1.-run*.55)*r.uniform(.54,.94)
        base = p+_v(a,w*run*.73,-.038)
        tip = p+lean+_v(a,w*run*1.12,height)
        radius = w*r.uniform(.39,.67)
        aspect = r.uniform(.56,.94)
        tone = r.choice((2,3,3))
        # A small shaded heart carries two staggered whorls of shoots.
        # Keep each ring level along the branch to avoid folded side faces.
        skirt, crown = [], []
        for i in range(5):
            t = i*TAU/5
            offset = _v(a,radius*cos(t))+_v(a+TAU/4,radius*aspect*sin(t))
            skirt.append(base.lerp(tip,.28)+offset*r.uniform(.51,.71))
            crown.append(base.lerp(tip,.65)+offset*r.uniform(.37,.55))
        k = scrub.add(skirt+crown+[base,tip.lerp(base,.17)])
        for i in range(5):
            n = (i+1)%5
            scrub.face(1,k+n,k+i,k+10)
            scrub.face(tone,k+i,k+n,k+i+5)
            scrub.face(tone,k+i+5,k+n,k+n+5)
            scrub.face(tone,k+i+5,k+n+5,k+11)
        # Fork three leaves from a common heel, with a shallower fan
        # at the skirt. Keep the tips narrow and vary their inclination.
        for i,q in enumerate(skirt+crown):
            t = a+i*TAU/5+r.uniform(-.47,.47)
            length = radius*r.uniform(.43,.74)
            lift = height*(r.uniform(.21,.41) if i>=5 else r.uniform(.04,.28))
            heel = scrub.add((q,))
            for side in (-1,0,1):
                direction = t+side*r.uniform(.58,1.24)
                stem = _v(direction,length*r.uniform(.6,1.),lift*r.uniform(.51,1.17))
                edge = _v(direction+TAU/4,radius*r.uniform(.09,.18),lift*r.uniform(-.37,.37))
                b = scrub.add((q+stem*.71-edge,q+stem+edge*.51))
                scrub.face(r.choice((2 if i>=5 else 1,3,tone)),heel,b,b+1)


def _cut_verge(bank, stone, scrub, grass, begin, end):
    """Break the inland shoulder into thickets, dry stems and bare gravel."""
    r = random.Random(392+begin)
    foliage = random.Random(517+begin)
    s = begin+r.uniform(1,4)
    while s < end-1:
        length = min(end-s,r.uniform(.8,6.4))
        # Gather plants around irregular pockets of soil. A larger centre
        # shades low runners spreading out across the gravel on either side.
        u = s
        while u < s+length:
            w = r.uniform(.28,.68)
            d = r.uniform(7.94,8.52)
            for j in range(r.randint(2,5)):
                width = w if not j else w*r.uniform(.31,.76)
                station = u if not j else u+r.uniform(-1.56,1.56)*w
                depth = d if not j else min(8.62,max(7.68,d+r.uniform(-.71,.71)))
                p = bank.sample(station,depth)
                bank.contact(station,p,max(.69,width*2.1),.76)
                height = width*r.uniform(.65,1.17) if not j else width*r.uniform(.42,.86)
                _mastic(scrub,p,width,height,foliage,lobes=3 if j else None)
            u += w*r.uniform(2.2,4.8)
        for i in range(int(length*r.uniform(2.,5.))):
            u = s+r.uniform(-.58,length+.57)
            p = bank.sample(u,r.uniform(7.51,8.55))
            _tuft(grass,p,r.uniform(.086,.38),r)
            if r.random()<.11:
                _fennel(grass,p,r.uniform(.38,.81),r)
        # Strew a few chips just before the next pocket.
        s += length+r.uniform(1.6,8.4)
        for i in range(r.randint(4,16)):
            u = min(s,end)-r.uniform(.24,1.8)
            p = bank.sample(u,r.uniform(7.61,8.67))
            _flake(stone,p,r.uniform(.03,.15),r.random()*TAU,r.randrange(3),r)


def _details(bank, stone, scrub, grass):
    """Keep microdetail independent of landmark and tree placement."""
    side = bank.side
    rng = random.Random(5527+side)
    if side > 0:
        _cut_verge(bank,stone,scrub,grass,234,374)
        _cut_verge(bank,stone,scrub,grass,425,500)
        # Embed fallen plates in small clusters at the high points of
        # the scree. Vary the dip and bury the lower half in the bank.
        spall = random.Random(714)
        for begin,end in ((248,360),(438,508)):
            for s in range(begin,end,2):
                if field((s*.31,3.,4.)) < -.09:
                    continue
                for _ in range(spall.randint(2,5)):
                    u = s+spall.uniform(-1.12,1.12)
                    w = spall.uniform(.09,.47)
                    p = bank.sample(u,spall.uniform(8.43,8.97))
                    bank.contact(u,p,w*1.74,.48)
                    _flake(stone,p-Z*w*.13,w,spall.uniform(-.86,.86),spall.randrange(3),spall)
        rubble = random.Random(3531)
        for begin,end in ((241,366),(441,512)):
            s = begin+rubble.uniform(0,5)
            while s < end:
                # A few larger spalls at the fracture, spreading into
                # scattered chips down the gravel. Leave clear gaps.
                spread = rubble.uniform(.74,2.45)
                heading = rubble.uniform(-.62,.62)
                mat = rubble.choice((0,2,2,1))
                for _ in range(rubble.randint(7,24)):
                    run = rubble.random()
                    u = s+spread*(.27+.73*run)*rubble.uniform(-1,1)
                    d = 8.94-run*rubble.uniform(.57,1.23)
                    w = .045+(.12+.62*(1-run)**2)*rubble.random()**2
                    p = bank.sample(u,d)
                    if w > .22:
                        bank.contact(u,p,w*1.82,.68)
                    _flake(stone,p,w,heading+rubble.uniform(-.83,.83),mat,rubble)
                s += spread+rubble.uniform(1.3,10.7)
    else:
        _seafront(bank,stone,scrub,grass)
        # Along the middle of the service lane even its narrowest offset
        # leaves a clear strip between the rail and paved apron. Avoid both
        # merge zones, where the carriageway edge runs through the strip.
        for j in range(42):
            s = rng.uniform(290,394)
            for i in range(8):
                p = bank.sample(s+rng.uniform(-1.2,1.2),rng.uniform(7.68,9.28))
                _tuft(grass,p,rng.uniform(.14,.49),rng)
                if i%4 == 0:
                    _fennel(grass,p,rng.uniform(.45,.91),rng)
    # Contiguous patches of low mastic with straw and seed heads along
    # the toe. Keep both shoulders open around service merges and parking.
    spans = ((0,110),(173,234),(374,425)) if side>0 else ((0,251),(288,393),(464,500))
    for begin,end in spans:
        s = begin+rng.uniform(1,4)
        while s < end-2:
            length = min(end-s-1,rng.uniform(2.,8.))
            dense = rng.random()<.65
            h = rng.uniform(.31,.65)
            for j in range(int(length*4)):
                u = s+j*.25
                shoulder = max(0.,1.-u/54)
                d = shoulder+rng.uniform(7.45,8.61)
                p = bank.sample(u,d)
                _tuft(grass,p,h*rng.uniform(.47,1.12),rng)
                if j%5==0:
                    _fennel(grass,p,h*rng.uniform(1.22,1.86),rng)
                if dense and j%3==0:
                    p = bank.sample(u,shoulder+rng.uniform(8.18,8.56))
                    w = h*rng.uniform(.83,1.24)
                    bank.contact(u,p,1.8*w,.73)
                    _bough(scrub,p+Z*w*.28,w,u,rng,False,False)
                    if j%9==0:
                        _bough(scrub,p+Z*w*.77,w*.76,u+.81,rng,False,False)
            s += length+rng.uniform(.6,5.2)


def _approach_groves(bank, canopy, stone, scrub):
    """Estimated stand margins, kept independent of the playable terrain."""
    r = random.Random(941+bank.side)
    # Stagger the crowns between the low beach and the rising inland slope.
    # Group centres are (station, distance, height, count).
    inland = ((-21,30,7,3),(-50,42,9,5),(-72,17,6,3),(-78,55,8,6),
              (-93,24,10,4),(-118,48,7,4),(-148,18,8,5),(-193,34,9,4))
    beach = ((-47,16,4,2),(-61,15,7,3),(-86,22,6,3),(-124,15,5,4),
             (-163,19,7,4))
    for station, offset, height, count in (inland if bank.side>0 else beach):
        for i in range(count):
            s = station + r.uniform(-8,8)
            d = max(12.,offset + r.uniform(-5,5))
            h = height*r.uniform(.68,1.16)
            p = bank.sample(s,d)
            species = 'olive' if h < 5 else 'cypress' if offset>30 and i==1 else 'pine'
            bank.contact(s,p,h*.72,.73)
            _pine(canopy,p,h,r,False,species)

    # Broken runs of low, salt-exposed ground cover and limestone connect
    # the detailed verges at the gate to the more distant groves.
    for i in range(22):
        centre = r.uniform(-139,-28)
        distance = r.uniform(11,34 if bank.side>0 else 16)
        for j in range(5):
            s = centre+r.uniform(-5,5)
            d = distance+r.uniform(-1.3,1.3)
            w = r.uniform(.57,1.52)
            p = bank.sample(s,d)
            bank.contact(s,p,w*2,.72)
            if j==0:
                _rock(stone,p,(w*1.36,w,w*.78),r,r.randrange(3),.4)
            else:
                _bough(scrub,p+Z*w*.28,w,r.random()*TAU,r,False,False)


def build(points, plants=True, pebbles=True):
    """plants=False leaves trees, shrubs and grass out of the linked meshes
    (the game plants the stretch with Tools/course-flora.js instead, see
    Tools/slice-fit.js). pebbles=False drops the 3,400 verge chips. Both
    still draw from the shared random streams, so nothing else moves."""
    if len(points) != 251:
        raise ValueError('Coast requires 251 centreline stations spaced 2 m apart')
    r = random.Random(16671)
    detail = random.Random(713)
    ground = _Batch('Shore_Terrain', [
        _material('CrushedStone', (.345,.27,.195), 6.),
        _material('DryEarth', (.255,.177,.106), 2.4),
        _material('Thyme', (.172,.146,.075), 1.3),
        _material('WetShelf', (.115,.09,.069), 3.)])
    stone = _Batch('Shore_Limestone', [
        _material('Marl', (.32,.25,.18), 4.),
        _material('Calcite', (.53,.44,.33), 3.7),
        _material('Dolomite', (.41,.35,.28), 4.),
        _material('Drowned', (.125,.114,.091), 2.4)])
    canopy = _Batch('Shore_Pines', [
        _material('Bark', (.105,.057,.032), 4.),
        _material('PineShadow', (.024,.043,.018), 2.3),
        _material('Aleppo', (.060,.100,.031), 2.5),
        _material('NewGrowth', (.099,.137,.044), 2.5)])
    scrub = _Batch('Shore_Maquis', [
        _material('Heather', (.17,.112,.054), 5.5),
        _material('Carob', (.052,.063,.023), 5.5),
        _material('Sage', (.134,.146,.072), 5.5),
        _material('Olive', (.092,.129,.067), 5.5),
        _material('BlueAgave', (.091,.163,.138))])
    canopy.palette.append(scrub.palette[3])  # Silver olive crowns
    grass = _Batch('Shore_Straw', [
        scrub.palette[0],
        _material('SummerStraw', (.42,.305,.15)),
        _material('Oat', (.52,.41,.238)),
        _material('Fennel', (.73,.486,.096))])
    shade = []
    discard = _Batch('Discarded', stone.palette)
    for side in (1, -1):
        bank = _Bank(points, side, ground, r, shade)
        def station():
            return r.uniform(-46., 550.)

        # Pine groves thin out towards the exposed headland. Preserve long
        # coastal sightlines, especially past the two seaward gravel pullouts.
        for i in range(125 if side > 0 else 16):
            s = station()
            edge = _verge(s,side)
            if side > 0:
                d = r.uniform(edge+5., 58.)
                if d < 19 and (s > 420 or sin(.073*s)<-.5):
                    continue
                if 38 < s < 148 and 32 < d < 50:
                    continue  # inland OSM scrubland
            else:
                if _width(s) < edge+12 or 155 < s < 272:
                    continue
                d = r.uniform(edge+4., _width(s)-6.)
            h = r.uniform(5.1,9.6) if side > 0 else r.uniform(3.9,6.)
            p = bank.sample(s,d)
            form = random.Random(931+side*137+i)
            species = 'pine'
            if side>0 and form.random()<.16:
                species = 'cypress'
                h *= 1.26
            elif form.random()<(.32 if side>0 else .61):
                species = 'olive'
                h *= .68
            bank.contact(s,p,h*(.24 if species=='cypress' else .79),.73)
            _pine(canopy,p,h,form,d-edge < 16.,species)

        # Limestone strata. The waterline is made of overlapping low tilted
        # plates with pale dry caps and a finer apron of wave-washed gravel.
        for i in range(88 if side > 0 else 145):
            s = station()
            bearing = .1 + .29*sin(.026*s)
            if side > 0:
                d = r.uniform(_verge(s,side)+4., 43.)
                scale = r.uniform(.48, 1.88)
            else:
                d = _width(s) + r.uniform(-2.3,.65)
                scale = r.uniform(.55, 1.9)*(.78+.27*sin(.087*s))
            for j in range(5):
                u = s+r.uniform(-2.7,2.7)
                v = max(_verge(u,side)+1.9,d+r.uniform(-1.4,1.4))
                p = bank.sample(u,v)
                w = scale*(1.-j*.15)
                height = w*r.uniform(.52,1.21) if side > 0 else w*r.uniform(.23,.69)
                color = r.randrange(3) if p.z+height*.6 > .18 else 3
                if w > .6:
                    bank.contact(u,p,w*1.94,.72)
                _rock(stone,p,(w*1.27,w*.82,height),r,color,bearing+r.uniform(-.46,.46))
        if side < 0:
            # The seaward terrace beyond the service road (course 1260 to
            # 1345 m) was a flat sand plate. Low limestone ledges break it,
            # mostly buried, in small runs along the bedding, clear of the
            # gravel and of the waterline. Own seed: nothing else moves.
            terrace = random.Random(1300)
            for i in range(34):
                s = terrace.uniform(420, 505)
                lo, hi = _verge(s, side) + 2.4, _width(s) - 2.2
                d = terrace.uniform(lo, hi) if hi > lo + 1 else None
                bearing = .1 + terrace.uniform(-.3, .3)
                for j in range(terrace.randrange(1, 4)):
                    w = terrace.uniform(.55, 1.5)*(1 - .2*j)
                    u = s + j*w*1.3 + terrace.uniform(-.4, .4)
                    height = w*terrace.uniform(.3, .55)
                    if d is None:
                        continue
                    p = bank.sample(u, d + terrace.uniform(-.8, .8))
                    if p.z < 1.:
                        continue
                    _rock(stone, p, (w*1.5, w*.75, height), terrace,
                          terrace.randrange(3), bearing + terrace.uniform(-.3, .3))
        if side > 0:
            # Cliff locations sampled from areas.cliff in the same OSM extract.
            # Keep the shared rock seed sequence for the seaward bank.
            scatter = random.Random(571)
            for begin,end,offset in ((-2,150,32.), (440,530,11.)):
                for i in range(begin,end,2):
                    s = i+r.uniform(-.63,.63)
                    # Scatter fragments behind occasional exposed ridges,
                    # burying the intervening beds in the slope.
                    ridge = _smooth(.36+1.65*field((s*.095,3.,.4)))
                    d = offset+scatter.uniform(0,3)+2*sin(i*.14)
                    for j in range(3):
                        u = s+scatter.uniform(-2.3,2.3)
                        v = max(offset,d+scatter.uniform(0,4+4*j))
                        p = bank.sample(u,v)
                        w = r.uniform(1.25,2.36)
                        if offset == 11.:
                            w *= .54+.17*sin(s*.32)
                        height = w*r.uniform(.43,.9)
                        p.z -= height*(1.24-ridge*scatter.uniform(.55,1.07))
                        _rock(stone,p,(w,w*scatter.uniform(.35,.75),height),
                              r,r.randrange(3),r.uniform(-.47,.52))
        # Shape and distribution estimated from roadside observations.
        # Keep an isolated seed so adjustments do not move the pine groves.
        cut_rng = random.Random(218)
        if side > 0:
            mat = len(ground.palette)
            ground.palette.append(_material('BeddedLimestone',(.431,.386,.345),4.8))
            for begin,end,rise in ((234,374,4.6),(425,553,2.8)):
                _road_cut(bank,ground,scrub,grass,cut_rng,mat,begin,end,rise)
        for i in range(1700):
            s = station()
            d = _verge(s,side)-.24 + 2.6*r.random()**2
            w = .023 + .126*r.random()**3
            _rock(stone if pebbles else discard,bank.sample(s,d),(w,w*.69,w*.43),r,r.randrange(3))

        # Scrub forms patches rather than an even scatter. Leave the service
        # road and both gravel turns free of stems, branches and stray rubble.
        for i in range(224 if side > 0 else 142):
            s = station()
            edge = _verge(s,side)
            d = edge + 1.6 + r.random()**1.38 * (34 if side>0 else _width(s)-edge-3.7)
            scale = r.uniform(.45,1.5 if side>0 else .87)
            if side > 0 and 42 < s < 162 and d > 29:
                scale *= 1.41
            for j in range(4):
                u = s + r.uniform(-1.,1.)*scale
                v = max(_verge(u,side)+1.1,d + r.uniform(-.72,.72)*scale)
                w = min(.61*(v-_verge(u,side)),scale*r.uniform(.36,.81))
                p = bank.sample(u,v)
                bank.contact(u,p,w*2.45,.76)
                _bough(scrub, p+Z*w*.18, w, r.random()*TAU, detail, v-edge < 8., False)
        # Short windblown shrubs mass together on the upper dry slope. Above
        # the cliff edge they are seen mostly in profile against the sky.
        thicket = random.Random(368 + side)
        for i in range(213 if side > 0 else 52):
            s = thicket.uniform(-28,530)
            edge = _verge(s,side)
            d = (thicket.uniform(edge+5,76) if side > 0 else
                 thicket.uniform(edge+3,_width(s)-3))
            if d < edge+2.8:
                continue
            for j in range(6):
                u = s+thicket.uniform(-3.,3.)
                v = d+thicket.uniform(-1.8,1.8)
                if v < _verge(u,side)+1.6:
                    continue
                w = thicket.uniform(.57,1.72) if side > 0 else thicket.uniform(.36,.74)
                p = bank.sample(u,v)
                bank.contact(u,p,w*2.75,.77)
                _bough(scrub,p+Z*w*.23,w,thicket.random()*TAU,thicket,False,False)
        for i in range(32 if side > 0 else 46):
            s = station()
            d = _verge(s,side) + r.uniform(1.65,4.8)
            _agave(scrub, bank.sample(s,d),r.uniform(.44,1.21),r)
        for i in range(545):
            s = station()
            d = _verge(s,side) + r.random()**1.75 * 6.4
            h = r.uniform(.15,.54)
            for j in range(8):
                u,v = s+r.uniform(-1.,1.),d+r.uniform(-.56,.56)
                v = max(_verge(u,side)-.15,v)
                if side < 0:
                    v = min(v, _width(u)-.9)
                _tuft(grass,bank.sample(u,v),h*r.uniform(.55,1.2),r)
        if side < 0:
            _rail_planting(bank, canopy, scrub, grass)
        _approach_groves(bank, canopy, stone, scrub)
        _details(bank,stone,scrub,grass)
    linked = [ground.link(True,shade), stone.link()]
    if plants:
        linked += [canopy.link(True), scrub.link(True), grass.link()]
    return linked
