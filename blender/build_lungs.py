"""Build the 3D BREATHE lungs in Blender and export them for the website.

Run from the repo root:
  blender -b --factory-startup --python blender/build_lungs.py -- [--render out.png] [--blend]

Inputs:  blender/data/logo_geo.json and blender/data/mesh/*.obj (scripts/trace-logo.py, scripts/inflate.py)
Outputs: blender/out/lungs.glb (optimised into public/models/ by scripts/optimize-models.mjs)

Scene contents, all named so the site can find them:
  Lungs (empty)  LobeL, LobeR, Trachea, Pulse, ChestRing, ChestCore,
                 FlowerA/FlowerB (empties) with PetalA0..4 / PetalB0..4 and DotA / DotB, Airways
Shape key  "Inhale" on every mesh that rides on a lobe (lungs expand outwards and down, the front swells).
Actions    "Assemble" (parts fly in and settle) and "Bloom" (petals unfold), both keyframed here.
"""
import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
GEO = json.load(open(os.path.join(ROOT, "blender/data/logo_geo.json")))
MESH = os.path.join(ROOT, "blender/data/mesh")
OUT = os.path.join(ROOT, "blender/out/lungs.glb")
FPS = 24
random.seed(7)

# ---------------------------------------------------------------- helpers

def srgb(hexstr):
    h = hexstr.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (*lin, 1.0)


def material(name, color, rough=0.45, coat=0.0, coat_rough=0.1, emit=None, emit_strength=0.0, sheen=0.0):
    m = bpy.data.materials.new(name)
    if hasattr(m, "use_nodes"):
        m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = coat_rough
    if sheen:
        b.inputs["Sheen Weight"].default_value = sheen
    if emit:
        b.inputs["Emission Color"].default_value = srgb(emit)
        b.inputs["Emission Strength"].default_value = emit_strength
    return m


def activate(obj):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)


