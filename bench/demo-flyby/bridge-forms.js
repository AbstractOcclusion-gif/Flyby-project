import {MathUtils} from 'three';
import seen from './assets/bridges-seen.json' with {type: 'json'};
import {fencePanel} from './garden-fences.js';

// How an inland road bridge is built: what holds its deck, and what runs along
// its edges. Street photos give the edges of some (bridges-seen.json). The rest
// follow the road they carry.
const FORM = {
  step: 0.6, // m between sections, short enough for the curve of an arch
  match: 15, // m from the middle of a bridge to its observation
  main: 7, // m of carriageway from which it is a main road
  track: 3.5, // and up to which it is a track
  path: 1.5,
  paved: 1, // surface level of the departmental roads, whose bridges are old and of stone
  least: 0.8, // m of clearance worth an opening
  piers: 7, // m of clearance from which a main road stands on piers
  footing: 0.6, // m below ground
};
const ARCH = {bank: 0.5, longest: 11, pier: 1, crown: 0.45, ring: [0.36, 0.05]}; // m. bank: clearance where the opening starts. ring: high, proud
const SLAB = 0.42; // m
const STONE = [0.36, 0.3, 0.22, 1],
  RING = [0.42, 0.34, 0.24, 0],
  CONCRETE = [0.42, 0.41, 0.39, 0],
  STEEL = [0.42, 0.44, 0.45, 0],
  WOOD = [0.2, 0.13, 0.075, 0];
// The parts of an edge: [half thickness, from, to] in m above the deck, and posts [every, long, half, high].
const GUARDS = {
  stone: {parts: [[0.2, 0, 0.8, STONE], [0.25, 0.8, 0.92, RING]]},
  steel: {parts: [[0.04, 0.42, 0.74, STEEL]], posts: [4, 0.12, 0.06, 0.7, STEEL]},
  rails: {parts: [[0.16, 0, 0.16, CONCRETE]], panel: {panel: 'bars', colour: 'green', high: 0.95, low: 0.16}},
  wood: {parts: [[0.04, 0.94, 1.04, WOOD], [0.03, 0.48, 0.56, WOOD]], posts: [2, 0.1, 0.05, 1, WOOD]},
  kerb: {parts: [[0.14, 0, 0.22, CONCRETE]]},
  none: {parts: []},
};
const EDGE = 0.26; // m from the side of the deck to the middle of its guard

