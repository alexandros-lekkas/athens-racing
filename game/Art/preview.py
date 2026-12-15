"""Bake the static road for a portable preview. Hero and wheels are separate.

The game shades the slice's ground, asphalt and paint with the procedural
course shaders and plants it with the procedural flora at load
(Tools/slice-fit.js), so the export leaves out the hand-made plants and
verge pebbles, the parts the game trims at load (Tools/road-joins.js) and
the per-material splits of the ground and rocks. Tones move to vertex
colours. Usage: .venv/bin/python Art/preview.py Generated/road.glb
"""
from pathlib import Path
import sys,csv,bpy,bmesh
from mathutils import Vector
from mathutils.kdtree import KDTree
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'Art'))
import scene

def triangles(ob):
    return sum(len(p.vertices)-2 for p in ob.data.polygons)

def station(points):
    """(x,y) -> slice station in metres, by the nearest centreline sample."""
    tree=KDTree(len(points))
    for i,p in enumerate(points):tree.insert(p.xy.to_3d(),i)
    tree.balance()
    def project(c):
        _,i,_=tree.find(Vector((c.x,c.y,0)))
        a,b=points[max(0,i-1)],points[min(len(points)-1,i+1)]
        d=(b-a).xy.normalized()
        return 2*i+(c.xy-points[i].xy).dot(d)
    return project

def merge(ob,name,shade=None,white=False):
    """One material for the object; its slot colours (times an optional
    per-vertex shade) become a linear corner colour attribute."""
    me=ob.data
    colours=[tuple(m.diffuse_color[:3]) for m in me.materials]
    attr=me.color_attributes.new(name='Albedo',type='FLOAT_COLOR',domain='CORNER')
    data=[]
    for poly in me.polygons:
        c=colours[poly.material_index]
        for v in poly.vertices:
            k=shade[v] if shade else 1.
            data.extend((c[0]*k,c[1]*k,c[2]*k,1.))
    attr.data.foreach_set('color',data)
    for other in [a for a in me.color_attributes if a.name!='Albedo']:
        me.color_attributes.remove(other)
    me.color_attributes.active_color=me.color_attributes['Albedo']
    me.attributes.default_color_name='Albedo'
    if name in bpy.data.materials:
        bpy.data.materials[name].name=name+' (split)'
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(1,1,1,1) if white else (.8,.8,.8,1)
    mat.roughness=.9
    me.materials.clear()
    me.materials.append(mat)
    for poly in me.polygons:poly.material_index=0

def facets(mesh,angle):
    """Smooth within each facet group, sharp where the surface breaks by
    more than angle (radians, 0.7 is 40 degrees), so fracture planes read
    as planes, not lumps, and corners share normals elsewhere."""
    bm=bmesh.new();bm.from_mesh(mesh)
    for f in bm.faces:f.smooth=True
    for e in bm.edges:
        e.smooth=not(e.is_manifold and e.calc_face_angle(0)>angle)
    bm.to_mesh(mesh);bm.free()

def plain(ob,name):
    """One plain material and no colour attributes: the game's shader
    supplies the colour."""
    me=ob.data
    for a in list(me.color_attributes):me.color_attributes.remove(a)
    if name in bpy.data.materials:
        bpy.data.materials[name].name=name+' (split)'
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(1,1,1,1);mat.roughness=.92
    me.materials.clear();me.materials.append(mat)
    for poly in me.polygons:poly.material_index=0

def split(ob,material):
    """Move the faces of one material slot of ob into a new object."""
    slot=[m.name for m in ob.data.materials].index(material)
    part=ob.copy();part.data=ob.data.copy()
    for c in ob.users_collection:c.objects.link(part)
    for target,keep in ((ob,False),(part,True)):
        bm=bmesh.new();bm.from_mesh(target.data)
        doomed=[f for f in bm.faces if (f.material_index==slot)!=keep]
        bmesh.ops.delete(bm,geom=doomed,context='FACES')
        loose=[v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm,geom=loose,context='VERTS')
        bm.to_mesh(target.data);bm.free()
    return part

