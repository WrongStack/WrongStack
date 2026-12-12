/**
 * The campus buildings: team offices (one per live session), the cafeteria, the server hall
 * and the mailbox. Roofs finish the exterior and lift out of view for a room inspection.
 */

import * as THREE from 'three';
import type { Amenity, CampusLayout, Vec2 } from '../campus-layout';
import type { CampusOffice } from '../campus-model';
import {
  KITCHEN_DOOR_WIDTH,
  OFFICE_DOOR_WIDTH,
  SERVERS_DOOR_WIDTH,
  terraceBench,
} from '../campus-scenery';
import {
  batchDeskBoxes,
  bench,
  box,
  chair,
  cylinder,
  type DeskHandles,
  freeze,
  mesh,
  type Palette,
  pottedPlant,
  workstation,
} from './kit';
import { carpetTexture, rackFaceTexture, type SignTexture, signTexture } from './textures';

const WALL_H = 3;
const WALL_T = 0.2;

/**
 * A pair of sliding glass doors in a door opening. `open` runs 0 (shut) to 1 (fully apart);
 * the scene drives it from how close the nearest walker is. The leaves slide sideways behind
 * the fixed glazing, so an opening door never sweeps through anyone.
 */
export interface SlidingDoor {
  left: THREE.Object3D;
  right: THREE.Object3D;
  /** World-space centre of the opening, for proximity checks. */
  center: THREE.Vector3;
  halfWidth: number;
  open: number;
}

function doorLeaf(palette: Palette, width: number): THREE.Group {
  const leaf = new THREE.Group();
  leaf.userData.dynamic = true;
  leaf.add(
    box(palette.doorGlass, width - 0.06, WALL_H - 0.5, 0.03, 0, 0.18, 0, {
      cast: false,
      receive: false,
    }),
  );
  // Frame: stiles and rails.
  for (const side of [-1, 1]) {
    leaf.add(
      box(palette.trim, 0.05, WALL_H - 0.5, 0.05, (side * (width - 0.05)) / 2, 0.18, 0, {
        cast: false,
      }),
    );
  }
  leaf.add(box(palette.trim, width, 0.05, 0.05, 0, 0.16, 0, { cast: false }));
  leaf.add(box(palette.trim, width, 0.05, 0.05, 0, WALL_H - 0.37, 0, { cast: false }));
  return leaf;
}

/**
 * Floor, walls, glazing, a parapet beam and sliding doors, in local coordinates with the door
 * on the +z wall.
 */
