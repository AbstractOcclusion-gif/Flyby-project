import * as T from 'three';
import {hash2} from '../../src/core/hash.js';
import {configureTexture} from '../../src/core/data-texture.js';
import {loadPacked} from './coast.js';

// Animals that live on a piece of ground: they stand, eat and stroll. One draw
// for each species. The movements are rows of bone matrices in a texture, two of
// them mixed by the vertex shader, so an animal costs the processor a few sums.
// Models: Fur Loop and animaJS, packed by scripts/bake-flyby-animals.py.
const HERD = {
  reach: 140, // m from the camera
  mix: 0.35, // s from one movement to the next
  turn: 1.8, // rad/s
  bolt: 5, // rad/s when it runs away
  spread: 0.35, // rad between the ways of a group that runs away
  arrive: 0.25, // m from where it wanted to go
  gap: 0.7, // share of two animals' lengths they keep between them
  dusk: -0.03, // sine of the sun's height under which they rest
  dawn: 0.22, // and up to which a rooster crows in the morning light
  bob: [0.008, 1.7], // m and rad/s of a swimmer on the water
  shadow: [0.95, 0.62, 0.5], // half width and length of the shadow, times the animal's, and its strength
};
// stay: s of each movement, least and most. stroll: chance to go elsewhere next. eat: chance to eat, else it stands.
// indoors: it sleeps in its house. level: it stays upright on a slope. night: it is up at night.
// run: m/s when it runs away. haste: speed of that movement.
const HABITS = {
  goat: {stay: [3, 11], stroll: 0.35, eat: 0.6},
  'draft-horse': {stay: [6, 18], stroll: 0.3, eat: 0.7},
  goose: {stay: [3, 9], stroll: 0.45, eat: 0.5, indoors: true, level: true},
  chicken: {stay: [2, 6], stroll: 0.45, eat: 0.75, indoors: true, level: true},
  rooster: {stay: [2, 7], stroll: 0.4, eat: 0.35, indoors: true, level: true},
  mallard: {stay: [2, 8], stroll: 0.6, eat: 0.35, level: true},
  'german-giant': {stay: [3, 12], stroll: 0.3, eat: 0.6, indoors: true},
  'roe-deer': {stay: [4, 12], stroll: 0.35, eat: 0.65, night: true, run: 11, haste: 1},
  'wild-boar': {stay: [3, 9], stroll: 0.45, eat: 0.75, night: true, run: 7.5, haste: 1},
  'wild-rabbit': {stay: [2, 9], stroll: 0.4, eat: 0.7, night: true, run: 6, haste: 2.2},
};
const TILES = [4, 3], // coats in the texture
  TENTH = 1e-4, // m, the unit of a position
  // Arrays of a species, in the order of the bake: type, width, read as a share of one.
  PARTS = {
    index: [Uint32Array, 1], position: [Int16Array, 4], uv: [Uint16Array, 2, true], normal: [Int8Array, 4, true],
    tint: [Uint8Array, 4, true], joints: [Uint8Array, 4], weights: [Uint8Array, 4, true], bones: [Uint16Array, 4],
  };

export function decodeHerd(buffer) {
  const [size] = new Uint32Array(buffer, 0, 1),
    header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  let at = 4 + size;
  for (const [key, species] of Object.entries(header)) {
    if (!HABITS[key]) throw Error('Unknown animal: ' + key);
    const counts = {index: species.indices, bones: 3 * species.bones * species.rows};
    for (const [part, [Type, width]] of Object.entries(PARTS)) {
      const length = width * (counts[part] ?? species.vertices);
      species[part] = new Type(buffer, at, length);
      at += species[part].byteLength;
    }
    at = Math.ceil(at / 4) * 4;
  }
  if (at !== buffer.byteLength) throw Error('Truncated animals');
  return header;
}
export async function loadHerd() {
  const [buffer, coats] = await Promise.all([
    loadPacked(new URL('./assets/animals.gz', import.meta.url)),
    new T.TextureLoader().loadAsync(new URL('./assets/animal-coats.webp', import.meta.url).href),
  ]);
  coats.flipY = false;
  return {species: decodeHerd(buffer), coats: configureTexture(coats, {filter: 'mipmap', colorSpace: T.SRGBColorSpace, anisotropy: 4})};
}

