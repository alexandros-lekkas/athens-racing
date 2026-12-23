"""The car's face below the bonnet: kidneys, intakes, corner ducts, splitter.

Every part is placed on the finished body sheet, in car coordinates. A point
is given by its distance around the bumper from the centre line (see
roadster.nose_wrap), its height and its lift off the paint. Outlines were
read off three of the owner's photos (IMG_4475, IMG_1387, IMG_1412) by casting
them onto this same sheet; the three agree within about a centimetre.
"""
from math import cos, pi, sin
from mathutils import Vector
from roadster_parts import TAU, ease, lerp, line, ramp
from roadster_tail import resample, rounded
import roadster_lamp

KIDNEY = [(.012,.585),(.034,.621),(.084,.634),(.186,.644),(.289,.647),(.394,.644),(.458,.636),(.488,.616),
          (.510,.583),(.514,.556),(.498,.534),(.433,.489),(.359,.461),(.287,.451),(.185,.449),(.083,.451),
          (.036,.464),(.014,.500)]
INTAKE = [(0,.296),(.246,.296),(.264,.322),(.290,.362),(.335,.400),(.385,.419),(.450,.427),(.522,.432),
          (.530,.420),(.512,.335),(.484,.288),(.457,.250),(.425,.231),(.385,.222),(.267,.215),(.189,.211),(0,.206)]
# The corner opening: mesh and sensor pocket above, a painted scoop below that
# starts at a point beside the wide intake.
DUCT = [(.685,.437),(.745,.439),(.810,.437),(.836,.395),(.864,.306),(.895,.288),(.925,.283),(.884,.245),(.800,.211),
        (.660,.205),(.560,.206),(.505,.214),(.464,.232),(.530,.256),(.580,.280),(.578,.294),(.630,.365)]
FLOOR = [(.466,.2322,.2332,0),(.505,.2145,.2470,-.003),(.550,.2065,.2620,-.010),(.585,.2055,.2760,-.022),(.620,.2052,.2790,-.040),
         (.700,.2058,.2800,-.050),(.800,.2115,.2820,-.050),(.884,.2455,.2850,-.019),(.922,.2805,.2835,-.001)]
# Groove between the wing and the duct: distance, lower lip, crease, the wing's
# edge above it, and its depth.
SHELF = [(.490,.4770,.4800,.4825,.0005),(.538,.4260,.4790,.5030,.011),(.600,.4330,.4760,.5090,.017),(.680,.4460,.4700,.5120,.017),
         (.760,.4510,.4650,.5110,.014),(.812,.4520,.4610,.4980,.009),(.848,.4520,.4535,.4555,.0005)]
# The bumper's edge towards the wheel, outside the opening.
EDGE = [(.850,.449),(.874,.420),(.894,.372),(.910,.322),(.922,.292)]
# Lower edge of the paint, as the sheet comes and as it should be.
HEM = [(0,.142,.196),(.380,.142,.194),(.470,.144,.200),(.534,.150,.193),(.635,.167,.188),(.753,.186,.187),
       (.838,.176,.188),(.922,.157,.196),(1.007,.138,.207),(1.108,.133,.213),(1.310,.133,.213)]
SEAM = .34   # height above which the sheet keeps its shape


def hem(u, z):
    was,now = ease(HEM,min(u,1.29))
    return z if z>=SEAM else SEAM-(SEAM-z)*(SEAM-now)/(SEAM-was)


def inset(loop, k):
    """An outline moved inward by k, corners held to a sane mitre."""
    n=len(loop)
    turn=1 if sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(loop,loop[1:]+loop[:1]))>0 else -1
    out=[]
    for i,p in enumerate(loop):
        a,b=loop[i-1],loop[(i+1)%n]
        d=Vector((b[0]-a[0],b[1]-a[1])).normalized()
        out.append((p[0]-turn*d.y*k,p[1]+turn*d.x*k))
    return out


def resample_open(path, n):
    knots=[(0,*path[0])]
    for a,b in zip(path,path[1:]):
        knots.append((knots[-1][0]+((a[0]-b[0])**2+(a[1]-b[1])**2)**.5,*b))
    return [tuple(ease(knots,t)) for t in line(0,knots[-1][0],n)]


def inside(loop, p):
    hit=False
    for (ax,ay),(bx,by) in zip(loop,loop[1:]+loop[:1]):
        if (ay>p[1])!=(by>p[1]) and p[0]<(bx-ax)*(p[1]-ay)/(by-ay)+ax:hit=not hit
    return hit


def brink(u):
    """Where the wing starts to turn into the groove."""
    _,c,h,g=ease(SHELF,u)
    return h+.013*min(1,g/.011)


