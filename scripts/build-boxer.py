import bpy, math, sys
from pathlib import Path
from mathutils import Matrix

BASE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE/'assets-source/hero'))
from portrait import merge_palette, smooth_profiles, gauss, tube as detail_tube, mesh as detail_mesh
OUT = BASE / 'assets-source/boxer'
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)

def mat(name, rgb, rough=.75):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*rgb,1); p.inputs['Roughness'].default_value=rough
    return m
# Match the body's pigment to the imported lower-neck texture in linear RGB.
skin=mat('warm skin',(.423,.184,.122)); shade=mat('facial shadows',(.30,.12,.075)); blue=mat('deep Ukrainian blue',(.012,.14,.42)); yellow=mat('champion yellow',(.98,.64,.025)); white=mat('ivory boxing wraps',(.88,.87,.79)); seam=mat('wrap seams',(.60,.59,.53)); boot=mat('navy boxing boots',(.022,.038,.068))

def pivot(name,pos,parent=None):
    o=bpy.data.objects.new(name,None); bpy.context.collection.objects.link(o); o.parent=parent; o.location=pos; return o

def ball(name,pos,scale,material,parent,segments=24,rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments,ring_count=rings); o=bpy.context.object; o.name=name; o.parent=parent; o.location=pos; o.scale=scale; o.data.materials.append(material)
    for face in o.data.polygons: face.use_smooth=True
    return o

def profile(name, profiles, material, parent, count=40, deform=None):
    profiles=smooth_profiles(profiles, 4)
    vs=[]
    for z,x,y,rx,ry in profiles:
        for i in range(count):
            a=2*math.pi*i/count; p=(x+rx*math.cos(a),y+ry*math.sin(a),z); vs.append(deform(p,a) if deform else p)
    fs=[]
    for j in range(len(profiles)-1):
        for i in range(count):
            a=j*count+i; b=j*count+(i+1)%count; fs.append((a,b,b+count,a+count))
    fs += [tuple(reversed(range(count))),tuple((len(profiles)-1)*count+i for i in range(count))]
    data=bpy.data.meshes.new(name); data.from_pydata(vs,[],fs); data.update(); obj=bpy.data.objects.new(name,data); bpy.context.collection.objects.link(obj); obj.parent=parent; obj.data.materials.append(material)
    for f in data.polygons: f.use_smooth=True
    return obj

root=pivot('Boxer',(0,0,0)); torso=pivot('Torso',(0,0,1.03),root)
# Continuous pectoral, clavicle, abdominal and scapular relief replaces a blank barrel.
def anatomy(p,a):
    x,y,z=p; front=max(0,-math.sin(a))**3; back=max(0,math.sin(a))**3
    chest=.034*gauss(abs(x),z,.15,.38,.125,.085)
    chest-=.012*gauss(x,z,0,.38,.024,.11)
    chest+=.007*gauss(abs(x),z,.16,.49,.12,.014)
    chest-=.008*gauss(abs(x),z,.15,.302,.105,.016)
    chest+=.010*gauss(abs(x),z,.067,.25,.056,.034)
    chest+=.008*gauss(abs(x),z,.065,.17,.050,.035)
    chest+=.007*gauss(abs(x),z,.062,.095,.050,.030)
    chest-=.005*gauss(x,z,0,.18,.013,.15)
    chest+=.009*gauss(abs(x),z,.21,.23,.037,.13)
    rear=.012*gauss(abs(x),z,.17,.41,.09,.10)-.006*gauss(x,z,0,.33,.014,.20)
    return x,y-chest*front+rear*back,z
profile('muscular torso',[(-.10,0,0,.24,.14),(.02,0,0,.245,.145),(.17,0,0,.27,.155),(.30,0,0,.32,.175),(.42,0,0,.36,.18),(.50,0,.005,.33,.15),(.56,0,.005,.22,.115),(.60,0,0,.095,.09)],skin,torso,72,anatomy)
for side in (-1,1):
    ball('subtle chest areola',(side*.167,-.176,.355),(.012,.003,.009),shade,torso,16,8)
