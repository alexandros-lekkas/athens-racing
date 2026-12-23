"""The car's rear end: lamps, plate recess, vents, valance and tailpipes.

Every part is placed on the finished body sheet, in car coordinates. A point
is given by its distance around the bumper from the centre line (see
roadster.tail_wrap), its height and its lift off the paint. Outlines were
read off the owner's photos by casting them onto this same sheet.
"""
from math import cos, sin, pi
from mathutils import Vector
from roadster_parts import ROUNDEL_LETTERS, TAU, crest, ease, lerp, line, ramp

RECESS = [(-.262,.470),(.262,.470),(.318,.489),(.458,.700),(.478,.728),(-.478,.728),(-.458,.700),(-.318,.489)]
# Corner vents: height, inboard edge where the ramp starts, outboard edge.
VENT = [(.332,.796,.812),(.352,.782,.826),(.390,.764,.838),(.450,.751,.845),(.510,.746,.847),
        (.552,.752,.845),(.572,.762,.840),(.580,.776,.830)]
# Lamp outline: distance around, lower edge, upper edge.
LAMP = [(.424,.797,.801),(.436,.786,.808),(.470,.763,.819),(.492,.755,.824),(.560,.747,.832),
        (.640,.745,.837),(.723,.746,.839),(.801,.751,.839),(.850,.759,.840),(.880,.767,.845),
        (.915,.780,.862),(.950,.800,.879),(.985,.828,.891),(1.020,.858,.894),(1.050,.884,.898),
        (1.058,.892,.895)]


def rounded(loop, r, n=3):
    """A closed outline with its corners turned by short quadratic arcs."""
    out=[]
    for i,b in enumerate(loop):
        a,c=loop[i-1],loop[(i+1)%len(loop)]
        def toward(p):
            d=((p[0]-b[0])**2+(p[1]-b[1])**2)**.5
            t=min(.45,r/d)
            return b[0]+(p[0]-b[0])*t,b[1]+(p[1]-b[1])*t
        p,q=toward(a),toward(c)
        for t in line(0,1,n):
            out.append(tuple((1-t)**2*u+2*t*(1-t)*v+t*t*w for u,v,w in zip(p,b,q)))
    return out


def resample(loop, step):
    out=[]
    for a,b in zip(loop,loop[1:]+loop[:1]):
        d=((a[0]-b[0])**2+(a[1]-b[1])**2)**.5
        out+=[(lerp(a[0],b[0],t),lerp(a[1],b[1],t)) for t in line(0,1,max(1,round(d/step)))[:-1]]
    return out


def openings():
    """Holes to cut in the sheet: view axis, and the outline seen along it."""
    out=[]
    out.append(('plate',Vector((-1,0,0)),resample(rounded(RECESS,.022),.03)))
    zs=[z for z in line(VENT[0][0],VENT[-1][0],14)]
    loop=[(ease(VENT,z)[1],z) for z in zs]+[(ease(VENT,z)[0],z) for z in reversed(zs)]
    for s in (-1,1):
        out.append((s,Vector((-.47,.883*s,0)),loop))
    return out


