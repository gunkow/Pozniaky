import bpy
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath='assets-source/hero/hero.blend')
scene=bpy.context.scene; scene.render.engine='CYCLES'; scene.cycles.samples=32
scene.render.resolution_x=700; scene.render.resolution_y=900; scene.render.resolution_percentage=100
scene.world.color=(.18,.18,.18)
bpy.ops.object.camera_add(location=(3,-6,2.9)); camera=bpy.context.object; camera.data.type='ORTHO'; scene.camera=camera
for loc,power,size in [((1,-4,5),500,5),((-3,-1,3),300,4)]:
    bpy.ops.object.light_add(type='AREA',location=loc); light=bpy.context.object; light.data.energy=power; light.data.shape='DISK'; light.data.size=size; light.rotation_euler=(Vector((0,0,1.5))-light.location).to_track_quat('-Z','Y').to_euler()
def render(name,location,target,scale):
    camera.location=location; camera.rotation_euler=(Vector(target)-camera.location).to_track_quat('-Z','Y').to_euler(); camera.data.ortho_scale=scale
    scene.render.filepath='assets-source/hero/'+name+'.png'; bpy.ops.render.render(write_still=True)
render('control',(3,-6,2.9),(0,0,1.13),2.8)
render('face',(.6,-5,2.22),(0,0,1.99),.72)
render('back',(-3,6,2.9),(0,0,1.13),2.8)
