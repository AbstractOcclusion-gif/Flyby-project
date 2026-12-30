"""Pack the birds of the sky: five species of animaJS, one light mesh each.

Usage: python3 scripts/bake-flyby-birds.py <clone of github.com/maxliebscher/animaJS>
animaJS is MIT, (c) 2026 maxliebscher: its notice is bench/demo-flyby/assets/birds-LICENSE.txt.
birds.gz: a uint32 with the length of a JSON header, the header, then for each
species its floats: position, normal, linear colour, joint. A bird looks along +X.
"""
from pathlib import Path
import gzip
import json
import shutil
import struct
import sys

import numpy as np

ASSETS = Path(__file__).resolve().parents[1] / 'bench/demo-flyby/assets'
SPECIES = {'buzzard': 'raptors', 'red-kite': 'raptors', 'barn-swallow': 'farmland', 'swift': 'streets', 'starling': 'farmland'}
# Joint of each part, the same numbers as in birds.js. Legs are tucked away in flight.
JOINTS = {'body': 0, 'head': 0, 'mantle': 0, 'tail': 0, 'armL': 1, 'handL': 2, 'armR': 3, 'handR': 4}
TYPES = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
WIDTH = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}


def pack(path):
    raw = path.read_bytes()
    length = struct.unpack('<I', raw[12:16])[0]
    tree = json.loads(raw[20:20 + length])
    blob = raw[28 + length:]

    def read(k):
        a = tree['accessors'][k]
        view = tree['bufferViews'][a['bufferView']]
        kind, width = np.dtype(TYPES[a['componentType']]), WIDTH[a['type']]
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        rows = np.ndarray((a['count'], width), kind, blob, start, (view.get('byteStride', kind.itemsize * width), kind.itemsize))
        return np.maximum(rows / np.iinfo(kind).max, -1) if a.get('normalized') else np.array(rows)
    return tree, read


def bird(tree, read, key):
    rows, index, pivots, count = [], [], {}, 0
    nodes = {n['name'][len(key) + 1:]: n for n in tree['nodes'] if n['name'].startswith(key + '-')}
    for part, joint in JOINTS.items():
        node = nodes[part]
        at = np.array(node.get('matrix', np.eye(4).ravel()), float).reshape(4, 4)
        if not np.allclose(at[:3, :3], np.eye(3)):
            raise ValueError(f'{key} {part} is turned')
        if joint:
            pivots[joint] = np.round(at[3, :3], 5).tolist()
        for p in tree['meshes'][node['mesh']]['primitives']:
            a = p['attributes']
            position = read(a['POSITION']) + at[3, :3]
            rows.append(np.hstack([position, read(a['NORMAL']), read(a['COLOR_0'])[:, :3], np.full((len(position), 1), joint)]))
            index.append(read(p['indices']).astype(int).ravel() + count if 'indices' in p else np.arange(count, count + len(position)))
            count += len(position)
    return np.vstack(rows).astype('<f4'), np.concatenate(index), [pivots[k] for k in sorted(pivots)]


def main(source):
    header, body = {}, b''
    for key, group in SPECIES.items():
        rows, index, pivots = bird(*pack(source / f'assets/animals-{group}-far.glb'), key)
        header[key] = dict(vertices=len(rows), indices=len(index), pivots=pivots)
        body += rows.tobytes() + index.astype('<u4').tobytes()
        print(key, len(rows), 'vertices', len(index) // 3, 'triangles, span', round(float(np.ptp(rows[:, 2])), 2), 'm')
    text = json.dumps(header, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    out = ASSETS / 'birds.gz'
    out.write_bytes(gzip.compress(struct.pack('<I', len(text)) + text + body, 9, mtime=0))
    shutil.copy(source / 'LICENSE', ASSETS / 'birds-LICENSE.txt')
    print(out.name, out.stat().st_size)


if __name__ == '__main__':
    main(Path(sys.argv[1]))
