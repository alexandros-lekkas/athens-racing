"""Headlamps: a dark housing under one clear cover, set flush in the nose.

Coordinates as in roadster_nose: distance around the nose, height, lift off
the paint. Everything was traced on two of the owner's photos (IMG_1387 and
IMG_1412), cast onto the finished sheet and averaged.
"""
from math import cos, pi, sin
from mathutils import Vector
from roadster_parts import ease, lerp, line, ramp

# Outline: distance around, lower edge, upper edge.
LENS = [(.552,.634,.645),(.566,.600,.658),(.586,.5765,.671),(.620,.5670,.691),(.730,.577,.729),(.787,.585,.743),
        (.885,.606,.761),(.966,.640,.768),(1.010,.662,.770),(1.101,.708,.768),(1.150,.729,.758),(1.186,.740,.744)]
HEX = [(.728,.668),(.783,.673),(.807,.645),(.783,.612),(.739,.613),(.723,.641)]


def outline():
    us=[lerp(LENS[0][0],LENS[-1][0],t*t*(1.6-.6*t)) for t in line(0,1,34)]
    return [(u,ease(LENS,u)[0]) for u in us]+[(u,ease(LENS,u)[1]) for u in reversed(us)]


def build(at, eye, m, skin, hole, luminous):
    ink,gap,satin,silver,metal=(m[k] for k in ('ink','gap','satin','silver','metal'))
    us=[lerp(LENS[0][0],LENS[-1][0],t*t*(1.6-.6*t)) for t in line(0,1,34)]
    rows=[(u,*ease(LENS,u)) for u in us]
    def pt(row,f,d):
        u,lo,hi=row
        return at(u,lerp(lo,hi,f),d*min(1,(hi-lo)/.07))
    # A 3 mm shadow gap all round, then the clear cover flush with the paint.
    hole(at,outline(),eye,[(gap,[(0,.0002),(.0012,-.003),(.0018,-.030)])])
    skin(ink,[[pt(r,f,d) for f,d in ((.012,-.020),(.022,-.0045),(.040,-.0040),(.060,-.012))] for r in rows],eye)
    skin(ink,[[pt(r,f,d) for f,d in ((.935,-.010),(.955,-.0030),(.980,-.0035),(.992,-.020))] for r in rows],eye)
    skin(ink,[[pt(r,f,d) for f,d in ((.060,-.012),(.13,-.034),(.30,-.052),(.52,-.056))] for r in rows],eye)
    skin(satin,[[pt(r,f,d) for f,d in ((.52,-.056),(.56,-.044),(.74,-.036),(.90,-.022),(.935,-.010))] for r in rows],eye)
    skin(m['cover'],[[pt(r,f,-.0015+.0055*sin(pi*f)) for f in line(.018,.985,9)] for r in rows],eye)

    def ribbon(mat,path,widths,d,profile=None,crest=.0025,smooth=True):
        """A strip along a bent path; widths and depths may vary along it."""
        n=len(path)
        out=[]
        for i,(u,z) in enumerate(path):
            a,b=path[max(0,i-1)],path[min(n-1,i+1)]
            t=Vector((b[0]-a[0],b[1]-a[1])).normalized()
            w=widths[i] if isinstance(widths,(list,tuple)) else widths
            depth=d[i] if isinstance(d,(list,tuple)) else d
            count=len(profile) if profile else 4
            out.append([at(u-t.y*w*k,z+t.x*w*k,depth+crest*(1-k*k)) for k in line(-1,1,count-1)])
        if profile:luminous(mat,out,eye,profile)
        else:skin(mat,out,eye,smooth=smooth)
    def bend(points,step=.012):
        # Even samples with softened corners, so the mitres stay clean.
        out=[]
        for a,b in zip(points,points[1:]):
            n=max(1,round(((a[0]-b[0])**2+(a[1]-b[1])**2)**.5/step))
            out+=[(lerp(a[0],b[0],i/n),lerp(a[1],b[1],i/n)) for i in range(n)]
        return out+[points[-1]]
    glow=(.06,.55,1,.55,.06)
    # Long chrome brow under the upper edge.
    brow=bend([(.578,.640),(.640,.671),(.726,.703),(.815,.728),(.904,.744),(1.024,.759)],.04)
    ribbon(silver,brow,[.0055*ramp(-1,2,i)*ramp(len(brow)+1,len(brow)-3,i) for i in range(len(brow))],-.012)
    # Projector: hexagonal rim, dark throat, small lit core.
    c=(sum(p[0] for p in HEX)/6,sum(p[1] for p in HEX)/6)
    ring=bend(HEX+HEX[:1],.02)[:-1]
    def cone(k,d):
        return [at(lerp(c[0],u,k),lerp(c[1],z,k),d) for u,z in ring]
    skin(ink,[cone(1.22,-.052),cone(1.16,-.026),cone(1.10,-.022)],eye,True)
    skin(silver,[cone(1.10,-.022),cone(1.05,-.020),cone(.99,-.024)],eye,True)
    skin(ink,[cone(.99,-.024),cone(.92,-.036),cone(.74,-.030)],eye,True)
    skin(metal,[cone(.74,-.030),cone(.70,-.027),cone(.60,-.029)],eye,True)
    skin(ink,[cone(.60,-.029),cone(.30,-.024)],eye,True)
    skin(m['led'],[cone(.30,-.024),cone(.17,-.0225),cone(.02,-.022)],eye,True)
    # Second projector, half hidden behind the outer guides.
    c2=(.868,.668)
    def bowl(r,d):
        return [at(c2[0]+.030*r*cos(t),c2[1]+.026*r*sin(t),d) for t in line(0,2*pi,18)[:-1]]
    skin(satin,[bowl(1.1,-.052),bowl(1.02,-.034),bowl(.92,-.036)],eye,True)
    skin(ink,[bowl(.92,-.036),bowl(.6,-.050),bowl(.05,-.046)],eye,True)
    # Bright wedges behind the guides catch the sky.
    for quad in ([(.900,.674),(.906,.645),(.978,.656),(1.030,.694)],[(.984,.744),(.982,.7275),(1.044,.7300),(1.052,.746)]):
        skin(silver,[[at(*quad[0],-.024),at(*quad[1],-.030)],
                     [at(lerp(quad[0][0],quad[3][0],.5),lerp(quad[0][1],quad[3][1],.5),-.020),
                      at(lerp(quad[1][0],quad[2][0],.5),lerp(quad[1][1],quad[2][1],.5),-.027)],
                     [at(*quad[3],-.018),at(*quad[2],-.025)]],eye)
    # A clear step under the brow, and the tray that carries the lower guide.
    ribbon(satin,bend([(.572,.627),(.640,.637),(.728,.648)]),[.0012,.0018]+[.0022]*20,-.014)
    tray=[(.592,.589,.606),(.640,.5745,.584),(.740,.5815,.584),(.800,.5905,.592)]
    skin(satin,[[at(u,ease(tray,u)[0],-.013),at(u,ease(tray,u)[1],-.020)] for u in line(.592,.800,10)],eye)
    # Daytime guides: one long hook under each projector.
    guides=[([(.634,.599),(.645,.592),(.662,.588),(.762,.590),(.800,.596),(.821,.606),(.845,.645)],.0080,-.017),
            ([(.822,.711),(.838,.707),(.905,.709),(.922,.713),(.961,.740)],.0068,-.017)]
    # Unlit clear legs beside them.
    ribbon(satin,bend([(.674,.611),(.684,.599),(.698,.593)]),.0034,-.020)
    for path,w in (([(.818,.5985),(.846,.607),(.878,.652),(.872,.676)],.0050),([(.940,.706),(.964,.715),(.986,.735)],.0042)):
        ribbon(silver,bend(path),w,-.021,crest=.0040)
    for path,w,d in guides:
        path=bend(path)
        n=len(path)
        ribbon(satin,path,w*1.3,d-.006)
        ribbon(m['running'],path,[w*(.55+.45*ramp(-.5,1.5,min(i,n-1-i))) for i in range(n)],d,glow)
