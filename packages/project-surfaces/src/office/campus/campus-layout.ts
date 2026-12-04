/**
 * Where everything stands on the campus — pure geometry, no three.js.
 *
 * One unit is one metre; +x is east, +z is south (towards the camera's default view). The
 * plaza with the post office sits at the origin. Each live session gets a team office on the
 * north side, the cafeteria stands east, the server hall west and the garden south.
 */

export interface Vec2 {
  x: number;
  z: number;
}

/** A spot an agent can occupy: where to stand, which way to face, and whether to sit. */
export interface Spot extends Vec2 {
  /** Heading in radians (0 faces +z). */
  facing: number;
  pose: 'sit' | 'stand';
  /**
   * The side a seat is reached from, when it sits inside furniture: a desk chair or café
   * chair from behind (the table is in front), a bench from the front (the backrest is
   * behind). Only that side of the seat may be crossed to sit down or to get up.
   */
  approach?: 'front' | 'back' | undefined;
}

export function sameSpot(a: Spot, b: Spot): boolean {
  return (
    Math.abs(a.x - b.x) < 0.01 &&
    Math.abs(a.z - b.z) < 0.01 &&
    a.facing === b.facing &&
    a.pose === b.pose &&
    a.approach === b.approach
  );
}

/** Unit direction a seat is reached from, or undefined for open standing spots. */
export function approachDirection(spot: Spot): Vec2 | undefined {
  if (!spot.approach) return undefined;
  const sign = spot.approach === 'front' ? 1 : -1;
  return { x: Math.sin(spot.facing) * sign, z: Math.cos(spot.facing) * sign };
}

/** Within `reach` of an endpoint and, for seats, on the side it is reached from. */
export function nearEndpoint(point: Vec2, end: Spot | Vec2, reach: number): boolean {
  const dx = point.x - end.x;
  const dz = point.z - end.z;
  if (Math.hypot(dx, dz) > reach) return false;
  const direction = 'facing' in end ? approachDirection(end) : undefined;
  return !direction || dx * direction.x + dz * direction.z >= -0.05;
}

export interface BuildingSlot {
  id: string;
  /** Centre of the footprint. */
  center: Vec2;
  width: number;
  depth: number;
  /** Outside the door on the plaza side. */
  door: Vec2;
  /** z of the street the door opens onto (the main street, or the row's own street). */
  street: number;
  desks: Spot[];
}

export interface Amenity {
  id: 'kitchen' | 'servers';
  center: Vec2;
  width: number;
  depth: number;
  door: Vec2;
}

export interface CampusLayout {
  buildings: BuildingSlot[];
  kitchen: Amenity;
  servers: Amenity;
  mailbox: Vec2;
  pond: Vec2 & { radius: number };
  fountain: Vec2;
  /** Seats and standing spots where agents on a break end up. */
  breakSpots: Array<Spot & { zone: 'kitchen' | 'garden' | 'plaza' }>;
  /** Server rack positions inside the server hall, in order. */
  racks: Spot[];
  /** Points the cat strolls between. */
  catSpots: Vec2[];
  /** Half extents of the lawn. */
  bounds: { halfWidth: number; halfDepth: number };
}

export const DESK_COLUMNS = 3;
const DESK_PITCH_X = 4.2;
const DESK_PITCH_Z = 3.6;
const BUILDING_WIDTH = DESK_COLUMNS * DESK_PITCH_X + 3;
const BUILDING_GAP = 7;
const BUILDING_ROW_Z = -24;
const BUILDING_ROW_GAP = 8;
/** The main street in front of the first row of offices. */
export const MAIN_STREET_Z = -15;
/** Team offices per row before the campus grows another row further north. */
const BUILDINGS_PER_ROW = 4;
export const RACK_LIMIT = 8;

/** Depth of an office holding `deskCount` desks. */
function buildingDepth(deskCount: number): number {
  const rows = Math.max(1, Math.ceil(Math.max(1, deskCount) / DESK_COLUMNS));
  return rows * DESK_PITCH_Z + 4;
}

function deskSpots(center: Vec2, depth: number, count: number): Spot[] {
  const spots: Spot[] = [];
  const total = Math.max(1, count);
  const rows = Math.ceil(total / DESK_COLUMNS);
  for (let index = 0; index < total; index += 1) {
    const row = Math.floor(index / DESK_COLUMNS);
    const inRow = Math.min(DESK_COLUMNS, total - row * DESK_COLUMNS);
    const col = index % DESK_COLUMNS;
    spots.push({
      x: center.x + (col - (inRow - 1) / 2) * DESK_PITCH_X,
      // Desks fill from the back wall towards the door; the seat faces the back (−z).
      z: center.z - depth / 2 + 2.6 + row * DESK_PITCH_Z + (rows === 1 ? 0.6 : 0),
      facing: Math.PI,
      pose: 'sit',
      approach: 'back',
    });
  }
  return spots;
}

/**
 * Footprints for team offices with these desk counts, row by row from the plaza northwards.
 * A row's offices share its deepest office's depth so their doors line up on one street.
 */
