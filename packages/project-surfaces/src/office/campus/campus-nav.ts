/**
 * The campus navigation grid — pure, no three.js.
 *
 * Every wall, desk, table, rack, bench, hedge, flower bed, tree, lamp post, the pond and the
 * fountain is rasterised onto a 0.4 m grid, inflated by a body radius, so a path that stays on
 * free cells never brings anyone through an object. Walls keep their door openings, which is
 * the only way into a room. A* (8-connected, no corner cutting) finds the route, preferring
 * paved walkways; string-pulling straightens it into a few natural legs.
 */

import { type CampusLayout, nearEndpoint, type Spot, type Vec2 } from './campus-layout';
import {
  type BlockCircle,
  type BlockRect,
  benchFootprint,
  deskFootprint,
  doorCenter,
  FLOWER_BEDS,
  FOUNTAIN_BED_RADIUS,
  HEDGES,
  kitchenFurniture,
  LAMP_SPOTS,
  officePlants,
  postOfficeFurniture,
  type RoomRect,
  roomRects,
  terraceBench,
  WALL_THICKNESS,
  walkways,
} from './campus-scenery';

export const NAV_CELL = 0.4;
/** Body radius obstacles are inflated by (people; the cat is smaller and fits too). */
export const NAV_BODY_RADIUS = 0.3;
/** Around the start and the goal, blocked cells are crossable: seats sit inside furniture. */
const ENDPOINT_ALLOWANCE = 1.0;
const GRASS_COST = 1.45;
const MAX_EXPANSIONS = 120_000;

