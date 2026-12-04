"""Render a photorealistic rotating Earth video with numpy + Pillow.

Pure procedural: an equirectangular Earth texture (oceans, continents,
ice caps) plus a drifting cloud layer, ray-cast onto a sphere with sun
lighting, atmospheric rim glow and a starfield background.
Encoded to MP4 with the ffmpeg bundled in imageio_ffmpeg.
"""

import math
import sys
import numpy as np
from PIL import Image, ImageFilter
import imageio_ffmpeg


# ----------------------------------------------------------------------
# Procedural equirectangular noise (periodic in longitude -> no seam)
# ----------------------------------------------------------------------
def fbm_equirect(w, h, waves=260, kmax=14, seed=1):
    rng = np.random.default_rng(seed)
    xs = np.linspace(0.0, 2.0 * np.pi, w, endpoint=False)
    ys = np.linspace(-np.pi / 2.0, np.pi / 2.0, h)
    out = np.zeros((h, w), np.float64)
    for _ in range(waves):
        kx = int(rng.integers(1, kmax + 1)) * (1 if rng.random() < 0.5 else -1)
        ky = rng.uniform(-kmax, kmax)
        ph = rng.uniform(0.0, 2.0 * np.pi)
        amp = 1.0 / (1.0 + (kx * kx + ky * ky) ** 0.65)
        out += amp * np.sin(kx * xs[None, :] + ky * ys[:, None] + ph)
    m = np.abs(out).max()
    return out / (m if m else 1.0)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


# ----------------------------------------------------------------------
# Build textures (done once)
# ----------------------------------------------------------------------
def build_textures(TW=2048, TH=1024):
    print("building continents ...", flush=True)
    cont = fbm_equirect(TW, TH, waves=70, kmax=3, seed=11)
    detail = fbm_equirect(TW, TH, waves=260, kmax=14, seed=23)
    elev = 0.82 * cont + 0.18 * detail

    lat = np.linspace(np.pi / 2, -np.pi / 2, TH)[:, None]  # row0 = north
    lat = np.broadcast_to(lat, (TH, TW))

    land = elev > 0.02
    land_f = smoothstep(-0.02, 0.06, elev)  # soft coastline

    # ocean: depth from elevation
    deep = np.array([6, 24, 66], np.float32)
    shallow = np.array([18, 74, 138], np.float32)
    om = smoothstep(-0.45, 0.02, elev)[..., None]
    ocean = deep * (1 - om) + shallow * om

    # land: green lowlands -> tan highlands
    green = np.array([52, 104, 46], np.float32)
    tan = np.array([122, 96, 56], np.float32)
    rock = smoothstep(0.08, 0.45, elev)[..., None]
    land_col = green * (1 - rock) + tan * rock
    land_col *= (0.85 + 0.3 * smoothstep(-1, 1, detail))[..., None]

    col = ocean * (1 - land_f[..., None]) + land_col * land_f[..., None]

    # polar ice caps
    ice = smoothstep(1.02, 1.28, np.abs(lat) + 0.10 * detail)
    ice_col = np.array([228, 236, 244], np.float32)
    col = col * (1 - ice[..., None]) + ice_col * ice[..., None]

    # specular mask (water, not ice)
    ocean_mask = (1.0 - land_f) * (1.0 - ice)
    ocean_mask = ocean_mask.astype(np.float32)

    # night-side city lights on land
    lights = smoothstep(0.10, 0.55, detail) * land_f * (1.0 - ice)
    lights = (lights ** 1.5).astype(np.float32)
    lights *= np.exp(-((np.abs(lat) - 0.65) ** 2) / 0.9)  # more mid-latitude
    lights = np.clip(lights, 0, 1)

    print("building clouds ...", flush=True)
    cloud = fbm_equirect(TW, TH, waves=220, kmax=10, seed=91)
    cloud = smoothstep(0.02, 0.55, cloud) * 0.92
    cloud = cloud.astype(np.float32)

    return ((col / 255.0).astype(np.float32), ocean_mask, cloud, lights)


