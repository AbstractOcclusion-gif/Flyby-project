// A tornado under the storm: AllWeatherJS's, by Max Liebscher (../../src/weather/allweatherjs). Its controller, its wind
// and its ray march are used as they are. Only the place of the march changes: it runs in the pass of the clouds, at their
// resolution and with their blend of frames, so that the funnel hangs from them and a tablet can draw it. Its axis is the
// snake of tornado-spine.js, and a slow noise pushes its walls about, so that no side looks like the other.
import {Color, MathUtils, Vector3} from 'three';
import {createTornado as createStorm, volume as marchGLSL} from '../../src/weather/allweatherjs/tornado.js';
import {createVortex} from '../../src/weather/allweatherjs/weather/vortex.js';
import {volumeWidth} from '../../src/weather/allweatherjs/clouds/noise.js';
import {place} from './place.js';
import {frontAir} from './weather.js';
import {createSpine, NODES} from './tornado-spine.js';

export const SHAPE = {cloudBase: place.cloudBase + 60, lean: {x: -190, z: -80}, sway: 0.55, seed: 3};
// From a lowered cloud to a funnel on the water, in seconds. wind in m/s, radius in m.
export const LIFE = [
  {time: 0, wind: 9, radius: 46},
  {time: 9, wind: 58, radius: 52},
  {time: 20, wind: 96, radius: 62},
];
const GROWN = LIFE.at(-1).time;
const SPRAY = 0x9a9c9e; // over water, in place of dust
const DRIFT = 11; // m/s, with the wind
const AHEAD = 2100, // m in front of the aircraft where it forms
  AHEAD_SECONDS = 14, // or this long, for a fast one
  LOST = 5000, // m away, where it dissolves to form ahead again
  JUMP = 400; // m in one frame: the aircraft has started elsewhere
const STEPS = 64; // of the cloud march, at which its own steps are as fine as in AllWeatherJS
const MARCH = {most: 72, near: 0.35, farther: 0.0022, grain: 46}; // steps, their shortening near the eye, their growth per metre, cloud steps from which the fine grain shows
const HIDES = 0.96; // opacity that counts as whole: the day's sky would shine through the rest, and nothing behind is drawn
const WARP = {scale: 0.2, base: 0.45, top: 1.5}; // of the walls: share of the noise's scale, then radii at the foot and at the cloud
const LIGHT = {sun: 0.1, tint: [0.92, 0.97, 1], sky: [0.5, 0.53, 0.58], air: 0.0004}; // under a storm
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
  march = patch(march, 'for(int i=0;i<150;i++)', `for(int i=0;i<${MARCH.most};i++)`);
  march = patch(march, 'clear<.012', 'clear<.03');
  march = patch(march, 'float pace=fine*(1.-.8*close);', `float pace=fine*(1.-${f(MARCH.near)}*close+t*${f(MARCH.farther)});`);
  // Grain finer than the pixels of a low quality only costs time.
  march = patch(
    march,
    'vec2 high=textureLod(noiseMap,p*3.1+.37,0.).rg;',
    `if(flightSteps<${f(MARCH.grain)})return low;\n  vec2 high=textureLod(noiseMap,p*3.1+.37,0.).rg;`,
  );
  march = patch(march, 'float swing=bend.z*s*(1.35-.5*s);', 'vec2 at=spineAt(s);');
  march = patch(march, 'float bow=s*(.35+.65*s);', '');
  march = patch(march, 'float x=foot.x+bend.x*bow+swing*sin(3.1*s+.37*foot.w+bend.w);', 'float x=at.x;');
  march = patch(march, 'float z=foot.z+bend.y*bow+swing*sin(2.6*s-.29*foot.w+1.7*bend.w+1.2);', 'float z=at.y;');
  march = patch(
    march,
    'float r=length(rel);\n    float s=h/span;',
    `float s=h/span;
    vec2 push=textureLod(noiseMap,vec3(rel.x,h*.7-foot.w*7.,rel.y)*look.x*${f(WARP.scale)},0.).rg-.5;
    rel+=push*form.y*mix(${f(WARP.base)},${f(WARP.top)},min(1.,s));
    float r=length(rel);`,
  );
  march =
    `
uniform vec2 snake[${NODES}];
vec2 spineAt(float s){
 float at=clamp(s,0.,1.)*${f(NODES - 1)};
 int i=min(int(at),${NODES - 2});
 return mix(snake[i],snake[i+1],at-float(i));
}` + march;
  // The noise of our own clouds in place of its own, with the mean and the contrast that it expects.
  march = patch(march, 'uniform sampler3D noiseMap;', 'vec2 cloudNoise(vec3 p){return (textureLod(eddy,p,0.).wx-.5)*.85+vec2(.47,.5);}');
  march = march.replace(/textureLod\(noiseMap,(.*),0\.\)\.rg/g, 'cloudNoise($1)');
  if (march.includes('noiseMap')) throw Error('Missing tornado noise');
  Object.assign(volume.uniforms, uniforms);
  volume.fragmentShader =
    patch(volume.fragmentShader, 'void main(){\n    drawAtmosphere();', 'void drawStorm(){\n    drawAtmosphere();') +
    march +
    `
  void main(){
   float alpha=0.,share=0.;
   vec3 light;
   if(form.x>8.){
    float depth=texture2D(sceneDepth,screenUV).r;
    vec4 v=inverseProjection*vec4(screenUV*2.-1.,depth*2.-1.,1.);
    vec3 ray=mat3(cameraWorld)*(v.xyz/v.w);
    lowDir=normalize(ray);
    lowLimit=depth>=infinityDepth?range:min(range,length(ray));
    vec4 seen=march(vec2(0.));
    alpha=min(1.,fract(seen.a)/.999/${f(HIDES)});
    share=floor(seen.a)/1023.*farthest/${f(volume.maxDistance)};
    light=seen.rgb*alpha;
    // Under the clouds nothing stands before it, and it hides them.
    if(alpha>=1.&&cameraWorld[3].y<uCloudBottom){
     gl_FragColor=vec4(light,0.);
     hit=vec4(share,0.,0.,1.);
     return;
    }
   }
   drawStorm();
   if(alpha<=.002)return;
   if(share<hit.r){
    gl_FragColor=vec4(light+(1.-alpha)*gl_FragColor.rgb,(1.-alpha)*gl_FragColor.a);
    hit.r=mix(hit.r,share,alpha);
   }else gl_FragColor=vec4(gl_FragColor.rgb+gl_FragColor.a*light,gl_FragColor.a*(1.-alpha));
  }`;
}

