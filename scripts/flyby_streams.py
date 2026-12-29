"""Water level along every stream, for scripts/bake-flyby-streams.py.

The ground has false bumps under trees and real ones under roads, so a stream drawn on
it would climb. Here each one only runs down: it cuts through a rise and stands in a
basin before it. Streams that meet share a level.
Where it is too steep to run, it falls in steps with nearly level pools between.
"""
import numpy as np

STATION = 4.0  # m between two measured levels
LEVEL = 25  # percentile of the ground kept where it climbs: more is dug through a bump than is filled before it
SMOOTH = 3  # stations averaged
NARROW = 1.0  # m each side of a brook in which its lowest ground counts
WIDE = (.7, 25)  # share of a river's half width, and the percentile of the ground there
STEEP = .08  # fall over run from which a stream falls in steps
POOL = .02  # fall over run of a pool
STEP = .5  # m, the height a step aims at
SPACING = (4.0, 8.0)  # m from one step to the next
FALL = 1.0  # m of stream taken by one fall, within a cell of the ground drawn nearby
UNITS = (4, 32)  # per metre, of the positions and of the levels
RECORD = 7  # numbers per piece: both ends, their levels, half width


def stations_of(line):
    lengths = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
    return lengths, np.linspace(0, lengths[-1], max(2, int(lengths[-1] / STATION) + 1))


def along(line, lengths, s):
    return np.stack([np.interp(s, lengths, line[:, k]) for k in (0, 1)], axis=1)


def spots(line, half, wide):
    """Stations of a line, and the points across it whose ground counts."""
    lengths, s = stations_of(line)
    points = along(line, lengths, s)
    run = np.gradient(points, axis=0)
    across = np.stack([-run[:, 1], run[:, 0]], axis=1) / np.maximum(np.hypot(*run.T), 1e-6)[:, None]
    reach = half * WIDE[0] if wide else NARROW
    offsets = np.linspace(-reach, reach, 2 * int(np.ceil(reach)) + 1)
    return s, points[:, None] + across[:, None] * offsets[None, :, None]


def descent(ground):
    """The nearest levels that never rise. Where the ground climbs they are flat: a basin."""
    pools = []
    for y in ground:
        pools.append([[y], y])
        while len(pools) > 1 and pools[-1][1] >= pools[-2][1]:
            last = pools.pop()
            pools[-1][0] += last[0]
            pools[-1][1] = np.percentile(pools[-1][0], LEVEL)
    return np.concatenate([np.full(len(heights), level) for heights, level in pools])


def stems(sections):
    """Lists of sections that run on into one another, each list before those that join it."""
    ahead = {}
    for s in sections:
        ahead.setdefault(s['first'], []).append(s)
    onward = {id(s): max((o for o in ahead.get(s['last'], []) if o is not s), key=lambda o: (o['wide'], len(o['ground'])), default=None)
              for s in sections}
    behind = {}
    for s in sections:
        if onward[id(s)]:
            behind.setdefault(id(onward[id(s)]), []).append(s)
    # Water from above: the wider and longer branch is the stream, the other one joins it.
    reach = {}

    def upstream(s, seen=()):
        if id(s) not in reach:
            reach[id(s)] = len(s['ground']) + max((upstream(b, (*seen, id(s))) for b in behind.get(id(s), []) if id(b) not in seen), default=0)
        return reach[id(s)]

    left = {id(s): s for s in sections}
    waiting = [s for s in sections if not onward[id(s)]]
    found = []
    while left:
        s = waiting.pop(0) if waiting else next(iter(left.values()))
        if id(s) not in left:
            continue
        stem = []
        while s:
            del left[id(s)]
            stem.insert(0, s)
            branches = sorted((b for b in behind.get(id(s), []) if id(b) in left), key=lambda b: (b['wide'], upstream(b)))
            s = branches.pop() if branches else None
            waiting += branches
        found.append(stem)
    return found


