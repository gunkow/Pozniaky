import bpy, json, math, struct, sys
import numpy as np
from pathlib import Path
from mathutils import Matrix, Vector

BASE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE/'assets-source/hero'))
from portrait import merge_palette, smooth_profiles, gauss, paint, tube as detail_tube, mesh as detail_mesh
OUT = BASE / 'assets-source/boxer'
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)

def mat(name, rgb, rough=.75):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*rgb,1); p.inputs['Roughness'].default_value=rough
    return m

def smoothstep(lo,hi,value):
    t=max(0,min(1,(value-lo)/(hi-lo))); return t*t*(3-2*t)

skin_roughness=.76
skin=mat('warm skin',(.44,.209,.149),skin_roughness); shade=mat('skin creases',(.32,.146,.102),skin_roughness)
blue=mat('royal blue satin',(.009,.065,.25),.38); yellow=mat('champion gold satin',(.88,.47,.035),.38)
white=mat('cotton boxing wraps',(.88,.87,.79),.88); seam=mat('wrap seams',(.57,.55,.48),.88)
boot=mat('navy boxing leather',(.012,.021,.040),.50); sole=mat('ivory rubber sole',(.68,.68,.60),.50)

def pivot(name,pos,parent=None):
    o=bpy.data.objects.new(name,None); bpy.context.collection.objects.link(o); o.parent=parent; o.location=pos; return o

def ball(name,pos,scale,material,parent,segments=24,rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments,ring_count=rings); o=bpy.context.object; o.name=name; o.parent=parent; o.location=pos; o.scale=scale; o.data.materials.append(material)
    for face in o.data.polygons: face.use_smooth=True
    return o

def profile(name, profiles, material, parent, count=40, deform=None, steps=5):
    # Ascending rings keep the side walls outward on arms as well as the torso.
    profiles=smooth_profiles(sorted(profiles), steps)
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
# Broad chest and lats taper into an athletic waist, with relief in the surface itself.
def anatomy(p,a):
    x,y,z=p; front=max(0,-math.sin(a))**1.5; back=max(0,math.sin(a))**2
    chest=.063*gauss(abs(x),z,.155,.405,.127,.080)
    chest-=.017*gauss(x,z,0,.40,.026,.13)
    chest+=.012*gauss(abs(x),z,.15,.525-abs(x)*.12,.14,.016)
    chest-=.012*gauss(abs(x),z,.15,.315,.12,.017)
    for height,volume in ((.265,.021),(.185,.019),(.11,.013)):
        chest+=volume*gauss(abs(x),z,.065,height,.052,.032)
    chest-=.008*gauss(x,z,0,.20,.014,.16)
    chest+=.018*gauss(abs(x),z,.205,.23,.041,.13)
    chest-=.009*gauss(abs(x),z,.165,.10,.025,.10)
    rear=.030*gauss(abs(x),z,.17,.42,.10,.11)
    rear+=.022*gauss(abs(x),z,.22,.30,.070,.13)
    rear+=.018*gauss(abs(x),z,.07,.53,.055,.10)
    rear-=.013*gauss(x,z,0,.35,.018,.24)
    return x,y-chest*front+rear*back,z
body=profile('sculpted heavyweight torso',[(-.035,0,.005,.225,.135),(.07,0,.006,.225,.137),(.18,0,.008,.238,.145),(.29,0,.008,.285,.17),(.40,0,.009,.335,.182),(.47,0,.012,.345,.168),(.52,0,.013,.29,.137),(.57,0,.008,.18,.115),(.62,0,-.009,.114,.101),(.65,0,-.012,.091,.084)],skin,torso,96,anatomy)
def skin_tint(p):
    x,y,z=p; front=max(0,min(1,-y/.12)); back=max(0,min(1,y/.12))
    shadow=front*(.12*gauss(abs(x),z,.14,.315,.11,.025)+.09*gauss(x,z,0,.22,.018,.19))
    shadow+=back*.12*gauss(x,z,0,.37,.025,.22)
    tone=1-shadow+.025*math.sin(x*131+z*73)*math.sin(y*107-z*59)
    return tuple(c*tone for c in skin.diffuse_color[:3])
