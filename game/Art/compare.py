"""Render the Z4 from the reference-model cameras (car-reference lane).

usage: .venv/bin/python Art/compare.py -- cameras.json out_dir [view,...] [--paint grey|black] [--mask] [--samples N]
cameras.json maps view name to {pos, tgt, fov}: positions in metres in the car frame
(+X forward, +Y left, +Z up) whose origin is the centre of the bounding box in X and Y
at the lowest point, and a vertical field of view in degrees. Masks are alpha silhouettes.
"""
import json, math, sys
from pathlib import Path
import bpy
from mathutils import Vector
sys.path.insert(0, str(Path(__file__).resolve().parent))
import roadster

args = sys.argv[sys.argv.index('--')+1:]
cams = json.load(open(args[0]))
out = Path(args[1]).resolve(); out.mkdir(parents=True, exist_ok=True)
rest = args[2:]
pos_args = [a for i, a in enumerate(rest) if not a.startswith('--') and not (i and rest[i-1] in ('--paint', '--samples'))]
want = set(pos_args[0].split(',')) if pos_args and not pos_args[0].isdigit() else None
opt = lambda k, d=None: args[args.index(k)+1] if k in args else d
paint = opt('--paint', 'black'); mask = '--mask' in args; zebra = '--zebra' in args; samples = int(opt('--samples', '24'))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
roadster.build()
if zebra:
    paint = 'grey'
if paint == 'grey':
    m = bpy.data.materials['Z4_CarbonBlack']
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (.32, .33, .35, 1)
    p.inputs['Metallic'].default_value = .55
    p.inputs['Roughness'].default_value = .3
# car frame: bounding box centre in X and Y, lowest point in Z
dg = bpy.context.evaluated_depsgraph_get()
lo = Vector((1e9,)*3); hi = -lo
for o in scene.objects:
    if o.type != 'MESH': continue
    e = o.evaluated_get(dg); me = e.to_mesh()
    for v in me.vertices:
        w = o.matrix_world @ v.co
        lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    e.to_mesh_clear()
origin = Vector(((lo.x+hi.x)/2, (lo.y+hi.y)/2, lo.z))
print('frame origin', tuple(round(c, 4) for c in origin), 'bbox', tuple(round(c, 4) for c in hi-lo))
scene.render.engine = 'CYCLES'
scene.cycles.samples = 1 if mask else samples
scene.cycles.use_denoising = not mask
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.render.film_transparent = mask
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA' if mask else 'RGB'
scene.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in scene.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
world = bpy.data.worlds.new('Studio'); scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (.62, .63, .65, 1); bg.inputs['Strength'].default_value = .9
if zebra:
    # Horizontal stripes on the sky, mirror paint: reflections show surface fairness.
    nt = world.node_tree; tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    mth = nt.nodes.new('ShaderNodeMath'); mth.operation = 'SINE'; mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = 60; gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0
    nt.links.new(tc.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs[2], mul.inputs[0])
    nt.links.new(mul.outputs[0], mth.inputs[0]); nt.links.new(mth.outputs[0], gt.inputs[0]); nt.links.new(gt.outputs[0], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1.5
    pb = bpy.data.materials['Z4_CarbonBlack'].node_tree.nodes['Principled BSDF']
    pb.inputs['Metallic'].default_value = 1; pb.inputs['Roughness'].default_value = .04
    pb.inputs['Base Color'].default_value = (.9, .9, .9, 1)
floor = bpy.data.meshes.new('Floor'); floor.from_pydata([(-60,-60,0),(60,-60,0),(60,60,0),(-60,60,0)], [], [(0,1,2,3)])
fo = bpy.data.objects.new('Floor', floor); scene.collection.objects.link(fo)
fm = bpy.data.materials.new('FloorGrey'); fm.use_nodes = True
fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.5, .5, .52, 1)
floor.materials.append(fm)
fo.location = origin
if mask or zebra: fo.hide_render = True
for name, p, size, energy in ([] if zebra else [('Top', (0, 0, 6), 9, 900), ('Front', (7, 2, 3), 5, 400), ('Back', (-7, 2, 3), 5, 300)]):
    L = bpy.data.lights.new(name, 'AREA'); L.size = size; L.energy = energy
    o = bpy.data.objects.new(name, L); scene.collection.objects.link(o)
    o.location = origin + Vector(p)
    o.rotation_euler = (origin + Vector((0, 0, .6)) - o.location).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); scene.collection.objects.link(cam); scene.camera = cam
cam.data.sensor_fit = 'VERTICAL'
cam.data.clip_end = 500
for name, c in cams.items():
    if want and name not in want: continue
    P = origin + Vector(c['pos']); T = origin + Vector(c['tgt'])
    cam.location = P
    cam.rotation_euler = (T-P).to_track_quat('-Z', 'Y').to_euler()
    cam.data.angle_y = math.radians(c['fov'])
    scene.render.filepath = str(out/(('mask-' if mask else 'zebra-' if zebra else '')+name+'.png'))
    bpy.ops.render.render(write_still=True)
    print('rendered', name, flush=True)
