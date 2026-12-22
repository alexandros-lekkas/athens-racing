"""Shared helpers for the car scripts: curves, finishes, and the mesh batcher."""
from math import sin, cos, pi
import bpy
from mathutils import Vector

TAU = 2 * pi


def lerp(a, b, t):
    return a + (b - a) * t


def ramp(a, b, x):
    u = min(1., max(0., (x - a) / (b - a)))
    return u*u*(3-2*u)


def line(a, b, n):
    return [lerp(a, b, i/n) for i in range(n+1)]


def ease(knots, x):
    """Nonuniform Hermite interpolation of the longitudinal stations."""
    j = next((i for i in range(1, len(knots)) if knots[i][0] >= x), len(knots)-1)
    prev, a, b, nex = (knots[k] for k in (max(0, j-2), j-1, j, min(len(knots)-1, j+1)))
    h = b[0] - a[0]
    t = max(0, min(1, (x-a[0])/h))
    return [lerp(v, w, t*t*(3-2*t)) + h*t*(1-t)*(
        (1-t)*(w-p)/(b[0]-prev[0])-t*(n-v)/(nex[0]-a[0]))
        for p, v, w, n in list(zip(prev, a, b, nex))[1:]]


def finish(name, color, metal=0, rough=.4, light=0, coat=0, alpha=1):
    m = bpy.data.materials.new('Z4_' + name)
    m.use_nodes = True
    m.diffuse_color = (*color, alpha)
    m.metallic, m.roughness = metal, rough
    nodes = m.node_tree.nodes
    p = nodes.get('Principled BSDF')
    def set_input(names, value):
        for n in names:
            if n in p.inputs:
                p.inputs[n].default_value = value
                return
    set_input(['Base Color'], (*color, 1.))
    set_input(['Metallic'], metal)
    set_input(['Roughness'], rough)
    set_input(['Clearcoat', 'Coat Weight'], coat)
    set_input(['Clearcoat Roughness', 'Coat Roughness'], .095)
    if light:
        set_input(['Emission', 'Emission Color'], (*color, 1.))
        set_input(['Emission Strength'], light)
    if alpha < 1:
        # Blend transparency without costly refraction or opaque shadows.
        if hasattr(m, 'blend_method'):
            m.blend_method = 'BLEND'
        if hasattr(m, 'shadow_method'):
            m.shadow_method = 'NONE'
        set_input(['Alpha'], alpha)
    return m


