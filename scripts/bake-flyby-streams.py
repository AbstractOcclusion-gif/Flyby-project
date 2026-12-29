"""Bake the streams, rivers and ponds of an inland place from IGN BD TOPO and LiDAR.

Run in the cache of bake-place.sh, after the roads and the fine relief: a stream is
carved last, into the ground that the page draws. Ships rivers.gz, a segment field like
networks.gz, stream-beds.gz with the level of the water (flyby_streams.py),
river-current.gz with the flow of the wide ones (flyby_current.py), and the kinds of
water and the rocks in networks.json.
"""
import gzip
import importlib
import json
import os
import subprocess
from pathlib import Path

import numpy as np

import flyby_current
import flyby_place as place
import flyby_streams

networks = importlib.import_module('bake-flyby-networks')
from_survey, lines, level_of, spaced = networks.layer, networks.lines, networks.level_of, networks.spaced
ASSETS, ORIGIN_X, ORIGIN_Y = networks.ASSETS, networks.ORIGIN_X, networks.ORIGIN_Y
WALL_POINT_GAP, STATION, SETTLE, BAY = networks.WALL_POINT_GAP, networks.STATION, networks.SETTLE, networks.BAY
ROOT = Path(__file__).resolve().parents[1]

# Streams. IGN draws the banks of a river from about 5 m wide. The rest only has a class.
STREAM_HALF = 1.0  # m, middle of the class from 0 to 5 m, narrowed as most are brooks
RIVER_HALF = (2.0, 8.0)  # m, limits of a width measured between the banks
WIDE = 'Entre 5 et 15 m'
FLOW_PERIOD = 48.0  # m of channel in one turn of the flow phase, PHASE_METRES in freshwater.js
CHANNEL = 5  # m searched on either side for that bottom


def drawn(points):
    """Height of the ground the page draws at these points: relief, with the roads already graded."""
    asked, told = Path('drawn-points.f64'), Path('drawn-heights.f64')
    np.asarray(points, dtype='<f8').tofile(asked)
    subprocess.run(['node', '--import', './tests/place-hook.mjs', 'scripts/drawn-ground.mjs', asked.resolve(), told.resolve()],
                   cwd=ROOT, env={**os.environ, 'PLACE': place.ID}, check=True)
    return np.fromfile(told, dtype='<f8')


def settle(line, ground):
    """Move a mapped brook sideways to the bottom of its channel. Its ends stay joined."""
    lengths = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
    stations = np.linspace(0, lengths[-1], max(2, int(lengths[-1] / STATION) + 1))
    line = np.stack([np.interp(stations, lengths, line[:, k]) for k in (0, 1)], axis=1)
    along = np.gradient(line, axis=0)
    across = np.stack([-along[:, 1], along[:, 0]], axis=1) / np.maximum(np.hypot(*along.T), 1e-6)[:, None]
    steps = np.arange(-CHANNEL, CHANNEL + 1)
    heights = np.array([[ground.at(*(p + n * s)) for s in steps] for p, n in zip(line, across)])
    if np.isnan(heights).any():
        return line
    shift = steps[np.argmin(heights + 0.01 * np.abs(steps), axis=1)].astype(float)
    shift = np.convolve(np.pad(shift, SETTLE // 2, mode='edge'), np.ones(SETTLE) / SETTLE, mode='valid')
    shift[[0, -1]] = 0
    return line + across * shift[:, None]


def rivers():
    from shapely.geometry import Point, Polygon
    field, ground = networks.Field(FLOW_PERIOD), networks.Ground()
    ponds, beds = [], []
    for feature in from_survey('surface_hydrographique'):
        p = feature['properties']
        for part in feature['geometry']['coordinates']:
            ring = np.array([[c[0] - ORIGIN_X, ORIGIN_Y - c[1]] for c in part[0][:-1]])
            if p['nature'] == 'Ecoulement naturel':
                beds.append(Polygon(ring))
            else:
                ponds.append((np.array(spaced(ring, WALL_POINT_GAP)), p['persistance'] == 'Permanent'))
    sections = []
    for feature in from_survey('troncon_hydrographique'):
        p = feature['properties']
        if level_of(p) != 0 or p['nature'] == 'Retenue':
            continue  # in a pipe, on a bridge, or the axis of a pond
        for line in lines(feature):
            line = line[:, :2]
            wide = p['classe_de_largeur'] == WIDE
            first, last = (tuple(np.round(line[k], 1)) for k in (0, -1))
            sections.append(dict(line=line if wide else settle(line, ground), wide=wide, first=first, last=last,
                                 wet=p['persistance'] == 'Permanent'))
    for s in sections:
        s['half'] = STREAM_HALF
        if s['wide']:
            middles = [Point(p) for p in (s['line'][:-1] + s['line'][1:]) / 2]
            banks = [max((bed.exterior.distance(m) for bed in beds if bed.contains(m)), default=0) for m in middles]
            s['half'] = float(np.clip(np.median(banks), *RIVER_HALF))
    channels = flyby_current.prepare(sections, ground.at, STREAM_HALF)
    # The flow phase counts back from the mouth, so that it runs on through every junction.
    # A wide river counts its own metres instead, from its place in the texture of the current.
    onward = {s['first']: s for s in sections}
    for s in sections:
        s['length'] = float(np.hypot(*np.diff(s['line'], axis=0).T).sum())

    def to_mouth(s):
        total, seen = 0.0, set()
        while s and s['first'] not in seen:
            seen.add(s['first'])
            total += s['length']
            s = onward.get(s['last'])
        return total

    widths = []
    for s in sections:
        travelled = s['station'] if s['wide'] else -to_mouth(s)
        for k, (a, b) in enumerate(zip(s['line'][:-1], s['line'][1:])):
            half = STREAM_HALF
            if s['wide']:
                half = round(float(s['halves'][k] + s['halves'][k + 1])) / 2
                widths.append(2 * half)
            field.stroke(a, b, half, int(s['wet']), 0, travelled)
            travelled += float(np.hypot(*(b - a)))
    for ring, wet in ponds:
        if len(ring) > 2:
            field.shore(ring, int(wet))
    print(len(sections), 'stream sections,', len(ponds), 'ponds, river width', np.percentile(widths, [10, 50, 90]),
          f'm, water on {100 * (field.edge < 0).mean():.2f}% of the bay')
    (ASSETS / 'stream-beds.gz').write_bytes(gzip.compress(flyby_streams.pack(sections, ground.anywhere, drawn), 9, mtime=0))
    current, rocks = flyby_current.run(channels, ground.anywhere)
    (ASSETS / 'river-current.gz').write_bytes(gzip.compress(current, 9, mtime=0))
    (ASSETS / 'rivers.gz').write_bytes(gzip.compress(field.bytes(turns=True), 9, mtime=0))
    return [[0, 0, 0]] + [list(k) for k in field.kinds[1:]], rocks


def main():
    path = ASSETS / 'networks.json'
    water, rocks = rivers()
    pack = json.loads(path.read_text())
    pack.update(water=water, rocks=rocks)
    path.write_text(json.dumps(pack, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