export function roomShell(
  palette: Palette,
  width: number,
  depth: number,
  floor: THREE.Material,
  doorWidth = 2.4,
  accent = '#58d9ba',
): { group: THREE.Group; door: SlidingDoor; roof: THREE.Group } {
  const group = new THREE.Group();
  group.add(box(palette.concrete, width + 0.6, 0.15, depth + 0.6, 0, 0, 0, { cast: false }));
  const inner = mesh(new THREE.PlaneGeometry(width - WALL_T, depth - WALL_T), floor, 0, 0.152, 0, {
    cast: false,
  });
  inner.rotation.x = -Math.PI / 2;
  group.add(inner);

  // Back wall: solid.
  group.add(box(palette.wall, width, WALL_H, WALL_T, 0, 0.15, -depth / 2));
  group.add(box(palette.masonry, width, WALL_H, 0.024, 0, 0.15, -depth / 2 - WALL_T / 2));
  // Side walls: a solid knee wall with glazing above.
  for (const side of [-1, 1]) {
    const x = (side * width) / 2;
    group.add(box(palette.masonry, WALL_T, 1, depth, x, 0.15, 0));
    group.add(box(palette.concrete, 0.25, 0.07, depth, x, 1.15, 0, { cast: false }));
    group.add(
      box(palette.glass, 0.04, WALL_H - 1, depth, x, 1.15, 0, { cast: false, receive: false }),
    );
    for (
      let z = -depth / 2;
      z <= depth / 2 + 0.01;
      z += depth / Math.max(2, Math.round(depth / 3))
    ) {
      group.add(box(palette.trim, 0.08, WALL_H - 1, 0.08, x, 1.15, z, { cast: false }));
    }
  }
  // Front: fixed glass either side of the opening and a transom over it.
  const panel = (width - doorWidth) / 2;
  const divisions = Math.ceil(panel / 2.2);
  for (const side of [-1, 1]) {
    const cx = side * (doorWidth / 2 + panel / 2);
    group.add(
      box(palette.glass, panel, WALL_H, 0.04, cx, 0.15, depth / 2, { cast: false, receive: false }),
    );
    for (let i = 1; i < divisions; i += 1) {
      const x = side * (doorWidth / 2 + (i * panel) / divisions);
      group.add(box(palette.trim, 0.058, WALL_H, 0.09, x, 0.15, depth / 2, { cast: false }));
    }
    group.add(
      box(palette.trim, 0.08, WALL_H, 0.08, side * (width / 2), 0.15, depth / 2, { cast: false }),
    );
    group.add(
      box(palette.trim, 0.1, WALL_H, 0.12, side * (doorWidth / 2), 0.15, depth / 2, {
        cast: false,
      }),
    );
  }
  group.add(
    box(palette.trim, doorWidth + 0.2, 0.32, 0.18, 0, WALL_H - 0.17, depth / 2, { cast: false }),
  );
  // Door sensor over the opening; glows at night like the other lamps.
  group.add(
    box(palette.lampGlow, 0.3, 0.04, 0.06, 0, WALL_H - 0.24, depth / 2 + 0.1, { cast: false }),
  );
  // The sliding leaves run just inside the glazing.
  const leafWidth = doorWidth / 2;
  const left = doorLeaf(palette, leafWidth);
  const right = doorLeaf(palette, leafWidth);
  left.position.set(-leafWidth / 2, 0, depth / 2 - 0.09);
  right.position.set(leafWidth / 2, 0, depth / 2 - 0.09);
  group.add(left, right);
  // Parapet beam all round.
  group.add(box(palette.trim, width + 0.2, 0.22, 0.24, 0, WALL_H + 0.15, -depth / 2));
  group.add(box(palette.trim, width + 0.2, 0.22, 0.24, 0, WALL_H + 0.15, depth / 2));
  for (const side of [-1, 1]) {
    group.add(box(palette.trim, 0.24, 0.22, depth, (side * width) / 2, WALL_H + 0.15, 0));
  }
  // Standing-seam roof with an overhanging fascia and a covered entrance.
  const roof = new THREE.Group();
  const roofWidth = width + 0.82;
  const roofDepth = depth + 0.82;
  roof.add(box(palette.trim, roofWidth, 0.18, roofDepth, 0, WALL_H + 0.28));
  roof.add(box(palette.roofing, roofWidth - 0.15, 0.085, roofDepth - 0.15, 0, WALL_H + 0.46));
  const seamCount = Math.ceil(width / 1.18);
  const seams = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.032, 0.024, roofDepth - 0.2),
    palette.trim,
    seamCount,
  );
  const seam = new THREE.Matrix4();
  for (let i = 0; i < seamCount; i += 1) {
    const x = ((i + 0.5) / seamCount - 0.5) * width;
    seams.setMatrixAt(i, seam.makeTranslation(x, WALL_H + 0.552, 0));
  }
  roof.add(seams);
  // A glazed roof lantern with dark mullions, timber fins and a luminous fascia.
  const stripe = new THREE.MeshStandardMaterial({
    color: accent,
    emissive: accent,
    emissiveIntensity: 0.62,
  });
  const lantern = new THREE.MeshStandardMaterial({
    color: '#315578',
    roughness: 0.18,
    metalness: 0.42,
    emissive: accent,
    emissiveIntensity: 0.12,
  });
  const span = width * 0.68;
  const run = Math.min(4.5, depth * 0.44);
  roof.add(box(palette.trim, span + 0.28, 0.19, run + 0.28, 0, WALL_H + 0.55));
  const bays = Math.ceil(span / 1.65);
  const panes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(span / bays - 0.09, 0.09, run / 2 - 0.06),
    lantern,
    bays * 2,
  );
  const frame = new THREE.Matrix4();
  for (let i = 0; i < bays * 2; i++) {
    panes.setMatrixAt(
      i,
      frame.makeTranslation(
        (((i % bays) + 0.5) / bays - 0.5) * span,
        WALL_H + 0.78,
        ((i < bays ? -1 : 1) * run) / 4,
      ),
    );
  }
  roof.add(panes);
  const fins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 3.04, 0.26), palette.wood, 12);
  for (let i = 0; i < 12; i++) {
    fins.setMatrixAt(
      i,
      frame.makeTranslation(
        (i < 6 ? -1 : 1) * (width / 2 - 0.18 - (i % 6) * 0.34),
        1.67,
        depth / 2 + 0.09,
      ),
    );
  }
  fins.castShadow = true;
  group.add(fins);
  for (const side of [-1, 1]) {
    roof.add(box(stripe, roofWidth, 0.105, 0.04, 0, WALL_H + 0.33, (side * roofDepth) / 2));
    roof.add(box(stripe, 0.04, 0.105, roofDepth, (side * roofWidth) / 2, WALL_H + 0.33));
  }
  group.add(box(stripe, doorWidth + 1.06, 0.075, 0.05, 0, 3, depth / 2 + 1.24));
  group.add(roof);
  group.add(box(palette.trim, doorWidth + 1.05, 0.12, 1.42, 0, 2.97, depth / 2 + 0.52));
  return {
    group,
    roof,
    door: {
      left,
      right,
      center: new THREE.Vector3(0, 0, depth / 2),
      halfWidth: leafWidth,
      open: 0,
    },
  };
}

