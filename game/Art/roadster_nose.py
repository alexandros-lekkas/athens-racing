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
DUCT = [(.659,.427),(.723,.426),(.757,.395),(.818,.330),(.865,.286),(.907,.271),(.882,.250),(.829,.226),
        (.762,.211),(.669,.206),(.581,.209),(.547,.218),(.581,.244),(.611,.272),(.579,.291),(.595,.315),(.627,.372)]
# Shelf between the wing and the duct: distance, lower lip, shadow line above
# it, crest of the wing's rolled edge, and how far that roll reaches up.
SHELF = [(.494,.480,.4835,.486,.003),(.534,.446,.483,.493,.022),(.601,.440,.482,.501,.044),(.669,.439,.481,.506,.050),
         (.753,.438,.476,.506,.050),(.812,.440,.463,.485,.032),(.848,.448,.4525,.455,.003)]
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


def inside(loop, p):
    hit=False
    for (ax,ay),(bx,by) in zip(loop,loop[1:]+loop[:1]):
        if (ay>p[1])!=(by>p[1]) and p[0]<(bx-ax)*(p[1]-ay)/(by-ay)+ax:hit=not hit
    return hit


def outlines(s):
    kidney=resample(rounded(KIDNEY,.012),.022)
    duct=resample(rounded(DUCT,.007),.016)
    mirrored=INTAKE+[(-u,z) for u,z in INTAKE[-2:0:-1]]
    intake=resample(rounded(mirrored,.011),.024)
    us=line(SHELF[0][0],SHELF[-1][0],22)
    shelf=[(u,ease(SHELF,u)[0]) for u in us]+[(u,sum(ease(SHELF,u)[2:])) for u in reversed(us)]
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
                fine+=[(lerp(a[0],b[0],t),lerp(a[1],b[1],t)) for t in (0,.5)]
            for u,k in fine+[(9,0)]:
                z=z0+j*row+k*row*.25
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
        (ink,[(0,.0003),(.0006,.0032),(.0035,.0045),(.0065,.0030),(.0085,-.004),(.012,-.030)]),
        (gap,[(.012,-.030),(.014,-.075)])])
    fill(gap,[middle(u,z,-.075) for u,z in inset(intake,.014)],ahead)
    comb(middle,[(-.262,.300),(.262,.300),(.236,.262),(.225,.214),(-.225,.214),(-.236,.262)],ahead,-.26,.26,.219,.300,.128,.0185,-.030,.0022)
    for s in (-1,1):
        def at(u,z,d=0):
            return on(u,z,d,s)
        eye=Vector((4,s*.35,.45))
        # Kidney: a slim rolled frame, a deep throat and staggered pins.
        hole(at,kidney,eye,[
            (ink,[(0,.0003),(.0008,.0040),(.004,.0062),(.009,.0058),(.0125,.0025),(.0145,-.004),(.017,-.024)]),
            (gap,[(.017,-.024),(.020,-.060)])])
        fill(core,[at(u,z,-.060) for u,z in inset(kidney,.020)],eye)
        clip=inset(kidney,.017)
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

        # Painted panel inside the wide intake, folded once across.
        rows=[]
        for t in line(0,1,14):
            foot=(lerp(.262,.450,t),lerp(.236,.276,t))
            head=(lerp(.336,.492,t),lerp(.402,.399,t))
            fold=lerp(.60,.70,t)
            row=[]
            for v,d in ((0,-.066),(.0,-.043),(.04,-.036),(fold-.03,-.031),(fold,-.037),(fold+.025,-.020),(fold+.06,-.015),(.93,-.013),(.985,-.018),(1,-.040)):
                row.append(at(lerp(foot[0],head[0],v),lerp(foot[1],head[1],v),d-.030*ramp(.10,0,t)*0-.018*ramp(.88,1,t)))
            rows.append(row)
        skin(paint,rows,eye)
        skin(ink,[rows[-1],[at(lerp(.450,.492,v/9),lerp(.276,.399,v/9),-.07) for v in range(10)]],eye+Vector((0,s*3,0)))
        skin(ink,[rows[0],[at(lerp(.262,.336,v/9),lerp(.236,.402,v/9),-.06) for v in range(10)]],eye-Vector((0,s*3,0)))

        # Corner duct: black bevel, honeycomb above, open scoop below.
        out=Vector((3.6,s*2.4,.45))
        hole(at,duct,out,[
            (paint,[(0,.0003),(.0012,-.0006),(.0028,-.005)]),
            (ink,[(.0028,-.005),(.0075,-.026),(.010,-.050)]),
            (gap,[(.010,-.050),(.012,-.085)])])
        fill(gap,[at(u,z,-.085) for u,z in inset(duct,.012)],out)
        upper=[(.659,.424),(.726,.424),(.872,.284),(.583,.284)]
        comb(at,upper,out,.52,.91,.290,.424,.100,.0135,-.042,.0016)
        # Slanted return along the inner edge of the mesh.
        skin(ink,[[at(u,z,-.004),at(u+.012,z,-.018),at(u+.016,z,-.045)] for u,z in ((.584,.293),(.600,.318),(.630,.372),(.660,.424))],out)
        floor=[]
        for t in line(0,1,14):
            u=lerp(.576,.885,t)
            low=ease([(.576,.211),(.669,.208),(.762,.213),(.829,.228),(.885,.254)],u)[0]
            top=lerp(.288,.280,t)
            floor.append([at(u,low,-.004),at(u,lerp(low,top,.35),-.020),at(u,lerp(low,top,.75),-.040),at(u,top,-.046),at(u,top+.001,-.060)])
        skin(ink,floor,out)

        # Shelf: the wing's edge overhangs a ledge that rises to the duct lip.
        rows=[]
        for u in line(SHELF[0][0],SHELF[-1][0],22):
            lo,hi,c,h=ease(SHELF,u)
            w=hi-lo
            deep=min(.015,.45*w)
            f=min(1,h/.044)
            rows.append([at(u,c+h,0),at(u,c+.80*h,.0003*f),at(u,c+.55*h,.0021*f),at(u,c+.30*h,.0054*f),at(u,c+.12*h,.0080*f),
                         at(u,c,.0088*f),at(u,lerp(c,hi,.35),.0078*f),at(u,lerp(c,hi,.75),.0040*f),at(u,hi,.0010*f),at(u,hi-.001,-.002*f),
                         at(u,hi-.06*w,-deep),at(u,hi-.12*w,-deep),
                         at(u,lo+.45*w,-.38*deep),at(u,lo+.14*w,-.0008),at(u,lo,0)])
        up=out+Vector((0,0,2.5))
        skin(paint,[r[:10] for r in rows],out)
        skin(gap,[r[9:11] for r in rows],out-Vector((0,0,3)))
        skin(paint,[r[10:] for r in rows],up)

        # Fin outline, three flush sensors.
        shell.tube(gap,[at(u,z,-.0004) for u,z in rounded([(.838,.448),(.858,.420),(.875,.380),(.899,.310),(.908,.274)],.02,3)],.0013,5,axis=(1,0,0))
        for u,z in ((.316,.396),(.777,.402),(1.008,.507)):
            shell.tube(gap,[at(u+.0115*cos(t),z+.0115*sin(t),.0002) for t in line(0,TAU,18)[:-1]],.0011,5,True,(1,0,0))

        # Black splitter blade standing below the painted corner.
        rows=[]
        for t in line(0,1,22):
            u=lerp(.405,1.066,t)
            z=ease(HEM,u)[1]
            low=z-.004-.040*ramp(0,.13,t)*ramp(1.02,.72,t)
            def point(d,h):
                q=at(u,z+.014,d)
                return q[0],q[1],h
            rows.append([point(-.010,z+.003),point(.001,z-.001),point(.006,lerp(z,low,.45)),point(.009,low+.003),point(.007,low),
                         point(-.010,low-.001),point(-.12,low+.012)])
        skin(m['valance'],rows,out-Vector((0,0,1)))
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
