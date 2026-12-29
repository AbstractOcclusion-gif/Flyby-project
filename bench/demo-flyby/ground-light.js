import {DirectionalLight, HemisphereLight} from 'three';

const SUN = {away: 50, strength: 2.2}; // m from what it lights, intensity in full daylight
const SKY = {sky: 0xfff8e5, ground: 0x8999bd, night: 0.6, day: 1.55}; // colours, intensity at night, added by day

// The light on what the player is on the ground, a car or a walker: the
// scenery has its own shaders and takes none of it.
export function createGroundLight(scene, target) {
  const sky = new HemisphereLight(SKY.sky, SKY.ground),
    sun = new DirectionalLight();
  sun.target = target;
  scene.add(sky, sun);
  return {
    // day: main.js's system.day.
    update(position, day) {
      sun.position.copy(position).addScaledVector(day.lightDir, SUN.away);
      sun.intensity = SUN.strength * day.daylight;
      sky.intensity = SKY.night + SKY.day * day.daylight;
    },
    dispose() {
      scene.remove(sky, sun);
    },
  };
}