# ----------------------------------------------------------------------
# Texture sampling (bilinear, wraps horizontally)
# ----------------------------------------------------------------------
def sample(tex, u, v):
    h, w = tex.shape[:2]
    x = (u % 1.0) * w
    y = np.clip(v, 0.0, 1.0) * (h - 1)
    x0 = np.floor(x).astype(np.int64)
    y0 = np.floor(y).astype(np.int64)
    x1 = (x0 + 1) % w
    y1 = np.minimum(y0 + 1, h - 1)
    x0 %= w
    fx = (x - np.floor(x)).astype(np.float32)
    fy = (y - np.floor(y)).astype(np.float32)
    if tex.ndim == 3:
        fx = fx[..., None]
        fy = fy[..., None]
    c00 = tex[y0, x0]
    c10 = tex[y0, x1]
    c01 = tex[y1, x0]
    c11 = tex[y1, x1]
    top = c00 * (1 - fx) + c10 * fx
    bot = c01 * (1 - fx) + c11 * fx
    return top * (1 - fy) + bot * fy


# ----------------------------------------------------------------------
# Starfield background (static)
# ----------------------------------------------------------------------
def build_stars(W, H, seed=5):
    rng = np.random.default_rng(seed)
    bg = np.zeros((H, W, 3), np.float32)
    # faint nebula
    x = np.linspace(0, 1, W)[None, :]
    y = np.linspace(0, 1, H)[:, None]
    band = np.exp(-((y - 0.35 + 0.18 * np.sin(3.1 * x)) ** 2) / 0.02)
    bg += band[..., None] * np.array([0.010, 0.012, 0.020], np.float32)

    n = 1600
    sx = rng.integers(0, W, n)
    sy = rng.integers(0, H, n)
    br = rng.uniform(0.15, 1.0, n) ** 2
    tint = rng.uniform(0.8, 1.1, (n, 3))
    for i in range(n):
        c = np.array([0.9, 0.95, 1.0], np.float32) * tint[i] * br[i]
        bg[sy[i], sx[i]] = np.maximum(bg[sy[i], sx[i]], c)
    # tiny blur so 1px stars read softer
    img = Image.fromarray(np.clip(bg * 255, 0, 255).astype(np.uint8))
    img = img.filter(ImageFilter.GaussianBlur(0.6))
    return np.asarray(img, np.float32) / 255.0


