/**
 * The people and the cat on the campus. Each actor owns its meshes and a tiny
 * animation rig (hips, knees, shoulders, elbows); the scene feeds it routes and statuses.
 */

import * as THREE from 'three';
import type { AgentVisualRole } from '../../AgentOfficeView/model';
import { createWalker, type Walker } from '../campus-crowd';
import { type Spot, sameSpot, type Vec2 } from '../campus-layout';
import type { CampusActivity } from '../campus-model';
import { stableHash } from '../campus-model';
import type { WorkstationMode } from '../campus-workstation';

const WALK_SPEED = 1.42;
const HIP_HEIGHT = 0.92;
const SKIN = ['#f1c7a5', '#e0ac85', '#c68863', '#9b6544', '#6e452c', '#f6d7c1'];
const HAIR = ['#2b1d14', '#5a3a22', '#8c5a2b', '#d6b26e', '#1c1c1c', '#a33b20', '#c9c9c9'];
const ROLE_SHIRT: Record<AgentVisualRole, string> = {
  leader: '#2f3a4f',
  builder: '#526b80',
  researcher: '#607660',
  reviewer: '#83594e',
  planner: '#716775',
  operator: '#a18c68',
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
  private readonly upperBody = new THREE.Group();
  private readonly legs: Array<{ root: THREE.Group; joint: THREE.Group }> = [];
  private readonly arms: Array<{ root: THREE.Group; joint: THREE.Group }> = [];
  private readonly head = new THREE.Group();
  private readonly mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.044, 0.105, 10),
    new THREE.MeshStandardMaterial({ color: '#b5ada0', roughness: 0.62 }),
  );
  private readonly shirt: THREE.MeshStandardMaterial;
  /** Position, route and velocity; the crowd step moves it, this actor animates it. */
  readonly walker: Walker;
  private final: Spot | undefined;
  private heading = 0;
  private phase: number;
  private readonly posturePhase: number;
  private seated = 0;
  private stride = 0;
  private keyboard = 0;
  private mouse = 0;
  private desk: Spot | undefined;
  activity: CampusActivity = 'break';
  workstation: WorkstationMode = 'off';
  /** The spot the actor is walking to, as last assigned. */
  goal: Spot | undefined;

  constructor(id: string, name: string, role: AgentVisualRole, isLeader: boolean) {
    this.id = id;
    this.walker = createWalker(id, 0, 0, 0.3, 0);
    this.root.name = `agent:${id}`;
    const hash = stableHash(name || id);
    this.phase = (hash % 100) / 10;
    this.posturePhase = this.phase;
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
    this.upperBody.position.y = HIP_HEIGHT;
    this.body.add(this.upperBody);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.34, 4, 12), this.shirt);
    torso.position.y = 1.2 - HIP_HEIGHT;
    torso.scale.set(1.15, 1, 0.72);
    torso.castShadow = true;
    this.upperBody.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 14), skin);
    head.castShadow = true;
    this.head.position.y = 1.66 - HIP_HEIGHT;
    this.head.add(head);
    this.upperBody.add(this.head);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.142, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      hair,
    );
    cap.position.set(0, 0.015, -0.01);
    cap.rotation.x = -0.25;
    this.head.add(cap);
    // Cushioned ear cups and band follow the head through work and break poses.
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.153, 0.014, 6, 16, Math.PI), shoe);
    band.position.y = 0.008;
    this.head.add(band);
    for (const side of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.06, 0.042, 10), shoe);
      pad.rotation.z = Math.PI / 2;
      pad.position.set(side * 0.144, -0.01, 0);
      this.head.add(pad);
    }
    if (isLeader) {
      const badge = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.075, 0.012),
        new THREE.MeshStandardMaterial({ color: '#d3cbc0', roughness: 0.72 }),
      );
      badge.position.set(0.095, 1.26 - HIP_HEIGHT, 0.14);
      this.upperBody.add(badge);
    }

    for (const side of [-1, 1]) {
      const leg = jointed(pants, 0.075, 0.44, 0.45);
      leg.root.position.set(side * 0.1, HIP_HEIGHT, 0);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.22), shoe);
      foot.position.set(0, -0.45, 0.05);
      leg.joint.add(foot);
      this.body.add(leg.root);
      this.legs.push(leg);
      const arm = jointed(this.shirt, 0.055, 0.3, 0.3);
      arm.root.position.set(side * 0.25, 1.44 - HIP_HEIGHT, 0);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), skin);
      hand.position.y = -0.31;
      arm.joint.add(hand);
      if (side === 1) {
        this.mug.position.set(0.035, -0.32, 0.06);
        this.mug.visible = false;
        arm.joint.add(this.mug);
      }
      this.upperBody.add(arm.root);
      this.arms.push(arm);
    }
  }

  get position(): THREE.Vector3 {
    return this.root.position;
  }

  get moving(): boolean {
    return this.walker.path.length > 0;
  }

  private get atDestination(): boolean {
    const spot = this.final;
    return (
      !!spot && !this.moving && Math.hypot(this.walker.x - spot.x, this.walker.z - spot.z) < 0.08
    );
  }

  at(spot: Spot): boolean {
    return (
      this.atDestination &&
      !!this.final &&
      sameSpot(this.final, spot) &&
      (spot.pose === 'stand' || this.seated >= 0.95)
    );
  }

  hasRouteTo(spot: Spot): boolean {
    return !!this.final && sameSpot(this.final, spot) && (this.moving || this.atDestination);
  }

  /** Where the label should float, in world space. */
  labelAnchor(target: THREE.Vector3): THREE.Vector3 {
    return target.set(
      this.root.position.x,
      this.root.position.y + 1.97 - this.seated * 0.37,
      this.root.position.z,
    );
  }

  setActivity(activity: CampusActivity, desk: Spot): void {
    this.activity = activity;
    this.desk = desk;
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
    this.walker.paused = false;
    this.walker.vx = 0;
    this.walker.vz = 0;
    this.walker.speed = 0;
    this.walker.stuck = 0;
    this.stride = 0;
    this.keyboard = 0;
    this.mouse = 0;
    this.heading = spot.facing;
    this.final = spot;
    this.seated = spot.pose === 'sit' ? 1 : 0;
  }

  /** Where a route starts: the seat itself (with its approach side) when getting up from it. */
  departure(): Vec2 | Spot {
    const here = { x: this.walker.x, z: this.walker.z };
    const origin = this.moving ? this.walker.origin : this.final;
    if (origin && Math.hypot(origin.x - here.x, origin.z - here.z) < 0.3)
      return { ...origin, ...here };
    return here;
  }

  walk(route: Vec2[], final: Spot): void {
    this.walker.origin = this.departure();
    this.walker.goal = final;
    this.walker.path = route.slice();
    this.walker.paused = this.seated > 0;
    this.walker.stuck = 0;
    this.final = final;
  }

  waitForRoute(): void {
    const from = this.departure();
    this.walker.path = [];
    this.walker.origin = from;
    this.walker.goal = undefined;
    this.walker.paused = false;
    this.walker.speed = 0;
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
    let facingSeat = false;
    if (this.atDestination && this.final) {
      this.heading = turnTowards(this.heading, this.final.facing, dt * 5);
      facingSeat = Math.abs(this.heading - this.final.facing) < 0.12;
    } else if (walking) {
      this.heading = turnTowards(this.heading, Math.atan2(this.walker.vx, this.walker.vz), dt * 8);
    }
    const sitting = facingSeat && this.final?.pose === 'sit';
    this.seated = approach(this.seated, sitting ? 1 : 0, dt * 2.4);
    this.walker.paused = this.moving && this.seated > 0;
    const next = this.walker.path[0];
    if (next && !this.walker.paused) {
      const distance = Math.hypot(next.x - pos.x, next.z - pos.z);
      const pace =
        this.walker.path.length === 1
          ? Math.min(WALK_SPEED, Math.max(0.28, Math.sqrt(distance * 3.5)))
          : WALK_SPEED;
      this.walker.speed = approach(this.walker.speed, pace, dt * 2.9);
    } else this.walker.speed = 0;
    const ground = groundAt(pos.x, pos.z);
    pos.y = reducedMotion ? ground : approach(pos.y, ground, dt * 4);
    this.root.rotation.y = this.heading;

    if (walking) this.phase += dt * speed * 5.3;
    this.stride = reducedMotion
      ? 0
      : approach(this.stride, Math.min(1, speed / WALK_SPEED), dt * 6);
    const swing = Math.sin(this.phase) * this.stride;
    const s = THREE.MathUtils.smoothstep(this.seated, 0, 1);
    this.body.position.y = -0.37 * s + Math.abs(swing) * 0.035;
    this.upperBody.rotation.x = reducedMotion ? 0 : 0.52 * s * (1 - s) + 0.035 * this.stride;
    this.legs.forEach((leg, index) => {
      const sign = index === 0 ? 1 : -1;
      leg.root.rotation.x = swing * 0.55 * sign * (1 - s) - (Math.PI / 2) * s;
      leg.joint.rotation.x = Math.max(0, -swing * sign) * 0.6 * (1 - s) + (Math.PI / 2) * s;
    });
    const atDesk = !reducedMotion && this.desk && this.at(this.desk);
    this.keyboard = approach(
      this.keyboard,
      atDesk && this.workstation === 'editing' ? 1 : 0,
      dt * 4,
    );
    this.mouse = approach(this.mouse, atDesk && this.workstation === 'reading' ? 1 : 0, dt * 4);
    this.upperBody.rotation.x += this.keyboard * 0.12 + this.mouse * 0.13;
    const look = time + this.posturePhase;
    const resting = sitting && s > 0.97 && this.activity === 'break';
    const sipTime = look % 18;
    const sip =
      resting && !reducedMotion && sipTime < 2.4 ? Math.sin((Math.PI * sipTime) / 2.4) ** 2 : 0;
    this.mug.visible = resting;
    this.head.rotation.y =
      Math.sin(look * 0.43) * (resting && !reducedMotion ? 0.23 : this.mouse * 0.09);
    this.head.rotation.x =
      this.keyboard * (0.06 + Math.sin(look * 0.72) * 0.045) +
      this.mouse * (0.025 + Math.sin(look * 1.1) * 0.025) +
      sip * 0.08;
    this.arms.forEach((arm, index) => {
      const sign = index === 0 ? -1 : 1;
      const pointer = index === 1 ? this.mouse : 0;
      const tap = Math.sin(look * 13 + index * 1.7) * (0.045 + 0.02 * Math.sin(look * 3));
      const scroll = Math.max(0, Math.sin(look * 1.8) - 0.72) * 0.1;
      arm.root.rotation.x =
        swing * 0.5 * sign * (1 - s) - 0.25 * s - 0.47 * this.keyboard - 0.65 * pointer;
      arm.root.rotation.z = 0.26 * pointer - sign * 0.17 * this.keyboard;
      arm.joint.rotation.x = -(
        0.15 +
        0.7 * s +
        (0.17 + tap) * this.keyboard +
        (-0.05 + scroll) * pointer
      );
      if (index === 1 && resting) {
        arm.root.rotation.x -= 0.12 + sip * 0.47;
        arm.joint.rotation.x -= 0.18 + sip * 0.8;
        this.mug.rotation.x = -(arm.root.rotation.x + arm.joint.rotation.x);
      }
    });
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