export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  readonly originX: number;
  readonly originZ: number;
  readonly blocked: Uint8Array;
  readonly cost: Float32Array;
  private readonly scratchG: Float32Array;
  private readonly scratchParent: Int32Array;
  private readonly scratchClosed: Uint8Array;

  constructor(
    halfWidth: number,
    halfDepth: number,
    readonly cell = NAV_CELL,
  ) {
    this.cols = Math.ceil((halfWidth * 2) / cell);
    this.rows = Math.ceil((halfDepth * 2) / cell);
    this.originX = -halfWidth;
    this.originZ = -halfDepth;
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.cost = new Float32Array(this.cols * this.rows).fill(GRASS_COST);
    this.scratchG = new Float32Array(this.cols * this.rows);
    this.scratchParent = new Int32Array(this.cols * this.rows);
    this.scratchClosed = new Uint8Array(this.cols * this.rows);
  }

  col(x: number): number {
    return Math.floor((x - this.originX) / this.cell);
  }

  row(z: number): number {
    return Math.floor((z - this.originZ) / this.cell);
  }

  index(col: number, row: number): number {
    return row * this.cols + col;
  }

  inside(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.cols && row < this.rows;
  }

  centerOf(index: number): Vec2 {
    const col = index % this.cols;
    const row = Math.floor(index / this.cols);
    return { x: this.originX + (col + 0.5) * this.cell, z: this.originZ + (row + 0.5) * this.cell };
  }

  indexAt(x: number, z: number): number {
    const col = this.col(x);
    const row = this.row(z);
    return this.inside(col, row) ? this.index(col, row) : -1;
  }

  walkable(x: number, z: number): boolean {
    const index = this.indexAt(x, z);
    return index >= 0 && this.blocked[index] === 0;
  }

  /** Visits the cells whose centres fall inside a box around (x, z). */
  private forCells(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    visit: (index: number, p: Vec2) => void,
  ): void {
    const c0 = Math.max(0, this.col(minX));
    const c1 = Math.min(this.cols - 1, this.col(maxX));
    const r0 = Math.max(0, this.row(minZ));
    const r1 = Math.min(this.rows - 1, this.row(maxZ));
    for (let row = r0; row <= r1; row += 1) {
      for (let col = c0; col <= c1; col += 1) {
        const index = this.index(col, row);
        visit(index, this.centerOf(index));
      }
    }
  }

  blockRect(rect: BlockRect, inflate = NAV_BODY_RADIUS): void {
    const hw = rect.width / 2 + inflate;
    const hd = rect.depth / 2 + inflate;
    const reach = Math.hypot(hw, hd);
    const cos = Math.cos(rect.angle);
    const sin = Math.sin(rect.angle);
    this.forCells(
      rect.center.x - reach,
      rect.center.x + reach,
      rect.center.z - reach,
      rect.center.z + reach,
      (index, p) => {
        const dx = p.x - rect.center.x;
        const dz = p.z - rect.center.z;
        const localX = dx * cos - dz * sin;
        const localZ = dx * sin + dz * cos;
        if (Math.abs(localX) <= hw && Math.abs(localZ) <= hd) this.blocked[index] = 1;
      },
    );
  }

  blockCircle(circle: BlockCircle, inflate = NAV_BODY_RADIUS): void {
    const r = circle.radius + inflate;
    this.forCells(circle.x - r, circle.x + r, circle.z - r, circle.z + r, (index, p) => {
      if (Math.hypot(p.x - circle.x, p.z - circle.z) <= r) this.blocked[index] = 1;
    });
  }

  /** Marks a strip (a walkway) as cheap to walk on. */
  paveSegment(from: Vec2, to: Vec2, width: number, cost = 1): void {
    const half = width / 2;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const lengthSq = dx * dx + dz * dz || 1;
    this.forCells(
      Math.min(from.x, to.x) - half,
      Math.max(from.x, to.x) + half,
      Math.min(from.z, to.z) - half,
      Math.max(from.z, to.z) + half,
      (index, p) => {
        const t = Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.z - from.z) * dz) / lengthSq));
        if (Math.hypot(p.x - (from.x + dx * t), p.z - (from.z + dz * t)) <= half)
          this.cost[index] = cost;
      },
    );
  }

  paveRect(center: Vec2, width: number, depth: number, cost = 1): void {
    this.forCells(
      center.x - width / 2,
      center.x + width / 2,
      center.z - depth / 2,
      center.z + depth / 2,
      (index) => {
        this.cost[index] = cost;
      },
    );
  }

  /** The nearest walkable point to (x, z), searching outwards ring by ring. */
  nearestWalkable(point: Vec2, maxRadius = 4): Vec2 | undefined {
    if (this.walkable(point.x, point.z)) return point;
    const c = this.col(point.x);
    const r = this.row(point.z);
    const rings = Math.ceil(maxRadius / this.cell);
    let best: { index: number; d: number } | undefined;
    for (let ring = 1; ring <= rings && !best; ring += 1) {
      for (let dr = -ring; dr <= ring; dr += 1) {
        for (let dc = -ring; dc <= ring; dc += 1) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
          const col = c + dc;
          const row = r + dr;
          if (!this.inside(col, row)) continue;
          const index = this.index(col, row);
          if (this.blocked[index]) continue;
          const p = this.centerOf(index);
          const d = Math.hypot(p.x - point.x, p.z - point.z);
          if (!best || d < best.d) best = { index, d };
        }
      }
    }
    return best ? this.centerOf(best.index) : undefined;
  }

  /**
   * A smoothed route from `from` to `to` (excluding `from`, ending exactly at `to`), or
   * undefined when none exists. `extraBlocked` holds cells to avoid this time only (people
   * standing in the way).
   */
  findPath(
    from: Vec2 | Spot,
    to: Vec2 | Spot,
    extraBlocked?: ReadonlySet<number>,
  ): Vec2[] | undefined {
    const start = this.indexAt(from.x, from.z);
    const goal = this.indexAt(to.x, to.z);
    if (start < 0 || goal < 0) return undefined;
    if (start === goal) return [to];
    const passable = (index: number): boolean => {
      // The seat's own cell may sit in the furniture's padding on the far side; it is
      // always where the route starts or ends.
      if (index === goal || index === start) return true;
      const p = this.centerOf(index);
      if (nearEndpoint(p, to, ENDPOINT_ALLOWANCE)) return true;
      if (nearEndpoint(p, from, ENDPOINT_ALLOWANCE)) return true;
      return this.blocked[index] === 0 && !extraBlocked?.has(index);
    };

    // Search buffers are reused across calls; a route is planned every time someone moves.
    const g = this.scratchG.fill(Number.POSITIVE_INFINITY);
    const parent = this.scratchParent.fill(-1);
    const closed = this.scratchClosed.fill(0);
    const heap = new MinHeap();
    const goalCol = goal % this.cols;
    const goalRow = Math.floor(goal / this.cols);
    const h = (index: number) => {
      const dc = Math.abs((index % this.cols) - goalCol);
      const dr = Math.abs(Math.floor(index / this.cols) - goalRow);
      return (Math.max(dc, dr) + (Math.SQRT2 - 1) * Math.min(dc, dr)) * this.cell;
    };
    g[start] = 0;
    heap.push(start, h(start));
    let expansions = 0;
    while (heap.size > 0) {
      const current = heap.pop();
      if (current === goal) return this.smooth(this.unwind(parent, goal), from, to, passable);
      if (closed[current]) continue;
      closed[current] = 1;
      expansions += 1;
      if (expansions > MAX_EXPANSIONS) break;
      const col = current % this.cols;
      const row = Math.floor(current / this.cols);
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const nc = col + dc;
          const nr = row + dr;
          if (!this.inside(nc, nr)) continue;
          const next = this.index(nc, nr);
          if (closed[next] || !passable(next)) continue;
          // No cutting corners past a blocked cell.
          if (
            dr !== 0 &&
            dc !== 0 &&
            (!passable(this.index(col + dc, row)) || !passable(this.index(col, row + dr)))
          )
            continue;
          const step = (dr !== 0 && dc !== 0 ? Math.SQRT2 : 1) * this.cell;
          const tentative =
            (g[current] ?? 0) + step * (((this.cost[current] ?? 1) + (this.cost[next] ?? 1)) / 2);
          if (tentative < (g[next] ?? Number.POSITIVE_INFINITY)) {
            g[next] = tentative;
            parent[next] = current;
            heap.push(next, tentative + h(next));
          }
        }
      }
    }
    return undefined;
  }

  private unwind(parent: Int32Array, goal: number): number[] {
    const cells: number[] = [];
    for (let at = goal; at !== -1; at = parent[at] ?? -1) cells.push(at);
    return cells.reverse();
  }

  /** Whether walking straight from a to b stays on passable cells (sampled every 0.15 m). */
  private clear(a: Vec2, b: Vec2, passable: (index: number) => boolean): boolean {
    const distance = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(distance / 0.15));
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps;
      const index = this.indexAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (index < 0 || !passable(index)) return false;
    }
    return true;
  }

  private smooth(
    cells: number[],
    from: Vec2,
    to: Vec2,
    passable: (index: number) => boolean,
  ): Vec2[] {
    const points: Vec2[] = cells.map((cell) => this.centerOf(cell));
    points[0] = { x: from.x, z: from.z };
    points[points.length - 1] = { x: to.x, z: to.z };
    const out: Vec2[] = [];
    let anchor = 0;
    while (anchor < points.length - 1) {
      let next = points.length - 1;
      const anchorPoint = points[anchor] ?? from;
      while (next > anchor + 1 && !this.clear(anchorPoint, points[next] ?? to, passable)) next -= 1;
      const point = points[next];
      if (point) out.push(point);
      anchor = next;
    }
    return out;
  }
}

