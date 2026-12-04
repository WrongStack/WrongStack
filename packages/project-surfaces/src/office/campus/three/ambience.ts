/** Birds above the garden and a few fireflies visible after dusk. */

import * as THREE from 'three';
import {
  type BirdPose,
  birdPose,
  fireflyPosition,
  fireflySeeds,
  type Vec3,
} from '../campus-ambience';

export interface Ambience {
  group: THREE.Group;
  /** `night` is 0 (day) … 1 (night); reduced motion stills everything that moves. */
  update(time: number, night: number, reduced: boolean): void;
}

const FIREFLY_COUNT = 36;
const BIRD_COUNT = 5;

/** A shallow chevron: two wing triangles meeting at the body. */
function birdGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-1.05, 0, 0.12, 0, 0, -0.42, 0, 0, 0.26, 0, 0, 0.26, 0, 0, -0.42, 1.05, 0, 0.12],
      3,
    ),
  );
  geometry.computeVertexNormals();
  return geometry;
}

export function createAmbience(): Ambience {
  const group = new THREE.Group();
  group.name = 'ambience';

  // ── Fireflies: warm points that drift over the garden and bloom after dark ──
  const seeds = fireflySeeds(FIREFLY_COUNT);
  const positions = new Float32Array(FIREFLY_COUNT * 3);
  const fireflyGeometry = new THREE.BufferGeometry();
  fireflyGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const fireflyMaterial = new THREE.PointsMaterial({
    color: new THREE.Color('#ffd98a').multiplyScalar(1.8),
    size: 0.075,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const fireflies = new THREE.Points(fireflyGeometry, fireflyMaterial);
  fireflies.frustumCulled = false;
  group.add(fireflies);

  // ── Birds: dark chevrons on a loose circuit, gone once the lamps come on ──
  const birds = new THREE.InstancedMesh(
    birdGeometry(),
    new THREE.MeshStandardMaterial({
      color: '#232a31',
      roughness: 0.9,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
    BIRD_COUNT,
  );
  birds.frustumCulled = false;
  group.add(birds);

  // Scratch objects: the update loop must not allocate.
  const birdScratch: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0 };
  const flyScratch: Vec3 = { x: 0, y: 0, z: 0 };
  const dummy = new THREE.Object3D();
  const positionAttribute = fireflyGeometry.getAttribute('position') as THREE.BufferAttribute;

  return {
    group,
    update(time, night, reduced) {
      // Fireflies and birds are motion effects: stillness means they stay put or stay away.
      const firefliesOn = !reduced && night > 0.15;
      fireflies.visible = firefliesOn;
      if (firefliesOn) {
        for (let index = 0; index < FIREFLY_COUNT; index += 1) {
          const seed = seeds[index];
          if (!seed) continue;
          fireflyPosition(seed, time, flyScratch);
          positionAttribute.setXYZ(index, flyScratch.x, flyScratch.y, flyScratch.z);
        }
        positionAttribute.needsUpdate = true;
        fireflyMaterial.opacity =
          Math.min(0.35, (night - 0.15) * 0.8) * (0.78 + Math.sin(time * 2.3) * 0.12);
      }

      const birdsOn = !reduced && night < 0.55;
      birds.visible = birdsOn;
      if (birdsOn) {
        for (let index = 0; index < BIRD_COUNT; index += 1) {
          birdPose(index, BIRD_COUNT, time, birdScratch);
          dummy.position.set(birdScratch.x, birdScratch.y, birdScratch.z);
          dummy.rotation.set(0, birdScratch.yaw, birdScratch.bank);
          dummy.scale.setScalar(index % 2 === 0 ? 1.05 : 0.85);
          dummy.updateMatrix();
          birds.setMatrixAt(index, dummy.matrix);
        }
        birds.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
