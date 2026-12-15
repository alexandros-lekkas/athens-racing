"""Original open roadster geometry, drawn parametrically from owner references.

Call build() in Blender. Local +X forward, +Y driver's side, +Z up, metres.
The four wheel meshes have axle-centred origins. Positive Y rotation rolls
the car forward. No images, text objects, context-sensitive operators or
external resources. Designed for Blender 2.92 and newer.
"""
from math import sin, cos, pi, exp, sqrt
import bpy
from mathutils import Vector

TAU = 2 * pi
AXLES = (-1.205, 1.265)
RADIUS = .335
TRACK = .804


SHOULDER_LIFT = .035   # metres at the nose and tail, none through the cockpit
VALANCE_LIFT = .05     # metres at the lower edge of the rear bumper


def shoulder_lift(x, z):
    """Vertical offset of the outer sheet (car-reference lane)."""
    a = SHOULDER_LIFT*(ramp(.5, 1.45, x) + ramp(-1.3, -1.75, x))
    return a*ramp(.56, .9, z) + VALANCE_LIFT*ramp(-1.62, -1.86, x)*ramp(.52, .26, z)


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


# Shift paddles, in wheel millimetres: x to the driver's right, y up the
# wheel plane, d toward the driver (see wheel() in build). Public photos of
# the G-series M sport wheel (.reference/wheel/sources.md) show a slim dark
# blade that follows the inside of the rim behind each horizontal spoke,
# carried on a block on the back of the spoke, with a small mark near its
# upper tip: minus on the left, plus on the right.
PADDLE_RADIUS = (124, 145)       # inner and outer edge, 21 mm wide blade
PADDLE_ARC = (-.26, .31)         # radians from horizontal: lower end, upper tip
PADDLE_BACK, PADDLE_THICK = -21.5, 4.5   # rear face depth, blade thickness
PADDLE_HINGE = (0, -2, -19.2)    # hinge line through this point, along x
PADDLE_MOUNT = [(122,-11),(140,-11),(140,4),(122,4)]


