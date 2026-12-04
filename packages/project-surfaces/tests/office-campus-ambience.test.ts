import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { birdPose, festoonSpan, fireflySeeds } from '../src/office/campus/campus-ambience';
import { layoutCampus } from '../src/office/campus/campus-layout';
import { modeHour, nightFactor, sunElevation } from '../src/office/campus/three/sky';
import {
  CAMERA_FOV,
  overviewShot,
  TOUR_HOLD,
  TOUR_TRAVEL,
  tourPose,
  tourShots,
} from '../src/office/campus/three/tour';

const layout = layoutCampus([
  { id: 'alpha', deskCount: 5 },
  { id: 'beta', deskCount: 2 },
]);

describe('campus ambience', () => {
  it('hangs festoon bulbs at the anchors and sags at the middle', () => {
    const span = festoonSpan({ x: -10, z: 0 }, { x: 10, z: 0 }, 4.1, 1.3, 1);
    expect(span).toHaveLength(21);
    expect(span[0]?.y).toBeCloseTo(4.1, 6);
    expect(span[20]?.y).toBeCloseTo(4.1, 6);
    expect(span[10]?.y).toBeCloseTo(4.1 - 1.3, 6);
    for (const point of span) {
      expect(point.x).toBeGreaterThanOrEqual(-10);
      expect(point.x).toBeLessThanOrEqual(10);
    }
  });

  it('scatters fireflies deterministically over the garden band', () => {
    const first = fireflySeeds(64);
    expect(fireflySeeds(64)).toEqual(first);
    expect(first).toHaveLength(64);
    for (const seed of first) {
      expect(seed.x).toBeGreaterThanOrEqual(-22);
      expect(seed.x).toBeLessThanOrEqual(22);
      expect(seed.z).toBeGreaterThanOrEqual(13);
      expect(seed.z).toBeLessThanOrEqual(37);
      expect(seed.y).toBeGreaterThanOrEqual(0.6);
      expect(seed.y).toBeLessThanOrEqual(2.8);
    }
  });

  it('keeps birds circling above the rooftops', () => {
    for (let index = 0; index < 9; index += 1) {
      const pose = birdPose(index, 9, 12.5, { x: 0, y: 0, z: 0, yaw: 0, bank: 0 });
      expect(pose.y).toBeGreaterThan(20);
      expect(Math.hypot(pose.x, pose.z + 2)).toBeGreaterThan(28);
      expect(Number.isFinite(pose.yaw)).toBe(true);
      expect(Math.abs(pose.bank)).toBeLessThanOrEqual(0.25);
    }
  });
});

describe('campus tour', () => {
  const shots = tourShots(layout);

  it.each([16 / 9, 0.58])(
    'keeps multiple office rows and the garden in view at aspect %s',
    (aspect) => {
      const expanded = layoutCampus(
        Array.from({ length: 10 }, (_, index) => ({ id: `office-${index}`, deskCount: index + 2 })),
      );
      const shot = overviewShot(expanded, aspect);
      expect(tourShots(expanded, aspect)[0]).toEqual(shot);
      const camera = new PerspectiveCamera(CAMERA_FOV, aspect, 0.5, 6_000);
      camera.position.set(...shot.position);
      camera.lookAt(...shot.target);
      camera.updateMatrixWorld();
      const points = [new Vector3(expanded.pond.x, 0, expanded.pond.z + expanded.pond.radius)];
      for (const { center, width, depth } of [
        ...expanded.buildings,
        expanded.kitchen,
        expanded.servers,
      ]) {
        for (const sideX of [-1, 1]) {
          for (const sideZ of [-1, 1]) {
            points.push(
              new Vector3(center.x + (sideX * width) / 2, 3.8, center.z + (sideZ * depth) / 2),
            );
          }
        }
      }
      for (const point of points) {
        point.project(camera);
        expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(0.94);
      }
    },
  );

  it('frames a shot list above the ground', () => {
    expect(shots.length).toBeGreaterThanOrEqual(6);
    for (const shot of shots) {
      expect(shot.position[1]).toBeGreaterThanOrEqual(4);
      expect(shot.position.every(Number.isFinite)).toBe(true);
      expect(shot.target.every(Number.isFinite)).toBe(true);
    }
  });

  it('starts on the first framing and eases halfway to the next', () => {
    const first = shots[0];
    const second = shots[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (!first || !second) return;
    expect(tourPose(shots, 0).position).toEqual(first.position);
    const middle = tourPose(shots, TOUR_TRAVEL / 2).position;
    expect(middle[0]).toBeCloseTo((first.position[0] + second.position[0]) / 2, 5);
    expect(middle[1]).toBeCloseTo((first.position[1] + second.position[1]) / 2, 5);
    expect(middle[2]).toBeCloseTo((first.position[2] + second.position[2]) / 2, 5);
  });

  it('holds the next framing and loops without a cut', () => {
    const second = shots[1];
    const first = shots[0];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (!first || !second) return;
    expect(tourPose(shots, TOUR_TRAVEL + TOUR_HOLD).position).toEqual(second.position);
    const cycle = shots.length * (TOUR_TRAVEL + TOUR_HOLD);
    expect(tourPose(shots, cycle).position).toEqual(first.position);
    // Continuity across the seam between the last shot and the first.
    const before = tourPose(shots, cycle - 0.001).position;
    const after = tourPose(shots, cycle + 0.001).position;
    expect(
      Math.hypot(before[0] - after[0], before[1] - after[1], before[2] - after[2]),
    ).toBeLessThan(0.2);
  });
});

describe('campus dusk', () => {
  it('puts the sun on the horizon, between day and night', () => {
    const hour = modeHour('dusk', new Date(Date.UTC(2026, 11, 2, 12)));
    expect(hour).toBe(18);
    const night = nightFactor(sunElevation(hour));
    expect(night).toBeGreaterThan(0.2);
    expect(night).toBeLessThan(0.6);
    expect(nightFactor(sunElevation(modeHour('day', new Date())))).toBe(0);
    expect(nightFactor(sunElevation(modeHour('night', new Date())))).toBe(1);
  });
});
