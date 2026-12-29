import {Quaternion, PropertyBinding, Vector3} from 'three';
import {loadCharacter} from '../character/character.js';

// The walker's body: the kit's character loader (retargeted locomotion, gait
// blending, foot placement) with the private model where a build has it, and
// the kit's own bot everywhere else.

// Only the development server and the private offline build resolve this.
const PRIVATE_MODEL = '/flyby/cool_man.glb';
const hasPrivate = PRIVATE_MODEL.startsWith('data:') || !!import.meta.env?.DEV;

// The arm bones, from the shoulder out: [model, clip rig], each aimed at the next.
const ARM = [
  ['Arm', 'upper_arm'],
  ['ForeArm', 'forearm'],
  ['Hand', 'hand'],
];

// The clips are turned relative to a rest pose with the arms held out. This
// model rests with its arms down, so raise them to match before the retarget.
export function matchArmRest(source, target) {
  const bones = new Map();
  target.scene.traverse((node) => {
    if (node.isBone) bones.set(node.name.replace(/_\d+$/, ''), node);
  });
  const from = new Vector3(),
    now = new Vector3(),
    wanted = new Vector3(),
    parent = new Quaternion(),
    turn = new Quaternion();
  const direction = (a, b, out) => b.getWorldPosition(out).sub(a.getWorldPosition(from)).normalize();
  for (const [side, mark] of [
    ['Left', '.L'],
    ['Right', '.R'],
  ]) {
    const chain = ARM.map(([name, donor]) => {
      const bone = bones.get('mixamorig' + side + name),
        rest = source.scene.getObjectByName(PropertyBinding.sanitizeNodeName('DEF-' + donor + mark));
      if (!bone || !rest) throw Error('Missing arm joint ' + side + name);
      return [bone, rest];
    });
    for (let i = 1; i < chain.length; i++) {
      const [bone, rest] = chain[i - 1],
        [next, restNext] = chain[i];
      turn.setFromUnitVectors(direction(bone, next, now), direction(rest, restNext, wanted));
      // The turn is in the world: carry it into the bone's own parent.
      bone.parent.getWorldQuaternion(parent);
      bone.quaternion.premultiply(parent).premultiply(turn).premultiply(parent.invert());
      bone.updateWorldMatrix(false, true);
    }
  }
}

export async function loadWalker() {
  let character;
  if (hasPrivate)
    try {
      character = await loadCharacter({model: PRIVATE_MODEL, label: 'Cool Man', prepare: matchArmRest});
    } catch (error) {
      console.warn('Private walker unavailable', error.message);
    }
  character ??= await loadCharacter('bot');
  return {
    ...character,
    dispose() {
      const resources = new Set();
      character.model.traverse((node) => {
        if (!node.isMesh) return;
        resources.add(node.geometry);
        if (node.skeleton) resources.add(node.skeleton);
        for (const material of [].concat(node.material)) {
          resources.add(material);
          for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
        }
      });
      for (const resource of resources) resource.dispose();
    },
  };
}
