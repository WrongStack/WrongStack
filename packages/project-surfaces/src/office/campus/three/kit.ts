/**
 * Small building blocks shared by the campus modules: shadow-aware mesh helpers, a material
 * palette, and the furniture every room reuses (desks, chairs, plants, benches).
 */

import * as THREE from 'three';
import type { WorkstationDisplay, WorkstationMode } from '../campus-workstation';
import {
  masonryTexture,
  shadeTexture,
  whiteboardTexture,
  woodTexture,
  workstationTexture,
} from './textures';

export interface Palette {
  concrete: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  masonry: THREE.MeshStandardMaterial;
  roofing: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  doorGlass: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  fabric: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
  pot: THREE.MeshStandardMaterial;
  soil: THREE.MeshStandardMaterial;
  lampGlow: THREE.MeshStandardMaterial;
  board: THREE.MeshStandardMaterial;
  shade: THREE.MeshBasicMaterial;
  screens: Record<WorkstationDisplay, THREE.CanvasTexture>;
}

export function createPalette(): Palette {
  const standard = (params: THREE.MeshStandardMaterialParameters) =>
    new THREE.MeshStandardMaterial(params);
  return {
    concrete: standard({ color: '#c9c4bb', roughness: 0.92 }),
    wall: standard({ color: '#e3dacf', roughness: 0.88 }),
    masonry: standard({ map: masonryTexture(), roughness: 0.96 }),
    roofing: standard({ color: '#465969', roughness: 0.64, metalness: 0.18 }),
    trim: standard({ color: '#203446', roughness: 0.52, metalness: 0.24 }),
    glass: standard({
      color: '#83cdea',
      roughness: 0.16,
      metalness: 0.08,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
    doorGlass: standard({
      color: '#d8e9f2',
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
    wood: standard({ map: woodTexture(), roughness: 0.7 }),
    metal: standard({ color: '#b4b8bd', roughness: 0.35, metalness: 0.8 }),
    darkMetal: standard({ color: '#2b2f35', roughness: 0.45, metalness: 0.6 }),
    fabric: standard({ color: '#346172', roughness: 0.95 }),
    white: standard({ color: '#f4f3ef', roughness: 0.6 }),
    leaf: standard({ color: '#3f7a35', roughness: 0.8, flatShading: true }),
    pot: standard({ color: '#b2633f', roughness: 0.85 }),
    soil: standard({ color: '#4a3524', roughness: 1 }),
    lampGlow: standard({ color: '#fff4d6', emissive: '#ffd27a', emissiveIntensity: 0 }),
    board: standard({ map: whiteboardTexture(), roughness: 0.35 }),
    shade: new THREE.MeshBasicMaterial({
      map: shadeTexture(),
      transparent: true,
      depthWrite: false,
    }),
    screens: {
      waiting: workstationTexture('waiting'),
      reading: workstationTexture('reading'),
      editing: workstationTexture('editing'),
      terminal: workstationTexture('terminal'),
      warning: workstationTexture('warning'),
    },
  };
}

export function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  { cast = true, receive = true }: { cast?: boolean; receive?: boolean } = {},
): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

/** A box resting on y = `base` (its bottom face), centred on x/z. */
export function box(
  material: THREE.Material,
  w: number,
  h: number,
  d: number,
  x = 0,
  base = 0,
  z = 0,
  options?: { cast?: boolean; receive?: boolean },
): THREE.Mesh {
  return mesh(new THREE.BoxGeometry(w, h, d), material, x, base + h / 2, z, options);
}

export function cylinder(
  material: THREE.Material,
  radiusTop: number,
  radiusBottom: number,
  h: number,
  x = 0,
  base = 0,
  z = 0,
  segments = 16,
): THREE.Mesh {
  return mesh(
    new THREE.CylinderGeometry(radiusTop, radiusBottom, h, segments),
    material,
    x,
    base + h / 2,
    z,
  );
}

/**
 * Freezes a static subtree: no per-frame matrix work. Parts marked `userData.dynamic`
 * (sliding door leaves) keep updating.
 */
export function freeze(object: THREE.Object3D): void {
  object.updateMatrixWorld(true);
  const visit = (node: THREE.Object3D) => {
    if (node.userData.dynamic) return;
    node.matrixAutoUpdate = false;
    for (const child of node.children) visit(child);
  };
  visit(object);
}

export interface DeskHandles {
  group: THREE.Group;
  screen: THREE.MeshStandardMaterial;
  lamp: THREE.MeshStandardMaterial;
  mode: WorkstationMode;
}

/** Batch rigid furniture per room. Screens and lamps retain their per-seat materials. */
export function batchDeskBoxes(parent: THREE.Group, desks: DeskHandles[]): void {
  const batches = new Map<string, THREE.Mesh<THREE.BoxGeometry, THREE.Material>[]>();
  for (const desk of desks) {
    desk.group.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !(child.geometry instanceof THREE.BoxGeometry)) return;
      const key = `${child.material.uuid}:${child.castShadow}:${child.receiveShadow}`;
      const batch = batches.get(key) ?? [];
      batch.push(child);
      batches.set(key, batch);
    });
  }
  parent.updateWorldMatrix(true, true);
  const inverse = parent.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4();
  const dimensions = new THREE.Vector3();
  for (const boxes of batches.values()) {
    const first = boxes[0];
    if (!first || boxes.length < 2) continue;
    const batch = new THREE.InstancedMesh(new THREE.BoxGeometry(), first.material, boxes.length);
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    boxes.forEach((part, i) => {
      const { width, height, depth } = part.geometry.parameters;
      matrix
        .multiplyMatrices(inverse, part.matrixWorld)
        .scale(dimensions.set(width, height, depth));
      batch.setMatrixAt(i, matrix);
      part.removeFromParent();
      part.geometry.dispose();
    });
    parent.add(batch);
  }
}

