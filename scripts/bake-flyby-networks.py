"""Bake the N01 road and rail field for the Collioure bay from IGN BD TOPO.

Run by absolute path in an empty scratch directory with numpy installed.
WFS replies are cached there. Two derived assets ship: networks.gz, the
nearest centreline segment for every texel of the bay, which the terrain
shader measures exactly, and networks.json, the surface kinds, the
elevated spans and the walls and quays that become geometry.
Inland, rivers.gz is a second field of the same layout for streams and ponds,
stream-beds.gz the level of their water (flyby_streams.py),
river-current.gz how the wide ones flow (flyby_current.py),
and networks.json also carries their kinds and the high-voltage lines.
"""
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen
import gzip
import json
import time

import numpy as np
from PIL import Image

import flyby_place as place

ASSETS = place.ASSETS
# Same Lambert-93 origin and 8 km bay as bake-flyby.py. Z increases south.
ORIGIN_X, ORIGIN_Y = place.EAST, place.NORTH
BAY, SOUTH = 8000, 1000
FETCH_TILE = 2000  # m, keeps each WFS reply under the 5000-record limit
WFS_LIMIT = 5000

# Field layout, mirrored by bench/demo-flyby/networks.js.
SIZE = 2048  # texels across the bay, about 3.9 m each
SEARCH = 14.0  # m, a texel keeps a segment only when its centre is this close
STEP = 0.25  # m per count of a stored endpoint offset
WINDOW = 17.0  # m of segment kept either side of its nearest point; with SEARCH it fits a byte
DASH_PERIOD = 13.0  # m from one centre-line dash to the next, stored as a phase per texel

# Surface levels stored in A. The shader blends between neighbours, so the
# order runs from bare earth to painted asphalt.
DIRT, GRAVEL, ASPHALT, MARKED = 0.25, 0.5, 0.75, 1.0
# Half widths in metres for natures that carry no carriageway width.
UNPAVED = {
    'Sentier': (0.6, DIRT),
    'Escalier': (1.0, GRAVEL),
    'Chemin': (1.5, GRAVEL),
    'Route empierrée': (1.75, GRAVEL),
}
SKIPPED = {'Bac ou liaison maritime'}
DEFAULT_CARRIAGEWAY = 4.0  # m, paved roads without a surveyed width
MARKED_MIN_WIDTH = 5.0  # m
MARKED_MIN_LANES = 2
MARKED_MAX_IMPORTANCE = 4  # BD TOPO: 1 is a motorway, 6 a footpath
TRACK_HALF = 2.3  # m of ballast on each side of one track's axis
# BD TOPO construction_lineaire natures that become walls. The line is the
# wall's axis and its altitude the top of the wall.
WALLS = {'Mur de soutènement': 'retaining', 'Mur': 'wall', 'Mur anti-bruit': 'wall', 'Quai': 'quay', 'Ruines': 'ruin'}
WALL_POINT_GAP = 1.0  # m, closer vertices are dropped
# Streams. IGN draws the banks of a river from about 5 m wide. The rest only has a class.
STREAM_HALF = 1.0  # m, middle of the class from 0 to 5 m, narrowed as most are brooks
RIVER_HALF = (2.0, 8.0)  # m, limits of a width measured between the banks
WIDE = 'Entre 5 et 15 m'
FLOW_PERIOD = 48.0  # m of channel in one turn of the flow phase, PHASE_METRES in freshwater.js
SHORE = 2  # flag of a pond's bank, whose water lies on one side of the segment
STATION = 4.0  # m between the points moved to the bottom of the LiDAR channel
CHANNEL = 5  # m searched on either side for that bottom
SETTLE = 5  # stations averaged, so that one low pixel does not bend a stream
# Streets. The survey can draw one several metres off, against or under the houses.
FACADE = 0.6  # m kept between a carriageway and a house, where the street has room
LOOK = 9.0  # m searched on either side for a house
DRIVEN = 1.25  # m, half width from which a road is moved. Paths may follow a wall.
# High-voltage lines. Every vertex of a line is a surveyed pylon.
SAME_PLACE = 1.0  # m
NO_HEIGHT = -999  # BD TOPO writes -1000 where a vertex has no altitude


