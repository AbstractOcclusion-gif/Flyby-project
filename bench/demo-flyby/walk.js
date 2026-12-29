import * as T from 'three';
import {loadJolt} from './drive.js';
import {starts} from './drive-road.js';
import {createWalkPhysics} from './walk-physics.js';
import {createWalkSolids} from './walk-solids.js';
import {GROUND} from './walk-ground.js';
import {loadWalker} from './walk-avatar.js';
import {createGroundLight} from './ground-light.js';
import {makeContactShadow} from './landing.js';
import {createFollowCamera} from '../demo-traversal/camera.js';
import {createTouchControls} from '../kit/touch-controls.js';
import {TRAVERSAL_PLAYER as PLAYER} from '../kit/traversal-movement.js';
import {shortestTurn} from '../../src/character/angles.js';

// Collioure on foot (F01 to F03). The kit's character controller on ground tiles
// loaded around the walker, the traversal demo's follow camera, the kit's
// stick and a Jump button. main.js runs it through the same hooks as a drive.

// Where a walk can start, each on a mapped road and clear of buildings: the
// drive's own starts, and a hill road above the town (x, z in m, heading in rad).
export const WALK_STARTS = {
  harbour: starts.bay,
  houses: starts.lane,
  coast: starts.coast,
  hill: {x: -1362, z: 382, heading: Math.PI / 2},
};
// The traversal demo's view: angles in rad, arm and aim height in m, fov in degrees.
const VIEW = {yaw: 0, pitch: 0.38, distance: 4.2, height: 1.05, fov: 60};
const NEAR = 0.1; // m, the camera's near plane at walking distance
const MOVE = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [1, 0],
  ArrowLeft: [1, 0],
  KeyD: [-1, 0],
  ArrowRight: [-1, 0],
};
const RUN_KEYS = ['ShiftLeft', 'ShiftRight'],
  JUMP = 'Space';
// What the page says when the walker is put back (see walk-physics.js).
const BACK = {edge: 'Edge of the ground · back at the start', deep: 'Too deep · back on the shore'};
// The drawn meshes a walker collides with, triangle for triangle.
const SOLID_MESHES = ['Walls', 'Bridges', 'Landmarks'];
const SHADOW = [0, 0, 0]; // black: seen from so close, a tinted one glows on shaded asphalt
const UP = new T.Vector3(0, 1, 0);
const $ = (id) => document.getElementById(id);

