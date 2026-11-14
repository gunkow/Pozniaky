import bpy, math
from mathutils import Vector
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)

def mat(name, color, roughness=.65):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF'); bs.inputs['Base Color'].default_value=(*color,1); bs.inputs['Roughness'].default_value=roughness
    return m
skin=mat('warm skin',(.66,.39,.28)); lip=mat('muted rose lips',(.40,.12,.105)); dark=mat('soft black dress',(.025,.027,.035),.8); shoes=mat('black leather',(.014,.014,.019),.38); lace=mat('ivory embroidery',(.88,.81,.66)); hair=mat('honey blonde',(.54,.32,.105)); hair2=mat('braid gold',(.68,.43,.16)); hair3=mat('braid light',(.77,.54,.24)); hairline=mat('fine golden strands',(.81,.57,.25)); eye=mat('eye ivory',(.77,.72,.63)); iris=mat('olive iris',(.19,.21,.14)); pupil=mat('pupil',(.025,.024,.019)); liner=mat('eyeliner',(.23,.12,.09)); brow=mat('brows',(.27,.15,.08)); pearl=mat('pearls',(.9,.87,.77),.32)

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
    curve=bpy.data.curves.new(name,'CURVE'); curve.dimensions='3D'; curve.resolution_u=2; curve.bevel_depth=radius; curve.bevel_resolution=2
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
# Oval skull narrows at cheek and jaw; a shallow, integrated nose rises from the facial surface.
face_profiles=[(-.105,0,.012,.046,.077),(-.085,0,.008,.086,.105),(-.05,0,.005,.123,.126),(0,0,.002,.151,.147),(.06,0,0,.173,.158),(.12,0,0,.181,.164),(.18,0,.003,.182,.158),(.24,0,.006,.176,.148),(.30,0,.01,.161,.133),(.35,0,.015,.125,.105),(.39,0,.018,.06,.06)]
# Interpolate contour rings for a softer cheek and jaw silhouette.
def smooth_profiles(profiles):
    result=[]
    for i in range(len(profiles)-1):
        p0=profiles[max(0,i-1)]; p1=profiles[i]; p2=profiles[i+1]; p3=profiles[min(len(profiles)-1,i+2)]
        for step in range(3):
            t=step/3
            result.append(tuple(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t) for a,b,c,d in zip(p0,p1,p2,p3)))
    return result+[profiles[-1]]
face_profiles=smooth_profiles(face_profiles)
def facial(p,a):
    x,y,z=p; front=max(0,-math.sin(a))**6
    nose=.043*math.exp(-(x/.029)**2-((z-.105)/.060)**2)
    tip=.016*math.exp(-(x/.038)**2-((z-.065)/.023)**2)
    return (x,y-front*(nose+tip),z)
rings('sculpted face',face_profiles,skin,head,64,facial)
# Back and top of scalp sit under the crown; the fringe gives the hair a side-swept hairline.
ball('full blonde hair cap',(0,.045,.17),(.190,.16,.245),hair,head,48,32)
# Thin almond-shaped eye surfaces follow the head instead of projecting as eyeballs.
def facefront(x,z):
    for i in range(len(face_profiles)-1):
        lo,hi=face_profiles[i],face_profiles[i+1]
        if lo[0]<=z<=hi[0]:
            t=(z-lo[0])/(hi[0]-lo[0]); rx=lo[3]*(1-t)+hi[3]*t; ry=lo[4]*(1-t)+hi[4]*t; cy=lo[2]*(1-t)+hi[2]*t
            front=math.sqrt(max(.01,1-(x/rx)**2))
            nose=.043*math.exp(-(x/.029)**2-((z-.105)/.060)**2)+.016*math.exp(-(x/.038)**2-((z-.065)/.023)**2)
            return cy-ry*front-front**6*nose
    return -.15
# A swept scalp patch follows the forehead and joins the cap at the top.
verts=[]; rows=20; cols=40
for j in range(rows+1):
    u=j/rows
    for i in range(cols+1):
        nx=-1+2*i/cols
        hair_edge=.245+.038*(nx+1)/2 + .006*math.sin(nx*math.pi)
        z=hair_edge+(.389-hair_edge)*u
        for k in range(len(face_profiles)-1):
            if face_profiles[k][0]<=z<=face_profiles[k+1][0]:
                a,b=face_profiles[k],face_profiles[k+1]; t=(z-a[0])/(b[0]-a[0]); rx=a[3]*(1-t)+b[3]*t; break
        x=nx*rx*.98
        y=facefront(x,z)-.006
        # The patch intersects the rear cap, avoiding a scalp-colored gap.
        q=1-(x/.190)**2-((z-.17)/.245)**2
        if q>0: y=min(y,.045-.16*math.sqrt(q)-.003)
        verts.append((x,y,z))