/**
 * A desk with monitor, keyboard and chair. The group's origin is the seat; the desk stands
 * in front of it along the group's +z axis, so rotating the group by the seat's heading
 * turns the whole workstation.
 */
export function workstation(palette: Palette, index: number): DeskHandles {
  const group = new THREE.Group();
  const shade = mesh(new THREE.PlaneGeometry(2.85, 2.8), palette.shade, 0, 0.012, 0.4, {
    cast: false,
    receive: false,
  });
  shade.rotation.x = -Math.PI / 2;
  group.add(shade);
  const top = box(palette.wood, 1.6, 0.05, 0.8, 0, 0.72, 0.75);
  group.add(top);
  for (const [lx, lz] of [
    [-0.74, 0.42],
    [0.74, 0.42],
    [-0.74, 1.08],
    [0.74, 1.08],
  ] as const) {
    group.add(box(palette.darkMetal, 0.05, 0.72, 0.05, lx, 0, lz, { cast: false }));
  }
  const screen = new THREE.MeshStandardMaterial({
    color: '#0b0f14',
    emissive: '#ffffff',
    emissiveMap: palette.screens.waiting,
    emissiveIntensity: 0,
    roughness: 0.3,
  });
  group.add(box(palette.darkMetal, 0.08, 0.28, 0.08, 0, 0.77, 0.98, { cast: false }));
  group.add(box(palette.darkMetal, 0.92, 0.53, 0.05, 0, 1.0, 1.0));
  const panel = mesh(new THREE.PlaneGeometry(0.87, 0.48), screen, 0, 1.265, 0.971, {
    cast: false,
    receive: false,
  });
  panel.rotation.y = Math.PI;
  group.add(panel);
  group.add(box(palette.darkMetal, 0.46, 0.02, 0.15, 0, 0.77, 0.62, { cast: false }));
  for (let i = 0; i < 4; i++)
    group.add(box(palette.fabric, 0.41, 0.006, 0.021, 0, 0.79, 0.57 + i * 0.032, { cast: false }));
  group.add(box(palette.darkMetal, 0.31, 0.025, 0.19, 0, 0.77, 0.97, { cast: false }));
  group.add(box(palette.darkMetal, 0.17, 0.012, 0.2, 0.37, 0.77, 0.59, { cast: false }));
  group.add(box(palette.trim, 0.07, 0.029, 0.11, 0.37, 0.78, 0.6, { cast: false }));
  if (index % 2 === 0) {
    const notebook = box(palette.fabric, 0.19, 0.03, 0.25, -0.54, 0.77, 0.66, { cast: false });
    notebook.rotation.y = -0.13;
    group.add(notebook);
  } else {
    group.add(cylinder(palette.white, 0.041, 0.034, 0.09, -0.46, 0.77, 0.97, 9));
  }
  // Desk lamp: glows at night.
  const lamp = palette.lampGlow.clone();
  group.add(cylinder(palette.darkMetal, 0.015, 0.015, 0.4, 0.62, 0.77, 0.95, 6));
  group.add(box(palette.darkMetal, 0.18, 0.025, 0.16, 0.62, 0.77, 0.95, { cast: false }));
  group.add(box(palette.darkMetal, 0.03, 0.03, 0.16, 0.62, 1.15, 0.89, { cast: false }));
  group.add(mesh(new THREE.ConeGeometry(0.105, 0.12, 12), lamp, 0.62, 1.13, 0.81, { cast: false }));
  // Chair at the origin.
  group.add(chair(palette));
  return { group, screen, lamp, mode: 'off' };
}

export function chair(palette: Palette): THREE.Group {
  const group = new THREE.Group();
  group.add(box(palette.fabric, 0.5, 0.08, 0.5, 0, 0.44, 0));
  group.add(box(palette.fabric, 0.5, 0.55, 0.07, 0, 0.5, -0.24));
  group.add(cylinder(palette.darkMetal, 0.03, 0.03, 0.42, 0, 0.02, 0, 8));
  group.add(cylinder(palette.darkMetal, 0.26, 0.26, 0.03, 0, 0, 0, 10));
  return group;
}

export function pottedPlant(palette: Palette, x: number, z: number, scale = 1): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, 0.15, z);
  group.scale.setScalar(scale);
  group.add(cylinder(palette.pot, 0.24, 0.18, 0.42, 0, 0, 0, 12));
  group.add(cylinder(palette.soil, 0.22, 0.22, 0.02, 0, 0.4, 0, 12));
  for (const [dx, dy, dz, r] of [
    [0, 0.85, 0, 0.36],
    [0.16, 0.7, 0.08, 0.24],
    [-0.14, 0.75, -0.1, 0.26],
  ] as const) {
    group.add(mesh(new THREE.IcosahedronGeometry(r, 1), palette.leaf, dx, dy, dz));
  }
  return group;
}

export function bench(palette: Palette, x: number, z: number, facing: number): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = facing;
  for (const dz of [-0.12, 0.06]) group.add(box(palette.wood, 1.7, 0.05, 0.16, 0, 0.44, dz));
  group.add(box(palette.wood, 1.7, 0.16, 0.05, 0, 0.62, -0.24));
  group.add(box(palette.wood, 1.7, 0.12, 0.05, 0, 0.82, -0.25));
  for (const lx of [-0.75, 0.75]) {
    group.add(box(palette.darkMetal, 0.06, 0.44, 0.42, lx, 0, -0.04, { cast: false }));
    group.add(box(palette.darkMetal, 0.06, 0.5, 0.05, lx, 0.44, -0.25, { cast: false }));
  }
  return group;
}
