/**
 * The grounds: lawn, streets and paths, the garden with its pond and fountain, trees,
 * hedges, flower beds, benches and street lamps. Static except for the fountain spray and the
 * lamps, which the scene animates and switches on at night.
 */

import * as THREE from 'three';
import { festoonSpan } from '../campus-ambience';
import { type CampusLayout, MAIN_STREET_Z, type Vec2 } from '../campus-layout';
import {
  type BlockCircle,
  COURTYARD_PAVING,
  COURTYARD_TREES,
  FLOWER_BEDS,
  FOUNTAIN_BED_RADIUS,
  HEDGES,
  LAMP_SPOTS,
  walkways,
} from '../campus-scenery';
import { bench, cylinder, freeze, mesh, type Palette } from './kit';
import { grassTexture, pavingTexture, waterNormalTexture } from './textures';

export interface WorldHandles {
  group: THREE.Group;
  /** Fountain droplets; the scene moves them every frame. */
  spray: THREE.Points;
  sprayVelocities: Float32Array;
  fountainTop: THREE.Vector3;
  lampLights: THREE.PointLight[];
  lampGlow: THREE.MeshStandardMaterial;
  /** Festoon bulbs strung between the lamps; warm glow after dark. */
  festoon: THREE.MeshStandardMaterial;
  /** Cyan up-light in the fountain basin, switched on with the lamps. */
  fountainLight: THREE.PointLight;
  water: THREE.MeshStandardMaterial;
  /** Ripple normals for the pond and fountain; the scene scrolls it every frame. */
  waterNormal: THREE.CanvasTexture;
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
  const plane = new THREE.PlaneGeometry(width, length);
  // Tile in metres so garden paths and the plaza use the same stone.
  const uv = plane.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width, uv.getY(i) * length);
  const m = mesh(plane, material, (from.x + to.x) / 2, y, (from.z + to.z) / 2, {
    cast: false,
  });
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = Math.atan2(to.x - from.x, to.z - from.z);
  return m;
}

/** Layered hills and a pine belt beyond the walkable lawn, without extra shadow casters. */
function horizon(layout: CampusLayout): THREE.Group {
  const group = new THREE.Group();
  const rand = scatter(847);
  const { halfWidth, halfDepth } = layout.bounds;
  const material = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 });
  const hills = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), material, 68);
  const pines = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), material, 1200);
  const pose = new THREE.Object3D();
  const tint = new THREE.Color();
  for (const layer of [hills, pines]) {
    const distant = layer === hills;
    const stride = distant ? 1 : 2;
    for (let i = 0; i < layer.count; i += stride) {
      const side = (i / stride) % 4;
      const distance = distant ? 62 + rand() * 38 : 7 + rand() * 42;
      const edgeX = halfWidth + distance;
      const edgeZ = halfDepth + distance;
      const t = rand() * 2 - 1;
      const height = distant ? 10 + rand() * 17 : 3 + rand() * 5.2;
      const width = distant ? 24 + rand() * 17 : 0.75 + height * 0.22;
      pose.position.set(
        side < 2 ? t * edgeX : side === 2 ? -edgeX : edgeX,
        distant ? -4 : height * 0.45,
        side < 2 ? (side === 0 ? -edgeZ : edgeZ) : t * edgeZ,
      );
      pose.rotation.y = rand() * Math.PI;
      pose.scale.set(width, height, width);
      pose.updateMatrix();
      layer.setMatrixAt(i, pose.matrix);
      layer.setColorAt(
        i,
        tint.set(distant ? '#528a89' : '#276855').multiplyScalar(0.55 + rand() * 0.8),
      );
      if (!distant) {
        pose.position.y += height * 0.32;
        pose.scale.multiplyScalar(0.72);
        pose.updateMatrix();
        layer.setMatrixAt(i + 1, pose.matrix);
        layer.setColorAt(i + 1, tint.multiplyScalar(1.3));
      }
    }
    group.add(layer);
  }
  return group;
}

function streetPaint(layout: CampusLayout): THREE.InstancedMesh {
  const crossings = [
    ...new Set([
      0,
      ...layout.buildings.filter((b) => b.street === MAIN_STREET_Z).map((b) => b.center.x),
    ]),
  ];
  const half = Math.max(20, ...layout.buildings.map((b) => Math.abs(b.center.x) + 10));
  const marks: THREE.Matrix4[] = [];
  for (const x of crossings) {
    for (let i = -3; i <= 3; i++)
      marks.push(
        new THREE.Matrix4().makeScale(2.5, 1, 0.28).setPosition(x, 0.045, MAIN_STREET_Z + i * 0.56),
      );
  }
  for (let x = -half + 1; x < half; x += 3) {
    if (crossings.every((c) => Math.abs(c - x) > 2.4))
      marks.push(new THREE.Matrix4().makeScale(1.35, 1, 0.09).setPosition(x, 0.045, MAIN_STREET_Z));
  }
  const paint = new THREE.InstancedMesh(
    new THREE.PlaneGeometry().rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#fff2cd' }),
    marks.length,
  );
  marks.forEach((matrix, index) => {
    paint.setMatrixAt(index, matrix);
  });
  paint.receiveShadow = true;
  return paint;
}

