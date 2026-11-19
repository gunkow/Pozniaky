"""Cut Lera's textured bust into a capped, game-ready head. Run in Blender with -- model.glb."""
import sys
from math import radians
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector

OUT = Path(__file__).resolve().parents[1] / 'assets-source/lera/lera-head.glb'
source = Path(sys.argv[sys.argv.index('--') + 1]).expanduser()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
scan, = [o for o in bpy.context.scene.objects if o.type == 'MESH']
mesh = scan.data
mesh.transform(scan.matrix_world)
scan.parent = None
scan.matrix_world = Matrix.Identity(4)

# The T-shirt and hair share one surface and one material. Below the jaw the shirt
# is neutral black, while the neck and hair have a red/brown albedo.
def read(collection, field, width, dtype):
    values = np.empty(len(collection) * width, dtype=dtype)
    collection.foreach_get(field, values)
    return values.reshape(-1, width)

pos = read(mesh.vertices, 'co', 3, np.float32)
corners = read(mesh.loops, 'vertex_index', 1, np.int32).ravel()
shader = mesh.materials[0].node_tree
bsdf = shader.nodes.get('Principled BSDF')
tex = bsdf.inputs['Base Color'].links[0].from_node
mapping = tex.inputs['Vector'].links[0].from_node
uv = np.empty((len(pos), 2), np.float32)
uv[corners] = read(mesh.uv_layers.active.uv, 'vector', 2, np.float32)
uv *= mapping.inputs['Scale'].default_value[:2]
uv += mapping.inputs['Location'].default_value[:2]
width, height = tex.image.size
pixels = np.empty(width * height * 4, np.float32)
tex.image.pixels.foreach_get(pixels)
ix, iy = ((uv % 1) * (width, height)).astype(int).T
rgb = pixels.reshape(height, width, 4)[iy, ix, :3]
srgb = np.where(rgb < .0031308, 12.92 * rgb, 1.055 * rgb**(1 / 2.4) - .055)
red, green, blue = srgb.T * 255
keep = (pos[:, 2] > -.20) | ((pos[:, 2] > -.66) & (red - green > 9) & (red > 1.2 * blue))
del pixels, rgb, srgb, uv

# Vote over nearby samples to suppress isolated shirt texels and shadowed hair texels.
cells = np.floor((pos - pos.min(axis=0)) / .018).astype(int)
grid_size = tuple(cells.max(axis=0) + 1)
indices = np.ravel_multi_index(cells.T, grid_size)
votes = np.bincount(indices, weights=np.where(keep, 1, -1), minlength=np.prod(grid_size)).reshape(grid_size)
for axis in range(3):
    padded = np.pad(votes, [(1, 1) if n == axis else (0, 0) for n in range(3)])
    votes = sum(np.take(padded, np.arange(grid_size[axis]) + i, axis=axis) for i in range(3))
keep = votes.ravel()[indices] > 0
assert .50 < keep.mean() < .98, 'Expected a single textured bust with a dark shirt'

# The underside follows the tips of the hair. In the middle, reserve the oval
# neck cross-section even where the scan has no surface samples inside the neck.
cell_size = .021
origin = pos[:, :2].min(axis=0) - 2 * cell_size
cell = np.floor((pos[:, :2] - origin) / cell_size).astype(int)
floor = np.full(tuple(cell.max(axis=0) + 3), -.22, np.float32)
np.minimum.at(floor, tuple(cell[keep].T), pos[keep, 2])
padded = np.pad(floor, 1, mode='edge')
windows = np.lib.stride_tricks.sliding_window_view(padded, (3, 3))
floor = np.percentile(windows, 30, axis=(-2, -1)) + .016
x, y = np.indices(floor.shape) * cell_size + origin[:, None, None]
radius = np.hypot((x - .13) / .30, (y + .015) / .255)
floor = np.minimum(floor, -.47 + .36 * np.maximum(radius - .92, 0))
floor = sum(np.roll(floor, delta, axis=axis) for axis in (0, 1) for delta in (-1, 1)) * .25

