// The breaking waves of a storm in open water: the surf fronts of the library (src/water/ocean/surf-waves.js) with their
// set, their thrown crest, their bore and their foam, run before the wind over a depth that stands for the wave's own
// limit, since no bottom breaks them here. The same heights are worked out below for the aircraft and the camera.
import {MathUtils, Vector4} from 'three';
import {SHORE_MAP, calmAt, isleSeaGLSL, isleUniforms, leeAt} from './isle.js';
import {SURF_DEFAULTS, SURF_GLSL, createSurfUniforms, setSurfTime} from '../../src/water/ocean/surf-waves.js';

export const STORM_SEA = {
  height: 20, // m, of a crest about to break
  spacing: 270, // m between crests
  overshoot: 1.52, // of the height, that the highest waves of a set ask for: past 1.05 they fall into a bore
  slope: 0.3, // of the beach that would break them this way: plunging
  from: 4.6, // m of sea, wind and swell together, where the first of these waves shows
  full: 10.6, // m of sea, where they have all their height
  still: 0.45, // share of the ordinary sea that they take the place of
};
const PERIOD = Math.sqrt(STORM_SEA.spacing / 1.56); // s, of deep water waves of that length
const GAMMA = 1.1, // SURF_GAMMA_MAX, for a slope over 0.1
  DEPTH = STORM_SEA.height / GAMMA;
const settings = {
  ...SURF_DEFAULTS,
  crestVariation: 0,
  setStrength: 0.5,
  lean: 0.35,
  crestThrow: 0.8,
  foamTrailLength: 1.5,
};
// Crests are not straight, and no two bend alike: [metres to and fro, radians a metre along the crest, across it, phase].
const BENDS = [
  [95, 0.0013, 0.0009, 0.4],
  [44, 0.0034, -0.0021, 0],
  [31, 0.0071, 0.0033, 1.7],
  [9, 0.0163, 0.0061, 4.1],
];
// Wave groups, as in the water library's waves.js: the size of a sum of four long waves that never line up twice the same
// way. They run before the wind at half the speed of the crests, which are high where a group is. Its own variation of
// the crests, two sines, comes back every 220 m along a crest in this wind.
// waves: [m long, heading]. full: size of the sum where a crest has all its height. least: share left between groups.
const GROUPS = {
  waves: [
    [430, 0.3],
    [610, 1.75],
    [990, 2.9],
    [1600, 4.35],
  ].map(([length, way]) => [((2 * Math.PI) / length) * Math.cos(way), ((2 * Math.PI) / length) * Math.sin(way), 7 * way]),
  full: 3.3,
  least: 0.14,
  speed: (0.5 * STORM_SEA.spacing) / PERIOD, // m/s
};
// Round the foot of a tornado, as over a shoal: the waves that come near meet a depth that shrinks, break and fall. The
// water is drawn up in a ring round the foot, in arms that turn with it. reach, ring, width: radii of its strongest wind.
export const SHOAL = {
  reach: [1.4, 9],
  depth: 0.3,
  calm: 0.65,
  ring: 1.15,
  width: 0.75,
  rise: 5,
  dip: 4,
  arms: 3,
  wind: 2.2,
  turn: 0.9,
};
const f = (x) => (Number.isInteger(x) ? x + '.' : x.toFixed(6));
const bend = (of) => `vec4(${BENDS.map(of).join(',')})`;

