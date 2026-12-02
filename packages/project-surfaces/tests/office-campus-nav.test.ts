import { describe, expect, it } from 'vitest';
import { createWalker, stepCrowd, type Walker } from '../src/office/campus/campus-crowd';
import { layoutCampus, MAIN_STREET_Z, type Vec2 } from '../src/office/campus/campus-layout';
import { buildCampusNav, NavGrid } from '../src/office/campus/campus-nav';
import {
  type BlockCircle,
  type BlockRect,
  benchFootprint,
  deskFootprint,
  doorCenter,
  kitchenFurniture,
  roomRects,
  walkways,
} from '../src/office/campus/campus-scenery';

const layout = layoutCampus([
  { id: 'a', deskCount: 4 },
  { id: 'b', deskCount: 2 },
]);
const nav = buildCampusNav(layout, [{ x: 30, z: 30, radius: 0.4 }]);

/** Every point along the route, sampled every 10 cm. */
function samples(from: Vec2, route: Vec2[]): Vec2[] {
  const points: Vec2[] = [];
  let at = from;
  for (const next of route) {
    const steps = Math.max(1, Math.ceil(Math.hypot(next.x - at.x, next.z - at.z) / 0.1));
    for (let i = 0; i <= steps; i += 1) {
      points.push({
        x: at.x + ((next.x - at.x) * i) / steps,
        z: at.z + ((next.z - at.z) * i) / steps,
      });
    }
    at = next;
  }
  return points;
}

/** Inside a footprint itself (not inflated): the body's centre would be in the object. */
function insideRect(p: Vec2, rect: BlockRect): boolean {
  const dx = p.x - rect.center.x;
  const dz = p.z - rect.center.z;
  const localX = dx * Math.cos(rect.angle) - dz * Math.sin(rect.angle);
  const localZ = dx * Math.sin(rect.angle) + dz * Math.cos(rect.angle);
  return Math.abs(localX) < rect.width / 2 && Math.abs(localZ) < rect.depth / 2;
}

function insideCircle(p: Vec2, circle: BlockCircle): boolean {
  return Math.hypot(p.x - circle.x, p.z - circle.z) < circle.radius;
}

/** Every solid thing on this layout, as raw footprints. */
function solids(): { rects: BlockRect[]; circles: BlockCircle[] } {
  // Walls are covered by the walkability check on the grid; these are the furnishings.
  const rects: BlockRect[] = [];
  for (const b of layout.buildings) rects.push(...b.desks.map((d) => deskFootprint(d)));
  const kitchen = kitchenFurniture(layout);
  rects.push(...kitchen.rects);
  for (const spot of layout.breakSpots) {
    if (spot.zone !== 'kitchen' && spot.pose === 'sit') rects.push(benchFootprint(spot));
  }
  return { rects, circles: [...kitchen.circles, { ...layout.pond, radius: layout.pond.radius }] };
}

function throughSolid(points: Vec2[]): Vec2 | undefined {
  const { rects, circles } = solids();
  return points.find(
    (p) => rects.some((r) => insideRect(p, r)) || circles.some((c) => insideCircle(p, c)),
  );
}

function offEndpoints(points: Vec2[], from: Vec2, to: Vec2): Vec2[] {
  return points.filter(
    (p) => Math.hypot(p.x - from.x, p.z - from.z) > 1 && Math.hypot(p.x - to.x, p.z - to.z) > 1,
  );
}

