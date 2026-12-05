"""Render the lungs for the share image (transparent background, three-quarter view, flowers open).

Run from the repo root after build_lungs.py has saved blender/lungs.blend:
  blender -b blender/lungs.blend --python blender/render_og.py
Writes blender/out/og-lungs.png; scripts/build-og.py places it on the share card.
"""
import math
import os

import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
scene = bpy.context.scene
scene.frame_set(200)
bpy.data.objects["Airways"].hide_render = True
for o in bpy.data.objects:
    if o.type == "MESH" and o.data.shape_keys and "Inhale" in o.data.shape_keys.key_blocks:
        o.data.shape_keys.key_blocks["Inhale"].value = 0.35

cam = bpy.data.objects.get("Cam")
if cam is None:
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
cam.data.lens = 70
cam.location = (2.6, -7.0, 1.4)
cam.rotation_euler = (Vector((0, 0, 0.15)) - cam.location).to_track_quat("-Z", "Y").to_euler()
scene.camera = cam

for name, loc, energy, size, color in (
    ("OGKey", (-3.5, -4.0, 4.0), 900, 3.0, (1.0, 0.95, 0.85)),
    ("OGFill", (4.0, -3.0, 0.5), 300, 4.0, (0.75, 0.82, 1.0)),
    ("OGRim", (0.5, 4.0, 3.0), 800, 2.0, (1.0, 0.9, 0.65)),
):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.size = size
    ld.color = color
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = loc
    lo.rotation_euler = (Vector((0, 0, 0.2)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

world = scene.world or bpy.data.worlds.new("World")
scene.world = world
bg = world.node_tree.nodes.get("Background")
bg.inputs["Color"].default_value = (0.012, 0.027, 0.09, 1)
bg.inputs["Strength"].default_value = 0.6
scene.render.film_transparent = True
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "OPTIX"
scene.cycles.device = "GPU"
scene.cycles.samples = 128
scene.cycles.use_denoising = True
scene.render.resolution_x = 1100
scene.render.resolution_y = 1000
scene.view_settings.view_transform = "Khronos PBR Neutral"
scene.render.filepath = os.path.join(ROOT, "blender/out/og-lungs.png")
bpy.ops.render.render(write_still=True)
print("OG lungs rendered")