/** Records the door centre in world space once the shell has been placed. */
function placeDoor(room: { group: THREE.Group; door: SlidingDoor }): SlidingDoor {
  room.group.updateMatrixWorld(true);
  room.door.center.applyMatrix4(room.group.matrixWorld);
  return room.door;
}

/** Slides a door's leaves for an opening amount 0 to 1. */
export function setDoorOpen(door: SlidingDoor, open: number): void {
  door.open = open;
  const travel = door.halfWidth * 0.96 * open;
  door.left.position.x = -door.halfWidth / 2 - travel;
  door.right.position.x = door.halfWidth / 2 + travel;
}

function signBoard(sign: SignTexture, width: number): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({
    map: sign.texture,
    emissive: '#ffffff',
    emissiveMap: sign.texture,
    emissiveIntensity: 0.25,
    roughness: 0.6,
  });
  return mesh(new THREE.PlaneGeometry(width, width / sign.aspect), material, 0, 0, 0, {
    cast: false,
    receive: false,
  });
}

export interface OfficeHandles {
  id: string;
  group: THREE.Group;
  roof: THREE.Group;
  desks: DeskHandles[];
  floor: THREE.Mesh;
  door: SlidingDoor;
  /** Ceiling light; the scene turns it on at night. */
  light: THREE.PointLight;
}

/** A warm ceiling light over a room, off until the scene says it is night. */
function ceilingLight(x: number, z: number, color = '#ffe2b0', distance = 16): THREE.PointLight {
  const light = new THREE.PointLight(color, 0, distance, 1.4);
  light.position.set(x, 2.9, z);
  return light;
}

