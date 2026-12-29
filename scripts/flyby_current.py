"""Current and foam of the wide rivers (R2), for scripts/bake-flyby-streams.py.

A river is computed in its own coordinates: rows of metres downstream, columns across
its middle line. First that line moves to the middle of the channel seen by the LiDAR.
Then shallow water runs over the bed until it settles, and drifting particles carry the
foam of the fast places downstream. river-current.gz keeps one texel per metre of river:
speed along, speed across, foam, and depth, below zero on the bank. Rocks stand in the
bed before the water comes, so that it runs around them (R4).

The LiDAR sees the top of the water, so the depths and the discharge are assumed.
"""
import numpy as np
from numba import njit
from scipy.ndimage import gaussian_filter, median_filter

import flyby_streams as streams

SEED = 5
SIDE = 48  # columns, TEXELS across in stream-bed.js
STEP = .5  # m between two columns
ALONG = 1.0  # m between two rows
LAYER, OVERLAP = 960, 32  # m of river in one layer of the texture, and what it shares with its neighbours
TURNS, TURN = 256, 48.0  # a texel of rivers.gz counts turns of the flow phase in one byte
STUB = 40.0  # m, a shorter wide piece is a mouth and stays a small stream
# The channel in the ground.
LOOK = 10  # m searched each side of the surveyed line
FLOOD = .35  # m above the water that still counts as its channel
FAR = .03  # m of height that one metre of distance from the line is worth
EASE = 7  # stations over which the line and the width are eased
SHIFT = 7.0  # m, the most the line moves
HALF = (2.0, 8.0)  # m
# The assumed bed.
BANKS = .35  # depth gained per metre from the bank
DEEPEST = .85  # m
SHOALS = ((14, 5, .28), (5, 2, .1))  # m along, m across, share of the depth
RIM = .15  # m, the least height of a bank
# The rocks.
SPACED = 3.2  # m of river from one rock to the next
ROCK = (.5, 1.35)  # m of radius, the small ones more common
CROWDED = .28  # share of the half width that a rock may fill
WEIR, SILL = .16, 1.3  # fall over run that is a weir, and m between the rocks along it
PROUD = .25  # m of a rock above the water, for the current
# The water.
GRAVITY, ROUGH = 9.81, .04  # m/s2, Manning's n of a stony bed
SUPPLY = .32  # m2/s per metre of width
SECONDS = 200
STEADY = .8  # share of the old flow kept at a place, the rest comes from beside it: no ringing in fast water
THIN = .03  # m of water that no longer flows
# The foam.
WHITE = (.8, 1.7)  # Froude number over which water turns white
TROUBLED = .5  # foam per unit of speed lost over one metre
PARTICLES = 60  # per metre of river
DRIFT, TICK, LIFE = 60, .1, 4.5  # s of drift, s between two moves, s a fleck lasts
FULL = 97  # percentile of the foam that counts as white
SPEED, DEPTH = 4.0, (-.5, 1.5)  # range of the bytes: m/s, m


def chains(sections):
    """Wide sections in flowing order, one list per river."""
    left, found = [s for s in sections if s['wide']], []
    while left:
        reached = {s['last'] for s in left}
        s = next((s for s in left if s['first'] not in reached), left[0])
        chain = []
        while s:
            left = [o for o in left if o is not s]
            chain.append(s)
            # Where a river splits around an island, its long arm carries on.
            s = max((o for o in left if o['first'] == chain[-1]['last']), key=lambda o: len(o['line']), default=None)
        found.append(chain)
    return found


def frame(line):
    run = np.gradient(line, axis=0)
    return np.stack([-run[:, 1], run[:, 0]], axis=1) / np.maximum(np.hypot(*run.T), 1e-6)[:, None]


