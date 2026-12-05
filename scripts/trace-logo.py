#!/usr/bin/env python3
"""Trace the BREATHE logo master into data.

Reads design/source/logo-master.png (the 3375 px logo from the design team) and writes:
  blender/data/logo_geo.json  geometry used by blender/build_lungs.py
  design/trace/*.pbm          one bitmap per colour layer, traced to SVG by scripts/build-logo-svg.mjs

Usage: python scripts/trace-logo.py design/source/logo-master.png
Needs numpy, opencv-python-headless, scipy and scikit-image.
"""
import json
import math
import os
import sys
from collections import deque

import cv2
import numpy as np
from scipy import ndimage as ndi
from skimage.morphology import skeletonize

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "design/source/logo-master.png")
TRACE_DIR = os.path.join(ROOT, "design/trace")
GEO_OUT = os.path.join(ROOT, "blender/data/logo_geo.json")
os.makedirs(TRACE_DIR, exist_ok=True)

LOGO_RED = (0xDA, 0x32, 0x48)
LOGO_NAVY = (0x26, 0x38, 0x5B)
LUNG_WIDTH_UNITS = 3.0  # width of both lobes together in Blender units

img = cv2.imread(SRC, cv2.IMREAD_COLOR)[:, :, ::-1].astype(np.float32)
H, W = img.shape[:2]


def disk(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def near(rgb, tol):
    d = np.sqrt(((img - np.array(rgb, np.float32)) ** 2).sum(-1))
    return d < tol


def components(mask, min_area=50):
    n, lab, stats, cent = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    out = []
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] >= min_area:
            out.append((lab == i, stats[i], cent[i]))
    out.sort(key=lambda c: -c[1][cv2.CC_STAT_AREA])
    return out


red = near(LOGO_RED, 80)
navy = near(LOGO_NAVY, 80)

# Lung silhouette: close the red layer across the pulse line, then fill the flower holes.
closed = cv2.morphologyEx(red.astype(np.uint8), cv2.MORPH_CLOSE, disk(52))
sil = ndi.binary_fill_holes(closed)
sil = cv2.morphologyEx(sil.astype(np.uint8), cv2.MORPH_OPEN, disk(6)).astype(bool)
lobes = components(sil, 20000)[:2]
lobes.sort(key=lambda c: c[2][0])  # left lobe first
sil = lobes[0][0] | lobes[1][0]

ys, xs = np.nonzero(sil)
x_min, x_max, y_min, y_max = xs.min(), xs.max(), ys.min(), ys.max()
UNIT = (x_max - x_min) / LUNG_WIDTH_UNITS
X0 = (x_min + x_max) / 2.0
Y0 = (y_min + y_max) / 2.0


def to_units(x, y):
    return [round((float(x) - X0) / UNIT, 5), round(-(float(y) - Y0) / UNIT, 5)]


def contour_units(mask, eps=1.5):
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)
    c = cv2.approxPolyDP(c, eps, True)[:, 0, :]
    pts = [to_units(x, y) for x, y in c]
    # counter-clockwise in Blender space (y up)
    area = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        area += x1 * y2 - x2 * y1
    if area < 0:
        pts.reverse()
    return pts


# Thick navy parts survive an opening: the trachea and the two flower centres.
navy_u8 = navy.astype(np.uint8)
thick = cv2.morphologyEx(navy_u8, cv2.MORPH_OPEN, disk(40)).astype(bool)
thick_parts = components(thick, 500)
trachea = thick_parts[0][0]
light = (img.mean(-1) > 205) & (img[:, :, 2] > 170)


def ringed_by_petals(mask):
    # flower centres sit inside cream petals; sharp corners of the pulse line do not
    ring = cv2.dilate(mask.astype(np.uint8), disk(25)).astype(bool) & ~mask
    return light[ring].mean() > 0.5


flower_dots = [c for c in thick_parts[1:] if ringed_by_petals(c[0])]

# Stethoscope chest piece: the cream hole enclosed by the navy ring.
holes = ndi.binary_fill_holes(navy) & ~navy
hole_parts = components(holes, 300)
chest_hole = hole_parts[0]
chest_c = chest_hole[2]
chest_r_in = math.sqrt(chest_hole[1][cv2.CC_STAT_AREA] / math.pi)
# ring outer radius: walk outwards until the navy ends
ring_r_out = chest_r_in
cx, cy = chest_c
for r in np.arange(chest_r_in, chest_r_in * 4, 1.0):
    samples = [navy[int(cy + r * math.sin(a)), int(cx + r * math.cos(a))] for a in np.linspace(0, 2 * math.pi, 48, endpoint=False)]
    if np.mean(samples) < 0.35:
        ring_r_out = r
        break

# Thin navy lines: pulse line (left) and the right bronchus.
blockers = np.zeros_like(navy_u8)
blockers[cv2.dilate(trachea.astype(np.uint8), disk(10)) > 0] = 1
for dot in flower_dots:
    blockers[cv2.dilate(dot[0].astype(np.uint8), disk(8)) > 0] = 1
cv2.circle(blockers, (int(cx), int(cy)), int(ring_r_out + 6), 1, -1)
lines = navy & ~blockers.astype(bool)
lines = cv2.morphologyEx(lines.astype(np.uint8), cv2.MORPH_OPEN, disk(3)).astype(bool)
line_parts = components(lines, 2000)

# Line width from the distance transform along the skeleton.
dist = ndi.distance_transform_edt(lines)