def downhill(sections):
    """Give every section `level`: its stations' heights, never rising towards the mouth."""
    nodes = {}
    for stem in stems(sections):
        ground = np.concatenate([s['ground'][:-1] for s in stem] + [stem[-1]['ground'][-1:]])
        level = descent(ground)
        level = np.convolve(np.pad(level, SMOOTH // 2, mode='edge'), np.ones(SMOOTH) / SMOOTH, mode='valid')
        # It leaves the stream it comes from, and ends at the level of the one it joins.
        level = np.minimum(level, nodes.get(stem[0]['first'], np.inf))
        mouth = nodes.get(stem[-1]['last'])
        if mouth is not None:
            level = np.maximum(level, min(mouth, level[0]))
            level[-1] = min(mouth, level[-1])
        start = 0
        for s in stem:
            end = start + len(s['ground'])
            s['level'] = level[start:end]
            start = end - 1
            nodes.setdefault(s['first'], s['level'][0])
            nodes.setdefault(s['last'], s['level'][-1])


def stepped(s, level):
    """Stations and levels of the water, cut into falls and pools where it is steep. Never above `level`."""
    at, heights = [s[0]], [level[0]]
    while at[-1] < s[-1] - 1e-6:
        here, y = at[-1], heights[-1]
        slope = (y - np.interp(min(here + STATION, s[-1]), s, level)) / STATION
        reach = np.clip(STEP / slope, *SPACING) if slope > STEEP else STATION
        there = here + reach if here + reach < s[-1] - FALL else s[-1]
        end = np.interp(there, s, level)
        run = there - here - FALL
        # The fall comes first, so that a pool is dug into the slope and never dammed above it.
        if slope > STEEP and run > FALL and end + POOL * run < y:
            at.append(here + FALL)
            heights.append(end + POOL * run)
        at.append(there)
        heights.append(end)
    return np.array(at), np.array(heights)


def pack(sections, ground, drawn):
    """The pieces of every stream as 16-bit numbers, RECORD to each.
    ground(x, z): the LiDAR. drawn(points): the finished ground of the page, which small streams are cut into."""
    small, asked = [], []
    for s in sections:
        s['stations'], points = spots(s['line'], s['half'], s['wide'])
        if s['wide']:
            s['ground'] = np.percentile([[ground(*p) for p in row] for row in points], WIDE[1], axis=1)
        else:
            small.append((s, points.shape[:2]))
            asked.append(points.reshape(-1, 2))
    heights, start = drawn(np.concatenate(asked)), 0
    for s, shape in small:
        end = start + shape[0] * shape[1]
        s['ground'] = heights[start:end].reshape(shape).min(axis=1)
        start = end
    downhill(sections)
    rows, falls = [], 0
    for s in sections:
        lengths, _ = stations_of(s['line'])
        at, heights = s['profile'] = stepped(s['stations'], s['level'])
        falls += int((-np.diff(heights) / np.diff(at) > 2 * STEEP).sum())
        stops = np.unique(np.concatenate([lengths, at]))
        points, levels = along(s['line'], lengths, stops), np.interp(stops, at, heights)
        halves = np.interp(stops, lengths, s['halves']) if s['wide'] else np.full(len(stops), s['half'])
        for k in range(len(stops) - 1):
            rows.append([*points[k] * UNITS[0], *points[k + 1] * UNITS[0], levels[k] * UNITS[1], levels[k + 1] * UNITS[1],
                         halves[k] * UNITS[0]])
    rows = np.round(rows)
    if np.abs(rows).max() >= 2**15:
        raise ValueError('A stream lies too far or too high for 16 bits')
    moved = np.concatenate([s['level'] - s['ground'] for s in sections])
    assert all((np.diff(s['level']) <= 1e-9).all() for s in sections)
    print(len(rows), 'pieces of stream,', falls, 'falls, ground moved', np.percentile(moved, [1, 50, 99]).round(1), 'm')
    return rows.astype('<i2').tobytes()


if __name__ == '__main__':  # self-check
    s = np.arange(0, 41, STATION)
    for slope in (.03, .15, .6):
        at, y = stepped(s, 100 - slope * s)
        assert (np.diff(y) <= 0).all() and (np.diff(at) > 0).all() and (y <= 100 - slope * at + 1e-6).all()
        assert (len(at) > len(s)) == (slope > STEEP)
    assert list(descent([5., 3, 4, 4, 2])) == [5, *[descent([3., 4, 4])[0]] * 3, 2]
    joined = [dict(first=0, last=1, wide=False, ground=np.array([9., 11, 7])), dict(first=2, last=1, wide=False, ground=np.array([8., 6])),
              dict(first=1, last=3, wide=False, ground=np.array([7., 5, 6, 4]))]
    downhill(joined)
    assert all((np.diff(j['level']) <= 1e-9).all() for j in joined)
    assert joined[0]['level'][-1] == joined[1]['level'][-1] == joined[2]['level'][0]
    print('ok')