export async function prepareWalk() {
  const [J, character] = await Promise.all([loadJolt(), loadWalker()]);
  return {J, character};
}
export function startWalk({J, character, scene, scenery, camera, leave, close, say, reset}) {
  const lifetime = new AbortController(),
    {signal} = lifetime;
  const soups = SOLID_MESHES.map((name) => scene.getObjectByName(name)?.geometry.attributes.position).filter(Boolean);
  const solids = createWalkSolids(scenery.buildings, soups, GROUND.cell * GROUND.cells);
  const body = createWalkPhysics(J, scenery.ground, WALK_STARTS.harbour, solids),
    {controller, previous} = body;
  const walker = new T.Group();
  walker.add(character.model);
  scene.add(walker);
  const light = createGroundLight(scene, walker),
    shadow = makeContactShadow(scene, scenery, SHADOW);
  const follow = createFollowCamera(camera, body.host, VIEW);
  let jumped = false; // since the last frame drawn
  const stopListening = controller.subscribe((event) => {
    if (event.type === 'character:jump') jumped = true;
    if (event.type === 'character:land') follow.land(event.speed);
  });
  const saved = {fov: camera.fov, near: camera.near, up: camera.up.clone()};
  camera.up.copy(UP);
  camera.near = NEAR;
  camera.updateProjectionMatrix();

  const keys = new Set(),
    move = new T.Vector2(),
    intent = {moveX: 0, moveZ: 0, run: false, jump: false};
  const press = (code) => keys.add(code),
    release = (code) => keys.delete(code),
    held = (code) => keys.has(code);
  // What the follow camera reads each frame.
  const followed = {position: null, heading: 0, speed: 0, runSpeed: PLAYER.runSpeed, action: 'free', grounded: false};
  const touch = createTouchControls({
    force: true,
    buttons: [{id: 'jump', label: 'Jump', code: JUMP}],
    onPress: press,
    onRelease: release,
  });
  // The kit appends its controls to the page: name this set, so the walk
  // can show it while the flight sticks stay hidden.
  document.body.lastElementChild.id = 'walkControls';
  const listen = (target, type, handler) => target.addEventListener(type, handler, {signal});
  listen(window, 'keydown', (e) => {
    if (e.target.matches?.('input,select') && e.code !== 'Escape') return;
    if (MOVE[e.code] || RUN_KEYS.includes(e.code) || e.code === JUMP) {
      e.preventDefault();
      press(e.code);
    } else if (!e.repeat && actions[e.code]) {
      e.preventDefault();
      actions[e.code]();
    }
  });
  listen(window, 'keyup', (e) => release(e.code));
  listen(window, 'blur', () => keys.clear());
  listen(document, 'visibilitychange', () => keys.clear());

  followed.position = walker.position;
  // What the body's animation reads each frame.
  const motion = {moving: false, speed: 0, grounded: false, jumped: false, preview: false, groundAt: body.groundAt};
  const avatar = {pos: walker.position, q: walker.quaternion, vel: new T.Vector3(), speed: 0, rpm: 0, buffet: 0};
  function draw() {
    const {position} = controller,
      {alpha} = body;
    walker.position.set(
      T.MathUtils.lerp(previous.x, position.x, alpha),
      T.MathUtils.lerp(previous.y, position.y, alpha),
      T.MathUtils.lerp(previous.z, position.z, alpha),
    );
    walker.quaternion.setFromAxisAngle(UP, previous.heading + shortestTurn(controller.heading - previous.heading) * alpha);
  }
  // Cuts the view to behind the walker, after they were moved.
  function behind() {
    follow.reset();
    follow.look(shortestTurn(controller.heading - follow.yaw), 0);
    reset();
  }
  // Puts the walker at a start, or back at the last one.
  function recover(start) {
    keys.clear();
    body.place(start);
    character.reset();
    behind();
    draw();
    close();
  }
  const actions = {KeyR: () => recover(), KeyF: leave, Escape: close};
  const click = (id, fn) => listen($(id), 'click', fn);
  click('roadFly', leave);
  click('recoverCar', () => recover());
  for (const [name, start] of Object.entries(WALK_STARTS)) click('walk-' + name, () => recover(start));
  document.body.classList.add('walking');
  recover();

  return {
    avatar,
    sound: 'foot',
    car: {
      get heading() {
        return controller.heading;
      },
    },
    swap() {},
    beginLook() {},
    endLook() {},
    orbit(dx, dy) {
      follow.look(dx, dy);
    },
    update(dt, hud, day) {
      move.set(touch.move.x, touch.move.y);
      for (const key of keys) {
        const axis = MOVE[key];
        if (axis) {
          move.x += axis[0];
          move.y += axis[1];
        }
      }
      if (move.lengthSq() > 1) move.normalize();
      // The stick and keys are relative to the view: ahead is the way it looks.
      const sin = Math.sin(follow.yaw),
        cos = Math.cos(follow.yaw);
      intent.moveX = sin * move.y + cos * move.x;
      intent.moveZ = cos * move.y - sin * move.x;
      intent.run = touch.running || RUN_KEYS.some(held);
      intent.jump = keys.has(JUMP);
      const back = body.step(dt, intent);
      if (back) {
        behind();
        say(BACK[back]);
      }
      draw();
      motion.moving = move.lengthSq() > 0;
      motion.speed = controller.speed;
      motion.grounded = controller.grounded;
      motion.jumped = jumped;
      jumped = false;
      character.update(dt, motion);
      light.update(walker.position, day);
      const {x, y, z} = walker.position;
      shadow.update(avatar, 'walker', y - scenery.clearance(x, z), false);
      avatar.speed = controller.speed;
      avatar.vel.copy(controller.velocity);
      followed.heading = controller.heading;
      followed.speed = controller.speed;
      followed.grounded = controller.grounded;
      follow.update(dt, followed);
    },
    dispose() {
      lifetime.abort();
      stopListening();
      touch.dispose();
      document.body.classList.remove('walking');
      scene.remove(walker);
      light.dispose();
      shadow.dispose();
      character.dispose();
      body.dispose();
      camera.fov = saved.fov;
      camera.near = saved.near;
      camera.up.copy(saved.up);
      camera.updateProjectionMatrix();
    },
  };
}