ball('navel',(0,-.157,.12),(.006,.002,.009),shade,torso,12,8)
head=pivot('Head',(0,0,.72),torso)
# Shorts and wide gold waistband.
profile('boxing shorts',[(-.15,0,0,.235,.145),(-.12,0,0,.26,.16),(.015,0,0,.25,.15),(.05,0,0,.245,.145)],blue,torso)
profile('gold waistband',[(.015,0,0,.252,.153),(.075,0,0,.248,.15)],yellow,torso)
for j in range(3):
    detail_tube('waistband stitching',[(.251*math.cos(a),.153*math.sin(a),.023+j*.020) for a in [math.tau*i/96 for i in range(97)]],.0012,blue,torso,sides=4)
bpy.ops.object.text_add()
label=bpy.context.object; label.name='KLITSCHKO embroidered waistband'; label.parent=torso
label.data.body='KLITSCHKO'; label.data.align_x='CENTER'; label.data.align_y='CENTER'; label.data.size=.046; label.data.extrude=.0004; label.data.resolution_u=4
label.rotation_euler.x=math.pi/2
bpy.ops.object.convert(target='MESH'); bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
for v in label.data.vertices:
    v.co.y=-.155*math.sqrt(max(.1,1-(v.co.x/.251)**2))-.002
    v.co.z+=.046
label.data.materials.append(blue)

for s in (-1,1):
    arm=pivot('Arm.L' if s<0 else 'Arm.R',(s*.33,0,.43),torso)
    ball('deltoid',(s*.035,0,-.035),(.115,.125,.14),skin,arm)
    profile('upper arm',[(.02,0,0,.09,.09),(-.10,s*.035,0,.105,.10),(-.25,s*.045,0,.09,.085),(-.31,s*.045,0,.073,.071)],skin,arm)
    fore=pivot('Forearm.L' if s<0 else 'Forearm.R',(s*.045,0,-.30),arm)
    ball('elbow',(0,0,0),(.074,.073,.076),skin,fore)
    profile('forearm',[(.015,0,0,.07,.068),(-.06,0,0,.085,.08),(-.17,0,0,.078,.074),(-.24,0,0,.065,.063)],skin,fore)
    profile('white wrist wrap',[(-.31,0,0,.065,.064),(-.28,0,0,.07,.068),(-.17,0,0,.081,.076)],white,fore)
    def fist_shape(p,a):
        x,y,z=p
        return math.copysign(abs(x)**.83*.092**.17,x),y-.012,z
    profile('wrapped metacarpals',[(-.425,0,0,.030,.034),(-.409,0,0,.068,.066),(-.385,0,0,.087,.076),(-.34,0,0,.091,.078),(-.30,0,0,.082,.075),(-.27,0,0,.064,.060)],white,fore,48,fist_shape)
    # The original thumb extremum fixes the overall .91556m model width.
    ball('wrapped thumb',(s*.075,-.037,-.30),(.037,.047,.061),white,fore)
    for k in range(4):
        ball('folded knuckle',((k-1.5)*.039,-.030,-.392),(.022,.059,.036),white,fore,16,10)
    for j in range(7):
        z=-.185-j*.033; rx=.080 if j<3 else .091; ry=.076 if j<3 else .079
        pts=[]
        for i in range(65):
            a=math.tau*i/64
            pts.append((rx*math.cos(a),ry*math.sin(a)-(.012 if j>=3 else 0),z+.012*math.sin(a+.5)))
        detail_tube('overlapping wrap edge',pts,.0011,seam,fore,sides=5)
    # Crossing strips lie on the back of the hand and bend around the thumb root.
    for direction in (-1,1):
        vs=[];fs=[]
        for j in range(2):
            for i in range(33):
                t=i/32; x=-.069+.138*t; z=-.30-.092*(t if direction>0 else 1-t)+(j-.5)*.018
                y=-.012-.079*math.sqrt(max(.1,1-(x/.096)**2))-.002
                vs.append((x,y,z))
        for i in range(32): fs.append((i,i+1,i+34,i+33))
        detail_mesh('diagonal hand wrap',vs,fs,white,fore,(.79,.78,.70))
        detail_tube('diagonal wrap stitching',[vs[i] for i in range(33)],.0008,seam,fore,sides=4)
    for j in range(5):
        z=-.277-j*.014
        r=.99*math.sqrt(1-((z+.30)/.061)**2)
        detail_tube('thumb wrap winding',[(s*(.075+.037*r*math.cos(a)),-.037+.047*r*math.sin(a),z) for a in [math.tau*i/32 for i in range(33)]],.0003,seam,fore,sides=4)
    leg=pivot('Leg.L' if s<0 else 'Leg.R',(s*.145,0,-.15),torso)
    profile('shorts leg',[(.04,0,0,.14,.14),(-.13,0,0,.15,.14),(-.20,0,0,.14,.13)],blue,leg)
    for side in (-1,1):
        pts=[(side*.146,-.015,-.01-.18*i/24) for i in range(25)]
        detail_tube('shorts gold side piping',pts,.006,yellow,leg,sides=6)
    profile('yellow shorts hem',[(-.205,0,0,.141,.132),(-.177,0,0,.147,.136)],yellow,leg)
    ball('thigh',(0,0,-.24),(.118,.115,.18),skin,leg)
    shin=pivot('Shin.L' if s<0 else 'Shin.R',(0,0,-.36),leg)
    ball('knee',(0,0,0),(.088,.087,.085),skin,shin)
    profile('calf',[(.01,0,0,.07,.07),(-.10,0,0,.09,.085),(-.23,0,0,.078,.073),(-.31,0,0,.063,.063)],skin,shin)
    profile('high boxing boot',[(-.52,0,-.055,.08,.15),(-.50,0,-.055,.085,.155),(-.46,0,-.04,.085,.14),(-.40,0,-.005,.071,.085),(-.29,0,0,.072,.07)],boot,shin)
    profile('boot sole',[(-.52,0,-.055,.082,.152),(-.50,0,-.055,.086,.156)],white,shin)
    for j in range(4):
        z=-.32-j*.035
        for side in (-1,1):
            detail_tube('cross laced boot',[(side*.044,-.074,z),(-side*.044,-.079,z-.032)],.0028,white,shin,sides=6)
            ball('lace eyelet',(side*.047,-.071,z),(.006,.002,.006),yellow,shin,12,6)
    detail_tube('boot toe stitching',[(.078*math.cos(a),-.052-.143*math.sin(a),-.485) for a in [math.pi*i/32 for i in range(33)]],.0017,white,shin,sides=4)

