#!/usr/bin/env python3
"""Compose the merch print artwork and the die-cut outlines used by blender/build_merch.py.

These are mockups made from the official logo and the mascot art. When the merch division sends the
final designs, replace the files in design/merch/ (same names, same sizes) and rebuild the models.

Usage: python scripts/build-merch-art.py
Writes design/merch/{pin-logo,pin-ruri,pin-ora,sticker-logo,keychain-ora,tote-print}.png
and blender/data/merch.json (outlines in units, y up).
"""
import json
import math
import os
import subprocess
import tempfile

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "design/merch")
os.makedirs(OUT, exist_ok=True)
NAVY, RED, BUTTER, CREAM, RAY = (26, 45, 84), (221, 8, 61), (255, 238, 181), (255, 248, 230), (60, 76, 110)


def svg_png(path, width):
    tmp = tempfile.NamedTemporaryFile(suffix=".png", delete=False).name
    subprocess.run(["magick", "-background", "none", "-density", "300", path, "-resize", f"{width}x", tmp], check=True)
    return Image.open(tmp).convert("RGBA")


def rays(size, bg, ray, n=16, alpha=150):
    im = Image.new("RGBA", (size, size), bg + (255,))
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)  # draw on a separate layer: RGBA fills on an RGBA image replace alpha instead of blending
    c = size / 2
    for i in range(n):
        a0 = i / n * 2 * math.pi
        a1 = a0 + math.pi / n
        d.polygon([(c, c), (c + size * math.cos(a0), c + size * math.sin(a0)), (c + size * math.cos(a1), c + size * math.sin(a1))], fill=ray + (alpha,))
    im.alpha_composite(layer)
    return im


def paste_center(base, img, width, dy=0):
    img = img.copy()
    img.thumbnail((width, width * 2), Image.LANCZOS)
    x = (base.width - img.width) // 2
    y = (base.height - img.height) // 2 + dy
    base.alpha_composite(img, (x, y))
    return base


def die_cut(img, border, color=(255, 255, 255, 255)):
    """Add a solid border around the artwork alpha, like a die-cut sticker."""
    pad = border * 2
    canvas = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
    canvas.alpha_composite(img, (pad, pad))
    a = np.array(canvas)[:, :, 3]
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * border + 1, 2 * border + 1))
    grown = cv2.dilate((a > 40).astype(np.uint8), k)
    grown = cv2.morphologyEx(grown, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (border + 1, border + 1)))
    grown = cv2.GaussianBlur(grown.astype(np.float32), (0, 0), 1.2)
    back = np.zeros_like(np.array(canvas))
    back[:, :] = color
    back[:, :, 3] = (np.clip(grown, 0, 1) * 255).astype(np.uint8)
    out = Image.fromarray(back, "RGBA")
    out.alpha_composite(canvas)
    return out


def outline_units(img, width_units):
    a = np.array(img)[:, :, 3]
    cs, _ = cv2.findContours((a > 127).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)
    c = cv2.approxPolyDP(c, 1.2, True)[:, 0, :]
    s = width_units / img.width
    return [[round((x - img.width / 2) * s, 5), round(-(y - img.height / 2) * s, 5)] for x, y in c], round(img.height * s, 5)


logo2 = svg_png(os.path.join(ROOT, "public/brand/logo-secondary.svg"), 1400)
logo1 = svg_png(os.path.join(ROOT, "public/brand/logo.svg"), 1400)
ruri = Image.open(os.path.join(ROOT, "design/mascot/ruri-hang.png")).convert("RGBA")
ora = Image.open(os.path.join(ROOT, "design/mascot/ora-hang.png")).convert("RGBA")

# pins: square art, the pin shows the inscribed circle
def face_pin(bg, ray, ray_alpha, img, width, face):
    """Scale a mascot so its face (fx, fy as fractions of the cutout) sits in the middle of the pin."""
    base = rays(1024, bg, ray, alpha=ray_alpha)
    s = width / img.width
    big = img.resize((int(img.width * s), int(img.height * s)), Image.LANCZOS)
    base.alpha_composite(big, (int(512 - face[0] * big.width), int(512 - face[1] * big.height)))
    return base


pin = rays(1024, NAVY, RAY, alpha=90)
paste_center(pin, logo2, 640, 10).save(os.path.join(OUT, "pin-logo.png"))
face_pin(BUTTER, (255, 250, 228), 255, ruri, 1700, (0.47, 0.37)).save(os.path.join(OUT, "pin-ruri.png"))
face_pin(RED, (232, 70, 104), 200, ora, 1500, (0.389, 0.357)).save(os.path.join(OUT, "pin-ora.png"))

# sticker: primary logo, white die-cut border
stk = die_cut(logo1.resize((900, int(900 * logo1.height / logo1.width)), Image.LANCZOS), 34)
stk.save(os.path.join(OUT, "sticker-logo.png"))
stk_outline, stk_h = outline_units(stk, 1.0)

# keychain: Ora printed on clear acrylic with a white backing border
ora_small = ora.resize((640, int(640 * ora.height / ora.width)), Image.LANCZOS)
key = die_cut(ora_small, 26)
key.save(os.path.join(OUT, "keychain-ora.png"))
key_outline, key_h = outline_units(key, 0.62)

# tote print: Ruri and Ora hang from the bottom corners of a navy badge that holds the secondary logo
tote = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
r_small = ruri.copy()
r_small.thumbnail((360, 440), Image.LANCZOS)
o_small = ora.copy()
o_small.thumbnail((330, 410), Image.LANCZOS)
tote.alpha_composite(r_small, (90, 560))
tote.alpha_composite(o_small, (1024 - o_small.width - 100, 590))
badge = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
ImageDraw.Draw(badge).rounded_rectangle((190, 150, 834, 700), radius=96, fill=NAVY + (255,))
paste_center(badge, logo2, 470, -95)
tote.alpha_composite(badge)
tote.save(os.path.join(OUT, "tote-print.png"))

json.dump({"sticker": {"outline": stk_outline, "height": stk_h, "width": 1.0},
           "keychain": {"outline": key_outline, "height": key_h, "width": 0.62}},
          open(os.path.join(ROOT, "blender/data/merch.json"), "w"))
print("merch art", sorted(os.listdir(OUT)), "sticker pts", len(stk_outline), "keychain pts", len(key_outline))
