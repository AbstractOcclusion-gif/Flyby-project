import * as T from 'three';
import {createStripMesh} from './strip-mesh.js';
import {buildForm, formOf} from './bridge-forms.js';
import {FENCE_WIDTHS, fenceMaterial, fenceSink} from './garden-fences.js';

// One static batch for every BD TOPO span that leaves the ground. The deck
// runs on a straight grade between its two landings, so it always meets the
// painted road, and never dips below the terrain in between.
export const SPAN = {
  station: 8, // m between deck sections
  kerb: 0.45, // m of deck outside the carriageway on each side
  deck: 0.9, // m of slab thickness
  lift: 0.12, // m above the terrain where a deck lands on it
  parapet: {road: 0.95, rail: 1.15}, // m above the deck
  parapetHalf: 0.14, // m
  open: 3.2, // m of clearance from which a span stands on piers
  footing: 0.6, // m that walls and piers continue below ground
  pier: {every: 16, length: 1.4, share: 0.8}, // m apart, m along, share of deck width
};
// Linear albedo of the structure, then 1 for masonry: concrete for roads, stone for the railway.
const BODY = {road: [0.42, 0.41, 0.39, 0], rail: [0.36, 0.25, 0.17, 1]};

// Stations along one span: position, deck height and ground height.
export function bridgeProfile(points, world) {
  const stations = [];
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  if (length < 1) return stations;
  const [first, last] = [points[0], points[points.length - 1]].map(([x, z]) => world.heightAt(x, z));
  let travelled = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1],
      [bx, bz] = points[i];
    const leg = Math.hypot(bx - ax, bz - az),
      steps = Math.max(1, Math.ceil(leg / SPAN.station));
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const x = T.MathUtils.lerp(ax, bx, k / steps),
        z = T.MathUtils.lerp(az, bz, k / steps),
        ground = world.heightAt(x, z);
      const grade = T.MathUtils.lerp(first, last, (travelled + (leg * k) / steps) / length);
      stations.push({x, z, ground, y: Math.max(grade, ground) + SPAN.lift});
    }
    travelled += leg;
  }
  return stations;
}

// For places driven end to end, on the ground that is drawn close up. The deck
// is a string pulled tight over the ground between its landings: level with the
// road at both ends, and never below a bank on the way.
const TAUT = {station: 2, clear: 0.05}; // m between stations, m above the ground
export function tautProfile(points, {heightAt}, width) {
  const stations = [];
  points.slice(1).forEach(([bx, bz], i) => {
    const [ax, az] = points[i],
      leg = Math.hypot(bx - ax, bz - az),
      steps = Math.max(1, Math.ceil(leg / TAUT.station)),
      travelled = stations.at(-1)?.s ?? 0;
    for (let k = i ? 1 : 0; k <= steps; k++) {
      const x = T.MathUtils.lerp(ax, bx, k / steps),
        z = T.MathUtils.lerp(az, bz, k / steps);
      const across = [-0.5, 0, 0.5].map((u) => heightAt(x - ((bz - az) / leg) * u * width, z + ((bx - ax) / leg) * u * width));
      stations.push({x, z, s: travelled + (leg * k) / steps, ground: Math.min(...across), high: Math.max(...across) + TAUT.clear});
    }
  });
  if (stations.length < 2 || stations.at(-1).s < 1) return [];
  for (const end of [stations[0], stations.at(-1)]) end.high = heightAt(end.x, end.z) + TAUT.clear;
  const hull = [];
  for (const p of stations) {
    const sags = ([a, b]) => (b.high - a.high) * (p.s - a.s) <= (p.high - a.high) * (b.s - a.s);
    while (hull.length > 1 && sags(hull.slice(-2))) hull.pop();
    hull.push(p);
  }
  let h = 1;
  for (const p of stations) {
    if (p.s > hull[h].s) h++;
    p.y = T.MathUtils.mapLinear(p.s, hull[h - 1].s, hull[h].s, hull[h - 1].high, hull[h].high);
  }
  return stations;
}

// The railings of the built forms. Unindexed: a walker and a car meet these very triangles.
function railings(sink, uniforms, lighting) {
  const indexed = new T.BufferGeometry();
  for (const [name, width] of Object.entries(FENCE_WIDTHS)) indexed.setAttribute(name, new T.Float32BufferAttribute(sink[name], width));
  indexed.setIndex(sink.index);
  const mesh = new T.Mesh(indexed.toNonIndexed(), fenceMaterial(uniforms, lighting));
  indexed.dispose();
  mesh.name = 'Bridge railings';
  return mesh;
}

// built: {bank}, road bridges take the forms of bridge-forms.js, for places driven end to end.
export function createBridges(spans, world, uniforms, lighting, buildings, profile = bridgeProfile, built = null) {
  const {slab, finish} = createStripMesh('Bridges', uniforms, lighting),
    rails = fenceSink();
  for (const {kind, width, level, points} of spans) {
    const stations = profile(points, world, width);
    if (built && kind === 'road' && stations.length > 1) {
      const span = {width, level, points},
        form = formOf(span, Math.max(...stations.map((p) => p.y - p.ground)));
      if (form.under !== 'piers') {
        buildForm({span, stations, form, slab, rails, buildings, bank: built.bank});
        continue;
      }
    }
    const body = BODY[kind],
      half = width / 2 + SPAN.kerb,
      wall = SPAN.parapet[kind],
      lane = [width / 2, level, kind === 'rail' ? 1 : 0];
    let sincePier = 0;
    for (let i = 1; i < stations.length; i++) {
      const p = stations[i - 1],
        q = stations[i];
      const length = Math.hypot(q.x - p.x, q.z - p.z);
      if (length < 0.05) continue;
      const tops = [p.y, q.y],
        soffit = [p.y - SPAN.deck, q.y - SPAN.deck];
      const standing = Math.min(p.y - p.ground, q.y - q.ground) >= SPAN.open;
      // Low spans are solid down to the ground, like a culvert or an embankment wall.
      const bottoms = standing ? soffit : [p.ground - SPAN.footing, q.ground - SPAN.footing];
      slab(p, q, 0, half, bottoms, tops, body, {lane});
      for (const side of [-1, 1])
        slab(p, q, side * (half - SPAN.parapetHalf), SPAN.parapetHalf, tops, [p.y + wall, q.y + wall], body);
      const base = Math.min(...bottoms),
        angle = Math.atan2(p.z - q.z, q.x - p.x);
      buildings?.box((p.x + q.x) / 2, (p.z + q.z) / 2, base, length, Math.max(...tops) + wall - base, 2 * half, angle);
      sincePier += length;
      if (!standing || sincePier < SPAN.pier.every) continue;
      sincePier = 0;
      const t = SPAN.pier.length / 2 / length;
      const foot = {x: q.x - (q.x - p.x) * t, z: q.z - (q.z - p.z) * t},
        head = {x: q.x + (q.x - p.x) * t, z: q.z + (q.z - p.z) * t};
      const ground = q.ground - SPAN.footing;
      slab(foot, head, 0, half * SPAN.pier.share, [ground, ground], [soffit[1], soffit[1]], body);
      buildings?.box(q.x, q.z, ground, SPAN.pier.length, soffit[1] - ground, 2 * half * SPAN.pier.share, angle);
    }
  }
  const batch = finish();
  if (rails.index.length) batch.mesh.add(railings(rails, uniforms, lighting));
  const {dispose} = batch;
  batch.dispose = () => {
    for (const mesh of batch.mesh.children) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    dispose();
  };
  return batch;
}