# Collapse the removed fabric into the underside of the neck. Its adjacent triangles
# close the hair tips and collar, then a voxel pass welds intersecting scan sheets.
pos[~keep] = (.13, .015, -.59)
mesh.vertices.foreach_set('co', pos.ravel())
mesh.update()
seam = (~keep[corners.reshape(-1, 3)]).any(axis=1)
assert len(seam) == len(mesh.polygons)
cap = bpy.data.materials.new('Neck underside')
cap.diffuse_color = (.047, .022, .011, 1)
mesh.materials.append(cap)
mesh.polygons.foreach_set('material_index', seam.astype(np.int32))
emission = shader.nodes.new('ShaderNodeEmission')
# Keep the scan's fine creases and hair grooves in a single runtime texture.
normal = bsdf.inputs['Normal'].links[0].from_socket
dot = shader.nodes.new('ShaderNodeVectorMath')
dot.operation = 'DOT_PRODUCT'
shader.links.new(normal, dot.inputs[0])
dot.inputs[1].default_value = (-.24, -.59, .77)
tone = shader.nodes.new('ShaderNodeMath')
tone.operation = 'MULTIPLY_ADD'
tone.inputs[1].default_value = .22
tone.inputs[2].default_value = .90
shader.links.new(dot.outputs['Value'], tone.inputs[0])
ao = shader.nodes.new('ShaderNodeAmbientOcclusion')
ao.inputs['Distance'].default_value = .042
ao.samples = 12
multiply = shader.nodes.new('ShaderNodeMixRGB')
multiply.blend_type = 'MULTIPLY'
multiply.inputs[0].default_value = .60
shader.links.new(tex.outputs['Color'], multiply.inputs[1])
shader.links.new(ao.outputs['Color'], multiply.inputs[2])
shader.links.new(multiply.outputs[0], emission.inputs['Color'])
shader.links.new(tone.outputs[0], emission.inputs['Strength'])
shader.links.new(emission.outputs[0], shader.nodes['Material Output'].inputs['Surface'])
cap.use_nodes = True
cap_emission = cap.node_tree.nodes.new('ShaderNodeEmission')
cap_emission.inputs['Color'].default_value = cap.diffuse_color
cap.node_tree.links.new(cap_emission.outputs[0], cap.node_tree.nodes['Material Output'].inputs['Surface'])

# Only the geometry is needed for recomputing topology.
low = bpy.data.objects.new('Lera_Head', bpy.data.meshes.new('Lera head and hair'))
bpy.context.collection.objects.link(low)
triangles = corners.reshape(-1, 3).copy()
triangles[~keep[triangles]] = np.flatnonzero(~keep)[0]
triangles = triangles[(triangles[:, 0] != triangles[:, 1]) & (triangles[:, 1] != triangles[:, 2]) & (triangles[:, 0] != triangles[:, 2])]
used, indices = np.unique(triangles, return_inverse=True)
geo = low.data
geo.vertices.add(len(used))
geo.vertices.foreach_set('co', pos[used].ravel())
geo.loops.add(indices.size)
geo.loops.foreach_set('vertex_index', indices.astype(np.int32).ravel())
geo.polygons.add(len(triangles))
geo.polygons.foreach_set('loop_start', np.arange(0, indices.size, 3, dtype=np.int32))
geo.update(calc_edges=True)
bpy.ops.object.select_all(action='DESELECT')
low.select_set(True)
bpy.context.view_layer.objects.active = low
geo.remesh_voxel_size = .009
bpy.ops.object.voxel_remesh()
# Filter scan noise before spending triangles on the face and the hair silhouette.
smooth = low.modifiers.new('Smooth scan ridges', 'SMOOTH')
smooth.factor = .75
smooth.iterations = 5
bpy.ops.object.modifier_apply(modifier=smooth.name)
# Finish the tilted neckline just above the fabric seam. Flat cut faces get a
# reserved strip of the portrait atlas so no shirt pixels can project onto them.
plane_normal = Vector((.165, 0, 1)).normalized()
plane_point = Vector((0, 0, -.452))
bm = bmesh.new()
bm.from_mesh(low.data)
cut = bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
                             plane_co=plane_point, plane_no=plane_normal, clear_inner=True)
rim = [e for e in cut['geom_cut'] if isinstance(e, bmesh.types.BMEdge) and e.is_boundary]
caps = bmesh.ops.holes_fill(bm, edges=rim)['faces']
assert caps
for face in caps:
    face.material_index = 1
bmesh.ops.triangulate(bm, faces=caps)
bm.to_mesh(low.data)
bm.free()
low.data.materials.append(mesh.materials[0])
low.data.materials.append(cap)
mod = low.modifiers.new('Game triangle budget', 'DECIMATE')
low.data.calc_loop_triangles()
mod.ratio = 5000 / len(low.data.loop_triangles)
mod.use_collapse_triangulate = True
bpy.ops.object.modifier_apply(modifier=mod.name)

