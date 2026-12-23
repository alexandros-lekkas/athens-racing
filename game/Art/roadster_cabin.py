"""The roadster's interior: footwell, seats, doors, console, fascia, instruments,
steering wheel, headliner and mirror. Called by roadster.build().

Local +X forward, +Y driver's side, +Z up, metres. Everything here joins the
`Interior` mesh, except the steering wheel and paddles, which are their own nodes.
"""
from math import asin, atan, cos, exp, pi, sin, sqrt
import bpy
from mathutils import Vector
from roadster_parts import ROUNDEL_LETTERS, TAU, Part, crest, ease, finish, lerp, line, ramp


# Shift paddles, in wheel millimetres: x to the driver's right, y up the
# wheel plane, d toward the driver (see wheel() in build). Public photos of
# the G-series M sport wheel (.reference/wheel/sources.md) show a slim dark
# blade that follows the inside of the rim behind each horizontal spoke,
# carried on a block on the back of the spoke, with a small mark near its
# upper tip: minus on the left, plus on the right.
PADDLE_RADIUS = (114, 145)       # inner and outer edge, 31 mm wide blade
PADDLE_ARC = (-.26, .31)         # radians from horizontal: lower end, upper tip
# The tip of the owner's blades (4472, 4512): the outer edge leans in, the top
# rises toward the hub and ends in a rounded inner corner.
PADDLE_TIP = [(141.2,31), (138.6,38), (134,45), (130.8,47.9), (127,49.6), (116.5,52.8),
              (113,52.8), (110.8,51), (109.8,47.6)]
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
        for a in line(a0, .2, 11):
            outline.append((r1*cos(a), r1*sin(a)))
        outline += PADDLE_TIP
        for a in line(a1, a0, 12):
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
        # The cut edge over the tip catches the light (4472).
        tip = [local(x+.45*u, y+.45*v, front-.3) for x, y, u, v in offsets[8:25]]
        part.tube(mark_mat, tip, .32, 4)
        # A small engraved mark below the tip, 6 mm across, 1 mm strokes.
        cx, cy = side*124, 38.5
        ex, ey = Vector((1, 0)), Vector((0, 1))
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


