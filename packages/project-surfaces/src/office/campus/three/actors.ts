/**
 * The people, the cat and the mail on the campus. Each actor owns its meshes and a tiny
 * animation rig (hips, knees, shoulders, elbows); the scene feeds it routes and statuses.
 */

import * as THREE from 'three';
import type { AgentVisualRole } from '../../AgentOfficeView/model';
import { createWalker, type Walker } from '../campus-crowd';
import type { Spot, Vec2 } from '../campus-layout';
import type { CampusActivity } from '../campus-model';
import { stableHash } from '../campus-model';

const WALK_SPEED = 1.45;
const SKIN = ['#f1c7a5', '#e0ac85', '#c68863', '#9b6544', '#6e452c', '#f6d7c1'];
const HAIR = ['#2b1d14', '#5a3a22', '#8c5a2b', '#d6b26e', '#1c1c1c', '#a33b20', '#c9c9c9'];
const ROLE_SHIRT: Record<AgentVisualRole, string> = {
  leader: '#2f3a4f',
  builder: '#2f7dd1',
  researcher: '#2c9c74',
  reviewer: '#c0533b',
  planner: '#8a5cc7',
  operator: '#d39b2a',
};
const STATUS_COLOR: Record<CampusActivity, string> = {
  working: '#35d07f',
  blocked: '#ff4d4f',
  break: '#f5b942',
  away: '#8b8f96',
};

function limb(material: THREE.Material, radius: number, length: number): THREE.Group {
  const pivot = new THREE.Group();
  const geometry = new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 10);
  const part = new THREE.Mesh(geometry, material);
  part.position.y = -length / 2;
  part.castShadow = true;
  pivot.add(part);
  return pivot;
}

function jointed(material: THREE.Material, radius: number, upper: number, lower: number) {
  const root = limb(material, radius, upper);
  const joint = limb(material, radius * 0.9, lower);
  joint.position.y = -upper;
  root.add(joint);
  return { root, joint };
}

export class PersonActor {
  readonly root = new THREE.Group();
  readonly id: string;
  private readonly body = new THREE.Group();
  private readonly legs: Array<{ root: THREE.Group; joint: THREE.Group }> = [];
  private readonly arms: Array<{ root: THREE.Group; joint: THREE.Group }> = [];
  private readonly orb: THREE.Mesh;
  private readonly orbMaterial: THREE.MeshStandardMaterial;
  private readonly selection: THREE.Mesh;
  private readonly shirt: THREE.MeshStandardMaterial;
  /** Position, route and velocity; the crowd step moves it, this actor animates it. */
  readonly walker: Walker;
  private final: Spot | undefined;
  private heading = 0;
  private phase = Math.random() * 10;
  private seated = 0;
  activity: CampusActivity = 'break';
  typing = false;
  /** The door of the room the actor is in (undefined outdoors). */
  door: Vec2 | undefined;
  /** The spot the actor is walking to, as last assigned. */
  goal: Spot | undefined;