def apply_modifiers(obj):
    activate(obj)
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def import_obj(name, target_faces):
    bpy.ops.wm.obj_import(filepath=os.path.join(MESH, f"{name}.obj"), forward_axis="Y", up_axis="Z")
    obj = bpy.context.selected_objects[0]
    me = obj.data
    smooth = obj.modifiers.new("Smooth", "CORRECTIVE_SMOOTH")
    smooth.iterations = 6
    smooth.use_only_smooth = True
    dec = obj.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = min(1.0, target_faces / max(1, len(me.polygons)))
    apply_modifiers(obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def bvh_for(objs):
    trees = []
    deps = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        trees.append(BVHTree.FromObject(o, deps))
    return trees


def front_hit(trees, x, z):
    """Closest front surface point (smallest y) at (x, z), shooting from the camera side."""
    best = None
    for t in trees:
        hit = t.ray_cast(Vector((x, -3.0, z)), Vector((0, 1, 0)), 10.0)
        if hit[0] is not None and (best is None or hit[0].y < best[0].y):
            best = hit
    return best


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- scene

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS

MAT = {
    "lung": material("Lung", "#DA3248", rough=0.4, coat=0.5, coat_rough=0.14, sheen=0.08),
    "butter": material("Butter", "#FFEEB5", rough=0.33, coat=0.35),
    "cream": material("Cream", "#FFF7DC", rough=0.5, sheen=0.3),
    "navy": material("Navy", "#1A2D54", rough=0.3, coat=0.4),
    "glow": material("Glow", "#FFEEB5", rough=0.6, emit="#FFE38A", emit_strength=2.5),
}

root = bpy.data.objects.new("Lungs", None)
scene.collection.objects.link(root)

lobe_l = import_obj("lobe_l", 14000)
lobe_r = import_obj("lobe_r", 14000)
trachea = import_obj("trachea", 3200)
for o, n, m in ((lobe_l, "LobeL", "lung"), (lobe_r, "LobeR", "lung"), (trachea, "Trachea", "butter")):
    o.name = n
    o.data.name = n
    o.data.materials.append(MAT[m])
    o.parent = root

TREES = bvh_for([lobe_l, lobe_r, trachea])
LOBE_TREES = bvh_for([lobe_l, lobe_r])


# ---------------------------------------------------------------- inhale field

def lobe_info(poly):
    xs = [p[0] for p in poly]
    zs = [p[1] for p in poly]
    return {"minx": min(xs), "maxx": max(xs), "minz": min(zs), "maxz": max(zs),
            "cx": sum(xs) / len(xs), "cz": sum(zs) / len(zs)}


INFO_L = lobe_info(GEO["lobes"]["left"])
INFO_R = lobe_info(GEO["lobes"]["right"])
# lungs grow outwards and downwards from the hilum (upper inner corner) when we breathe in
PIVOT_L = Vector((INFO_L["maxx"] - 0.25, 0.0, INFO_L["maxz"] - 0.15))
PIVOT_R = Vector((INFO_R["minx"] + 0.25, 0.0, INFO_R["maxz"] - 0.15))
GROW = 0.075
SWELL = 0.075


def swell_weight(info, x, z):
    nx = (x - info["cx"]) / ((info["maxx"] - info["minx"]) * 0.5)
    nz = (z - info["cz"]) / ((info["maxz"] - info["minz"]) * 0.5)
    r = math.sqrt(nx * nx + nz * nz)
    return 1.0 - smoothstep(0.35, 1.05, r)


def inhale_offset(co, side, on_front=None):
    pivot, info = (PIVOT_L, INFO_L) if side == "L" else (PIVOT_R, INFO_R)
    d = Vector((co.x - pivot.x, 0.0, co.z - pivot.z)) * GROW
    w = swell_weight(info, co.x, co.z)
    front = (co.y < -0.02) if on_front is None else on_front
    d.y = -SWELL * w if front else SWELL * 0.35 * w
    return d


def side_weights(x):
    # parts near the trachea stay put, parts over a lobe follow that lobe
    return smoothstep(-0.18, -0.42, x), smoothstep(0.18, 0.42, x)


def add_inhale(obj, mode):
    """mode: 'L' or 'R' for lobes, 'rider' for parts lying on the front of the lobes."""
    if obj.data.shape_keys is None:
        obj.shape_key_add(name="Basis", from_mix=False)
    key = obj.shape_key_add(name="Inhale", from_mix=False)
    key.value = 0.0  # Blender 5.x starts new keys at 1.0; rest pose is breathed out
    mw = obj.matrix_world
    inv = mw.inverted()
    for i, v in enumerate(obj.data.vertices):
        co = mw @ v.co
        if mode in ("L", "R"):
            off = inhale_offset(co, mode)
        else:
            wl, wr = side_weights(co.x)
            off = inhale_offset(co, "L", True) * wl + inhale_offset(co, "R", True) * wr
        key.data[i].co = inv @ (co + off)
    return key


add_inhale(lobe_l, "L")
add_inhale(lobe_r, "R")


# ---------------------------------------------------------------- pulse line

def fillet(points, radius, tip_push):
    """Round the corners of a 2D polyline and push sharp spike tips outwards (the skeleton stops short of them)."""
    pts = [Vector((p[0], p[1])) for p in points]
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        u, w = (a - b), (c - b)
        if u.length < 1e-6 or w.length < 1e-6:
            continue
        ang = u.angle(w)
        if ang < math.radians(150):
            bis = -(u.normalized() + w.normalized())
            if bis.length > 1e-6 and ang < math.radians(100):
                b = b + bis.normalized() * tip_push * (1.0 - ang / math.radians(100))
            u, w = (a - b), (c - b)
            r = min(radius, u.length * 0.45, w.length * 0.45)
            p0 = b + u.normalized() * r
            p2 = b + w.normalized() * r
            for k in range(9):
                t = k / 8
                out.append(p0 * (1 - t) ** 2 + b * 2 * t * (1 - t) + p2 * t * t)
        else:
            out.append(b)
    out.append(pts[-1])
    # resample evenly so the tube has consistent density
    dense = [out[0]]
    for p in out[1:]:
        seg = p - dense[-1]
        n = max(1, int(seg.length / 0.02))
        start = dense[-1].copy()
        for k in range(1, n + 1):
            dense.append(start.lerp(p, k / n))
    return dense


def build_pulse():
    line = GEO["lines"][0]
    r = max(line["radius"], 0.04) * 1.12
    pts2 = fillet(line["points"], 0.05, r * 0.85)
    depths = []
    for p in pts2:
        hit = front_hit(TREES, p.x, p.y)
        depths.append(hit[0].y if hit else None)
    known = [i for i, d in enumerate(depths) if d is not None]
    for i in range(len(depths)):
        if depths[i] is None:
            prev = max([k for k in known if k < i], default=None)
            nxt = min([k for k in known if k > i], default=None)
            if prev is None:
                depths[i] = depths[nxt]
            elif nxt is None:
                depths[i] = depths[prev]
            else:
                t = (i - prev) / (nxt - prev)
                # arch forward a little where the line crosses empty space
                depths[i] = depths[prev] * (1 - t) + depths[nxt] * t - 0.05 * math.sin(math.pi * t)
    sm = []
    for i in range(len(depths)):
        win = depths[max(0, i - 3): i + 4]
        sm.append(sum(win) / len(win))
    cu = bpy.data.curves.new("PulseCurve", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r
    cu.bevel_resolution = 5
    cu.use_fill_caps = True
    sp = cu.splines.new("POLY")
    sp.points.add(len(pts2) - 1)
    for i, (p, d) in enumerate(zip(pts2, sm)):
        sp.points[i].co = (p.x, d - r * 0.35, p.y, 1.0)
    obj = bpy.data.objects.new("Pulse", cu)
    scene.collection.objects.link(obj)
    activate(obj)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.view_layer.objects.active
    # round end caps
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for p, d in ((pts2[0], sm[0]), (pts2[-1], sm[-1])):
        res = bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=r)
        bmesh.ops.translate(bm, verts=res["verts"], vec=Vector((p.x, d - r * 0.35, p.y)))
    bm.to_mesh(obj.data)
    bm.free()
    for poly in obj.data.polygons:
        poly.use_smooth = True
    obj.data.materials.clear()
    obj.data.materials.append(MAT["butter"])
    obj.parent = root
    add_inhale(obj, "rider")
    return obj, r


pulse, pulse_r = build_pulse()


# ---------------------------------------------------------------- stethoscope chest piece

def build_chest():
    c = GEO["chest"]
    cx, cz = c["center"]
    rmaj = (c["r_in"] + c["r_out"]) / 2
    rmin = (c["r_out"] - c["r_in"]) / 2 * 1.15
    hit = front_hit(LOBE_TREES, cx + c["r_out"] * 0.9, cz)
    y = (hit[0].y if hit else -0.1) - rmin * 0.8
    bpy.ops.mesh.primitive_torus_add(major_radius=rmaj, minor_radius=rmin, major_segments=56, minor_segments=18,
                                     location=(cx, y, cz), rotation=(math.pi / 2, 0, 0))
    ring = bpy.context.active_object
    ring.name = "ChestRing"
    ring.data.name = "ChestRing"
    ring.data.materials.append(MAT["butter"])
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=c["r_in"] + rmin * 0.4, depth=rmin * 1.1,
                                        location=(cx, y + rmin * 0.35, cz), rotation=(math.pi / 2, 0, 0))
    core = bpy.context.active_object
    core.name = "ChestCore"
    core.data.name = "ChestCore"
    bev = core.modifiers.new("Bevel", "BEVEL")
    bev.width = rmin * 0.35
    bev.segments = 4
    apply_modifiers(core)
    core.data.materials.append(MAT["navy"])
    for o in (ring, core):
        for p in o.data.polygons:
            p.use_smooth = True
        o.parent = root
        # the chest piece rides along with the left lobe
        mw = o.matrix_world.copy()
        o.shape_key_add(name="Basis", from_mix=False)
        k = o.shape_key_add(name="Inhale", from_mix=False)
        k.value = 0.0
        off = inhale_offset(Vector((cx + c["r_out"], -0.2, cz)), "L", True)
        for i, v in enumerate(o.data.vertices):
            k.data[i].co = v.co + mw.inverted().to_3x3() @ off
    return ring, core