# Bake proportions into the mesh and pivots so joint rotations remain undistorted.
for obj in list(bpy.context.scene.objects):
    obj.location.x *= .94; obj.location.z *= 1.152
    if obj.type == 'MESH':
        for vertex in obj.data.vertices: vertex.co.x *= .94; vertex.co.z *= 1.152
# Bandage anchor in exported Three.js Forearm.L/R local space: (0, -0.39168, 0.012).
merge_palette()
# Import after palette merging and body proportion baking to preserve the portrait's UVs and normals.
bpy.ops.import_scene.gltf(filepath=str(OUT/'klitschko-head.glb'))
portrait=bpy.data.objects['Klitschko_Head']
assert portrait.type=='MESH' and portrait.data.uv_layers.active
portrait.parent=head; portrait.location=(0,.015,-.201)
bpy.context.view_layer.update()
scale=(2.450304-portrait.matrix_world.translation.z)/max(v.co.z for v in portrait.data.vertices)
portrait.data.transform(Matrix.Scale(scale,4))
portrait['portrait_source']='Politics Pack Caricature / Klishko_low_face_1_0'
assert abs(max((portrait.matrix_world @ v.co).z for v in portrait.data.vertices)-2.450304)<1e-5
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'boxer.blend'))
bpy.ops.export_scene.gltf(filepath=str(BASE/'public/assets/characters/boxer.glb'),export_format='GLB',export_extras=True)

# Review separately: Blender --background --python assets-source/hero/render-check.py -- boxer