def paddles(steering, hub, normal, up, blade_mat, mark_mat):
    """Paddle_L and Paddle_R, children of the steering, pivoting on local X.

    Each object's origin lies on its hinge line and its local axes are the
    wheel's (x right, y up, d toward the driver), so Tools/paddles.js pulls
    the tip toward the driver with a positive rotation about local X.
    """
    from mathutils import Matrix
    right = Vector((0, -1, 0))
    basis = Matrix((right, up, normal)).transposed()
    r0, r1 = PADDLE_RADIUS
    a0, a1 = PADDLE_ARC
    bevel = .9
    for side, name in ((-1, 'Paddle_L'), (1, 'Paddle_R')):
        hinge = Vector((side*PADDLE_HINGE[0], PADDLE_HINGE[1], PADDLE_HINGE[2]))
        part = Part()

        def local(x, y, d):
            return Vector((side*x, y, d)) - hinge
        # Outline, counter-clockwise for the right paddle: the outer edge
        # runs up the rim, the tip narrows and is cut square at the top,
        # the inner edge runs back down. The lower end tucks in.
        outline = []
        for a in line(a0, a1, 14):
            outline.append((r1*cos(a), r1*sin(a)))
        tip = a1 + .028
        outline.append(((r1-3)*cos(tip), (r1-3)*sin(tip)))
        outline.append(((r0+3)*cos(tip), (r0+3)*sin(tip)))
        for a in line(a1, a0, 14):
            outline.append((r0*cos(a), r0*sin(a)))
        outline.append(((r0+3)*cos(a0-.022), (r0+3)*sin(a0-.022)))
        outline.append(((r1-3)*cos(a0-.022), (r1-3)*sin(a0-.022)))
        n = len(outline)
        offsets = []
        for i, (x, y) in enumerate(outline):
            def inward(p, q):
                dx, dy = q[0]-p[0], q[1]-p[1]
                length = sqrt(dx*dx+dy*dy)
                return -dy/length, dx/length
            a, b = inward(outline[i-1], (x, y))
            c, d = inward((x, y), outline[(i+1) % n])
            scale = 1/max(.5, 1+a*c+b*d)
            offsets.append((x, y, (a+c)*scale, (b+d)*scale))
        back, front = PADDLE_BACK, PADDLE_BACK+PADDLE_THICK
        rings = []
        # Rounded edges, 0.9 mm radius, on both faces.
        for t in line(0, pi/2, 3):
            rings.append((back+bevel*(1-cos(t)), bevel*(1-sin(t))))
        for t in line(pi/2, 0, 3):
            rings.append((front-bevel*(1-cos(t)), bevel*(1-sin(t))))
        rows = [[local(x+k*u, y+k*v, d) for x, y, u, v in offsets] for d, k in rings]
        if side < 0:
            rows = [row[::-1] for row in rows]
        part.grid(blade_mat, rows, True, True)
        part.emit(blade_mat, rows[0]+rows[-1],
                  [tuple(reversed(range(n))), tuple(range(n, 2*n))])
        # A small engraved mark 9 mm below the tip, 6 mm across, 1 mm strokes.
        mid = (r0+r1)/2
        am = a1 - 9/mid
        cx, cy = side*mid*cos(am), mid*sin(am)
        ex, ey = Vector((cos(am), sin(am))), Vector((-sin(am), cos(am)))
        def stroke(u, w):
            # Bar of half length u along a direction w in the blade plane.
            o = Vector((-w.y, w.x))*.55
            quad = [Vector((cx, cy))+w*s*u+o*t for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            part.emit(mark_mat, [Vector((q.x, q.y, front+.06))-hinge for q in quad],
                      [(0, 1, 2, 3)])
        stroke(3, Vector((ex.x*side, ex.y)))
        if side > 0:
            stroke(3, Vector((ey.x, ey.y)))
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([.001*v for v in part.vertices], [], part.faces)
        for m in part.materials:
            mesh.materials.append(m)
        mesh.polygons.foreach_set('material_index', part.ids)
        mesh.polygons.foreach_set('use_smooth', part.smooth)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = steering
        obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.rotation_mode = 'QUATERNION'
        obj.rotation_quaternion = basis.to_quaternion()
        obj.location = basis @ (.001*hinge)
    return


def build():
    root = bpy.data.objects.new('Vouliagmeni_Roadster', None)
    root.empty_display_size = .3
    bpy.context.collection.objects.link(root)
    paint = finish('CarbonBlack', (.004,.006,.011), .76,.18,coat=.58)
    satin = finish('Graphite', (.028,.033,.042), .72,.33)
    ink = finish('GlossBlack', (.006,.008,.012), .35,.18,coat=.45)
    gap = finish('Recess', (.002,.0025,.003), 0,.84)
    leather = finish('Nappa', (.006,.006,.008), 0,.49)
    trim = finish('Stitch', (.25,.225,.195), .08,.57)
    metal = finish('Brushed', (.39,.42,.47), .89,.23)
    silver = finish('Turned', (.72,.75,.8), .87,.145)
    iron = finish('Rotor', (.19,.2,.21), .74,.46)
    rubber = finish('Tire', (.012,.013,.015),0,.64)
    blue = finish('Blue', (.012,.113,.47), .47,.27)
    white = finish('Enamel', (.83,.84,.88), .17,.32)
    red = finish('Lens', (.13,.0015,.004), .31,.16,coat=.8)
    garnet = finish('Garnet', (.065,.003,.006), .47,.32,coat=.06)
    diffuser = finish('TailCore', (.42,.002,.004), .10,.3,light=2.2)
    script = finish('BootChrome', (.67,.65,.61), .68,.23)
    smoke = finish('TailSmoke', (.007,.007,.01), .61,.42)
    oxblood = finish('TailReflector', (.028,.002,.004), .48,.33)
    tail = finish('Ruby', (.85,.002,.004),0,.21,light=2.3)
    # Blue-white diffuser around the two brighter projector cores.
    running = finish('DayGuide', (.64,.82,1.),0,.28,light=2.4)
    led = finish('LED', (.73,.88,1.),.05,.18,light=4.8)
    violet = finish('Ambient', (.125,.045,.75),0,.29,light=1.45)
    pocket_light = finish('PullLight', (.084,.047,.58),0,.53,light=.84)
    amber = finish('Key', (.97,.06,.01),0,.33,light=1.6)
    glass = finish('Windscreen', (.027,.064,.08), .25,.1,alpha=.32)
    shell, cabin, screen = Part(), Part(), Part()
    cover = finish('OpticCover', (.105,.126,.15), .08,.14,coat=.76,alpha=.135)
    guide_energy={}
    def luminous(mat,rows,reverse,profile):
        # The frosted shoulders scatter less light than the centre of the pipe.
        start=len(shell.vertices)
        for i,row in enumerate(rows):
            for j,value in enumerate(profile):
                guide_energy[start+i*len(row)+j]=value
        shell.grid(mat,rows,reverse)
    lower_trim = finish('RearValance', (.007,.008,.011), .38,.47)
    rocker_trim = finish('SatinSill', (.007,.007,.008), .78,.56)
    plate_lift = .026
    # X, half beam, crown height, outer shoulder height, waist and sill.
    stations = [
        (-2.16,.869,.883,.82,.661,.182),(-2.151,.874,.888,.825,.669,.178),
        (-2.136,.883,.887,.83,.681,.174),(-2.07,.903,.884,.856,.69,.16),
        (-1.86,.925,.892,.898,.727,.158),(-1.49,.935,.901,.923,.772,.141),
        (-1.205,.94,.897,.928,.797,.136),(-.88,.919,.892,.919,.795,.132),
        (-.61,.9,.883,.898,.77,.131),(-.18,.88,.877,.875,.728,.133),
        (.23,.882,.878,.865,.694,.135),(.65,.895,.885,.858,.668,.135),
        (1.,.915,.855,.846,.712,.138),(1.265,.928,.821,.833,.741,.139),
        (1.53,.921,.779,.806,.716,.136),(1.82,.909,.737,.755,.673,.131),
        (2.04,.882,.704,.712,.625,.133),(2.11,.865,.682,.674,.59,.137),
        (2.145,.85,.66,.645,.58,.14),(2.16,.843,.642,.628,.563,.142)]
    def end_x(x,y):
        return x - (.208*ramp(1.45,2.16,x)-.133*ramp(-1.46,-2.16,x))*(abs(y)/.88)**3
    def arch(x):
        return min(abs(x-a) for a in AXLES)
    def bottom(x, sill):
        d = arch(x)
        if d >= .389:
            return sill
        if d > .368:
            return lerp(.335,sill,(d-.368)/.021)
        return .335+sqrt(max(0,.368**2-d*d))
    def side_y(x,z):
        w,c,h,b,s = ease(stations,x)
        # The rear quarter rolls out into the shoulder. A second, rising
        # character line collects light just above the door undercut.
        t = max(0,min(1,(b-z)/(b-s)))
        waist = .038*t+.022*sin(pi*t)
        scoop = ramp(-.834,-.548,x)*ramp(.865,.508,x)
        # A folded diagonal from the rear of the door to the side gill.
        waist += scoop*(.026*exp(-((z-.392+.068*x)/.164)**2)
                        -.011*exp(-((z-.272+.075*x)/.042)**2))
        belt=ramp(-.91,-.57,x)*ramp(.902,.654,x)
        waist += belt*(.018*ramp(.0,.035,b-z)*ramp(.174,.042,b-z)
                       -.006*exp(-((b-z)/.008)**2))
        roll = .019*ramp(.245,.142,z) + .018*ramp(1.71,2.15,abs(x))*ramp(.4,.196,z)
        fillet = ramp(.568,.376,arch(x))
        # Sink the panel between the door and the arch under the breather.
        channel = x-.59-.54*(z-.29)
        pocket = ramp(-.08,-.014,channel)*ramp(.088,.009,channel)
        return w - waist*(1-.81*fillet) - roll - .023*pocket*ramp(.26,.37,z)*ramp(.68,.58,z)
    cross = [0,.12,.20,.24,.28,.32,.36,.39,.42,.45,.485,.504,.528,.55,.57,.592,.624,
             .648,.67,.691,.71,.733,.748,.765,.807,.841,.884,.916,.94,.958,.962,.966,.981,.993,.998,1.]
    def bonnet_crest(x):
        return .66-.352*max(0,min(1,(x-.51)/1.412))
    def top(x,v,side=1):
        w,c,h,b,s = ease(stations,x)
        y = side*(w*v+.006*ramp(-.91,-.57,x)*ramp(.902,.654,x)*ramp(.95,1,v))
        z = lerp(c,h,ramp(.12,.826,v))
        # Keep the deck level until the lip rolls into the quarter.
        z += ramp(-1.78,-2.14,x)*(c-h)*(ramp(.12,.826,v)-ramp(.617,.935,v))
        # Shallow convex boot lid, with a trough just inside each haunch.
        deck=ramp(-1.18,-1.64,x)*ramp(-2.15,-2.04,x)
        z+=deck*(.012*(1-ramp(.08,.635,v))-.006*exp(-((v-.636)/.083)**2))
        # The kicked-up boot lip dies away inboard of the lamp tips.
        z += ramp(-2.056,-2.151,x)*(.012-.024*ramp(.65,.84,v))
        # Twin hood power creases progressively diverge at the windscreen.
        f = ramp(.575,.986,x)*ramp(1.923,1.487,x)
        k = bonnet_crest(x)
        # Shallow, broad folds taper into the nose above the grille (owner IMG_1478).
        z += f*(.006*exp(-((v-k)/.060)**2)+.005*exp(-((v-k)/.021)**2)-.0054*exp(-((v-k-.105)/.085)**2))
        z -= .002*ramp(.698,.71,v)*ramp(.724,.71,v)*ramp(-.95,-1.05,x)*ramp(-1.48,-1.42,x)
        # Elliptic roll off. At v=1 the tangent is vertical.
        t = max(0,(v-.845)/.155)
        z = lerp(b,z,sqrt(max(0,1-t*t)))
        # The shoulder folds along the lamp tip, across the fuel flap
        # and into the door. Keep the break on the same mesh edge loop.
        quarter = ramp(-2.124,-1.991,x)*ramp(-.445,-.973,x)
        if quarter:
            drop = .044-.021*ramp(-1.63,-1.985,x)
            if v < .962:
                panel = h+.004-drop*max(0,(v-.765)/.197)**1.95
            else:
                panel = lerp(b,h+.004-drop,sqrt((1-v)/.038))
            z = lerp(z,panel,quarter*ramp(.57,.765,v))
        return (end_x(x,y),y,z)
    def sidepoint(x,z,side,extra=0):
        w,c,h,b,sl = ease(stations,x)
        if z>b:
            low,high=.83,1.
            for i in range(10):
                mid=(low+high)*.5
                if top(x,mid,side)[2]>z:
                    low=mid
                else:
                    high=mid
            y = top(x,(low+high)*.5,side)[1]+side*extra
        else:
            y = side*(side_y(x,z)+extra)
        return (end_x(x,y),y,z)
    def body_row(x,side):
        w,c,h,b,s = ease(stations,x)
        low = bottom(x,s)
        # Hold the spacing across both flanks of the crease as it narrows
        # towards the grille. Absorb the width change in the flatter panels.
        vs = cross[:-1]
        if .512 < x < 1.953:
            k = bonnet_crest(x)
            blend = ramp(.512,.71,x)*ramp(1.953,1.785,x)
            bands = (line(0,k-.09,5)[:-1]+[k+t for t in (-.09,-.056,-.034,-.019,-.009,0,.009,.019,.034,.056)]
                     +line(k+.09,.807,9))
            vs = [lerp(v,t,blend) for v,t in zip(vs,bands)]+vs[len(bands):]
        return [top(x,v,side) for v in vs]+[
            sidepoint(x,lerp(b,low,t),side) for t in [0,.036,.095,.18,.27,.38,.49,.6,.698,.785,.85,.915,.968,1]]
    xs = line(-2.16,2.16,84) + [-1.05,.512] + [
         s*x for s in (-1,1) for x in [1.985,2.034,2.07,2.097,2.121,2.137,2.15,2.157]]
    for a in AXLES:
        xs += [a+.368*cos(t) for t in line(0,pi,38)] + [a-.389,a+.389]
    xs = sorted(set(round(x,6) for x in xs))
    xs = [x for i,x in enumerate(xs) if not i or x-xs[i-1]>.0001]
    skin=[]
    borders=[]
    for side in [-1,1]:
        a0=len(shell.vertices)
        rows = [body_row(x,side) for x in xs]
        cockpit = cross.index(.765)
        for start,stop,j in [(-2.16,-1.05,0),(-1.05,.512,cockpit),(.512,2.16,0)]:
            shell.grid(paint,[r[j:] for x,r in zip(xs,rows) if start<=x<=stop],side<0)
        skin.append((a0,len(shell.vertices)))
        def lip(x):
            return body_row(x,side)[-1]
        for a in AXLES:
            path = [lip(x) for x in xs if abs(x-a)<.3891]
            # Rolled wheel opening with a narrow, shadowed inner return.
            arc=[]
            for x,y,z in path:
                normal = Vector((x-a,0,max(0,z-.335))).normalized()
                arc.append([(x+normal.x*dr,y+side*dy,z+normal.z*dr)
                            for dr,dy in [(.024,-.003),(.015,.003),(.004,.004),
                                          (-.002,.0),(-.003,-.012)]])
            shell.grid(paint,arc,side>0)
            shell.grid(gap,[[p,(p[0],side*.637,p[2]-.008)] for p in path],side>0)
            shell.emit(gap,[(p[0],side*.636,p[2]-.008) for p in path],
                       [tuple(range(len(path)))], reverse=side<0)
        def cut(xz,r=.0024):
            pts=[]
            for (xa,za),(xb,zb) in zip(xz,xz[1:]):
                steps=max(1,int(1+max(abs(xb-xa),abs(zb-za))/.019))
                for j in range(steps):
                    pts.append(sidepoint(lerp(xa,xb,j/steps),lerp(za,zb,j/steps),side,.0008))
            shell.tube(gap,pts+[sidepoint(*xz[-1],side,.0008)],r,6,axis=(0,1,0))
        # The base of the door climbs towards the rear quarter. Panel lines
        # continue over the belt, meeting the actual windscreen and cabin rim.
        rear_edge,front_edge=-.745,.51
        cut([(rear_edge,top(rear_edge,.904,side)[2]),(-.758,.839),(-.763,.777),
             (-.763,.668),(-.743,.544),(-.703,.433),(-.66,.359),(-.64,.338),
             (-.592,.324),(-.32,.292),(.036,.264),(.409,.246),(.519,.25),
             (.544,.26),(.553,.274),(.554,.331),(.549,.476),(.537,.612),
             (.528,.698),(.526,.771),(front_edge,top(front_edge,.904,side)[2])],.0021)
        # Fold the side surface smoothly below the razor edge of the belt.
        rocker=[]
        for x in line(-.817,.879,48):
            t=(x+.817)/1.696
            y=.88+.019*ramp(.439,.832,abs(x))-.022*sin(pi*t)
            dz=.146*(1-t)**2+.013*t**4
            rocker.append([(x,side*(y+dy),z+dz*f) for dy,z,f in [
                (-.046,.256,1.07),(-.017,.224,1),(-.003,.194,.81),
                (.002,.174,.52),(.005,.162,.44),(.003,.151,.32),
                (-.026,.135,.071),(-.085,.133,0)]])
        shell.grid(rocker_trim,rocker,side<0)
        shell.grid(ink, [[p[5],(p[5][0],p[5][1]-side*.004,.138),
                          (p[5][0],p[5][1],.13),p[-1]] for p in rocker],side<0)
        # The horizontal pull is set into an elongated teardrop-shaped pocket.
        hx,hz=-.546,.732
        pocket=[]
        for depth,scale in [(-.001,1.0),(.003,.955),(.004,.81),(.003,.1)]:
            pocket.append([sidepoint(hx+.109*scale*cos(a),hz+.048*scale*sin(a)-.006*cos(a),
                                     side,depth) for a in line(0,TAU,32)[:-1]])
        shell.grid(satin,pocket[:2],side>0,loop=True)
        shell.grid(ink,pocket[1:],side>0,loop=True)
        pull=[sidepoint(hx+.105*t,hz-.004*t,side,.004+.015*(1-t*t))
              for t in line(-1,1,19)]
        shell.tube(paint,pull,[.004+.01*min(1,(1-abs(t))/.23) for t in line(-1,1,19)],
                   12,axis=(0,0,1))
        shell.ellipsoid(satin,sidepoint(hx-.068,hz+.003,side,.026),(.006,.002,.004))
        # Body-coloured Air Breather with two blade openings, swept along
        # the front arch. An enamel tricolour sits midway between the blades.
        throat=[]
        for z in line(.273,.652,30):
            t=(z-.273)/.379
            edge=.583+.21*t
            span=.124*sin(pi*t)**.72+.004
            throat.append([sidepoint(edge+span*u,z,side,d) for u,d in
                           [(-.77,.005),(-.36,.007),(.19,.007),(.23,.021),(.27,.022),(.43,.006)]])
        for j,m in enumerate((paint,ink,gap,satin,paint)):
            shell.grid(m,[row[j:j+2] for row in throat],side<0)
        cut([(.56,.256),(.57,.32),(.588,.416),(.631,.549),(.68,.604),
             (.732,.632),(.793,.652),(.908,.658)],.0021)
        for z in (.378,.545):
            x=.583+.21*(z-.273)/.379
            vane=[]
            for t in line(0,1,14):
                a=x-.067+.103*t
                h=.002+.011*sin(t*pi*.61)**.63
                vane.append([sidepoint(a,z+.006*t+h*u,side,.011+.015*t+d)
                             for u,d in [(-1,0),(-.44,.004),(0,.006),(.36,.005),(1,-.002)]])
            for j,m in enumerate((ink,satin,satin,paint)):
                shell.grid(m,[row[j:j+2] for row in vane],side>0)
        for i,col in enumerate((blue,satin,red)):
            a=.748+side*(i-1)*.008
            shell.tube(col,[sidepoint(a,.456,side,.005),sidepoint(a+.006*side,.473,side,.005)],.0037)
        for t in [-1,1]:
            shell.tube(silver,[sidepoint(.774+t*.009,.457,side,.005),
                               sidepoint(.774+t*.009,.472,side,.005),
                               sidepoint(.774,.464,side,.005)],.002)
        # Right rear filler flap follows the sloping quarter panel.
        if side<0:
            flap=[]
            for a in line(0,TAU,40)[:-1]:
                p=cos(a);q=sin(a)
                flap.append(sidepoint(-.97+.103*p*(abs(p)+.0001)**(-.454),
                                      .803+.084*q*(abs(q)+.0001)**(-.454),side,.001))
            shell.tube(gap,flap,.0024,6,True,axis=(0,1,0))
        # The bonnet opens at a single transverse joint above both grilles.
        # Compensate for the bumper sweep so the joint runs almost straight
        # across the crown, ending at the inner brow (owner high quarter).
        joint_x = [(0,2.018),(.16,2.02),(.32,2.028),(.45,2.045),
                   (.535,2.071),(.6,2.102),(.665,2.133),(.72,2.145)]
        shell.tube(gap,[top(ease(joint_x,u)[0],u,side)
                        for u in line(0,.72,54)],.00185,6)
        # The boot joint turns outward to meet the lamp on the haunch.
        joint = .81
        shell.tube(gap,[top(lerp(-1.455+.144*joint**3,-1.985,t),
                            lerp(.735*joint,.962,t),side)
                        for t in line(0,1,48)],.0018,6)
        # Dark folded-roof cover, curved horseshoe rail and wind deflector.
        tonneau=[]
        for u in line(0,1,30):
            start=-1.455+.144*u**3
            tonneau.append([top(lerp(start,-1.051,t),.735*u,side)
                            for t in line(0,1,13)])
        shell.grid(satin,[[(x,y,z+.004) for x,y,z in row] for row in tonneau],side>0)
        shell.tube(ink,[(row[0][0],row[0][1],row[0][2]+.004) for row in tonneau],.006,7)
        shell.tube(ink,[top(-1.052,u,side) for u in line(.0,.765,19)],.006,7)
        for lo,hi in [(rear_edge,-.827),(front_edge,.483)]:
            shell.tube(gap,[top(lerp(lo,hi,t),lerp(.904,.765,t),side)
                            for t in line(0,1,14)],.0024)
    # Close the lower edge of the chassis, staying inside the wheel wells.
    shell.block(gap,(0,0,.166),(4.05,1.28,.046))

    # Fascia coordinates follow the plan curvature of each bumper. The
    # boundary points match the shell exactly, even across the wheel haunches.
    untouched=set()
    for front in (1,-1):
        X = 2.16*front
        for s in (1,-1):
            edge = body_row(X,s)[len(cross)-1:]
            rows = []
            for i,p in enumerate(edge):
                row = []
                for v in cross:
                    y = v*p[1]
                    z = p[2] + (1-i/(len(edge)-1))*.004*(1-v)
                    row.append((end_x(X,y),y,z))
                rows.append(row)
            crown = [top(X,v,s) for v in cross[:-1]] + [rows[0][-1]]
            # Do not emit a collapsed quad at the outside corner.
            a0=len(shell.vertices)
            shell.grid(paint,rows,rev=s!=front)
            # Sample the undercut beneath the ducktail. Finish each row
            # with a triangle at the common corner of the two patches.
            bands=[[tuple(lerp(a,b,t) for a,b in zip(p,q))
                    for p,q in zip(crown[:-1],rows[0][:-1])]
                   for t in line(0,1,18 if front<0 else 6)]
            shell.grid(paint,bands,rev=s!=front)
            for a,b in zip(bands,bands[1:]):
                shell.emit(paint,[a[-1],crown[-1],b[-1]],[(0,2,1)],smooth=True,reverse=s!=front)
            skin.append((a0,len(shell.vertices)))
            shell.grid(satin,[rows[-1],[(x-front*.205,y,.144) for x,y,z in rows[-1]]],rev=s!=front)
            def face(y,z,d=.009):
                return (end_x(X,y)+front*d,y*s,z)
            def panel(m,yz,depth=.009,outline=None,t=.006):
                # Interpolate in panel space before wrapping the ends.
                samples=[p for p in yz]
                fine=[]
                for a,b in zip(samples,samples[1:]):
                    for u in line(0,1,max(2,int((b[0]-a[0])/.023)+1))[:-1]:
                        fine.append(tuple(lerp(v,w,u) for v,w in zip(a,b)))
                fine.append(samples[-1])
                shell.grid(m,[[face(y,lerp(lo,hi,u),depth) for u in line(0,1,6)]
                              for y,lo,hi in fine],rev=s!=front)
                if outline:
                    through=yz[0][0]==0.
                    border = [face(y,lo,depth+.002) for y,lo,hi in fine]
                    border += [face(y,hi,depth+.002) for y,lo,hi in fine[::-1]]
                    shell.tube(outline,border,t,8,not through,axis=(1,0,0))
            def slash(m,yz,r,d=.022):
                vv=[]
                for a,b in zip(yz,yz[1:]):
                    steps=1+int(max(abs(b[0]-a[0]),abs(b[1]-a[1]))/.025)
                    vv.extend([face(lerp(a[0],b[0],u),lerp(a[1],b[1],u),d)
                               for u in line(0,1,steps)[:-1]])
                shell.tube(m,vv+[face(*yz[-1],d)],r,8,axis=(1,0,0))
            if front>0:
                # Rounded kidney apertures. Underlying gridwork sits behind a
                # staggered array of overlapping gloss black chevrons.
                if s>0: core=finish('ShadowMesh',(.001,.0015,.002),.84,.48)
                kidney=[(.009,.497,.555),(.013,.474,.572),(.022,.46,.586),
                        (.041,.449,.594),(.081,.444,.599),(.178,.444,.599),
                        (.288,.446,.598),(.336,.448,.597),(.386,.464,.591),
                        (.418,.489,.578),(.433,.51,.566),(.437,.529,.549)]
                grille_start=len(shell.vertices)
                panel(core,kidney,.005,ink,.011)
                for j in range(7):
                    z=.458+.021*j
                    for k in range(12):
                        y=.03+.033*k+.0165*(j%2)
                        lo,hi=ease(kidney,y)
                        if z<lo+.011 or z>hi-.009:continue
                        # A projecting Y with a separate top bevel and a
                        # centre rib that reaches behind the next course.
                        rows=[[face(y+a,z+b+lift,d+(.004 if a==0 else 0)) for a,b in
                               [(-.015,.006),(0,-.003),(.015,.006)]]
                              for lift,d in [(-.007,.006),(-.003,.017),(0,.019),(.003,.008)]]
                        shell.grid(ink,rows[:3],s>0,smooth=False)
                        shell.grid(satin,rows[2:],s>0,smooth=False)
                        shell.grid(ink,[[face(y+u,z+v,d-abs(u)*1.7) for u in (-.0035,0,.0035)]
                                       for v,d in [(-.004,.022),(-.012,.019),(-.017,.009)]],
                                   s>0,smooth=False)
                # Follow the nose curvature as the kidneys flare towards the lamps.
                for index in range(grille_start,len(shell.vertices)):
                    gx,gy,gz=shell.vertices[index]
                    gy2=gy*1.135
                    shell.vertices[index]=(gx+end_x(X,gy2)-end_x(X,gy),gy2,.539+(gz-.522)*1.09)
                # The upper lip sweeps over the fender. Keep the gradient
                # continuous where the upright bumper rolls onto the hood.
                bounds=[(.446,.534,.544),(.463,.512,.561),(.485,.5,.576),
                        (.515,.495,.596),(.564,.494,.626),(.609,.497,.651),
                        (.645,.502,.67),(.693,.513,.691),(.735,.536,.706),
                        (.774,.558,.717),(.806,.597,.718),(.827,.643,.708),
                        (.842,.682,.69)]
                # Cross sections on the finished fender, traced against the
                # high and low fitted front views. Each row gives XYZ at the
                # lower edge, halfway, three quarters and the upper edge.
                shoulder=[
                    (.446,2.018,.580,.636, 2.018,.579,.641, 2.017,.579,.644, 2.017,.579,.646),
                    (.463,2.008,.603,.603, 2.003,.598,.634, 2.001,.595,.650, 1.999,.593,.665),
                    (.485,1.990,.630,.583, 1.984,.621,.630, 1.981,.617,.653, 1.974,.610,.675),
                    (.515,1.956,.671,.579, 1.951,.656,.637, 1.949,.648,.666, 1.936,.631,.691),
                    (.564,1.921,.713,.583, 1.915,.693,.648, 1.914,.683,.682, 1.893,.657,.707),
                    (.609,1.889,.752,.587, 1.881,.726,.662, 1.877,.713,.699, 1.847,.677,.725),
                    (.645,1.857,.791,.593, 1.846,.763,.674, 1.834,.743,.712, 1.801,.703,.741),
                    (.693,1.821,.834,.608, 1.808,.806,.695, 1.780,.772,.728, 1.743,.730,.759),
                    (.735,1.777,.871,.635, 1.750,.834,.711, 1.728,.808,.745, 1.687,.767,.772),
                    (.774,1.703,.900,.676, 1.689,.865,.734, 1.665,.834,.757, 1.639,.800,.778),
                    (.806,1.637,.911,.710, 1.634,.881,.750, 1.624,.858,.766, 1.609,.831,.781),
                    (.827,1.581,.910,.735, 1.582,.890,.758, 1.579,.877,.768, 1.574,.863,.778),
                    (.842,1.530,.907,.752, 1.529,.906,.753, 1.528,.906,.754, 1.528,.905,.755)]
                optic_start=len(shell.vertices)
                def optic(y,z,d):
                    lo,hi=ease(bounds,y)
                    row=ease(shoulder,y)
                    section=[(t,*row[i:i+3]) for t,i in [(0,0),(.5,3),(.75,6),(1,9)]]
                    x,v,h=ease(section,(z-lo)/(hi-lo))
                    # Separate layers along the diagonal through the corner.
                    return x+.36*d,s*(v+.31*d),h+.23*d
                curve=[(y,*ease(bounds,y)) for y in line(.446,.842,56)]
                # Rolled perimeter with deep black returns and a raised
                # bedding surround. Taper its depth at each pointed end.
                def bed(row,u,d):
                    y,lo,hi=row
                    return optic(y,lerp(lo,hi,u),.008+(d-.008)*min(1,(hi-lo)/.071))
                for mat,section in [
                        (gap,[(0,-.004),(0,.014),(.014,.019)]),
                        (satin,[(.014,.019),(.035,.021),(.053,.02)]),
                        (ink,[(.053,.02),(.09,.009),(.18,.006),(.42,.005),
                              (.68,.006),(.88,.008),(.943,.019)]),
                        (satin,[(.943,.019),(.963,.022),(.984,.02)]),
                        (gap,[(.984,.02),(1,.015),(1,-.004)])]:
                    shell.grid(mat,[[bed(row,u,d) for u,d in section] for row in curve],s<0)
                for u in (0,1):
                    borders.append(len(shell.vertices))
                    shell.tube(gap,[bed(row,u,.014) for row in curve],.0032,6,axis=(1,0,0))
                    borders.append(len(shell.vertices))
                # One convex clear cover bridges both projector wells.
                shell.grid(cover,[[bed(row,t,.021+.029*sin(pi*t)**.72)
                                   for t in line(.018,.982,12)] for row in curve],s<0)
                def light_strip(m,guide,depth):
                    if m==running:
                        luminous(m,[[optic(y,z+1.75*w*t,depth+.003*(1-t*t))
                                     for t in (-1,-.72,-.38,0,.38,.72,1)]
                                    for y,z,w in guide],s<0,(.06,.34,.86,1,.86,.34,.06))
                        return
                    shell.grid(m,[[optic(y,z+w*u,depth+.001*(1-u*u))
                                   for u in (-1.,0.,1.)] for y,z,w in guide],s<0)
                # Angular silver trays below each projector. Fold one edge
                # down into the housing to give the guide a shadow line.
                for tray in [
                        [(.466,.523,.537),(.501,.506,.533),(.551,.504,.533),
                         (.614,.51,.525),(.636,.518,.54),(.662,.536,.565)],
                        [(.642,.516,.523),(.685,.531,.576),(.718,.55,.582),
                         (.76,.586,.601),(.793,.626,.629)],
                        [(.747,.622,.641),(.77,.63,.663),(.791,.646,.681),(.807,.67,.684)]]:
                    shell.grid(iron,[[optic(y,lerp(lo,hi,u),d) for u,d in
                                     [(0,.009),(.2,.015),(.74,.019),(1,.011)]]
                                     for y,lo,hi in tray],s<0,smooth=False)
                # The lower guide turns up against a fluted reflector.
                # Follow the bend in two dimensions so each short silver
                # facet runs across the channel instead of along it.
                flutes=[(0,.635,.520,.647,.517),(.23,.648,.535,.666,.532),
                        (.57,.661,.555,.677,.554),(.83,.667,.565,.683,.568),
                        (1,.667,.570,.679,.578)]
                def facet(t,k,d):
                    y,z,u,v=ease(flutes,t)
                    return optic(lerp(y,u,k),lerp(z,v,k),d)
                ribs=[]
                for i in range(10):
                    for offset,depth in ((0,.025),(.33,.032),(.72,.031)):
                        ribs.append([facet((i+offset)/10,k,depth-drop)
                                     for k,drop in ((0,.004),(.2,0),(.83,0),(1,.005))])
                ribs.append([facet(1,k,.024) for k in (0,.2,.83,1)])
                shell.grid(silver,ribs,s>0,smooth=False)
                # Fold a tapered blade back under the upper projector.
                blade=[(.682,.561,.575),(.702,.571,.588),(.736,.583,.601),
                       (.766,.608,.618),(.784,.626,.628)]
                shell.grid(metal,[[optic(y,lerp(lo,hi,t),d) for t,d in
                                   ((0,.021),(.12,.031),(.68,.032),(1,.023))]
                                  for y,lo,hi in blade],s<0,smooth=False)
                # Angular metal cups, with a short forward edge and a
                # swept outer corner. Blend into round glass behind the lip.
                rim=[(1,.14),(.52,.96),(-.77,.9),(-.98,.54),(-.88,-.78),
                     (-.52,-.93),(.55,-.9),(1,.14)]
                for cy,cz,ry,rz in [(.611,.56,.036,.029),(.724,.635,.043,.017)]:
                    def bowl(a,b,f,d):
                        blend=ramp(.44,.9,f)
                        r=sqrt(a*a+b*b)
                        scale=lerp(1/r,1,blend)*f
                        return optic(cy+ry*scale*a,cz+scale*(rz*b+.006*a),d)
                    outline=[(lerp(a,c,t),lerp(b,e,t))
                             for (a,b),(c,e) in zip(rim,rim[1:])
                             for t in line(0,1,4)[:-1]]+[rim[0]]
                    for m,a,b,da,db in [(satin,1.22,1.04,.006,.024),
                                        (metal,1.04,.98,.024,.028),
                                        (silver,.98,.94,.028,.027),
                                        (satin,.94,.82,.027,.015),
                                        (ink,.82,.745,.015,.013),
                                        (metal,.745,.70,.013,.019),
                                        (running,.70,.53,.019,.024),
                                        (led,.53,.02,.024,.030)]:
                        rows=[[bowl(x,y,a,da),bowl(x,y,b,db)] for x,y in outline]
                        if m==running:
                            luminous(m,rows,s<0,(.08,1))
                        else:
                            shell.grid(m,rows,s<0)
                    light_strip(metal,[(cy-.016,cz+.005,.0006),(cy-.01,cz+.009,.002),
                               (cy+.004,cz+.011,.001)],.026)
                # Sweep the continuous brow along the upper cutline.
                brow=[(y,hi-.018,min(.004,(hi-lo)*.073)*ramp(.457,.498,y)*ramp(.812,.747,y))
                      for y,lo,hi in curve if .46<y<.812]
                light_strip(metal,[(y,z,w*1.58) for y,z,w in brow],.019)
                light_strip(silver,brow,.022)
                # Twin angular daytime light guides and the upper return.
                light_strip(running,[(.484,.528,.001),(.509,.516,.004),(.539,.513,.004),
                            (.593,.516,.004),(.623,.522,.004),(.638,.534,.005),
                            (.657,.555,.005),(.662,.567,.003)],.036)
                light_strip(running,[(.650,.521,.001),(.669,.538,.003),
                             (.682,.559,.003),(.686,.573,.002),(.709,.580,.001)],.035)
                light_strip(running,[(.669,.622,.002),(.687,.613,.004),(.738,.619,.004),
                             (.756,.631,.006),(.77,.651,.004),(.8,.67,.001)],.03)
                untouched.update(range(optic_start,len(shell.vertices)))
                # Three bumper intakes, diagonal vanes and deep lower lip.
                panel(core,[(0,.163,.365),(.235,.16,.369),(.318,.166,.37),
                           (.377,.175,.383),(.437,.241,.387),(.468,.333,.381),
                           (.476,.359,.369)],.008,ink,.008)
                for j in range(5):
                    z=.192+.032*j
                    slash(satin,[(0,z),(.17,z),(.351+.019*j,z+.005)],.003,.015)
                panel(paint,[(.27,.239,.291),(.28,.227,.305),(.389,.239,.315),
                             (.431,.302,.324)],.026,ink,.005)
                panel(paint,[(.267,.321,.35),(.275,.321,.36),(.387,.336,.366),
                             (.431,.337,.357),(.439,.343,.35)],.026,ink,.004)
                duct_start=len(shell.vertices)
                panel(core,[(.523,.247,.251),(.615,.218,.37),(.657,.219,.403),
                           (.712,.225,.409),(.746,.237,.396),(.793,.263,.31),
                           (.802,.274,.284)],.011,ink,.008)
                for j in range(8):
                    z=.241+.018*j
                    slash(satin,[(.566+.013*j,z),(.69,z+.004),(.771-.006*j,z+.006)],.0028,.016)
                # Bevel the inlet perimeter into a projecting corner blade.
                # Sampled densely and projected less, so the surface under the
                # top bar reads as one soft roll (review z4-4, item 3).
                inlet=[[(.453,.385,.018),(.492,.395,.036),(.617,.411,.039),(.686,.413,.037),(.752,.418,.029),(.793,.398,.018)],
                       [(.482,.341,.021),(.508,.355,.04),(.598,.389,.048),(.667,.405,.044),(.746,.406,.032),(.789,.386,.019)],
                       [(.492,.304,.02),(.521,.323,.038),(.584,.371,.045),(.658,.397,.04),(.746,.398,.028),(.787,.378,.018)]]
                soft=[]
                for t in line(0,1,6):
                    knots=[tuple((1-t)**2*a+2*t*(1-t)*b+t*t*c for a,b,c in zip(p0,p1,p2))
                           for p0,p1,p2 in zip(*inlet)]
                    soft.append([(y,)+tuple(ease(knots,y))
                                 for y in line(knots[0][0],knots[-1][0],15)])
                shell.grid(paint,[[face(y,z,.018+.7*(d-.018)) for y,z,d in row] for row in soft],s<0)
                slash(ink,[(.524,.248),(.551,.291),(.589,.348),(.646,.403)],.011,.031)
                panel(ink,[(.424,.424,.431),(.522,.395,.427),(.688,.401,.432),
                           (.764,.406,.431),(.79,.391,.416),(.798,.395,.402)],.025)
                slash(paint,[(.43,.429),(.54,.428),(.714,.433),(.765,.429),(.795,.405)],.006,.028)
                # Recess and folded return on the outboard duct wall.
                panel(ink,[(.686,.381,.39),(.712,.332,.398),(.737,.281,.39),
                           (.768,.259,.365),(.793,.257,.31)],.021)
                shell.grid(paint,[[face(y,z,d) for y,z,d in row] for row in [
                    [(.693,.396,.025),(.725,.397,.029),(.746,.387,.022)],
                    [(.714,.367,.032),(.748,.376,.038),(.761,.353,.025)],
                    [(.764,.285,.031),(.779,.301,.038),(.79,.282,.023)],
                    [(.786,.27,.026),(.792,.277,.028),(.796,.271,.022)]]],s<0)
                slash(satin,[(.691,.404),(.727,.398),(.74,.367),(.785,.275)],.012,.026)
                panel(ink,[(.41,.191,.199),(.529,.156,.24),(.583,.151,.231),
                           (.69,.157,.227),(.737,.176,.242),(.791,.226,.268)],.011)
                shell.tube(ink,[face(y,z,d) for y,z,d in [
                    (0,.148,.027),(.24,.146,.027),(.38,.151,.035),(.443,.173,.035),
                    (.513,.152,.031),(.593,.146,.025),(.7,.156,.021),(.752,.184,.017),
                    (.777,.225,.002)]],[.013,.013,.013,.013,.013,.012,.01,.008,.004],8)
                # Broaden the duct entry and carry the entire return with it.
                for index in range(duct_start,len(shell.vertices)):
                    gx,gy,gz=shell.vertices[index]
                    gy2 = gy+s*.049*ramp(.395,.54,abs(gy))*ramp(.828,.674,abs(gy))
                    shell.vertices[index]=(gx+end_x(X,gy2)-end_x(X,gy),gy2,gz)
            else:
                # One continuous lens loft around the rear corner. Each station
                # defines lower and upper rim heights.
                profile=[(.416,.711,.717),(.428,.697,.733),
                         (.468,.672,.751),(.53,.674,.766),
                         (.645,.677,.788),(.704,.681,.799),
                         (.774,.681,.81),(.824,.684,.818),
                         (.88,.689,.823),(.943,.699,.83),
                         (1.006,.728,.85),(1.065,.759,.865),
                         (1.173,.788,.873),(1.282,.809,.875),
                         (1.366,.838,.871),(1.396,.858,.864)]
                def wrap(y,z,d):
                    # Keep the optical layers parallel as the lens turns.
                    # Seat the pointed return nearly flush with the quarter.
                    # Stand the wraparound elbow clear of the bumper flare.
                    d += .012*ramp(.71,.825,y)*ramp(1.015,.94,y)
                    d *= 1-.62*ramp(.823,1.055,y)
                    if y<=.785:
                        return face(y,z,d)
                    end=.975
                    if y>=end:
                        x,v,h=sidepoint(-2.16+y-.88,z,s)
                        # Lift the upper return along the shoulder normal.
                        return x,v+s*d,h+d*ramp(end,1.07,y)*ramp(.8,.875,z)
                    a=Vector(face(.785,z,d))
                    corner=Vector(face(.857,z,d))
                    x,v,h=sidepoint(-2.16+end-.88,z,s)
                    b=Vector((x,v+s*d,h))
                    corner.y+=s*d
                    u=(y-.785)/(end-.785)
                    return a*(1-u)**2+2*u*(1-u)*corner+b*u*u
                lens=[(y,*ease(profile,y)) for y in line(profile[0][0],profile[-1][0],100)]
                def lens_pt(row,f,d):
                    y,lo,hi=row
                    return wrap(y,lerp(lo,hi,f),d+.007*sin(pi*f))
                # Rolled black bezel with a return into the sheet metal.
                shell.grid(smoke,[[lens_pt(row,u,d) for u,d in
                                 [(0,-.003),(0,.006),(.04,.011),(.19,.012),
                                  (.52,.012),(.9,.011),(1,.006),(1,-.003)]]
                                for row in lens],s>0)
                shell.grid(oxblood,[[lens_pt(row,u,.013) for u in line(.09,.93,14)]
                                for row in lens],s>0)
                # The lit blade widens into a wedge on the quarter. End
                # it inside the red lens, leaving the pointed nose dark.
                blade=[(.416,.39,.42),(.444,.18,.62),(.69,.16,.61),
                       (.755,.155,.60),(.827,.16,.61),(.88,.17,.65),
                       (.936,.195,.83),(.986,.21,.94),(1.055,.30,.93),(1.19,.50,.81),
                       (1.28,.70,.74)]
                # Fractions across the red blade. The light pipe tracks the
                # bottom edge through the bend, then flares up the quarter.
                pipe=[(.435,.37,.45),(.476,.06,.93),(.70,.055,.93),
                      (.83,.05,.94),(.90,.09,.94),(.97,.18,.94),(1.06,.16,.91),
                      (1.15,.26,.87),(1.25,.72,.76)]
                guide=[]
                core=[]
                chamber=[]
                for row in lens:
                    y=row[0]
                    if y<=1.274:
                        lower,top_edge=ease(blade,y)
                        guide.append([lens_pt(row,lerp(lower,top_edge,t),.023+.003*sin(pi*t))
                                      for t in line(0,1,8)])
                        if pipe[0][0] <= y <= pipe[-1][0]:
                            lo,hi=ease(pipe,y)
                            core.append([lens_pt(row,lerp(lower,top_edge,lerp(lo,hi,t)),
                                                 .0265+.0045*sin(pi*t))
                                         for t in (0,.21,.44,.56,.65,.79,.88,.95,1)])
                    start=lerp(.65,.928,ramp(.69,.87,y))
                    if y<.963:
                        chamber.append([lens_pt(row,lerp(start,.94,t),.015)
                                        for t in line(0,1,6)])
                shell.grid(smoke,chamber,s>0)
                # Close the blade back to the reflector. The dark vertical
                # returns remain visible from a grazing rear-quarter view.
                for edge in (0,-1):
                    wall=[]
                    for row,strip in zip(lens,guide):
                        f=ease(blade,row[0])[edge]
                        wall.append([lens_pt(row,f,.013),lens_pt(row,f,.020),strip[edge]])
                    shell.grid(oxblood,[r[:2] for r in wall],(s>0)==(edge==0))
                    shell.grid(red,[r[1:] for r in wall],(s>0)==(edge==0))
                luminous(garnet,guide,s>0,(.06,.37,.72,.96,1,.96,.72,.37,.06))
                luminous(diffuser,core,s>0,(.23,.68,.90,1,1.65,1.85,1.75,1.25,.36))
                shell.grid(cover,[[lens_pt(row,t,.009+.028*sin(pi*t)**.62)
                                   for t in line(.012,.988,12)] for row in lens],s>0)
                # The outer light pipe sits in a polished channel. A bevel
                # catches the sky above the diffuser, with a dark lower seam.
                for edge,mat in ((0,oxblood),(1,red)):
                    lip=[]
                    for row in lens:
                        y=row[0]
                        if not pipe[0][0]<=y<=pipe[-1][0]: continue
                        low,high=ease(blade,y)
                        rim=ease(pipe,y)[edge]
                        lip.append([lens_pt(row,lerp(low,high,rim+(2*edge-1)*offset),depth)
                                    for offset,depth in ((0,.0266),(.023,.0278),(.058,.0255))])
                    shell.grid(mat,lip,(s>0)==bool(edge),smooth=False)
                # Fine prisms behind the smoked upper strip, above a
                # translucent red reveal along the lower edge.
                for k in range(17):
                    a=.473+.019*k
                    shell.grid(satin,[[lens_pt((y,*ease(profile,y)),u,d)
                                       for u in (.70,.87)] for y,d in
                                      ((a,.016),(a+.006,.022),(a+.016,.016))],
                               s>0,smooth=False)
                shell.grid(red,[[lens_pt(row,u,.018) for u in (.12,.185)]
                                for row in lens if .445<row[0]<1.15],s>0)
                for u in (0,1):
                    borders.append(len(shell.vertices))
                    shell.tube(gap,[lens_pt(row,u,.006) for row in lens],.0022,6)
                    borders.append(len(shell.vertices))
                # Recessed number plate well and faceted bumper shoulders.
                pocket=[(0,.372,.538),(.212,.373,.538),(.256,.378,.538),
                        (.282,.391,.538),(.303,.42,.541),(.34,.506,.546),
                        (.346,.531,.544)]
                panel(gap,pocket,.002)
                shell.grid(paint,[[face(y,z,d*.36) for y,z,d in row] for row in [
                    [(0,.365,.003),(.224,.366,.005),(.27,.371,.007),(.303,.394,.012),(.344,.485,.014),(.363,.531,.012)],
                    [(0,.349,.012),(.234,.349,.017),(.29,.36,.024),(.327,.39,.029),(.369,.487,.026),(.392,.531,.019)],
                    [(0,.343,.011),(.238,.341,.016),(.31,.351,.022),(.35,.382,.026),(.405,.478,.019),(.473,.529,.009)]]],s>0)

                # Down-facing lamps and offset reversing camera under
                # the overhang. All share the bumper's final deformation.
                if s<0:
                    shell.block(ink,face(0,.548,.006),(.021,.54,.009),radius=.002)
                shell.block(gap,face(.145,.541,.026),(.024,.049,.009))
                shell.block(led,face(.145,.537,.028),(.016,.031,.004))
                if s<0:
                    shell.block(satin,face(.059,.532,.035),(.031,.035,.026))
                    shell.ellipsoid(ink,face(.059,.529,.05),(.008,.014,.011))
                    shell.tube(iron,[face(.059+.008*cos(t),.529+.008*sin(t),.057)
                                     for t in line(0,TAU,16)[:-1]],.001,5,True,(1,0,0))
                    shell.tube(smoke,[face(.059,.529,d) for d in (.054,.058,.06)],
                               [.006,.007,.005],12,axis=(0,1,0))
                # Flush circular parking sensors following the bumper curvature.
                for y,z in [(.461,.448),(.724,.494)]:
                    shell.tube(gap,[face(y+.011*cos(t),z+.011*sin(t),.0019)
                                    for t in line(0,TAU,18)[:-1]],.0013,5,True,(1,0,0))
                # Vertically cut bumper outlet and corner reflectors.
                # Roll the corner down into the vent. A narrow red prism sits
                # on the lower return, tapering into the body at its inner end.
                panel(gap,[(.704,.345,.35),(.749,.345,.369),(.771,.35,.395),
                           (.784,.36,.476),(.799,.38,.537),(.81,.416,.552),
                           (.817,.491,.541)],.01,ink,.004)
                lens=[(.546,.362,.365),(.571,.36,.37),(.639,.359,.372),
                      (.705,.361,.375),(.742,.365,.38),(.763,.372,.385),
                      (.774,.384,.39)]
                panel(ink,[(y,a-.006,b+.005) for y,a,b in lens],.014)
                shell.grid(red,[[face(y,lerp(a,b,t),d) for t,d in
                                 [(0,.014),(.14,.018),(.75,.019),(1,.015)]]
                                for y,a,b in lens],s>0)
                # Sculpt the folded valance as one panel. The centre sits
                # higher, then the shoulder sweeps over the tailpipe reveal.
                apron=[(0,.166,.319,.001),(.225,.164,.32,.003),
                       (.346,.161,.316,.007),(.41,.157,.307,.012),
                       (.496,.16,.31,.014),(.594,.168,.32,.017),
                       (.701,.181,.33,.018),(.747,.201,.337,.015),
                       (.773,.23,.335,.012),(.791,.268,.329,.007),
                       (.799,.293,.315,0)]
                rows=[]
                for y in line(0,.799,64):
                    lo,hi,flare=ease(apron,y)
                    rib=.011*ramp(.32,.24,y)*ramp(.075,.12,y)
                    rows.append([face(y,lerp(lo,hi,t),depth+flare*w+rib*a)
                                 for t,depth,w,a in [
                        (0,-.01,0,0),(.035,.006,.2,0),(.092,.014,.25,0),
                        (.13,.014,.4,0),(.28,.008,.5,1),(.54,.006,.58,.8),
                        (.72,.008,.66,.14),(.85,.013,.87,0),(.91,.014,1,0),
                        (.955,.012,.9,0),(1.,.004,.2,0),(1.014,-.002,0,0)]])
                shell.grid(lower_trim,rows,s>0)
                # A shallow shadow line with paired low strakes underneath.
                # The outer shoulders rise to frame the two tailpipes.
                cove=[]
                for y in line(0,.432,46):
                    z=.236-.007*ramp(.22,.36,y)-.043*ramp(.355,.47,y)
                    lo=.166-.003*ramp(.18,.35,y)
                    k=ramp(.432,.349,y)
                    bead=.008*exp(-((y-.142)/.011)**2)+.007*exp(-((y-.312)/.012)**2)
                    cove.append([face(y,lerp(lo,z,t),d+bead*w-.013*(1-k))
                                 for t,d,w in [(0,.001,0),(.055,.019,.74),(.105,.023,1),
                                               (.21,.02,1),(.46,.022,.59),(.71,.023,.1),
                                               (.81,.024,0),(.89,.03,0),(.95,.029,0),(1,.008,0)]])
                shell.grid(lower_trim,cove,s>0)
                # Rolled, slash-cut trapezoidal finishers, sloping outboard.
                # Run the bevel back inside to a soot-black recessed cap.
                corners=[(.461,.199),(.485,.259),(.507,.271),(.644,.279),
                         (.698,.242),(.69,.206),(.661,.191),(.502,.188)]
                profile=[]
                for i,b in enumerate(corners):
                    a,c=corners[i-1],corners[(i+1)%len(corners)]
                    for t in line(0,1,5):
                        profile.append(tuple(q+.29*((p-q)*(1-t)**2+(r-q)*t*t)
                                             for p,q,r in zip(a,b,c)))
                def ring(w,h,d):
                    return [face(.59+(y-.587)*w*.91,.242+(z-.242)*h,
                                 d+.075*(y-.587)-.17*(z-.242)) for y,z in profile]
                # Clockwise perimeter seen from the driver's left side.
                seat=ring(1.09,1.19,.041)
                wall=ring(1.,1.,.054)
                shell.grid(ink,[ring(1.19,1.42,.016),ring(1.14,1.31,.042),
                                seat,ring(1.03,1.06,.033)],s>0,True)
                shell.grid(satin,[ring(1.,1.,.031),wall,ring(.991,.98,.058),
                                  ring(.982,.956,.059),ring(.952,.895,.057),
                                  ring(.947,.88,.052)],s>0,True)
                shell.grid(gap,[ring(.947,.88,.052),ring(.868,.719,.037),
                                ring(.45,.37,.035)],s>0,True)
                shell.emit(gap,ring(.45,.37,.035),[tuple(range(len(profile)))],reverse=s<0)
                panel(ink,[(0,.783,.868),(.25,.785,.867),(.445,.798,.859),
                           (.529,.818,.843),(.555,.83,.834)],.006)
                # Slim, unlit high-level brake lens inside the spoiler.
                panel(red,[(0,.819,.827),(.134,.82,.828),(.158,.822,.826)],.013)
                # Solid raised boot lettering. Outline coordinates in mm
                # run left to right as seen from behind the car.
                origin=.176 if s<0 else .328
                def emblem(outline,material=script,ring=False):
                    def edge(depth):
                        # The backs follow the lid. Both chrome faces sit
                        # on the same upward-tilted plane, clear of the skin.
                        if depth<.001:
                            return [face(origin-s*u*.001,.698+v*.001,depth) for u,v in outline]
                        return [(end_x(X,.29)-depth+.16*v*.001,
                                 s*origin-u*.001,.698+v*.001) for u,v in outline]
                    area=sum(a*d-b*c for (a,b),(c,d) in zip(outline,outline[1:]+outline[:1]))
                    back,front_edge=edge(.0005),edge(.010)
                    if ring:
                        # Only the inner and outer walls bound the open zero.
                        shell.grid(iron,[back[:2],front_edge[:2]],area>0,smooth=False)
                        shell.grid(iron,[back[2:],front_edge[2:]],area>0,smooth=False)
                    else:
                        shell.grid(iron,[back,front_edge],area>0,True,smooth=False)
                    shell.emit(material,front_edge,[tuple(range(len(outline)))],reverse=area<0)
                if s<0:
                    for k,col in enumerate([blue,satin,red]):
                        u=k*11
                        emblem([(u,0),(u+10,0),(u+21,27),(u+11,27)],col)
                    emblem([(33,0),(44,27),(55,27),(56,15),(63,27),(74,27),
                            (76,0),(66,0),(65,11),(59,0),(50,0),(49,11),(44,0)])
                    emblem([(82,5),(82,12),(96,27),(110,27),(99,14),(109,14),
                            (109,20),(121,20),(121,0),(109,0),(109,5)])
                    # Open centre on the squared zero.
                    outer=[(128,0),(168,0),(168,27),(128,27)]
                    inner=[(141,7),(155,7),(155,20),(141,20)]
                    for j in range(4):
                        emblem([outer[j-1],outer[j],inner[j],inner[j-1]],ring=True)
                    for lo,hi in [(0,18),(20,27)]:
                        emblem([(176,lo),(187,lo),(187,hi),(176,hi)])
                else:
                    emblem([(0,0),(2,4),(35,20),(9,20),(13,27),(74,27),
                            (30,7),(60,7),(56,0)])
                    emblem([(47,8),(49,12),(82,27),(103,27),(78,15),(89,15),
                            (94,18),(106,18),(96,0),(82,0),(87,8)])
        # Fictional plate with model lettering, never owner identifiers.
        pz = .455+plate_lift if front<0 else .356
        start = len(shell.vertices)
        shell.block(ink,(X+front*.012,0,pz),(.049,.526,.116) if front<0 else (.049,.54,.128),radius=.005 if front<0 else .011)
        shell.block(white,(X+front*.038,0,pz),(.004,.515,.107))
        shell.block(blue,(X+front*.041,-front*.23,pz),(.004,.049,.106))
        # Small registration strip with a ring of dots and GR country mark.
        def plate(u,v):
            return (X+front*.044,front*(u-.23),pz+v)
        for t in line(0,TAU,12)[:-1]:
            shell.block(white,plate(.014*cos(t),.026+.014*sin(t)),(.001,.0025,.0025))
        for path in [[(-.004,-.021),(-.014,-.021),(-.014,-.036),(-.004,-.036),
                      (-.004,-.029),(-.009,-.029)],
                     [(.003,-.036),(.003,-.021),(.014,-.021),(.014,-.028),(.003,-.028)],
                     [(.008,-.028),(.015,-.036)]]:
            shell.tube(white,[plate(u,v) for u,v in path],.0012,5,axis=(1,0,0))
        # TR3X0. Each stroke has its own endpoints, including both arms of X.
        glyphs = {
            'T': [[(0,1),(1,1)],[(.5,1),(.5,0)]],
            'R': [[(0,0),(0,1),(.75,1),(1,.86),(1,.65),(.76,.51),(0,.51)],
                  [(.46,.51),(1,0)]],
            '3': [[(0,.95),(.18,1),(.8,1),(1,.88),(1,.64),(.78,.51),(.32,.51)],
                  [(.78,.51),(1,.4),(1,.13),(.77,0),(.18,0),(0,.07)]],
            'X': [[(0,1),(1,0)],[(0,0),(1,1)]],
            '0': [[(.21,0),(0,.15),(0,.85),(.21,1),(.79,1),(1,.85),(1,.15),(.79,0),(.21,0)]]}
        for j,char in enumerate('TR3X0'):
            for stroke in glyphs[char]:
                shell.tube(gap,[(X+front*.044,front*(.024+(j-2)*.074+(y-.5)*.044),pz+(z-.5)*.071)
                                for y,z in stroke],.0057,8,axis=(1,0,0))
        # Rigid backing for the rectangular metal plate.
        for j in range(start,len(shell.vertices)):
            x,y,z=shell.vertices[j]
            shell.vertices[j]=(x+(.052 if front<0 else .004),y,z)
        untouched.update(range(start,len(shell.vertices)))
    def crest(part,center,r,normal,sideaxis):
        # Tiny blue/white enamel wheel centres and front/rear roundels.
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
    crest(shell,(-2.184,0,.702),.041,(-1,0,0),(0,1,0))
    # Fine silver divider and lettering on the rear roundel.
    shell.tube(metal,[(-2.185, .027*cos(t), .702+.027*sin(t))
                      for t in line(0,TAU,32)[:-1]],.0007,5,True,(1,0,0))
    roundel_letters=[
        (-.82,[(-3,-4),(-3,4),(1,4),(3,3),(3,1),(1,0),(-3,0)]),
        (-.82,[(1,0),(3,-1),(3,-3),(1,-4),(-3,-4)]),
        (0,[(-4,-4),(-4,4),(0,-1),(4,4),(4,-4)]),
        (.82,[(-5,4),(-3,-4),(0,1),(3,-4),(5,4)])]
    for angle,path in roundel_letters:
        shell.tube(silver,[(-2.1855,-.033*sin(angle)-.001*(u*cos(angle)+v*sin(angle)),
                            .702+.033*cos(angle)+.001*(v*cos(angle)-u*sin(angle)))
                           for u,v in path],.0008,5,axis=(1,0,0))
    # The badge sits on the finished hood tangent above the kidneys.
    badge_start=len(shell.vertices)
    crest(shell,(2.087,0,.673),.042,(.42,0,.91),(0,1,0))
    untouched.update(range(badge_start,len(shell.vertices)))
    # Door mirrors. The upper edge falls away from the inboard corner.
    # Build the surround and cap from the glass plane to avoid an exposed
    # disc behind the housing. Local u points outwards, d into the cap.
    lens=finish('MirrorGlass',(.135,.16,.18),.93,.08,coat=.25)
    for s in [-1,1]:
        yaw=.37 if s<0 else .2
        def mirror(u,h,d):
            return (.145+d*cos(yaw)-u*sin(yaw),
                    s*(.884+u*cos(yaw)+d*sin(yaw)),.986+h)
        # Shared with the cockpit overlay in Tools/mirrors.js.
        def contour(t,d,w,h,offset=0):
            def corner(a):return (1 if a>0 else -1)*abs(a)**.48
            u,v=corner(cos(t)),corner(sin(t))
            return mirror(w*(u-.12*v)+offset,h*(v-.14*u-.14*u*v),d)
        angles=line(0,TAU,40)[:-1]
        sections=[(0,.098,.053),(-.004,.1,.055),(-.006,.106,.061),
                  (-.005,.109,.064),(.003,.114,.068),(.02,.117,.07,-.004),
                  (.053,.116,.069,-.012),(.085,.106,.066,-.026),
                  (.108,.089,.058,-.035),(.124,.062,.043,-.04),
                  (.132,.034,.026,-.042),(.135,.003,.003,-.043)]
        rows=[[contour(t,*section) for t in angles] for section in sections]
        shell.emit(lens,rows[0],[tuple(range(len(angles)))],reverse=s>0)
        shell.grid(ink,rows[:5],s>0,True)
        shell.grid(paint,rows[4:],s>0,True)
        shell.emit(paint,rows[-1],[tuple(range(len(angles)))],reverse=s<0)
        # Smoked turn indicator wraps across the outer lower corner.
        path=[contour(t,*sections[k]) for k,t in [
            (4,-.15),(5,-.14),(6,-.14),(7,-.16),(8,-.24),(9,-.54),
            (9,-pi+.76),(8,-pi+.44),(7,-pi+.36)]]
        shell.tube(ink,path,[.002,.006,.007,.008,.008,.008,.008,.006,.002],8)
        shell.tube(iron,[(x+.005,s*.004+y,z) for x,y,z in path[1:-2]],
                   [.001,.003,.004,.004,.004,.001],7)
        # Flattened bridge rises out of the window corner, then runs level
        # into the black lower shell.
        bridge=[]
        for x,y,z,w,h in [(.425,.726,.868,.059,.031),(.401,.744,.89,.055,.033),
                           (.354,.764,.916,.048,.023),(.311,.777,.925,.039,.016),
                           (.273,.801,.928,.038,.015),(.239,.836,.933,.045,.02),
                           (.225,.888,.937,.047,.022)]:
            bridge.append([(x+w*cos(t),s*y,z+h*sin(t)) for t in line(0,TAU,16)[:-1]])
        shell.grid(ink,bridge,s<0,True)

    # IMG_4477 and IMG_4480. The shoulder rolls away from the
    # turned edge, leaving a lighter plane on the outer third.
    alloy = finish('FerricGrey', (.16,.15,.14), .55,.40)
    fold = finish('FerricFold', (.375,.354,.327), .55,.31)
    # A fine turned line rather than a polished ring (review z4-4).
    flange = finish('RimLip', (.66,.63,.59), .74,.30)
    disc = finish('BrakeGrey', (.26,.265,.275), .72, .34)
    for axle in AXLES:
        for s in [1,-1]:
            w = Part()
            origin = (axle,s*TRACK,RADIUS)
            def ring(t,r,d):
                return (axle+r*cos(t), s*(TRACK+d), RADIUS+r*sin(t))
            def lathe(mat,profile,n=72):
                w.grid(mat,[[ring(t,r,d) for t in line(0,TAU,n)[:-1]]
                            for r,d in profile],rev=s<0,loop=True)
            width = .129 if axle<0 else .116
            # Continuous tread with four cut rain channels, sidewall bead,
            # rolled rim, slotted rotor and separate inset wheel bolts.
            # Outer flange measured against the side photo. Carry the bead
            # and spoke tips out to meet it, keeping tread and brakes fixed.
            tread=[(.251,-width+.01),(.283,-width),(.316,-width+.005),
                   (.328,-width+.012),(.333,-width+.022)]
            for d in (-.069,-.022,.022,.069):
                tread += [(.334,d-.004),(.329,d-.0029),(.329,d+.0029),(.334,d+.004)]
            tread += [(.333,width-.023),(.33,width-.016),(.324,width-.009),(.315,width-.003),
                      (.299,width+.001),(.285,width+.002),(.276,width+.002),(.266,width),(.251,width-.003)]
            lathe(rubber,tread)
            for rr in [.272,.29,.303]:
                lathe(rubber,[(rr-.001,width+.001),(rr,width+.0034),(rr+.0015,width+.001)])
            # Moulded size lettering between the sidewall ribs.
            strokes={'2':'789654123','5':'98745632','3':'789632 56',
                     '0':'789632147','R':'1478965 53','1':'852','9':'4569874 63',
                     '/':'159','7':'9875 52'}
            size='275/35 R19' if axle<0 else '255/35 R19'
            # The sidewall in IMG_4480 reads Pilot Super Sport. Mould
            # the two arcs into the rubber on opposite sides of the bead.
            strokes.update(M='17593',I='82',C='9713',H='71 93 46',E='9713 45',
                           L='713',N='1739',P='17964',O='17931',T='79 82',
                           S='9745632',U='7139')
            for text,angle in [(size,pi/2),('MICHELIN',-pi/2),('PILOT SUPER SPORT',0)]:
                for i,char in enumerate(text):
                    for path in strokes.get(char,'').split():
                        pts=[]
                        for k in path:
                            v,u=divmod(int(k)-1,3)
                            t=angle+s*((i-(len(text)-1)/2)*.047+(u-1)*.015+.003*(v-1))
                            pts.append(ring(t,.281+.005*(v-1),width+.0022))
                        w.tube(rubber,pts,.0009,4)
            d = width-.004
            lathe(satin,[(.255,d),(.252,-width),(.233,-width),(.230,d)])
            # Black breaks between rim arcs at each shoulder (IMG_4480).
            phase=-pi*.5+.05
            lip=[(.262,-.002),(.260,.003),(.258,.004),(.252,.004),(.251,.002)]
            lathe(ink,[(r,d+h-.001) for r,h in lip],100)
            for i in range(5):
                a=phase+i*TAU/5
                for lo,hi in [(-.231,.231),(.253,TAU/5-.253)]:
                    w.grid(flange,[[ring(t,r,d+h) for t in line(a+lo,a+hi,10)]
                                    for r,h in lip],rev=s<0)
            # Recessed step behind the narrow bright flange, visible
            # between the dark spoke shoulders in the rear wheel study.
            lathe(alloy,[(.251,d+.002),(.248,d-.002),(.235,d-.009),(.232,d-.013)])
            lathe(ink,[(.232,d-.013),(.229,d-.022),(.229,d-.036)])
            lathe(alloy,[(.229,d-.036),(.226,d-.046),(.213,d-.057),(.210,d-.062)])
            lathe(satin,[(.210,d-.062),(.210,d-.089)])
            valve=phase+3*TAU/5
            w.tube(satin,[ring(valve,r,d+h) for r,h in
                          [(.232,-.024),(.224,-.021),(.211,-.014)]],[.007,.005,.004],10)
            w.tube(alloy,[ring(valve,.213,d-.015),ring(valve,.206,d-.011)],.0045,10)
            lathe(disc,[(.182,d-.081),(.183,d-.054),(.177,d-.053),(.102,d-.053),(.083,d-.056)])
            lathe(satin,[(.09,d-.059),(.089,d-.034),(.08,d-.026),(.06,d-.021),(.052,d-.020),(.001,d-.018)],40)
            # Machined scoring at the inner and outer limits of pad travel.
            for r in (.106,.174):
                lathe(iron,[(r+.001,d-.0528),(r,d-.0524),(r-.001,d-.0528)])
            for i in range(30):
                angle=i*TAU/30
                for rad,off in [(.166,.036),(.148,0),(.13,-.066)]:
                    t=angle+off
                    center=ring(t,rad,d-.0525)
                    vertices=[(center[0]+.0026*cos(k),center[1],center[2]+.0026*sin(k))
                              for k in line(0,TAU,6)[:-1]]
                    w.emit(gap,vertices,[tuple(range(6))],reverse=s>0)
            for i in range(5):
                a=phase+i*TAU/5
                # Recessed hex heads between adjacent pairs.
                def lug(r,h,n):
                    x,y,z=ring(a+pi/5,.056,d+h-.006)
                    return [(x+r*cos(t),y,z+r*sin(t)) for t in line(0,TAU,n)[:-1]]
                w.grid(alloy,[lug(.019,-.022,16),lug(.018,-.012,16),
                              lug(.016,-.010,16),lug(.014,-.011,16)],rev=s<0,loop=True)
                w.grid(ink,[lug(.014,-.011,16),lug(.013,-.022,16)],rev=s<0,loop=True)
                w.grid(satin,[lug(.010,-.022,6),lug(.010,-.015,6),
                              lug(.008,-.014,6)],rev=s<0,loop=True,smooth=False)
                w.emit(satin,lug(.008,-.014,6),[tuple(range(6))],reverse=s>0)
                for sign in (-1,1):
                    # IMG_4477. The cast spine climbs from the bolt circle
                    # to a knuckle, then steps back behind the narrow cut
                    # face. The two corners of the cut are staggered.
                    # Axis, inside, cut edge, outside, height, bevel (mm).
                    profile=[(39, 3, 8,17,-18,1.2),
                             (53, 5,14,19,-16,1.6),
                             (78, 9,21,34,-12,2.0),
                             (95,12,25,42, -9,2.2),
                             (122,16,30,54,-4,2.4),
                             (135,17,33,59,-1,1.4),
                             (148,18,36,63, 2, .9),
                             (161,19,39,67, 5, .7),
                             (169,20,41,69, 6, .8),
                             # The notch: cut and outer flank jump 11 mm
                             # within 3 mm of radius, kinking the outline.
                             (172,20,53,80, 7, .8),
                             (184,22,65,85, 7, .7),
                             (192,24,67,86, 7, .7),
                             (232,34,74,91, 5, .6),
                             (253,39,78,94, 4, .6)]
                    def facet(section):
                        r,inner,cut,outer,h,drop=section
                        def point(u,offset):
                            # Trim the wide outside corner to the curved lip.
                            radius=min(r,sqrt(260**2-u**2))
                            x,y,z=ring(a,radius*.001,d+(h+offset)*.001)
                            return (x-sign*u*.001*sin(a),y,z+sign*u*.001*cos(a))
                        cut+=min(3.5,.30*(outer-cut))
                        # Only the outer flank steps out. Carry that fold
                        # from the offset knuckle to the turned rim.
                        crown=inner+.32*(cut-inner)
                        ridge=cut+.74*(outer-cut)
                        # Sink the shoulder at the elbow. Keep the return
                        # clear of the fixed caliper through a full rotation.
                        step=ramp(139,169,r)
                        floor=lerp(-16,-22-h,ramp(53,95,r))
                        return [point(inner-2,floor),point(inner-1,-drop-3),
                                point(inner,-drop-1),point(crown,.7+2.6*step),point(cut,-1.25-2*step),
                                point(cut+1,-3),point(cut+2,-5-10*step),
                                point(ridge,max(floor+3,-10-9*step)),
                                point(outer-1,floor+1),point(outer,floor)]
                    rows=[facet(section) for section in profile]
                    for j in range(9):
                        band=[row[j:j+2] for row in rows]
                        if j==3:
                            w.grid(fold,band[6:],rev=sign==s,smooth=False)
                            band=band[:7]
                        w.grid(alloy,band,rev=sign==s,smooth=j in (0,1,6,8))
            lathe(alloy,[(.047,d-.023),(.045,d-.018),(.042,d-.017),
                         (.035,d-.017),(.032,d-.015)],40)
            lathe(satin,[(.036,d-.024),(.036,d-.017),(.034,d-.014),(.006,d-.014)],32)
            crest(w,ring(0,0,d-.012),.028,(0,s,0),(1,0,0))
            label=('F' if axle>0 else 'R')+('L' if s>0 else 'R')
            w.object('Wheel_'+label,root,origin)
            # Fixed bridge follows the rotor. The two piston housings end
            # 5 mm behind the rotating spokes, with a recessed centre web.
            shell.grid(blue,[[ring(pi+t,r,d+h) for r,h in [
                (.127,-.052),(.124,-.042),(.13,-.034),(.158,-.031),
                (.185,-.036),(.193,-.043),(.193,-.069),(.185,-.074)]]
                for t in line(-.37,.37,16)],s<0)
            for t in (-.255,.255):
                shell.ellipsoid(blue,ring(pi+t,.156,d-.041),(.032,.014,.027),16,8,t)
            for j,col in enumerate([white,blue,red]):
                shell.block(col,ring(pi+.043*j-.043,.154,d-.030),(.014,.002,.005),.21)
    # Driver footwell. The brake hangs from the dash, while the narrow
    # accelerator pivots at the carpet. Local depth faces the driver.
    cabin.block(satin,(-.14,.36,.302),(.538,.462,.006))
    cabin.tube(iron,[(.106,.401,.551),(.064,.388,.485),(.034,.358,.412)],.011,7)
    for brake,y,z,x,angle,w,h in [(True,.352,.407,.032,.34,.096,.066),
                                   (False,.222,.392,.059,.44,.048,.167)]:
        def tread(u,v,d):
            return (x+v*sin(angle)-d*cos(angle),y+u,z+v*cos(angle)+d*sin(angle))
        cabin.block(rubber,tread(0,0,0),(.018,w,h),angle,.007)
        cabin.block(metal,tread(0,0,.009),(.004,w-.003,h-.003),angle,.0014)
        cabin.block(rubber,tread(0,0,.012),(.003,w-.011,h-.012),angle,.001)
        cabin.block(iron,tread(0,0,.014),(.002,.005,h-.014),angle)
        for side in (-1,1):
            for j in range(2 if brake else 7):
                v=h*.31-j*.017
                cabin.tube(metal,[tread(side*u*w,v-d,.014) for u,d in
                                  [(.04,0),(.30,.008),(.40,.008)]],.0015,5)
    cabin.block(rubber,(.017,.222,.31),(.054,.066,.013),radius=.004)
    alloy=finish('CabinAluminium',(.45,.46,.48),.76,.37)
    resin=finish('SwitchPanel',(.009,.011,.014),.16,.28)
    # Sample the sewn paths on the actual loft. Short individual thread
    # faces, spaced by arc length, follow each rounded panel into a turn.
    def stitches(path,normal):
        axis=Vector(normal)
        distance=.002
        for a,b in zip(path,path[1:]):
            a,b=Vector(a),Vector(b)
            tangent=(b-a).normalized()
            across=axis.cross(tangent).normalized()
            outward=tangent.cross(across)
            while distance<(b-a).length:
                p=a+distance*tangent+.00105*outward
                u,v=.00176*tangent,.00069*across
                cabin.emit(trim,[p-u-v,p+u-v,p+u+v,p-u+v],[(0,1,2,3)])
                distance+=.0045
            distance-=(b-a).length

    liner=finish('Headliner',(.014,.014,.016),0,.78)
    hoop_shell=finish('RollCover',(.081,.086,.095),.54,.39)
    # Open interior tub, door caps and twin rollover hoops.
    cabin.block(gap,(-.395,0,.238),(1.5,1.405,.124))
    cabin.block(leather,(-1.044,0,.566),(.141,1.49,.528))
    for s in (-1,1):
        edge=[top(x,.765,s) for x in xs if -1.05<=x<=.512]
        cabin.grid(leather,[[v,(v[0],s*.638,v[2]-.075),(v[0],s*.63,.255)] for v in edge],s>0)
        cabin.tube(ink,edge,.014,7)
        # Inner threshold visible between the cushion and closed door.
        # Roll the two black seals around a brushed scuff plate (4504–05).
        cabin.block(ink,(-.283,s*.601,.301),(.908,.07,.042),radius=.012)
        cabin.block(metal,(-.295,s*.601,.321),(.688,.039,.004),radius=.0018)
        # Dark anodised rails and the diagonal relief in the brushed insert.
        for u in (.580,.622):
            cabin.tube(satin,[(x,s*u,.322) for x in (-.642,.052)],.0016,6)
        for j in range(5):
            x=-.604+.034*j
            cabin.tube(iron,[(x+v*.58,s*(.601+v),.3231) for v in (-.017,.017)],.00068,5)
        for u in (.574,.628):
            cabin.tube(rubber,[(x,s*u,.322) for x in (-.704,.136)],.0045,8)
        for i,m in enumerate((blue,satin,red)):
            x=-.364+.011*i
            cabin.emit(m,[(x+u,s*(.601+v),.3234) for u,v in
                       [(-.007,-.013),(.002,-.013),(.014,.013),(.005,.013)]],
                       [(0,1,2,3)],reverse=s<0)
        # Owner 4506 and 4502. Two rows of short stitches follow the
        # shoulder, the return under the pull and the padded armrest.
        def door_seam(path):
            cabin.tube(gap,path,.00125,5)
            step=.003
            for start,stop in zip(path,path[1:]):
                direction=Vector(stop)-Vector(start)
                length=direction.length
                along=direction.normalized()
                across=Vector((0,-s,0)).cross(along).normalized()
                while step<length:
                    for side in (-1,1):
                        p=Vector(start)+step*along+.004*side*across+Vector((0,-s*.00065,0))
                        u,v=.00195*along,.00057*across
                        cabin.emit(trim,[p-u-v,p+u-v,p+u+v,p-u+v],[(0,1,2,3)])
                    step+=.0056
                step-=length

        # The upper fold rises toward the vent. A second scallop above
        # the release slopes back down to meet the memory keys.
        pad=[]
        for x in line(-.97,.167,62):
            rise=.043*ramp(-.786,-.11,x)
            end=ramp(-.109,.084,x)+ramp(-.777,-.948,x)
            seam=.757+rise
            fold=.686+.049*ramp(-.742,-.302,x)-.019*ramp(-.31,-.032,x)
            pad.append([(x,s*(y+.035*end),z-.023*end) for y,z in [
                (.663,.83+.45*rise),(.636,seam+.023),(.622,seam+.01),
                (.619,seam+.006),(.619,seam-.006),(.618,fold+.008),
                (.62,fold+.002),(.627,fold-.003),(.641,fold-.005)]])
        cabin.grid(leather,pad,s>0)
        door_seam([(x,s*(abs(y)-.0007),z-.006) for x,y,z in
                   (row[3] for row in pad[9:53])])
        # Roll the lower insert over the stitched edge. Its upper edge
        # tracks the long diagonal rear corner of the latch housing.
        insert=[]
        for x in line(-.89,-.104,55):
            z=.599+.044*ramp(-.353,-.596,x)-.034*ramp(-.739,-.898,x)
            y=.613+.028*ramp(-.756,-.881,x)+.015*ramp(-.172,-.104,x)
            insert.append([(x,s*(y+dy),z+dz) for dy,dz in
                           [(.026,.018),(.008,.013),(.002,.009),(0,.006),
                            (0,-.006),(.001,-.012),(.007,-.024),(.026,-.108)]])
        cabin.grid(leather,insert,s>0)
        door_seam([(x,s*(abs(y)-.0007),z-.006) for x,y,z in
                   (row[3] for row in insert[6:-3])])
        # Narrow graphite reveal around the brushed release.
        def door_ring(w,h,y):
            return [(-.268+w*u,s*y,.674+.91*h*v) for u,v in [
                (-.093,-.041),(.056,-.041),(.067,-.039),(.103,.008),
                (.104,.016),(.09,.034),(.079,.04),(-.056,.04),
                (-.068,.036),(-.108,-.016),(-.108,-.025)]]
        rows=[door_ring(*section) for section in [
            (1.08,1.17,.64),(1.041,1.09,.615),(1.014,1.033,.606),
            (1.,1.,.603),(.963,.9,.605),(.934,.84,.624),(.89,.74,.631)]]
        for j,m in enumerate([leather,satin,iron,satin,ink,gap]):
            cabin.grid(m,rows[j:j+2],s>0,True)
        cabin.emit(gap,rows[-1],[tuple(range(len(rows[-1])))],reverse=s<0)
        # Owner 4506 and 4502. Driver locks sit aft of the pull. On the
        # passenger side a brushed blank takes their place. Dimensions in mm.
        def latch(x,z,y):
            return (-.268+.001*x,s*.001*y,.674+.00091*z)
        def latch_face(m,path,y):
            cabin.emit(m,[latch(x,z,y) for x,z in path],
                       [tuple(range(len(path)))],reverse=s<0)
        def latch_mark(x,z,y,path):
            cabin.tube(amber,[latch(x+s*u,z+v,y) for u,v in path],.00085,5)
        plate=[(-101,-29),(-97,-35),(-40,-35),(14,35),(-55,35),(-63,32)]
        plates=[[latch(-44+f*(x+44),f*z,y) for x,z in plate]
                for f,y in [(1,625),(1,604),(.96,599),(.92,598)]]
        for j,m in enumerate([ink,metal,silver]):
            cabin.grid(m,plates[j:j+2],s>0,True)
        cabin.emit(metal,plates[-1],[tuple(range(len(plate)))],reverse=s<0)
        if s>0:
            for k in (-1,1):
                x,z=-53+k*12,k*14
                latch_face(rubber,[(x+u,z+v) for u,v in
                                   [(-27,-13),(6,-13),(27,13),(-6,13)]],597)
                latch_mark(x,z,596,[(-4,-4),(4,-4),(4,2),(-4,2),(-4,-4)])
                u=6 if k>0 else 0
                latch_mark(x,z,596,[(u-3,2),(u-3,5),(u-2,6),(u+2,6),(u+3,5),(u+3,2)])
                latch_mark(x,z,596,[(0,0),(0,-2)])
        # Broad curved thumb face narrows into a polished return around the
        # open finger pocket. The pocket floor catches a violet light line.
        outline=[(-36,-35),(35,-35),(49,-32),(58,-27),(90,5),(94,12),
                 (91,18),(75,31),(65,34),(18,35)]
        hole=[(2,-29),(36,-29),(45,-27),(52,-23),(83,7),(85,12),
              (83,16),(70,26),(63,28),(43,29)]
        pull=[]
        for f,y in [(0,621),(0,597),(.045,592),(.18,590),(.87,592),(1,595),(1,626)]:
            pull.append([latch(lerp(x,u,f),lerp(z,v,f),y) for (x,z),(u,v) in zip(outline,hole)])
        for j,m in enumerate([satin,iron,silver,metal,silver,satin]):
            cabin.grid(m,pull[j:j+2],s>0,True)
        # A curved wash on the floor of the release, behind the silver
        # lip. Depth controls the falloff in lamps.js on both doors.
        pool=[]
        for x,z,dx,dz in [(5,-28,14,15),(34,-28,-3,20),(45,-26,-7,19),
                          (52,-22,-12,17),(82,7,-17,-2),(84,12,-17,-5),
                          (71,25,-12,-12),(63,27,-4,-11)]:
            pool.append([latch(x+t*dx,z+t*dz,605+19*t) for t in line(0,1,6)])
        cabin.grid(pocket_light,pool,s<0)
        # Three memory keys, or a pair of lock keys on the passenger side.
        latch_face(ink,[(57,-40),(111,-40),(173,25),(163,33),(96,33),(100,12)],606)
        if s>0:
            labels=[[[(-2,2),(-1,3),(2,3),(2,1),(-2,-3),(2,-3)]],
                    [[(-2,1),(0,3),(0,-3)]],
                    [[(-4,3),(-8,3),(-8,0),(-4,0),(-4,-3),(-8,-3)],
                     [(2,3),(-2,3),(-2,-3),(2,-3)],[(-2,0),(1,0)],
                     [(4,3),(8,3)],[(6,3),(6,-3)]]]
        else:
            labels=[]
            for u in (0,6):
                labels.append([[(-4,-4),(4,-4),(4,2),(-4,2),(-4,-4)],
                               [(u-3,2),(u-3,6),(u+3,6),(u+3,2)]])
        for j,paths in enumerate(labels):
            x,z=95+j*21,-26+j*21
            latch_face(rubber,[(x+u,z+v) for u,v in
                               [(-26,-9),(7,-9),(26,9),(-7,9)]],604)
            for path in paths:
                latch_mark(x,z,603,path)
        # Sculpted armrest folds into the angled grip. A slim violet
        # guide runs below the speaker insert, well below the dash vent.
        rest=[]
        for x,y,z in [(-.845,.622,.549),(-.807,.603,.54),(-.682,.554,.535),
                      (-.403,.55,.532),(-.281,.548,.527),(-.224,.55,.53),
                      (-.206,.546,.549),(-.141,.555,.633),(-.121,.567,.652),
                      (-.09,.604,.653),(-.076,.638,.651)]:
            rest.append([(x,s*lerp(y,.64,t),z+dz) for t,dz in [
                (1,.001),(.28,0),(.09,-.003),(0,-.013),(0,-.047),(.08,-.058),
                (.23,-.064),(1,-.068)]])
        cabin.grid(leather,rest,s>0)
        door_seam([(x,s*(abs(y)-.0007),z-.023) for x,y,z in
                   (row[3] for row in rest[1:7])])
        # Edge piping wraps up the diagonal grab handle.
        cabin.tube(satin,[r[5] for r in rest[2:]],.0022,5)
        stitches([r[3] for r in rest[6:]],(0,-s,0))
        # The paired window rockers rise at the front lip. Leave the
        # rear of the tray open for fingertips.
        cabin.block(ink,(-.315,s*.592,.53),(.144,.062,.011),radius=.005)
        cabin.block(gap,(-.315,s*.592,.534),(.136,.056,.005),radius=.002)
        for y in ([.579,.605] if s>0 else [.592]):
            x=-.329 if s>0 else -.314
            cabin.block(satin,(x,s*y,.54),(.039,.024,.009),-.145,.003)
            cabin.block(iron,(x+.017,s*y,.547),(.003,.021,.002))
            cabin.tube(amber,[(x+.001*u,s*(y+.001*v),.5455+.000146*u)
                              for u,v in [(-3,-5),(-3,5),(4,5),(4,-1),(1,-5),(-3,-5)]],.00085,5)
        if s>0:
            # Fold switch and left/right selector behind the mirror pad.
            cabin.block(satin,(-.295,.605,.54),(.023,.024,.01),radius=.003)
            cabin.tube(amber,[(-.295+.001*x,.605+.001*y,.5455) for x,y in
                              [(-4,-4),(3,-4),(4,3),(-2,4),(-4,-4),(-6,-6)]],.00085,5)
            cabin.block(satin,(-.295,.579,.539),(.018,.022,.008),radius=.003)
            cabin.block(ink,(-.295,.584,.545),(.016,.01,.008),radius=.003)
            cabin.ellipsoid(satin,(-.264,.592,.537),(.019,.019,.006),24)
            cabin.ellipsoid(ink,(-.264,.592,.542),(.009,.009,.004),16)
            for a in (0,pi/2,pi,3*pi/2):
                cabin.tube(amber,[(-.264+.001*(u*cos(a)-v*sin(a)),
                                   .592+.001*(u*sin(a)+v*cos(a)),.5418)
                                  for u,v in [(11,-3),(14,0),(11,3)]],.0008,5)
        # Trapezoidal door woofer tucked into the angle of the pull.
        # Clip the metal grille strips to its sloping left edge.
        def speaker_ring(k,d):
            return [(-.109+k*u,s*d,.523+k*v) for u,v in [
                (-.108,-.054),(-.107,-.041),(-.008,.082),(.009,.091),
                (.025,.087),(.078,.032),(.085,.013),(.085,-.053),
                (.074,-.067),(-.093,-.067)]]
        bezel=[speaker_ring(k,d) for k,d in [
            (1.1,.637),(1.055,.611),(1,.607),(.958,.606),(.918,.609)]]
        for i,m in enumerate((liner,resin,alloy,satin)):
            cabin.grid(m,bezel[i:i+2],s<0,True)
        cabin.emit(gap,bezel[-1],[tuple(range(10))],reverse=s>0)
        for direction in (-1,1):
            def intercept(p):
                return p[0]+.109+direction*.64*(p[2]-.523)
            for i in range(-28,29):
                hits=[]
                for a,b in zip(bezel[-1],bezel[-1][1:]+bezel[-1][:1]):
                    u,v=intercept(a)-i*.0052,intercept(b)-i*.0052
                    if (u>0)!=(v>0):
                        hits.append(Vector(a).lerp(Vector(b),u/(u-v)))
                if len(hits)==2:
                    a,b=hits
                    dx=Vector((.00082,0,0))
                    offset=Vector((0,-s*.0007,0))
                    cabin.emit(iron,[v+offset for v in (a-dx,a+dx,b+dx,b-dx)],
                               [(0,1,2,3)],reverse=(a.z>b.z)==(s>0))
        guide=[(-.239,.444),(-.13,.445),(-.055,.446),(-.032,.451),(-.022,.463)]
        cabin.tube(resin,[(x,s*.614,z) for x,z in guide],.006,6)
        cabin.tube(violet,[(x,s*.607,z) for x,z in guide],.0016,6)
        # Undercut map pocket between the bolster and the lower speaker.
        pocket=[(-.744,.454),(-.738,.44),(-.663,.376),(-.64,.37),
                (-.305,.37),(-.28,.38),(-.227,.439),(-.227,.45)]
        loops=[ [(-.48+k*(x+.48),s*d,.41+k*(z-.41)) for x,z in pocket]
                for k,d in [(1.19,.637),(1.07,.597),(1,.591),(.94,.611)]]
        for i,m in enumerate((liner,leather,resin)):
            cabin.grid(m,loops[i:i+2],s>0,True)
        cabin.emit(gap,loops[-1],[tuple(range(8))],reverse=s<0)
        y=s*.362
        # Tapered hoops. The graphite shell wraps a recessed black lining.
        # A flat rear face catches a single highlight along the rolled edge.
        centre=s*.334
        leg=[(-.103,.893),(-.101,.967),(-.094,1.051)]
        leg += [(-.051+.036*cos(a),1.109+.036*sin(a)) for a in line(pi,pi/2,8)]
        path=leg+[(0,1.147)]+[(-u,z) for u,z in reversed(leg)]
        profile=[(-.039,.019),(-.033,.026),(-.022,.029),(.026,.029),
                 (.038,.022),(.041,.008),(.041,-.021),(.032,-.028),
                 (-.022,-.028),(-.032,-.025),(-.033,-.018),(-.039,-.015)]
        rows=[]
        for i,(u,z) in enumerate(path):
            a,b=path[max(i-1,0)],path[min(i+1,len(path)-1)]
            du,dz=b[0]-a[0],b[1]-a[1]
            scale=(1+.22*ramp(1.093,.931,z))/sqrt(du*du+dz*dz)
            rows.append([(-1.101+.245*(z-.925)+x,centre+u-dz*r*scale,z+du*r*scale)
                         for x,r in profile])
        cabin.grid(hoop_shell,[[*row[10:],*row[:6]] for row in rows],True)
        cabin.tube(satin,[row[11] for row in rows],.0024,5)
        cabin.grid(ink,[row[5:11] for row in rows],True)
        cabin.block(ink,(-1.096,centre,.911),(.135,.307,.042),radius=.016)
        # Owner cabin 4495–4497. Sweep a single leather shell from the
        # lumbar wings through the shoulder flare into the head restraint.
        # Height, half width, face X, bolster projection and rear depth.
        sections=[
            (.38,.186,-.69,.045,.117),(.45,.216,-.666,.086,.151),
            (.51,.229,-.665,.151,.166),(.56,.232,-.674,.158,.17),
            (.65,.218,-.699,.126,.163),(.736,.203,-.722,.068,.156),
            (.766,.209,-.728,.048,.15),(.825,.213,-.743,.046,.153),
            (.866,.19,-.756,.027,.159),(.949,.134,-.771,.011,.167),
            (1.017,.111,-.775,-.005,.168),(1.095,.104,-.787,-.012,.156),
            (1.139,.097,-.798,-.014,.134),(1.16,.084,-.81,-.014,.108),
            (1.174,.057,-.833,-.009,.064),(1.178,.032,-.85,-.005,.032)]
        def seat_face(u,z):
            w,x,b,d=ease(sections,z)
            crown=ramp(.925,1.06,z)
            r=u/w
            # Turn the inner wall up early, then round the crest back
            # towards the shell. Keep the head restraint profile intact.
            wing=ramp(.445,.546,z)*ramp(.784,.696,z)
            rise=lerp(ramp(.56,.865,r),.74*ramp(.535,.726,r)+.26*ramp(.64,.86,r),wing)
            return x+b*rise-d*(.21+.11*crown)*ramp(.872-.18*crown-.04*wing,1,r)
        def channel(z):
            return ease([(.38,.135),(.455,.124),(.555,.055),(.61,.051),
                         (.773,.077),(.827,.083),(.89,.037),(.91,.026)],z)[0]
        def piping(z):
            return ease([(.47,.137),(.515,.11),(.55,.099),(.673,.098),
                         (.719,.114),(.752,.151),(.778,.173),(.81,.181)],z)[0]

        levels=line(.38,.682,23)+line(.69,.765,15)+line(.77,1.055,57)+[1.08,1.1,1.12,1.139,1.15,1.16,1.169,1.174,1.178]
        # Leave a through-opening in both skins. The gloss liner turns
        # round the rectangular cutout and rolls back into the leather.
        for side in (-1,1):
            skin_rows=[]
            bridges=[[],[]]
            for z in levels:
                w,x,b,d=ease(sections,z)
                edge=min(.026,w*.45)
                # Four rising pleats cross three angled returns. Insert
                # stations at each fold to preserve a soft padded shoulder.
                folds=[]
                if .765<z<1.055:
                    for j,slope in enumerate((.47,.76,1.12,1.68)):
                        start=.854+j*.032
                        folds.append(((z-start)/slope+.028,.0034))
                    for j in range(3):
                        folds.append((.027+.021*j+(.917-z)*.57,.0026*ramp(.917+.024*j,.893+.024*j,z)))
                    folds.append((.027+(.878-z)*1.48,.005))
                if z<.9:
                    folds.append((channel(z),.005*ramp(.9,.855,z)))
                # Hooked inner piping on the lumbar panel below the shoulder.
                if .47<z<.81:
                    folds.append((piping(z),.005*ramp(.47,.516,z)*ramp(.81,.768,z)))
                if z<.755:
                    folds.append((w*.54,.007*ramp(.755,.692,z)))
                # Regular sampling keeps the loft connected as folds cross.
                n=44
                row=[]
                for u in line(edge,w,n):
                    tuck=sum(a*exp(-((u-p)/.0057)**2) for p,a in folds)
                    tuck*=ramp(edge,edge+.01,u)*ramp(.94,.8,u/w)*ramp(1.055,.992,z)
                    row.append((seat_face(u,z)-tuck,y+side*u,z))
                row.extend([(x+v*d,y+side*w*t,z) for t,v in [
                    (.993,-.54),(.941,-.785),(.842,-.902),(.67,-.966),(.46,-.985)]])
                row.append((x-d,y+side*edge,z))
                skin_rows.append(row)
                if z<=.88001 or z>=.95999:
                    bridges[int(z>=.95999)].append([(x,y,z),row[0],row[-1],(x-d,y,z)])
            cabin.grid(leather,skin_rows,side>0)
            for group in bridges:
                for k in (0,2):
                    cabin.grid(leather,[r[k:k+2] for r in group],side>0)
            for row,bridge,rev in [(skin_rows[0],bridges[0][0],side>0),
                                    (skin_rows[-1],bridges[1][-1],side<0)]:
                cap=[bridge[0]]+row+[bridge[-1]]
                cabin.emit(leather,cap,[tuple(range(len(cap)))],reverse=rev)
            def surface(row,u):
                # Interpolate between adjacent vertices so the thread also
                # follows the indents at the edge of the shoulder quilting.
                col=n*(u-abs(row[0][1]-y))/(abs(row[n][1]-y)-abs(row[0][1]-y))
                k=int(col)
                return Vector(row[k]).lerp(Vector(row[k+1]),col-k)
            # A welt and two sewn panels wrap the back of the integrated
            # restraint, including the portion seen through the hoop.
            back=[r[n+3] for r,z in zip(skin_rows,levels) if .78<=z<=1.169]
            cabin.tube(gap,back,.0014,5)
            stitches([r[n+4] for r,z in zip(skin_rows,levels) if .78<=z<=1.169],(-1,side*.23,0))
            seat_crest=[surface(row,.831*abs(row[n][1]-y)) for row in skin_rows[:-4]]
            cabin.tube(gap,seat_crest,.0012,5)
            for offset in (-.0035,.0035):
                stitches([surface(row,.831*abs(row[n][1]-y)+offset)
                          for row in skin_rows[:-4]],(1,0,0))
            # Follow the angled seams up the quilted shoulder. Sample
            # the actual tuck so thread cannot bridge the roll at its edge.
            for j,slope in enumerate((.47,.76,1.12,1.68)):
                seam=[]
                for row,z in zip(skin_rows,levels):
                    u=(z-.854-j*.032)/slope+.028
                    if .039<u<.81*abs(row[n][1]-y) and z<1.036:
                        seam.append(surface(row,u+.003))
                stitches(seam,(1,0,0))
            lumbar=[(row,piping(z)) for row,z in zip(skin_rows,levels) if .49<z<.775]
            cabin.tube(gap,[surface(row,u)+Vector((.0009,0,0)) for row,u in lumbar],.00145,5)
            stitches([surface(row,u-.005)+Vector((.0004,0,0)) for row,u in lumbar],(1,0,0))
        def throat(width,height,offset):
            ring=[]
            for a in line(0,TAU,32)[:-1]:
                z=.92+height*(1 if sin(a)>=0 else -1)*abs(sin(a))**.38
                u=width*(1 if cos(a)>=0 else -1)*abs(cos(a))**.38
                ring.append((seat_face(abs(u),z)+offset,y+u,z))
            return ring
        cabin.grid(ink,[throat(*spec) for spec in [
            (.034,.048,-.009),(.032,.046,.004),(.029,.043,.006),
            (.024,.038,.004),(.021,.035,-.004),(.02,.034,-.14),
            (.023,.037,-.169),(.034,.048,-.17),(.035,.049,-.146)]],True,True)
        cabin.tube(satin,throat(.031,.045,.005),.0012,6,True)
        cabin.tube(gap,[(seat_face(.05,.58),y+u,.58) for u in (-.05,.05)],.0013,5)
        for z in (.576,.584):
            stitches([(seat_face(.05,z),y+u,z) for u in (-.05,.05)],(1,0,0))

        # 4497. Only the centre pad drops into the transverse slot.
        # The side rolls carry on uninterrupted beside the extension.
        rows=[]
        for x,h in [(-.772,.4),(-.729,.435),(-.689,.451),(-.642,.448),
                    (-.62,.445),(-.6,.442),(-.57,.441),(-.52,.444),
                    (-.445,.454),(-.39,.459),(-.368,.456),(-.36,.45),
                    (-.354,.434),(-.353,.397),(-.349,.397),(-.346,.436),
                    (-.338,.451),(-.322,.459),(-.291,.46),(-.263,.458),
                    (-.24,.449),(-.226,.427),(-.222,.401)]:
            w,roll_height=ease([(-.772,.186,.416),(-.65,.215,.475),(-.57,.222,.5),
                        (-.445,.226,.541),(-.39,.225,.54),(-.322,.22,.526),
                        (-.263,.21,.49),(-.24,.199,.456),(-.222,.18,.399)],x)
            half=[]
            inner=ease([(-.767,.135),(-.67,.111),(-.57,.053),(-.365,.061)],x)[0]
            for r in line(0,1,48):
                u=w*r
                z=h+.006*r*r
                if x<-.35:
                    z-=.0025*exp(-((r-.52)/.014)**2)+.004*exp(-((u-inner)/.0055)**2)
                    z+=.019*exp(-((x+.642-.22*u)/.027)**2)*ramp(.71,.5,r)
                # Deep longitudinal channel where the pad meets the bolster.
                z=lerp(z,min(h-.009,.425),ramp(.625,.6875,r))
                z=lerp(z,roll_height,.83*ramp(.6875,.8,r)+.17*ramp(.74,.87,r))
                z-=(roll_height-.373)*ramp(.891,1.023,r)
                half.append((u,z))
            half.extend([(.997*w,.363),(.935*w,.332),(.78*w,.324)])
            rows.append([(x,y-u,z) for u,z in reversed(half[1:])]+[(x,y+u,z) for u,z in half])
        cabin.grid(leather,rows,loop=True)
        for row,rev in [(rows[0],False),(rows[-1],True)]:
            cabin.emit(leather,row,[tuple(range(len(row)))],reverse=rev)
        for side in (-1,1):
            def rail(col):
                return [row[len(row)//2+side*col] for row in rows]
            cabin.tube(gap,rail(41),.0012,5)
            for col in (40,42,45):
                stitches(rail(col),(0,0,1))
            cabin.tube(gap,rail(25)[3:14],.0011,5)
            stitches(rail(26)[3:14],(0,0,1))
        cabin.block(ink,(-.76,y-s*.247,.475),(.06,.034,.085))
        cabin.block(red,(-.76,y-s*.247,.519),(.042,.03,.012))
    cabin.block(leather,(-.436,0,.439),(1.08,.201,.234))
    cabin.block(iron,(-.346,0,.562),(.453,.198,.023))
    # The switch island sits down inside a radiused aluminium surround.
    # Sweep from the dark reveal up over the rolled lip to the leather.
    def bezel(a,b,r,z):
        return [(-.342+sx*(a-r)+r*cos(t),sy*(b-r)+r*sin(t),z)
                for k,(sx,sy) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1)))
                for t in line(k*pi/2,(k+1)*pi/2,8)]
    surround=[bezel(*v) for v in [
        (.146,.081,.019,.576),(.149,.083,.022,.582),
        (.151,.085,.024,.584),(.154,.088,.027,.5845),
        (.173,.118,.041,.582),(.177,.123,.044,.577),(.178,.124,.045,.551)]]
    for j,m in enumerate((satin,metal,alloy,alloy,iron,leather)):
        cabin.grid(m,surround[j:j+2],loop=True)
    cabin.tube(violet,surround[4],.00085,5,True)
    # Repeating angled cuts on the broad side flats of the aluminium
    # inlay. Follow the 2.5 mm fall from the inner lip to the outer edge.
    for side in (-1,1):
        for i in range(60):
            x=-.471+.0043*i
            for j in range(4):
                y=.089+.007*j
                def facet(u,v):
                    return (x+u+.31*v,side*(y+v),.5849-(y+v-.088)/12)
                cabin.emit(iron,[facet(u,v) for u,v in [
                    (0,0),(.0013,0),(.0013,.0067),(0,.0067)]],[(0,1,2,3)],reverse=side<0)
    # Soft rolled leather armrest behind the piano-black switch panel.
    armrest=[]
    for x,w,h in [(-.933,.057,.594),(-.923,.084,.618),(-.89,.092,.626),
                  (-.69,.095,.63),(-.54,.086,.619),(-.514,.083,.61),
                  (-.503,.076,.595),(-.5,.069,.582)]:
        armrest.append([(x,w*u,lerp(.55,h,v)) for u,v in
                        [(-1,0),(-1,.67),(-.95,.87),(-.83,.96),(-.66,.985),
                         (0,1),(.66,.985),(.83,.96),(.95,.87),(1,.67),(1,0)]])
    cabin.grid(leather,armrest)
    cabin.emit(leather,armrest[-1],[tuple(reversed(range(11)))])
    cabin.emit(leather,armrest[0],[tuple(range(11))])
    for j in (3,7):
        cabin.tube(satin,[row[j] for row in armrest],.0011,5)
    # Tapered gloss selector, brushed side rails and a recessed rotary dial.
    for side in (-1,1):
        cabin.tube(metal,[(x,side*y,z) for x,y,z in [
            (-.582,.078,.561),(-.53,.114,.573),(-.321,.121,.575),
            (-.184,.117,.576),(-.126,.112,.593),(-.098,.147,.621)]],.0033,7)
        # Upholstered rail following the widening aluminium lid.
        rail=[]
        for x,w,z in [(-.56,.10,.563),(-.51,.116,.574),(-.465,.124,.577),
                      (-.26,.124,.577),(-.206,.122,.576),(-.171,.12,.58),
                      (-.133,.125,.59),(-.10,.142,.62)]:
            rail.append([(x,side*(w+dy),z+dz) for dy,dz in [
                (-.024,-.008),(-.006,-.003),(0,0),(.005,-.002),
                (.008,-.012),(.005,-.052),(-.021,-.099),(-.028,-.12)]])
        cabin.grid(leather,rail,side>0)
        stitches([r[3] for r in rail],(0,side*.5,.86))
    # Centre tunnel, looking down from the driver. The owner's c776f1b2
    # shows the selector, mode bank and part of the controller surround.
    # Leave the brake finger well open down to the tunnel surface.
    for a,b in ((-.496,-.435),(-.414,-.188)):
        cabin.block(ink,((a+b)/2,0,.575),(b-a,.165,.007),radius=.002)
    cabin.block(ink,(-.4245,.061,.575),(.025,.043,.007),radius=.002)
    cabin.block(iron,(-.139,0,.574),(.081,.198,.013),radius=.004)
    cabin.block(ink,(-.14,0,.581),(.073,.16,.003),radius=.001)
    cabin.block(alloy,(-.14,0,.583),(.069,.156,.004),radius=.0015)
    # Flush lid with a finger recess and a raised bridge across the slot.
    cabin.block(gap,(-.154,0,.586),(.025,.119,.004),radius=.0015)
    pull=[]
    for u,h in [(-.063,0),(-.056,.006),(-.044,.01),(0,.011),
                (.044,.01),(.056,.006),(.063,0)]:
        pull.append([(-.15+x,u,.585+h+z) for x,z in
                     [(.007,-.002),(.007,.001),(.004,.003),(-.005,.003),
                      (-.007,.001),(-.006,-.002)]])
    cabin.grid(metal,pull,loop=True)
    for side in (-1,1):
        cabin.tube(trim,[(x,side*.094,.553) for x in (-.55,-.41,-.26,-.17)],.0009,5)

    # IMG_4470 shows a narrow foot under a swept, domed cap. Use the
    # same angular samples for the bright inlays and the grip beneath.
    def grip(z,x,a,b,tilt=0):
        ring=[]
        for t in line(0,TAU,40)[:-1]:
            u,v=cos(t),sin(t)
            scale=(u**4+v**4)**-.25
            ring.append((x+a*u*scale,.01+.89*b*v*scale,z+tilt*u*scale))
        return ring
    stem=[grip(*row) for row in [
        (.577,-.258,.027,.018),(.584,-.258,.026,.017),
        (.598,-.259,.022,.014),(.611,-.261,.022,.014),
        (.624,-.264,.026,.017),(.636,-.266,.031,.021),
        (.647,-.267,.035,.024,.003),(.656,-.266,.037,.026,.006)]]
    cabin.grid(ink,stem,True,True)
    for j in (6,26):
        side=1 if j==6 else -1
        cabin.grid(metal,[[(x,y+side*.00065,z)
                           for x,y,z in row[j:j+9]] for row in stem],True)
    head=[stem[-1]]+[grip(*row) for row in [
        (.662,-.266,.039,.028,.007),(.669,-.265,.04,.029,.008),
        (.677,-.264,.0395,.029,.008),(.683,-.263,.038,.028,.008),
        (.688,-.262,.034,.026,.007),(.691,-.261,.029,.023,.006),
        (.693,-.260,.022,.018,.0045),(.695,-.259,.014,.012,.003),
        (.696,-.258,.006,.005,.0012)]]
    cabin.grid(resin,head[:4],True,True)
    cabin.grid(ink,head[3:],True,True)
    cabin.tube(satin,head[3],.0008,4,True)
    cabin.tube(alloy,stem[1],.0013,5,True)
    cabin.emit(ink,head[-1],[tuple(range(len(head[-1])))])
    for j in (10,30):
        cabin.tube(metal,[head[4][(j+k)%40] for k in range(-7,8)],
                   [.00135-.000018*k*k for k in range(-7,8)],7)
    cabin.block(satin,(-.296,.01,.632),(.012,.031,.021),radius=.005)
    cabin.block(ink,(-.302,.01,.632),(.004,.027,.017),radius=.0015)
    # Thumb release in the driver's side of the grip.
    cabin.block(ink,(-.259,.032,.656),(.034,.006,.016),radius=.002)
    cabin.block(satin,(-.259,.035,.656),(.028,.004,.011),radius=.0014)

    # Drive modes sit to the driver's left of the printed shift gate.
    # The start key sits in a diagonal aluminium bridge (IMG_4468).
    cabin.block(satin,(-.251,.063,.578),(.106,.038,.004),radius=.0015)
    cabin.emit(metal,[(-.262+u-.68*v,.063+v,.5804)
                      for u,v in [(.024,.018),(-.024,.018),(-.024,-.018),(.024,-.018)]],
               [(0,1,2,3)])
    for x in (-.218,-.233):
        cabin.block(gap,(x,.066,.5804),(.0015,.023,.0005))
    button=[[(-.262+r*cos(t),.063+r*sin(t),z) for t in line(0,TAU,28)[:-1]]
            for r,z in [(.015,.5805),(.013,.581),(.012,.583),(.011,.5835)]]
    cabin.grid(gap,button[:2],True,True)
    cabin.grid(alloy,button[1:],True,True)
    cabin.emit(alloy,button[-1],[tuple(range(28))])
    for i in range(4):
        cabin.block(satin,(-.326-.033*i,.062,.58),(.031,.038,.008),radius=.002)
    # Continuous piano-black shift gate beneath the entire selector.
    cabin.block(ink,(-.311,.012,.58),(.208,.058,.006),radius=.002)
    cabin.block(iron,(-.341,.009,.5831),(.04,.001,.0003))
    cabin.block(iron,(-.353,.012,.5831),(.001,.007,.0003))
    # The lip ahead of the brake and roof switches curves down into
    # a single transverse finger pocket (owner overhead view 4468).
    recess=[]
    for x,z in [(-.408,.582),(-.413,.582),(-.415,.581),(-.417,.58),
                (-.419,.5748),(-.424,.574),(-.429,.575),(-.432,.579),
                (-.434,.5805),(-.436,.581)]:
        recess.append([(x,y,z) for y in (.039,-.079)])
    cabin.grid(gap,recess)
    cabin.block(satin,(-.455,.005,.582),(.041,.071,.009),radius=.002)
    cabin.block(satin,(-.453,.005,.587),(.038,.067,.009),radius=.002)
    cabin.block(iron,(-.47,.005,.592),(.002,.059,.002))

    # Recessed controller with a fluted edge and a dark touch surface.
    def dial_ring(r,z,n=48,flute=0):
        r*=1.075
        return [(-.347+(r+flute*(i%2))*cos(t),-.051+(r+flute*(i%2))*sin(t),z)
                for i,t in enumerate(line(0,TAU,n)[:-1])]
    cabin.grid(iron,[dial_ring(r,z) for r,z in
                     [(.030,.577),(.030,.581),(.0295,.582),(.029,.581)]],True,True)
    cabin.grid(metal,[dial_ring(.028,z,96,.001) for z in (.581,.597)],True,True,False)
    cabin.grid(metal,[dial_ring(r,z) for r,z in
                      [(.029,.596),(.028,.599),(.026,.6)]],True,True)
    cabin.tube(alloy,dial_ring(.025,.6),.00055,4,True)
    cabin.emit(satin,dial_ring(.026,.6),[tuple(range(48))])
    # Two shortcut rows straddle the Home key and globe. The touch
    # controller sits between them and the pair of back/option keys.
    for y in (-.030,-.051,-.072):
        cabin.block(satin,(-.26,y,.58),(.095,.020,.007),radius=.002)
        cabin.block(gap,(-.26,y,.5836),(.002,.015,.0006))
    for y in (-.036,-.067):
        cabin.block(satin,(-.401,y,.58),(.03,.029,.007),radius=.002)
    for a in (0,pi/2,pi,3*pi/2):
        cabin.tube(amber,[(-.347+r*cos(a)-u*sin(a),-.051+r*sin(a)+u*cos(a),.6004)
                         for r,u in [(.023,-.002),(.026,0),(.023,.002)]],.00035,4)
    for w in (.002,.005):
        cabin.tube(amber,[(-.28+.005*cos(t),-.051+w*sin(t),.584)
                         for t in line(0,TAU,16)[:-1]],.00034,4,True)
    cabin.block(amber,(-.28,-.051,.584),(.0006,.01,.0005))
    cabin.block(satin,(-.451,.061,.58),(.046,.037,.008),radius=.002)
    cabin.block(satin,(-.455,-.056,.58),(.040,.049,.008),radius=.002)
    # Backlit roadster silhouette on the roof rocker.
    def roof_mark(points):
        cabin.tube(amber,[(-.451+.001*z,-.056-.001*y,.58442)
                          for y,z in points],.00043,5)
    roof_mark([(-11,-2),(-12,-2),(-12,1),(-9,2),(11,2),(12,-2),(10,-2)])
    roof_mark([(-6,-2),(6,-2)])
    roof_mark([(-5,2),(-1,5)])
    for hub in (-8,8):
        roof_mark([(hub+2*cos(t),-2+2*sin(t)) for t in line(0,TAU,13)])
    # Illuminated ring and status light on the parking brake lever.
    cabin.tube(amber,[(-.453+.006*cos(a),.005+.006*sin(a),.592)
                      for a in line(0,TAU,24)[:-1]],.00037,4,True)
    cabin.block(tail,(-.473,.005,.588),(.002,.014,.001))
    # Soft-touch fascia. Wrap the pad down into the door tops and raise a
    # shallow instrument hood behind the steering wheel.
    dash_pad=finish('DashPad',(.012,.013,.016),0,.61)
    fascia=[]
    for y in line(-.654,.654,74):
        edge=ramp(.475,.654,abs(y))
        hood=.097*ramp(.16,.273,y)*ramp(.564,.451,y)
        fascia.append([(x+.037*edge,y,z+hood*f-.012*edge)
                       for x,z,f in [(.324,.81,0),(.176,.842,.15),(.078,.846,.53),
                                     (.008,.836,.91),(-.061,.821,1),(-.079,.814,1),
                                     (-.084,.804,1),(-.082,.782,0),(-.076,.765,0),
                                     (-.044,.748,0),(-.027,.682,0),(-.035,.651,0),
                                     (-.039,.57,0),(-.029,.538,0),(.038,.447,0),
                                     (.091,.425,0),(.262,.422,0)]])
    cabin.grid(dash_pad,fascia)
    # Passenger crash pad. The sewn return breaks downwards just
    # inboard of the vent and frames the glovebox shut line.
    bolster=[]
    for t in line(0,1,28):
        bend=ramp(.64,1,t)
        y=-.166-.317*t
        z=.861-.042*t-.024*bend
        x=-.119+.025*t+.011*bend
        bolster.append([(x+dx,y-.044*bend*f,h) for dx,h,f in [
            (.16,.832,0),(.084,z-.008,0),(.053,z,0),(.033,z-.002,0),
            (.021,z-.009,0),(.013,z-.022,.1),(.004,z-.051,.26),
            (0,.727-.009*bend,.76),(.003,.695,1),(.011,.689,1),(.07,.684,1)]])
    cabin.grid(dash_pad,bolster,True)
    cabin.emit(dash_pad,bolster[-1],[tuple(range(len(bolster[-1])))])
    cabin.tube(gap,[r[9] for r in bolster],.002,5)
    for dy in (0,.005):
        seam=[Vector(r[4])+Vector((0,dy,.001)) for r in bolster[4:]]
        seam.extend(Vector(v)+Vector((-.001,dy,0)) for v in bolster[-1][5:9])
        stitches(seam,(-.8,0,.6))
    cabin.tube(gap,[(-.046,y,z) for y,z in
                    [(-.18,.53),(-.48,.53),(-.53,.545),(-.58,.667),(-.57,.678),(-.18,.678)]],.002,5)
    cabin.block(resin,(-.048,-.332,.65),(.014,.117,.023),radius=.006)
    cabin.block(satin,(-.056,-.332,.655),(.005,.094,.007))
    # Outboard register packs. Cant both end faces into the cabin.
    # The tapered graphite socket carries four separate tilted louvres.
    for side in (-1,1):
        def register(u,v,d):
            return (-.103+.18*u+.14*v-d,side*(.552+u+.25*v),.755+v)
        def frame(scale,d):
            return [register(u*scale,v*scale,d) for u,v in [
                (-.051,-.036),(.046,-.036),(.056,-.032),(.065,-.014),
                (.066,.018),(.061,.032),(.052,.036),(-.059,.036),
                (-.067,.032),(-.068,.023),(-.059,-.028)]]
        rings=[frame(k,d) for k,d in [(1.56,-.079),(1.37,-.012),(1.19,.001),
                                      (1.04,.004),(1,.006),(.95,.006),(.9,-.006)]]
        for j,m in enumerate((dash_pad,dash_pad,resin,satin,alloy,resin)):
            cabin.grid(m,rings[j:j+2],side>0,True)
        cabin.emit(gap,rings[-1],[tuple(range(len(rings[-1])))],reverse=side>0)
        for i in range(4):
            v=.012*i-.018
            cabin.grid(satin,[[register(u,v+dv,d) for dv,d in
                               [(.004,-.006),(.001,.004),(-.001,.004),(-.002,-.005)]]
                              for u in (-.049-.002*i,.048)],side<0)
        cabin.block(resin,(-.112,side*.55,.752),(.013,.039,.014))
        cabin.block(alloy,(-.119,side*.55,.754),(.003,.031,.005),.24)
        cabin.block(satin,(-.112,side*.55,.729),(.009,.044,.006))
        for i in range(-4,5):
            cabin.block(iron,(-.117,side*.55+.003*i,.729),(.002,.001,.005))
        # Side-window demister in the top pad, inboard of the pillar.
        def nozzle(u,v,d):
            y=.575+v
            edge=ramp(.475,.654,y)
            return (.034+u+.037*edge,side*y,.842+.14*u-.012*edge+d)
        lip=[nozzle(u,v,.003) for u,v in [
            (-.033,-.045),(-.033,.038),(-.028,.046),(.033,.046),(.036,.04),
            (-.023,-.045)]]
        cabin.emit(gap,lip,[tuple(range(len(lip)))],reverse=side>0)
        cabin.tube(satin,lip,.0019,5,True)
        for i in range(5):
            v=-.023+i*.014
            cabin.tube(iron,[nozzle(u,v,.004) for u in (-.031,.65*v+.005)],.0018,5)
    # Two canted glass displays. Keep the graphics on the glass, including
    # the fine dial ticks, so the needle and bezel agree from either seat.
    def display(y,z,w,h,radius=0):
        if radius:
            # Roll the mask around the corners in the display plane.
            def rim(depth,pad):
                return [(-.115+.182*v+depth,y+u,z+v)
                        for i,(a,b) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1)))
                        for t in line(i*pi/2,(i+1)*pi/2,8)
                        for u,v in [(a*(w/2-radius)+(radius+pad)*cos(t),
                                     b*(h/2-radius)+(radius+pad)*sin(t))]]
            cabin.grid(ink,[rim(.034,.005),rim(.002,.005),rim(-.003,.002),
                            rim(-.004,0)],loop=True,rev=True)
            glass=rim(0,0)
            cabin.grid(gap,[rim(-.004,0),glass],loop=True,rev=True)
            cabin.emit(gap,glass,[tuple(reversed(range(len(glass))))])
        else:
            cabin.block(ink,(-.092,y,z),(.036,w,h),.18,.014)
            cabin.block(gap,(-.111,y,z),(.004,w-.016,h-.016),.18,.0015)
        def point(u,v,d=0):
            return (-.115+.182*v-d,y+u,z+v)
        def stroke(m,path,r=.001,d=0):
            cabin.tube(m,[point(u,v,d) for u,v in path],r,5,axis=(1,0,0))
        return point,stroke
    # Keep the glass inside the wheel at the driver eye. The original
    # static markings share the same smaller footprint as both live panels.
    _,draw_dial=display(.362,.874,.212,.080,.014)
    def dial(m,path,r,d=0):
        scale=.212/.333
        draw_dial(m,[(u*scale,v*scale*.94) for u,v in path],r*scale,d)
    # The brow peaks over the wheel, then sweeps back to the centre stack.
    # Keep the shadow return above the sightline to the top of the glass.
    brow=[]
    for u in line(-.132,.132,64):
        a=abs(u)
        crown=1-ramp(.012,.123,a)
        end=ramp(.084,.132,a)
        lip=-.123+.005*(a/.132)**2+.004*end
        z=.924+.003*crown-.021*end
        brow.append([(x,.362+u,h) for x,h in [
            (.092,.858-.026*end),(.044,.895+.009*crown-.033*end),
            (-.017,z-.021),(-.067,z-.005),(lip+.029,z-.001),
            (lip+.016,z),(lip+.006,z-.001),(lip+.001,z-.003),
            (lip,z-.006),(lip+.001,z-.008),(lip+.004,z-.009),
            (lip+.011,z-.011),(-.095,.914-.023*end),(-.046,.881),
            (.038,.828-.022*end)]])
    cabin.grid(dash_pad,[row[:10] for row in brow])
    stitches([r[7] for r in brow],(-.8,0,.6))
    cabin.grid(satin,[row[9:12] for row in brow])
    cabin.grid(gap,[row[11:] for row in brow])
    cabin.tube(satin,[row[9] for row in brow],.0011,6)
    for side in (-1,1):
        cap=brow[-1 if side>0 else 0]
        cabin.emit(leather,cap,[tuple(range(len(cap)))],reverse=side>0)
        # Widen the outboard buttress towards the door outlet. Leave the
        # narrow inboard foot flush with the illuminated centre blade.
        cheek=[]
        for t in line(0,1,16):
            z=.904-.15*t
            flare=ramp(.12,1,t) if side>0 else 0
            x=-.112+.182*(z-.919)
            reach=.009+.009*(1-ramp(0,.51,t))+.015*flare
            # Roll the return under the brow. A level top on the deep
            # outer wall would poke through the descending pad at the back.
            tuck=1-ramp(0,.36,t)
            cheek.append([(x+dx,.362+side*(u-.081+.05*ramp(0,1,t)
                                           -.024*tuck*ramp(.198,.226,u)),
                           z-.052*tuck*ramp(-.014,.091,dx)) for dx,u in [
                (.086,.226+.069*flare),(.037,.218+.052*flare),
                (.006,.209+.037*flare),(-reach+.007,.202+.022*flare),
                (-reach,.197+.019*flare),(-reach+.001,.192+.015*flare),
                (-reach+.006,.189+.009*flare),(.003,.183),(.051,.183)]])
        cabin.grid(dash_pad,[row[:4] for row in cheek],side<0)
        cabin.emit(dash_pad,cheek[0],[tuple(range(len(cheek[0])))],reverse=side<0)
        cabin.grid(ink,[row[3:] for row in cheek],side<0)
        cabin.tube(metal,[row[5] for row in cheek],.0021,6)
        if side>0:
            cabin.tube(violet,[row[4] for row in cheek[3:]],.0016,6)
    for side in (-1,1):
        # Opposing broken arcs with thin internal scale marks.
        def gauge(t,r=.061):
            return (side*(.072+r*cos(t)),r*.883*sin(t))
        dial(white,[gauge(t) for t in line(-1.25,1.54,28)],.0016)
        dial(tail,[gauge(t,.055) for t in line(.12,1.47,14)],.0015)
        dial(blue,[gauge(t,.055) for t in line(-1.22,.08,14)],.0014)
        for i in range(21):
            t=lerp(-1.2,1.48,i/20)
            dial(led if i%4==0 else white,[gauge(t,.062),gauge(t,.069 if i%4==0 else .065)],.00083)
        dial(white,[(side*.072,.054),(side*.037,.054)],.0013)
        dial(amber,[(side*.112,-.03),(side*.133,-.045)],.0011)
    for i in range(-2,3):
        dial(blue,[(.021*i-.012,-.037),(.021*i+.012,.04)],.00074)
        dial(blue,[(-.062,.015*i+.007),(.062,.015*i-.007)],.00074)
    dial(led,[(-.006,-.015),(0,-.004),(.006,-.015)],.0015,.001)
    # Centre display (G29, 10.25 in, 1920 x 720). One low slab of gloss-black
    # glass set almost flush into the top of the stack, leaning back with the
    # cluster, with no frame: the glass edge is the edge. Work in mm on the
    # glass face: s to the driver's right, t up the glass, d toward the eye.
    # The game draws the picture on its own 8:3 plane over the lit rectangle
    # (Tools/instruments.js); the glass face sits 1.5 mm behind it at x=-.1235.
    from math import atan
    lean=atan(.182)
    pane_origin=Vector((-.1235,0,.8685))
    across=Vector((0,-1,0))
    upward=Vector((sin(lean),0,cos(lean)))
    facing=Vector((-cos(lean),0,sin(lean)))
    def pane(s,t,d=0):
        return pane_origin+.001*(across*s+upward*t+facing*d)
    # Chamfered outline: the driver's end leans out at the foot, the top
    # edge is straight and the passenger's top corner is cut down at 30
    # degrees from upright. Counter-clockwise seen from the seat.
    outline=[(-173,-60.5),(191,-60.5),(196,-55.5),(196,-25),(146.6,60.5),
             (-160,60.5),(-164.5,56.5),(-177.4,-55.5)]
    def inset(points,k):
        out=[]
        for i,(x,y) in enumerate(points):
            ax,ay=x-points[i-1][0],y-points[i-1][1]
            bx,by=points[(i+1)%len(points)][0]-x,points[(i+1)%len(points)][1]-y
            la,lb=sqrt(ax*ax+ay*ay),sqrt(bx*bx+by*by)
            nx,ny=-ay/la-by/lb,ax/la+bx/lb
            scale=k/max(.5,1+(ax*bx+ay*by)/(la*lb))
            out.append((x+nx*scale,y+ny*scale))
        return out
    slab=[[pane(s,t,d) for s,t in inset(outline,k)]
          for d,k in ((-8,0),(-.7,0),(-.2,.45),(0,.8))]
    cabin.grid(ink,slab,True,True)
    cabin.emit(ink,slab[-1],[tuple(range(len(outline)))])
    # The lit 8:3 panel (243.2 x 91.2 mm) behind the glass, 15 mm clear of
    # the top and foot, about a fifth of the width in from the driver's end.
    # Game plane: centre (-.125, -.0215, .8685), .2432 x .0912, same lean.
    lit=(-100,143.2,-45.6,45.6)
    cabin.emit(gap,[pane(s,t,.2) for s,t in
                    [(lit[0],lit[2]),(lit[1],lit[2]),(lit[1],lit[3]),(lit[0],lit[3])]],[(0,1,2,3)])
    # Ambient light line along a brushed ledge right under the glass.
    cabin.tube(violet,[pane(s,-61.9,-.4) for s in (-175,193)],.0011,6,axis=tuple(facing))
    ledge=[[pane(s,t,d) for t,d in [(-60.9,-4),(-62.9,-1.2),(-63.4,1.4),(-64.2,3.2),
                                    (-65.4,4),(-71,4),(-72.4,3.1),(-73.4,.8),(-74,-8)]]
           for s in (-183,203)]
    cabin.grid(alloy,ledge,True)
    cabin.emit(ink,ledge[0]+ledge[1],[tuple(range(9)),tuple(range(17,8,-1))])
    # The silver ledge turns upwards at the driver end, framing the
    # glass without entering the illuminated rectangle.
    cabin.grid(alloy,[[pane(s+ds,t,d) for ds,d in
                       [(-3,-2),(-2,2),(1,3),(3,1),(4,-2)]]
                      for s,t in [(-181,-68),(-184,-63),(-185,-54),
                                  (-177,11),(-171,49),(-170,54)]])
    # The dash pad closes over the glass: its face meets each edge, rolls
    # over a straight top and falls away to the passenger, wrapping the cut
    # corner, then sinks into the fascia below the driver's sightline.
    envelope=[(-177.4,-55.5),(-164.5,56.5),(-160,60.5),(146.6,60.5),(196,-25),(196,-55.5)]
    def glass_top(s):
        if s<envelope[0][0] or s>envelope[-1][0]:return -63.5
        for (a,p),(b,q) in zip(envelope,envelope[1:]):
            if a<=s<=b:return p if b==a else p+(q-p)*(s-a)/(b-a)
    def fascia_z(x):
        knots=[(-.2,.821),(-.061,.821),(.008,.836),(.078,.846),(.176,.842),(.324,.81)]
        for (a,p),(b,q) in zip(knots,knots[1:]):
            if a<=x<=b:return p+(q-p)*(x-a)/(b-a)
        return .821
    hood=[]
    for s in [-232,-218,-204,-192,-183,-177.4,-171,-164.5,-160,-130,-90,-50,-10,30,70,
              110,140,146.6,160,175,186,196,196.6,206,218,230,242,255]:
        tl=glass_top(s)
        top=61.5-125*ramp(168,252,s)
        top=max(top,tl+1.6)
        # Past the glass the pad face steps back into the fascia.
        back=-52*ramp(196,255,s)
        row=[pane(s,tl-3,back-6),pane(s,tl+.6,back-.9)]
        row+=[pane(s,lerp(tl+.6,top,f),back-1.1) for f in (.34,.68,1)]
        row+=[pane(s,top+2.2,back-2.6),pane(s,top+3.4,back-6.5)]
        rx,_,rz=row[-1]
        for u in (.12,.26,.42,.58,.74,.88,1):
            x=lerp(rx,.215,u)
            row.append((x,-.001*s,fascia_z(x)-.006*u+(rz-fascia_z(rx))*(1-u)**1.6))
        hood.append(row)
    cabin.grid(dash_pad,hood,True)
    # The gloss insert narrows below the outlets. Roll the moulding
    # back into the knee pads below the separate audio bezel.
    stack=[]
    for z,w,x in [(.795,.19,-.118),(.786,.188,-.119),(.742,.165,-.119),
                  (.705,.14,-.119),(.699,.134,-.118),(.695,.132,-.113),
                  (.69,.144,-.111),(.68,.153,-.114),(.669,.153,-.116),
                  (.632,.145,-.116),(.619,.137,-.113),(.614,.13,-.106),
                  (.601,.113,-.078),(.565,.101,-.071)]:
        stack.append([(x+dx,side*(w+dw),z) for side in (1,-1)
                      for dx,dw in ([(.103,.018),(.033,.013),(.008,.008),(.001,.004),(0,0)]
                                    if side>0 else [(0,0),(.001,.004),(.008,.008),(.033,.013),(.103,.018)])])
    cabin.grid(resin,stack[:6])
    cabin.grid(gap,stack[5:7])
    cabin.grid(dash_pad,stack[6:])
    for j in (4,5):
        cabin.tube(alloy,[r[j] for r in stack[:5]],.0016,5)
    cabin.tube(satin,[(-.117,y,z) for y,z in [
        (.133,.638),(.138,.664),(.132,.67),(-.127,.67),
        (-.133,.665),(-.125,.636),(-.12,.633),(.128,.633)]],.002,6,True)
    for side in (-1,1):
        # Two wide, low centre outlets with a brushed lip folded into a dark
        # throat and a knurled wheel against the inner jamb.
        def outlet(x,w,h):
            return [(x,side*(.095+.85*w*u),.758+.77*h*v) for u,v in [
                (-.065,-.026),(.047,-.026),(.053,-.025),(.057,-.022),
                (.073,.012),(.074,.017),(.072,.022),(.067,.025),
                (.06,.026),(-.065,.026),(-.07,.024),(-.073,.019),
                (-.073,-.019),(-.07,-.024)]]
        lips=[outlet(*section) for section in [
            (-.118,1.02,1.05),(-.129,1,1),(-.131,.985,.95),
            (-.131,.958,.865),(-.128,.942,.817),(-.12,.93,.8)]]
        for j,m in enumerate((resin,iron,alloy,alloy,satin)):
            cabin.grid(m,lips[j:j+2],side<0,True)
        cabin.emit(gap,lips[-1],[tuple(range(len(lips[-1])))],reverse=side>0)
        for j,z in enumerate((.7505,.758,.7655)):
            end=.148+.004*j
            cabin.block(satin,(-.125,side*(.046+end)/2,z),(.009,end-.046,.002),.21)
        cabin.block(ink,(-.131,side*.098,.7555),(.015,.034,.011),radius=.004)
        cabin.block(alloy,(-.138,side*.098,.7565),(.005,.029,.007),.32,.002)
        for u in (.061,.083,.106,.13):
            cabin.block(iron,(-.121,side*u,.758),(.001,.001,.029))
        cabin.block(metal,(-.128,side*.041,.758),(.014,.0095,.028),radius=.004)
        for j in range(6):
            cabin.block(iron,(-.1352,side*.041,.7475+.0042*j),(.0012,.0097,.0011))
    # Hazard and central locking keys centred between the outlets.
    for y in (-.0145,.0145):
        cabin.block(satin,(-.123,y,.7715),(.012,.026,.013),radius=.003)
    cabin.tube(tail,[(-.1295,y,z) for y,z in [(.0099,.7675),(.0145,.7755),(.0191,.7675)]],.0011,6,True,(1,0,0))
    status=finish('SafetyRing',(.32,.91,.018),0,.34,light=1.25)
    cabin.tube(status,[(-.1295,-.0145+.0045*cos(t),.7715+.0045*sin(t)) for t in
                       line(0,TAU,20)[:-1]],.001,6,True,(1,0,0))
    cabin.block(amber,(-.1295,-.0145,.7715),(.001,.0028,.0048))

    # Millimetre pen strokes for backlit keycaps. Keep these in the single
    # interior mesh so the legends survive both FBX and GLB export.
    def mark(y,z,path,depth=.135,width=1.3,mat=amber):
        for (a,b),(c,d) in zip(path,path[1:]):
            dx,dz=c-a,d-b
            scale=width*.5/sqrt(dx*dx+dz*dz)
            u,v=dx*scale,dz*scale
            cabin.emit(mat,[(-depth,y-.001*i,z+.001*j) for i,j in
                       [(a-u+v,b-v-u),(c+u+v,d+v-u),(c+u-v,d+v+u),(a-u-v,b-v+u)]],[(0,1,2,3)])
    keys={'M':'1475963','A':'1478963 46','X':'73 19','R':'1478964 53',
          'E':'9874123 46','U':'7412369','T':'789 82','O':'147896321',
          'N':'147369','C':'9874123','L':'74123','V':'729','I':'82',
          '1':'482','2':'789654123','3':'7896321 46','4':'7456 93',
          '5':'987456321','6':'9874123654','7':'78962','8':'741236987 46','9':'6987456321'}
    def text_key(y,z,label,depth=.135,size=1.):
        for i,ch in enumerate(label):
            for run in keys[ch].split():
                mark(y-.0048*size*(i-(len(label)-1)/2),z,
                     [(((int(p)-1)%3-1)*1.45*size,((int(p)-1)//3-1)*2.3*size)
                      for p in run],depth,size)
    # Reuse the keycap strokes, turning the console legends face up.
    keys.update({' ':'','P':'1478964','S':'987456321','F':'14789 46','D':'14786321',
                 'B':'147896321 46','K':'741 943','+':'46 82','-':'46','/':'19'})
    def console_text(x,y,z,label,size=.8):
        start=len(cabin.vertices)
        text_key(y,x,label,z,size)
        for j in range(start,len(cabin.vertices)):
            a,b,c=cabin.vertices[j]
            cabin.vertices[j]=(c,b,-a)
    text_key(.01,.632,'P',.3043,1.6)
    for i,label in enumerate(('SPORT','COMFORT','ECO PRO','ADAPTIVE')):
        console_text(-.326-.033*i,.062,.5844,label,.79)
    keys['H']='741 46 963'
    for x,labels in [(-.24,('MEDIA','HOME','MAP')),(-.28,('COM','','NAV'))]:
        for y,label in zip((-.030,-.051,-.072),labels):
            console_text(x,y,.584,label,.69)
    console_text(-.401,-.036,.584,'BACK')
    console_text(-.401,-.067,.584,'OPTION')
    console_text(-.451,.061,.5844,'AUTO H')
    console_text(-.453,.005,.592,'P')
    keys['G']='987412365'
    for i,label in enumerate(('START','ENGINE','STOP')):
        console_text(-.257-.005*i,.063,.584,label,.59)
    # Backlit selector switches above the diagonal start bridge.
    def switch_icon(x,y,path):
        cabin.tube(amber,[(x+.001*v,y-.001*u,.5809) for u,v in path],.00036,5)
    console_text(-.208,.058,.5809,'OFF',.72)
    switch_icon(-.208,.071,[(-5,0),(-3,4),(3,4),(5,0),(5,-2),(-5,-2),(-5,0),(5,0)])
    for side in (-3,3):
        switch_icon(-.208,.071,[(side,-3),(side+1,-4),(side-1,-5),(side,-6)])
    console_text(-.225,.069,.5809,'P',.94)
    for radius in (3,5,7):
        switch_icon(-.225,.067,[(radius*cos(t),radius*sin(t)) for t in line(-.64,.64,7)])
    console_text(-.239,.056,.5809,'OFF',.68)
    console_text(-.239,.067,.5809,'A',.72)
    switch_icon(-.239,.067,[(4*cos(t),4*sin(t)) for t in line(-.6,4.9,16)])
    for i,label in enumerate('RND'):
        console_text(-.321-.016*i,.003,.5834,label,1.)
    console_text(-.353,.02,.5834,'M/S')
    for side,label in ((1,'-'),(-1,'+')):
        console_text(-.353+side*.013,.02,.5834,label)
    cabin.block(status,(-.353,-.004,.5835),(.004,.003,.001))
    # Small dual-zone readout below the hazard and locking switches.
    cabin.block(ink,(-.124,0,.744),(.012,.063,.034),radius=.004)
    keys['0']='147896321'
    for side in (-1,1):
        text_key(.019*side,.748,'20',.1306,1.35)
        mark(.019*side-.007,.751,[(1,0),(0,1),(-1,0),(0,-1),(1,0)],.1306,.52)
        for i in range(4):
            y=side*(.012+i*.003)
            mark(y,.736,[(0,0),(0,i+1)],.1306,1.6)
    # Climate strip on the gloss panel: thirteen keys at 18.5 mm pitch with
    # five bright rockers in the middle; pictograms drawn at real size.
    def key_mark(y,z,path,mat=amber,width=.75):
        mark(y,z,[(u*.62,v*.62) for u,v in path],.1268,width,mat)
    cz=.7115
    cabin.block(metal,(-.119,0,cz),(.008,.1,.019),radius=.003)
    for i in range(-6,7):
        y=i*.0185
        cabin.block(alloy if abs(i)<=2 else resin,(-.1225,y,cz),(.007,.0172,.0138),.08,.0015)
        cabin.block(satin if abs(i)>2 else metal,(-.126,y,cz-.006),(.002,.016,.0015),-.2)
        if abs(i)==2:
            for sign,col in [(1,tail),(-1,blue)]:
                key_mark(y,cz,[(-3,2*sign),(0,6*sign),(3,2*sign),(-3,2*sign)],col)
        elif abs(i)==6:
            key_mark(y,cz,[(-6,5),(-4,-4),(5,-4)])
            for dx in (-1,2,5):
                key_mark(y,cz,[(dx,-1),(dx-1,2),(dx,5)])
        elif abs(i)==1:
            key_mark(y,cz,[(-7,3),(-5,-3),(5,-3),(7,3),(0,5),(-7,3)])
            key_mark(y,cz,[(0,-5),(0,1),(-2,-1)])
        elif i==0:
            for t in (0,TAU/3,2*TAU/3):
                key_mark(y,cz,[(r*cos(a+t),r*sin(a+t)) for r,a in [(1,0),(6,.25),(5,.86),(1,0)]])
        elif i==-3:
            key_mark(y,cz,[(-7,-2),(-6,1),(-3,3),(3,3),(7,-2),(-7,-2)])
        elif i==3:
            text_key(y,cz,'AUTO',.1268,.6)
        else:
            text_key(y,cz+.0021,'REAR' if i==4 else 'MAX' if abs(i)==5 else 'MENU',.1268,.56)
            if i<0:
                text_key(y,cz-.0024,'AC',.1268,.56)
            else:
                key_mark(y,cz-.0024,[(-4,2),(-3,-2),(3,-2),(4,2),(-4,2)],width=.6)
    # Radio strip: MODE, a knurled volume knob at the left, presets 1 to 8
    # and the two skip keys, all at about 17 mm pitch.
    rz=.651
    cabin.block(gap,(-.111,.006,rz),(.028,.26,.03),radius=.006)
    for i in range(10):
        y=.060-.0168*i
        cabin.block(resin,(-.125,y,rz),(.012,.016,.0155),radius=.002)
        cabin.block(iron,(-.131,y,rz+.007),(.001,.015,.001))
        if i<8:
            text_key(y,rz,str(i+1),.1316,.72)
        else:
            sign=1 if i==9 else -1
            for offset in (-1.3,1.3):
                mark(y,rz,[(offset-sign*1.3,2),(offset+sign*1.3,0),(offset-sign*1.3,-2)],.1316,.6)
    cabin.block(ink,(-.125,.116,rz),(.012,.021,.0145),radius=.0015)
    text_key(.116,rz+.0025,'MODE',.1316,.42)
    knob=.0118
    cabin.tube(metal,[(-.118,.089,rz),(-.1365,.089,rz)],knob,24)
    cabin.tube(ink,[(-.136,.089,rz),(-.1385,.089,rz)],knob-.0016,24)
    for t in line(0,TAU,20)[:-1]:
        cabin.tube(iron,[(x,.089+knob*cos(t),rz+knob*sin(t)) for x in (-.1225,-.1355)],.0005,4)
    text_key(.089,rz+.0032,'VOL',.1392,.42)
    mark(.089,rz-.0022,[(1.8*cos(t),1.8*sin(t)) for t in line(2.2,7.2,11)],.1392,.42)
    mark(.089,rz-.0022,[(0,2.4),(0,0)],.1392,.42)
    cabin.tube(violet,[(-.126,y,.575) for y in (-.082,.082)],.0015,6)
    # Fixed steering column boot and stalks behind the rotating rim.
    cabin.tube(leather,[(-.06,.362,.773),(-.146,.362,.786),(-.21,.362,.805)],
               [.063,.048,.033],18)
    for side in (-1,1):
        cabin.tube(satin,[(-.121,.362+side*q,h) for q,h in
                         [(.02,.771),(.113,.786),(.16,.801),(.182,.805)]],[.011,.009,.014,.012],9)
    hub=(-.21,.362,.805)
    steer=Part()
    # Owner's parked cockpit, straightened to centre. Work in mm in the
    # wheel plane, right/up/toward the driver, around the animation axle.
    normal=Vector((-1,0,.2)).normalized()
    up=Vector((.2,0,1)).normalized()
    def wheel(x,y,d):
        return Vector(hub)+.001*(Vector((0,-x,0))+up*y+normal*d)
    def switch_point(x,y,d):
        # The switch banks keep their own key layout in millimetres; spread
        # them 5% toward the rim and drop them 3 mm so each bank sits square
        # inside its broad aluminium frame, just below 9 and 3. Legends,
        # keys and trim all pass through here and stay registered.
        if abs(x)>45:
            x=(1 if x>0 else -1)*(80+1.05*(abs(x)-82))
            y-=3
        return wheel(x,y,d)
    # Public photos of the G20/G29 M wheel (.reference/wheel/sources.md),
    # scaled to its 380 mm rim: a 37 mm section at 9 and 3, slightly
    # flattened front and back, swelling into thumb rests about 21 degrees
    # above both spokes whose inner edge bulges 12 mm into the opening.
    from math import asin
    def thumb(a):
        return exp(-((asin(max(-1,min(1,sin(a))))-.37)/.15)**2)
    def rim(a,phi,grow=0):
        # phi=0 points outward, pi/2 toward the driver.
        swell=thumb(a)
        c,s=cos(phi),sin(phi)
        # Superelliptic section, flatter on the front, back and inner faces.
        u=(abs(c)**.75)*(1 if c>=0 else -1)
        v=(abs(s)**.85)*(1 if s>=0 else -1)
        radial=(18.5+grow)*u-11*swell*max(0,-c)**1.2
        depth=9+(17+grow+4*swell*max(0,s))*v
        r=171.5-swell+radial
        return wheel(r*cos(a),r*sin(a),depth)
    angles=line(0,TAU,144)[:-1]
    section=line(0,TAU,20)[:-1]
    rows=[[rim(a,phi) for phi in section] for a in angles]
    steer.grid(leather,rows+[rows[0]],True,True)
    # Leather joins at the upper and lower sections, and the stitched seam
    # running round the inner circumference where the driver sees it.
    for a in (.91,pi-.91,pi+.85,TAU-.85):
        steer.grid(gap,[[rim(t,phi,.25) for phi in section]+[rim(t,section[0],.25)]
                        for t in (a-.004,a+.004)],True)
    seam_phi=pi*1.03
    seam=[rim(a,seam_phi,.05) for a in angles]
    steer.tube(gap,seam+[seam[0]],.0007,4)
    for k,a in enumerate(line(0,TAU,240)[:-1]):
        for side in (-1,1):
            steer.tube(satin,[rim(a+d,seam_phi+side*.075,.18) for d in (0,.012)],.00045,3)

    # Satin-black switch caps and a dim legend finish of their own, so the
    # wheel reads as fine print: dim white by day, soft red-orange at night.
    key_satin=finish('KeySatin',(.009,.0095,.011),0,.42,coat=.08)
    legend_ink=finish('WheelKey',(.62,.16,.06),0,.5,light=.55)
    def wheel_panel(mat,outline,back,front,bevel=1.5,slope=0,point=switch_point):
        # CCW outline. Roll the exposed lip inwards and rake it toward the rim.
        # Offset along each edge normal, keeping the highlight the same
        # width across the long sloping edges and the shorter rounded ends.
        def inward(a,b):
            dx,dy=b[0]-a[0],b[1]-a[1]
            length=sqrt(dx*dx+dy*dy)
            return -dy/length,dx/length
        corners=[]
        for i,(x,y) in enumerate(outline):
            a,b=inward(outline[i-1],(x,y))
            c,d=inward((x,y),outline[(i+1)%len(outline)])
            scale=1/max(.5,1+a*c+b*d)
            corners.append((x,y,(a+c)*scale,(b+d)*scale))
        rings=[[point(x+k*u,y+k*v,d-slope*abs(x+k*u)) for x,y,u,v in corners]
               for d,k in [(back,0),(front-bevel,0),(front-.29*bevel,.29*bevel),
                           (front-.07*bevel,.62*bevel),(front,bevel)]]
        steer.grid(mat,rings,True,True)
        n=len(outline)
        steer.emit(mat,rings[0]+rings[-1],[tuple(reversed(range(n))),tuple(range(n,n*2))])
    def circle(radius):
        return [(radius*cos(t),radius*sin(t)) for t in line(0,TAU,48)[:-1]]
    # The airbag cover is a soft rounded trapezoid: broad shoulders, near
    # vertical flanks and a narrower chin, 134 mm across and 133 mm tall,
    # its top 67 mm above the badge. Ease it back to a circle round the badge.
    def shield(t):
        x,y=cos(t),sin(t)
        sy=(1 if y>=0 else -1)*abs(y)**.78
        w=(64+6*sy-6*sy*sy) if y>0 else 64+14*sy
        return (w*(1 if x>=0 else -1)*abs(x)**.72,(67 if y>0 else 66)*sy)
    def pad(r,blend=1):
        k=r/70.6
        return [(lerp(r*cos(t),k*shield(t)[0],blend),lerp(r*sin(t),k*shield(t)[1],blend))
                for t in line(0,TAU,48)[:-1]]
    edge=[shield(t) for t in line(-pi/2,pi/2,241)]
    def pad_x(y):
        # Half width of the cover's edge at height y.
        for (x0,y0),(x1,y1) in zip(edge,edge[1:]):
            if y0<=y<=y1:return lerp(x0,x1,(y-y0)/max(1e-9,y1-y0))
        return 0
    # Black carrier behind the cover: under both spokes, its lower edge
    # angling down to the pad, then the broad lower spoke to 6 o'clock.
    # The lower edge sweeps in one concave curve from the rim to the foot.
    sweep=[(lerp(lerp(39,62,t),lerp(62,160,t),t),lerp(lerp(-114,-58,t),lerp(-58,-49,t),t))
           for t in line(0,1,10)]
    carrier=[(0,-158),(50,-162),(45,-146),(41,-130)]+sweep+\
            [(164,-49),(165,-30),(160,8),(140,14),(80,12),(66,30),(50,58),(0,66)]
    wheel_panel(leather,carrier+[(-x,y) for x,y in carrier[-2:0:-1]],-14,15,4,.05,point=wheel)
    wheel_panel(ink,pad(71),-24,19.6,3,point=wheel)
    # Gently domed leather with a soft rolled edge.
    profile=[(70.6,1,19.5),(70.6,1,23),(69.8,1,26.5),(68,1,29),(64,1,31),(56,1,32.6),
             (46,.85,33.6),(36,.5,34),(31,.15,33.4),(28,0,32.6),(26.5,0,32.2),(19,0,32)]
    steer.grid(leather,[[wheel(x,y,d) for x,y in pad(r,b)] for r,b,d in profile],True,True)
    # Double row of stitching a centimetre inside the outline.
    for radius,depth in ((62,31.65),(58.5,32.35)):
        seam=[wheel(x,y,depth) for x,y in pad(radius)]
        steer.tube(gap,seam,.00065,5,True,axis=normal)
        for a,b in zip(seam,seam[1:]+seam[:1]):
            for t in (0,.5):
                steer.tube(trim,[a.lerp(b,t+d)+normal*.00059 for d in (.05,.38)],
                           .00024,4,axis=normal)
    # Moulded horn symbols either side of the badge, near the edge.
    for side in (-1,1):
        horn=[(-3,-1.3),(.2,-.6),(2.6,-2.6),(2.6,2.6),(.2,.6),(-3,1.3)]
        steer.tube(gap,[wheel(side*(52+u),9+v,32.75) for u,v in horn],.00035,4,True,axis=normal)
    crest(steer,wheel(0,0,33),.0235,normal,(0,1,0))

    # Foil on the outer ring of the boss, inside the rolled rim.
    for angle,path in roundel_letters:
        steer.tube(silver,[wheel((19+.54*v)*sin(angle)+.54*u*cos(angle),
                                (19+.54*v)*cos(angle)-.54*u*sin(angle),33.56)
                           for u,v in path],.0004,5,axis=normal)

    # Horizontal spokes: a broad satin-aluminium frame round a gloss-black
    # switch bank, its top edge nearly level, widest at the outer end where
    # it turns up into the rim. Bank coordinates go through switch_point.
    frame=[(73,-41),(104,-41),(126,-39.5),(140,-38),(150,-34.5),(156,-26),(160,-12),
           (160,6),(157,16),(150,20.5),(128,18.5),(100,18.3),(85,18.3),(78.5,15)]
    keypad=[(81,-36),(104,-34.5),(124,-32),(131,-30.5),(136,-26.5),(138.6,-19),(139,-8),
            (138,4),(135,8.5),(130,11.5),(122,12.4),(95,12.6),(90,12.4),(88,10.5)]
    # The frame wraps up the cover's flanks as a tapering arm.
    arm=[(pad_x(y)+1.5+max(1.6,9*(1-(y-12)/40)**.6),y) for y in line(12,52,9)]+\
        [(pad_x(y)+1.5,y) for y in line(52,12,9)]
    for side in (-1,1):
        def mirror(outline):
            return [(side*x,y) for x,y in outline[::side]]
        # The shift paddles are separate objects (see paddles() below).
        # Their fixed mount blocks stay on the wheel, behind the spoke.
        wheel_panel(ink,mirror(PADDLE_MOUNT),PADDLE_BACK+PADDLE_THICK,-9.5,1)
        # Black spoke body; the brushed band rises out of its face.
        wheel_panel(leather,mirror(frame),-10,30,3,.105)
        wheel_panel(metal,mirror(arm),-6,21.5,1.2,point=wheel)
        # Roll the brushed surround down into a recessed switch bank.
        # Corresponding points follow the thumb arc on both boundaries.
        bezel=[]
        for t,d in ((0,25),(.04,30),(.16,32.5),(.38,33.9),(.78,34.5),(.96,34),(1,32)):
            ring=[]
            for (x,y),(u,v) in zip(mirror(frame),mirror(keypad)):
                x+=t*(u-x)
                ring.append(switch_point(x,y+t*(v-y),d-.105*abs(x)))
            bezel.append(ring)
        steer.grid(metal,bezel,True,True)
        wheel_panel(gap,mirror(keypad),29,34,.6,.105)
        # Fit the key edges to the slanted rows, leaving thin shut lines.
        keys=[
            [(88.4,-3.3),(109.7,-3.3),(109.7,11.6),(89.9,12)],
            [(110.3,-3.3),(134.6,-3.3),(136.2,2),(134.2,7.5),(129.5,10.7),(122,11.6),(110.3,11.6)],
            [(86,-17),(98.4,-17),(98.4,-3.9),(88,-3.9)],
            [(117.6,-17),(137.4,-17),(137.8,-9),(137.2,-3.9),(117.6,-3.9)],
            [(82.5,-35.2),(99.2,-34.1),(99.2,-17.6),(85.5,-17.6)],
            [(99.8,-34),(117.2,-32.1),(117.2,-17.6),(99.8,-17.6)],
            [(117.8,-32),(124.5,-31.1),(130.5,-29.6),(135,-25.8),(137.4,-19),(137.5,-17.6),(117.8,-17.6)]]
        for key in keys:
            wheel_panel(key_satin,mirror(key),33,36.6,.6,.105)
        wheel_panel(satin,mirror([(99,-16),(117,-16),(117,-6),(99,-6)]),35,39,1,.105)
        for i in range(7):
            x=side*(102+2*i)
            steer.tube(iron,[switch_point(x,y,39-.105*abs(x)) for y in (-15,-7)],.00044,4)
    # Lower spoke: a satin-aluminium face with a centre crease, 44 mm wide
    # under the cover narrowing to 30 mm at the rim, on the black carrier.
    def blade(y):
        return lerp(22,15,ramp(-76,-158,y))
    outline=[(blade(y),y) for y in (-158,-120,-90,-73)]+[(19,-70),(-19,-70)]+\
            [(-blade(y),y) for y in (-73,-90,-120,-158)]
    wheel_panel(metal,outline,6,17.8,1.2,point=wheel)
    ys=line(-155.5,-72.5,9)
    crease=[[wheel(f*(blade(y)-1.2),y,d) for f,d in ((-1,17.75),(0,21),(1,17.75))] for y in ys]
    steer.grid(metal,crease,True,False)
    steer.emit(metal,[*crease[0],*crease[-1]],[(0,1,2),(5,4,3)],reverse=True)
    # Heated rim key near the top, the M badge at the rim.
    wheel_panel(ink,[(-6.5,-89.5),(6.5,-89.5),(7.5,-88.5),(7.5,-79.5),(6.5,-78.5),
                     (-6.5,-78.5),(-7.5,-79.5),(-7.5,-88.5)],17,22.6,1)
    wheel_panel(ink,[(-10,-150),(10,-150),(10,-139),(-10,-139)],16,22,1)
    for i,mat in enumerate((blue,satin,red)):
        x=-8.5+2.7*i
        steer.emit(mat,[wheel(u,v,22.2) for u,v in [(x,-147.5),(x+2.5,-147.5),
                   (x+5.5,-141.5),(x+3,-141.5)]],[(0,1,2,3)])
    letter=[(0,-147.5),(1.6,-147.5),(3.2,-144),(3.6,-147.5),(5,-147.5),
            (7,-144),(7,-147.5),(8.5,-147.5),(8.5,-141.5),(6.6,-141.5),
            (4.8,-145),(4.5,-141.5),(2.9,-141.5)]
    steer.emit(white,[wheel(u,v,22.2) for u,v in letter],[tuple(range(len(letter)))])

    # Flat luminous strokes keep the labels sharp without fonts or textures.
    # Real-size legends: 2.8 mm capitals and 5 mm pictograms, each stroke
    # one continuous 0.3 mm ribbon with mitred joins and square caps.
    def glow(x,y,points,width=.3):
        def face(u,v):
            return switch_point(u,v,22.8 if y<-60 else 36.72-.105*abs(u))
        pts=[(x+u,y+v) for u,v in points]
        closed=len(pts)>2 and abs(pts[0][0]-pts[-1][0])+abs(pts[0][1]-pts[-1][1])<1e-6
        if closed:pts=pts[:-1]
        n=len(pts)
        def unit(a,b):
            dx,dy=b[0]-a[0],b[1]-a[1]
            length=sqrt(dx*dx+dy*dy) or 1
            return dx/length,dy/length
        half=width*.5
        rows=[]
        for i,(px,py) in enumerate(pts):
            ins=unit(pts[i-1],pts[i]) if closed or i>0 else None
            out=unit(pts[i],pts[(i+1)%n]) if closed or i<n-1 else None
            ins=ins or out
            out=out or ins
            tx,ty=ins[0]+out[0],ins[1]+out[1]
            length=sqrt(tx*tx+ty*ty)
            tx,ty=(tx/length,ty/length) if length>1e-6 else (out[0],out[1])
            miter=min(2.2,1/max(.2,tx*out[0]+ty*out[1]))
            nx,ny=-ty*half*miter,tx*half*miter
            if not closed and i==0:px,py=px-out[0]*half,py-out[1]*half
            if not closed and i==n-1:px,py=px+ins[0]*half,py+ins[1]*half
            rows.append((face(px+nx,py+ny),face(px-nx,py-ny)))
        verts=[p for row in rows for p in row]
        quads=[(2*i,2*i+1,2*((i+1)%n)+1,2*((i+1)%n)) for i in range(n if closed else n-1)]
        steer.emit(legend_ink,verts,quads)
    def arc(cx,cy,rx,ry,a,b,n=10):
        return [(cx+rx*cos(t),cy+ry*sin(t)) for t in line(a,b,n)]
    # A small stroke alphabet on a unit cap height: (advance, polylines).
    deg=pi/180
    glyphs={
        'R':(.6,[[(0,0),(0,1)]+arc(.33,.75,.25,.25,90*deg,-90*deg,8)+[(0,.5)],[(.28,.5),(.6,0)]]),
        'E':(.52,[[(.52,1),(0,1),(0,0),(.52,0)],[(0,.5),(.42,.5)]]),
        'S':(.56,[arc(.28,.75,.27,.25,35*deg,270*deg,10)+arc(.28,.25,.27,.25,90*deg,-145*deg,10)[1:]]),
        'U':(.6,[[(0,1),(0,.3)]+arc(.3,.3,.3,.3,pi,TAU,8)+[(.6,1)]]),
        'M':(.72,[[(0,0),(0,1),(.36,.32),(.72,1),(.72,0)]]),
        'C':(.6,[arc(.32,.5,.32,.5,48*deg,312*deg,14)]),
        'A':(.62,[[(0,0),(.31,1),(.62,0)],[(.11,.33),(.51,.33)]]),
        'N':(.6,[[(0,0),(0,1),(.6,0),(.6,1)]]),
        'L':(.5,[[(0,1),(0,0),(.5,0)]]),
        'T':(.6,[[(0,1),(.6,1)],[(.3,1),(.3,0)]]),
        'I':(0,[[(0,0),(0,1)]])}
    def label(x,y,text,cap=2.8):
        gap=.24
        width=sum(glyphs[ch][0] for ch in text)+gap*(len(text)-1)
        pen=-width/2
        for ch in text:
            advance,strokes=glyphs[ch]
            for run in strokes:
                glow(x,y,[((pen+u)*cap,(v-.5)*cap) for u,v in run])
            pen+=advance+gap
    # Driving assistance on the left spoke.
    label(-121.6,4.1,'RESUME',2.6)
    label(-99.4,4.2,'CANCEL',2.6)
    label(-127,-23.8,'SET')
    # Distance: a small car over three receding bars, 5 mm overall.
    glow(-108.5,-24.6,[(-2.3,.7),(-2.3,1.5),(-1.6,1.7),(-1.1,2.5),(1.1,2.5),(1.6,1.7),(2.3,1.5),(2.3,.7),(-2.3,.7)])
    for i,w in enumerate((2.4,1.8,1.2)):
        glow(-108.5,-24.6,[(-w,-.4-1.05*i),(w,-.4-1.05*i)])
    # Speed limiter: a dial arc and needle beside LIM.
    glow(-95.4,-25.9,arc(0,0,1.8,1.8,200*deg,-20*deg,12))
    glow(-95.4,-25.9,[(0,0),(1.15,.95)])
    label(-89.3,-26.4,'LIM',2.4)
    # Cruise speed + over - beside the roller.
    glow(-92.2,-8.3,[(-1.4,0),(1.4,0)])
    glow(-92.2,-8.3,[(0,-1.4),(0,1.4)])
    glow(-92.2,-13.1,[(-1.4,0),(1.4,0)])
    # Media and voice on the right spoke: - and + volume, previous and
    # next either side of the roller, then phone, list and voice.
    glow(99,4.2,[(-2.3,0),(2.3,0)])
    glow(121.6,4.1,[(-2.3,0),(2.3,0)])
    glow(121.6,4.1,[(0,-2.3),(0,2.3)])
    for sign,x in ((-1,92.2),(1,127.2)):
        glow(x,-10.5,[(-1.1*sign,1.6),(1.1*sign,0),(-1.1*sign,-1.6),(-1.1*sign,1.6)])
        glow(x,-10.5,[(1.6*sign,1.6),(1.6*sign,-1.6)])
    phone=arc(0,0,2.2,2.2,125*deg,325*deg,14)
    glow(91,-25.6,phone)
    for a in (125*deg,325*deg):
        glow(91,-25.6,[(2.2*cos(a),2.2*sin(a)),(1.25*cos(a+.3),1.25*sin(a+.3))])
    for i in range(3):
        glow(108.5,-24.8,[(-2.5,1.5-1.5*i),(-1.9,1.5-1.5*i)])
        glow(108.5,-24.8,[(-1.1,1.5-1.5*i),(2.5,1.5-1.5*i)])
    glow(127,-23.4,arc(0,1.35,.8,.8,0,pi,7)+arc(0,-.1,.8,.8,pi,TAU,7)+[(.8,1.35)])
    glow(127,-23.4,arc(0,-.1,1.55,1.55,pi,TAU,10))
    glow(127,-23.4,[(0,-1.65),(0,-2.5)])
    glow(127,-23.4,[(-.9,-2.5),(.9,-2.5)])
    # Heated rim key on the lower spoke.
    glow(0,-84,[(2.8*cos(t),2.8*sin(t)) for t in line(0,TAU,20)],.35)
    for x in (-1.3,0,1.3):
        glow(x,-84,[(0,-1.6),(-.4,-.4),(.4,.8),(0,1.9)],.3)
    steering=steer.object('Steering',root,hub)
    paddles(steering,hub,normal,up,satin,metal)
    # Wind blocker between the open-profile rollover bars.
    screen.grid(glass,[[(-1.129+.259*(z-.897),u,z) for u in (-.223,.223)]
                       for z in (.925,1.142)])
    for z in (.925,1.142):
        cabin.tube(ink,[(-1.129+.259*(z-.897),u,z) for u in (-.227,.227)],.009)
    # Laminated windscreen, black ceramic frit and moulded A-pillar caps.
    def wind(u,t):
        # Retain the cowl and mirror anchors. Roll the crown down faster
        # near the shoulders and sweep the jambs back around the occupants.
        edge=u*u
        bow=sin(pi*t)
        return (lerp(.621,-.061,t)-(.113-.024*t+.020*bow)*edge,
                (lerp(.74,.675,t)+.020*bow)*u,
                lerp(.879,1.26,t)+.017*bow-.023*edge-t*edge*(.029+.022*edge))
    # Round the glass itself under the outer cap so no transparent
    # triangular tips project past the painted corners.
    stations=line(0,.87,20)+[.87+.13*sin(a) for a in line(0,pi/2,12)[1:]]
    def span(t):
        return 1-.15*(1-sqrt(max(0,1-(max(0,t-.87)/.13)**2)))
    screen.grid(glass,[[wind(u*span(t),t) for u in line(-1,1,48)] for t in stations],True)
    # Follow the curved screen foot. A double seam runs just behind
    # the demister and a perforated tweeter is inset on the passenger side.
    def dash(u,t):
        return Vector((.418,u*.674,.847)).lerp(Vector(wind(u,0)),t)
    cabin.grid(dash_pad,[[(.183,u*.639,.81),dash(u,0),dash(u,1)]
                    for u in line(-1,1,48)],True)
    # Recessed windscreen demister, with a sewn edge on the near side.
    # Flat thread faces here replace hundreds of subpixel capped tubes.
    for side in (-1,1):
        for t in (.36,.394):
            stitches([dash(side*u,t) for u in line(.05,.9,40)],(0,0,1))
        slot=[]
        for u in line(.05,.87,38):
            w=.086*ramp(.05,.092,u)*ramp(.87,.81,u)
            slot.append([dash(side*u,.59+w*v)+Vector((0,0,.0015)) for v in (-1,1)])
        cabin.grid(gap,slot,side>0)
        for p0,p1 in slot[2:-2]:
            cabin.tube(satin,[p0,p1],.0015,4)
    # Centre speaker sits on the sloping screen hood. Follow the actual
    # mesh triangles with narrow ribs across the crown.
    def grille(x,y):
        a,b=next((a,b) for a,b in zip(hood,hood[1:]) if a[-1][1]>=y>=b[-1][1])
        def sample(row):
            p,q=next((p,q) for p,q in zip(row[6:],row[7:]) if p[0]<=x<=q[0])
            return lerp(p[2],q[2],(x-p[0])/(q[0]-p[0]))
        return Vector((x,y,lerp(sample(a),sample(b),(y-a[-1][1])/(b[-1][1]-a[-1][1]))+.0016))
    mesh=[]
    for i in range(-19,20):
        y=i*.005
        half=.054*sqrt(1-(i/19.1)**2)
        row=[grille(x,y) for x in line(.015-half,.015+half,6)]
        mesh.append(row)
        if abs(i)<19:
            cabin.tube(satin,row,.001,4)
    cabin.grid(gap,mesh,True)

    for s in (-1,1):
        # Pair each outer station with the corresponding inner seal. The
        # ceramic band then turns continuously around both corners.
        def surround(inset):
            side,base,top=1-.059*inset,.065*inset,1-.084*inset
            foot=.075+.065*inset
            path=[(u,base) for u in line(0,side-foot,20)]
            path.extend((side-foot+foot*sin(a),base+.093*(1-cos(a)))
                        for a in line(0,pi/2,10)[1:])
            # Let the inner rubber turn tighter than the outer painted cap.
            radius=.15-.029*inset
            rise=.13-.018*inset
            path.extend((side,t) for t in line(base+.093,top-rise,18)[1:])
            shoulder=len(path)
            path.extend((side-radius+radius*cos(a),top-rise+rise*sin(a))
                        for a in line(0,pi/2,14)[1:])
            path.extend((u,top) for u in line(side-radius,0,24)[1:])
            return [wind(s*u,t) for u,t in path],shoulder
        outer,shoulder=surround(0)
        inner,_=surround(1)
        # Lift the ceramic strip off the glazing to avoid alternating
        # coplanar triangles along the header. Taper into two rows of dots.
        def frit(u,t):
            x,y,z=wind(s*u,t)
            return x+.0012,y,z+.0015
        cabin.grid(ink,[[(x+.0012,y,z+.0015) for x,y,z in row]
                        for row in (outer,inner)],s>0)
        for t,r in ((.902,.0018),(.895,.0011)):
            for u in line(.004,.803,108):
                cabin.emit(ink,[frit(u+r*cos(a)/.68,t+r*sin(a)/.77)
                                for a in line(0,TAU,6)[:-1]],[(0,1,2,3,4,5)],reverse=s<0)
        # Keep the pillar full at its foot and taper it into the header.
        border=[wind(s,t) for t in line(0,.87,20)]+outer[shoulder:]
        cabin.tube(paint,border,[.04-.014*ramp(.93,1.21,p[2]) for p in border],16)
        cabin.tube(ink,inner,.006,8)
        # Soft interior shell over the painted pillar. Follow the glass
        # border around the bend and roll back under the header seal.
        lining=[]
        for i in range(30,len(inner)):
            a,b=Vector(outer[i]),Vector(inner[i])
            lining.append([a.lerp(b,t)+Vector((dx,0,dz)) for t,dx,dz in [
                (0,-.018,-.012),(.02,-.037,-.024),(.28,-.04,-.032),
                (.65,-.029,-.029),(.9,-.015,-.017),(1,0,0)]])
        cabin.grid(liner,lining,s<0)
        # Stowed visors, with a radiused lower return and a narrow reveal.
        visor=[]
        for u in line(.216,.794,15):
            end=ramp(.248,.216,u)+ramp(.75,.794,u)
            visor.append([Vector(wind(s*u,.965))+Vector((dx,0,dz+.01*end))
                          for dx,dz in [(-.06,-.014),(-.065,-.029),(-.059,-.04),
                                        (-.045,-.046),(.013,-.036),(.022,-.028),(.006,-.016)]])
        cabin.grid(liner,visor,s>0,True)
        for row,reverse in [(visor[0],s<0),(visor[-1],s>0)]:
            cabin.emit(liner,row,[tuple(range(len(row)))],reverse=reverse)
        cabin.tube(gap,[r[2] for r in visor],.0016,5)
    cabin.block(liner,(-.076,0,1.224),(.093,.294,.059),.16,.022)
    cabin.block(resin,(-.093,0,1.201),(.061,.178,.023),.16,.008)
    for side in (-1,1):
        cabin.block(satin,(-.112,side*.058,1.198),(.021,.03,.01),.24,.003)
    cabin.tube(ink,[wind(u,0) for u in line(-1,1,48)],.025,12)
    for s in (-1,1):
        cabin.tube(satin,[wind(s*u,.052+.009*u) for u in line(.082,.84,12)],.006)
    # Tapered rear-view mirror, turned towards the driver. Tools/play.js
    # and CoastMirror place the live image just ahead of the polished face.
    cabin.tube(ink,[(-.048,0,1.244),(-.06,0,1.225),(-.083,0,1.204),
                    (-.112,0,1.166)],[.032,.027,.016,.013],12)
    cabin.ellipsoid(satin,(-.108,0,1.158),(.023,.021,.021))
    yaw=pi/12
    def mirror_point(u,v,depth):
        return (-.162-sin(yaw)*u+cos(yaw)*depth,-cos(yaw)*u-sin(yaw)*depth,1.141+v)
    def contour(w,h,depth):
        def corner(value):
            return (1 if value>0 else -1)*abs(value)**.4
        row=[]
        for a in line(0,TAU,48)[:-1]:
            v=corner(sin(a))
            row.append(mirror_point((w-.006*v)*corner(cos(a)),h*v,depth))
        return row
    case=[contour(*section) for section in [
        (.103,.027,.002),(.106,.03,.001),(.108,.032,.002),
        (.109,.033,.006),(.108,.032,.016),(.103,.03,.026),
        (.089,.027,.035),(.061,.022,.044),(.027,.014,.05)]]
    cabin.grid(ink,case,loop=True)
    cabin.emit(ink,case[-1],[tuple(reversed(range(48)))])
    cabin.emit(metal,contour(.104,.028,.0015),[tuple(range(48))])
    cabin.ellipsoid(ink,mirror_point(.016,-.032,.018),(.017,.024,.011))
    # Pull every detail along with the bumper beneath it. A common continuous
    # deformation gives lamp lenses, lower vents and shut lines matching radii.
    bow = [(.1,-.089),(.17,-.063),(.225,-.031),(.30,-.016),(.361,.001),
           (.418,.013),(.464,.009),(.52,-.008),(.578,-.024),(.63,-.015),(.69,-.018),
           (.747,-.017),(.784,-.014),(.818,-.008),(.861,.001),(.885,.011),(.895,.015),(.901,.012)]
    nose = [(.1,-.045),(.15,-.015),(.204,-.012),(.322,-.003),(.438,.006),
            (.536,.008),(.588,-.003),(.632,-.021),(.67,-.044),(.705,-.064),
            (.735,-.079),(.87,-.107)]
    def style_vertex(p):
        x,y,z=p
        u,v=abs(x),abs(y)
        if u<1.633:
            return p
        # A quadratic blend around the two bumper tangent directions.
        front=x>0
        b=.843 if front else .869
        k=.65 if front else .446
        q=.38 if front else .485
        cx=abs(end_x(2.16 if front else -2.16,b))
        dx,dy=u-cx,v-b
        t=((1-q)*dx-(1-k)*dy)/(1-k*q)
        # A larger rolling radius below the fixed headlamp seat.
        rad=.205+.086*ramp(.49,.398,z) if front else .221
        bevel=max(0,rad-abs(t))**2/(4*rad)*ramp(-.19,-.018,dx+dy)
        u-=(1-k)*bevel
        v-=(1-q)*bevel
        amount=ramp(1.633,2.031,u)
        if front:
            shift=ease(nose,z)[0]
            # Sweep each light and corner intake around the nose with
            # its underlying skin. Fade out before the wheel opening.
            corner = ramp(.423,.71,v)
            sweep = corner*(.68*min(1,(u-1.633)/.395)+.32*ramp(1.633,2.028,u))
            upper = ramp(.385,.575,z)
            u -= sweep*(.113+.081*upper)
            v += .064*corner*ramp(1.655,1.924,u)
            z += sweep*(.049+.025*upper)*ramp(.813,.678,z)
        else:
            # Carry the lower lamp crease up into the outside corners.
            rise=.043*ramp(.427,.892,v)*ramp(.53,.629,z)*ramp(.764,.673,z)
            shift=ease(bow,z-rise)[0]
            shift-=.045*ramp(.361,.252,v)*ramp(.353,.409,z)*ramp(.573,.529,z)
            shift+=.051*ramp(.321,.693,v)*ramp(.654,.508,z)*ramp(.185,.41,z)
            shift+=.009*ramp(.352,.589,v)*exp(-((z-.513-.046*v)/.062)**2)
            # One convex section from the bumper crown to the underside
            # of the lamp. Retain the plate recess and the side joint.
            roll=-.016+.06*(.67-z)-.12*(z-.67)**2
            blend=ramp(.365,.508,v)*ramp(.365,.47,z)*ramp(.674,.644,z)*ramp(.90,.80,v)
            shift=lerp(shift,roll,blend)
            # Carry the recessed plate surround upward with its rigid plate.
            # Lower the valance and both outlets together, blending into
            # the flank before the rear wheel opening.
            well = ramp(.32,.398,z)*ramp(.647,.55,z)*ramp(.49,.34,v)
            valance = ramp(.382,.281,z)
            # Tuck the lower corners inboard and lift the return towards
            # the rear arch. Carry the outer skin and trim together.
            tuck=amount*ramp(.637,.88,v)*ramp(.427,.177,z)
            v-=.048*tuck
            u-=.041*tuck
            z += amount*(plate_lift*well-.061*valance)+.057*tuck
        return ((u+amount*shift)*(1 if front else -1),v*(1 if y>=0 else -1),z)
    shell.vertices = [p if j in untouched else style_vertex(p) for j,p in enumerate(shell.vertices)]
    # Trim both overhangs, leaving the 2.47 m wheelbase and tyre
    # openings untouched. Include the rigid optics, plates and badges.
    shell.vertices=[(x-.035*ramp(1.66,2.12,abs(x))*(1 if x>0 else -1),y,z)
                    for x,y,z in shell.vertices]
    # Three public G29 models, scaled to this wheelbase, agree that the wing,
    # bonnet and deck stand 45-70 mm higher over the same wheel openings and
    # that the rear valance ends 80-190 mm higher (docs/z4-models.md). Raise
    # the sheet above the arches ahead of the scuttle and behind the hoops,
    # leaving the cockpit, screen, doors and mirrors where the owner's
    # driver's-eye photos put them, and lift the valance with its outlets.
    shell.vertices=[(x,y,z+shoulder_lift(x,z)) for x,y,z in shell.vertices]
    remap=shell.weld_skin(skin)
    # Fair only the welded sheet metal. Average the two opposite samples
    # on each grid line by chord length so the tightly spaced arch stations
    # cannot pull the surface sideways. Keep openings and shut edges fixed.
    sheet={remap[j] for a,b in skin for j in range(a,b)}
    around={j:{} for j in sheet}
    for face_indices in shell.faces:
        if face_indices[0] in sheet:
            for i,j in enumerate(face_indices):
                around[j][face_indices[i-1]]=face_indices[(i+1)%len(face_indices)]
    from mathutils.kdtree import KDTree
    border=[shell.vertices[remap[i]] for a,b in zip(borders[::2],borders[1::2]) for i in range(a,b,6)]
    pinned=KDTree(len(border))
    for i,p in enumerate(border):pinned.insert(p,i)
    pinned.balance()
    pairs={}
    for j,ring in around.items():
        x,y,z=shell.vertices[j]
        if len(ring)!=4 or set(ring)!=set(ring.values()) or abs(x)<.54:continue
        if pinned.find((x,y,z))[2]<.009:continue
        if x>0 and z>.65 and abs(y)<.68 and .7<x<1.85:continue
        if x<0 and z>.84 and abs(y)>.85:continue  # shoulder crease
        a=next(iter(ring))
        pairs[j]=((a,ring[ring[a]]),(ring[a],ring[ring[ring[a]]]))
    pts={j:Vector(shell.vertices[j]) for j in sheet}
    for iteration in range(16):
        delta={}
        for j,axes in pairs.items():
            p=pts[j]
            # Very narrow stations at the arch returns are already fair.
            if iteration>=4 and arch(p.x)<.39 and p.z<.72:continue
            shift=Vector()
            for a,b in axes:
                da,db=(pts[a]-p).length,(pts[b]-p).length
                if da+db>1e-6:
                    shift+=pts[a].lerp(pts[b],da/(da+db))-p
            # Limit total movement near optics and under the scuttle.
            budget=.002 if abs(p.x)<1.5 or p.z>.76 else .006
            moved=p+shift*.29-Vector(shell.vertices[j])
            if moved.length>budget:moved.length=budget
            delta[j]=Vector(shell.vertices[j])+moved-p
        for j,d in delta.items():pts[j]+=d
    for j in pairs:shell.vertices[j]=tuple(pts[j])
    # Compute the paint normals on the uncut skin. Interpolate them
    # across the new edges so a narrow seam cannot kink the reflections.
    mesh=bpy.data.meshes.new('Uncut')
    mesh.from_pydata(shell.vertices,[],[f for f in shell.faces if f[0] in sheet])
    mesh.update()
    # Smooth the reflected light across the welded skin.
    # Stop at hard folds and avoid averaging across the bonnet ridges.
    normals={i:mesh.vertices[i].normal.copy() for i in sheet}
    for _ in range(8):
        refined=normals.copy()
        for i,ring in around.items():
            x,y,z=pts[i]
            if abs(x)<.51 or len(ring)!=4:continue
            n=normals[i]
            total=2*n
            for j in ring:
                agreement=n.dot(normals[j])
                weight=ramp(.82,.99,agreement)
                if x<0 and z>.84 and abs(y)>.85:weight*=ramp(.965,.998,agreement)
                if x>0 and z>.66 and abs(y)<.68:
                    weight*=lerp(1,ramp(.005,.022,abs(pts[j].x-x)),ramp(.55,.88,x))
                total+=weight*normals[j]
            refined[i]=total.normalized()
        normals=refined
    # End patches have different station spacing. Blend by physical
    # distance across their common boundary, keeping the hood ribs sharp.
    surface=KDTree(len(sheet))
    for j,p in pts.items():surface.insert(p,j)
    surface.balance()
    refined=normals.copy()
    for j,p in pts.items():
        reach=ramp(1.5,1.76,abs(p.x))
        if p.x>0 and p.z>.65 and abs(p.y)<.68:
            reach=max(ramp(1.72,1.93,p.x),ramp(.87,.52,p.x))
        if not reach or len(around[j])!=4:continue
        radius=.076 if p.z<.7 else .052
        if p.x < -1.94:
            # Spread the return over the lower reflector into the crown.
            radius+=.119*ramp(.38,.54,abs(p.y))*ramp(.60,.50,p.z)*ramp(.305,.395,p.z)
        if p.x>1.68:
            radius+=.05*ramp(.62,.775,abs(p.y))*ramp(.586,.49,p.z)
        n=normals[j]
        total=n.copy()
        for _,k,distance in surface.find_range(p,radius):
            total+=normals[k]*(ramp(.85,.99,n.dot(normals[k]))*ramp(radius,0,distance))
        refined[j]=n.lerp(total.normalized(),.8*reach).normalized()
    normals=refined.copy()
    # The power folds taper out at the scuttle. Fair their reflected
    # tangent across the change in station spacing, leaving the seam fixed.
    for j,p in pts.items():
        # Carry it out over the wing to the A-pillar foot, where the bonnet's
        # rear edge reflected as a crumpled band (review z4-4, item 2).
        blend=ramp(.29,.49,p.x)*max(ramp(.82,.59,p.x)*ramp(.86,.704,abs(p.y)),
                                    ramp(1.05,.7,p.x)*ramp(.7,.8,abs(p.y))*ramp(.97,.9,abs(p.y)))
        if not blend or p.z<.78:continue
        total=Vector()
        for _,k,d in surface.find_range(p,.13):
            total+=refined[k]*(ramp(.13,0,d)*ramp(.93,.995,refined[k].dot(refined[j])))
        normals[j]=refined[j].lerp(total.normalized(),blend).normalized()
    bpy.data.meshes.remove(mesh)
    # Cut the bumper joints in the finished sheet. Project each local
    # patch onto its tangent plane and intersect the original triangles
    # with a 3.4 mm ribbon sampled at equal chord intervals.
    from mathutils.geometry import delaunay_2d_cdt, barycentric_transform, intersect_point_tri_2d
    def joint(axis,controls):
        along=Vector((0,0,1)).cross(axis)
        knots=[(0,*controls[0])]
        for a,b in zip(controls,controls[1:]):
            knots.append((knots[-1][0]+(Vector(a)-Vector(b)).length,*b))
        length=knots[-1][0]
        path=[Vector(ease(knots,t)) for t in line(0,length,round(length/.009))]
        rails=[[],[]]
        for i,p in enumerate(path):
            d=(path[min(i+1,len(path)-1)]-path[max(0,i-1)]).normalized()
            for rail,sign in zip(rails,(-1,1)):
                rail.append(p+Vector((-d.y,d.x))*(.0017*sign))
        def project(p):return Vector((along.dot(p),p.z))
        lo,hi=[Vector([fn(a) for a in zip(*path)]) for fn in (min,max)]
        candidates={j for j,p in pts.items() if axis.dot(p)>.65 and
                    lo.x-.08<along.dot(p)<hi.x+.08 and lo.y-.08<p.z<hi.y+.08}
        patches={}
        for i,f in enumerate(shell.faces):
            if f[0] in sheet and candidates.intersection(f) and all(j in sheet for j in f):
                # Reject the back of the rolled corner in this projection.
                if all((pts[a]-pts[f[0]]).cross(pts[b]-pts[f[0]]).normalized().dot(axis)>.38
                       for a,b in zip(f[1:],f[2:])):patches[i]=f
        ids=sorted({j for f in patches.values() for j in f})
        index={j:i for i,j in enumerate(ids)}
        xy=[project(pts[j]) for j in ids]
        triangles=[(index[f[0]],index[a],index[b]) for f in patches.values()
                   for a,b in zip(f[1:],f[2:])]
        xy+=rails[0]+rails[1][::-1]
        strip=list(range(len(ids),len(xy)))
        edges={(min(a,b),max(a,b)) for f in triangles for a,b in zip(f,f[1:]+f[:1])}
        uv,_,faces,orig,_,owners=delaunay_2d_cdt(xy,sorted(edges),[strip],0,.000005)
        bounds=[(min(xy[k].x for k in t),max(xy[k].x for k in t),t) for t in triangles]
        lookup={}
        def vertex(i,tri):
            if i in lookup:return lookup[i]
            if orig[i] and min(orig[i])<len(ids):return ids[min(orig[i])]
            def interpolate(values):
                return barycentric_transform(uv[i].to_3d(),*(xy[k].to_3d() for k in tri),
                                             *(values[ids[k]] for k in tri))
            j=lookup[i]=len(shell.vertices)
            shell.vertices.append(tuple(interpolate(pts)))
            normals[j]=interpolate(normals).normalized()
            return j
        # Leave untouched quads intact, particularly the narrow strips
        # where the rolled wheel opening meets the quarter.
        affected=set()
        pieces=[]
        parents=[i for i,f in patches.items() for _ in range(len(f)-2)]
        parent=dict(zip(triangles,parents))
        for face,sources in zip(faces,owners):
            center=sum((uv[i] for i in face),Vector((0,0)))/3
            tri=next((t for a,b,t in bounds if a<=center.x<=b and
                      intersect_point_tri_2d(center,*(xy[k] for k in t))),None)
            if tri is None:continue
            row=tuple(vertex(i,tri) for i in face)
            pieces.append((parent[tri],row,bool(sources)))
            if sources or any(j not in sheet for j in row):affected.add(parent[tri])
        for i in sorted(affected,reverse=True):
            for data in (shell.faces,shell.ids,shell.smooth):data.pop(i)
        # A projected patch can touch an existing triangular corner.
        # Keep that face once when the joint runs across its neighbour.
        retained={frozenset(f) for f in shell.faces if len(f)==3 and f[0] in sheet}
        for source,row,dark in pieces:
            if source in affected and frozenset(row) not in retained:
                retained.add(frozenset(row))
                shell.faces.append(row)
                shell.ids.append(shell.materials.index(gap if dark else paint))
                shell.smooth.append(True)
    for side in (-1,1):
        # In the side projection, horizontal distance runs opposite X on the left.
        for path in [[(1.74,.657),(1.724,.605),(1.686,.554),(1.595,.524),(1.557,.513)],
                     [(-1.969,.728),(-1.912,.651),(-1.843,.586),(-1.773,.569),(-1.49,.555)]]:
            joint(Vector((0,side,0)),[(-side*x,z+shoulder_lift(x,z)) for x,z in path])
        joint(Vector((-1,0,0)),[(-side*y,z+shoulder_lift(-2.12,z)) for y,z in
              [(.002,.55+plate_lift),(.268,.55+plate_lift),(.357,.554+plate_lift),
               (.412,.59),(.466,.674)]])
    body=shell.object('Body',root)
    mesh=body.data
    # Zero entries retain Blender's split normals for the other parts.
    mesh.normals_split_custom_set_from_vertices(
        [normals.get(i,(0,0,0)) for i in range(len(mesh.vertices))])
    # A scalar follows the optical surfaces through bumper shaping and welding.
    energy=body.data.attributes.new('_guide','FLOAT','POINT')
    for index,value in guide_energy.items():
        energy.data[remap[index]].value=value
    cabin.object('Interior',root)
    screen.object('Windshield',root)
    return root
