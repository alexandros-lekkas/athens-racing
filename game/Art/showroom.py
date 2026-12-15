"""Export a standalone, orbitable model for visual review outside the editor."""
from pathlib import Path
import sys
import bpy
sys.path.insert(0,str(Path(__file__).resolve().parent))
import roadster
bpy.ops.wm.read_factory_settings(use_empty=True)
car=roadster.build()
for mat in bpy.data.materials:
    if mat.name=='Z4_Windscreen':
        mat.surface_render_method='BLENDED'
path=Path(sys.argv[-1]).resolve()
bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_cameras=False,
                         export_attributes=True,export_lights=False,export_animations=False,export_yup=True)
