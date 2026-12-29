"""Offline material weights and close surface data for the N08.1 flight.

Uses only the checked-in Collioure survey and CC0 terrain textures.
Run with Python 3, NumPy, Pillow and SciPy. No remote inputs.
"""
from pathlib import Path
import gzip

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

import flyby_place as place

ROOT = Path(__file__).resolve().parents[1]
ASSETS = place.ASSETS
SIDE = 1000
STEP = 8  # metres per texel
RELIEF = 512
LAYERS = ('sparse_grass', 'dry_ground_rocks', 'gravelly_sand', 'grass_path_2')


def save(name, data):
    raw = data.tobytes()
    packed = gzip.compress(raw, 7, mtime=0)
    (ASSETS / name).write_bytes(packed)
    print(name, len(raw), 'bytes, packed', len(packed))


def resample(image, side):
    return np.asarray(image.resize((side, side), Image.Resampling.BILINEAR), dtype=np.float32)


def saturate(x):
    return np.clip(x, 0, 1)


SCREE = 34  # metres that debris travels below a steep face
STEEP = (27, 34)  # degrees over which an 8 m slope counts as a face
FALL = .35  # rise over run at least between debris and the face above it


def scree(elevation, slope):
    """Debris at the foot of steep ground: a gentler place with a face above it, less with distance."""
    face = saturate((np.degrees(np.arctan(slope)) - STEEP[0]) / (STEEP[1] - STEEP[0]))
    reach = SCREE // STEP
    foot = np.zeros_like(elevation)
    for j in range(-reach, reach + 1):
        for i in range(-reach, reach + 1):
            away = np.hypot(i, j) * STEP
            if not 0 < away < SCREE:
                continue
            above = np.roll(elevation, (j, i), (0, 1)) - elevation > FALL * away
            foot = np.maximum(foot, np.roll(face, (j, i), (0, 1)) * above * (1 - away / SCREE))
    # Two sizes of patches keep it from drawing a contour line.
    noise = np.random.default_rng(23).random(elevation.shape)
    patches = sum(gaussian_filter(noise, s, mode='wrap') / gaussian_filter(noise, s, mode='wrap').std() for s in (1.2, 3))
    patches = saturate(.62 + .3 * (patches - patches.mean()))
    return saturate(1.7 * foot) * (1 - face) * patches


def material_map():
    # Same 2 m density samples and polygon tags as growTile. Average the
    # fractions of each cover type, never average vineyard bearing codes.
    with gzip.open(ASSETS / 'cover.gz') as f:
        zones = np.frombuffer(f.read(4000**2), 'u1').reshape(4000, 4000)

    def fraction(values):
        return values.reshape(SIDE, 4, SIDE, 4).mean(axis=(1, 3), dtype=np.float32)

    vine = fraction(zones >= 32)
    wood = fraction((zones >= 16) & (zones < 32))
    scrub = fraction((zones >= 8) & (zones < 16))
    green = fraction(np.where(zones >= 32, .17, (zones & 7) / 7))
    # Decode the north-first 8 km bay exactly as in coast.js.
    with gzip.open(ASSETS / 'collioure.gz') as f:
        f.seek(3 * 1024**2)
        delta = np.frombuffer(f.read(2 * 1024**2), '<u2').reshape(1024, 1024)
    h = np.cumsum(delta, axis=1, dtype='uint16').astype('f') / 32 - 64
    elevation = resample(Image.fromarray(h), SIDE)
    slope = np.hypot(*np.gradient(elevation, STEP))
    r, g, b = resample(Image.open(ASSETS / 'bay.webp').convert('RGB'), SIDE).transpose(2, 0, 1)
    # These are preferences, not surveyed geology. Favour dry soil between
    # vines. Limit beach gravel to low, level, relatively bright foreshore.
    bright = saturate((g - 58) / 65)
    coast = saturate((7 - elevation) / 5) * saturate((.38 - slope) / .25)
    sand = coast * bright * (1 - green)
    grass = saturate(.86 * green + .13 * wood + .09 * scrub) * (1 - .5 * vine)
    rock = saturate(.12 + .82 * saturate((slope - .11) / .57) + .21 * vine + .10 * scrub)
    rock *= (1 - .6 * green) * (1 - sand)
    debris = scree(elevation, slope) * saturate((elevation - 2) / 4) * (1 - .6 * wood) * (1 - .8 * vine)
    grass, rock = grass * (1 - debris), rock * (1 - .8 * debris)
    sand = np.maximum(sand, debris)
    # Bare, grey or roof-coloured urban sites keep more of their photograph.
    natural = saturate(wood + scrub + vine + green + sand + .6 * rock)
    confidence = (.18 + .82 * natural) * (1 - .7 * saturate((r - g - 19) / 25) * (1 - natural))
    confidence *= saturate((elevation + 3) / 4) * saturate((g - b + 21) / 23)
    # XYZ are candidate weights over a shared soil base. W controls the
    # strength. Quantisation makes the map small and bilinear-safe.
    planes = [gaussian_filter(channel, .58) for channel in (grass, rock, sand, confidence)]
    field = np.stack(planes, axis=-1)
    assert np.isfinite(field).all() and field.min() >= 0 and field.max() <= 1.00001
    save('materials.gz', (np.rint(field * 51) * 5).astype('u1'))


def surface_array():
    # Normal XY, roughness and height aligned with the four colour layers.
    # Re-centre each height distribution so tall features win locally only.
    layers = []
    for name in LAYERS:
        folder = ROOT / 'assets/terrain' / name
        normal = resample(Image.open(folder / 'normal.jpg').convert('RGB'), RELIEF)
        rough = resample(Image.open(folder / 'roughness.jpg').convert('L'), RELIEF)
        height = resample(Image.open(folder / 'height.jpg').convert('L'), RELIEF)
        height = np.clip(128 + (height - height.mean()) * 40 / max(1, height.std()), 0, 255)
        surface = np.dstack((normal[:, :, :2], rough, height))
        layers.append(np.flipud(surface).astype('u1'))
    save('ground-surface.gz', np.stack(layers))


if __name__ == '__main__':
    material_map()
    if place.COAST:  # the textures are shared by every place
        surface_array()
