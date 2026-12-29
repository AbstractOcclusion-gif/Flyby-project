import {MathUtils} from 'three';
import {BAY, SOUTH} from './coast.js';

// Cuts every stream into the ground: level from bank to bank, and only ever down
// along its way, in falls and pools where it is steep. The levels come from
// scripts/flyby_streams.py, which describes a record.
const RECORD = 7,
  UNITS = [4, 32]; // per metre, of the positions and of the levels
const BED = {
  margin: 0.9, // m of level ground beyond the water, under its stones
  bank: 2.5, // m over which the cut eases back into the ground
  // As for a road (road-grade.js): what a coarser ring can hold, in its own cells.
  cellFlat: 0.75,
  cellEase: 1.5,
  maxCell: 3, // m, coarser rings keep the surveyed ground
  deepest: 1, // m below the ground drawn along its middle, which a road beside it may have raised
  road: [0.5, 1.7], // m from a carriageway over which the stream takes over from it
};
const CELL = 16, // m, the squares that list the pieces near them
  SIZE = BAY / CELL;

// Level at the points of a line drawn by hand, from the ground under it: it never climbs.
export function runDown(points, heightAt) {
  const ground = points.map(([x, z]) => heightAt(x, z)),
    way = ground[0] < ground.at(-1) ? -1 : 1; // either end may be the source
  const falling = ground.slice();
  for (let k = way > 0 ? 1 : falling.length - 2; k >= 0 && k < falling.length; k += way)
    falling[k] = Math.min(falling[k], falling[k - way]);
  return falling;
}

export function createStreamBeds(buffer, drawn = []) {
  const packed = new Int16Array(buffer);
  if (packed.length % RECORD) throw Error('Invalid stream beds');
  const added = drawn.flatMap(({points, levels, half}) =>
    points.slice(1).map((b, k) => [...points[k], ...b, levels[k], levels[k + 1], half]),
  );
  const baked = packed.length / RECORD,
    count = baked + added.length,
    pieces = new Float32Array(count * RECORD);
  for (let k = 0; k < packed.length; k++) {
    const level = k % RECORD === 4 || k % RECORD === 5;
    pieces[k] = packed[k] / UNITS[level ? 1 : 0];
  }
  added.forEach((piece, k) => pieces.set(piece, (baked + k) * RECORD));
  // Two passes: count the pieces of each square, then list them.
  const starts = new Uint32Array(SIZE * SIZE + 1);
  const visit = (each) => {
    for (let k = 0; k < count; k++) {
      const [ax, az, bx, bz, , , half] = pieces.subarray(k * RECORD, (k + 1) * RECORD),
        reach = half + Math.max(BED.margin, BED.maxCell * BED.cellFlat) + Math.max(BED.bank, BED.maxCell * BED.cellEase),
        column = (x) => MathUtils.clamp(Math.floor((x + BAY / 2) / CELL), 0, SIZE - 1),
        row = (z) => column(z - SOUTH);
      for (let j = row(Math.min(az, bz) - reach); j <= row(Math.max(az, bz) + reach); j++)
        for (let i = column(Math.min(ax, bx) - reach); i <= column(Math.max(ax, bx) + reach); i++) each(j * SIZE + i, k);
    }
  };
  visit((square) => starts[square + 1]++);
  for (let n = 0; n < SIZE * SIZE; n++) starts[n + 1] += starts[n];
  const next = starts.slice(),
    lists = new Uint32Array(starts[SIZE * SIZE]);
  visit((square, k) => (lists[next[square]++] = k));

  // The level of the piece whose bank (x, z) is deepest inside. Allocates nothing.
  return function sample(x, z, out) {
    const i = Math.floor((x + BAY / 2) / CELL),
      j = Math.floor((z - SOUTH + BAY / 2) / CELL);
    if (i < 0 || j < 0 || i >= SIZE || j >= SIZE) return false;
    let edge = Infinity;
    for (let n = starts[j * SIZE + i], end = starts[j * SIZE + i + 1]; n < end; n++) {
      const at = lists[n] * RECORD,
        ax = pieces[at],
        az = pieces[at + 1],
        dx = pieces[at + 2] - ax,
        dz = pieces[at + 3] - az;
      const t = MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / Math.max(dx * dx + dz * dz, 1e-4), 0, 1),
        beyond = Math.hypot(ax + dx * t - x, az + dz * t - z) - pieces[at + 6];
      if (beyond >= edge) continue;
      edge = beyond;
      out.level = MathUtils.lerp(pieces[at + 4], pieces[at + 5], t);
      out.x = ax + dx * t;
      out.z = az + dz * t;
    }
    out.edge = edge;
    return edge < Infinity;
  };
}

// After the roads: a road stays as graded, up to a step from its edge.
export function carveStreams(world, sample) {
  const original = world.heightAt,
    bed = {edge: 0, level: 0, x: 0, z: 0},
    road = {};
  world.heightAt = (x, z, cell = 0) => {
    const ground = original(x, z, cell);
    if (cell > BED.maxCell || !sample(x, z, bed)) return ground;
    const beyond = bed.edge - Math.max(BED.margin, cell * BED.cellFlat),
      ease = Math.max(BED.bank, cell * BED.cellEase);
    if (beyond >= ease) return ground;
    const open = MathUtils.smoothstep(world.roadGap?.(x, z, road) ?? Infinity, ...BED.road);
    const level = Math.max(bed.level, original(bed.x, bed.z, cell) - BED.deepest);
    return MathUtils.lerp(ground, level, open * (1 - MathUtils.smoothstep(beyond, 0, ease)));
  };
}