paint(body,skin_tint)
for side in (-1,1):
    a=math.acos(side*.167/.335); y=-.182*math.sin(a)+.009
    point=anatomy((side*.167,y,.375),-a)
    ball('subtle chest areola',(point[0],point[1]-.002,point[2]),(.010,.002,.007),shade,torso,16,8)
ball('navel',(0,-.146,.10),(.005,.002,.007),shade,torso,12,8)
head=pivot('Head',(0,0,.72),torso)
# Shorts and wide gold waistband.
profile('shorts seat',[(-.155,0,.012,.18,.10),(-.07,0,.008,.245,.158),(.010,0,0,.248,.157),(.035,0,0,.242,.149)],blue,torso,32,steps=3)
profile('gold waistband',[(.012,0,0,.247,.155),(.025,0,0,.250,.157),(.080,0,0,.236,.151),(.085,0,0,.233,.148)],yellow,torso,48,steps=3)
for j in range(3):
    detail_tube('waistband stitching',[( (.249-j*.004)*math.cos(a),(.157-j*.001)*math.sin(a),.023+j*.025) for a in [math.tau*i/48 for i in range(49)]],.0009,blue,torso,sides=4)
bpy.ops.object.text_add()
label=bpy.context.object; label.name='KLITSCHKO embroidered waistband'; label.parent=torso
label.data.body='KLITSCHKO'; label.data.align_x='CENTER'; label.data.align_y='CENTER'; label.data.size=.040; label.data.extrude=.0004; label.data.resolution_u=2
label.rotation_euler.x=math.pi/2
bpy.ops.object.convert(target='MESH'); bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
for v in label.data.vertices:
    v.co.y=-.157*math.sqrt(max(.1,1-(v.co.x/.245)**2))-.003
    v.co.z+=.052
label.data.materials.append(blue)