def build(cabin, root, top, xs, wind, seals, finishes):
    """Add the interior to the `cabin` part.

    top(x,v,side) is the body surface at station x, xs the body stations,
    wind(u,t) the windscreen surface and seals its outer and inner lines.
    """
    (gap, ink, satin, iron, rubber, metal, trim, leather, silver, blue, white, red, violet, pocket_light, amber,
     led, tail) = (
        finishes[n] for n in 'gap ink satin iron rubber metal trim leather silver blue white red violet pocket_light amber led tail'.split())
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
    dash_pad=finish('DashPad',(.012,.013,.016),0,.61)
    # The wheel's metal is a smoked satin, darker than the console's (4472).
    smoked=finish('WheelSatin',(.21,.205,.205),.86,.36)
    # Open interior tub, door caps and twin rollover hoops.
    cabin.block(gap,(-.395,0,.238),(1.5,1.405,.124))
    cabin.block(leather,(-1.044,0,.566),(.141,1.49,.528))
    for s in (-1,1):
        edge=[top(x,.765,s) for x in xs if -1.05<=x<=.512]
        # A padded roll from the slim window seal into the door card (4506).
        # Its front end sinks into the dash at the pillar foot.
        # A long fall, so it narrows into the corner with no blunt end.
        def sink(x):
            return .052*ramp(.0,.44,x)
        card=[[(v[0],lerp(v[1],s*.638,f),v[2]+dz-min(1,8*f)*sink(v[0])) for f,dz in
                             [(0,0),(.1,.0045),(.3,.006),(.55,.001),(.78,-.012),(.92,-.03),
                              (.985,-.052),(1,-.078)]]+[(v[0],s*.63,.255)] for v in edge]
        # Ahead of the shut line the matt end of the dash takes over.
        cut=next(k for k,row in enumerate(card) if row[0][0]>=.13)
        cabin.grid(leather,card[:cut+1],s>0)
        cabin.grid(dash_pad,card[cut:],s>0)
        cabin.tube(gap,card[cut][1:],.0013,5)
        edge_cut=card[cut][0][0]-.002
        cabin.tube(rubber,edge,.0062,7)
        # Window slot and its matt outer seal along the belt, so little paint
        # shows from the seat (4506).
        belt=[]
        for x in xs:
            if -1.0<=x<=.42:
                out=.052*ramp(-1.02,-.9,x)*ramp(.44,.34,x)
                belt.append([Vector(top(x,.765+k*out/.87,s))+Vector((0,0,dz)) for k,dz in
                             [(.08,.0008),(.24,.0008),(.27,.0045),(.4,.0062),(.88,.0052),(.97,.0026),(1.02,-.001)]])
        cabin.grid(gap,[row[:2] for row in belt],s<0)
        cabin.grid(liner,[row[1:] for row in belt],s<0)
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
        for x in line(-.97,.44,76):
            rise=.043*ramp(-.786,-.11,x)
            # Forward of the pull the pad melts into the door shoulder.
            end=1.25*ramp(-.06,.43,x)+ramp(-.777,-.948,x)
            seam=.79+rise+.02*ramp(-.12,.3,x)
            fold=.686+.049*ramp(-.742,-.302,x)-.019*ramp(-.31,-.032,x)
            pad.append([(x,s*(y+.035*end),z-.023*end-.8*sink(x)) for y,z in [
                (.663,.846+.6*rise-.012*ramp(-.02,.2,x)),(.636,seam+.023),(.622,seam+.01),
                (.619,seam+.006),(.619,seam-.006),(.618,fold+.008),
                (.62,fold+.002),(.627,fold-.003),(.641,fold-.005)]])
        cut=next(k for k,row in enumerate(pad) if row[0][0]>=edge_cut)
        cabin.grid(leather,pad[:cut+1],s>0)
        cabin.grid(dash_pad,pad[cut:],s>0)
        door_seam([(x,s*(abs(y)-.0007),z-.006) for x,y,z in
                   (row[3] for row in pad[9:75])])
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
        # Black sail panel at the pillar foot, with its small perforated
        # speaker (4506, 4512). It closes the corner in front of the mirror.
        sail=[(.165,.85),(.171,.915),(.183,.95),(.197,.958),(.215,.954),(.300,.912),
              (.392,.864),(.396,.85)]
        def sail_ring(k,d):
            return [(.262+k*(x-.262),s*(d-.10*(z-.85)),.893+k*(z-.893)) for x,z in sail]
        rings=[sail_ring(k,d) for k,d in [(1,.715),(1,.711),(.965,.706),(.74,.7055),(.71,.7085)]]
        for i,m in enumerate((ink,resin,resin,ink)):
            cabin.grid(m,rings[i:i+2],s<0,True)
        cabin.emit(gap,rings[-1],[tuple(range(len(sail)))],reverse=s>0)
        for i in range(1,17):
            z=.8615+.0051*i
            hits=[]
            for a,b in zip(rings[-1],rings[-1][1:]+rings[-1][:1]):
                if (a[2]>z)!=(b[2]>z):
                    hits.append(Vector(a).lerp(Vector(b),(z-a[2])/(b[2]-a[2])))
            if len(hits)==2:
                a,b=sorted(hits,key=lambda p:p.x)
                up,out=Vector((0,0,.0012)),Vector((0,-s*.0012,0))
                cabin.emit(iron,[a-up+out,b-up+out,b+up+out,a+up+out],[(0,1,2,3)],reverse=s<0)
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
    def binnacle(y):
        return .097*ramp(.16,.273,y)*ramp(.564,.451,y)
    fascia=[]
    for y in line(-.654,.654,74):
        edge=ramp(.475,.654,abs(y))
        hood=binnacle(y)
        fascia.append([(x+.037*edge,y,z+hood*f-.012*edge)
                       for x,z,f in [(.324,.81,0),(.176,.842,.15),(.078,.846,.53),
                                     (.008,.836,.91),(-.061,.821,1),(-.079,.814,1),
                                     (-.084,.804,1),(-.082,.782,0),(-.076,.765,0),
                                     (-.044,.748,0),(-.027,.682,0),(-.035,.651,0),
                                     (-.039,.57,0),(-.029,.538,0),(.038,.447,0),
                                     (.091,.425,0),(.262,.422,0)]])
    cabin.grid(dash_pad,fascia)
    def fascia_at(x,y):
        k=(y+.654)/1.308*74
        j=min(73,max(0,int(k)))
        def height(row):
            p,q=next((p,q) for p,q in zip(row,row[1:]) if q[0]<=x<=p[0])
            return lerp(p[2],q[2],(p[0]-x)/(p[0]-q[0]))
        return Vector((x,y,lerp(height(fascia[j]),height(fascia[j+1]),k-j)))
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
    _,draw_dial=display(.362,.8792,.190,.0717,.0125)
    def dial(m,path,r,d=0):
        scale=.190/.333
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
        # The driver's blade is the outer half of the cheek. Its twin is
        # swept from the centre screen's ledge, below.
        cabin.grid(alloy if side>0 else ink,[row[3:5] for row in cheek],side<0)
        cabin.grid(ink,[row[4:] for row in cheek],side<0)
        if side>0:
            cabin.tube(violet,[row[4] for row in cheek[2:]],.0016,6)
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
    outline=[(-173,-60.5),(191,-60.5),(196,-55.5),(196,-25),(155.5,45),(152,50.5),(147.5,55),(142,58.4),(135.5,60.2),(128,60.5),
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
    # One brushed blade drops beside the cluster, turns through a tight bend
    # and runs on under the glass as its ledge. The ambient line follows its
    # lower edge (4466, 4507). Stations: s, t, lift toward the eye, width.
    blade_path=[(-246,34,18,.3),(-241.5,8,17,.62),(-236,-11,15.5,.8),(-228.5,-28,13.5,.93),
                (-219,-43,11,1),(-208,-54.5,8,1),(-195,-62.5,4.5,1),(-180,-66.6,1.4,1),(-166,-67.4,0,1)]
    sweep=[ease([(i,*v) for i,v in enumerate(blade_path)],u) for u in line(0,len(blade_path)-1,40)]
    sweep+=[(s,-67.4,0,1) for s in (-60,60,203)]
    ledge=[]
    guide=[]
    for i,(s,h,lift,w) in enumerate(sweep):
        p,q=sweep[max(0,i-1)],sweep[min(len(sweep)-1,i+1)]
        ds,dt=q[0]-p[0],q[1]-p[1]
        size=sqrt(ds*ds+dt*dt)
        def across_blade(n,d):
            return pane(s-dt/size*n*w,h+ds/size*n*w,d+lift)
        ledge.append([across_blade(n,d) for n,d in [
            (6.6,-6),(4.6,-1.2),(4.1,1.4),(3.3,3.2),(2.1,4),(-3.4,4),(-4.4,3.4),(-5,1.6),(-6.5,-8)]])
        guide.append(across_blade(-5.5,2.6))
    cabin.grid(alloy,ledge,True)
    cabin.emit(ink,ledge[-1],[tuple(range(8,-1,-1))])
    cabin.tube(violet,guide,.0011,6,axis=tuple(facing))
    # The dash pad closes over the glass: its face meets each edge, rolls
    # over a straight top and falls away to the passenger, wrapping the cut
    # corner, then sinks into the fascia below the driver's sightline.
    envelope=[(-177.4,-55.5),(-164.5,56.5),(-160,60.5),(128,60.5),(135.5,60.2),(142,58.4),(147.5,55),(152,50.5),(155.5,45),(196,-25),(196,-55.5)]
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
    for s in [-240,-232,-225,-218,-211,-204,-198,-192,-183,-177.4,-171,-164.5,-160,-130,-90,-50,-10,30,70,
              110,128,135.5,142,147.5,152,155.5,165,175,186,196,196.6,206,218,230,242,255]:
        tl=glass_top(s)
        top=61.5-125*ramp(168,252,s)
        top=lerp(26,top,ramp(-238,-184,s))
        top=max(top,tl+1.6)
        # Past the glass the pad face steps back into the fascia.
        back=-52*ramp(196,255,s)
        row=[pane(s,tl-3,back-6),pane(s,tl+.6,back-.9)]
        row+=[pane(s,lerp(tl+.6,top,f),back-1.1) for f in (.34,.68,1)]
        row+=[pane(s,top+2.2,back-2.6),pane(s,top+3.4,back-6.5)]
        rx,_,rz=row[-1]
        for u in (.12,.26,.42,.58,.74,.88,1):
            x=lerp(rx,.215,u)
            z=fascia_z(x)-.006*u+(rz-fascia_z(rx))*(1-u**2.4)
            # Beside the cluster the crown sinks into the binnacle's flank.
            row.append((x,-.001*s,lerp(fascia_at(max(x,-.06),-.001*s).z-.004,z,ramp(-238,-184,s))))
        hood.append(row)
    # The band round the glass is the same smooth black, so screen and housing
    # read as one piece (4465); the leather starts over its edge.
    cabin.grid(resin,[row[:6] for row in hood])
    cabin.grid(dash_pad,[row[5:] for row in hood])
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
        # The lip widens into an angular silver end on the outer side (4467).
        def outlet(x,w,h,end=0):
            return [(x,side*(.095+.85*w*(u-end*(u>.05))),.758+.77*h*v) for u,v in [
                (-.065,-.026),(.047,-.026),(.053,-.025),(.057,-.022),
                (.073,.012),(.074,.017),(.072,.022),(.067,.025),
                (.06,.026),(-.065,.026),(-.07,.024),(-.073,.019),
                (-.073,-.019),(-.07,-.024)]]
        lips=[outlet(*section) for section in [
            (-.118,1.02,1.05),(-.129,1,1),(-.131,.992,.965),
            (-.131,.965,.905,.009),(-.128,.95,.865,.0105),(-.12,.94,.85,.011)]]
        for j,m in enumerate((resin,iron,alloy,alloy,satin)):
            cabin.grid(m,lips[j:j+2],side<0,True)
        cabin.emit(gap,lips[-1],[tuple(range(len(lips[-1])))],reverse=side>0)
        # One slim blade across a black throat, a black tab with a silver chip
        # and a knurled wheel with a dashed orange scale beside it.
        cabin.block(satin,(-.125,side*.0955,.7585),(.009,.099,.0018),.21)
        cabin.block(ink,(-.131,side*.1,.756),(.015,.03,.012),radius=.004)
        cabin.block(alloy,(-.1385,side*.1,.7545),(.003,.022,.0036),.32,.001)
        cabin.block(metal,(-.128,side*.0432,.758),(.014,.0072,.028),radius=.003)
        for j in range(8):
            cabin.block(iron,(-.1352,side*.0432,.7475+.003*j),(.0012,.0058,.001))
        cabin.block(ink,(-.128,side*.0372,.758),(.013,.0048,.028),radius=.002)
        for j in range(5):
            cabin.block(amber,(-.1348,side*.0372,.7488+.0046*j),(.0006,.0011,.003))
    # Hazard and central locking keys centred between the outlets.
    for y in (-.0145,.0145):
        cabin.block(ink,(-.1195,y,.7715),(.012,.026,.013),radius=.0015)
    cabin.tube(tail,[(-.126,y,z) for y,z in [(.0099,.7675),(.0145,.7755),(.0191,.7675)]],.0011,6,True,(1,0,0))
    status=finish('SafetyRing',(.32,.91,.018),0,.34,light=1.25)
    cabin.tube(status,[(-.126,-.0145+.0045*cos(t),.7715+.0045*sin(t)) for t in
                       line(0,TAU,20)[:-1]],.001,6,True,(1,0,0))
    cabin.block(amber,(-.126,-.0145,.7715),(.001,.0028,.0048))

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
    cabin.block(ink,(-.1195,0,.744),(.012,.063,.034),radius=.0015)
    keys['0']='147896321'
    for side in (-1,1):
        text_key(.019*side,.748,'20',.1261,1.35)
        mark(.019*side-.007,.751,[(1,0),(0,1),(-1,0),(0,-1),(1,0)],.1261,.52)
        for i in range(4):
            y=side*(.012+i*.003)
            mark(y,.736,[(0,0),(0,i+1)],.1261,1.6)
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
    # Stalks behind the rim: an arm that widens into a flat matt pad, with
    # printed legends (4472). They stay put while the wheel turns.
    def printed(x,y,path,size=1.,mat=white,width=.42):
        for (a,b),(c,d) in zip(path,path[1:]):
            a,b,c,d=x+a*size,y+b*size,x+c*size,y+d*size
            k=width*.5/sqrt((c-a)**2+(d-b)**2)
            u,v=(c-a)*k,(d-b)*k
            cabin.emit(mat,[wheel(p,q,-39.8) for p,q in
                       ((a-u+v,b-v-u),(c+u+v,d+v-u),(c+u-v,d+v+u),(a-u-v,b-v+u))],[(0,1,2,3)])
    # Their inner ends stay below the corners of the instrument display.
    pads=((1,[(58,2),(100,20),(120,25),(150,30),(163,34),(165,48),(161,62),(150,69),(130,71),(118,66),(110,55),(100,41),(82,29),(58,17)]),
          (-1,[(58,2),(100,18),(120,22),(150,24),(163,27),(165,44),(163,60),(155,65),(128,65),(116,62),(108,53),(100,40),(82,28),(58,17)]))
    for side,shape in pads:
        cabin.tube(satin,[(-.121,.362-side*.02,.771),wheel(side*40,4,-50),wheel(side*62,10,-46)],[.011,.0085,.005],9)
        cx,cy=112,40
        rings=[[wheel(side*lerp(cx,x,k),lerp(cy,y,k),d) for x,y in shape]
               for d,k in ((-49,.97),(-43,1),(-41,.985),(-40,.95))]
        cabin.grid(dash_pad,rings,side<0,True)
        cabin.emit(dash_pad,rings[-1],[tuple(range(len(shape)))],reverse=side<0)
    # Automatic wipers: a green lamp and AUTO. Trip computer: an arrow and BC.
    printed(117.6,61,[(-1.1,0),(1.1,0)],mat=status,width=.7)
    for x,runs in ((122.5,[[(0,0),(1.2,3.8),(2.4,0)],[(.45,1.3),(1.95,1.3)]]),
                   (126.3,[[(0,3.8),(0,.8),(.6,0),(1.7,0),(2.3,.8),(2.3,3.8)]]),
                   (129.8,[[(0,3.8),(2.4,3.8)],[(1.2,3.8),(1.2,0)]]),
                   (133.4,[[(.7,0),(0,.9),(0,2.9),(.7,3.8),(1.7,3.8),(2.4,2.9),(2.4,.9),(1.7,0),(.7,0)]])):
        for run in runs:printed(x,59.1,run)
    printed(-136,56,[(-1.7,-1.9),(-1.7,1.9),(1.5,0),(-1.7,-1.9)])
    for x,runs in ((-131.8,[[(0,0),(0,3.8),(1.7,3.8),(2.3,3.1),(2.3,2.6),(1.7,2),(2.4,1.3),(2.4,.7),(1.7,0),(0,0)],[(0,2),(1.7,2)]]),
                   (-127.8,[[(2.4,3.1),(1.7,3.8),(.7,3.8),(0,2.9),(0,.9),(.7,0),(1.7,0),(2.4,.7)]])):
        for run in runs:printed(x,54.1,run)
    # Public photos of the G20/G29 M wheel (.reference/wheel/sources.md),
    # scaled to its 380 mm rim: a 37 mm section at 9 and 3, slightly
    # flattened front and back, swelling into thumb rests about 21 degrees
    # above both spokes whose inner edge bulges 12 mm into the opening.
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
    # A herringbone of grey thread closes it, 7 mm wide (4472, 4500).
    for a in line(0,TAU,220)[:-1]:
        for side in (-1,1):
            steer.tube(iron,[rim(a+d,seam_phi+side*q,.05) for d,q in ((0,.02),(.013,.12))],.00028,3)

    # Gloss-black switch caps and a dim legend finish of their own, so the
    # wheel reads as fine print: dim white by day, soft red-orange at night.
    key_satin=finish('KeySatin',(.006,.0065,.0075),0,.24,coat=.5)
    legend_ink=finish('WheelKey',(.9,.075,.02),0,.5,light=1.1)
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
    # vertical flanks and a narrower chin, 140 mm across and 137 mm tall,
    # its top 67 mm above the badge. Ease it back to a circle round the badge.
    def shield(t):
        x,y=cos(t),sin(t)
        sy=(1 if y>=0 else -1)*abs(y)**.78
        w=(70+5*sy-7*sy*sy) if y>0 else 70+15*sy
        return (w*(1 if x>=0 else -1)*abs(x)**.72,(67 if y>0 else 70)*sy)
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
    # Domed leather with a tight rolled edge, falling into a dish round the
    # badge (4472).
    profile=[(70.6,1,19.5),(70.6,1,24.2),(70,1,26.6),(68.6,1,28.4),(66.6,1,29.3),(62,1,30.6),
             (54,1,32.3),(45,.85,33.7),(35,.5,34.4),(30,.15,34),(26.9,0,32.7),(24.9,0,30.7),
             (23.8,0,29.7),(21.6,0,29.5)]
    steer.grid(leather,[[wheel(x,y,d) for x,y in pad(r,b)] for r,b,d in profile],True,True)
    # The fold a few millimetres in, then a fine double row of dark thread.
    steer.tube(gap,[wheel(x,y,29.35) for x,y in pad(66.8)],.00055,5,True,axis=normal)
    for radius,depth in ((63.6,30.18),(60.8,30.92)):
        seam=[wheel(x,y,depth) for x,y in pad(radius)]
        steer.tube(gap,seam,.00042,4,True,axis=normal)
        for a,b in zip(seam,seam[1:]+seam[:1]):
            across=normal.cross(b-a).normalized()*.00024
            for q in range(4):
                p0,p1=(a.lerp(b,(q+f)/4)+normal*.0005 for f in (.2,.75))
                steer.emit(iron,[p0-across,p1-across,p1+across,p0+across],[(0,1,2,3)])
    # Moulded horn symbols either side of the badge, near the edge.
    for side in (-1,1):
        horn=[(-3,-1.3),(.2,-.6),(2.6,-2.6),(2.6,2.6),(.2,.6),(-3,1.3)]
        steer.tube(gap,[wheel(side*(52+u),9+v,32.75) for u,v in horn],.00035,4,True,axis=normal)
    # The badge sits in the dish: a hairline ring, a broad gloss-black band
    # with slim foil letters, and the enamel in the middle.
    def disc(r,d,t):
        return wheel(-r*cos(t),r*sin(t),d)
    turn=line(0,TAU,48)[:-1]
    steer.grid(ink,[[disc(q,d,-t) for t in turn] for q,d in ((22.1,29.4),(22.1,31),(21.6,31.5),(13.5,31.5))],True,True)
    steer.tube(smoked,[disc(21.85,31.35,t) for t in turn],.00042,4,True,axis=normal)
    steer.tube(smoked,[disc(13.5,31.55,t) for t in turn],.0003,4,True,axis=normal)
    for k in range(4):
        steer.emit(white if k%2 else blue,[wheel(0,0,31.6)]+[disc(13.5,31.6,t) for t in line(k*pi/2,(k+1)*pi/2,13)],
                   [tuple(range(15))],reverse=True)
    for angle,path in ROUNDEL_LETTERS:
        steer.tube(silver,[wheel((17.65+.47*v)*sin(angle)+.54*u*cos(angle),
                                (17.65+.47*v)*cos(angle)-.54*u*sin(angle),31.55)
                           for u,v in path],.00045,4,axis=normal)

    def grown(x,y):
        k=1 if x>0 else -1
        return k*(81+1.12*(abs(x)-81)),-12+1.09*(y+12)
    # Horizontal spokes: a broad satin-aluminium frame round a gloss-black
    # switch bank, its top edge nearly level, widest at the outer end where
    # it turns up into the rim. Bank coordinates go through switch_point.
    frame=[(73,-41),(104,-41),(126,-39.5),(140,-38),(150,-34.5),(156,-26),(160,-12),
           (160,6),(157,16),(150,20.5),(128,18.5),(100,18.3),(85,18.3),(78.5,15)]
    # The satin face is one piece with the band over the cover: from the switch
    # bank its top edge climbs in a hollow curve and runs into the band (4472).
    face=[(72,-41)]+frame[1:9]+[(149,20.8),(119,24.5),(97.5,31),(82.5,40),(68,51),(69.5,31),(75,8)]
    # One gloss panel per side with a round outer end, filling the spoke but
    # for a slim satin frame. Its points pair up with those of the face.
    bank=[(81,-38.2),(104,-36.7),(120,-35),(131,-33.2),(138.8,-29.6),(144.6,-22.5),(146.9,-13),
          (146.4,-2),(142.2,5.4),(134,9.6),(122,11.8),(110,13.3),(100,14.1),(93,14.4),(89.5,13.6),(87,11)]
    def rounded(path):
        # Ease the outer end through extra points halfway along each edge.
        out=[]
        for i,(x,y) in enumerate(path):
            out.append((x,y))
            if 1<i<9:
                (a,b),(c,d),(e,f)=path[i-1],path[i+1],path[i+2]
                out.append(((9*(x+c)-a-e)/16,(9*(y+d)-b-f)/16))
        return out
    face,bank=rounded(face),rounded(bank)
    def climb(y):
        return .12*max(0,y-20)
    for side in (-1,1):
        def mirror(outline):
            return [(side*x,y) for x,y in outline[::side]]
        # The shift paddles are separate objects (see paddles() below).
        # Their fixed mount blocks stay on the wheel, behind the spoke.
        wheel_panel(ink,mirror(PADDLE_MOUNT),PADDLE_BACK+PADDLE_THICK,-9.5,1)
        # Black spoke body; the brushed band rises out of its face.
        wheel_panel(leather,mirror(frame),-10,30,3,.105)
        # Roll the brushed surround down into a recessed switch bank.
        # Corresponding points follow the thumb arc on both boundaries.
        bezel=[]
        for t,d in ((0,8),(.0,29),(.04,31.3),(.16,32.5),(.38,33.9),(.78,34.5),(.96,34),(1,32)):
            ring=[]
            for (x,y),(u,v) in zip(mirror(face),mirror(bank)):
                x+=t*(u-x)
                y+=t*(v-y)
                ring.append(switch_point(x,y,d-.105*abs(x)-climb(y)))
            bezel.append(ring)
        steer.grid(smoked,bezel,True,True)
        wheel_panel(gap,mirror(bank),29,34,.6,.105)
        middle=(114,-11)
        wheel_panel(key_satin,mirror([(lerp(x,middle[0],.012),lerp(y,middle[1],.018)) for x,y in bank]),33,36.3,.8,.105)
        # Hairline shut lines between the keys.
        for (a,b),(c,d) in (((83.6,-18.3),(145,-18.3)),((87.2,-3),(145.2,-3)),((113.7,-3),(113.7,12)),
                            ((101,-18.3),(101,-3)),((121.6,-18.3),(121.6,-3)),((101.8,-36),(101.8,-18.3)),
                            ((121.8,-34),(121.8,-18.3))):
            length=sqrt((c-a)**2+(d-b)**2)
            u,v=.34*(d-b)/length,.34*(c-a)/length
            steer.emit(iron,[switch_point(side*x,y,36.38-.105*x) for x,y in
                            ((a-u,b+v),(a+u,b-v),(c+u,d-v),(c-u,d+v))],[(0,1,2,3)],reverse=side<0)
        wheel_panel(satin,mirror([grown(x,y) for x,y in ((99,-16),(117,-16),(117,-6),(99,-6))]),35,39,1,.105)
        for i in range(7):
            x=side*(102+2*i)
            steer.tube(iron,[switch_point(*grown(x,y),39-.105*abs(grown(x,y)[0])) for y in (-15,-7)],.00044,4)
    # Both frames run up the cover's flanks and meet as a slim band over its
    # top (4472, 4508).
    band=[]
    for t in line(.17,pi-.17,48):
        x,y=shield(t)
        (x0,y0),(x1,y1)=shield(t-.02),shield(t+.02)
        size=sqrt((x1-x0)**2+(y1-y0)**2)
        nx,ny=(y1-y0)/size,-(x1-x0)/size
        w=3+8*(1-ramp(6,62,y))
        # Both ends dive under the spoke faces.
        sink=8*(1-ramp(.17,.3,min(t,pi-t)))
        band.append([wheel(x+nx*(1.4+f*w),y+ny*(1.4+f*w),max(-4,d-sink)) for f,d in
                     [(0,-4),(0,20.5),(.1,22.4),(.3,23.2),(.75,22.6),(.95,21),(1,18.5),(1,-4)]])
    steer.grid(smoked,band,True)
    # Lower spoke: a satin-aluminium face with a centre crease, 44 mm wide
    # under the cover narrowing to 30 mm at the rim, on the black carrier.
    def blade(y):
        return lerp(22,15,ramp(-76,-158,y))
    outline=[(blade(y),y) for y in (-158,-120,-90,-73)]+[(19,-70),(-19,-70)]+\
            [(-blade(y),y) for y in (-73,-90,-120,-158)]
    wheel_panel(smoked,outline,6,17.8,1.2,point=wheel)
    ys=line(-155.5,-72.5,9)
    crease=[[wheel(f*(blade(y)-1.2),y,d) for f,d in ((-1,17.75),(0,21),(1,17.75))] for y in ys]
    steer.grid(smoked,crease,True,False)
    steer.emit(smoked,[*crease[0],*crease[-1]],[(0,1,2),(5,4,3)],reverse=True)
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
    # Real-size legends (4472): 3.9 mm capitals and 7 mm pictograms, each
    # stroke one continuous 0.46 mm ribbon with mitred joins and square caps.
    def glow(x,y,points,width=.46,size=1.35):
        def face(u,v):
            if y>-60:u,v=grown(u,v)
            return switch_point(u,v,22.8 if y<-60 else 36.42-.105*abs(u))
        pts=[(x+size*u,y+size*v) for u,v in points]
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
    def label(x,y,text,cap=3.9):
        gap=.24
        width=sum(glyphs[ch][0] for ch in text)+gap*(len(text)-1)
        pen=-width/2
        for ch in text:
            advance,strokes=glyphs[ch]
            for run in strokes:
                glow(x,y,[((pen+u)*cap,(v-.5)*cap) for u,v in run],size=1)
            pen+=advance+gap
    # Driving assistance on the left spoke.
    label(-121.2,2.9,'RESUME')
    label(-99.4,2.9,'CANCEL')
    label(-127,-23.8,'SET')
    # Distance: a small car over three receding bars, 5 mm overall.
    glow(-108.5,-24.6,[(-2.3,.7),(-2.3,1.5),(-1.6,1.7),(-1.1,2.5),(1.1,2.5),(1.6,1.7),(2.3,1.5),(2.3,.7),(-2.3,.7)])
    for i,w in enumerate((2.4,1.8,1.2)):
        glow(-108.5,-24.6,[(-w,-.4-1.05*i),(w,-.4-1.05*i)])
    # Speed limiter: a dial arc and needle beside LIM.
    glow(-95.4,-25.9,arc(0,0,1.8,1.8,200*deg,-20*deg,12))
    glow(-95.4,-25.9,[(0,0),(1.15,.95)])
    label(-89.3,-26.4,'LIM',3.3)
    # Cruise speed + over - beside the roller.
    glow(-89.3,-7.4,[(-1.2,0),(1.2,0)],size=1)
    glow(-89.3,-7.4,[(0,-1.2),(0,1.2)],size=1)
    glow(-134.2,-7.6,[(-1.1,0),(1.1,0)])
    # Distance to the car ahead, less on the left and more on the right.
    for x in (-126.5,-94):
        for i,w in enumerate((2.6,2,1.4)):
            glow(x,-12.2,[(-w,1.7*i),(w,1.7*i)],.62)
    # Media and voice on the right spoke: - and + volume, previous and
    # next either side of the roller, then phone, list and voice.
    glow(99,2.9,[(-2.3,0),(2.3,0)])
    glow(121,2.9,[(-2.3,0),(2.3,0)])
    glow(121,2.9,[(0,-2.3),(0,2.3)])
    for sign,x in ((-1,92.2),(1,127.2)):
        glow(x,-10.5,[(-1.1*sign,1.6),(1.1*sign,0),(-1.1*sign,-1.6),(-1.1*sign,1.6)])
    glow(91,-25.6,arc(1.1,1.1,3.1,3.1,178*deg,272*deg,12),.9)
    for a,b in (((-1.9,1.1),(-1.05,1.75)),((1.1,-1.9),(1.75,-1.05))):
        glow(91,-25.6,[a,b],1.5)
    for i in range(3):
        glow(108.5,-24.8,[(-2.5,1.5-1.5*i),(-1.9,1.5-1.5*i)])
        glow(108.5,-24.8,[(-1.1,1.5-1.5*i),(2.5,1.5-1.5*i)])
    glow(127,-23.4,arc(0,1.35,.8,.8,0,pi,7)+arc(0,-.1,.8,.8,pi,TAU,7)+[(.8,1.35)])
    glow(127,-23.4,arc(0,-.1,1.55,1.55,pi,TAU,10))
    glow(127,-23.4,[(0,-1.65),(0,-2.5)])
    glow(127,-23.4,[(-.9,-2.5),(.9,-2.5)])
    # Heated rim key on the lower spoke.
    glow(0,-84,[(2.8*cos(t),2.8*sin(t)) for t in line(0,TAU,20)],.5)
    for x in (-1.3,0,1.3):
        glow(x,-84,[(0,-1.6),(-.4,-.4),(.4,.8),(0,1.9)],.42)
    steering=steer.object('Steering',root,hub)
    paddles(steering,hub,normal,up,satin,metal)
    # Follow the curved screen foot. A double seam runs along the near
    # side and a perforated tweeter is inset on the passenger side.
    def dash(u,t):
        return Vector((.418,u*.674,.847)).lerp(Vector(wind(u,0)),t)
    cabin.grid(dash_pad,[[(.183,u*.639,.81),dash(u,0),dash(u,1)]
                    for u in line(-1,1,48)],True)
    # Flat thread faces here replace hundreds of subpixel capped tubes.
    for side in (-1,1):
        for t in (.36,.394):
            stitches([dash(side*u,t) for u in line(.05,.9,40)],(0,0,1))
    # Centre speaker sits on the sloping screen hood. Follow the actual
    # mesh triangles with narrow ribs across the crown.
    def grille(x,y):
        a,b=next((a,b) for a,b in zip(hood,hood[1:]) if a[-1][1]>=y>=b[-1][1])
        def sample(row):
            p,q=next((p,q) for p,q in zip(row[6:],row[7:]) if p[0]<=x<=q[0])
            return lerp(p[2],q[2],(x-p[0])/(q[0]-p[0]))
        return Vector((x,y,lerp(sample(a),sample(b),(y-a[-1][1])/(b[-1][1]-a[-1][1]))+.0016))
    # A wide lens of ribs running fore and aft, so the black gaps between them
    # show from the seat, ending in a point beside the binnacle (4512).
    mesh=[]
    for y in line(-.135,.165,52):
        t=(1-min(1,-y/.135)**2.6)**(1/2.6) if y<0 else max(0,1-y/.165)**.8
        half=max(.0008,.0677*t)
        row=[grille(.024+half*k,max(-.135,min(.165,y+.10*half*k))) for k in (-1,-.5,0,.5,1)]
        mesh.append(row)
        if half>.004:
            cabin.tube(dash_pad,[p+Vector((0,0,.0008)) for p in row],.0014,4)
    cabin.grid(gap,mesh,False)
    rim_line=[row[0] for row in mesh]+[row[-1] for row in reversed(mesh)]
    cabin.tube(liner,rim_line,.0019,5,True)

    for s,(outer,inner) in zip((-1,1),seals):
        # Soft interior shell over the painted pillar. Follow the glass
        # border around the bend and roll back under the header seal.
        lining=[]
        for i in range(27,len(inner)):
            a,b=Vector(outer[i]),Vector(inner[i])
            lining.append([a.lerp(b,t)+Vector((dx,0,dz)) for t,dx,dz in [
                (0,-.018,-.012),(.02,-.037,-.024),(.28,-.04,-.032),
                (.65,-.029,-.029),(.9,-.015,-.017),(1,0,0)]])
        cabin.grid(liner,lining,s<0)
        # Stowed visors, with a radiused lower return and a narrow reveal.
        visor=[]
        for u in line(.216,.248,7)[:-1]+line(.248,.75,11)+line(.75,.794,7)[1:]:
            # Shrink the section to a soft round end instead of a cut one.
            e=min(1,(u-.216)/.032,(.794-u)/.044)
            f=max(.06,sqrt(max(0,1-(1-e)**2)))
            visor.append([Vector(wind(s*u,.965))+Vector((lerp(-.02,dx,f),0,lerp(-.02,dz,f)))
                          for dx,dz in [(-.06,-.014),(-.066,-.023),(-.064,-.030),
                                        (-.054,-.034),(.013,-.030),(.022,-.025),(.006,-.016)]])
        cabin.grid(liner,visor,s>0,True)
        for row,reverse in [(visor[0],s<0),(visor[-1],s>0)]:
            cabin.emit(liner,row,[tuple(range(len(row)))],reverse=reverse)
        cabin.tube(gap,[r[2] for r in visor],.0016,5)
    # Sensor cover: one soft pebble between the visors.
    cover=[]
    for u in line(-1,1,24):
        f=max(.04,(1-abs(u)**5)**.36)
        ring=[]
        for a in line(0,TAU,28)[:-1]:
            p=.047*f*(1 if cos(a)>=0 else -1)*abs(cos(a))**.55
            q=.023*f*(1 if sin(a)>=0 else -1)*abs(sin(a))**.55
            ring.append((-.076+p*cos(.16)+q*sin(.16),.149*u,1.224-p*sin(.16)+q*cos(.16)))
        cover.append(ring)
    cabin.grid(liner,cover,False,True)
    for ring,rev in ((cover[0],False),(cover[-1],True)):
        cabin.emit(liner,ring,[tuple(range(28))],reverse=rev)
    cabin.block(resin,(-.093,0,1.206),(.061,.178,.020),.16,.008)
    for side in (-1,1):
        cabin.block(satin,(-.112,side*.058,1.198),(.021,.03,.01),.24,.003)
    # Matt trim in front of the painted scuttle lip, which mirrors the sky.
    cabin.tube(liner,[Vector(wind(u,0))+Vector((-.018,0,-.004)) for u in line(-1,1,48)],.032,12)
    # The pad turns up to meet it, over the painted edge.
    cabin.grid(dash_pad,[[Vector(wind(u,0))+Vector((dx,0,dz)) for dx,dz in
                          [(-.122,-.02),(-.12,.001),(-.113,.012),(-.083,.018),(-.055,.023),(-.02,.026)]]
                         for u in line(-1,1,48)],True)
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
