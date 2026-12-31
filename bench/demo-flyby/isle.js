// Where the island of Open Ocean stands, and what the sea and the sky must know of it: its depths, its lee, its shadow.
// The land itself is in island.js. Baked by scripts/bake-island.py.
import {MathUtils} from 'three';

export const ISLAND = {
  x: -20000, // m, its middle: up the wind from the other starts
  z: -7300,
  span: 18000, // m, side of its map
  size: 1024, // cells
  radius: 7400, // m, of its shores on the whole
  summit: {x: -2310, z: 3560, y: 1920}, // m from its middle
};
// The shore map holds the ground from `low` to `low` + `range` in metres: the shelf, and enough of the land to hide the sea there.
export const SHORE_MAP = {low: -56, range: 64};
// calm: share of a wave left at the very edge, and the depth where all of it is. lee: m past its middle where the shelter
// is whole, m it then takes to wear off, and the share of the waves it stops.
const SEA = {calm: [0.3, 0.5, 22], lee: [6000, 5000, 0.8]};
const SHADE_SPAN = 2; // the shadow map reaches past the shores by this much
const SHADE_SOFT = [-25, 45]; // m above the shadow's top

// Sand above and under the water, linear colours. It lies on some stretches of the shore, m across.
export const SAND = {dry: 'vec3(.46,.36,.225)', bed: 'vec3(.33,.30,.20)', rocks: 'vec3(.105,.115,.085)', stretch: 1500};
const f = (x) => (Number.isInteger(x) ? x + '.' : x.toFixed(6));
export const isleUniforms = () => ({shoreMap: {value: null}, isleShade: {value: null}, isleSea: {value: 0}});
// Needs uSurfWindDirXZ. isleDepth: m of water over the ground, below 0 on land.
export const isleSeaGLSL = `
uniform sampler2D shoreMap;
float isleDepth(vec2 p){
 vec2 uv=(p-vec2(${f(ISLAND.x)},${f(ISLAND.z)}))/${f(ISLAND.span)}+.5;
 if(uv.x<=0.||uv.y<=0.||uv.x>=1.||uv.y>=1.)return ${f(-SHORE_MAP.low)};
 return ${f(-SHORE_MAP.low)}-${f(SHORE_MAP.range)}*textureLod(shoreMap,uv,0.).r;
}
float isleLee(vec2 p){
 p-=vec2(${f(ISLAND.x)},${f(ISLAND.z)});
 float along=dot(p,uSurfWindDirXZ),over=abs(dot(p,vec2(-uSurfWindDirXZ.y,uSurfWindDirXZ.x)));
 return ${f(SEA.lee[2])}*smoothstep(0.,${f(SEA.lee[0])},along)*exp(-max(0.,along-${f(SEA.lee[0])})/${f(SEA.lee[1])})
  *(1.-smoothstep(${f(ISLAND.radius * 0.6)},${f(ISLAND.radius * 1.15)},over));
}
float isleCalm(vec2 p){
 return mix(${SEA.calm.map(f)[0]},1.,smoothstep(${f(SEA.calm[1])},${f(SEA.calm[2])},isleDepth(p)))*(1.-isleLee(p));
}`;
// Share of sand on the shore of a place, 0 or 1 but for a few steps between. For the island and the water over it alike.
export const beachGLSL = `
float openBeach(vec2 p){
 p=p*${(2 * Math.PI / SAND.stretch).toFixed(8)};
 return smoothstep(-.95,-.45,sin(p.x+1.3*sin(p.y*.7+1.))+sin(p.y*1.1+1.7*sin(p.x*.6)));
}`;
export const isleShadeGLSL = `
uniform sampler2D isleShade; // m, the top of the island's shadow
float isleSun(vec3 p){
 vec2 uv=(p.xz-vec2(${f(ISLAND.x)},${f(ISLAND.z)}))/${f(ISLAND.span * SHADE_SPAN)}+.5;
 if(uv.x<=0.||uv.y<=0.||uv.x>=1.||uv.y>=1.)return 1.;
 return smoothstep(${SHADE_SOFT.map(f).join(',')},p.y-textureLod(isleShade,uv,0.).r);
}`;

// The same for the aircraft. land: createIsland's, or null before it is there.
export function leeAt(x, z, wind) {
  x -= ISLAND.x;
  z -= ISLAND.z;
  const along = x * wind.x + z * wind.y,
    over = Math.abs(z * wind.x - x * wind.y),
    [whole, wears, much] = SEA.lee;
  return (
    much *
    MathUtils.smoothstep(along, 0, whole) *
    Math.exp(-Math.max(0, along - whole) / wears) *
    (1 - MathUtils.smoothstep(over, ISLAND.radius * 0.6, ISLAND.radius * 1.15))
  );
}
export const calmAt = (depth, lee) => MathUtils.lerp(SEA.calm[0], 1, MathUtils.smoothstep(depth, SEA.calm[1], SEA.calm[2])) * (1 - lee);

// Fills `out`, side x side, with the top of the shadow that the heights cast away from a light. Each row takes over the
// one before it, a step further from the light. m: metres of a cell. light: its direction, any length.
export function castShade(heights, side, m, light, out) {
  const flat = Math.hypot(light.x, light.z);
  if (light.y <= 0.012 * flat || flat < 1e-6) return out.fill(light.y <= 0 ? 1e4 : -1e4);
  const byX = Math.abs(light.x) > Math.abs(light.z),
    main = byX ? light.x : light.z,
    drift = (byX ? light.z : light.x) / Math.abs(main), // cells sideways for one cell towards the light
    drop = (m * light.y) / Math.abs(main);
  const at = byX ? (row, k) => k * side + row : (row, k) => row * side + k;
  for (let n = 0; n < side; n++) {
    const row = main > 0 ? side - 1 - n : n,
      before = main > 0 ? row + 1 : row - 1;
    for (let k = 0; k < side; k++) {
      let top = heights[at(row, k)];
      if (n) {
        const from = k + drift,
          i = Math.floor(from),
          t = from - i;
        if (i >= 0 && i + 1 < side) top = Math.max(top, out[at(before, i)] * (1 - t) + out[at(before, i + 1)] * t - drop);
      }
      out[at(row, k)] = top;
    }
  }
  return out;
}
export const SHADE = {span: ISLAND.span * SHADE_SPAN, side: 512};
