"""Every measured tree of a place, for the crown cards of canopy.js.

Crown tops are local maxima of the LiDAR canopy height at 1 m, as in Universe's
scripts/earth/horizon/bake.py. Species come from BD Foret. Run after
bake-flyby.py and bake-flyby-cover.py, in the same cache directory.
"""
import gzip
import importlib

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

import flyby_place as place

kit = importlib.import_module('bake-flyby-cover')
SPAN = place.SQUARE  # one pixel per metre
PAGE = 500  # m, side of a page of records
UNIT = 32  # records are in 1/32 m from their page's north-west corner
LOWEST, TALLEST = 3, 60  # m
SMOOTH, WINDOW = 1.3, 7  # px, blur of the canopy and spacing of its tops
RADIUS, NARROW, WIDE = (.16, .27), 1.6, 6  # crown radius over height, then its limits in m
TINT = .65, 1.2
MIXED, UNKNOWN = .42, .17  # share of conifers in mixed stands and in woods without a species
CONIFERS = ('Conifères', 'Sapin, épicéa', 'Douglas', 'Pins mélangés')
BROADLEAF, MIX, CONIFER = 1, 2, 3


def pixels(line):
    return [(x - place.WEST, place.TOP - y) for x, y, *_ in line]


def rings(feature):
    g = feature['geometry']
    return g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]


def paint(mask, feature, value):
    for polygon in rings(feature):
        outer = np.array(pixels(polygon[0]))
        left, top = np.floor(outer.min(0)).astype(int)
        stamp = Image.new('1', tuple(np.ceil(np.ptp(outer, axis=0)).astype(int) + 2))
        for hole, ring in enumerate(polygon):
            ImageDraw.Draw(stamp).polygon([(x - left, y - top) for x, y in pixels(ring)], fill=not hole)
        mask.paste(value, (int(left), int(top)), stamp)


def layer():
    return Image.new('L', (SPAN, SPAN))


def survey():
    height = np.zeros((SPAN, SPAN), 'f')
    for key in kit.tiles():
        east, north = (int(v) * 1000 for v in key.split('-'))
        tile = np.array(Image.open(key + '.tif')).reshape(1000, 2, 1000, 2).max((1, 3))
        height[place.TOP - north:place.TOP - north + 1000, east - place.WEST:east - place.WEST + 1000] = tile
    height = np.where((height > 0) & (height < TALLEST), height, 0)
    wood, species, blocked = layer(), layer(), layer()
    for f in kit.vectors('BDTOPO_V3:zone_de_vegetation'):
        nature = f['properties']['nature']
        if nature not in ('Vigne', 'Lande ligneuse'):
            paint(wood, f, CONIFER if nature == 'Forêt fermée de conifères' else BROADLEAF)
    for f in kit.vectors('LANDCOVER.FORESTINVENTORY.V2:formation_vegetale'):
        essence = f['properties']['essence']
        if essence in ('NC', 'NR'):
            continue
        conifer = essence in CONIFERS or essence.startswith('Pin ')
        paint(species, f, CONIFER if conifer else MIX if essence == 'Mixte' else BROADLEAF)
    for name in ('batiment', 'surface_hydrographique'):
        for f in kit.vectors('BDTOPO_V3:' + name):
            paint(blocked, f, 1)
    pen = ImageDraw.Draw(blocked)
    for f in kit.vectors('BDTOPO_V3:troncon_de_route'):
        g = f['geometry']
        for line in g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]:
            pen.line(pixels(line), fill=1, width=int((f['properties']['largeur_de_chaussee'] or 1) + 1))
    return height, np.asarray(wood), np.asarray(species), np.asarray(blocked)


def bake():
    height, wood, species, blocked = survey()
    r, g, b = np.asarray(Image.open(place.ASSETS / 'bay.webp').convert('RGB').resize((SPAN, SPAN)), 'f').transpose(2, 0, 1)
    green = (g > r * 1.07) & (g > b)
    canopy = nd.gaussian_filter(height, SMOOTH)
    free = nd.maximum_filter(blocked, WINDOW) == 0
    j, i = np.nonzero((canopy == nd.maximum_filter(canopy, WINDOW)) & (canopy > LOWEST) & free & ((wood > 0) | green))
    rng = np.random.default_rng(815)
    tall = height[j, i]
    keep = tall > LOWEST
    j, i, tall = j[keep], i[keep], tall[keep]
    kind, dice = species[j, i], rng.random(len(i))
    pine = np.select([kind == CONIFER, kind == MIX, kind == BROADLEAF], [True, dice < MIXED, False],
                     (wood[j, i] == CONIFER) | ((wood[j, i] > 0) & (dice < UNKNOWN)))
    x, z = i + .5, j + .5
    page = (z // PAGE).astype(int) * (SPAN // PAGE) + (x // PAGE).astype(int)
    order = np.argsort(page, kind='stable')
    record = np.stack([x % PAGE, z % PAGE, tall, np.clip(tall * rng.uniform(*RADIUS, len(i)), NARROW, WIDE),
                       np.where(pine, -1, 1) * rng.uniform(*TINT, len(i))])[:, order]
    counts = np.bincount(page, minlength=(SPAN // PAGE) ** 2).astype('<u4')
    data = gzip.compress(counts.tobytes() + np.rint(record * UNIT).astype('<i2').tobytes(), 9, mtime=0)
    (place.ASSETS / 'trees.gz').write_bytes(data)
    print(len(i), 'trees,', round(pine.mean() * 100), '% conifers, height', np.percentile(tall, [5, 50, 95]).round(1),
          'most in a page', counts.max(), len(data), 'bytes')


if __name__ == '__main__':
    bake()
