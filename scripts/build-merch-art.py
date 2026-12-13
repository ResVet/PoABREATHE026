#!/usr/bin/env python3
"""Compose the pin print artwork used by blender/build_merch.py.

These are mockups made from the official logo and the mascot art. When the merch division sends the
final designs, replace the files in design/merch/ (same names, same sizes) and rebuild the models.

Usage: python scripts/build-merch-art.py
Writes design/merch/{pin-logo,pin-ruri,pin-ora}.png. The sticker set has its own script, scripts/build-sticker-set.py.
"""
import math
import os
import subprocess
import tempfile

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


logo2 = svg_png(os.path.join(ROOT, "public/brand/logo-secondary.svg"), 1400)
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

print("merch art", sorted(os.listdir(OUT)))
