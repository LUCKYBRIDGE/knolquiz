"""Blender 5: blender -b --factory-startup -t 6 -P scripts/render-podium.py
Requires cwebp. Renders the winners' podium and prints, as fractions of the
picture, where each winner stands and the free part of each front panel, for
`podium` in public/together/award-art.js. Names are live text, never rendered.
"""
import bpy
from bpy_extras.object_utils import world_to_camera_view
from math import pi
from mathutils import Vector
from pathlib import Path
import subprocess
import tempfile

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 72
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 1920, 620
scene.render.resolution_percentage = 100
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = .55
scene.world = bpy.data.worlds.new('Hall')
scene.world.color = (.32, .4, .5)

def material(name, rgb, metal=0, rough=.4, coat=0, grain=None, glow=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    tree = m.node_tree
    node = tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value = (*rgb, 1)
    node.inputs['Metallic'].default_value = metal
    node.inputs['Roughness'].default_value = rough
    node.inputs['Coat Weight'].default_value = coat
    node.inputs['Coat Roughness'].default_value = .16
    if glow:
        node.inputs['Emission Color'].default_value = (*rgb, 1)
        node.inputs['Emission Strength'].default_value = glow
    if grain:
        scale, stretch, amount, depth = grain
        place = tree.nodes.new('ShaderNodeTexCoord')
        mapping = tree.nodes.new('ShaderNodeMapping')
        mapping.inputs['Scale'].default_value = stretch
        noise = tree.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = scale
        noise.inputs['Detail'].default_value = 7
        colors = tree.nodes.new('ShaderNodeValToRGB')
        colors.color_ramp.elements[0].position = .3
        colors.color_ramp.elements[1].position = .72
        colors.color_ramp.elements[0].color = (*[c*(1-amount) for c in rgb], 1)
        colors.color_ramp.elements[1].color = (*rgb, 1)
        bump = tree.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = depth
        bump.inputs['Distance'].default_value = .02
        tree.links.new(place.outputs['Object'], mapping.inputs['Vector'])
        tree.links.new(mapping.outputs['Vector'], noise.inputs['Vector'])
        tree.links.new(noise.outputs['Fac'], colors.inputs['Fac'])
        tree.links.new(colors.outputs['Color'], node.inputs['Base Color'])
        tree.links.new(noise.outputs['Fac'], bump.inputs['Height'])
        tree.links.new(bump.outputs['Normal'], node.inputs['Normal'])
    return m

white = material('White lacquer', (.93, .95, .98), rough=.34, coat=.5, grain=(2.2, (1, 1, 1), .07, .03))
panel = material('Inset panel', (.97, .98, 1), rough=.42, coat=.3, grain=(2.2, (1, 1, 1), .08, .03))
brass = material('Brushed brass', (.95, .58, .14), metal=.55, rough=.3)
navy = material('Navy base', (.012, .042, .115), rough=.34, coat=.6, grain=(3, (1, 1, 1), .12, .02))
carpet = material('Blue carpet', (.012, .1, .42), rough=.95, grain=(95, (1, 1, 1), .5, .7))
seam = material('Shadow gap', (.008, .008, .008), rough=.8)
lamp = material('Warm strip', (1, .7, .36), glow=5)
metals = {
    1: material('Gold numeral', (1, .5, .03), metal=.45, rough=.28),
    2: material('Silver numeral', (.22, .36, .58), metal=.45, rough=.28),
    3: material('Bronze numeral', (.8, .2, .05), metal=.45, rough=.28),
}

def finish(obj, mat, bevel=0):
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new('Edge', 'BEVEL')
        mod.width, mod.segments = bevel, 5
        obj.modifiers.new('Weighted normals', 'WEIGHTED_NORMAL')
    return obj

def box(x0, x1, y0, y1, z0, z1, mat, bevel=.012):
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0+x1)/2, (y0+y1)/2, (z0+z1)/2))
    obj = bpy.context.object
    obj.dimensions = (x1-x0, y1-y0, z1-z0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, mat, bevel)

def frame(x0, x1, z0, z1, y, width, mat):
    for a, b, c, d in [(x0, x1, z1-width, z1), (x0, x1, z0, z0+width), (x0, x0+width, z0, z1), (x1-width, x1, z0, z1)]:
        box(a, b, y-.018, y+.02, c, d, mat, .006)

