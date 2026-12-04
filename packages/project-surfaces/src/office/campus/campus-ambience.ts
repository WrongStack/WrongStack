/**
 * Ambient life on the campus — pure math, no three.js. Fireflies hover over the garden after
 * dark, birds circle by day, festoon cables sag between the lamp posts and the hot-air balloon
 * drifts on a slow circuit. Keeping the motion here lets the renderer stay a thin adapter and
 * the motion stay unit-testable.
 */

import type { Vec2 } from './campus-layout';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A firefly's home position and its own drift rhythm. */
export interface FireflySeed extends Vec3 {
  phase: number;
  speed: number;
}

/** A drifting bird's pose: where it is and which way it points. */
export interface BirdPose extends Vec3 {
  yaw: number;
  bank: number;
}

/** One bulb on a festoon cable, with its normalised position along the span. */
export interface FestoonPoint extends Vec3 {
  t: number;
}

/**
 * Deterministic scatter of fireflies over the garden band (z 13–37, x ±22), from a seeded
 * sequence so the swarm looks the same on every visit.
 */
export function fireflySeeds(count: number, seed = 7): FireflySeed[] {
  let state = seed >>> 0 || 1;
  const rand = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 10_000) / 10_000;
  };
  const seeds: FireflySeed[] = [];
  for (let index = 0; index < count; index += 1) {
    seeds.push({
      x: -22 + rand() * 44,
      y: 0.6 + rand() * 2.2,
      z: 13 + rand() * 24,
      phase: rand() * Math.PI * 2,
      speed: 0.4 + rand() * 0.7,
    });
  }
  return seeds;
}

/** Where a firefly hovers `time` seconds in; writes into `out` to stay allocation-free. */
export function fireflyPosition(seed: FireflySeed, time: number, out: Vec3): Vec3 {
  out.x = seed.x + Math.sin(time * seed.speed + seed.phase) * 1.1;
  out.y = seed.y + Math.sin(time * seed.speed * 1.7 + seed.phase) * 0.35;
  out.z = seed.z + Math.cos(time * seed.speed * 0.8 + seed.phase) * 1.1;
  return out;
}

/**
 * A bird's pose on its slow circuit round the campus. Birds share a circle but fly at
 * staggered phases and radii so the flock reads as loose rather than mechanical.
 */
export function birdPose(index: number, count: number, time: number, out: BirdPose): BirdPose {
  const lane = index / Math.max(1, count);
  const angle = time * 0.16 + lane * Math.PI * 2;
  const radius = 30 + (index % 3) * 6;
  out.x = Math.cos(angle) * radius;
  out.y = 22 + (index % 2) * 4 + Math.sin(time * 0.8 + index) * 0.6;
  out.z = Math.sin(angle) * radius - 2;
  // Heading along the circle's tangent; a little bank sells the turn.
  out.yaw = -angle + Math.PI / 2;
  out.bank = Math.cos(angle) * 0.22;
  return out;
}

/**
 * Bulbs along a slack cable from `from` to `to`: endpoints at `height`, sagging `sag` metres
 * at the middle. Spacing is metres between bulbs, clamped so even short spans get a pair.
 */
export function festoonSpan(
  from: Vec2,
  to: Vec2,
  height: number,
  sag: number,
  spacing = 1.2,
): FestoonPoint[] {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const count = Math.max(2, Math.round(length / spacing) + 1);
  const points: FestoonPoint[] = [];
  for (let index = 0; index < count; index += 1) {
    const t = index / (count - 1);
    points.push({
      x: from.x + (to.x - from.x) * t,
      y: height - sag * 4 * t * (1 - t),
      z: from.z + (to.z - from.z) * t,
      t,
    });
  }
  return points;
}
