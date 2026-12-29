import * as T from 'three';
import {hash2} from '../../src/core/hash.js';
import {configureTexture} from '../../src/core/data-texture.js';
import {float} from './road-surface.js';

// Hedges: a leafy ribbon that follows the ground, and close to the camera loose
// tufts that break its outline. Both use the leaves of scripts/bake-flyby-leaves.py.
const HEDGE = {
  tile: 1, // m, TILE in the bake
  step: {clipped: 0.8, wild: 1.6}, // m between two sections
  width: {clipped: [0.36, 0.06], wild: [0.42, 0.13]}, // m of half width: least, then per metre of height
  uneven: {clipped: 0.07, wild: 0.24}, // share by which a section differs from the next
  lump: {clipped: 0.07, wild: 0.16}, // m by which each point of the surface stands out or in
  patch: [0.19, 0.75], // repeats per metre of the lighter and darker patches, and their contrast
  foot: 0.15, // m below ground
  end: 0.45, // share of its size at both ends
  hollow: [0.42, 0.75], // light at the foot, and the share of its height where it is full
};
// Half of a section, from the foot over the shoulder to the crown: share of the half width, of the height.
const PROFILE = {
  clipped: [[0.86, 0], [1, 0.3], [0.97, 0.62], [0.9, 0.9], [0.5, 1]],
  wild: [[0.62, 0], [1, 0.42], [0.72, 0.82], [0.2, 1]],
};
// Linear greens. One garden keeps the same plant all along.
const PLANTS = {
  clipped: [[0.075, 0.135, 0.03], [0.05, 0.1, 0.034], [0.1, 0.16, 0.036], [0.065, 0.115, 0.045]],
  wild: [[0.085, 0.12, 0.034], [0.07, 0.1, 0.03], [0.11, 0.135, 0.045]],
};
const TUFT = {
  most: 3400,
  reach: {full: 46, eco: 26}, // m from the camera
  each: 11, // per section
  size: [0.26, 0.46], // m across
  sunk: 0.05, // m of its middle inside the ribbon
  move: 3, // m the camera travels between two uploads
};

const surface = `
vec3 leafNormal(vec3 n,vec2 slant){
 vec3 along=normalize(vec3(n.z,0.,-n.x)+vec3(1e-4,0.,0.)),up=cross(n,along);
 return normalize(n+.8*(along*slant.x-up*slant.y));
}`;
const finish = `
 #include <tonemapping_fragment>
 #include <colorspace_fragment>`;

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

export function hedgeMaterial(skins, shared, lighting) {
  return new T.ShaderMaterial({
    uniforms: {...shared, leaves: {value: skins.leaves}},
    vertexShader: `
attribute vec3 tint;
attribute float depth;
varying vec3 site,slope,green;
varying vec2 tile;
varying float open;
void main(){
 site=position;slope=normal;green=tint;tile=uv;open=depth;
 gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`,
    fragmentShader: `
varying vec3 site,slope,green;
varying vec2 tile;
varying float open;
uniform sampler2D leaves;
${lighting}
${surface}
void main(){
 vec3 leaf=texture2D(leaves,tile/${float(HEDGE.tile)}).rgb;
 vec3 n=leafNormal(normalize(slope),leaf.gb*2.-1.);
 // Read far below its own scale, the same tile gives broad patches that hold at a distance.
 float patches=1.+${float(HEDGE.patch[1])}*(texture2D(leaves,tile*${float(HEDGE.patch[0])}+.37,2.).r-.6);
 gl_FragColor=vec4(illuminate(site,n,green*open*patches*(.14+1.5*leaf.r),vec3(0.)),1.);
 ${finish}
}`,
  });
}

// line: of enclosures.js, the garden on its left. behind: half thickness, m, of the wall or fence
// the hedge stands behind. sink: arrays of the chunk, whose sections serve the tufts.
export function growHedge(line, style, height, sink, behind = null) {
  const kind = style.wild ? 'wild' : 'clipped',
    [least, per] = HEDGE.width[kind],
    plants = PLANTS[kind],
    tint = plants[Math.floor(hash2(...line.seed, 5) * plants.length)];
  const sections = [];
  let along = 0;
  const back = behind === null ? 0 : behind + least + per * style.hedge;
  for (const {x: px, z: pz, ax, az, first, last, step} of line.stations(HEDGE.step[kind])) {
    const x = px + az * back,
      z = pz - ax * back;
    const vary = (k) => 1 + HEDGE.uneven[kind] * (2 * hash2(x, z, k) - 1),
      size = first || last ? HEDGE.end : 1;
    along = first ? 0 : along + step;
    sections.push({x, z, ax, az, first, along, tint, y: height(x, z), w: (least + per * style.hedge) * vary(1) * size, h: style.hedge * vary(2) * (0.5 + 0.5 * size), kind});
  }
  const half = PROFILE[kind],
    ring = [...half.map(([a, b]) => [a, b]), ...half.map(([a, b]) => [-a, b]).reverse()];
  for (const s of sections) {
    const start = sink.position.length / 3;
    let around = 0,
      previous;
    ring.forEach(([a, b], i) => {
      const lump = b ? HEDGE.lump[kind] * (2 * hash2(s.x + 1.7 * i, s.z - 2.3 * i, 3) - 1) : 0,
        side = a * s.w + Math.sign(a) * lump,
        up = b * s.h + (b ? lump : -HEDGE.foot);
      const [before, after] = [ring[Math.max(0, i - 1)], ring[Math.min(ring.length - 1, i + 1)]];
      // Across the section, turned a quarter outwards.
      const n = new T.Vector2((after[1] - before[1]) * s.h, -(after[0] - before[0]) * s.w).normalize();
      if (previous) around += Math.hypot(side - previous[0], up - previous[1]);
      previous = [side, up];
      sink.position.push(s.x - s.az * side, s.y + up, s.z + s.ax * side);
      sink.normal.push(-s.az * n.x, n.y, s.ax * n.x);
      sink.uv.push(s.along, around);
      sink.tint.push(...s.tint);
      sink.depth.push(T.MathUtils.lerp(HEDGE.hollow[0], 1, Math.min(1, b / HEDGE.hollow[1])));
      if (i && !s.first) {
        const k = start + i,
          j = k - ring.length;
        sink.index.push(j - 1, k - 1, k, j - 1, k, j);
      }
    });
  }
  sink.sections.push(...sections);
}

