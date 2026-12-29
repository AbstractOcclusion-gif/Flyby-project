import * as T from 'three';
import bounds from './canopy/bounds.json' with {type: 'json'};
import {cardFragment, cardVertex, colourGLSL} from './canopy/shaders.js';
import {selectValley} from './canopy/stands.js';
import {BAY, SOUTH, loadPacked} from './coast.js';
import {rootHeight} from './cover.js';
import {batch, NEAR_TREES, SINK} from './forest.js';
import {gustGLSL} from './gust.js';
import {place} from './place.js';
import {viewCone} from './visibility.js';
import {hash2} from '../../src/core/hash.js';

// Every tree LiDAR measured, for places that are mostly forest. The crown
// cards, their atlas and the selection are Universe's (bench/demo-earth/forest):
// two triangles a tree, one of 49 views baked from EZ-Tree, tinted by the aerial
// photo. Flyby adds its own light, its roads and its oak close to the camera.

// Mirrors scripts/bake-flyby-trees.py.
const PAGE = 500, // m
  PAGES = BAY / PAGE,
  UNIT = 32, // records are in 1/32 m
  FIELDS = 5, // x, z, height, crown radius, tint: below zero for conifers
  STRIDE = 6; // the same with the ground height second, as stands.js reads them
const SHARE = 0.7; // of the measured trees, Universe's setting on the tablet
const REACH = {eco: 940, full: 1250}, // m, Universe's as well
  ECO_LEVELS = 2; // quality levels that use the shorter reach
const NEAR = 100, // m within which a broadleaf tree is the authored oak
  ROOTS = 110, // m within which plants get a contact shadow
  FINE = [58, 175]; // m over which roots leave the fine relief, as in forest.js
const CARDS = 16000,
  CEILING = 2500, // m above the ground from which no tree is drawn
  STEP = 12, // m of travel between two selections
  TURN = 0.09, // rad of turn between two selections, well inside viewCone's margin
  ROAD_GAP = 1.5; // m from a carriageway to a trunk
const PLANTED = [10, 2.4]; // m, height and crown radius of a tree set by hand
const ATLAS = {side: 14, cell: 112, rim: 3}; // cells across, then pixels
const TINT = 0.7, // weight of the photo in a crown's colour
  TINT_METRES = 10; // m of photo averaged for it

export async function loadTrees(loader) {
  const [data, atlas] = await Promise.all([
    loadPacked(place.trees),
    loader.loadAsync(place.treeViews.href ?? place.treeViews),
  ]);
  atlas.premultiplyAlpha = true;
  const {side, cell, rim} = ATLAS;
  const rects = new Uint8Array(side * side * 4);
  bounds.forEach(([left, bottom, right, top], i) => {
    rects.set([Math.max(0, left - rim), Math.max(0, bottom - rim), Math.min(cell, right + rim), Math.min(cell, top + rim)], 4 * i);
  });
  const fits = new T.DataTexture(rects, side, side);
  fits.needsUpdate = true;
  return {
    ...decodeTrees(data),
    atlas,
    fits,
    dispose() {
      atlas.dispose();
      fits.dispose();
    },
  };
}

