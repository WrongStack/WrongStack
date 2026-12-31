/**
 * The cinematic camera tour: a looping series of framing shots around the campus, eased
 * between each other, so the scene can present itself when nobody is driving. The shot list
 * is plain data built from the layout, and the pose function is pure, which keeps the camera
 * path testable without a renderer.
 */

import { MathUtils, type PerspectiveCamera, Vector3 } from 'three';
import type { BuildingSlot, CampusLayout } from '../campus-layout';

/** Seconds spent gliding from one framing to the next. */
export const TOUR_TRAVEL = 4.2;
/** Seconds each framing holds before the next glide. */
export const TOUR_HOLD = 2.4;
export const CAMERA_FOV = 42;

export interface TourShot {
  position: [number, number, number];
  target: [number, number, number];
}

/** Fit the occupied campus, including the garden, with room around the edges. */
export function overviewShot(layout: CampusLayout, aspect: number): TourShot {
  const areas = [
    ...layout.buildings,
    layout.kitchen,
    layout.servers,
    { center: { x: 0, z: 24 }, width: 32, depth: 18 },
    { center: { x: 0, z: -16 }, width: 32, depth: 12 },
  ];
  return fitShot(areas, aspect, new Vector3(0.34, 0.65, 1));
}

type Footprint = Pick<BuildingSlot, 'center' | 'width' | 'depth'>;

/** Enter through the glazed side and keep the farthest desk in frame beside the inspector. */
export function officeShot(room: Footprint, aspect: number): TourShot {
  return fitShot([room], aspect, new Vector3(0.32, 1.3, 1));
}

function fitShot(areas: Footprint[], aspect: number, direction: Vector3): TourShot {
  const west = Math.min(...areas.map((b) => b.center.x - b.width / 2));
  const east = Math.max(...areas.map((b) => b.center.x + b.width / 2));
  const north = Math.min(...areas.map((b) => b.center.z - b.depth / 2));
  const south = Math.max(...areas.map((b) => b.center.z + b.depth / 2));
  const focus = new Vector3((west + east) / 2, 1, (north + south) / 2);
  direction.normalize();
  const right = new Vector3(0, 1, 0).cross(direction).normalize();
  const up = direction.clone().cross(right);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const vertical = Math.tan(MathUtils.degToRad(CAMERA_FOV / 2)) * 0.94;
  const horizontal = vertical * safeAspect;
  const offset = new Vector3();
  let distance = 0;
  for (const { center, width, depth } of areas) {
    for (const sideX of [-1, 1]) {
      for (const sideZ of [-1, 1]) {
        const x = center.x + sideX * (width / 2 + 1);
        const z = center.z + sideZ * (depth / 2 + 1);
        for (const y of [0, 3.8]) {
          offset.set(x, y, z).sub(focus);
          const towardsCamera = offset.dot(direction);
          distance = Math.max(
            distance,
            towardsCamera + Math.abs(offset.dot(right)) / horizontal,
            towardsCamera + Math.abs(offset.dot(up)) / vertical,
          );
        }
      }
    }
  }
  return {
    target: focus.toArray(),
    position: focus.clone().addScaledVector(direction, distance).toArray(),
  };
}

/** Framings for the tour, framed from the live layout so they follow larger campuses. */
export function tourShots(layout: CampusLayout, aspect = 16 / 9): TourShot[] {
  const first = layout.buildings[0];
  const last = layout.buildings[layout.buildings.length - 1];
  const officeX = first?.center.x ?? 0;
  const officeZ = first?.center.z ?? -24;
  const rowX = last?.center.x ?? officeX;
  const rowZ = last?.center.z ?? officeZ;
  return [
    // The establishing shot: the whole campus from the south-east.
    overviewShot(layout, aspect),
    // Along the row of team offices, then the outer row of a larger campus.
    { position: [officeX + 17, 11, officeZ + 22], target: [officeX, 2, officeZ] },
    { position: [rowX - 15, 9, rowZ + 17], target: [rowX, 2, rowZ] },
    // Machine hall, cafeteria, then the garden water.
    {
      position: [layout.servers.center.x + 15, 8, layout.servers.center.z + 13],
      target: [layout.servers.center.x, 1.8, layout.servers.center.z],
    },
    {
      position: [layout.kitchen.center.x + 13, 8, layout.kitchen.center.z + 13],
      target: [layout.kitchen.center.x, 1.8, layout.kitchen.center.z],
    },
    {
      position: [layout.pond.x + 9, 7, layout.pond.z + 13],
      target: [layout.pond.x, 0.4, layout.pond.z],
    },
    {
      position: [layout.fountain.x - 7, 4.5, layout.fountain.z + 9],
      target: [layout.fountain.x, 1.6, layout.fountain.z],
    },
    // Across the courtyard between the offices and the garden.
    { position: [3, 5.7, 13], target: [0, 1.2, -3] },
  ];
}

function ease(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped * clamped * (3 - 2 * clamped);
}

/**
 * The camera pose at `elapsed` seconds into the loop. Each shot holds briefly and then eases
 * into the next; the last shot eases back into the first, so the loop never cuts.
 */
export function tourPose(shots: TourShot[], elapsed: number): TourShot {
  const fallback: TourShot = { position: [29, 42, 63], target: [0, 0, -6] };
  if (shots.length === 0) return fallback;
  if (!Number.isFinite(elapsed)) return shots[0] ?? fallback;
  const cycle = TOUR_TRAVEL + TOUR_HOLD;
  const total = cycle * shots.length;
  const wrapped = ((elapsed % total) + total) % total;
  const index = Math.floor(wrapped / cycle);
  const shot = shots[index] ?? fallback;
  const next = shots[(index + 1) % shots.length] ?? shot;
  const local = wrapped - index * cycle;
  const t = ease(local / TOUR_TRAVEL);
  if (t <= 0) return shot;
  if (t >= 1) return next;
  return {
    position: [
      shot.position[0] + (next.position[0] - shot.position[0]) * t,
      shot.position[1] + (next.position[1] - shot.position[1]) * t,
      shot.position[2] + (next.position[2] - shot.position[2]) * t,
    ],
    target: [
      shot.target[0] + (next.target[0] - shot.target[0]) * t,
      shot.target[1] + (next.target[1] - shot.target[1]) * t,
      shot.target[2] + (next.target[2] - shot.target[2]) * t,
    ],
  };
}

/**
 * Drives the tour against a camera and the orbit target. While active it owns both, so the
 * scene must not also run OrbitControls updates (the scene disables the controls).
 */
export class CampusTour {
  private elapsed = 0;
  private running = false;

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly target: Vector3,
    private shots: TourShot[],
  ) {}

  get active(): boolean {
    return this.running;
  }

  start(): void {
    this.elapsed = 0;
    this.running = true;
  }

  reframe(shots: TourShot[]): void {
    this.shots = shots;
  }

  stop(): void {
    this.running = false;
  }

  /** Advances the tour; returns true when the tour moved the camera this frame. */
  update(dt: number): boolean {
    if (!this.running) return false;
    this.elapsed += dt;
    const pose = tourPose(this.shots, this.elapsed);
    this.camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
    this.target.set(pose.target[0], pose.target[1], pose.target[2]);
    this.camera.lookAt(this.target);
    return true;
  }
}
