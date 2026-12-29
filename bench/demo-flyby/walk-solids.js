import {GROUND, tileKey} from './walk-ground.js';

// What stands on the ground and stops a walker, handed to the ground tiles:
// the sides of the buildings, from the collision records the drive's mesh
// also reads, and the drawn triangles of the walls, bridges and landmarks.
// Each side or triangle goes into every tile it reaches, so a long one is
// there whichever tile the walker meets it from.

// The drawn meshes that are met triangle for triangle.
const SOLID_MESHES = ['Walls', 'Bridges', 'Bridge railings', 'Landmarks'];
export function sceneSolids(scene, buildings) {
  const meshes = [...SOLID_MESHES.map((name) => scene.getObjectByName(name)), ...(scene.getObjectByName('Site')?.children ?? [])];
  const soups = meshes.filter(Boolean).map((mesh) => mesh.geometry.attributes.position);
  const enclosures = scene.getObjectByName('Enclosures');
  if (enclosures) soups.push(enclosures.userData.solids());
  return createWalkSolids(buildings, soups, GROUND.cell * GROUND.cells);
}

// buildings: the page's collision records (near(x, z)). soups: position
// attributes of unindexed meshes, three vertices a triangle. size: m, a tile's
// side. Returns solids(i, j, size, tri) for createWalkGround.
export function createWalkSolids(buildings, soups, size) {
  // Tile key → [soup, first vertex, soup, first vertex, …].
  const buckets = new Map();
  soups.forEach((position, soup) => {
    for (let v = 0; v < position.count; v += 3) {
      const xs = [position.getX(v), position.getX(v + 1), position.getX(v + 2)],
        zs = [position.getZ(v), position.getZ(v + 1), position.getZ(v + 2)];
      for (let i = Math.floor(Math.min(...xs) / size); i <= Math.floor(Math.max(...xs) / size); i++)
        for (let j = Math.floor(Math.min(...zs) / size); j <= Math.floor(Math.max(...zs) / size); j++) {
          const key = tileKey(i, j);
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(soup, v);
        }
    }
  });
  const point = (position, v) => [position.getX(v), position.getY(v), position.getZ(v)];
  // The footprint of a record that has no surveyed outline: its rectangle.
  function rectangle({x, z, w, d, cos, sin}) {
    return [
      [-w, -d],
      [w, -d],
      [w, d],
      [-w, d],
    ].map(([a, b]) => [x + cos * a + sin * b, z - sin * a + cos * b]);
  }
  return (i, j, tile, tri) => {
    if (tile !== size) throw Error('Walk solids were made for another tile size');
    const x0 = i * size,
      z0 = j * size,
      x1 = x0 + size,
      z1 = z0 + size;
    // A tile lies within the records' own grid cells around its four corners.
    const lots = new Set();
    for (const x of [x0, x1]) for (const z of [z0, z1]) for (const lot of buildings.near(x, z)) lots.add(lot);
    for (const lot of lots) {
      // Bridge and landmark boxes, and landmark outlines, are taken as drawn below.
      if (lot.obstacle || (lot.outline && !lot.hull)) continue;
      for (const ring of lot.hull?.rings ?? [rectangle(lot)])
        for (let k = 0; k < ring.length; k++) {
          const [ax, az] = ring[k],
            [bx, bz] = ring[(k + 1) % ring.length];
          if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1)
            continue;
          const a = [ax, lot.bottom, az],
            b = [bx, lot.bottom, bz],
            c = [bx, lot.top, bz],
            d = [ax, lot.top, az];
          tri(a, b, c);
          tri(a, c, d);
        }
    }
    const drawn = buckets.get(tileKey(i, j));
    if (drawn)
      for (let k = 0; k < drawn.length; k += 2) {
        const position = soups[drawn[k]],
          v = drawn[k + 1];
        tri(point(position, v), point(position, v + 1), point(position, v + 2));
      }
  };
}