def slim(points):
    objects=bpy.data.objects
    before={o.name:triangles(o) for o in objects if o.type=='MESH'}
    # Trimmed or replaced at load: the extension carriageway, the dark
    # outer-lane repair (a dark rectangle at 1334 m) and crack seals (the
    # procedural asphalt shader draws its own sealed cracks).
    for name in ('Distant carriageway','Outer lane repair','Repair seams'):
        objects.remove(objects[name])
    # Paint beyond 0–500 m doubles the procedural markings and is trimmed at load.
    project=station(points)
    ob=objects['Thermoplastic']
    bm=bmesh.new();bm.from_mesh(ob.data)
    doomed=[f for f in bm.faces if not -.02<=project(f.calc_center_median())<=500.02]
    bmesh.ops.delete(bm,geom=doomed,context='FACES')
    bm.to_mesh(ob.data);bm.free()
    # Ground: one material. Contact shade under the old plants is dropped
    # with them; the game applies the course terrain shader to this mesh.
    ground=objects['Shore_Terrain']
    # The inland cut's bedded faces go to their own mesh, which the game
    # shades with the hills lane's limestone face material (Tools/slice-fit.js,
    # as the procedural rock cut). Named Shore_Terrain_* so everything that
    # samples the slice ground still finds it.
    cut=split(ground,'Attica_BeddedLimestone')
    plain(cut,'Attica_SliceCut')
    facets(cut.data,.7)
    cut.name='Shore_Terrain_Cut'
    merge(ground,'Attica_SliceGround')
    ground.name='Shore_Terrain_Ground'
    # Rocks: the hills lane's limestone at load (Tools/slice-fit.js), which
    # needs no vertex colours, collapsed to half the triangles.
    rocks=objects['Shore_Limestone']
    plain(rocks,'Attica_Calcite')
    rocks.name='Shore_Limestone_Rocks'
    mod=rocks.modifiers.new('Decimate','DECIMATE')
    mod.ratio=.5
    mod.use_collapse_triangulate=True
    depsgraph=bpy.context.evaluated_depsgraph_get()
    mesh=bpy.data.meshes.new_from_object(rocks.evaluated_get(depsgraph))
    rocks.modifiers.clear()
    facets(mesh,.7)
    old=rocks.data;rocks.data=mesh;bpy.data.meshes.remove(old)
    # Merge the remaining single-material parts by material (one draw call
    # each). Keep the named meshes the game and tests look up, the paint,
    # the sea and the hazy skyline as they are.
    keep=('Poseidonos','Saronic Gulf')
    groups={}
    for o in list(objects):
        if o.type!='MESH' or o.name in keep or o.name.startswith('Shore_'):continue
        mats=o.data.materials
        if len(mats)!=1 or mats[0].name.startswith(('Chalk','Hazy','Aegean')):continue
        groups.setdefault(mats[0].name,[]).append(o)
    for name,parts in groups.items():
        if len(parts)<2:continue
        with bpy.context.temp_override(active_object=parts[0],selected_editable_objects=parts,
                                       selected_objects=parts):
            bpy.ops.object.join()
        parts[0].name=name
    return before

if __name__=='__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with open(root/'Content/Route.csv') as f:
        scene.points=[Vector((float(x),-float(y),float(z))) for x,y,z in list(csv.reader(f))[1:]]
    scene.coast.build(scene.points,plants=False,pebbles=False)
    scene.road()
    scene.sea()
    slim(scene.points)
    for m in bpy.data.materials:
        # The live preview supplies its own procedural road and water shading.
        m.use_nodes=False
        m.use_backface_culling=False
    bpy.ops.export_scene.gltf(filepath=str(Path(sys.argv[-1]).resolve()),export_format='GLB',
                             export_apply=True,export_animations=False,export_yup=True,
                             **({'export_vertex_color':'ACTIVE'} if bpy.app.version >= (4,3,0) else {}))