  constructor(id: string, name: string, role: AgentVisualRole, isLeader: boolean) {
    this.id = id;
    this.walker = createWalker(id, 0, 0, 0.3, WALK_SPEED);
    this.root.name = `agent:${id}`;
    const hash = stableHash(name || id);
    const skin = new THREE.MeshStandardMaterial({
      color: SKIN[hash % SKIN.length] ?? '#e0ac85',
      roughness: 0.75,
    });
    const hair = new THREE.MeshStandardMaterial({
      color: HAIR[(hash >>> 3) % HAIR.length] ?? '#2b1d14',
      roughness: 0.9,
    });
    this.shirt = new THREE.MeshStandardMaterial({ color: ROLE_SHIRT[role], roughness: 0.85 });
    const pants = new THREE.MeshStandardMaterial({
      color: (hash >>> 5) % 2 ? '#2a3140' : '#4a4038',
      roughness: 0.9,
    });
    const shoe = new THREE.MeshStandardMaterial({ color: '#1d1d1f', roughness: 0.6 });

    this.root.add(this.body);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.34, 4, 12), this.shirt);
    torso.position.y = 1.2;
    torso.scale.set(1.15, 1, 0.72);
    torso.castShadow = true;
    this.body.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 14), skin);
    head.position.y = 1.66;
    head.castShadow = true;
    this.body.add(head);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.142, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      hair,
    );
    cap.position.set(0, 1.675, -0.01);
    cap.rotation.x = -0.25;
    this.body.add(cap);
    if (isLeader) {
      const badge = new THREE.Mesh(
        new THREE.TorusGeometry(0.15, 0.025, 8, 24),
        new THREE.MeshStandardMaterial({ color: '#e8b93c', metalness: 0.8, roughness: 0.3 }),
      );
      badge.position.y = 1.45;
      badge.rotation.x = Math.PI / 2;
      this.body.add(badge);
    }

    for (const side of [-1, 1]) {
      const leg = jointed(pants, 0.075, 0.44, 0.45);
      leg.root.position.set(side * 0.1, 0.92, 0);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.22), shoe);
      foot.position.set(0, -0.45, 0.05);
      leg.joint.add(foot);
      this.body.add(leg.root);
      this.legs.push(leg);
      const arm = jointed(this.shirt, 0.055, 0.3, 0.3);
      arm.root.position.set(side * 0.25, 1.44, 0);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), skin);
      hand.position.y = -0.31;
      arm.joint.add(hand);
      this.body.add(arm.root);
      this.arms.push(arm);
    }

    this.orbMaterial = new THREE.MeshStandardMaterial({
      color: '#111111',
      emissive: STATUS_COLOR.working,
      emissiveIntensity: 1.6,
    });
    this.orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), this.orbMaterial);
    this.orb.position.y = 2.05;
    this.body.add(this.orb);

    this.selection = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.52, 32),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.selection.rotation.x = -Math.PI / 2;
    this.selection.position.y = 0.02;
    this.selection.visible = false;
    this.root.add(this.selection);
  }

  get position(): THREE.Vector3 {
    return this.root.position;
  }

  get moving(): boolean {
    return this.walker.path.length > 0;
  }

  /** Where the current route ends. */
  get destination(): Spot | undefined {
    return this.final;
  }

  /** Where the label should float, in world space. */
  labelAnchor(target: THREE.Vector3): THREE.Vector3 {
    return target.set(
      this.root.position.x,
      this.root.position.y + 2.35 - this.seated * 0.37,
      this.root.position.z,
    );
  }

  setSelected(selected: boolean): void {
    this.selection.visible = selected;
  }

  setActivity(activity: CampusActivity, typing: boolean): void {
    this.activity = activity;
    this.typing = typing;
    this.orbMaterial.emissive.set(STATUS_COLOR[activity]);
    this.orb.visible = activity === 'working' || activity === 'blocked';
    this.root.visible = activity !== 'away';
  }

  /** Teleports (first placement, reduced motion). */
  place(spot: Spot): void {
    this.root.position.set(spot.x, this.root.position.y, spot.z);
    this.walker.x = spot.x;
    this.walker.z = spot.z;
    this.walker.path = [];
    this.walker.origin = undefined;
    this.walker.goal = spot;
    this.heading = spot.facing;
    this.final = spot;
    this.seated = spot.pose === 'sit' ? 1 : 0;
  }

  /** Where a route starts: the seat itself (with its approach side) when getting up from it. */
  departure(): Vec2 | Spot {
    const seat = this.final;
    const here = { x: this.walker.x, z: this.walker.z };
    if (
      seat &&
      this.walker.path.length === 0 &&
      Math.hypot(seat.x - here.x, seat.z - here.z) < 0.3
    ) {
      return { ...seat, ...here };
    }
    return here;
  }

  walk(route: Vec2[], final: Spot): void {
    this.walker.origin = this.departure();
    this.walker.goal = final;
    this.walker.path = route.slice();
    this.walker.stuck = 0;
    this.final = final;
  }

  update(
    dt: number,
    time: number,
    groundAt: (x: number, z: number) => number,
    reducedMotion: boolean,
  ): void {
    const pos = this.root.position;
    pos.x = this.walker.x;
    pos.z = this.walker.z;
    const speed = Math.hypot(this.walker.vx, this.walker.vz);
    const walking = speed > 0.08;
    if (walking) {
      this.heading = turnTowards(this.heading, Math.atan2(this.walker.vx, this.walker.vz), dt * 8);
    } else if (this.walker.path.length === 0 && this.final) {
      this.heading = turnTowards(this.heading, this.final.facing, dt * 5);
    }
    const sitting = !walking && this.walker.path.length === 0 && this.final?.pose === 'sit';
    this.seated = approach(this.seated, sitting ? 1 : 0, dt * 3);
    pos.y = approach(pos.y, groundAt(pos.x, pos.z), dt * 4);
    this.root.rotation.y = this.heading;

    if (walking) this.phase += dt * 7.5 * Math.min(1.2, speed / WALK_SPEED + 0.2);
    const swing = walking && !reducedMotion ? Math.sin(this.phase) : 0;
    const s = this.seated;
    this.body.position.y = -0.37 * s + (walking ? Math.abs(Math.sin(this.phase)) * 0.04 : 0);
    this.legs.forEach((leg, index) => {
      const sign = index === 0 ? 1 : -1;
      leg.root.rotation.x = swing * 0.55 * sign * (1 - s) - (Math.PI / 2) * s;
      leg.joint.rotation.x = Math.max(0, -swing * sign) * 0.6 * (1 - s) + (Math.PI / 2) * s;
    });
    const typing = this.typing && s > 0.8 && !reducedMotion;
    this.arms.forEach((arm, index) => {
      const sign = index === 0 ? -1 : 1;
      const tap = typing ? Math.sin(time * 14 + index * 1.7) * 0.06 : 0;
      arm.root.rotation.x = swing * 0.5 * sign * (1 - s) - (typing ? 0.55 : 0.25 * s);
      arm.joint.rotation.x = -(typing ? 1.15 + tap : 0.15 + 0.7 * s);
    });
    if (this.orb.visible) {
      this.orb.position.y = 2.05 + (reducedMotion ? 0 : Math.sin(time * 2.4) * 0.05);
      this.orb.rotation.y = time * 1.5;
      const pulse = this.activity === 'blocked' ? 1.4 + Math.sin(time * 6) * 0.8 : 1.4;
      this.orbMaterial.emissiveIntensity = reducedMotion ? 1.4 : pulse;
    }
  }
}

