"""Fixed perspective studies aligned to the owner's photos, in crop pixels."""
import sys, math
from pathlib import Path
import bpy
from mathutils import Vector, Quaternion
sys.path.insert(0,str(Path(__file__).resolve().parent))
import studio
from scene import material
a=sys.argv[sys.argv.index('--')+1:]
folder=Path(a[0]).resolve()
folder.mkdir(exist_ok=True,parents=True)
s=studio.setup()
s.cycles.samples=int(a[1])
for o in list(s.objects):
    if o.type=='LIGHT':bpy.data.objects.remove(o,do_unlink=True)
s.world.use_nodes=True
t=s.world.node_tree
bg=t.nodes.get('Background')
tex=t.nodes.new('ShaderNodeTexCoord')
sep=t.nodes.new('ShaderNodeSeparateXYZ')
t.links.new(tex.outputs['Normal'],sep.inputs[0])
r=t.nodes.new('ShaderNodeMapRange')
r.inputs[1].default_value=-1
t.links.new(sep.outputs[2],r.inputs[0])
ramp=t.nodes.new('ShaderNodeValToRGB')
t.links.new(r.outputs[0],ramp.inputs[0])
t.links.new(ramp.outputs[0],bg.inputs[0])
cr=ramp.color_ramp
cr.elements.remove(cr.elements[1])
cr.elements[0].color=(.15,.28,.53,1)
for h,c in [(.32,(.37,.56,.91)),(.47,(.8,.94,1.2)),(.487,(.38,.48,.66)),(.494,(.045,.05,.062)),(.53,(.02,.023,.03)),(.56,(.22,.18,.14)),(.65,(.5,.45,.4))]:
    cr.elements.new(h).color=(*c,1)
s.objects['Floor'].data.materials[0]=material('Pale stone',(.35,.335,.31),.85,noise=58)
sun=bpy.data.lights.new('Attica','SUN')
sun.energy=3.9
sun.angle=.023
o=bpy.data.objects.new('Attica',sun)
s.collection.objects.link(o)
o.rotation_euler=Vector((-.46,.48,-.92)).to_track_quat('-Z','Y').to_euler()
s.view_settings.exposure=-.88
# Frame width, height, principal point, angle, elevation, focal length, roll and distance.
views={'low':(1120,612,601,323,25.1,4,4700,-2.4,16.05),
       'high':(1500,910,716,370,-37.58,14.05,6290,-1.8,16.2),
       'head':(860,570,429,247,-.45,4.1,4200,-.55,13.6),
       'tail':(1140,740,634,303,-163,7.5,2000,.9,6.32),
       # Night side study. 1380 x 540 at (0,846) in the 1500 x 2000 owner photo.
       'side':(1380,540,696,267,86,2.7,3976,-.35,15.2)}
for name,(w,h,cx,cy,az,el,f,b,dist) in views.items():
    if len(a)>2 and name not in a:continue
    # Use a low sun for the rear reference, overhead sun for the front.
    o.rotation_euler=Vector((-.84,-.29,-.23) if name=='tail' else (-.46,.48,-.92)).to_track_quat('-Z','Y').to_euler()
    sun.energy=1.0 if name=='tail' else 3.9
    s.view_settings.exposure=-1.7 if name=='tail' else -.88
    if name=='side':
        # Mixed overhead court lamps and warm spill from the road.
        s.render.threads_mode='FIXED'
        s.render.threads=3
        sun.energy=0
        bg.inputs['Strength'].default_value=.14
        s.view_settings.exposure=-1
        for label,pos,energy,size,color in [
                ('Floodlights',(-2.6,-3,5),850,1.8,(.84,.91,1)),
                ('Street light',(3,3,4),530,1.4,(1,.75,.55)),
                ('Court bounce',(-1.7,5,1.8),170,4,(.8,.88,1))]:
            lamp=bpy.data.lights.new(label,'AREA')
            lamp.energy,lamp.size,lamp.color=energy,size,color
            obj=bpy.data.objects.new(label,lamp)
            s.collection.objects.link(obj)
            obj.location=pos
            obj.rotation_euler=(Vector((0,0,.65))-Vector(pos)).to_track_quat('-Z','Y').to_euler()
    cam=s.camera
    az,el=map(math.radians,(az,el))
    direction=Vector((math.cos(az)*math.cos(el),math.sin(az)*math.cos(el),math.sin(el)))
    cam.location=direction*dist+Vector((0,0,.65))
    cam.rotation_euler=( (-direction).to_track_quat('-Z','Y') @ Quaternion((0,0,1),math.radians(b))).to_euler()
    cam.data.lens=36*f/w
    cam.data.shift_x=.5-cx/w
    cam.data.shift_y=(cy-h/2)/w
    s.render.resolution_x=w
    s.render.resolution_y=h
    s.render.filepath=str(folder/(name+'.jpg'))
    bpy.ops.render.render(write_still=True)