const vertexShader = `
attribute vec3 tint;
attribute vec4 joints,weights;
attribute vec4 place;   // position, heading
attribute vec4 motion;  // two rows of bones, the share of the second, slope ahead
attribute float coat;
uniform sampler2D bones;
varying vec3 site,slope,colour;
varying vec2 tile;
varying float furred;
mat3x4 bone(float j,float row){
 vec2 cell=1./vec2(textureSize(bones,0));
 float x=3.*j+.5,y=(row+.5)*cell.y;
 return mat3x4(texture2D(bones,vec2(x*cell.x,y)),texture2D(bones,vec2((x+1.)*cell.x,y)),texture2D(bones,vec2((x+2.)*cell.x,y)));
}
void main(){
 mat3x4 pose=mat3x4(0.);
 for(int i=0;i<4;i++)if(weights[i]>0.){
  mat3x4 part=bone(joints[i],motion.x);
  if(motion.z>0.)part=part*(1.-motion.z)+bone(joints[i],motion.y)*motion.z;
  pose+=weights[i]*part;
 }
 vec3 p=vec4(position*${TENTH},1.)*pose,n=vec4(normal,0.)*pose;
 float s=motion.w/sqrt(1.+motion.w*motion.w),c=1./sqrt(1.+motion.w*motion.w);
 mat3 climb=mat3(1.,0.,0.,0.,c,-s,0.,s,c);
 float ch=cos(place.w),sh=sin(place.w);
 mat3 all=mat3(ch,0.,-sh,0.,1.,0.,sh,0.,ch)*climb;
 site=place.xyz+all*p;slope=all*n;colour=tint*tint;
 furred=step(0.,coat);
 tile=(uv+vec2(mod(coat,${TILES[0]}.),floor(coat/${TILES[0]}.)))/vec2(${TILES.join('.,')}.);
 gl_Position=projectionMatrix*viewMatrix*vec4(site,1.);
}`;
const fragmentShader = (lighting) => `
varying vec3 site,slope,colour;
varying vec2 tile;
varying float furred;
uniform sampler2D coats;
${lighting}
void main(){
 vec4 fur=mix(vec4(1.),texture2D(coats,tile),furred);
 if(fur.a<.5)discard;
 vec3 n=normalize(slope)*(gl_FrontFacing?1.:-1.);
 gl_FragColor=vec4(illuminate(site,n,colour*fur.rgb,vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

// A quad under each animal, laid on the slope.
const shadowMaterial = () =>
  new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    vertexShader: `
attribute vec4 place;
attribute vec4 extent; // half width and length, slope along X and Z
varying vec2 local;
void main(){
 local=position.xz;
 vec2 p=position.xz*extent.xy;
 float c=cos(place.w),s=sin(place.w);
 p=vec2(p.x*c+p.y*s,p.y*c-p.x*s);
 gl_Position=projectionMatrix*viewMatrix*vec4(place.x+p.x,place.y+dot(p,extent.zw)+.02,place.z+p.y,1.);
}`,
    fragmentShader: `