def get(name, url):
    path = Path(name)
    if path.exists():
        return json.loads(path.read_text(encoding='utf-8'))
    for attempt in range(3):
        try:
            with urlopen(url, timeout=85) as r:
                body = r.read()
            reply = json.loads(body)
            if len(reply['features']) < int(reply['numberMatched']):
                raise ValueError('Truncated BD TOPO response')
            path.write_bytes(body)
            print(name, len(reply['features']), flush=True)
            return reply
        except Exception as e:
            print(name, str(e)[:250], flush=True)
            time.sleep(2 + 3 * attempt)
    raise RuntimeError(name)


def layer(typename):
    """Every feature of one BD TOPO class that touches the bay, once."""
    west, south = ORIGIN_X - BAY // 2, ORIGIN_Y - SOUTH - BAY // 2
    found = {}
    for u in range(BAY // FETCH_TILE):
        for v in range(BAY // FETCH_TILE):
            x, y = west + u * FETCH_TILE, south + v * FETCH_TILE
            bbox = f'{x},{y},{x + FETCH_TILE},{y + FETCH_TILE},urn:ogc:def:crs:EPSG::2154'
            query = urlencode(dict(SERVICE='WFS', VERSION='2.0.0', REQUEST='GetFeature',
                                   TYPENAMES='BDTOPO_V3:' + typename, SRSNAME='EPSG:2154',
                                   BBOX=bbox, OUTPUTFORMAT='application/json', COUNT=WFS_LIMIT))
            reply = get(f'{typename}_{u}_{v}.json', 'https://data.geopf.fr/wfs/ows?' + query)
            found.update((f['properties']['cleabs'], f) for f in reply['features'])
    return list(found.values())


def lines(feature):
    g = feature['geometry']
    parts = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
    for part in parts:
        # World metres: X east, Z south, then the surveyed altitude.
        yield np.array([[c[0] - ORIGIN_X, ORIGIN_Y - c[1], c[2] if len(c) > 2 else NO_HEIGHT - 1] for c in part])


def road(p):
    """Half width and surface level of one road segment, or None to leave it out."""
    nature = p['nature']
    if nature in SKIPPED or p.get('fictif'):
        return None
    width = p.get('largeur_de_chaussee') or 0
    if nature in UNPAVED:
        half, level = UNPAVED[nature]
        return max(half, width / 2), level
    width = width or DEFAULT_CARRIAGEWAY
    marked = (width >= MARKED_MIN_WIDTH and (p.get('nombre_de_voies') or 0) >= MARKED_MIN_LANES
              and int(p.get('importance') or 6) <= MARKED_MAX_IMPORTANCE)
    return width / 2, MARKED if marked else ASPHALT


def level_of(p):
    """BD TOPO position relative to the ground: 0 on it, above 0 bridges, below 0 tunnels."""
    try:
        return int(p.get('position_par_rapport_au_sol') or 0)
    except ValueError:
        return 0  # fords and causeways stay on the ground


class Field:
    def __init__(self, period=DASH_PERIOD):
        self.period = period
        self.edge = np.full((SIZE, SIZE), np.inf, dtype=np.float32)
        self.segment = np.full((SIZE, SIZE), -1, dtype=np.int32)
        self.ends = []  # ax, az, bx, bz per segment, then the road's length before it
        self.kind = []  # index into self.kinds per segment
        self.kinds = [None]  # 0 means no road near this texel
        self.cell = BAY / SIZE

    def kind_of(self, half, level, rail):
        style = (round(half, 2), level, rail)
        if style not in self.kinds:
            self.kinds.append(style)
        return self.kinds.index(style)

    def stroke(self, a, b, half, level, rail, travelled):
        """Keep, per texel, the segment whose edge it is deepest inside."""
        lo = np.minimum(a, b) - SEARCH
        hi = np.maximum(a, b) + SEARCH
        i0, i1 = (np.floor((np.array([lo[0], hi[0]]) / BAY + 0.5) * SIZE)).astype(int)
        j0, j1 = (np.floor((np.array([lo[1] - SOUTH, hi[1] - SOUTH]) / BAY + 0.5) * SIZE)).astype(int)
        i0, j0 = max(i0, 0), max(j0, 0)
        i1, j1 = min(i1, SIZE - 1), min(j1, SIZE - 1)
        if i0 > i1 or j0 > j1:
            return
        x = ((np.arange(i0, i1 + 1) + 0.5) / SIZE - 0.5) * BAY
        z = ((np.arange(j0, j1 + 1) + 0.5) / SIZE - 0.5) * BAY + SOUTH
        d = b - a
        t = np.clip(((x[None, :] - a[0]) * d[0] + (z[:, None] - a[1]) * d[1]) / max(d @ d, 1e-6), 0, 1)
        distance = np.hypot(a[0] + d[0] * t - x[None, :], a[1] + d[1] * t - z[:, None])
        edge = distance - half
        window = (slice(j0, j1 + 1), slice(i0, i1 + 1))
        closer = (edge < self.edge[window]) & (distance < SEARCH)
        self.edge[window][closer] = edge[closer]
        self.segment[window][closer] = len(self.kind)
        self.ends.append([*a, *b, travelled])
        self.kind.append(self.kind_of(half, level, rail))

    def shore(self, ring, wet):
        """Keep, per texel in or near a pond, the closest stretch of its bank."""
        a, b = ring, np.roll(ring, -1, axis=0)
        if (a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]).sum() < 0:  # water on the positive side
            a, b = b, a
        lo, hi = ring.min(axis=0) - SEARCH, ring.max(axis=0) + SEARCH
        i, j = (np.arange(max(0, int((lo[k] - off) / self.cell + SIZE / 2)),
                          min(SIZE, int((hi[k] - off) / self.cell + SIZE / 2) + 1)) for k, off in ((0, 0), (1, SOUTH)))
        if not len(i) or not len(j):
            return
        x, z = np.meshgrid((i + 0.5) * self.cell - BAY / 2, (j + 0.5) * self.cell - BAY / 2 + SOUTH)
        d = b - a
        px, pz = x[..., None] - a[:, 0], z[..., None] - a[:, 1]
        t = np.clip((px * d[:, 0] + pz * d[:, 1]) / (d**2).sum(axis=1), 0, 1)
        distance = np.hypot(px - d[:, 0] * t, pz - d[:, 1] * t)
        side = (d[:, 0] * pz - d[:, 1] * px) / np.hypot(d[:, 0], d[:, 1])
        # Two stretches are equally far beyond a corner. The one seen most squarely has the right side.
        best = np.argmin(distance - 1e-4 * np.abs(side), axis=-1)
        distance, side = (np.take_along_axis(v, best[..., None], -1)[..., 0] for v in (distance, side))
        edge = np.where(side > 0, -distance, distance)
        window = np.ix_(j, i)
        closer = (edge < self.edge[window]) & (edge < SEARCH)
        self.edge[window] = np.where(closer, edge, self.edge[window])
        self.segment[window] = np.where(closer, best + len(self.kind), self.segment[window])
        self.ends += [[*p, *q, 0.0] for p, q in zip(a, b)]
        self.kind += [self.kind_of(0.0, wet, SHORE)] * len(a)

    def bytes(self, turns=False):
        """Endpoint offsets from each texel centre, then a kind index and a dash phase per texel.
        turns: also a byte per texel with the number of whole periods before that phase."""
        ends = np.array(self.ends, dtype=np.float64)
        j, i = np.nonzero(self.segment >= 0)
        s = self.segment[j, i]
        centre = np.stack([((i + 0.5) / SIZE - 0.5) * BAY, ((j + 0.5) / SIZE - 0.5) * BAY + SOUTH], axis=1)
        a, b = ends[s, :2], ends[s, 2:4]
        d = b - a
        length = np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-6)
        # Long straights are cut to a window around the point nearest the
        # texel. The cut ends stay on the same line, so nearby distances hold.
        t = np.clip(((centre - a) * d).sum(axis=1) / length**2, 0, 1)
        reach = WINDOW / length
        t0, t1 = np.clip(t - reach, 0, 1), np.clip(t + reach, 0, 1)
        offsets = np.concatenate([a + d * t0[:, None] - centre, a + d * t1[:, None] - centre], axis=1)
        counts = np.round(offsets / STEP) + 128
        if counts.min() < 0 or counts.max() > 255:
            raise ValueError('Segment offset does not fit a byte')
        segments = np.zeros((SIZE, SIZE, 4), dtype=np.uint8)
        segments[j, i] = counts
        kinds = np.zeros((SIZE, SIZE, 2), dtype=np.uint8)
        kinds[j, i, 0] = np.array(self.kind)[s]
        # Where the kept piece starts along its road, as a share of the dash period.
        phase = np.round((ends[s, 4] + t0 * length) / self.period * 256).astype(np.int64)
        kinds[j, i, 1] = phase % 256
        if not turns:
            return segments.tobytes() + kinds.tobytes()
        whole = np.zeros((SIZE, SIZE), dtype=np.uint8)
        whole[j, i] = phase // 256 % 256
        return segments.tobytes() + kinds.tobytes() + whole.tobytes()


