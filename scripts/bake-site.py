"""Pack a private site into one file for the offline build: its models with
smaller textures, and its layout in flight metres.

  python3 scripts/bake-site.py <site folder> <starts.json> <out.glb>

The folder holds public/data/models.json, pools.json, one *-layout.json and the
models they name, with its tree survey in tiles. starts.json gives the place, the label and the flight,
walk and drive starts. The output belongs in private-assets/, out of Git. The
code that draws it is bench/demo-flyby/site.js. Needs numpy, pillow and pyproj.
"""
import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from pyproj import Transformer

import flyby_place as place

LARGE = 4  # m, models at least this long keep the finer textures
SIDES = {True: (1024, 1024), False: (1024, 512)}  # px of the colour and of the normal map
QUALITY = 88
WOOD, SLATE = (.195, .103, .042), (.153, .153, .138)  # linear, the site's stand-in for a building without a model
CONCRETE, COPING, BASIN = (.479, .445, .381), (.694, .651, .571), (.212, .376, .418)
WALL, RIM, SLAB = .25, .5, .08  # m, a pool's wall, the width of its coping and its thickness
TREE_GAP = 1.5  # m of clear ground around a model
project = Transformer.from_crs(4326, 2154, always_xy=True).transform


def spot(lat, lon):
    x, y = project(lon, lat)
    return round(x - place.EAST, 2), round(place.NORTH - y, 2)


class Glb:
    def __init__(self):
        self.data = bytearray()
        self.doc = dict(asset=dict(version='2.0'), scene=0, scenes=[], nodes=[], meshes=[], materials=[], textures=[],
                        images=[], samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)],
                        accessors=[], bufferViews=[])

    def view(self, raw):
        self.data += b'\0' * (-len(self.data) % 4)
        self.doc['bufferViews'].append(dict(buffer=0, byteOffset=len(self.data), byteLength=len(raw)))
        self.data += raw
        return len(self.doc['bufferViews']) - 1

    def accessor(self, array, kind):
        array = np.ascontiguousarray(array)
        entry = dict(bufferView=self.view(array.tobytes()), count=len(array), type=kind,
                     componentType={'f': 5126, 'I': 5125}[array.dtype.char])
        if kind == 'VEC3':
            entry.update(min=array.min(0).tolist(), max=array.max(0).tolist())
        self.doc['accessors'].append(entry)
        return len(self.doc['accessors']) - 1

    def texture(self, image, side):
        image = image.convert('RGB')
        if max(image.size) > side:
            image = image.resize((side, side), Image.Resampling.LANCZOS)
        body = io.BytesIO()
        image.save(body, 'JPEG', quality=QUALITY)
        self.doc['images'].append(dict(bufferView=self.view(body.getvalue()), mimeType='image/jpeg'))
        self.doc['textures'].append(dict(source=len(self.doc['images']) - 1, sampler=0))
        return dict(index=len(self.doc['textures']) - 1)

    def mesh(self, name, extras, position, normal, index, uv=None, colour=None, maps=None, side=None):
        surface = dict(baseColorFactor=[*(colour or (1, 1, 1)), 1], metallicFactor=0)
        material = dict(pbrMetallicRoughness=surface, doubleSided=True)
        if maps:
            surface['baseColorTexture'] = self.texture(maps[0], side[0])
            if maps[1]:
                material['normalTexture'] = self.texture(maps[1], side[1])
        self.doc['materials'].append(material)
        attributes = dict(POSITION=self.accessor(position.astype('f'), 'VEC3'), NORMAL=self.accessor(normal.astype('f'), 'VEC3'))
        if uv is not None:
            attributes['TEXCOORD_0'] = self.accessor(uv.astype('f'), 'VEC2')
        self.doc['meshes'].append(dict(primitives=[dict(attributes=attributes, material=len(self.doc['materials']) - 1,
                                                        indices=self.accessor(index.astype('I'), 'SCALAR'))]))
        self.doc['nodes'].append(dict(name=name, mesh=len(self.doc['meshes']) - 1, extras=extras))

    def save(self, path, extras):
        self.doc['scenes'] = [dict(nodes=list(range(len(self.doc['nodes']))), extras=extras)]
        self.doc['buffers'] = [dict(byteLength=len(self.data))]
        text = json.dumps(self.doc, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        self.data += b'\0' * (-len(self.data) % 4)
        path.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(self.data)) +
                         struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(self.data), b'BIN\0') + self.data)


