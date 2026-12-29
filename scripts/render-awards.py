"""Blender 5: blender -b --factory-startup -t 4 -P scripts/render-awards.py
Requires cwebp. Generates transparent sprites with no third party assets.
"""
import bpy
from math import pi, sin, cos
from mathutils import Vector
from pathlib import Path
import subprocess
import tempfile

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 5
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Studio')
scene.world.color = (.115, .14, .24)

def material(name, rgb, metal=.82, rough=.21):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    node = m.node_tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value = (*rgb, 1)
    node.inputs['Metallic'].default_value = metal
    node.inputs['Roughness'].default_value = rough
    node.inputs['Coat Weight'].default_value = .32
    return m

navy = material('Midnight enamel', (.008,.025,.088),.38,.23)
obsidian = material('Foot',(.009,.012,.035),.4,.3)
def finish(obj, mat, bevel=0):
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new('Edge catchlight','BEVEL')
        mod.width, mod.segments = bevel, 4
        obj.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return obj

def mesh(name, verts, faces, mat, bevel=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    return finish(obj, mat, bevel)

def turn(profile, mat):
    n = 128
    verts = [(r*cos(i*2*pi/n), r*sin(i*2*pi/n), z) for r,z in profile for i in range(n)]
    faces = [(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i)
             for j in range(len(profile)-1) for i in range(n)]
    obj = mesh('Spun metal',verts,faces,mat)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj

def disk(r,z,x,y,depth,mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=r,depth=depth,
        location=(x,y,z), rotation=(pi/2,0,0))
    finish(bpy.context.object,mat,.024)

def box(loc, dims, mat, bevel):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    bpy.context.object.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    finish(bpy.context.object, mat, bevel)

def tube(coords, radius, mat):
    c = bpy.data.curves.new('Cast handle','CURVE')
    c.dimensions='3D'
    c.bevel_depth, c.bevel_resolution, c.resolution_u = radius, 6, 16
    c.use_fill_caps=True
    spline=c.splines.new('BEZIER')
    spline.bezier_points.add(len(coords)-1)
    for point,xyz in zip(spline.bezier_points, coords):
        point.co=xyz
        point.handle_left_type=point.handle_right_type='AUTO'
    obj=bpy.data.objects.new('Handle',c)
    scene.collection.objects.link(obj)
    finish(obj,mat)

def medal(rank, metal, trim):
    # Recessed field, knurled edge and a raised five-point relief.
    disk(1.86,2.35,0,0,.33,metal)
    disk(1.79,2.35,0,-.15,.18,trim)
    disk(1.59,2.35,0,-.24,.07,metal)
    disk(1.34,2.35,0,-.28,.05,navy)
    for i in range(44):
        angle = i * 2*pi/44
        disk(.046,2.35 + 1.47*cos(angle),1.47*sin(angle),-.29,.065,trim)
    verts = [(r*sin(i*pi/5),-.325,2.35+r*cos(i*pi/5)) for i in range(10) for r in [1.22 if i%2==0 else .62]]
    verts.append((0,-.92,2.35))
    mesh('Faceted star',verts,[(10,(i+1)%10,i) for i in range(10)],trim)
    tube([(-.24,0,4.12),(-.22,0,4.41),(.22,0,4.41),(.24,0,4.12)],.092,trim)

def model(rank, metal, trim):
    box((0,0,.18),(2.26,1.55,.27),obsidian,.1)
    box((0,0,.33),(2.16,1.47,.095),trim,.04)
    box((0,0,.59),(1.99,1.32,.55),navy,.11)
    box((0,0,.87),(2.08,1.4,.12),metal,.05)
    box((0,-.679,.592),(1.46,.055,.397),trim,.025)
    for side in [-1,1]:
        disk(.04,.59,side*.62,-.721,.035,metal)
    bpy.ops.object.text_add(location=(0,-.716,.585), rotation=(pi/2,0,0))
    text=bpy.context.object
    text.data.body=str(rank)
    text.data.align_x=text.data.align_y='CENTER'
    text.data.size=.41
    text.data.extrude=.012
    text.data.offset=.012
    finish(text,navy)
    turn([(0,.91),(.71,.92),(.75,.98),(.74,1.03),(.63,1.1),(.44,1.15),
          (.32,1.23),(.23,1.37),(.2,1.53),(.22,1.69),(.32,1.85),(.58,1.97),(0,1.97)],metal)
    for z,r in [(1.1,.6),(1.75,.31),(1.91,.52),(2.02,.63)]:
        turn([(r-.1,z-.05),(r,z-.04),(r+.025,z),(r,z+.04),(r-.1,z+.05)],trim)
    for side in [-1,1]:
        coords=[(1.34,4.12),(1.89,4.2),(2.13,4.08),(2.15,3.83),(2,3.43),
                (1.66,3.04),(1.29,2.8),(1.03,2.59),(.99,2.4),(1.13,2.34),(1.2,2.44)]
        tube([(side*x,0,z) for x,z in coords],.123,metal)
        tube([(side*x,-.112,z) for x,z in coords],.024,trim)
    turn([(0,1.92),(.46,1.92),(.65,2.02),(.92,2.22),(1.12,2.49),(1.27,2.83),
          (1.38,3.24),(1.46,3.75),(1.5,4.16),(1.55,4.35),(1.44,4.35),
          (1.33,3.64),(1.15,2.94),(.88,2.38),(.51,2.1),(0,2.1)],metal)
    turn([(1.46,4.2),(1.59,4.24),(1.63,4.32),(1.62,4.39),(1.58,4.44),
          (1.47,4.44),(1.42,4.39),(1.44,4.31)],trim)
    turn([(1.435,3.96),(1.51,4.0),(1.51,4.045),(1.46,4.07)],trim)
    disk(.775,3.16,0,-1.31,.34,trim)
    disk(.685,3.16,0,-1.485,.065,navy)
    # Ten triangular facets meet at a raised ridge in the centre of the star.
    points=[(r*sin(i*pi/5),-1.53,3.16+r*cos(i*pi/5)) for i in range(10) for r in [.61 if i%2==0 else .31]]
    points.append((0,-1.76,3.16))
    mesh('Star',points,[(10,(i+1)%10,i) for i in range(10)],trim)
    for side in [-1,1]:
        tube([(side*.23,-.91,2.19),(side*.73,-.92,2.44),(side*.97,-.91,2.93)],.027,trim)
        for j in range(5):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=10,
                location=(side*(.53+.14*j),-.922,2.26+.13*j+.021*j*j))
            leaf=bpy.context.object
            leaf.scale=(.073,.06,.18)
            leaf.rotation_euler[1]=side*(1.26-.18*j)
            finish(leaf,trim)

