/**
 * Where the fixed scenery stands — pure data shared by the renderer (which draws it) and the
 * navigation grid (which keeps people and the cat out of it). One source, so nothing visible
 * can be walked through and no invisible wall blocks an open lawn.
 */

import { type CampusLayout, MAIN_STREET_Z, type Spot, type Vec2 } from './campus-layout';

export type DoorSide = 'south' | 'east' | 'west';

/** A walled room: its footprint in world axes and the wall its sliding door sits in. */
export interface RoomRect {
  id: string;
  center: Vec2;
  /** Extent along x. */
  width: number;
  /** Extent along z. */
  depth: number;
  doorSide: DoorSide;
  doorWidth: number;
}

export const OFFICE_DOOR_WIDTH = 2.4;
export const KITCHEN_DOOR_WIDTH = 2.6;
export const SERVERS_DOOR_WIDTH = 2.2;
export const WALL_THICKNESS = 0.2;

export function roomRects(layout: CampusLayout): RoomRect[] {
  return [
    ...layout.buildings.map((b) => ({
      id: b.id,
      center: b.center,
      width: b.width,
      depth: b.depth,
      doorSide: 'south' as const,
      doorWidth: OFFICE_DOOR_WIDTH,
    })),
    {
      id: 'kitchen',
      center: layout.kitchen.center,
      width: layout.kitchen.width,
      depth: layout.kitchen.depth,
      doorSide: 'west',
      doorWidth: KITCHEN_DOOR_WIDTH,
    },
    {
      id: 'servers',
      center: layout.servers.center,
      width: layout.servers.width,
      depth: layout.servers.depth,
      doorSide: 'east',
      doorWidth: SERVERS_DOOR_WIDTH,
    },
  ];
}

/** Centre of a room's door opening, in the wall plane. */
export function doorCenter(room: RoomRect): Vec2 {
  if (room.doorSide === 'south') return { x: room.center.x, z: room.center.z + room.depth / 2 };
  const sign = room.doorSide === 'east' ? 1 : -1;
  return { x: room.center.x + (sign * room.width) / 2, z: room.center.z };
}

export const LAMP_SPOTS: Vec2[] = [
  { x: -12, z: -17.6 },
  { x: 12, z: -17.6 },
  { x: -15, z: 8.4 },
  { x: 15, z: 8.4 },
  { x: -3, z: 20 },
  { x: 16, z: 26 },
];

/** Hedges: [centre x, centre z, width, depth]. */
export const HEDGES: Array<[number, number, number, number]> = [
  [-17, 15, 12, 0.9],
  [17, 15, 12, 0.9],
  [-23, 25, 0.9, 20],
  [23, 25, 0.9, 20],
];

/** Rectangular flower beds: [centre x, centre z, width, depth]; plus a ring round the fountain. */
export const FLOWER_BEDS: Array<[number, number, number, number]> = [
  [-17, 16.4, 11, 1.4],
  [17, 16.4, 11, 1.4],
  [-4.5, 9.5, 3, 1.2],
  [4.5, 9.5, 3, 1.2],
];
export const FOUNTAIN_RADIUS = 2.4;
export const FOUNTAIN_BED_RADIUS = 3.4;

export interface Walkway {
  from: Vec2;
  to: Vec2;
  width: number;
  kind: 'asphalt' | 'paving';
}

/** Streets and footpaths: the north street past every office door, the cross street, the
 * plaza spine and the garden paths. People prefer walking on these. */
export function walkways(layout: CampusLayout): Walkway[] {
  const officeXs = layout.buildings.map((b) => b.center.x);
  const streetHalf = Math.max(20, ...officeXs.map((x) => Math.abs(x) + 10));
  const ways: Walkway[] = [
    {
      from: { x: -streetHalf, z: -15 },
      to: { x: streetHalf, z: -15 },
      width: 4.4,
      kind: 'asphalt',
    },
    {
      from: { x: layout.servers.door.x, z: 6 },
      to: { x: layout.kitchen.door.x, z: 6 },
      width: 3.6,
      kind: 'asphalt',
    },
    { from: { x: 0, z: -15 }, to: { x: 0, z: 4 }, width: 4, kind: 'paving' },
    { from: { x: 0, z: 4 }, to: { x: 0, z: 34 }, width: 2.6, kind: 'paving' },
    { from: { x: 0, z: 18 }, to: { x: -9, z: 18.6 }, width: 1.8, kind: 'paving' },
    {
      from: { x: 0, z: 22 },
      to: { x: layout.fountain.x - FOUNTAIN_BED_RADIUS, z: layout.fountain.z },
      width: 1.8,
      kind: 'paving',
    },
    { from: { x: 0, z: 28 }, to: { x: 14.2, z: 24 }, width: 1.6, kind: 'paving' },
    { from: { x: 0, z: 26 }, to: { x: -2.6, z: 27 }, width: 1.6, kind: 'paving' },
  ];
  for (const office of layout.buildings) {
    ways.push({
      from: { x: office.door.x, z: office.door.z - 1.2 },
      to: { x: office.door.x, z: office.street },
      width: 2.4,
      kind: 'paving',
    });
  }
  // Rows behind the first get a street of their own, linked to the main street round the ends.
  const rowStreets = [...new Set(layout.buildings.map((b) => b.street))].filter(
    (z) => z !== MAIN_STREET_Z,
  );
  for (const z of rowStreets) {
    ways.push({
      from: { x: -streetHalf, z },
      to: { x: streetHalf, z },
      width: 3.4,
      kind: 'asphalt',
    });
    for (const x of [-streetHalf, streetHalf]) {
      ways.push({ from: { x, z }, to: { x, z: MAIN_STREET_Z }, width: 3.4, kind: 'asphalt' });
    }
  }
  ways.push({
    from: { x: layout.kitchen.door.x - 1, z: 6 },
    to: { x: layout.kitchen.door.x + 1.4, z: 6 },
    width: 2.6,
    kind: 'paving',
  });
  ways.push({
    from: { x: layout.servers.door.x + 1, z: 6 },
    to: { x: layout.servers.door.x - 1.4, z: 6 },
    width: 2.4,
    kind: 'paving',
  });
  return ways;
}