const KIND_HUE: Record<CampusOffice['kind'], number> = { tui: 150, webui: 210, repl: 35 };
const KIND_COLOR: Record<CampusOffice['kind'], string> = {
  tui: '#3ae8b0',
  webui: '#55baff',
  repl: '#ffac50',
};
export function buildOffice(
  palette: Palette,
  office: CampusOffice,
  roomName: string,
): OfficeHandles {
  const { slot } = office;
  const group = new THREE.Group();
  group.name = `office:${office.id}`;
  const carpet = new THREE.MeshStandardMaterial({
    map: carpetTexture(KIND_HUE[office.kind]),
    roughness: 1,
  });
  const accent = KIND_COLOR[office.kind];
  const room = roomShell(palette, slot.width, slot.depth, carpet, OFFICE_DOOR_WIDTH, accent);
  const shell = room.group;
  shell.position.set(slot.center.x, 0, slot.center.z);
  group.add(shell);
  const door = placeDoor(room);
  freeze(shell);

  const desks = slot.desks.map((spot, index) => {
    const desk = workstation(palette, index);
    desk.group.position.set(spot.x, 0.15, spot.z);
    desk.group.rotation.y = spot.facing;
    group.add(desk.group);
    freeze(desk.group);
    return desk;
  });

  batchDeskBoxes(group, desks);

  // Back-wall whiteboard and corner plants.
  const back = slot.center.z - slot.depth / 2 + 0.14;
  group.add(box(palette.trim, 3.3, 1.3, 0.03, slot.center.x, 1.25, back - 0.01, { cast: false }));
  const board = mesh(
    new THREE.PlaneGeometry(3.2, 1.2),
    palette.board,
    slot.center.x,
    1.9,
    back + 0.02,
    {
      cast: false,
    },
  );
  group.add(board);
  // Recessed timber slats flank the planning board. Keep the door and desk aisles clear.
  const slats = new THREE.InstancedMesh(new THREE.BoxGeometry(0.19, 2.88, 0.08), palette.wood, 24);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < 24; i++) {
    slats.setMatrixAt(
      i,
      matrix.makeTranslation(
        slot.center.x + (i < 12 ? -1 : 1) * (2.12 + (i % 12) * 0.32),
        1.6,
        back + 0.025,
      ),
    );
  }
  group.add(slats);
  group.add(
    box(palette.lampGlow, 3.4, 0.05, 0.18, slot.center.x, 2.67, back + 0.08, { cast: false }),
  );
  group.add(pottedPlant(palette, slot.center.x - slot.width / 2 + 0.7, back + 0.6));
  group.add(pottedPlant(palette, slot.center.x + slot.width / 2 - 0.7, back + 0.6, 1.2));

  // Sign over the door, readable from the plaza.
  const sign = signTexture();
  sign.draw(roomName, undefined, accent);
  const board2 = signBoard(sign, 2.85);
  board2.position.set(slot.center.x + 2.8, 2.63, slot.center.z + slot.depth / 2 + 0.14);
  group.add(board2);
  // Entrance mat.
  group.add(
    box(palette.darkMetal, 2, 0.02, 1.2, slot.door.x, 0.155, slot.door.z - 1.85, { cast: false }),
  );

  const light = ceilingLight(
    slot.center.x,
    slot.center.z,
    '#ffe2b0',
    Math.max(slot.width, slot.depth) + 4,
  );
  group.add(light);
  const floorHit = shell.children[1] as THREE.Mesh;
  return { id: office.id, group, roof: room.roof, desks, floor: floorHit, light, door };
}

/** Places a local-frame shell so its door (local +z) faces `doorSide`. */
function placeShell(
  room: { group: THREE.Group; door: SlidingDoor },
  amenity: Amenity,
  doorSide: 'east' | 'west',
): SlidingDoor {
  room.group.position.set(amenity.center.x, 0, amenity.center.z);
  room.group.rotation.y = doorSide === 'west' ? -Math.PI / 2 : Math.PI / 2;
  return placeDoor(room);
}

export interface KitchenHandles {
  group: THREE.Group;
  roof: THREE.Group;
  coffeeLight: THREE.MeshStandardMaterial;
  steamOrigin: THREE.Vector3;
  light: THREE.PointLight;
  door: SlidingDoor;
}

/** The words painted on the campus signs, in the display language. */
export interface CampusSigns {
  office: string;
  cafeteria: string;
  machineHall: string;
  postOffice: string;
}