export function decodeTrees(buffer) {
  const counts = new Uint32Array(buffer, 0, PAGES * PAGES),
    fields = new Int16Array(buffer, counts.byteLength);
  const total = counts.reduce((a, b) => a + b, 0);
  if (fields.length !== total * FIELDS) throw Error('Invalid tree survey');
  const starts = [];
  let first = 0;
  for (const count of counts) {
    starts.push(first);
    first += count;
  }
  return {
    total,
    // The records of one page that stand clear of roads and buildings, on the ground of this world.
    page(i, j, world, buildings) {
      const k = j * PAGES + i,
        x0 = i * PAGE - BAY / 2,
        z0 = j * PAGE - BAY / 2 + SOUTH,
        rows = [];
      for (let n = starts[k]; n < starts[k] + counts[k]; n++) {
        const [u, v, high, radius, tint] = Array.from({length: FIELDS}, (_, f) => fields[f * total + n]);
        const x = x0 + u / UNIT,
          z = z0 + v / UNIT;
        if (hash2(x, z, 5) > SHARE || world.roadGap?.(x, z) < ROAD_GAP || world.inWater?.(x, z)) continue;
        if (world.cleared?.(x, z) || buildings?.surface(x, z)) continue;
        rows.push(u, (world.heightAt(x, z) - SINK) * UNIT, v, high, radius, tint);
      }
      for (const {x, z, conifer} of world.planted ?? []) {
        const u = x - x0,
          v = z - z0;
        if (u < 0 || v < 0 || u >= PAGE || v >= PAGE) continue;
        rows.push(u * UNIT, (world.heightAt(x, z) - SINK) * UNIT, v * UNIT, ...PLANTED.map((n) => n * UNIT), conifer ? -UNIT : UNIT);
      }
      return {x: x0, z: z0, records: new Float32Array(rows)};
    },
  };
}

