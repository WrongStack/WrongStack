/**
 * Crowd movement — pure. Moves walkers (people, the cat) along their routes while keeping them
 * apart: people coming head-on both step to the same side, a walker slows behind someone going
 * the same way, steps around anyone standing in the path, and a final separation pass never
 * lets two bodies overlap. A move that would leave walkable ground is refused, so steering can
 * never push anyone through a wall or a desk. Walkers that make no progress are reported so
 * the scene can re-plan around whoever blocks them.
 */

import { nearEndpoint, type Spot, type Vec2 } from './campus-layout';

export interface Walker {
  id: string;
  x: number;
  z: number;
  radius: number;
  speed: number;
  /** Remaining waypoints; empty when standing still. */
  path: Vec2[];
  /** Keep the route queued while the actor gets up. */
  paused?: boolean;
  /** Where the current route started and where it ends: seats and benches sit inside
   * furniture, so the ground right around both counts as walkable for this walker. */
  origin?: Vec2 | Spot | undefined;
  goal?: Vec2 | Spot | undefined;
  /** Velocity of the last step (m/s), for animation and for other walkers to read. */
  vx: number;
  vz: number;
  /** Seconds spent with a route but without progress. */
  stuck: number;
}

export interface CrowdWorld {
  walkable(x: number, z: number): boolean;
}

/** Gap kept between two bodies beyond their radii. */
export const PERSONAL_SPACE = 0.12;
const LOOKAHEAD = 1.1;
const ENDPOINT_ALLOWANCE = 1.0;
const STUCK_REPLAN_SECONDS = 2.2;

export function createWalker(
  id: string,
  x: number,
  z: number,
  radius: number,
  speed: number,
): Walker {
  return { id, x, z, radius, speed, path: [], vx: 0, vz: 0, stuck: 0 };
}

function canStand(walker: Walker, world: CrowdWorld, x: number, z: number): boolean {
  if (world.walkable(x, z)) return true;
  for (const end of [walker.goal, walker.origin]) {
    if (end && nearEndpoint({ x, z }, end, ENDPOINT_ALLOWANCE)) return true;
  }
  return false;
}

/**
 * Advances every walker by `dt` seconds. Returns the ids of walkers stuck long enough to need
 * a new route.
 */
