import {place} from './place.js';
import {createJoltHost, createFixedStep} from '../../src/core/index.js';
import {createCharacterController} from '../../src/character/index.js';
import {TRAVERSAL_GRAVITY, TRAVERSAL_PLAYER} from '../kit/traversal-movement.js';
import {createWalkGround} from './walk-ground.js';

// m. A walker is set down this far above the ground and lands on it. One
// found this far under it has left the loaded ground and is put back.
const PLACE = {above: 0.3, under: 2};
// m. The sea: the level its waves average, which they keep to at the shore
// where they are damped out, and the depth at the feet a walker turns back at.
export const SEA = {level: place.coast ? 0 : -Infinity, deep: 1.3};
// Ground under a foot: looked for from `above` to `below` the foot (m); a
// surface steeper than `slope` (its normal's Y) does not count.
const FOOT = {above: 0.45, below: 0.5, slope: 0.65};

// The walker's own Jolt world: the ground tiles around them and the kit's
// character controller, stepped at the kit's fixed rate.
// height(x, z): ground height in m. start: {x, z, heading}. solids: what
// stands on the ground, as createWalkGround takes it.
export function createWalkPhysics(J, height, start, solids = null) {
  const host = createJoltHost(J, {gravity: TRAVERSAL_GRAVITY});
  let ground, controller;
  function dispose() {
    controller?.dispose();
    ground?.dispose();
    host.dispose();
  }
  try {
    ground = createWalkGround(host, height, solids);
    controller = createCharacterController({
      J,
      jolt: host.jolt,
      layer: host.layers.moving,
      waterLevelAt: () => SEA.level,
      ...TRAVERSAL_PLAYER,
    });
  } catch (error) {
    dispose();
    throw error;
  }
  const stepper = createFixedStep(),
    previous = {x: 0, y: 0, z: 0, heading: 0};
  const top = {x: 0, y: 0, z: 0},
    bottom = {x: 0, y: 0, z: 0};
  // The last place the walker stood with dry feet.
  const shore = {...start};
  let home = start,
    intent;
  function remember() {
    const {x, y, z} = controller.position;
    previous.x = x;
    previous.y = y;
    previous.z = z;
    previous.heading = controller.heading;
  }
  function put(at) {
    ground.update(at.x, at.z, true);
    controller.teleport(at.x, height(at.x, at.z) + PLACE.above, at.z, at.heading);
    stepper.reset();
    remember();
  }
  // Puts the walker at a start, or back at the last one.
  function place(at = home) {
    home = at;
    Object.assign(shore, at);
    put(at);
  }
  function advance(t) {
    remember();
    controller.update(t, intent);
  }
  place();
  return {
    host,
    ground,
    controller,
    // Where the walker stood one physics step ago: a frame is drawn between
    // that and controller.position, `alpha` of the way.
    previous,
    get alpha() {
      return stepper.alpha;
    },
    place,
    // Height of the ground under a foot at a world point, or NaN; its normal goes into `normal`.
    groundAt(point, normal) {
      top.x = bottom.x = point.x;
      top.z = bottom.z = point.z;
      top.y = point.y + FOOT.above;
      bottom.y = point.y - FOOT.below;
      const hit = host.raycast(top, bottom);
      if (!hit || hit.normal.y < FOOT.slope) return NaN;
      normal.copy(hit.normal);
      return hit.point.y;
    },
    // asked: {moveX, moveZ, run, jump}, the controller's own input.
    // Returns nothing while the walker goes on, 'edge' when they left the
    // loaded ground and were put back at the last start, 'deep' when the
    // sea got too deep and they were put back where their feet were last dry.
    step(dt, asked) {
      intent = asked;
      ground.update(controller.position.x, controller.position.z);
      stepper.advance(dt, advance);
      const {x, y, z} = controller.position;
      if (!Number.isFinite(y) || y < height(x, z) - PLACE.under) {
        place();
        return 'edge';
      }
      if (SEA.level - y > SEA.deep) {
        put(shore);
        return 'deep';
      }
      if (controller.grounded && y >= SEA.level) {
        shore.x = x;
        shore.z = z;
        shore.heading = controller.heading;
      }
    },
    dispose,
  };
}
