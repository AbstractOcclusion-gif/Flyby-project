import * as T from 'three';
import atlas from './assets/meadow.json' with {type: 'json'};
import {createTurf} from '../../src/vegetation/weedsjs/turf.js';
import {hash2} from '../../src/core/hash.js';
import {BAY, photoGLSL, SOUTH} from './coast.js';
import {VINE, patch, rootHeight} from './cover.js';
import {ROCK} from './ground-detail.js';

// Blades from Max Liebscher's turf around the camera, with meadow plants between them. Both stand in tiles that never
// change: the ground travels with the camera in two small textures, and only the tiles in view are drawn.
// reach: m. density: blades per square metre. parts: pieces of a blade. tile: m.
const RINGS = [
  {reach: 9, density: 345, parts: 3, tile: 3},
  {reach: 24, density: 90, parts: 2, tile: 6},
  {reach: 50, density: 9, parts: 1, tile: 12},
];
const WINDOWS = [
  {size: 48, cell: 0.5},
  {size: 132, cell: 1.5},
];
const BLADE = {height: 0.5, width: 0.009}; // m, tallest and half as wide
const CLUMPING = 0.45; // 0 to 1: how far the blades gather into clumps
const CEILING = 70; // m over the ground from which no blade is seen
const FULL_LEVEL = 6, // picture quality at which every blade stands
  LEAST = 0.45; // share of them at the lowest quality
const PLANTS = {density: 1.125, reach: 46}; // per square metre, m: a quarter of the plants there were, the blades carry the meadow
const ROAD_GAP = 0.45; // m of bare verge
const SHORE = 1.6; // m over the sea
const WOODS = 16, // cover tags from here on are woodland
  UNDER_TREES = 0.35,
  UNDER_VINES = 0.3,
  ON_ROCK = 0.12,
  ON_GRAVEL = 0.25;
const MASK = 2; // m, the cells of the cover map: scattered lookups hide their edges
const LEADERS = 9, // the first pictures of the atlas can fill a patch of flowers, the next ones stand alone
  GRASSES = 4; // and the last ones are tufts of grass, in the colour of the ground
const TUFTS = 0.74; // share of the plants that are grass

