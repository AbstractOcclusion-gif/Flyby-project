import * as T from 'three';
import {freshLightGLSL, freshwaterGLSL} from './water/freshwater.js';
import {float, LUMA, PAINT} from './road-surface.js';
import {createSampler, loadField, nearestGLSL} from './segment-field.js';

// Streams and ponds of an inland place, painted on the ground in the measured
// bed. The water is Universe's (water/freshwater.js). rivers.gz holds them as
// networks.gz holds the roads. A kind is: half width, 1 where water stands all
// year, then 2 for the bank of a pond.
const FLOW_PERIOD = 48, // m of channel in one turn of the phase, as in the bake
  SOFT = 0.25, // m over which a bank blends into the ground
  FADE = [12, 34], // m of ground per pixel over which the streams fade
  DRY = {colour: [0.22, 0.19, 0.12], cover: 0.5}; // Universe's seasonal bed, half covered by leaves
const names = {find: 'nearestWater', segments: 'riverSegments', entries: 'riverEntries', table: 'riverKind'};
const glsl = (count) => `
${freshLightGLSL}
${freshwaterGLSL}
${nearestGLSL(names, count, FLOW_PERIOD)}
uniform float riverTime,riversOn;
vec3 riverSurface(vec3 albedo,vec2 p,vec2 uv,float footprint){
 vec3 kind;
 float edge,span,along;
 if(riversOn<.5||footprint>${float(FADE[1])}||!nearestWater(p,uv,kind,edge,span,along))return albedo;
 float soft=max(footprint,${float(SOFT)});
 float cover=clamp(.5-edge/soft,0.,1.)*(1.-smoothstep(${float(FADE[0])},${float(FADE[1])},footprint));
 if(kind.x>0.)cover*=min(1.,2.*kind.x/soft);
 if(cover<.003)return albedo;
 if(kind.y<.5){
  float shade=clamp(dot(albedo,${LUMA})/${float(PAINT.photoGrey)},${float(PAINT.shade[0])},${float(PAINT.shade[1])});
  return mix(albedo,vec3(${DRY.colour.map(float)})*shade,${float(DRY.cover)}*cover);
 }
 float turn=${float((2 * Math.PI) / FLOW_PERIOD)}*along;
 vec3 water=kind.x>0.
  ?riverPaint(albedo,p,-edge,vec2(cos(turn),sin(turn)),riverTime,footprint,0.)
  :freshWater(albedo,p,-edge,riverTime,footprint,0.,0.);
 fresh.x=cover;
 groundBump=mix(groundBump,-slope.xz,cover); // the surface is level
 return mix(albedo,water,cover);
}
// Called by the light rig, before the haze. shade: what clouds, crowns and houses leave of the sun.
vec3 mirrorSky(vec3 lit,vec3 p,float shade){
 vec3 glint;
 vec3 mirrored=freshLight(lit,vec3(0.,1.,0.),normalize(p-cameraPosition),uSkySun.y,vec3(1.),glint);
 return mirrored+glint*shade*flightLight.w;
}`;

export async function loadRivers(url, table) {
  const field = await loadField(url);
  const sample = createSampler(field.bytes, table),
    time = {value: 0},
    on = {value: 1},
    found = {};
  return {
    glsl: glsl(table.length),
    uniforms: {
      riverSegments: {value: field.segments},
      riverEntries: {value: field.entries},
      riverKind: {value: table.map((k) => new T.Vector3(...k))},
      riverTime: time,
      riversOn: on,
    },
    set enabled(state) {
      on.value = state ? 1 : 0;
    },
    // Nothing grows where water stands all year. Written like a road sampler, but true only in the water.
    attach(world) {
      world.inWater = (x, z, out = found) => sample(x, z, out) && out.level > 0 && out.distance < out.half;
    },
    update(dt) {
      time.value += dt;
    },
    dispose: field.dispose,
  };
}
