"""Build Lera playable character + articulated spinning rod into public/assets/characters/lera.glb."""
import math
import sys
from pathlib import Path
import bpy

BASE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE / 'assets-source/hero'))
sys.path.insert(0, str(BASE / 'assets-source/lera'))
from portrait import material, mesh as detail_mesh, merge_palette, mix, paint, smooth_profiles, tube
from parts import build_fishing_rod, build_jewelry

OUT = BASE / 'assets-source/lera'
OUT.mkdir(parents=True, exist_ok=True)
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

skin = material('lera hand skin', (.46, .27, .22), .65)
tee = material('lavender grey tee', (.52, .55, .64), .85)
jacket = material('matte black puffer', (.019, .021, .028), .65)
pants_m = material('black straight pants', (.014, .015, .020), .85)
shoe_m = material('street sneakers', (.012, .013, .017), .65)
sole_m = material('sneaker sole', (.055, .058, .066), .85)
scarf_m = material('lime boucle scarf', (.42, .52, .062), .85)
metal_m = material('camera silver', (.68, .70, .74), .26)
lens_m = material('camera glass', (.02, .03, .05), .26)
pin_m = material('pink badge', (.68, .19, .29), .65)


def empty(name, pos, parent=None):
    o = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(o)
    o.parent = parent
    o.location = pos
    return o


def ball(name, pos, scale, mat, parent, segs=20, rings_n=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings_n, location=(0, 0, 0))
    o = bpy.context.object
    o.name = name
    o.parent = parent
    o.location = pos
    o.scale = scale
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def loft(name, profiles, mat, parent, count=36, deform=None, smooth_steps=4):
    prof = smooth_profiles(sorted(profiles), smooth_steps) if smooth_steps > 1 else sorted(profiles)
    vs, fs = [], []
    for z, x, y, rx, ry in prof:
        for i in range(count):
            a = math.tau * i / count
            p = (x + rx * math.cos(a), y + ry * math.sin(a), z)
            vs.append(deform(p, a) if deform else p)
    for j in range(len(prof) - 1):
        for i in range(count):
            a0 = j * count + i
            b0 = j * count + (i + 1) % count
            fs.append((a0, b0, b0 + count, a0 + count))
    fs += [tuple(reversed(range(count))), tuple((len(prof) - 1) * count + i for i in range(count))]
    return detail_mesh(name, vs, fs, mat, parent)


root = empty('Lera', (0, 0, 0))
torso = empty('Torso', (0, 0, 1.07), root)
head = empty('Head', (0, 0, 0.625), torso)

# Fitted lavender-grey tee + pelvis waistband.
loft('pelvis pants top', [(-.12, 0, .005, .178, .122), (-.04, 0, .004, .182, .126), (.03, 0, .002, .168, .116)], pants_m, torso, 36)
tee_body = loft('lavender tee', [
    (.01, 0, 0, .164, .112), (.12, 0, -.002, .152, .105), (.25, 0, -.006, .168, .118),
    (.36, 0, -.008, .182, .124), (.46, 0, -.002, .176, .110), (.54, 0, .004, .118, .086), (.58, 0, .008, .086, .072)
], tee, torso, 40)
paint(tee_body, lambda p: mix((.45, .48, .57), (.57, .60, .69), max(0.0, min(1.0, -p.y / 0.12))))

# Open matte-black puffer jacket with flared lower hem, baffle quilting & upturned collar.
j_rows, j_cols = 22, 34
j_vs, j_fs = [], []
for r in range(j_rows):
    t = r / (j_rows - 1)
    z = -0.14 + 0.72 * t
    flare = max(0.0, (0.28 - t) / 0.28) ** 1.4
    rx = 0.212 + 0.052 * flare - 0.020 * max(0.0, t - 0.78) / 0.22
    ry = 0.142 + 0.032 * flare - 0.015 * max(0.0, t - 0.78) / 0.22
    if t > 0.88:  # collar stand
        ct = (t - 0.88) / 0.12
        rx = 0.135 + 0.015 * ct
        ry = 0.108 + 0.010 * ct
    baffle = 0.0045 * abs(math.sin(t * math.pi * 5.0))
    gap = 0.42 - 0.10 * t + 0.18 * flare  # open front gap angle around -pi/2 (-Y front)
    for c in range(j_cols):
        u = c / (j_cols - 1)
        a = (-math.pi / 2 + gap) + (math.tau - 2 * gap) * u
        thick = 1.0 + (0.04 if c in (0, j_cols - 1) else 0.0)
        j_vs.append(((rx + baffle) * thick * math.cos(a), 0.008 + (ry + baffle) * thick * math.sin(a), z))
for r in range(j_rows - 1):
    for c in range(j_cols - 1):
        i = r * j_cols + c
        j_fs.append((i, i + 1, i + j_cols + 1, i + j_cols))
