import {SpotLight} from 'three';

// The car's beam on an open road, one more light of the street lamps' rig: it
// falls on the ground, the trees and the houses. Collioure's own road mesh
// draws its twin beams itself (road-finish.js).
const BEAM = {
  colour: 0xffe6bf,
  power: 12,
  decay: 0.7, // slower than a real lamp's: the eye adapts, the exposure does not
  reach: 62, // m
  cone: 0.42, // rad from the axis to the rim
  soft: 0.85, // share of the cone that fades
  ahead: 1.9, // m from the middle of the car
  height: 0.75, // m above it, over real lamps so that the road catches more
  aim: [18, -1.1], // m ahead, and below the lamp, the axis passes
};

export function createHeadlights(rig) {
  const spot = new SpotLight(BEAM.colour, 0, BEAM.reach, BEAM.cone, BEAM.soft, BEAM.decay);
  const remove = rig.add(spot, {air: 0, keep: true});
  spot.visible = false;
  return {
    // nose: unit vector ahead of the car. power: 0 to 1, as the lamps open.
    update({x, y, z}, nose, power = 0) {
      spot.visible = power > 0;
      spot.intensity = BEAM.power * power;
      spot.position.set(x + nose.x * BEAM.ahead, y + nose.y * BEAM.ahead + BEAM.height, z + nose.z * BEAM.ahead);
      const [far, down] = BEAM.aim;
      spot.target.position.copy(spot.position).addScaledVector(nose, far);
      spot.target.position.y += down;
    },
    dispose() {
      remove();
      spot.dispose();
    },
  };
}
