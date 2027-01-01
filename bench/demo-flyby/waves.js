import {gustGLSL, windFront} from './gust.js';
import {shoreGain} from './waterline.js';
import {place} from './place.js';
import * as T from 'three';
import {makeBands, waveGain} from './spectrum.js';
// Waves shorter than this share of their distance are left out: the mesh is too coarse there. The open sea has a finer one.
export const RELIEF = place.open ? 0.123 : 0.172;
// m. No wave reaches higher.
export const CEILING = place.open ? 60 : 24;
// Share the Gerstner band constants with surface contact. Precompute wave
// direction, frequency and phase once per frame instead of at every vertex.
// storm: createStormSea, where breaking waves run in open water.
export function bindWaves(material, storm) {
  const windGain = 0.42;
  const tau = 2 * Math.PI;
  const bands = makeBands(place.open);
  const windCount = bands.filter((b) => b.group === 'wind').length;
  const waves = bands.map(() => new T.Vector4()),
    u = material.uniforms;
  if (u.shower) u.windAuto = {value: true};
  u.flightBands = {value: waves};
  const bandsGLSL = `
 ${u.shower ? gustGLSL + 'uniform bool windAuto; varying float windPulse;' : ''}
 uniform vec4 flightBands[${bands.length}];
 void addWaves(inout WaveField f,vec2 xz,float limit) {
   for(int i=0;i<${bands.length};++i){
     vec4 wave=flightBands[i];
     float k=length(wave.xy);
     float len=6.2831853/k;
     if(len<=limit*.7)continue;
     vec2 dir=wave.xy/k;
     float phase=dot(wave.xy,xz)+wave.z;
     float a=wave.w*smoothstep(limit*.7,limit*1.5,len);
     ${u.shower ? 'if(i<' + windCount + ')a*=1.+windPulse*' + windGain + ';' : ''}
     float sn=a*sin(phase),cs=a*cos(phase);
     f.height+=sn;
     f.slope+=cs*wave.xy;
     f.shift+=cs*dir;
     f.derivative-=k*sn*vec3(dir.x*dir.x,dir.x*dir.y,dir.y*dir.y);
   }
 }`;
  material.vertexShader = material.vertexShader
    .replace(/ float waveHash[\s\S]*? void main\(\) \{/, bandsGLSL + '\n void main() {')
    .replace(
      /  band\(field,.*\n  band\(field,.*/,
      (u.shower ? '  windPulse=windAuto?windFront(vSource):0.;' : '') +
        '  if(limit<350.)addWaves(field,vSource,limit);',
    );
  return {
    windCount,
    // The wake mesh runs on the same sea bands and uses the same camera
    // filter. Both paths remain beyond the 34 m coastal damping strip.
    trailSurface: {
      uniforms: u,
      glsl: `
        struct WaveField { float height; vec2 slope; vec2 shift; vec3 derivative; };
        uniform float choppiness;
        ${bandsGLSL}
        float surfaceHeightAt(vec2 target){
          float limit=max(1.9,max(cameraPosition.y*.042,distance(target,cameraPosition.xz)*${RELIEF}));
          ${u.shower ? 'windPulse=windAuto?windFront(target):0.;' : ''}
          vec2 probe=target;
          float y=0.;
          for(int step=0;step<2;step++){
            WaveField f=WaveField(0.,vec2(0.),vec2(0.),vec3(0.));
            addWaves(f,probe,limit);
            probe=target-choppiness*f.shift;
            y=f.height;
          }
          return y;
        }`,
    },
    sync(heights) {
      for (let i = 0; i < waves.length; i++) {
        const b = bands[i],
          heading = u.heading.value + b.angle;
        waves[i].set(
          b.k * Math.cos(heading),
          b.k * Math.sin(heading),
          (b.phase - b.omega * u.clock.value) % tau,
          waveGain(b, b.group === 'wind' ? heights.longSea : heights.longSwell) * heights[b.group] * (storm?.rest ?? 1),
        );
      }
    },
    // Invert the horizontal Gerstner displacement near the landing gear.
    height(p, camera = p) {
      if (p.y > CEILING) return 0;
      let x = p.x,
        z = p.z,
        y = 0;
      const limit = Math.max(1.9, camera.y * 0.042, RELIEF * Math.hypot(p.x - camera.x, p.z - camera.z));
      for (let step = 0; step < 3; step++) {
        const gain = u.wideShelf ? shoreGain(u, x, z) : (storm?.calm(x, z) ?? 1);
        const wind = u.windAuto?.value
          ? 1 + windGain * windFront(u.shower.value, x, z, u.showerTime.value, u.stormFX.value.w)
          : 1;
        let dx = 0,
          dz = 0;
        y = 0;
        for (let i = 0; i < waves.length; i++) {
          const w = waves[i],
            b = bands[i],
            phase = w.x * x + w.y * z + w.z;
          const amp =
            gain *
            (b.group === 'wind' ? wind : 1) *
            w.w *
            T.MathUtils.smoothstep(b.length, 0.7 * limit, 1.5 * limit);
          const shift = (amp * Math.cos(phase)) / b.k;
          y += amp * Math.sin(phase);
          dx += shift * w.x;
          dz += shift * w.y;
        }
        const crest = storm?.sample(x, z);
        if (crest) y += crest.height;
        const thrown = crest ? crest.crestThrow : 0;
        x = p.x - dx * u.choppiness.value - thrown * Math.cos(u.heading.value);
        z = p.z - dz * u.choppiness.value - thrown * Math.sin(u.heading.value);
      }
      return y;
    },
  };
}
