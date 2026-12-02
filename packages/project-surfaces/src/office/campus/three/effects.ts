/**
 * Per-frame effects and housekeeping for the campus scene: the fountain spray, coffee steam,
 * sliding doors, picking helpers and disposal. Split out of the scene controller to keep it
 * readable.
 */

import * as THREE from 'three';
import type { Walker } from '../campus-crowd';
import type { CampusActivity } from '../campus-model';
import type { NavGrid } from '../campus-nav';
import type { Palette } from './kit';
import { type KitchenHandles, type SlidingDoor, setDoorOpen } from './rooms';
import type { WorldHandles } from './world';

/** Distance at which a sliding door senses someone coming. */
const DOOR_SENSOR_RANGE = 3.2;

/** Slides doors apart for anyone within sensor range and closes them behind. */
export function animateDoors(
  doors: SlidingDoor[],
  walkers: Walker[],
  dt: number,
  reduced: boolean,
): void {
  for (const door of doors) {
    let near = false;
    for (const walker of walkers) {
      if (Math.hypot(walker.x - door.center.x, walker.z - door.center.z) < DOOR_SENSOR_RANGE) {
        near = true;
        break;
      }
    }
    const target = near ? 1 : 0;
    const open = reduced ? target : approach(door.open, target, dt * (near ? 2.6 : 1.2));
    if (open !== door.open) setDoorOpen(door, open);
  }
}

export function animateSpray(world: WorldHandles, dt: number, reduced: boolean): void {
  const attribute = world.spray.geometry.getAttribute('position') as THREE.BufferAttribute;
  const positions = attribute.array as Float32Array;
  const velocities = world.sprayVelocities;
  const top = world.fountainTop;
  world.spray.visible = !reduced;
  if (reduced) return;
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1] ?? 0;
    if (y < 0.55 || (velocities[i] === 0 && velocities[i + 2] === 0)) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.35 + Math.random() * 0.35;
      positions[i] = top.x;
      positions[i + 1] = top.y;
      positions[i + 2] = top.z;
      velocities[i] = Math.cos(angle) * speed;
      velocities[i + 1] = 2.4 + Math.random() * 0.9;
      velocities[i + 2] = Math.sin(angle) * speed;
    }
    velocities[i + 1] = (velocities[i + 1] ?? 0) - 9.8 * dt * 0.55;
    positions[i] = (positions[i] ?? 0) + (velocities[i] ?? 0) * dt;
    positions[i + 1] = y + (velocities[i + 1] ?? 0) * dt;
    positions[i + 2] = (positions[i + 2] ?? 0) + (velocities[i + 2] ?? 0) * dt;
  }
  attribute.needsUpdate = true;
}

export function animateSteam(
  steam: THREE.Points,
  kitchen: KitchenHandles,
  time: number,
  reduced: boolean,
): void {
  const attribute = steam.geometry.getAttribute('position') as THREE.BufferAttribute;
  const positions = attribute.array as Float32Array;
  steam.visible = !reduced;
  if (reduced) return;
  const origin = kitchen.steamOrigin;
  const count = positions.length / 3;
  for (let i = 0; i < count; i += 1) {
    const life = (time * 0.35 + i / count) % 1;
    positions[i * 3] = origin.x + Math.sin(time * 1.3 + i) * 0.05 * life;
    positions[i * 3 + 1] = origin.y + life * 0.7;
    positions[i * 3 + 2] = origin.z + Math.cos(time * 1.1 + i * 2) * 0.05 * life;
  }
  attribute.needsUpdate = true;
}

export function approach(value: number, target: number, step: number): number {
  return Math.abs(target - value) <= step ? target : value + Math.sign(target - value) * step;
}

export function ownerName(object: THREE.Object3D, prefix: string): string | undefined {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (node.name.startsWith(prefix)) return node.name.slice(prefix.length);
  }
  return undefined;
}

export function isDescendant(object: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent)
    if (node === ancestor) return true;
  return false;
}

export function paletteMaterials(palette: Palette): Array<THREE.Material | THREE.Texture> {
  return Object.values(palette).filter(
    (value): value is THREE.Material | THREE.Texture =>
      value instanceof THREE.Material || value instanceof THREE.Texture,
  );
}