def spaced(points, gap):
    kept = [points[0]]
    for point in points[1:]:
        if np.hypot(*(point[:2] - kept[-1][:2])) >= gap:
            kept.append(point)
    return kept


class Ground:
    """The LiDAR ground tiles of the fine relief, averaged to 1 m."""

    def __init__(self):
        self.tiles = {}
        for path in Path().glob('MNT_*.tif'):
            with Image.open(path) as tile:
                metres = np.asarray(tile, dtype=np.float32)
            self.tiles[tuple(map(int, path.stem[4:].split('-')))] = metres.reshape(1000, 2, 1000, 2).mean(axis=(1, 3))

    def at(self, x, z):
        east, north = ORIGIN_X + x, ORIGIN_Y - z
        tile = self.tiles.get((int(east // 1000), int(-(-north // 1000))))
        return np.nan if tile is None else tile[min(999, int(-north % 1000)), int(east % 1000)]

    def anywhere(self, x, z):
        """The same, or the ground of the whole bay beyond those tiles."""
        fine = self.at(x, z)
        if not np.isnan(fine):
            return fine
        if not hasattr(self, 'bay'):
            with Image.open('bay.tif') as tile:
                self.bay = np.asarray(tile, dtype=np.float32)
        size = len(self.bay)
        u, v = ((c / BAY + 0.5) * size - 0.5 for c in (x, z - SOUTH))
        i, j = (int(np.clip(c, 0, size - 2)) for c in (u, v))
        u, v = (float(np.clip(c - k, 0, 1)) for c, k in ((u, i), (v, j)))
        return (self.bay[j:j + 2, i:i + 2] * np.outer([1 - v, v], [1 - u, u])).sum()


class Streets:
    """Moves roads into the middle of the gap the houses leave them."""

    def __init__(self):
        from shapely import STRtree
        from shapely.geometry import Polygon
        houses = {}
        for feature in layer('batiment'):
            for n, part in enumerate(feature['geometry']['coordinates']):
                houses[feature['properties']['cleabs'], n] = Polygon([(c[0] - ORIGIN_X, ORIGIN_Y - c[1]) for c in part[0]])
        self.houses = [h.buffer(0) for h in houses.values()]
        self.tree = STRtree(self.houses)
        self.nodes = {}  # shift of the points that roads share, from the widest road there
        self.moved = 0

    def clear(self, p, n):
        """Metres from the axis to the first house along n, below zero inside one."""
        from shapely.geometry import LineString, Point
        ray = LineString([p, p + n * LOOK])
        near = [self.houses[k] for k in self.tree.query(ray, predicate='intersects')]
        inside = [h for h in near if h.contains(Point(p))]
        if inside:
            return -max(h.intersection(ray).length for h in inside)
        return min((ray.intersection(h).distance(Point(p)) for h in near), default=LOOK)

    def centre(self, line, half):
        """line: x, z and height of a road's axis. Returns it with a point at least every STATION."""
        if half < DRIVEN:
            return line
        lengths = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line[:, :2], axis=0).T))])
        # Keep the surveyed corners and fill the straights between them.
        stations = np.unique(np.concatenate([lengths, *(
            np.linspace(a, b, max(1, int(np.ceil((b - a) / STATION))) + 1) for a, b in zip(lengths, lengths[1:]))]))
        dense = np.stack([np.interp(stations, lengths, line[:, k]) for k in range(line.shape[1])], axis=1)
        along = np.gradient(dense[:, :2], axis=0)
        across = np.stack([-along[:, 1], along[:, 0]], axis=1) / np.maximum(np.hypot(*along.T), 1e-6)[:, None]
        shift = np.zeros(len(dense))
        for k, (p, n) in enumerate(zip(dense[:, :2], across)):
            ahead, behind = self.clear(p, n), self.clear(p, -n)
            need = half + FACADE - min(ahead, behind)
            if need > 0:
                shift[k] = np.sign(ahead - behind) * min(need, abs(ahead - behind) / 2)
        if shift.any():
            # Reach the full shift at the narrowest point, then ease out over a few stations.
            window = np.pad(shift, SETTLE, mode='edge')
            strongest = [max(window[k:k + SETTLE], key=abs) for k in range(SETTLE // 2 + 1, len(shift) + SETTLE // 2 + 1)]
            shift = np.convolve(np.pad(strongest, SETTLE // 2, mode='edge'), np.ones(SETTLE) / SETTLE, mode='valid')
            self.moved += 1
        offset = across * shift[:, None]
        for k in (0, -1):
            offset[k] = self.nodes.setdefault(tuple(np.round(dense[k, :2], 1)), offset[k])
        if not offset.any():
            return line
        # The ends take the shared shift, and the rest leads up to it.
        for end, order in ((0, range(1, len(dense))), (-1, range(2, len(dense) + 1))):
            for step, k in enumerate(order, 1):
                if step >= SETTLE:
                    break
                k = k if end == 0 else -k
                offset[k] += (offset[end] - offset[k]) * (1 - step / SETTLE)
        dense[:, :2] += offset
        return dense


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
    import flyby_current
    import flyby_streams
    from shapely.geometry import Point, Polygon
    field, ground = Field(FLOW_PERIOD), Ground()
    ponds, beds = [], []
    for feature in layer('surface_hydrographique'):
        p = feature['properties']
        for part in feature['geometry']['coordinates']:
            ring = np.array([[c[0] - ORIGIN_X, ORIGIN_Y - c[1]] for c in part[0][:-1]])
            if p['nature'] == 'Ecoulement naturel':
                beds.append(Polygon(ring))
            else:
                ponds.append((np.array(spaced(ring, WALL_POINT_GAP)), p['persistance'] == 'Permanent'))
    sections = []
    for feature in layer('troncon_hydrographique'):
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
    (ASSETS / 'stream-beds.gz').write_bytes(gzip.compress(flyby_streams.pack(sections, ground.anywhere), 9, mtime=0))
    (ASSETS / 'river-current.gz').write_bytes(
        gzip.compress(flyby_current.run(channels, ground.anywhere), 9, mtime=0))
    (ASSETS / 'rivers.gz').write_bytes(gzip.compress(field.bytes(turns=True), 9, mtime=0))
    return [[0, 0, 0]] + [list(k) for k in field.kinds[1:]]


def power_lines():
    pylons = [(*next(lines(dict(geometry=dict(type='LineString', coordinates=[f['geometry']['coordinates']]))))[0, :2],
               f['properties'].get('hauteur') or 0) for f in layer('pylone')]
    usual = float(np.median([h for *_, h in pylons if h]))
    result = []

    def support(x, z):
        height = next((h for px, pz, h in pylons if np.hypot(px - x, pz - z) < SAME_PLACE), 0)
        return dict(position=[round(x, 1), round(z, 1)], heightM=round(height or usual, 1))

    for feature in layer('ligne_electrique'):
        for line in lines(feature):
            run = []
            for x, z, _ in [*line, (np.inf, np.inf, 0)]:
                if abs(x) < BAY / 2 and abs(z - SOUTH) < BAY / 2:
                    run.append(support(x, z))
                else:
                    if len(run) > 1:
                        result.append(dict(supports=run))
                    run = []
    print(len(result), 'high-voltage lines,', sum(len(line['supports']) for line in result), 'pylons, usual height', usual)
    return result


def joined(bridges):
    """One bridge where the survey cuts it into sections, which would each come down to the ground."""
    whole = []
    for bridge in bridges:
        points = bridge['points']
        for other in [b for b in whole if b['kind'] == bridge['kind']]:
            ends = other['points']
            if points[0] in (ends[0], ends[-1]):
                points = points[::-1]
            if points[-1] == ends[-1]:
                ends = ends[::-1]
            if points[-1] == ends[0]:
                points = points + ends[1:]
                whole.remove(other)
        whole.append({**bridge, 'points': points})
    return whole


def main():
    field = Field()
    bridges = []
    stats = dict(ground=0, bridge=0, tunnel=0, skipped=0, metres=0.0)

    streets = None if place.COAST else Streets()

    def add(feature, half, level, rail):
        height = level_of(feature['properties'])
        for line in lines(feature):
            if streets and not rail:
                line = streets.centre(line, half)
            if height < 0:
                stats['tunnel'] += 1
                continue
            if height > 0:
                stats['bridge'] += 1
                bridges.append(dict(
                    kind='rail' if rail else 'road',
                    width=round(2 * half, 1),
                    level=level,
                    points=[[round(x, 1), round(z, 1)] for x, z, _ in line],
                ))
                continue
            stats['ground'] += 1
            travelled = 0.0
            for a, b in zip(line[:-1, :2], line[1:, :2]):
                field.stroke(a, b, half, level, rail, travelled)
                travelled += float(np.hypot(*(b - a)))
            stats['metres'] += travelled

    roads = layer('troncon_de_route')
    if streets:  # the widest road decides where a crossing goes
        roads.sort(key=lambda f: -(road(f['properties']) or (0,))[0])
    for feature in roads:
        style = road(feature['properties'])
        if style is None:
            stats['skipped'] += 1
            continue
        add(feature, style[0], style[1], 0)
    for feature in layer('troncon_de_voie_ferree'):
        tracks = feature['properties'].get('nombre_de_voies') or 1
        add(feature, TRACK_HALF * tracks, GRAVEL, 1)

    walls = []
    for feature in layer('construction_lineaire'):
        kind = WALLS.get(feature['properties']['nature'])
        for line in lines(feature) if kind else []:
            points = spaced(line, WALL_POINT_GAP)
            if len(points) > 1:
                # A missing altitude is null: the page then gives the wall a typical height.
                walls.append(dict(kind=kind, points=[[round(x, 1), round(z, 1), round(y, 1) if y > NO_HEIGHT else None]
                                                     for x, z, y in points]))
    if streets:
        print(streets.moved, 'road sections moved between houses')
    inside = (field.edge < 0).mean()
    print(stats, f'covered {100 * inside:.2f}% of the bay', 'kinds', len(field.kinds) - 1, 'walls', len(walls))
    if len(field.kinds) > 256:
        raise ValueError('Too many surface kinds for one byte')
    (ASSETS / 'networks.gz').write_bytes(gzip.compress(field.bytes(), 9, mtime=0))
    pack = dict(kinds=[[0, 0, 0]] + [list(k) for k in field.kinds[1:]], bridges=bridges, walls=walls)
    if not place.COAST:
        pack.update(bridges=joined(bridges), water=rivers(), lines=power_lines())
    (ASSETS / 'networks.json').write_text(json.dumps(pack, separators=(',', ':')) + '\n')


main()
