import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import initJolt from 'jolt-physics';
import {Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {matchArmRest} from '../../bench/demo-flyby/walk-avatar.js';
import {coastRoad, starts} from '../../bench/demo-flyby/drive-road.js';
import {createWalkGround, GROUND} from '../../bench/demo-flyby/walk-ground.js';
import {createWalkPhysics, SEA} from '../../bench/demo-flyby/walk-physics.js';
import {createWalkSolids} from '../../bench/demo-flyby/walk-solids.js';
import {createJoltHost} from '../../src/core/index.js';
import {TRAVERSAL_PLAYER} from '../../bench/kit/traversal-movement.js';
import {height, buildings, strips} from './drive-fixture.js';

const J = await initJolt();
const FRAME = 1 / 30,
  TILE = GROUND.cell * GROUND.cells,
  SECONDS = 40, // of running in the road test
  REACHED = 2, // m from a road point at which the walker heads for the next
  SEAWARD = (195 * Math.PI) / 180; // rad, the heading from the harbour start into the bay

test('ground tiles follow the walker and unload behind them', () => {
  const host = createJoltHost(J),
    ground = createWalkGround(host, height);
  ground.update(starts.bay.x, starts.bay.z);
  assert.equal(ground.size, 2, 'own tile and the nearest neighbour');
  ground.update(starts.bay.x, starts.bay.z, true);
  assert.equal(ground.size, (2 * GROUND.keep + 1) ** 2);
  assert.equal(ground.count, ground.size * GROUND.cells ** 2 * 2);
  ground.update(starts.bay.x + TILE * GROUND.drop * 2, starts.bay.z, true);
  assert.equal(ground.size, (2 * GROUND.keep + 1) ** 2, 'tiles left behind are unloaded');
  const from = {x: starts.bay.x + TILE * GROUND.drop * 2, y: 500, z: starts.bay.z},
    hit = host.raycast(from, {...from, y: -500});
  assert.ok(Math.abs(hit.point.y - height(from.x, from.z)) < 1e-3, 'the mesh is the terrain');
  ground.dispose();
  host.dispose();
});

test('a walker lands at the harbour start and runs 150 m up the coast road over tile seams', () => {
  const walk = createWalkPhysics(J, height, starts.bay),
    {controller} = walk;
  for (let i = 0; i < 30; i++) assert.equal(walk.step(FRAME, {}), undefined);
  assert.ok(controller.grounded, 'landed');
  const {x, y, z} = controller.position;
  assert.ok(Math.abs(y - height(x, z)) < 0.05, 'feet on the terrain');
  // The road's own points, from the harbour end back toward the Coast start.
  const route = coastRoad.toReversed(),
    input = {moveX: 0, moveZ: 0, run: true, jump: false};
  let next = 1,
    travelled = 0,
    airborne = 0,
    worst = 0,
    most = 0;
  for (let i = 0; i < SECONDS / FRAME; i++) {
    const before = {...controller.position},
      dx = route[next][0] - before.x,
      dz = route[next][1] - before.z,
      away = Math.hypot(dx, dz);
    if (away < REACHED) next++;
    input.moveX = dx / away;
    input.moveZ = dz / away;
    assert.equal(walk.step(FRAME, input), undefined, 'never put back');
    const at = controller.position;
    travelled += Math.hypot(at.x - before.x, at.z - before.z);
    if (!controller.grounded) airborne++;
    else worst = Math.max(worst, Math.abs(at.y - height(at.x, at.z)));
    most = Math.max(most, walk.ground.size);
  }
  assert.ok(travelled > 150, `covered ${travelled.toFixed(0)} m`);
  assert.ok(travelled <= TRAVERSAL_PLAYER.runSpeed * SECONDS + 1, 'no faster than a run');
  assert.ok(worst < 0.1, `feet within ${worst.toFixed(3)} m of the terrain`);
  assert.ok(airborne < (0.05 * SECONDS) / FRAME, `${airborne} frames off the ground`);
  assert.ok(most <= (2 * GROUND.drop - 1) ** 2, `${most} tiles loaded at most`);
  walk.dispose();
});

test('a walker who leaves the ground is put back at the last start', () => {
  const walk = createWalkPhysics(J, height, starts.bay);
  walk.controller.teleport(starts.bay.x, height(starts.bay.x, starts.bay.z) - 50, starts.bay.z);
  assert.equal(walk.step(FRAME, {}), 'edge');
  assert.ok(Math.abs(walk.controller.position.x - starts.bay.x) < 1e-6);
  walk.place(starts.lane);
  assert.ok(Math.abs(walk.controller.position.x - starts.lane.x) < 1e-6, 'a new start becomes the place to return to');
  walk.dispose();
});

// A building side near the Houses start with open, level ground in front of it:
// {x, z} 3 m out from the middle of the side, and (nx, nz) pointing away from it.
function openSide() {
  const {x, z} = starts.lane;
  for (const lot of buildings.near(x, z)) {
    if (!lot.hull) continue;
    const ring = lot.hull.rings[0];
    for (let k = 0; k < ring.length; k++) {
      const [ax, az] = ring[k],
        [bx, bz] = ring[(k + 1) % ring.length],
        length = Math.hypot(bx - ax, bz - az);
      if (length < 6) continue;
      const mx = (ax + bx) / 2,
        mz = (az + bz) / 2;
      let nx = (bz - az) / length,
        nz = -(bx - ax) / length;
      if ((mx - lot.x) * nx + (mz - lot.z) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      const clear = [1, 2, 3, 4].every((d) => !buildings.surface(mx + nx * d, mz + nz * d));
      const level = Math.abs(height(mx + nx * 3, mz + nz * 3) - height(mx - nx, mz - nz)) < 0.5;
      if (clear && level && buildings.surface(mx - nx, mz - nz)) return {x: mx + nx * 3, z: mz + nz * 3, mx, mz, nx, nz};
    }
  }
  throw Error('No open building side near the Houses start');
}

test('a building side stops the walker, and without solids they pass through it', () => {
  const side = openSide(),
    start = {x: side.x, z: side.z, heading: Math.atan2(-side.nx, -side.nz)},
    solids = createWalkSolids(buildings, [strips.mesh.geometry.attributes.position], TILE);
  // How far in front of the side the walker ends after running at it for 4 s.
  const stoodOff = (walk) => {
    for (let i = 0; i < 4 / FRAME; i++) walk.step(FRAME, {moveX: -side.nx, moveZ: -side.nz, run: true});
    const {x, z} = walk.controller.position,
      off = (x - side.mx) * side.nx + (z - side.mz) * side.nz;
    walk.dispose();
    return off;
  };
  const solid = createWalkPhysics(J, height, start, solids);
  assert.ok(solid.ground.count > solid.ground.size * GROUND.cells ** 2 * 2, 'tiles carry more than the terrain');
  const off = stoodOff(solid);
  assert.ok(off > TRAVERSAL_PLAYER.radius - 0.05 && off < 1, `stopped ${off.toFixed(2)} m in front of the side`);
  assert.ok(stoodOff(createWalkPhysics(J, height, start)) < -3, 'the control walker went through');
});

test('the sea slows the walker, then puts them back on the shore when it gets deep', () => {
  const walk = createWalkPhysics(J, height, starts.bay),
    {controller} = walk,
    input = {moveX: Math.sin(SEAWARD), moveZ: Math.cos(SEAWARD), run: true};
  let slowest = 1,
    back;
  for (let i = 0; i < 40 / FRAME && !back; i++) {
    back = walk.step(FRAME, input);
    slowest = Math.min(slowest, controller.wading);
  }
  assert.equal(back, 'deep');
  assert.ok(slowest < 0.6, `waded at ${slowest.toFixed(2)} of the pace`);
  for (let i = 0; i < 15; i++) assert.equal(walk.step(FRAME, {}), undefined, 'stays put on the shore');
  const {x, y, z} = controller.position;
  assert.ok(y >= SEA.level - 0.05 && Math.abs(y - height(x, z)) < 0.05, 'feet dry on the ground');
  assert.ok(Math.hypot(x - starts.bay.x, z - starts.bay.z) > 20, 'on the shore, not back at the start');
  walk.dispose();
});

test('the ground under a foot is the terrain, and there is none far above it', () => {
  const walk = createWalkPhysics(J, height, starts.bay),
    {x, z} = starts.bay,
    normal = new Vector3();
  assert.ok(Math.abs(walk.groundAt(new Vector3(x, height(x, z) + 0.1, z), normal) - height(x, z)) < 1e-3);
  assert.ok(normal.y > 0.9);
  assert.ok(Number.isNaN(walk.groundAt(new Vector3(x, height(x, z) + 5, z), normal)));
  walk.dispose();
});

// No pixel decode is needed to read a rig.
async function loadRig(name) {
  const oldSelf = globalThis.self,
    bitmap = globalThis.createImageBitmap;
  try {
    globalThis.self = globalThis;
    globalThis.createImageBitmap = async () => ({close() {}});
    const bytes = readFileSync(new URL('../../assets/character/' + name, import.meta.url));
    return await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  } finally {
    if (oldSelf === undefined) delete globalThis.self;
    else globalThis.self = oldSelf;
    if (bitmap === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = bitmap;
  }
}

test('a model that rests with its arms down is raised to the rest pose of the clips', async () => {
  const clips = await loadRig('locomotion.glb'),
    bot = await loadRig('mixamo-bot-lowpoly.glb'),
    joints = {};
  bot.scene.traverse((node) => {
    if (node.isBone) joints[node.name.replace(/_\d+$/, '')] = node;
  });
  const reach = (side) => {
    bot.scene.updateMatrixWorld(true);
    const [shoulder, hand] = ['Arm', 'Hand'].map((j) => joints['mixamorig' + side + j].getWorldPosition(new Vector3()));
    return hand.sub(shoulder).normalize();
  };
  for (const side of ['Left', 'Right']) joints['mixamorig' + side + 'Arm'].rotateZ(1).rotateX(1);
  assert.ok(Math.abs(reach('Left').x) < 0.9, 'the arms are out of place to begin with');
  matchArmRest(clips, bot);
  assert.ok(reach('Left').x > 0.99 && reach('Right').x < -0.99, 'held straight out to each side');
});
