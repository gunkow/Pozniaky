"""Authored portrait surfaces shared by the two offline Blender builders."""
import bpy
import math
from mathutils import Vector

TAU = math.tau


def material(name, color, roughness=.65):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Roughness'].default_value = roughness
    return m


def paint(obj, color):
    attr = obj.data.color_attributes.get('Tint') or obj.data.color_attributes.new(name='Tint', type='BYTE_COLOR', domain='POINT')
    for v, item in zip(obj.data.vertices, attr.data):
        rgb = color(v.co) if callable(color) else color
        item.color = (*rgb, 1)
    return obj


def mesh(name, verts, faces, mat, parent, color=None):
    if name in {'recessed sclera','brown iris and pupil','corneal glint','upper and lower eyelid volume','tapered eyebrow','nostril cavity','sculpted pinna','upper vermilion','lower vermilion','embroidered petal','diagonal hand wrap'}:
        faces = [tuple(reversed(f)) if (Vector(verts[f[1]])-Vector(verts[f[0]])).cross(Vector(verts[f[2]])-Vector(verts[f[0]])).y>0 else f for f in faces]
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    data.materials.append(mat)
    for p in data.polygons:
        p.use_smooth = True
    if color is not None:
        paint(obj, color)
    return obj


def tube(name, points, radius, mat, parent, color=None, sides=6):
    vs, fs = [], []
    for i, point in enumerate(points):
        p = Vector(point)
        tangent = (Vector(points[min(i+1, len(points)-1)]) - Vector(points[max(0, i-1)])).normalized()
        normal = tangent.cross(Vector((0, 1, 0)))
        if normal.length < .01:
            normal = tangent.cross(Vector((1, 0, 0)))
        normal.normalize()
        bitangent = tangent.cross(normal).normalized()
        r = radius(i/(len(points)-1)) if callable(radius) else radius
        for k in range(sides):
            a = TAU*k/sides
            vs.append(p+r*(normal*math.cos(a)+bitangent*math.sin(a)))
        if i:
            for k in range(sides):
                a = (i-1)*sides+k; b = (i-1)*sides+(k+1)%sides
                fs.append((a, b, b+sides, a+sides))
    fs += [tuple(reversed(range(sides))), tuple((len(points)-1)*sides+k for k in range(sides))]
    return mesh(name, vs, fs, mat, parent, color)


def smooth_profiles(profiles, steps=5):
    out = []
    for i in range(len(profiles)-1):
        p0, p1, p2, p3 = profiles[max(0, i-1)], profiles[i], profiles[i+1], profiles[min(len(profiles)-1, i+2)]
        for j in range(steps):
            t = j/steps
            out.append(tuple(.5*(2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t) for a,b,c,d in zip(p0,p1,p2,p3)))
    return out+[profiles[-1]]


def mix(a, b, t):
    t = max(0, min(1, t))
    return tuple(x*(1-t)+y*t for x,y in zip(a,b))


def gauss(x, z, cx, cz, wx, wz):
    return math.exp(-((x-cx)/wx)**2-((z-cz)/wz)**2)