export const stormGLSL = `
${SURF_GLSL}
${isleSeaGLSL}
uniform float isleSea; // m, the height of the sea
// x and z of a tornado's foot, its radius, and how far it has grown.
uniform vec4 waterspout;
// How close, 0 to 1.
float shoaling(vec2 p){
 if(waterspout.w<=0.)return 0.;
 return waterspout.w*(1.-smoothstep(${SHOAL.reach.map(f).join(',')},distance(p,waterspout.xy)/waterspout.z));
}
float calmSea(vec2 p){return (1.-${f(SHOAL.calm)}*shoaling(p))*isleCalm(p);}
// The depth that breaks the waves: their own limit, less in the lee, the shoal of a tornado, or the shore of the island.
float breakDepth(vec2 p){return max(.3,min(${f(DEPTH)}*(1.-${f(1 - SHOAL.depth)}*shoaling(p))*(1.-isleLee(p)),isleDepth(p)));}
float spoutArms(vec2 rel,float r){
 return .5+.5*sin(${f(SHOAL.arms)}*(atan(rel.y,rel.x)+${f(SHOAL.wind)}*log(max(r,.05))+uSurfBeatTime*${f(SHOAL.turn)}));
}
float spoutLift(vec2 p){
 vec2 rel=(p-waterspout.xy)/waterspout.z;
 float r=length(rel);
 if(waterspout.w<=0.||r>6.)return 0.;
 float ring=(r-${f(SHOAL.ring)})/${f(SHOAL.width)};
 return waterspout.w*(${f(SHOAL.rise)}*exp(-ring*ring)*(.55+.45*spoutArms(rel,r))-${f(SHOAL.dip)}*exp(-r*r*2.));
}
float spoutFoam(vec2 p){
 vec2 rel=(p-waterspout.xy)/waterspout.z;
 float r=length(rel);
 if(waterspout.w<=0.||r>9.)return 0.;
 return waterspout.w*exp(-max(0.,r-1.)*.55)*mix(1.,spoutArms(rel,r),smoothstep(.7,2.,r));
}
float seaGroups(vec2 p){
 p-=uSurfWindDirXZ*uSurfBeatTime*${f(GROUPS.speed)};
 vec4 at=vec4(${GROUPS.waves.map(([x, z, o]) => `dot(p,vec2(${x.toFixed(8)},${z.toFixed(8)}))+${f(o)}`).join(',')});
 return mix(${f(GROUPS.least)},1.,min(1.,length(vec2(dot(cos(at),vec4(1.)),dot(sin(at),vec4(1.))))/${f(GROUPS.full)}));
}
struct StormWave{float height;float crestThrow;vec2 slope;float foam;float lip;float age;};
// Metres down the wind, along the bend of the crests, and how that grows with x and z.
float stormAlong(vec2 p,out vec2 way){
 vec2 w=uSurfWindDirXZ,side=vec2(-w.y,w.x);
 vec4 at=${bend(([, k, l, o]) => `dot(p,${f(k)}*side+${f(l)}*w)+${f(o)}`)},turn=cos(at);
 way=w+side*dot(turn,${bend(([a, k]) => f(a * k))})+w*dot(turn,${bend(([a, , l]) => f(a * l))});
 return dot(p,w)+dot(sin(at),${bend(([a]) => f(a))});
}
StormWave stormWave(vec2 p){
 StormWave o=StormWave(0.,0.,vec2(0.),0.,0.,0.);
 if(waterspout.w>0.){
  o.height=spoutLift(p);
  o.slope=vec2(spoutLift(p+vec2(1.,0.)),spoutLift(p+vec2(0.,1.)))-o.height;
  o.foam=spoutFoam(p);
 }
 if(uSurfActive<.5)return o;
 vec2 way;
 float s=-stormAlong(p,way),phase=surfFrontPhase(s,uSurfBeatTime),amp=surfPhaseAmp(p,phase)*seaGroups(p)*(1.-isleLee(p));
 float depth=breakDepth(p);
 SurfFrontTerms t=surfComputeFrontTerms(amp,phase,depth,${f(STORM_SEA.slope)});
 SurfFrontTerms next=surfComputeFrontTerms(amp,surfFrontPhase(s+SURF_SLOPE_EPSILON,uSurfBeatTime),depth,${f(STORM_SEA.slope)});
 SurfFrontFoam foam=surfFrontFoamFromTerms(t);
 float front=surfFrontHeightFromTerms(t);
 o.height+=front;
 o.crestThrow=surfFrontThrow(t);
 float stretch=1.-(surfFrontThrow(next)-o.crestThrow)/SURF_SLOPE_EPSILON;
 o.slope+=way*(front-surfFrontHeightFromTerms(next))/(SURF_SLOPE_EPSILON*max(stretch,SURF_THROW_MIN_STRETCH));
 o.foam=max(o.foam,foam.whitewash);
 o.lip=clamp(foam.breaker,0.,1.);
 o.age=foam.trailAge;
 return o;
}`;
// What src/particles/water/surf-spray.js asks of a shore.
export const stormSprayGLSL = `${stormGLSL}
struct ShoreData{vec2 toShore;};
ShoreData shoreSample(vec2 p){return ShoreData(uSurfWindDirXZ);}
SurfCrest surfLastCrestAt(vec2 p,ShoreData shore){
 SurfCrest o;o.age=0.;o.height=0.;o.strength=0.;o.speed=uSurfWavelength/uSurfPeriod;
 if(uSurfActive<.5)return o;
 vec2 way;
 float since=surfFrontPhase(-stormAlong(p,way),uSurfBeatTime)-.5,crest=floor(since);
 SurfFrontTerms t=surfComputeFrontTerms(surfFrontAmp(p,crest)*seaGroups(p)*(1.-isleLee(p)),.5,breakDepth(p),${f(STORM_SEA.slope)});
 o.age=(since-crest)*uSurfPeriod;
 o.height=surfFrontHeightFromTerms(t);
 o.strength=t.cresting*(1.-SURF_BORE_CALM*t.broken)*step(.5,isleDepth(p));
 return o;
}`;

