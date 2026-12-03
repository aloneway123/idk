#!/usr/bin/env python3
"""Render an Earth-orbits-Sun animation to frames piped into ffmpeg.

Style: deep-space backdrop, glowing sun, elliptical orbit path,
textured Earth with night side, orbiting Moon, labels and a day counter.
"""
import math
import os
import random
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1280, 720
FPS = 30
SECONDS = 14
FRAMES = FPS * SECONDS
OUT = sys.argv[1] if len(sys.argv) > 1 else "/workspaces/idk/earth_orbit.mp4"

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
font_title = ImageFont.truetype(FONT, 34)
font_big = ImageFont.truetype(FONT, 22)
font_small = ImageFont.truetype(FONT_REG, 17)
font_tiny = ImageFont.truetype(FONT_REG, 14)

rng = random.Random(20251203)

# ---------- prebuild starfield ----------
stars = []
for _ in range(650):
    x = rng.uniform(0, W)
    y = rng.uniform(0, H)
    r = rng.choices([0.5, 0.9, 1.4, 2.1], weights=[55, 30, 12, 3])[0]
    base = rng.uniform(90, 255)
    phase = rng.uniform(0, 2 * math.pi)
    speed = rng.uniform(0.6, 1.6)
    stars.append((x, y, r, base, phase, speed))

# sun position (a touch left of center for composition)
SUN = np.array([W * 0.42, H * 0.52])
ORBIT_A, ORBIT_B = 330, 132          # ellipse semi-axes (perspective tilt)
ORBIT_TILT = math.radians(-12)
CX, CY = W / 2, H * 0.44

def orbit_point(t):
    """t in [0, 2pi) -> projected 2D position (behind/in front handled by y-sort)."""
    ex, ey = ORBIT_A * math.cos(t), ORBIT_B * math.sin(t)
    # rotate ellipse
    c, s = math.cos(ORBIT_TILT), math.sin(ORBIT_TILT)
    x = CX + ex * c - ey * s
    y = CY + ex * s + ey * c
    return x, y

# precompute orbit points for the path line
ORBIT_PTS = [orbit_point(t) for t in np.linspace(0, 2 * math.pi, 360, endpoint=False)]

def make_starfield(frame_t):
    img = Image.new("RGB", (W, H), (4, 6, 18))
    d = ImageDraw.Draw(img)
    # subtle nebula gradient blobs
    for (nx, ny, nr, col) in [(180, 130, 420, (18, 12, 42)), (1120, 560, 460, (30, 14, 26)), (700, 90, 300, (10, 22, 40))]:
        glow = Image.new("RGB", (W, H), (0, 0, 0))
        gd = ImageDraw.Draw(glow)
        gd.ellipse([nx - nr, ny - nr, nx + nr, ny + nr], fill=col)
        glow = glow.filter(ImageFilter.GaussianBlur(120))
        img = Image.blend(img, Image.blend(img, glow, 0.9), 0.55)
    d = ImageDraw.Draw(img)
    for (x, y, r, base, phase, speed) in stars:
        tw = 0.55 + 0.45 * (0.5 + 0.5 * math.sin(frame_t * speed + phase))
        v = int(base * tw)
        c = (min(255, v + 12), min(255, v + 6), min(255, v + 28))
        d.ellipse([x - r, y - r, x + r, y + r], fill=c)
    return img

def draw_sun(img, frame_t):
    d = ImageDraw.Draw(img, "RGBA")
    sx, sy = SUN
    # outer glow layers
    pulse = 1.0 + 0.05 * math.sin(frame_t * 1.6)
    for rad, alpha in [(150, 18), (110, 32), (78, 60)]:
        rr = int(rad * pulse)
        d.ellipse([sx - rr, sy - rr, sx + rr, sy + rr], fill=(255, 180, 60, alpha))
    # corona flares
    for i in range(12):
        ang = 2 * math.pi * i / 12 + 0.12 * math.sin(frame_t * 0.8 + i)
        length = 58 + 16 * math.sin(frame_t * 2.0 + i * 1.7)
        x1, y1 = sx + math.cos(ang) * 46, sy + math.sin(ang) * 46
        x2, y2 = sx + math.cos(ang) * (46 + length), sy + math.sin(ang) * (46 + length)
        d.line([x1, y1, x2, y2], fill=(255, 205, 90, 120), width=4)
    # body
    d.ellipse([sx - 46, sy - 46, sx + 46, sy + 46], fill=(255, 196, 64, 255))
    d.ellipse([sx - 34, sy - 34, sx + 34, sy + 34], fill=(255, 224, 130, 255))
    d.ellipse([sx - 16, sy - 20, sx + 8, sy + 4], fill=(255, 244, 190, 255))
    return img