/** Frees every geometry, material and texture under `root`, except those in `keep`. */
export function disposeTree(
  root: THREE.Object3D,
  keep: Set<THREE.Material | THREE.Texture> = new Set(),
): void {
  root.traverse((child) => {
    const node = child as THREE.Mesh;
    node.geometry?.dispose();
    const materials = Array.isArray(node.material)
      ? node.material
      : node.material
        ? [node.material]
        : [];
    for (const material of materials) {
      if (keep.has(material)) continue;
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture && !keep.has(value)) value.dispose();
      }
      material.dispose();
    }
  });
}

/**
 * Keeps each DOM label over its anchor: hidden off screen or too far away, fading out with
 * distance, nearer labels on top. Rack labels crowd each other from afar, so they only show
 * once the camera is close.
 */
export function placeLabels(
  labels: Map<string, HTMLElement>,
  camera: THREE.Camera,
  container: HTMLElement,
  anchorFor: (id: string) => THREE.Vector3 | undefined,
): void {
  if (labels.size === 0) return;
  const width = container.clientWidth;
  const height = container.clientHeight;
  for (const [id, element] of labels) {
    const anchor = anchorFor(id);
    if (!anchor) {
      element.style.visibility = 'hidden';
      continue;
    }
    const distance = anchor.distanceTo(camera.position);
    anchor.project(camera);
    const onScreen = anchor.z < 1 && Math.abs(anchor.x) < 1.1 && Math.abs(anchor.y) < 1.1;
    const far = id.startsWith('agent:') ? 135 : 62;
    if (!onScreen || distance > far) {
      element.style.visibility = 'hidden';
      continue;
    }
    const x = (anchor.x * 0.5 + 0.5) * width;
    const y = (-anchor.y * 0.5 + 0.5) * height;
    element.style.visibility = 'visible';
    element.style.opacity = String(Math.min(1, (far - distance) / 25));
    element.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    element.style.zIndex = String(10_000 - Math.round(distance * 10));
  }
}

/** Above every roof (parapets top out at 3.4 m) and almost every tree crown. */
const LETTER_CRUISE = 8;

/**
 * The flight line for a letter: straight up from the sender, across at cruising height, down
 * in front of the post office and in under its canopy to the slot; then out the same way, up,
 * across and straight down to the recipient. Rooms are roofless, so vertical legs never meet
 * a wall.
 */
export function letterRoute(
  slot: THREE.Vector3,
  from: THREE.Vector3 | undefined,
  to: THREE.Vector3 | undefined,
): THREE.Vector3[] {
  const porch = new THREE.Vector3(slot.x, 2.2, slot.z + 2.6);
  const overPorch = new THREE.Vector3(slot.x, LETTER_CRUISE, slot.z + 4);
  const points: THREE.Vector3[] = [];
  if (from) {
    points.push(new THREE.Vector3(from.x, from.y + 1.4, from.z));
    points.push(new THREE.Vector3(from.x, LETTER_CRUISE, from.z));
  } else {
    points.push(overPorch.clone().add(new THREE.Vector3(0, 4, 6)));
  }
  points.push(overPorch.clone(), porch.clone(), slot.clone());
  if (to) {
    points.push(porch.clone(), overPorch.clone());
    points.push(new THREE.Vector3(to.x, LETTER_CRUISE, to.z));
    points.push(new THREE.Vector3(to.x, to.y + 1.4, to.z));
  }
  return points;
}

/** How a monitor looks for its owner's state; an empty desk's screen is dark. */
export const SCREEN_LOOK: Record<CampusActivity, { color: string; intensity: number }> = {
  working: { color: '#cfe8ff', intensity: 1.05 },
  blocked: { color: '#ff7b7b', intensity: 0.95 },
  break: { color: '#6f7f91', intensity: 0.22 },
  away: { color: '#000000', intensity: 0.02 },
};

/** Cells around everyone standing still near `walker`, to route around them once. */
export function standingCells(walkers: Walker[], walker: Walker, nav: NavGrid): Set<number> {
  const cells = new Set<number>();
  for (const other of walkers) {
    if (other === walker || other.path.length > 0) continue;
    if (Math.hypot(other.x - walker.x, other.z - walker.z) > 8) continue;
    const reach = other.radius + walker.radius + 0.1;
    for (let dz = -reach; dz <= reach; dz += nav.cell / 2) {
      for (let dx = -reach; dx <= reach; dx += nav.cell / 2) {
        if (Math.hypot(dx, dz) > reach) continue;
        const index = nav.indexAt(other.x + dx, other.z + dz);
        if (index >= 0) cells.add(index);
      }
    }
  }
  return cells;
}