describe('campus navigation grid', () => {
  it('leaves the door opening free and blocks the rest of the wall', () => {
    for (const room of roomRects(layout)) {
      const door = doorCenter(room);
      expect(nav.walkable(door.x, door.z), `${room.id} door`).toBe(true);
      const backWall = { x: room.center.x, z: room.center.z - room.depth / 2 };
      expect(nav.walkable(backWall.x, backWall.z), `${room.id} back wall`).toBe(false);
    }
  });

  it('blocks desks but keeps every seat reachable', () => {
    const office = layout.buildings[0];
    if (!office) throw new Error('no office');
    for (const seat of office.desks) {
      const desk = deskFootprint(seat);
      expect(nav.walkable(desk.center.x, desk.center.z)).toBe(false);
      const route = nav.findPath(office.door, seat);
      expect(route, 'seat reachable from the door').toBeTruthy();
    }
  });

  it('walks from a desk to the cafeteria through both doors without touching anything', () => {
    const office = layout.buildings[0];
    const seat = office?.desks[3];
    const cafe = layout.breakSpots.find((spot) => spot.zone === 'kitchen');
    if (!office || !seat || !cafe) throw new Error('layout incomplete');
    const route = nav.findPath(seat, cafe);
    expect(route).toBeTruthy();
    if (!route) return;
    const points = samples(seat, route);
    for (const p of offEndpoints(points, seat, cafe))
      expect(nav.walkable(p.x, p.z), `${p.x},${p.z}`).toBe(true);
    const officeDoor = doorCenter(roomRects(layout)[0] ?? roomRects(layout)[0]!);
    const kitchenDoor = doorCenter(roomRects(layout).find((room) => room.id === 'kitchen')!);
    const passes = (door: Vec2) => points.some((p) => Math.hypot(p.x - door.x, p.z - door.z) < 1);
    expect(passes(officeDoor)).toBe(true);
    expect(passes(kitchenDoor)).toBe(true);
    // Not even the last metre to the chair crosses the café table or the desk.
    expect(throughSolid(points)).toBeUndefined();
    // Never across the pond or the fountain.
    for (const p of points) {
      expect(Math.hypot(p.x - layout.pond.x, p.z - layout.pond.z)).toBeGreaterThan(
        layout.pond.radius,
      );
      expect(Math.hypot(p.x - layout.fountain.x, p.z - layout.fountain.z)).toBeGreaterThan(2.4);
    }
  });

  it('reaches a bench from the front, never over its backrest', () => {
    const bench = layout.breakSpots.find(
      (spot) => spot.zone === 'garden' && spot.pose === 'sit' && spot.x === 9,
    );
    if (!bench) throw new Error('no fountain bench');
    // Start behind the bench (its backrest faces north, away from the fountain).
    const behind = { x: bench.x, z: bench.z - 3 };
    const route = nav.findPath(behind, bench);
    expect(route).toBeTruthy();
    if (!route) return;
    const points = samples(behind, route);
    // No sample reaches the backrest strip (0.24 m behind the seat).
    for (const p of points) {
      if (!insideRect(p, benchFootprint(bench))) continue;
      expect(
        (p.z - bench.z) * Math.cos(bench.facing) + (p.x - bench.x) * Math.sin(bench.facing),
      ).toBeGreaterThan(-0.18);
    }
  });

  it('gives back-row offices their own street instead of a path through the front row', () => {
    const big = layoutCampus(Array.from({ length: 6 }, (_, i) => ({ id: `o${i}`, deskCount: 3 })));
    const back = big.buildings.filter((b) => b.street !== MAIN_STREET_Z);
    expect(back.length).toBe(2);
    const ways = walkways(big);
    const front = big.buildings.filter((b) => b.street === MAIN_STREET_Z);
    for (const way of ways) {
      const steps = Math.ceil(Math.hypot(way.to.x - way.from.x, way.to.z - way.from.z) / 0.25);
      for (let i = 0; i <= steps; i += 1) {
        const x = way.from.x + ((way.to.x - way.from.x) * i) / steps;
        const z = way.from.z + ((way.to.z - way.from.z) * i) / steps;
        for (const b of front) {
          const inside =
            Math.abs(x - b.center.x) < b.width / 2 && Math.abs(z - b.center.z) < b.depth / 2;
          expect(inside, `walkway through ${b.id} at ${x},${z}`).toBe(false);
        }
      }
    }
    const bigNav = buildCampusNav(big);
    const seat = back[0]?.desks[0];
    const kitchenSeat = big.breakSpots.find((spot) => spot.zone === 'kitchen');
    if (!seat || !kitchenSeat) throw new Error('layout incomplete');
    expect(bigNav.findPath(seat, kitchenSeat)).toBeTruthy();
  });

  it('reaches every desk and break spot from the plaza for 1 to 8 sessions', () => {
    for (let sessions = 1; sessions <= 8; sessions += 1) {
      const big = layoutCampus(
        Array.from({ length: sessions }, (_, i) => ({ id: `o${i}`, deskCount: 1 + (i % 5) })),
      );
      const grid = buildCampusNav(big);
      const spots = [...big.buildings.flatMap((b) => b.desks), ...big.breakSpots];
      for (const spot of spots) {
        const route = grid.findPath({ x: 0, z: 9.5 }, spot);
        expect(route, `${sessions} sessions: ${spot.x},${spot.z}`).toBeTruthy();
      }
    }
  });

  it('finds no way through a sealed room', () => {
    const grid = new NavGrid(10, 10);
    for (const wall of [
      { center: { x: 0, z: -3 }, width: 6.2, depth: 0.2, angle: 0 },
      { center: { x: 0, z: 3 }, width: 6.2, depth: 0.2, angle: 0 },
      { center: { x: -3, z: 0 }, width: 0.2, depth: 6.2, angle: 0 },
      { center: { x: 3, z: 0 }, width: 0.2, depth: 6.2, angle: 0 },
    ]) {
      grid.blockRect(wall);
    }
    expect(grid.findPath({ x: 0, z: 0 }, { x: 8, z: 8 })).toBeUndefined();
  });
});

