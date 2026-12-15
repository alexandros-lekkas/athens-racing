"""Generate Generated/boats.glb with Python 3 alone. Metres, +X bow, +Z up.
UVs index the shared paint atlas in Tools/boats.js. Flat normals are evaluated
after displacement in the fragment shader. Far meshes use fewer loft sections
and omit fittings smaller than a pixel at the transition.
"""
import json
import struct
from math import cos, sin, tau, sqrt
from pathlib import Path

white, ivory, blue, red, wood, glass, navy, steel, rubber, gold, light, wet, foam, wake, teal, coal = range(16)
doc = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=[])],
           nodes=[], meshes=[], accessors=[], bufferViews=[])
data = bytearray()


def array(rows, kind):
    index = kind == 'SCALAR'
    i = len(doc['accessors'])
    start = len(data)
    for row in rows:
        data.extend(struct.pack('<H' if index else '<'+'f'*len(row), *row))
    doc['bufferViews'].append(dict(buffer=0, byteOffset=start, byteLength=len(data)-start))
    data.extend(bytes(-len(data) % 4))
    a = dict(bufferView=i, count=len(rows), componentType=5123 if index else 5126, type=kind)
    if kind == 'VEC3':
        a.update(min=list(map(min, zip(*rows))), max=list(map(max, zip(*rows))))
    doc['accessors'].append(a)
    return i


