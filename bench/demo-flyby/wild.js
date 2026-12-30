import * as T from 'three';
import {hash2} from '../../src/core/hash.js';
import {createHerd} from './herd.js';

// Roe deer at the edge of the woods, wild boar near them, rabbits in the meadows.
// Their homes come from a grid of the ground, so a place keeps its animals. Only the
// homes around the camera are lived in. Who comes too close, on foot, by car or by
// plane, makes the whole group run away, to the woods if they know some.
//
// cell: m between two homes. share: how many are lived in, at noon then with the sun low or down.
// flock: least and most. slots: groups at once. reach: m from the camera. alarm: m at which they
// run from a walker. flight: s they run. wood: whether they live at the edge of one, or in it. ground: m around their home.
const WILD = {
  'roe-deer': {cell: 125, share: [0.45, 0.9], flock: [1, 3], slots: 3, reach: 135, alarm: 30, flight: 7, wood: true, ground: 9},
  'wild-boar': {cell: 190, share: [0.25, 0.8], flock: [2, 5], slots: 2, reach: 135, alarm: 22, flight: 7, wood: true, ground: 7},
  'wild-rabbit': {cell: 55, share: [0.55, 0.85], flock: [2, 5], slots: 4, reach: 85, alarm: 11, flight: 4, wood: false, ground: 6},
};
const RULES = {
  move: 20, // m the camera travels between two looks for homes
  low: 0.4, // sine of the sun's height under which they come out
  tries: 24, // spots looked at in a cell
  forget: 1.35, // times its reach at which a group is let go
  rest: 90, // s before a home is lived in again after a fright
  meet: 1.3, // times the alarm: nobody settles closer to the camera
  loud: [12, 1.5], // each 12 m/s of the camera adds its alarm once, at most 1.5 times
  jump: 80, // m in one frame: a new place, not a speed
  open: 0.1, // share of trees at most where they feed
  woods: 0.35, // and at least in what they call a wood
  edge: 26, // m from their home to the wood
  slope: 0.6, // at most, where they live
  ways: [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9], // rad, tried in turn when something is ahead
  ahead: [3, 8], // m looked at ahead of a running animal
  steep: 1.1, // slope they do not run into
  around: 12, // directions looked at for a wood
};
const TURN = 2 * Math.PI;

