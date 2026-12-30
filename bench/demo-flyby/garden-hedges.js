import * as T from 'three';
import {hash2} from '../../src/core/hash.js';
import {configureTexture} from '../../src/core/data-texture.js';
import {leavedTreeGeometry} from '../../src/trees/index.js';
import {BUSH_PROFILE, mergeProfile} from '../../src/trees/profiles.js';
import {float} from './road-surface.js';

// Hedges: rows of leafy bushes, those of the library's boundaries (the ones laid by
// hand in InvestorsJourney) in Flyby's light. Nothing but their places is kept: the
// bushes around the camera are drawn in three weights, one instanced batch for each
// silhouette. The leaves are those of scripts/bake-flyby-leaves.py.
const HEDGE = {
  // What a survey says of a hedge's height is often the trees beside it: a share of it, m at least and at most.
  high: {garden: [0.55, 0.9, 1.6], wild: [0.6, 0.8, 1.5]},
  over: 0.35, // m seen above the wall it stands behind
  half: {garden: 0.48, wild: 0.62}, // m from the row to the side of a bush
  step: {garden: 0.75, wild: 1.05}, // m between two bushes
  uneven: {garden: 0.1, wild: 0.24}, // share by which a bush differs from the next
  stray: {garden: 0.05, wild: 0.22}, // m off the row
  sunk: 0.08, // share of its height under the ground
  tile: 1, // m, TILE in the bake
};
// Linear greens. One garden keeps the same plant all along.
const PLANTS = {
  garden: [[0.075, 0.135, 0.03], [0.05, 0.1, 0.034], [0.1, 0.16, 0.036], [0.065, 0.115, 0.045]],
  wild: [[0.085, 0.12, 0.034], [0.07, 0.1, 0.03], [0.11, 0.135, 0.045]],
};
// The same bush, lighter and lighter. to: m from the camera, full and eco. every: one bush in so many is drawn, wider.
const plain = {core: {detail: 0}};
const WEIGHTS = [
  {to: [20, 12], most: 420, every: 1, shapes: 3, bush: {...plain, cards: {perUnitArea: 12, scale: 0.7}}},
  {to: [70, 42], most: 900, every: 1, shapes: 1, bush: {...plain, cards: {perUnitArea: 4, scale: 1.05}, lobes: {count: [3, 3]}}},
  {to: [420, 260], most: 2600, every: 2, shapes: 1, bush: {...plain, cards: {perUnitArea: 0, scale: 1.2}, core: {detail: 0, radiusShare: 1, shade: 0.8}, lobes: {count: [1, 1]}}},
];
const WIDER = 1.7, // times the width of a bush that stands for two
  MOVE = 4; // m the camera travels between two uploads
export const HEDGE_REACH = WEIGHTS.at(-1).to[0];

export async function loadHedgeSkins() {
  const loader = new T.TextureLoader();
  const [leaves, tufts] = await Promise.all([
    loader.loadAsync(new URL('./assets/hedge-leaves.webp', import.meta.url).href),
    loader.loadAsync(new URL('./assets/hedge-tufts.webp', import.meta.url).href),
  ]);
  configureTexture(leaves, {wrap: T.RepeatWrapping, filter: 'mipmap', anisotropy: 4});
  configureTexture(tufts, {filter: 'mipmap'});
  return {leaves, tufts};
}

// The bushes of a hedge. line: of enclosures.js, the garden on its left. behind: half
// thickness, m, of the wall or fence it stands behind.
export function growHedge(line, style, height, bushes, behind = null) {
  const kind = style.wild ? 'wild' : 'garden',
    [share, least, most] = HEDGE.high[kind],
    high = Math.max(T.MathUtils.clamp(share * style.hedge, least, most), (style.low ?? 0) + (style.base ? HEDGE.over : 0)),
    half = HEDGE.half[kind],
    back = behind === null ? 0 : behind + half,
    plants = PLANTS[kind],
    tint = plants[Math.floor(hash2(...line.seed, 5) * plants.length)];
  for (const {x: px, z: pz, ax, az} of line.stations(HEDGE.step[kind])) {
    const vary = (k, by) => by * (2 * hash2(px, pz, k) - 1),
      across = back + vary(1, HEDGE.stray[kind]),
      x = px + az * across,
      z = pz - ax * across,
      h = high * (1 + vary(2, HEDGE.uneven[kind]));
    bushes.push({x, z, y: height(x, z) - HEDGE.sunk * h, h, r: half * (1 + vary(3, HEDGE.uneven[kind])), seed: hash2(px, pz, 4), tint, order: bushes.length});
  }
}