export function formOf({width, level, points}, clearance, observed = seen) {
  const [a, b] = [points[0], points.at(-1)],
    [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const note = observed.find((o) => Math.hypot(o.at[0] - x, o.at[1] - z) < FORM.match);
  const guard =
    note?.guard ??
    (width >= FORM.main ? 'steel' : width <= FORM.path ? 'wood' : width <= FORM.track ? 'kerb' : level >= FORM.paved ? 'stone' : 'rails');
  if (width >= FORM.main && clearance >= FORM.piers) return {under: 'piers', guard};
  return {under: clearance < FORM.least ? 'solid' : guard === 'stone' ? 'arch' : 'slab', guard};
}

// Stations {x, z, s, y, ground} of tautProfile, read anywhere along the bridge.
function between(stations) {
  let i = 1;
  return (s) => {
    while (i > 1 && s < stations[i - 1].s) i--;
    while (i < stations.length - 1 && s > stations[i].s) i++;
    const [p, q] = [stations[i - 1], stations[i]],
      t = MathUtils.clamp((s - p.s) / (q.s - p.s), 0, 1);
    return Object.fromEntries(['x', 'z', 'y', 'ground'].map((k) => [k, MathUtils.lerp(p[k], q[k], t)]));
  };
}
// The part of a bridge that is clear of its banks, cut in arches of a reasonable length.
// bank(x, z), optional: m from the nearest stream, below zero in it.
export function archesOf(stations, bank) {
  const clear = stations.filter((p) => p.y - p.ground > ARCH.bank);
  if (!clear.length) return [];
  const [from, to] = [clear[0].s, clear.at(-1).s];
  if (to - from < 1) return [];
  const least = Math.ceil((to - from) / ARCH.longest),
    eachOf = (count) => (to - from - (count - 1) * ARCH.pier) / count;
  // No pier where the stream runs: one more arch moves them all.
  const wet = (p) => bank?.(p.x, p.z) ?? p.ground,
    stream = clear.reduce((low, p) => (wet(p) < wet(low) ? p : low)).s - from;
  const dry = (count) => {
    const cycle = eachOf(count) + ARCH.pier,
      into = stream % cycle;
    return count === 1 || (into > ARCH.pier && into < eachOf(count) - ARCH.pier);
  };
  const count = !dry(least) && dry(least + 1) ? least + 1 : least,
    each = eachOf(count);
  return Array.from({length: count}, (_, k) => {
    const start = from + k * (each + ARCH.pier),
      height = Math.max(...stations.filter((p) => p.s >= start - 2 && p.s <= start + each + 2).map((p) => p.y - p.ground));
    return {start, end: start + each, rise: Math.min(each / 2, Math.max(0.3, height - ARCH.crown))};
  });
}

// Builds one bridge with the slabs of strip-mesh.js. rails: the sink of the fence panels.
export function buildForm({span, stations, form, slab, rails, buildings, bank}) {
  const {width, level} = span,
    half = width / 2 + 2 * EDGE,
    lane = [width / 2, level, 0],
    length = stations.at(-1).s,
    at = between(stations),
    arches = form.under === 'solid' ? [] : archesOf(stations, bank),
    body = form.under === 'arch' || form.guard === 'stone' ? STONE : CONCRETE;
  // Cuts fall on the springing of each arch, so that its piers have upright faces.
  const cuts = new Set([0, length]);
  for (const {start, end} of arches) for (const s of [start, end]) cuts.add(s);
  const marks = [...cuts].sort((a, b) => a - b).flatMap((s, i, all) => {
    if (!i) return [s];
    const steps = Math.max(1, Math.ceil((s - all[i - 1]) / FORM.step));
    return Array.from({length: steps}, (_, k) => MathUtils.lerp(all[i - 1], s, (k + 1) / steps));
  });
  const under = ({start, end, rise}, s, y) =>
    form.under === 'slab' ? y - SLAB : y - ARCH.crown - rise * (1 - Math.sqrt(Math.max(0, 1 - ((2 * (s - start)) / (end - start) - 1) ** 2)));
  for (let i = 1; i < marks.length; i++) {
    const [s, e] = [marks[i - 1], marks[i]],
      [p, q] = [at(s), at(e)],
      middle = (s + e) / 2,
      arch = arches.find((a) => middle > a.start && middle < a.end),
      tops = [p.y, q.y],
      bottoms = arch ? [under(arch, s, p.y), under(arch, e, q.y)] : [p.ground - FORM.footing, q.ground - FORM.footing];
    if (Math.hypot(q.x - p.x, q.z - p.z) < 0.02) continue;
    slab(p, q, 0, half, bottoms, tops, body, {lane, open: !arch && !arches.some((a) => Math.abs(a.start - e) < 1e-6 || Math.abs(a.end - s) < 1e-6)});
    if (arch && form.under === 'arch') slab(p, q, 0, half + ARCH.ring[1], bottoms, bottoms.map((y) => y + ARCH.ring[0]), RING, {open: true});
  }
  const {parts, posts, panel} = GUARDS[form.guard],
    beside = (p, dx, dz, side) => ({x: p.x - dz * side * (half - EDGE), z: p.z + dx * side * (half - EDGE)});
  for (let i = 1; i < stations.length; i++) {
    const [p, q] = [stations[i - 1], stations[i]],
      reach = Math.hypot(q.x - p.x, q.z - p.z);
    if (reach < 0.05) continue;
    const [dx, dz] = [(q.x - p.x) / reach, (q.z - p.z) / reach];
    for (const side of [-1, 1]) {
      for (const [thick, from, to, colour] of parts)
        slab(p, q, side * (half - EDGE), thick, [p.y + from, q.y + from], [p.y + to, q.y + to], colour);
      if (panel) fencePanel(rails, beside(p, dx, dz, side), beside(q, dx, dz, side), [p.s, q.s], [p.y + panel.low, q.y + panel.low], panel);
    }
    const top = Math.max(p.y, q.y),
      low = form.under === 'solid' || !arches.length ? Math.min(p.ground, q.ground) : top - ARCH.crown;
    // What an aircraft meets: the deck and its guard, not the opening.
    buildings?.box((p.x + q.x) / 2, (p.z + q.z) / 2, low, reach, top + 1 - low, 2 * half, Math.atan2(p.z - q.z, q.x - p.x));
  }
  if (!posts) return;
  const [every, long, thick, high, colour] = posts,
    count = Math.max(1, Math.round(length / every));
  for (let k = 0; k <= count; k++) {
    const s = MathUtils.clamp((k * length) / count, long / 2, length - long / 2),
      [p, q] = [at(s - long / 2), at(s + long / 2)];
    for (const side of [-1, 1]) slab(p, q, side * (half - EDGE), thick, [p.y, q.y], [p.y + high, q.y + high], colour);
  }
}
