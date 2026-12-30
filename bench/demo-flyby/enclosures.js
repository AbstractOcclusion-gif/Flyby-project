import * as T from 'three';
import {loadPacked} from './coast.js';
import {buildFence, buildGate, fenceMaterial, fenceSink, gateLeaves} from './garden-fences.js';
import {buildPillars, buildWall, pillarWidth, wallHalf, wallMaterial} from './garden-walls.js';
import {createBushes, growHedge, HEDGE_REACH, loadHedgeSkins} from './garden-hedges.js';

// What encloses the gardens and the fields: hedges, walls, fences and gates of
// scripts/bake-flyby-boundaries.py. The square is cut in chunks. Each is built
// when the camera first comes near it, one a frame, on the ground as it is drawn.
const CHUNK = 400, // m
  RANGE = {walls: 800, fences: 240}, // m from a chunk's bounds
  LAID = {hedge: 2, laid: true}, // the hedges of a hand-made site
  CLEAR = 0.25, // m kept from a carriageway or a house
  SHORE = 1.5, // m of altitude: under it are beaches and quays
  OWN = 6, // m around a hand-made site, which has its own hedges and fences
  SHORTEST = 0.8, // m
  SOLID = 6; // m between two sections of what stops a walker

export function decodeEnclosures(buffer) {
  const {styles, runs, gates} = JSON.parse(new TextDecoder().decode(buffer));
  const points = (flat) => Array.from({length: flat.length / 2}, (_, i) => ({x: flat[2 * i], z: flat[2 * i + 1]}));
  return {
    runs: runs.map(([style, ...flat]) => ({style: styles[style], points: points(flat)})),
    gates: gates.map(({line, ...gate}) => {
      const [a, b] = points(line);
      return {...gate, a, b};
    }),
  };
}
export async function loadEnclosures(url) {
  const [buffer, skins] = await Promise.all([loadPacked(url), loadHedgeSkins()]);
  return {...decodeEnclosures(buffer), skins};
}

// A run cut where a road, a house or a hand-made site takes its place.
export function clearLines(points, free, step = 1) {
  const lines = [];
  let current = null;
  const seed = [points[0].x, points[0].z];
  const close = () => {
    if (current?.length > 1 && lengthOf(current) >= SHORTEST) lines.push(createLine(current, seed));
    current = null;
  };
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]],
      steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const p = {x: T.MathUtils.lerp(a.x, b.x, k / steps), z: T.MathUtils.lerp(a.z, b.z, k / steps), corner: k === 0 || k === steps};
      if (free(p.x, p.z)) (current ??= []).push(p);
      else close();
    }
  }
  close();
  return lines;
}
const lengthOf = (points) => points.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) : 0), 0);
function createLine(fine, seed) {
  // Corners, and the ends that a gap left.
  const points = fine.filter((p, i) => p.corner || !i || i === fine.length - 1);
  return {
    seed,
    // Sections about `step` m apart, corners included. ax, az: the way along, halved at a corner.
    *stations(step) {
      for (let i = 0; i < points.length; i++) {
        const p = points[i],
          [from, to] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
        const legs = [[from, p], [p, to]].map(([a, b]) => [b.x - a.x, b.z - a.z, Math.hypot(b.x - a.x, b.z - a.z)]).filter((l) => l[2]);
        const sum = legs.reduce(([x, z], l) => [x + l[0] / l[2], z + l[1] / l[2]], [0, 0]),
          size = Math.hypot(...sum) || 1;
        const reach = i ? Math.hypot(p.x - from.x, p.z - from.z) : 0,
          steps = Math.max(1, Math.round(reach / step));
        for (let k = 1; i && k < steps; k++)
          yield {
            x: T.MathUtils.lerp(from.x, p.x, k / steps), z: T.MathUtils.lerp(from.z, p.z, k / steps),
            ax: (p.x - from.x) / reach, az: (p.z - from.z) / reach, step: reach / steps, first: false, last: false,
          };
        yield {x: p.x, z: p.z, ax: sum[0] / size, az: sum[1] / size, step: reach / steps, first: !i, last: i === points.length - 1};
      }
    },
  };
}

const sinks = () => ({
  walls: {position: [], normal: [], uv: [], paint: [], skin: [], index: []},
  fences: fenceSink(),
});
const WIDTH = {position: 3, normal: 3, uv: 2, paint: 3};
const widthOf = (part, name) => WIDTH[name] ?? (part === 'walls' ? 3 : 4);