# ----------------------------------------------------------------------
# One frame
# ----------------------------------------------------------------------
def render_frame(rot, cloud_shift, tex, stars, W, H, cam_d=3.4, fov_y=45.0):
    col_tex, ocean_mask, cloud_tex, lights_tex = tex
    aspect = W / H
    tan_half = math.tan(math.radians(fov_y) / 2.0)

    xs = (2.0 * np.arange(W) / W - 1.0) * tan_half * aspect
    ys = (1.0 - 2.0 * np.arange(H) / H) * tan_half
    X, Y = np.meshgrid(xs, ys)

    D = np.stack([X, Y, -np.ones_like(X)], -1)
    D /= np.linalg.norm(D, axis=-1, keepdims=True)
    O = np.array([0.0, 0.0, cam_d], np.float32)

    b = (O[0] * D[..., 0] + O[1] * D[..., 1] + O[2] * D[..., 2])
    c = float(O @ O) - 1.0
    disc = b * b - c
    hit = disc > 0.0
    sq = np.sqrt(np.maximum(disc, 0.0))
    t = -b - sq
    hit &= t > 0.0

    img = stars.copy()

    # ---- atmosphere glow from rays that graze the planet ----
    t0 = -b
    closest = O[None, None, :] + t0[..., None] * D
    dc = np.linalg.norm(closest, axis=-1)
    glow = np.clip(1.0 - (dc - 1.0) / 0.28, 0.0, 1.0) ** 2.2
    glow = np.where(dc >= 0.0, glow, 0.0)
    atmo = np.array([0.30, 0.55, 1.0], np.float32)

    # sun direction (from the left / slightly front)
    sun = np.array([-0.85, 0.25, 0.62], np.float64)
    sun /= np.linalg.norm(sun)

    # atmosphere intensity stronger on the sunlit limb
    sun_at_closest = closest / np.maximum(dc[..., None], 1e-6)
    lit_limb = np.clip(sun_at_closest @ sun, 0.0, 1.0)
    g = glow * (0.18 + 0.9 * lit_limb) * (1.0 - hit)
    img += g[..., None] * atmo * 0.85

    # ---- surface ----
    if np.any(hit):
        th = np.where(hit, t, 0.0)
        P = O[None, None, :] + th[..., None] * D
        N = P / np.maximum(np.linalg.norm(P, axis=-1, keepdims=True), 1e-6)

        lat = np.arcsin(np.clip(N[..., 1], -1, 1))
        lon = np.arctan2(N[..., 0], N[..., 2])
        u = (lon / (2 * np.pi) + 0.5 + rot) % 1.0
        v = 1.0 - (lat / np.pi + 0.5)   # v: 0 = north row

        surf = sample(col_tex, u, v)
        ocean = sample(ocean_mask, u, v)
        lights = sample(lights_tex, u, v)

        # clouds, drifting slightly faster than the surface
        cu = (u + cloud_shift) % 1.0
        cl = sample(cloud_tex, cu, v)
        cl = np.clip(cl, 0, 1)[..., None]
        surf = surf * (1 - cl) + np.array([0.93, 0.95, 0.98], np.float32) * cl

        ndl = np.clip(N @ sun, 0.0, 1.0)
        day = smoothstep(-0.02, 0.22, N @ sun)  # soft terminator
        diffuse = (0.06 + 0.98 * day)[..., None]

        lit = surf * diffuse

        # sun glint on water
        V = -D
        Hv = sun[None, None, :] + V
        Hv /= np.maximum(np.linalg.norm(Hv, axis=-1, keepdims=True), 1e-6)
        spec = np.clip((N * Hv).sum(-1), 0, 1) ** 90
        spec = spec * ocean * day * 0.8
        lit += spec[..., None] * np.array([1.0, 0.95, 0.85], np.float32)

        # night city lights
        night = (1.0 - day) * lights
        lit += night[..., None] * np.array([1.0, 0.75, 0.35], np.float32) * 0.9

        # limb fresnel (blue haze on edge of the lit disk)
        fres = (1.0 - np.clip((-D * N).sum(-1), 0, 1)) ** 3
        lit += fres[..., None] * atmo * (0.25 + 0.5 * day[..., None]) * 0.5

        img = np.where(hit[..., None], lit, img)

    return np.clip(img, 0.0, 1.0)


def main():
    W = int(sys.argv[1]) if len(sys.argv) > 1 else 1280
    H = int(sys.argv[2]) if len(sys.argv) > 2 else 720
    NFRAMES = int(sys.argv[3]) if len(sys.argv) > 3 else 240
    FPS = int(sys.argv[4]) if len(sys.argv) > 4 else 30
    OUT = sys.argv[5] if len(sys.argv) > 5 else "earth.mp4"
    PREVIEW = sys.argv[6] if len(sys.argv) > 6 else ""

    tex = build_textures()
    stars = build_stars(W, H)

    if PREVIEW:
        f = render_frame(0.0, 0.0, tex, stars, W, H)
        Image.fromarray((f * 255).astype(np.uint8)).save(PREVIEW)
        print("preview ->", PREVIEW, flush=True)
        return

    ff = imageio_ffmpeg.write_frames(
        OUT, (W, H), fps=FPS, quality=8, pix_fmt_in="rgb24", pix_fmt_out="yuv420p"
    )
    ff.send(None)
    try:
        for i in range(NFRAMES):
            t = i / NFRAMES
            rot = 0.30 + t                  # full turn over the clip
            cloud_shift = 0.01 + 0.035 * t  # clouds drift a bit faster
            frame = render_frame(rot, cloud_shift, tex, stars, W, H)
            ff.send((frame * 255).astype(np.uint8).tobytes())
            if i % 30 == 0:
                print(f"frame {i}/{NFRAMES}", flush=True)
    finally:
        ff.close()
    print("wrote", OUT, flush=True)


if __name__ == "__main__":
    main()
