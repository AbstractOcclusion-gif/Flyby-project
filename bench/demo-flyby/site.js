import {MathUtils} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {engrave} from './segment-field.js';
import {keyFor, TILE} from './cover.js';
import {place} from './place.js';

// A property laid out by hand on the surveyed ground: models, a pool, a brook,
// hedges and fences. scripts/bake-site.py packs it into one private file, named
// by place.site, which only the development server and the private offline build
// can read. Everywhere else the survey stays as it is.
const HEDGE_STEP = 1.2, // m between two hedge plants
  FLOOR = 0.3, // m of dug ground hidden under a pool's floor
  SHELF = {margin: 0.4, blend: 4}, // m of level ground around a pool's coping, then back to the slope
  PEN = {trees: 1, weeds: 0.4}, // m kept clear around the ground of an animal
  DUG = 2.2; // m from the pool's rim inward where the ground is dug, wider than a cell's diagonal

export async function loadSite() {
  if (!place.site || !(place.site.startsWith('data:') || import.meta.env?.DEV)) return null;
  const {scene} = await new GLTFLoader().loadAsync(place.site);
  const site = createSite(scene.userData);
  site.model = scene;
  // Its starts join those of the place, first in each menu.
  const {label, route, walk, drive} = scene.userData;
  place.routes.site = route;
  place.labels = {site: label, ...place.labels};
  place.walks = {site: {...walk, label}, ...place.walks};
  place.drives = {site: {...drive, label}, ...place.drives};
  return site;
}

// Local metres of a turned rectangle: along its length, across, and how far outside it.
export function within({x, z, yaw}, long, short, px, pz) {
  const a = MathUtils.degToRad(yaw),
    dx = px - x,
    dz = pz - z;
  const along = Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) - long,
    across = Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) - short;
  return Math.hypot(Math.max(0, along), Math.max(0, across)) || Math.max(along, across);
}

// The animals of a site, for createHerd: on their piece of ground, or on a pool.
export const herdOf = (site) =>
  (site?.farm?.herd ?? []).map(({pool, ...group}) => {
    const p = site.pools[pool];
    return p ? {...group, area: p, water: p.y + p.rim - p.below} : group;
  });

export function createSite(layout) {
  const near = (circles) => (x, z) => circles.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < r * r);
  return {
    ...layout,
    // Before the road and river textures exist.
    paint(rivers) {
      for (const {points, half} of layout.streams) engrave(rivers.bytes, rivers.table, points, [half, 1, 0]);
    },
    plant(cover) {
      for (const run of layout.hedges)
        for (let i = 1; i < run.length; i++) {
          const [[ax, az], [bx, bz]] = [run[i - 1], run[i]],
            steps = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / HEDGE_STEP));
          for (let k = i > 1 ? 1 : 0; k <= steps; k++) {
            const x = MathUtils.lerp(ax, bx, k / steps),
              z = MathUtils.lerp(az, bz, k / steps),
              key = keyFor(Math.floor(x / TILE), Math.floor(z / TILE));
            if (!cover.hedges.has(key)) cover.hedges.set(key, []);
            cover.hedges.get(key).push(x, z);
          }
        }
    },
    // pads: [{x, z, yaw, w, d, id, pad}] of the models that stand on level ground.
    shape(world, pads) {
      const original = world.heightAt;
      const level = new Map();
      for (const p of pads) if (!p.pad.with) level.set(p.id, p.pad.y ?? original(p.x, p.z));
      const heights = pads.map((p) => level.get(p.pad.with ?? p.id));
      if (heights.some((h) => h === undefined)) throw Error('A level pad follows a model that has none');
      const {pools} = layout;
      for (const p of pools) p.y = original(p.x, p.z);
      world.heightAt = (x, z, cell) => {
        let y = original(x, z, cell);
        pads.forEach((p, i) => {
          const out = within(p, p.w / 2 + p.pad.margin, p.d / 2 + p.pad.margin, x, z);
          if (out < p.pad.blend) y = MathUtils.lerp(heights[i], y, MathUtils.smoothstep(out, 0, p.pad.blend));
        });
        for (const p of pools) {
          const edge = p.wall + p.coping + SHELF.margin,
            out = within(p, p.long + edge, p.short + edge, x, z);
          if (out < SHELF.blend) y = MathUtils.lerp(p.y, y, MathUtils.smoothstep(out, 0, SHELF.blend));
          if (within(p, p.long - DUG, p.short - DUG, x, z) < 0) y = p.y + p.rim - p.depth - FLOOR;
        }
        return y;
      };
      // m outside the nearest model that stands on its pad, or the coping of a pool.
      world.builtGap = (x, z) =>
        Math.min(
          ...pads.map((p) => within(p, p.w / 2, p.d / 2, x, z)),
          ...pools.map((p) => within(p, p.long + p.wall + p.coping, p.short + p.wall + p.coping, x, z)),
        );
      world.hidden = near(layout.hide);
      const pens = (layout.farm?.herd ?? []).filter((g) => g.area),
        clear = near(layout.clear),
        kept = (groups, margin) => (x, z) => groups.some(({area: a}) => within(a, a.long, a.short, x, z) < margin),
        treeless = kept(pens, PEN.trees);
      world.cleared = (x, z) => clear(x, z) || treeless(x, z);
      // Trodden bare, but for the paddocks where grass is left.
      world.trodden = kept(pens.filter((g) => !g.grass), PEN.weeds);
      world.planted = layout.trees;
    },
  };
}
