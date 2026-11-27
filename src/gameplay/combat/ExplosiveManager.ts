import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import type { IResettable } from '@/src/core/contracts/IResettable';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import {
  CONVENTIONAL_BOMB_ORDER,
  ConventionalBombId,
  EXPLOSIVE_BY_ID,
  ExplosiveId,
} from '@/src/schemas/explosive.schema';
import { TacticalOrdnanceHud } from '@/src/schemas/events.schema';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import { AirCombatManager, AirUnit } from '@/src/gameplay/vehicles/AirCombatManager';
import { CombatTelemetryRecorder } from './CombatTelemetryRecorder';
import { EnemyManager, EnemyUnit } from '@/src/gameplay/ai/EnemyManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { ExplosionEvent, ProjectileManager } from './ProjectileManager';
import { VehicleEntity, VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import { ExplosionDamageMediator, type BlastExposedOperator } from './ExplosionDamageMediator';

interface DeployedC4 {
  id: string;
  mesh: THREE.Group;
  ledMesh: THREE.Mesh;
  resourceId: string | null;
  worldPos: THREE.Vector3;
  normal: THREE.Vector3;
  attachedVehicle: VehicleEntity | null;
  localOffset: THREE.Vector3;
  baseQuat: THREE.Quaternion;
  armedTimerSec: number;
  beepTimerSec: number;
  /** Scheduled by the detonator; still tracks its host vehicle until the fuse lands. */
  detonating: boolean;
  detonated: boolean;
}

interface PendingDetonation {
  charge: DeployedC4;
  delaySec: number;
}

import {
  StrategicAirstrikeCoordinator,
  type ActiveStrikeMarker,
} from './StrategicAirstrikeCoordinator';

interface FalloutZone {
  center: THREE.Vector3;
  radius: number;
  remainingSec: number;
  damageTickAccum: number;
}

export interface ExplosiveCallbacks {
  onEnemyKilled: (unit: EnemyUnit, weaponLabel: string) => void;
  onAirKilled: (unit: AirUnit, weaponLabel: string) => void;
  onConvoyDestroyed: (veh: VehicleEntity) => void;
  onDestructibleDestroyed: (
    id: string,
    kind: string,
    explosiveId?: ExplosiveId,
    distanceMeters?: number
  ) => void;
  onAlert: (text: string, durationSec?: number) => void;
  /** Invoked for every resolved blast, including destructible chain reactions. */
  onBlastResolved?: (ev: ExplosionEvent) => void;
  /**
   * Radial blast damage to one friendly operator. Supplied by the composition root so the combat
   * layer never imports the squad domain.
   */
  onFriendlyOperatorDamaged?: (operatorId: string, damage: number, isExplosive: boolean) => void;
  /**
   * Live friendly-operator view for radial blasts. Returns the squad's own array by reference, so a
   * blast adds no allocation; resolveExplosion reads it once per blast.
   */
  getFriendlyOperators?: () => readonly BlastExposedOperator[];
}

export class ExplosiveManager implements IResettable {
  public static readonly MAX_DEPLOYED_C4 = 4;
  private readonly airstrikeCoordinator = new StrategicAirstrikeCoordinator();
  public static readonly FALLOUT_RADIUS_METERS = 75;
  public static readonly FALLOUT_DURATION_SEC = 60;

  private c4Inventory = 3;
  private c4Detonations = 0;
  private c4Seq = 0;
  private deployedC4: DeployedC4[] = [];
  private pendingC4Detonations: PendingDetonation[] = [];

  private selectedBombIdx = 0;
  private bombCooldownSec = 0;
  private bombStrikesCalled = 0;
  private strikeMarkers: ActiveStrikeMarker[] = [];

  private nukeUsed = false;
  private nukePendingConfirmSec = 0;
  private nukeCountdownSec = 0;
  private nukeTarget = new THREE.Vector3();
  private nukeSirenAccum = 0;
  private activeFalloutZones: FalloutZone[] = [];

  private previewMesh: THREE.Mesh;
  private previewValid = false;
  private c4Priming = false;
  private previewHitPos = new THREE.Vector3();
  private previewNormal = new THREE.Vector3(0, 1, 0);
  private previewHitColliderId: string | null = null;

  private c4BodyGeo: THREE.BoxGeometry;
  private c4LedGeo: THREE.SphereGeometry;
  private c4BodyMat: THREE.MeshStandardMaterial;
  private c4LedMat: THREE.MeshBasicMaterial;
  private markerGeo: THREE.RingGeometry;
  private markerMat: THREE.MeshBasicMaterial;

  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _upAxis = new THREE.Vector3(0, 1, 0);
  private readonly _scratchVec = new THREE.Vector3();
  private readonly _scratchQuat = new THREE.Quaternion();
  private readonly _damagedIdSetPool: Set<string>[] = [new Set<string>(), new Set<string>()];
  private readonly _rayHit: RayHit = {
    hit: false,
    distance: 0,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    collider: null,
  };
  private readonly damageMediator = new ExplosionDamageMediator();
  public rng: SimulationRng = new SimulationRng(888);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly resourceManager: ResourceManager,
    private readonly vfx: VFXPool,
    private readonly audio: AudioManager,
    private readonly projectiles: ProjectileManager,
    private readonly telemetry?: CombatTelemetryRecorder
  ) {
    const previewGeo = new THREE.BoxGeometry(0.32, 0.14, 0.22);
    const previewMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      wireframe: true,
      transparent: true,
      opacity: 0.75,
    });
    this.resourceManager.registerGeometry(previewGeo, 'shared', 'c4_preview_geo');
    this.resourceManager.registerMaterial(previewMat, 'shared', 'c4_preview_mat');
    this.previewMesh = new THREE.Mesh(previewGeo, previewMat);
    this.previewMesh.visible = false;
    this.scene.add(this.previewMesh);
    this.resourceManager.register('object3d', 'shared', () => this.scene.remove(this.previewMesh));

    this.c4BodyGeo = new THREE.BoxGeometry(0.3, 0.12, 0.2);
    this.c4LedGeo = new THREE.SphereGeometry(0.035, 6, 6);
    this.c4BodyMat = new THREE.MeshStandardMaterial({ color: 0x3f4d36, roughness: 0.7, metalness: 0.2 });
    this.c4LedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    this.markerGeo = new THREE.RingGeometry(2.4, 3.0, 32);
    this.markerGeo.rotateX(-Math.PI / 2);
    this.markerMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });

    this.resourceManager.registerGeometry(this.c4BodyGeo, 'shared', 'c4_body_geo');
    this.resourceManager.registerGeometry(this.c4LedGeo, 'shared', 'c4_led_geo');
    this.resourceManager.registerMaterial(this.c4BodyMat, 'shared', 'c4_body_mat');
    this.resourceManager.registerMaterial(this.c4LedMat, 'shared', 'c4_led_mat');
    this.resourceManager.registerGeometry(this.markerGeo, 'shared', 'strike_marker_geo');
    this.resourceManager.registerMaterial(this.markerMat, 'shared', 'strike_marker_mat');
  }

  reset(): void {
    for (const c of this.deployedC4) {
      this.scene.remove(c.mesh);
      if (c.resourceId) {
        this.resourceManager.release(c.resourceId);
        c.resourceId = null;
      }
    }
    this.deployedC4 = [];
    this.pendingC4Detonations = [];
    for (const m of this.strikeMarkers) {
      this.scene.remove(m.mesh);
      if (m.resourceId) {
        this.resourceManager.release(m.resourceId);
        m.resourceId = null;
      }
    }
    this.strikeMarkers = [];
    this.activeFalloutZones = [];

    this.c4Inventory = 3;
    this.c4Detonations = 0;
    this.selectedBombIdx = 0;
    this.bombCooldownSec = 0;
    this.bombStrikesCalled = 0;
    this.nukeUsed = false;
    this.nukePendingConfirmSec = 0;
    this.nukeCountdownSec = 0;
    this.nukeSirenAccum = 0;
    this.previewMesh.visible = false;
    this.previewValid = false;
    this.c4Priming = false;
    this.c4Seq = 0;
    this.previewHitColliderId = null;
  }

  dispose(): void {
    this.reset();
  }

  getC4Inventory(): number {
    return this.c4Inventory;
  }

  setC4Inventory(count: number): void {
    this.c4Inventory = Math.max(0, Math.min(6, Math.round(count)));
  }

  resupplyC4(amount = 2, maxCap = 6): number {
    const before = this.c4Inventory;
    this.c4Inventory = Math.min(maxCap, this.c4Inventory + Math.max(0, amount));
    return Math.max(0, this.c4Inventory - before);
  }

  getSelectedBombId(): ConventionalBombId {
    return CONVENTIONAL_BOMB_ORDER[this.selectedBombIdx % CONVENTIONAL_BOMB_ORDER.length];
  }

  cycleBombType(): ConventionalBombId {
    this.selectedBombIdx = (this.selectedBombIdx + 1) % CONVENTIONAL_BOMB_ORDER.length;
    this.audio.play2D('ui_click', 3, 0.35);
    return this.getSelectedBombId();
  }

  getActiveC4Count(): number {
    return this.deployedC4.filter((c) => !c.detonated && !c.detonating).length;
  }

  isPlayerInFallout(playerPos: THREE.Vector3): boolean {
    for (const z of this.activeFalloutZones) {
      const dist = Math.hypot(playerPos.x - z.center.x, playerPos.z - z.center.z);
      if (dist <= z.radius) return true;
    }
    return false;
  }

  getFalloutRemainingSec(): number {
    if (this.activeFalloutZones.length === 0) return 0;
    return Math.max(...this.activeFalloutZones.map((z) => z.remainingSec));
  }

  getOrdnanceHud(
    playerPos: THREE.Vector3,
    requisitionPoints: number,
    sandboxAuthorized: boolean
  ): TacticalOrdnanceHud {
    const bombId = this.getSelectedBombId();
    const bombProf = EXPLOSIVE_BY_ID[bombId];
    const nukeProf = EXPLOSIVE_BY_ID.strategic_nuclear_weapon;
    return {
      c4Inventory: this.c4Inventory,
      c4Deployed: this.deployedC4.length,
      c4MaxDeployed: ExplosiveManager.MAX_DEPLOYED_C4,
      c4PlacementValid: this.previewValid,
      selectedBombId: bombId,
      selectedBombShort: bombProf.shortName,
      selectedBombCost: bombProf.requisitionCost,
      bombCooldownSec: Number(this.bombCooldownSec.toFixed(1)),
      bombMaxCooldownSec: bombProf.cooldownSec,
      nukeCost: nukeProf.requisitionCost,
      nukeUsed: this.nukeUsed,
      nukePendingConfirmSec: Number(this.nukePendingConfirmSec.toFixed(1)),
      nukeCountdownSec: Number(this.nukeCountdownSec.toFixed(1)),
      inFalloutZone: this.isPlayerInFallout(playerPos),
      falloutRemainingSec: Number(this.getFalloutRemainingSec().toFixed(1)),
      requisitionPoints,
      sandboxAuthorized,
    };
  }

  getTelemetrySummary() {
    return {
      c4Inventory: this.c4Inventory,
      c4Deployed: this.deployedC4.length,
      c4MaxDeployed: ExplosiveManager.MAX_DEPLOYED_C4,
      c4Detonations: this.c4Detonations,
      bombStrikesCalled: this.bombStrikesCalled,
      selectedBombId: this.getSelectedBombId(),
      bombCooldownSec: Number(this.bombCooldownSec.toFixed(1)),
      nukeUsed: this.nukeUsed,
      nukeCountdownSec: Number(this.nukeCountdownSec.toFixed(1)),
      falloutActive: this.activeFalloutZones.length > 0,
      falloutRemainingSec: Number(this.getFalloutRemainingSec().toFixed(1)),
    };
  }

  setC4Priming(active: boolean): void {
    this.c4Priming = active;
    if (!active) {
      this.previewValid = false;
      this.previewMesh.visible = false;
    }
  }

  isC4Priming(): boolean {
    return this.c4Priming;
  }

  isPreviewVisible(): boolean {
    return this.previewMesh.visible;
  }

  updatePreview(
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    inVehicle: boolean,
    showWireframe = this.c4Priming
  ): void {
    if (
      !showWireframe ||
      inVehicle ||
      this.c4Inventory <= 0 ||
      this.deployedC4.length >= ExplosiveManager.MAX_DEPLOYED_C4
    ) {
      this.previewValid = false;
      this.previewMesh.visible = false;
      return;
    }

    this._rayOrigin.copy(camera.position);
    camera.getWorldDirection(this._rayDir);
    const hit = collision.sweptSegmentTest(
      this._rayOrigin.x,
      this._rayOrigin.y,
      this._rayOrigin.z,
      this._rayDir.x,
      this._rayDir.y,
      this._rayDir.z,
      4.5,
      COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER | COLLISION_LAYER.DESTRUCTIBLE | COLLISION_LAYER.VEHICLE,
      this._rayHit
    );

    if (!hit) {
      this.previewValid = false;
      this.previewMesh.visible = false;
      return;
    }

    this.previewValid = true;
    this.previewNormal.set(this._rayHit.normalX, this._rayHit.normalY, this._rayHit.normalZ).normalize();
    this.previewHitPos.set(
      this._rayHit.pointX + this.previewNormal.x * 0.08,
      this._rayHit.pointY + this.previewNormal.y * 0.08,
      this._rayHit.pointZ + this.previewNormal.z * 0.08
    );
    this.previewHitColliderId = this._rayHit.collider?.id ?? null;

    this.previewMesh.visible = true;
    this.previewMesh.position.copy(this.previewHitPos);
    this.previewMesh.quaternion.setFromUnitVectors(this._upAxis, this.previewNormal);
  }

  /**
   * Handles [C] press/release: places C4 when aiming at valid surface <=4.5m & slots remain;
   * otherwise (or when forceDetonate is true) triggers staggered remote detonation of all deployed C4.
   *
   * `actorAlive` is the boundary guard: a downed/dead actor can never plant or detonate ordnance,
   * regardless of which layer dispatches the action.
   */
  handleC4Action(
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    vehicles: VehicleManager,
    scope: ResourceScope | null,
    actorAlive: boolean,
    forceDetonate = false,
    onAlert?: (text: string, durationSec?: number) => void
  ): 'placed' | 'detonating' | 'noop' {
    if (!actorAlive) return 'noop';
    const activeCount = this.getActiveC4Count();
    if (!forceDetonate && this.c4Inventory > 0 && activeCount < ExplosiveManager.MAX_DEPLOYED_C4) {
      if (!this.previewValid) {
        this.updatePreview(camera, collision, false, true);
      }
      if (this.previewValid) {
        this.placeC4AtPreview(vehicles, scope);
        if (!this.c4Priming) {
          this.previewValid = false;
          this.previewMesh.visible = false;
        }
        return 'placed';
      }
    }

    // If at MAX_DEPLOYED_C4 and player is aiming point-blank at a placement surface without Shift+C,
    // refuse the 5th plant instead of accidentally detonating in their face.
    if (!forceDetonate && activeCount >= ExplosiveManager.MAX_DEPLOYED_C4) {
      this._rayOrigin.copy(camera.position);
      camera.getWorldDirection(this._rayDir);
      const aimingAtSurface = collision.sweptSegmentTest(
        this._rayOrigin.x,
        this._rayOrigin.y,
        this._rayOrigin.z,
        this._rayDir.x,
        this._rayDir.y,
        this._rayDir.z,
        4.5,
        COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER | COLLISION_LAYER.DESTRUCTIBLE | COLLISION_LAYER.VEHICLE,
        this._rayHit
      );
      if (aimingAtSurface) {
        onAlert?.(`MAX ${ExplosiveManager.MAX_DEPLOYED_C4} C4 DEPLOYED — PRESS SHIFT+C TO DETONATE`, 2.2);
        return 'noop';
      }
    }

    if (activeCount > 0) {
      const count = this.detonateAllC4();
      onAlert?.(`REMOTE C4 DETONATION (${count} CHARGE${count > 1 ? 'S' : ''})`, 2.0);
      return 'detonating';
    }

    if (this.c4Inventory <= 0) {
      onAlert?.('NO C4 CHARGES REMAINING — COLLECT RESUPPLY CRATE', 2.2);
    } else {
      onAlert?.('AIM AT SURFACE WITHIN 4.5M TO PLANT C4', 1.8);
    }
    return 'noop';
  }

  private placeC4AtPreview(vehicles: VehicleManager, scope: ResourceScope | null): void {
    const id = `c4_${++this.c4Seq}`;
    const group = new THREE.Group();
    const body = new THREE.Mesh(this.c4BodyGeo, this.c4BodyMat);
    const led = new THREE.Mesh(this.c4LedGeo, this.c4LedMat);
    led.position.set(0, 0.08, 0);
    group.add(body, led);

    group.position.copy(this.previewHitPos);
    group.quaternion.setFromUnitVectors(this._upAxis, this.previewNormal);
    this.scene.add(group);
    const baseQuat = group.quaternion.clone();

    let resourceId: string | null = null;
    if (scope) {
      resourceId = this.resourceManager.register('object3d', scope, () => this.scene.remove(group));
    }

    let attachedVehicle: VehicleEntity | null = null;
    const localOffset = new THREE.Vector3();
    if (this.previewHitColliderId) {
      for (const v of vehicles.getVehicles()) {
        if (v.alive && v.collider.id === this.previewHitColliderId) {
          attachedVehicle = v;
          this._scratchVec.copy(this.previewHitPos).sub(v.position);
          this._scratchVec.applyAxisAngle(this._upAxis, -v.yaw);
          localOffset.copy(this._scratchVec);
          break;
        }
      }
    }

    this.c4Inventory--;
    this.deployedC4.push({
      id,
      mesh: group,
      ledMesh: led,
      resourceId,
      worldPos: this.previewHitPos.clone(),
      normal: this.previewNormal.clone(),
      attachedVehicle,
      localOffset,
      baseQuat,
      armedTimerSec: EXPLOSIVE_BY_ID.c4_charge.detonation.armingDelaySec,
      beepTimerSec: 0.4,
      detonating: false,
      detonated: false,
    });

    this.audio.play2D('c4_place', 5, 0.65);
    this.telemetry?.recordEvent(
      'C4_EVENT',
      id,
      'ordnance',
      'ground',
      `Placed C4 ${id} (${attachedVehicle ? `attached to ${attachedVehicle.id}` : 'world surface'})`
    );
  }

  detonateAllC4(): number {
    let scheduled = 0;
    let slot = 0;
    for (const c of this.deployedC4) {
      if (c.detonated || c.detonating) continue;
      c.detonating = true;
      this.pendingC4Detonations.push({
        charge: c,
        delaySec: Math.max(slot * 0.09, c.armedTimerSec),
      });
      slot++;
      scheduled++;
    }
    this.telemetry?.recordEvent(
      'C4_EVENT',
      'c4_detonator',
      'ordnance',
      'ground',
      `Remote trigger fired for ${scheduled} C4 charge(s)`
    );
    return scheduled;
  }

  callBombStrike(
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    spendRequisition: (amount: number) => boolean,
    sandboxAuthorized: boolean,
    scope: ResourceScope | null,
    actorAlive: boolean,
    onAlert?: (text: string, durationSec?: number) => void
  ): boolean {
    if (!actorAlive) return false;
    const bombId = this.getSelectedBombId();
    const prof = EXPLOSIVE_BY_ID[bombId];

    if (this.bombCooldownSec > 0) {
      onAlert?.(`${prof.shortName} ON COOLDOWN (${this.bombCooldownSec.toFixed(1)}s)`, 1.8);
      return false;
    }

    if (!sandboxAuthorized && !spendRequisition(prof.requisitionCost)) {
      onAlert?.(`INSUFFICIENT REQUISITION (${prof.requisitionCost} REQ NEEDED)`, 2.2);
      return false;
    }

    const target = this.acquireGroundTarget(camera, collision);
    this.bombCooldownSec = prof.cooldownSec;
    this.bombStrikesCalled++;

    this.airstrikeCoordinator.launchConventionalStrike(
      bombId,
      target,
      this.projectiles,
      this.audio,
      this.telemetry,
      onAlert
    );

    this.spawnStrikeMarker(target, 4.2, scope);
    return true;
  }

  requestStrategicNuke(
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    requisitionPoints: number,
    sandboxAuthorized: boolean,
    actorAlive: boolean,
    onAlert?: (text: string, durationSec?: number) => void
  ): boolean {
    if (!actorAlive) return false;
    if (this.nukeUsed) {
      onAlert?.('TRIDENT-X ALREADY DEPLOYED THIS MISSION (MAX 1 PER MISSION)', 2.4);
      return false;
    }
    if (this.nukeCountdownSec > 0) {
      return false;
    }
    const cost = EXPLOSIVE_BY_ID.strategic_nuclear_weapon.requisitionCost;
    if (!sandboxAuthorized && requisitionPoints < cost) {
      onAlert?.(`STRATEGIC AUTHORIZATION REQUIRES ${cost} REQ`, 2.4);
      return false;
    }

    this.nukeTarget.copy(this.acquireGroundTarget(camera, collision));
    this.nukePendingConfirmSec = 4.0;
    this.audio.play2D('ui_click', 6, 0.5);
    this.telemetry?.recordEvent(
      'NUKE_EVENT',
      'trident_x',
      'ordnance',
      'air',
      `Two-step authorization requested for (${this.nukeTarget.x.toFixed(1)}, ${this.nukeTarget.z.toFixed(1)})`
    );
    return true;
  }

  confirmStrategicNuke(
    spendRequisition: (amount: number) => boolean,
    sandboxAuthorized: boolean,
    scope: ResourceScope | null,
    actorAlive: boolean,
    onAlert?: (text: string, durationSec?: number) => void
  ): boolean {
    if (!actorAlive) return false;
    if (this.nukePendingConfirmSec <= 0 || this.nukeUsed) return false;
    const cost = EXPLOSIVE_BY_ID.strategic_nuclear_weapon.requisitionCost;
    if (!sandboxAuthorized && !spendRequisition(cost)) {
      this.nukePendingConfirmSec = 0;
      onAlert?.(`INSUFFICIENT REQUISITION (${cost} REQ)`, 2.2);
      return false;
    }

    this.nukePendingConfirmSec = 0;
    this.nukeUsed = true;
    this.nukeCountdownSec = 5.0;
    this.nukeSirenAccum = 0;
    this.spawnStrikeMarker(
      this.nukeTarget,
      this.nukeCountdownSec + this.airstrikeCoordinator.estimateStrategicNukeDescentSec(this.nukeTarget),
      scope
    );
    this.audio.play2D('nuke_siren', 9, 0.78);
    onAlert?.('STRATEGIC STRIKE CONFIRMED — TAKE COVER IMMEDIATELY (5.0s)', 3.5);
    this.telemetry?.recordEvent(
      'NUKE_EVENT',
      'trident_x',
      'ordnance',
      'air',
      `TRIDENT-X launch confirmed — 5.0s impact countdown initiated`
    );
    return true;
  }

  cancelStrategicNuke(): void {
    if (this.nukePendingConfirmSec > 0) {
      this.nukePendingConfirmSec = 0;
      this.audio.play2D('ui_click', 3, 0.35);
    }
  }

  private acquireGroundTarget(camera: THREE.PerspectiveCamera, collision: CollisionWorld): THREE.Vector3 {
    return this.airstrikeCoordinator.acquireGroundTarget(camera, collision, this._rayHit);
  }

  private spawnStrikeMarker(pos: THREE.Vector3, durationSec: number, scope: ResourceScope | null): void {
    const mesh = new THREE.Mesh(this.markerGeo, this.markerMat);
    mesh.position.set(pos.x, pos.y + 0.2, pos.z);
    this.scene.add(mesh);
    let resourceId: string | null = null;
    if (scope) {
      resourceId = this.resourceManager.register('object3d', scope, () => this.scene.remove(mesh));
    }
    this.strikeMarkers.push({ mesh, resourceId, remainingSec: durationSec });
  }

  update(
    dt: number,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    enemies: EnemyManager,
    vehicles: VehicleManager,
    airCombat: AirCombatManager,
    destruction: DestructionSystem,
    inVehicle: boolean,
    reducedMotion: boolean,
    callbacks: ExplosiveCallbacks
  ): void {
    this.bombCooldownSec = Math.max(0, this.bombCooldownSec - dt);
    if (this.nukePendingConfirmSec > 0) {
      this.nukePendingConfirmSec = Math.max(0, this.nukePendingConfirmSec - dt);
    }

    this.updatePreview(camera, collision, inVehicle, this.c4Priming);
    this.updateDeployedCharges(dt, player);
    this.detonatePendingCharges(
      dt,
      player,
      collision,
      enemies,
      vehicles,
      airCombat,
      destruction,
      reducedMotion,
      callbacks
    );
    this.updateStrikeMarkers(dt);
    this.updateNukeCountdown(dt);
    this.applyFalloutHazards(dt, player, enemies, callbacks);
  }

  /** Deployed C4: vehicle attachment, world transform and LED beep. */
  private updateDeployedCharges(dt: number, player: PlayerController): void {
    // Update deployed C4 charges (attachment to vehicles + LED beep)
    for (const c of this.deployedC4) {
      if (c.detonated) continue;
      c.armedTimerSec = Math.max(0, c.armedTimerSec - dt);
      if (c.attachedVehicle) {
        if (!c.attachedVehicle.alive) {
          c.attachedVehicle = null;
        } else {
          this._scratchVec.copy(c.localOffset).applyAxisAngle(this._upAxis, c.attachedVehicle.yaw);
          c.worldPos.copy(c.attachedVehicle.position).add(this._scratchVec);
          c.mesh.position.copy(c.worldPos);
          this._scratchQuat
            .setFromAxisAngle(this._upAxis, c.attachedVehicle.yaw)
            .multiply(c.baseQuat);
          c.mesh.quaternion.copy(this._scratchQuat);
        }
      }
      c.beepTimerSec -= dt;
      if (c.beepTimerSec <= 0) {
        c.beepTimerSec = 1.15;
        c.ledMesh.visible = !c.ledMesh.visible;
        if (c.worldPos.distanceTo(player.position) < 28) {
          this.audio.playSpatial('c4_beep', c.worldPos.x, c.worldPos.y, c.worldPos.z, 3, 0.35);
        }
      }
    }

  }

  /** Staggered C4 detonations, each resolving as a player-owned charge. */
  private detonatePendingCharges(
    dt: number,
    player: PlayerController,
    collision: CollisionWorld,
    enemies: EnemyManager,
    vehicles: VehicleManager,
    airCombat: AirCombatManager,
    destruction: DestructionSystem,
    reducedMotion: boolean,
    callbacks: ExplosiveCallbacks
  ): void {
    // Staggered C4 detonations
    for (let i = this.pendingC4Detonations.length - 1; i >= 0; i--) {
      const pend = this.pendingC4Detonations[i];
      pend.delaySec -= dt;
      if (pend.delaySec <= 0) {
        this.pendingC4Detonations.splice(i, 1);
        const c = pend.charge;
        c.detonated = true;
        this.scene.remove(c.mesh);
        if (c.resourceId) {
          this.resourceManager.release(c.resourceId);
          c.resourceId = null;
        }
        this.deployedC4 = this.deployedC4.filter((item) => item.id !== c.id);
        this.c4Detonations++;

        const prof = EXPLOSIVE_BY_ID.c4_charge;
        this.vfx.spawnExplosion(c.worldPos.x, c.worldPos.y, c.worldPos.z, 1.8);
        this.audio.playSpatial('explosion', c.worldPos.x, c.worldPos.y, c.worldPos.z, 9, 0.95);

        this.resolveExplosion(
          {
            explosiveId: 'c4_charge',
            category: prof.category,
            x: c.worldPos.x,
            y: c.worldPos.y,
            z: c.worldPos.z,
            innerRadius: prof.blast.innerRadius,
            radius: prof.blast.outerRadius,
            damage: prof.blast.maxDamage,
            falloffExponent: prof.blast.falloffExponent,
            vehicleDamageMultiplier: prof.blast.vehicleDamageMultiplier,
            destructionPower: prof.blast.destructionPower,
            fromPlayer: true,
            sourceUnitId: 'player',
            sourceSquadId: 'player',
            sourceDomain: 'ground',
          },
          player,
          collision,
          enemies,
          vehicles,
          airCombat,
          destruction,
          reducedMotion,
          callbacks
        );
      }
    }

  }

  /** Ground-target ring pulse and expiry. */
  private updateStrikeMarkers(dt: number): void {
    // Update ground target rings
    for (let i = this.strikeMarkers.length - 1; i >= 0; i--) {
      const m = this.strikeMarkers[i];
      m.remainingSec -= dt;
      const pulse = 1 + Math.sin(m.remainingSec * 12) * 0.16;
      m.mesh.scale.set(pulse, pulse, 1);
      if (m.remainingSec <= 0) {
        this.scene.remove(m.mesh);
        if (m.resourceId) {
          this.resourceManager.release(m.resourceId);
          m.resourceId = null;
        }
        this.strikeMarkers.splice(i, 1);
      }
    }

  }

  /** Strategic nuclear countdown and launch. */
  private updateNukeCountdown(dt: number): void {
    // Strategic Nuclear Countdown -> Launch Delivery Projectile
    if (this.nukeCountdownSec > 0) {
      this.nukeCountdownSec = Math.max(0, this.nukeCountdownSec - dt);
      this.nukeSirenAccum += dt;
      if (this.nukeSirenAccum >= 1.65 && this.nukeCountdownSec > 0.4) {
        this.nukeSirenAccum = 0;
        this.audio.play2D('nuke_siren', 9, 0.72);
      }

      if (this.nukeCountdownSec <= 0) {
        this.airstrikeCoordinator.launchStrategicNuke(this.nukeTarget, this.projectiles);
      }
    }

  }

  /** Fallout zone decay and per-tick radiation damage. */
  private applyFalloutHazards(
    dt: number,
    player: PlayerController,
    enemies: EnemyManager,
    callbacks: ExplosiveCallbacks
  ): void {
    // Tactical Fallout Hazard Zone environmental decay (4.5 HP/s)
    for (let i = this.activeFalloutZones.length - 1; i >= 0; i--) {
      const zone = this.activeFalloutZones[i];
      zone.remainingSec -= dt;
      zone.damageTickAccum += dt;
      if (zone.damageTickAccum >= 0.5) {
        const stepDmg = 4.5 * zone.damageTickAccum;
        zone.damageTickAccum = 0;

        if (player.alive) {
          const dp = Math.hypot(player.position.x - zone.center.x, player.position.z - zone.center.z);
          if (dp <= zone.radius) {
            const wasInVehicle = player.isOccupyingVehicle();
            player.applyDirectStatusDamage(stepDmg, zone.center.x, zone.center.z);
            const { armorAbsorbed, healthLost } = player.getLastDamageBreakdown();
            if (armorAbsorbed + healthLost > 0 && this.telemetry) {
              this.telemetry.recordPlayerDamage(
                this.telemetry.nextShotId(),
                'fallout_hazard',
                'ordnance',
                'ground',
                'enemy_rocket',
                'splash',
                armorAbsorbed + healthLost,
                armorAbsorbed,
                healthLost,
                {
                  attackerArchetype: 'fallout_hazard',
                  attackerName: 'Radiation Fallout Zone',
                  weaponLabel: 'Nuclear Fallout',
                  distanceMeters: Number(dp.toFixed(1)),
                  rawDamage: Number(stepDmg.toFixed(2)),
                  inVehicle: wasInVehicle,
                  incomingAngleRad: player.computeRelativeThreatAngle(zone.center.x, zone.center.z),
                }
              );
            }
          }
        }
        for (const u of enemies.getUnits()) {
          if (!u.alive) continue;
          const de = Math.hypot(u.position.x - zone.center.x, u.position.z - zone.center.z);
          if (de <= zone.radius) {
            const killed = enemies.damageUnit(u, stepDmg * 2.2, false);
            if (killed) callbacks.onEnemyKilled(u, 'FALLOUT');
          }
        }
      }

      if (zone.remainingSec <= 0) {
        this.activeFalloutZones.splice(i, 1);
      }
    }  }

  /**
   * Centralized explosion resolver with per-(explosionId, entityId) deduplication guard,
   * occlusion attenuation, vehicle/destruction multipliers, and full telemetry recording.
   */
  resolveExplosion(
    ev: ExplosionEvent,
    player: PlayerController,
    collision: CollisionWorld,
    enemies: EnemyManager,
    vehicles: VehicleManager,
    airCombat: AirCombatManager,
    destruction: DestructionSystem,
    reducedMotion: boolean,
    callbacks: ExplosiveCallbacks,
    cascadeDamagedIds?: Set<string>,
    chainExplosionId?: number
  ): number {
    const explosionId = this.telemetry?.nextExplosionId() ?? this.rng.nextInt(1, 1e6);
    const playerDamageExplosionId = chainExplosionId ?? explosionId;
    const isRootExplosion = !cascadeDamagedIds;
    const damagedIds = cascadeDamagedIds ?? (this._damagedIdSetPool.pop() ?? new Set<string>());
    if (isRootExplosion) {
      damagedIds.clear();
    }
    try {
      const isStrategic = ev.explosiveId === 'strategic_nuclear_weapon';

      if (isStrategic) {
        this.vfx.spawnStrategicNukeVfx(ev.x, ev.y, ev.z, reducedMotion);
        this.audio.play2D('nuke_detonation', 10, 0.96);
        this.activeFalloutZones.push({
          center: new THREE.Vector3(ev.x, ev.y, ev.z),
          radius: ExplosiveManager.FALLOUT_RADIUS_METERS,
          remainingSec: ExplosiveManager.FALLOUT_DURATION_SEC,
          damageTickAccum: 0,
        });
        callbacks.onAlert('TRIDENT-X DETONATION — FALLOUT HAZARD ZONE ACTIVE (60s)', 4.2);
      }

      const { entitiesHit, totalDamageDealt, occludedCount } =
        this.damageMediator.applyRadialExplosionDamage(
          ev,
          {
            explosionId,
            playerDamageExplosionId,
            player,
            collision,
            enemies,
            vehicles,
            airCombat,
            destruction,
            reducedMotion,
            callbacks,
            telemetry: this.telemetry ?? null,
            damagedIds,
            onCascadeExplosion: (cascadeEv) => {
              const cascadeIds = this._damagedIdSetPool.pop() ?? new Set<string>();
              cascadeIds.clear();
              try {
                this.resolveExplosion(
                  cascadeEv,
                  player,
                  collision,
                  enemies,
                  vehicles,
                  airCombat,
                  destruction,
                  reducedMotion,
                  callbacks,
                  cascadeIds,
                  playerDamageExplosionId
                );
              } finally {
                cascadeIds.clear();
                if (this._damagedIdSetPool.length < 6) {
                  this._damagedIdSetPool.push(cascadeIds);
                }
              }
            },
          },
          callbacks.getFriendlyOperators?.()
        );

      this.telemetry?.recordExplosion({
        explosionId,
        explosiveId: ev.explosiveId,
        category: ev.category,
        x: Number(ev.x.toFixed(1)),
        y: Number(ev.y.toFixed(1)),
        z: Number(ev.z.toFixed(1)),
        innerRadius: ev.innerRadius,
        outerRadius: ev.radius,
        maxDamage: ev.damage,
        entitiesHit,
        occludedCount,
        totalDamageDealt: Number(totalDamageDealt.toFixed(1)),
        isStrategic,
      });

      callbacks.onBlastResolved?.(ev);

      return explosionId;
    } finally {
      if (isRootExplosion) {
        damagedIds.clear();
        if (this._damagedIdSetPool.length < 6) {
          this._damagedIdSetPool.push(damagedIds);
        }
      }
    }
  }
}
