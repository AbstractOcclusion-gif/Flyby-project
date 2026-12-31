// The contrail of the aircraft in the air of an airliner's cruise, cold enough for its exhaust to freeze: a ribbon along the
// way it flew, turned to the eye. Drawn with the aircraft, over the clouds, since it lies above them.
import * as T from 'three';

const POINTS = 1100,
  STEP = 16, // m flown from one to the next
  COLD = [7600, 8600], // m, between which it sets in: near -40 °C, by the Schmidt-Appleman criterion
  TAIL = 14, // m behind the middle of the aircraft
  WIDEN = 1.1, // m/s
  JUMP = 1100, // m in one frame: started elsewhere
  LIFE = [45, 68]; // s, between which it goes

export function createOwnContrail(scene) {
  const at = new Float32Array(POINTS * 2 * 3),
    along = new Float32Array(POINTS * 2 * 3),
    state = new Float32Array(POINTS * 2 * 4); // side, time it was left, strength, metres flown
  const geometry = new T.BufferGeometry();
  const attribute = (name, array, n) => {
    const a = new T.BufferAttribute(array, n).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const buffers = [attribute('position', at, 3), attribute('along', along, 3), attribute('state', state, 4)];
  const index = [];
  for (let i = 0; i < POINTS - 1; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
  geometry.setIndex(index);
  const uniforms = {now: {value: 0}, light: {value: new T.Color()}};
  const material = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
    attribute vec3 along;attribute vec4 state;
    uniform float now;
    varying vec4 seen;varying float clear_;
    void main(){
      float age=max(0.,now-state.y),half_=2.6+age*${WIDEN.toFixed(2)};
      vec3 p=position-vec3(0.,min(90.,age*1.6),0.);
      vec3 across=normalize(cross(along,cameraPosition-p)+vec3(1e-5));
      seen=vec4(state.x,age,state.z,state.w);
      // Seen along its length, or from inside, a ribbon has no width to show.
      float away=distance(p,cameraPosition);
      clear_=smoothstep(.004,.05,length(cross(along,(cameraPosition-p)/max(away,.01))))*smoothstep(4.,16.,away);
      gl_Position=projectionMatrix*viewMatrix*vec4(p+across*state.x*half_*1.6,1.);
    }`,
    fragmentShader: `
    uniform vec3 light;
    varying vec4 seen;varying float clear_;
    float wave(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
      return mix(fract(sin(i*12.9898)*43758.5453),fract(sin((i+1.)*12.9898)*43758.5453),f);}
    void main(){
      float u=seen.x*1.6,age=seen.y,young=1.-smoothstep(9.,34.,age);
      // Two strands, which wave towards each other until they join, then lumps.
      float sway=.24*sin(seen.w*.0105)*smoothstep(4.,26.,age);
      float gap=.62-.2*smoothstep(0.,30.,age)+sway;
      float strands=exp(-pow((abs(u)-gap)*3.6,2.));
      float lumps=.45+.75*wave(seen.w*.012+u*.7)*(.6+.8*wave(seen.w*.041-u*1.9));
      float body=mix(exp(-u*u*2.2)*lumps,strands,young);
      float a=clear_*body*seen.z*smoothstep(.0,.14,age)*(1.-smoothstep(${LIFE.map((x) => x.toFixed(1)).join(',')},age))*mix(.36,.85,young);
      if(a<.004)discard;
      gl_FragColor=vec4(light,min(1.,a));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  const last = new T.Vector3(),
    tail = new T.Vector3(),
    way = new T.Vector3();
  let count = 0,
    flown = 0;
  function write(i, p, strength) {
    for (let s = 0; s < 2; s++) {
      const k = 2 * i + s;
      p.toArray(at, 3 * k);
      way.toArray(along, 3 * k);
      state.set([s ? 1 : -1, uniforms.now.value, strength, flown], 4 * k);
    }
  }
  function shift() {
    at.copyWithin(6, 0, (POINTS - 1) * 6);
    along.copyWithin(6, 0, (POINTS - 1) * 6);
    state.copyWithin(8, 0, (POINTS - 1) * 8);
    count = Math.min(count + 1, POINTS);
  }
  return {
    // p, vel: of the aircraft. on: whether its engine burns fuel. light: colour of a cloud's lit side.
    update(dt, p, vel, on, light) {
      const strength = on ? T.MathUtils.smoothstep(p.y, ...COLD) : 0;
      if (count && last.distanceTo(p) > JUMP) count = 0; // started elsewhere
      if (!strength && !count) {
        mesh.visible = false;
        return;
      }
      uniforms.now.value += dt;
      uniforms.light.value.copy(light);
      way.copy(vel);
      if (way.lengthSq() < 1) way.set(0, 0, 1);
      way.normalize();
      tail.copy(p).addScaledVector(way, -TAIL);
      if (!count) {
        shift();
        write(0, tail, strength);
        shift();
        last.copy(tail);
      }
      const moved = last.distanceTo(tail);
      write(0, tail, strength); // the newest one follows the aircraft
      if (moved > STEP) {
        flown += moved;
        write(0, tail, strength);
        shift();
        last.copy(tail);
      }
      // The oldest are gone.
      while (count > 1 && uniforms.now.value - state[8 * (count - 1) + 1] > LIFE[1]) count--;
      if (count < 3 && !strength) count = 0;
      geometry.setDrawRange(0, 6 * Math.max(0, count - 1));
      for (const b of buffers) b.needsUpdate = true;
      mesh.visible = count > 1;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
