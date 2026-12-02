/**
 * The grounds: lawn, streets and paths, the garden with its pond and fountain, trees,
 * hedges, flower beds, benches and street lamps. Static except for the fountain spray and the
 * lamps, which the scene animates and switches on at night.
 */

import * as THREE from 'three';
import type { CampusLayout, Vec2 } from '../campus-layout';
import {
  type BlockCircle,
  FLOWER_BEDS,
  FOUNTAIN_BED_RADIUS,
  HEDGES,
  LAMP_SPOTS,
  walkways,
} from '../campus-scenery';
import { bench, box, cylinder, freeze, mesh, type Palette } from './kit';
import { grassTexture, pavingTexture } from './textures';

export interface WorldHandles {
  group: THREE.Group;
  /** Fountain droplets; the scene moves them every frame. */
  spray: THREE.Points;
  sprayVelocities: Float32Array;
  fountainTop: THREE.Vector3;
  lampLights: THREE.PointLight[];
  lampGlow: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  /** Tree trunks, for the navigation grid. */
  trunks: BlockCircle[];
}

/** Deterministic pseudo-random sequence for scattering trees and flowers. */
function scatter(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

function strip(
  material: THREE.Material,
  from: Vec2,
  to: Vec2,
  width: number,
  y: number,
): THREE.Mesh {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const m = mesh(
    new THREE.PlaneGeometry(width, length),
    material,
    (from.x + to.x) / 2,
    y,
    (from.z + to.z) / 2,
    {
      cast: false,
    },
  );
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = Math.atan2(to.x - from.x, to.z - from.z);
  return m;
}

export function buildWorld(palette: Palette, layout: CampusLayout): WorldHandles {
  const group = new THREE.Group();
  const { halfWidth, halfDepth } = layout.bounds;

  // Lawn, with a darker meadow beyond the campus edge.
  const lawnMaterial = new THREE.MeshStandardMaterial({
    map: grassTexture(halfWidth / 3),
    roughness: 1,
  });
  const lawn = mesh(new THREE.PlaneGeometry(halfWidth * 2, halfDepth * 2), lawnMaterial, 0, 0, 0, {
    cast: false,
  });
  lawn.rotation.x = -Math.PI / 2;
  group.add(lawn);
  const meadowMaterial = new THREE.MeshStandardMaterial({
    map: grassTexture(40),
    color: '#9fb88a',
    roughness: 1,
  });
  const meadow = mesh(new THREE.PlaneGeometry(900, 900), meadowMaterial, 0, -0.03, 0, {
    cast: false,
  });
  meadow.rotation.x = -Math.PI / 2;
  group.add(meadow);

  // Streets and paths, from the same list the navigation grid prefers.
  const paving = new THREE.MeshStandardMaterial({ map: pavingTexture(6), roughness: 0.9 });
  const asphalt = new THREE.MeshStandardMaterial({ color: '#56595e', roughness: 0.95 });
  walkways(layout).forEach((way, index) => {
    group.add(
      strip(
        way.kind === 'asphalt' ? asphalt : paving,
        way.from,
        way.to,
        way.width,
        0.01 + index * 0.0004,
      ),
    );
  });
  const plaza = mesh(new THREE.CircleGeometry(9, 48), paving, 0, 0.016, 0, { cast: false });
  plaza.rotation.x = -Math.PI / 2;
  group.add(plaza);

  // Pond with a stone rim and lily pads.
  const water = new THREE.MeshStandardMaterial({
    color: '#2f5f7a',
    roughness: 0.08,
    metalness: 0.35,
  });
  const pond = mesh(
    new THREE.CircleGeometry(layout.pond.radius, 48),
    water,
    layout.pond.x,
    0.04,
    layout.pond.z,
    {
      cast: false,
    },
  );
  pond.rotation.x = -Math.PI / 2;
  group.add(pond);
  const stone = new THREE.MeshStandardMaterial({
    color: '#8f8a80',
    roughness: 0.95,
    flatShading: true,
  });
  const rimGeometry = new THREE.DodecahedronGeometry(0.42, 0);
  const rimCount = 34;
  const rim = new THREE.InstancedMesh(rimGeometry, stone, rimCount);
  const rand = scatter(42);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < rimCount; i += 1) {
    const angle = (i / rimCount) * Math.PI * 2;
    p.set(
      layout.pond.x + Math.cos(angle) * (layout.pond.radius + 0.15),
      0.12,
      layout.pond.z + Math.sin(angle) * (layout.pond.radius + 0.15),
    );
    q.setFromEuler(new THREE.Euler(rand() * 3, rand() * 3, rand() * 3));
    s.setScalar(0.8 + rand() * 0.6);
    rim.setMatrixAt(i, m4.compose(p, q, s));
  }
  rim.castShadow = true;
  rim.receiveShadow = true;
  group.add(rim);
  const lily = new THREE.MeshStandardMaterial({
    color: '#4f8a3a',
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 7; i += 1) {
    const angle = rand() * Math.PI * 2;
    const r = rand() * (layout.pond.radius - 1);
    const pad = mesh(
      new THREE.CircleGeometry(0.32 + rand() * 0.2, 12, 0.3, Math.PI * 1.8),
      lily,
      layout.pond.x + Math.cos(angle) * r,
      0.05,
      layout.pond.z + Math.sin(angle) * r,
      { cast: false },
    );
    pad.rotation.x = -Math.PI / 2;
    group.add(pad);
  }

  // Fountain: tiered basin with a spray of droplets.
  const f = layout.fountain;
  group.add(cylinder(palette.concrete, 2.2, 2.4, 0.55, f.x, 0, f.z, 40));
  const basinWater = mesh(new THREE.CircleGeometry(2, 40), water, f.x, 0.5, f.z, { cast: false });
  basinWater.rotation.x = -Math.PI / 2;
  group.add(basinWater);
  group.add(cylinder(palette.concrete, 0.25, 0.35, 1.4, f.x, 0.5, f.z, 16));
  group.add(cylinder(palette.concrete, 0.9, 0.7, 0.18, f.x, 1.9, f.z, 24));
  const dropCount = 160;
  const dropPositions = new Float32Array(dropCount * 3);
  const sprayVelocities = new Float32Array(dropCount * 3);
  const spray = new THREE.Points(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(dropPositions, 3),
    ),
    new THREE.PointsMaterial({
      color: '#d8f1ff',
      size: 0.09,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    }),
  );
  spray.frustumCulled = false;
  group.add(spray);

  // Benches from the layout's break spots outdoors.
  for (const spot of layout.breakSpots) {
    if (spot.zone === 'kitchen' || spot.pose !== 'sit') continue;
    group.add(bench(palette, spot.x, spot.z, spot.facing));
  }

  // Hedges framing the garden, and flower beds.
  const hedge = new THREE.MeshStandardMaterial({
    color: '#36632d',
    roughness: 0.9,
    flatShading: true,
  });
  for (const [x, z, w, d] of HEDGES) group.add(box(hedge, w, 1.1, d, x, 0, z));
  const flowerColors = ['#e94f64', '#f6c445', '#f08a3c', '#b56bd8', '#f4f1ea', '#ff7aa8'];
  const flowerGeometry = new THREE.SphereGeometry(0.09, 6, 4);
  const flowerMaterial = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  const flowerCount = 420;
  const flowers = new THREE.InstancedMesh(flowerGeometry, flowerMaterial, flowerCount);
  const color = new THREE.Color();
  // The rectangular beds, then the ring round the fountain (marked by a zero size).
  const beds: Array<[number, number, number, number]> = [
    ...FLOWER_BEDS,
    [layout.fountain.x, layout.fountain.z, 0, 0],
  ];
  const ringBed = beds[beds.length - 1];
  q.identity();
  for (let i = 0; i < flowerCount; i += 1) {
    const bed = beds[i % beds.length] ?? beds[0];
    if (!bed) continue;
    const [bx, bz, bw, bd] = bed;
    let fx = bx + (rand() - 0.5) * bw;
    let fz = bz + (rand() - 0.5) * bd;
    if (bed === ringBed) {
      // A ring around the fountain rather than inside it.
      const angle = rand() * Math.PI * 2;
      const radius = FOUNTAIN_BED_RADIUS - 0.75 + rand() * 0.6;
      fx = bx + Math.cos(angle) * radius;
      fz = bz + Math.sin(angle) * radius;
    }
    p.set(fx, 0.2 + rand() * 0.15, fz);
    s.setScalar(0.7 + rand() * 0.8);
    flowers.setMatrixAt(i, m4.compose(p, q, s));
    flowers.setColorAt(i, color.set(flowerColors[i % flowerColors.length] ?? '#ffffff'));
  }
  group.add(flowers);

  const forest = trees(layout, rand);
  group.add(forest.trunks, forest.crowns);

  // Street lamps: a fixed set of lights, so night never recompiles shaders.
  const lampGlow = palette.lampGlow;
  const lampLights: THREE.PointLight[] = [];
  for (const spot of LAMP_SPOTS) {
    group.add(cylinder(palette.darkMetal, 0.06, 0.09, 4.2, spot.x, 0, spot.z, 8));
    group.add(
      mesh(new THREE.SphereGeometry(0.26, 16, 12), lampGlow, spot.x, 4.3, spot.z, { cast: false }),
    );
    const light = new THREE.PointLight('#ffd9a0', 0, 16, 1.6);
    light.position.set(spot.x, 4.1, spot.z);
    group.add(light);
    lampLights.push(light);
  }

  freeze(group);
  // The spray moves; keep its matrix live.
  spray.matrixAutoUpdate = true;
  return {
    group,
    spray,
    sprayVelocities,
    fountainTop: new THREE.Vector3(f.x, 2.15, f.z),
    lampLights,
    lampGlow,
    water,
    trunks: forest.circles,
  };
}

