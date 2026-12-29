"""Water level along every stream, for scripts/bake-flyby-networks.py.

The LiDAR ground under trees has false bumps, so a stream drawn on it would climb
and lean. Here each one only runs down, and streams that meet share a level.
Where it is too steep to run, it falls in steps with nearly level pools between.
"""
from collections import defaultdict

import numpy as np
from scipy.ndimage import median_filter

STATION = 4.0  # m between two measured levels
CUT = .7  # share of a false bump that is dug away. The rest is filled behind it.
SMOOTH = 3  # stations averaged
MOVED = (-2.5, 1.0)  # m, how far the ground may be dug or filled. Beyond it, survey and map disagree.
AROUND = 9  # stations in the median ground that this is counted from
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


def measure(line, half, wide, ground):
    """Ground level of the channel at each station."""
    lengths, s = stations_of(line)
    points = along(line, lengths, s)
    run = np.gradient(points, axis=0)
    across = np.stack([-run[:, 1], run[:, 0]], axis=1) / np.maximum(np.hypot(*run.T), 1e-6)[:, None]
    reach = half * WIDE[0] if wide else NARROW
    offsets = np.linspace(-reach, reach, 2 * int(np.ceil(reach)) + 1)
    levels = np.array([[ground(*(p + n * d)) for d in offsets] for p, n in zip(points, across)])
    return s, np.percentile(levels, WIDE[1], axis=1) if wide else levels.min(axis=1)


def downhill(sections):
    """Give every section `level`: its stations' heights, never rising towards the mouth."""
    into, out = defaultdict(list), defaultdict(list)
    for k, s in enumerate(sections):
        out[s['first']].append(k)
        into[s['last']].append(k)
    # Sources first. What a loop leaves over is taken in the order of the survey.
    waiting = {n: len(into[n]) for n in {*into, *out}}
    ready, order, done = [n for n, count in waiting.items() if not count], [], set()
    while len(done) < len(sections):
        if not ready:
            ready = [next(s['first'] for k, s in enumerate(sections) if k not in done)]
        for k in out[ready.pop()]:
            if k in done:
                continue
            done.add(k)
            order.append(k)
            end = sections[k]['last']
            waiting[end] -= 1
            if waiting[end] == 0:
                ready.append(end)
    low, high = {}, {}
    for k in order:
        s = sections[k]
        s['low'] = np.minimum.accumulate(np.minimum(s['ground'], low.get(s['first'], np.inf)))
        low[s['last']] = min(low.get(s['last'], np.inf), s['low'][-1])
    for k in reversed(order):
        s = sections[k]
        s['high'] = np.maximum.accumulate(np.maximum(s['ground'], high.get(s['last'], -np.inf))[::-1])[::-1]
        high[s['first']] = max(high.get(s['first'], -np.inf), s['high'][0])
    for s in sections:
        level = CUT * s['low'] + (1 - CUT) * s['high']
        if not s.get('wide'):  # a river keeps its weirs sharp
            level = np.convolve(np.pad(level, SMOOTH // 2, mode='edge'), np.ones(SMOOTH) / SMOOTH, mode='valid')
        ends = [CUT * low.get(s[e], v) + (1 - CUT) * high.get(s[e], v) for e, v in (('first', level[0]), ('last', level[-1]))]
        level[0], level[-1] = ends
        level = np.minimum.accumulate(np.maximum(level, ends[1]))
        usual = median_filter(s['ground'], AROUND, mode='nearest')
        s['level'] = np.clip(level, usual + MOVED[0], usual + MOVED[1])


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


def pack(sections, ground):
    """The pieces of every stream as 16-bit numbers, RECORD to each."""
    for s in sections:
        s['stations'], s['ground'] = measure(s['line'], s['half'], s['wide'], ground)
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
    climbs = np.concatenate([np.diff(s['level']) > .05 for s in sections]).mean()
    print(len(rows), 'pieces of stream,', falls, 'falls, ground moved', np.percentile(moved, [1, 50, 99]).round(1), 'm,',
          f'still climbing {100 * climbs:.1f}%')
    return rows.astype('<i2').tobytes()


if __name__ == '__main__':  # self-check
    s = np.arange(0, 41, STATION)
    for slope in (.03, .15, .6):
        at, y = stepped(s, 100 - slope * s)
        assert (np.diff(y) <= 0).all() and (np.diff(at) > 0).all() and (y <= 100 - slope * at + 1e-6).all()
        assert (len(at) > len(s)) == (slope > STEEP)
    join = [dict(first=0, last=1, ground=np.array([9., 11, 7])), dict(first=2, last=1, ground=np.array([8., 6, 6.5])),
            dict(first=1, last=3, ground=np.array([7., 5, 6, 4]))]
    downhill(join)
    assert all((np.diff(j['level']) <= 1e-9).all() for j in join)
    assert join[0]['level'][-1] == join[1]['level'][-1] == join[2]['level'][0]
    print('ok')
