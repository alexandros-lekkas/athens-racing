"""Blender profile check. blender -b --factory-startup -P Art/rim_study.py -- 772"""
from pathlib import Path
import sys
import bpy
from mathutils import Vector
from math import sin, cos, pi

root = Path(__file__).resolve().parent
sys.path.insert(0, str(root))
import wheels as w

style = sys.argv[-1]
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 5
scene.cycles.max_bounces = 2
scene.render.resolution_x = 1320
scene.render.resolution_y = 660
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'JPEG'
scene.render.image_settings.quality = 92
scene.render.filepath = str(root.parent/'.scratch'/('study-'+style+'.jpg'))
scene.world = bpy.data.worlds.new('Backdrop')
scene.world.color = (.16, .19, .23)
bpy.ops.object.camera_add(location=(0, 3, 0), rotation=(-pi/2, 0, pi))
camera = scene.camera = bpy.context.object
camera.rotation_euler = Vector((0, -1, 0)).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 1.49
for x, y, z, power, size in [(-1, 1, 1, 46, 1.2), (1, 2, .3, 55, .65), (.5, -.3, 1.5, 68, .8)]:
    bpy.ops.object.light_add(type='AREA', location=(x, y, z))
    light = bpy.context.object
    light.data.energy = power
    light.data.size = size
    light.rotation_euler = (-light.location).to_track_quat('-Z', 'Y').to_euler()
base = {'772': (.16, .15, .14), '798': (.09, .095, .1), '799': (.009, .011, .015)}[style]
w.paint.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*base, 1.)
for low in [True, False]:
    face = w.face(style, low)
    print('Face', style, 'low' if low else 'high', sum(len(f)-2 for f in face.faces), 'triangles')
caliper = w.Part()
caliper.grid(w.blue, [[w.point(pi+t, r, h) for r,h in [
    (127,-52),(124,-42),(130,-34),(158,-31),(185,-36),(193,-43),(193,-69),(185,-74)]]
    for t in w.line(-.37,.37,16)])
for i,part in enumerate([face, w.hub(False), w.tyre('18' if style == '798' else '19', 0, False), caliper]):
    obj = part.object('Study'+str(i), None)
    other = obj.copy()
    bpy.context.collection.objects.link(other)
    obj.location.x = .37
    other.location.x = -.35
    other.rotation_euler = (.20, 0, -.66)
bpy.ops.render.render(write_still=True)
