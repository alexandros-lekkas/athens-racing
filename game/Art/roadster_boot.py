"""The boot lid and its lip, triangulated from three owner photos (rear-dusk,
IMG_1478, IMG_4486) that agree within a centimetre: a thin lip that falls from
the middle into the tip of each tail lamp, a nearly flat lid climbing to the
folded-roof cover, and a shoulder that draws in behind the rear wheel."""
from math import exp
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from roadster_parts import ease, lerp, ramp

# Distance across, then the lip's edge (x, z), the lid's height where the
# roof cover starts, and how far the face under the lip is hollowed.
EDGE = [(0,-2.084,.972,1.013,.026),(.277,-2.046,.963,1.010,.026),(.415,-1.988,.951,1.002,.024),
        (.48,-1.948,.942,.994,.018),(.554,-1.887,.929,.985,.012),(.60,-1.838,.918,.973,.009),
        (.692,-1.723,.895,.951,.004),(.80,-1.56,.886,.925,.0)]
COVER = -1.5
DIP = .12
# The shoulder draws in, more towards its top.
TUCK = [(.70,0),(.785,.030),(.83,.046),(.886,.062),(1.02,.066)]
# How far the roof cover and the paint beside it stand above the draft.
LID = [(-1.60,.063),(-1.50,.084),(-1.42,.092),(-1.30,.102),(-1.14,.110),(-1.07,0)]
ACROSS = [(0,1),(.28,.98),(.42,.87),(.55,.67),(.69,.25),(.80,.05),(.90,0),(1,0)]


def tuck(p):
    x,y,z = p
    if x > -1.07 or z < .70:
        return p
    v = abs(y)
    v -= ease(TUCK,z)[0]*ramp(-1.17,-1.53,x)*ramp(.46,.82,v)
    return x,(v if y >= 0 else -v),z


def cover(p):
    x,y,z = p
    if x > -1.07 or z < .80:
        return p
    return x,y,z+ease(LID,x)[0]*ease(ACROSS,min(1,abs(y)))[0]*ramp(.82,.90,z)


def length(a, b):
    return sum((p-q)**2 for p,q in zip(a,b))**.5


def column(line, last, foot, v):
    """One mesh line from the roof cover over the draft's square corner (point
    `last`) down to `foot`: slide it along itself until the corner lies on the
    lip's edge, then give both sides of the edge their measured section. Lines
    outside the lamp's tip (v near 1) slide back to where they were."""
    pts=[tuck(p) for p in line]
    at=[0]
    for a,b in zip(pts,pts[1:]):
        at.append(at[-1]+length(a,b))
    def slide(s, row):
        i=next((i for i in range(1,len(at)-1) if at[i] >= s),len(at)-1)
        return tuple(lerp(a,b,(s-at[i-1])/(at[i]-at[i-1])) for a,b in zip(row[i-1],row[i]))
    lifted=[cover(p) for p in pts]
    # Where the line crosses the edge, seen from above.
    def ahead(p):
        return p[0]-ease(EDGE,min(.8,abs(p[1])))[0]
    k=next((i for i,p in enumerate(pts) if ahead(p) < 0),last)
    a,b=ahead(pts[k-1]),ahead(pts[k])
    edge=lerp(at[k-1],at[k],a/(a-b)) if b < 0 else at[last]
    edge=lerp(edge,at[last],ramp(.90,1,v))
    y=abs(slide(edge,pts)[1])
    weight=ramp(.81,.66,y)*ramp(.965,.89,v)
    first=next(i for i,p in enumerate(pts) if p[0] < COVER+.06)
    ex,ez,_,hollow=ease(EDGE,min(.8,y))
    bx,by,bz=pts[foot]
    out=list(lifted)
    for i in range(first,last+1):
        s=lerp(at[first],edge,(at[i]-at[first])/(at[last]-at[first]))
        p=slide(s,lifted)
        ax,az,far,_h=ease(EDGE,min(.8,abs(p[1])))
        t=max(0,min(1,(p[0]-ax)/(COVER-ax)))
        # The lid stays low; the lip turns up out of it over the last 15 cm.
        run=max(0,p[0]-ax)/DIP
        flat=az+(far-az)*t-.062*(COVER-ax)*(1-t)*run*exp(1-run)
        q=p[0],p[1],lerp(flat,p[2],ramp(COVER-.10,COVER+.05,p[0]))
        out[i]=tuple(lerp(a,b,weight) for a,b in zip(p,q))
    crest=out[last]
    fall=crest[2]-bz
    lean=(pts[foot+1][0]-pts[foot-1][0])/(pts[foot+1][2]-pts[foot-1][2])
    for i in range(last+1,foot):
        t=(at[i]-at[last])/(at[foot]-at[last])
        p=slide(lerp(edge,at[foot],t),pts)
        # Hollowed just under the edge, then out and down on to the lamps,
        # leaving at the slope of the draft's own face.
        x=(crest[0]*(1+2*t)*(1-t)**2+bx*t*t*(3-2*t)
           +7*hollow*t*(1-t)**2+lean*fall*t*t*(1-t))
        q=x,p[1],lerp(crest[2],bz,t)
        out[i]=tuple(lerp(a,b,weight) for a,b in zip(p,q))
    return out


