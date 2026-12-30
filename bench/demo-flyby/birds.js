import * as T from 'three';
import {hash2} from '../../src/core/hash.js';
import {loadPacked} from './coast.js';

// Birds of the inland sky: buzzards and kites that circle over the slopes,
// swallows low over the open ground, swifts over the roofs. A bird follows a
// closed curve around its home, so nothing is simulated while nobody looks.
// Homes come from a grid of the ground: the same place has the same birds.
// Models: animaJS, packed by scripts/bake-flyby-birds.py.
//
// cell: m between two homes. share: how many of them are lived in. flock: birds, least and most.
// reach: m from the camera. radius: m of the curve. height: m above the ground, least and most.
// speed: m/s. settle: 1/s at which it follows the ground. beat: wingbeats a second. rest: share of its time a bird glides. stroke: rad of the arm.
// dihedral: rad the wings are held up in a glide. sight: m past which it is drawn larger, to stay in sight.
// over: the ground it keeps to, 'field' for a flock that feeds on it. Among houses the height is counted from the roofs.
const SPECIES = {
  buzzard: {cell: 620, share: 0.7, flock: [1, 2], reach: 500, radius: [38, 75], height: [55, 130], speed: 11, settle: 0.35, beat: 2, rest: 0.9, stroke: 0.42, dihedral: 0.2, sight: 110, over: 'any'},
  'red-kite': {cell: 900, share: 0.6, flock: [1, 1], reach: 500, radius: [50, 95], height: [40, 95], speed: 9.5, settle: 0.35, beat: 1.9, rest: 0.86, stroke: 0.4, dihedral: 0.06, sight: 110, over: 'any'},
  'barn-swallow': {cell: 110, share: 0.6, flock: [3, 7], reach: 150, radius: [16, 34], height: [1.4, 5], speed: 9.5, settle: 6, beat: 6.5, rest: 0.42, stroke: 0.75, dihedral: 0.05, sight: 22, over: 'open'},
  swift: {cell: 95, share: 0.6, flock: [4, 8], reach: 150, radius: [18, 42], height: [3, 16], speed: 15, settle: 1.2, beat: 7.5, rest: 0.6, stroke: 0.6, dihedral: -0.04, sight: 32, over: 'roofs'},
  starling: {cell: 90, share: 0.7, flock: [7, 14], reach: 130, radius: [10, 24], height: [5, 11], speed: 11, settle: 3, beat: 9, rest: 0.2, stroke: 0.7, dihedral: 0.05, sight: 20, over: 'field'},
};
const FLIGHT = {
  most: 32, // birds of one species drawn at once
  larger: 2.5, // times its size at most, far away
  roofs: 9, // m from the ground to the ridge of a village house
  move: 25, // m the camera travels between two looks for homes
  wobble: [0.2, 2.3, 0.22, 1.7], // second turn of the curve: size and rate along x, then along z. Small: a bird never stops
  look: [0.08, 0.35], // s ahead, to read the heading and the turn
  sway: [0.12, 0.5], // it rises and sinks: share of its height, times for each turn of its curve
  bank: 1.15, // rad at most
  gravity: 9.81,
  spell: 7, // s, the usual time between two bursts of wingbeats
  wood: 0.05, // share of tree cover the low flyers accept
  // A flock that feeds on the ground: m at which it takes off, s it stays up at least, s to get up,
  // s between its first and its last bird, m it is spread over, m from the ground to the middle of
  // a bird, pecks a second and their angle.
  feed: {alarm: 15, up: 22, climb: 2.4, ripple: 0.8, spread: 5, stand: 0.065, peck: 0.45, nod: 0.6},
  tries: 16, // spots looked at in a cell for a home
  folded: 9, // angle of the arms that means closed wings
  light: 0.03, // sine of the sun's height under which they sleep
};
const JOINTS = 4; // left arm, left hand, right arm, right hand

