"""Bake what encloses the gardens of an inland place: hedges, walls, fences and gates.

Run in the place's cache folder, after bake-flyby-networks.py and -buildings.py.
The limits are those of the land register (parcels with a building). Along them
the LiDAR canopy model gives the height and the 20 cm photo the colour, which
tell a hedge from a wall. Street photos read by hand (enclosures-seen.json)
come first. What neither shows is a plausible choice, flagged as such.
Ships boundaries.gz, a JSON: runs of one kind and its gates, in world metres.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen
import gzip
import importlib
import json
import zlib

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates
from shapely import STRtree, line_merge, unary_union
from shapely.geometry import LineString, Point, shape
from shapely.ops import substring

import flyby_place as place

networks = importlib.import_module('bake-flyby-networks')
SOURCE = 'https://data.geopf.fr/'
PARCEL_TILE = 1000  # m, keeps each reply under the 5000-record limit
PHOTO_TILE, PHOTO_CELL = 200, .2  # m
# A plot is enclosed when it holds a building and is no larger than this.
HOUSE = 35  # m2 of building
GARDEN = (90, 5000)  # m2 of open ground around it, least and most
REACH = 45  # m of photo kept around a building
STEP = .8  # m between two samples along a limit
SIDE = 1.2  # m looked at on either side: a limit is drawn within this of the real thing
CLEAR = .7  # m kept from a house, whose own wall then is the limit
VERGE = .5  # m kept from a carriageway
WALLED = 2  # m from a wall of the national map, which walls.js draws: where a limit runs along it, it is that wall
FRONT = 7  # m from the edge of a road within which a limit faces it
SHORTEST = 2.5  # m of a run that is worth drawing
SMOOTH = 5  # samples that agree on a kind
GREEN = .035  # excess green, as a share of brightness, from which a pixel is leaves
HEDGE = (.7, 4)  # m, height of leaves that make a hedge. Taller ones are trees.
WALL = (.45, 2.6)  # m, height of something not green
SHADE = 40  # brightness out of 255 under which the photo tells no colour
# Gates. A car's gate opens where the photo shows bare ground between road and house.
GATE = {'car': 3.4, 'foot': 1.1}  # m
APPROACH = 3.0  # m looked at on both sides of a gate
APART = 9  # m of front a plot needs to have a gate
PILLAR = .4  # m left beside a gate


def fetch(path, url, kind=None):
    path = Path(path)
    if not path.exists():
        with urlopen(url, timeout=100) as reply:
            data = reply.read()
        if kind and not data.startswith(kind):
            raise ValueError(f'Unexpected reply for {path}: {data[:200]}')
        path.write_bytes(data)
    return path


def parcels():
    """Every parcel that touches the square, once."""
    def tile(i, j):
        x, y = place.WEST + PARCEL_TILE * i, place.BOTTOM + PARCEL_TILE * j
        query = urlencode(dict(SERVICE='WFS', VERSION='2.0.0', REQUEST='GetFeature',
                               TYPENAMES='CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle', SRSNAME='EPSG:2154',
                               BBOX=f'{x},{y},{x + PARCEL_TILE},{y + PARCEL_TILE},urn:ogc:def:crs:EPSG::2154',
                               OUTPUTFORMAT='application/json', COUNT=networks.WFS_LIMIT))
        reply = json.loads(fetch(f'parcelle_{i}_{j}.json', SOURCE + 'wfs/ows?' + query, b'{').read_text())
        if len(reply['features']) >= networks.WFS_LIMIT:
            raise ValueError('Truncated parcel reply')
        return reply['features']
    n = place.SQUARE // PARCEL_TILE
    with ThreadPoolExecutor(4) as pool:
        replies = pool.map(lambda k: tile(*divmod(k, n)), range(n * n))
    return {f['properties']['idu']: shape(f['geometry']).buffer(0) for reply in replies for f in reply}


class Rasters:
    """Heights above ground and photo, read in Lambert-93 metres."""
    def __init__(self, buildings):
        cells = set()
        for b in buildings:
            x0, y0, x1, y1 = b.buffer(REACH).bounds
            cells |= {(i, j) for i in range(int(x0 // PHOTO_TILE), int(x1 // PHOTO_TILE) + 1)
                      for j in range(int(y0 // PHOTO_TILE), int(y1 // PHOTO_TILE) + 1)}
        with ThreadPoolExecutor(6) as pool:
            list(pool.map(self.photo, cells))
        self.cells, self.open = cells, {}

    @staticmethod
    def photo(cell):
        x, y = (c * PHOTO_TILE for c in cell)
        pixels = round(PHOTO_TILE / PHOTO_CELL)
        return fetch(f'sharp_{cell[0]}_{cell[1]}.jpg', SOURCE + 'wms-r?' + urlencode(dict(
            SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', LAYERS='HR.ORTHOIMAGERY.ORTHOPHOTOS', STYLES='',
            CRS='EPSG:2154', BBOX=f'{x},{y},{x + PHOTO_TILE},{y + PHOTO_TILE}', WIDTH=pixels, HEIGHT=pixels,
            FORMAT='image/jpeg')), b'\xff\xd8')

    def image(self, name):
        if name not in self.open:
            self.open[name] = np.asarray(Image.open(name)) if Path(name).exists() else None
        return self.open[name]

    def read(self, points, size, cell, name, bands=()):
        """Bilinear samples. NaN where nothing was surveyed."""
        out = np.full((len(points), *bands), np.nan, np.float32)
        keys = np.floor(points / size).astype(int)
        for key in {tuple(k) for k in keys}:
            image = self.image(name(*key))
            if image is None:
                continue
            here = (keys == key).all(1)
            at = [size - (points[here, 1] - key[1] * size), points[here, 0] - key[0] * size]
            at = np.array(at) / cell - .5
            for band in np.ndindex(*bands):
                out[(here, *band)] = map_coordinates(image[(..., *band)], at, order=1, mode='nearest')
        return out

    def height(self, points):
        return self.read(points, 1000, .5, lambda i, j: f'{i:04}-{j + 1}.tif')

    def colour(self, points):
        return self.read(points, PHOTO_TILE, PHOTO_CELL, lambda i, j: f'sharp_{i}_{j}.jpg', (3,))


def greenness(rgb):
    return (rgb[..., 1] - (rgb[..., 0] + rgb[..., 2]) / 2) / np.maximum(rgb.mean(-1), 1)


def stations(line, step=STEP):
    n = max(2, round(line.length / step) + 1)
    at = np.linspace(0, line.length, n)
    points = np.array([line.interpolate(d).coords[0] for d in at])
    ahead = np.gradient(points, axis=0)
    ahead /= np.maximum(np.hypot(*ahead.T), 1e-6)[:, None]
    return at, points, np.stack([-ahead[:, 1], ahead[:, 0]], 1)


# What a plot is enclosed with where no photo shows it: shares counted on the
# street photos of Babeau. base and low: the wall at the foot and its height, m.
# panel, colour and high: the fence that stands on it.
STYLES = (
    (.20, dict(base='render', low=.8, panel='mesh', colour='white', high=.9)),
    (.22, dict(base='block', low=.7, panel='mesh', colour='green', high=1)),
    (.08, dict(base='render', low=.6, panel='bars', colour='black', high=1)),
    (.12, dict(base='tiled', low=1.5)),
    (.10, dict(base='render', low=1.6)),
    (.16, dict(base='stone', low=1.1)),
    (.12, dict(panel='mesh', colour='green', high=1.3)),
)
LEAVES = ('white', 'green', 'grey', 'black', 'wood')  # colours of the gates no photo shows
BETWEEN = dict(panel='mesh', colour='green', high=1.2)  # two gardens
FENCED = .7  # share of the plain limits between gardens that carry a fence
LARGE = 2500  # m2 of open ground from which a plot is a field more than a garden
SEEN = 7  # m around the middle of an observed stretch where it holds
PASTURE = {'PPH', 'PTR'}  # crop codes of grazed meadows, fenced with posts and wire
# The laser sees the trees that rise from a country hedge: share of that height it keeps, least and most, m.
COUNTRY = (.5, 1.2, 2.4)
ROADSIDE = 30  # m from a road within which a pasture's fence is drawn
WIRE = dict(panel='wire', colour='wood', high=1.1)
APART_LINES = 4  # m within which a second line along the first one is left out
NOTES = ('base', 'low', 'panel', 'colour', 'high', 'hedge', 'wild')


def chance(*key):
    return (zlib.crc32(repr(key).encode()) & 0xffffffff) / 2 ** 32


def pick(shares, at):
    for share, value in shares:
        at -= share
        if at < 0:
            return value
    return shares[-1][1]


def polygons(features):
    for f in features:
        g = shape(f['geometry']).buffer(0)
        yield from getattr(g, 'geoms', [g])


def parts(g):
    return [l for l in getattr(g, 'geoms', [g]) if l.geom_type == 'LineString' and l.length >= SHORTEST]


def settle(labels):
    """Each sample takes the kind most of its neighbours have."""
    half = SMOOTH // 2
    out = []
    for i, label in enumerate(labels):
        near = labels[max(0, i - half):i + half + 1]
        out.append(max(near, key=lambda k: (near.count(k), k == label)))
    return out


class Survey:
    def __init__(self):
        self.houses = list(polygons(networks.layer('batiment')))
        self.roads = [(shape(f['geometry']), r[0]) for f in networks.layer('troncon_de_route')
                      if (r := networks.road(f['properties'])) and networks.level_of(f['properties']) >= 0]
        if place.COAST:  # the drive has a carriageway of its own
            route = json.loads((place.ASSETS / 'vermeille.json').read_text())
            self.roads += [(LineString([lambert(p), lambert(q)]), max(p[3], q[3])) for p, q in zip(route, route[1:])]
        self.walls = unary_union([LineString(map(lambert, w['points'])) for w in
                                  json.loads((place.ASSETS / 'networks.json').read_text())['walls'] if len(w['points']) > 1]).buffer(WALLED)
        found = parcels()
        self.names, shapes = list(found), list(found.values())
        tree, houses = STRtree(shapes), STRtree(self.houses)
        home = {int(k) for h in self.houses if h.area >= HOUSE for k in tree.query(h.representative_point(), predicate='within')}
        self.lots = {}
        for k in sorted(home):
            ground = shapes[k].area - sum(shapes[k].intersection(self.houses[h]).area for h in houses.query(shapes[k]))
            if GARDEN[0] <= ground <= GARDEN[1]:
                self.lots[self.names[k]] = (shapes[k], ground)
        self.ids = list(self.lots)
        self.tree = STRtree([self.lots[i][0] for i in self.ids])
        self.lanes = STRtree([g.buffer(half) for g, half in self.roads if half >= networks.DRIVEN])
        self.rasters = Rasters([self.lots[i][0] for i in self.ids])
        notes = place.ASSETS / 'enclosures-seen.json'
        self.notes = json.loads(notes.read_text()) if notes.exists() else []
        self.noted = STRtree([Point(place.EAST + n['at'][0], place.NORTH - n['at'][1]) for n in self.notes])

    def note(self, point):
        near = self.noted.query_nearest(point, max_distance=SEEN, all_matches=False) if self.notes else []
        return self.notes[near[0]] if len(near) else None

    def from_road(self, point):
        return self.lanes.query_nearest(point, return_distance=True, all_matches=False)[1][0]

    def limits(self):
        solid = unary_union(self.houses).buffer(CLEAR)
        lanes = unary_union([g.buffer(half + VERGE) for g, half in self.roads if half >= networks.DRIVEN])
        rings = unary_union([g.simplify(.15).boundary for g, _ in self.lots.values()])
        rings = rings.difference(solid).difference(lanes)
        # What only crosses a wall stays.
        along = [g for g in parts(line_merge(rings.intersection(self.walls))) if g.length > 3 * WALLED]
        return parts(line_merge(rings.difference(unary_union(along).buffer(.01))))

    def beside(self, points, normals):
        """Height and greenness of what stands along a line, a value per sample."""
        off = np.arange(-SIDE, SIDE + .01, .4)
        at = (points[:, None] + normals[:, None] * off[None, :, None]).reshape(-1, 2)
        height = np.nan_to_num(self.rasters.height(at)).reshape(len(points), -1).max(1)
        colour = self.rasters.colour(at)
        green = np.nan_to_num(np.where(colour.mean(-1) < SHADE, GREEN, greenness(colour)))
        return height, np.median(green.reshape(len(points), -1), 1)

    def kind(self, point, height, green):
        note = self.note(point)
        if note:
            style = {k: note[k] for k in NOTES if k in note}
            return style, True
        owners = sorted(self.ids[i] for i in self.tree.query(point.buffer(.3), predicate='intersects'))
        if not owners:
            return {}, False
        lot, ground = owners[0], self.lots[owners[0]][1]
        street = self.from_road(point) <= FRONT
        own = pick(STYLES, chance(lot)) if street else BETWEEN if ground < LARGE and chance(owners) < FENCED else {}
        leaves = green > GREEN
        if leaves and HEDGE[0] <= height <= HEDGE[1]:
            hedge = dict(hedge=round(max(1.2, height) / .4) * .4)
            return (dict(own) | hedge if street and own.get('low', 0) < 1 else hedge), False
        if not leaves and WALL[0] <= height <= WALL[1]:
            base = own.get('base') or ('stone' if ground > LARGE else 'block')
            return dict(base=base, low=round(height / .3) * .3), False
        return (own if ground < LARGE or street else {}), False


def lambert(point):
    return place.EAST + point[0], place.NORTH - point[1]


def flight(points):
    return [round(v, 1) for x, y in points for v in (x - place.EAST, place.NORTH - y)]


def frozen(style):
    return tuple((k, round(v, 1) if isinstance(v, float) else v) for k in NOTES if (v := style.get(k)))


def gate_at(survey, lot, run):
    """Where along a street front the drive comes out: bare, low, and near the house."""
    line, at, points, normals = run
    house = unary_union([h for h in survey.houses if h.intersects(lot)])
    best = None
    wide = GATE['car'] / 2 + PILLAR
    for d in np.arange(wide + .3, line.length - wide - .3, STEP):
        here = np.abs(at - d) <= GATE['car'] / 2
        across = np.concatenate([points[here] + normals[here] * o for o in np.arange(-APPROACH, APPROACH + .1, .6)])
        colour = survey.rasters.colour(across)
        bare = np.mean((greenness(colour) < GREEN) & (colour.mean(-1) > SHADE))
        low = np.mean(np.nan_to_num(survey.rasters.height(across)) < WALL[0])
        score = bare + .6 * low - .012 * house.distance(line.interpolate(d))
        if best is None or score > best[0]:
            best = score, d, bare
    return best


def bake():
    survey = Survey()
    runs, gates, metres = [], [], {}

    def inside(x, y):
        return len(survey.tree.query(Point(x, y), predicate='intersects')) > 0

    def add(style, line, source):
        line = line.simplify(.12)
        coords = list(line.coords)
        # The garden is on the left, where a hedge stands behind its wall.
        (x0, y0), (x1, y1) = (line.interpolate(line.length / 2 + d).coords[0] for d in (-.5, .5))
        x, y = (x0 + x1) / 2, (y0 + y1) / 2
        if inside(x + y1 - y0, y - x1 + x0) and not inside(x - y1 + y0, y + x1 - x0):
            coords.reverse()
        runs.append((frozen(style), coords))
        metres[source] = metres.get(source, 0) + line.length

    pieces = []
    for line in survey.limits():
        at, points, normals = stations(line)
        height, green = survey.beside(points, normals)
        kinds = [survey.kind(Point(p), h, g) for p, h, g in zip(points, height, green)]
        labels = settle([(frozen(k), seen) for k, seen in kinds])
        start = 0
        for i in range(1, len(labels) + 1):
            if i == len(labels) or labels[i] != labels[start]:
                a, b = max(0, at[start] - STEP / 2), min(line.length, at[i - 1] + STEP / 2)
                if b - a >= SHORTEST:
                    pieces.append((labels[start], line, a, b))
                start = i
    cuts = {}  # piece → its gate
    wanted = {}  # plot → its pieces along the street
    for index, ((style, seen), line, a, b) in enumerate(pieces):
        middle = line.interpolate((a + b) / 2)
        if not style or survey.from_road(middle) > FRONT:
            continue
        for i in survey.tree.query(middle.buffer(.3), predicate='intersects'):
            wanted.setdefault(survey.ids[i], []).append(index)
    noted = {id(n): Point(place.EAST + n['at'][0], place.NORTH - n['at'][1]) for n in survey.notes if n.get('gate')}
    for lot, indices in wanted.items():
        ground = survey.lots[lot][0]
        best, observed = None, None
        for index in indices:
            _, line, a, b = pieces[index]
            part = substring(line, a, b)
            for n in survey.notes:
                if n.get('gate') and noted[id(n)].distance(part) < 2 and part.length > GATE[n['gate']] + 2 * PILLAR + .6:
                    observed = index, part, part.project(noted[id(n)]), n
            if part.length < APART or index in cuts:
                continue
            found = gate_at(survey, ground, (part, *stations(part)))
            if found and (best is None or found[0] > best[1][0]):
                best = index, found, part
        if observed:
            index, part, d, n = observed
            kind, colour = n['gate'], n.get('colour') or 'white'
        elif best:
            index, (_, d, bare), part = best
            kind, colour = 'car' if bare > .5 else 'foot', LEAVES[int(chance(lot, 'gate') * len(LEAVES))]
        else:
            continue
        if index in cuts:
            continue
        reach = GATE[kind] / 2 + PILLAR
        cuts[index] = min(max(d, reach + .1), part.length - reach - .1), kind, colour, reach
    for index, ((style, seen), line, a, b) in enumerate(pieces):
        if not style:
            continue
        source, part = 'seen' if seen else 'measured or plausible', substring(line, a, b)
        if index not in cuts:
            add(dict(style), part, source)
            continue
        d, kind, colour, reach = cuts[index]
        for u, v in ((0, d - reach), (d + reach, part.length)):
            if v - u > .3:
                add(dict(style), substring(part, u, v), source)
        (x0, y0), (x1, y1) = (part.interpolate(d + s * reach).coords[0] for s in (-1, 1))
        x, y, dx, dy = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 4, (y1 - y0) / 4
        if not inside(x - dy, y + dx):  # the garden is on the left of a gate's own line too
            x0, y0, x1, y1 = x1, y1, x0, y0
        low = dict(style)
        gates.append(dict(line=flight([(x0, y0), (x1, y1)]), kind=kind, colour=colour,
                          base=low.get('base', 'render'), high=round(max(1.3, min(1.9, low.get('low', 0) + low.get('high', 0))), 1)))

    # Hedges of the national map, wild ones: along lanes and between fields.
    drawn = unary_union([LineString(c) for _, c in runs]).buffer(APART_LINES)
    lanes = unary_union([g.buffer(half + VERGE) for g, half in survey.roads if half >= networks.DRIVEN])
    hedges = [shape(f['geometry']) for f in json.loads(Path('haie.json').read_text())['features']]
    for hedge in hedges:
        for part in parts(LineString([c[:2] for c in hedge.coords]).difference(lanes).difference(drawn)):
            n = max(1, round(part.length / 25))
            for k in range(n):
                piece = substring(part, k / n, (k + 1) / n, normalized=True)
                _, points, normals = stations(piece, 2)
                height, _ = survey.beside(points, normals)
                high = float(np.clip(COUNTRY[0] * np.percentile(height, 40), *COUNTRY[1:]))
                add(dict(hedge=round(high / .4) * .4, wild=1), piece, 'mapped hedge')
    # Pastures. A side the neighbour already fences is left out.
    drawn = unary_union([LineString(c) for _, c in runs]).buffer(APART_LINES)
    fields = [f for f in json.loads(Path('parcelles_graphiques.json').read_text())['features']
              if f['properties']['code_cultu'] in PASTURE]
    rings = unary_union([g.buffer(-1).simplify(.5).boundary for g in polygons(fields) if g.area > 400])
    solid = unary_union(survey.houses).buffer(CLEAR)
    seen = unary_union([g for g, half in survey.roads if half >= networks.DRIVEN]).buffer(ROADSIDE)
    for part in parts(line_merge(rings.intersection(seen).difference(drawn).difference(lanes).difference(solid))):
        add(WIRE, part, 'pasture')

    styles = sorted({s for s, _ in runs}, key=repr)
    index = {s: i for i, s in enumerate(styles)}
    data = dict(styles=[dict(s) for s in styles], runs=[[index[s], *flight(c)] for s, c in runs], gates=gates)
    out = place.ASSETS / 'boundaries.gz'
    out.write_bytes(gzip.compress(json.dumps(data, separators=(',', ':')).encode(), 9, mtime=0))
    print('gardens', len(survey.lots), 'runs', len(runs), 'styles', len(styles), 'gates', len(gates),
          {k: round(v) for k, v in metres.items()}, 'bytes', out.stat().st_size)


if __name__ == '__main__':
    bake()
