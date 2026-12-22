"""Original open roadster geometry, drawn parametrically from owner references.

Call build() in Blender. Local +X forward, +Y driver's side, +Z up, metres.
The four wheel meshes have axle-centred origins. Positive Y rotation rolls
the car forward. No images, text objects, context-sensitive operators or
external resources. Designed for Blender 2.92 and newer.
"""
from math import sin, cos, pi, exp, sqrt, atan2
import bpy
from mathutils import Vector
from roadster_parts import ROUNDEL_LETTERS, TAU, Part, crest, ease, finish, lerp, line, ramp

AXLES = (-1.205, 1.265)
RADIUS = .335
TRACK = .804


SHOULDER_LIFT = .035   # metres at the nose and tail, none through the cockpit
PLATE = (-2.094, .604)  # face and centre height of the rear plate


def shoulder_lift(x, z):
    """Vertical offset of the outer sheet (car-reference lane)."""
    a = SHOULDER_LIFT*(ramp(.5, 1.45, x) + ramp(-1.3, -1.75, x))
    return a*ramp(.56, .9, z)


# The tail, fitted to three owner photos at once (rear-dusk, rear-night and
# IMG_4490). Centre line: height, then distance behind the wheelbase centre
# under the boot lip and beside it.
TAIL = [(.15,2.075,2.075),(.24,2.095,2.095),(.32,2.122,2.122),(.40,2.143,2.143),
        (.47,2.152,2.152),(.54,2.146,2.146),(.61,2.127,2.127),(.68,2.107,2.107),
        (.74,2.093,2.092),(.80,2.078,2.078),(.845,2.063,2.064),(.875,2.060,2.054),
        (.893,2.074,2.046),(.907,2.102,2.036),(.922,2.112,2.022),(.94,2.106,2.010)]
# Height, squareness of the corner seen from above, and where it begins.
CORNER = [(.18,3.0,1.60),(.35,2.9,1.60),(.50,3.0,1.60),(.62,3.2,1.58),(.72,3.0,1.52),
          (.80,2.6,1.44),(.88,2.35,1.40),(.95,2.3,1.40)]


def tail_wrap(x, y):
    """Distance around the rear bumper from the centre line, from above."""
    if y <= .55:
        return y
    if x >= -1.78:
        return .90+x+1.78
    return .55+.35*atan2(y-.55, -1.78-x)/(pi/2)


# Lower edge of the painted bumper: around the corner, over the tailpipes.
SKIRT = [(0,.338),(.38,.338),(.47,.335),(.54,.330),(.64,.316),(.72,.280),(.80,.238),
         (.90,.214),(1.08,.200),(1.2,.190)]


def tail_form(p, half, crown):
    """Bend the drafted square tail to the measured plan and section."""
    x,y,z = p
    v = abs(y)
    # Undo the drafted sweep, so both faces meet at a square corner.
    u = x
    for _ in range(6):
        u = x-.133*ramp(-1.46,-2.16,u)*(v/.88)**3
    z += shoulder_lift(max(u,-1.99),z)
    n,start = ease(CORNER,z)
    k = max(0,(-u-start)/(2.16-start))
    if k <= 0:
        if u < -1.55 and z < .47:
            z = lerp(.198,.47,max(-.02,(z-.143)/.327))
        return x,y,z
    w = half(u,z)
    b = min(1.12,v/w)
    # The section follows the edge of the boot lid as it falls outboard.
    lip,plain = ease(TAIL,z if z < .80 else .80+(z-.80)*.118/max(.035,crown(b)-.80))
    end = lerp(lip,plain,ramp(.62,1.02,b))
    out = start+(end-start)*k*(max(0,1-b**n/2))**(1/n)
    full = half(-start,z)
    v = lerp(w,full,ramp(0,.3,k))*b*(max(0,1-min(1,k)**n/2))**(1/n)
    # The haunch falls away towards the lamps.
    z -= .052*ramp(1.36,1.86,out)*ramp(.36,.80,v)*ramp(.72,.90,z)
    if z < .47:
        low = ease(SKIRT,tail_wrap(-out,v))[0]
        z = lerp(low,.47,max(-.2,(z-.183)/.287))
    return -out,(v if y>=0 else -v),z