class Part:
    """Batch a part into one indexed mesh, sharing vertices within each patch."""
    def __init__(self):
        self.vertices = []
        self.faces = []
        self.ids = []
        self.materials = []
        self.smooth = []

    def emit(self, mat, pts, faces, smooth=False, reverse=False):
        if mat not in self.materials:
            self.materials.append(mat)
        mi = self.materials.index(mat)
        offset = len(self.vertices)
        self.vertices.extend(pts)
        for f in faces:
            if reverse:
                f = f[::-1]
            self.faces.append(tuple(offset+k for k in f))
            self.ids.append(mi)
            self.smooth.append(smooth)

    def grid(self, m, rows, rev=False, loop=False, smooth=True):
        width = len(rows[0])
        fs = []
        for i in range(len(rows)-1):
            for j in range(width if loop else width-1):
                a = i*width + j
                b = i*width + (j+1)%width
                fs.append((a, a+width, b+width, b))
        self.emit(m, [p for row in rows for p in row], fs, smooth, rev)

    def tube(self, m, path, r, n=6, closed=False, axis=None):
        pts = [Vector(p) for p in path]
        rows = []
        ref = Vector(axis or (0, 0, 1))
        for i, p in enumerate(pts):
            d = (pts[(i+1)%len(pts) if closed else min(i+1, len(pts)-1)] -
                 pts[i-1 if closed else max(0, i-1)]).normalized()
            if abs(d.dot(ref)) > .995:
                ref = Vector((0, 1, 0)) if abs(d.y)<.9 else Vector((1, 0, 0))
            u = d.cross(ref).normalized()
            ref = u.cross(d).normalized()
            radius = r if isinstance(r, (float, int)) else r[i]
            rows.append([p + radius*(cos(a)*u + sin(a)*ref)
                         for a in line(0, TAU, n)[:-1]])
        if closed:
            rows.append(rows[0])
        self.grid(m, rows, loop=True)
        if not closed:
            self.emit(m, rows[0] + rows[-1], [tuple(range(n)),tuple(reversed(range(n,2*n)))])

    def block(self, m, p, dims, tilt=0, radius=None):
        """Rounded mouldings with tight support loops for flat face normals."""
        a,b,c = (s*.5 for s in dims)
        radius = min(.004 if radius is None else radius, .8*min(a,b,c))
        def vertex(x,y,z):
            return (p[0]+x*cos(tilt)+z*sin(tilt), p[1]+y, p[2]-x*sin(tilt)+z*cos(tilt))
        if radius < .001:
            v = [vertex(x,y,z) for z in (-c,c) for y in (-b,b) for x in (-a,a)]
            self.emit(m, v, [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)])
            return
        loops = []
        # Avoid cap slivers whose corner angles round to zero in float
        # tangent weighting on the long floor and undertray bevels.
        end = 1.22 if max(a,b)>100*radius else 1.5
        for angle in [-end,-.75,0,0,.75,end]:
            above = len(loops)>=3
            z = (c-radius)*(1 if above else -1)+sin(angle)*radius
            r = radius*cos(angle)
            loops.append([vertex(x*(a-radius)+r*cos(t),y*(b-radius)+r*sin(t),z)
                          for j,(x,y) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1)))
                          for t in line(j*pi/2,(j+1)*pi/2,2)])
        self.grid(m,loops,rev=True,loop=True)
        self.emit(m,loops[0]+loops[-1],[tuple(reversed(range(12))),tuple(range(12,24))])

    def ellipsoid(self, m, p, dims, n=12, rings=6, tilt=0):
        rows = []
        for a in line(-pi*.5+.015, pi*.5-.015, rings):
            row = []
            for t in line(0,TAU,n)[:-1]:
                x,y,z = dims[0]*cos(a)*cos(t),dims[1]*cos(a)*sin(t),dims[2]*sin(a)
                row.append((p[0]+x*cos(tilt)+z*sin(tilt),p[1]+y,p[2]-x*sin(tilt)+z*cos(tilt)))
            rows.append(row)
        self.grid(m, rows, True, True)
        self.emit(m, rows[0]+rows[-1],[tuple(reversed(range(n))),tuple(range(n,2*n))])

    def weld_skin(self, ranges):
        # Only weld selected exterior patches. Creases and the separate pieces
        # which share a pivot must keep their own normals.
        skin={i for a,b in ranges for i in range(a,b)}
        lookup={}
        remap=[]
        vertices=[]
        for j,p in enumerate(self.vertices):
            if j in skin:
                key=tuple(round(v,7) for v in p)
                if key in lookup:
                    remap.append(lookup[key])
                    continue
                lookup[key]=len(vertices)
            remap.append(len(vertices))
            vertices.append(p)
        self.faces = [tuple(remap[j] for j in f) for f in self.faces]
        self.vertices = vertices
        return remap

    def object(self, name, parent, origin=(0,0,0)):
        mesh = bpy.data.meshes.new(name)
        offset = Vector(origin)
        mesh.from_pydata([Vector(v)-offset for v in self.vertices], [], self.faces)
        for m in self.materials:
            mesh.materials.append(m)
        mesh.polygons.foreach_set('material_index',self.ids)
        mesh.polygons.foreach_set('use_smooth',self.smooth)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = parent
        obj.location = origin
        return obj


def crest(part,center,r,normal,sideaxis,silver,ink,blue,white):
    """Tiny blue/white enamel wheel centres and front/rear roundels."""
    ctr = Vector(center)
    n = Vector(normal).normalized()
    a = Vector(sideaxis).normalized()
    b = n.cross(a)
    def pt(t,f=1,d=0):
        return ctr + (cos(t)*a+sin(t)*b)*(r*f)+n*d
    part.tube(silver,[pt(t) for t in line(0,TAU,24)[:-1]],r*.065,5,True,axis=normal)
    part.emit(ink,[pt(t) for t in line(0,TAU,24)[:-1]],[tuple(range(24))])
    for k in range(4):
        part.emit(blue if k%2 else white,[ctr+n*.001]+
                  [pt(t,.66,.001) for t in line(k*pi/2,(k+1)*pi/2,5)],[tuple(range(7))])


# Strokes of the roundel lettering in units of 1 mm on the bonnet badge,
# each at its angle from the top.
ROUNDEL_LETTERS = [
    (-.82,[(-3,-4),(-3,4),(1,4),(3,3),(3,1),(1,0),(-3,0)]),
    (-.82,[(1,0),(3,-1),(3,-3),(1,-4),(-3,-4)]),
    (0,[(-4,-4),(-4,4),(0,-1),(4,4),(4,-4)]),
    (.82,[(-5,4),(-3,-4),(0,1),(3,-4),(5,4)])]