function approach(value: number, target: number, step: number): number {
  return Math.abs(target - value) <= step ? target : value + Math.sign(target - value) * step;
}

function turnTowards(current: number, target: number, step: number): number {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return Math.abs(delta) <= step ? target : current + Math.sign(delta) * step;
}

/** The office cat: strolls between garden spots, sits a while, swishes its tail. */
export class CatActor {
  readonly root = new THREE.Group();
  private readonly legs: THREE.Object3D[] = [];
  private readonly tail = new THREE.Group();
  private readonly head = new THREE.Group();
  /** Position and route; the crowd step moves it. */
  readonly walker: Walker = createWalker('cat', 3, 10, 0.22, 0.95);
  private target: Vec2 | undefined;
  private restUntil = 0;
  private heading = 0;
  private phase = 0;
  private visit = 0;

  constructor() {
    this.root.name = 'cat';
    const fur = new THREE.MeshStandardMaterial({ color: '#d8822f', roughness: 0.9 });
    const cream = new THREE.MeshStandardMaterial({ color: '#f3e3cc', roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: '#2a1d14', roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), fur);
    body.scale.set(0.8, 0.75, 1.5);
    body.position.y = 0.3;
    body.castShadow = true;
    this.root.add(body);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), cream);
    belly.scale.set(0.9, 0.6, 1.6);
    belly.position.set(0, 0.24, 0.02);
    this.root.add(belly);
    this.head.position.set(0, 0.44, 0.3);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), fur);
    skull.castShadow = true;
    this.head.add(skull);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 6), fur);
      ear.position.set(side * 0.065, 0.11, -0.01);
      this.head.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), dark);
      eye.position.set(side * 0.045, 0.02, 0.105);
      this.head.add(eye);
    }
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), cream);
    muzzle.position.set(0, -0.03, 0.1);
    this.head.add(muzzle);
    this.root.add(this.head);
    for (const [x, z] of [
      [-0.09, 0.18],
      [0.09, 0.18],
      [-0.09, -0.18],
      [0.09, -0.18],
    ] as const) {
      const leg = new THREE.Group();
      leg.position.set(x, 0.24, z);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.028, 0.24, 6), fur);
      shin.position.y = -0.12;
      shin.castShadow = true;
      leg.add(shin);
      this.root.add(leg);
      this.legs.push(leg);
    }
    this.tail.position.set(0, 0.36, -0.28);
    let parent: THREE.Object3D = this.tail;
    for (let i = 0; i < 4; i += 1) {
      const segment = new THREE.Group();
      segment.position.set(0, i === 0 ? 0 : 0.11, 0);
      const piece = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.028, 0.12, 6),
        i === 3 ? dark : fur,
      );
      piece.position.y = 0.055;
      segment.add(piece);
      segment.rotation.x = i === 0 ? -0.9 : 0.25;
      parent.add(segment);
      parent = segment;
    }
    this.root.add(this.tail);
  }

  /**
   * Picks the next stroll when rested; the crowd step moves the walker. `plan` finds a route
   * (undefined when the spot cannot be reached, and the cat picks another next time).
   */
  update(
    dt: number,
    time: number,
    spots: Vec2[],
    visitors: Vec2[],
    reducedMotion: boolean,
    plan: (from: Vec2, to: Vec2) => Vec2[] | undefined,
  ): void {
    const pos = this.root.position;
    const walker = this.walker;
    if (walker.path.length === 0 && this.target) {
      this.target = undefined;
      this.restUntil = time + 4 + Math.random() * 8;
    }
    if (!this.target && time >= this.restUntil) {
      // Every third outing the cat goes to sit by someone on a break.
      this.visit += 1;
      const pool = this.visit % 3 === 0 && visitors.length > 0 ? visitors : spots;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      const goal = pick
        ? { x: pick.x + (pool === visitors ? 0.8 : 0), z: pick.z + (pool === visitors ? 0.6 : 0) }
        : undefined;
      const route = goal ? plan({ x: walker.x, z: walker.z }, goal) : undefined;
      if (goal && route) {
        if (reducedMotion) {
          walker.x = goal.x;
          walker.z = goal.z;
          this.restUntil = time + 6;
        } else {
          this.target = goal;
          walker.origin = { x: walker.x, z: walker.z };
          walker.goal = goal;
          walker.path = route;
        }
      } else {
        this.restUntil = time + 2;
      }
    }
    pos.x = walker.x;
    pos.z = walker.z;
    const speed = Math.hypot(walker.vx, walker.vz);
    const walking = speed > 0.05;
    if (walking) this.heading = turnTowards(this.heading, Math.atan2(walker.vx, walker.vz), dt * 6);
    this.root.rotation.y = this.heading;
    if (walking) this.phase += dt * 11;
    this.legs.forEach((leg, index) => {
      leg.rotation.x = walking
        ? Math.sin(this.phase + (index % 2 === index >> 1 ? 0 : Math.PI)) * 0.5
        : 0;
    });
    // Sitting: haunches down, head looks around.
    const sit = walking ? 0 : 1;
    this.root.children[0]?.rotation.set(-0.35 * sit, 0, 0);
    this.head.rotation.y = reducedMotion ? 0 : Math.sin(time * 0.6) * 0.5 * sit;
    this.tail.rotation.z = reducedMotion ? 0 : Math.sin(time * (walking ? 6 : 2)) * 0.35;
  }

  get position(): THREE.Vector3 {
    return this.root.position;
  }
}

