"""Hair, accessories and articulated spinning rod for Lera."""
import math
import bpy
from mathutils import Vector
from portrait import material, paint, tube
from hair import build_hair

TAU = math.tau


def build_hair_and_jewelry(head):
    build_hair(head)
    silver = material('silver jewelry', (.76, .78, .82), .26)
    stone = material('choker beads', (.38, .37, .33), .65)

    # Small silver hoop on left ear (+X side) & stone-bead choker around neck.
    hoop = [(0.132 + 0.002 * math.cos(a), -0.012 + 0.010 * math.cos(a), 0.088 + 0.010 * math.sin(a))
            for a in [TAU * i / 16 for i in range(17)]]
    tube('silver hoop earring', hoop, 0.0017, silver, head, sides=5)

    beads_n = 28
    for i in range(beads_n):
        a = TAU * i / beads_n
        bx, by = 0.063 * math.cos(a), 0.018 + 0.058 * math.sin(a)
        bz = -0.095 - 0.008 * max(0.0, -math.sin(a))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, location=(0, 0, 0))
        b = bpy.context.object
        b.name = 'choker bead'
        b.parent = head
        b.location = (bx, by, bz)
        b.scale = (0.0044, 0.0044, 0.0038)
        b.data.materials.append(stone)
        paint(b, (.46, .44, .40) if i % 3 == 0 else (.20, .19, .18))


def build_fishing_rod(fore_r, empty_fn):
    cork = material('cork handle', (.52, .31, .16), .85)
    carbon = material('carbon rod blank', (.035, .040, .048), .26)
    metal = material('reel gunmetal', (.58, .61, .66), .26)
    gold = material('anodized spool', (.76, .56, .20), .26)
    accent = material('high-vis tip wrap', (.88, .22, .08), .65)
    white_m = material('bobber white', (.90, .90, .86), .65)

    rod = empty_fn('Rod', (0.018, -0.015, -0.275), fore_r)
    ax = Vector((0.0, -0.979, 0.204)).normalized()
    up = Vector((0.0, -0.204, -0.979)).normalized()

    def rod_pt(dist, drop=0.0, side=0.0):
        p = ax * dist + up * drop + Vector((side, 0.0, 0.0))
        return (p.x, p.y, p.z)

    tube('eva butt cap', [rod_pt(-0.24), rod_pt(-0.205)], 0.0145, carbon, rod, sides=10)
    tube('cork rear grip', [rod_pt(-0.205), rod_pt(-0.075)], 0.0135, cork, rod, sides=12)
    tube('reel seat', [rod_pt(-0.075), rod_pt(0.025)], 0.0125, metal, rod, sides=10)
    tube('cork foregrip', [rod_pt(0.025), rod_pt(0.105)], lambda t: 0.013 - 0.003 * t, cork, rod, sides=12)
    tube('rod base blank', [rod_pt(0.10), rod_pt(0.36)], lambda t: 0.0085 - 0.0018 * t, carbon, rod, sides=8)

    tube('reel stem', [rod_pt(-0.02, 0.008), rod_pt(-0.015, 0.056)], 0.0055, metal, rod, sides=6)
    tube('reel body', [rod_pt(-0.045, 0.062), rod_pt(0.018, 0.062)], 0.018, carbon, rod, sides=10)
    spool = empty_fn('ReelSpool', rod_pt(0.022, 0.062), rod)
    tube('anodized spool', [(0, 0.018, 0), (0, -0.026, 0)], 0.021, gold, spool, sides=14)
    tube('spool lip', [(0, -0.026, 0), (0, -0.031, 0)], 0.023, metal, spool, sides=14)
    tube('reel crank', [(0.016, 0.012, 0), (0.042, 0.016, -0.018), (0.044, 0.005, -0.036)], 0.0035, metal, spool, sides=6)

    def add_guide(parent, local_dist, ring_r, leg_h):
        c = ax * local_dist + up * (leg_h + ring_r)
        tube('guide leg', [tuple(ax * local_dist), tuple(ax * local_dist + up * leg_h)], 0.0016, metal, parent, sides=4)
        ring = [tuple(c + Vector((ring_r * math.cos(a), 0, 0)) + up * (ring_r * math.sin(a)))
                for a in [TAU * i / 12 for i in range(13)]]
        tube('guide ring', ring, 0.0015, metal, parent, sides=4)

    add_guide(rod, 0.29, 0.012, 0.016)

    seg1 = empty_fn('RodSeg1', rod_pt(0.355), rod)
    tube('rod mid1 blank', [(0, 0, 0), rod_pt(0.375)], lambda t: 0.0067 - 0.0018 * t, carbon, seg1, sides=8)
    tube('ferrule wrap', [rod_pt(0.01), rod_pt(0.04)], 0.0072, accent, seg1, sides=8)
    add_guide(seg1, 0.28, 0.0085, 0.011)

    seg2 = empty_fn('RodSeg2', rod_pt(0.370), seg1)
    tube('rod mid2 blank', [(0, 0, 0), rod_pt(0.365)], lambda t: 0.0049 - 0.0016 * t, carbon, seg2, sides=7)
    add_guide(seg2, 0.27, 0.0062, 0.008)

    seg3 = empty_fn('RodSeg3', rod_pt(0.360), seg2)
    tube('rod tip blank', [(0, 0, 0), rod_pt(0.285)], lambda t: 0.0033 - 0.0010 * t, carbon, seg3, sides=6)
    tube('rod high-vis tip', [rod_pt(0.285), rod_pt(0.350)], 0.0026, accent, seg3, sides=6)

    tip = empty_fn('RodTip', rod_pt(0.352, 0.004), seg3)
    tip_ring = [(0.0048 * math.cos(a), 0.0, 0.0048 * math.sin(a)) for a in [TAU * i / 10 for i in range(11)]]
    tube('tip eyelet', tip_ring, 0.0014, metal, tip, sides=4)

    lure = empty_fn('RodLure', (0.0, 0.0, -0.022), tip)
    tube('bobber top', [(0, 0, 0.016), (0, 0, 0.0)], 0.011, accent, lure, sides=10)
    tube('bobber bottom', [(0, 0, 0.0), (0, 0, -0.016)], 0.011, white_m, lure, sides=10)
    hook_pts = [(0, 0, -0.018), (0, -0.003, -0.038), (0, -0.014, -0.044), (0, -0.022, -0.033)]
    tube('stowed hook', hook_pts, 0.0022, metal, lure, sides=5)
