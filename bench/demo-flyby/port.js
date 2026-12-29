import {createSeaCliffs} from './sea-cliffs.js';
import {createQuayside} from './quayside.js';
import {movingBoats} from './traffic.js';
import {mooredBoats} from './moorings.js';

// All that stands in or beside the sea. Only a place on the coast loads it.
export async function createPort({scene, renderer, terrain, sunlight, field, water, options}) {
  const cliffs = await createSeaCliffs(scene, terrain, sunlight);
  const fleet = mooredBoats(scene, terrain.shared, terrain.illumination, field.height, terrain.seabed);
  const traffic = movingBoats(renderer, scene, terrain, water, field, options);
  const quay = createQuayside(scene, terrain, options);
  return {
    cliffs,
    traffic,
    // The cliffs follow later in the frame, after the street lamps.
    update(camera, dt) {
      traffic.update(camera, dt);
      quay.update(camera);
      fleet.update(camera);
    },
    dispose() {
      cliffs.dispose();
      traffic.dispose();
      quay.dispose();
      fleet.dispose();
    },
  };
}