class MinHeap {
  private items: number[] = [];
  private keys: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, key: number): void {
    this.items.push(item);
    this.keys.push(key);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((this.keys[p] ?? 0) <= key) break;
      this.swap(i, p);
      i = p;
    }
  }

  pop(): number {
    const top = this.items[0] ?? -1;
    const lastItem = this.items.pop();
    const lastKey = this.keys.pop();
    if (this.items.length > 0 && lastItem !== undefined && lastKey !== undefined) {
      this.items[0] = lastItem;
      this.keys[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.items.length && (this.keys[l] ?? 0) < (this.keys[m] ?? 0)) m = l;
        if (r < this.items.length && (this.keys[r] ?? 0) < (this.keys[m] ?? 0)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    const item = this.items[a] ?? 0;
    const key = this.keys[a] ?? 0;
    this.items[a] = this.items[b] ?? 0;
    this.keys[a] = this.keys[b] ?? 0;
    this.items[b] = item;
    this.keys[b] = key;
  }
}

/** The walls of a room as rectangles, leaving the door opening free. */
export function wallRects(room: RoomRect): BlockRect[] {
  const t = WALL_THICKNESS;
  const { center: c, width: w, depth: d } = room;
  const north: BlockRect = { center: { x: c.x, z: c.z - d / 2 }, width: w + t, depth: t, angle: 0 };
  const south: BlockRect = { center: { x: c.x, z: c.z + d / 2 }, width: w + t, depth: t, angle: 0 };
  const west: BlockRect = { center: { x: c.x - w / 2, z: c.z }, width: t, depth: d + t, angle: 0 };
  const east: BlockRect = { center: { x: c.x + w / 2, z: c.z }, width: t, depth: d + t, angle: 0 };
  const door = doorCenter(room);
  const gap = room.doorWidth / 2;
  const split = (wall: BlockRect, alongX: boolean): BlockRect[] => {
    const lo = alongX ? wall.center.x - wall.width / 2 : wall.center.z - wall.depth / 2;
    const hi = alongX ? wall.center.x + wall.width / 2 : wall.center.z + wall.depth / 2;
    const mid = alongX ? door.x : door.z;
    return [
      [lo, mid - gap],
      [mid + gap, hi],
    ].map(([a = 0, b = 0]) =>
      alongX
        ? { center: { x: (a + b) / 2, z: wall.center.z }, width: b - a, depth: t, angle: 0 }
        : { center: { x: wall.center.x, z: (a + b) / 2 }, width: t, depth: b - a, angle: 0 },
    );
  };
  if (room.doorSide === 'south') return [north, west, east, ...split(south, true)];
  if (room.doorSide === 'east') return [north, south, west, ...split(east, false)];
  return [north, south, east, ...split(west, false)];
}

/** The campus grid for a layout, with `trees` (trunk circles) from the rendered world. */
export function buildCampusNav(layout: CampusLayout, trees: BlockCircle[] = []): NavGrid {
  const grid = new NavGrid(layout.bounds.halfWidth, layout.bounds.halfDepth);
  for (const way of walkways(layout)) grid.paveSegment(way.from, way.to, way.width);
  // The round plaza.
  grid.paveSegment(layout.mailbox, layout.mailbox, 18);
  for (const room of roomRects(layout)) {
    grid.paveRect(room.center, room.width, room.depth);
    for (const wall of wallRects(room)) grid.blockRect(wall);
  }
  for (const building of layout.buildings) {
    for (const desk of building.desks) grid.blockRect(deskFootprint(desk));
  }
  for (const plant of officePlants(layout)) grid.blockCircle(plant);
  const kitchen = kitchenFurniture(layout);
  for (const rect of kitchen.rects) grid.blockRect(rect);
  for (const circle of kitchen.circles) grid.blockCircle(circle);
  for (const rack of layout.racks) grid.blockRect({ center: rack, width: 0.7, depth: 1, angle: 0 });
  const servers = layout.servers;
  grid.blockRect({
    center: {
      x: servers.center.x - servers.width / 2 + 1,
      z: servers.center.z + servers.depth / 2 - 1,
    },
    width: 1.2,
    depth: 0.8,
    angle: 0,
  });
  const post = postOfficeFurniture(layout.mailbox);
  for (const rect of post.rects) grid.blockRect(rect);
  for (const circle of post.circles) grid.blockCircle(circle);
  for (const spot of layout.breakSpots) {
    if (spot.zone !== 'kitchen' && spot.pose === 'sit') grid.blockRect(benchFootprint(spot));
  }
  grid.blockRect(benchFootprint(terraceBench(layout)));
  grid.blockCircle({ ...layout.pond, radius: layout.pond.radius + 0.25 });
  grid.blockCircle({ ...layout.fountain, radius: FOUNTAIN_BED_RADIUS });
  for (const [x, z, w, d] of HEDGES)
    grid.blockRect({ center: { x, z }, width: w, depth: d, angle: 0 });
  for (const [x, z, w, d] of FLOWER_BEDS)
    grid.blockRect({ center: { x, z }, width: w, depth: d, angle: 0 });
  for (const lamp of LAMP_SPOTS) grid.blockCircle({ ...lamp, radius: 0.12 });
  for (const tree of trees) grid.blockCircle(tree);
  return grid;
}
