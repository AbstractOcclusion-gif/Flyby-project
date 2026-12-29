import * as T from 'three';
import pack from './assets/networks.json' with {type: 'json'};
import {createBridges, tautProfile} from './bridges.js';
import {gradeRoads} from './road-grade.js';
import {createWalls} from './walls.js';
import {PAINT, LEVEL, LUMA, float, roadSurfaceGLSL} from './road-surface.js';
import {GROUND_LAYER} from './ground-detail.js';
import {place} from './place.js';
import {createPowerLines} from './power-lines.js';
import {loadRivers} from './rivers.js';
import {loadPacked} from './coast.js';
import {configureTexture} from '../../src/core/data-texture.js';
import {createCascades, findFalls} from './cascades.js';
import {createRiverRocks} from './river-rocks.js';
import {createRiverSurface} from './river-surface.js';
import {carveStreams, createStreamBeds, runDown} from './stream-beds.js';
import {createSiteView, levelled} from './site-view.js';
import {createSampler, FIELD, loadField, nearestGLSL} from './segment-field.js';

export {FIELD};
const NEAR = 1.5; // m, the cell of the ground drawn close to the camera
const VISIBLE = 0.003; // coverage below which the photo is left untouched
// surveySurface is the terrain shader's own hook, called with the lit
// photo albedo, the world position, the bay UV and metres per pixel. It
// needs groundNear and groundGrain declared first (ground-detail.js).
const names = {find: 'nearestRoad', segments: 'roadSegments', entries: 'roadKinds', table: 'roadKind'};
const glsl = (rivers) => `
${roadSurfaceGLSL}
${rivers ? rivers.glsl + rivers.surface : ''}
${nearestGLSL(names, pack.kinds.length, PAINT.dash[1])}
uniform float roadPaint;
vec3 surveySurface(vec3 albedo,vec2 p,vec2 uv,float footprint){
 ${rivers ? 'vec3 ground=albedo; // a road over a stream shows none of it\n albedo=riverSurface(albedo,p,uv,footprint);' : ''}
 vec3 kind;
 float edge,span,along;
 if(roadPaint<=0.||footprint>${float(PAINT.fade[1])})return albedo;
 if(!nearestRoad(p,uv,kind,edge,span,along))return albedo;
 float soft=max(footprint,${float(PAINT.softness)});
 float cover=clamp(.5-edge/soft,0.,1.)*min(1.,2.*kind.x/soft);
 cover*=roadPaint*(1.-smoothstep(${float(PAINT.fade[0])},${float(PAINT.fade[1])},footprint));
 if(cover<${float(VISIBLE)})return albedo;
 // Tree shadows and worn patches come from the photograph underneath.
 float shade=clamp(dot(${rivers ? 'ground' : 'albedo'},${LUMA})/${float(PAINT.photoGrey)},${float(PAINT.shade[0])},${float(PAINT.shade[1])});
 vec3 road=roadSurface(${rivers ? 'ground' : 'albedo'},span,kind,shade,soft,footprint,along);
 float near=groundNear(footprint);
 if(near>0.){
  // Loose surfaces take the texture's grain. Asphalt only shows its aggregate.
  vec3 grain;
  if(kind.z<.5&&kind.y>${float((LEVEL.gravel + LEVEL.asphalt) / 2)})
   grain=vec3(mix(1.,dot(groundGrain(${GROUND_LAYER.gravel},p,${float(PAINT.aggregate[0])}),${LUMA}),${float(PAINT.aggregate[1])}));
  else grain=mix(vec3(1.),groundGrain(kind.z<.5&&kind.y<${float((LEVEL.dirt + LEVEL.gravel) / 2)}?${GROUND_LAYER.path}:${GROUND_LAYER.gravel},p,1.),${float(PAINT.grain)});
  road*=mix(vec3(1.),grain,near);
 }
 groundBump*=1.-cover;
 ${rivers ? 'fresh.x*=1.-cover;' : ''}
 return mix(albedo,road,cover);
}`;

