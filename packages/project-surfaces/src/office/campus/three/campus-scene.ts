/**
 * The campus scene controller: owns the renderer, camera, world and actors, reconciles them
 * against each new campus model, and runs the frame loop (paused while the tab or the view is
 * hidden). React never re-renders per frame — labels are DOM nodes the loop positions itself.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { stepCrowd, type Walker } from '../campus-crowd';
import { type CampusDispatch, DISPATCH_WINDOW, nextCameraDispatch } from '../campus-dispatch';
import { type Spot, sameSpot, type Vec2 } from '../campus-layout';
import type { CampusAgent, CampusModel } from '../campus-model';
import { buildCampusNav, type NavGrid } from '../campus-nav';
import { type RoomRect, roomRects } from '../campus-scenery';
import type { CampusStation } from '../campus-stations';
import { type WorkstationMode, workstationMode } from '../campus-workstation';
import { CatActor, PersonActor } from './actors';
import { type Ambience, createAmbience } from './ambience';
import {
  animateDoors,
  animateSpray,
  animateSteam,
  approach,
  type CampusHighlight,
  createHighlight,
  disposeTree,
  isDescendant,
  paletteMaterials,
  placeLabels,
  standingCells,
} from './effects';
import { createPalette, type Palette } from './kit';
import { createPostProcessing, type PostProcessing } from './post';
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
import { CAMERA_FOV, CampusTour, officeShot, overviewShot, tourShots } from './tour';
import { buildWorld, type WorldHandles } from './world';

export type CampusSelection =
  | { kind: 'agent'; id: string }
  | { kind: 'office'; id: string }
  | { kind: 'rack'; id: string }
  | { kind: 'station'; id: CampusStation; agentId?: string }
  | { kind: 'directory'; id: 'agents' }
  | { kind: 'mailbox'; id: 'mailbox' };

export interface CampusSceneOptions {
  onSelect(selection: CampusSelection | null, follow?: boolean): void;
  reducedMotion: boolean;
  signs: CampusSigns;
  onFollowChange?(active: boolean): void;
  onDirectorChange?(active: boolean): void;
  onBroadcast?(event: CampusDispatch | null): void;
  onAgentTravelChange?(agentId: string | null): void;
  /** Fired when the cinematic tour starts or stops, including when a drag interrupts it. */
  onTourChange?(active: boolean): void;
}

const DAY_FOG = new THREE.Color('#bddbdf');
const NIGHT_FOG = new THREE.Color('#182955');
const DESK_BRIGHTNESS: Record<WorkstationMode, number> = {
  off: 0,
  waiting: 0.47,
  reading: 0.78,
  editing: 0.9,
  terminal: 0.85,
  warning: 0.75,
};

type Roof = RoomRect & { group: THREE.Group };

interface StructureSet {
  key: string;
  nav: NavGrid;
  doors: SlidingDoor[];
  world: WorldHandles;
  ambience: Ambience;
  offices: Map<string, OfficeHandles>;
  officeBounds: Map<string, THREE.Box3>;
  roofs: Roof[];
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
  private readonly liveDispatches = new Map<string, number>();
  private director = false;
  private cameraQueue: CampusDispatch[] = [];
  private shotRemaining = 0;
  private scenicShot = 0;
  private readonly skyRig: SkyRig;
  private readonly post: PostProcessing;
  private readonly highlight: CampusHighlight;
  private readonly envTarget: THREE.WebGLRenderTarget;
  private readonly timer = new THREE.Timer();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly people = new Map<string, PersonActor>();
  private readonly cat = new CatActor();
  private readonly labels = new Map<string, HTMLElement>();
  private readonly steam: THREE.Points;
  private structures: StructureSet | undefined;
  private model: CampusModel | undefined;
  private frame = 0;
  private running = false;
  private dirty = true;
  private visible = true;
  private disposed = false;
  private timeMode: CampusTimeMode = 'auto';
  private night = 0;
  private lastSkyAt = -Infinity;
  private selected: CampusSelection | null = null;
  private travellingAgentId: string | null = null;
  private follow = false;
  private showInteriors = false;
  private viewingOverview = true;
  private inspectTarget = false;
  private tour: CampusTour | undefined;
  private hoverAt = 0;
  private unread = 0;
  /** People who may keep walking after a rebuild (they stand on free ground). */
  private readonly resettle = new Set<string>();
  private downAt: { x: number; y: number } | undefined;
  private readonly resizeObserver: ResizeObserver;
  private readonly intersectionObserver: IntersectionObserver | undefined;
  private readonly tmp = new THREE.Vector3();
  private readonly marker = new THREE.Vector3();