export function buildKitchen(
  palette: Palette,
  layout: CampusLayout,
  signs: CampusSigns,
): KitchenHandles {
  const kitchen = layout.kitchen;
  const group = new THREE.Group();
  const tiles = new THREE.MeshStandardMaterial({
    map: carpetTexture(28),
    roughness: 0.55,
    color: '#e8dccb',
  });
  // The shell's local width runs along the door wall (world z).
  const room = roomShell(
    palette,
    kitchen.depth,
    kitchen.width,
    tiles,
    KITCHEN_DOOR_WIDTH,
    '#ff943e',
  );
  const door = placeShell(room, kitchen, 'west');
  group.add(room.group);

  const cx = kitchen.center.x;
  const cz = kitchen.center.z;
  // Café tables with chairs (matching the break spots in the layout).
  for (const tz of [-1.8, 1.8]) {
    group.add(cylinder(palette.white, 0.55, 0.55, 0.04, cx + 1.2, 0.86, cz + tz, 24));
    group.add(cylinder(palette.darkMetal, 0.05, 0.05, 0.72, cx + 1.2, 0.15, cz + tz, 8));
    for (const [dx, dz, facing] of [
      [-0.9, 0, Math.PI / 2],
      [0.9, 0, -Math.PI / 2],
      [0, -0.9, 0],
      [0, 0.9, Math.PI],
    ] as const) {
      const seat = chair(palette);
      seat.position.set(cx + 1.2 + dx, 0.15, cz + tz + dz);
      seat.rotation.y = facing;
      group.add(seat);
    }
  }
  // Coffee bar along the east wall: counter, machine, fridge.
  const barX = cx + kitchen.width / 2 - 0.7;
  group.add(box(palette.wood, 0.9, 0.95, 7.2, barX, 0.15, cz - 0.6));
  group.add(box(palette.white, 1, 0.06, 7.4, barX, 1.1, cz - 0.6, { cast: false }));
  group.add(box(palette.darkMetal, 0.55, 0.6, 0.5, barX, 1.16, cz - 1.6));
  const coffeeLight = new THREE.MeshStandardMaterial({
    color: '#ff5a36',
    emissive: '#ff5a36',
    emissiveIntensity: 1.4,
  });
  group.add(
    mesh(new THREE.SphereGeometry(0.035, 8, 8), coffeeLight, barX - 0.28, 1.6, cz - 1.6, {
      cast: false,
    }),
  );
  for (const dz of [-0.4, 0.2, 0.8]) {
    group.add(cylinder(palette.white, 0.05, 0.04, 0.11, barX - 0.1, 1.16, cz + dz, 10));
  }
  group.add(box(palette.metal, 0.9, 2.1, 0.9, barX, 0.15, cz + 3.6));
  group.add(pottedPlant(palette, cx - 4.8, cz - kitchen.depth / 2 + 0.8, 1.3));
  group.add(pottedPlant(palette, cx - 4.8, cz + kitchen.depth / 2 - 0.8));
  // Menu sign over the door.
  const sign = signTexture();
  sign.draw(signs.cafeteria, undefined, '#a99274');
  const board = signBoard(sign, 4.2);
  board.position.set(kitchen.center.x - kitchen.width / 2 - 0.16, 3.7, cz);
  board.rotation.y = -Math.PI / 2;
  group.add(board);
  // Outdoor terrace tables.
  const terrace = terraceBench(layout);
  group.add(bench(palette, terrace.x, terrace.z, terrace.facing));
  const light = ceilingLight(cx, cz, '#ffd59a', 17);
  group.add(light);
  freeze(group);
  return {
    group,
    roof: room.roof,
    coffeeLight,
    steamOrigin: new THREE.Vector3(barX - 0.1, 1.8, cz - 1.6),
    light,
    door,
  };
}

export interface RackHandles {
  group: THREE.Group;
  face: THREE.MeshStandardMaterial;
  beacon: THREE.MeshStandardMaterial;
}

export interface ServerHallHandles {
  group: THREE.Group;
  roof: THREE.Group;
  racks: RackHandles[];
  light: THREE.PointLight;
  door: SlidingDoor;
}

