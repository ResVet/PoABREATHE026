#!/usr/bin/env python3
"""Cut Ruri and Ora out of their Instagram cover art (design/source/feed) for the swinging stickers on the site.

Usage: python scripts/cutout-mascots.py
Needs rembg (birefnet-general model, downloaded on first run), pillow, numpy, opencv-python-headless, scipy.
Writes design/mascot/<name>.png with a soft alpha edge; scripts/build-images.mjs converts them to WebP and AVIF in public/img/mascot/.
"""
import json
import os

import cv2
import numpy as np
from PIL import Image
from rembg import new_session, remove
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "design/source/feed")
OUT = os.path.join(ROOT, "design/mascot")
os.makedirs(OUT, exist_ok=True)

# crop (x0, y0, x1, y1) around each character, and polygons (crop coordinates) around text stickers or props
# that touch the character. Inside a polygon only sticker colours are erased; orange fur and tan skin stay.
JOBS = {
    "ruri-hang": {"src": "ruri-cover.jpg", "crop": [300, 220, 1420, 1560], "erase": [
        [[500, 0], [1120, 0], [1120, 480], [1062, 480], [918, 370], [718, 292], [505, 242]],  # "Halo," tag
        [[0, 1250], [600, 1250], [600, 1340], [0, 1340]],  # top of the "Ruri" plate
    ]},
    "ora-hang": {"src": "ora-cover.jpg", "crop": [330, 230, 1400, 1450], "erase": [
        [[585, 400], [887, 400], [887, 568], [585, 568]],  # butter daisy behind the hand
        [[348, 1080], [660, 1080], [660, 1221], [348, 1221]],  # "Hai," plate under the feet
        [[640, 1165], [887, 1165], [887, 1221], [640, 1221]],  # flower from the plate beside the right foot
    ]},
}

session = new_session("birefnet-general", providers=["CPUExecutionProvider"])  # the GPU is often busy with local models
report = {}
for name, job in JOBS.items():
    img = Image.open(os.path.join(SRC, job["src"])).convert("RGB")
    img = img.crop(job["crop"])
    cut = remove(img, session=session, post_process_mask=True)
    a = np.array(cut)[:, :, 3].astype(np.float32) / 255.0
    hsv = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2HSV)
    fur = (hsv[:, :, 0] >= 2) & (hsv[:, :, 0] <= 19) & (hsv[:, :, 1] > 76) & (hsv[:, :, 2] > 90)
    for poly in job["erase"]:
        zone = np.zeros(a.shape, np.uint8)
        cv2.fillPoly(zone, [np.array(poly, np.int32)], 1)
        a[(zone > 0) & ~fur] = 0
    # keep the character: the largest connected blob plus anything touching it
    solid = a > 0.5
    lab, n = ndi.label(solid)
    if n > 1:
        sizes = ndi.sum(solid, lab, range(1, n + 1))
        keep = lab == (int(np.argmax(sizes)) + 1)
        keep = cv2.dilate(keep.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
        a = np.where(keep, a, 0)
    ys, xs = np.nonzero(a > 0.02)
    pad = 12
    box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(a.shape[1], xs.max() + pad), min(a.shape[0], ys.max() + pad))
    rgba = np.dstack([np.array(img), (a * 255).astype(np.uint8)])
    out = Image.fromarray(rgba, "RGBA").crop(box)
    out.save(os.path.join(OUT, f"{name}.png"), optimize=True)
    report[name] = {"size": out.size}
print(json.dumps(report))