// Call after createOpenSky, and before the volume's first picture.
export async function createTornado(scene, renderer, volume) {
  const storm = await createStorm({scene, renderer, debris: 0, shadows: false, fields: {noise: new Uint8Array(2 * volumeWidth ** 3)}, dustColor: SPRAY, ...SHAPE}),
    spine = createSpine(SHAPE.cloudBase, SHAPE.lean),
    life = createVortex({life: LIFE}),
    [funnel] = storm.group.children;
  const {noiseMap, ...inputs} = funnel.material.uniforms; // blank, and never drawn
  attach(volume, {...inputs, snake: {value: spine.nodes}});
  const {flightLight, cloudBeam, stormHit} = volume.uniforms,
    grown = {},
    veil = new Color(),
    source = new Vector3(),
    last = new Vector3(),
    sky = {sun: null, tint: new Color(), horizon: new Color(), sunlight: 0, charge: 0, strike: {source}},
    air = {color: veil, density: LIGHT.air};
  let age = 0,
    clock = 0;
  return {
    // on: whether the storm carries one. p, vel, heading: of the aircraft. windHeading: degrees.
    update(dt, on, camera, sun, p, vel, heading, windHeading) {
      const far = Math.hypot(spine.nodes[0] - p.x, spine.nodes[1] - p.z) > LOST;
      if (last.distanceTo(p) > JUMP) age = 0;
      last.copy(p);
      if (on && age <= 0) {
        const ahead = Math.max(AHEAD, Math.hypot(vel.x, vel.z) * AHEAD_SECONDS);
        spine.place(p.x - Math.sin(heading) * ahead, p.z - Math.cos(heading) * ahead);
      }
      age = MathUtils.clamp(age + (on && (!far || age <= 0) ? dt : -2 * dt), 0, GROWN);
      clock += dt;
      const way = MathUtils.degToRad(windHeading);
      spine.step(dt, Math.cos(way) * DRIFT, Math.sin(way) * DRIFT);
      const [x, z] = spine.nodes;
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
