"""Generate the road and coastal scene, and optional Cycles stills. No external assets."""
import bpy, math, sys, random, csv
from pathlib import Path
from mathutils import Vector
from math import sin, cos, pi
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
import approach, coast, roadster
Z=Vector((0,0,1))
rng=random.Random(88)
def material(name,color,rough=.6,metal=0,noise=0):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*color,1)
    m.use_nodes=True
    t=m.node_tree
    b=t.nodes.get('Principled BSDF')
    for key,v in [('Base Color',m.diffuse_color),('Metallic',metal),('Roughness',rough)]: b.inputs[key].default_value=v
    if noise:
        n=t.nodes.new('ShaderNodeTexNoise');n.inputs['Scale'].default_value=noise
        n.inputs['Detail'].default_value=5
        t.links.new(t.nodes.new('ShaderNodeTexCoord').outputs['Object'],n.inputs['Vector'])
        ramp=t.nodes.new('ShaderNodeValToRGB')
        for e,f in zip(ramp.color_ramp.elements,(.26,1.63)):e.color=(*(x*f for x in color),1)
        t.links.new(n.outputs['Fac'],ramp.inputs[0]);t.links.new(ramp.outputs[0],b.inputs['Base Color'])
        bump=t.nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.42
        bump.inputs['Distance'].default_value=.005 if noise>1 else .11
        t.links.new(n.outputs['Fac'],bump.inputs['Height']);t.links.new(bump.outputs[0],b.inputs['Normal'])
    return m

def mesh(name,v,f,m):
    data=bpy.data.meshes.new(name);data.from_pydata(v,[],f);data.update()
    ob=bpy.data.objects.new(name,data);bpy.context.collection.objects.link(ob)
    data.materials.append(m)
    return ob

def frame(i):
    d=(points[min(i+1,250)]-points[max(i-1,0)]).normalized()
    return d,Z.cross(d).normalized()

def ribbon(name,profile,m,start=0,end=250):
    v=[];f=[];n=len(profile)
    for i in range(start,end+1):
        _,left=frame(i)
        for j,(u,h) in enumerate(profile):
            a=len(v)
            v.append(points[i]+u*left+h*Z)
            if i>start and j:f.append((a-n-1,a-1,a,a-n))
    return mesh(name,v,f,m)

def _bitumen(repair=False):
    """Metric stone grain, faded patches and subtle lane wear for Cycles.

    The exported material keeps its constant PBR fallback. Repairs and
    rolled edges are meshes so their silhouettes also survive the GLB export.
    """
    dark=(material('Resurfaced asphalt',(.052,.051,.050),.81) if repair
          else material('Attica asphalt',(.089,.087,.084),.8))
    tree=dark.node_tree
    def node(kind):
        return tree.nodes.new('ShaderNode'+kind)
    def link(out,inp):
        tree.links.new(out,inp)
    def noise(coords,scale,detail):
        tex=node('TexNoise')
        tex.inputs['Scale'].default_value=scale
        tex.inputs['Detail'].default_value=detail
        link(coords,tex.inputs['Vector'])
        return tex.outputs['Fac']
    def tint(source,stops):
        ramp=node('ValToRGB')
        colors=ramp.color_ramp
        colors.interpolation='EASE'
        for i,(pos,col) in enumerate(stops):
            el=colors.elements[i] if i<2 else colors.elements.new(pos)
            el.position=pos
            el.color=(*col,1)
        link(source,ramp.inputs[0])
        return ramp.outputs[0]
    def grey(v):
        return (v,v,v)
    def mul(a,b,weight):
        mix=node('MixRGB');mix.blend_type='MULTIPLY'
        mix.inputs[0].default_value=weight
        link(a,mix.inputs[1]);link(b,mix.inputs[2])
        return mix.outputs[0]
    coords=node('TexCoord')
    aggregate=noise(coords.outputs['Object'],98,2)
    patches=noise(coords.outputs['Object'],.412,5)
    # Object-space grain stays continuous across joins and varying crossfall.
    tones=((.018,.017,.019),(.098,.097,.095)) if repair else ((.029,.029,.031),(.17,.163,.15))
    stone=tint(aggregate,[(.29,tones[0]),(.73,tones[1])])
    finish=tint(patches,[(.29,grey(.54)),(.72,grey(1.37))])
    asphalt=mul(stone,finish,.78)
    split=node('SeparateXYZ')
    link(coords.outputs['UV'],split.inputs[0])
    stops=[(0,grey(1.42)),(1,grey(1.42)),(.025,grey(1.13)),(.975,grey(1.13))]
    for i in range(4):
        # Slightly polished paths of 1.6 m track vehicles.
        for k in (.825,2.425):
            v=(i*3.25+.24+k)/13.48
            stops.extend([(v-.033,grey(1.04)),(v,grey(.72)),(v+.033,grey(1.04))])
    wear=tint(split.outputs['Y'],stops)
    bs=tree.nodes.get('Principled BSDF')
    link(mul(asphalt,wear,.84),bs.inputs['Base Color'])
    link(mul(wear,finish,.21),bs.inputs['Roughness'])
    bump=node('Bump')
    bump.inputs['Strength'].default_value=.34
    bump.inputs['Distance'].default_value=.0027
    link(aggregate,bump.inputs['Height']);link(bump.outputs[0],bs.inputs['Normal'])
    return dark


