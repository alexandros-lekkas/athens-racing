"""Headlamps: a dark housing under one clear cover, set flush in the nose.

Coordinates as in roadster_nose: distance around the nose, height, lift off
the paint. Everything was traced on two of the owner's photos (IMG_1387 and
IMG_1412), cast onto the finished sheet and averaged.
"""
from math import cos, pi, sin
from mathutils import Vector
from roadster_parts import ease, lerp, line, ramp

# Outline: distance around, lower edge, upper edge.
LENS = [(.556,.624,.644),(.568,.600,.657),(.588,.583,.671),(.630,.569,.695),(.730,.577,.729),(.787,.585,.743),
        (.885,.606,.761),(.966,.640,.771),(1.010,.662,.775),(1.101,.708,.776),(1.150,.729,.764),(1.186,.741,.745)]
HEX = [(.752,.669),(.785,.673),(.814,.646),(.792,.614),(.758,.617),(.742,.643)]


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
    skin(satin,[[pt(r,f,d) for f,d in ((.012,-.020),(.022,-.0045),(.040,-.0040),(.060,-.012))] for r in rows],eye)
    skin(satin,[[pt(r,f,d) for f,d in ((.935,-.010),(.955,-.0030),(.980,-.0035),(.992,-.020))] for r in rows],eye)
    skin(ink,[[pt(r,f,d) for f,d in ((.060,-.012),(.13,-.034),(.30,-.052),(.52,-.056),(.74,-.048),(.90,-.026),(.935,-.010))] for r in rows],eye)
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
    skin(metal,[cone(1.10,-.050),cone(1.06,-.024),cone(1.0,-.021)],eye,True)
    skin(silver,[cone(1.0,-.021),cone(.93,-.024)],eye,True)
    skin(ink,[cone(.93,-.024),cone(.80,-.050),cone(.40,-.052)],eye,True)
    skin(m['led'],[cone(.40,-.052),cone(.24,-.046),cone(.02,-.044)],eye,True)
    # Second projector, half hidden behind the outer guides.
    c2=(.868,.668)
    def bowl(r,d):
        return [at(c2[0]+.030*r*cos(t),c2[1]+.026*r*sin(t),d) for t in line(0,2*pi,18)[:-1]]
    skin(satin,[bowl(1.1,-.052),bowl(1.02,-.034),bowl(.92,-.036)],eye,True)
    skin(ink,[bowl(.92,-.036),bowl(.6,-.050),bowl(.05,-.046)],eye,True)
    # Bright wedges behind the guides catch the sky.
    for quad in ([(.900,.674),(.906,.645),(.978,.656),(1.030,.694)],[(1.000,.723),(1.004,.733),(1.052,.745),(1.062,.733)]):
        skin(silver,[[at(*quad[0],-.024),at(*quad[1],-.030)],
                     [at(lerp(quad[0][0],quad[3][0],.5),lerp(quad[0][1],quad[3][1],.5),-.020),
                      at(lerp(quad[1][0],quad[2][0],.5),lerp(quad[1][1],quad[2][1],.5),-.027)],
                     [at(*quad[3],-.018),at(*quad[2],-.025)]],eye)
    # Daytime guides: the lower hook around the projector, its short inner
    # and outer legs, and the same figure again above it.
    guides=[([(.634,.599),(.645,.592),(.662,.588),(.762,.590),(.800,.596),(.821,.606),(.843,.645),(.834,.662)],.0060,-.017),
            ([(.674,.611),(.684,.599),(.698,.593)],.0044,-.020),
            ([(.858,.606),(.900,.647),(.888,.674)],.0056,-.017),
            ([(.822,.711),(.838,.707),(.905,.709),(.922,.713),(.957,.738)],.0052,-.017),
            ([(.957,.713),(.985,.733),(1.036,.738)],.0048,-.016)]
    for path,w,d in guides:
        path=bend(path)
        n=len(path)
        ribbon(satin,path,w*1.3,d-.006)
        ribbon(m['running'],path,[w*(.55+.45*ramp(-.5,1.5,min(i,n-1-i))) for i in range(n)],d,glow)