# Continue the neck into the collar with a small closed oval inside the scan rim.
bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=.94, radius2=1, depth=1, location=(.13, -.025, -.49))
neck = bpy.context.object
neck.scale = (.243, .226, .24)
neck.data.materials.append(cap)
bpy.context.view_layer.objects.active = low
union = low.modifiers.new('Neck socket', 'BOOLEAN')
union.operation = 'UNION'
union.object = neck
union.material_mode = 'TRANSFER'
bpy.ops.object.modifier_apply(modifier=union.name)
bpy.data.objects.remove(neck, do_unlink=True)
low.select_set(True)
# Discard tiny scan fragments disconnected from the portrait.
bm = bmesh.new()
bm.from_mesh(low.data)
pending = set(bm.verts)
components = []
while pending:
    stack = [pending.pop()]
    group = []
    while stack:
        v = stack.pop()
        group.append(v)
        for edge in v.link_edges:
            other = edge.other_vert(v)
            if other in pending:
                pending.remove(other)
                stack.append(other)
    components.append(group)
body = max(components, key=len)
bmesh.ops.triangulate(bm, faces=list(bm.faces))
bmesh.ops.delete(bm, geom=[v for group in components if group is not body for v in group], context='VERTS')
assert all(e.is_manifold for e in bm.edges), 'The neck cut must be closed'
bm.to_mesh(low.data)
bm.free()
cap_faces = [f.index for f in low.data.polygons if f.material_index == 1]
assert cap_faces
for face in low.data.polygons:
    face.use_smooth = face.material_index == 0 or abs(face.normal.z) < .5

bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=radians(80), island_margin=.0025)
bpy.ops.object.mode_set(mode='OBJECT')
uvs = low.data.uv_layers.active.uv
for uv_value in uvs:
    uv_value.vector.y = .035 + .965 * uv_value.vector.y
mat = bpy.data.materials.new('Lera portrait')
mat.use_nodes = True
low.data.materials.clear()
low.data.materials.append(mat)
atlas = bpy.data.images.new('Lera portrait atlas', width=512, height=512, alpha=False)
target = mat.node_tree.nodes.new('ShaderNodeTexImage')
target.image = atlas
mat.node_tree.nodes.active = target
scan.select_set(True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 1
bpy.ops.object.bake(type='EMIT', use_selected_to_active=True, cage_extrusion=.010, max_ray_distance=.035, margin=4)
# A polar swatch gives the underside dark hair tips and a skin-colored neck.
width, height = atlas.size
rgba = np.empty(width * height * 4, np.float32)
atlas.pixels.foreach_get(rgba)
strip = rgba.reshape(height, width, 4)[:int(.028 * height)]
u = np.linspace(0, 1, width)
hair_rgb, skin_rgb = (.16, .085, .045), (.77, .55, .46)
strip[:, :, :3] = np.outer(1 - u, hair_rgb) + np.outer(u, skin_rgb)
strip[:, :, 3] = 1
atlas.pixels.foreach_set(rgba)
uvs = low.data.uv_layers.active.uv
for i in cap_faces:
    for corner in low.data.polygons[i].loop_indices:
        x, y, _ = low.data.vertices[low.data.loops[corner].vertex_index].co
        radius = ((x - .13) / .32) ** 2 + ((y + .025) / .295) ** 2
        skin = np.clip((1.35 - radius) * 2.7, 0, 1)
        uvs[corner].vector = (.02 + .96 * skin, .014)
atlas.pack()
mat.node_tree.links.new(target.outputs['Color'], mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .85
mat.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = .25

# Shape the lower edge around the neck and locks after the watertight cut.
# A vertical warp keeps the source face above the jaw and the neck socket intact.
coords = read(low.data.vertices, 'co', 3, np.float32)
x, y, z = coords.T
grid = (coords[:, :2] - origin) / cell_size - .5
i, j = grid.astype(int).T
u, v = (grid - grid.astype(int)).T
hem = (1-u) * ((1-v)*floor[i, j] + v*floor[i, j+1]) + u * ((1-v)*floor[i+1, j] + v*floor[i+1, j+1])
plane = plane_point.z - .165 * x
radius = np.hypot((x - .13) / .30, (y + .015) / .255)
weight = np.clip((z + .245) / (plane + .245), 0, 1) * np.clip((radius - .74) / .29, 0, 1)
coords[:, 2] += weight * np.clip(hem - plane, -.10, .12)
low.data.vertices.foreach_set('co', coords.ravel())
low.data.update()

# Level the eye line, turn the captured three-quarter pose forward, and fit the neck pivot.
fit = Matrix.Scale(.292, 4) @ Matrix.Rotation(radians(16), 4, 'Z') @ Matrix.Rotation(radians(8), 4, 'Y')
low.data.transform(fit @ Matrix.Translation(-Vector((.12, .008, -.28))))
scan.select_set(False)
low.data.calc_loop_triangles()
assert 3000 < len(low.data.loop_triangles) <= 5100
assert bpy.context.selected_objects == [low]
bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', use_selection=True)
print('Exported', OUT, len(low.data.loop_triangles), 'triangles')