function simulate(walkers: Walker[], seconds: number, onStep?: () => void): void {
  for (let t = 0; t < seconds; t += 1 / 30) {
    stepCrowd(walkers, 1 / 30, nav);
    onStep?.();
  }
}

function minGap(walkers: Walker[]): number {
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i < walkers.length; i += 1) {
    for (let j = i + 1; j < walkers.length; j += 1) {
      const a = walkers[i];
      const b = walkers[j];
      if (a && b) min = Math.min(min, Math.hypot(a.x - b.x, a.z - b.z) - a.radius - b.radius);
    }
  }
  return min;
}

describe('campus crowd', () => {
  it('lets two people meet head-on on the street, pass each other and never overlap', () => {
    const a = createWalker('a', -8, -15, 0.3, 1.45);
    const b = createWalker('b', 8, -15, 0.3, 1.45);
    a.path = [{ x: 8, z: -15 }];
    b.path = [{ x: -8, z: -15 }];
    a.goal = a.path[0];
    b.goal = b.path[0];
    let closest = Number.POSITIVE_INFINITY;
    simulate([a, b], 20, () => {
      closest = Math.min(closest, minGap([a, b]));
      for (const w of [a, b]) expect(nav.walkable(w.x, w.z)).toBe(true);
    });
    expect(closest).toBeGreaterThanOrEqual(-0.01);
    expect(Math.hypot(a.x - 8, a.z + 15)).toBeLessThan(0.3);
    expect(Math.hypot(b.x + 8, b.z + 15)).toBeLessThan(0.3);
  });

  it('walks round someone standing in the way', () => {
    const standing = createWalker('s', 0, -15, 0.3, 1.45);
    const walker = createWalker('w', -5, -15, 0.3, 1.45);
    walker.path = [{ x: 5, z: -15 }];
    walker.goal = walker.path[0];
    let closest = Number.POSITIVE_INFINITY;
    simulate([standing, walker], 15, () => {
      closest = Math.min(closest, minGap([standing, walker]));
    });
    expect(closest).toBeGreaterThanOrEqual(-0.01);
    expect(standing.x).toBeCloseTo(0, 5);
    expect(Math.hypot(walker.x - 5, walker.z + 15)).toBeLessThan(0.3);
  });

  it('keeps a crowd crossing the plaza apart', () => {
    const walkers: Walker[] = [];
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2;
      const w = createWalker(`w${i}`, Math.cos(angle) * 7, Math.sin(angle) * 7 + 8, 0.3, 1.45);
      const goal = { x: -Math.cos(angle) * 7, z: -Math.sin(angle) * 7 + 8 };
      w.path = nav.findPath({ x: w.x, z: w.z }, goal) ?? [goal];
      w.goal = goal;
      walkers.push(w);
    }
    let closest = Number.POSITIVE_INFINITY;
    simulate(walkers, 30, () => {
      closest = Math.min(closest, minGap(walkers));
    });
    expect(closest).toBeGreaterThanOrEqual(-0.02);
  });
});