chest_ring, chest_core = build_chest()


# ---------------------------------------------------------------- flowers

def build_flower(idx, f):
    tag = "AB"[idx]
    cx, cz = f["center"]
    hit = front_hit(LOBE_TREES, cx, cz)
    loc, nrm = hit[0], hit[1].normalized()
    if nrm.y > 0:
        nrm = -nrm
    holder = bpy.data.objects.new(f"Flower{tag}", None)
    scene.collection.objects.link(holder)
    holder.empty_display_size = 0.2
    # local Z = surface normal (towards the viewer), local X = logo +x projected on the surface
    z_axis = nrm
    x_axis = (Vector((1, 0, 0)) - z_axis * z_axis.x).normalized()
    y_axis = z_axis.cross(x_axis)
    rot = Matrix((x_axis, y_axis, z_axis)).transposed().to_4x4()
    holder.matrix_world = Matrix.Translation(loc + nrm * 0.035) @ rot
    holder.parent = root
    holder.matrix_parent_inverse = root.matrix_world.inverted()
    R = f["radius"] * 1.06
    c = 0.573 * R
    rp = 0.427 * R
    petals = []
    for k in range(5):
        # logo angle is measured in the logo plane (x right, y up); local x/y match that plane
        ang = f["rotation"] + k * 2 * math.pi / 5
        me = bpy.data.meshes.new(f"Petal{tag}{k}")
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=1.0)
        for v in bm.verts:
            v.co.x *= rp * 1.06
            v.co.y *= rp
            v.co.z *= rp * 0.3
            v.co.z += 0.12 * rp * (v.co.x / rp) ** 2  # cup the petal a little
            v.co.x += c
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = True
        me.materials.append(MAT["cream"])
        petal = bpy.data.objects.new(f"Petal{tag}{k}", me)
        scene.collection.objects.link(petal)
        petal.parent = holder
        petal.rotation_mode = "XYZ"
        petal.rotation_euler = (0.0, 0.0, ang)
        petals.append(petal)
    me = bpy.data.meshes.new(f"Dot{tag}")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=f["dot_radius"] * 1.05)
    for v in bm.verts:
        v.co.z = v.co.z * 0.45 + f["dot_radius"] * 0.32
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(MAT["navy"])
    dot = bpy.data.objects.new(f"Dot{tag}", me)
    scene.collection.objects.link(dot)
    dot.parent = holder
    return holder, petals, dot


