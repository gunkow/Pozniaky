import bpy, math, sys
from mathutils import Vector
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE/'assets-source/hero'))
from portrait import portrait, merge_palette, tube as detail_tube, mesh as detail_mesh, mix
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)

def mat(name, color, roughness=.65):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF'); bs.inputs['Base Color'].default_value=(*color,1); bs.inputs['Roughness'].default_value=roughness
    return m
skin=mat('warm skin',(.66,.39,.28)); dark=mat('soft black dress',(.025,.027,.035),.8); shoes=mat('black leather',(.014,.014,.019),.38); lace=mat('ivory embroidery',(.88,.81,.66)); pearl=mat('pearls',(.9,.87,.77),.32)

def empty(name, pos, parent=None):
    o=bpy.data.objects.new(name,None); bpy.context.collection.objects.link(o); o.parent=parent; o.location=pos; return o

def mesh(name, verts, faces, material, parent):
    data=bpy.data.meshes.new(name); data.from_pydata(verts,[],faces); data.update(); o=bpy.data.objects.new(name,data); bpy.context.collection.objects.link(o); o.parent=parent; o.data.materials.append(material)
    for p in data.polygons: p.use_smooth=True
    return o

def ball(name, pos, scale, material, parent=None, segments=24, rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, location=(0,0,0)); o=bpy.context.object; o.name=name; o.parent=parent; o.location=pos; o.scale=scale; o.data.materials.append(material)
    for p in o.data.polygons: p.use_smooth=True
    return o

def tube(name, points, radius, material, parent, cyclic=False):
    curve=bpy.data.curves.new(name,'CURVE'); curve.dimensions='3D'; curve.resolution_u=2; curve.bevel_depth=radius; curve.bevel_resolution=1
    spline=curve.splines.new('POLY'); spline.points.add(len(points)-1)
    for p,co in zip(spline.points,points): p.co=(*co,1)
    spline.use_cyclic_u=cyclic; obj=bpy.data.objects.new(name,curve); bpy.context.collection.objects.link(obj); obj.parent=parent; obj.data.materials.append(material)
    bpy.context.view_layer.objects.active=obj; obj.select_set(True); bpy.ops.object.convert(target='MESH'); obj.select_set(False)
    for p in obj.data.polygons: p.use_smooth=True
    return obj

def rings(name, profiles, material, parent, n=32, deform=None):
    verts=[]
    for z,x,y,rx,ry in profiles:
        for i in range(n):
            a=2*math.pi*i/n; xyz=(x+rx*math.cos(a),y+ry*math.sin(a),z)
            verts.append(deform(xyz,a) if deform else xyz)
    faces=[]
    for j in range(len(profiles)-1):
        for i in range(n):
            a=j*n+i; b=j*n+(i+1)%n; faces.append((a,b,b+n,a+n))
    faces += [tuple(reversed(range(n))), tuple((len(profiles)-1)*n+i for i in range(n))]
    return mesh(name,verts,faces,material,parent)

root=empty('Hero',(0,0,0)); torso=empty('Torso',(0,0,1.08),root)
# A single continuous torso and skirt, with subtle vertical folds below the hips.
dress=[(-.29,0,0,.315,.180),(-.25,0,0,.310,.181),(-.17,0,0,.297,.177),(-.06,0,0,.281,.169),(.03,0,0,.276,.164),(.12,0,0,.245,.148),(.21,0,0,.231,.145),(.29,0,0,.254,.157),(.39,0,0,.280,.155),(.46,0,0,.293,.140),(.51,0,.002,.267,.127),(.55,0,.005,.204,.111),(.58,0,.005,.11,.091)]
def folds(p,a):
    x,y,z=p; amount=max(0,min(1,(.05-z)/.3))*.006*math.cos(10*a)
    return (x+amount*math.cos(a),y+amount*math.sin(a),z)
rings('draped fitted dress',dress,dark,torso,48,folds)
rings('neck',[(.56,0,0,.095,.083),(.65,0,0,.088,.079),(.72,0,0,.09,.08)],skin,torso)
head=empty('Head',(0,0,.79),torso)
# Photo-guided portrait; the Crown stays independent for the runtime unwind animation.
portrait_hair, portrait_skin, facefront = portrait(head, True)
for s in (-1,1):
    ball('pearl earring',(s*.188,-.016,.050),(.010,.009,.012),pearl,head,16,12)
crown=empty('Crown',(0,0,.325),head)
def braid_point(a, strand, filament=0):
    phase=11*a+strand*2*math.pi/3
    center=Vector((.182*math.sin(a),.024+.112*math.cos(a),.190-.181*math.cos(a)-.325))
    outward=Vector((math.sin(a),.43*math.cos(a),-.90*math.cos(a))).normalized()
    across=Vector((0,.85,.49))
    # A flat three-lock plait alternates over/under the crown, instead of a rope torus.
    return center+outward*(.025*math.cos(phase))+across*(.010*math.sin(2*phase)+filament)