export function buildServerHall(
  palette: Palette,
  layout: CampusLayout,
  signs: CampusSigns,
): ServerHallHandles {
  const hall = layout.servers;
  const group = new THREE.Group();
  const floor = new THREE.MeshStandardMaterial({
    color: '#5b6068',
    roughness: 0.4,
    metalness: 0.3,
  });
  const room = roomShell(palette, hall.depth, hall.width, floor, SERVERS_DOOR_WIDTH, '#8b94ff');
  const door = placeShell(room, hall, 'east');
  group.add(room.group);
  freeze(room.group);

  const faceTexture = rackFaceTexture();
  const racks = layout.racks.map((spot) => {
    const rack = new THREE.Group();
    rack.position.set(spot.x, 0.15, spot.z);
    rack.add(box(palette.darkMetal, 0.7, 2.1, 1, 0, 0, 0));
    const face = new THREE.MeshStandardMaterial({
      color: '#111317',
      emissive: '#ffffff',
      emissiveMap: faceTexture,
      emissiveIntensity: 0.2,
      roughness: 0.4,
    });
    rack.add(mesh(new THREE.PlaneGeometry(0.62, 2), face, 0, 1.05, 0.505, { cast: false }));
    const beacon = new THREE.MeshStandardMaterial({
      color: '#2a2f36',
      emissive: '#3dff8f',
      emissiveIntensity: 0,
    });
    rack.add(mesh(new THREE.BoxGeometry(0.5, 0.05, 0.05), beacon, 0, 2.16, 0.45, { cast: false }));
    group.add(rack);
    freeze(rack);
    return { group: rack, face, beacon };
  });
  // Cable tray across the racks and a cooling unit.
  group.add(
    box(palette.metal, hall.width - 2, 0.08, 0.4, hall.center.x, 2.6, hall.center.z - 0.2, {
      cast: false,
    }),
  );
  group.add(
    box(
      palette.white,
      1.2,
      2.2,
      0.8,
      hall.center.x - hall.width / 2 + 1,
      0.15,
      hall.center.z + hall.depth / 2 - 1,
    ),
  );
  const sign = signTexture();
  sign.draw(signs.machineHall, undefined, '#8e9b97');
  const board = signBoard(sign, 4.2);
  board.position.set(hall.center.x + hall.width / 2 + 0.16, 3.7, hall.center.z);
  board.rotation.y = Math.PI / 2;
  group.add(board);
  const light = ceilingLight(hall.center.x, hall.center.z, '#9cc4ff', 15);
  group.add(light);
  return { group, roof: room.roof, racks, light, door };
}

export interface PostOfficeHandles {
  group: THREE.Group;
  flag: THREE.Object3D;
}

export function buildPostOffice(palette: Palette, at: Vec2, signs: CampusSigns): PostOfficeHandles {
  const group = new THREE.Group();
  group.position.set(at.x, 0, at.z);
  const paint = new THREE.MeshStandardMaterial({
    color: '#69706a',
    roughness: 0.74,
    metalness: 0.13,
  });
  group.add(box(palette.concrete, 0.7, 0.07, 0.52));
  group.add(box(palette.trim, 0.12, 0.82, 0.12, 0, 0.07));
  group.add(box(paint, 0.65, 0.47, 0.53, 0, 0.81));
  group.add(box(palette.trim, 0.73, 0.045, 0.57, 0, 1.28));
  group.add(box(palette.darkMetal, 0.39, 0.036, 0.016, 0, 1.16, 0.267, { cast: false }));
  const flag = new THREE.Group();
  flag.position.set(0.337, 1.0, -0.07);
  const flagPaint = new THREE.MeshStandardMaterial({ color: '#965a47', roughness: 0.78 });
  flag.add(box(flagPaint, 0.025, 0.25, 0.033, 0, 0, 0, { cast: false }));
  flag.add(box(flagPaint, 0.03, 0.09, 0.15, 0, 0.18, 0.055, { cast: false }));
  group.add(flag);
  const sign = signTexture();
  sign.draw(signs.postOffice, undefined, '#a28c78');
  const board = signBoard(sign, 0.43);
  board.position.set(0, 0.99, 0.274);
  group.add(board);
  return { group, flag };
}
