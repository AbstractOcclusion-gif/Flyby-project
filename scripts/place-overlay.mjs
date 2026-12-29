// Another place than Collioure: a folder of bench/demo-flyby/places whose files
// stand in for place.js and for the files of assets/ that have the same name.
// Both builds pass the page's modules through here, so the code names one path.
import {existsSync} from 'node:fs';
import {basename, dirname} from 'node:path';

const demo = 'bench/demo-flyby';
export const PLACE = process.env.PLACE;
const folder = 'places/' + PLACE;
if (PLACE && !existsSync(`${demo}/${folder}/place.js`)) throw Error(`No place called ${PLACE} in ${demo}/places`);

export function overlay(code, path) {
  if (!PLACE || basename(dirname(path)) !== basename(demo)) return code;
  return code.replace(/(['"])\.\/(?:assets\/([\w.-]+)|(place\.js))\1/g, (all, quote, asset, module) => {
    const name = asset ?? module;
    return existsSync(`${demo}/${folder}/${name}`) ? `${quote}./${folder}/${name}${quote}` : all;
  });
}
