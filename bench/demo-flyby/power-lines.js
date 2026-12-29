import * as T from 'three';
import {conductorSpans, latticeGeometry, supportFrames, WireBuilder, wireMaterial} from './power/conductors.js';

// High-voltage lines from BD TOPO, one surveyed pylon per support. The lattice
// and the cables are Universe's (power/conductors.js). Their shape, the sag and
// the number of cables are illustrative.
const SAG = 1.6, // % of a span, Universe's
  LATTICE = 13.4, // m, usual height in the survey. The others are scaled from it.
  REACH = 1250, // m, where the cables have faded as well
  STEP = 24, // m of travel between two selections
  FOOT = 0.5, // m of the legs below the ground
  WIRE_PIXELS = 1.45,
  RADIUS = {hv: 0.024, earth: 0.012}, // m
  STEEL = 0x889395,
  CABLE = new T.Color(0x8d959a);

export function createPowerLines(scene, lines, ground, uniforms, lighting) {
  const wires = new WireBuilder(),
    pylons = [];
  for (const line of lines) {
    supportFrames(line).forEach(({x, z, acrossX, acrossZ}, i) => {
      const scale = line.supports[i].heightM / LATTICE;
      const matrix = new T.Matrix4().makeRotationY(Math.atan2(acrossX, acrossZ) - Math.PI / 2);
      matrix.scale(new T.Vector3(scale, scale, scale)).setPosition(x, ground(x, z) - FOOT, z);
      pylons.push({x, z, matrix});
    });
    for (const {points, wire} of conductorSpans({...line, sagPercent: SAG}, ground))
      wires.polyline(points, RADIUS[wire], CABLE);
  }
  const steel = new T.ShaderMaterial({
    uniforms: {...uniforms, steel: {value: new T.Color(STEEL)}},
    vertexShader: `
varying vec3 site,slope;
void main(){
 site=(instanceMatrix*vec4(position,1.)).xyz;
 slope=mat3(instanceMatrix)*normal;
 gl_Position=projectionMatrix*viewMatrix*vec4(site,1.);
}`,
    fragmentShader: `
varying vec3 site,slope;
uniform vec3 steel;
${lighting}
void main(){
 gl_FragColor=vec4(illuminate(site,normalize(slope),steel,vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });
  const towers = new T.InstancedMesh(latticeGeometry(LATTICE), steel, pylons.length),
    cable = wireMaterial(WIRE_PIXELS, uniforms.flightLight),
    cables = new T.Mesh(wires.toGeometry(), cable);
  towers.name = 'Pylons';
  cables.name = 'High-voltage cables';
  towers.frustumCulled = false;
  cables.renderOrder = 10;
  cables.onBeforeRender = (renderer) => renderer.getDrawingBufferSize(cable.uniforms.uResolution.value);
  scene.add(towers, cables);
  const last = new T.Vector3(Infinity, 0, 0);
  return {
    update({position}, {powerPoles, overheadLines}) {
      if (last.distanceToSquared(position) > STEP ** 2) {
        last.copy(position);
        towers.count = 0;
        for (const {matrix} of pylons)
          if (Math.hypot(...[12, 13, 14].map((k, i) => matrix.elements[k] - position.getComponent(i))) < REACH)
            towers.setMatrixAt(towers.count++, matrix);
        towers.instanceMatrix.needsUpdate = true;
      }
      towers.visible = powerPoles && towers.count > 0;
      cables.visible = overheadLines && towers.count > 0;
    },
    dispose() {
      scene.remove(towers, cables);
      towers.geometry.dispose();
      towers.dispose();
      cables.geometry.dispose();
      steel.dispose();
      cable.dispose();
    },
  };
}