varying vec2 local;
void main(){float fade=max(0.,1.-dot(local,local));gl_FragColor=vec4(0.,0.,0.,${HERD.shadow[2]}*fade);}`,
  });

const instanced = (geometry, count, widths) =>
  Object.fromEntries(
    Object.entries(widths).map(([name, width]) => {
      const a = new T.InstancedBufferAttribute(new Float32Array(width * count), width).setUsage(T.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return [name, a];
    }),
  );

// groups: [{kind, count, coats, area: {x, z, yaw, long, short}, water}], half sizes in m,
// yaw in degrees as in site.js, water: height of the surface it swims on. A group without
// an area is not there. steer(x, z, heading): the way a frightened animal takes from here.
export function createHerd({scene, data, groups: wanted, height, sun, shared, lighting, steer = (x, z, heading) => heading}) {
  const root = new T.Group();
  root.name = 'Herd';
  scene.add(root);
  const animals = [];
  const groups = wanted.map(({kind, count, coats, area, water}, g) => {
    const group = {kind, area, water, flight: null, animals: []};
    const spec = data.species[kind];
    if (!spec) throw Error('No animal called ' + kind);
    for (let k = 0; k < count; k++) {
      const animal = {
        kind, spec, group, water, habits: HABITS[kind], coat: spec.coats[(coats?.[k] ?? k) % spec.coats.length] ?? -1,
        seed: 97 * g + k, drawn: 0, there: true, x: 0, z: 0, heading: 0, target: null, clip: 'idle', time: 0, old: 'idle', oldTime: 0, mix: 0, left: 0,
      };
      group.animals.push(animal);
      animals.push(animal);
    }
    if (area) settle(group, area);
    return group;
  });
  // The first of a group, all of them unless told otherwise, come to live on an area.
  function settle(group, area, count = group.animals.length) {
    Object.assign(group, {area, flight: null});
    group.animals.forEach((a, k) => {
      a.there = k < count;
      if (!a.there) return;
      Object.assign(a, somewhere(a), {clip: 'idle', mix: 0, target: null});
      a.heading = 2 * Math.PI * chance(a);
      a.left = T.MathUtils.lerp(0, a.habits.stay[1], chance(a));
      a.time = chance(a) * a.spec.clips.idle[2];
    });
  }
  function chance(animal) {
    return hash2(animal.seed, animal.drawn++, 5);
  }
  // A spot of its ground, its own length away from the edge.
  function somewhere(animal) {
    const {x, z, yaw, long, short} = animal.group.area,
      a = T.MathUtils.degToRad(yaw),
      inside = (half) => (2 * chance(animal) - 1) * Math.max(0.3 * half, half - 0.5 * animal.spec.size[2]);
    const [u, v] = [inside(long), inside(short)];
    return {x: x + u * Math.cos(a) + v * Math.sin(a), z: z - u * Math.sin(a) + v * Math.cos(a)};
  }
  function play(animal, clip) {
    if (clip === animal.clip) return;
    Object.assign(animal, {old: animal.clip, oldTime: animal.time, clip, time: 0, mix: 1});
  }
  function decide(animal, light) {
    const {stay, stroll, eat} = animal.habits;
    animal.target = null;
    animal.left = T.MathUtils.lerp(...stay, chance(animal));
    if (light < HERD.dusk && !animal.habits.night) return play(animal, 'idle');
    if (animal.spec.clips.crow && light < HERD.dawn && animal.clip !== 'crow') {
      animal.left = animal.spec.clips.crow[2];
      return play(animal, 'crow');
    }
    if (chance(animal) < stroll) {
      animal.target = somewhere(animal);
      return play(animal, 'walk');
    }
    // Whole movements only: it does not raise its head halfway to the grass.
    const clip = chance(animal) < eat ? 'eat' : 'idle',
      seconds = animal.spec.clips[clip][2];
    animal.left = seconds * Math.max(1, Math.round(animal.left / seconds));
    play(animal, clip);
  }
  const crowded = (animal, x, z) =>
    animals.some((o) => {
      if (o === animal || !o.group.area || !o.there) return false;
      const now = Math.hypot(o.x - animal.x, o.z - animal.z),
        next = Math.hypot(o.x - x, o.z - z);
      return next < now && next < (HERD.gap * (o.spec.size[2] + animal.spec.size[2])) / 2;
    });
  function bolt(animal, dt) {
    const {habits, group, spec} = animal,
      lean = HERD.spread * (((animal.seed * 0.618) % 1) - 0.5),
      way = steer(animal.x, animal.z, group.flight.heading + lean) - animal.heading;
    play(animal, spec.clips.gallop ? 'gallop' : 'walk');
    animal.target = null;
    animal.left = 0; // it looks around once it stops
    animal.heading += T.MathUtils.clamp(Math.atan2(Math.sin(way), Math.cos(way)), -HERD.bolt * dt, HERD.bolt * dt);
    animal.x += Math.sin(animal.heading) * habits.run * dt;
    animal.z += Math.cos(animal.heading) * habits.run * dt;
  }
  function live(animal, dt, light) {
    animal.time += dt * (animal.group.flight ? animal.habits.haste : 1);
    animal.oldTime += dt;
    animal.mix = Math.max(0, animal.mix - dt / HERD.mix);
    if (animal.group.flight) return bolt(animal, dt);
    if (!animal.target) {
      animal.left -= dt;
      if (animal.left <= 0) decide(animal, light);
      return;
    }
    const [dx, dz] = [animal.target.x - animal.x, animal.target.z - animal.z],
      wanted = Math.atan2(dx, dz) - animal.heading,
      off = Math.atan2(Math.sin(wanted), Math.cos(wanted));
    animal.heading += T.MathUtils.clamp(off, -HERD.turn * dt, HERD.turn * dt);
    const step = animal.spec.speed * Math.max(0, Math.cos(off)) * dt,
      x = animal.x + Math.sin(animal.heading) * step,
      z = animal.z + Math.cos(animal.heading) * step;
    if (Math.hypot(dx, dz) < HERD.arrive || crowded(animal, x, z)) return decide(animal, light);
    animal.x = x;
    animal.z = z;
  }
  const inReach = (a, p) =>
    a.group.area && a.there && Math.hypot(a.x - p.x, a.z - p.z) < HERD.reach && Math.abs(p.y - height(a.x, a.z)) < HERD.reach;
  const row = ({clips}, clip, time) => clips[clip][0] + T.MathUtils.euclideanModulo(time / clips[clip][2], 1) * clips[clip][1];

  const meshes = [...new Set(animals.map((a) => a.kind))].map((kind) => {
    const spec = data.species[kind],
      own = animals.filter((a) => a.kind === kind),
      geometry = new T.InstancedBufferGeometry();
    for (const [part, [, width, share]] of Object.entries(PARTS))
      if (part !== 'index' && part !== 'bones') geometry.setAttribute(part, new T.BufferAttribute(spec[part], width, share));
    geometry.setIndex(new T.BufferAttribute(spec.index, 1));
    const attributes = instanced(geometry, own.length, {place: 4, motion: 4, coat: 1});
    const bones = new T.DataTexture(spec.bones, 3 * spec.bones.length / (12 * spec.rows), spec.rows, T.RGBAFormat, T.HalfFloatType);
    bones.magFilter = bones.minFilter = T.LinearFilter;
    bones.needsUpdate = true;
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: {...shared, bones: {value: bones}, coats: {value: data.coats}},
      vertexShader,
      fragmentShader: fragmentShader(lighting),
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.name = kind;
    mesh.frustumCulled = false;
    root.add(mesh);
    return {mesh, own, bones, habits: HABITS[kind], ...attributes};
  });
  const quad = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)),
    under = instanced(quad, animals.length, {place: 4, extent: 4}),
    shadows = new T.Mesh(quad, shadowMaterial());
  shadows.frustumCulled = false;
  root.add(shadows);
  let clock = 0;

  return {
    group: root,
    animals,
    groups,
    settle,
    update({position: p}, dt, on) {
      const light = sun.value.y;
      const near = on && animals.some((a) => inReach(a, p));
      root.visible = near;
      if (!near) return;
      clock += dt;
      quad.instanceCount = 0;
      for (const {mesh, own, habits, place, motion, coat} of meshes) {
        const {geometry} = mesh;
        mesh.visible = !(habits.indoors && light < HERD.dusk);
        if (!mesh.visible) continue;
        let k = 0;
        for (const a of own) {
          if (!a.group.area || !a.there) continue;
          live(a, dt, light);
          if (!inReach(a, p)) continue;
          const {x, z, heading, spec, water} = a,
            [wide, , long] = spec.size;
          let y = water,
            ahead = 0;
          if (water === undefined) {
            const half = long / 2;
            y = height(x, z);
            const sx = (height(x + half, z) - height(x - half, z)) / long,
              sz = (height(x, z + half) - height(x, z - half)) / long,
              q = quad.instanceCount++;
            if (!a.habits.level) ahead = sx * Math.sin(heading) + sz * Math.cos(heading);
            under.place.setXYZW(q, x, y, z, heading);
            under.extent.setXYZW(q, HERD.shadow[0] * wide, HERD.shadow[1] * long, sx, sz);
          } else y += HERD.bob[0] * Math.sin(HERD.bob[1] * clock + a.seed);
          place.setXYZW(k, x, y, z, heading);
          motion.setXYZW(k, row(spec, a.clip, a.time), row(spec, a.old, a.oldTime), a.mix, ahead);
          coat.setX(k++, a.coat);
        }
        geometry.instanceCount = k;
        mesh.visible = k > 0;
        place.needsUpdate = motion.needsUpdate = coat.needsUpdate = true;
      }
      under.place.needsUpdate = under.extent.needsUpdate = true;
    },
    dispose() {
      root.removeFromParent();
      for (const {mesh, bones} of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        bones.dispose();
      }
      quad.dispose();
      shadows.material.dispose();
    },
  };
}
