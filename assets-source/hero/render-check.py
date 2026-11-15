"""Review exported GLBs: Blender --background --python assets-source/hero/render-check.py -- hero [face,...]."""
import bpy
import sys
from pathlib import Path
from mathutils import Matrix, Vector

BASE=Path(__file__).resolve().parents[2]
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['hero']
kind=args[0]
assert kind in ('hero','boxer','lera')
out=BASE/'assets-source'/kind
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(BASE/'public/assets/characters'/(kind+'.glb')))
scene=bpy.context.scene
scene.render.engine='CYCLES'; scene.cycles.samples=32
scene.cycles.use_denoising=True
scene.render.resolution_x=900; scene.render.resolution_y=1100; scene.render.resolution_percentage=100
scene.world.use_nodes=True
scene.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.16,.18,.22,1)
scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.35
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'

def aim(obj,target):
    obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()

for name,loc,power,size in [('key',(-3,-4,4.5),420,3),('fill',(3,-2,2.8),180,3),('rim',(1,3,4),360,2.5)]:
    data=bpy.data.lights.new(name,'AREA'); data.energy=power; data.shape='DISK'; data.size=size
    obj=bpy.data.objects.new(name,data); scene.collection.objects.link(obj); obj.location=loc; aim(obj,(0,0,1.7))
data=bpy.data.cameras.new('Review camera'); camera=bpy.data.objects.new('Review camera',data)
scene.collection.objects.link(camera); scene.camera=camera; data.type='ORTHO'
head_z=2.19 if kind=='boxer' else (1.89 if kind=='lera' else 2.015)
body_z=1.23 if kind=='boxer' else (1.10 if kind=='lera' else 1.15)
views={
    'face':((.10,-5,head_z+.04),(0,-.025,head_z),.66),
    'three-quarter':((3,-5,head_z+.18),(0,-.015,head_z),.72),
    'profile':((5,-.5,head_z+.03),(0,0,head_z),.73),
    'control':((3,-6,2.6),(0,0,body_z),2.95),
    'front':((0,-6,body_z+.1),(0,0,body_z),2.95),
    'back':((-3,6,2.7),(0,0,body_z),2.95),
    'back-head':((1.5,5,head_z+.14),(0,0,head_z),.75),
}
if kind=='hero':
    views['unwound-head']=views['back-head']
    poses={
        'swing':{'Arm.L':-2.5,'Arm.R':-2.7,'Forearm.L':-.2,'Forearm.R':-.2,'Leg.L':-.35,'Leg.R':.45,'Shin.L':.55,'Shin.R':.75,'Torso':.18},
        'mantle':{'Arm.L':-2.5,'Arm.R':-2.7,'Forearm.L':-.9,'Forearm.R':-.9,'Leg.L':-1.1,'Leg.R':-.5,'Shin.L':1.45,'Shin.R':1.2,'Torso':.35},
    }
elif kind=='lera':
    poses={
        'run':{'Arm.L':-.65,'Arm.R':-.35,'Forearm.L':-1.0,'Forearm.R':-.82,'Leg.L':.55,'Leg.R':-.55,'Shin.L':.2,'Shin.R':.85,'Torso':.22},
        'cast':{'Arm.L':-.85,'Arm.R':-1.15,'Forearm.L':-.55,'Forearm.R':-.48,'Leg.L':-.32,'Leg.R':.42,'Shin.L':.52,'Shin.R':.68,'Torso':.16},
    }
else:
    poses={
        'guard':{'Arm.L':-1.2,'Arm.R':-1.15,'Forearm.L':-1.55,'Forearm.R':-1.55},
        'flight':{'Arm.L':-1.05,'Arm.R':-2.7,'Forearm.L':-1.55,'Forearm.R':-.2,'Leg.L':-.38,'Leg.R':.35,'Shin.L':.5,'Shin.R':.5},
    }
armature=next((o for o in scene.objects if o.type=='ARMATURE'),None)
rest_objects={o:o.matrix_basis.copy() for o in scene.objects if o.type=='EMPTY'}
def hand_position():
    if armature:
        bone=armature.pose.bones['Forearm.R']
        rest=bone.bone.matrix_local
        return armature.matrix_world @ bone.matrix @ rest.inverted() @ (rest.translation+Vector((0,0,-.34)))
    return bpy.data.objects['Forearm.R'].matrix_world @ Vector((0,0,-.34))

def pose_joint(name,angle):
    if armature and name in armature.pose.bones:
        bone=armature.pose.bones[name]; rest=bone.bone.matrix_local
        parent=bone.parent.matrix @ bone.parent.bone.matrix_local.inverted() if bone.parent else Matrix.Identity(4)
        bone.matrix=parent @ Matrix.Translation(rest.translation) @ Matrix.Rotation(angle,4,'X') @ Matrix.Translation(-rest.translation) @ rest
    else:
        bpy.data.objects[name].rotation_euler.x=angle
    bpy.context.view_layer.update()

selected=args[1].split(',') if len(args)>1 else list(views)+list(poses)
for name in selected:
    for obj,matrix in rest_objects.items():
        obj.rotation_mode='XYZ'; obj.matrix_basis=matrix
    if armature:
        for bone in armature.pose.bones: bone.matrix_basis=Matrix.Identity(4)
    bpy.context.view_layer.update()
    if name=='unwound-head':
        bpy.data.objects['Crown'].scale=(.45,.45,.45)
        bpy.data.objects['Crown'].rotation_euler.z=1.3
    rest_hand=hand_position()
    if name in poses:
        for joint,angle in poses[name].items(): pose_joint(joint,angle)
        bpy.context.view_layer.update()
        assert (hand_position()-rest_hand).length>.25, 'Review pose must move the actual exported hand'
        loc,target,scale=(3,-6,2.7),(0,0,body_z),3.3
    else:
        loc,target,scale=views[name]
    camera.location=loc; aim(camera,target); data.ortho_scale=scale
    scene.render.filepath=str(out/(name+'.png'))
    bpy.ops.render.render(write_still=True)
