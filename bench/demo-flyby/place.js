import {starts} from './drive-road.js';

// What the code needs to know about the place it draws. Another place is a
// folder in places/ with its own place.js and data under the names of assets/.
// scripts/place-overlay.mjs puts those files in the place of these.
export const place = {
  id: 'collioure',
  name: 'Collioure',
  region: 'Côte Vermeille',
  origin: [707000, 6159000], // Lambert-93 metres of x = 0, z = 0
  // The sea, and all that was authored for this port: boats, quays, cliffs,
  // towers, landing pads, the runway, the drive and the façades counted on photos.
  coast: true,
  // open: true, in a place with no land at all (places/ocean).
  observer: {latitude: 42.526, longitude: 3.085}, // degrees, for the sky
  timeZone: 'Europe/Paris', // whose clocks the page shows
  cloudBase: 520, // m above the sea
  floor: 0, // m, lowest ground the mist lies on. All its heights are counted from here
  mist: 'C', // way the mist is drawn at first, a letter of fog.path
  // What the façades are like where no photo shows them: painted in strong
  // colours, share of old stone houses without render, share with balconies.
  facades: {vivid: true, bareStone: 0.24, balconies: 1},
  lots: 6548, // buildings in the survey
  closeUp: {x: 0, z: 800}, // m, centre of the 1.6 km square with the sharper photo
  // How the aerial photo is corrected before it is lit. haze: share of the haze of a bright coastal photo that is taken
  // off. woods: colour factors for what is dark in it, trees above all. A clear, dark photo needs little of either.
  photo: {haze: 1, woods: [0.81, 1.1, 0.66]},
  boundaries: new URL('./assets/boundaries.gz', import.meta.url), // of its gardens (enclosures.js)
  // An inland place adds the URLs of its `trees` and of their `treeViews` (canopy.js), and of its
  // `rivers`, `beds` with the level of their water, and `current` with
  // the flow of the wide ones. It can name a private `site` (site.js).
  reliefRows: 667, // cells of 1.5 m from the origin to the north edge of the fine relief
  // Flight starts: x, altitude, z in m, heading in rad, then the camera's lift.
  // The keys are the ids of the buttons in index.html. Another place gives
  // `labels` for its own keys, and a `label` to each walk, and its `drives`: starts on roads.
  routes: {
    basin: [-3010, 365, 1800, -2.56, 0.285],
    valleys: [-2600, 420, 3560, -0.095, 0.44],
    overlook: [-325, 320, -625, -2.63, 0.37],
    dawn: [-640, 185, -540, -2.44],
    bay: [990, 222, -135, 1.9],
    cape: [4960, 158, 910, 1.94],
    ridge: [-5340, 1130, 6140, -0.69],
    town: [305, 83, 480, 1.39, 0.38],
    woods: [-1380, 141, 424, -0.18, 0.38],
    surf: [-344, 49, -250, 1.2, 0.38],
  },
  intro: 'basin', // the start shown behind the menu
  restart: 'bay', // where a flight resumes after a contact
  // Where a walk can start, each on a mapped road and clear of buildings: the
  // drive's own starts, a hill road above the town, and a street of gardens (x, z in m, heading in rad).
  walks: {
    harbour: starts.bay,
    houses: starts.lane,
    coast: starts.coast,
    hill: {x: -1362, z: 382, heading: Math.PI / 2},
    gardens: {x: 1275, z: 1289, heading: 2.29}, // rue du Gouverneur Général Lépine
  },
};
