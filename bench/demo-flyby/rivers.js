import * as T from 'three';
import {freshLightGLSL, freshwaterGLSL} from './water/freshwater.js';
import {float, LUMA, PAINT} from './road-surface.js';
import {BED, CURRENT, RIVER, streamBedGLSL} from './stream-bed.js';
import {loadPacked} from './coast.js';
import {configureTexture} from '../../src/core/data-texture.js';
import {createSampler, FLOW, loadField, nearestGLSL} from './segment-field.js';

// Streams and ponds of an inland place, painted on the ground in the measured
// bed. The water is Universe's (water/freshwater.js). rivers.gz holds them as
// networks.gz holds the roads. A kind is: half width, 1 where water stands all
// year, then 2 for the bank of a pond.
const SOFT = 0.25, // m over which a bank blends into the ground
  FADE = [12, 34], // m of ground per pixel over which the streams fade
  DRY = {colour: [0.22, 0.19, 0.12], cover: 0.5}; // Universe's seasonal bed, half covered by leaves
const names = {find: 'nearestWater', segments: 'riverSegments', entries: 'riverEntries', table: 'riverKind', heading: 'riverHeading'};
// The water and its light, for any surface that holds water.
const glsl = `
${freshLightGLSL}
${freshwaterGLSL}
uniform float riverTime;
// Slope of the water a small stream mirrors with, and how open the sky is above it.
vec2 waterTilt=vec2(0.);
float waterShelter=1.;
// Called by the light rig, before the haze. shade: what clouds, crowns and houses leave of the sun.
vec3 mirrorSky(vec3 lit,vec3 p,float shade){
 vec3 glint;
 vec3 mirrored=freshLight(lit,normalize(vec3(waterTilt.x,1.,waterTilt.y)),normalize(p-cameraPosition),uSkySun.y,vec3(1.),glint);
 return mix(lit,mirrored,waterShelter)+glint*shade*flightLight.w;
}`;
// The paint of streams and ponds, for the ground.
const surface = (count) => `
${nearestGLSL(names, count, FLOW)}
uniform float riversOn;
uniform bool stonyStreams,flowingRivers;
${streamBedGLSL(DRY.colour)}
vec3 riverSurface(vec3 albedo,vec2 p,vec2 uv,float footprint){
 vec3 kind;
 float edge,span,along;
 if(riversOn<.5||footprint>${float(FADE[1])}||!nearestWater(p,uv,kind,edge,span,along))return albedo;
 float fade=1.-smoothstep(${float(FADE[0])},${float(FADE[1])},footprint);
 if(kind.x>0.&&kind.x<${float(BED.widest)}?stonyStreams:flowingRivers&&kind.x>0.&&kind.y>.5)
  return kind.x<${float(BED.widest)}
   ?stonyStream(albedo,p,kind,edge,riverHeading,riverTime,footprint,fade)
   :currentRiver(albedo,p,riverHeadingStation,riverHeadingSide,riverHeading,riverTime,footprint,fade);
 float soft=max(footprint,${float(SOFT)});
 float cover=clamp(.5-edge/soft,0.,1.)*fade;
 if(kind.x>0.)cover*=min(1.,2.*kind.x/soft);
 if(cover<.003)return albedo;
 if(kind.y<.5){
  float shade=clamp(dot(albedo,${LUMA})/${float(PAINT.photoGrey)},${float(PAINT.shade[0])},${float(PAINT.shade[1])});
  return mix(albedo,vec3(${DRY.colour.map(float)})*shade,${float(DRY.cover)}*cover);
 }
 float turn=${float((2 * Math.PI) / FLOW)}*along;
 vec3 water=kind.x>0.
  ?riverPaint(albedo,p,-edge,vec2(cos(turn),sin(turn)),riverTime,footprint,0.)
  :freshWater(albedo,p,-edge,riverTime,footprint,0.,0.);
 fresh.x=cover;
 groundBump=mix(groundBump,-slope.xz,cover); // the surface is level
 return mix(albedo,water,cover);
}`;

export function decodeCurrent(buffer) {
  const {side, rows} = CURRENT,
    layers = buffer.byteLength / (side * rows * 4);
  if (!Number.isInteger(layers) || !layers) throw Error('Invalid river current');
  const current = new T.DataArrayTexture(new Uint8Array(buffer), side, rows, layers);
  configureTexture(current, {filter: 'mipmap'});
  current.needsUpdate = true;
  return current;
}

// Depth of a wide river at a point, as the shader reads it, or NaN.
function createGauge(sample, {data, width, height}) {
  const at = {};
  const texel = (layer, row, column) => data[4 * ((layer * height + row) * width + column) + 3] / 255;
  return (x, z) => {
    if (!sample(x, z, at) || at.half < BED.widest || !at.level || Math.abs(at.side) > CURRENT.across / 2 - RIVER.rim) return NaN;
    const layer = Math.floor(at.station / CURRENT.layer),
      row = at.station - layer * CURRENT.layer + CURRENT.overlap - 0.5,
      column = (at.side / CURRENT.across + 0.5) * width - 0.5,
      j = Math.floor(row),
      i = Math.floor(column);
    const near = T.MathUtils.lerp(texel(layer, j, i), texel(layer, j, i + 1), column - i),
      far = T.MathUtils.lerp(texel(layer, j + 1, i), texel(layer, j + 1, i + 1), column - i);
    return T.MathUtils.lerp(...CURRENT.depth, T.MathUtils.lerp(near, far, row - j));
  };
}

export async function loadRivers({rivers: url, current: currentUrl}, table, site) {
  const [field, current] = await Promise.all([
    loadField(url, (bytes) => site?.paint({bytes, table}), true),
    loadPacked(currentUrl).then(decodeCurrent),
  ]);
  const sample = createSampler(field.bytes, table, true),
    time = {value: 0},
    on = {value: 1},
    stony = {value: true},
    flowing = {value: true},
    lift = {value: 1},
    found = {};
  return {
    glsl,
    surface: surface(table.length),
    uniforms: {
      riverSegments: {value: field.segments},
      riverEntries: {value: field.entries},
      riverKind: {value: table.map((k) => new T.Vector3(...k))},
      riverTime: time,
      riversOn: on,
      stonyStreams: stony,
      flowingRivers: flowing,
      riverCurrent: {value: current},
      riverLift: lift,
    },
    sample,
    depthAt: createGauge(sample, current.image),
    // Whether the water near the camera has its own surface (river-surface.js).
    get lifted() {
      return on.value > 0 && flowing.value && lift.value > 0;
    },
    set lifted(state) {
      lift.value = state ? 1 : 0;
    },
    get enabled() {
      return on.value > 0;
    },
    set enabled(state) {
      on.value = state ? 1 : 0;
    },
    set stony(state) {
      stony.value = state;
    },
    set flowing(state) {
      flowing.value = state;
    },
    // Nothing grows where water stands all year. Written like a road sampler, but true only in the water.
    attach(world) {
      world.inWater = (x, z, out = found) => sample(x, z, out) && out.level > 0 && out.distance < out.half;
    },
    update(dt) {
      time.value += dt;
    },
    dispose() {
      field.dispose();
      current.dispose();
    },
  };
}