export function buildWorld(palette: Palette, layout: CampusLayout): WorldHandles {
  const group = new THREE.Group();
  const { halfWidth, halfDepth } = layout.bounds;

  // One continuous ground surface. Taller grass beyond the paths gradually darkens.
  const groundSize = Math.max(900, 2 * Math.max(halfWidth, halfDepth) + 60);
  const divisions = Math.ceil(groundSize / 12);
  const ground = new THREE.PlaneGeometry(groundSize, groundSize, divisions, divisions);
  ground.rotateX(-Math.PI / 2);
  const vertices = ground.getAttribute('position');
  const colors = new Float32Array(vertices.count * 3);
  const grass = new THREE.Color();
  const lawn = new THREE.Color('#faf9ee');
  const meadow = new THREE.Color('#629e99');
  for (let i = 0; i < vertices.count; i += 1) {
    const x = vertices.getX(i);
    const z = vertices.getZ(i);
    const edge = Math.max(Math.abs(x) - halfWidth, Math.abs(z) - halfDepth);
    const variation = Math.sin(x / 12 + z / 8) * 0.045 + Math.sin(z / 15 - x / 7) * 0.025;
    grass
      .lerpColors(lawn, meadow, THREE.MathUtils.smoothstep(edge, -13, 30))
      .multiplyScalar(0.94 + variation)
      .toArray(colors, i * 3);
  }
  ground.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const groundMaterial = new THREE.MeshStandardMaterial({
    map: grassTexture(groundSize / 6),
    roughness: 1,
    vertexColors: true,
  });
  group.add(mesh(ground, groundMaterial, 0, 0, 0, { cast: false }));

  // Streets and paths, from the same list the navigation grid prefers.
  const paving = new THREE.MeshStandardMaterial({ map: pavingTexture(0.25), roughness: 0.9 });
  const asphalt = new THREE.MeshStandardMaterial({ color: '#454f5e', roughness: 0.96 });
  group.add(horizon(layout), streetPaint(layout));
  walkways(layout).forEach((way, index) => {
    group.add(
      strip(
        way.kind === 'asphalt' ? asphalt : paving,
        way.from,
        way.to,
        way.width,
        way.kind === 'asphalt' ? 0.03 : 0.012 + (index % 10) * 0.0005,
      ),
    );
  });
  const { width, depth } = COURTYARD_PAVING;
  group.add(strip(paving, { x: 0, z: -depth / 2 }, { x: 0, z: depth / 2 }, width, 0.025));
  for (const [inner, outer, color] of [
    [0, 3.35, '#537985'],
    [3.35, 3.56, '#f7d396'],
    [3.8, 3.9, '#466572'],
  ] as const) {
    const inset = mesh(
      new THREE.RingGeometry(inner, outer, 64),
      new THREE.MeshStandardMaterial({ color, roughness: 0.78 }),
      0,
      0.04,
      0,
      { cast: false },
    );
    inset.rotation.x = -Math.PI / 2;
    group.add(inset);
  }

  // Pond with a stone rim and lily pads. Ripple normals break up the reflection so the
  // surface reads as water rather than blue glass; the scene scrolls them every frame.
  const waterNormal = waterNormalTexture(2.4);
  const water = new THREE.MeshStandardMaterial({
    color: '#138895',
    emissive: '#086275',
    emissiveIntensity: 0.32,
    roughness: 0.21,
    metalness: 0.04,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.28, 0.28),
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
  const basinWater = mesh(new THREE.CircleGeometry(2, 40), water, f.x, 0.56, f.z, { cast: false });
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
  const color = new THREE.Color();
  const hedges = HEDGES.map(([x, z, w, d]) => ({
    x,
    z,
    w,
    d,
    count: Math.ceil(Math.max(w, d) / 0.52),
  }));
  const hedgeFoliage = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.96, flatShading: true }),
    hedges.reduce((count, hedge) => count + hedge.count, 0),
  );
  const hedgeShade = new THREE.Color('#465e36');
  let shrub = 0;
  for (const { x, z, w, d, count } of hedges) {
    const alongX = w > d;
    const length = Math.max(w, d);
    q.identity();
    for (let i = 0; i < count; i += 1) {
      const shift = ((i + 0.5) / count - 0.5) * (length - 0.36);
      p.set(x + (alongX ? shift : 0), 0.39 + rand() * 0.07, z + (alongX ? 0 : shift));
      s.set(Math.min(w * 0.52, 0.44), 0.45 + rand() * 0.1, Math.min(d * 0.52, 0.44));
      hedgeFoliage.setMatrixAt(shrub, m4.compose(p, q, s));
      hedgeFoliage.setColorAt(shrub, color.copy(hedgeShade).multiplyScalar(0.8 + rand() * 0.4));
      shrub += 1;
    }
  }
  hedgeFoliage.castShadow = true;
  hedgeFoliage.receiveShadow = true;
  group.add(hedgeFoliage);
  const flowerColors = ['#ffd05b', '#ff727d', '#cc91ff', '#fff1aa'];
  const flowerGeometry = new THREE.IcosahedronGeometry(0.13, 0);
  const flowerMaterial = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  const flowerCount = 630;
  const flowers = new THREE.InstancedMesh(flowerGeometry, flowerMaterial, flowerCount);
  const stems = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.012, 0.018, 1, 5),
    new THREE.MeshStandardMaterial({ color: '#566748', roughness: 1 }),
    flowerCount,
  );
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
    const height = 0.12 + rand() * 0.16;
    p.set(fx, height / 2, fz);
    s.set(1, height, 1);
    stems.setMatrixAt(i, m4.compose(p, q, s));
    p.y = height;
    s.setScalar(0.7 + rand() * 0.8);
    flowers.setMatrixAt(i, m4.compose(p, q, s));
    flowers.setColorAt(
      i,
      color.set(flowerColors[(i % beds.length) % flowerColors.length] ?? '#dfcdb2'),
    );
  }
  group.add(stems, flowers);

  const forest = trees(layout, rand);
  group.add(forest.trunks, forest.crowns);
  const shadows = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    palette.shade,
    forest.circles.length,
  );
  forest.circles.forEach(({ x, z, radius }, i) => {
    const width = radius * 23;
    shadows.setMatrixAt(i, m4.makeScale(width, 1, width).setPosition(x, 0.035, z));
  });
  group.add(shadows);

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

  // Festoon lights: slack cables between the lamps, with warm bulbs that come on with them.
  // The bulbs share one instanced mesh and one emissive material, so night costs nothing extra.
  const festoon = new THREE.MeshStandardMaterial({
    color: '#3a2c1c',
    emissive: '#ffcf7a',
    emissiveIntensity: 0,
    roughness: 0.55,
  });
  const wireMaterial = new THREE.LineBasicMaterial({
    color: '#3b342b',
    transparent: true,
    opacity: 0.75,
  });
  const strands: Array<[Vec2, Vec2]> = [
    [
      { x: -15, z: 8.4 },
      { x: 15, z: 8.4 },
    ],
    [
      { x: -12, z: -17.6 },
      { x: 12, z: -17.6 },
    ],
    [
      { x: -3, z: 20 },
      { x: 16, z: 26 },
    ],
  ];
  const bulbs = strands.flatMap(([from, to]) => festoonSpan(from, to, 4.12, 1.35));
  const bulbMatrix = new THREE.Matrix4();
  const bulbGeometry = new THREE.SphereGeometry(0.075, 8, 6);
  const festoonBulbs = new THREE.InstancedMesh(bulbGeometry, festoon, bulbs.length);
  bulbs.forEach((bulb, index) => {
    festoonBulbs.setMatrixAt(index, bulbMatrix.makeTranslation(bulb.x, bulb.y, bulb.z));
  });
  group.add(festoonBulbs);
  for (const [from, to] of strands) {
    const span = festoonSpan(from, to, 4.12, 1.35);
    group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(
          span.map((point) => new THREE.Vector3(point.x, point.y, point.z)),
        ),
        wireMaterial,
      ),
    );
  }

  // A cyan up-light in the fountain, so the spray glows on warm nights.
  const fountainLight = new THREE.PointLight('#7cd4ff', 0, 12, 2);
  fountainLight.position.set(f.x, 1.4, f.z);
  group.add(fountainLight);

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
    festoon,
    fountainLight,
    water,
    waterNormal,
    trunks: forest.circles,
  };
}