def finish(name):
    points = [(x, z, -y) for x, y, z, c in vertices]
    # V normally centres the single atlas row. Special faces use it for
    # distance across the shadow, spar width or height on the topsides.
    uv = [((c+.5)/16, .25 if name.startswith('buoy') else v) for x, y, z, (c,v) in vertices]
    attrs = dict(POSITION=array(points, 'VEC3'), TEXCOORD_0=array(uv, 'VEC2'))
    prim = dict(attributes=attrs, indices=array(indices, 'SCALAR'))
    i = len(doc['nodes'])
    doc['scenes'][0]['nodes'].append(i)
    doc['nodes'].append(dict(name=name, mesh=i))
    doc['meshes'].append(dict(name=name, primitives=[prim]))
    print(name, len(indices)//3)


def face(c, *points):
    ids = [vertices.setdefault((*p[:3], (c,p[3] if len(p)>3 else .5)), len(vertices)) for p in points]
    for j in range(2, len(ids)):
        indices.extend([(ids[0],), (ids[j-1],), (ids[j],)])


def join(c, a, b, closed=True):
    for i in range(0 if closed else 1, len(a)):
        face(c, a[i-1], a[i], b[i], b[i-1])


def block(c, x, y, z, length, width, height, taper=1, shift=0):
    # Raked windscreens and rounded cabin corners.
    k = .74
    outline = [(-k,-1),(k,-1),(1,-k),(1,k),(k,1),(-k,1),(-1,k),(-1,-k)]
    if far or width < .24:
        outline = [(-1,-1),(1,-1),(1,1),(-1,1)]
    def ring(s, dx, h):
        return [(x+dx+u*length*s/2, y+v*width*s/2, h) for u,v in outline]
    a, b = ring(1,0,z), ring(taper,shift,z+height)
    join(c,a,b)
    face(c,*b)
    face(c,*a[::-1])


def rod(c, a, b, r, end=None, n=5):
    dx,dy,dz = (q-p for p,q in zip(a,b))
    d = sqrt(dx*dx+dy*dy+dz*dz)
    h = sqrt(dx*dx+dy*dy)
    u,v = (dx/h,dy/h) if h else (1,0)
    def ring(p,w):
        out = []
        for i in range(3 if far else n):
            t = tau*i/(3 if far else n)
            l,m = w*cos(t),w*sin(t)
            out.append((p[0]-v*l-u*m*dz/d,p[1]+u*l-v*m*dz/d,p[2]+m*h/d))
        return out
    lo,hi = ring(a,r),ring(b,end if end is not None else r)
    join(c,lo,hi)
    if r > .075:
        face(c,*hi)
        face(c,*lo[::-1])


def pole(c,x,y,z,h,r):
    rod(c,(x,y,z),(x,y,z+h),r)


def hull(L,B,H,trim,offset=0):
    # Loft the waterline separately. The transom overhangs its immersed
    # footprint, with a much steeper stem and a fine entry forward.
    count = (5 if offset else 6) if far else 16
    prev = None
    rail = []
    for i in range(count+1):
        t = i/count
        x = L*(t-.5)
        if fishing:
            beam = sin(t*tau/2)**.71 * (1.05-.1*t)
        elif offset:
            beam = (1-t**2.5)*(.78+.69*t)
        else:
            beam = (1-t**2.95)*(.81+.67*t)
        w = B*.5*(.018+.982*beam)
        z = H*(.94+(.59 if fishing else .37)*t**4+.2*(1-t)**5)
        rail.append((x,w,z))
        rake = (.105 if fishing else .066)*t**4
        tuck = (.092 if fishing else .052)*(1-t)**4
        foot = x+L*(tuck-rake)
        width = w*(.88-.23*t**3)
        # Each row ends a painted band. Keep the same sheer and stripe at
        # both resolutions. The low chine remains immersed under roll.
        section = [(foot*.96,width*.38,-max(.62,H*.65),wet),
                   (foot,width,.085,navy),
                   (x,w,z*.88,white),(x,w,z,trim)]
        if not far:
            section.insert(1,(foot,width*.92,-.31,wet))
            section.insert(-1,(x,w,z*.96,trim))
            section[-1] = (x,w*.985,z,ivory)
        def side(sign):
            return [(u,offset+sign*v,h) for u,v,h,c in section]
        a,b = side(1),side(-1)
        ring = a+b[::-1]
        m = len(a)
        if prev:
            for j in range(len(ring)):
                k = min(j,len(ring)-j)
                c = ivory if j==m else section[k][3]
                quad = [prev[j-1],prev[j],ring[j],ring[j-1]]
                if c==white and not fishing and not rib and L<40:
                    # Signed by side so both faces interpolate bottom to top.
                    quad = [(*p,v) for p,v in zip(quad,(0,1,1,0) if j<m else (1,0,0,1))]
                face(c,*quad)
        if i in (0,count):
            face(white,*ring)
        # Soft contact patch, extended past the stern and stem. The vertex
        # shader conforms these strips to the waves independently of roll.
        reach = min(1.9,.55+.54*H)
        edges = []
        for sign in (-1,1):
            edge = [(foot,offset+sign*width*.65,0,0),
                    (foot+reach*(2*t-1)**5,offset+sign*(width+reach),0,1)]
            if prev:
                join(foam,old[sign],edge,False)
            edges.append(edge)
        if i in (0,count):
            join(foam,*edges,False)
        old = {-1:edges[0],1:edges[1]}
        prev = ring
    if far:
        return
    for s in (-1,1):
        last = None
        for x,w,z in rail[::2]:
            y = offset+s*w
            top = (x,y,z+min(.58,H*.58))
            if not rib:
                rod(steel,(x,y,z),top,.019)
                if last:
                    rod(steel,last,top,.024)
            last = top
        if rib:
            continue
        for x,w,z in rail[4:11:3]:
            y = offset+s*(w+.096)
            pole(navy,x,y,z-.18,.48,.015)
            pole(white,x,y,z-.55,.42,.108)
            pole(blue,x,y,z-.16,.07,.092)


def bridge(x,z,l,w,h,swept=False):
    # A swept screen and a thin cantilevered roof for the power boats.
    if swept:
        block(white,x,0,z,l,w,.33*h,.96,-.02*l)
        block(glass,x-.02*l,0,z+.33*h,l*.96,w*.96,.58*h,.71,-.102*l)
        block(ivory,x-.122*l,0,z+.91*h,l*.81,w*.83,.1*h,.94)
        for side in (-1,1):
            for f in (-.39,-.08,.32):
                rod(steel,(x+f*l,side*w*.48,z+.33*h),
                    (x+(.71*f-.108)*l,side*w*.34,z+.92*h),.047)
        return
    block(white,x,0,z,l,w,.43*h,.98)
    block(glass,x,0,z+.43*h,l*.98,w*.98,.49*h,.79,-l*.055)
    block(ivory,x-l*.055,0,z+.92*h,l*.92,w*.93,.1*h)
    if not far:
        for s in (-1,1):
            for i in (-.38,-.16,.09,.34):
                rod(steel,(x+i*l,s*w*.49,z+.43*h),
                    (x+(i*.79-.055)*l,s*w*.39,z+.94*h),.036*h)


def canopy(x,z,l,w,h):
    for s in (-1,1):
        for d in (-1,1):
            rod(steel,(x,s*w*.45,z),(x+d*l*.45,s*w*.45,z+h),.034)
    block(navy,x,0,z+h,l,w,.105,.95)


def stay(c,a,b,radius):
    # Almost vertical lines get their final width in screen space. A tiny
    # physical breadth keeps both triangles through mesh optimisation.
    def pair(p):
        return [(p[0],p[1]+s*.005,p[2],.5+s*radius) for s in (-1,1)]
    join(c,pair(a),pair(b),False)


def rig(L,B,z):
    x = L*.107
    top = z+L*1.24
    stay(steel,(x,0,z),(x,0,top),.085)
    pole(light,x,0,top,.18,.115)
    rod(navy,(x,0,z+1.86),(-L*.32,0,z+1.86),.196,.105)
    stay(ivory,(x,0,top-.24),(L*.49,0,z+.25),.066)
    for s in (-1,1):
        stay(steel,(x,0,top-.48),(0,s*B*.46,z),.023)
        stay(coal,(x,0,top),(-L*.49,s*B*.26,z),.018)
        for f in (.45,.73):
            rod(steel,(x,0,z+L*f),(x,s*B*.26,z+L*f+.1),.048)
    if not far:
        for i in range(6):
            a = x-.77*i
            rod(ivory,(a,0,z+1.86),(a-.065,0,z+1.86),.205-.014*i)


def build(kind):
    global fishing, rib
    fishing, rib = kind=='kaiki', kind=='rib'
    if kind=='buoy':
        k = 6 if far else 12
        for i,(z,r,c) in enumerate([(-.27,.1,red),(-.08,.29,red),(.09,.31,red),
                                    (.19,.276,ivory),(.27,.2,red),(.34,.08,red)]):
            ring = [(r*cos(tau*j/k),r*sin(tau*j/k),z) for j in range(k)]
            if i:
                join(c,last,ring)
            last = ring
        pole(coal,0,0,.33,.09,.078)
        return
    if kind=='cat':
        for s in (-1,1):
            hull(13.6,1.52,1.38,navy,s*2.83)
        block(white,-.85,0,1.13,10,5.63,.32)
        bridge(-.25,1.44,5.55,5.22,1.48)
        canopy(-4.15,1.42,3.2,5.42,1.54)
        rod(white,(6.51,-2.83,1.66),(6.51,2.83,1.66),.106)
        rig(13.6,6.6,1.45)
        return
    if kind=='sloop':
        hull(12.8,3.94,1.06,blue)
        bridge(.15,1.0,7.6,2.81,.76)
        canopy(-3.96,1.04,2.86,2.8,1.67)
        rig(12.8,3.94,1.02)
        if not far:
            for i in range(4):
                block(glass,-1.7+i*1.19,0,1.77,.68,.78,.045)
            for s in (-1,1):
                block(wood,-4.32,s*.86,1.04,3,.44,.36)
                pole(steel,-3.12,s*.92,1.39,.29,.12)
        return
    if fishing:
        hull(8.7,3.18,.88,red)
        bridge(.54,.91,2.35,1.94,1.68)
        block(blue,.44,0,2.59,2.43,2,.12)
        stay(wood,(1.92,0,.92),(1.92,0,4.86),.078)
        pole(light,1.92,0,4.86,.16,.12)
        rod(blue,(1.92,0,4),(-2.87,0,3.17),.064)
        rod(coal,(1.92,0,4.8),(-2.87,0,3.17),.024)
        for i in range(2 if far else 9):
            x,y = -1.32-.55*(i%3),(i//3-1)*.52
            h = .39+.24*sin(i*7)
            if far:
                block(gold,x,0,.91,.84,1.56,h,.67)
            else:
                for j in range(3):
                    rod(gold if i%2 else teal,(x,y,.91+j*h/3),(x,y,.91+(j+1)*h/3),
                        .47-j*.052,.44-j*.069,n=6)
        for s in (-1,1):
            rod(blue,(-3.41,s*.59,1),(-2.87,s*.59,3.17),.042)
        rod(blue,(-2.87,-.59,3.17),(-2.87,.59,3.17),.045)
        if not far:
            for i in range(13):
                pole(gold,-2.62+i*.14,-.96,.97+.09*sin(i),.18,.084)
            for i in range(6):
                rod(wood,(-3.07,i*.18-.45,1.08),(-.76,i*.18-.45,1.52),.013)
        return
    if rib:
        hull(7.6,2.45,.49,coal)
        for s in (-1,1):
            path = [(-3.99,1),(-3.52,1.2),(.85,1.19),(2.32,.93),(3.36,.44),(3.73,0)]
            if far:
                path = [path[i] for i in (0,2,4,5)]
            for j,(x,w) in enumerate(path):
                p = (x,s*w,.48+.31*(1-w/1.2))
                if j:
                    rod(rubber,last,p,.319,n=10)
                    if not far:
                        rod(steel,last,tuple(a*.94+b*.06 for a,b in zip(last,p)),.328,n=10)
                last = p
            block(coal,-4.04,s*.37,.12,.68,.51,.89,.86)
            if not far:
                block(steel,-4.04,s*.37,-.43,.34,.27,.56)
                block(ivory,-4.04,s*.37,.72,.69,.52,.058)
        bridge(.51,.52,1.32,1.12,1.25)
        canopy(-.34,.54,2.32,1.92,1.65)
        if not far:
            for i in range(2):
                block(wood,-1-i*1.55,0,.53,.74,1.66,.35)
                block(ivory,-1.32-i*1.55,0,.82,.16,1.66,.44)
        return
    ship = kind=='ferry'
    L,B,H = (87,17,5.1) if ship else (29,7,2.51) if kind=='cruiser' else (15.4,4.64,1.53)
    hull(L,B,H,blue if ship else navy)
    freeboard = H
    levels = 3 if ship else 2 if kind=='cruiser' else 1
    for i in range(levels):
        bridge(-L*(.072+.035*i),H,L*(.67-.12*i),B*(.83-i*.084),2.85 if ship else 1.94,swept=not ship)
        H += 2.85 if ship else 1.94
    if ship:
        for s in (-1,1):
            face(wake,(22,0,0),(-154,42*s,0),(-154,48*s,0))
        block(red,-22,0,H,9,7,6,.83,-1)
        block(coal,-23,0,H+6,7.6,6,1)
    else:
        canopy(-L*.19,H,L*.21,B*.58,1.51)
        block(white,-L*.486,0,.21,L*.119,B*.72,.19)
    pole(steel,0,0,H,B*.67,.084)
    pole(light,0,0,H+B*.67,.24,.18)
    if not far:
        for s in (-1,1):
            pole(white,-1,s*B*.19,H,.65,.36)
            rod(white,(-2,s*B*.24,H),(0,0,H+B*.45),.126)
        if not ship:
            for i in range(7):
                block(wood,-L*.45+i*.197,0,.42+i*.154,.31,1.52,.14)
            for s in (-1,1):
                block(wood,L*.265,s*B*.14,freeboard*1.03,L*.16,B*.24,.15)
                block(ivory,L*.202,s*B*.14,freeboard*1.03+.15,L*.03,B*.24,.12)
        else:
            for s in (-1,1):
                for i in range(5):
                    block(red,-17+i*7,s*6.4,8.2,5.6,1.8,1.1,.68)


for kind in ('sloop','kaiki','rib','cat','motor','cruiser','ferry','buoy'):
    for far in (False,True):
        vertices,indices = {},[]
        build(kind)
        finish(kind+('Far' if far else 'Near'))
doc['buffers'] = [dict(byteLength=len(data))]
header = json.dumps(doc,separators=(',',':')).encode()
header += b' '*(-len(header)%4)
glb = struct.pack('<4sIIII',b'glTF',2,28+len(header)+len(data),len(header),0x4e4f534a)
Path('Generated').mkdir(exist_ok=True)
Path('Generated/boats.glb').write_bytes(glb+header+struct.pack('<I4s',len(data),b'BIN\0')+data)