export function decodeBirds(buffer) {
  const [size] = new Uint32Array(buffer, 0, 1),
    header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  let at = 4 + size;
  const birds = {};
  for (const [key, {vertices, indices, pivots}] of Object.entries(header)) {
    if (!SPECIES[key] || pivots.length !== JOINTS) throw Error('Unknown bird: ' + key);
    const rows = new T.InterleavedBuffer(new Float32Array(buffer, at, vertices * 10), 10);
    at += vertices * 40;
    birds[key] = {rows, index: new Uint32Array(buffer, at, indices), pivots: pivots.map((p) => new T.Vector3(...p))};
    at += indices * 4;
  }
  if (at !== buffer.byteLength) throw Error('Truncated birds');
  return birds;
}
export const loadBirds = async () => decodeBirds(await loadPacked(new URL('./assets/birds.gz', import.meta.url)));

const vertexShader = `
attribute vec3 plumage;
attribute float joint;
attribute vec4 place; // position, then the angle of the arms
attribute vec4 pose;  // heading, climb, bank, angle of the hands
uniform vec3 pivots[${JOINTS}];
uniform float sight;
varying vec3 site,slope,colour;
// About the axis of the body. A positive angle lifts the left wing, on -Z.
vec3 lift(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(p.x,p.y*c-p.z*s,p.y*s+p.z*c);}
void main(){
 vec3 p=position,n=normal;
 if(joint>.5){
  int side=joint>2.5?2:0;
  float way=side==0?1.:-1.;
  if(place.w>=${FLIGHT.folded}.)p=pivots[side];
  else{
  if(joint==2.||joint==4.){p=lift(p-pivots[side+1],way*pose.w)+pivots[side+1];n=lift(n,way*pose.w);}
  p=lift(p-pivots[side],way*place.w)+pivots[side];n=lift(n,way*place.w);
  }
 }
 float cb=cos(pose.z),sb=sin(pose.z),cc=cos(pose.y),sc=sin(pose.y),ch=cos(pose.x),sh=sin(pose.x);
 mat3 bank=mat3(1.,0.,0.,0.,cb,sb,0.,-sb,cb),climb=mat3(cc,sc,0.,-sc,cc,0.,0.,0.,1.),turn=mat3(ch,0.,sh,0.,1.,0.,-sh,0.,ch);
 mat3 all=turn*climb*bank;
 float larger=clamp(distance(place.xyz,cameraPosition)/sight,1.,${FLIGHT.larger.toFixed(2)});
 site=place.xyz+all*p*larger;slope=all*n;colour=plumage;
 gl_Position=projectionMatrix*viewMatrix*vec4(site,1.);
}`;
const fragmentShader = (lighting) => `
varying vec3 site,slope,colour;
${lighting}
void main(){
 vec3 n=normalize(slope)*(gl_FrontFacing?1.:-1.);
 gl_FragColor=vec4(illuminate(site,n,colour,vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

// Where a bird is on its curve after t seconds: x and z from its home.
export function curve({radius, rate, phase, way}, t, out) {
  const a = rate * t + phase,
    [size, along, other, across] = FLIGHT.wobble;
  out.x = radius * (Math.cos(a) + size * Math.cos(along * a + 3 * phase));
  out.z = way * radius * (Math.sin(a) + other * Math.sin(across * a + 5 * phase));
  return out;
}

// The homes of a species around a point. lift(x, z, radius, over): m to add to
// their height there, or null where the ground does not suit them.
export function homesNear(key, px, pz, lift) {
  const spec = SPECIES[key],
    {cell, share, flock, reach} = spec,
    salt = Object.keys(SPECIES).indexOf(key) * 17,
    homes = [];
  const pick = (range, r) => T.MathUtils.lerp(...range, r);
  for (let i = Math.floor((px - reach) / cell); i <= (px + reach) / cell; i++)
    for (let j = Math.floor((pz - reach) / cell); j <= (pz + reach) / cell; j++) {
      const r = (k) => hash2(i, j, salt + k);
      if (r(0) > share) continue;
      let x, z, away, above = null;
      for (let k = 0; above === null && k < FLIGHT.tries; k++) {
        x = (i + r(1 + 50 * k)) * cell;
        z = (j + r(2 + 50 * k)) * cell;
        away = Math.hypot(x - px, z - pz);
        above = lift(x, z, spec.radius[1], spec.over);
      }
      if (above === null || away > reach) continue;
      const count = Math.round(pick(flock, r(3)));
      const birds = Array.from({length: count}, (_, n) => {
        const b = (k) => hash2(i * 31 + n, j, salt + 40 + k),
          radius = pick(spec.radius, b(0));
        return {
          radius, phase: 2 * Math.PI * b(1), way: b(2) < 0.5 ? -1 : 1,
          rate: spec.speed / radius, height: above + pick(spec.height, b(3)), seed: b(4), y: null,
        };
      });
      homes.push({id: `${key}/${i}/${j}`, x, z, away, birds});
    }
  return homes.sort((a, b) => a.away - b.away);
}

export function createBirds({scene, data, world, height, buildings, sun, shared, lighting}) {
  const closed = (x, z) => world.inWater?.(x, z) || world.trodden?.(x, z) || world.roadGap?.(x, z) < FLIGHT.feed.spread;
  const lift = (x, z, wide, over) => {
    if (over === 'any') return 0;
    const radius = over === 'field' ? FLIGHT.feed.spread : wide;
    const round = [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]].map(([a, b]) => [x + a, z + b]);
    const roofs = round.filter(([a, b]) => buildings?.near(a, b).length).length;
    if (over === 'field' && (roofs || closed(x, z))) return null;
    if (over === 'roofs' && roofs < 2) return null;
    if (roofs) return FLIGHT.roofs;
    return round.every(([a, b]) => world.canopy(a, b) < FLIGHT.wood) ? 0 : null;
  };
  const group = new T.Group();
  group.name = 'Birds';
  scene.add(group);
  const flocks = Object.entries(data).map(([key, {rows, index, pivots}]) => {
    const geometry = new T.InstancedBufferGeometry();
    for (const [name, width, offset] of [['position', 3, 0], ['normal', 3, 3], ['plumage', 3, 6], ['joint', 1, 9]])
      geometry.setAttribute(name, new T.InterleavedBufferAttribute(rows, width, offset));
    geometry.setIndex(new T.BufferAttribute(index, 1));
    const [place, pose] = ['place', 'pose'].map((name) => {
      const a = new T.InstancedBufferAttribute(new Float32Array(4 * FLIGHT.most), 4).setUsage(T.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    });
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: {...shared, pivots: {value: pivots}, sight: {value: SPECIES[key].sight}},
      vertexShader,
      fragmentShader: fragmentShader(lighting),
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.name = key;
    group.add(mesh);
    return {key, spec: SPECIES[key], mesh, place, pose, homes: []};
  });
  const last = new T.Vector3(Infinity, 0, 0),
    [now, soon, later] = [{}, {}, {}];
  let clock = 0;

  // A bird of a feeding flock: on the ground until somebody comes. True while it is there.
  function feed({mesh, place, pose}, home, bird, dt) {
    const {climb, ripple, spread, stand, peck, nod} = FLIGHT.feed,
      turn = 2 * Math.PI * ((bird.seed * 7) % 1),
      reach = spread * Math.sqrt((bird.seed * 13) % 1),
      up = clock < home.until && clock > home.fright + ripple * bird.seed;
    bird.spot ??= {x: home.x + reach * Math.cos(turn), z: home.z + reach * Math.sin(turn)};
    bird.aloft = T.MathUtils.clamp((bird.aloft ?? 0) + (up ? dt : -dt) / climb, 0, 1);
    if (bird.aloft > 0) return false;
    const k = mesh.geometry.instanceCount++,
      {x, z} = bird.spot;
    bird.y = height(x, z) + stand;
    bird.at = {x, z, heading: 3 * turn};
    place.setXYZW(k, x, bird.y, z, FLIGHT.folded);
    pose.setXYZW(k, 3 * turn, -nod * Math.max(0, Math.sin(2 * Math.PI * (peck * clock + 5 * bird.seed))), 0, 0);
    return true;
  }
  function alarm(home, p) {
    if (Math.hypot(home.x - p.x, home.z - p.z, height(home.x, home.z) - p.y) > FLIGHT.feed.alarm) return;
    if (!(clock < home.until)) home.fright = clock;
    home.until = clock + FLIGHT.feed.up;
  }
  function fly(flock, home, bird, dt) {
    const {spec, mesh, place, pose} = flock,
      k = mesh.geometry.instanceCount++;
    curve(bird, clock, now);
    curve(bird, clock + FLIGHT.look[0], soon);
    curve(bird, clock + FLIGHT.look[1], later);
    const aloft = T.MathUtils.smoothstep(bird.aloft ?? 1, 0, 1),
      rising = aloft < 1;
    const x = T.MathUtils.lerp(bird.spot?.x ?? 0, home.x + now.x, aloft),
      z = T.MathUtils.lerp(bird.spot?.z ?? 0, home.z + now.z, aloft),
      heading = Math.atan2(soon.z - now.z, soon.x - now.x),
      next = Math.atan2(later.z - soon.z, later.x - soon.x),
      speed = Math.hypot(soon.x - now.x, soon.z - now.z) / FLIGHT.look[0],
      turn = Math.atan2(Math.sin(next - heading), Math.cos(next - heading)) / (0.5 * FLIGHT.look[1]);
    const wanted = height(x, z) + aloft * bird.height * (1 + FLIGHT.sway[0] * Math.sin(FLIGHT.sway[1] * bird.rate * clock + 9 * bird.seed)),
      before = bird.y ?? wanted;
    bird.y = bird.y === null ? wanted : T.MathUtils.damp(before, wanted, spec.settle, dt);
    const climb = dt > 0 ? Math.atan2((bird.y - before) / dt, Math.max(speed, 1)) : 0,
      bank = T.MathUtils.clamp(Math.atan((speed * turn) / FLIGHT.gravity), -FLIGHT.bank, FLIGHT.bank);
    // Bursts of wingbeats between two glides.
    const cycle = T.MathUtils.euclideanModulo(clock / (FLIGHT.spell * (0.7 + 0.6 * bird.seed)) + bird.seed * 7, 1),
      effort = rising ? 1 : T.MathUtils.smoothstep(cycle, spec.rest, spec.rest + 0.05) * (1 - T.MathUtils.smoothstep(cycle, 0.95, 1)),
      beat = 2 * Math.PI * (spec.beat * clock + bird.seed);
    place.setXYZW(k, x, bird.y, z, spec.dihedral + effort * spec.stroke * Math.sin(beat));
    // The hand trails the arm by a quarter of a beat.
    // On its way up or down it looks where it goes, not along its curve.
    if (bird.at) {
      const moved = Math.hypot(x - bird.at.x, z - bird.at.z);
      if (moved > 0) bird.at = {x, z, heading: rising ? Math.atan2(z - bird.at.z, x - bird.at.x) : heading};
    }
    pose.setXYZW(k, bird.at?.heading ?? heading, climb, rising ? 0 : bank, -0.5 * spec.dihedral + effort * 0.8 * spec.stroke * Math.sin(beat - Math.PI / 2));
  }
  return {
    group,
    flocks,
    update({position: p}, dt, on) {
      group.visible = on && sun.value.y > FLIGHT.light;
      if (!group.visible) return;
      clock += dt;
      if (last.distanceTo(p) > FLIGHT.move) {
        last.copy(p);
        for (const flock of flocks) {
          const known = new Map(flock.homes.map((h) => [h.id, h]));
          // A home already known keeps its birds, and the height they fly at.
          flock.homes = homesNear(flock.key, p.x, p.z, lift).map((h) => Object.assign(known.get(h.id) ?? h, {away: h.away}));
        }
      }
      for (const flock of flocks) {
        const {mesh, spec, homes, place, pose} = flock;
        mesh.geometry.instanceCount = 0;
        for (const home of homes) {
          const near = Math.hypot(home.away, p.y - height(home.x, home.z) - spec.height[0]) < spec.reach;
          if (spec.over === 'field') alarm(home, p);
          for (const bird of home.birds)
            if (near && mesh.geometry.instanceCount < FLIGHT.most) {
              if (spec.over !== 'field' || !feed(flock, home, bird, dt)) fly(flock, home, bird, dt);
            } else bird.y = null; // it starts again at its height, not where it was last seen
        }
        mesh.visible = mesh.geometry.instanceCount > 0;
        place.needsUpdate = pose.needsUpdate = true;
      }
    },
    dispose() {
      group.removeFromParent();
      for (const {mesh} of flocks) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
