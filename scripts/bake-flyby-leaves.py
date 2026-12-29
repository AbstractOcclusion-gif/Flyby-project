"""Bake the leaves of the garden hedges: a tile for their faces and four tufts for their edges.

Run in the repository with numpy and Pillow. Both WebP hold, per texel, the light
of a leaf (R) and the slope of its surface (G across, B up, .5 is flat).
"""
from pathlib import Path

import numpy as np
from PIL import Image

ASSETS = Path(__file__).resolve().parents[1] / 'bench/demo-flyby/assets'
SEED = 5
SIDE = 512  # px
TILE = 1.0  # m, HEDGE.tile in garden-hedges.js
LEAF = (.024, .042)  # m, half length
NARROW = (.42, .6)  # width over length
LAYERS = 5  # from the dark inside to the lit outside
PER_LAYER = 900
DEPTH = (.2, 1.)  # light of the deepest and of the outermost layer
TILT = .75  # steepest slope of a leaf
TUFTS, LEAVES = 2, 64  # tufts per side, leaves in each
QUALITY = 90


def leaf(canvas, cover, x, y, half, narrow, turn, light, tilt, wrap):
    """One pointed oval with a midrib, drawn over what is there."""
    side = canvas.shape[0]
    r = int(np.ceil(half)) + 1
    ys, xs = np.mgrid[int(y) - r:int(y) + r + 1, int(x) - r:int(x) + r + 1]
    dx, dy = xs - x, ys - y
    c, s = np.cos(turn), np.sin(turn)
    a, b = (dx * c + dy * s) / half, (dy * c - dx * s) / (half * narrow)
    inside = np.abs(b) < 1 - a * a
    if wrap:
        ys, xs = ys % side, xs % side
    else:
        inside &= (xs >= 0) & (ys >= 0) & (xs < side) & (ys < side)
    ys, xs, a, b = (v[inside] for v in (ys, xs, a, b))
    fold = .22 * np.sign(b) * (1 - np.abs(b))
    shade = light * (.9 + .14 * a - .1 * (np.abs(b) < .12))
    across, up = tilt[0] + fold * -s, tilt[1] - fold * c
    canvas[ys, xs] = np.stack([shade, .5 + .5 * across, .5 + .5 * up], -1)
    cover[ys, xs] = 1


def lean(rng):
    turn, steep = rng.uniform(0, 2 * np.pi), TILT * np.sqrt(rng.uniform())
    return steep * np.cos(turn), steep * np.sin(turn)


def main():
    rng = np.random.default_rng(SEED)
    metre = SIDE / TILE
    tile, cover = np.zeros((SIDE, SIDE, 3)), np.zeros((SIDE, SIDE))
    tile[:] = (.1, .5, .5)
    for layer in range(LAYERS):
        light = np.interp(layer / (LAYERS - 1), (0, 1), DEPTH)
        for _ in range(PER_LAYER):
            leaf(tile, cover, *rng.uniform(0, SIDE, 2), rng.uniform(*LEAF) * metre, rng.uniform(*NARROW),
                 rng.uniform(0, 2 * np.pi), light * rng.uniform(.8, 1.1), lean(rng), True)
    save(tile, None, 'hedge-leaves.webp')
    atlas, cover = np.zeros((SIDE, SIDE, 3)), np.zeros((SIDE, SIDE))
    atlas[:] = (.45, .5, .5)
    cell = SIDE // TUFTS
    for k in range(TUFTS * TUFTS):
        part, mask = atlas[k // TUFTS * cell:][:cell, k % TUFTS * cell:][:, :cell], cover[k // TUFTS * cell:][:cell, k % TUFTS * cell:][:, :cell]
        for i in range(LEAVES):
            reach, turn = .36 * cell * np.sqrt(rng.uniform()), rng.uniform(0, 2 * np.pi)
            leaf(part, mask, cell / 2 + reach * np.cos(turn), cell / 2 + reach * np.sin(turn), rng.uniform(.09, .13) * cell,
                 rng.uniform(*NARROW), turn + rng.normal(0, .7), .5 + .5 * i / LEAVES, lean(rng), False)
    save(atlas, cover, 'hedge-tufts.webp')


def save(rgb, alpha, name):
    pixels = np.round(255 * np.clip(rgb, 0, 1)).astype('u1')
    if alpha is not None:
        pixels = np.dstack([pixels, np.round(255 * alpha).astype('u1')])
    Image.fromarray(pixels).save(ASSETS / name, quality=QUALITY, method=6, exact=True)
    print(name, (ASSETS / name).stat().st_size)


if __name__ == '__main__':
    main()
