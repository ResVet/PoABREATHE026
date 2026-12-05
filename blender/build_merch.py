"""Build the merch models (pin, sticker, keychain, tote bag) and studio shots for the shop.

Run from the repo root after scripts/build-merch-art.py:
  blender -b --factory-startup --python blender/build_merch.py -- [--render]

Outputs: blender/out/merch.glb with groups Pin, Sticker, Keychain, Tote (each at the origin; the site shows one at a time)
         blender/out/merch-<id>.png studio shots with transparent background when --render is given
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector, geometry

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ART = os.path.join(ROOT, "design/merch")
DATA = json.load(open(os.path.join(ROOT, "blender/data/merch.json")))
OUT_DIR = os.path.join(ROOT, "blender/out")
os.makedirs(OUT_DIR, exist_ok=True)


def srgb(hexstr):
    h = hexstr.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return (*[x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c], 1.0)


def principled(m):
    return m.node_tree.nodes.get("Principled BSDF")


def mat_color(name, color, rough=0.5, metal=0.0, coat=0.0, sheen=0.0):
    m = bpy.data.materials.new(name)
    b = principled(m)
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Sheen Weight"].default_value = sheen
    return m


def mat_image(name, file, rough=0.35, coat=0.6, alpha=False):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    b = principled(m)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(os.path.join(ART, file))
    tex.extension = "EXTEND"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    if alpha:
        nt.links.new(tex.outputs["Alpha"], b.inputs["Alpha"])
        if hasattr(m, "surface_render_method"):
            m.surface_render_method = "BLENDED"
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    return m


def link(obj, parent=None):
    bpy.context.scene.collection.objects.link(obj)
    if parent:
        obj.parent = parent
    return obj


def empty(name):
    return link(bpy.data.objects.new(name, None))


def mesh_obj(name, bm, mat, parent, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    me.materials.append(mat)
    return link(bpy.data.objects.new(name, me), parent)


def planar_uv(me, w, h, cx=0.0, cz=0.0):
    uv = me.uv_layers.new(name="UVMap")
    for loop in me.loops:
        co = me.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = ((co.x - cx) / w + 0.5, (co.z - cz) / h + 0.5)


def fill_outline(outline, spacing):
    """Constrained Delaunay fill of a closed outline with interior points so the surface can bend."""
    pts = [Vector((p[0], p[1])) for p in outline]
    n = len(pts)
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    verts = list(pts)
    x = min(xs) + spacing / 2
    while x < max(xs):
        y = min(ys) + spacing / 2
        while y < max(ys):
            inside = False
            j = n - 1
            for i in range(n):
                if (pts[i].y > y) != (pts[j].y > y) and x < (pts[j].x - pts[i].x) * (y - pts[i].y) / (pts[j].y - pts[i].y + 1e-12) + pts[i].x:
                    inside = not inside
                j = i
            if inside:
                verts.append(Vector((x, y)))
            y += spacing
        x += spacing
    edges = [(i, (i + 1) % n) for i in range(n)]
    out = geometry.delaunay_2d_cdt(verts, edges, [], 2, 1e-6)
    return out[0], out[2]


def slab(name, outline, thickness, mat_front, mat_side, parent, spacing=0.03, bend=0.0):
    """Flat shape from an outline: front face (printed), back face, and side walls."""
    v2, faces = fill_outline(outline, spacing)
    bm = bmesh.new()
    uv_w = max(p[0] for p in outline) - min(p[0] for p in outline)
    uv_h = max(p[1] for p in outline) - min(p[1] for p in outline)
    front = [bm.verts.new((v.x, -thickness / 2 - bend * v.x * v.x, v.y)) for v in v2]
    back = [bm.verts.new((v.x, thickness / 2 - bend * v.x * v.x, v.y)) for v in v2]
    for f in faces:
        bm.faces.new([front[i] for i in reversed(f)]).material_index = 0
        bm.faces.new([back[i] for i in f]).material_index = 1
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([front[i], front[j], back[j], back[i]]).material_index = 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_front)
    me.materials.append(mat_side)
    planar_uv(me, uv_w, uv_h)
    return link(bpy.data.objects.new(name, me), parent)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
METAL = mat_color("Metal", "#D9DCE3", rough=0.28, metal=1.0)
WHITE = mat_color("Paper", "#FFFFFF", rough=0.6)
NAVY_FAB = mat_color("NavyFabric", "#1A2D54", rough=0.85, sheen=0.5)
CANVAS = mat_color("Canvas", "#F3E9CF", rough=0.92, sheen=0.6)

# ---------------------------------------------------------------- pin (58 mm button badge)
pin = empty("Pin")
R, H = 0.29, 0.034
Rs = (R * R + H * H) / (2 * H)
bm = bmesh.new()
rings, segs = 28, 128
centre = bm.verts.new((0, -(H), 0))
prev = None
ring_verts = []
for k in range(1, rings + 1):
    r = R * k / rings
    y = -(math.sqrt(Rs * Rs - r * r) - (Rs - H))
    ring = [bm.verts.new((r * math.cos(2 * math.pi * s / segs), y, r * math.sin(2 * math.pi * s / segs))) for s in range(segs)]
    if prev is None:
        for s in range(segs):
            bm.faces.new((centre, ring[(s + 1) % segs], ring[s]))
    else:
        for s in range(segs):
            bm.faces.new((prev[s], prev[(s + 1) % segs], ring[(s + 1) % segs], ring[s]))
    prev = ring
face = mesh_obj("PinFace", bm, mat_image("PinPrint", "pin-logo.png"), pin)
planar_uv(face.data, 2 * R, 2 * R)
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=128, radius1=R + 0.004, radius2=R + 0.004, depth=0.045)
for v in bm.verts:
    v.co = Vector((v.co.x, v.co.z + 0.0225, v.co.y))
rim = mesh_obj("PinRim", bm, mat_color("PinEdge", "#1A2D54", rough=0.35, coat=0.6), pin)
bev = rim.modifiers.new("Bevel", "BEVEL")
bev.width = 0.012
bev.segments = 6
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=64, radius1=R * 0.93, radius2=R * 0.93, depth=0.01)
for v in bm.verts:
    v.co = Vector((v.co.x, v.co.z + 0.05, v.co.y))
mesh_obj("PinBack", bm, METAL, pin)
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=0.006, radius2=0.004, depth=R * 1.5)
for v in bm.verts:
    v.co = Vector((v.co.z, 0.065, v.co.x * 0 + v.co.y + 0.05))
mesh_obj("PinNeedle", bm, METAL, pin)

# ---------------------------------------------------------------- sticker (die-cut logo)
st = DATA["sticker"]
sticker = empty("Sticker")
slab("StickerSheet", st["outline"], 0.008, mat_image("StickerPrint", "sticker-logo.png", rough=0.25, coat=0.8), WHITE, sticker, spacing=0.035, bend=0.06)

# ---------------------------------------------------------------- keychain (acrylic Ora charm)
kc = DATA["keychain"]
keych = empty("Keychain")
acrylic = bpy.data.materials.new("Acrylic")
b = principled(acrylic)
b.inputs["Base Color"].default_value = srgb("#F4F8FF")
b.inputs["Roughness"].default_value = 0.03
b.inputs["IOR"].default_value = 1.49
b.inputs["Transmission Weight"].default_value = 1.0
slab("KeychainAcrylic", kc["outline"], 0.05, acrylic, acrylic, keych, spacing=0.04)
print_layer = slab("KeychainPrint", kc["outline"], 0.002, mat_image("KeychainArt", "keychain-ora.png", rough=0.4, coat=0.0), WHITE, keych, spacing=0.04)
print_layer.location.y = 0.022  # printed on the back, seen through the acrylic
top = max(kc["outline"], key=lambda p: p[1])
bpy.ops.mesh.primitive_torus_add(major_radius=0.055, minor_radius=0.007, major_segments=48, minor_segments=12,
                                 location=(top[0], 0, top[1] + 0.045), rotation=(0, math.pi / 2, 0))
ring = bpy.context.active_object
ring.name = "KeychainRing"
ring.data.materials.append(METAL)
ring.parent = keych
bpy.ops.mesh.primitive_torus_add(major_radius=0.13, minor_radius=0.009, major_segments=64, minor_segments=12,
                                 location=(top[0], 0, top[1] + 0.22), rotation=(math.pi / 2, 0, 0))
big = bpy.context.active_object
big.name = "KeychainLoop"
big.data.materials.append(METAL)
big.parent = keych

# ---------------------------------------------------------------- tote bag
tote = empty("Tote")
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
body = bpy.context.active_object
body.name = "ToteBody"
body.scale = (0.8, 0.07, 0.88)
bpy.ops.object.transform_apply(scale=True)
bev = body.modifiers.new("Bevel", "BEVEL")
bev.width = 0.03
bev.segments = 4
sub = body.modifiers.new("Sub", "SUBSURF")
sub.levels = 2
tex = bpy.data.textures.new("Wrinkles", "CLOUDS")
tex.noise_scale = 0.35
disp = body.modifiers.new("Wrinkles", "DISPLACE")
disp.texture = tex
disp.strength = 0.012
for m in list(body.modifiers):
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.modifier_apply(modifier=m.name)
for p in body.data.polygons:
    p.use_smooth = True
body.data.materials.append(CANVAS)
body.parent = tote
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=24, y_segments=24, size=0.36)
for v in bm.verts:
    v.co = Vector((v.co.x, -0.041 - 0.004 * math.cos(v.co.x * 4), v.co.y - 0.02))
decal = mesh_obj("TotePrint", bm, mat_image("ToteArt", "tote-print.png", rough=0.8, coat=0.0, alpha=True), tote)
planar_uv(decal.data, 0.72, 0.72, 0, -0.02)
for side in (-1, 1):
    cu = bpy.data.curves.new(f"Strap{side}", "CURVE")
    cu.dimensions = "3D"
    cu.extrude = 0.034
    cu.bevel_depth = 0.004
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(2)
    pts = [(-0.22, 0.0, 0.43), (0.0, 0.0, 0.86), (0.22, 0.0, 0.43)]
    for bp, co in zip(sp.bezier_points, pts):
        bp.co = Vector((co[0], side * 0.03, co[2]))
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    strap = bpy.data.objects.new(f"ToteStrap{'L' if side < 0 else 'R'}", cu)
    link(strap, tote)  # points are already in the bag's plane (x right, z up)
    bpy.context.view_layer.objects.active = strap
    for o in bpy.context.view_layer.objects:
        o.select_set(o == strap)
    bpy.ops.object.convert(target="MESH")
    strap = bpy.context.view_layer.objects.active
    strap.data.materials.append(NAVY_FAB)
    for p in strap.data.polygons:
        p.use_smooth = True

bpy.ops.export_scene.gltf(filepath=os.path.join(OUT_DIR, "merch.glb"), export_format="GLB", export_yup=True,
                          export_apply=True, export_animations=False, export_cameras=False, export_lights=False)
print("MERCH exported")

# ---------------------------------------------------------------- studio shots
if "--render" in ARGS:
    world = bpy.data.worlds.new("W")
    scene.world = world
    world.node_tree.nodes["Background"].inputs["Color"].default_value = srgb("#FFF6DC")
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.5
    scene.render.film_transparent = True
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 1000
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    link(cam)
    scene.camera = cam
    cam.data.lens = 85
    for name, loc, e, size in (("Key", (-2.5, -3.5, 3.0), 500, 2.5), ("Fill", (3.0, -2.5, 0.5), 180, 3.0), ("Rim", (1.0, 3.0, 2.5), 400, 2.0)):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = e
        ld.size = size
        lo = link(bpy.data.objects.new(name, ld))
        lo.location = loc
        lo.rotation_euler = (Vector((0, 0, 0.1)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    groups = {"Pin": pin, "Sticker": sticker, "Keychain": keych, "Tote": tote}

    def only(group):
        for g in groups.values():
            for o in [g] + list(g.children_recursive):
                o.hide_render = g is not group

    shots = [
        ("pin-logo", "Pin", (0.15, -2.2, 0.35), 1.0, "pin-logo.png"),
        ("pin-ruri", "Pin", (0.15, -2.2, 0.35), 1.0, "pin-ruri.png"),
        ("pin-ora", "Pin", (0.15, -2.2, 0.35), 1.0, "pin-ora.png"),
        ("sticker", "Sticker", (0.3, -3.6, 0.9), 1.0, None),
        ("keychain", "Keychain", (0.25, -3.4, 0.6), 1.0, None),
        ("tote", "Tote", (0.45, -3.3, 0.75), 1.0, None),
    ]
    tex_node = bpy.data.materials["PinPrint"].node_tree.nodes["Image Texture"]
    edge = principled(bpy.data.materials["PinEdge"])
    edges = {"pin-logo.png": "#1A2D54", "pin-ruri.png": "#FFEEB5", "pin-ora.png": "#DD083D"}
    for shot_id, group, cam_loc, _, pin_tex in shots:
        only(groups[group])
        if pin_tex:
            tex_node.image = bpy.data.images.load(os.path.join(ART, pin_tex))
            edge.inputs["Base Color"].default_value = srgb(edges[pin_tex])
        target = Vector((0, 0, 0.12 if group == "Keychain" else (0.2 if group == "Tote" else 0)))
        cam.location = cam_loc
        cam.rotation_euler = (target - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()
        groups[group].rotation_euler = (0, 0, math.radians(-14 if group != "Pin" else -18))
        scene.render.filepath = os.path.join(OUT_DIR, f"merch-{shot_id}.png")
        bpy.ops.render.render(write_still=True)
        print("SHOT", shot_id)
