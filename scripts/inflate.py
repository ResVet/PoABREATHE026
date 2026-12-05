#!/usr/bin/env python3
"""Inflate flat 2D shapes into soft 3D solids (the "puffy sticker" look) and save them as OBJ.

The solid is the zero level of F = min(front(x, y) - z, z + back(x, y)), where front and back
rise from the outline with a circular profile, so the rim is round and the middle domes a little.
Blender scripts import the OBJ files this writes.

  python scripts/inflate.py lungs   -> blender/data/mesh/lobe_l.obj, lobe_r.obj, trachea.obj
  python scripts/inflate.py decor   -> blender/data/mesh/star.obj, flower.obj, plus.obj, cloud.obj, ...
"""
import json
import math
import os
import sys

import cv2
import numpy as np
from scipy import ndimage as ndi
from skimage.measure import marching_cubes

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MESH_DIR = os.path.join(ROOT, "blender/data/mesh")
os.makedirs(MESH_DIR, exist_ok=True)


def raster(polys, px, pad, supersample=4):
    """Rasterise polygons given in units (y up). Returns coverage mask, origin x, origin y (top-left, units)."""
    pts = np.concatenate([np.asarray(p, np.float64) for p in polys])
    x0, y1 = pts[:, 0].min() - pad, pts[:, 1].max() + pad
    w = int(math.ceil((pts[:, 0].max() + pad - x0) / px))
    h = int(math.ceil((y1 - (pts[:, 1].min() - pad)) / px))
    s = supersample
    big = np.zeros((h * s, w * s), np.uint8)
    for p in polys:
        p = np.asarray(p, np.float64)
        cols = (p[:, 0] - x0) / px * s
        rows = (y1 - p[:, 1]) / px * s
        cv2.fillPoly(big, [np.round(np.stack([cols, rows], 1) * 16).astype(np.int32)], 255, lineType=cv2.LINE_AA, shift=4)
    cov = cv2.resize(big.astype(np.float32) / 255.0, (w, h), interpolation=cv2.INTER_AREA)
    return cov, x0, y1


def inflate(cov, x0, y1, px, rim, dome, back=0.8, back_dome=0.3, dome_fall=None, out=None):
    inside = cov >= 0.5
    sd = (ndi.distance_transform_edt(inside) - ndi.distance_transform_edt(~inside)) * px
    sd = ndi.gaussian_filter(sd, 1.0)
    t = np.clip(sd / rim, 0.0, 1.0)
    circ = np.sqrt(np.clip(1.0 - (1.0 - t) ** 2, 0.0, 1.0))
    fall = dome_fall or max(sd.max() * 0.9, rim)
    s = np.clip((sd - rim * 0.3) / fall, 0.0, 1.0)
    smooth = s * s * (3 - 2 * s)
    front = np.where(sd > 0, rim * circ + dome * smooth, sd)
    backh = np.where(sd > 0, rim * back * circ + dome * back_dome * smooth, sd)
    zmin = -backh.max() - 3 * px
    zmax = front.max() + 3 * px
    nz = int(math.ceil((zmax - zmin) / px)) + 1
    z = zmin + np.arange(nz) * px
    F = np.minimum(front[:, :, None] - z[None, None, :], z[None, None, :] + backh[:, :, None]).astype(np.float32)
    verts, faces, _, _ = marching_cubes(F, 0.0, spacing=(px, px, px))
    # grid (row, col, slice) -> logo units (x right, y up), depth toward viewer
    x = x0 + verts[:, 1]
    y = y1 - verts[:, 0]
    d = zmin + verts[:, 2]
    with open(out, "w") as f:
        f.write("# inflated by scripts/inflate.py\n")
        for xi, yi, di in zip(x, y, d):
            # Blender axes: X right, Y away from the front camera, Z up
            f.write(f"v {xi:.5f} {-di:.5f} {yi:.5f}\n")
        for a, b, c in faces + 1:
            f.write(f"f {a} {c} {b}\n")
    return {"file": os.path.relpath(out, ROOT), "verts": int(len(verts)), "faces": int(len(faces)),
            "front_max": round(float(front.max()), 4), "back_max": round(float(backh.max()), 4)}


