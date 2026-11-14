"""Fit the supplied, untextured bust to the heroine's existing animated pivots."""
import bmesh
import bpy
import math
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from portrait import material, mesh, mix, paint


def smoothstep(a, b, value):
    t = max(0, min(1, (value-a)/(b-a)))
    return t*t*(3-2*t)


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
    source_surface = BVHTree.FromBMesh(bm)
    bm.to_mesh(face.data)
    bm.free()
    assert min(v.co.z-.29*v.co.y for v in face.data.vertices) >= -.12001

    def simplify(obj, triangles):
        bpy.context.view_layer.objects.active = obj
        modifier = obj.modifiers.new('Game mesh', 'DECIMATE')
        modifier.ratio = min(1, triangles/len(obj.data.polygons))
        bpy.ops.object.modifier_apply(modifier=modifier.name)

    simplify(face, 60000)
    vertices = [v.co.copy() for v in face.data.vertices]
    braid_faces = [tuple(p.vertices) for p in face.data.polygons
                   if sum(vertices[i].z+1.3*vertices[i].y for i in p.vertices)/len(p.vertices) > .18]
    used = sorted({i for polygon in braid_faces for i in polygon})
    indices = {old: new for new, old in enumerate(used)}
    hair = material('sculpted blonde hair', (.38, .23, .085), .7)
    plait = mesh('Sculpted crown braid', [vertices[i] for i in used],
                 [tuple(indices[i] for i in polygon) for polygon in braid_faces], hair, crown)
    assert len(braid_faces) > 1000, 'The supplied braid must remain independently animated'

    # shortcut: the inset scalp retains braid relief; retopologize it for close-up unwinding.
    scalp = face.vertex_groups.new(name='Under braid')
    for vertex in face.data.vertices:
        weight = smoothstep(.18, .32, vertex.co.z+1.3*vertex.co.y)
        if weight:
            scalp.add([vertex.index], weight, 'REPLACE')
            vertex.co -= (vertex.co-Vector((.02, .015, .13))).normalized() * (.035*weight)
    bpy.context.view_layer.objects.active = face
    smoothing = face.modifiers.new('Hidden scalp', 'SMOOTH')
    smoothing.vertex_group = scalp.name
    smoothing.factor = 1
    smoothing.iterations = 40
    bpy.ops.object.modifier_apply(modifier=smoothing.name)
    simplify(face, 38000)
    # Decimation removes flat eye/lip vertices; restore enough samples for colour.
    bm = bmesh.new()
    bm.from_mesh(face.data)
    def detailed(p):
        x, y, z = p
        return y < -.14 and ((any(abs(x-cx) < .055 for cx in (-.047, .106)) and .065 < z < .14)
                            or (-.06 < x < .12 and -.08 < z < -.045))
    edges = [e for e in bm.edges if e.calc_length() > .003
             and any(detailed(v.co) for v in e.verts)]
    bmesh.ops.subdivide_edges(bm, edges=edges, cuts=2, use_grid_fill=True)
    for vertex in bm.verts:
        if detailed(vertex.co):
            point, _, _, _ = source_surface.find_nearest(vertex.co)
            vertex.co = point
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.to_mesh(face.data)
    bm.free()
    face.parent = head
    face.data.materials.append(material('sculpted skin', (.64, .39, .28)))

    def colour(p, braid=False):
        x, y, z = p
        frontness = max(0, -(y-.015)/max(.001, math.hypot(x-.02, y-.015)))
        hairline = -.09+.335*frontness**1.3
        ear = ((y-.015)/.07)**2+((z-.039)/.075)**2 if abs(x-.02) > .16 else 10
        hair_weight = smoothstep(hairline-.005, hairline+.005, z)*smoothstep(.85, 1.15, ear)
        grain = .5+.5*math.sin(x*167+z*113+y*191)
        blonde = mix((.30, .17, .052), (.47, .30, .115), .3+.4*grain)
        if braid:
            return blonde
        skin = (.64, .39, .28)
        if hair_weight:
            return mix(skin, blonde, hair_weight)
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

    for obj in (face, plait):
        paint(obj, lambda p: colour(p, obj == plait))
        for vertex in obj.data.vertices:
            x, y, z = vertex.co
            vertex.co = ((x-.02)*.9, (y-.025)*.9, z*.9+.04104009)
            if obj == plait:
                vertex.co -= crown.location
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
    head['portrait_source'] = 'timoshe_v2.stl'
    crown['portrait_source'] = 'timoshe_v2.stl'
    assert len(face.data.polygons)+len(plait.data.polygons) < 90000, (len(face.data.polygons), len(plait.data.polygons))
