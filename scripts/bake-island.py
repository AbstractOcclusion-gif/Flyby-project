#!/usr/bin/env python3
"""Relief of the island of Open Ocean, from the height map of the island demo of AbstractOcclusion's WebGpuWater.

  python3 -I scripts/bake-island.py "<.../IslandTerrainData 11.asset>" bench/demo-flyby/places/ocean

Its shores and basins are kept, drawn larger, and rivers then cut their valleys by the stream power law. Writes
island.gz: heights (int16, decimetres), then the slope, openness and cover of the ground (4 bytes), all SIZE x SIZE.
"""
import gzip
import heapq
import struct
import sys
from pathlib import Path

import numpy as np
from numba import njit
from scipy import ndimage

SIZE = 1024
SPAN = 18000.0  # m, side of the square
PEAK = 1920.0  # m
SHORE = 0.045  # share of the source's height where the sea stands
STEEPER = 1.35  # power on the heights: a cone rather than a table
SHELF = (900.0, 55.0)  # m out from the shore, and m deep there
DEEP = -4000.0  # m, past the shelf
CELL = SPAN / SIZE
STEPS, RISE, RIVERS, CREEP = 110, 7.0, 1.6e-2, 0.12  # steps, m a step at the top, and how hard water and soil work


def restore(path, n=1025):
    """The 16-bit heights. Git took the file for text and dropped each 0D before a 0A: put back where they join up."""
    data = path.read_bytes()
    data = data[data.index(struct.pack('<i', n * n)) + 4:]
    out, at, want, ahead = bytearray(), 0, 2 * n * n, 40

    def rough(part):
        v = np.frombuffer(part[: len(part) // 2 * 2], '<i2').astype(int)
        return np.abs(np.diff(v)).sum()

    while len(out) < want:
        j = data.index(b'\n', at)
        out += data[at:j]
        head = bytes(out[-5:] if len(out) & 1 else out[-4:])
        if rough(head + b'\r' + data[j:j + ahead]) < rough(head + data[j:j + ahead]):
            out += b'\r'
        out += b'\n'
        at = j + 1
    h = np.frombuffer(bytes(out[:want]), '<i2').reshape(n, n).astype('f8')
    middle = ndimage.median_filter(h, 7)  # a few samples stay wrong
    return np.where(np.abs(h - middle) > 500, middle, h)


def noise(rng, cells):
    grid = rng.standard_normal((cells, cells))
    return ndimage.zoom(grid, SIZE / cells, order=3, mode='grid-wrap', grid_mode=True)


@njit(cache=False)
def carve(h, sea, fixed, k, m, cell, fan):
    """One step of dh/dt = -k A^m S (implicit, after Braun and Willett).

    The order comes from a flood that rises from the sea (Barnes), so water caught in a pit spills over its lowest rim
    and every stream reaches the shore. fan: small random heights, or the valleys would all run along the grid."""
    n = h.shape[0]
    flat = h.reshape(-1)
    to = np.full(n * n, -1, np.int64)
    far = np.ones(n * n)
    area = np.full(n * n, cell * cell)
    seen = sea.copy()
    order = np.empty(n * n, np.int64)
    count = 0
    heap = [(0.0, 0)]
    heap.pop()
    for q in range(n * n):
        if sea[q]:
            i, j = q // n, q % n
            if 0 < i < n - 1 and 0 < j < n - 1 and not (sea[q - 1] and sea[q + 1] and sea[q - n] and sea[q + n]):
                heapq.heappush(heap, (0.0, q))
    while heap:
        level, q = heapq.heappop(heap)
        order[count] = q
        count += 1
        i, j = q // n, q % n
        for a in range(-1, 2):
            for b in range(-1, 2):
                r = (i + a) * n + j + b
                if (a or b) and 0 <= i + a < n and 0 <= j + b < n and not seen[r]:
                    seen[r] = True
                    to[r] = q
                    far[r] = cell * (1.4142135 if a and b else 1.0)
                    heapq.heappush(heap, (max(level + 1e-4, flat[r] + fan[r]), r))
    # The flood reaches a cell from its lowest side first, but the steepest way down makes straighter streams.
    for c in range(count):
        q = order[c]
        i, j = q // n, q % n
        if sea[q] or i in (0, n - 1) or j in (0, n - 1):
            continue
        best = 0.0
        for a in range(-1, 2):
            for b in range(-1, 2):
                if a or b:
                    r = (i + a) * n + j + b
                    d = cell * (1.4142135 if a and b else 1.0)
                    s = (flat[q] + fan[q] - flat[r] - fan[r]) / d
                    if s > best and flat[r] + fan[r] < flat[q] + fan[q]:
                        best, to[q], far[q] = s, r, d
    for c in range(count - 1, -1, -1):
        q = order[c]
        if to[q] >= 0:
            area[to[q]] += area[q]
    for c in range(count):
        q = order[c]
        if to[q] >= 0 and not fixed[q]:
            w = k * area[q] ** m / far[q]
            down = max(0.0, flat[to[q]])
            if down < flat[q]:
                flat[q] = (flat[q] + w * down) / (1 + w)
    return area


def main(source, folder):
    raw = restore(Path(source))
    h = ndimage.gaussian_filter(raw, 2.2)
    h = (h - np.percentile(raw, 3)) / (np.percentile(raw, 99.98) - np.percentile(raw, 3))
    grid = np.linspace(0, 1024, SIZE)
    h = ndimage.map_coordinates(h, np.meshgrid(grid, grid, indexing='ij'), order=3)
    edge = np.minimum.reduce([np.arange(SIZE)[:, None] + 0 * h, SIZE - 1 - np.arange(SIZE)[:, None] + 0 * h,
                              np.arange(SIZE)[None] + 0 * h, SIZE - 1 - np.arange(SIZE)[None] + 0 * h]) / SIZE
    h *= np.clip((edge - 0.012) / 0.05, 0, 1)
    slope = np.hypot(*np.gradient(ndimage.gaussian_filter(h, 1.5)))
    basins, count = ndimage.label((slope < 2e-5) & (h > 0.3))
    sizes = ndimage.sum(basins > 0, basins, range(1, count + 1))
    lake = np.isin(basins, 1 + np.flatnonzero(sizes > 500))
    rng = np.random.default_rng(7)
    rough = sum(noise(rng, c) * a for c, a in ((8, 1), (16, 0.55), (32, 0.34), (64, 0.2), (128, 0.12), (256, 0.07)))
    up = np.clip((h + 0.011 * rough - SHORE) / (1 - SHORE), 0, None)  # bays and points
    islands, _ = ndimage.label(up > 0)
    land = islands == np.bincount(islands[up > 0]).argmax()
    z = PEAK * up ** STEEPER
    z += land * ~lake * np.clip(z / 420, 0, 1) * rough * 85
    level = {i: np.median(z[basins == i]) for i in np.unique(basins[lake])}
    for i, y in level.items():
        z[basins == i] = y
    z = np.where(land, np.maximum(z, 1.5), 0)
    fixed = (~land | lake).ravel()
    sea = ~land.ravel()
    for step in range(STEPS):
        z += land * ~lake * RISE * (z / PEAK) ** 0.7  # the volcano goes on growing
        fan = (rng.random(z.size) * 3.0 * land.ravel())
        area = carve(z, sea, fixed, RIVERS, 0.45, CELL, fan)
        soft = ndimage.gaussian_filter(z, 1.0)  # soil creeps
        z = np.where(land & ~lake, z + CREEP * (soft - z), z)
    area = area.reshape(z.shape)
    z *= PEAK / z.max()
    out = ndimage.distance_transform_edt(~land) * CELL
    depth = -SHELF[1] * np.clip(out / SHELF[0], 0, 1) ** 0.8 * (1 + 0.25 * rough / 3)
    depth = np.where(out > SHELF[0], np.maximum(DEEP, -SHELF[1] - (out - SHELF[0]) * 0.9), depth)
    z = np.where(land, z, np.minimum(depth, -0.3))
    # Cliffs where the sea cuts into high ground.
    inland = ndimage.distance_transform_edt(land) * CELL
    z = np.where(land, z + 46 * np.clip(z / 90, 0, 1) * np.exp(-inland / 220) * np.clip(inland / 26, 0, 1), z)
    gz, gx = np.gradient(np.maximum(z, -2), CELL)
    sky = np.ones_like(z)
    for r in (3, 9, 27):
        sky -= np.clip((ndimage.gaussian_filter(np.maximum(z, 0), r) - np.maximum(z, 0)) / (r * CELL) * 1.5, 0, 0.3)
    wet = np.clip((np.log10(area) - 3.6) / 2.6, 0, 1)
    pack = lambda a: np.clip(a * 255 + 0.5, 0, 255).astype('u1')
    tilt = lambda g: pack(0.5 + 0.5 * np.sign(g) * np.sqrt(np.clip(np.abs(g) / 3, 0, 1)))  # finest for gentle slopes
    cover = np.where(lake, 1.0, wet * 0.9)
    maps = np.stack([tilt(gx), tilt(gz), pack(sky), pack(cover)], -1)
    body = np.round(np.clip(z, -3200, 3200) * 10).astype('<i2').tobytes() + maps.tobytes()
    path = Path(folder) / 'island.gz'
    path.write_bytes(gzip.compress(body, 9, mtime=0))
    print(f'{path}: {path.stat().st_size >> 10} KB, top {z.max():.0f} m, land {land.mean() * (SPAN / 1000) ** 2:.0f} km2, '
          f'lakes at {[round(float(y)) for y in level.values()]} m')
    np.save('/tmp/island.npy', z.astype('f4'))


main(*sys.argv[1:])
