"""Pack the animals that walk the ground: light meshes, one texture of coats, and
their movements as rows of bone matrices that the vertex shader reads.

Usage: python3 scripts/bake-flyby-animals.py <clone of github.com/offbyone1/fur-loop> <clone of github.com/maxliebscher/animaJS>
Needs numpy, pillow and meshoptimizer. Fur Loop is CC0, on skeletons and movements
by Quaternius (CC0). animaJS is MIT, its notice is assets/birds-LICENSE.txt.
animals.gz: a uint32 with the length of a JSON header, the header, then for each
species the arrays of PARTS and its bones as half floats. An animal looks along +Z.
"""
from pathlib import Path
import gzip
import json
import math
import struct
import sys

import meshoptimizer
import numpy as np
from PIL import Image

ASSETS = Path(__file__).resolve().parents[1] / 'bench/demo-flyby/assets'
# Triangles kept, and the coats with their tile in the texture.
FURRED = {
    'goat': (2000, ['wild', 'pied']),
    'draft-horse': (2600, ['bay']),
    'goose': (1100, ['white']),
    'chicken': (1000, ['red-brown', 'white', 'black']),
    'roe-deer': (1900, ['red-brown']),
    'wild-boar': (1900, ['black-brown']),
}
PLAIN = {'rooster': 'poultry', 'mallard': 'waterbirds', 'german-giant': 'rabbitry', 'wild-rabbit': 'woodlandEdge'}
TILE, GRID = 512, (4, 3)
CLIPS = {'idle': 'Idle', 'eat': 'Eating', 'walk': 'Walk'}
RUNS = {'roe-deer', 'wild-boar'}  # these gallop too
FPS, LEAST = 10, 16  # rows a second, and rows at least in a clip
TENTH = 1e4  # positions are in tenths of a millimetre
SOLE = .02  # m, what is this close to the lowest point is a foot
STANCE = .6
WETTED = .3  # share of a swimming duck's body under water
TYPES = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def pack(path):
    raw = path.read_bytes()
    length = struct.unpack('<I', raw[12:16])[0]
    tree, blob = json.loads(raw[20:20 + length]), raw[28 + length:]

    def read(k):
        a = tree['accessors'][k]
        view = tree['bufferViews'][a['bufferView']]
        kind, width = np.dtype(TYPES[a['componentType']]), WIDTH[a['type']]
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        rows = np.ndarray((a['count'], width), kind, blob, start, (view.get('byteStride', kind.itemsize * width), kind.itemsize))
        return np.maximum(rows / np.iinfo(kind).max, -1) if a.get('normalized') else np.array(rows)
    return tree, read


def turn(q):
    x, y, z, w = q / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def skeleton(tree, read, names):
    """clip name -> bone matrices, one row for each frame and the first again at the end."""
    nodes = tree['nodes']
    parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    skin = tree['skins'][0]
    inverse = read(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)

    def pose(moved):
        done = {}

        def world(i):
            if i not in done:
                n = {**nodes[i], **moved.get(i, {})}
                if 'matrix' in n:
                    raise ValueError('Nodes with a matrix are not read')
                m = np.eye(4)
                m[:3, :3] = turn(np.array(n.get('rotation', [0, 0, 0, 1]), float)) * np.array(n.get('scale', [1, 1, 1]))
                m[:3, 3] = n.get('translation', [0, 0, 0])
                done[i] = world(parent[i]) @ m if i in parent else m
            return done[i]
        return np.array([world(j) @ b for j, b in zip(skin['joints'], inverse)])

    def sample(times, values, t):
        k = int(np.clip(np.searchsorted(times, t, 'right') - 1, 0, max(0, len(times) - 2)))
        if len(times) == 1:
            return values[0]
        u = np.clip((t - times[k]) / (times[k + 1] - times[k]), 0, 1)
        a, b = values[k], values[k + 1]
        return a + ((b if len(a) != 4 or a @ b > 0 else -b) - a) * u  # turn() makes the quaternion whole again

    found = {}
    for clip, name in names.items():
        (animation,) = [a for a in tree['animations'] if a['name'] == name]
        tracks = []
        for c in animation['channels']:
            s = animation['samplers'][c['sampler']]
            if s.get('interpolation', 'LINEAR') == 'CUBICSPLINE':
                raise ValueError('Splines are not read')
            tracks.append((c['target']['node'], c['target']['path'], read(s['input'])[:, 0], read(s['output'])))
        seconds = max(times[-1] for _, _, times, _ in tracks)
        frames = max(LEAST, round(seconds * FPS))
        rows = []
        for f in range(frames):
            moved = {}
            for node, path, times, values in tracks:
                moved.setdefault(node, {})[path] = sample(times, values, f / frames * seconds)
            rows.append(pose(moved))
        found[clip] = (seconds, np.array(rows + rows[:1]))
    return found