async function loadSkin(url) {
  const skin = await new T.TextureLoader().loadAsync(url.href ?? url);
  return configureTexture(skin, {wrap: T.RepeatWrapping, filter: 'mipmap', colorSpace: T.SRGBColorSpace});
}

export const createRoadSampler = (bytes) => createSampler(bytes, pack.kinds);

export async function loadNetworks(site) {
  const [field, rivers, beds, skin] = await Promise.all([
    loadField(new URL('./assets/networks.gz', import.meta.url)),
    place.rivers && loadRivers(place, pack.water, site),
    place.beds && loadPacked(place.beds),
    place.rivers && loadSkin(new URL('./assets/river-rock.webp', import.meta.url)),
  ]);
  const sample = createRoadSampler(field.bytes);
  const paint = {value: 1};
  let wallsOn = true,
    rocksOn = true;
  return {
    sample,
    rivers,
    site,
    glsl: glsl(rivers),
    uniforms: {
      roadSegments: {value: field.segments},
      roadKinds: {value: field.entries},
      roadKind: {value: pack.kinds.map((k) => new T.Vector3(...k))},
      roadPaint: paint,
      ...rivers?.uniforms,
    },
    set enabled(on) {
      paint.value = on ? 1 : 0;
    },
    set walls(on) {
      wallsOn = on;
    },
    set rocks(on) {
      rocksOn = on;
    },
    // Called by the terrain once its world, fog and lighting exist.
    // near(x, z): height of the ground as it is drawn close to the camera.
    // surfaces: the uniform with the ripples (ground-materials.js).
    attach(scene, world, shared, lighting, buildings, near, surfaces) {
      gradeRoads(world, sample);
      site?.shape(world, levelled(site));
      let streams = [];
      if (beds) {
        const drawn = site?.streams.map((s) => ({...s, levels: runDown(s.points, (x, z) => world.heightAt(x, z, NEAR))}));
        const bed = createStreamBeds(beds, drawn),
          levelAt = carveStreams(world, bed, rivers.depthAt),
          falls = findFalls(bed.pieces);
        rivers.attach(world);
        const at = {};
        streams = [
          createRiverSurface({scene, pieces: bed.pieces, levelAt, canopy: world.canopy, rivers, surfaces, shared, lighting}),
          createRiverRocks({
            scene, rocks: pack.rocks, falls, levelAt, skin, shared, lighting,
            free: (x, z, size) => Math.min(world.roadGap(x, z), world.builtGap?.(x, z) ?? Infinity) > size,
          }),
          createCascades({
            scene, falls, levelAt, lighting,
            uniforms: {...shared, riverTime: rivers.uniforms.riverTime, groundSurfaces: surfaces},
            wet: (x, z) => rivers.sample(x, z, at) && at.level > 0 && world.roadGap(x, z) > 0,
          }),
        ];
      }
      const shore = {};
      const bridges = place.coast
          ? createBridges(pack.bridges, world, shared, lighting, buildings)
          : createBridges(pack.bridges, {heightAt: near}, shared, lighting, buildings, tautProfile, {
              bank: (x, z) => (rivers?.sample(x, z, shore) ? shore.distance - shore.half : Infinity),
            }),
        walls = createWalls(pack.walls, world, shared, lighting),
        power = pack.lines && createPowerLines(scene, pack.lines, world.heightAt, shared, lighting);
      scene.add(bridges.mesh, walls.mesh);
      const grounds = site && createSiteView({site, scene, height: near, shared, lighting, rivers, buildings});
      return {
        casters: grounds?.casters,
        update(camera, dt, options) {
          rivers?.update(dt);
          if (streams.length) streams[1].group.visible = streams[2].mesh.visible = rocksOn && rivers.enabled;
          for (const part of streams) part.update(camera);
          power?.update(camera, options);
          grounds?.update(camera);
          bridges.update(camera, paint.value > 0);
          walls.update(camera, wallsOn);
        },
        dispose() {
          bridges.dispose();
          walls.dispose();
          power?.dispose();
          grounds?.dispose();
          for (const part of streams) part.dispose();
          rivers?.dispose();
          field.dispose();
        },
      };
    },
  };
}
