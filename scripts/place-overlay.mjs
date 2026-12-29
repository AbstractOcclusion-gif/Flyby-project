// Another place than Collioure: a folder of bench/demo-flyby/places whose files
// stand in for place.js and for the files of assets/ that have the same name.
// Both builds pass the page's modules through here, so the code names one path.
import {existsSync, readdirSync} from 'node:fs';
import {basename, dirname} from 'node:path';

const demo = 'bench/demo-flyby';
export const PLACE = process.env.PLACE;
const known = (id) => existsSync(`${demo}/places/${id}/place.js`);
if (PLACE && !known(PLACE)) throw Error(`No place called ${PLACE} in ${demo}/places`);
// Every place but Collioure, which is the page without an overlay.
export const PLACES = readdirSync(`${demo}/places`).filter(known);

export function overlay(code, path, id = PLACE) {
  const folder = 'places/' + id;
  if (!id || basename(dirname(path)) !== basename(demo)) return code;
  return code.replace(/(['"])\.\/(?:assets\/([\w.-]+)|(place\.js))\1/g, (all, quote, asset, module) => {
    const name = asset ?? module;
    return existsSync(`${demo}/${folder}/${name}`) ? `${quote}./${folder}/${name}${quote}` : all;
  });
}
