// Lacabarède, in the Thoré valley under the Montagne Noire. The data beside
// this file comes from Collioure's own scripts, run with PLACE=lacabarede and
// survey.json. ../../place.js explains the fields.
export const place = {
  id: 'lacabarede',
  name: 'Lacabarède',
  region: 'Vallée du Thoré',
  origin: [666000, 6263000],
  coast: false,
  observer: {latitude: 43.46, longitude: 2.58},
  timeZone: 'Europe/Paris',
  cloudBase: 1300, // clear of the ridge, 1013 m
  floor: 280, // the Thoré where it leaves the square
  mist: 'E',
  facades: {vivid: false, bareStone: 0.4, balconies: 0.15},
  lots: 2360,
  closeUp: {x: 0, z: -800},
  photo: {haze: 0.6, woods: [0.92, 1.04, 0.84]},
  reliefRows: 1334,
  rivers: new URL('./rivers.gz', import.meta.url),
  beds: new URL('./stream-beds.gz', import.meta.url),
  current: new URL('./river-current.gz', import.meta.url),
  boundaries: new URL('./boundaries.gz', import.meta.url),
  trees: new URL('./trees.gz', import.meta.url),
  treeViews: new URL('../../canopy/canopy.png', import.meta.url),
  routes: {
    valley: [-1500, 640, -1800, -2.25, 0.285],
    village: [1100, 430, -420, 1.57, 0.38],
    river: [-3000, 400, -700, -1.57, 0.38],
    treetops: [1500, 930, 1200, 1.57, 0.38],
    ridge: [300, 1180, 1500, 3.14],
  },
  labels: {valley: 'Valley', village: 'Village', river: 'Thoré', treetops: 'Treetops', ridge: 'Montagne Noire'},
  intro: 'valley',
  restart: 'valley',
  walks: {
    village: {x: 82.4, z: -470.5, heading: 0.39, label: 'Village'},
    church: {x: 138.3, z: -461.7, heading: 1.28, label: 'Church'},
    river: {x: 749, z: -310, heading: -1.8, label: 'Thoré bank'},
    stream: {x: -873.1, z: 1088.9, heading: -0.89, label: 'Small stream'},
    east: {x: 377.9, z: -479.9, heading: 2.75, label: 'East road'},
    forest: {x: 306.8, z: 905.7, heading: 2.45, label: 'Forest track'},
  },
  drives: {
    village: {x: 151.8, z: -509.0, heading: 1.09, label: 'Village'},
    main: {x: 562.6, z: -276.5, heading: -2.37, label: 'D612'},
    angles: {x: -107.6, z: -1755.0, heading: -2.17, label: 'Route d’Anglès'},
    dressou: {x: 374.4, z: 1170.0, heading: -1.64, label: 'Dressou'},
    track: {x: 306.8, z: 905.7, heading: 2.45, label: 'Forest track'},
  },
};