def ease_under_lamps(grid, last, across):
    """Relax the sheet where the lamp lies on it, so the lens has no waves.
    The lip's edge and everything outside the lamp stay where they are."""
    hold={}
    for c in range(1,len(grid)-1):
        for r in range(last-24,last+16):
            x,y,z=grid[c][r]
            if r > last:
                m=ramp(.46,.56,abs(y))*ramp(last+16,last+12,r)
            else:
                m=ramp(.90,.93,across[c])*ramp(-1.50,-1.58,x)
            m*=ramp(len(grid)-1,len(grid)-4,c)
            if m > .01:
                hold[c,r]=m
    for _ in range(30):
        moved={}
        for (c,r),m in hold.items():
            near=[grid[c-1][r],grid[c+1][r],grid[c][r-1],grid[c][r+1]]
            w=[1/max(.004,length(grid[c][r],p)) for p in near]
            mean=[sum(k*p[i] for k,p in zip(w,near))/sum(w) for i in range(3)]
            moved[c,r]=tuple(lerp(a,b,.5*m) for a,b in zip(grid[c][r],mean))
        for (c,r),p in moved.items():
            grid[c][r]=p


def fit(shell, skin, across, rows, untouched):
    """Reshape the welded-to-be skin behind the seats, then set the seams and
    the roof cover back on it at the height they had over the draft.
    `skin` holds each patch's vertex range: both flanks, two front ends, two
    tail ends. The flanks start with `rows` stations of the deck, tail first."""
    old=[tuple(p) for p in shell.vertices]
    new=list(old)
    lines=len(across)-1
    wide=lines+14
    flanks,tails=skin[:2],skin[-2:]
    settled={}
    for side,(start,_) in zip((-1,1),flanks):
        begin,end=next(r for r in tails if (old[r[0]+1][1] > 0) == (side > 0))
        deep=(end-begin-19*lines-18*3)//len(across)
        band=begin+deep*len(across)
        sheet=[]
        for c in range(lines):
            ids=[start+i*wide+c for i in range(rows-1,-1,-1)]+[band+k*lines+c for k in range(1,19)]
            sheet.append((ids,column([old[i] for i in ids],rows-1,rows+11,across[c])))
        ease_under_lamps([line for _,line in sheet],rows-1,across)
        for ids,line in sheet:
            for i,p in zip(ids,line):
                new[i]=p
                settled[tuple(round(v,6) for v in old[i])]=p
    sheet=set(i for a,b in skin for i in range(a,b))
    for i in sheet:
        if old[i][0] < -1.05:
            new[i]=settled.get(tuple(round(v,6) for v in old[i])) or cover(tuck(old[i]))
    faces=[f for f in shell.faces if f[0] in sheet and all(old[i][0] < -1 for i in f)]
    before,after=(BVHTree.FromPolygons([Vector(p) for p in v],faces) for v in (old,new))
    def height(tree,x,y):
        hit=tree.ray_cast(Vector((x,y,2)),Vector((0,0,-1)))[0]
        return hit and hit.z
    for i,p in enumerate(old):
        if i in sheet or i in untouched or p[0] > -1.06 or p[2] < .80:
            continue
        ground=height(before,p[0],p[1])
        x,y,_=tuck(p)
        level=height(after,x,y)
        if ground is None or level is None or abs(p[2]-ground) > .03:
            continue
        new[i]=(x,y,level+p[2]-ground)
    shell.vertices=new