def read(path):
    """Position, normal, UV, triangles, colour and normal map of a one-mesh GLB."""
    raw = path.read_bytes()
    size = struct.unpack('<I', raw[12:16])[0]
    doc, body = json.loads(raw[20:20 + size]), raw[28 + size:]

    def view(k):
        v = doc['bufferViews'][k]
        return body[v.get('byteOffset', 0):][:v['byteLength']], v.get('byteStride')

    def array(k):
        a = doc['accessors'][k]
        width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        kind = np.dtype({5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']])
        data, stride = view(a['bufferView'])
        packed = width * kind.itemsize
        rows = np.ndarray((a['count'], width), kind, data, a.get('byteOffset', 0), (stride or packed, kind.itemsize))
        return rows.copy()

    parts = [(n, p) for n in doc['nodes'] if 'mesh' in n for p in doc['meshes'][n['mesh']]['primitives']]
    if len(parts) != 1:
        raise ValueError(f'{path.name}: one mesh expected, {len(parts)} found')
    node, part = parts[0]
    if any(key in node for key in ('matrix', 'rotation')):
        raise ValueError(f'{path.name}: apply its transform first')
    scale = np.array(node.get('scale', [1, 1, 1]))
    position, normal = array(part['attributes']['POSITION']) * scale, array(part['attributes']['NORMAL']) / scale
    normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-9)[:, None]
    material = doc['materials'][part['material']]

    def image(ref):
        if not ref:
            return None
        data, _ = view(doc['images'][doc['textures'][ref['index']]['source']]['bufferView'])
        return Image.open(io.BytesIO(data))

    index = array(part['indices'])[:, 0]
    return position, normal, array(part['attributes']['TEXCOORD_0']), index, (
        image(material['pbrMetallicRoughness'].get('baseColorTexture')), image(material.get('normalTexture')))


def boxes(parts):
    """Position, normal and triangles of boxes given as centre and size."""
    corners = np.array([[x, y, z] for x in (-.5, .5) for y in (-.5, .5) for z in (-.5, .5)])
    faces = {(-1, 0, 0): (0, 1, 3, 2), (1, 0, 0): (4, 6, 7, 5), (0, -1, 0): (0, 4, 5, 1),
             (0, 1, 0): (2, 3, 7, 6), (0, 0, -1): (0, 2, 6, 4), (0, 0, 1): (1, 5, 7, 3)}
    position, normal, index = [], [], []
    for centre, size in parts:
        for n, face in faces.items():
            k = len(position)
            position += [corners[c] * size + centre for c in face]
            normal += [n] * 4
            index += [k, k + 1, k + 2, k, k + 2, k + 3]
    return np.array(position), np.array(normal, 'f'), np.array(index)


def stand_in(glb, x, z, yaw):
    """A plain stable, 10 by 5 m, until its model exists."""
    extras = dict(x=x, z=z, yaw=yaw, w=10, d=5, h=4.5)
    glb.mesh('stand-in', extras, *boxes([((0, 1.5, 0), (10, 3, 5))]), colour=WOOD)
    ridge = np.array([[-5.3, 3, -2.8], [5.3, 3, -2.8], [5.3, 4.5, 0], [-5.3, 4.5, 0],
                      [-5.3, 3, 2.8], [5.3, 3, 2.8], [5.3, 4.5, 0], [-5.3, 4.5, 0]], 'f')
    slope = np.array([0, 2.8, 1.5]) / np.hypot(2.8, 1.5)
    normal = np.array([slope * [1, 1, -1]] * 4 + [slope] * 4)
    gables = np.array([[-5, 3, -2.5], [-5, 3, 2.5], [-5, 4.35, 0], [5, 3, -2.5], [5, 3, 2.5], [5, 4.35, 0]], 'f')
    glb.mesh('stand-in roof', dict(x=x, z=z, yaw=yaw), np.concatenate([ridge, gables]),
             np.concatenate([normal, [[-1, 0, 0]] * 3, [[1, 0, 0]] * 3]),
             np.array([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 8, 9, 10, 11, 13, 12]), colour=SLATE)


def basin(glb, x, z, pool):
    """Yaw is clockwise from north there, and the parts run along x here."""
    length, width, depth, rim = pool['lengthM'], pool['widthM'], pool['depthM'], pool['rimHeightM']
    yaw = 90 - pool['yawDeg']
    extras = dict(x=x, z=z, yaw=yaw)
    shell = [((0, rim - depth - WALL / 2, 0), (length, WALL, width))]
    coping = []
    for s in (-1, 1):
        shell += [((s * (length + WALL) / 2, rim - depth / 2, 0), (WALL, depth, width + 2 * WALL)),
                  ((0, rim - depth / 2, s * (width + WALL) / 2), (length, depth, WALL))]
        coping += [((s * (length / 2 + WALL + RIM / 2), rim + SLAB / 2, 0), (RIM, SLAB, width + 2 * WALL + 2 * RIM)),
                   ((0, rim + SLAB / 2, s * (width / 2 + WALL + RIM / 2)), (length + 2 * WALL, SLAB, RIM))]
    glb.mesh('basin', extras, *boxes(shell), colour=BASIN)
    glb.mesh('coping', extras, *boxes(coping), colour=COPING)
    return dict(x=x, z=z, yaw=yaw, long=length / 2, short=width / 2, wall=WALL, coping=RIM, rim=rim, depth=depth, below=pool['waterBelowRimM'])


def floors(data):
    """Where the surveyed houses stand: x, z and the height of their floor."""
    found = []
    for tile in data.glob('*/tiles/*'):
        area = json.loads((tile.parents[1] / 'area.json').read_text())
        _, east, north = tile.name.split('_')
        half = area['tileSizeM'] / 2
        for b in json.loads((tile / 'blueprints.json').read_text())['buildings']:
            a, c = b['rect']['center']
            found.append((int(east) + half + a - place.EAST, place.NORTH - int(north) - half + c, area['minElevationM'] + b['floorY']))
    return found


def main(folder, starts, out):
    data = folder / 'public/data'
    load = lambda name: json.loads((data / name).read_text())
    (laid,), glb = data.glob('*-layout.json'), Glb()
    layout = json.loads(laid.read_text())
    clear, hide, pads = [], [], {}
    for m in load('models.json')['models']:
        if not m['visible']:
            continue
        x, z = spot(m['lat'], m['lon'])
        position, normal, uv, index, maps = read(folder / 'public' / m['url'].lstrip('/'))
        lo, hi = position.min(0), position.max(0)
        scale = m['lengthM'] / max(hi[0] - lo[0], hi[2] - lo[2]) * m['scale']
        position = (position - [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]) * scale
        w, h, d = ((hi - lo) * scale).round(2).tolist()
        extras = dict(x=x, z=z, yaw=m['yawDeg'], w=w, d=d, h=h, up=m['yOffsetM'])
        if m.get('levelGround'):
            extras['pad'] = pads[m['id']] = dict(margin=m['levelMarginM'], blend=m['levelBlendM'],
                                                 **({'with': m['levelWith']} if 'levelWith' in m else {}))
        if m.get('hideBuildingsWithinM'):
            hide.append([x, z, m['hideBuildingsWithinM']])
            # It takes the floor of the house it replaces.
            gap, floor = min((np.hypot(a - x, c - z), y) for a, c, y in floors(data))
            if 'pad' in extras and gap < m['hideBuildingsWithinM']:
                extras['pad']['y'] = round(floor, 2)
        clear.append([x, z, round(np.hypot(w, d) / 2 + TREE_GAP, 1)])
        glb.mesh(m['id'], extras, position, normal, index, uv, maps=maps, side=SIDES[m['lengthM'] >= LARGE])
        print(m['id'], (x, z), 'size', (w, h, d))
    pools = [basin(glb, *spot(p['lat'], p['lon']), p) for p in load('pools.json')['pools']]
    clear += [[p['x'], p['z'], round(np.hypot(p['long'], p['short']) + TREE_GAP, 1)] for p in pools]
    ox, oz = spot(layout['origin']['lat'], layout['origin']['lon'])
    at = lambda points: [[round(ox + a, 2), round(oz + b, 2)] for a, b in points]
    for s in layout['structures']:
        (x, z), = at([(s['x'], s['z'])])
        stand_in(glb, x, z, s['yawDeg'])
        clear.append([x, z, 7])
    trees = {}
    for tile in data.glob('*/tiles/*'):
        meta = tile.name.split('_')
        rows = np.array(json.loads((tile / 'trees.json').read_text())['data']).reshape(-1, 7)
        for row in rows[np.isin(rows[:, 6], layout['erasedTrees'])]:
            trees[int(row[6])] = [round(int(meta[1]) + 200 + row[0] - place.EAST, 1), round(place.NORTH - int(meta[2]) - 200 + row[1], 1)]
    if len(trees) != len(layout['erasedTrees']):
        raise ValueError('An erased tree is not in the survey')
    clear += [[x, z, 2.5] for x, z in trees.values()]
    runs = lambda kind: [at(r['points']) for r in layout['boundaries']['runs'] if r['kind'] == kind]
    glb.save(out, dict(**json.loads(starts.read_text()), clear=clear, hide=hide, pools=pools,
                       streams=[dict(points=at(r['points']), half=r['widthM'] / 2) for r in layout['rivers']],
                       hedges=runs('hedge'), fences=runs('electric'),
                       trees=[dict(x=at([(p['x'], p['z'])])[0][0], z=at([(p['x'], p['z'])])[0][1], conifer=p['kind'] == 'pine')
                              for p in layout['plants']]))
    print(out.name, out.stat().st_size, 'bytes')


main(*map(Path, sys.argv[1:4]))