/**
 * A letter in flight along a polyline at constant speed. The scene builds the polyline so
 * every leg is either vertical or above the roofs and trees, which keeps letters out of walls,
 * canopies and crowns.
 */
export class EnvelopeActor {
  readonly root = new THREE.Group();
  private points: THREE.Vector3[] = [];
  private leg = 0;
  private travelled = 0;
  done = false;

  constructor(material: THREE.Material, seal: THREE.Material) {
    const paper = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.02, 0.24), material);
    paper.castShadow = true;
    this.root.add(paper);
    const stamp = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.025, 12), seal);
    stamp.position.y = 0.012;
    this.root.add(stamp);
    // Larger than life so mail reads from the overview camera.
    this.root.scale.setScalar(2.2);
  }

  fly(points: THREE.Vector3[]): void {
    this.points = points.map((point) => point.clone());
    this.leg = 0;
    this.travelled = 0;
    this.done = this.points.length < 2;
    if (this.points[0]) this.root.position.copy(this.points[0]);
  }

  update(dt: number, time: number): void {
    if (this.done) return;
    let budget = ENVELOPE_SPEED * dt;
    while (budget > 0) {
      const from = this.points[this.leg];
      const to = this.points[this.leg + 1];
      if (!from || !to) {
        this.done = true;
        return;
      }
      const length = from.distanceTo(to);
      const left = length - this.travelled;
      if (budget < left) {
        this.travelled += budget;
        this.root.position.lerpVectors(from, to, length > 0 ? this.travelled / length : 1);
        budget = 0;
      } else {
        budget -= left;
        this.leg += 1;
        this.travelled = 0;
        this.root.position.copy(to);
      }
    }
    // A gentle flutter; it never moves the letter off its safe line by more than a hand.
    this.root.rotation.y += dt * 3;
    this.root.rotation.z = Math.sin(time * 6) * 0.25;
  }
}

/** Metres per second for letters in flight. */
const ENVELOPE_SPEED = 9;
