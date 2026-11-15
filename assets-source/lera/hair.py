"""Combed shoulder-length hair in the local coordinates of Lera's portrait."""
import math
from portrait import material, mesh, mix, smooth_profiles


def build_hair(head):
    # Guides run from the part, over the skull, behind the ears and onto the collar.
    # Each row moves farther back, ending on the centre line at the nape.
    guides = [
        [(0,-96,269),(54,-113,247),(110,-85,211),(134,-37,160),(132,3,98),(113,7,28),(100,-23,-48),(127,-58,-111)],
        [(0,-94,282),(66,-100,273),(119,-75,230),(143,-22,170),(144,10,97),(120,25,23),(115,2,-59),(143,-42,-137)],
        [(0,-64,305),(72,-79,291),(129,-61,242),(150,-7,175),(151,23,101),(137,38,18),(132,23,-66),(160,-20,-121)],
        [(0,-16,317),(76,-40,305),(135,-28,251),(157,22,178),(154,47,106),(145,62,14),(143,57,-75),(158,47,-134)],
        [(0,32,316),(77,12,310),(131,39,248),(150,65,180),(145,87,99),(132,100,12),(135,99,-72),(147,100,-140)],
        [(0,68,303),(72,71,292),(105,96,243),(120,110,172),(109,130,99),(98,139,6),(106,134,-79),(114,151,-133)],
        [(0,87,293),(42,95,281),(69,125,233),(66,145,165),(62,152,93),(57,154,8),(63,153,-78),(67,169,-140)],
        [(0,90,291),(0,111,273),(0,144,225),(0,158,164),(0,163,91),(0,159,8),(0,164,-78),(0,176,-138)],
    ]
    paths = [smooth_profiles(path, 4) for path in guides]
    mat = material('espresso chestnut', (.026,.013,.009), .83)
    verts, faces, colors = [], [], []
    columns = 16 * (len(paths) - 1) + 1
    for side in (-1, 1):
        for row, section in enumerate(zip(*paths)):
            t = row / (len(paths[0]) - 1)
            for col, (x,y,z) in enumerate(smooth_profiles(section, 16)):
                u = col / (columns - 1)
                # Offset the part at the forehead and sweep it back toward the centre.
                part = -12 * (1-u) * max(0, 1-t*2)
                phase = 2*math.pi*(7*u + .18*math.sin(8*u + t*3)) + side*.7
                lock = math.cos(phase)
                ripple = (2.1*lock + .9*math.cos(phase*2.2)) * math.sin(math.pi*t/2)
                x += ripple * math.sin(math.pi*u+.6)*(1-u) + (4 if side<0 else 0)*math.sin(math.pi*t)*(1-u)
                y += ripple*u*(1-u) + side*13*(1-u)**2*math.sin(math.pi*t)
                z += 2.8 * math.sin(math.pi*min(1,t*5)) * (1-u)
                z += (7*lock + 5*math.sin(27*u + side)) * t**5 * (1-u)
                # Lift the roots on either side of the part and soften the heavier temple lock.
                root_lift = math.sin(math.pi*min(1,t*3)) * (1-u)**.7
                z += (10 if side<0 else 6)*root_lift
                y -= 5*root_lift
                x += (12 if side<0 else 6)*math.sin(t*math.pi)**2*(1-u)**3
                # Follow the narrower temples of the portrait at the front edge.
                temple = math.exp(-((t-.29)/.15)**2) * (1-u)**9
                x -= 11*temple
                y += 16*temple
                if side < 0:
                    y -= 37*math.sin(math.pi*t/2)**2*(1-u)**4
                    x += 12*t**2*(1-u)**3
                verts.append(((part + side*x)/1000, y/1000, z/1000))
                tone = .36 + .17*lock + .12*math.sin(2.31*phase) + .23*t
                tone += .12*math.cos(phase*5.1 + math.sin(phase))
                colors.append(mix((.008,.003,.002),(.047,.021,.013),tone))
                if row and col:
                    i = len(verts)-1
                    quad = (i-columns-1,i-columns,i,i-1)
                    faces.append(quad if side < 0 else quad[::-1])
    # Overlapping tapered locks carry the sweep past the ears and break up the lower silhouette.
    surface = verts.copy()
    row_count = len(paths[0])
    for half, side in enumerate((-1, 1)):
        for j, centre in enumerate((3, 9, 19, 37, 54, 71, 88, 101)):
            first = 5 + j % 4
            for row in range(first, row_count):
                t = (row-first)/(row_count-1-first)
                width = (2.7 if j<3 else 4.0)*math.sin(math.pi*t)**.65 + .07
                for k in range(5):
                    w = (k-2)/2
                    c = centre + w*width + 1.8*math.sin(t*5+j)
                    i = (half*row_count + row)*columns + int(c)
                    point = [a+(b-a)*(c%1) for a,b in zip(surface[i],surface[i+1])]
                    lift = (.002+.004*(1-w*w))*math.sin(math.pi*t) + .001
                    point[0] += side*(lift + .009*t**5)*math.cos(centre/columns*1.5)
                    point[1] += lift*math.sin(centre/columns*1.5) - (.015 if j<3 else 0)*t**3
                    point[2] -= (.014+.005*math.cos(j))*t**4
                    verts.append(point)
                    colors.append(mix((.014,.006,.004),(.043,.020,.010),.4+.3*(1-w*w)+.22*t))
                    if row>first and k:
                        i = len(verts)-1
                        quad = (i-6,i-5,i,i-1)
                        faces.append(quad if side<0 else quad[::-1])
    # Roll the cut front edge back to the skin so the roots sit flush in profile.
    for half, side in enumerate((-1, 1)):
        for row in range(row_count):
            edge = (half*row_count+row)*columns
            x,y,z = surface[edge]
            t = row/(row_count-1)
            inset = math.sin(math.pi*min(1,t*1.6))
            verts.append((x-side*(.003+.012*inset), y+.002+.014*inset, z-.002*inset))
            colors.append((.013,.006,.004))
            if row:
                i = len(verts)-1
                quad = (edge-columns,edge,i,i-1)
                faces.append(quad if side>0 else quad[::-1])
    hair = mesh('Lera Hair', verts, faces, mat, head)
    attr = hair.data.color_attributes.new(name='Tint', type='BYTE_COLOR', domain='POINT')
    for item, color in zip(attr.data, colors):
        item.color = (*color, 1)
    return hair