def build(shell, on, m, plate_x, skirt):
    """on(u,z,d,side) gives the point d above the paint; m holds the finishes."""
    paint,ink,gap,satin,valance=(m[k] for k in ('paint','ink','gap','satin','valance'))
    energy={}
    def luminous(mat,rows,reverse,profile):
        start=len(shell.vertices)
        for i,row in enumerate(rows):
            for j,value in enumerate(profile):
                energy[start+i*len(row)+j]=value
        shell.grid(mat,rows,reverse)
    def loft(mat,rings,rev=False):
        shell.grid(mat,rings,rev,loop=True)

    # Number plate recess: a lip, four sloping walls and a flat floor.
    rim=resample(rounded(RECESS,.022),.03)
    edge=[on(abs(u),z,.0006,1 if u>=0 else -1) for u,z in rim]
    floor=plate_x+.028
    inner=[]
    for u,z in rim:
        t=ramp(.47,.728,z)
        inner.append((floor,u*lerp(.90,.955,t),lerp(z+.046*ramp(.56,.47,z),z-.004,t)))
    def blend(t,d=0):
        return [tuple(lerp(p,q,t) for p,q in zip(a,b)) for a,b in zip(edge,inner)]
    roll=[(x+.0035,lerp(y,q[1],.02),lerp(z,q[2],.02)) for (x,y,z),q in zip(edge,inner)]
    loft(paint,[edge,roll,blend(.12),blend(.9),inner,
                [(floor+.0005,y*.985,lerp(z,.6,.03)) for x,y,z in inner]],True)
    shell.emit(paint,[(floor+.0005,y*.985,lerp(z,.6,.03)) for x,y,z in inner],
               [tuple(range(len(inner)))])
    # Lamps and the reversing camera hang from its upper wall.
    top=.717
    shell.block(ink,(floor-.014,0,top),(.022,.40,.008),radius=.002)
    for y in (-.125,.125):
        shell.block(m['led'],(floor-.014,y,top-.0045),(.012,.034,.003),radius=.001)
    shell.block(satin,(floor-.020,.012,top-.006),(.024,.034,.018),radius=.004)
    shell.tube(ink,[(floor-.030,.012,top-.010),(floor-.036,.012,top-.013)],[.007,.0055],10)

    # High brake light: a slim gloss slot in the hollow under the boot lip.
    slot=[]
    for y in line(-.335,.335,36):
        h=.0125*max(0,1-(abs(y)/.337)**14)**.5
        slot.append([on(abs(y),.846+h*t,.0022,1 if y>=0 else -1) for t in line(-1,1,4)])
    shell.grid(ink,slot,True)
    shell.grid(m['red'],[[on(abs(y),.846+.0042*t,.0042,1 if y>=0 else -1) for t in (-1,0,1)]
                         for y in line(-.158,.158,14)],True)

    for s in (-1,1):
        def at(u,z,d=0):
            return on(u,z,d,s)
        # Corner vent: a gloss ramp that dives outboard under a sharp edge.
        rows,wall=[],[]
        for z in line(VENT[0][0],VENT[-1][0],20):
            a,b=ease(VENT,z)
            w=b-a
            deep=.75*w*ramp(.326,.38,z)*ramp(.592,.545,z)
            rows.append([at(a,z,.0003),at(a+.04*w,z,-.0015),at(a+.35*w,z,-.30*deep),at(a+.70*w,z,-.68*deep),at(b-.0006,z,-deep)])
            wall.append([at(b-.0006,z,-deep),at(b-.0004,z,-.35*deep),at(b-.0012,z,-.004),at(b,z,.0003)])
        shell.grid(paint,[r[:2] for r in rows],s<0)
        shell.grid(ink,[r[1:4] for r in rows],s<0)
        shell.grid(gap,[r[3:] for r in rows],s<0)
        shell.grid(gap,[r[:2] for r in wall],s<0)
        shell.grid(paint,[r[1:] for r in wall],s<0)
        blade=[(.716,.306,.001),(.748,.308,.010),(.782,.316,.014),(.812,.331,.013),(.838,.356,.006)]
        rows=[]
        for t in line(0,1,12):
            u=lerp(.716,.838,t)
            z,d=ease(blade,u)
            rows.append([at(u,z-.010,.0005),at(u,z-.004,d*.8),at(u,z,d),at(u,z+.005,d*.7),at(u,z+.012,-.006)])
        shell.grid(paint,rows,s>0)

        # Rear lamp. One pointed outline, a smoked wedge above the kink and
        # a red blade that opens towards the haunch.
        us=line(LAMP[0][0],LAMP[-1][0],64)
        lens=[(u,*ease(LAMP,u)) for u in us]
        def pt(row,f,d):
            u,lo,hi=row
            return at(u,lerp(lo,hi,f),d*min(1,.15+(hi-lo)/.045))
        shell.grid(gap,[[pt(r,f,d) for f,d in ((-.045,-.004),(-.03,.0025),(.03,.0045))] for r in lens],s>0)
        shell.grid(gap,[[pt(r,f,d) for f,d in ((.97,.0045),(1.03,.0025),(1.045,-.004))] for r in lens],s>0)
        split=[(.424,.60,0),(.47,.68,0),(.62,.71,0),(.77,.71,0),(.82,.76,0),(.86,.87,0),(.90,.94,0),(1.06,.95,0)]
        shell.grid(m['smoke'],[[pt(r,lerp(ease(split,r[0])[0],.97,t),.0045+.001*sin(pi*t)) for t in line(0,1,3)]
                          for r in lens],s>0)
        shell.grid(m['oxblood'],[[pt(r,lerp(.03,ease(split,r[0])[0],t),.0045) for t in line(0,1,5)]
                            for r in lens],s>0)
        # The upper edge of the red folds over a dark crease.
        shell.grid(m['smoke'],[[pt(r,ease(split,r[0])[0]+f,d) for f,d in ((-.05,.0048),(-.02,.0085),(.015,.0048))]
                        for r in lens if r[0]>.44],s>0)
        # The lit band runs along the lower edge and opens into the wedge.
        band=[(.436,.32,.44),(.47,.27,.46),(.62,.20,.42),(.76,.16,.43),(.82,.15,.52),(.87,.14,.70),
              (.92,.15,.85),(.97,.17,.87),(1.01,.22,.86),(1.04,.35,.75)]
        lit=[r for r in lens if .436<=r[0]<=1.04]
        guide=[[pt(r,lerp(*ease(band,r[0]),t),.0065+.002*sin(pi*t)) for t in line(0,1,8)] for r in lit]
        pipe=[(.445,.40,.55),(.49,.10,.90),(.76,.08,.92),(.87,.07,.93),(.97,.10,.92),(1.02,.25,.80)]
        core=[]
        for r in lit:
            if not .445<=r[0]<=1.02:continue
            a,b=ease(band,r[0])
            lo,hi=ease(pipe,r[0])
            core.append([pt(r,lerp(a,b,lerp(lo,hi,t)),.0092+.002*sin(pi*t))
                         for t in (0,.21,.44,.56,.65,.79,.88,.95,1)])
        for e in (0,-1):
            shell.grid(m['oxblood'],[[pt(r,ease(band,r[0])[e],.0045),row[e]] for r,row in zip(lit,guide)],(s>0)==(e==0))
        luminous(m['garnet'],guide,s>0,(.06,.37,.72,.96,1,.96,.72,.37,.06))
        luminous(m['diffuser'],core,s>0,(.23,.68,.90,1,1.65,1.85,1.75,1.25,.36))
        # Slim corner reflector and two flush parking sensors.
        bar=[]
        for u in line(.575,.690,10):
            h=.0062*max(0,1-((u-.6325)/.0578)**16)**.5
            bar.append([at(u,.372+.10*(u-.6325)*0+h*t,.0015+.003*(1-t*t)) for t in (-1,-.5,0,.5,1)])
        shell.grid(m['red'],bar,s>0)
        for u,z in ((.345,.412),(.672,.520)):
            shell.tube(gap,[at(u+.0115*cos(t),z+.0115*sin(t),.0002) for t in line(0,TAU,18)[:-1]],
                       .0011,5,True,(1,0,0))

        # Satin valance under the paint, with its strake kinked down beside
        # the tailpipe.
        rows=[]
        for y in line(0,.452,30):
            kink=.62*max(0,y-.362)
            x=at(min(y,.44),.345)[0]
            y1=s*y
            rows.append([(x+.004,y1,.348),(x+.007,y1,.335),(x+.012,y1,.318-kink*.3),(x+.013,y1,.300-kink*.8),
                         (x+.006,y1,.293-kink),(x-.010,y1,.2895-kink),(x-.0125,y1,.286-kink),(x-.0125,y1,.272-kink),
                         (x-.009,y1,.268-kink),(x+.045,y1,.262-kink),(x+.18,y1,.245-kink*.5)])
        shell.grid(valance,rows,s>0)
        shell.emit(valance,rows[-1],[tuple(range(11))],reverse=s<0)
        # Paired fins either side of the reversing lamp.
        for lo in (.030,):
            fin=[]
            for w in (0,.007):
                x=at(lo,.345)[0]
                fin.append([(x-.016,s*(lo+w),.292),(x-.017,s*(lo+w),.250),(x-.004,s*(lo+w),.226),
                            (x+.09,s*(lo+w),.240),(x+.09,s*(lo+w),.262)])
            shell.grid(valance,fin,s<0,smooth=False)
            shell.emit(valance,fin[0]+fin[1],[(0,1,2,3,4),(9,8,7,6,5)],reverse=s<0)
            shell.emit(valance,[fin[0][4],fin[0][0],fin[1][0],fin[1][4]],[(0,1,2,3)],reverse=s>0)
        # Bay for the tailpipe: a satin arch along the paint edge, then black.
        bay=[]
        for u in line(.438,.745,18):
            z=max(ease(skirt,u)[0],.216)
            def under(d,h):
                q=at(u,z+.02,d)
                return q[0],q[1],h
            q=under(-.10,z+.002)
            bay.append([under(0,z+.004),under(.0005,z-.007),under(-.006,z-.010),under(-.030,z-.006),q,(q[0],q[1],lerp(.222,z-.012,ramp(.66,.74,u)))])
        shell.grid(valance,[r[:4] for r in bay],s>0)
        shell.grid(gap,[r[3:] for r in bay],s>0)
        # Slash-cut finisher: rolled chrome-black edge, wall and sooty core.
        corners=[(.470,.262),(.490,.291),(.642,.291),(.696,.254),(.682,.229),(.496,.229)]
        outline=rounded(corners,.018,3)
        cy,cz=.583,.260
        base=at(.58,.345)[0]
        def ring(w,h,d):
            return [(base+.012-d+.42*(y-cy)*ramp(.40,.9,y)*1.3-.10*(z-cz)*-1,s*(cy+(y-cy)*w),cz+(z-cz)*h) for y,z in outline]
        loft(satin,[ring(.985,.96,-.16),ring(1,1,.004)],s>0)
        loft(m['pipe'],[ring(1,1,.004),ring(.997,.990,.0095),ring(.980,.945,.0115),
                        ring(.955,.875,.0095),ring(.940,.835,.000)],s>0)
        loft(gap,[ring(.940,.835,.000),ring(.93,.82,-.06)],s>0)
        shell.emit(gap,ring(.93,.82,-.06),[tuple(range(len(outline)))],reverse=s<0)
    # Reversing lamp in the valance, and a dark belly behind it.
    x=on(0,.345,0,1)[0]
    shell.block(ink,(x+.006,0,.317),(.012,.150,.017),radius=.003)
    shell.block(m['silver'],(x-.0005,0,.317),(.002,.132,.009),radius=.0005)
    shell.emit(gap,[(-1.90,-.74,.186),(-1.90,.74,.186),(-1.92,.74,.40),(-1.92,-.74,.40)],[(0,3,2,1)])
    shell.emit(gap,[(-1.50,-.78,.176),(-1.50,.78,.176),(-1.90,.74,.186),(-1.90,-.74,.186)],[(0,1,2,3)])
    for s in (-1,1):
        # The painted corner rolls under and meets the black undertray.
        rows=[]
        for u in line(.742,1.084,18):
            z=ease(skirt,u)[0]
            def tuck(d,h):
                p=on(u,z+.02,d,s)
                return p[0],p[1],z+h
            rows.append([tuck(.0004,.010),tuck(-.0008,.0005),tuck(-.006,-.0045),tuck(-.016,-.006),tuck(-.05,-.004),tuck(-.13,.012)])
        shell.grid(paint,[r[:4] for r in rows],s>0)
        shell.grid(valance,[r[3:] for r in rows],s>0)

    # Roundel, model names in raised chrome.
    z=.793
    c=Vector(on(0,z,.002,1))
    n=(Vector(on(0,z,.02,1))-Vector(on(0,z,0,1))).normalized()
    across=Vector((0,1,0))
    up=n.cross(across)
    if up.z<0:up=-up
    crest(shell,c,.041,n,across,m['silver'],ink,m['blue'],m['white'])
    def disc(y,h,d=.0012):
        return c+across*y+up*h+n*d
    shell.tube(m['metal'],[disc(.027*cos(t),.027*sin(t)) for t in line(0,TAU,32)[:-1]],.0007,5,True,n)
    for angle,path in ROUNDEL_LETTERS:
        shell.tube(m['silver'],[disc(-.033*sin(angle)-.001*(u*cos(angle)+v*sin(angle)),
                                     .033*cos(angle)+.001*(v*cos(angle)-u*sin(angle)),.0016)
                                for u,v in path],.0008,5,axis=n)
    def emblem(origin,outline,material,hollow=False):
        def edge(d):
            out=[]
            for u,v in outline:
                y=origin-u*.001
                out.append(on(abs(y),.7815+v*.001,d,1 if y>=0 else -1))
            return out
        area=sum(a*d-b*c for (a,b),(c,d) in zip(outline,outline[1:]+outline[:1]))
        back,front=edge(.0004),edge(.0055)
        if hollow:
            shell.grid(m['iron'],[back[:2],front[:2]],area>0,smooth=False)
            shell.grid(m['iron'],[back[2:],front[2:]],area>0,smooth=False)
        else:
            shell.grid(m['iron'],[back,front],area>0,True,smooth=False)
        shell.emit(material,front,[tuple(range(len(outline)))],reverse=area<0)
    script=m['script']
    for k,col in enumerate([m['blue'],satin,m['red']]):
        u=k*11
        emblem(-.187,[(u,0),(u+10,0),(u+21,27),(u+11,27)],col)
    emblem(-.187,[(33,0),(44,27),(55,27),(56,15),(63,27),(74,27),
                  (76,0),(66,0),(65,11),(59,0),(50,0),(49,11),(44,0)],script)
    emblem(-.187,[(82,5),(82,12),(96,27),(110,27),(99,14),(109,14),
                  (109,20),(121,20),(121,0),(109,0),(109,5)],script)
    outer=[(128,0),(168,0),(168,27),(128,27)]
    hole=[(141,7),(155,7),(155,20),(141,20)]
    for j in range(4):
        emblem(-.187,[outer[j-1],outer[j],hole[j],hole[j-1]],script,True)
    for lo,hi in [(0,18),(20,27)]:
        emblem(-.187,[(176,lo),(187,lo),(187,hi),(176,hi)],script)
    emblem(.381,[(0,0),(2,4),(35,20),(9,20),(13,27),(74,27),(30,7),(60,7),(56,0)],script)
    emblem(.381,[(47,8),(49,12),(82,27),(103,27),(78,15),(89,15),(94,18),(106,18),(96,0),(82,0),(87,8)],script)
    return energy
