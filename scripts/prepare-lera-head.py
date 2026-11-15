"""Prepare the game-space portrait and its groom from the editable Blender study."""
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector

BASE = Path(__file__).resolve().parent.parent
OUT = BASE / 'assets-source/lera'
OUT.mkdir(parents=True, exist_ok=True)

DEFAULT_SOURCE = OUT / 'portrait.blend'
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
src_blend = Path(args[0]) if args else DEFAULT_SOURCE
if not src_blend.exists():
    raise FileNotFoundError(f'Source blend not found: {src_blend}')

bpy.ops.wm.open_mainfile(filepath=str(src_blend))

head = bpy.data.objects['Lera · FACE + approximate skull']
hair = bpy.data.objects.get('Lera Hair')
im = bpy.data.images['10-35-32.png']
W, H = im.size
px = np.array(im.pixels[:], dtype=np.float32).reshape(H, W, 4)
rgb = px[:, :, :3].copy()

uv_layer = head.data.uv_layers['Original_Photo']
edge_layer = head.data.uv_layers['Boundary_Colors']

# Collect face UVs and triangulated UV faces for mask rasterization.
face_uvs = {}
tris_uv = []
for poly in head.data.polygons:
    if poly.material_index == 0:
        pts = []
        for li in poly.loop_indices:
            vi = head.data.loops[li].vertex_index
            uv = tuple(uv_layer.data[li].uv[:])
            face_uvs[vi] = uv
            pts.append(uv)
        for k in range(1, len(pts) - 1):
            tris_uv.append((pts[0], pts[k], pts[k + 1]))

seam_vg = head.vertex_groups['OUTER SEAM'].index
seam_ids = [v.index for v in head.data.vertices if any(g.group == seam_vg for g in v.groups)]
seam_pts = np.array([[face_uvs[i][0] * (W - 1), face_uvs[i][1] * (H - 1)] for i in seam_ids], dtype=np.float32)

yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
inside = np.zeros((H, W), dtype=bool)
for (u0, v0), (u1, v1), (u2, v2) in tris_uv:
    x0, y0 = u0 * (W - 1), v0 * (H - 1)
    x1, y1 = u1 * (W - 1), v1 * (H - 1)
    x2, y2 = u2 * (W - 1), v2 * (H - 1)
    bx0, bx1 = max(0, int(min(x0, x1, x2))), min(W - 1, int(max(x0, x1, x2)) + 1)
    by0, by1 = max(0, int(min(y0, y1, y2))), min(H - 1, int(max(y0, y1, y2)) + 1)
    if bx1 < bx0 or by1 < by0:
        continue
    sx, sy = xx[by0:by1 + 1, bx0:bx1 + 1], yy[by0:by1 + 1, bx0:bx1 + 1]
    denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
    if abs(denom) < 1e-6:
        continue
    a = ((y1 - y2) * (sx - x2) + (x2 - x1) * (sy - y2)) / denom
    b = ((y2 - y0) * (sx - x2) + (x0 - x2) * (sy - y2)) / denom
    c = 1.0 - a - b
    inside[by0:by1 + 1, bx0:bx1 + 1] |= (a >= -1e-4) & (b >= -1e-4) & (c >= -1e-4)

# Distance in pixels to the nearest outer-seam vertex/segment.
dist_sq = np.full((H, W), 1e9, dtype=np.float32)
# Order seam loop by angle around UV centroid so segments trace the perimeter.
uv_center = seam_pts.mean(axis=0)
order = np.argsort(np.arctan2(seam_pts[:, 1] - uv_center[1], seam_pts[:, 0] - uv_center[0]))
ordered_seam = seam_pts[order]
for i in range(len(ordered_seam)):
    p0 = ordered_seam[i]
    p1 = ordered_seam[(i + 1) % len(ordered_seam)]
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    seg_len2 = max(1e-6, dx * dx + dy * dy)
    t = np.clip(((xx - p0[0]) * dx + (yy - p0[1]) * dy) / seg_len2, 0.0, 1.0)
    px_seg = p0[0] + t * dx
    py_seg = p0[1] + t * dy
    d2 = (xx - px_seg) ** 2 + (yy - py_seg) ** 2
    dist_sq = np.minimum(dist_sq, d2)
dist_seam = np.sqrt(dist_sq)

luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
# Core facial features stay 100% intact; outer 5px seam & dark temple hair near perimeter smoothly extrapolate from adjacent skin.
core_keep = inside & (dist_seam > 18.0)
rim_skin = inside & (dist_seam > 4.5) & (luma > 0.31)
valid = core_keep | rim_skin