/** Instanced trees: trunks plus layered foliage, scattered round the campus edge and garden. */
function trees(
  layout: CampusLayout,
  rand: () => number,
): { trunks: THREE.InstancedMesh; crowns: THREE.InstancedMesh; circles: BlockCircle[] } {
  const { halfWidth, halfDepth } = layout.bounds;
  const spots: Vec2[] = [];
  const blocked = (x: number, z: number) =>
    layout.buildings.some(
      (b) =>
        Math.abs(x - b.center.x) < b.width / 2 + 3 && Math.abs(z - b.center.z) < b.depth / 2 + 4,
    ) ||
    [layout.kitchen, layout.servers].some(
      (a) =>
        Math.abs(x - a.center.x) < a.width / 2 + 3 && Math.abs(z - a.center.z) < a.depth / 2 + 3,
    ) ||
    Math.hypot(x, z) < 11 ||
    walkways(layout).some((way) => nearSegment(x, z, way.from, way.to, way.width / 2 + 1.2)) ||
    LAMP_SPOTS.some((lamp) => Math.hypot(x - lamp.x, z - lamp.z) < 2) ||
    HEDGES.some(
      ([hx, hz, w, d]) => Math.abs(x - hx) < w / 2 + 1.2 && Math.abs(z - hz) < d / 2 + 1.2,
    ) ||
    FLOWER_BEDS.some(
      ([bx, bz, w, d]) => Math.abs(x - bx) < w / 2 + 1 && Math.abs(z - bz) < d / 2 + 1,
    ) ||
    layout.breakSpots.some((spot) => Math.hypot(x - spot.x, z - spot.z) < 2.5) ||
    Math.hypot(x - layout.pond.x, z - layout.pond.z) < layout.pond.radius + 2 ||
    Math.hypot(x - layout.fountain.x, z - layout.fountain.z) < FOUNTAIN_BED_RADIUS + 1.5;
  // Edge belt.
  for (let i = 0; i < 90; i += 1) {
    const side = i % 4;
    const t = rand() * 2 - 1;
    const inset = 3 + rand() * 6;
    const x = side < 2 ? t * halfWidth : (side === 2 ? -1 : 1) * (halfWidth - inset);
    const z = side < 2 ? (side === 0 ? -1 : 1) * (halfDepth - inset) : t * halfDepth;
    if (!blocked(x, z)) spots.push({ x, z });
  }
  // Garden groves.
  for (let i = 0; i < 26; i += 1) {
    const x = (rand() - 0.5) * 40;
    const z = 14 + rand() * 24;
    if (!blocked(x, z)) spots.push({ x, z });
  }

  const count = spots.length;
  const circles: BlockCircle[] = [];
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: '#6b4a32', roughness: 0.95 });
  const leafMaterial = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.16, 0.24, 2.4, 7),
    trunkMaterial,
    count,
  );
  const crowns = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1.5, 1),
    leafMaterial,
    count * 3,
  );
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const color = new THREE.Color();
  spots.forEach((spot, index) => {
    const scale = 0.8 + rand() * 0.7;
    circles.push({ x: spot.x, z: spot.z, radius: 0.26 * scale });
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
    trunks.setMatrixAt(
      index,
      m4.compose(p.set(spot.x, 1.2 * scale, spot.z), q, s.set(scale, scale, scale)),
    );
    const conifer = rand() > 0.7;
    const hue = conifer ? 0.36 : 0.22 + rand() * 0.1;
    for (let layer = 0; layer < 3; layer += 1) {
      const lift = conifer ? 2.4 + layer * 0.95 : 2.7 + layer * 0.6;
      const spread = conifer ? 1 - layer * 0.28 : 0.85 + rand() * 0.35;
      p.set(
        spot.x + (conifer ? 0 : (rand() - 0.5) * 0.9),
        lift * scale,
        spot.z + (conifer ? 0 : (rand() - 0.5) * 0.9),
      );
      s.set(spread * scale, (conifer ? 0.8 : 0.75) * scale, spread * scale);
      crowns.setMatrixAt(index * 3 + layer, m4.compose(p, q, s));
      crowns.setColorAt(index * 3 + layer, color.setHSL(hue, 0.45, 0.24 + rand() * 0.1));
    }
  });
  for (const instanced of [trunks, crowns]) {
    instanced.castShadow = true;
    instanced.receiveShadow = true;
  }
  return { trunks, crowns, circles };
}

function nearSegment(x: number, z: number, from: Vec2, to: Vec2, reach: number): boolean {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const lengthSq = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - from.x) * dx + (z - from.z) * dz) / lengthSq));
  return Math.hypot(x - (from.x + dx * t), z - (from.z + dz * t)) <= reach;
}