for strand in range(3):
    pts=[braid_point(math.tau*i/264,strand) for i in range(265)]
    obj=detail_tube('interlaced crown lock',pts,.0125,portrait_hair,crown,sides=10)
    colors=obj.data.color_attributes.new(name='Tint',type='BYTE_COLOR',domain='POINT')
    for i,item in enumerate(colors.data):
        t=.3+.20*math.sin((i%10)*2.3)+.08*math.sin(i//10*.17+strand)
        item.color=(*mix((.28,.135,.037),(.58,.36,.13),t),1)
# Lay the lace onto the dress surface so it follows the shoulders instead of floating.
def dress_front(x,z):
    for low,high in zip(dress,dress[1:]):
        if low[0] <= z <= high[0]:
            t=(z-low[0])/(high[0]-low[0]); rx=low[3]*(1-t)+high[3]*t; ry=low[4]*(1-t)+high[4]*t
            return -ry*math.sqrt(max(.02,1-(x/rx)**2))-.003
    return -.1
for s in (-1,1):
    vine=[]
    for i in range(41):
        t=i/40; x=s*(.025+.205*t); z=.478+.045*t
        vine.append((x,dress_front(x,z),z))
    tube('collar vine',vine,.0035,lace,torso)
    for i in range(7):
        t=(i+.4)/7; x=s*(.025+.205*t); z=.478+.045*t
        for j in range(5):
            a=2*math.pi*j/5; pts=[]
            for q in range(17):
                b=2*math.pi*q/16
                px=x+.019*math.cos(a)+.017*math.cos(b)*math.cos(a)-.007*math.sin(b)*math.sin(a)
                pz=z+.019*math.sin(a)+.017*math.cos(b)*math.sin(a)+.007*math.sin(b)*math.cos(a)
                pts.append((px,dress_front(px,pz)-.002,pz))
            tube('lace petal',pts,.0024,lace,torso,True)
            detail_mesh('embroidered petal',pts[:-1],[tuple(range(len(pts)-1))],lace,torso)
        ball('lace centre',(x,dress_front(x,z)-.004,z),(.004,.003,.004),pearl,torso,12,8)
    # A narrow back seam keeps the collar legible from the chase camera.
    pts=[]
    for i in range(25):
        t=i/24; x=s*(.025+.20*t); z=.505+.005*t
        pts.append((x,-dress_front(x,z),z))
    tube('back collar',pts,.0035,lace,torso)
    arm=empty('Arm.L' if s<0 else 'Arm.R',(s*.27,0,.47),torso)
    rings('tailored upper sleeve',[(.045,-s*.025,0,.075,.084),(0,s*.008,0,.084,.087),(-.07,s*.035,0,.078,.082),(-.17,s*.055,0,.070,.075),(-.27,s*.063,0,.060,.065),(-.32,s*.065,0,.055,.058),(-.35,s*.065,0,.039,.041)],dark,arm)
    fore=empty('Forearm.L' if s<0 else 'Forearm.R',(s*.065,0,-.32),arm)
    ball('elbow', (0,0,0),(.056,.058,.060),dark,fore)
    rings('tailored forearm',[(.012,0,0,.040,.042),(-.06,s*.005,0,.050,.052),(-.16,s*.012,0,.052,.052),(-.26,s*.017,0,.043,.043),(-.285,s*.017,0,.040,.039)],dark,fore)
    rings('hand', [(-.29,s*.017,0,.039,.035),(-.33,s*.02,-.003,.041,.027),(-.37,s*.02,-.006,.038,.021)],skin,fore,24)
    for i in range(4):
        x=s*.02+(i-1.5)*.019; length=[.038,.047,.045,.035][i]
        tube('finger',[(x,-.005,-.355),(x,-.008,-.37-length*.55),(x,-.01,-.37-length)],.008,skin,fore)
    tube('thumb',[(s*.052,-.008,-.31),(s*.068,-.018,-.345),(s*.071,-.02,-.365)],.011,skin,fore)
    leg=empty('Leg.L' if s<0 else 'Leg.R',(s*.13,0,-.17),torso)
    rings('shaped thigh',[(.02,0,0,.105,.102),(-.10,0,0,.096,.092),(-.22,s*.005,0,.083,.080),(-.34,s*.008,-.003,.069,.068),(-.36,s*.01,-.005,.058,.057),(-.39,s*.01,-.005,.047,.046)],skin,leg)
    shin=empty('Shin.L' if s<0 else 'Shin.R',(s*.01,-.005,-.35),leg)
    ball('knee', (0,0,0),(.067,.065,.069),skin,shin)
    rings('shaped calf',[(.02,0,0,.045,.043),(-.06,0,0,.058,.054),(-.17,0,.004,.067,.064),(-.28,0,.006,.055,.053),(-.40,0,.003,.040,.041),(-.46,0,0,.038,.038)],skin,shin)
    # Slender low-heeled shoe; the lowest point is local Y=0 after export.
    rings('shoe upper',[(-.56,0,-.045,.049,.105),(-.545,0,-.046,.052,.112),(-.52,0,-.035,.050,.105),(-.49,0,-.012,.042,.075),(-.455,0,0,.039,.040)],shoes,shin,32)

# Shared vertex palette merges all detail per joint and surface roughness.
merge_palette()
bpy.context.scene.render.engine='CYCLES'; bpy.context.scene.cycles.samples=32
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(BASE/'assets-source/hero/hero.blend'))
bpy.ops.export_scene.gltf(filepath=str(BASE/'public/assets/characters/hero.glb'),export_format='GLB')
