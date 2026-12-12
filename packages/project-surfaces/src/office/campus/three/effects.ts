/**
 * Per-frame effects and housekeeping for the campus scene: the fountain spray, coffee steam,
 * sliding doors, picking helpers and disposal. Split out of the scene controller to keep it
 * readable.
 */

import * as THREE from 'three';
import type { Walker } from '../campus-crowd';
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
    let y = positions[i + 1] ?? 0;
    if (y < 0.55 || (velocities[i] === 0 && velocities[i + 2] === 0)) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.86 + Math.random() * 0.28;
      positions[i] = top.x;
      y = top.y;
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

export interface CampusHighlight {
  group: THREE.Group;
  update(anchor: THREE.Vector3 | undefined): void;
}

/** A small, stationary outline shows the selected location. */
export function createHighlight(): CampusHighlight {
  const group = new THREE.Group();
  group.visible = false;
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: '#6fffea',
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.6, 40), ringMaterial);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  group.add(ring);
  return {
    group,
    update(anchor) {
      if (!anchor) {
        group.visible = false;
        return;
      }
      group.visible = true;
      group.position.copy(anchor);
    },
  };
}

export function isDescendant(object: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent)
    if (node === ancestor) return true;
  return false;
}

export function paletteMaterials(palette: Palette): Array<THREE.Material | THREE.Texture> {
  const materials = Object.values(palette).filter(
    (value): value is THREE.Material => value instanceof THREE.Material,
  );
  return [...materials, ...Object.values(palette.screens)];
}

/** Frees every geometry, material and texture under `root`, except those in `keep`. */
export function disposeTree(
  root: THREE.Object3D,
  keep: Set<THREE.Material | THREE.Texture> = new Set(),
): void {
  const disposed = new Set(keep);
  root.traverse((child) => {
    if (child instanceof THREE.InstancedMesh) child.dispose();
    const node = child as THREE.Mesh;
    node.geometry?.dispose();
    const materials = Array.isArray(node.material)
      ? node.material
      : node.material
        ? [node.material]
        : [];
    for (const material of materials) {
      if (disposed.has(material)) continue;
      disposed.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture && !disposed.has(value)) {
          disposed.add(value);
          value.dispose();
        }
      }
      material.dispose();
    }
  });
}

/**
 * Keeps each DOM label over its anchor: hidden off screen or too far away, fading out with
 * distance, selected first and nearer labels taking priority. Rack labels only show
 * once the camera is close.
 */
export function placeLabels(
  labels: Map<string, HTMLElement>,
  camera: THREE.Camera,
  container: HTMLElement,
  anchorFor: (id: string) => THREE.Vector3 | undefined,
  selected?: string,
): void {
  if (labels.size === 0) return;
  const width = container.clientWidth;
  const height = container.clientHeight;
  const candidates = [];
  // Measure first, then write styles in one pass so label count doesn't multiply reflows.
  for (const [id, element] of labels) {
    const anchor = anchorFor(id);
    if (!anchor) continue;
    const distance = anchor.distanceTo(camera.position);
    anchor.project(camera);
    const far = id.startsWith('rack:') ? 62 : id.startsWith('office:') ? Infinity : 135;
    if (
      Math.abs(anchor.z) > 1 ||
      Math.abs(anchor.x) > 1 ||
      Math.abs(anchor.y) > 1 ||
      distance >= far
    )
      continue;
    const x = (anchor.x * 0.5 + 0.5) * width;
    const y =
      (-anchor.y * 0.5 + 0.5) * height -
      (id.startsWith('office:') ? 8 : id.startsWith('agent:') ? 12 : 0);
    const half = element.offsetWidth / 2;
    const top = y - element.offsetHeight;
    if (x - half < 2 || x + half > width - 2 || top < 2) continue;
    candidates.push({
      element,
      x,
      y,
      top,
      half,
      priority: selected === id ? -1 : distance,
      opacity: Math.min(1, (far - distance) / 15),
    });
  }
  candidates.sort((a, b) => a.priority - b.priority);
  const visible: typeof candidates = [];
  const shown = new Set<HTMLElement>();
  for (const item of candidates) {
    const { element, x, y, top, half, opacity } = item;
    if (
      visible.some(
        (other) =>
          Math.abs(x - other.x) < half + other.half + 5 && top < other.y + 4 && y + 4 > other.top,
      )
    )
      continue;
    visible.push(item);
    shown.add(element);
    element.style.opacity = String(opacity);
    element.style.transform = `translate3d(${(x - half).toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
  }
  for (const element of labels.values()) {
    element.style.visibility = shown.has(element) ? 'visible' : 'hidden';
  }
}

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
