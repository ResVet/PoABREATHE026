#!/usr/bin/env python3
"""Compose the 1200x630 share image: navy sunburst, the Blender lungs, the wordmark and the dates.

Usage: python scripts/build-og.py   (needs pillow and blender/out/og-lungs.png from blender/render_og.py,
fonts converted to TTF in blender/out/fonts/)
Writes blender/out/og.png; scripts/build-images.mjs turns it into public/og.jpg.
"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "blender/out")
W, H = 1200, 630
NAVY, RAY, BUTTER, RED, CREAM = (26, 45, 84), (60, 76, 110), (255, 238, 181), (221, 8, 61), (255, 250, 240)

card = Image.new("RGBA", (W, H), NAVY + (255,))
rays = Image.new("RGBA", (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(rays)
cx, cy = 860, 300
for i in range(18):
    a0 = i / 18 * 2 * math.pi
    a1 = a0 + math.pi / 18
    d.polygon([(cx, cy), (cx + 1600 * math.cos(a0), cy + 1600 * math.sin(a0)), (cx + 1600 * math.cos(a1), cy + 1600 * math.sin(a1))], fill=RAY + (120,))
card.alpha_composite(rays)

lungs = Image.open(os.path.join(OUT, "og-lungs.png")).convert("RGBA")
lungs.thumbnail((640, 600), Image.LANCZOS)
shadow = Image.new("RGBA", lungs.size, (0, 0, 0, 0))
shadow.putalpha(lungs.getchannel("A").point(lambda a: int(a * 0.45)))
shadow = shadow.filter(ImageFilter.GaussianBlur(18))
card.alpha_composite(shadow, (cx - lungs.width // 2 + 14, cy - lungs.height // 2 + 26))
card.alpha_composite(lungs, (cx - lungs.width // 2, cy - lungs.height // 2 + 10))

display = ImageFont.truetype(os.path.join(OUT, "fonts/LilitaOne.ttf"), 138)
text = ImageFont.truetype(os.path.join(OUT, "fonts/PlusJakartaSans.ttf"), 27)
small = ImageFont.truetype(os.path.join(OUT, "fonts/PlusJakartaSans.ttf"), 22)
t = ImageDraw.Draw(card)
x0 = 64
t.text((x0 + 6, 200 + 8), "BREATHE", font=display, fill=RED)
t.text((x0, 200), "BREATHE", font=display, fill=BUTTER)
t.text((x0 + 2, 150), "POINT OF ACTION FK UNSRI 2026", font=small, fill=BUTTER)
t.text((x0 + 2, 360), "Be Aware, Breathe with Care!", font=text, fill=CREAM)
t.text((x0 + 2, 404), "Edukasi ISPA dan kampanye napas sehat", font=small, fill=(214, 221, 238))
box = Image.new("RGBA", (W, H), (0, 0, 0, 0))  # glass box on its own layer so its alpha blends
ImageDraw.Draw(box).rounded_rectangle((x0, 470, x0 + 440, 560), radius=22, fill=(255, 255, 255, 30), outline=(255, 255, 255, 70), width=1)
card.alpha_composite(box)
t = ImageDraw.Draw(card)
t.text((x0 + 24, 484), "9 dan 10 Januari 2027 · Palembang", font=small, fill=BUTTER)
t.text((x0 + 24, 518), "by ASTRAMEDICA · @poa.breathe", font=small, fill=CREAM)
card.convert("RGB").save(os.path.join(OUT, "og.png"))
print("og.png written")