/** Furniture footprints that block walking: rotated rectangles and circles. */
export interface BlockRect {
  center: Vec2;
  width: number;
  depth: number;
  /** Rotation about y (the same heading convention as spots). */
  angle: number;
}

export interface BlockCircle extends Vec2 {
  radius: number;
}

/** A desk in front of a seat (the seat itself stays free so its owner can sit). */
export function deskFootprint(seat: Spot): BlockRect {
  return {
    center: { x: seat.x + Math.sin(seat.facing) * 0.75, z: seat.z + Math.cos(seat.facing) * 0.75 },
    width: 1.6,
    depth: 0.8,
    angle: seat.facing,
  };
}

/** The coffee bar, fridge and café tables in the cafeteria (matching the rendered ones). */
export function kitchenFurniture(layout: CampusLayout): {
  rects: BlockRect[];
  circles: BlockCircle[];
} {
  const { center, width } = layout.kitchen;
  const barX = center.x + width / 2 - 0.7;
  return {
    rects: [
      { center: { x: barX, z: center.z - 0.6 }, width: 1, depth: 7.4, angle: 0 },
      { center: { x: barX, z: center.z + 3.6 }, width: 0.9, depth: 0.9, angle: 0 },
    ],
    circles: [
      { x: center.x + 1.2, z: center.z - 1.8, radius: 0.55 },
      { x: center.x + 1.2, z: center.z + 1.8, radius: 0.55 },
      { x: center.x - 4.8, z: center.z - layout.kitchen.depth / 2 + 0.8, radius: 0.35 },
      { x: center.x - 4.8, z: center.z + layout.kitchen.depth / 2 - 0.8, radius: 0.3 },
    ],
  };
}

/** Plants in the back corners of an office. */
export function officePlants(layout: CampusLayout): BlockCircle[] {
  return layout.buildings.flatMap((b) => {
    const back = b.center.z - b.depth / 2 + 0.74;
    return [
      { x: b.center.x - b.width / 2 + 0.7, z: back, radius: 0.3 },
      { x: b.center.x + b.width / 2 - 0.7, z: back, radius: 0.35 },
    ];
  });
}

/** The post office: pillar box, sorting shelves and canopy posts. */
export function postOfficeFurniture(at: Vec2): { rects: BlockRect[]; circles: BlockCircle[] } {
  return {
    rects: [{ center: { x: at.x, z: at.z - 1.2 }, width: 2.6, depth: 0.4, angle: 0 }],
    circles: [
      { x: at.x, z: at.z, radius: 0.48 },
      ...[
        [-1.8, -1.4],
        [1.8, -1.4],
        [-1.8, 1.4],
        [1.8, 1.4],
      ].map(([dx, dz]) => ({ x: at.x + (dx ?? 0), z: at.z + (dz ?? 0), radius: 0.08 })),
    ],
  };
}

/** A garden bench (its sitter reaches the seat through the goal allowance of the planner). */
export function benchFootprint(spot: Spot): BlockRect {
  return {
    center: { x: spot.x - Math.sin(spot.facing) * 0.1, z: spot.z - Math.cos(spot.facing) * 0.1 },
    width: 1.8,
    depth: 0.5,
    angle: spot.facing,
  };
}

/** The bench on the cafeteria terrace, outside its door. */
export function terraceBench(layout: CampusLayout): Spot {
  return {
    x: layout.kitchen.door.x - 2.4,
    z: layout.kitchen.center.z - 3.4,
    facing: Math.PI / 2,
    pose: 'sit',
  };
}