export function createStormSea() {
  const u = {...createSurfUniforms(), ...isleUniforms()};
  u.uSurfWavelength.value = STORM_SEA.spacing;
  u.uSurfPeriod.value = PERIOD;
  u.uSurfBandDepth.value = DEPTH;
  u.uSurfSetStrength.value = settings.setStrength;
  u.uSurfLean.value = settings.lean;
  u.uSurfCrestThrow.value = settings.crestThrow;
  u.uSurfCrestVariation.value = settings.crestVariation;
  u.uSurfFoamTrailLength.value = settings.foamTrailLength;
  u.waterspout = {value: new Vector4(0, 0, 1, 0)};
  const hash = (n) => {
    const v = Math.sin(n * 12.9898) * 43758.5453;
    return v - Math.floor(v);
  };
  const smooth = MathUtils.smoothstep;
  function groups(x, z) {
    const run = GROUPS.speed * u.uSurfBeatTime.value;
    x -= u.uSurfWindDirXZ.value.x * run;
    z -= u.uSurfWindDirXZ.value.y * run;
    let a = 0,
      b = 0;
    for (const [kx, kz, o] of GROUPS.waves) {
      a += Math.cos(x * kx + z * kz + o);
      b += Math.sin(x * kx + z * kz + o);
    }
    return MathUtils.lerp(GROUPS.least, 1, Math.min(1, Math.hypot(a, b) / GROUPS.full));
  }
  // surfFrontAmp
  function amplitude(index) {
    const i = index - 1280 * Math.floor(index / 1280),
      h = hash(i),
      set = 0.5 + 0.5 * Math.sin((i / 5) * 2 * Math.PI + h * 2.4);
    return MathUtils.lerp(1, MathUtils.lerp(0.35, 1, set), settings.setStrength) * MathUtils.lerp(0.9, 1.1, h);
  }
  const wave = {height: 0, crestThrow: 0};
  const depthAt = (x, z) => Math.min(-SHORE_MAP.low, storm.land ? -storm.land(x, z) : Infinity);
  // The host may put the tornado's own vector there.
  const shoaling = (x, z) => {
    const spout = u.waterspout.value;
    return spout.w ? spout.w * (1 - smooth(Math.hypot(x - spout.x, z - spout.y) / spout.z, ...SHOAL.reach)) : 0;
  };
  function lift(x, z) {
    const spout = u.waterspout.value;
    const a = (x - spout.x) / spout.z,
      b = (z - spout.y) / spout.z,
      r = Math.hypot(a, b);
    if (!spout.w || r > 6) return 0;
    const arms = 0.5 + 0.5 * Math.sin(SHOAL.arms * (Math.atan2(b, a) + SHOAL.wind * Math.log(Math.max(r, 0.05)) + u.uSurfBeatTime.value * SHOAL.turn));
    return spout.w * (SHOAL.rise * Math.exp(-(((r - SHOAL.ring) / SHOAL.width) ** 2)) * (0.55 + 0.45 * arms) - SHOAL.dip * Math.exp(-2 * r * r));
  }
  const storm = {
    uniforms: u,
    wave,
    // Share of the ordinary sea left beside them, everywhere and at a place.
    rest: 1,
    calm: (x, z) => (1 - SHOAL.calm * shoaling(x, z)) * calmAt(depthAt(x, z), leeAt(x, z, u.uSurfWindDirXZ.value)),
    land: null, // heightAt of the island
    update(heights, heading, clock) {
      const strength = smooth(heights.combined, STORM_SEA.from, STORM_SEA.full);
      this.rest = 1 - STORM_SEA.still * strength;
      u.uSurfActive.value = strength > 0 ? 1 : 0;
      u.uSurfAmplitude.value = STORM_SEA.height * STORM_SEA.overshoot * strength;
      u.uSurfWindDirXZ.value.set(Math.cos(heading), Math.sin(heading));
      u.isleSea.value = heights.combined;
      setSurfTime(u, clock, PERIOD);
    },
    // stormWave() of the shader, its height and its throw, at the place the water comes from.
    sample(x, z) {
      wave.height = lift(x, z);
      wave.crestThrow = 0;
      if (!u.uSurfActive.value) return wave;
      const {x: wx, y: wz} = u.uSurfWindDirXZ.value,
        c = -wz * x + wx * z,
        L = STORM_SEA.spacing;
      const run = wx * x + wz * z;
      let along = run;
      for (const [a, k, l, o] of BENDS) along += a * Math.sin(c * k + run * l + o);
      const phase = u.uSurfBeatTime.value / PERIOD - along / L,
        index = Math.floor(phase),
        across = phase - index - 0.5,
        side = Math.sign(across) || 1;
      let amp = amplitude(index);
      if (Math.abs(across) > 0.35) amp = MathUtils.lerp(amp, amplitude(index + side), 0.5 * smooth(Math.abs(across), 0.35, 0.5));
      const open = 1 - leeAt(x, z, u.uSurfWindDirXZ.value),
        asked = u.uSurfAmplitude.value * amp * groups(x, z) * open,
        depth = Math.max(0.3, Math.min(DEPTH * (1 - (1 - SHOAL.depth) * shoaling(x, z)) * open, depthAt(x, z))),
        most = GAMMA * depth,
        over = asked / most,
        cresting = smooth(over, 0.75, 1.05),
        broken = smooth(over, 1.05, 1.5),
        height = Math.min(asked, most);
      const edge = Math.max(0, (Math.abs(across) - 0.4) / 0.1),
        join = 1 - edge * edge * (3 - 2 * edge);
      let d = across * L - side * 0.05 * edge * edge * L;
      d += settings.lean * height * cresting * join * Math.exp(-Math.abs(d) / (0.25 * L));
      const face = 0.1 * L * MathUtils.lerp(1, 0.6, cresting),
        back = 0.24 * L;
      const profile = join / Math.cosh(Math.min(20, Math.abs(d) / (d < 0 ? face : back))) ** 2,
        bore = 1 / Math.cosh(Math.min(20, Math.abs(d) / (back * 1.4)));
      wave.height += MathUtils.lerp(height * profile, MathUtils.lerp(height, 0.4 * depth, broken) * bore, broken);
      wave.crestThrow = Math.min(settings.crestThrow * height * cresting * (1 - broken), 0.6 * face) * profile * profile;
      return wave;
    },
  };
  return storm;
}