/** Instanced trees: trunks plus layered foliage, scattered round the campus edge and garden. */
function trees(
  layout: CampusLayout,
  rand: () => number,
): { trunks: THREE.InstancedMesh; crowns: THREE.InstancedMesh; circles: BlockCircle[] } {
  const { halfWidth, halfDepth } = layout.bounds;
  const spots: Vec2[] = [...COURTYARD_TREES];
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
    if (!blocked(x, z) && spots.every((spot) => Math.hypot(x - spot.x, z - spot.z) > 2.7))
      spots.push({ x, z });
  }
  // Garden groves.
  for (let i = 0; i < 26; i += 1) {
    const x = (rand() - 0.5) * 40;
    const z = 14 + rand() * 24;
    if (
      !blocked(x, z) &&
      Math.hypot(x - layout.fountain.x, z - layout.fountain.z) > 7.5 &&
      spots.every((spot) => Math.hypot(x - spot.x, z - spot.z) > 3.4)
    )
      spots.push({ x, z });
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
    const foliage = conifer
      ? '#237565'
      : rand() < 0.19
        ? '#ec9960'
        : rand() < 0.5
          ? '#6aa44e'
          : '#37895c';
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
      crowns.setColorAt(
        index * 3 + layer,
        color.set(foliage).multiplyScalar(0.68 + layer * 0.19 + rand() * 0.21),
      );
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
