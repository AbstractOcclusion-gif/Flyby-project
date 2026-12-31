// The island of Open Ocean: a volcano of 1920 m with a lake in its crater, from the height map of AbstractOcclusion's
// Unity island (scripts/bake-island.py). Lit as Collioure's ground is, under the clouds and in the air of the open sky.
import * as T from 'three';
import {configureTexture, createDataTexture} from '../../src/core/data-texture.js';
import {APERIODIC_GLSL} from '../../src/water/ocean/aperiodic.js';
import {loadPacked} from './coast.js';
import {GROUND_LAYER, loadGroundColours} from './ground-detail.js';
import {ISLAND, SAND, SHADE, SHORE_MAP, beachGLSL, castShade, isleShadeGLSL} from './isle.js';
import {dropGLSL, openAboveGLSL} from './open-sea.js';
import {airGLSL} from './open-sky.js';
import {lighting} from './terrain-view.js';

const BED = -4000; // m, beyond its shelf
const TILES = 16, // along a side
  CELLS = [64, 32, 16, 8], // across a tile, near to far
  REACH = [2600, 6500, 15000], // m, where one gives way to the next
  SKIRT = 50, // m, hanging from the edge of a tile: hides the steps between two of them
  SUNK = -24; // m, the deepest ground drawn
const TURN = 0.006; // radians that the sun goes before its shadow is cast again
const DECK = [900, 1700]; // m, between which the ground rises out of the clouds and their shadow
const TREELINE = [760, 1250]; // m
// The ground photos of Collioure give their grain to the colours below. tile: m of one repeat. far: how much larger the
// second copy is that breaks the repeats, its turn in radians, and the share of its light and dark.
const SKIN = {tile: {grass: 9, dry: 11, gravel: 7, rock: 34}, far: 8.3, turn: 0.65, share: 0.85, wall: 1.15}; // wall: slope from which rock is seen from its side

const f = (x) => (Number.isInteger(x) ? x + '.' : String(x));

export function decodeIsland(buffer) {
  const n = ISLAND.size;
  if (buffer.byteLength !== 6 * n * n) throw Error('Invalid island');
  const steps = new Int16Array(buffer, 0, n * n),
    cell = ISLAND.span / n;
  const at = (i, j) => steps[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))] / 10;
  return {
    maps: new Uint8Array(buffer, 2 * n * n, 4 * n * n),
    steps,
    heightAt(x, z) {
      const u = (x - ISLAND.x + ISLAND.span / 2) / cell - 0.5,
        v = (z - ISLAND.z + ISLAND.span / 2) / cell - 0.5;
      if (u < 0 || v < 0 || u > n - 1 || v > n - 1) return BED;
      const i = Math.floor(u),
        j = Math.floor(v),
        s = u - i,
        t = v - j;
      return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
    },
  };
}

