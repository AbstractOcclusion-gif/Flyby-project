// Babeau-Bouldoux, between the vineyards of Saint-Chinian and the Monts de
// Pardailhan. Baked by scripts/bake-place.sh from survey.json. ../../place.js
// explains the fields.
export const place = {
  id: 'babeau',
  name: 'Babeau-Bouldoux',
  region: 'Saint-Chinianais',
  origin: [691000, 6261000],
  coast: false,
  observer: {latitude: 43.44, longitude: 2.89},
  timeZone: 'Europe/Paris',
  cloudBase: 1050, // clear of the hills, 761 m
  floor: 120, // the Vernazobre at Saint-Chinian
  mist: 'E',
  facades: {vivid: false, bareStone: 0.35, balconies: 0.2},
  lots: 1238,
  closeUp: {x: 1600, z: 1600},
  photo: {haze: 0.6, woods: [0.92, 1.04, 0.84]},
  reliefRows: 667,
  rivers: new URL('./rivers.gz', import.meta.url),
  beds: new URL('./stream-beds.gz', import.meta.url),
  current: new URL('./river-current.gz', import.meta.url),
  boundaries: new URL('./boundaries.gz', import.meta.url),
  trees: new URL('./trees.gz', import.meta.url),
  treeViews: new URL('../../canopy/canopy.png', import.meta.url),
  site: '/flyby/babeau-site.glb', // private, see ../../site.js
  routes: {
    valley: [3500, 480, 3100, 0.85, 0.285],
    village: [2100, 340, 2050, 0.95, 0.38],
    vineyards: [-900, 330, 3100, -1.75, 0.38],
    river: [3700, 270, 2900, 0.95, 0.38],
    ridge: [-2300, 820, -2300, -2.4],
  },
  labels: {valley: 'Valley', village: 'Babeau', vineyards: 'Vineyards', river: 'Vernazobre', ridge: 'Pardailhan'},
  intro: 'valley',
  restart: 'valley',
  walks: {
    babeau: {x: 1350.5, z: 1469.1, heading: -1.76, label: 'Babeau'},
    bouldoux: {x: 1925.5, z: 830, heading: -1.29, label: 'Bouldoux'},
    square: {x: 1682.5, z: 1363.7, heading: -2.25, label: 'Village square'},
    street: {x: 1604, z: 1346, heading: 1.22, label: 'Village street'},
    presse: {x: 1581, z: 1420.6, heading: 2.57, label: 'Place de la Presse'},
    gardens: {x: 1793.8, z: 1179.5, heading: 2.78, label: 'Garden street'},
    donnadieu: {x: 96.6, z: 2557.6, heading: -2.75, label: 'Donnadieu'},
    stream: {x: 1497.7, z: 1559.8, heading: -1.98, label: 'Small stream'},
    vines: {x: 686, z: 2712, heading: 1.4, label: 'Vineyard track'},
  },
  drives: {
    village: {x: 1616.2, z: 1527.1, heading: 0.74, label: 'Babeau'},
    gardens: {x: 1781.2, z: 1212.4, heading: 2.78, label: 'Garden street'},
    main: {x: 2935.4, z: 2314.7, heading: 0.79, label: 'D612'},
    hills: {x: -3100, z: -316, heading: -1.03, label: 'Route de Rieussec'},
    cauduro: {x: -1434.9, z: -120.2, heading: -2.62, label: 'Cauduro'},
    track: {x: 686, z: 2712, heading: 1.4, label: 'Vineyard track'},
  },
};
