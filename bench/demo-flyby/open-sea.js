// Collioure's ocean with no shore: no survey is loaded, nothing is drawn but the water, and it goes on round the Earth
// to the horizon. The waves, the foam and the link to the wind stay those of scenery.js.
import {createBuildings} from './buildings.js';
import {patternGLSL} from './cloud-patterns.js';
import {airGLSL, EARTH_RADIUS} from './open-sky.js';
import {makeSeabed} from './seabed.js';

const BED = -4000, // m, far under any wave
  OFFSHORE = 4000; // m to a shore that is not there
// To past the horizon seen from 100 km, 1130 km away: each level of the mesh is twice the one before.
export const SEA_RADIUS = 1250000, // m
  SEA_LEVELS = 18;
const ROUGH = [4, 60]; // m across a pixel, between which waves are too fine to see and only roughen the water
const GLITTER = 1.15; // of the sun in unseen waves, beside that in the waves of the picture

const f = (x) => (Number.isInteger(x) ? x + '.' : String(x));
// In the place of the shelf and the seabed.
const noShore = `
const bool exposeBed=false,brightSurf=false;
const float cutRadius=0.,uSurfAmplitude=0.;
vec4 shoreField(vec2 p){return vec4(${f(OFFSHORE)},0.,0.,0.);}
float shoreFoam(vec4 bed,vec2 p,float range,float footprint,vec2 chop,float lace,sampler2D pattern){return 0.;}
vec3 shallows(vec3 original,vec3 site,vec3 eye,vec3 normal,float pixel,float range,
              float shore,float fresnel,vec3 skyLight,float day,sampler2D pattern,out float bottomDepth){
 bottomDepth=-1.;
 return original;
}`;
export const openWaterGLSL = `
${noShore}
${patternGLSL}
${airGLSL}
uniform highp sampler3D shadeGrid;
uniform float cut,seaWind;
// What the clouds of a place let through, with the light from each of three ways: up, the day's sun, the evening's.
// uv: of the clouds' tile, as scenery.js counts it. pixel: metres that this pixel sees.
vec3 openAbove(vec2 uv,float pixel){
 vec2 form=patternAt((uv-.5)*8960.,max(0.,log2(pixel/469.)));
 vec3 rank=textureLod(shadeGrid,vec3(uv,0.),clamp(log2(pixel/80.),0.,4.)).rgb*1030.-720.-patternCut(cut,form,0.);
 float soft=min(90.,pixel*.2);
 return 1.-smoothstep(-40.-soft,66.+soft,rank);
}
// The sun in the waves that are too fine to see: Universe's sea (demo-earth/weather/sea.js), after Cox and Munk, whose
// slopes grow with the wind.
float unseenGlitter(vec3 n,vec3 v,vec3 source){
 float rough=.003+.00512*sqrt(seaWind*seaWind+2.5);
 vec3 h=normalize(v+source);
 float nv=max(0.,dot(n,v)),nh=max(.05,dot(n,h)),nh2=nh*nh;
 float spread=exp(-(1.-nh2)/(nh2*rough))/(rough*nh2*nh2);
 return min(6.,(.02+.98*pow(1.-max(0.,dot(v,h)),5.))*spread/(4.*max(nv,.12)));
}`;

// The colour of scenery.js, under these clouds and in this air.
export function openWater(source) {
  const patch = (a, b) => {
    if (!source.includes(a)) throw Error('Missing open sea hook: ' + a);
    source = source.replace(a, b);
  };
  patch(
    'float openSky=texture2D(seaLight,cloudUv).r;',
    `float pixel=max(length(dFdx(vWorld.xz)),length(dFdy(vWorld.xz)));
  float openSky=openAbove(cloudUv,pixel).r;`,
  );
  patch('cloudBeam(cloudUv+drift/8960.,flightLight.xyz)', 'dot(openAbove(cloudUv+drift/8960.,pixel),flightLight.xyz)');
  patch('1.-textureLod(seaLight,reflectedUv,0.).r', '1.-openAbove(reflectedUv,pixel).r');
  patch(
    'col+=glitter*(sparkle+shine)*glint;',
    `col+=glitter*mix(sparkle+shine,${f(GLITTER)}*unseenGlitter(n,V,source),smoothstep(${ROUGH.map(f).join(',')},pixel))*glint;`,
  );
  patch(
    'float haze=1.-exp(-range*.000092)*(1.-smoothstep(10000.,19400.,range));',
    'float haze=airVeil(cameraPosition.y,0.,range);',
  );
  return source;
}
const DROP = `dot(vWorld.xz-cameraPosition.xz,vWorld.xz-cameraPosition.xz)*${(0.5 / EARTH_RADIUS).toExponential(6)}`;
// The water falls away with the round Earth, and its vertical leans away from the eye.
export function roundSea(material) {
  const patch = (stage, a, b) => {
    if (!material[stage].includes(a)) throw Error('Missing round sea hook: ' + a);
    material[stage] = material[stage].replace(a, b);
  };
  const place = 'vClip = gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);';
  const last = material.vertexShader.lastIndexOf(place);
  if (last < 0) throw Error('Missing round sea hook');
  material.vertexShader =
    material.vertexShader.slice(0, last) +
    place.replace('vec4(vWorld, 1.0)', `vec4(vWorld-vec3(0.,${DROP},0.), 1.0)`) +
    material.vertexShader.slice(last + place.length);
  patch('fragmentShader', 'vec3 V = normalize(cameraPosition - vWorld);', `vec3 V = normalize(cameraPosition - vWorld + vec3(0.,${DROP},0.));`);
  patch('fragmentShader', 'vec4 bed=shoreField(vWorld.xz);', `vec4 bed=shoreField(vWorld.xz);\n  n=normalize(n+vec3((vWorld.x-cameraPosition.x),0.,(vWorld.z-cameraPosition.z))/${f(EARTH_RADIUS)});`);
}

// What scenery.js asks of the land, where there is none.
export async function createOpenSea(water, fog) {
  const shared = {surveyOnly: {value: false}, ...fog},
    bed = () => BED;
  const {uniforms} = await makeSeabed();
  return {
    shared,
    buildings: createBuildings(),
    streets: {options: {}, update() {}, dispose() {}},
    seabed: uniforms,
    utilityOptions: {},
    gardenOptions: {},
    lifeOptions: {},
    drains: [],
    heightAt: bed,
    referenceHeight: bed,
    clearance: bed,
    update() {},
    dispose() {},
  };
}