def box_blur(arr, r):
    out = arr.copy()
    for axis in (0, 1):
        pad = np.pad(out, [(r, r), (0, 0)] if axis == 0 else [(0, 0), (r, r)], mode='edge')
        csum = np.cumsum(pad, axis=axis)
        zero = np.zeros((1, out.shape[1]) if axis == 0 else (out.shape[0], 1), dtype=out.dtype)
        csum = np.concatenate([zero, csum], axis=axis)
        if axis == 0:
            out = (csum[2 * r + 1:] - csum[:-2 * r - 1]) / (2 * r + 1)
        else:
            out = (csum[:, 2 * r + 1:] - csum[:, :-2 * r - 1]) / (2 * r + 1)
    return out

def smooth2d(arr, r):
    if arr.ndim == 2:
        return box_blur(box_blur(arr, r), max(1, r // 2))
    return np.stack([box_blur(box_blur(arr[:, :, c], r), max(1, r // 2)) for c in range(arr.shape[2])], axis=2)

# Multi-scale diffusion from clean skin boundary outward.
base_skin = np.median(rgb[inside & (dist_seam > 22.0) & (luma > 0.34)], axis=0)
filled = np.broadcast_to(base_skin, rgb.shape).copy()
filled[valid] = rgb[valid]
w_mask = valid.astype(np.float32)
for radius in (48, 28, 16, 9, 5, 3):
    num = smooth2d(filled * w_mask[:, :, None], radius)
    den = np.maximum(1e-4, smooth2d(w_mask, radius))[:, :, None]
    extrap = num / den
    # Blend smoothly across a soft feather near the perimeter while keeping core 100% sharp.
    feather = np.clip((dist_seam - 4.0) / 11.0, 0.0, 1.0)
    keep_alpha = np.where(core_keep, 1.0, np.where(rim_skin, feather, 0.0))[:, :, None]
    filled = rgb * keep_alpha + extrap * (1.0 - keep_alpha)
    w_mask = np.maximum(w_mask, 0.65)

# Reserve a smooth warm neck/ear skin gradient patch in bottom-left UV corner [0..48, 0..48] matching chin/jaw brightness.
chin_region = inside & (yy > H * 0.24) & (yy < H * 0.46) & (np.abs(xx - uv_center[0]) < W * 0.16) & (luma > 0.38)
neck_top = np.percentile(rgb[chin_region], 76, axis=0)
neck_shade = neck_top * np.array([0.92, 0.90, 0.90], dtype=np.float32)
for iy in range(48):
    t = iy / 47.0
    filled[iy, :48, :] = neck_shade * (1.0 - t) + neck_top * t

out_rgba = np.ones((H, W, 4), dtype=np.float32)
out_rgba[:, :, :3] = np.clip(filled, 0.0, 1.0)

atlas = bpy.data.images.new('LeraFaceAtlas', width=W, height=H, alpha=False)
atlas.pixels[:] = out_rgba.ravel().tolist()
with TemporaryDirectory() as tmp:
    atlas.filepath_raw = str(Path(tmp) / 'lera-face-atlas.png')
    atlas.file_format = 'PNG'
    atlas.save()
    atlas.pack()

# Map skull polygons smoothly into the extrapolated perimeter of Original_Photo so face->skull has zero seam.
uv_cx, uv_cy = float(uv_center[0] / (W - 1)), float(uv_center[1] / (H - 1))
blend_attr = head.data.color_attributes.get('Photo_to_Proxy')
vert_weights = [blend_attr.data[i].color[0] if blend_attr else (1.0 if i < 468 else 0.0) for i in range(len(head.data.vertices))]

for poly in head.data.polygons:
    is_skull = poly.material_index != 0
    poly.material_index = 0
    poly.use_smooth = True
    if is_skull:
        for li in poly.loop_indices:
            vi = head.data.loops[li].vertex_index
            if vi in face_uvs:
                uv_layer.data[li].uv = face_uvs[vi]
            else:
                bu, bv = edge_layer.data[li].uv[:]
                w = vert_weights[vi]
                # Push slightly past seam into extrapolated skin halo, fading toward neck/skin corner at back of skull.
                du, dv = bu - uv_cx, bv - uv_cy
                halo_u = np.clip(uv_cx + du * 1.12, 0.08, 0.92)
                halo_v = np.clip(uv_cy + dv * 1.12, 0.14, 0.92)
                back_t = (1.0 - w) * 0.35
                uv_layer.data[li].uv = (halo_u * (1.0 - back_t) + 0.05 * back_t, halo_v * (1.0 - back_t) + 0.07 * back_t)

# Keep only Original_Photo UV layer and clean color attributes so glTF exports 1 clean primitive.
while len(head.data.uv_layers) > 1:
    for lyr in list(head.data.uv_layers):
        if lyr.name != 'Original_Photo':
            head.data.uv_layers.remove(lyr)
            break
head.data.uv_layers[0].name = 'UVMap'
while head.data.color_attributes:
    head.data.color_attributes.remove(head.data.color_attributes[0])
if head.data.shape_keys:
    head.shape_key_clear()

# Apply subdivision on head.
bpy.context.view_layer.objects.active = head
for mod in list(head.modifiers):
    if mod.type == 'SUBSURF':
        mod.levels = 2
        bpy.ops.object.modifier_apply(modifier=mod.name)

# Also prepare the smooth neck and delicate ears mapped to the warm skin swatch.
neck = bpy.data.objects['Neck · APPROXIMATE']
bpy.context.view_layer.objects.active = neck
for mod in list(neck.modifiers):
    if mod.type == 'SUBSURF':
        mod.levels = 2
        bpy.ops.object.modifier_apply(modifier=mod.name)
neck_uv = neck.data.uv_layers.new(name='UVMap')
z_vals = [v.co.z for v in neck.data.vertices]
z_min, z_max = min(z_vals), max(z_vals)
for poly in neck.data.polygons:
    poly.use_smooth = True
    for li in poly.loop_indices:
        v = neck.data.vertices[neck.data.loops[li].vertex_index]
        tz = (v.co.z - z_min) / max(1e-4, z_max - z_min)
        neck_uv.data[li].uv = (0.04, 0.02 + 0.06 * tz)

parts = [head, neck]
for ear_name in ('Left ear · BLOCKOUT', 'Right ear · BLOCKOUT'):
    ear = bpy.data.objects.get(ear_name)
    if ear:
        ear.hide_set(False)
        ear.hide_render = False
        while ear.data.uv_layers:
            ear.data.uv_layers.remove(ear.data.uv_layers[0])
        euv = ear.data.uv_layers.new(name='UVMap')
        for poly in ear.data.polygons:
            poly.use_smooth = True
            for li in poly.loop_indices:
                euv.data[li].uv = (0.04, 0.055)
        parts.append(ear)

# Single clean glTF PBR material.
mat = bpy.data.materials.new('Lera_Portrait_Skin')
mat.use_nodes = True
nodes = mat.node_tree.nodes
links = mat.node_tree.links
bsdf = nodes.get('Principled BSDF')
bsdf.inputs['Roughness'].default_value = 0.62
bsdf.inputs['Specular IOR Level'].default_value = 0.22
tex_node = nodes.new('ShaderNodeTexImage')
tex_node.image = atlas
links.new(tex_node.outputs['Color'], bsdf.inputs['Base Color'])

for obj in parts:
    obj.data.materials.clear()
    obj.data.materials.append(mat)

bpy.ops.object.select_all(action='DESELECT')
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = head
bpy.ops.object.join()
joined = bpy.context.object
joined.name = 'Lera_Head'

# Recalculate outward normals and place pivot at upper-neck head rotation center (0, 0.015, 0.165), scaled 1.66x to natural game proportions.
bm = bmesh.new()
bm.from_mesh(joined.data)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(joined.data)
bm.free()

SCALE = 1.66
PIVOT = Vector((0.0, 0.012, 0.162))
to_game = Matrix.Scale(SCALE, 4) @ Matrix.Translation(-PIVOT)
joined.data.transform(to_game)
if hair:
    assert hair.parent == joined, 'Groom must be in the portrait coordinate system'
    hair.matrix_basis = to_game @ hair.matrix_local
    hair.matrix_parent_inverse = Matrix.Identity(4)
joined.data.update()

# Keep the groom attached to its portrait and omit the studio and photo board.
active_scene = bpy.context.scene
for sc in list(bpy.data.scenes):
    if sc != active_scene:
        bpy.data.scenes.remove(sc)
for obj in list(bpy.data.objects):
    if obj not in (joined, hair):
        bpy.data.objects.remove(obj, do_unlink=True)

joined['portrait_source'] = src_blend.name

out_glb = OUT / 'lera-head.glb'
bpy.ops.export_scene.gltf(
    filepath=str(out_glb),
    export_format='GLB',
    export_extras=True,
    export_apply=True,
    use_active_scene=True,
)
print('Exported', out_glb, 'verts:', len(joined.data.vertices), 'polys:', len(joined.data.polygons))