def road():
    """Poseidonos 840–1340 m, left positive in Blender.

    The carriageway count, service alignments and short sea-side barrier
    follow the local map audit. Widths, paint, split taper and wear are
    estimates, using the same smoothed centre as the driving simulation.
    """
    r=random.Random(492)
    normals=[frame(i)[1] for i in range(251)]
    def median(s):
        return max(0.,1.-max(0,s)/54.)
    def at(s,u,h):
        if s<0 or s>500:
            center,left=coast.beyond(s)
            return center+u*left+Z*h
        k=max(0,min(s*.5,250))
        i=min(249,int(k))
        return points[i].lerp(points[i+1],k-i)+u*normals[i].lerp(normals[i+1],k-i)+Z*h

    # Batch small details into one mesh per finish rather than one per post,
    # road marking, permanent repair or aggregate chip.
    batches={}
    def strip(name,mat,rows,flip=False):
        vv,ff,_=batches.setdefault(name,([],[],mat))
        prev=None
        for row in rows:
            start=len(vv)
            if prev is not None:
                for j in range(len(row)-1):
                    face=(prev+j,start+j,start+j+1,prev+j+1)
                    ff.append(face[::-1] if flip else face)
            vv.extend(row)
            prev=start
    def solid(name,mat,v,f):
        vv,ff,_=batches.setdefault(name,([],[],mat))
        a=len(vv)
        vv.extend(v)
        ff.extend(tuple(a+i for i in face) for face in f)
    def slab(name,mat,s,u,z,sx,sy,sz,skew=0):
        v=[at(s+x*sx,u+y*sy+x*skew,z+h*sz) for h in (-1,1)
            for x,y in [(-1,-1),(1,-1),(1,1),(-1,1)]]
        solid(name,mat,v,[(0,3,2,1),(4,5,6,7)]+[
            (j,(j+1)%4,4+(j+1)%4,4+j) for j in range(4)])

    asphalt=_bitumen()
    paint=material('Chalk paint',(.656,.625,.538),.79,0,23)
    old=material('Worn asphalt',(.119,.113,.101),.87,0,39)
    edge=material('Weathered shoulder',(.173,.15,.126),.88,0,52)
    joint=material('Sealed joint',(.033,.03,.029),.65,0,37)
    concrete=material('Median limestone',(.36,.324,.27),.86,0,18)
    zinc=material('Galvanised steel',(.36,.38,.408),.4,.66)
    bed=[]
    for i,p in enumerate(points):
        half=6.74+median(i*2)
        bed.extend([p-half*normals[i],p+half*normals[i]])
    surface=mesh('Poseidonos',bed,[(i,i+2,i+3,i+1) for i in range(0,500,2)],asphalt)
    uv=surface.data.uv_layers.new(name='Road')
    for loop in surface.data.loops:
        i,side=divmod(loop.vertex_index,2)
        uv.data[loop.index].uv=(i/250,side)

    # March 2025, looking back from 500 m. The outer southbound lane
    # has a darker rectangular resurfacing. Its length and tone are
    # estimates. Keep the original road surface, lane paint and physics.
    # Sample the same two-metre rows and UVs to continue the wheel tracks.
    repair=[]
    # End 6 m short of the slice so the patch never meets the join line.
    for s in range(476,495,2):
        repair.extend(at(s,u,.0018) for u in (-6.50,-3.25))
    patch=mesh('Outer lane repair',repair,
               [(i,i+2,i+3,i+1) for i in range(0,len(repair)-2,2)],_bitumen(True))
    uv=patch.data.uv_layers.new(name='Road')
    for loop in patch.data.loops:
        i,side=divmod(loop.vertex_index,2)
        uv.data[loop.index].uv=((476+2*i)/500,(.24+side*3.25)/13.48)

    # The playable mesh ends exactly at the timing gates. Continue the
    # surrounding asphalt and its 2+2 section through the next mapped bend
    # so neither chase nor cockpit camera sees the sea through the road.
    for a,b in ((approach.START,0),(500,600)):
        strip('Distant carriageway',asphalt,[
            [at(s,u*(6.74+median(s)),h) for u,h in
             ((-1.025,-.056),(-1,0),(1,0),(1.025,-.056))]
            for s in range(a,b+1,2)])

    # OSM service centrelines in (station, right offset) metres. Use the
    # projected nodes themselves. Miter the offset lines at each corner so
    # both segments keep their full perpendicular width through the join.
    # See Tools/road-audit.md for provenance, confidence and width assumptions.
    paths = {
        1: [(120.63,.18),(122.52,-4.90),(125.78,-10.09),(130.16,-13.17),
            (137.54,-14.43),(147.29,-13.64),(155.35,-11.60),(159.23,-8.98),
            (162.53,-6.26),(165.94,.14)],
        -1: [(255.66,.08),(281.64,10.67),(285.92,12.18),(354.83,11.94),
             (364.94,11.90),(402.56,11.76),(444.13,9.42),(456.98,.09)]
    }
    service_edges = {}
    for side,path in paths.items():
        nodes=[Vector((a,-u)) for a,u in path]
        tangents=[(b-a).normalized() for a,b in zip(nodes,nodes[1:])]
        offsets=[]
        for i in range(len(nodes)):
            incoming=tangents[max(0,i-1)]
            outgoing=tangents[min(i,len(tangents)-1)]
            bisector=(incoming+outgoing).normalized()
            offsets.append(Vector((-bisector.y,bisector.x))/bisector.dot(outgoing))
        rows=[]
        service_edges[side]=[[],[]]
        for i,(a,b) in enumerate(zip(nodes,nodes[1:])):
            n=math.ceil((b-a).length/.5)
            for j in range(n+int(i==len(nodes)-2)):
                center=a.lerp(b,j/n)
                direction=offsets[i].lerp(offsets[i+1],j/n)
                row=[]
                for w in (-1.87,-1.75,0.,1.75,1.87):
                    s,u=center+direction*w
                    # Fade the 12 mm pavement step out as the link enters
                    # the through road. Retain a separation to avoid z-fighting.
                    h=-.059 if abs(w)>1.75 else -.004-.008*coast._smooth((abs(u)-6.74)/.85)
                    row.append(at(s,u,h))
                    if abs(w)>1.75:
                        service_edges[side][int(w>0)].append((s,u*side))
                rows.append(row)
        # The mapped inland loop still locates the two edge-line breaks.
        # March 2025 views show continuous gravel across its entire path.
        if side<0:
            strip('Service access',old,rows)

    def openings(side,offset,pad):
        # The four edge intersections are the two pairs of junction limits.
        # The rail and paint cross each driveway at different stations.
        hits=sorted(s+(t-s)*(offset-u)/(v-u)
                    for line in service_edges[side]
                    for (s,u),(t,v) in zip(line,line[1:])
                    if min(u,v)<=offset<max(u,v))
        if len(hits)!=4:
            raise ValueError(f'Expected four service edge crossings, got {hits}')
        return [(hits[0]-pad,hits[1]+pad),(hits[2]-pad,hits[3]+pad)]

    # Three OSM parking footprints. The first is ground, the others are
    # untagged. Model compacted gravel, with no inferred parking stripes.
    # Each ring below runs up one side then down the other. Resample across
    # stations to follow the grade instead of triangulating a long flat cap.
    lots = [
        # Retain the mapped inland back edge. Bring the apron up to the
        # asphalt and fan it out at the southern mouth of the access.
        ([(112.48,-6.67),(166.5,-6.67)],
         [(112.48,-6.67),(112.77,-13.18),(119.64,-14.18),(126.43,-18.71),
          (134.47,-21.88),(142.53,-22.06),(153.46,-20.13),(160.59,-15.16),
          (163.2,-11.3),(165.5,-9.1),(166.5,-6.67)]),
        ([(285.92,12.18),(354.83,11.94),(358.46,19.09)],
         [(285.92,12.18),(289.56,18.10),(358.46,19.09)]),
        ([(364.94,11.90),(402.56,11.76),(406.27,19.07)],
         [(364.94,11.90),(369.52,19.16),(406.27,19.07)])
    ]
    gravel=material('Compacted aggregate',(.237,.189,.137),.93,0,25)
    inland_bins=((128.,18.45),(129.55,18.45))
    # Bake dust and compacted patches into the same colour channel as
    # the coastal terrain. The mesh retains the mapped perimeter nodes.
    from mathutils.noise import noise as field
    pads=coast._Batch('Parking aprons',[coast._material('ParkingGravel',(.326,.267,.191),19.)])
    shade=[]
    def boundary(line,s):
        for (a,u),(b,v) in zip(line,line[1:]):
            if a<=s<=b:
                return u+(v-u)*(s-a)/(b-a)
        raise ValueError(s)

    for inner,outer in lots:
        inland=inner[0][1]<0
        stations=sorted(set([s for s,_ in inner+outer]+
                            list(range(math.ceil(inner[0][0]),math.ceil(inner[-1][0])))))
        # Subdivide the original segments without resampling their jagged
        # perimeter. The two tips still converge on one vertex each.
        cuts=36 if inland else 12
        if inland:
            rim=[]
            for s in stations:
                u=-boundary(outer,s)
                reach=coast._smooth((u-6.74)/1.4)
                rim.append(u+reach*(.21*sin(s*3.4)+.13*cos(s*1.7)))
            rows=[]
            for i,(a,b) in enumerate(zip(stations,stations[1:])):
                count=math.ceil((b-a)*3)
                for j in range(count):
                    t=j/count
                    rows.append((a+(b-a)*t,rim[i]+(rim[i+1]-rim[i])*t))
            rows.append((stations[-1],rim[-1]))
            stations=[s for s,u in rows]
        v=[];f=[]
        for i,s in enumerate(stations):
            if inland:
                a,b=-rows[i][1],boundary(inner,s)
            else:
                a,b=sorted((boundary(inner,s),boundary(outer,s)))
            k=len(v)
            last=i==len(stations)-1
            for j in range(1 if i==0 or last else cuts+1):
                d=a+(b-a)*j/cuts
                if inland:
                    # March 2025 shows one unmarked floor. Estimate patchy
                    # fines, loose margins and millimetres of washboard relief.
                    u=-d
                    road=coast._smooth((u-6.74)/1.2)
                    back=coast._smooth((d-a)/1.15)
                    fines=field((s*.29+u*.13,u*.62,1.7))
                    grit=field((s*1.36,u*1.21,7.3))
                    base=min(math.hypot(s-x,u-y) for x,y in inland_bins)
                    lamp=math.hypot(min(abs(s-120),abs(s-166)),u-7.48)
                    contact=min(coast._smooth((base-.4)/.76),
                                coast._smooth((lamp-.16)/.7))
                    tone=(.89+.46*fines+.24*grit)*(.56+.44*road)*(.78+.22*back)
                    shade.append(tone*(.37+.63*contact))
                    h=-.004-.019*road+road*back*contact*(.021*fines+.009*grit)
                    v.append(at(s,u,h))
                else:
                    dust=field((s*.23,d*.4,3.6))
                    grit=field((s*.93,d*1.14,9.7))
                    margin=coast._smooth((b-d)/.83)
                    shade.append((.76+.43*dust+.24*grit)*(.61+.39*margin))
                    v.append(at(s,-d,-.032+.004*grit))
            if i==0:
                continue
            for j in range(cuts):
                prev=k-cuts-1+j
                if i==1:
                    f.append((0,k+j+1,k+j))
                elif last:
                    f.append((prev,prev+1,k))
                else:
                    f.append((prev,prev+1,k+j+1,k+j))
        start=pads.add(v)
        for face in f:
            pads.face(0,*(start+j for j in face))
    pads.link(True,shade)

    # A low wall appears at 268 and 300 m in March 2025. Follow the long
    # seaward edge of the first polygon, leaving the inter-pad gap open.
    outer=lots[1][1]
    start,end=outer[1][0],outer[-1][0]
    wall=coast._material('ApronWall',(.34,.303,.254),7.)
    # Recessed foot and slightly overhanging chamfered coping.
    profile=[(-.18,-.14),(-.16,.49),(-.19,.50),(-.19,.57),(-.17,.59),
             (.17,.59),(.19,.57),(.19,.50),(.16,.49),(.18,-.14)]
    for i in range(23):
        a=start+(end-start)*i/23+.007
        b=start+(end-start)*(i+1)/23-.007
        rows=[[at(t,-boundary(outer,t)-.22+u,h) for u,h in profile]
              for t in (a,(a+b)*.5,b)]
        strip('Apron wall',wall,rows)
        cap=tuple(range(len(profile)))
        solid('Apron wall',wall,rows[0],[cap])
        solid('Apron wall',wall,rows[-1],[cap[::-1]])

    # March 2025, station 268. A rectangular project board stands
    # seaward of the wall. Its dimensions and position are estimates.
    # Leave the face plain because the wording and graphics are unknown.
    board_s=start+2.7
    board_u=-boundary(outer,board_s)-1.06
    panel=material('Weathered board',(.41,.435,.44),.51,.18)
    for delta in (-.91,.91):
        slab('Board uprights',zinc,board_s+delta,board_u-.064,1.12,.047,.046,1.29)
    for z in (1.14,2.30):
        slab('Board braces',zinc,board_s,board_u-.036,z,1.28,.042,.036)
    slab('Project board',panel,board_s,board_u+.025,1.72,1.37,.021,.695)
    for z in (1.025,2.415):
        slab('Board rim',zinc,board_s,board_u+.025,z,1.388,.038,.018)
        for delta in (-.91,.91):
            slab('Board fasteners',zinc,board_s+delta,board_u+.053,z+(.094 if z<1.72 else -.094),
                 .023,.008,.023)
    for delta in (-1.379,1.379):
        slab('Board rim',zinc,board_s+delta,board_u+.025,1.72,.009,.032,.695)

    # Irregular pockets of aggregate spill onto the asphalt edge. Use a
    # separate seed so repairs and gravel elsewhere keep their placement.
    scatter=random.Random(120166)
    for _ in range(64):
        centre=scatter.uniform(113,166)
        for _ in range(scatter.randrange(4,13)):
            s=centre+scatter.uniform(-.38,.38)
            u=6.71+scatter.random()**2*.47
            size=scatter.uniform(.009,.046)
            ring=[at(s+size*x,u+size*y,-.007) for x,y in
                  [(-1,-.34),(.53,-.68),(.88,.24),(-.26,.55)]]
            tip=at(s,u,.37*size)
            solid('Loose gravel',gravel,ring+[tip],[(i,(i+1)%4,4) for i in range(4)])

    # Bins at the back of each opening in the 120 and 300 m views. Approximate
    # municipal containers with a tapered body, wheels and overhanging lid.
    enamel=material('Bin enamel',(.032,.105,.080),.71)
    rubber=material('Bin trim',(.026,.031,.032),.85)
    for s,u in inland_bins+((326.5,-17.85),(328.1,-17.87)):
        front=-1 if u>0 else 1
        body=[at(s+x*w,u+y*d,z) for w,d,z in ((.49,.35,.126),(.62,.45,1.034))
              for x,y in [(-1,-1),(1,-1),(1,1),(-1,1)]]
        solid('Bins',enamel,body,[(0,3,2,1)]+[
            (j,(j+1)%4,4+(j+1)%4,4+j) for j in range(4)])
        slab('Bin lids',rubber,s,u,1.067,.65,.48,.045)
        slab('Bin handles',zinc,s,u+front*.475,.93,.37,.03,.026)
        for x in (-.4,.4):
            for y in (-.27,.27):
                slab('Bin wheels',rubber,s+x,u+y,.056 if u>0 else .045,.055,.08,.08)

    # Two one-way pairs converge at the mapped join. The taper is painted
    # and has no physical kerb. Dash spacing and patching are artistic.
    # February 2025, station 0. Two arrows point back towards the
    # junction. Keep each in the centre of its tapering northbound lane.
    # Length and setback are estimates. No turn branch is assumed.
    for lane in (1.625,4.875):
        def arrow_point(s,offset):
            return at(s,median(s)+lane+offset,.006)
        solid('Northbound arrows',paint,
              [arrow_point(10.,0),arrow_point(11.5,-.50),arrow_point(11.5,.50)],
              [(0,1,2)])
        strip('Northbound arrows',paint,[
            [arrow_point(s,u) for u in (-.095,.095)] for s in (11.5,12.,14.,15.)])
    for j in range(17):
        a=1.5+3*j
        b=a+2*median(a)
        strip('Thermoplastic',paint,[[at(s+v,u,.006) for v in (-.08,.08)]
                                    for s,u in [(a,median(a)),(b,-median(b))]])
    for side in (-1,1):
        def mark(offset,start,end,width=.055):
            samples=[start]+list(range(int(start)+1,math.ceil(end)))+[end]
            strip('Thermoplastic',paint,[
                [at(s,side*(offset+median(s))+du,.006) for du in (-width,width)]
                for s in samples])
        mark(.095,approach.START,600)
        # Leave breaks at service accesses and avoid painting over junctions.
        (a,b),(c,d)=openings(side,6.5,.2)
        # Leave both mouths of the approach loop clear.
        lead=((approach.START,-42.4),(-35.2,-20.1),(-13.1,a)) if side>0 else ((approach.START,a),)
        for start,end in (*lead,(b,c),(d,600)):
            mark(6.5,start,end)
        # Both seaward access mouths have short edge dashes in March 2025.
        if side<0:
            for start,end in ((a,b),(c,d)):
                count=round((end-start)/2)
                step=(end-start)/count
                for j in range(count):
                    mark(6.5,start+(j+.25)*step,start+(j+.75)*step,.08)
        (a,b),(c,d)=openings(side,6.74,.32)
        entries=((0,a),(b,c),(d,500))
        for a in range(approach.START,600,9):
            mark(3.25,a,min(600,a+3),.062)
        # Crumbling edge grades down into the adjoining gravel, closing
        # the exposed 45 mm gap to the coast mesh.
        shoulder=[]
        for j in range(1001):
            s=j*.5;u=6.74+median(s)
            access=(side>0 and 112.5<=s<=166.5) or not any(a<=s<=b for a,b in entries)
            wear=.063+.041*sin(s*1.62+side)+r.uniform(-.019,.019)
            shoulder.append([at(s,side*(u+d),h if not access else -.032) for d,h in [
                (-wear,.002),(.001,.001),(.018+wear*.54,-.012),(.11+wear,-.055)]])
        strip('Rolled margins',edge,shoulder,side<0)
        # Embedded stone chips, concentrated in small pockets along the verge.
        for _ in range(83):
            centre=r.uniform(.9,499.1)
            if not any(a<=centre<=b for a,b in entries):continue
            for _ in range(r.randrange(3,10)):
                s=centre+r.uniform(-.81,.81)
                u=side*(6.74+median(s)+r.uniform(.12,.65))
                size=r.uniform(.012,.061)
                verts=[at(s+size*x,u+size*y,-.048) for x,y in
                       [(-1,-.39),(.63,-.75),(1,.23),(-.32,.54)]]
                verts.append(at(s+.08*size,u,-.044+size*.64))
                solid('Chippings',concrete,verts,[(i,(i+1)%4,4) for i in range(4)])

    # Short, irregular bitumen crack seals. The seed is fixed so that the
    # offline render and the export never move repairs between runs.
    for _ in range(43):
        start=r.uniform(3,492)
        u=r.choice((-1,1))*(r.uniform(.46,5.69)+median(start))
        width=r.uniform(.005,.019)
        drift=r.uniform(-.07,.07)
        s=start;rows=[]
        for j in range(r.randint(9,34)):
            s+=r.uniform(.07,.215);u+=r.uniform(-.045,.045)+drift*.22
            w=width*r.uniform(.55,1.23)
            rows.append([at(s,u-w,.0025),at(s,u+w,.0025)])
        strip('Repair seams',joint,rows)

    # March 2025 views at 268 and 450 m. Keep the kerbed nose between
    # the carriageway and diverging driveway and the gravel turnout clear.
    slab('Splitter kerb',concrete,278.82,-7.19,.018,.07,.258,.103)
    for i in range(4):
        s=279.4+i
        slab('Splitter kerb',concrete,s,-7.02,.018,.49,.09,.103)
        slab('Splitter kerb',concrete,s,-7.56-i*.365,.018,.49,.09,.103,skew=-.179)

    # Taper the soil bed between the existing kerbs under the shrubs.
    soil=material('Splitter soil',(.106,.083,.056),.97,0,19)
    strip('Splitter bed',soil,[
        [at(s,u,h) for u,h in ((-7.30-.365*(s-278.9),z),
                               (-7.20-.18*(s-278.9),z+.021),(-7.095,z))]
        for s,z in ((278.89,.061),(279.5,.075),(280.7,.07),
                    (281.95,.063),(282.84,.047),(283.24,-.057))])

    # Follow the mapped rail offsets beyond the separate pole guard.
    # Distances to the rail ends are estimates, see Tools/road-audit.md.
    def barrier(s):
        if s<450:
            return -(7.17+median(s))
        if s<473.6:
            y=6.5+.6*(s-449.9)/23.7
        elif s<494.2:
            y=7.1+1.6*(s-473.6)/20.6
        else:
            y=8.7-.2*(s-494.2)/17.5
        return -max(6.91,y)
    begin,end=openings(-1,7.17,.6)
    # The final mapped barrier projects within the return mouth. Start
    # just clear of the outer edge at the local rail offset instead.
    resume=openings(-1,6.91,.6)[1][1]
    guard=math.ceil(resume)
    restart=guard+9
    # The gravel opening between the guard and the restart (guard+3 to
    # restart+3) is the slice ground's own graded verge: the game shades it
    # with the course ground. A separate gravel slab here read as a
    # straight-edged dark rectangle at 1300 m, so there is none.
    # February and March 2025 views show a high tubular rail over a
    # W-beam on a concrete plinth, then a separate ground-level start.
    # Continue behind the camera. Dimensions and break are estimates.
    fence_end=30
    terminal=fence_end-2
    def beam_offset(s,start):
        # The lower terminal overlaps the raised rail at the road-facing
        # kerb edge, then sweeps out to the normal post alignment.
        return barrier(s)+(.31*coast._smooth((terminal+4-s)/2) if start==terminal else 0)
    profile=[(-.024,.815),(.0,.813),(.058,.769),(.064,.741),(.046,.718),(.0,.679),
             (.0,.661),(.046,.624),(.064,.603),(.058,.575),(.0,.531),(-.024,.528)]
    for a,b in ((-8,fence_end),(terminal,math.floor(begin[0])),
                (math.ceil(begin[1]),math.floor(end[0])),
                (guard,guard+4),(restart,511.7)):
        # Ramp the leading W beam down over four metres. Its first upright
        # belongs at the full-height end of the slope.
        slope=4 if a in (terminal,restart) else 0
        # The last run ends at the south join: ramp it into a terminal too,
        # clear of the procedural rail that restarts at 1358 m.
        tail=4 if b==511.7 else 0
        # The rising run at 28 m overlaps the raised rail and starts at
        # ground level (Tools/road-audit.md). The others ramp only 0.45 m,
        # so the beam stays clear of the ground, rides on short posts and
        # ends in a closed plate: a full 0.84 m drop buried its end along
        # the kerb at 1300 m, where it read as a floating bar.
        fall=.21 if a==terminal else .1125
        def drop(s):
            return fall*max(0,a+slope-s)+.1125*max(0,s-b+tail)
        rows=[*range(a,math.ceil(b),2),b]
        if slope or tail:
            rows=sorted({*rows,*(x for x in range(a,math.ceil(b)+1)
                                 if x<=a+slope or x>=b-tail),b})
        strip('Steel W beam',zinc,[[at(s,beam_offset(s,a)+du,h-drop(s)) for du,h in profile]
            # at() is linear between the 2 m stations: 1 m rows added nothing
            # except along the ramps, which bend at the posts.
            for s in rows])
        if b==fence_end:
            continue
        for s in range(a+slope,math.floor(b-tail)+1,4):
            slab('Post',zinc,s,barrier(s)-.06,.341,.06,.055,.427)
            slab('Bolt',zinc,s,barrier(s)+.011,.67,.017,.018,.016)
        # Posts under the ramps, cut to the beam, and the end plates.
        for s,end in ([(a+x,x==0) for x in (0,2)] if slope and a!=terminal else [])+\
                     ([(b-x,x==0) for x in (2,0)] if tail else []):
            top=.768-drop(s)
            slab('Post',zinc,s,barrier(s)-.06,(top-.086)/2,.06,.055,(top+.086)/2)
            if end:
                d=.02 if s==a else -.02
                slab('Beam end',zinc,s+d,beam_offset(s,a)+.02,.672-drop(s),.02,.06,.15)

    def pole(path,radii,axis,name="Lamp standards",mat=zinc):
        rows=[]
        for j,(p,radius) in enumerate(zip(path,radii)):
            tangent=(path[min(j+1,len(path)-1)]-path[max(j-1,0)]).normalized()
            right=tangent.cross(axis).normalized()
            rows.append([p+radius*(axis*cos(i*pi/5)+right*sin(i*pi/5)) for i in range(11)])
        strip(name,mat,rows,True)

    # Broad chamfered kerb with recessed transverse seams.
    profile=[(-.38,-.08),(-.38,.16),(-.355,.185),(.20,.185),(.23,.155),(.23,-.08)]
    for s in range(-8,fence_end,2):
        rows=[[at(t,barrier(t)+u,h) for u,h in profile]
              for t in (s+.006,s+1,s+1.994)]
        strip('Rail plinth',concrete,rows)
        solid('Rail plinth',concrete,rows[0],[tuple(range(6))])
        solid('Rail plinth',concrete,rows[-1],[tuple(reversed(range(6)))])
    for s in range(-7,fence_end,2):
        u=barrier(s)-.06
        slab('Baseplate',zinc,s,u,.197,.14,.125,.014)
        slab('Post',zinc,s,u,.764,.055,.055,.56)
        slab('Bolt',zinc,s,u+.071,.67,.017,.018,.016)
        for x in (-.094,.094):
            slab('Bolt',zinc,s+x,u+.079,.221,.015,.015,.012)
    tube=[at(s,barrier(s)-.06,1.34) for s in range(-8,fence_end+1)]
    pole(tube,[.038]*len(tube),Z,'Upper rail')

    # OSM 680850584 (parking aisle) and 174747698 (one-way link).
    # Negate the audit's right-positive offsets for Blender. Both crossings
    # are on these branches. Neither crosses the main dual carriageway.
    branch=[Vector(p) for p in [(-44.19,3.26),(-32.83,12.25),(-28.22,17.41),
                                (-21.51,25.90),(-22.83,19.15),(-22.81,14.66),
                                (-21.32,11.79),(-12.32,3.97)]]
    tangents=[(b-a).normalized() for a,b in zip(branch,branch[1:])]
    normals2=[Vector((-t.y,t.x)) for t in tangents]
    miters=[normals2[0]]
    for a,b in zip(normals2,normals2[1:]):
        miters.append((a+b)/(1+a.dot(b)))
    miters.append(normals2[-1])
    rows=[]
    for i,(a,b) in enumerate(zip(branch,branch[1:])):
        n=math.ceil((b-a).length/.6)
        for j in range(n+int(i==len(branch)-2)):
            c=a.lerp(b,j/n)
            m=miters[i].lerp(miters[i+1],j/n)
            # Bevel the acute outer tip where both ways meet.
            m_outer=m.normalized()*min(1.3,m.length)
            rows.append([at(*(c+(m_outer if w>0 else m)*w),h) for w,h in
                         ((-2.13,-.066),(-2,-.012),(0,-.012),(2,-.012),(2.13,-.066))])
    strip('Inland approach',old,rows)

    # Paint widths, pole offsets and facing are inferred. The signal nodes
    # locate control points over road axes, not physical mast foundations.
    for i in (2,5):
        n=miters[i].normalized()
        t=Vector((n.y,-n.x))
        for j in range(-2,3):
            centre=branch[i]+n*(j*.63)
            strip('Approach crossings',paint,
                  [[at(*(centre+t*x+n*y),-.004) for y in (-.17,.17)]
                   for x in (-1.25,-.625,0,.625,1.25)])

    # Estimated raised refuge within the 2 m median. Keep the main mast
    # and its footing off the travelled lanes and away from the junctions.
    island=[]
    for radius,h in ((.73,-.06),(.73,.165),(.675,.22)):
        ring=[at(-31.06+1.9*end+radius*cos(j*pi/8),radius*sin(j*pi/8),h)
              for end,start in ((1,-4),(-1,4)) for j in range(start,start+9)]
        island.append(ring+[ring[0]])
    strip('Mast refuge',concrete,island,True)
    solid('Mast refuge',concrete,island[-1][:-1],[tuple(range(18))])

    housing=material('Signal casing',(.018,.023,.024),.54)
    lenses=[material('Signal '+name,rgb,.28) for name,rgb in
            [('red',(.21,.012,.006)),('amber',(.19,.08,.004)),('green',(.006,.095,.058))]]
    for c,foot,orientation in [(branch[1],branch[1]+miters[1]*2.55,-1),
                               (Vector((-31.06,4.60)),Vector((-31.06,0)),-1),
                               (branch[6],branch[6]+miters[6]*2.78,1)]:
        # Main and turn-link traffic approach from the start. The aisle
        # head faces the junction with the through road.
        base=at(*foot,0)
        top=at(*c,6.25)
        right=(top-base).xy.to_3d().normalized()
        facing=Z.cross(right)*orientation
        across=Z.cross(facing)
        elbow=base+Z*(top.z-base.z)
        pole([base-.16*Z,base+.22*Z,elbow-.28*Z,elbow+.08*Z],
             [.129,.113,.071,.071],facing,'Signal poles')
        pole([elbow,top],[.081,.058],Z,'Signal arms')
        slab('Mast footings',concrete,*foot,.19 if foot.y==0 else 0,.24,.24,.115)
        centre=top-.585*Z
        corners=[centre+across*x+Z*z for x,z in
                 [(-.185,-.51),(-.13,-.565),(.13,-.565),(.185,-.51),
                  (.185,.51),(.13,.565),(-.13,.565),(-.185,.51)]]
        solid('Signal backs',housing,[p+facing*d for d in (-.1,.1) for p in corners],
              [tuple(reversed(range(8))),tuple(range(8,16))]+
              [(j,(j+1)%8,(j+1)%8+8,j+8) for j in range(8)])
        for k,lens in enumerate(lenses):
            centre_lens=centre+Z*(.35-k*.35)+facing*.105
            ring=[across*cos(j*pi/6)+Z*sin(j*pi/6) for j in range(13)]
            solid('Signal lens '+str(k),lens,[centre_lens+v*.121 for v in ring[:-1]],
                  [tuple(range(12))])
            strip('Signal visors',housing,
                  [[centre_lens+v*r+facing*x for v in ring[:7]]
                   for x,r in ((0,.146),(.162,.137),(.162,.125),(0,.13))])

    # A pale post behind the short guard and a timber pole farther back.
    timber=material('Utility timber',(.123,.072,.042),.88,0,9)
    cable=material('Cable jacket',(.028,.026,.023),.8)
    p=at(guard+.65,-7.52,0)
    q=at(guard+2.2,-11.5,0)
    pole([p-.20*Z,p+8.9*Z],[.145,.095],Vector((1,0,0)),'Utility standard',concrete)
    pole([q-.20*Z,q+8.7*Z],[.136,.106],Vector((1,0,0)),'Timber pole',timber)
    slab('Crossarm',zinc,guard+.65,-7.52,8.45,.76,.065,.063)
    slab('Utility box',zinc,guard+2.2,-11.29,3.35,.17,.108,.32)
    for x in (-.52,.52):
        start=at(guard+.65+x,-7.52,8.45)
        run=[start.lerp(q+8.38*Z,t/12)-Z*(.012*t*(12-t)) for t in range(13)]
        pole(run,[.015]*len(run),Z,'Utility lines',cable)
        # Dated views at 350, 400 and 500 m establish the overhead span.
        # Carry the far end into the hillside beyond the visible crest.
        # Wire spacing and sag are estimates, as on the short seaward run.
        inland=at(guard+.65+x,45,10.)
        span=[start.lerp(inland,t/20)-Z*(.014*t*(20-t)) for t in range(21)]
        pole(span,[.015]*len(span),Z,'Utility lines',cable)

    # Unlit single-arm steel fixtures. The reference establishes their form
    # and side of road, while spacing, dimensions and mountings are estimates.
    glass=material('Porcelain diffuser',(.65,.64,.6),.36)
    # Flank the gravel opening without obstructing either service link.
    lamp_offsets={125:120,161:166}
    for station in range(17,500,36):
        s=lamp_offsets.get(station,station)
        d,l=frame(s//2)
        d=l.cross(Z).normalized()
        u=7.48+median(s)
        p=at(s,u,0)
        slab('Footings',concrete,s,u,0,.21,.21,.105)
        pole([p+Z*h-l*x for x,h in [(0,.08),(0,.38),(0,.42),(0,7.45),
              (.025,7.62),(.09,7.76),(.21,7.88),(.35,7.96),(.54,8.),(1.65,8.12)]],
             [.098,.098,.078,.044,.041,.04,.04,.039,.038,.037],d)
        slab('Light housing',zinc,s,u-1.89,8.111,.161,.337,.063)
        slab('Optics',glass,s,u-1.89,8.032,.14,.274,.031)

    # March 2025 Street View confirms both assemblies. Locations and
    # dimensions are approximate, see Tools/road-audit.md.
    red=material('Speed border',(.655,.018,.011),.55)
    ink=material('Speed numerals',(.009,.01,.011),.78)
    yellow=material('Warning amber',(.95,.50,.018),.55)
    # March 2025, station 200. Only the rear silhouette of the inland
    # triangle is confirmed. The face is left plain. Reuse the outline
    # of the southbound warning plate without assigning its symbol.
    outline=[(-.44,.37),(.44,.37),(.455,.397),(.015,1.15),
             (-.015,1.15),(-.455,.397)]
    post=at(216,7.54,0)
    _,left=frame(108)
    axis=left.cross(Z).normalized()
    pole([post-Z*.14,post+Z*2.24],[.039,.039],axis,'Inland sign post')
    back=[post+axis*.049+left*x+Z*(1.28+z) for x,z in outline]
    front=[p+axis*.012 for p in back]
    solid('Inland sign',zinc,back+front,[tuple(reversed(range(6))),tuple(range(6,12))]+[
        (j,(j+1)%6,(j+1)%6+6,j+6) for j in range(6)])
    for height,width in ((1.81,.285),(2.09,.134)):
        slab('Inland sign clips',zinc,216.035,7.54,height,.013,width,.021)

    def speed_sign(s,warning=False):
        _,l=frame(s//2)
        d=l.cross(Z).normalized()
        p=at(s,-7.68 if warning else -7.47,0)
        pole([p-Z*.12,p+Z*(2.83 if warning else 2.55)],[.042,.042],d)
        origin=p+Z*(1.86 if warning else 2.265)
        def disk(radius,depth):
            return [origin-d*depth+radius*(-l*cos(i*pi/24)+Z*sin(i*pi/24)) for i in range(48)]
        rim=disk(.354,.052)
        back=disk(.354,.044)
        solid('Speed reverse',zinc,back,[tuple(reversed(range(48)))])
        # Close the exposed metal edge between the back plate and painted face.
        strip('Speed reverse',zinc,list(zip(back+[back[0]],rim+[rim[0]])))
        solid('Speed rim',red,rim,[tuple(range(48))])
        solid('Speed face',glass,disk(.28,.056),[tuple(range(48))])
        centre=origin-d*.061
        zero=[]
        for i in range(33):
            a=i*pi/16
            zero.append([centre-l*(.104+x*cos(a))+Z*y*sin(a)
                         for x,y in ((.082,.153),(.038,.113))])
        strip('Speed value',ink,zero)
        five=[(-.036,.145),(-.168,.145),(-.178,-.012),(-.14,-.012),(-.132,.004),
              (-.108,.01),(-.081,.001),(-.071,-.021),(-.071,-.078),(-.086,-.101),
              (-.104,-.108),(-.125,-.104),(-.141,-.082),(-.185,-.082),(-.174,-.116),
              (-.148,-.142),(-.109,-.152),(-.071,-.145),(-.04,-.121),(-.026,-.081),
              (-.026,-.014),(-.042,.024),(-.071,.048),(-.108,.052),(-.137,.043),
              (-.132,.103),(-.036,.103)]
        solid('Speed value',ink,[centre-l*u+Z*h for u,h in five],[tuple(range(len(five)))])
        if warning:
            # The triangle almost touches the top of the disc. Keep the
            # back plate, rim and symbol separate as their own material slots.
            def panel(coords,depth):
                return [origin-d*depth-l*x+Z*z for x,z in coords]
            back=panel(outline,.044)
            rim=panel(outline,.052)
            solid('Warning reverse',zinc,back,[tuple(reversed(range(6)))])
            strip('Warning reverse',zinc,list(zip(back+[back[0]],rim+[rim[0]])))
            solid('Warning border',red,rim,[tuple(range(6))])
            solid('Warning face',yellow,panel([(-.306,.462),(.306,.462),(0,.992)],.056),[(0,1,2)])
            bar=[(-.011,.594),(.011,.594),(.035,.796),(.024,.82),
                 (0,.83),(-.024,.82),(-.035,.796)]
            dot=[(.029*cos(i*pi/10),.535+.029*sin(i*pi/10)) for i in range(20)]
            for shape in (bar,dot):
                solid('Warning symbol',ink,panel(shape,.061),[tuple(range(len(shape)))])
    speed_sign(110)
    speed_sign(316,warning=True)
    for name,(v,f,mat) in batches.items():
        obj=mesh(name,v,f,mat)
        if name=='Distant carriageway':
            uv=obj.data.uv_layers.new(name='Road')
            for loop in obj.data.loops:
                i,j=divmod(loop.vertex_index,4)
                uv.data[loop.index].uv=(i/250,(-.0125,0,1,1.0125)[j])
        if name=='Steel W beam':
            obj.modifiers.new('Section','SOLIDIFY').thickness=.006


def sea():
    coast.headlands()
    water=material('Aegean',(.014,.09,.124),.16,.32,.75)
    mesh('Saronic Gulf',[(-7500,-8000,0),(8000,-8000,0),(8000,3500,0),(-7500,3500,0)],[(0,1,2,3)],water)
    m=material('Hazy limestone',(.29,.25,.26))
    t=m.node_tree
    glow=t.nodes.new('ShaderNodeEmission');glow.inputs[0].default_value=(.44,.34,.32,1)
    t.links.new(glow.outputs[0],t.nodes.get('Material Output').inputs[0])
    for k in range(8):
        a=-2.7+k*.5
        v=[];f=[]
        for i in range(141):
            # Stagger adjoining ridges where their ends overlap. A continuous
            # height profile avoids a pixel-scale sawtooth against the sky.
            u=i/140;angle=a+u*.56;d=3900+360*(k%2)+150*sin(i*.045+k)+10*cos(i*.16)
            z=(73+28*sin(i*.09+4*k)+8*cos(i*.23+k)+2*sin(i*.47+k))*sin(pi*u)**.86
            for r,h in [(d-480,-2),(d,z)]:v.append((r*cos(angle),r*sin(angle),h))
            if i:
                t=i*2;f.append((t-2,t-1,t+1,t))
        ob=mesh('Distant ridge',v,f,m)
        for face in ob.data.polygons:face.use_smooth=True
        coast.haze_normals(ob,.14)

def light(s):
    w=bpy.data.worlds.new('Late afternoon');s.world=w;w.use_nodes=True
    tree=w.node_tree;bg=tree.nodes.get('Background')
    # Warm horizon and broad cool skylight. An analytic sun also shows in the clear coat.
    ray=tree.nodes.new('ShaderNodeTexCoord').outputs['Generated']
    axis=tree.nodes.new('ShaderNodeSeparateXYZ')
    tree.links.new(ray,axis.inputs[0])
    ramp=tree.nodes.new('ShaderNodeValToRGB')
    colors=ramp.color_ramp
    colors.interpolation='EASE'
    colors.elements[0].color=(1.8,.67,.31,1)
    colors.elements[1].color=(.11,.22,.57,1)
    for pos,col in [(.05,(2.15,1.12,.49)),(.14,(.91,.65,.62)),(.35,(.32,.44,.74))]:
        colors.elements.new(pos).color=(*col,1)
    tree.links.new(axis.outputs[2],ramp.inputs[0])
    delta=tree.nodes.new('ShaderNodeVectorMath');delta.operation='DISTANCE'
    delta.inputs[1].default_value=Vector((.777,-.63,.067)).normalized()
    tree.links.new(ray,delta.inputs[0])
    value=ramp.outputs[0]
    for rad,bright in [(.48,1.5),(.12,3.),(.014,65.)]:
        fall=tree.nodes.new('ShaderNodeMapRange')
        fall.inputs[2].default_value=rad;fall.inputs[1].default_value=rad*.88 if rad<.02 else 0
        fall.inputs[3].default_value=1;fall.inputs[4].default_value=0
        tree.links.new(delta.outputs['Value'],fall.inputs[0])
        add=tree.nodes.new('ShaderNodeMixRGB');add.blend_type='ADD'
        add.inputs[2].default_value=(bright,bright*.55,bright*.22,1)
        tree.links.new(fall.outputs[0],add.inputs[0]);tree.links.new(value,add.inputs[1])
        value=add.outputs[0]
    tree.links.new(value,bg.inputs[0]);bg.inputs[1].default_value=.78
    sun=bpy.data.lights.new('Rim','SUN');sun.energy=3.5;sun.angle=.065;sun.color=(1,.53,.26)
    o=bpy.data.objects.new('Sun',sun);bpy.context.collection.objects.link(o)
    o.rotation_euler=Vector((-.777,.63,-.086)).to_track_quat('-Z','Y').to_euler()
    s.view_settings.view_transform='Filmic';s.view_settings.exposure=.14
    s.view_settings.look='Medium High Contrast'

def main():
    global points
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    out=Path(args[0]).resolve() if args else base.parent/'.scratch'
    out.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with (base.parent/'Content/Route.csv').open() as file:
        points=[Vector((float(x),-float(y),float(z))) for x,y,z in list(csv.reader(file))[1:]]
    s=bpy.context.scene
    coast.build(points);road();sea()
    car=roadster.build();bpy.context.view_layer.update()
    light(s)
    cam=bpy.data.cameras.new('Camera');cam.clip_end=9500
    s.camera=bpy.data.objects.new('Camera',cam);s.collection.objects.link(s.camera)
    s.render.engine='CYCLES';s.cycles.samples=int(args[1]) if len(args)>1 else 6
    if hasattr(s.cycles,'use_denoising'):s.cycles.use_denoising=True
    s.cycles.max_bounces=5;s.render.resolution_percentage=100
    s.render.resolution_x=int(args[2]) if len(args)>2 else 960;s.render.resolution_y=s.render.resolution_x*9//16
    s.render.image_settings.file_format='JPEG';s.render.image_settings.quality=95
    if 'cuda' in args:
        prefs=bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type='CUDA';prefs.get_devices()
        for dev in prefs.devices:dev.use=dev.type=='CUDA'
        assert any(d.use for d in prefs.devices)
        s.cycles.device='GPU'
    s.view_layers[0].cycles.use_denoising=True
    if hasattr(s.cycles,'denoiser'):s.cycles.denoiser='OPTIX' if 'cuda' in args and bpy.app.version < (3,0,0) else 'OPENIMAGEDENOISE'
    for name,i,x,y,h,tx,ty,tz,focal in [
        ('chase',20,-8,1.9,2.15,4,-.25,.84,35),
        ('detail',106,-5.1,3.42,1.07,-.56,0,.72,48),
        ('bay',106,-6.5,4.4,1.45,.5,-.6,.94,40),
        ('front',143,6.4,3.6,1.18,.4,-.4,.83,44),
        ('above',113,-42,62,35,7,-11,0,32),
        ('cockpit',26,-.615,.362,1.117,10,.36,.05,20)]:
        if not ('all' in args or name in args):continue
        d,l=frame(i);p=points[i]-(4.875+max(0.,1.-i*2/54.))*l
        car.location=p+.012*Z;car.rotation_euler=d.to_track_quat('X','Z').to_euler()
        pos=p+x*d+y*l+Z*h
        s.camera.location=pos;cam.lens=focal
        s.camera.rotation_euler=(p+tx*d+ty*l+tz*Z-pos).to_track_quat('-Z','Y').to_euler()
        s.render.filepath=str(out/(name+'.jpg'));bpy.ops.render.render(write_still=True)
if __name__=='__main__':main()