def ordered_path(mask, start_hint):
    sk = skeletonize(mask)
    pts = set(zip(*np.nonzero(sk)))  # (y, x)
    nbrs = {}
    for (y, x) in pts:
        nbrs[(y, x)] = [(y + dy, x + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1)
                        if (dy or dx) and (y + dy, x + dx) in pts]
    ends = [p for p, n in nbrs.items() if len(n) == 1] or list(pts)
    sy, sx = start_hint[1], start_hint[0]
    start = min(ends, key=lambda p: (p[0] - sy) ** 2 + (p[1] - sx) ** 2)

    def bfs(src):
        prev = {src: None}
        q = deque([src])
        last = src
        while q:
            cur = q.popleft()
            last = cur
            for n in nbrs[cur]:
                if n not in prev:
                    prev[n] = cur
                    q.append(n)
        return last, prev

    far, prev = bfs(start)
    path = []
    cur = far
    while cur is not None:
        path.append(cur)
        cur = prev[cur]
    path.reverse()  # from start to far end
    widths = [dist[p] for p in path]
    poly = np.array([[p[1], p[0]] for p in path], np.int32).reshape(-1, 1, 2)
    poly = cv2.approxPolyDP(poly, 2.5, False)[:, 0, :]
    return poly, float(np.median(widths))


tr_ys, tr_xs = np.nonzero(trachea)
trachea_base = (float(tr_xs.mean()), float(tr_ys.max()))

lines_out = []
for comp, stats, cent in line_parts:
    if cent[0] < trachea_base[0] - UNIT * 0.15:
        poly, half_w = ordered_path(comp, (cx, cy))  # pulse line starts at the chest piece
        name = "pulse"
    else:
        poly, half_w = ordered_path(comp, trachea_base)  # right bronchus starts at the trachea
        name = "bronchus_r"
    lines_out.append({
        "name": name,
        "points": [to_units(x, y) for x, y in poly],
        "radius": round(half_w / UNIT, 5),
    })

# Flowers: cream areas inside the lungs.
light = (img.mean(-1) > 205) & (img[:, :, 2] > 170)
petal_mask = light & sil
flowers = []
for comp, stats, cent in components(petal_mask, 1500)[:2]:
    fx, fy = cent
    ang = np.radians(np.arange(0, 360, 1.0))
    radii = []
    for a in ang:
        # the centre dot is navy, so record the furthest petal pixel along the ray
        last = 0
        for r in range(1, int(UNIT * 0.4)):
            px, py = int(fx + r * math.cos(a)), int(fy + r * math.sin(a))
            if 0 <= px < W and 0 <= py < H and comp[py, px]:
                last = r
        radii.append(last)
    radii = np.array(radii, np.float32)
    smooth = np.convolve(np.r_[radii[-6:], radii, radii[:6]], np.ones(13) / 13, mode="same")[6:-6]
    # five petals (the logo philosophy names them "bunga berkelopak lima"): fit the phase of all five tips
    phase = max(range(72), key=lambda p: sum(smooth[(p + 72 * k) % 360] for k in range(5)))
    peaks = [phase + 72 * k for k in range(5)]
    # image space angle (y down) to Blender angle (y up)
    rot = -math.radians(phase)
    dot = min(flower_dots, key=lambda d: (d[2][0] - fx) ** 2 + (d[2][1] - fy) ** 2)
    dot_r = math.sqrt(dot[1][cv2.CC_STAT_AREA] / math.pi)
    flowers.append({
        "center": to_units(fx, fy),
        "radius": round(float(np.max(smooth)) / UNIT, 5),
        "inner": round(float(np.min(smooth)) / UNIT, 5),
        "rotation": round(rot, 5),
        "petals": len(peaks),
        "dot_radius": round(dot_r / UNIT, 5),
    })
flowers.sort(key=lambda f: -f["radius"])  # big flower first

geo = {
    "source": os.path.relpath(SRC, ROOT),
    "unit_px": round(float(UNIT), 3),
    "lobes": {"left": contour_units(lobes[0][0]), "right": contour_units(lobes[1][0])},
    "trachea": contour_units(trachea, 1.2),
    "trachea_base": to_units(*trachea_base),
    "lines": lines_out,
    "chest": {"center": to_units(cx, cy), "r_in": round(chest_r_in / UNIT, 5), "r_out": round(ring_r_out / UNIT, 5)},
    "flowers": flowers,
}
os.makedirs(os.path.dirname(GEO_OUT), exist_ok=True)
with open(GEO_OUT, "w") as f:
    json.dump(geo, f, indent=1)

# Colour layers for the SVG logo (potrace wants black = ink).
chest_hole_mask = np.zeros_like(navy_u8)
cv2.circle(chest_hole_mask, (int(cx), int(cy)), int(chest_r_in + 3), 1, -1)
accent = navy & ~np.any([d[0] for d in flower_dots], axis=0)
layers = {
    "lungs": sil,
    "accent": accent,
    "petals": petal_mask,
    "dots": np.any([d[0] for d in flower_dots], axis=0),
    "chest-core": chest_hole_mask.astype(bool),
}
for name, mask in layers.items():
    m = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_CLOSE, disk(2))
    out = np.where(m > 0, 0, 255).astype(np.uint8)
    cv2.imwrite(os.path.join(TRACE_DIR, f"{name}.pbm"), out)

ux, uy = np.nonzero(sil | trachea | (navy & (np.abs(np.arange(W)[None, :] - cx) < ring_r_out * 1.2)))[::-1]
print(json.dumps({
    "size": [W, H], "unit_px": round(float(UNIT), 2),
    "bbox": [int(min(ux.min(), x_min)), int(min(uy.min(), y_min)), int(max(ux.max(), x_max)), int(max(uy.max(), y_max))],
    "lines": [(l["name"], len(l["points"]), l["radius"]) for l in lines_out],
    "chest": geo["chest"], "flowers": flowers,
}, indent=1))