flowers = [build_flower(i, f) for i, f in enumerate(GEO["flowers"])]

# flowers ride on the right lobe while breathing: one rigid offset per flower, stored as shape keys on its parts
bpy.context.view_layer.update()  # child matrices must be current before converting offsets to local space
for holder, petals, dot in flowers:
    off_world = inhale_offset(holder.matrix_world.translation, "R", True)
    for part in petals + [dot]:
        part.shape_key_add(name="Basis", from_mix=False)
        k = part.shape_key_add(name="Inhale", from_mix=False)
        k.value = 0.0
        local = part.matrix_world.inverted().to_3x3() @ off_world
        for i, v in enumerate(part.data.vertices):
            k.data[i].co = v.co + local


# ---------------------------------------------------------------- airways (shown in the x-ray scene)

def point_in_poly(x, y, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def build_airways():
    bm = bmesh.new()
    base = Vector(GEO["trachea_base"])
    mid_y = -0.06
    segs = []
    leaves = []

    def grow(p, d, length, radius, depth, poly):
        q = p + d * length
        if depth > 0 and not point_in_poly(q.x, q.y, poly):
            length *= 0.55
            q = p + d * length
        segs.append((p.copy(), q.copy(), radius))
        if depth >= 6:
            leaves.append((q, radius))
            return
        spread = math.radians(random.uniform(24, 36))
        for s in (-1, 1):
            nd = Vector((d.x * math.cos(s * spread) - d.y * math.sin(s * spread),
                         d.x * math.sin(s * spread) + d.y * math.cos(s * spread)))
            grow(q, nd.normalized(), length * random.uniform(0.68, 0.8), radius * 0.72, depth + 1, poly)

    trunk_top = base + Vector((0, 0.22))
    segs.append((trunk_top, base, 0.05))
    grow(base, Vector((-0.86, -0.5)).normalized(), 0.42, 0.042, 0, GEO["lobes"]["left"])
    grow(base, Vector((0.86, -0.5)).normalized(), 0.42, 0.042, 0, GEO["lobes"]["right"])

    for a, b, rad in segs:
        a3 = Vector((a.x, mid_y, a.y))
        b3 = Vector((b.x, mid_y, b.y))
        axis = b3 - a3
        res = bmesh.ops.create_cone(bm, cap_ends=False, segments=8, radius1=rad, radius2=rad * 0.8, depth=axis.length)
        rot = axis.normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.transform(bm, verts=res["verts"], matrix=Matrix.Translation((a3 + b3) / 2) @ rot)
    for q, rad in leaves:
        for k in range(4):
            off = Vector((random.uniform(-1, 1), random.uniform(-0.6, 0.6), random.uniform(-1, 1))) * 0.035
            res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=random.uniform(0.018, 0.027))
            bmesh.ops.translate(bm, verts=res["verts"], vec=Vector((q.x, mid_y, q.y)) + off)
    me = bpy.data.meshes.new("Airways")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(MAT["glow"])
    obj = bpy.data.objects.new("Airways", me)
    scene.collection.objects.link(obj)
    obj.parent = root
    return obj, len(leaves)