for s in (-1,1):
    arm=pivot('Arm.L' if s<0 else 'Arm.R',(s*.33,0,.43),torso)
    def upper_arm(p,a):
        x,y,z=p
        y-=.025*gauss(x,z,s*.032,-.13,.11,.075)*max(0,-math.sin(a))
        y+=.021*gauss(x,z,s*.035,-.12,.11,.12)*max(0,math.sin(a))
        return x,y,z
    profile('deltoid biceps and triceps',[(-.34,s*.045,0,.061,.062),(-.26,s*.045,0,.068,.066),(-.16,s*.038,.006,.085,.084),(-.075,s*.030,.004,.100,.102),(.015,s*.020,0,.112,.118),(.08,s*.004,0,.073,.081),(.105,0,0,.019,.029)],skin,arm,56,upper_arm)
    fore=pivot('Forearm.L' if s<0 else 'Forearm.R',(s*.045,0,-.30),arm)
    profile('elbow and tapered forearm',[(-.25,0,0,.056,.054),(-.19,0,0,.062,.060),(-.11,-s*.007,.006,.083,.079),(-.045,0,.008,.079,.076),(.015,0,.003,.065,.065),(.056,0,0,.036,.040)],skin,fore,48)
    profile('white wrist wrap',[(-.31,0,0,.065,.064),(-.28,0,0,.07,.068),(-.17,0,0,.081,.076)],white,fore,28,steps=3)
    def fist_shape(p,a):
        x,y,z=p
        return math.copysign(abs(x)**.83*.092**.17,x),y-.012,z
    profile('wrapped metacarpals',[(-.425,0,0,.030,.034),(-.409,0,0,.068,.066),(-.385,0,0,.087,.076),(-.34,0,0,.091,.078),(-.30,0,0,.082,.075),(-.27,0,0,.064,.060)],white,fore,32,fist_shape,steps=3)
    # The original thumb extremum fixes the overall .91556m model width.
    ball('wrapped thumb',(s*.075,-.037,-.30),(.037,.047,.061),white,fore,16,8)
    for k in range(4):
        ball('folded knuckle',((k-1.5)*.039,-.030,-.392),(.022,.059,.036),white,fore,12,6)
    for j in range(7):
        z=-.185-j*.033; rx=.080 if j<3 else .091; ry=.076 if j<3 else .079
        pts=[]
        for i in range(25):
            a=math.tau*i/24
            pts.append((rx*math.cos(a),ry*math.sin(a)-(.012 if j>=3 else 0),z+.012*math.sin(a+.5)))
        detail_tube('overlapping wrap edge',pts,.0011,seam,fore,sides=4)
    # Crossing strips lie on the back of the hand and bend around the thumb root.
    for direction in (-1,1):
        vs=[];fs=[]
        for j in range(2):
            for i in range(9):
                t=i/8; x=-.069+.138*t; z=-.30-.092*(t if direction>0 else 1-t)+(j-.5)*.018
                y=-.012-.079*math.sqrt(max(.1,1-(x/.096)**2))-.002
                vs.append((x,y,z))
        for i in range(8): fs.append((i,i+1,i+10,i+9))
        detail_mesh('diagonal hand wrap',vs,fs,white,fore,(.79,.78,.70))
        detail_tube('diagonal wrap stitching',vs[:9],.0008,seam,fore,sides=4)
    for j in range(5):
        z=-.277-j*.014
        r=.99*math.sqrt(1-((z+.30)/.061)**2)
        detail_tube('thumb wrap winding',[(s*(.075+.037*r*math.cos(a)),-.037+.047*r*math.sin(a),z) for a in [math.tau*i/16 for i in range(17)]],.0003,seam,fore,sides=4)
    leg=pivot('Leg.L' if s<0 else 'Leg.R',(s*.145,0,-.15),torso)
    def cloth(p,a):
        x,y,z=p; t=max(0,min(1,(.22-z)/.47))
        fold=.0055*math.sin(9*a+s*z*13)*math.sin(math.pi*t)+.003*math.sin(15*a-z*8)*t
        return x+fold*math.cos(a),y+fold*math.sin(a),z+.006*math.cos(3*a)*t
    trunk_segments=48
    trunks=profile('draped satin trunks',[(.17,-s*.035,0,.135,.143),(.11,-s*.026,.004,.148,.155),(.04,-s*.010,.004,.157,.170),(-.12,0,0,.151,.157),(-.235,0,0,.144,.145)],blue,leg,trunk_segments,cloth,steps=3)
    # A wide side panel and its two seams run continuously from waistband to hem.
    panel=[]; faces=[]
    rows=len(trunks.data.vertices)//trunk_segments
    for j in range(rows):
        for k in range(5):
            p=trunks.data.vertices[j*trunk_segments+((0 if s>0 else trunk_segments//2)+k-2)%trunk_segments].co.copy()
            p.x+=s*.002; panel.append(p)
    for j in range(rows-1):
        for k in range(4):
            i=j*5+k; faces.append((i,i+1,i+6,i+5))
    detail_mesh('gold shorts side panel',panel,faces,yellow,leg)
    for k in (0,4): detail_tube('shorts panel seam',[panel[j*5+k] for j in range(rows)],.0018,yellow,leg,sides=4)
    profile('soft gold shorts hem',[(-.244,0,0,.145,.147),(-.220,0,0,.147,.150)],yellow,leg,trunk_segments,cloth,steps=3)
    profile('quadriceps',[(.02,0,.006,.103,.102),(-.14,0,0,.120,.115),(-.25,-s*.004,-.006,.106,.101),(-.34,0,-.010,.077,.079),(-.40,0,0,.062,.064)],skin,leg,48)
    shin=pivot('Shin.L' if s<0 else 'Shin.R',(0,0,-.36),leg)
    def calf_shape(p,a):
        x,y,z=p
        return x,y+.020*gauss(x,z,0,-.11,.08,.09)*max(0,math.sin(a))-.008*gauss(x,z,0,-.10,.024,.17)*max(0,-math.sin(a)),z
    profile('kneecap and calf',[(.06,0,0,.045,.045),(.015,0,-.009,.075,.078),(-.04,0,.004,.075,.077),(-.13,s*.007,.012,.089,.085),(-.23,0,.008,.067,.063),(-.33,0,0,.053,.055)],skin,shin,48,calf_shape)
    profile('high boxing boot',[(-.505,0,-.055,.083,.151),(-.48,0,-.064,.086,.153),(-.45,0,-.055,.082,.140),(-.41,0,-.018,.072,.105),(-.34,0,0,.066,.070),(-.23,0,0,.069,.068),(-.215,0,0,.073,.071)],boot,shin,32,steps=3)
    profile('boot sole',[(-.52,0,-.055,.083,.151),(-.50,0,-.055,.087,.155)],sole,shin,24,steps=3)
    profile('gold boot collar',[(-.236,0,0,.070,.069),(-.216,0,0,.074,.072)],yellow,shin,24,steps=3)
    for j in range(7):
        z=-.235-j*.028
        for side in (-1,1):
            y=-.071-max(0,-z-.34)*.54
            detail_tube('cross laced boot',[(side*.037,y,z),(0,y-.007,z-.014),(-side*.037,y-.015,z-.028)],.0022,sole,shin,sides=5)
            ball('lace eyelet',(side*.041,y+.003,z),(.005,.002,.005),yellow,shin,8,4)
    for side in (-1,1):
        detail_tube('boot leather seam',[(side*.060,.025,-.23),(side*.062,.035,-.33),(side*.078,.025,-.44),(side*.080,-.055,-.48)],.0015,sole,shin,sides=4)
    detail_tube('boot toe stitching',[(.079*math.cos(a),-.055-.148*math.sin(a),-.486) for a in [math.pi*i/16 for i in range(17)]],.0012,sole,shin,sides=4)

# Bake proportions into the mesh and pivots so joint rotations remain undistorted.
for obj in list(bpy.context.scene.objects):
    obj.location.x *= .94; obj.location.z *= 1.152
    if obj.type == 'MESH':
        for vertex in obj.data.vertices: vertex.co.x *= .94; vertex.co.z *= 1.152

# Join the flesh before remeshing so flexed shoulders and elbows have no socket seams.
bpy.context.view_layer.update()
flesh=[o for o in bpy.context.scene.objects if o.type=='MESH' and o.data.materials[0]==skin]
bpy.ops.object.select_all(action='DESELECT')
for obj in flesh:
    obj.data.transform(obj.matrix_world)
    obj.parent=None; obj.matrix_world=Matrix.Identity(4); obj.select_set(True)
bpy.context.view_layer.objects.active=flesh[0]
bpy.ops.object.join(); body=bpy.context.object; body.name='Continuous athlete skin'
remesh=body.modifiers.new('Connected anatomical surface','REMESH')
remesh.mode='VOXEL'; remesh.voxel_size=.006; remesh.use_smooth_shade=True
bpy.ops.object.modifier_apply(modifier=remesh.name)
smooth=body.modifiers.new('Soft tissue transitions','SMOOTH'); smooth.factor=.55; smooth.iterations=4
bpy.ops.object.modifier_apply(modifier=smooth.name)
decimate=body.modifiers.new('Game mesh budget','DECIMATE')
decimate.ratio=min(1,17000/(2*len(body.data.polygons))); decimate.use_collapse_triangulate=True
bpy.ops.object.modifier_apply(modifier=decimate.name)
body.parent=root
paint(body,lambda p:skin_tint((p.x/.94,p.y,p.z/1.152-1.03)))
# Bandage anchor in exported Three.js Forearm.L/R local space: (0, -0.39168, 0.012).
merge_palette()
# Import after palette merging and body proportion baking to preserve the portrait's UVs and normals.
bpy.ops.import_scene.gltf(filepath=str(OUT/'klitschko-head.glb'))
portrait=bpy.data.objects['Klitschko_Head_6500']
assert portrait.type=='MESH' and portrait.data.uv_layers.active
portrait.name='Klitschko_Head'
portrait.parent=head; portrait.location=(0,.005,-.201)
bpy.context.view_layer.update()
scale=(2.450304-portrait.matrix_world.translation.z)/max(v.co.z for v in portrait.data.vertices)
mesh=portrait.data
mesh.transform(Matrix.Scale(scale,4))
# Use position for the fit so duplicate vertices at UV seams deform together.
for vert in mesh.vertices:
    _,y,z=vert.co
    weight=(1-smoothstep(.081,.167,z))*smoothstep(-.168,-.118,y)
    vert.co.x*=1-.26*weight
    vert.co.y*=1-.29*weight
    vert.co.z-=.033*weight
mesh.update()
# Share the shading of the neck flare across both sides of the overlap.
def blend_neck_normals(obj, weight_at):
    normals=[]
    for loop,corner in zip(obj.data.loops,obj.data.corner_normals):
        p=obj.matrix_world @ obj.data.vertices[loop.vertex_index].co
        tilt=.093*(1-smoothstep(1.88,2.025,p.z))
        flare=Vector((p.x,p.y+.006,tilt)).normalized()
        normals.append(corner.vector.lerp(flare,weight_at(p)).normalized())
    obj.data.normals_split_custom_set(normals)

blend_neck_normals(body,lambda p:smoothstep(1.81,1.872,p.z))
blend_neck_normals(portrait,lambda p:(1-smoothstep(1.94,2.065,p.z))*smoothstep(-.212,-.145,p.y))
nodes=mesh.materials[0].node_tree.nodes
portrait_shader=nodes.get('Principled BSDF')
portrait_shader.inputs['Roughness'].default_value=skin_roughness
portrait_shader.inputs['Specular IOR Level'].default_value=.5
image=next(n.image for n in nodes if n.type=='TEX_IMAGE')
width,height=image.size
rgba=np.empty((height,width,4),np.float32)
image.pixels.foreach_get(rgba.ravel())
pixels=rgba[:,:,:3]
rgb=1.055*np.array(skin.diffuse_color[:3])**(1/2.4)-.055
# Lift baked shadows on skin while keeping the darkest detail in the hair and eyes.
red,_,blue=np.moveaxis(pixels,-1,0)
skin_mask=np.clip((red-.21)/.28,0,1)*np.clip((red-blue-.045)/.15,0,1)
pixels+=(rgb-pixels)*(.34*skin_mask[:,:,None])
# The bottom strip maps the reconstructed neck, including its exposed side walls.
v=(np.arange(height)+.5)/height
t=np.clip((.116-v)/.038,0,1)
blend=(t*t*(3-2*t))[:,None,None]
pixels+=(rgb-pixels)*blend
image.pixels.foreach_set(rgba.ravel())
image.update(); image.pack()
portrait['portrait_source']='Male_Head_Bust.meshy'
assert abs(max((portrait.matrix_world @ v.co).z for v in portrait.data.vertices)-2.450304)<1e-5
asset=BASE/'public/assets/characters/boxer.glb'
bpy.ops.export_scene.gltf(filepath=str(asset),export_format='GLB',export_extras=True)

# glTF skins can use the existing pivot nodes, preserving every animation and tether caller.
data=asset.read_bytes(); json_size=struct.unpack_from('<I',data,12)[0]
gltf=json.loads(data[20:20+json_size]); binary=bytearray(data[28+json_size:])
nodes=gltf['nodes']; parents={child:i for i,node in enumerate(nodes) for child in node.get('children',[])}
names=['Torso','Arm.L','Forearm.L','Arm.R','Forearm.R','Leg.L','Shin.L','Leg.R','Shin.R','Head']
joints=[next(i for i,node in enumerate(nodes) if node['name']==name) for name in names]
def world_position(i):
    p=nodes[i].get('translation',[0,0,0])
    return [a+b for a,b in zip(p,world_position(parents[i]))] if i in parents else p
def accessor(values,fmt,component,kind,count):
    binary.extend(b'\0'*(-len(binary)%4)); start=len(binary)
    binary.extend(struct.pack('<'+fmt*len(values),*values))
    view=len(gltf['bufferViews']); gltf['bufferViews'].append({'buffer':0,'byteOffset':start,'byteLength':len(binary)-start})
    index=len(gltf['accessors']); gltf['accessors'].append({'bufferView':view,'componentType':component,'count':count,'type':kind})
    return index
inverse=[]
for i in joints:
    x,y,z=world_position(i)
    inverse.extend([1,0,0,0,0,1,0,0,0,0,1,0,-x,-y,-z,1])
gltf['skins']=[{'joints':joints,'skeleton':joints[0],'inverseBindMatrices':accessor(inverse,'f',5126,'MAT4',len(joints))}]
body_node=next(node for node in nodes if node['name']=='Continuous athlete skin'); body_node['skin']=0
for primitive in gltf['meshes'][body_node['mesh']]['primitives']:
    position=gltf['accessors'][primitive['attributes']['POSITION']]; view=gltf['bufferViews'][position['bufferView']]
    offset=view.get('byteOffset',0)+position.get('byteOffset',0); stride=view.get('byteStride',12)
    indices=[]; weights=[]
    for i in range(position['count']):
        x,y,z=struct.unpack_from('<3f',binary,offset+i*stride)
        left=x<0; upper=1 if left else 3; lower=5 if left else 7
        if abs(x)>.22 and y>1.04:
            arm=max(smoothstep(.22,.36,abs(x)),(1-smoothstep(1.34,1.52,y))*smoothstep(.22,.28,abs(x)))
            elbow=world_position(joints[upper+1])[1]
            forearm=1-smoothstep(elbow-.07,elbow+.07,y)
            indices.extend([0,upper,upper+1,0]); weights.extend([1-arm,arm*(1-forearm),arm*forearm,0])
        elif y<1.12:
            knee=world_position(joints[lower+1])[1]
            shin=1-smoothstep(knee-.065,knee+.065,y)
            indices.extend([lower,lower+1,0,0]); weights.extend([1-shin,shin,0,0])
        elif y>1.79:
            neck=smoothstep(1.79,1.92,y)*(1-smoothstep(.10,.21,abs(x)))
            indices.extend([0,names.index('Head'),0,0]); weights.extend([1-neck,neck,0,0])
        else:
            indices.extend([0,0,0,0]); weights.extend([1,0,0,0])
    primitive['attributes']['JOINTS_0']=accessor(indices,'H',5123,'VEC4',position['count'])
    primitive['attributes']['WEIGHTS_0']=accessor(weights,'f',5126,'VEC4',position['count'])
binary.extend(b'\0'*(-len(binary)%4)); gltf['buffers'][0]['byteLength']=len(binary)
encoded=json.dumps(gltf,separators=(',',':')).encode(); encoded+=b' '*(-len(encoded)%4)
asset.write_bytes(struct.pack('<III',0x46546c67,2,28+len(encoded)+len(binary))+struct.pack('<II',len(encoded),0x4e4f534a)+encoded+struct.pack('<II',len(binary),0x004e4942)+binary)
# Keep the editable Blender file on the same weighted rig as the shipped GLB.
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
bpy.data.images.remove(image)
bpy.ops.import_scene.gltf(filepath=str(asset))
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'boxer.blend'),compress=True)

# Review separately: Blender --background --python assets-source/hero/render-check.py -- boxer