def circle_poly(cx, cy, r, n=64):
    return [[cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n)] for k in range(n)]


def lungs():
    geo = json.load(open(os.path.join(ROOT, "blender/data/logo_geo.json")))
    px = 0.0045
    report = {}
    for side in ("left", "right"):
        cov, x0, y1 = raster([geo["lobes"][side]], px, 0.12)
        report[side] = inflate(cov, x0, y1, px, rim=0.21, dome=0.13, back=0.75, back_dome=0.25,
                               out=os.path.join(MESH_DIR, f"lobe_{side[0]}.obj"))
    cov, x0, y1 = raster([geo["trachea"]], px, 0.08)
    report["trachea"] = inflate(cov, x0, y1, px, rim=0.12, dome=0.02, back=0.9, back_dome=0.5,
                                out=os.path.join(MESH_DIR, "trachea.obj"))
    return report


def star_poly(points=5, r_out=1.0, r_in=0.5):
    pts = []
    for k in range(points * 2):
        r = r_out if k % 2 == 0 else r_in
        a = math.pi / 2 + k * math.pi / points
        pts.append([r * math.cos(a), r * math.sin(a)])
    return pts


def decor():
    px = 0.006
    report = {}
    shapes = {}
    # puffy five point star (rounded by the inflate profile and a blur on the raster)
    shapes["star"] = ([star_poly(5, 0.5, 0.25)], dict(rim=0.11, dome=0.05))
    # five petal flower like the logo: five round petals on a ring
    petals = [circle_poly(0.21 * math.cos(math.pi / 2 + k * 2 * math.pi / 5), 0.21 * math.sin(math.pi / 2 + k * 2 * math.pi / 5), 0.17) for k in range(5)]
    shapes["flower"] = (petals + [circle_poly(0, 0, 0.2)], dict(rim=0.07, dome=0.02))
    # rounded plus sign
    a, b = 0.42, 0.14
    shapes["plus"] = ([[[-a, -b], [a, -b], [a, b], [-a, b]], [[-b, -a], [b, -a], [b, a], [-b, a]]], dict(rim=0.1, dome=0.01))
    # cloud from overlapping circles with a flat base
    cloud = [circle_poly(-0.32, -0.02, 0.2), circle_poly(-0.05, 0.12, 0.27), circle_poly(0.27, 0.04, 0.22),
             [[-0.5, -0.2], [0.48, -0.2], [0.48, 0.0], [-0.5, 0.0]]]
    shapes["cloud"] = (cloud, dict(rim=0.12, dome=0.04))
    # asterisk flower from the feed posts: eight round-ended petals
    ast = []
    for k in range(8):
        ang = k * math.pi / 4
        for t in np.linspace(0.06, 0.34, 8):
            ast.append(circle_poly(t * math.cos(ang), t * math.sin(ang), 0.075, 24))
    shapes["asterisk"] = (ast, dict(rim=0.05, dome=0.01))
    # four point sparkle
    shapes["sparkle"] = ([star_poly(4, 0.5, 0.13)], dict(rim=0.06, dome=0.02))
    # capsule pill, built as two halves so the halves can take two colours
    shapes["pill_l"] = ([circle_poly(-0.18, 0, 0.16), [[-0.18, -0.16], [0.0, -0.16], [0.0, 0.16], [-0.18, 0.16]]], dict(rim=0.15, dome=0.0))
    shapes["pill_r"] = ([circle_poly(0.18, 0, 0.16), [[0.0, -0.16], [0.18, -0.16], [0.18, 0.16], [0.0, 0.16]]], dict(rim=0.15, dome=0.0))
    for name, (polys, kw) in shapes.items():
        cov, x0, y1 = raster(polys, px, 0.12)
        cov = cv2.GaussianBlur(cov, (0, 0), 2.0)  # soften corners before inflating
        report[name] = inflate(cov, x0, y1, px, out=os.path.join(MESH_DIR, f"{name}.obj"), **kw)
    return report


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "lungs"
    print(json.dumps({"lungs": lungs, "decor": decor}[what](), indent=1))