def aim(obj):
    obj.rotation_euler=(Vector((0,0,2.36))-obj.location).to_track_quat('-Z','Y').to_euler()

bpy.ops.object.camera_add(location=(0,-16,5.32))
scene.camera=bpy.context.object
aim(scene.camera)
scene.camera.data.type='ORTHO'
scene.camera.data.ortho_scale=4.98
for x,y,z,w,h,power,color in [
    (-4,-4,6,2,6,820,(1,.94,.85)),(4,-3,4,1,6,650,(.75,.88,1)),
    (0,2,6,5,3,1100,(1,.94,.86)),(0,-5,6,1,1,350,(1,1,1)),
    (-2,-1,8,4,2,610,(1,1,1)),(2,-2,-1,3,1,240,(1,.79,.61))]:
    bpy.ops.object.light_add(type='AREA',location=(x,y,z))
    light=bpy.context.object
    aim(light)
    light.data.shape='RECTANGLE'
    light.data.size=w
    light.data.size_y=h
    light.data.energy=power
    light.data.color=color

folder=Path(__file__).resolve().parents[1]/'public/together'
with tempfile.TemporaryDirectory() as tmp:
    for rank,body,rim in [(1,(1,.47,.035),(1,.66,.12)),(2,(.52,.7,.95),(.79,.88,1)),(3,(.77,.215,.073),(1,.425,.175))]:
        for kind, make, resolution in [('cup', model, 640), ('medal', medal, 320)]:
            make(rank,material('Cup',body),material('Trim',rim,.77,.18))
            scene.render.resolution_x = scene.render.resolution_y = resolution
            scene.camera.data.ortho_scale = 4.98 if kind == 'cup' else 4.45
            scene.render.filepath=tmp+'/prize.png'
            bpy.ops.render.render(write_still=True)
            subprocess.run(['cwebp','-quiet','-q','93',scene.render.filepath,'-o',str(folder/f'{kind}-{rank}.webp')],check=True)
            for obj in list(scene.objects):
                if obj.type not in ('LIGHT','CAMERA'):
                    bpy.data.objects.remove(obj,do_unlink=True)
