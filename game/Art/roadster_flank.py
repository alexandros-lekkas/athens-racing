"""Front wing: the open air breather behind the wheel, its two blades and badge.

Points are x, z on the finished sheet and a lift off the paint. The slot and
blades were traced on the owner's side photo (IMG_4490) and close-up.
"""
from math import cos, pi, sin
from mathutils import Vector
from roadster_parts import ease, lerp, line, ramp

# From the tip at the wing joint down to the sill: height, trailing edge of
# the wing in front, and where the ramp behind it meets the door skin.
SLOT = [(.262,.572,.560),(.316,.622,.578),(.380,.681,.610),(.441,.733,.648),(.510,.783,.688),
        (.560,.817,.714),(.605,.845,.748),(.635,.862,.794),(.656,.873,.866)]
# The door's lower shut line, which is also the crest of the painted sill.
SILL = [(-.84,.432),(-.72,.392),(-.60,.352),(-.45,.316),(-.25,.286),(.05,.262),(.35,.251),(.60,.250),(.90,.252)]
WING = [(.553,.6975),(.62,.690),(.74,.676),(.873,.662),(.97,.654),(1.062,.648)]


def opening(s):
    front=[(f,z) for z,f,r in (( z,*ease(SLOT,z)) for z in line(.262,.656,14))]
    back=[(r,z) for z,f,r in ((z,*ease(SLOT,z)) for z in line(.262,.656,14))]
    return Vector((0,s,0)),front+back[::-1]


def build(shell, on, m):
    paint,ink,gap,satin=(m[k] for k in ('paint','ink','gap','satin'))
    for s in (-1,1):
        def at(x,z,d=0):
            return on(x,z,d,s)
        zs=line(.262,.656,26)
        # The body-coloured ramp dives under the wing's trailing edge.
        rows,wall=[],[]
        for z in zs:
            f,r=ease(SLOT,z)
            w=f-r
            deep=min(.034,.55*w)*ramp(.256,.300,z)
            rows.append([at(r,z,.0002),at(r+.05*w,z,-.0012),at(r+.45*w,z,-.34*deep),at(r+.8*w,z,-.80*deep),at(f-.0004,z,-deep)])
            wall.append([at(f-.0004,z,-deep),at(f-.0002,z,-.30*deep),at(f-.0008,z,-.0025),at(f,z,.0002)])
        shell.grid(paint,[r[:4] for r in rows],s<0)
        shell.grid(gap,[r[3:] for r in rows],s<0)
        shell.grid(gap,[r[:2] for r in wall],s<0)
        shell.grid(ink,[r[1:] for r in wall],s<0)
        # Two blades span the slot and die away on the wing ahead of it.
        for z0,back,front,h in ((.549,.726,.880,.0125),(.434,.642,.782,.0105)):
            rows=[]
            for t in line(0,1,16):
                x=lerp(back,front,t)
                z=z0-.004*t
                f=ease(SLOT,z)[0]
                k=max(0,min(1,(x-back)/(f-back)))
                over=ramp(f-.005,front,x)
                half=h*sin(pi*.5*min(1,.12+k))**.8*(1-.75*over)
                lift=.0055*min(1,.25+k)*(1-over)-.0025*over
                root=-.030*(1-over)*min(1,k*3)-.003
                rows.append([at(x,z-half,root),at(x,z-half*.9,lift*.2-.001),at(x,z-half*.35,lift),at(x,z+half*.35,lift*.9),
                             at(x,z+half,lift*.1-.001),at(x,z+half,root)])
            shell.grid(ink,[r[:2] for r in rows],s>0)
            shell.grid(paint,[r[1:5] for r in rows],s>0)
            shell.grid(ink,[r[4:] for r in rows],s>0)
        # Sill: a flat blade that turns under, standing just proud of the door.
        rows=[]
        for x in line(-.815,.875,44):
            proud=ramp(-.826,-.77,x)*ramp(.885,.83,x)
            z=ease(SILL,x)[0]
            top=abs(at(x,z-.003,.0006+.0045*proud)[1])
            low=max(.898,abs(at(x,.185)[1])+.0008+.0045*proud)
            def skin(t):
                h=lerp(z-.003,.166,t)
                bend=lerp(top,low,t)+.004*sin(pi*t)*proud
                return x,s*max(bend,abs(at(x,h)[1])+.0006+.003*proud),h
            rows.append([at(x,z+.0012,-.010),at(x,z-.0008,-.002+.002*proud)]+[skin(t) for t in line(0,1,7)]
                        +[(x,s*(low-.0025),.157),(x,s*(low-.010),.151),(x,s*(low-.030),.147),(x,s*(low-.12),.145)])
        shell.grid(gap,[r[:2] for r in rows],s<0)
        shell.grid(paint,[r[1:11] for r in rows],s<0)
        shell.grid(satin,[r[10:] for r in rows],s<0)
        # M badge: three slanted bars, then the letter in chrome.
        def bar(u,w,col):
            q=[(u,0),(u+w,0),(u+w+.0055,.0135),(u+.0055,.0135)]
            shell.emit(col,[at(.868-s*0-(a if s<0 else a)*(1 if s>0 else -1)*1.0-(.0 if s>0 else .044),.456+b,.0022) for a,b in q],
                       [(0,1,2,3)],reverse=s<0)
        for i,col in enumerate((m['blue'],satin,m['red'])):
            bar(.0055*i,.0052,col)
        letter=[(.017,0),(.022,0),(.0245,.0085),(.0275,.0085),(.029,.002),(.0335,.0085),(.0365,.0085),(.0365,0),(.0415,0),
                (.0445,.0135),(.0355,.0135),(.0305,.0065),(.029,.0135),(.0215,.0135)]
        shell.emit(m['silver'],[at(.868-a*(1 if s>0 else -1)-(0 if s>0 else .044),.456+b,.0024) for a,b in letter],
                   [tuple(range(len(letter)))],reverse=s<0)