const vertexShader = `
attribute float leaf;
attribute vec4 root;  // place, height
attribute vec2 shape; // half width, seed
attribute vec3 tint;
varying vec3 site,slope,green;
varying vec2 tile;
varying float card;
void main(){
 float a=6.2832*shape.y,c=cos(a),s=sin(a);
 vec3 size=vec3(shape.x,root.w,shape.x),p=position*size,n=normal/size;
 site=root.xyz+vec3(c*p.x+s*p.z,p.y,c*p.z-s*p.x);
 slope=vec3(c*n.x+s*n.z,n.y,c*n.z-s*n.x);
 green=tint*color*(.85+.3*fract(shape.y*17.));tile=uv;card=leaf;
 gl_Position=projectionMatrix*viewMatrix*vec4(site,1.);
}`;
const fragmentShader = (lighting) => `
varying vec3 site,slope,green;
varying vec2 tile;
varying float card;
uniform sampler2D leaves,tufts;
${lighting}
void main(){
 vec3 n=normalize(slope),along=normalize(vec3(n.z,0.,-n.x)+vec3(1e-4,0.,0.)),up=cross(n,along);
 vec4 leaf=card>.5?texture2D(tufts,tile):vec4(texture2D(leaves,vec2(dot(site,along),site.y)/${float(HEDGE.tile)}).rgb,1.);
 if(leaf.a<.45)discard;
 vec2 lean=leaf.gb*2.-1.;
 gl_FragColor=vec4(illuminate(site,normalize(n+.8*(along*lean.x-up*lean.y)),green*(.14+1.5*leaf.r),vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

export function createBushes(scene, skins, shared, lighting) {
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true, // the shade of the bush, dark at its foot
    uniforms: {...shared, leaves: {value: skins.leaves}, tufts: {value: skins.tufts}},
    vertexShader,
    fragmentShader: fragmentShader(lighting),
  });
  const group = new T.Group();
  group.name = 'Hedges';
  scene.add(group);
  const weights = WEIGHTS.map((weight) => ({
    ...weight,
    meshes: Array.from({length: weight.shapes}, (_, variant) => {
      const bush = leavedTreeGeometry(mergeProfile(BUSH_PROFILE, weight.bush), variant),
        geometry = new T.InstancedBufferGeometry().copy(bush),
        most = Math.ceil(weight.most / weight.shapes);
      bush.dispose();
      const buffers = Object.entries({root: 4, shape: 2, tint: 3}).map(([name, width]) => {
        const a = new T.InstancedBufferAttribute(new Float32Array(most * width), width).setUsage(T.DynamicDrawUsage);
        geometry.setAttribute(name, a);
        return a;
      });
      const mesh = new T.Mesh(geometry, material);
      mesh.frustumCulled = false;
      group.add(mesh);
      return {mesh, geometry, buffers, most};
    }),
  }));
  const last = new T.Vector3(Infinity, 0, 0);
  let known = -1;
  return {
    group,
    // chunks: what the camera is near, the closest first. version: changes when one was added.
    update(camera, chunks, version, eco) {
      const p = camera.position;
      if (known === version && last.distanceTo(p) < MOVE) return;
      known = version;
      last.copy(p);
      for (const {meshes} of weights) for (const {geometry} of meshes) geometry.instanceCount = 0;
      for (const {bushes} of chunks)
        for (const bush of bushes) {
          const away = Math.hypot(bush.x - p.x, bush.y - p.y, bush.z - p.z),
            weight = weights.find(({to}) => away < to[eco ? 1 : 0]);
          if (!weight || bush.order % weight.every) continue;
          const {geometry, buffers, most} = weight.meshes[Math.floor(bush.seed * weight.shapes)],
            k = geometry.instanceCount;
          if (k === most) continue;
          const [root, shape, tint] = buffers;
          root.setXYZW(k, bush.x, bush.y, bush.z, bush.h);
          shape.setXY(k, bush.r * (weight.every > 1 ? WIDER : 1), bush.seed);
          tint.setXYZ(k, ...bush.tint);
          geometry.instanceCount++;
        }
      for (const {meshes} of weights)
        for (const {mesh, geometry, buffers} of meshes) {
          mesh.visible = geometry.instanceCount > 0;
          for (const a of buffers) a.needsUpdate = true;
        }
    },
    dispose() {
      group.removeFromParent();
      for (const {meshes} of weights) for (const {geometry} of meshes) geometry.dispose();
      material.dispose();
    },
  };
}