def draw_earth(img, ex, ey, earth_spin, frame_t):
    d = ImageDraw.Draw(img, "RGBA")
    r = 17
    # night-side shading: light from the sun direction
    sun_dir = np.array(SUN) - np.array([ex, ey])
    sun_dir = sun_dir / (np.linalg.norm(sun_dir) + 1e-9)
    # simple: draw base sphere, then dark overlay on far side
    d.ellipse([ex - r, ey - r, ex + r, ey + r], fill=(38, 94, 168, 255))
    # continents (procedural blobs rotating with earth_spin)
    blobs = [(-0.5, -0.35, 0.55, (52, 128, 66)), (0.4, 0.15, 0.45, (52, 128, 66)),
             (-0.1, 0.55, 0.38, (70, 140, 74)), (0.62, -0.5, 0.30, (52, 128, 66)),
             (-0.75, 0.35, 0.28, (60, 132, 70))]
    for bx, by, br, col in blobs:
        ang = earth_spin
        ca, sa = math.cos(ang), math.sin(ang)
        rx = bx * ca - by * sa * 0.6
        ry = bx * sa + by * ca * 0.6
        px, py = ex + rx * r, ey + ry * r
        rr = br * r
        d.ellipse([px - rr, py - rr * 0.75, px + rr, py + rr * 0.75], fill=col + (255,))
    # polar ice caps
    d.ellipse([ex - r * 0.55, ey - r * 0.92, ex + r * 0.55, ey - r * 0.45], fill=(230, 240, 250, 255))
    d.ellipse([ex - r * 0.5, ey + r * 0.55, ex + r * 0.5, ey + r * 0.95], fill=(230, 240, 250, 220))
    # day/night terminator: dark overlay on anti-sun side
    dark = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dd = ImageDraw.Draw(dark)
    ang = math.atan2(-sun_dir[1], -sun_dir[0])
    # draw a big dark circle offset opposite the sun
    ox, oy = -sun_dir[0] * r * 1.15, -sun_dir[1] * r * 1.15
    dd.ellipse([ex + ox - r * 1.25, ey + oy - r * 1.25, ex + ox + r * 1.25, ey + oy + r * 1.25], fill=(8, 10, 26, 150))
    dark = dark.filter(ImageFilter.GaussianBlur(6))
    img = Image.alpha_composite(img.convert("RGBA"), dark).convert("RGB")
    d = ImageDraw.Draw(img, "RGBA")
    # atmosphere rim
    d.ellipse([ex - r - 3, ey - r - 3, ex + r + 3, ey + r + 3], outline=(140, 200, 255, 160), width=2)
    # specular sparkle on day side
    sx, sy = ex + sun_dir[0] * r * 0.45, ey + sun_dir[1] * r * 0.45
    d.ellipse([sx - 4, sy - 4, sx + 4, sy + 4], fill=(255, 255, 255, 230))
    return img

def draw_moon(img, ex, ey, moon_angle):
    d = ImageDraw.Draw(img, "RGBA")
    mx = ex + math.cos(moon_angle) * 34
    my = ey + math.sin(moon_angle) * 16
    d.line([ex, ey, mx, my], fill=(120, 130, 150, 90), width=1)
    d.ellipse([mx - 5, my - 5, mx + 5, my + 5], fill=(205, 205, 210, 255))
    d.ellipse([mx - 2, my - 2, mx + 1, my + 1], fill=(160, 160, 168, 255))
    return img

