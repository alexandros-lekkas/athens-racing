"""A repeatable softbox test for checking curvature and panel alignment."""
import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
from scene import material, mesh
import roadster

def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.render.resolution_percentage=100
    scene.render.resolution_x=1400
    scene.render.resolution_y=788
    scene.render.image_settings.file_format='JPEG'
    scene.render.image_settings.quality=95
    scene.cycles.samples=16
    scene.cycles.max_bounces=6
    scene.cycles.use_denoising=True
    scene.view_layers[0].cycles.use_denoising=True
    scene.world=bpy.data.worlds.new('Cove')
    scene.world.color=(.04,.055,.08)
    scene.view_settings.view_transform='Filmic'
    scene.view_settings.look='Medium High Contrast'
    ground=material('Slate',(.122,.132,.155),.39)
    mesh('Floor',[(-100,-100,0),(100,-100,0),(100,100,0),(-100,100,0)],[(0,1,2,3)],ground)
    roadster.build()
    def strip(name,p,width,height,power,color):
        light=bpy.data.lights.new(name,'AREA')
        light.shape='RECTANGLE'
        light.size=width
        light.size_y=height
        light.energy=power
        light.color=color
        obj=bpy.data.objects.new(name,light)
        scene.collection.objects.link(obj)
        obj.location=p
        obj.rotation_euler=(Vector((0,0,.65))-Vector(p)).to_track_quat('-Z','Y').to_euler()
    strip('Top',(0,.15,5),7,2.8,590,(1,.95,.89))
    strip('Belt',(0,-3.5,2.6),8,.56,520,(.8,.89,1))
    strip('Window',(.45,5,3.1),6,1.15,310,(.78,.9,1))
    strip('Edge',(-4,-1.5,1.85),2,.48,90,(1,.79,.58))
    strip('Grille',(4.5,0,1.95),4.1,.9,250,(1,.95,.92))
    camera=bpy.data.cameras.new('Photo')
    scene.camera=bpy.data.objects.new('Body continuity',camera)
    scene.collection.objects.link(scene.camera)
    return scene

def main():
    args=sys.argv[sys.argv.index('--')+1:]
    folder=Path(args[0]).resolve()
    folder.mkdir(parents=True,exist_ok=True)
    scene=setup()
    views=[('rear',(-6.9,4.2,1.83),(.05,0,.63),57),
           ('nose',(6.9,4.2,1.55),(.05,0,.63),57),
           ('profile',(0,8.2,1.3),(.02,0,.67),56),
           ('rim',(-2.8,3.3,.78),(-1.2,.82,.46),69)]
    for name,p,aim,lens in views:
        if len(args)>1 and name not in args: continue
        scene.camera.location=p
        scene.camera.rotation_euler=(Vector(aim)-Vector(p)).to_track_quat('-Z','Y').to_euler()
        scene.camera.data.lens=lens
        scene.render.filepath=str(folder/(name+'.jpg'))
        bpy.ops.render.render(write_still=True)
if __name__=='__main__':main()