export function createWild({scene, data, world, height, buildings, sun, shared, lighting}) {
  const closed = (x, z) => !!buildings?.surface(x, z) || !!world.inWater?.(x, z) || !!world.trodden?.(x, z);
  const wooded = (x, z, far) =>
    Array.from({length: RULES.around}, (_, k) => (k / RULES.around) * TURN).filter(
      (a) => world.canopy(x + far * Math.sin(a), z + far * Math.cos(a)) > RULES.woods,
    );
  const open = (x, z) => world.canopy(x, z) < RULES.open;
  function suits(x, z, {ground}) {
    if (world.roadGap?.(x, z) < ground) return false;
    for (const [a, b] of [[0, 0], [ground, 0], [-ground, 0], [0, ground], [0, -ground]])
      if (closed(x + a, z + b) || buildings?.near(x + a, z + b).length) return false;
    const slope = Math.hypot(height(x + ground, z) - height(x - ground, z), height(x, z + ground) - height(x, z - ground)) / (2 * ground);
    return slope < RULES.slope;
  }
  function homesNear(kind, px, pz, low) {
    const spec = WILD[kind],
      {cell, share, flock, reach} = spec,
      salt = 300 + 200 * Object.keys(WILD).indexOf(kind),
      homes = [];
    for (let i = Math.floor((px - reach) / cell); i <= (px + reach) / cell; i++)
      for (let j = Math.floor((pz - reach) / cell); j <= (pz + reach) / cell; j++) {
        if (hash2(i, j, salt) > share[low ? 1 : 0]) continue;
        // The first open spot. Without one, those of the woods stay in the woods.
        let home = null;
        for (let k = 1; k <= RULES.tries; k++) {
          const x = (i + hash2(i, j, salt + 2 * k)) * cell,
            z = (j + hash2(i, j, salt + 2 * k + 1)) * cell,
            clear = open(x, z) && (!spec.wood || wooded(x, z, RULES.edge).length > 0);
          if ((!clear && (!spec.wood || home)) || !suits(x, z, spec)) continue;
          home = {x, z};
          if (clear) break;
        }
        if (!home) continue;
        const away = Math.hypot(home.x - px, home.z - pz),
          count = Math.round(T.MathUtils.lerp(...flock, hash2(i, j, salt + 100)));
        if (away < reach) homes.push({id: `${kind}/${i}/${j}`, ...home, away, count});
      }
    return homes.sort((a, b) => a.away - b.away);
  }
  // The first way without a house, water or a cliff.
  function steer(x, z, heading) {
    const y = height(x, z);
    for (const turn of RULES.ways) {
      const a = heading + turn;
      if (
        RULES.ahead.every((far) => {
          const [u, v] = [x + far * Math.sin(a), z + far * Math.cos(a)];
          return !closed(u, v) && Math.abs(height(u, v) - y) < RULES.steep * far;
        })
      )
        return a;
    }
    return heading;
  }
  const herd = createHerd({
    scene, data, height, sun, shared, lighting, steer,
    groups: Object.entries(WILD).flatMap(([kind, {slots, flock}]) => Array.from({length: slots}, () => ({kind, count: flock[1]}))),
  });
  herd.group.name = 'Wild animals';
  const looked = new T.Vector3(Infinity, 0, 0),
    before = new T.Vector3(Infinity, 0, 0),
    frightened = new Map();
  let clock = 0,
    speed = 0,
    wasLow = null;
  const present = (group) => group.animals.filter((a) => a.there);
  const nearest = (group, p) => Math.min(...present(group).map((a) => Math.hypot(a.x - p.x, a.z - p.z, height(a.x, a.z) - p.y)));

  function look(p, low) {
    for (const group of herd.groups)
      if (group.area && nearest(group, p) > RULES.forget * WILD[group.kind].reach) group.area = group.home = null;
    for (const [id, until] of frightened) if (until < clock) frightened.delete(id);
    for (const [kind, spec] of Object.entries(WILD)) {
      const own = herd.groups.filter((g) => g.kind === kind),
        lived = new Set(own.map((g) => g.home));
      for (const {id, x, z, away, count} of homesNear(kind, p.x, p.z, low)) {
        if (lived.has(id) || frightened.has(id) || away < RULES.meet * spec.alarm) continue;
        const free = own.find((g) => !g.area);
        if (!free) break;
        free.home = id;
        herd.settle(free, {x, z, yaw: 0, long: spec.ground, short: spec.ground}, count);
      }
    }
  }
  function flee(group, p, spec) {
    const [x, z] = centre(group),
      away = Math.atan2(x - p.x, z - p.z),
      off = (a) => Math.abs(Math.atan2(Math.sin(a - away), Math.cos(a - away)));
    // The wood that lies the most away from the danger, if one does.
    const [wood] = wooded(x, z, RULES.edge).sort((a, b) => off(a) - off(b));
    group.flight = {heading: wood !== undefined && off(wood) < TURN / 6 ? wood : away, left: spec.flight};
    frightened.set(group.home, clock + RULES.rest);
  }
  function centre(group) {
    const own = present(group);
    return ['x', 'z'].map((k) => own.reduce((sum, a) => sum + a[k], 0) / own.length);
  }

  return {
    ...herd,
    update(camera, dt, on) {
      const p = camera.position,
        low = sun.value.y < RULES.low,
        step = before.distanceTo(p);
      before.copy(p);
      clock += dt;
      if (dt > 0) speed = T.MathUtils.damp(speed, step < RULES.jump ? step / dt : 0, 2, dt);
      if (on && (looked.distanceTo(p) > RULES.move || low !== wasLow)) {
        looked.copy(p);
        wasLow = low;
        look(p, low);
      }
      if (on)
        for (const group of herd.groups) {
          if (!group.area) continue;
          const spec = WILD[group.kind],
            near = nearest(group, p) < spec.alarm * (1 + Math.min(speed / RULES.loud[0], RULES.loud[1]));
          if (!group.flight) {
            if (near) flee(group, p, spec);
            continue;
          }
          group.flight.left -= dt;
          if (group.flight.left > 0) continue;
          if (near) flee(group, p, spec);
          else {
            // They stay where the fright has brought them.
            const [x, z] = centre(group);
            Object.assign(group, {flight: null, area: {...group.area, x, z}});
          }
        }
      herd.update(camera, dt, on);
    },
  };
}