j_obj = detail_mesh('open black puffer jacket', j_vs, j_fs, jacket, torso)
paint(j_obj, lambda p: mix((.015, .017, .023), (.030, .033, .044), 0.5 + 0.5 * math.sin(p.z * 42.0)))

# Silver front zipper teeth along both open jacket edges.
for col_idx in (0, j_cols - 1):
    edge_pts = [j_vs[r * j_cols + col_idx] for r in range(j_rows - 3)]
    tube('jacket zipper', edge_pts, 0.0024, metal_m, torso, sides=4)

# Chunky chartreuse/lime bouclé knit scarf loop + two long fringed front panels on Scarf.L / Scarf.R pivots.
def boucle_tint(p):
    g = 0.5 + 0.5 * math.sin(p.x * 190 + p.z * 160) * math.cos(p.y * 170 - p.z * 110)
    return mix((.34, .44, .048), (.52, .63, .085), g)

neck_loop = []
for i in range(44):
    a = -0.82 + (math.pi + 1.64) * (i / 43.0)  # wraps cozy over jacket collar around back & sides of neck
    neck_loop.append((0.154 * math.cos(a), 0.012 + 0.146 * math.sin(a), 0.515 - 0.038 * max(0.0, -math.sin(a))))
paint(tube('scarf collar wrap', neck_loop, 0.038, scarf_m, torso, sides=12), boucle_tint)

for side, name in ((-1, 'Scarf.L'), (1, 'Scarf.R')):
    sp = empty(name, (side * 0.112, -0.142, 0.482), torso)
    p_rows, p_cols = 18, 7
    s_vs, s_fs = [], []
    for r in range(p_rows):
        t = r / (p_rows - 1)
        z = 0.025 - 0.815 * t
        cx = side * (0.012 * math.sin(t * 2.2) + 0.010 * t)
        cy = 0.032 * ((1.0 - min(1.0, t * 4.0)) ** 2) - 0.020 * math.sin(math.pi * min(1.0, t * 1.1)) - 0.010 * t
        w = 0.046 + 0.016 * min(1.0, t * 1.8)
        for c in range(p_cols):
            u = (c / (p_cols - 1) - 0.5) * 2.0
            arch = 0.009 * (1.0 - u * u)
            s_vs.append((cx + u * w, cy - arch, z))
    for r in range(p_rows - 1):
        for c in range(p_cols - 1):
            i = r * p_cols + c
            s_fs.append((i, i + 1, i + p_cols + 1, i + p_cols))
    # Back face so scarf panel is solid thick knit from all angles.
    off = len(s_vs)
    for x, y, z in list(s_vs):
        s_vs.append((x, y + 0.016, z))
    for r in range(p_rows - 1):
        for c in range(p_cols - 1):
            i = off + r * p_cols + c
            s_fs.append((i, i + p_cols, i + p_cols + 1, i + 1))
    paint(detail_mesh('scarf panel', s_vs, s_fs, scarf_m, sp), boucle_tint)
    for f_i in range(6):
        fx = (f_i / 5.0 - 0.5) * 0.102 + side * 0.010
        f_pts = [(fx, -0.012, -0.775), (fx + side * 0.003, -0.015, -0.845), (fx - side * 0.002, -0.010, -0.915)]
        paint(tube('scarf fringe', f_pts, 0.0062, scarf_m, sp, sides=5), boucle_tint)

# Crossbody camera strap + retro silver/black rangefinder camera + pink pin at waist.
strap_pts = [
    (-0.088, -0.085, 0.49), (-0.062, -0.125, 0.36), (-0.032, -0.132, 0.22),
    (-0.008, -0.130, 0.09), (0.012, -0.128, -0.01)
]
tube('camera strap front', strap_pts, 0.0085, jacket, torso, sides=4)
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.012, -0.146, -0.025))
cam_body = bpy.context.object
cam_body.name = 'retro camera body'
cam_body.parent = torso
cam_body.scale = (0.115, 0.044, 0.064)
cam_body.data.materials.append(jacket)
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.012, -0.146, 0.014))
cam_top = bpy.context.object
cam_top.name = 'retro camera silver top'
cam_top.parent = torso
cam_top.scale = (0.116, 0.045, 0.020)
cam_top.data.materials.append(metal_m)
tube('camera lens barrel', [(-0.010, -0.165, -0.022), (-0.010, -0.196, -0.022)], 0.024, metal_m, torso, sides=14)
tube('camera lens glass', [(-0.010, -0.194, -0.022), (-0.010, -0.201, -0.022)], 0.019, lens_m, torso, sides=14)
ball('pink waist pin', (0.068, -0.128, -0.015), (0.016, 0.005, 0.016), pin_m, torso, 12, 8)