export function stepCrowd(walkers: Walker[], dt: number, world: CrowdWorld): string[] {
  const replan: string[] = [];
  for (const walker of walkers) {
    const startX = walker.x;
    const startZ = walker.z;
    walker.vx = 0;
    walker.vz = 0;
    let target = walker.path[0];
    if (!target || walker.paused) {
      walker.stuck = 0;
      continue;
    }
    let toX = target.x - walker.x;
    let toZ = target.z - walker.z;
    let distance = Math.hypot(toX, toZ);
    let remainingStep = walker.speed * dt;
    let snaps = 0;
    // Reached a waypoint: snap to it and aim at the next within this frame's travel budget.
    while (target && (distance <= remainingStep || (snaps === 0 && distance <= 0.02))) {
      if (walker.path.length === 1 && blockedByStanding(walker, walkers, target)) break;
      walker.x = target.x;
      walker.z = target.z;
      remainingStep = Math.max(0, remainingStep - distance);
      snaps += 1;
      walker.path.shift();
      target = walker.path[0];
      if (!target) break;
      toX = target.x - walker.x;
      toZ = target.z - walker.z;
      distance = Math.hypot(toX, toZ);
    }
    if (!target || distance < 1e-6) {
      walker.vx = (walker.x - startX) / Math.max(dt, 1e-6);
      walker.vz = (walker.z - startZ) / Math.max(dt, 1e-6);
      walker.stuck = 0;
      continue;
    }
    const dirX = toX / distance;
    const dirZ = toZ / distance;
    // Consistent "right" for everyone, so head-on pairs pass on the same side.
    const rightX = dirZ;
    const rightZ = -dirX;
    let side = 0;
    let slow = 1;
    let pushX = 0;
    let pushZ = 0;
    for (const other of walkers) {
      if (other === walker) continue;
      const dx = other.x - walker.x;
      const dz = other.z - walker.z;
      const gap = Math.hypot(dx, dz);
      const min = walker.radius + other.radius + PERSONAL_SPACE;
      if (gap > min + LOOKAHEAD || gap < 1e-6) continue;
      const ux = dx / gap;
      const uz = dz / gap;
      const ahead = dirX * ux + dirZ * uz;
      if (ahead > 0.25 && gap < min + LOOKAHEAD) {
        const otherMoving = isWalking(other);
        const otherSpeed = Math.hypot(other.vx, other.vz);
        const heading = otherSpeed > 0.05 ? (dirX * other.vx + dirZ * other.vz) / otherSpeed : 0;
        const closeness = 1 - Math.max(0, gap - min) / LOOKAHEAD;
        if (otherMoving && heading < -0.3) {
          side += closeness;
        } else if (otherMoving && heading > 0.3) {
          slow = Math.min(slow, Math.max(0, (gap - min) / 0.7));
        } else {
          // Standing or sitting in the way: go round on the side away from them.
          const lateral = ux * rightX + uz * rightZ;
          side += (lateral >= 0 ? -1 : 1) * closeness * 1.3;
          slow = Math.min(slow, 0.55 + 0.45 * (1 - closeness));
        }
      }
      if (gap < min + 0.2) {
        const overlap = min + 0.2 - gap;
        pushX -= ux * overlap;
        pushZ -= uz * overlap;
      }
    }
    const lateralX = rightX * Math.max(-1.2, Math.min(1.2, side));
    const lateralZ = rightZ * Math.max(-1.2, Math.min(1.2, side));
    let vx = dirX * slow + lateralX * 0.75 + pushX * 2.5;
    let vz = dirZ * slow + lateralZ * 0.75 + pushZ * 2.5;
    const magnitude = Math.hypot(vx, vz);
    const pace = walker.speed * Math.max(slow, side !== 0 ? 0.45 : 0);
    if (magnitude > 1e-6) {
      vx = (vx / magnitude) * pace;
      vz = (vz / magnitude) * pace;
    }
    const tries: Array<[number, number]> = [
      [vx, vz],
      [dirX * walker.speed * slow, dirZ * walker.speed * slow],
      [(dirX + rightX) * 0.5 * walker.speed, (dirZ + rightZ) * 0.5 * walker.speed],
    ];
    const moveDt = walker.speed > 0 ? remainingStep / walker.speed : 0;
    for (const [tx, tz] of tries) {
      const nx = walker.x + tx * moveDt;
      const nz = walker.z + tz * moveDt;
      if (
        (tx !== 0 || tz !== 0) &&
        canStand(walker, world, nx, nz) &&
        !overlapsAny(walker, walkers, nx, nz)
      ) {
        walker.x = nx;
        walker.z = nz;
        break;
      }
    }
    walker.vx = (walker.x - startX) / Math.max(dt, 1e-6);
    walker.vz = (walker.z - startZ) / Math.max(dt, 1e-6);
    const moved = Math.hypot(walker.x - startX, walker.z - startZ);
    if (moved < walker.speed * dt * 0.15) walker.stuck += dt;
    else walker.stuck = Math.max(0, walker.stuck - dt);
    if (walker.stuck > STUCK_REPLAN_SECONDS) {
      walker.stuck = 0;
      replan.push(walker.id);
    }
  }
  separate(walkers, world);
  return replan;
}

function isWalking(walker: Walker): boolean {
  return !walker.paused && walker.path.length > 0;
}

/** The final spot is taken by someone standing still: wait instead of stepping into them. */
function blockedByStanding(walker: Walker, walkers: Walker[], target: Vec2): boolean {
  return walkers.some(
    (other) =>
      other !== walker &&
      !isWalking(other) &&
      Math.hypot(other.x - target.x, other.z - target.z) < walker.radius + other.radius,
  );
}

function overlapsAny(walker: Walker, walkers: Walker[], x: number, z: number): boolean {
  for (const other of walkers) {
    if (other === walker) continue;
    const before = Math.hypot(other.x - walker.x, other.z - walker.z);
    const after = Math.hypot(other.x - x, other.z - z);
    // Moving deeper into someone is refused; moving out of an overlap is always allowed.
    if (after < walker.radius + other.radius && after < before) return true;
  }
  return false;
}

/** Pushes overlapping bodies apart; whoever is walking yields to whoever is still. */
function separate(walkers: Walker[], world: CrowdWorld): void {
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < walkers.length; i += 1) {
      const a = walkers[i];
      if (!a) continue;
      for (let j = i + 1; j < walkers.length; j += 1) {
        const b = walkers[j];
        if (!b) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const gap = Math.hypot(dx, dz);
        const min = a.radius + b.radius;
        if (gap >= min) continue;
        const ux = gap > 1e-6 ? dx / gap : 1;
        const uz = gap > 1e-6 ? dz / gap : 0;
        const overlap = min - gap;
        const aMoves = isWalking(a);
        const bMoves = isWalking(b);
        const shareA = aMoves === bMoves ? 0.5 : aMoves ? 1 : 0;
        const shareB = 1 - shareA;
        const ax = a.x - ux * overlap * shareA;
        const az = a.z - uz * overlap * shareA;
        const bx = b.x + ux * overlap * shareB;
        const bz = b.z + uz * overlap * shareB;
        if (shareA > 0 && canStand(a, world, ax, az)) {
          a.x = ax;
          a.z = az;
        }
        if (shareB > 0 && canStand(b, world, bx, bz)) {
          b.x = bx;
          b.z = bz;
        }
      }
    }
  }
}
