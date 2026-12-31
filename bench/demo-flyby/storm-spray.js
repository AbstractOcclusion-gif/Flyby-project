// Spray off the breaking waves of storm-sea.js: the surf spray of the library, asked of open water round the camera.
import * as THREE from 'three';
import {MathUtils, Vector3} from 'three';
import {createSurfSpray} from '../../src/particles/water/surf-spray.js';
import {stormSprayGLSL} from './storm-sea.js';

const SETTINGS = {amount: 1, size: 2.6, distance: 560, pace: 2.6};
const COUNT = 14000;
const DAY = [0.6, 0.68, 0.74], // the light on it, as on the sea's foam under a front
  NIGHT = 0.16;

export function createStormSpray(scene, storm, flightLight) {
  const ambient = {value: new Vector3()};
  // Drawn in the flight scene, with its ordinary depth test, as the wakes are.
  const spray = createSurfSpray({
    THREE,
    scene,
    surface: {uniforms: storm.uniforms, glsl: stormSprayGLSL},
    depth: {
      uniforms: {},
      glsl: 'bool fxHidden(vec3 p){return false;}float fxNearFade(vec3 p){return 1.;}vec3 fxFog(vec3 c,vec3 p){return c;}',
    },
    lighting: {uSunCol: {value: new Vector3()}, uFxAmbient: ambient},
    count: COUNT,
    open: true,
    settings: SETTINGS,
  });
  spray.mesh.material.depthTest = true;
  return {
    update() {
      spray.mesh.visible = storm.uniforms.uSurfActive.value > 0;
      ambient.value.set(...DAY).multiplyScalar(MathUtils.lerp(NIGHT, 1, flightLight.value.w));
    },
    dispose: spray.dispose,
  };
}