export function createEnclosures({scene, data, world, height, site, shared, lighting}) {
  const materials = {
    walls: wallMaterial(shared, lighting),
    fences: fenceMaterial(shared, lighting),
  };
  const group = new T.Group();
  group.name = 'Enclosures';
  scene.add(group);
  const hedges = createBushes(scene, data.skins, shared, lighting);
  const own = site && new T.Box2().setFromPoints([...site.fences, ...site.hedges].flat().map(([x, z]) => new T.Vector2(x, z))).expandByScalar(OWN),
    spot = new T.Vector2();
  const free = (x, z) =>
    world.roadGap(x, z) > CLEAR && height(x, z) > SHORE && !world.cleared?.(x, z) && !own?.containsPoint(spot.set(x, z));
  // The chunk of a run is that of its middle.
  const chunks = new Map();
  const chunkAt = ({x, z}) => {
    const [i, j] = [Math.floor(x / CHUNK), Math.floor(z / CHUNK)],
      key = `${i}/${j}`;
    if (!chunks.has(key)) chunks.set(key, {x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK, runs: [], gates: [], bushes: [], meshes: null});
    return chunks.get(key);
  };
  const laid = (site?.hedges ?? []).map((points) => ({style: LAID, points: points.map(([x, z]) => ({x, z}))}));
  for (const run of [...data.runs, ...laid]) chunkAt(run.points[run.points.length >> 1]).runs.push(run);
  for (const gate of data.gates) chunkAt(gate.a).gates.push(gate);
  const gateFree = ({a, b}) => free(a.x, a.z) && free(b.x, b.z);
  // Between the pillars, where the leaves hang.
  function opening(gate) {
    const {a, b} = gate,
      t = pillarWidth / Math.hypot(b.x - a.x, b.z - a.z),
      at = (u) => ({x: T.MathUtils.lerp(a.x, b.x, u), z: T.MathUtils.lerp(a.z, b.z, u)});
    return {...gate, a: at(t), b: at(1 - t)};
  }
  function build(chunk) {
    const into = sinks();
    for (const {style, points} of chunk.runs)
      for (const line of clearLines(points, style.laid ? () => true : free)) {
        if (style.base) buildWall(line, style, height, into.walls);
        if (style.panel) buildFence(line, style, height, into.fences);
        if (style.hedge) growHedge(line, style, height, chunk.bushes, style.base ? wallHalf(style.base) : style.panel ? 0 : null);
      }
    for (const gate of chunk.gates.filter(gateFree)) {
      buildPillars(gate, height, into.walls);
      buildGate(opening(gate), height, into.fences);
    }
    chunk.meshes = {};
    for (const [part, {index, ...attributes}] of Object.entries(into)) {
      if (!index.length) continue;
      const geometry = new T.BufferGeometry();
      for (const [name, values] of Object.entries(attributes))
        geometry.setAttribute(name, new T.Float32BufferAttribute(values, widthOf(part, name)));
      geometry.setIndex(index);
      geometry.computeBoundingSphere();
      const mesh = new T.Mesh(geometry, materials[part]);
      group.add(mesh);
      chunk.meshes[part] = mesh;
    }
  }
  // Upright triangles where a walker or a car is stopped. Wild hedges and wire let through.
  function solids() {
    const position = [];
    const face = (p, q, high) => {
      const [y0, y1] = [height(p.x, p.z), height(q.x, q.z)];
      position.push(p.x, y0, p.z, q.x, y1, q.z, q.x, y1 + high, q.z, p.x, y0, p.z, q.x, y1 + high, q.z, p.x, y0 + high, p.z);
    };
    for (const {style, points} of data.runs) {
      const high = Math.max((style.low ?? 0) + (style.high ?? 0), style.hedge ?? 0);
      if (style.wild || style.panel === 'wire') continue;
      for (const line of clearLines(points, free)) {
        let previous;
        for (const s of line.stations(SOLID)) {
          if (previous) face(previous, s, high);
          previous = s;
        }
      }
    }
    for (const gate of data.gates.filter(gateFree)) {
      const inner = opening(gate);
      face(gate.a, inner.a, gate.high);
      face(inner.b, gate.b, gate.high);
      for (const [p, q] of gateLeaves(inner)) face(p, q, gate.high);
    }
    return new T.Float32BufferAttribute(position, 3);
  }
  group.userData.solids = solids;
  let version = 0;
  return {
    group,
    hedges,
    build,
    chunks,
    solids,
    update(camera, on, eco) {
      const p = camera.position;
      group.visible = hedges.group.visible = on;
      if (!on) return;
      let nearest = null;
      const close = [];
      for (const chunk of chunks.values()) {
        const away = Math.hypot(Math.max(0, Math.abs(p.x - chunk.x) - CHUNK / 2), Math.max(0, Math.abs(p.z - chunk.z) - CHUNK / 2));
        if (!chunk.meshes) {
          if (away < RANGE.walls && (!nearest || away < nearest.away)) nearest = {away, chunk};
          continue;
        }
        for (const [part, mesh] of Object.entries(chunk.meshes)) mesh.visible = away < RANGE[part];
        if (away < HEDGE_REACH) close.push([away, chunk]);
      }
      if (nearest) {
        build(nearest.chunk);
        version++;
      }
      close.sort((a, b) => a[0] - b[0]);
      hedges.update(camera, close.map(([, chunk]) => chunk), version, eco);
    },
    dispose() {
      group.removeFromParent();
      for (const {geometry} of group.children) geometry.dispose();
      for (const material of Object.values(materials)) material.dispose();
      hedges.dispose();
      for (const skin of Object.values(data.skins)) skin.dispose();
    },
  };
}