export function layoutBuildings(offices: Array<{ id: string; deskCount: number }>): BuildingSlot[] {
  const slots: BuildingSlot[] = [];
  let rowFront = BUILDING_ROW_Z;
  for (let start = 0; start < offices.length; start += BUILDINGS_PER_ROW) {
    const row = offices.slice(start, start + BUILDINGS_PER_ROW);
    const depth = Math.max(...row.map((office) => buildingDepth(office.deskCount)));
    row.forEach((office, column) => {
      const x = (column - (row.length - 1) / 2) * (BUILDING_WIDTH + BUILDING_GAP);
      const center = { x, z: rowFront - depth / 2 };
      slots.push({
        id: office.id,
        center,
        width: BUILDING_WIDTH,
        depth,
        door: { x, z: rowFront + 1.2 },
        // Later rows open onto a street in the gap behind the row in front.
        street: start === 0 ? MAIN_STREET_Z : rowFront + BUILDING_ROW_GAP / 2,
        desks: deskSpots(center, depth, office.deskCount),
      });
    });
    rowFront -= depth + BUILDING_ROW_GAP;
  }
  return slots;
}

function kitchenSpots(kitchen: Amenity): Array<Spot & { zone: 'kitchen' }> {
  const spots: Array<Spot & { zone: 'kitchen' }> = [];
  // Two café tables with four chairs each, then the coffee bar.
  for (const tz of [-1.8, 1.8]) {
    for (const [dx, dz, facing] of [
      [-0.9, 0, Math.PI / 2],
      [0.9, 0, -Math.PI / 2],
      [0, -0.9, 0],
      [0, 0.9, Math.PI],
    ] as const) {
      spots.push({
        x: kitchen.center.x + 1.2 + dx,
        z: kitchen.center.z + tz + dz,
        facing,
        pose: 'sit',
        approach: 'back',
        zone: 'kitchen',
      });
    }
  }
  for (const dz of [-2.4, -0.8, 0.8]) {
    spots.push({
      x: kitchen.center.x + kitchen.width / 2 - 2.2,
      z: kitchen.center.z + dz,
      // Facing the coffee bar along the east wall.
      facing: Math.PI / 2,
      pose: 'stand',
      zone: 'kitchen',
    });
  }
  return spots;
}

/** The whole campus for these offices (id + desk count, in display order). */
export function layoutCampus(offices: Array<{ id: string; deskCount: number }>): CampusLayout {
  const buildings = layoutBuildings(offices);
  const westmost = Math.min(-20, ...buildings.map((b) => b.center.x - b.width / 2));
  const eastmost = Math.max(20, ...buildings.map((b) => b.center.x + b.width / 2));
  const northmost = Math.min(BUILDING_ROW_Z, ...buildings.map((b) => b.center.z - b.depth / 2));

  const kitchen: Amenity = {
    id: 'kitchen',
    center: { x: 28, z: 6 },
    width: 14,
    depth: 11,
    door: { x: 19.6, z: 6 },
  };
  const servers: Amenity = {
    id: 'servers',
    center: { x: -28, z: 6 },
    width: 13,
    depth: 11,
    door: { x: -20.2, z: 6 },
  };
  const pond = { x: -9, z: 26, radius: 5.5 };
  const fountain = { x: 9, z: 22 };

  const breakSpots: CampusLayout['breakSpots'] = [
    ...kitchenSpots(kitchen),
    // Garden benches facing the pond and the fountain.
    { x: -9, z: 18.6, facing: Math.PI, pose: 'sit', approach: 'front', zone: 'garden' },
    { x: -15.6, z: 25, facing: Math.PI / 2, pose: 'sit', approach: 'front', zone: 'garden' },
    { x: -2.6, z: 27, facing: -Math.PI / 2, pose: 'sit', approach: 'front', zone: 'garden' },
    { x: 9, z: 17.4, facing: 0, pose: 'sit', approach: 'front', zone: 'garden' },
    { x: 14.2, z: 24, facing: -Math.PI / 2, pose: 'stand', zone: 'garden' },
    { x: 4, z: 30, facing: Math.PI, pose: 'stand', zone: 'garden' },
    // Plaza benches by the post office.
    { x: -6.2, z: 3.5, facing: Math.PI / 2, pose: 'sit', approach: 'front', zone: 'plaza' },
    { x: 6.2, z: 3.5, facing: -Math.PI / 2, pose: 'sit', approach: 'front', zone: 'plaza' },
  ];

  const racks: Spot[] = [];
  for (let index = 0; index < RACK_LIMIT; index += 1) {
    const row = Math.floor(index / 4);
    const col = index % 4;
    racks.push({
      x: servers.center.x - 4.2 + col * 2.4,
      z: servers.center.z - 2 + row * 3.6,
      facing: 0,
      pose: 'stand',
    });
  }

  const catSpots: Vec2[] = [
    { x: 0, z: 9 },
    { x: -9, z: 19.5 },
    { x: 12, z: 28 },
    { x: 17, z: 10 },
    { x: -16, z: 12 },
    { x: 3, z: -14 },
    { x: -3, z: 34 },
    { x: 22, z: 20 },
  ];

  return {
    buildings,
    kitchen,
    servers,
    mailbox: { x: 4.7, z: 1.8 },
    pond,
    fountain,
    breakSpots,
    racks,
    catSpots,
    bounds: {
      halfWidth: Math.max(48, -westmost + 14, eastmost + 14),
      halfDepth: Math.max(46, -northmost + 12),
    },
  };
}
