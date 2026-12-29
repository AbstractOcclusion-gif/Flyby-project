import {staticBody} from './drive-road.js';

// Ground under a walker, loaded around them only. Each tile is one static
// mesh on the terrain's near lattice, with the triangle diagonal roadMesh
// uses, so the feet meet the ground that is drawn.
export const GROUND = {
  cell: 1.5, // m, the near terrain ring's cell
  cells: 16, // cells along a tile: 24 m, 512 triangles
  keep: 1, // tiles kept loaded on each side of the walker's own
  drop: 3, // tiles away from which one is unloaded: beyond keep, so pacing across a seam rebuilds nothing
};
// Tile indices stay far inside this span over the whole survey, so i * SPAN + j is unique.
const SPAN = 4096;
export const tileKey = (i, j) => i * SPAN + j;

// height(x, z): ground height in m at a world point.
// solids(i, j, size, tri), optional: adds to tile i, j (size m a side, from i * size and j * size) the triangles of
// what stands on its ground, each as tri(a, b, c) with [x, y, z] corners.
export function createWalkGround(host, height, solids = null, options = {}) {
  const o = {...GROUND, ...options};
  if (o.drop <= o.keep) throw Error('Walk ground must drop tiles farther out than it keeps them');
  const size = o.cell * o.cells,
    row = o.cells + 1,
    heights = new Float64Array(row * row),
    tiles = new Map();
  function build(i, j) {
    const x0 = i * size,
      z0 = j * size;
    for (let b = 0; b < row; b++)
      for (let a = 0; a < row; a++) heights[b * row + a] = height(x0 + a * o.cell, z0 + b * o.cell);
    const vertex = (a, b) => [x0 + a * o.cell, heights[b * row + a], z0 + b * o.cell];
    const tile = staticBody(host, (tri) => {
      for (let b = 0; b < o.cells; b++)
        for (let a = 0; a < o.cells; a++) {
          const east = vertex(a + 1, b),
            south = vertex(a, b + 1);
          tri(vertex(a, b), south, east);
          tri(east, south, vertex(a + 1, b + 1));
        }
      solids?.(i, j, size, tri);
    });
    tiles.set(tileKey(i, j), {i, j, body: tile.body, count: tile.count});
  }
  return {
    // Call every frame with where the walker stands. Their own tile is built
    // at once; of the others within keep, the nearest missing one, or with
    // `all` every one (after a teleport, where a hitch does not show).
    update(x, z, all = false) {
      const ci = Math.floor(x / size),
        cj = Math.floor(z / size);
      for (const [k, tile] of tiles)
        if (Math.max(Math.abs(tile.i - ci), Math.abs(tile.j - cj)) >= o.drop) {
          host.remove(tile.body);
          tiles.delete(k);
        }
      if (!tiles.has(tileKey(ci, cj))) build(ci, cj);
      do {
        let best = Infinity,
          bi,
          bj;
        for (let i = ci - o.keep; i <= ci + o.keep; i++)
          for (let j = cj - o.keep; j <= cj + o.keep; j++) {
            if (tiles.has(tileKey(i, j))) continue;
            const d = Math.hypot((i + 0.5) * size - x, (j + 0.5) * size - z);
            if (d < best) {
              best = d;
              bi = i;
              bj = j;
            }
          }
        if (best === Infinity) return;
        build(bi, bj);
      } while (all);
    },
    get size() {
      return tiles.size;
    },
    get count() {
      let sum = 0;
      for (const tile of tiles.values()) sum += tile.count;
      return sum;
    },
    dispose() {
      for (const tile of tiles.values()) host.remove(tile.body);
      tiles.clear();
    },
  };
}