def pace(position, joints, weights, clip):
    """m/s at which the feet of a walk stay where they are put: a foot is down for STANCE of the cycle."""
    seconds, bones = clip
    low = position[:, 1] < position[:, 1].min() + SOLE
    p = np.c_[position[low], np.ones(low.sum())]
    at = np.einsum('fvij,vj->fvi', np.einsum('vk,fvkij->fvij', weights[low], bones[:, joints[low]]), p)
    return float(np.median(np.ptp(at[:, :, 2], axis=0)) / (STANCE * seconds))


def furred(source, key, keep):
    tree, read = pack(source / f'animals/{key}/{key}.glb')
    (mesh,) = tree['meshes']
    rows, index, count = [], [], 0
    for p in mesh['primitives']:
        a = {k: read(v) for k, v in p['attributes'].items()}
        n = len(a['POSITION'])
        faces = read(p['indices'])[:, 0].astype(np.uint32)
        if len(faces) > 3 * keep:
            less = np.zeros_like(faces)
            size = meshoptimizer.simplify(less, faces, a['POSITION'].astype(np.float32), target_index_count=3 * keep, target_error=.05)
            faces = less[:size]
        rows.append([a['POSITION'], a['NORMAL'], a['TEXCOORD_0'], np.ones((n, 3)), a['JOINTS_0'], a['WEIGHTS_0'] / a['WEIGHTS_0'].sum(1, keepdims=True)])
        index.append(faces + count)
        count += n
    position, *rest = [np.concatenate(c) for c in zip(*rows)]
    index = np.concatenate(index)
    used, index = np.unique(index, return_inverse=True)
    columns = [c[used] for c in (position, *rest)]
    if columns[2].min() < -1e-3 or columns[2].max() > 1.001:
        raise ValueError(f'{key}: its texture repeats')
    clips = skeleton(tree, read, {**CLIPS, **({'gallop': 'Gallop'} if key in RUNS else {})})
    return columns, index, clips, pace(columns[0], columns[4].astype(int), columns[5], clips['walk'])


def about(point, pitch=0., yaw=0., move=(0, 0, 0)):
    """Turned about a point: a positive pitch lowers what is ahead (+Z)."""
    c, s, cy, sy = math.cos(pitch), math.sin(pitch), math.cos(yaw), math.sin(yaw)
    m = np.eye(4)
    m[:3, :3] = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    m[:3, 3] = np.array(point) - m[:3, :3] @ point + move
    return m


def swell(u, a, b, soft=.08):
    """0, then 1 between a and b."""
    ease = lambda x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, x)))
    return ease((u - a) / soft) * (1 - ease((u - b) / soft))


def plain(source, key, group):
    """The parts of an animaJS model as bones, moved by the few poses below. Its wings are the folded ones."""
    tree, read = pack(source / f'assets/animals-{group}-far.glb')
    (scene,) = [s for s in tree['scenes'] if s['name'] == key]
    spec, wave = scene['extras'], lambda u: math.sin(2 * math.pi * u)
    ahead = lambda p: np.array([-p[2], p[1], p[0]], float)  # +X to +Z
    bird, swims = spec['kind'] == 'bird', key == 'mallard'
    anchors = {k: ahead(spec['anchors'][k]) for k in (('feet', 'neck', 'head') if bird else ('hips',))}
    bones = ['body', 'neck', 'head', 'legL', 'legR'] if bird else ['body']
    rows, index, count = [], [], 0

    def add(node, bone, shift=0.):
        nonlocal count
        at = np.array(node.get('matrix', np.eye(4).ravel()), float).reshape(4, 4)
        for p in tree['meshes'][node['mesh']]['primitives']:
            a = p['attributes']
            position = np.array([ahead(v) for v in read(a['POSITION']) + at[3, :3]]) + [shift, 0, 0]
            n = len(position)
            rows.append([position, np.array([ahead(v) for v in read(a['NORMAL'])]), np.zeros((n, 2)), read(a['COLOR_0'])[:, :3],
                         np.tile([bones.index(bone), 0, 0, 0], (n, 1)), np.tile([1., 0, 0, 0], (n, 1))])
            index.append((read(p['indices'])[:, 0] if 'indices' in p else np.arange(n)).astype(int) + count)
            count += n
    for i in scene['nodes']:
        part = tree['nodes'][i]['extras']['part']
        if part in ('feet', 'tibia', 'shank'):
            for bone, side in (('legL', 1), ('legR', -1)) if not swims else ():
                add(tree['nodes'][i], bone, side * spec['anchors']['width'][0] * .334)  # where animaJS stands them
        elif not part.startswith(('arm', 'hand')):
            add(tree['nodes'][i], part if part in bones else 'body')
    columns = [np.concatenate(c) for c in zip(*rows)]
    body = columns[0][columns[4][:, 0] == 0][:, 1]
    foot = np.array([0, -(body.min() + WETTED * np.ptp(body)) if swims else -spec['foot'], 0])
    up = np.eye(4)
    up[:3, 3] = foot

    def rooster(clip, u):
        hips, neck, head = anchors['feet'], anchors['neck'], anchors['head']
        peck = swell(u, .15, .8) * (.86 + .14 * abs(wave(3 * u))) if clip == 'eat' else 0
        crow = swell(u, .3, .75) if clip == 'crow' else 0
        nod = .012 * wave(2 * u) if clip == 'walk' else 0
        trunk = about(hips, .75 * peck - .22 * crow)
        throat = trunk @ about(neck, 1.05 * peck - .25 * crow, move=(0, 0, nod))
        skull = throat @ about(head, .1 * peck - .35 * crow, .5 * wave(u) if clip == 'idle' else 0)
        swing = lambda s: about(hips, s * .42 * wave(u), move=(0, .022 * max(0, -s * math.cos(2 * math.pi * u)), 0)) if clip == 'walk' else np.eye(4)
        return [trunk, throat, skull, swing(1), swing(-1)]

    def mallard(clip, u):
        dip = swell(u, .2, .75) if clip == 'eat' else 0
        trunk = about((0, 0, 0), 1.25 * dip + .02 * wave(u))
        throat = trunk @ about(anchors['neck'], .35 * dip)
        return [trunk, throat, throat @ about(anchors['head'], 0, .35 * wave(u) if clip == 'idle' else 0), trunk, trunk]

    def rabbit(clip, u):
        leap = max(0., wave(u * .5 / .6)) if u < .6 else 0.  # in the air for six tenths of a hop
        nibble = .1 + .03 * wave(6 * u) if clip == 'eat' else 0
        return [about(anchors['hips'], nibble if clip != 'walk' else -.28 * math.cos(math.pi * u / .6) * (u < .6), move=(0, .22 * spec['span'] * leap, 0) if clip == 'walk' else (0, 0, 0))]

    poses = dict(rooster=rooster, mallard=mallard).get(key, rabbit)
    seconds = dict(idle=4., eat=3., walk={'rooster': .7, 'mallard': 2.}.get(key, .6))
    if key == 'rooster':
        seconds['crow'] = 3.
    clips = {}
    for clip, long in seconds.items():
        frames = max(LEAST, round(long * FPS))
        clips[clip] = (long, np.array([[up @ m for m in poses(clip, f % frames / frames)] for f in range(frames + 1)]))
    speed = {'rooster': .5, 'mallard': .25}.get(key, .9)
    if key == 'rooster':
        speed = pace(columns[0], columns[4].astype(int), columns[5], clips['walk'])
    return columns, np.concatenate(index), clips, speed