def portrait(head, female):
    skin_rgb = (.61, .365, .245) if female else (.51, .278, .181)
    skin = material('portrait skin', skin_rgb)
    eye = material('moist eyes', (.8, .77, .68), .3)
    hair_rgb = (.32, .174, .057) if female else (.024, .017, .013)
    hair = material('combed hair', hair_rgb, .72)
    def hair_edge(a):
        frontness=max(0,-math.sin(a))
        if female:
            return .010+.248*frontness**.65-.030*math.cos(a)*frontness
        if -math.sin(a)<0: return .065+.070*(-math.sin(a))
        if frontness>=.5: return .264+.018*math.cos(a)**2+.002*math.sin(6*a)
        t=frontness/.5
        return .065+.214*t*t*(3-2*t)

    if female:
        profiles = [(-.098, .015, .025, .055),(-.085,.007,.065,.091),(-.06,.003,.101,.114),(-.02,.003,.128,.127),(.035,.004,.151,.137),(.09,.008,.168,.143),(.145,.012,.174,.147),(.205,.016,.170,.143),(.26,.018,.165,.133),(.31,.018,.152,.117),(.36,.022,.117,.090),(.395,.025,.065,.052),(.409,.025,.033,.026),(.414,.025,.012,.009),(.415,.025,.0005,.0005)]
    else:
        profiles = [(-.10,.005,.082,.083),(-.085,0,.120,.108),(-.055,0,.154,.124),(-.015,.004,.166,.134),(.04,.008,.174,.144),(.10,.012,.178,.148),(.16,.015,.177,.147),(.22,.018,.173,.140),(.27,.020,.165,.130),(.315,.022,.145,.110),(.35,.023,.105,.077),(.373,.024,.038,.030),(.376,.024,.017,.012),(.377,.024,.001,.001)]
    profiles = smooth_profiles(profiles, 6)

    def section(z):
        for lo, hi in zip(profiles, profiles[1:]):
            if lo[0] <= z <= hi[0]:
                t = (z-lo[0])/(hi[0]-lo[0])
                return tuple(a+(b-a)*t for a,b in zip(lo[1:],hi[1:]))
        return profiles[0][1:] if z < profiles[0][0] else profiles[-1][1:]

    def front(x, z):
        cy, rx, ry = section(z)
        f = math.sqrt(max(.001, 1-(x/rx)**2))
        y = cy-ry*f**.78
        d = (.050 if female else .057)*gauss(x,z,0,.135,.023 if female else .027,.065)
        d += (.059 if female else .066)*gauss(x,z,0,.073,.028 if female else .034,.022)
        d += .013*gauss(abs(x),z,.031 if female else .037,.058,.014,.014)
        d -= .008*gauss(x,z,0,.044,.033,.009)
        d += .021*gauss(abs(x),z,.106,.085,.044,.040)
        d += .012*gauss(abs(x),z,.127,.125,.026,.025)
        d -= (.017 if female else .028)*gauss(abs(x),z,.076,.164,.047,.028)
        d += (.010 if female else .027)*gauss(abs(x),z,.071,.204 if female else .196,.050,.024)
        d += .008*gauss(abs(x),z,.076,.126,.047,.015)
        d -= .012*gauss(abs(x),z,.123,.024,.030,.039)
        d += .013*gauss(x,z,0,.002,.073,.035)
        d += (.018 if female else .033)*gauss(x,z,0,-.066,.067,.026)
        d -= .004*gauss(x,z,0,-.032,.055,.009)
        d -= .003*gauss(x,z,0,.032,.006,.015)
        d += .002*gauss(abs(x),z,.009,.032,.004,.015)
        # Nasolabial and tear-trough relief is sculpted into the cheek, not inked on.
        d -= (.0024 if female else .006)*gauss(abs(x),z,.042+max(0,.055-z)*.42,.018,.005,.040)
        d -= .0025*gauss(abs(x),z,.051+max(0,.135-z)*.7,.114,.005,.026)
        return y-d*f**3

    def skin_color(p):
        x,y,z = p
        c = skin_rgb
        f = max(0, -y/.10)
        blush = .24*gauss(abs(x),z,.117,.075,.049,.041)*f
        c = mix(c,(.65,.255,.18) if female else (.55,.205,.13),blush)
        c = mix(c,(.38,.185,.145),.22*gauss(abs(x),z,.077,.125,.045,.018)*f)
        c = mix(c,(.32,.20,.16),.22*gauss(abs(x),z,.074,.192,.045,.018)*f)
        if not female:
            beard = max(0,min(1,(.045-z)/.10))*.24*min(1,f)
            beard += .10*gauss(x,z,0,.020,.059,.015)*f
            c = mix(c,(.16,.145,.125),beard)
        noise = math.sin(x*2909+math.sin(z*371))*math.sin(z*1979+y*213)
        return tuple(max(.001,v*(1+.018*noise)) for v in c)

    verts, faces = [], []
    n = 96
    for z,cy,rx,ry in profiles:
        for i in range(n):
            a = TAU*i/n
            x = rx*math.cos(a)
            y = front(x,z) if math.sin(a)<0 else cy+ry*math.sin(a)
            verts.append((x,y,z))
    for j in range(len(profiles)-1):
        for i in range(n):
            # The fitted hair cap is the skull surface above the hairline.
            if profiles[j][0] > max(hair_edge(TAU*i/n),hair_edge(TAU*(i+1)/n))+.002: continue
            a=j*n+i; b=j*n+(i+1)%n
            faces.append((a,b,b+n,a+n))
    faces.append(tuple(reversed(range(n))))
    mesh('anatomical face and jaw',verts,faces,skin,head,skin_color)

    def facial_line(name, coords, radius, color, lift=.001):
        return tube(name,[(x,front(x,z)-lift,z) for x,z in coords],radius,skin,head,color)

    for s in (-1,1):
        cx = s*(.076 if female else .074)
        zc = .163 if female else .160
        width = .045 if female else .041
        upper = .0155 if female else .0095
        lower = .012 if female else .0085
        tilt = s*(.09 if female else -.025)

        def eye_edge(a, expand=0):
            u = math.cos(a)
            x = cx+(width+expand)*u
            h = upper if math.sin(a)>=0 else lower
            z = zc+(h+expand*.7)*math.sin(a)+tilt*(x-cx)
            return x,z

        def eye_y(x,z):
            u=(x-cx)/width
            return front(x,z)-.0035-.0055*max(0,1-u*u)

        vs=[(cx,eye_y(cx,zc),zc)]; fs=[]
        for r in range(1,7):
            for i in range(64):
                x,z=eye_edge(TAU*i/64)
                x=cx+(x-cx)*r/6; z=zc+(z-zc)*r/6
                vs.append((x,eye_y(x,z),z))
        fs += [(0,1+i,1+(i+1)%64) for i in range(64)]
        for r in range(5):
            for i in range(64):
                a=1+r*64+i; b=1+r*64+(i+1)%64
                fs.append((a,b,b+64,a+64))
        mesh('recessed sclera',vs,fs,eye,head,lambda p:mix((.72,.70,.62),(.40,.24,.18),min(.45,abs((p.x-cx)/width)**6+.10*max(0,(p.z-zc)/upper))))
        # Clip the round iris at the lids, so the eye is never a staring white sphere.
        rad = .0168 if female else .0155
        vs=[(cx,eye_y(cx,zc)-.001,zc)]; colors=[(.008,.006,.004)]; fs=[]
        for r in (.40,.46,.67,.90,1):
            for i in range(64):
                a=TAU*i/64; x=cx+rad*r*math.cos(a)
                h=math.sqrt(max(0,1-((x-cx)/width)**2))
                z=max(zc-lower*h+tilt*(x-cx)+.0003,min(zc+upper*h+tilt*(x-cx)-.0003,zc+rad*r*math.sin(a)))
                vs.append((x,eye_y(x,z)-.0012,z))
                c=(.008,.006,.004) if r<=.4 else mix((.050,.025,.009),(.105,.065,.022),.5+.5*math.sin(i*2.39+r*6))
                colors.append(mix(c,(.023,.017,.009),.75 if r==1 else 0))
        fs += [(0,i+1,1+(i+1)%64) for i in range(64)]
        for j in range(4):
            for i in range(64):
                a=1+j*64+i; b=1+j*64+(i+1)%64; fs.append((a,b,b+64,a+64))
        obj=mesh('brown iris and pupil',vs,fs,eye,head)
        attr=obj.data.color_attributes.new(name='Tint',type='BYTE_COLOR',domain='POINT')
        for item,c in zip(attr.data,colors): item.color=(*c,1)
        # Small catchlights remain readable under the game's diffuse daylight.
        for dx,dz,r in [(-.004,.005,.0018),(.004,-.003,.0007)]:
            points=[(cx+dx,eye_y(cx+dx,zc+dz)-.0017,zc+dz)]
            points += [(cx+dx+r*math.cos(TAU*i/12),eye_y(cx+dx,zc+dz)-.0018,zc+dz+r*math.sin(TAU*i/12)) for i in range(12)]
            mesh('corneal glint',points,[(0,i+1,(i+1)%12+1) for i in range(12)],eye,head,(.95,.95,.90))
        vs=[]; fs=[]
        for j in range(4):
            t=j/3
            for i in range(64):
                a=TAU*i/64; x,z=eye_edge(a,t*.008)
                y=eye_y(x,z)*(1-t)+front(x,z)*t-.0015*math.sin(math.pi*t)
                vs.append((x,y,z))
        for j in range(3):
            for i in range(64):
                a=j*64+i; b=j*64+(i+1)%64; fs.append((a,b,b+64,a+64))
        mesh('upper and lower eyelid volume',vs,fs,skin,head,skin_color)
        outline=[eye_edge(math.pi*i/32) for i in range(33)]
        tube('lash waterline',[(x,eye_y(x,z)-.001,z) for x,z in outline],lambda t:(.0018 if female else .001)*math.sin(math.pi*t)**.3+.00025,skin,head,(.075,.035,.020) if female else (.18,.09,.055))
        facial_line('upper lid crease',[(x,z+.009) for x,z in outline[3:-3]],.00045,mix(skin_rgb,(.35,.17,.12),.5),.0003)
        lowerline=[eye_edge(math.pi+math.pi*i/28,.007) for i in range(3,26)]
        facial_line('under eye fold',[(x,z-.004) for x,z in lowerline],.0004,mix(skin_rgb,(.25,.12,.09),.20),.0003)
        # Tapered eyebrow surfaces and individual short hairs follow the brow ridge.
        vs=[]; fs=[]
        for j in range(3):
            for i in range(33):
                t=i/32; x=s*(.029+.104*t)
                z=(.198 if female else .189)+(.013 if female else .009)*math.sin(math.pi*t)+(.003 if female else -.005)*t
                thickness=(.005 if female else .011)*math.sin(math.pi*t)**.45+.0004
                z+=(j/2-.5)*thickness
                vs.append((x,front(x,z)-.0016,z))
        for j in range(2):
            for i in range(32):
                a=j*33+i; fs.append((a,a+1,a+34,a+33))
        brow_rgb=(.16,.077,.027) if female else (.057,.034,.021)
        mesh('tapered eyebrow',vs,fs,skin,head,brow_rgb)
        for i in range(30):
            t=(i+.5)/30; x=s*(.029+.104*t)
            z=(.198 if female else .189)+(.013 if female else .009)*math.sin(math.pi*t)+(.003 if female else -.005)*t
            facial_line('brow hair',[(x,z-.0015),(x+s*.002,z+.0007),(x+s*.003,z+.0014)],.00025,mix(brow_rgb,skin_rgb,.18))
        # Open nostril cavities are tucked beneath the integrated alae.
        nx=s*(.026 if female else .033); nz=.050
        vs=[(nx,front(nx,nz)-.002,nz)]
        for i in range(32):
            a=TAU*i/32; x=nx+(.0065 if female else .008)*math.cos(a); z=nz+.0024*math.sin(a)+s*(x-nx)*.17
            vs.append((x,front(x,z)-.002,z))
        mesh('nostril cavity',vs,[(0,i+1,(i+1)%32+1) for i in range(32)],skin,head,(.12,.048,.026))
        facial_line('alar crease',[(s*(.036+.006*math.sin(math.pi*t/20)),.073-.027*t/20) for t in range(21)],.00045,mix(skin_rgb,(.20,.085,.05),.22),.0003)
        # Cartilage shell, concha, helix, antihelix and tragus, all inside the same head draw.
        ear_x=.172 if female else .177; ear_z=.095 if female else .112
        vs=[]; fs=[]
        for j in range(9):
            r=j/8
            for i in range(48):
                a=TAU*i/48
                x=s*(ear_x+.033*r*math.cos(a)+.007*(1-r*r))
                z=ear_z+.052*r*math.sin(a)
                y=-.006-.013*r*r+.005*(1-r)**2
                vs.append((x,y,z))
        for j in range(8):
            for i in range(48):
                a=j*48+i; b=j*48+(i+1)%48; fs.append((a,b,b+48,a+48))
        mesh('sculpted pinna',vs,fs,skin,head,lambda p:mix(skin_rgb,(.43,.18,.12),.3*math.exp(-((p.z-ear_z)/.04)**2)))
        tube('ear helix',[(s*(ear_x+.030*math.cos(a)),-.016,ear_z+.048*math.sin(a)) for a in [TAU*i/64 for i in range(65)]],.0042,skin,head,skin_rgb)
        for branch in (0,1):
            tube('antihelix',[(s*(ear_x+.009+.010*math.sin(t*2.3)+branch*.008*t),-.019,ear_z-.025+.057*t) for t in [i/18 for i in range(19)]],.0026,skin,head,mix(skin_rgb,(.72,.44,.30),.2))
        tube('tragus',[(s*(ear_x-.012),-.019,ear_z-.012),(s*(ear_x-.009),-.026,ear_z),(s*(ear_x-.013),-.020,ear_z+.009)],.005,skin,head,skin_rgb)

    # The mouth has a philtrum, cupid bow, vermilion volumes, wet line and chin sulcus.
    mw=.064 if female else .072
    mouth_z=-.003 if female else -.012
    def mouth_line(x):
        u=x/mw
        return mouth_z+(.006 if female else .0015)*u*u+(.0015 if female else .0007)*math.sin(u*2)
    for upper_lip in (True,False):
        vs=[]; fs=[]
        for j in range(7):
            t=j/6
            for i in range(65):
                x=mw*(-1+2*i/64); u=x/mw; envelope=max(0,1-u*u)
                h=(.009+.004*math.exp(-((abs(u)-.25)/.22)**2)-.002*math.exp(-(u/.13)**2)) if upper_lip else -.013
                if not female: h=(.005+.0015*math.exp(-((abs(u)-.23)/.23)**2)) if upper_lip else -.0085
                z=mouth_line(x)+h*envelope*t
                y=front(x,z)-.0015-(.008 if female else .005)*math.sin(math.pi*t)*envelope
                vs.append((x,y,z))
        for j in range(6):
            for i in range(64):
                a=j*65+i; fs.append((a,a+1,a+66,a+65))
        rgb=(.38,.105,.083) if female else (.40,.205,.145)
        mesh('upper vermilion' if upper_lip else 'lower vermilion',vs,fs,skin,head,lambda p:mix(rgb,skin_rgb,.15+.16*abs(p.x/mw)))
    facial_line('closed mouth seam',[(mw*(-1+2*i/64),mouth_line(mw*(-1+2*i/64))) for i in range(65)],lambda t:.0009*math.sin(math.pi*t)**.4+.0001,(.105,.036,.023),.0025)
    for s in (-1,1):
        facial_line('mouth corner',[(s*(mw+.006*t),mouth_z+.006-.005*t) for t in [i/12 for i in range(13)]],lambda t:.0005*(1-t)+.0001,mix(skin_rgb,(.20,.08,.05),.3),.0003)
    if not female:
        for j in range(3):
            facial_line('forehead fold',[(x,.232+j*.020+.007*(x/.12)**2+.0014*math.sin(x*90+j)) for x in [-.12+.24*i/64 for i in range(65)]],lambda t:.0006*math.sin(math.pi*t),mix(skin_rgb,(.30,.14,.085),.25),.0004)
    for s in (-1,1):
        for j in range(2):
            facial_line('outer eye expression fold',[(s*(.120+.024*t),.145-j*.007-.009*t) for t in [i/15 for i in range(16)]],lambda t:.00038*math.sin(math.pi*t),mix(skin_rgb,(.31,.15,.10),.18),.0003)

    top=.415 if female else .377
    def scalp(a,t):
        edge=hair_edge(a); z=edge+(top-edge)*t
        cy,rx,ry=section(min(z,profiles[-1][0]))
        ripple=.001*(math.sin(a*101+t*9)+.35*math.sin(a*191-t*28))*math.sin(math.pi*t)
        clearance=.001+.002*min(1,t*12)
        x=(rx+clearance+ripple)*math.cos(a)
        y=front(rx*math.cos(a),z)-clearance-ripple if math.sin(a)<0 else cy+(ry+clearance+ripple)*math.sin(a)
        return x,y,z

    vs=[]; fs=[]
    for j in range(41):
        for i in range(112): vs.append(scalp(TAU*i/112,1-(1-j/40)**2))
    for j in range(40):
        for i in range(112):
            a=j*112+i; b=j*112+(i+1)%112; fs.append((a,b,b+112,a+112))
    fs.append(tuple(40*112+i for i in range(112)))
    def hair_color(p):
        variation=.5+.5*math.sin(p.x*231+p.z*127+p.y*163)
        c=mix(hair_rgb,tuple(v*1.7 for v in hair_rgb),variation*.45)
        if not female: c=mix(c,(.15,.125,.095),.34*gauss(abs(p.x),p.z,.168,.13,.035,.065))
        return c
    mesh('fitted scalp and hairline',vs,fs,hair,head,hair_color)
    # Fine laid hair is geometry, not a texture that disappears at the hairline.
    if female:
        for k in range(72):
            u=k/71; pts=[]
            for j in range(22):
                t=j/21; a=-2.12+1.90*t+.10*u
                h=.035+.90*u-.05*math.sin(math.pi*t)*(1-u)
                x,y,z=scalp(a,min(.97,h))
                pts.append((x*1.006,y-.0017,z+.0004))
            tube('side swept blonde filaments',pts,.00045,hair,head,mix(hair_rgb,(.67,.43,.17),.12+.3*((k*17)%19)/19),sides=4)
    else:
        vs=[]; fs=[]; cols=[]
        for k in range(1600):
            a=TAU*((k*.61803398875)%1); t=.015+.965*((k*.754877666)%1)
            p=Vector(scalp(a,t)); q=Vector(scalp(a+.015,t+.008 if t<.98 else t-.008))
            normal=Vector((math.cos(a),math.sin(a),.5)).normalized()
            p+=normal*.0007; q+=normal*.0010
            cross=(q-p).cross(normal).normalized()*.00025
            idx=len(vs); vs += [p-cross,p+cross,q+cross,q-cross]; fs.append((idx,idx+1,idx+2,idx+3))
            c=mix(hair_rgb,(.075,.050,.028),.15+.45*((k*13)%23)/23); cols.extend([c]*4)
        o=mesh('short combed hair strokes',vs,fs,hair,head)
        attr=o.data.color_attributes.new(name='Tint',type='BYTE_COLOR',domain='POINT')
        for item,c in zip(attr.data,cols): item.color=(*c,1)
    return hair, skin, front


def merge_palette():
    """Vertex colours keep facial detail while one joint/material remains one draw."""
    materials, groups = {}, {}
    for obj in list(bpy.context.scene.objects):
        if obj.type != 'MESH': continue
        old=obj.data.materials[0]
        if not obj.data.color_attributes.get('Tint'): paint(obj,old.diffuse_color[:3])
        rough=round(old.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value,2)
        if rough not in materials:
            m=material('authored colour %.2f'%rough,(1,1,1),rough)
            node=m.node_tree.nodes.new('ShaderNodeVertexColor'); node.layer_name='Tint'
            m.node_tree.links.new(node.outputs['Color'],m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
            materials[rough]=m
        obj.data.materials.clear(); obj.data.materials.append(materials[rough])
        groups.setdefault((obj.parent,rough),[]).append(obj)
    for objects in groups.values():
        bpy.ops.object.select_all(action='DESELECT')
        for obj in objects: obj.select_set(True)
        bpy.context.view_layer.objects.active=objects[0]
        if len(objects)>1: bpy.ops.object.join()
        # Apply mesh transforms only; articulated pivot transforms stay at rest.
        bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
    assert len(groups)<40, len(groups)