airways, n_leaves = build_airways()


# ---------------------------------------------------------------- Blender keyframed actions

pref = bpy.context.preferences.edit


def slot_action(name, objs):
    act = bpy.data.actions.new(name)
    for o in objs:
        o.animation_data_create()
        o.animation_data.action = act
        if hasattr(o.animation_data, "action_slot") and o.animation_data.action_slot is None:
            slot = act.slots.new(id_type="OBJECT", name=o.name)
            o.animation_data.action_slot = slot
    return act


# Assemble: each part flies in from an exploded position and settles with a little overshoot.
parts = {
    "LobeL": (Vector((-0.9, -0.3, -0.15)), (0.0, 0.25, -0.35)),
    "LobeR": (Vector((0.9, -0.3, -0.2)), (0.0, -0.25, 0.35)),
    "Trachea": (Vector((0.0, -0.2, 1.0)), (0.3, 0.0, 0.0)),
    "Pulse": (Vector((-0.4, -1.0, 0.25)), (0.0, -0.4, 0.0)),
    "ChestRing": (Vector((-0.85, -0.9, 0.1)), (0.0, 0.0, 2.4)),
    "ChestCore": (Vector((-0.85, -0.9, 0.1)), (0.0, 0.0, 2.4)),
    "FlowerA": (Vector((0.6, -1.0, -0.35)), (0.0, 0.0, 1.6)),
    "FlowerB": (Vector((0.75, -0.9, 0.3)), (0.0, 0.0, -1.6)),
}
order = ["LobeL", "LobeR", "Trachea", "Pulse", "ChestRing", "ChestCore", "FlowerA", "FlowerB"]
objs = [bpy.data.objects[n] for n in order]
act_assemble = slot_action("Assemble", objs)
pref.keyframe_new_interpolation_type = "BACK"
for i, name in enumerate(order):
    o = bpy.data.objects[name]
    o.rotation_mode = "XYZ"
    rest_loc = o.location.copy()
    rest_rot = o.rotation_euler.copy()
    off, rot = parts[name]
    start = 1 + i * 3 if name != "ChestCore" else 1 + order.index("ChestRing") * 3
    o.location = rest_loc + off
    o.rotation_euler = (rest_rot.x + rot[0], rest_rot.y + rot[1], rest_rot.z + rot[2])
    o.keyframe_insert("location", frame=start)
    o.keyframe_insert("rotation_euler", frame=start)
    o.location = rest_loc
    o.rotation_euler = rest_rot
    o.keyframe_insert("location", frame=start + 30)
    o.keyframe_insert("rotation_euler", frame=start + 30)
