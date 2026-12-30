// The open Atlantic, with no land and no survey: Collioure's ocean and clouds, on to the
// horizon and up to the edge of space (../../open-sky.js, ../../open-sea.js). ../../place.js explains the fields.
export const place = {
  id: 'ocean',
  name: 'Open Ocean',
  region: 'Atlantic, off the Azores',
  origin: [0, 0],
  coast: false,
  open: true, // water all around, and nothing else
  observer: {latitude: 38.5, longitude: -30},
  cloudBase: 700, // m, as measured under the clouds of the trade winds
  floor: 0,
  mist: 'C',
  facades: {vivid: false, bareStone: 0, balconies: 0},
  lots: 0,
  closeUp: {x: 0, z: 0},
  photo: {haze: 0, woods: [1, 1, 1]},
  reliefRows: 0,
  routes: {
    among: [-4918, 1750, 2520, 2.88, 0.3],
    waves: [600, 60, 900, 0.4],
    under: [-2200, 480, 1500, 1.2, 0.2],
    above: [3000, 3900, -2500, -2.3, 0.42],
    high: [-5000, 8000, 4000, 2.6, 0.42],
    top: [8000, 12000, 6000, 0.9, 0.46],
    space: [0, 38000, 0, -0.4, 0.4],
  },
  labels: {
    among: 'Among the clouds',
    waves: 'Over the waves · 60 m',
    under: 'Under the clouds',
    above: 'Above · 3.9 km',
    high: 'High · 8 km',
    top: 'Very high · 12 km',
    space: 'Edge of space · 38 km',
  },
  intro: 'among',
  restart: 'under',
  walks: {},
  drives: {},
};