  constructor(
    private readonly container: HTMLElement,
    private readonly options: CampusSceneOptions,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      // The composer's offscreen target already does multisampling.
      antialias: false,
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
    const environment = new RoomEnvironment();
    this.envTarget = pmrem.fromScene(environment, 0.04);
    environment.dispose();
    pmrem.dispose();
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.35;
    this.scene.fog = new THREE.Fog(DAY_FOG, 100, 245);

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.5, 6000);
    this.camera.position.set(29, 42, 63);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, -6);
    this.controls.enableDamping = !options.reducedMotion;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = 1.38;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 190;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener('change', () => {
      this.dirty = true;
    });
    this.controls.addEventListener('start', () => {
      this.stopDirector();
      if (this.follow) this.options.onFollowChange?.(false);
      this.follow = false;
      this.flight = undefined;
      this.viewingOverview = false;
      this.inspectTarget = false;
    });

    this.palette = createPalette();
    this.skyRig = createSkyRig(this.scene, 70);
    this.post = createPostProcessing(this.renderer, this.scene, this.camera);
    this.highlight = createHighlight();
    this.scene.add(this.highlight.group);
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
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('pointercancel', this.onPointerLeave);
    canvas.addEventListener('dblclick', this.onDoubleClick);
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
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

  clearDispatches(): void {
    this.liveDispatches.clear();
    this.cameraQueue = [];
    this.shotRemaining = 0;
    this.scenicShot = 0;
  }

  receiveDispatches(events: CampusDispatch[], now: number): void {
    if (!this.model || document.hidden) return;
    for (const [id, at] of this.liveDispatches)
      if (now - at > DISPATCH_WINDOW) this.liveDispatches.delete(id);
    const fresh = events.filter(
      (event) =>
        now >= event.at && now - event.at <= DISPATCH_WINDOW && !this.liveDispatches.has(event.id),
    );
    for (const event of fresh) this.liveDispatches.set(event.id, event.at);
    if (this.director && fresh.length > 0)
      this.cameraQueue = [
        ...fresh.filter((event) => this.dispatchAnchor(event)),
        ...this.cameraQueue,
      ].slice(0, 24);
  }

  updateWorkstations(history: ReadonlyMap<string, CampusDispatch[]>, now: number): void {
    for (const agent of this.model?.agents ?? []) {
      const person = this.people.get(agent.id);
      if (!person) continue;
      const mode = workstationMode(agent, history.get(agent.id) ?? [], now);
      if (person.workstation !== mode) this.dirty = true;
      person.workstation = mode;
    }
  }

  setDirector(active: boolean): void {
    this.director = active && !this.options.reducedMotion;
    this.cameraQueue = [];
    this.shotRemaining = 0;
    if (this.director) {
      this.stopTour();
      this.follow = false;
    }
  }

  private stopDirector(): void {
    if (!this.director) return;
    this.setDirector(false);
    this.flight = undefined;
    this.options.onDirectorChange?.(false);
  }

  private dispatchAnchor(event: CampusDispatch): THREE.Vector3 | undefined {
    // Software panels have no map location. Frame the agent or an existing room.
    const person = event.agent && this.people.get(event.agent.id);
    if (person?.root.visible) return person.position.clone();
    return this.anchorOf(event.to) ?? (event.from && this.anchorOf(event.from));
  }

  canShowDispatch(event: CampusDispatch): boolean {
    return Boolean(this.dispatchAnchor(event));
  }

  /** Show the agent or room associated with an activity entry. */
  reviewDispatch(event: CampusDispatch, manual = true): void {
    const target = this.dispatchAnchor(event);
    if (!target) return;
    if (manual) {
      this.stopDirector();
      this.stopTour();
    }
    this.follow = false;
    target.y += 1.1;
    const offset = this.camera.position.clone().sub(this.controls.target).setLength(19);
    this.flyTo(target, target.clone().add(offset));
    this.inspectTarget = true;
    if (!manual) this.options.onBroadcast?.(event);
  }

  setTimeMode(mode: CampusTimeMode): void {
    this.dirty = true;
    this.timeMode = mode;
    this.lastSkyAt = -Infinity;
  }

  setInteriors(visible: boolean): void {
    this.showInteriors = visible;
    this.dirty = true;
  }

  /** Binds (or unbinds, with null) a DOM label the loop keeps over an anchor. */
  bindLabel(id: string, element: HTMLElement | null): void {
    this.dirty = true;
    if (element) this.labels.set(id, element);
    else this.labels.delete(id);
  }

  select(selection: CampusSelection | null, follow = false): void {
    this.dirty = true;
    if (selection) {
      this.stopDirector();
      this.stopTour();
    }
    const previous = this.selected;
    const changed = selection?.kind !== previous?.kind || selection?.id !== previous?.id;
    const startFollow = follow && !this.follow;
    this.selected = selection;
    this.follow = follow && selection?.kind === 'agent';
    if (changed) this.inspectTarget = false;
    if (selection?.kind === 'directory') this.flight = undefined;
    else if (selection && (changed || (this.follow && startFollow))) this.focus(selection);
    this.reportTravel();
  }

  /** Back to the overview shot. */
  overview(): void {
    this.stopDirector();
    this.stopTour();
    this.follow = false;
    this.frameOverview(true);
  }

  private frameOverview(animate: boolean): void {
    if (!this.model) return;
    const shot = overviewShot(this.model.layout, this.camera.aspect);
    const target = new THREE.Vector3(...shot.target);
    const position = new THREE.Vector3(...shot.position);
    this.controls.maxDistance = Math.max(190, target.distanceTo(position) * 1.15);
    // Keep deep office rows clear even on a narrow portrait stage.
    const fog = this.scene.fog as THREE.Fog;
    fog.near = target.distanceTo(position) + 12;
    fog.far = fog.near + 155;
    if (animate) this.flyTo(target, position);
    else {
      this.flight = undefined;
      this.controls.target.copy(target);
      this.camera.position.copy(position);
      this.controls.update();
    }
    this.viewingOverview = true;
    this.inspectTarget = false;
  }

  /** Starts or stops the cinematic camera tour (the toolbar button drives this). */
  setTour(active: boolean): void {
    if (active === Boolean(this.tour?.active)) return;
    if (active) {
      this.stopDirector();
      if (!this.model || this.options.reducedMotion) {
        // Nothing to frame yet (or motion is disabled): tell the caller the request was
        // dropped, so the toolbar does not stay pressed for a tour that never started.
        this.options.onTourChange?.(false);
        return;
      }
      this.follow = false;
      this.flight = undefined;
      this.viewingOverview = false;
      this.inspectTarget = false;
      this.tour = new CampusTour(
        this.camera,
        this.controls.target,
        tourShots(this.model.layout, this.camera.aspect),
      );
      this.tour.start();
      this.controls.enabled = false;
    } else {
      this.tour = undefined;
      this.controls.enabled = true;
      this.controls.update();
    }
  }

  private stopTour(): void {
    if (!this.tour) return;
    this.setTour(false);
    this.options.onTourChange?.(false);
  }

  update(model: CampusModel, unread: number): void {
    this.dirty = true;
    this.model = model;
    this.unread = unread;
    if (!this.structures || this.structures.key !== model.layoutKey) {
      this.rebuild(model);
      if (this.viewingOverview) this.frameOverview(false);
      else if (this.selected?.kind === 'office' && this.inspectTarget) this.focus(this.selected);
    }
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
      }
      person.setActivity(agent.activity, agent.desk);
      this.steer(person, agent, fresh);
    }

    // Racks: one per model in use; LEDs scale with how many agents on it are busy.
    structures.servers.racks.forEach((rack, index) => {
      const machine = model.machines[index];
      rack.face.userData.base = machine ? 0.35 + Math.min(1.2, machine.busy * 0.35) : 0.04;
      rack.face.userData.busy = machine?.busy ?? 0;
      rack.beacon.emissive.set(machine ? (machine.busy > 0 ? '#3dff8f' : '#f5b942') : '#000000');
      rack.beacon.emissiveIntensity = machine ? 1.6 : 0;
    });

    this.reportTravel();
    this.syncLoop();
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
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    canvas.removeEventListener('pointercancel', this.onPointerLeave);
    canvas.removeEventListener('dblclick', this.onDoubleClick);
    canvas.removeEventListener('wheel', this.onWheel);
    this.controls.dispose();
    this.post.dispose();
    const screens = Object.values(this.palette.screens);
    disposeTree(this.scene, new Set(screens));
    this.skyRig.sun.shadow.dispose();
    this.envTarget.dispose();
    // Screens that never made it onto a monitor are not part of the scene tree.
    for (const screen of screens) screen.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    canvas.remove();
    this.labels.clear();
  }

  // ── internals ────────────────────────────────────────────────────────────

  private rebuild(model: CampusModel): void {
    // A layout change invalidates the tour's framings.
    this.stopTour();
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
    const ambience = createAmbience();
    root.add(ambience.group);
    const offices = new Map<string, OfficeHandles>();
    const officeBounds = new Map<string, THREE.Box3>();
    const { signs } = this.options;
    for (const [index, office] of model.offices.entries()) {
      const handles = buildOffice(this.palette, office, `${signs.office} ${index + 1}`);
      offices.set(office.id, handles);
      officeBounds.set(office.id, new THREE.Box3().setFromObject(handles.group));
      root.add(handles.group);
    }
    const kitchen = buildKitchen(this.palette, model.layout, signs);
    const servers = buildServerHall(this.palette, model.layout, signs);
    const post = buildPostOffice(this.palette, model.layout.mailbox, signs);
    const roofs: Roof[] = [];
    for (const rect of roomRects(model.layout)) {
      const group =
        offices.get(rect.id)?.roof ??
        (rect.doorSide === 'west'
          ? kitchen.roof
          : rect.doorSide === 'east'
            ? servers.roof
            : undefined);
      if (group) roofs.push({ ...rect, group });
    }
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
      ambience,
      offices,
      officeBounds,
      roofs,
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
    if (person.goal && sameSpot(person.goal, goal) && person.hasRouteTo(goal)) return;
    if (
      fresh ||
      !person.root.visible ||
      this.options.reducedMotion ||
      (!person.goal && !this.resettle.has(person.id))
    ) {
      // The first observation already describes work or a break. Walk on later changes.
      person.place(goal);
    } else {
      this.route(person, goal);
    }
    this.resettle.delete(person.id);
    person.goal = goal;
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
    else person.waitForRoute();
  }

  private reportTravel(): void {
    const person = this.selected?.kind === 'agent' ? this.people.get(this.selected.id) : undefined;
    const id = person?.root.visible && person.goal && !person.at(person.goal) ? person.id : null;
    if (id === this.travellingAgentId) return;
    this.travellingAgentId = id;
    this.options.onAgentTravelChange?.(id);
  }

  private walkers(): Walker[] {
    const list: Walker[] = [this.cat.walker];
    for (const person of this.people.values()) if (person.root.visible) list.push(person.walker);
    return list;
  }

  private roomAt(x: number, z: number): Roof | undefined {
    for (const room of this.structures?.roofs ?? []) {
      if (
        Math.abs(x - room.center.x) <= room.width / 2 &&
        Math.abs(z - room.center.z) <= room.depth / 2
      )
        return room;
    }
    return undefined;
  }

  private groundAt = (x: number, z: number): number => (this.roomAt(x, z) ? 0.15 : 0);

  private updateRoofs(): void {
    const roofs = this.structures?.roofs;
    if (!roofs) return;
    let openRoom: Roof | undefined;
    if (!this.showInteriors && !this.viewingOverview) {
      const closeShot =
        this.inspectTarget ||
        (Boolean(this.tour || this.director) &&
          this.camera.position.distanceToSquared(this.controls.target) < 35 ** 2);
      const target = closeShot
        ? (this.flight?.to[0] ?? this.controls.target)
        : this.selected && !this.tour && !this.director
          ? this.anchorOf(this.selected, this.marker)
          : undefined;
      if (target) openRoom = this.roomAt(target.x, target.z);
    }
    for (const roof of roofs) roof.group.visible = !this.showInteriors && roof !== openRoom;
  }

  private focus(selection: CampusSelection): void {
    const at = this.anchorOf(selection);
    if (!at) return;
    at.y = this.groundAt(at.x, at.z) + 1.15;
    const room = this.roomAt(at.x, at.z);
    if (selection.kind === 'office' && room) {
      const shot = officeShot(room, this.camera.aspect);
      this.inspectTarget = true;
      this.flyTo(new THREE.Vector3(...shot.target), new THREE.Vector3(...shot.position));
      return;
    }
    const distance = selection.kind === 'agent' ? 6.8 : selection.kind === 'rack' ? 8 : 10;
    // Approach desks from the glazed side, even after orbiting behind a solid wall.
    const offset = new THREE.Vector3(0.55, 0.74, 1).setLength(distance);
    this.flyTo(at, at.clone().add(offset));
  }

  private anchorOf(
    selection: CampusSelection | CampusDispatch['to'],
    target = new THREE.Vector3(),
  ): THREE.Vector3 | undefined {
    const model = this.model;
    if (!model) return undefined;
    if (selection.kind === 'agent') {
      const person = this.people.get(selection.id);
      return person ? target.copy(person.position) : undefined;
    }
    if (selection.kind === 'office') {
      const office = model.offices.find((o) => o.id === selection.id);
      return office ? target.set(office.slot.center.x, 0, office.slot.center.z) : undefined;
    }
    if (selection.kind === 'rack') {
      const machine = model.machines.find((m) => m.id === selection.id);
      return machine ? target.set(machine.spot.x, 0, machine.spot.z) : undefined;
    }
    if (selection.kind === 'station' || selection.kind === 'directory') return undefined;
    return target.set(model.layout.mailbox.x, 0, model.layout.mailbox.z);
  }

  private flight:
    | { from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; t: number }
    | undefined;

  private flyTo(target: THREE.Vector3, position: THREE.Vector3): void {
    this.dirty = true;
    this.viewingOverview = false;
    if (this.options.reducedMotion) {
      this.controls.target.copy(target);
      this.camera.position.copy(position);
      this.controls.update();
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
    if (this.viewingOverview) this.frameOverview(false);
    else if (this.selected?.kind === 'office' && !this.tour && !this.director && this.inspectTarget)
      this.focus(this.selected);
    if (this.tour && this.model) {
      this.tour.reframe(tourShots(this.model.layout, this.camera.aspect));
      this.tour.update(0);
    }
    this.post.setSize(clientWidth, clientHeight);
    this.dirty = true;
  }

  private syncLoop(): void {
    const shouldRun = !this.disposed && this.visible && !document.hidden;
    if (shouldRun && !this.running) {
      this.running = true;
      this.dirty = true;
      // Resume without a giant first step after a pause.
      this.timer.update();
      this.frame = requestAnimationFrame(this.tick);
    } else if (!shouldRun && this.running) {
      this.running = false;
      cancelAnimationFrame(this.frame);
    }
  }

  private renderOnce(): void {
    if (this.disposed) return;
    this.updateRoofs();
    this.post.render();
  }

  private tick = (timestamp: number): void => {
    if (!this.running) return;
    this.timer.update(timestamp);
    const dt = Math.min(0.1, this.timer.getDelta());
    const time = this.timer.getElapsed();
    // With animations disabled, only redraw on data, camera, size or sky changes.
    if (this.options.reducedMotion && !this.dirty && time - this.lastSkyAt <= 10) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    this.dirty = false;
    this.step(dt, time);
    if (!this.tour?.update(dt)) this.controls.update();
    this.renderOnce();
    this.placeLabels();
    this.frame = requestAnimationFrame(this.tick);
  };

  private step(dt: number, time: number): void {
    if (this.director) {
      this.shotRemaining -= dt;
      if (this.shotRemaining <= 0) {
        const event = nextCameraDispatch(this.cameraQueue, Date.now());
        this.cameraQueue = [];
        if (event) {
          this.reviewDispatch(event, false);
          this.shotRemaining = 7;
        } else if (this.model) {
          const shots = tourShots(this.model.layout, this.camera.aspect);
          const shot = shots[this.scenicShot % shots.length];
          this.scenicShot += 1;
          this.inspectTarget = false;
          if (shot)
            this.flyTo(new THREE.Vector3(...shot.target), new THREE.Vector3(...shot.position));
          this.options.onBroadcast?.(null);
          this.shotRemaining = 9;
        }
      }
    }
    const reduced = this.options.reducedMotion;
    const structures = this.structures;
    if (time - this.lastSkyAt > 10 || this.lastSkyAt === -Infinity) {
      this.lastSkyAt = time;
      this.night = this.skyRig.apply(modeHour(this.timeMode, new Date()));
      const night = this.night;
      this.renderer.toneMappingExposure = THREE.MathUtils.lerp(0.69, 0.88, night);
      this.scene.environmentIntensity = THREE.MathUtils.lerp(0.32, 0.09, night);
      (this.scene.fog as THREE.Fog).color.lerpColors(DAY_FOG, NIGHT_FOG, night);
      this.post.setNight(night);
      if (structures) {
        for (const light of structures.world.lampLights) light.intensity = night * 40;
        for (const office of structures.offices.values()) office.light.intensity = night * 34;
        structures.kitchen.light.intensity = night * 34;
        structures.servers.light.intensity = night * 22;
        structures.world.lampGlow.emissiveIntensity = this.night * 2.4;
        structures.world.festoon.emissiveIntensity = night * 3.2;
        structures.world.fountainLight.intensity = night * 9;
      }
    }

    const nav = structures?.nav;
    if (nav) {
      const walkers = this.walkers();
      for (const id of stepCrowd(walkers, dt, nav)) {
        const person = this.people.get(id);
        const goal = person?.goal;
        if (person && goal) this.route(person, goal, standingCells(walkers, person.walker, nav));
      }
    }
    for (const person of this.people.values()) person.update(dt, time, this.groundAt, reduced);
    this.reportTravel();
    const visitors: Vec2[] = [];
    for (const agent of this.model?.agents ?? []) {
      if (
        agent.activity === 'break' &&
        agent.zone !== 'kitchen' &&
        this.people.get(agent.id)?.at(agent.target)
      )
        visitors.push(agent.target);
    }
    this.cat.update(dt, time, this.model?.layout.catSpots ?? [], visitors, reduced, (from, to) => {
      const spot = nav?.nearestWalkable(to, 3);
      return spot && nav ? nav.findPath(from, spot) : undefined;
    });
    this.cat.root.position.y = this.groundAt(this.cat.position.x, this.cat.position.z);

    if (structures) {
      // Screens mirror the work at occupied desks; empty desks go to sleep.
      for (const office of this.model?.offices ?? []) {
        structures.offices.get(office.id)?.desks.forEach((desk, index) => {
          const agent = office.agents[index];
          const person = agent && this.people.get(agent.id);
          const mode = agent && person?.at(agent.desk) ? person.workstation : 'off';
          if (desk.mode !== mode) {
            if (mode !== 'off') desk.screen.emissiveMap = this.palette.screens[mode];
            desk.mode = mode;
          }
          const brightness = DESK_BRIGHTNESS[mode];
          desk.screen.emissiveIntensity = reduced
            ? brightness
            : THREE.MathUtils.damp(desk.screen.emissiveIntensity, brightness, 8, dt);
          desk.lamp.emissiveIntensity = mode === 'off' ? 0 : this.night * 2;
        });
      }
      structures.servers.racks.forEach((rack, index) => {
        const base = (rack.face.userData.base as number | undefined) ?? 0.04;
        const busy = (rack.face.userData.busy as number | undefined) ?? 0;
        rack.face.emissiveIntensity =
          reduced || busy === 0
            ? base
            : base * (0.9 + Math.abs(Math.sin(time * (1 + busy * 0.2) + index)) * 0.17);
      });
      // Sliding doors part for anyone within a few metres and close behind them.
      animateDoors(structures.doors, this.walkers(), dt, reduced);
      const flag = structures.post.flag;
      const flagAngle = this.unread > 0 ? 0 : -Math.PI / 2;
      flag.rotation.x = reduced ? flagAngle : approach(flag.rotation.x, flagAngle, dt * 3);
      animateSpray(structures.world, dt, reduced);
      // Scroll the ripple normals so the pond and basin never look frozen.
      if (!reduced) structures.world.waterNormal.offset.set(time * 0.02, time * 0.013);
      animateSteam(this.steam, structures.kitchen, time, reduced);
      structures.ambience.update(time, this.night, reduced);
    }

    if (this.flight) {
      this.flight.t = Math.min(1, this.flight.t + dt / 1.75);
      const e = this.flight.t ** 2 * (3 - 2 * this.flight.t);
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

    const anchor = this.selected ? this.anchorOf(this.selected, this.marker) : undefined;
    if (anchor) anchor.y = this.groundAt(anchor.x, anchor.z) + 0.03;
    this.highlight.update(this.selected?.kind === 'office' ? undefined : anchor);
  }

  private placeLabels(): void {
    placeLabels(
      this.labels,
      this.camera,
      this.container,
      (id) => this.labelAnchor(id),
      this.selected ? `${this.selected.kind}:${this.selected.id}` : undefined,
    );
  }

  private labelAnchor(id: string): THREE.Vector3 | undefined {
    if (id.startsWith('office:')) {
      const office = this.structures?.offices.get(id.slice(7));
      if (office?.roof.visible) return office.roof.getWorldPosition(this.tmp).setY(5.2);
    }
    if (id.startsWith('agent:')) {
      const person = this.people.get(id.slice(6));
      if (person?.root.visible && !this.roomAt(person.position.x, person.position.z)?.group.visible)
        return person.labelAnchor(this.tmp);
    }
    if (id.startsWith('rack:')) {
      const machine = this.model?.machines.find((m) => m.id === id.slice(5));
      if (machine && !this.structures?.servers.roof.visible)
        return this.tmp.set(machine.spot.x, 2.75, machine.spot.z);
    }
    return undefined;
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.stopTour();
    this.downAt =
      event.button === 0 && event.isPrimary && !this.downAt
        ? { x: event.clientX, y: event.clientY }
        : undefined;
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (this.downAt && Math.hypot(event.clientX - this.downAt.x, event.clientY - this.downAt.y) > 5)
      this.downAt = undefined;
    if (event.buttons || this.downAt) return;
    const now = performance.now();
    if (now - this.hoverAt < 90) return;
    this.hoverAt = now;
    this.aim(event.clientX, event.clientY);
    this.renderer.domElement.style.cursor = this.pick() ? 'pointer' : '';
  };

  private onPointerLeave = (): void => {
    this.downAt = undefined;
    this.renderer.domElement.style.cursor = '';
  };

  /** Double-clicking a person selects and follows them; anything else just focuses. */
  private onDoubleClick = (event: MouseEvent): void => {
    this.aim(event.clientX, event.clientY);
    const selection = this.pick();
    if (selection) this.options.onSelect(selection, selection.kind === 'agent');
  };

  private onWheel = (): void => {
    this.stopTour();
  };

  /** Points the raycaster at a client-space position. */
  private aim(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private onPointerUp = (event: PointerEvent): void => {
    const down = this.downAt;
    this.downAt = undefined;
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
    this.aim(event.clientX, event.clientY);
    this.options.onSelect(this.pick());
  };

  private pick(): CampusSelection | null {
    const structures = this.structures;
    if (!structures) return null;
    const targets = new Map<THREE.Object3D, CampusSelection | null>();
    for (const person of this.people.values()) {
      if (person.root.visible) targets.set(person.root, { kind: 'agent', id: person.id });
    }
    structures.servers.racks.forEach((rack, index) => {
      const machine = this.model?.machines[index];
      if (machine) targets.set(rack.group, { kind: 'rack', id: machine.id });
    });
    targets.set(structures.post.group, { kind: 'mailbox', id: 'mailbox' });
    for (const roof of [structures.kitchen.roof, structures.servers.roof]) {
      if (roof.visible) targets.set(roof, null);
    }
    for (const office of structures.offices.values()) {
      const bounds = structures.officeBounds.get(office.id);
      if (bounds && this.raycaster.ray.intersectsBox(bounds)) {
        targets.set(office.group, { kind: 'office', id: office.id });
      }
    }
    const hit = this.raycaster.intersectObjects([...targets.keys()], true).find(({ object }) => {
      for (let node: THREE.Object3D | null = object; node; node = node.parent)
        if (!node.visible) return false;
      return true;
    });
    if (hit) {
      for (const [root, selection] of targets) {
        if (isDescendant(hit.object, root)) return selection;
      }
    }
    return null;
  }

  private onVisibility = (): void => this.syncLoop();
}