wide, base = 3.3, .34
# One stepped plinth ties the three blocks together.
box(-5.75, 5.75, -2.05, 1.7, 0, .15, navy, .025)
box(-5.5, 5.5, -1.8, 1.6, .15, base, navy, .025)
box(-5.76, 5.76, -2.062, -2.04, .105, .135, brass, .004)
box(-5.51, 5.51, -1.812, -1.79, .295, .325, brass, .004)

def block(rank, x, top, front):
    x0, x1 = x-wide/2+.012, x+wide/2-.012
    back = 1.4
    box(x0+.06, x1-.06, front+.07, back, base, base+.07, seam, 0)
    box(x0, x1, front, back, base+.06, top-.15, white, .03)
    # Shadow gap with a warm strip, then the overhanging tread.
    box(x0+.05, x1-.05, front+.05, back, top-.155, top-.115, seam, 0)
    box(x0+.09, x1-.09, front+.035, front+.055, top-.146, top-.124, lamp, 0)
    box(x0-.045, x1+.045, front-.075, back+.03, top-.118, top, white, .026)
    box(x0-.05, x1+.05, front-.084, front-.06, top-.088, top-.05, brass, .006)
    box(x0+.13, x1-.13, front+.09, back-.14, top-.01, top+.018, carpet, .014)
    for a, b, c, d in [(x0+.1, x1-.1, front+.06, front+.09), (x0+.1, x1-.1, back-.14, back-.11),
                       (x0+.1, x0+.13, front+.06, back-.11), (x1-.13, x1-.1, front+.06, back-.11)]:
        box(a, b, c, d, top-.01, top+.022, brass, .005)
    # Panelled face with a fine brass fillet.
    low, high = base+.2, top-.29
    box(x0+.2, x1-.2, front-.004, front+.05, low, high, panel, .01)
    frame(x0+.2, x1-.2, low, high, front-.006, .028, brass)
    bpy.ops.object.text_add(location=(x-1.02, front-.012, (low+high)/2), rotation=(pi/2, 0, 0))
    text = bpy.context.object
    for path in ['/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf']:
        if Path(path).exists():
            text.data.font = bpy.data.fonts.load(path)
    text.data.body = str(rank)
    text.data.align_x = 'CENTER'
    text.data.align_y = 'CENTER'
    text.data.size = min(1.25, (high-low)*1.02)
    text.data.extrude = .035
    text.data.bevel_depth = .012
    text.data.bevel_resolution = 4
    finish(text, metals[rank])
    return (Vector((x, front+1.05, top+.018)),
            Vector((x-.58, front, high-.06)), Vector((x+1.38, front, low+.06)))

stands = {
    2: block(2, -wide, 1.98, -1.18),
    3: block(3, wide, 1.62, -1.18),
    1: block(1, 0, 2.5, -1.36),
}

def aim(obj, at):
    obj.rotation_euler = (Vector(at)-obj.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(0, -21, 5.6))
camera = scene.camera = bpy.context.object
camera.data.angle = .575
aim(camera, (0, 0, 1.17))
for x, y, z, w, h, power, color in [
    (-7, -8, 9, 3, 3, 1500, (1, .97, .92)), (6, -7, 6, 2, 5, 170, (.8, .91, 1)),
    (0, 4, 8, 10, 2, 650, (1, .97, .92)), (0, -6, 9, 2, 2, 230, (1, .98, .94))]:
    bpy.ops.object.light_add(type='AREA', location=(x, y, z))
    light = bpy.context.object
    aim(light, (0, 0, 1))
    light.data.shape = 'RECTANGLE'
    light.data.size, light.data.size_y = w, h
    light.data.energy, light.data.color = power, color

bpy.context.view_layer.update()
def seen(at):
    p = world_to_camera_view(scene, camera, at)
    return f'{p.x:.4f}, {1-p.y:.4f}'
for rank, marks in sorted(stands.items()):
    print(f'STEP {rank}: stand [{seen(marks[0])}], plate [{seen(marks[1])}, {seen(marks[2])}]')
folder = Path(__file__).resolve().parents[1]/'public/together'
with tempfile.TemporaryDirectory() as tmp:
    scene.render.filepath = tmp+'/podium.png'
    bpy.ops.render.render(write_still=True)
    subprocess.run(['cwebp', '-quiet', '-q', '88', '-alpha_q', '90', scene.render.filepath, '-o', str(folder/'podium.webp')], check=True)
