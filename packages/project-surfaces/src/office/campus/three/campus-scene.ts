/**
 * The campus scene controller: owns the renderer, camera, world and actors, reconciles them
 * against each new campus model, and runs the frame loop (paused while the tab or the view is
 * hidden). React never re-renders per frame — labels are DOM nodes the loop positions itself.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { stepCrowd, type Walker } from '../campus-crowd';
import type { Spot, Vec2 } from '../campus-layout';
import type { MailDelivery } from '../campus-mail';
import type { CampusAgent, CampusModel } from '../campus-model';
import { buildCampusNav, type NavGrid } from '../campus-nav';
import { CatActor, EnvelopeActor, PersonActor } from './actors';
import {
  animateDoors,
  animateSpray,
  animateSteam,
  approach,
  disposeTree,
  isDescendant,
  letterRoute,
  ownerName,
  paletteMaterials,
  placeLabels,
  SCREEN_LOOK,
  standingCells,
} from './effects';
import { createPalette, type Palette } from './kit';
import {
  buildKitchen,
  buildOffice,
  buildPostOffice,
  buildServerHall,
  type CampusSigns,
  type KitchenHandles,
  type OfficeHandles,
  type PostOfficeHandles,
  type ServerHallHandles,
  type SlidingDoor,
} from './rooms';
import { type CampusTimeMode, createSkyRig, modeHour, type SkyRig } from './sky';
import { buildWorld, type WorldHandles } from './world';

export type CampusSelection =
  | { kind: 'agent'; id: string }
  | { kind: 'office'; id: string }
  | { kind: 'rack'; id: string }
  | { kind: 'mailbox'; id: 'mailbox' };

export interface CampusSceneOptions {
  onSelect(selection: CampusSelection | null): void;
  reducedMotion: boolean;
  signs: CampusSigns;
}

const DAY_FOG = new THREE.Color('#c9d7e3');
const NIGHT_FOG = new THREE.Color('#0b1220');

interface StructureSet {
  key: string;
  nav: NavGrid;
  doors: SlidingDoor[];
  world: WorldHandles;
  offices: Map<string, OfficeHandles>;
  kitchen: KitchenHandles;
  servers: ServerHallHandles;
  post: PostOfficeHandles;
  root: THREE.Group;
}

export class CampusScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly palette: Palette;
  private readonly skyRig: SkyRig;
  private readonly envTarget: THREE.WebGLRenderTarget;
  private readonly timer = new THREE.Timer();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly people = new Map<string, PersonActor>();
  private readonly cat = new CatActor();
  private readonly envelopes: EnvelopeActor[] = [];
  private readonly envelopePaper = new THREE.MeshStandardMaterial({
    color: '#f8f5ee',
    roughness: 0.7,
  });
  private readonly envelopeSeal = new THREE.MeshStandardMaterial({
    color: '#c2352b',
    roughness: 0.5,
  });
  private readonly labels = new Map<string, HTMLElement>();
  private readonly steam: THREE.Points;
  private structures: StructureSet | undefined;
  private model: CampusModel | undefined;
  private frame = 0;
  private running = false;
  private visible = true;
  private disposed = false;
  private timeMode: CampusTimeMode = 'auto';
  private night = 0;
  private lastSkyAt = -Infinity;
  private selected: CampusSelection | null = null;
  private follow = false;
  private unread = 0;
  private populated = false;
  /** People who may keep walking after a rebuild (they stand on free ground). */
  private readonly resettle = new Set<string>();
  private downAt: { x: number; y: number } | undefined;
  private readonly resizeObserver: ResizeObserver;
  private readonly intersectionObserver: IntersectionObserver | undefined;
  private readonly tmp = new THREE.Vector3();

  constructor(
    private readonly container: HTMLElement,
    private readonly options: CampusSceneOptions,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.62;
    this.renderer.shadowMap.enabled = true;
    // r187 removed PCFSoftShadowMap; PCF is filtered (soft) by default now.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'campus-canvas';
    container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.35;
    this.scene.fog = new THREE.Fog('#c9d7e3', 140, 520);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 6000);
    this.camera.position.set(34, 46, 62);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, -6);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = 1.38;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 190;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener('start', () => {
      this.follow = false;
    });

    this.palette = createPalette();
    this.skyRig = createSkyRig(this.scene, 70);
    this.scene.add(this.cat.root);
    this.cat.root.position.set(3, 0, 10);

    const steamPositions = new Float32Array(24 * 3);
    this.steam = new THREE.Points(
      new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.BufferAttribute(steamPositions, 3),
      ),
      new THREE.PointsMaterial({
        color: '#ffffff',
        size: 0.07,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    this.steam.frustumCulled = false;
    this.scene.add(this.steam);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    if (typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver((entries) => {
        this.visible = entries.some((entry) => entry.isIntersecting);
        this.syncLoop();
      });
      this.intersectionObserver.observe(container);
    }
    this.resize();
    this.syncLoop();
  }

  setTimeMode(mode: CampusTimeMode): void {
    this.timeMode = mode;
    this.lastSkyAt = -Infinity;
  }

  /** Binds (or unbinds, with null) a DOM label the loop keeps over an anchor. */
  bindLabel(id: string, element: HTMLElement | null): void {
    if (element) this.labels.set(id, element);
    else this.labels.delete(id);
  }

  select(selection: CampusSelection | null, follow = false): void {
    this.selected = selection;
    this.follow = follow && selection?.kind === 'agent';
    for (const [id, person] of this.people)
      person.setSelected(selection?.kind === 'agent' && selection.id === id);
    if (selection && !follow) this.focus(selection);
  }

  /** Back to the overview shot. */
  overview(): void {
    this.follow = false;
    this.flyTo(new THREE.Vector3(0, 0, -6), new THREE.Vector3(34, 46, 62));
  }

  update(model: CampusModel, unread: number): void {
    this.model = model;
    this.unread = unread;
    if (!this.structures || this.structures.key !== model.layoutKey) this.rebuild(model);
    const structures = this.structures;
    if (!structures) return;

    // People: create, retire, and walk towards their targets.
    const live = new Set(model.agents.map((agent) => agent.id));
    for (const [id, person] of this.people) {
      if (!live.has(id)) {
        this.scene.remove(person.root);
        disposeTree(person.root);
        this.people.delete(id);
      }
    }
    for (const agent of model.agents) {
      let person = this.people.get(agent.id);
      const fresh = !person;
      if (!person) {
        person = new PersonActor(agent.id, agent.name, agent.role, agent.isLeader);
        this.people.set(agent.id, person);
        this.scene.add(person.root);
        person.setSelected(this.selected?.kind === 'agent' && this.selected.id === agent.id);
      }
      person.setActivity(agent.activity, agent.activity === 'working' && agent.zone === 'desk');
      this.steer(person, agent, fresh);
    }

    // Monitors follow their owner's state.
    for (const office of model.offices) {
      const handles = structures.offices.get(office.id);
      if (!handles) continue;
      handles.desks.forEach((desk, index) => {
        const agent = office.agents[index];
        const look = SCREEN_LOOK[agent ? agent.activity : 'away'];
        desk.screen.emissive.set(look.color);
        desk.screen.emissiveIntensity = look.intensity;
        desk.screen.userData.base = look.intensity;
        desk.lamp.userData.on = Boolean(agent && agent.activity !== 'away');
      });
    }

    // Racks: one per model in use; LEDs scale with how many agents on it are busy.
    structures.servers.racks.forEach((rack, index) => {
      const machine = model.machines[index];
      rack.face.userData.base = machine ? 0.35 + Math.min(1.2, machine.busy * 0.35) : 0.04;
      rack.face.userData.busy = machine?.busy ?? 0;
      rack.beacon.emissive.set(machine ? (machine.busy > 0 ? '#3dff8f' : '#f5b942') : '#000000');
      rack.beacon.emissiveIntensity = machine ? 1.6 : 0;
    });

    this.populated = true;
    // Redraw the sign (a texture upload) only when the count changes.
    if (structures.post.sign.texture.userData.unread !== unread) {
      structures.post.sign.texture.userData.unread = unread;
      const { signs } = this.options;
      structures.post.sign.draw(
        signs.postOffice,
        unread > 0 ? signs.unread(unread) : signs.allRead,
        '#c2352b',
      );
    }
    this.syncLoop();
  }

  /** Sends envelopes for new mail: sender desk → post office → recipient desk. */
  deliver(deliveries: MailDelivery[]): void {
    const post = this.structures?.post;
    if (!post || this.options.reducedMotion) return;
    for (const delivery of deliveries) {
      const from = delivery.source ? this.people.get(delivery.source) : undefined;
      const to = delivery.target ? this.people.get(delivery.target) : undefined;
      const points = letterRoute(post.slot, from?.position, to?.position);
      const envelope = new EnvelopeActor(this.envelopePaper, this.envelopeSeal);
      envelope.fly(points);
      this.envelopes.push(envelope);
      this.scene.add(envelope.root);
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.intersectionObserver?.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    this.controls.dispose();
    disposeTree(this.scene);
    this.envTarget.dispose();
    this.palette.screenTexture.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    canvas.remove();
    this.labels.clear();
  }

  // ── internals ────────────────────────────────────────────────────────────

  private rebuild(model: CampusModel): void {
    if (this.structures) {
      this.scene.remove(this.structures.root);
      disposeTree(
        this.structures.root,
        new Set<THREE.Material | THREE.Texture>(paletteMaterials(this.palette)),
      );
    }
    const root = new THREE.Group();
    const world = buildWorld(this.palette, model.layout);
    root.add(world.group);
    const offices = new Map<string, OfficeHandles>();
    for (const office of model.offices) {
      const handles = buildOffice(this.palette, office);
      offices.set(office.id, handles);
      root.add(handles.group);
    }
    const { signs } = this.options;
    const kitchen = buildKitchen(this.palette, model.layout, signs);
    const servers = buildServerHall(this.palette, model.layout, signs);
    const post = buildPostOffice(this.palette, model.layout.mailbox, signs);
    root.add(kitchen.group, servers.group, post.group);
    this.scene.add(root);
    const nav = buildCampusNav(model.layout, world.trunks);
    const doors = [
      ...[...offices.values()].map((office) => office.door),
      kitchen.door,
      servers.door,
    ];
    this.structures = {
      key: model.layoutKey,
      nav,
      doors,
      world,
      offices,
      kitchen,
      servers,
      post,
      root,
    };
    // The cat may now stand inside something new; move it to the nearest free ground.
    const catSpot = nav.nearestWalkable({ x: this.cat.walker.x, z: this.cat.walker.z }, 12);
    if (catSpot) {
      this.cat.walker.x = catSpot.x;
      this.cat.walker.z = catSpot.z;
      this.cat.walker.path = [];
    }
    const extent = Math.max(model.layout.bounds.halfWidth, model.layout.bounds.halfDepth);
    const shadow = this.skyRig.sun.shadow.camera;
    shadow.left = -extent;
    shadow.right = extent;
    shadow.top = extent;
    shadow.bottom = -extent;
    shadow.updateProjectionMatrix();
    // The buildings changed. Whoever stands on free ground walks on to their spot; anyone the
    // new walls or desks now enclose is placed there directly.
    this.resettle.clear();
    for (const person of this.people.values()) {
      if (nav.walkable(person.walker.x, person.walker.z)) this.resettle.add(person.id);
      person.goal = undefined;
    }
    this.lastSkyAt = -Infinity;
  }

  private steer(person: PersonActor, agent: CampusAgent, fresh: boolean): void {
    const goal = agent.target;
    if (person.goal && sameSpot(person.goal, goal)) return;
    const reduced = this.options.reducedMotion;
    if (fresh && this.populated && !reduced) {
      // A newcomer walks in from the plaza.
      person.place({ x: 0, z: 9.5, facing: Math.PI, pose: 'stand' });
      this.route(person, goal);
    } else if (fresh || reduced || (!person.goal && !this.resettle.has(person.id))) {
      // First look, reduced motion, or enclosed by a rebuild: no walking through walls.
      person.place(goal);
    } else {
      this.route(person, goal);
    }
    this.resettle.delete(person.id);
    person.goal = goal;
    person.door = agent.targetDoor;
  }

  /** Plans a walk on the navigation grid; with no route at all, the person waits in place. */
  private route(person: PersonActor, goal: Spot, avoid?: ReadonlySet<number>): void {
    const nav = this.structures?.nav;
    if (!nav) {
      person.place(goal);
      return;
    }
    const from = person.departure();
    const path = nav.findPath(from, goal, avoid) ?? (avoid ? nav.findPath(from, goal) : undefined);
    if (path) person.walk(path, goal);
    else person.walk([], goal);
  }

  private walkers(): Walker[] {
    const list: Walker[] = [this.cat.walker];
    for (const person of this.people.values()) if (person.root.visible) list.push(person.walker);
    return list;
  }

  private groundAt = (x: number, z: number): number => {
    const layout = this.model?.layout;
    if (!layout) return 0;
    for (const b of layout.buildings) {
      if (Math.abs(x - b.center.x) <= b.width / 2 && Math.abs(z - b.center.z) <= b.depth / 2)
        return 0.15;
    }
    for (const a of [layout.kitchen, layout.servers]) {
      if (Math.abs(x - a.center.x) <= a.width / 2 && Math.abs(z - a.center.z) <= a.depth / 2)
        return 0.15;
    }
    return Math.hypot(x - layout.mailbox.x, z - layout.mailbox.z) < 4.2 ? 0.12 : 0;
  };

  private focus(selection: CampusSelection): void {
    const at = this.anchorOf(selection);
    if (!at) return;
    const offset = this.camera.position
      .clone()
      .sub(this.controls.target)
      .setLength(selection.kind === 'agent' ? 18 : 30);
    this.flyTo(at.clone().setY(0), at.clone().setY(0).add(offset));
  }

  private anchorOf(selection: CampusSelection): THREE.Vector3 | undefined {
    const model = this.model;
    if (!model) return undefined;
    if (selection.kind === 'agent') return this.people.get(selection.id)?.position.clone();
    if (selection.kind === 'office') {
      const office = model.offices.find((o) => o.id === selection.id);
      return office ? new THREE.Vector3(office.slot.center.x, 0, office.slot.center.z) : undefined;
    }
    if (selection.kind === 'rack') {
      const machine = model.machines.find((m) => m.id === selection.id);
      return machine ? new THREE.Vector3(machine.spot.x, 0, machine.spot.z) : undefined;
    }
    return new THREE.Vector3(model.layout.mailbox.x, 0, model.layout.mailbox.z);
  }

  private flight:
    | { from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; t: number }
    | undefined;

  private flyTo(target: THREE.Vector3, position: THREE.Vector3): void {
    if (this.options.reducedMotion) {
      this.controls.target.copy(target);
      this.camera.position.copy(position);
      return;
    }
    this.flight = {
      from: [this.controls.target.clone(), this.camera.position.clone()],
      to: [target, position],
      t: 0,
    };
    this.syncLoop();
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.container;
    if (clientWidth < 2 || clientHeight < 2) return;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderOnce();
  }

  private syncLoop(): void {
    const shouldRun = !this.disposed && this.visible && !document.hidden;
    if (shouldRun && !this.running) {
      this.running = true;
      // Resume without a giant first step after a pause.
      this.timer.update();
      this.frame = requestAnimationFrame(this.tick);
    } else if (!shouldRun && this.running) {
      this.running = false;
      cancelAnimationFrame(this.frame);
    }
  }

  private renderOnce(): void {
    if (!this.disposed) this.renderer.render(this.scene, this.camera);
  }

  private tick = (timestamp: number): void => {
    if (!this.running) return;
    this.timer.update(timestamp);
    const dt = Math.min(0.1, this.timer.getDelta());
    const time = this.timer.getElapsed();
    this.step(dt, time);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
    this.frame = requestAnimationFrame(this.tick);
  };

  private step(dt: number, time: number): void {
    const reduced = this.options.reducedMotion;
    const structures = this.structures;
    if (time - this.lastSkyAt > 10 || this.lastSkyAt === -Infinity) {
      this.lastSkyAt = time;
      this.night = this.skyRig.apply(modeHour(this.timeMode, new Date()));
      const night = this.night;
      this.renderer.toneMappingExposure = THREE.MathUtils.lerp(0.62, 0.78, night);
      this.scene.environmentIntensity = THREE.MathUtils.lerp(0.35, 0.04, night);
      (this.scene.fog as THREE.Fog).color.lerpColors(DAY_FOG, NIGHT_FOG, night);
      if (structures) {
        for (const light of structures.world.lampLights) light.intensity = night * 40;
        for (const office of structures.offices.values()) office.light.intensity = night * 34;
        structures.kitchen.light.intensity = night * 34;
        structures.servers.light.intensity = night * 22;
        structures.world.lampGlow.emissiveIntensity = this.night * 2.4;
        for (const office of structures.offices.values()) {
          for (const desk of office.desks)
            desk.lamp.emissiveIntensity = desk.lamp.userData.on ? this.night * 2 : 0;
        }
      }
    }

    const nav = structures?.nav;
    if (nav) {
      const walkers = this.walkers();
      for (const id of stepCrowd(walkers, dt, nav)) {
        const person = this.people.get(id);
        const goal = person?.destination;
        if (person && goal)
          this.route(person, goal, standingCells(this.walkers(), person.walker, nav));
      }
    }
    for (const person of this.people.values()) person.update(dt, time, this.groundAt, reduced);
    const visitors: Vec2[] = [];
    for (const agent of this.model?.agents ?? []) {
      if (agent.activity === 'break' && agent.zone !== 'kitchen') visitors.push(agent.target);
    }
    this.cat.update(dt, time, this.model?.layout.catSpots ?? [], visitors, reduced, (from, to) => {
      const spot = nav?.nearestWalkable(to, 3);
      return spot && nav ? nav.findPath(from, spot) : undefined;
    });
    this.cat.root.position.y = this.groundAt(this.cat.position.x, this.cat.position.z);

    for (let i = this.envelopes.length - 1; i >= 0; i -= 1) {
      const envelope = this.envelopes[i];
      if (!envelope) continue;
      envelope.update(dt, time);
      if (envelope.done) {
        this.scene.remove(envelope.root);
        envelope.root.traverse((child) => {
          if (child instanceof THREE.Mesh) child.geometry.dispose();
        });
        this.envelopes.splice(i, 1);
      }
    }

    if (structures) {
      // Monitors flicker as code scrolls; racks blink with load; the flag shows unread mail.
      for (const office of structures.offices.values()) {
        office.desks.forEach((desk, index) => {
          const base = (desk.screen.userData.base as number | undefined) ?? 0.1;
          desk.screen.emissiveIntensity = reduced
            ? base
            : base * (0.92 + Math.sin(time * 9 + index) * 0.08);
        });
      }
      structures.servers.racks.forEach((rack, index) => {
        const base = (rack.face.userData.base as number | undefined) ?? 0.04;
        const busy = (rack.face.userData.busy as number | undefined) ?? 0;
        rack.face.emissiveIntensity =
          reduced || busy === 0
            ? base
            : base * (0.75 + Math.abs(Math.sin(time * (3 + busy) + index)) * 0.5);
      });
      // Sliding doors part for anyone within a few metres and close behind them.
      animateDoors(structures.doors, this.walkers(), dt, reduced);
      const flag = structures.post.flag;
      flag.rotation.x = approach(flag.rotation.x, this.unread > 0 ? 0 : -Math.PI / 2, dt * 3);
      animateSpray(structures.world, dt, reduced);
      animateSteam(this.steam, structures.kitchen, time, reduced);
    }

    if (this.flight) {
      this.flight.t = Math.min(1, this.flight.t + dt / 1.1);
      const e = 1 - (1 - this.flight.t) ** 3;
      this.controls.target.lerpVectors(this.flight.from[0], this.flight.to[0], e);
      this.camera.position.lerpVectors(this.flight.from[1], this.flight.to[1], e);
      if (this.flight.t >= 1) this.flight = undefined;
    } else if (this.follow && this.selected?.kind === 'agent') {
      const person = this.people.get(this.selected.id);
      if (person) {
        const delta = this.tmp
          .copy(person.position)
          .sub(this.controls.target)
          .setY(0)
          .multiplyScalar(Math.min(1, dt * 3));
        this.controls.target.add(delta);
        this.camera.position.add(delta);
      }
    }
  }

  private placeLabels(): void {
    placeLabels(this.labels, this.camera, this.container, (id) => this.labelAnchor(id));
  }

  private labelAnchor(id: string): THREE.Vector3 | undefined {
    if (id.startsWith('agent:')) {
      const person = this.people.get(id.slice(6));
      return person?.root.visible ? person.labelAnchor(this.tmp) : undefined;
    }
    if (id.startsWith('rack:')) {
      const machine = this.model?.machines.find((m) => m.id === id.slice(5));
      return machine ? this.tmp.set(machine.spot.x, 2.75, machine.spot.z) : undefined;
    }
    return undefined;
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.downAt = { x: event.clientX, y: event.clientY };
  };

  private onPointerUp = (event: PointerEvent): void => {
    const down = this.downAt;
    this.downAt = undefined;
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const selection = this.pick();
    this.options.onSelect(selection);
  };

  private pick(): CampusSelection | null {
    const people = [...this.people.values()].filter((p) => p.root.visible).map((p) => p.root);
    const personHit = this.raycaster.intersectObjects(people, true)[0];
    if (personHit) {
      const id = ownerName(personHit.object, 'agent:');
      if (id) return { kind: 'agent', id };
    }
    const structures = this.structures;
    if (!structures) return null;
    const rackHit = this.raycaster.intersectObjects(
      structures.servers.racks.map((r) => r.group),
      true,
    )[0];
    if (rackHit && this.model) {
      const index = structures.servers.racks.findIndex((rack) =>
        isDescendant(rackHit.object, rack.group),
      );
      const machine = this.model.machines[index];
      if (machine) return { kind: 'rack', id: machine.id };
    }
    if (this.raycaster.intersectObject(structures.post.group, true)[0])
      return { kind: 'mailbox', id: 'mailbox' };
    for (const office of structures.offices.values()) {
      if (this.raycaster.intersectObject(office.group, true)[0])
        return { kind: 'office', id: office.id };
    }
    return null;
  }

  private onVisibility = (): void => this.syncLoop();
}

function sameSpot(a: Spot, b: Spot): boolean {
  return Math.abs(a.x - b.x) < 0.01 && Math.abs(a.z - b.z) < 0.01 && a.pose === b.pose;
}