const shared = `
varying vec3 site,paint,slope,canopyUp;
varying vec2 tile;
varying float kind;
// No dated seasons in Flyby: the bare winter views stay unused.
const bool datedWeather=false;
const vec3 seasonalSurface=vec3(0.);
vec3 seasonalPaint(vec3 colour,vec3 surface,float amount){return colour;}
`;
function cards(trees, photo, uniforms, lighting) {
  const geometry = new T.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 2, 3, 0]);
  const rows = new T.InstancedInterleavedBuffer(new Float32Array(CARDS * STRIDE), STRIDE).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('tree', new T.InterleavedBufferAttribute(rows, 4, 0));
  geometry.setAttribute('form', new T.InterleavedBufferAttribute(rows, 2, 4));
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    defines: {CANOPY_CARD: 1, ...(uniforms.shower ? {WIND_FRONT: 1} : {})},
    uniforms: {
      ...uniforms,
      canopyAtlas: {value: trees.atlas},
      canopyFits: {value: trees.fits},
      canopyTint: {value: TINT},
      crownPhoto: {value: photo},
      crownGain: {value: new T.Vector4(1, 1, 1, 1)},
      crownTransform: {
        value: new T.Vector4(0.5, 0.5 - SOUTH / BAY, 1 / BAY, Math.max(0, Math.log2((photo.image.width * TINT_METRES) / BAY))),
      },
    },
    vertexShader: `
${uniforms.shower ? gustGLSL : ''}
${shared}
${colourGLSL}
attribute vec4 tree;
attribute vec2 form;
uniform float clock,heading;
uniform sampler2D canopyFits;
const float winterPreview=0.,weatherMode=0.;
void main(){
 vec3 p,localEye=cameraPosition;
 float time=clock;
 ${cardVertex}
 #ifdef WIND_FRONT
 p.xz+=vec2(cos(heading),sin(heading))*windFront(tree.xz)*min(.88,high*.093)*(.5+offset.y);
 #endif
 site=p;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`,
    fragmentShader: `
${shared}
${lighting}
uniform sampler2D canopyAtlas;
vec4 readCrown(vec2 at,float winter){
 vec2 span=fwidth(at)*${ATLAS.side * ATLAS.cell}.;
 float lod=clamp(log2(max(1.,max(span.x,span.y)))-.32,0.,4.);
 vec4 view=textureLod(canopyAtlas,at,lod);
 if(view.a<mix(.37-.032*lod,.16-.022*lod,winter))discard;
 return view;
}
void main(){
 vec3 n,c=paint;
 ${cardFragment}
 gl_FragColor=vec4(illuminate(site,n,c*c,vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Canopy';
  mesh.frustumCulled = false;
  mesh.renderOrder = -3;
  let count = 0;
  return {
    mesh,
    add(x, y, z, high, radius, tint) {
      if (count === CARDS) return;
      const at = STRIDE * count++,
        {array} = rows;
      array[at] = x;
      array[at + 1] = y;
      array[at + 2] = z;
      array[at + 3] = high;
      array[at + 4] = radius;
      array[at + 5] = tint;
    },
    upload() {
      mesh.visible = count > 0;
      geometry.instanceCount = count;
      if (count) {
        rows.clearUpdateRanges();
        rows.addUpdateRange(0, count * STRIDE);
        rows.needsUpdate = true;
      }
      count = 0;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

// Stands in for createForest, with the same interface.
export function createCanopy({world, shared: light, lighting, water, oak, field, buildings, photo, budget}) {
  const {trees} = field;
  const uniforms = {...light, clock: water.clock, chop: water.chop, heading: water.heading};
  const far = cards(trees, photo, uniforms, lighting);
  const near = batch(
    oak.template,
    NEAR_TREES,
    true,
    {...uniforms, oakViews: {value: false}, leaves: {value: oak.foliage}, bark: {value: oak.bark}},
    lighting,
  );
  const group = new T.Group();
  group.add(far.mesh, near.mesh);
  const pages = new Map(),
    roots = [],
    last = new T.Vector3(Infinity, 0, 0),
    look = new T.Vector3(),
    forward = new T.Vector3(),
    view = {forward, near: NEAR};
  let eye, lastState;
  function draw(records, i, x, y, z, amount, close) {
    const distance = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    if (distance < FINE[1] && world.relief?.active(x, z))
      y = T.MathUtils.lerp(rootHeight(world, x, z, 1.5) - SINK, y, T.MathUtils.smoothstep(distance, ...FINE));
    const high = (records[i + 3] / UNIT) * amount,
      tint = records[i + 5] / UNIT;
    if (distance < ROOTS) roots.push({x, y, z, h: high});
    if (close && oak.enabled && tint > 0 && near.count < near.limit) {
      near.stands.setX(near.count, 0);
      near.plants.setXYZW(near.count++, x, y, z, high);
    } else far.add(x, y, z, high, records[i + 4] / UNIT, tint);
  }
  const buffers = [false, true].map((close) => ({
    append: (records, i, x, y, z, amount) => draw(records, i, x, y, z, amount, close),
  }));
  return {
    group,
    roots,
    update(camera) {
      const reach = budget?.level < ECO_LEVELS ? REACH.eco : REACH.full,
        cone = viewCone(camera),
        state = [reach, cone, oak.enabled, buildings?.version, world.relief?.version].join('/');
      eye = camera.position;
      camera.getWorldDirection(forward);
      if (state === lastState && last.distanceToSquared(eye) < STEP ** 2 && forward.dot(look) > Math.cos(TURN)) return;
      // After a jump load every page at once. In flight the next ones come one a frame, at the faded rim.
      let loads = last.distanceTo(eye) > reach / 2 ? Infinity : 1;
      lastState = state;
      last.copy(eye);
      look.copy(forward);
      Object.assign(view, {
        x: eye.x,
        z: eye.z,
        alt: eye.y,
        limit: reach,
        coneCos: cone,
      });
      roots.length = near.count = 0;
      if (eye.y - world.heightAt(eye.x, eye.z) < CEILING) {
        const column = (x) => Math.floor((x + BAY / 2) / PAGE),
          row = (z) => column(z - SOUTH);
        for (let j = Math.max(0, row(eye.z - reach)); j <= Math.min(PAGES - 1, row(eye.z + reach)); j++)
          for (let i = Math.max(0, column(eye.x - reach)); i <= Math.min(PAGES - 1, column(eye.x + reach)); i++) {
            const key = j * PAGES + i;
            if (!pages.has(key)) {
              if (!loads--) {
                lastState = undefined;
                loads = 0;
                continue;
              }
              pages.set(key, trees.page(i, j, world, buildings));
            }
            const page = pages.get(key);
            if (page.records.length) selectValley(page.records, page.x, page.z, buffers, view);
          }
      }
      near.upload();
      far.upload();
    },
    dispose() {
      near.dispose();
      far.dispose();
      oak.dispose();
      pages.clear();
    },
  };
}