def eased(x, size=EASE):
    x = median_filter(x, size, mode='nearest')
    return np.convolve(np.pad(x, size // 2, mode='edge'), np.ones(size) / size, mode='valid')


def centre(river, fine):
    """Moves a chain to the middle of its channel. river: its sections. fine(x, z): LiDAR ground or NaN."""
    lines = [streams.along(s['line'], *streams.stations_of(s['line'])) for s in river]
    counts = [len(l) - 1 for l in lines]
    line = np.concatenate([l[:-1] for l in lines] + [lines[-1][-1:]])
    halves = np.concatenate([np.full(n, s['half']) for n, s in zip(counts, river)] + [[river[-1]['half']]])
    offsets = np.arange(-LOOK, LOOK + STEP / 2, STEP)
    across = frame(line)
    ground = np.array([[fine(*(p + n * d)) for d in offsets] for p, n in zip(line, across)])
    seen = ~np.isnan(ground).any(axis=1)
    middle, half = np.zeros(len(line)), halves.copy()
    for k in np.nonzero(seen)[0]:
        level = np.convolve(np.pad(ground[k], 2, mode='edge'), np.ones(5) / 5, mode='valid')
        low = int(np.argmin(level + FAR * np.abs(offsets)))
        channel = ground[k] < level[low] + FLOOD
        a = b = low
        while a > 0 and channel[a - 1]:
            a -= 1
        while b < len(offsets) - 1 and channel[b + 1]:
            b += 1
        middle[k], half[k] = (offsets[a] + offsets[b]) / 2, (offsets[b] - offsets[a]) / 2
    middle = np.clip(eased(middle), -SHIFT, SHIFT)
    half = np.clip(eased(half), *HALF)
    line = line + across * middle[:, None]
    line = np.stack([np.convolve(np.pad(line[:, k], 1, mode='edge'), np.ones(3) / 3, mode='valid') for k in (0, 1)], axis=1)
    start = 0
    for s, n in zip(river, counts):
        s['line'], s['halves'] = line[start:start + n + 1], half[start:start + n + 1]
        s['half'] = float(np.median(s['halves']))
        start += n
    return np.abs(middle[seen])


def join(sections, moved):
    """Ends of small streams follow the river they run into. moved: old node to new point."""
    for s in sections:
        if not s['wide']:
            for end, k in (('first', 0), ('last', -1)):
                if s[end] in moved:
                    s['line'][k] = moved[s[end]]


def prepare(sections, fine, brook):
    """Before the field and the levels are made. Gives each wide section its place in the texture, `station`.
    brook: half width of a small stream."""
    reached = {s['last'] for s in sections if s['wide']}
    for s in sections:
        if s['wide'] and s['first'] not in reached and np.hypot(*np.diff(s['line'], axis=0).T).sum() < STUB:
            s.update(wide=False, half=brook)
    rivers, at, shifts = chains(sections), 0.0, []
    for river in rivers:
        ends = [river[0]['first']] + [s['last'] for s in river]
        shifts.append(centre(river, fine))
        join(sections, dict(zip(ends, [river[0]['line'][0]] + [s['line'][-1] for s in river])))
        for s in river:
            s['station'] = at
            at += float(np.hypot(*np.diff(s['line'], axis=0).T).sum())
        at = (np.floor(at / TURN) + 2) * TURN
    if at > TURNS * TURN:
        raise ValueError(f'{at:.0f} m of river, more than a texel can count')
    print(f'{at:.0f} m of river, line moved', np.percentile(np.concatenate(shifts), [50, 90]).round(1), 'm')
    return rivers


@njit(cache=True, fastmath=True)
def settle(bed, h, supply, seconds):
    rows, cols = h.shape
    u, v = np.zeros((rows + 1, cols)), np.zeros((rows, cols + 1))
    passed = 0.
    inlet = (h[0] > THIN).sum()
    while passed < seconds:
        dt = min(.08, .3 * STEP / np.sqrt(GRAVITY * max(h.max(), .1)))
        for way in range(2):
            q, dx, dj, di = (u, ALONG, 1, 0) if way == 0 else (v, STEP, 0, 1)
            for j in range(dj, rows):
                for i in range(di, cols):
                    a, b = bed[j - dj, i - di] + h[j - dj, i - di], bed[j, i] + h[j, i]
                    deep = max(a, b) - max(bed[j - dj, i - di], bed[j, i])
                    if deep < THIN / 3:
                        q[j, i] = 0.
                        continue
                    old = q[j, i]
                    before = q[max(j - dj, 0), max(i - di, 0)]
                    after = q[j + dj, i + di]
                    calm = STEADY * old + (1 - STEADY) / 2 * (before + after)
                    new = (calm - GRAVITY * deep * dt * (b - a) / dx) / (1 + GRAVITY * dt * ROUGH**2 * abs(old) / deep**(7 / 3))
                    most = 1.6 * deep * np.sqrt(GRAVITY * deep)
                    q[j, i] = max(-most, min(most, new))
        for i in range(cols):  # what comes in at the top runs out at the bottom
            u[0, i] = supply / (inlet * STEP) if h[0, i] > THIN else 0.
            u[rows, i] = max(0., u[rows - 1, i])
        for j in range(rows):
            for i in range(cols):
                out = (max(u[j + 1, i], 0.) + max(-u[j, i], 0.)) / ALONG + (max(v[j, i + 1], 0.) + max(-v[j, i], 0.)) / STEP
                if out * dt > h[j, i]:
                    k = h[j, i] / (out * dt)
                    if u[j + 1, i] > 0:
                        u[j + 1, i] *= k
                    if u[j, i] < 0:
                        u[j, i] *= k
                    if v[j, i + 1] > 0:
                        v[j, i + 1] *= k
                    if v[j, i] < 0:
                        v[j, i] *= k
        for j in range(rows):
            for i in range(cols):
                h[j, i] = max(0., h[j, i] + dt * ((u[j, i] - u[j + 1, i]) / ALONG + (v[j, i] - v[j, i + 1]) / STEP))
        passed += dt
    along, across = np.zeros((rows, cols)), np.zeros((rows, cols))
    for j in range(rows):
        for i in range(cols):
            if h[j, i] > THIN:
                along[j, i] = (u[j, i] + u[j + 1, i]) / 2 / h[j, i]
                across[j, i] = (v[j, i] + v[j, i + 1]) / 2 / h[j, i]
    return along, across


@njit(cache=True)
def carry(along, across, wet, source, seed):
    """Foam left by particles that drift with the water. Each keeps the whitest foam it met, fading."""
    np.random.seed(seed)
    rows, cols = wet.shape
    left = np.zeros((rows, cols))
    ticks = int(DRIFT / TICK)
    for _ in range(PARTICLES * rows):
        y, x, foam = np.random.random() * rows, np.random.random() * cols, 0.
        for _ in range(ticks):
            j, i = int(y), int(x)
            if j < 0 or i < 0 or j >= rows or i >= cols or not wet[j, i]:
                break
            foam = max(foam * (1 - TICK / LIFE), source[j, i])
            left[j, i] += foam
            y += along[j, i] * TICK / ALONG
            x += across[j, i] * TICK / STEP
    return left


def scatter(rng, level, half):
    """Rocks of a river as row, metres to the left, radius. More of them stand where it falls."""
    rocks = []

    def add(row, side):
        size = ROCK[0] + (ROCK[1] - ROCK[0]) * rng.random() ** 2
        size = min(size, max(ROCK[0], CROWDED * half[int(row)]))
        if all((row - r) ** 2 + (side - d) ** 2 > (size + other + .3) ** 2 for r, d, other in rocks[-12:]):
            rocks.append((row, side, size))

    row = 4.0
    while row < len(level) - 4:
        add(row, rng.uniform(-1, 1) * half[int(row)])
        row += SPACED * rng.exponential()
    drop = (level[:-2] - level[2:]) / (2 * ALONG)
    for k in np.nonzero((drop > WEIR) & (drop >= np.roll(drop, 1)) & (drop > np.roll(drop, -1)))[0]:
        for side in np.arange(-half[k], half[k], SILL):
            if rng.random() < .6 and 4 < k < len(level) - 4:
                rocks = [r for r in rocks if np.hypot(r[0] - k, r[1] - side) > 1.6] + [(k + rng.uniform(-.4, 1.2), side, rng.uniform(.5, .8))]
    return rocks


def run(rivers, ground):
    """The texture, once every section has its `profile` (flyby_streams.pack), and the rocks: x, z, radius."""
    rng = np.random.default_rng(SEED)
    layers = 1 + max(int(s['station'] + np.hypot(*np.diff(s['line'], axis=0).T).sum()) for r in rivers for s in r) // LAYER
    total = layers * LAYER + OVERLAP
    sheet = np.zeros((total + OVERLAP, SIDE, 4))
    sheet[..., 3] = DEPTH[0]
    placed = []
    offsets = (np.arange(SIDE) + .5 - SIDE / 2) * STEP
    for river in rivers:
        rows = []
        first = river[0]['station']
        length = river[-1]['station'] - first + np.hypot(*np.diff(river[-1]['line'], axis=0).T).sum()
        stations = first + np.arange(ALONG / 2, length, ALONG)
        for s in river:
            lengths, _ = streams.stations_of(s['line'])
            here = stations[(stations >= s['station']) & (stations < s['station'] + lengths[-1])] - s['station']
            points = streams.along(s['line'], lengths, here)
            normals = np.stack([np.interp(here, lengths, n) for n in frame(s['line']).T], axis=1)
            level, half = np.interp(here, *s['profile']), np.interp(here, lengths, s['halves'])
            for p, n, y, w in zip(points, normals, level, half):
                rows.append((y, w, [ground(*(p + n * d)) for d in offsets], p, n))
        level, half = np.array([r[0] for r in rows]), np.array([r[1] for r in rows])
        land = np.array([r[2] for r in rows]) - level[:, None]
        inside = half[:, None] - np.abs(offsets)[None]
        # The channel holds the water even where false ground lies in it.
        land = np.where(inside > 0, np.minimum(land, RIM * (1 - np.clip(inside, 0, 1))), np.maximum(land, RIM))
        land = gaussian_filter(land, (2, .6))
        depth = np.clip(BANKS * inside + .1, 0, DEEPEST)
        for run_m, side_m, share in SHOALS:
            bumps = gaussian_filter(rng.standard_normal(land.shape), (run_m / ALONG / 2.5, side_m / STEP / 2.5))
            depth *= 1 + share * bumps / bumps.std()
        bed = level[:, None] + np.where(inside > 0, np.minimum(land, 0) - depth, land)
        rocks, standing = scatter(rng, level, half), np.zeros(bed.shape, dtype=bool)
        for row, side, size in rocks:
            j = np.arange(max(0, int(row - size - 1)), min(len(bed), int(row + size + 2)))
            near = np.hypot((j[:, None] + .5 - row) * ALONG, offsets[None] - side) < size
            standing[j] |= near & (inside[j] > 0)
            at, across = rows[int(row)][3:]
            placed.append([round(float(v), 2) for v in (*(at + across * side), size)])
        floor, bed = bed, np.where(standing, level[:, None] + PROUD, bed)
        h = np.where((inside > 0) & ~standing, depth * .8, 0.)
        supply = SUPPLY * 2 * float(np.median(half))
        along, across = settle(bed, h, supply, SECONDS)
        speed, wet = np.hypot(along, across), h > THIN
        froude = speed / np.sqrt(GRAVITY * np.maximum(h, THIN))
        lost = np.maximum(0, speed - np.roll(speed, -1, axis=0))
        source = np.clip((froude - WHITE[0]) / (WHITE[1] - WHITE[0]), 0, 1) + TROUBLED * np.clip(lost, 0, 1)
        foam = carry(along, across, wet, np.clip(source, 0, 1), SEED)
        foam = gaussian_filter(foam, (.7, .5)) / PARTICLES
        foam = np.clip(foam / max(1e-6, np.percentile(foam[wet], FULL)), 0, 1)
        k = np.round(stations - ALONG / 2).astype(int) + OVERLAP
        surface = h + bed
        # Beyond the water: how far the ground stands above the nearest water of its row.
        top = np.where(wet, surface, np.nan)
        rim = np.nan_to_num(np.nanmedian(np.where(wet.any(1)[:, None], top, 0), axis=1))
        # The bed runs on under a rock, which the page draws as a rock.
        sheet[k] = np.dstack([along, across, foam, np.where(wet, h, rim[:, None] - floor)])
        print(f'  river of {length:.0f} m, {2 * np.median(half):.0f} m wide, {supply:.1f} m3/s: speed',
              np.percentile(speed[wet], [50, 95]).round(2), 'm/s, depth', np.percentile(h[wet], [50, 95]).round(2),
              f'm, foam on {100 * (foam[wet] > .3).mean():.0f}%, {len(rocks)} rocks, wet {100 * (wet & (inside > 0)).sum() / (inside > 0).sum():.0f}% of the channel')
    low = np.array([-SPEED, -SPEED, 0, DEPTH[0]])
    high = np.array([SPEED, SPEED, 1, DEPTH[1]])
    texels = np.round(np.clip((sheet - low) / (high - low), 0, 1) * 255).astype('u1')
    return np.stack([texels[n * LAYER:(n + 1) * LAYER + 2 * OVERLAP] for n in range(layers)]).tobytes(), placed
