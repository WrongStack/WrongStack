import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  InstancedMesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Points,
  Texture,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { layoutBuildings } from '../src/office/campus/campus-layout';
import { animateSpray, disposeTree, placeLabels } from '../src/office/campus/three/effects';
import { batchDeskBoxes, box, type DeskHandles } from '../src/office/campus/three/kit';
import { CAMERA_FOV, officeShot } from '../src/office/campus/three/tour';
import type { WorldHandles } from '../src/office/campus/three/world';

describe('campus rendering', () => {
  it('releases shared materials and textures once and keeps the palette across room rebuilds', () => {
    const room = new Group();
    const texture = new Texture();
    const sign = new MeshStandardMaterial({ map: texture, emissiveMap: texture });
    const trim = new MeshStandardMaterial();
    room.add(box(sign, 1, 1, 1), box(sign, 1, 1, 1), box(trim, 1, 1, 1));
    const freed: string[] = [];
    for (const resource of [sign, texture, trim])
      resource.addEventListener('dispose', () => {
        freed.push(resource.uuid);
      });
    disposeTree(room, new Set([trim]));
    expect(freed).toEqual([texture.uuid, sign.uuid]);
  });

  it.each([0.45, 1, 2.4])(
    'frames a deep office beside the details panel at aspect %s',
    (aspect) => {
      const offices = layoutBuildings([
        { id: 'A', deskCount: 2 },
        { id: 'B', deskCount: 32 },
      ]);
      for (const room of offices) {
        const shot = officeShot(room, aspect);
        const camera = new PerspectiveCamera(CAMERA_FOV, aspect, 0.5, 6000);
        camera.position.set(...shot.position);
        camera.lookAt(...shot.target);
        camera.updateMatrixWorld();
        for (const seat of room.desks) {
          const centre = new Vector3(seat.x, 1.4, seat.z).project(camera);
          expect(Math.max(Math.abs(centre.x), Math.abs(centre.y))).toBeLessThan(0.94);
        }
      }
    },
  );

  it('keeps the selected label and rejects overlaps, offscreen chips and hidden targets', () => {
    const camera = new PerspectiveCamera(50, 1, 0.5, 1000);
    const chip = () => ({ offsetWidth: 100, offsetHeight: 20, style: {} }) as HTMLElement;
    const labels = new Map(
      ['near', 'selected', 'edge', 'other', 'behind', 'absent'].map((id) => [id, chip()]),
    );
    const anchors = new Map([
      ['near', new Vector3(0, 0, -8)],
      ['selected', new Vector3(0, 0, -10)],
      ['edge', new Vector3(4.5, 0, -10)],
      ['other', new Vector3(0, 2, -10)],
      ['behind', new Vector3(0, 0, 10)],
    ]);
    placeLabels(
      labels,
      camera,
      { clientWidth: 500, clientHeight: 500 } as HTMLElement,
      (id) => anchors.get(id)?.clone(),
      'selected',
    );
    expect(
      [...labels].filter(([, el]) => el.style.visibility === 'visible').map(([id]) => id),
    ).toEqual(['selected', 'other']);
  });

  it('restarts each fountain drop above the spout and hides spray for reduced motion', () => {
    const position = new BufferAttribute(new Float32Array(3), 3);
    const world = {
      spray: new Points(new BufferGeometry().setAttribute('position', position)),
      sprayVelocities: new Float32Array(3),
      fountainTop: new Vector3(9, 2.15, 22),
    } as WorldHandles;
    animateSpray(world, 1 / 60, false);
    expect(position.getY(0)).toBeGreaterThan(2.15);
    animateSpray(world, 1 / 60, true);
    expect(world.spray.visible).toBe(false);
  });

  it('batches desk parts without moving the furniture or combining independent screens', () => {
    const parent = new Group();
    parent.position.set(12, 0, -15);
    const wood = new MeshStandardMaterial();
    const desks: DeskHandles[] = [0, 1, 2].map((index) => {
      const group = new Group();
      group.position.set(index * 3, 0.15, 4);
      group.rotation.y = Math.PI;
      const screen = new MeshStandardMaterial();
      group.add(box(wood, 1.6, 0.05, 0.8, 0, 0.72, 0.75), box(screen, 0.7, 0.42, 0.04, 0, 1, 1));
      parent.add(group);
      return { group, screen, lamp: new MeshStandardMaterial(), mode: 'off' };
    });
    parent.updateMatrixWorld();
    const before = new Box3().setFromObject(parent);
    batchDeskBoxes(parent, desks);
    const after = new Box3().setFromObject(parent);
    expect(before.min.distanceTo(after.min)).toBeLessThan(1e-5);
    expect(before.max.distanceTo(after.max)).toBeLessThan(1e-5);
    expect(parent.children.filter((child) => child instanceof InstancedMesh)).toHaveLength(1);
    for (const desk of desks) expect(desk.group.children).toHaveLength(1);
  });
});
