"""Build the floating decor kit (puffy stickers from the BREATHE feed) and export it for the website.

Run from the repo root:
  blender -b --factory-startup --python blender/build_decor.py -- [--render out.png]

Inputs:  blender/data/mesh/{star,flower,plus,cloud,asterisk,sparkle,pill_l,pill_r}.obj (scripts/inflate.py decor)
Outputs: blender/out/decor.glb with one named node per sticker: Star, Flower, Plus, Cloud, Asterisk, Sparkle, Pill
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
MESH = os.path.join(ROOT, "blender/data/mesh")
OUT = os.path.join(ROOT, "blender/out/decor.glb")


def srgb(hexstr):
    h = hexstr.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return (*[x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c], 1.0)


def material(name, color, rough=0.42, coat=0.4):
    m = bpy.data.materials.new(name)
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.15
    return m


def activate(obj):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)


def load(name, faces):
    bpy.ops.wm.obj_import(filepath=os.path.join(MESH, f"{name}.obj"), forward_axis="Y", up_axis="Z")
    o = bpy.context.selected_objects[0]
    sm = o.modifiers.new("Smooth", "CORRECTIVE_SMOOTH")
    sm.iterations = 5
    sm.use_only_smooth = True
    dec = o.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = min(1.0, faces / max(1, len(o.data.polygons)))
    activate(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def centre(o):
    """Move the origin to the middle of the geometry so each sticker spins in place."""
    activate(o)
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    o.location = (0, 0, 0)


def disc(name, radius, depth, mat, y):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=radius)
    for v in bm.verts:
        v.co.y = v.co.y * depth / radius + y
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


bpy.ops.wm.read_factory_settings(use_empty=True)
M = {
    "butter": material("Butter", "#FFEEB5"),
    "sun": material("Sun", "#FFD873", coat=0.5),
    "red": material("Cherry", "#DD083D", coat=0.5),
    "navy": material("Navy", "#1A2D54"),
    "mist": material("Mist", "#D6DDEE", rough=0.5, coat=0.2),
    "cloud": material("Cloud", "#FFFFFF", rough=0.6, coat=0.1),
}

made = {}
star = load("star", 2200)
star.data.materials.append(M["sun"])
made["Star"] = star

flower = load("flower", 2400)
flower.data.materials.append(M["red"])
# butter centre on the front face of the flower
front = min(v.co.y for v in flower.data.vertices)
dot = disc("FlowerCentre", 0.13, 0.045, M["butter"], front + 0.03)
centre_xy = sum((v.co for v in flower.data.vertices), Vector()) / len(flower.data.vertices)
dot.location = (centre_xy.x, 0, centre_xy.z)
activate(dot)
bpy.ops.object.transform_apply(location=True)
flower.select_set(True)
bpy.context.view_layer.objects.active = flower
bpy.ops.object.join()
made["Flower"] = flower

plus = load("plus", 1400)
plus.data.materials.append(M["mist"])
made["Plus"] = plus

cloud = load("cloud", 2400)
cloud.data.materials.append(M["cloud"])
made["Cloud"] = cloud

ast = load("asterisk", 2400)
ast.data.materials.append(M["red"])
made["Asterisk"] = ast

spark = load("sparkle", 1200)
spark.data.materials.append(M["butter"])
made["Sparkle"] = spark

pl = load("pill_l", 1200)
pl.data.materials.append(M["red"])
pr = load("pill_r", 1200)
pr.data.materials.append(M["butter"])
activate(pl)
pr.select_set(True)
bpy.ops.object.join()
made["Pill"] = pl

for i, (name, o) in enumerate(made.items()):
    o.name = name
    o.data.name = name
    centre(o)

bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_apply=True,
                          export_animations=False, export_cameras=False, export_lights=False)
print("DECOR", {n: len(o.data.polygons) for n, o in made.items()})

if "--render" in ARGS:
    scene = bpy.context.scene
    for i, o in enumerate(made.values()):
        o.location = ((i % 4) * 1.2 - 1.8, 0, 0.7 - (i // 4) * 1.2)
        o.rotation_euler = (0.25, 0.35, 0.15)
    world = bpy.data.worlds.new("W")
    scene.world = world
    world.node_tree.nodes["Background"].inputs["Color"].default_value = srgb("#1A2D54")
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    cam.location = (0, -9, 0.1)
    cam.rotation_euler = (math.radians(90), 0, 0)
    cam.data.lens = 50
    scene.camera = cam
    for name, loc, e in (("Key", (-4, -5, 4), 1200), ("Rim", (3, 3, 2), 600)):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = e
        ld.size = 4
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1000, 560
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.render.filepath = ARGS[ARGS.index("--render") + 1]
    bpy.ops.render.render(write_still=True)