def outlines(s):
    kidney=resample(rounded(KIDNEY,.012),.022)
    duct=resample(rounded(DUCT,.007),.016)
    mirrored=INTAKE+[(-u,z) for u,z in INTAKE[-2:0:-1]]
    intake=resample(rounded(mirrored,.011),.024)
    us=line(SHELF[0][0],SHELF[-1][0],22)
    shelf=[(u,ease(SHELF,u)[0]) for u in us]+[(u,brink(u)) for u in reversed(us)]
    return kidney,intake,duct,shelf


def openings():
    """Holes to cut in the sheet: side (0 for both), view axis and outline."""
    kidney,intake,duct,shelf=outlines(1)
    out=[(0,Vector((1,0,0)),intake)]
    for s in (-1,1):
        out.append((s,Vector((1,0,0)),kidney))
        out.append((s,Vector((.70,.714*s,0)),duct))
        out.append((s,Vector((.55,.835*s,0)),roadster_lamp.outline()))
        out.append((s,Vector((.80,.60*s,0)),shelf))
    return out


def build(shell, on, m):
    paint,ink,gap,satin,core=(m[k] for k in ('paint','ink','gap','satin','core'))
    def skin(mat,rows,eye,loop=False,smooth=True):
        # Wind each patch so that it faces the eye.
        total=0
        w=len(rows[0])
        for r,q in zip(rows,rows[1:]):
            for j in range(w if loop else w-1):
                a,b,c,d=Vector(r[j]),Vector(q[j]),Vector(q[(j+1)%w]),Vector(r[(j+1)%w])
                total+=(c-a).cross(d-b).dot(eye-(a+b+c+d)/4)
        shell.grid(mat,rows,total<0,loop,smooth)
    def fill(mat,ring,eye):
        c=sum((Vector(p) for p in ring),Vector())/len(ring)
        n=sum((Vector(a).cross(Vector(b)) for a,b in zip(ring,ring[1:]+ring[:1])),Vector())
        shell.emit(mat,ring,[tuple(range(len(ring)))],reverse=n.dot(eye-c)<0)
    def hole(at,loop,eye,steps):
        """Rings from the paint inwards: finish, then (inset, lift) pairs."""
        for mat,section in steps:
            skin(mat,[[at(u,z,d) for u,z in inset(loop,k)] for k,d in section],eye,True)
    def comb(at,clip,eye,u0,u1,z0,z1,pitch,row,d,r):
        # Long flat honeycomb cells, drawn as rows of kinked bars.
        for j in range(int((z1-z0)/row)+1):
            path=[]
            start=u0-(pitch/2 if j%2 else 0)
            knots=[]
            u=start
            while u<u1+pitch:
                knots+=[(u,-1),(u+.36*pitch,-1),(u+.5*pitch,1),(u+.86*pitch,1)]
                u+=pitch
            fine=[]
            for a,b in zip(knots,knots[1:]):
                fine+=[(lerp(a[0],b[0],t),lerp(a[1],b[1],t)) for t in (0,)]
            for u,k in fine+[(9,0)]:
                z=z0+j*row+k*row*.5
                if u<9 and inside(clip,(u,z)):path.append((u,z));continue
                if len(path)>1:
                    skin(ink,[[at(p,q+h,d-e) for h,e in ((-r,.010),(-r*.5,0),(r*.5,0),(r,.010))] for p,q in path],eye)
                path=[]

    def middle(u,z,d=0):
        return on(abs(u),z,d,1 if u>=0 else -1)
    energy={}
    def luminous(mat,rows,eye,profile):
        start=len(shell.vertices)
        skin(mat,rows,eye)
        for i in range(len(rows)):
            for j,value in enumerate(profile):energy[start+i*len(profile)+j]=value
    kidney,intake,duct,shelf=outlines(1)
    ahead=Vector((4,0,.45))
    # The wide lower intake: one trapezoid with a fine gloss edge.
    hole(middle,intake,ahead,[
        (ink,[(0,.0003),(.0004,.0024),(.0022,.0034),(.0046,.0024),(.0062,-.004)]),
        (gap,[(.0062,-.004),(.010,-.030),(.014,-.075)])])
    fill(gap,[middle(u,z,-.075) for u,z in inset(intake,.014)],ahead)
    comb(middle,[(-.262,.300),(.262,.300),(.236,.262),(.225,.224),(-.225,.224),(-.236,.262)],ahead,-.26,.26,.2265,.300,.110,.0115,-.030,.0022)
    for s in (-1,1):
        def at(u,z,d=0):
            return on(u,z,d,s)
        eye=Vector((4,s*.35,.45))
        # Kidney: a hairline gloss edge, a sloping black border, staggered pins.
        hole(at,kidney,eye,[
            (ink,[(0,.0003),(.0004,.0022),(.0030,.0032),(.0074,.0022),(.0090,-.0020)]),
            (core,[(.0090,-.0020),(.0150,-.0130),(.0175,-.0240),(.021,-.060)])])
        fill(core,[at(u,z,-.060) for u,z in inset(kidney,.021)],eye)
        clip=inset(kidney,.016)
        # Measured on the owner's front-on photo: broad hanging pins, joined
        # by thin arms that rise to the middle of the next pin along.
        for j in range(11):
            for k in range(15):
                u=.027+.0350*k
                z=.452+.0480*j/2
                if (j+k)%2 or not any(inside(clip,(u,z+h)) for h in (.002,-.026)):continue
                lo=z-.0330
                while lo<z and not inside(clip,(u,lo)):lo+=.004
                hi=z
                while hi>lo and not inside(clip,(u,hi)):hi-=.004
                if hi-lo>.006:
                    # Pin: a bright face leaning forward at its foot, dark flanks.
                    wide=.0034
                    face=[[at(u+e*w,h,d) for e in (-1,1)] for h,d,w in ((lo,-.016,wide*.8),(lerp(lo,hi,.62),-.013,wide),(hi,-.022,wide))]
                    skin(satin,face[:2],eye,smooth=False)
                    skin(ink,face[1:],eye+Vector((0,0,1)),smooth=False)
                    for e in (-1,1):
                        skin(core,[[at(u+wide*e*q,h,d),at(u+(wide+.0006)*e,h,-.044)] for h,d,q in ((lo,-.016,.8),(lerp(lo,hi,.62),-.013,1),(hi,-.022,1))],
                             eye+Vector((0,s*e*3,0)),smooth=False)
                if not inside(clip,(u,z)):continue
                for e in (-1,1):
                    # Thin arm to the next pin, with a fine lit upper bevel.
                    tip=(u+e*.0330,z+.0125)
                    if not inside(clip,tip):tip=(u+e*.016,z+.0060)
                    if not inside(clip,tip):continue
                    a=[at(u,z-.0040,-.030),at(u,z-.0006,-.0205),at(u,z+.0010,-.0235),at(u,z+.0006,-.034)]
                    b=[at(tip[0],tip[1]-.0020,-.034),at(tip[0],tip[1],-.028),at(tip[0],tip[1]+.0010,-.030),at(tip[0],tip[1]+.0006,-.036)]
                    skin(core,[a[:2],b[:2]],eye,smooth=False)
                    skin(ink,[a[1:3],b[1:3]],eye+Vector((0,0,2)),smooth=False)
                    skin(core,[a[2:],b[2:]],eye+Vector((0,0,3)),smooth=False)

        # Painted panel inside the wide intake: two flat faces, folded once.
        rows=[]
        for t in line(0,1,10):
            foot=(lerp(.262,.450,t),lerp(.236,.276,t))
            head=(lerp(.336,.492,t),lerp(.402,.399,t))
            fold=lerp(.66,.72,t)
            rows.append([at(lerp(foot[0],head[0],v),lerp(foot[1],head[1],v),d-.014*ramp(.9,1,t))
                         for v,d in ((0,-.070),(0,-.050),(.03,-.046),(fold,-.034),(fold,-.034),(.97,-.050),(1,-.062))])
        skin(paint,[r[:4] for r in rows],eye)
        skin(paint,[r[4:] for r in rows],eye)
        skin(ink,[rows[-1],[at(lerp(.450,.492,v),lerp(.276,.399,v),-.07) for v in (0,0,.03,.72,.72,.97,1)]],eye+Vector((0,s*3,0)))
        skin(gap,[rows[0],[at(lerp(.262,.336,v),lerp(.236,.402,v),-.066) for v in (0,0,.03,.66,.66,.97,1)]],eye-Vector((0,s*3,0)))

        # Corner opening: honeycomb and sensor pocket above, painted scoop below.
        out=Vector((3.6,s*2.4,.45))
        hole(at,duct,out,[
            (paint,[(0,.0003),(.0010,-.0006),(.0022,-.004)]),
            (ink,[(.0022,-.004),(.0060,-.026),(.0085,-.050)]),
            (gap,[(.0085,-.050),(.010,-.085)])])
        fill(gap,[at(u,z,-.085) for u,z in inset(duct,.010)],out)
        comb(at,[(.690,.434),(.746,.434),(.842,.292),(.842,.284),(.590,.284),(.588,.292)],out,.52,.91,.290,.434,.100,.0092,-.042,.0016)
        # Slanted return along the inner edge of the mesh.
        skin(ink,[[at(u,z,-.004),at(u+.012,z,-.018),at(u+.016,z,-.045)] for u,z in ((.581,.294),(.604,.328),(.630,.365),(.686,.436))],out)
        # A bevelled blade parts the mesh from a pocket that holds the sensor.
        blade,pocket=[],[]
        for t in line(0,1,9):
            z=lerp(.4355,.300,t)
            a,b=lerp(.744,.838,t),max(lerp(.744,.838,t)+.020,ease([(.300,.8645),(.306,.8635),(.395,.8350),(.4355,.8110)],z)[0])
            blade.append([at(a+.002,z,-.060),at(a,z,-.032),at(a+.002,z,-.029),at(a+.011,z,-.0035),at(a+.014,z,-.002)])
            pocket.append([at(a+.014,z,-.002),at(a+.017,z,-.003),at(lerp(a+.017,b,.96),z,lerp(-.013,-.007,t)),at(b,z,-.022)])
        skin(ink,[r[:2] for r in blade],out-Vector((0,s*4,0)))
        skin(paint,[r[1:] for r in blade],out)
        skin(paint,pocket,out)
        # Scoop floor, from a point beside the intake out to the wheel.
        rows=[]
        for u in line(FLOOR[0][0],FLOOR[-1][0],24):
            low,top,d=ease(FLOOR,u)
            w=ramp(.60,.70,u)*ramp(.86,.78,u)   # the open middle: a low blade before a dark wall
            rows.append([at(u,low,-.0004),at(u,lerp(low,top,.06),.045*d-.0012),at(u,lerp(low,top,lerp(.45,.30,w)),lerp(.42,.55,w)*d),
                         at(u,lerp(low,top,lerp(.93,.52,w)),.97*d),at(u,top,d-.004*w)])
        skin(paint,[r[:4] for r in rows],out+Vector((0,0,2)))
        skin(core,[r[3:] for r in rows],out)
        skin(gap,[[r[-1],at(u,ease(FLOOR,u)[1]+.004,ease(FLOOR,u)[2]-.036)] for u,r in zip(line(FLOOR[0][0],FLOOR[-1][0],24),rows)],out)

        # Groove: the wing's edge folds under, a painted ledge comes back out.
        under,ledge=[],[]
        for u in line(SHELF[0][0],SHELF[-1][0],22):
            lo,c,h,g=ease(SHELF,u)
            f=min(1,g/.011)
            top=brink(u)
            under.append([at(u,top,0),at(u,lerp(top,h,.55),.0020*f),at(u,h,.0026*f),at(u,h-.0045*f,.0004*f),
                          at(u,lerp(c,h,.12),-.84*g),at(u,c,-g)])
            ledge.append([at(u,c,-g),at(u,lerp(c,lo,.12),-.86*g),at(u,lerp(c,lo,.86),-.10*g-.0006*f),at(u,lo,0)])
        skin(paint,under,out-Vector((0,0,.6)))
        skin(paint,ledge,out+Vector((0,0,2.5)))

        # The bumper stands a little proud of the wing along its outer edge.
        rows=[]
        path=resample_open(EDGE,12)
        for i,(u,z) in enumerate(path):
            k=ramp(0,2.5,min(i,len(path)-1-i))
            rows.append([at(u+.0016*k,z,-.0008),at(u,z,.0030*k-.0004),at(u-.002,z-.0006,.0033*k-.0004),at(u-.030,z-.008,-.0006)])
        skin(paint,rows,out)

        # Three flush sensors.
        for u,z,d in ((.316,.396,.0002),(.803,.411,None),(1.008,.507,.0002)):
            shell.tube(gap,[at(u+.0115*cos(t),z+.0115*sin(t),d if d else lerp(-.0024,-.0112,(u+.0115*cos(t)-.778)/.049)) for t in line(0,TAU,18)[:-1]],.0011,5,True,(1,0,0))

        # Black splitter blade standing below the painted corner.
        rows=[]
        for t in line(0,1,22):
            u=lerp(.405,1.066,t)
            z=ease(HEM,u)[1]
            low=z-.004-.027*ramp(0,.13,t)*ramp(1.02,.72,t)
            def point(d,h):
                q=at(u,z+.014,d)
                return q[0],q[1],h
            rows.append([point(-.010,z+.003),point(.001,z-.001),point(.006,lerp(z,low,.45)),point(.009,low+.003),point(.007,low),
                         point(-.010,low-.001),point(-.12,low+.012)])
        skin(ink,rows,out-Vector((0,0,1)))
        # The painted hem rolls under into the undertray.
        rows=[]
        for u in line(0,1.083,40):
            z=ease(HEM,u)[1]
            def tuck(d,h):
                q=at(u,z+.014,d)
                return q[0],q[1],z+h
            rows.append([tuck(-.0002,.006),tuck(-.0012,-.001),tuck(-.006,-.0045),tuck(-.018,-.005),tuck(-.16,.004)])
        skin(paint,[r[:4] for r in rows],eye-Vector((0,0,4)))
        skin(gap,[r[3:] for r in rows],Vector((1.9,s*.4,-4)))
        roadster_lamp.build(at,Vector((3.4,s*2.6,1.3)),m,skin,hole,luminous)
    return energy