def wind(u,t):
    # Retain the cowl and mirror anchors. Roll the crown down faster
    # near the shoulders and sweep the jambs back around the occupants.
    edge=u*u
    bow=sin(pi*t)
    return (lerp(.621,-.061,t)-(.113-.024*t+.020*bow)*edge,
            (lerp(.74,.675,t)+.020*bow)*u,
            lerp(.879,1.26,t)+.017*bow-.023*edge-t*edge*(.029+.022*edge))

def windscreen(cabin, screen, glass, ink, gap, satin, paint, hoop_shell):
    """Roll hoops, wind blocker, glass, ceramic band and pillar caps.

    These join the cabin and windscreen meshes, so the node names stay as the
    game expects. Returns each side's outer and inner seal lines, which the
    cabin lining follows.
    """
    for s in (-1,1):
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
    # Wind blocker between the open-profile rollover bars.
    screen.grid(glass,[[(-1.129+.259*(z-.897),u,z) for u in (-.223,.223)]
                       for z in (.925,1.142)])
    for z in (.925,1.142):
        cabin.tube(ink,[(-1.129+.259*(z-.897),u,z) for u in (-.227,.227)],.009)
    # Laminated windscreen, black ceramic frit and moulded A-pillar caps.
    # Round the glass itself under the outer cap so no transparent
    # triangular tips project past the painted corners.
    stations=line(0,.87,20)+[.87+.13*sin(a) for a in line(0,pi/2,12)[1:]]
    def span(t):
        return 1-.15*(1-sqrt(max(0,1-(max(0,t-.87)/.13)**2)))
    screen.grid(glass,[[wind(u*span(t),t) for u in line(-1,1,48)] for t in stations],True)
    seals=[]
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
        seals.append((outer,inner))
    return seals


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
    valance = finish('RearValance', (.007,.008,.011), .38,.47)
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
        shell.grid(paint,rocker,side<0)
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
        shell.tube(gap,[top(lerp(-1.455+.144*joint**3,-1.80,t),
                            lerp(.735*joint,.95,t),side)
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
    shell.block(gap,(.19,0,.166),(3.66,1.28,.046))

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
        # Fictional plate with model lettering, never owner identifiers.
        pz = PLATE[1] if front<0 else .356
        start = len(shell.vertices)
        shell.block(ink,(X+front*(.028 if front<0 else .012),0,pz),(.02,.536,.127) if front<0 else (.049,.54,.128),radius=.005 if front<0 else .011)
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
            shell.vertices[j]=(x+(PLATE[0]-(X-.044) if front<0 else .004),y,z)
        untouched.update(range(start,len(shell.vertices)))
    # The badge sits on the finished hood tangent above the kidneys.
    badge_start=len(shell.vertices)
    crest(shell,(2.087,0,.673),.042,(.42,0,.91),(0,1,0),silver,ink,blue,white)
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
                for lo,hi in [(-.255,.255),(.265,TAU/5-.265)]:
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
                    x,y,z=ring(a,.056,d+h-.006)
                    return [(x+r*cos(t),y,z+r*sin(t)) for t in line(0,TAU,n)[:-1]]
                w.grid(alloy,[lug(.019,-.022,16),lug(.018,-.012,16),
                              lug(.016,-.010,16),lug(.014,-.011,16)],rev=s<0,loop=True)
                w.grid(ink,[lug(.014,-.011,16),lug(.013,-.022,16)],rev=s<0,loop=True)
                w.grid(satin,[lug(.010,-.022,6),lug(.010,-.015,6),
                              lug(.008,-.014,6)],rev=s<0,loop=True,smooth=False)
                w.emit(satin,lug(.008,-.014,6),[tuple(range(6))],reverse=s>0)
                for sign in (-1,1):
                    # Measured on IMG_4480 (rear wheel square on). Each pair
                    # straddles a bolt. The cast body leans outward to a ridge
                    # that ends in the point of the turned face at 141 mm; the
                    # face crosses to the outer flank by 190 mm and runs on as
                    # a narrow strip beside a deep pocket, into the lip.
                    # Axis, inner edge, turned face from-to, outer edge, face
                    # height, then drops to the inner and outer edges (mm).
                    profile=[(40,15,18,  19,  30, -18,  3,  6),
                             (56,16,20,  21,  34, -15.5,3.5,7),
                             (78,18,22,  23,  39, -12,  4,  7.5),
                             (108,21.5,24.5,25.5,46,-7, 4,  7.5),
                             (130,25,27, 27.8,50, -3,   4,  7),
                             (141,27,28.2,29,52,  -.5,  3.5,6),
                             (152,28,29.3,41,53.4,1.6,  4,  3),
                             (161,29,30.4,52.6,54.2,3.2,5,  1.2),
                             (167,29.6,31.6,53.6,55.2,4.4,6.5,1),
                             (178,30.4,39.5,54.6,56.2,6, 12, 1),
                             (190,31,47,  55.8,57.4,6.6,15, 1),
                             (222,32.4,50.4,59.4,61,6,  15, 1),
                             (253,34.5,54.6,63.6,65.2,4.2,8,1)]
                    def facet(section):
                        r,inner,land,cut,outer,h,dip,drop=section
                        def point(u,offset):
                            # Trim the wide outside corner to the curved lip.
                            radius=min(r,sqrt(259**2-u**2))
                            x,y,z=ring(a,radius*.001,d+(h+offset)*.001)
                            return (x-sign*u*.001*sin(a),y,z+sign*u*.001*cos(a))
                        # Keep the back clear of the fixed caliper.
                        floor=lerp(-14,-22-h,ramp(53,95,r))
                        return [point(inner-2,floor),point(inner,-dip),point(land,0),
                                point(cut,0),point(outer,-drop),point(outer+1,floor)]
                    rows=[facet(section) for section in profile]
                    for j in range(5):
                        band=[row[j:j+2] for row in rows]
                        if j==2:
                            w.grid(fold,band[5:],rev=sign==s,smooth=False)
                            band=band[:6]
                        w.grid(alloy,band,rev=sign==s,smooth=j in (0,4))
            lathe(alloy,[(.047,d-.023),(.045,d-.018),(.042,d-.017),
                         (.035,d-.017),(.032,d-.015)],40)
            lathe(satin,[(.036,d-.024),(.036,d-.017),(.034,d-.014),(.006,d-.014)],32)
            crest(w,ring(0,0,d-.012),.028,(0,s,0),(1,0,0),silver,ink,blue,white)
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
    hoop_shell=finish('RollCover',(.081,.086,.095),.54,.39)
    seals=windscreen(cabin,screen,glass,ink,gap,satin,paint,hoop_shell)
    # The interior lives in roadster_cabin.py. It meets the body at the belt
    # line (top at each station xs) and at the windscreen seals.
    import roadster_cabin
    roadster_cabin.build(cabin,root,top,xs,wind,seals,dict(
        gap=gap, ink=ink, satin=satin, iron=iron, rubber=rubber, metal=metal, trim=trim, leather=leather,
        silver=silver, blue=blue, white=white, red=red, violet=violet,
        pocket_light=pocket_light, amber=amber, led=led, tail=tail))

    # Pull every detail along with the bumper beneath it. A common continuous
    # deformation gives lamp lenses, lower vents and shut lines matching radii.
    nose = [(.1,-.045),(.15,-.015),(.204,-.012),(.322,-.003),(.438,.006),
            (.536,.008),(.588,-.003),(.632,-.021),(.67,-.044),(.705,-.064),
            (.735,-.079),(.87,-.107)]
    def half(x,z):
        w,c,h,b,sl=ease(stations,x)
        return side_y(x,z) if z<b else w
    brink=[(v,top(-2.16,v)[2]+SHOULDER_LIFT*ramp(.56,.9,top(-2.16,v)[2])) for v in line(0,1,40)]
    def crown(b):
        return ease(brink,min(b,1))[0]
    def style_vertex(p):
        x,y,z=p
        u,v=abs(x),abs(y)
        if x<-1.3:
            return tail_form(p,half,crown)
        if u<1.633:
            return p
        # A quadratic blend around the two bumper tangent directions.
        b,k,q=.843,.65,.38
        cx=abs(end_x(2.16,b))
        dx,dy=u-cx,v-b
        t=((1-q)*dx-(1-k)*dy)/(1-k*q)
        # A larger rolling radius below the fixed headlamp seat.
        rad=.205+.086*ramp(.49,.398,z)
        bevel=max(0,rad-abs(t))**2/(4*rad)*ramp(-.19,-.018,dx+dy)
        u-=(1-k)*bevel
        v-=(1-q)*bevel
        amount=ramp(1.633,2.031,u)
        shift=ease(nose,z)[0]
        # Sweep each light and corner intake around the nose with
        # its underlying skin. Fade out before the wheel opening.
        corner = ramp(.423,.71,v)
        sweep = corner*(.68*min(1,(u-1.633)/.395)+.32*ramp(1.633,2.028,u))
        upper = ramp(.385,.575,z)
        u -= sweep*(.113+.081*upper)
        v += .064*corner*ramp(1.655,1.924,u)
        z += sweep*(.049+.025*upper)*ramp(.813,.678,z)
        return (u+amount*shift,v*(1 if y>=0 else -1),z)
    shell.vertices = [p if j in untouched else style_vertex(p) for j,p in enumerate(shell.vertices)]
    # Trim both overhangs, leaving the 2.47 m wheelbase and tyre
    # openings untouched. Include the rigid optics, plates and badges.
    shell.vertices=[(x-.035*ramp(1.66,2.12,x),y,z)
                    for x,y,z in shell.vertices]
    # Three public G29 models, scaled to this wheelbase, agree that the wing,
    # bonnet and deck stand 45-70 mm higher over the same wheel openings and
    # that the rear valance ends 80-190 mm higher (docs/z4-models.md). Raise
    # the sheet above the arches ahead of the scuttle and behind the hoops,
    # leaving the cockpit, screen, doors and mirrors where the owner's
    # driver's-eye photos put them, and lift the valance with its outlets.
    shell.vertices=[(x,y,z+(shoulder_lift(x,z) if x>0 else 0)) for x,y,z in shell.vertices]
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
        if p.x<-1.75 and p.z<.80:
            # The two drafted faces meet around the corner here.
            radius+=.05*ramp(.55,.68,abs(p.y))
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
    # Rays from outside place every rear part on this uncut sheet.
    import roadster_tail
    from mathutils.bvhtree import BVHTree
    rear=[(f[0],a,b) for f in shell.faces if f[0] in sheet and max(pts[j].x for j in f)<-1.2
          for a,b in zip(f[1:],f[2:])]
    order=sorted({j for t in rear for j in t})
    slot={j:i for i,j in enumerate(order)}
    tree=BVHTree.FromPolygons([tuple(pts[j]) for j in order],[tuple(slot[j] for j in t) for t in rear])
    def on(u,z,d,side):
        if u<=.55:
            start,ray=Vector((-3,side*u,z)),Vector((1,0,0))
        elif u<.90:
            a=(u-.55)/.35*pi/2
            ray=Vector((cos(a),-side*sin(a),0))
            start=Vector((-1.78,side*.55,z))-ray*2
        else:
            start,ray=Vector((u-2.68,side*3,z)),Vector((0,-side,0))
        p,_,i,_=tree.ray_cast(start,ray)
        if p is None:raise ValueError(('nothing at',u,z))
        a,b,c=(pts[j] for j in rear[i])
        area=(b-a).cross(c-a)
        n=Vector()
        for j,q,r in zip(rear[i],(b,c,a),(c,a,b)):
            n+=normals[j]*max(0,(q-p).cross(r-p).dot(area))
        return p+n.normalized()*d
    # Cut the bumper joints in the finished sheet. Project each local
    # patch onto its tangent plane and intersect the original triangles
    # with a 3.4 mm ribbon sampled at equal chord intervals.
    from mathutils.geometry import delaunay_2d_cdt, barycentric_transform, intersect_point_tri_2d
    def joint(axis,controls):
        along=Vector((0,0,1)).cross(axis)
        controls=[(along.dot(Vector(p[:2]).to_3d()),p[2]) if len(p)==3 else p for p in controls]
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
        carve(axis,rails[0]+rails[1][::-1],gap)
    def carve(axis,loop,fill):
        # Cut an outline into the sheet, filled with a finish or left open.
        along=Vector((0,0,1)).cross(axis)
        # The triangulator takes the inside to be on the left of each edge.
        if sum(a.x*b.y-a.y*b.x for a,b in zip(loop,loop[1:]+loop[:1]))<0:loop=loop[::-1]
        def project(p):return Vector((along.dot(p),p.z))
        lo,hi=[Vector([fn(a) for a in zip(*loop)]) for fn in (min,max)]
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
        xy+=loop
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
                if dark and fill is None:continue
                shell.faces.append(row)
                shell.ids.append(shell.materials.index(fill if dark else paint))
                shell.smooth.append(True)
    for side in (-1,1):
        # In the side projection, horizontal distance runs opposite X on the left.
        for path in [[(1.74,.657),(1.724,.605),(1.686,.554),(1.595,.524),(1.557,.513)]]:
            joint(Vector((0,side,0)),[(-side*x,z+shoulder_lift(x,z)) for x,z in path])
        # Bumper to quarter panel, behind the wheel.
        joint(Vector((0,side,0)),[(-side*x,z) for x,z in
              [(-1.742,.782),(-1.66,.722),(-1.57,.664),(-1.47,.610)]])
        joint(Vector((-1,0,0)),[(-side*y,z) for y,z in [(.478,.728),(.489,.757)]])
    for name,axis,loop in roadster_tail.openings():
        along=Vector((0,0,1)).cross(axis)
        if name!='plate':
            loop=[(along.dot(on(u,z,0,name)),z) for u,z in loop]
        else:
            loop=[(along.y*u,z) for u,z in loop]
        carve(axis,[Vector(p) for p in loop],None)
    energies=roadster_tail.build(shell,on,dict(
        paint=paint,ink=ink,gap=gap,satin=satin,valance=valance,led=led,red=red,smoke=smoke,
        oxblood=oxblood,garnet=garnet,diffuser=diffuser,cover=cover,silver=silver,blue=blue,
        white=white,metal=metal,iron=iron,script=script),PLATE[0],SKIRT)
    body=shell.object('Body',root)
    mesh=body.data
    # Zero entries retain Blender's split normals for the other parts.
    mesh.normals_split_custom_set_from_vertices(
        [normals.get(i,(0,0,0)) for i in range(len(mesh.vertices))])
    # A scalar follows the optical surfaces through bumper shaping and welding.
    energy=body.data.attributes.new('_guide','FLOAT','POINT')
    for index,value in guide_energy.items():
        energy.data[remap[index]].value=value
    for index,value in energies.items():
        energy.data[index].value=value
    cabin.object('Interior',root)
    screen.object('Windshield',root)
    return root