# Arms & legs (feet grounded cleanly at world Z = 0.000).
for s in (-1, 1):
    arm = empty('Arm.L' if s < 0 else 'Arm.R', (s * 0.218, 0, 0.45), torso)
    ball('shoulder puffer cap', (s * 0.004, 0, 0.002), (0.066, 0.068, 0.062), jacket, arm)
    loft('puffer upper sleeve', [
        (-.30, s * .032, 0, .054, .056), (-.20, s * .026, 0, .066, .068),
        (-.09, s * .016, 0, .072, .074), (.02, 0, 0, .068, .070)
    ], jacket, arm, 28)
    fore = empty('Forearm.L' if s < 0 else 'Forearm.R', (s * 0.034, 0, -0.29), arm)
    ball('sleeve elbow', (0, 0, 0), (0.054, 0.056, 0.056), jacket, fore)
    loft('puffer forearm sleeve', [
        (-.245, s * .012, -.004, .042, .042), (-.16, s * .008, -.002, .054, .055),
        (-.06, s * .004, 0, .056, .057), (.01, 0, 0, .048, .049)
    ], jacket, fore, 26)
    loft('hand palm', [
        (-.315, s * .014, -.010, .032, .020), (-.28, s * .014, -.007, .036, .024), (-.24, s * .012, -.004, .034, .026)
    ], skin, fore, 20)
    for fi in range(4):
        fx = s * 0.014 + (fi - 1.5) * 0.014
        fl = [0.030, 0.037, 0.035, 0.028][fi]
        tube('finger', [(fx, -0.008, -0.308), (fx, -0.014, -0.308 - fl * 0.55), (fx, -0.012, -0.308 - fl)], 0.0068, skin, fore, sides=5)
    tube('thumb', [(s * 0.040, -0.010, -0.268), (s * 0.052, -0.020, -0.295), (s * 0.050, -0.024, -0.314)], 0.0085, skin, fore, sides=5)
    if s > 0:
        build_fishing_rod(fore, empty)

    leg = empty('Leg.L' if s < 0 else 'Leg.R', (s * 0.112, 0, -0.14), torso)
    loft('relaxed straight thigh', [
        (-.44, s * .004, 0, .084, .086), (-.30, s * .003, 0, .092, .095),
        (-.14, 0, .002, .102, .106), (.03, 0, .004, .104, .108)
    ], pants_m, leg, 30)
    shin = empty('Shin.L' if s < 0 else 'Shin.R', (s * 0.005, 0.003, -0.44), leg)
    ball('trouser knee', (0, 0, 0), (0.082, 0.084, 0.075), pants_m, shin)
    loft('straight trouser leg', [
        (-.425, 0, -.006, .082, .088), (-.28, 0, -.002, .080, .084),
        (-.12, 0, 0, .083, .086), (.02, 0, 0, .076, .078)
    ], pants_m, shin, 30)
    # Street sneaker: lowest point at shin z = -0.49 -> world Z = 1.07 - 0.14 - 0.44 - 0.49 = 0.000m.
    loft('sneaker upper', [
        (-.472, 0, -.042, .054, .112), (-.452, 0, -.040, .056, .116),
        (-.430, 0, -.024, .052, .092), (-.410, 0, -.006, .046, .058)
    ], shoe_m, shin, 28)
    loft('chunky sneaker sole', [
        (-.490, 0, -.043, .056, .116), (-.470, 0, -.043, .058, .120)
    ], sole_m, shin, 28, smooth_steps=1)

# Merge the outfit palette before importing the textured portrait and its groom.
build_jewelry(head)
merge_palette()

bpy.ops.import_scene.gltf(filepath=str(OUT / 'lera-head.glb'))
portrait_obj = bpy.data.objects['Lera_Head']
assert portrait_obj.type == 'MESH' and portrait_obj.data.uv_layers.active
portrait_obj.parent = head
portrait_obj.location = (0, 0, 0)
if not portrait_obj.children:
    # Earlier face-only GLBs used the procedural groom.
    from hair import build_hair
    hair = build_hair(head)
    shader = hair.data.materials[0].node_tree
    tint = shader.nodes.new('ShaderNodeVertexColor')
    tint.layer_name = 'Tint'
    shader.links.new(tint.outputs['Color'], shader.nodes['Principled BSDF'].inputs['Base Color'])
# Fit the portrait and jewelry to the coat while keeping the animated pivot at unit scale.
for part in head.children:
    part.location *= 0.90
    part.scale *= 0.90
for obj in list(bpy.data.objects):
    if obj not in set(bpy.context.scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

bpy.context.scene.render.engine = 'CYCLES'
bpy.context.scene.cycles.samples = 32
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'lera.blend'))
asset = BASE / 'public/assets/characters/lera.glb'
bpy.ops.export_scene.gltf(filepath=str(asset), export_format='GLB', export_extras=True)
print('Exported', asset, 'bytes:', asset.stat().st_size)