faces=[]
for j in range(rows):
    for i in range(cols):
        n=j*(cols+1)+i; faces.append((n,n+1,n+cols+2,n+cols+1))
mesh('swept scalp',verts,faces,hair,head)
# Highlights trace the surface of the swept cap, including the visible top.
for k in range(9):
    pts=[]
    for j in range(51):
        t=j/50; x=-.15+.30*t; z=.31+.055*math.sin(math.pi*t*.85)+k*.005
        q=1-(x/.190)**2-((z-.17)/.245)**2
        if q>.01: pts.append((x,.045-.16*math.sqrt(q)-.004,z))
    if len(pts)>1: tube('fine swept hair',pts,.0012,hairline,head)
for s in (-1,1):
    ball('ear',(s*.177,.004,.095),(.026,.022,.045),skin,head)
    ball('pearl earring',(s*.191,-.006,.057),(.010,.010,.012),pearl,head,16,12)
    cx=s*.079; zc=.155; width=.046
    outline=[]
    for j in range(25):
        a=2*math.pi*j/24; x=cx+width*math.cos(a); z=zc+.013*math.sin(a)*(abs(math.sin(a))**.35)+s*(x-cx)*.08
        outline.append((x,facefront(x,z)-.0025,z))
    verts=[(cx,facefront(cx,zc)-.003,zc)]+outline[:-1]
    mesh('almond eye',verts,[(0,j+1,(j+1)%24+1) for j in range(24)],eye,head)
    # Iris lies almost flush, partially covered by the upper lid.
    ball('iris',(cx,facefront(cx,zc)-.005,zc),(.012,.003,.012),iris,head,20,12)
    ball('pupil',(cx,facefront(cx,zc)-.008,zc),(.006,.002,.007),pupil,head,16,10)
    tube('upper eyelid',outline[:13],.0035,liner,head)
    tube('lower eyelid',outline[12:],.0025,skin,head)
    points=[]
    for j in range(17):
        t=j/16; x=s*(.035+.09*t); z=.203+.012*math.sin(math.pi*t)+.005*t
        points.append((x,facefront(x,z)-.003,z))
    tube('arched eyebrow',points,.0035,brow,head)
# A shallow lip surface creates a cupid bow without a painted-on tube.
verts=[]
for j in range(3):
    for i in range(25):
        x=-.042+.084*i/24; f=max(0,1-(x/.042)**2)
        z=.008 + ([.006*(.75+.25*math.cos(x/.042*math.pi*2)),0,-.007][j])*f
        verts.append((x,facefront(x,z)-.003,z))
faces=[]
for j in range(2):
    for i in range(24):
        a=j*25+i; faces.append((a,a+1,a+26,a+25))
mesh('shaped lips',verts,faces,lip,head)
# Three continuous, interlaced locks wrap around the crown.
crown=empty('Crown',(0,0,.325),head)
for strand,material in enumerate((hair2,hair3,hair2)):
    pts=[]
    for i in range(289):
        a=2*math.pi*i/288; phase=9*a+strand*2*math.pi/3
        pts.append(((.182+.015*math.cos(phase))*math.cos(a),.012+(.150+.015*math.cos(phase))*math.sin(a),.015*math.sin(a)+.019*math.sin(phase)))
    tube('woven crown strand',pts,.021,material,crown,True)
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
        t=i/40; x=s*(.025+.205*t); z=.435+.075*t
        vine.append((x,dress_front(x,z),z))
    tube('collar vine',vine,.0035,lace,torso)
    for i in range(7):
        t=(i+.4)/7; x=s*(.025+.205*t); z=.435+.075*t
        for j in range(5):
            a=2*math.pi*j/5; pts=[]
            for q in range(17):
                b=2*math.pi*q/16
                px=x+.013*math.cos(a)+.012*math.cos(b)*math.cos(a)-.005*math.sin(b)*math.sin(a)
                pz=z+.013*math.sin(a)+.012*math.cos(b)*math.sin(a)+.005*math.sin(b)*math.cos(a)
                pts.append((px,dress_front(px,pz)-.002,pz))
            tube('lace petal',pts,.0022,lace,torso,True)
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

# Merge static parts sharing a pivot and material to keep draw calls low.
groups={}
for obj in list(bpy.context.scene.objects):
    if obj.type=='MESH': groups.setdefault((obj.parent,obj.data.materials[0]),[]).append(obj)
for objects in groups.values():
    if len(objects)>1:
        bpy.ops.object.select_all(action='DESELECT')
        for obj in objects: obj.select_set(True)
        bpy.context.view_layer.objects.active=objects[0]; bpy.ops.object.join()
bpy.context.scene.render.engine='CYCLES'; bpy.context.scene.cycles.samples=32
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(BASE/'assets-source/hero/hero.blend'))
bpy.ops.export_scene.gltf(filepath=str(BASE/'public/assets/characters/hero.glb'),export_format='GLB')
