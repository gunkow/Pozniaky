"""Fit the supplied, untextured bust to the heroine's existing animated pivots."""
import bmesh
import bpy
import math
from pathlib import Path
from mathutils import Vector
from portrait import material, mesh, mix, paint


def smoothstep(a, b, value):
    t = max(0, min(1, (value-a)/(b-a)))
    return t*t*(3-2*t)


def simplify(obj, triangles, keep_detail=None):
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new('Game mesh', 'DECIMATE')
    modifier.ratio = min(1, triangles/len(obj.data.polygons))
    modifier.use_collapse_triangulate = True
    if keep_detail:
        group = obj.vertex_groups.new(name='Decimation weight')
        for vertex in obj.data.vertices:
            group.add([vertex.index], 1-.25*keep_detail(vertex.co), 'REPLACE')
        modifier.vertex_group = group.name
        modifier.vertex_group_factor = .0005
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    obj.vertex_groups.clear()


def bake_portrait(source, target, colour, size, roughness):
    for polygon in source.data.polygons:
        polygon.use_smooth = True

    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = target
    target.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(75), margin_method='FRACTION', island_margin=.008)
    bpy.ops.object.mode_set(mode='OBJECT')
    for polygon in target.data.polygons:
        polygon.use_smooth = True

    surface = material(f'{target.name} material', (1, 1, 1), roughness)
    target.data.materials.clear()
    target.data.materials.append(surface)
    nodes = surface.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 1
    for suffix in ('normal', 'colour'):
        image = bpy.data.images.new(f'{target.name} {suffix}', size, size, alpha=False)
        texture = nodes.new('ShaderNodeTexImage')
        texture.image = image
        nodes.active = texture
        if suffix == 'normal':
            image.colorspace_settings.name = 'Non-Color'
            source.select_set(True)
            bpy.ops.object.bake(type='NORMAL', use_selected_to_active=True, cage_extrusion=.004,
                                max_ray_distance=.012, margin=4, margin_type='EXTEND')
            bpy.data.objects.remove(source, do_unlink=True)
            normal = nodes.new('ShaderNodeNormalMap')
            normal.inputs['Strength'].default_value = .5
            surface.node_tree.links.new(texture.outputs['Color'], normal.inputs['Color'])
            surface.node_tree.links.new(normal.outputs['Normal'], shader.inputs['Normal'])
        else:
            # Sample the colour on the final UV surface so lids and creases never miss a bake ray.
            proxy = target.copy()
            proxy.data = target.data.copy()
            bpy.context.collection.objects.link(proxy)
            bm = bmesh.new()
            bm.from_mesh(proxy.data)
            bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=3, use_grid_fill=True)
            bm.to_mesh(proxy.data)
            bm.free()
            paint(proxy, colour)
            tint = nodes.new('ShaderNodeVertexColor')
            tint.layer_name = 'Tint'
            emission = nodes.new('ShaderNodeEmission')
            output = nodes['Material Output']
            surface.node_tree.links.new(tint.outputs['Color'], emission.inputs['Color'])
            surface.node_tree.links.new(emission.outputs[0], output.inputs['Surface'])
            target.select_set(False)
            proxy.select_set(True)
            bpy.context.view_layer.objects.active = proxy
            bpy.ops.object.bake(type='EMIT', margin=4, margin_type='EXTEND')
            proxy_mesh = proxy.data
            bpy.data.objects.remove(proxy, do_unlink=True)
            bpy.data.meshes.remove(proxy_mesh)
            nodes.remove(tint)
            nodes.remove(emission)
            surface.node_tree.links.new(shader.outputs['BSDF'], output.inputs['Surface'])
            surface.node_tree.links.new(texture.outputs['Color'], shader.inputs['Base Color'])
        image.pack()


