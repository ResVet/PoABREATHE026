#!/usr/bin/env python3
"""Draw the three sticker set textures (5,5 x 5,5 cm square, rounded corners, white die-cut margin).

Mockups made from the official logo and the mascot art. When Design sends the final sticker set,
save each design as a square PNG at design/merch/sticker-{logo,ruri,ora}.png; this script then
only adds the white margin and rounded corners and writes the textures the site uses.

Usage: python scripts/build-sticker-set.py
Writes public/textures/sticker-{logo,ruri,ora}.webp (RGBA, 512 px).
"""
import math
import os
import subprocess
import tempfile

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public/textures")
SRC = os.path.join(ROOT, "design/merch")
S = 1024  # drawn at 2x, saved at 512
NAVY, RED, BUTTER = (26, 45, 84), (221, 8, 61), (255, 238, 181)


def svg_png(path, width):
    tmp = tempfile.NamedTemporaryFile(suffix=".png", delete=False).name
    subprocess.run(["magick", "-background", "none", "-density", "300", path, "-resize", f"{width}x", tmp], check=True)
    return Image.open(tmp).convert("RGBA")


def rays(size, bg, ray, n=18):
    im = Image.new("RGBA", (size, size), bg + (255,))
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)  # separate layer: RGBA fills on an RGBA image replace alpha instead of blending
    c = size / 2
    for i in range(n):
        a0 = i / n * 2 * math.pi
        a1 = a0 + math.pi / n
        d.polygon([(c, c), (c + math.cos(a0) * size, c + math.sin(a0) * size), (c + math.cos(a1) * size, c + math.sin(a1) * size)], fill=ray)
    return Image.alpha_composite(im, layer)


def rounded_mask(size, inset, radius):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle((inset, inset, size - 1 - inset, size - 1 - inset), radius=radius, fill=255)
    return m


def fit(art, box):
    art = art.crop(art.getbbox())
    k = min(box / art.width, box / art.height)
    return art.resize((round(art.width * k), round(art.height * k)), Image.LANCZOS)


def sticker(face):
    """Add the white die-cut margin around a square design and round the corners."""
    edge, margin, radius = 6, 34, 150
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(Image.new("RGBA", (S, S), (255, 255, 255, 255)), (0, 0), rounded_mask(S, edge, radius))
    inner = S - 2 * (edge + margin)
    face = face.resize((inner, inner), Image.LANCZOS)
    out.paste(face, (edge + margin, edge + margin), rounded_mask(inner, 0, radius - margin))
    return out.resize((512, 512), Image.LANCZOS)


def design(name, bg, ray, art, scale, dy=0.0):
    own = os.path.join(SRC, f"sticker-{name}.png")
    if os.path.exists(own):
        face = Image.open(own).convert("RGBA")
        if face.width == face.height:
            return sticker(face)
    face = rays(S, bg, ray)
    a = fit(art, int(S * scale))
    face.alpha_composite(a, ((S - a.width) // 2, int((S - a.height) / 2 + dy * S)))
    return sticker(face)


os.makedirs(OUT, exist_ok=True)
logo = svg_png(os.path.join(ROOT, "public/brand/logo.svg"), 900)
ruri = Image.open(os.path.join(ROOT, "design/mascot/ruri-hang.png")).convert("RGBA")
ora = Image.open(os.path.join(ROOT, "design/mascot/ora-hang.png")).convert("RGBA")
for name, im in [
    ("logo", design("logo", BUTTER, (255, 248, 222, 255), logo, 0.7)),
    ("ruri", design("ruri", NAVY, (40, 62, 106, 255), ruri, 0.84, 0.03)),
    ("ora", design("ora", RED, (234, 46, 86, 255), ora, 0.84, 0.03)),
]:
    im.save(os.path.join(OUT, f"sticker-{name}.webp"), "WEBP", quality=90, method=6)
    print("wrote", name)
