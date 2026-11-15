"""Render the locked reference views: blender -b portrait.blend -P render.py -- OUTPUT_DIR."""
import json
from pathlib import Path
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view

out = Path(sys.argv[sys.argv.index('--') + 1])
out.mkdir(parents=True, exist_ok=True)
baseline = json.loads(Path(__file__).with_name('before.json').read_text())
records = json.loads(bpy.data.texts['SOURCE · landmarks.json'].as_string())['images']
scene = bpy.context.scene
scene.render.resolution_x = scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.cycles.samples = 32
clay = bpy.data.materials.new('Neutral clay')
clay.use_nodes = True
bsdf = clay.node_tree.nodes['Principled BSDF']
bsdf.inputs['Base Color'].default_value = (.22, .22, .22, 1)
bsdf.inputs['Roughness'].default_value = .8
head = bpy.data.objects['Lera · FACE + approximate skull']
indices = {'eyeL': 33, 'eyeR': 263, 'nose': 1, 'lipL': 61, 'lipR': 291, 'chin': 152}
measured = {}
for record in records:
    name = Path(record['file']).stem
    if name not in baseline:
        continue
    scene.camera = bpy.data.objects['Portrait · ' + name]
    bpy.context.view_layer.update()
    surface = head.evaluated_get(bpy.context.evaluated_depsgraph_get())
    left, top, right, bottom = baseline[name]['box']
    errors = {}
    for label, index in indices.items():
        point = surface.matrix_world @ surface.data.vertices[index].co
        ndc = world_to_camera_view(scene, scene.camera, point)
        x, y, _ = record['landmarks'][index]
        errors[label] = [
            round(left + ndc.x * (right-left) - x * record['width'], 1),
            round(top + (1-ndc.y) * (bottom-top) - y * record['height'], 1),
        ]
    measured[name] = {**baseline[name], 'errors': errors}
    for mode, material in [('texture', None), ('clay', clay)]:
        scene.view_layers[0].material_override = material
        scene.render.filepath = str(out / f'{name}-{mode}.png')
        bpy.ops.render.render(write_still=True)
assert measured.keys() == baseline.keys()
(out / 'measure.json').write_text(json.dumps(measured, indent=2) + '\n')