def hair_weight(p):
    x, y, z = p
    frontness = max(0, -(y-.015)/max(.001, math.hypot(x-.02, y-.015)))
    hairline = -.09+.335*frontness**1.3
    ear = ((y-.015)/.078)**2+((z-.039)/.083)**2
    exposed_ear = smoothstep(.135, .158, abs(x-.02))*smoothstep(1.15, .85, ear)
    return smoothstep(hairline-.005, hairline+.005, z)*(1-exposed_ear)


def sculpted_portrait(head, crown):
    bpy.ops.wm.stl_import(filepath=str(Path(__file__).with_name('timoshe_v2.stl')))
    face = bpy.context.object
    face.name = 'Sculpted portrait'
    for vertex in face.data.vertices:
        x, y, z = vertex.co
        vertex.co = (x, -z, y)

    # Follow the sloping collar edge, retaining the jaw but removing all clothing.
    bm = bmesh.new()
    bm.from_mesh(face.data)
    cut = bmesh.ops.bisect_plane(bm, geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
                                 plane_co=(0, 0, -.12), plane_no=(0, -.29, 1), clear_inner=True)
    bmesh.ops.holes_fill(bm, edges=[e for e in cut['geom_cut'] if isinstance(e, bmesh.types.BMEdge) and e.is_boundary])
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(face.data)
    bm.free()
    assert min(v.co.z-.29*v.co.y for v in face.data.vertices) >= -.12001

    simplify(face, 60000)
    vertices = [v.co.copy() for v in face.data.vertices]
    braid_faces = [tuple(p.vertices) for p in face.data.polygons
                   if sum(vertices[i].z+1.3*vertices[i].y for i in p.vertices)/len(p.vertices) > .174]
    used = sorted({i for polygon in braid_faces for i in polygon})
    indices = {old: new for new, old in enumerate(used)}
    plait = mesh('Sculpted crown braid', [vertices[i] for i in used],
                 [tuple(indices[i] for i in polygon) for polygon in braid_faces],
                 material('sculpted blonde hair', (.38, .23, .085), .7), None)
    assert len(braid_faces) > 1000, 'The supplied braid must remain independently animated'

    centre = Vector((.02, .015, .13))
    # Tuck the moving edge into the fixed hair so decimating each mesh cannot open a seam.
    for vertex in plait.data.vertices:
        weight = smoothstep(.204, .177, vertex.co.z+1.3*vertex.co.y)
        vertex.co -= (vertex.co-centre).normalized() * (.005*weight)

    # shortcut: the inset scalp retains braid relief; retopologize it for close-up unwinding.
    scalp = face.vertex_groups.new(name='Under braid')
    for vertex in face.data.vertices:
        weight = smoothstep(.18, .32, vertex.co.z+1.3*vertex.co.y)
        if weight:
            scalp.add([vertex.index], weight, 'REPLACE')
            vertex.co -= (vertex.co-centre).normalized() * (.035*weight)
    bpy.context.view_layer.objects.active = face
    smoothing = face.modifiers.new('Hidden scalp', 'SMOOTH')
    smoothing.vertex_group = scalp.name
    smoothing.factor = 1
    smoothing.iterations = 40
    bpy.ops.object.modifier_apply(modifier=smoothing.name)

    def colour(p, braid=False):
        x, y, z = p
        phase = x*167+z*113+y*191
        grain = .5+.32*math.sin(phase)+.18*math.sin(phase*2.7)
        blonde = mix((.30, .17, .052), (.47, .30, .115), .3+.4*grain)
        if braid:
            return blonde
        skin = (.64, .39, .28)
        hair = hair_weight(p)
        if hair:
            return mix(skin, blonde, hair)
        if y > -.14:
            return skin
        blush = math.exp(-((abs(x-.028)-.112)/.048)**2-((z-.015)/.055)**2)*.20
        skin = mix(skin, (.66, .27, .22), blush)
        # Colour the sculpture's own eyes and lips, preserving their surface relief.
        for cx, cz in [(-.047, .084), (.106, .087)]:
            u = (x-cx)/.035
            if abs(u) < 1:
                mid = cz+.025*(x-cx)
                upper = .013*(1-u*u)
                lower = .0075*(1-u*u)
                if mid-lower < z < mid+upper:
                    radius = math.hypot(x-cx, z-cz)
                    if radius < .005:
                        return (.012, .010, .007)
                    if radius < .0115:
                        return mix((.09, .065, .026), (.24, .18, .07), (radius-.005)/.0065)
                    return (.79, .77, .68)
        mouth_x = (x-.029)/.075
        if abs(mouth_x) < 1:
            seam = -.060+.003*mouth_x*mouth_x
            envelope = 1-mouth_x*mouth_x
            if seam-.014*envelope < z < seam+.009*envelope:
                if abs(z-seam) < .0012:
                    return (.20, .065, .047)
                return mix((.44, .15, .12), skin, .22)
        for cx, cz in [(-.047, .111), (.106, .114)]:
            u = (x-cx)/.048
            if abs(u) < 1:
                brow = smoothstep(.006, .002, abs(z-(cz+.012*(1-u*u))))
                if brow:
                    return mix(skin, (.18, .10, .038), brow)
        return skin

    def facial_detail(p):
        x, y, z = p
        eyelids = max(math.exp(-((x-cx)/.050)**4-((z-cz)/.024)**4)
                      for cx, cz in [(-.047, .084), (.106, .087)])
        lip_corners = max(math.exp(-((x-cx)/.022)**2-((z+.060)/.020)**2)
                          for cx in (-.043, .101))
        nose = math.exp(-((x-.029)/.044)**4-((z-.031)/.087)**4)
        part = math.exp(-((x-.02)/.025)**2)*smoothstep(.20, .27, z)
        temple_locks = math.exp(-((abs(x-.02)-.15)/.047)**2-((z-.15)/.12)**2)
        return max(eyelids, lip_corners, nose, part, temple_locks)*smoothstep(-.10, -.18, y)

    for obj, parent, budget, size, roughness in [(face, head, 13000, 1024, .65),
                                                (plait, crown, 5500, 512, .70)]:
        source = obj.copy()
        source.data = obj.data.copy()
        bpy.context.collection.objects.link(source)
        if obj == face:
            # Move fine grooves into the normal map while leaving the large locks in the mesh.
            fine_hair = obj.vertex_groups.new(name='Fine hair')
            for vertex in obj.data.vertices:
                p = vertex.co
                x, y, z = p
                brow = max(math.exp(-((x-cx)/.043)**4-((z-cz)/.010)**4)
                           for cx, cz in [(-.047, .121), (.106, .124)])
                hair = hair_weight(p)*(1-.85*facial_detail(p))
                weight = max(hair, brow*smoothstep(-.14, -.18, y))
                if weight:
                    fine_hair.add([vertex.index], weight, 'REPLACE')
            bpy.context.view_layer.objects.active = obj
            smooth = obj.modifiers.new('Fine hair grooves', 'SMOOTH')
            smooth.vertex_group = fine_hair.name
            smooth.factor = .8
            smooth.iterations = 7
            bpy.ops.object.modifier_apply(modifier=smooth.name)
        simplify(obj, budget, facial_detail if obj == face else None)
        bake_portrait(source, obj, lambda p: colour(p, obj == plait), size, roughness)
        obj.parent = parent
        for vertex in obj.data.vertices:
            x, y, z = vertex.co
            vertex.co = ((x-.02)*.9, (y-.025)*.9, z*.9+.04104009)
            if obj == plait:
                vertex.co -= crown.location
    head['portrait_source'] = 'timoshe_v2.stl'
    crown['portrait_source'] = 'timoshe_v2.stl'
    triangle_counts = [len(obj.data.polygons) for obj in (face, plait)]
    assert 7000 <= sum(triangle_counts) <= 20000, triangle_counts