const vertexShader = `
varying vec3 site;
void main(){
 site=position;
 vec3 seen=site-vec3(0.,${dropGLSL('site')},0.);
 gl_Position=projectionMatrix*viewMatrix*vec4(seen,1.);
}`;
const replace = (source, a, b) => {
  if (!source.includes(a)) throw Error('Missing island light hook: ' + a);
  return source.replace(a, b);
};
let light = replace(
  lighting,
  'float lit=cloudBeam((p.xz+proj-flightWind)/8960.+.5,flightLight.xyz);',
  `float lit=mix(dot(openAbove((p.xz+proj-flightWind)/8960.+.5,30.),flightLight.xyz),1.,smoothstep(${DECK.map(f).join(',')},p.y))*isleSun(p);`,
);
light = replace(light, 'float haze=1.-exp(-range*(.000063+stormFront.y))*(1.-smoothstep(10000.,19400.,range));', 'float haze=1.-(1.-airVeil(cameraPosition.y,p.y,range))*exp(-range*stormFront.y);');
light = replace(light, 'vec3 illuminate(', `${airGLSL}\n${isleShadeGLSL}\n${openAboveGLSL}\nvec3 illuminate(`);
const fragmentShader = `
varying vec3 site;
uniform sampler2D ground; // slope x and z, openness to the sky, valleys. 1 in the last: a lake
uniform float clock,isleSea;
${light}
float grain(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 vec4 h=fract(sin(vec4(i.x+i.y*57.,i.x+1.+i.y*57.,i.x+(i.y+1.)*57.,i.x+1.+(i.y+1.)*57.))*43758.5453);
 return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
}
// Two turned sizes of it: the squares of its grid do not show.
float land(vec2 p){
 return clamp(.5+1.35*(.62*grain(mat2(.8,.6,-.6,.8)*p)+.38*grain(mat2(1.2,-1.7,1.7,1.2)*p)-.5),0.,1.);
}
uniform highp sampler2DArray groundMaps;
uniform vec3 groundMean[5];
vec2 siteDx,siteDy;
${APERIODIC_GLSL}
// The light and dark of a ground photo, 1 on the whole. Its smaller copies fade to 1 by themselves.
vec3 skin(int layer,vec2 p,vec2 dx,vec2 dy,float tile){
 const mat2 turned=mat2(${[Math.cos(SKIN.turn), Math.sin(SKIN.turn), -Math.sin(SKIN.turn), Math.cos(SKIN.turn)].map((x) => f(x / SKIN.far)).join(',')});
 p/=tile;dx/=tile;dy/=tile;
 vec3 mean=groundMean[layer],near=vec3(1.);
 // From higher up its small copy is one even colour.
 if(max(dot(dx,dx),dot(dy,dy))<.2)near=textureGrad(groundMaps,vec3(p,float(layer)),dx,dy).rgb/mean;
 // The large copy is what one sees from the air: it never repeats.
 p=turned*p;dx=turned*dx;dy=turned*dy;
 OceanAperiodicTriangle tri=oceanAperiodicTriangleAt(p,2.52);
 vec3 w=oceanAperiodicVarianceWeights(tri.weights),far=(textureGrad(groundMaps,vec3(oceanAperiodicSampleUv(p,tri.vertex0),float(layer)),dx,dy).rgb-mean)*w.x
  +(textureGrad(groundMaps,vec3(oceanAperiodicSampleUv(p,tri.vertex1),float(layer)),dx,dy).rgb-mean)*w.y
  +(textureGrad(groundMaps,vec3(oceanAperiodicSampleUv(p,tri.vertex2),float(layer)),dx,dy).rgb-mean)*w.z;
 return near*max(vec3(.3),1.+${f(SKIN.share)}*far/mean);
}
${beachGLSL}
void main(){
 if(site.y<${f(SUNK)})discard;
 vec4 g=texture2D(ground,(site.xz-vec2(${f(ISLAND.x)},${f(ISLAND.z)}))/${f(ISLAND.span)}+.5);
 vec2 s=2.*g.xy-1.;s*=abs(s)*3.;
 float range=distance(site,cameraPosition),pixel=max(length(dFdx(site)),length(dFdy(site)));
 float lake=smoothstep(.94,.985,g.w);
 // Noise at three sizes, each gone before its grains are finer than a pixel.
 float wide=land(site.xz/310.),mid=mix(land(site.xz/47.),.5,smoothstep(14.,40.,pixel)),small=mix(grain(site.xz/8.3+site.y*.05),.5,smoothstep(2.5,7.,pixel)),fine=mix(grain(site.xz/1.7+site.y*.3),.5,smoothstep(.5,1.5,pixel));
 float steep=length(s);
 vec2 bump=vec2(small-.5,grain(site.zx/8.3+7.)-.5)*(1.-smoothstep(2.5,7.,pixel));
 vec3 n=normalize(vec3(-s.x+bump.x*.35,1.,-s.y+bump.y*.35));
 // Meadows on the low gentle ground, laurel woods in the valleys and on the slopes, heath above, bare lava on what is steep.
 vec3 meadow=mix(vec3(.082,.140,.034),vec3(.120,.158,.052),smoothstep(.25,.75,.5*wide+.5*mid));
 meadow=mix(meadow,vec3(.155,.130,.062),.65*smoothstep(.56,.8,.55*grain(mat2(.6,.8,-.8,.6)*site.xz/150.)+.45*mid));
 float crowns=.5*mid+.5*small;
 vec3 wood=mix(vec3(.017,.042,.014),vec3(.046,.088,.026),crowns)*(.8+.4*fine);
 vec3 heath=mix(vec3(.092,.098,.045),vec3(.120,.088,.058),wide)*(.75+.5*small);
 vec3 lava=mix(vec3(.068,.055,.043),vec3(.165,.122,.084),.55*wide+.45*small);
 float low=(1.-smoothstep(300.,520.,site.y+190.*(wide-.5)))*(1.-smoothstep(.22,.42,steep));
 float wooded=max(smoothstep(.34,.62,g.w+.5*(wide-.5)+.25*(mid-.5)),smoothstep(.24,.48,steep));
 wooded*=1.-low*.4;
 float high=smoothstep(${TREELINE.map(f).join(',')},site.y+260.*(wide-.5)+90.*(mid-.5));
 vec3 base=mix(mix(heath,meadow,max(low,1.-smoothstep(500.,900.,site.y))),wood,wooded*(1.-high));
 float bare=smoothstep(.72,1.12,steep+.5*(small-.5)+.35*(mid-.5)+.25*high);
 bare=max(bare,smoothstep(1500.,1900.,site.y+160.*(mid-.5))*.8);
 base=mix(base,lava,bare);
 // Pale sand where the shore lies open, dry grass behind it; dark rocks at the water elsewhere.
 float open=openBeach(site.xz),up=site.y+3.*(mid-.5)+26.*max(0.,steep-.24);
 float beach=open*(1.-smoothstep(10.,16.,up));
 float dune=open*smoothstep(9.,15.,up)*(1.-smoothstep(18.,34.,up));
 bare=max(bare,(1.-open)*(1.-smoothstep(4.,8.,up)));
 base=mix(base,lava,(1.-open)*(1.-smoothstep(4.,8.,up)));
 base=mix(base,vec3(.165,.140,.066),dune*.8);
 base=mix(base,${SAND.dry},beach);
 // Each ground its own grain, read only where it shows.
 siteDx=dFdx(site.xz);siteDy=dFdy(site.xz);
 float rock=bare*(1.-beach),dry=max(dune,high)*(1.-beach)*(1.-bare),green=(1.-beach)*(1.-bare)*(1.-max(dune,high));
 vec3 grainy=vec3(0.),side=abs(vec3(s.x,s.y,0.));
 vec3 wallDx=dFdx(site),wallDy=dFdy(site);
 if(beach>.02)grainy+=beach*skin(${GROUND_LAYER.gravel},site.xz,siteDx,siteDy,${f(SKIN.tile.gravel)});
 if(rock>.02)grainy+=rock*(steep<${f(SKIN.wall)}?skin(${GROUND_LAYER.rock},site.xz,siteDx,siteDy,${f(SKIN.tile.rock)})
  :side.x>side.y?skin(${GROUND_LAYER.rock},site.zy,wallDx.zy,wallDy.zy,${f(SKIN.tile.rock)}):skin(${GROUND_LAYER.rock},site.xy,wallDx.xy,wallDy.xy,${f(SKIN.tile.rock)}));
 if(dry>.02)grainy+=dry*skin(${GROUND_LAYER.dry},site.xz,siteDx,siteDy,${f(SKIN.tile.dry)});
 if(green>.02)grainy+=green*skin(${GROUND_LAYER.grass},site.xz,siteDx,siteDy,${f(SKIN.tile.grass)});
 base*=mix(clamp(grainy/max(.05,step(.02,beach)*beach+step(.02,rock)*rock+step(.02,dry)*dry+step(.02,green)*green),.25,2.4),vec3(1.),lake);
 // Dark and wet as far as the waves run up.
 base*=1.-.5*(1.-smoothstep(.5,1.4+.45*isleSea,site.y+(mid-.5)));
 base=mix(base,mix(vec3(.006,.030,.036),vec3(.012,.045,.040),wide),lake);
 n=normalize(mix(n,vec3(0.,1.,0.),lake));
 vec3 lakeLight=vec3(0.);
 if(lake>0.){
  vec3 V=normalize(cameraPosition-site);
  vec2 ripple=vec2(grain(site.xz/5.+clock*.4)-.5,grain(site.zx/6.-clock*.35)-.5)*.05*(1.-smoothstep(1.5,6.,pixel));
  vec3 m=normalize(vec3(ripple.x,1.,ripple.y));
  float rim=.02+.98*pow(1.-max(0.,dot(m,V)),5.);
  lakeLight=lake*(rim*mix(seaHorizon,vec3(.16,.42,.8)*(.2+.8*flightLight.w),.45)+flightLight.w*vec3(1.4,1.25,1.)*pow(max(0.,dot(reflect(-V,m),uSkySun)),420.)*isleSun(site));
 }
 vec3 col=illuminate(site,n,base*mix(.42,1.,g.z),lakeLight);
 col+=lakeLight*flightLight.w*(1.-airVeil(cameraPosition.y,site.y,range));
 gl_FragColor=vec4(col,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

// water: the uniforms of the sea, which carry the light, the clouds and the wind.
export async function createIsland(scene, water, url) {
  const [packedLand, photos] = await Promise.all([loadPacked(url), loadGroundColours()]);
  const land = decodeIsland(packedLand),
    n = ISLAND.size;
  const ground = createDataTexture(land.maps, n, n, {filter: 'mipmap'});
  configureTexture(ground, {filter: 'mipmap', anisotropy: 4});
  const shore = new Uint8Array(4 * n * n);
  for (let k = 0; k < n * n; k++) shore[4 * k] = T.MathUtils.clamp((255 * (land.steps[k] / 10 - SHORE_MAP.low)) / SHORE_MAP.range, 0, 255);
  water.shoreMap.value = createDataTexture(shore, n, n, {filter: 'linear'});
  // The mountain's shadow, over itself, the sea and the air.
  const side = SHADE.side,
    cell = SHADE.span / side,
    heights = new Float32Array(side * side),
    tops = new Float32Array(side * side),
    packed = new Uint16Array(side * side);
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++)
      heights[j * side + i] = Math.max(-100, land.heightAt(ISLAND.x - SHADE.span / 2 + (i + 0.5) * cell, ISLAND.z - SHADE.span / 2 + (j + 0.5) * cell));
  const shade = new T.DataTexture(packed, side, side, T.RedFormat, T.HalfFloatType);
  shade.minFilter = shade.magFilter = T.LinearFilter;
  water.isleShade.value = shade;
  const lastLight = new T.Vector3(0, -1, 0);
  function cast(source) {
    if (lastLight.distanceTo(source) < TURN) return;
    lastLight.copy(source);
    castShade(heights, side, cell, source, tops);
    // On itself the light of each slope tells more than cells of 70 m: only what is well above counts.
    for (let k = 0; k < tops.length; k++) packed[k] = T.DataUtils.toHalfFloat(tops[k] > heights[k] + 1 ? tops[k] : -1000);
    shade.needsUpdate = true;
  }

  const material = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: Object.assign(Object.create(null), water, {ground: {value: ground}, groundMaps: {value: photos.colours}, groundMean: {value: photos.means}}),
  });
  const group = new T.Group();
  scene.add(group);
  const width = ISLAND.span / TILES,
    indices = CELLS.map(tileIndex),
    tiles = [];
  for (let j = 0; j < TILES; j++)
    for (let i = 0; i < TILES; i++) {
      const x = ISLAND.x - ISLAND.span / 2 + i * width,
        z = ISLAND.z - ISLAND.span / 2 + j * width;
      let top = -Infinity;
      for (let a = 0; a <= 16; a++) for (let b = 0; b <= 16; b++) top = Math.max(top, land.heightAt(x + (a * width) / 16, z + (b * width) / 16));
      if (top < SUNK) continue;
      const mesh = new T.Mesh(undefined, material);
      group.add(mesh);
      tiles.push({mesh, x, z, y: Math.max(0, top) / 2, shapes: [], level: -1});
    }
  const shapeOf = (tile, level) => (tile.shapes[level] ??= tileShape(land, tile.x, tile.z, width, CELLS[level], indices[level]));
  return {
    heightAt: land.heightAt,
    update({position}) {
      cast(water.flightLight.value.w > 0.5 ? water.uSkySun.value : water.uMoonDir.value);
      for (const tile of tiles) {
        const away = Math.hypot(position.x - tile.x - width / 2, position.y - tile.y, position.z - tile.z - width / 2) - width / 2;
        let level = REACH.findIndex((r) => away < r);
        if (level < 0) level = REACH.length;
        if (level === tile.level) continue;
        tile.level = level;
        tile.mesh.geometry = shapeOf(tile, level);
      }
    },
    dispose() {
      group.removeFromParent();
      for (const tile of tiles) for (const shape of tile.shapes) shape?.dispose();
      for (const texture of [ground, shade, photos.colours, water.shoreMap.value]) texture.dispose();
      material.dispose();
    },
  };
}

// A ring of points round the tile hangs down as its skirt.
function tileIndex(cells) {
  const row = cells + 3,
    index = [];
  for (let j = 0; j < row - 1; j++)
    for (let i = 0; i < row - 1; i++) {
      const a = j * row + i;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  return new T.BufferAttribute(new Uint16Array(index), 1);
}
function tileShape(land, x, z, width, cells, index) {
  const row = cells + 3,
    points = new Float32Array(3 * row * row);
  for (let j = 0, k = 0; j < row; j++)
    for (let i = 0; i < row; i++, k += 3) {
      const a = T.MathUtils.clamp(i - 1, 0, cells),
        b = T.MathUtils.clamp(j - 1, 0, cells),
        px = x + (a * width) / cells,
        pz = z + (b * width) / cells;
      points[k] = px;
      points[k + 1] = Math.max(land.heightAt(px, pz), 2 * SUNK) - (a !== i - 1 || b !== j - 1 ? SKIRT : 0);
      points[k + 2] = pz;
    }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(points, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += 300; // it sinks behind the round Earth
  return geometry;
}
