// A tornado under the storm: AllWeatherJS's, by Max Liebscher (../../src/weather/allweatherjs). Its controller, its wind
// and its ray march are used as they are. Only the place of the march changes: it runs in the pass of the clouds, at their
// resolution and with their blend of frames, so that the funnel hangs from them and a tablet can draw it.
import {Color, MathUtils, Vector3} from 'three';
import {createTornado as createStorm, volume as marchGLSL} from '../../src/weather/allweatherjs/tornado.js';
import {createVortex} from '../../src/weather/allweatherjs/weather/vortex.js';
import {place} from './place.js';
import {frontAir} from './weather.js';

export const SHAPE = {cloudBase: place.cloudBase + 60, lean: {x: -190, z: -80}, sway: 0.55, seed: 3};
// From a lowered cloud to a funnel on the water, in seconds. wind in m/s, radius in m.
export const LIFE = [
  {time: 0, wind: 9, radius: 46},
  {time: 9, wind: 58, radius: 52},
  {time: 20, wind: 96, radius: 62},
];
const GROWN = LIFE.at(-1).time;
const SPRAY = 0xaab8c0; // over water, in place of dust
const DRIFT = 11; // m/s, with the wind
const AHEAD = 2100, // m in front of the aircraft where it forms
  AHEAD_SECONDS = 14, // or this long, for a fast one
  LOST = 5000, // m away, where it dissolves to form ahead again
  JUMP = 400; // m in one frame: the aircraft has started elsewhere
const STEPS = 64; // of the cloud march, at which its own steps are as fine as in AllWeatherJS
const LIGHT = {sun: 0.1, tint: [0.72, 0.86, 1], sky: [0.4, 0.53, 0.75], air: 0.0004}; // under a storm
const BOLT_HEIGHT = 500; // m, of a flash seen from the funnel

const f = (x) => x.toFixed(4);
function attach(volume, uniforms) {
  const patch = (source, a, b) => {
    if (!source.includes(a)) throw Error('Missing tornado hook: ' + a);
    return source.replace(a, b);
  };
  // The ray and its end are those of the cloud pass.
  let march = patch(marchGLSL, 'vec3 aim=planeCentre+planeX*screen.x+planeY*screen.y;', '');
  march = patch(march, 'vec3 ray=normalize(aim-eye);', 'vec3 ray=lowDir;');
  march = patch(march, 'float stop=100000.;', 'float stop=lowLimit;');
  march = patch(
    march,
    'float grain=fract(52.9829189*fract(dot(floor(screen*look.zw),vec2(.06711056,.00583715))));',
    'float grain=fract(dither(floor(gl_FragCoord.xy))+ditherShift*.11059);',
  );
  march = patch(march, 'float fine=form.y*.085;', `float fine=form.y*.085*max(1.,${f(STEPS)}/flightSteps);`);
  march = march.replace('uniform sampler3D noiseMap', 'uniform highp sampler3D noiseMap');
  Object.assign(volume.uniforms, uniforms);
  volume.fragmentShader =
    patch(volume.fragmentShader, 'void main(){\n    drawAtmosphere();', 'void drawStorm(){\n    drawAtmosphere();') +
    march +
    `
  void main(){
   drawStorm();
   if(form.x<=8.)return;
   vec4 seen=march(vec2(0.));
   float alpha=fract(seen.a)/.999;
   if(alpha<=.002)return;
   float share=floor(seen.a)/1023.*farthest/${f(volume.maxDistance)};
   vec3 light=seen.rgb*alpha;
   if(share<hit.r){
    gl_FragColor=vec4(light+(1.-alpha)*gl_FragColor.rgb,(1.-alpha)*gl_FragColor.a);
    hit.r=mix(hit.r,share,alpha);
   }else gl_FragColor=vec4(gl_FragColor.rgb+gl_FragColor.a*light,gl_FragColor.a*(1.-alpha));
  }`;
}

// Call after createOpenSky, and before the volume's first picture.
export async function createTornado(scene, renderer, volume) {
  const storm = await createStorm({scene, renderer, debris: 0, dustColor: SPRAY, ...SHAPE}),
    life = createVortex({life: LIFE}),
    [funnel] = storm.group.children;
  attach(volume, funnel.material.uniforms);
  const {flightLight, cloudBeam, stormHit} = volume.uniforms,
    grown = {},
    veil = new Color(),
    source = new Vector3(),
    last = new Vector3(),
    sky = {sun: null, tint: new Color(), horizon: new Color(), sunlight: 0, charge: 0, strike: {source}},
    air = {color: veil, density: LIGHT.air};
  let age = 0,
    clock = 0,
    x = 0,
    z = 0;
  return {
    // on: whether the storm carries one. p, vel, heading: of the aircraft. windHeading: degrees.
    update(dt, on, camera, sun, p, vel, heading, windHeading) {
      const far = Math.hypot(x - p.x, z - p.z) > LOST;
      if (last.distanceTo(p) > JUMP) age = 0;
      last.copy(p);
      if (on && age <= 0) {
        const ahead = Math.max(AHEAD, Math.hypot(vel.x, vel.z) * AHEAD_SECONDS);
        x = p.x - Math.sin(heading) * ahead;
        z = p.z - Math.cos(heading) * ahead;
      }
      age = MathUtils.clamp(age + (on && (!far || age <= 0) ? dt : -2 * dt), 0, GROWN);
      clock += dt;
      const way = MathUtils.degToRad(windHeading);
      x += Math.cos(way) * DRIFT * dt;
      z += Math.sin(way) * DRIFT * dt;
      const {wind, radius, dust} = life.at(age, grown);
      Object.assign(storm.setTime(clock), {x, z, wind, radius, dust, sway: SHAPE.sway * radius});
      const day = flightLight.value.w;
      frontAir(veil, volume.uniforms);
      sky.sun = sun;
      const beam = cloudBeam.value;
      sky.tint.setRGB(beam.x * LIGHT.tint[0], beam.y * LIGHT.tint[1], beam.z * LIGHT.tint[2]);
      sky.sunlight = LIGHT.sun * day;
      sky.horizon.setRGB(...LIGHT.sky).multiplyScalar(MathUtils.lerp(0.08, 1, day));
      const bolt = stormHit.value;
      sky.charge = bolt.w;
      source.set(bolt.x, BOLT_HEIGHT, bolt.z);
      storm.update(camera, sky, {air});
      funnel.visible = false; // drawn with the clouds
    },
    dispose: storm.dispose,
  };
}