const float = (n) => n.toFixed(4);
// The turf writes its code into a Three material. This is one with the scene's own light instead.
const BODY = '//plants start here';
const frame = (lighting) => ({
  uniforms: {},
  vertexShader: `#include <common>
${BODY}
varying vec3 site,slope;
void main(){
#include <beginnormal_vertex>
#include <begin_vertex>
 site=(instanceMatrix*vec4(transformed,1.)).xyz;
 slope=objectNormal;
 gl_Position=projectionMatrix*viewMatrix*vec4(site,1.);
}`,
  fragmentShader: `#include <common>
varying vec3 site,slope;
${lighting}
void main(){
 vec4 diffuseColor=vec4(1.);
 #include <color_fragment>
 gl_FragColor=vec4(illuminate(site,normalize(slope),diffuseColor.rgb,vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
});
// Green or straw as the aerial photo shows the ground there, with the colour steps of the terrain shader.
const pigment = `
uniform sampler2D bayPhoto;
${photoGLSL}
vec3 turfColour(vec2 p,float dry){
 vec3 photo=textureLod(bayPhoto,(p-vec2(0.,${SOUTH}.))/${BAY}.+.5,1.).rgb;
 photo=clearPhoto(photo);
 float green=(1.-smoothstep(.36,.76,photo.r))*(1.-.35*dry);
 vec3 blade=mix(vec3(.33,.275,.1),vec3(.088,.152,.032),green);
 return mix(blade,photo*photo*mix(vec3(1.1,1.06,.7),vec3(.85,1.15,.55),green),.3);
}`;

const plantVertex = `
attribute vec4 stand;
varying vec3 site;
varying vec2 tex;
varying float shade;
varying vec4 pigment;
const vec2 sizes[${atlas.plants.length}]=vec2[](${atlas.plants.map(([, w, h]) => `vec2(${float(w)},${float(h)})`).join(',')});
float ease(vec2 p){
 vec2 c=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(turfHash(c),turfHash(c+vec2(1.,0.)),f.x),mix(turfHash(c+vec2(0.,1.)),turfHash(c+1.),f.x),f.y);
}
void main(){
 const float side=${float(RINGS.at(-1).tile)},kinds=${float(atlas.plants.length)},flowers=kinds-${float(GRASSES)};
 vec2 tileAt=instanceMatrix[3].xz;
 float salt=turfHash(tileAt*.137);
 vec2 rootAt=tileAt+mod(stand.xy+vec2(salt,fract(salt*7.31))*side,side),grade;
 vec4 field=turfInside(uNearBox,rootAt)?turfCell(uNear,uNearBox,rootAt,grade):turfInside(uWideBox,rootAt)?turfCell(uWide,uWideBox,rootAt,grade):vec4(0.);
 vec4 rnd=fract(vec4(stand.zw,stand.z*7.13,stand.w*5.77)+salt*vec4(3.7,5.3,9.1,2.3));
 // Grass almost everywhere. One kind of flower leads in each patch, with a few others among it.
 bool grass=rnd.x<${float(TUFTS)};
 float bloom=smoothstep(.4,.72,ease(rootAt*.09));
 vec2 patchAt=floor(rootAt*.07+1.6*vec2(ease(rootAt*.13),ease(rootAt*.13+57.)));
 float kind=grass?flowers+floor(rnd.y*rnd.y*rnd.y*${float(GRASSES)}):fract(rnd.x*37.)<.8?floor(turfHash(patchAt)*${float(LEADERS)}):floor(rnd.y*flowers);
 float chance=grass?min(1.,1.5*field.z):field.z*(.05+1.3*bloom);
 float away=distance(uEye,vec3(rootAt.x,field.x,rootAt.y));
 float fade=step(rnd.z,chance)*(1.-smoothstep(${float(PLANTS.reach * 0.65)},${float(PLANTS.reach)},away));
 // Seen from above, crossed cards are stars. The blades and the ground carry that view.
 fade*=1.-smoothstep(.4,.75,abs(uEye.y-field.x)/max(away,1.));
 vec2 size=sizes[int(kind)]*(.5+.35*rnd.w)*(.62+.38*field.y)*(grass?vec2(1.15,.9):vec2(1.))*fade;
 float turn=rnd.w*6.2832+position.z*1.5708;
 float sway=sin(uTurf.w*1.7-dot(rootAt,normalize(uBreeze+1e-4))*.55)*.5+.5+.2*sin(uTurf.w*3.9+rnd.x*17.);
 site=vec3(rootAt.x,field.x-.02,rootAt.y)+vec3(vec2(cos(turn),sin(turn))*position.x*size.x,position.y*size.y).xzy;
 site.xz+=uBreeze*sway*.22*position.y*position.y*size.y;
 float mirror=rnd.y<.5?-1.:1.;
 vec2 cell=vec2(mod(kind,${atlas.grid}.),${atlas.grid - 1}.-floor(kind/${atlas.grid}.));
 tex=(cell+vec2(.5+mirror*position.x*.98,.004+.988*position.y))/${atlas.grid}.;
 shade=mix(.62,1.,position.y);
 pigment=vec4(turfColour(rootAt,field.w)*(.8+.45*rnd.z),grass?1.:0.);
 gl_Position=projectionMatrix*viewMatrix*vec4(site,1.);
}`;
const plantFragment = (lighting) => `
varying vec3 site;
varying vec2 tex;
varying float shade;
varying vec4 pigment;
uniform sampler2D plants;
${lighting}
void main(){
 vec4 c=texture2D(plants,tex);
 // Fine stems thin out in the small levels of the picture. Give them their body back.
 vec2 texels=fwidth(tex)*vec2(textureSize(plants,0));
 if(c.a*(1.+.25*max(0.,log2(max(texels.x,texels.y))))<.4)discard;
 vec3 colour=mix(c.rgb*.8,pigment.rgb*mix(.5,1.08,smoothstep(.02,.4,dot(c.rgb,vec3(.2126,.7152,.0722)))),pigment.a);
 gl_FragColor=vec4(illuminate(site,vec3(0.,1.,0.),colour*shade,vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

// Two crossed cards per plant, all plants of one tile in one mesh.
function plantTile() {
  const side = RINGS.at(-1).tile,
    count = Math.round(PLANTS.density * side * side);
  const position = [],
    stand = [],
    index = [];
  for (let i = 0; i < count; i++) {
    const place = [hash2(i, 1, 5) * side, hash2(i, 2, 5) * side, hash2(i, 3, 5), hash2(i, 4, 5)];
    for (let card = 0; card < 2; card++) {
      const k = position.length / 3;
      for (const [x, y] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) {
        position.push(x, y, card);
        stand.push(...place);
      }
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('stand', new T.Float32BufferAttribute(stand, 4));
  g.setIndex(index);
  return g;
}

// What grows at a point: ground height, length of the blades, share of them that stand, dryness.
// ground: the terrain's own uniforms. Little grass holds on its steep rock and on its gravel.
export function groundCover(world, buildings, roadAt, field, cell, ground) {
  const weights = ground?.groundWeights?.value.image,
    road = {},
    grade = {};
  return (x, z, out) => {
    out.y = rootHeight(world, x, z, cell, grade);
    out.cover = 0;
    if (out.y < SHORE) return;
    const tag = field.zone(x + MASK * (hash2(x, z, 61) - 0.5), z + MASK * (hash2(x, z, 62) - 0.5));
    const vine = tag >= VINE;
    if (!vine && !(tag & 7)) return;
    if (roadAt(x, z, road) && road.distance < road.half + ROAD_GAP) return;
    if (buildings?.surface(x, z) || world.relief?.steep(x, z) || world.trodden?.(x, z)) return;
    const lush = patch(x, z);
    out.cover =
      (vine ? UNDER_VINES : Math.sqrt((tag & 7) / 7)) * (tag >= WOODS && !vine ? UNDER_TREES : 1) * (0.45 + 0.55 * lush);
    if (weights && ground.materialMap.value) {
      const i = Math.floor((x / BAY + 0.5) * weights.width),
        j = Math.floor(((z - SOUTH) / BAY + 0.5) * weights.height);
      const gravel = weights.data[(j * weights.width + i) * 4 + 2] ?? 0;
      out.cover *= 1 - ((1 - ON_GRAVEL) * gravel) / 255;
    }
    if (ground?.slopeRock?.value) {
      const over = T.MathUtils.radToDeg(Math.atan(Math.hypot(grade.dx, grade.dz))) - ground.rockSlope.value - ROCK.plants;
      out.cover *= 1 - (1 - ON_ROCK) * T.MathUtils.smoothstep(over, ...ROCK.ease);
    }
    out.grow = 0.35 + 0.65 * lush;
    out.dry = 1 - lush;
  };
}

export function createLivingGrass({scene, world, buildings, roadAt, field, shared, water, lighting, cell, budget, photo, ground}) {
  const turf = createTurf({
    sample: groundCover(world, buildings, roadAt, field, cell, ground),
    ...BLADE,
    rings: RINGS,
    windows: WINDOWS,
    colour: pigment,
    uniforms: {bayPhoto: photo},
    ceiling: CEILING,
    clumping: CLUMPING,
    translucency: 0, // the scene's own light shades the blades (frame)
  });
  let uniforms, tools;
  for (const mesh of turf.rings) {
    const code = frame(lighting);
    mesh.material.onBeforeCompile(code);
    mesh.material.dispose();
    uniforms = {...shared, ...code.uniforms};
    [tools] = code.vertexShader.split(BODY);
    mesh.material = new T.ShaderMaterial({...code, uniforms, side: T.DoubleSide});
    mesh.receiveShadow = false;
  }
  // The plants stand on the tiles of the widest ring.
  const far = turf.rings.at(-1);
  const plants = new T.InstancedMesh(
    plantTile(),
    new T.ShaderMaterial({
      uniforms: {...uniforms, plants: {value: field.meadow}},
      vertexShader: tools + plantVertex,
      fragmentShader: plantFragment(lighting),
      side: T.DoubleSide,
    }),
    0,
  );
  plants.instanceMatrix = far.instanceMatrix;
  plants.frustumCulled = false;
  plants.name = 'Meadow plants';
  turf.group.name = 'Living grass';
  turf.group.add(plants);
  scene.add(turf.group);
  const whole = turf.rings.map((mesh) => mesh.geometry.index.count);
  const wind = new T.Vector3();
  let planted, level;
  return {
    group: turf.group,
    update(camera) {
      if (!field.grass || !field.livingGrass) {
        turf.group.visible = false;
        return;
      }
      const state = [
        buildings?.version,
        world.relief?.version,
        !!world.driveNet,
        ground?.materialMap.value,
        ground?.slopeRock.value,
        ground?.rockSlope.value,
      ].join('/');
      if (state !== planted) turf.refresh();
      planted = state;
      if (level !== budget?.level) {
        level = budget?.level;
        const share = T.MathUtils.lerp(LEAST, 1, Math.min(1, (level ?? FULL_LEVEL) / FULL_LEVEL));
        turf.rings.forEach((mesh, i) => {
          const blade = (2 * RINGS[i].parts - 1) * 3;
          mesh.geometry.setDrawRange(0, Math.round((whole[i] * share) / blade) * blade);
        });
      }
      const strength = 0.2 + 0.4 * Math.min(1.5, water.chop.value);
      wind.set(Math.cos(water.heading.value), 0, Math.sin(water.heading.value)).multiplyScalar(strength);
      turf.update(camera, water.clock.value, wind);
      plants.count = far.count;
      plants.visible = far.visible;
    },
    dispose() {
      turf.dispose();
      plants.geometry.dispose();
      plants.material.dispose();
    },
  };
}