act_assemble.use_frame_range = True
act_assemble.frame_start, act_assemble.frame_end = 1, 1 + 7 * 3 + 30

# Bloom: petals unfold from a closed bud, one after another.
all_petals = [p for _, ps, _ in flowers for p in ps]
act_bloom = slot_action("Bloom", all_petals)
pref.keyframe_new_interpolation_type = "BACK"
for i, p in enumerate(all_petals):
    open_rot = p.rotation_euler.copy()
    start = 1 + (i % 5) * 2 + (i // 5) * 6
    # fold the petal up towards the viewer around its own tangent (local Y after the Z spin)
    p.rotation_euler = (0.0, -1.25, open_rot.z)
    p.scale = (0.55, 0.55, 0.55)
    p.keyframe_insert("rotation_euler", frame=start)
    p.keyframe_insert("scale", frame=start)
    p.rotation_euler = (0.0, 0.0, open_rot.z)
    p.scale = (1.0, 1.0, 1.0)
    p.keyframe_insert("rotation_euler", frame=start + 22)
    p.keyframe_insert("scale", frame=start + 22)
act_bloom.use_frame_range = True
act_bloom.frame_start, act_bloom.frame_end = 1, 1 + 4 * 2 + 6 + 22

# leave every object in its rest pose when the file is opened, exported or rendered
REST_FRAME = 200
scene.frame_set(REST_FRAME)

# ---------------------------------------------------------------- export

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_yup=True,
    export_apply=False,
    export_animations=True,
    export_animation_mode="ACTIONS",
    export_force_sampling=True,
    export_morph=True,
    export_morph_normal=False,
    export_cameras=False,
    export_lights=False,
    export_extras=False,
    export_current_frame=True,
)
scene.frame_set(REST_FRAME)

stats = {o.name: len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH"}
print("BUILD", json.dumps({"tris_like": sum(stats.values()), "objects": len(stats), "leaves": n_leaves,
                           "actions": [a.name for a in bpy.data.actions]}))

# ---------------------------------------------------------------- optional preview render and .blend

if "--blend" in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blender/lungs.blend"), compress=True)

if "--render" in ARGS:
    out_png = ARGS[ARGS.index("--render") + 1]
    world = bpy.data.worlds.new("World")
    scene.world = world
    if hasattr(world, "use_nodes"):
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = srgb("#1A2D54")
    bg.inputs["Strength"].default_value = 0.6
    airways.hide_render = True
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 70
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (1.2, -7.2, 0.9)
    cam.rotation_euler = (math.radians(84), 0, math.radians(9.5))
    scene.camera = cam
    for name, loc, energy, size, color in (
        ("Key", (-3.5, -4.0, 4.0), 900, 3.0, "#FFF4DA"),
        ("Fill", (4.0, -3.0, 0.5), 300, 4.0, "#BFD0FF"),
        ("Rim", (0.5, 4.0, 3.0), 700, 2.0, "#FFE7A8"),
    ):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.size = size
        ld.color = srgb(color)[:3]
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        direction = Vector((0, 0, 0.2)) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 1000
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    print("RENDERED", out_png)