export function createTufts(scene, skins, shared, lighting) {
  const quad = new T.PlaneGeometry(1, 1),
    geometry = new T.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.attributes.position);
  geometry.setAttribute('uv', quad.attributes.uv);
  const buffer = (name, n) => {
    const a = new T.InstancedBufferAttribute(new Float32Array(TUFT.most * n), n).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const root = buffer('root', 4),
    facing = buffer('facing', 4),
    tint = buffer('tint', 3),
    reach = {value: TUFT.reach.full};
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {...shared, tufts: {value: skins.tufts}, reach},
    vertexShader: `
attribute vec4 root,facing;
attribute vec3 tint;
uniform float reach;
varying vec3 site,slope,green;
varying vec2 tile;
void main(){
 slope=facing.xyz;green=tint;
 vec3 along=normalize(vec3(slope.z,0.,-slope.x)+vec3(1e-4,0.,0.)),up=cross(slope,along);
 float turn=facing.w*6.2832,size=root.w*(1.-smoothstep(.6*reach,reach,distance(cameraPosition,root.xyz)));
 vec2 p=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*position.xy*size;
 // Lifted at one edge, so that a tuft stands off the hedge.
 site=root.xyz+along*p.x+up*p.y+slope*size*.55*(position.y+.5);
 tile=(floor(vec2(fract(facing.w*7.),fract(facing.w*13.))*2.)+uv)*.5;
 gl_Position=projectionMatrix*viewMatrix*vec4(site,1.);
}`,
    fragmentShader: `
varying vec3 site,slope,green;
varying vec2 tile;
uniform sampler2D tufts;
${lighting}
${surface}
void main(){
 vec4 leaf=texture2D(tufts,tile);
 if(leaf.a<.45)discard;
 gl_FragColor=vec4(illuminate(site,leafNormal(normalize(slope),leaf.gb*2.-1.),green*(.14+1.5*leaf.r),vec3(0.)),1.);
 ${finish}
}`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Hedge tufts';
  mesh.frustumCulled = false;
  scene.add(mesh);
  const last = new T.Vector3(Infinity, 0, 0);
  let known = -1;
  let count = 0;
  function add(s) {
    for (let k = 0; k < TUFT.each && count < TUFT.most; k++) {
      const pick = (n) => hash2(s.x + 0.37 * k, s.z - 0.61 * k, n),
        side = pick(11) < 0.5 ? -1 : 1,
        half = PROFILE[s.kind],
        at = pick(12) * (half.length - 1),
        i = Math.floor(at),
        [a, b] = half[i],
        [c, d] = half[i + 1],
        t = at - i;
      const out = T.MathUtils.lerp(a, c, t) * s.w - TUFT.sunk,
        up = T.MathUtils.lerp(b, d, t) * s.h - TUFT.sunk,
        slip = (pick(13) - 0.5) * HEDGE.step[s.kind];
      const nx = (d - b) * s.h,
        ny = (a - c) * s.w,
        size = Math.hypot(nx, ny);
      const light = T.MathUtils.lerp(HEDGE.hollow[0], 1, Math.min(1, up / s.h / HEDGE.hollow[1])) * (0.85 + 0.3 * pick(14));
      root.setXYZW(count, s.x - s.az * out * side + s.ax * slip, s.y + up, s.z + s.ax * out * side + s.az * slip, T.MathUtils.lerp(...TUFT.size, pick(15)));
      facing.setXYZW(count, (-s.az * side * nx) / size, ny / size, (s.ax * side * nx) / size, pick(16));
      tint.setXYZ(count++, ...s.tint.map((v) => v * light));
    }
  }
  return {
    mesh,
    // chunks: what the camera is near. version: changes when one was added.
    update(camera, chunks, version, eco) {
      const p = camera.position;
      reach.value = eco ? TUFT.reach.eco : TUFT.reach.full;
      if (known === version && last.distanceTo(p) < TUFT.move) return;
      known = version;
      last.copy(p);
      count = 0;
      const near = [];
      for (const {sections} of chunks)
        for (const s of sections) {
          const d = (s.x - p.x) ** 2 + (s.y - p.y) ** 2 + (s.z - p.z) ** 2;
          if (d < (reach.value + TUFT.move) ** 2) near.push([d, s]);
        }
      near.sort((a, b) => a[0] - b[0]);
      for (const [, s] of near) add(s);
      mesh.visible = count > 0;
      geometry.instanceCount = count;
      for (const a of [root, facing, tint]) a.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      quad.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