def main(fur, anima):
    atlas, tile = Image.new('RGBA', (TILE * GRID[0], TILE * GRID[1])), 0
    header, body = {}, b''
    whole = lambda a, kind, top: np.clip(np.round(a * top), np.iinfo(kind).min, np.iinfo(kind).max).astype(kind)
    for key in [*FURRED, *PLAIN]:
        coats = []
        if key in FURRED:
            keep, names = FURRED[key]
            columns, index, clips, speed = furred(fur, key, keep)
            for name in names:
                coat = Image.open(fur / f'animals/{key}/{key}-{name}.png').convert('RGBA').resize((TILE, TILE), Image.Resampling.LANCZOS)
                atlas.paste(coat, (tile % GRID[0] * TILE, tile // GRID[0] * TILE))
                coats.append(tile)
                tile += 1
        else:
            columns, index, clips, speed = plain(anima, key, PLAIN[key])
        position, normal, uv, tint, joints, weights = columns
        n = len(position)
        pad = lambda a, kind: np.c_[a, np.zeros(n, kind)].astype(kind)
        bones = np.concatenate([rows for _, rows in clips.values()])
        row, spans = 0, {}
        for name, (seconds, rows) in clips.items():
            spans[name] = [row, len(rows) - 1, round(float(seconds), 3)]
            row += len(rows)
        arrays = [index.astype('<u4'), pad(whole(position, '<i2', TENTH), '<i2'), whole(uv, '<u2', 65535), pad(whole(normal, 'i1', 127), 'i1'),
                  pad(whole(np.sqrt(tint), 'u1', 255), 'u1'), joints.astype('u1'), whole(weights, 'u1', 255), bones[:, :, :3].astype('<f2')]
        high = position[:, 1].max() + (0 if key in FURRED else clips['idle'][1][0, 0, 1, 3])
        header[key] = dict(vertices=n, indices=len(index), bones=bones.shape[1], rows=row, clips=spans, speed=round(speed, 3), coats=coats,
                           size=[round(float(np.ptp(position[:, 0])), 2), round(float(high), 2), round(float(np.ptp(position[:, 2])), 2)])
        block = b''.join(a.tobytes() for a in arrays)
        body += block + b'\0' * (-len(block) % 4)
        print(key, len(index) // 3, 'triangles', n, 'vertices', header[key])
    text = json.dumps(header, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    (ASSETS / 'animals.gz').write_bytes(gzip.compress(struct.pack('<I', len(text)) + text + body, 9, mtime=0))
    atlas.save(ASSETS / 'animal-coats.webp', quality=86, method=6)
    for name in ('animals.gz', 'animal-coats.webp'):
        print(name, (ASSETS / name).stat().st_size)


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:3]))