def render_frame(i):
    t = i / FPS
    progress = (i / FRAMES)
    # one full orbit over the video, ease-in-out feel on top of linear
    ang = 2 * math.pi * progress - math.pi / 2
    day = int(progress * 365) + 1

    img = make_starfield(t)
    d = ImageDraw.Draw(img, "RGBA")

    # orbit path
    for k in range(len(ORBIT_PTS)):
        x1, y1 = ORBIT_PTS[k]
        x2, y2 = ORBIT_PTS[(k + 1) % len(ORBIT_PTS)]
        d.line([x1, y1, x2, y2], fill=(120, 150, 210, 70), width=2)
    # brighter arc showing travel so far
    arc_end = int(progress * len(ORBIT_PTS))
    for k in range(max(0, arc_end - 90), arc_end):
        x1, y1 = ORBIT_PTS[k % len(ORBIT_PTS)]
        x2, y2 = ORBIT_PTS[(k + 1) % len(ORBIT_PTS)]
        fade = (k - (arc_end - 90)) / 90 if arc_end >= 90 else k / max(1, arc_end)
        d.line([x1, y1, x2, y2], fill=(140, 200, 255, int(60 + 150 * fade)), width=3)

    ex, ey = orbit_point(ang)
    behind = math.sin(ang) < 0  # upper half = behind the sun (smaller y)

    img = draw_sun(img, t)
    if behind:
        # draw earth first (behind sun region handled by drawing order only for overlap)
        img = draw_earth(img, ex, ey, t * 0.9, t)
        img = draw_moon(img, ex, ey, t * 6)
    else:
        img = draw_moon(img, ex, ey, t * 6)
        img = draw_earth(img, ex, ey, t * 0.9, t)

    d = ImageDraw.Draw(img, "RGBA")
    # labels
    d.text((SUN[0], SUN[1] + 88), "SUN", font=font_small, fill=(255, 235, 170, 255), anchor="mm")
    d.text((ex, ey - 30), "EARTH", font=font_small, fill=(170, 215, 255, 240), anchor="mm")

    # HUD panel
    panel = [18, 18, 350, 128]
    d.rounded_rectangle(panel, radius=10, fill=(8, 12, 28, 190), outline=(90, 120, 180, 120), width=1)
    d.text((34, 30), "EARTH AROUND THE SUN", font=font_big, fill=(235, 240, 255))
    d.text((34, 62), f"Day {day:3d} / 365", font=font_small, fill=(160, 200, 255))
    d.text((34, 88), "Orbit: 365.25 days  •  1 AU = 149.6M km", font=font_tiny, fill=(150, 165, 200))

    # progress bar
    bar_x, bar_y, bar_w = 34, 112, 280
    d.rounded_rectangle([bar_x, bar_y, bar_x + bar_w, bar_y + 5], radius=2, fill=(40, 50, 80, 255))
    d.rounded_rectangle([bar_x, bar_y, bar_x + int(bar_w * progress), bar_y + 5], radius=2, fill=(120, 200, 255, 255))

    # title
    d.text((W - 24, 24), "HELIOCENTRIC ORBIT", font=font_tiny, fill=(130, 150, 200), anchor="ra")
    return img

# ---- encode: raw RGB frames piped to ffmpeg ----
import subprocess
ffmpeg = "/home/codespace/.hermes/tools/ffmpeg-9.0.1-linux-x64/bin/ffmpeg"
cmd = [ffmpeg, "-y", "-f", "rawvideo", "-pixel_format", "rgb24",
       "-video_size", f"{W}x{H}", "-framerate", str(FPS), "-i", "-",
       "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20",
       "-movflags", "+faststart", OUT]
proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
for i in range(FRAMES):
    frame = render_frame(i)
    proc.stdin.write(np.asarray(frame, dtype=np.uint8).tobytes())
    if i % (FPS * 2) == 0:
        print(f"frame {i}/{FRAMES}", flush=True)
proc.stdin.close()
proc.wait()
print("done:", OUT)
