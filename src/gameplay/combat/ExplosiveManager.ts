import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import type { IResettable } from '@/src/core/contracts/IResettable';
import { ResourceScope } from '@/src/core/ResourceManager';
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
import type { IExplosiveVisualPresenter } from '@/src/gameplay/contracts/ExplosiveVisualContracts';

interface DeployedC4 {
  id: string;
  /** Current world position; also the blast origin, so gameplay keeps owning it. */
  worldPos: THREE.Vector3;
  attachedVehicle: VehicleEntity | null;
  localOffset: THREE.Vector3;
  armedTimerSec: number;
  beepTimerSec: number;
  /** Mirrors the status LED so the presenter can be driven without reading render state back. */
  ledVisible: boolean;
  /** Scheduled by the detonator; still tracks its host vehicle until the fuse lands. */
  detonating: boolean;
  detonated: boolean;
}

interface PendingDetonation {
  charge: DeployedC4;
  delaySec: number;
}

/** A delivered airstrike target ring; the lifetime lives here, the mesh lives in the presenter. */
interface StrikeMarkerState {
  id: string;
  remainingSec: number;
}

import { StrategicAirstrikeCoordinator } from './StrategicAirstrikeCoordinator';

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
  private strikeMarkers: StrikeMarkerState[] = [];
  private strikeMarkerSeq = 0;

  private nukeUsed = false;
  private nukePendingConfirmSec = 0;
  private nukeCountdownSec = 0;
  private nukeTarget = new THREE.Vector3();
  private nukeSirenAccum = 0;
  private activeFalloutZones: FalloutZone[] = [];

  private previewValid = false;
  /** Mirrors the wireframe's visibility so `isPreviewVisible()` works with no presenter attached. */
  private previewVisible = false;
  private c4Priming = false;
  private previewHitPos = new THREE.Vector3();
  private previewNormal = new THREE.Vector3(0, 1, 0);
  private previewHitColliderId: string | null = null;

  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _upAxis = new THREE.Vector3(0, 1, 0);
  private readonly _scratchVec = new THREE.Vector3();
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
  private visualPresenter: IExplosiveVisualPresenter | null = null;
  public rng: SimulationRng = new SimulationRng(888);

  constructor(
    private readonly vfx: VFXPool,
    private readonly audio: AudioManager,
    private readonly projectiles: ProjectileManager,
    private readonly telemetry?: CombatTelemetryRecorder
  ) {}

  /**
   * Attaches (or detaches) the rendering presenter that now owns the C4 wireframe, planted charge
   * meshes and airstrike rings. The composition root owns the presenter's lifetime; this manager
   * only drives it. With no presenter attached everything above still runs — that is the headless
   * path used by tests.
   */
  public setVisualPresenter(presenter: IExplosiveVisualPresenter | null): void {
    this.visualPresenter = presenter;
    this.syncPreviewVisual();
  }

  reset(): void {
    for (const c of this.deployedC4) {
      this.visualPresenter?.removePlantedC4(c.id);
    }
    this.deployedC4 = [];
    this.pendingC4Detonations = [];
    for (const m of this.strikeMarkers) {
      this.visualPresenter?.removeStrikeMarker(m.id);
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
    this.previewVisible = false;
    this.visualPresenter?.hidePreview();
    this.previewValid = false;
    this.c4Priming = false;
    this.c4Seq = 0;
    this.strikeMarkerSeq = 0;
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
      this.hidePreviewVisual();
    }
  }

  isC4Priming(): boolean {
    return this.c4Priming;
  }

  isPreviewVisible(): boolean {
    return this.previewVisible;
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
      this.hidePreviewVisual();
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
      this.hidePreviewVisual();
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

    this.showPreviewVisual();
  }

  private showPreviewVisual(): void {
    this.previewVisible = true;
    this.visualPresenter?.showPreview(
      this.previewHitPos.x,
      this.previewHitPos.y,
      this.previewHitPos.z,
      this.previewNormal
    );
  }

  private hidePreviewVisual(): void {
    this.previewVisible = false;
    this.visualPresenter?.hidePreview();
  }

  /** Reconciles the presenter with the manager's preview state after an attach/detach. */
  private syncPreviewVisual(): void {
    if (this.previewVisible) {
      this.showPreviewVisual();
    } else {
      this.hidePreviewVisual();
    }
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
          this.hidePreviewVisual();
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

    this.visualPresenter?.addPlantedC4(
      id,
      this.previewHitPos.x,
      this.previewHitPos.y,
      this.previewHitPos.z,
      this.previewNormal,
      scope
    );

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
      worldPos: this.previewHitPos.clone(),
      attachedVehicle,
      localOffset,
      armedTimerSec: EXPLOSIVE_BY_ID.c4_charge.detonation.armingDelaySec,
      beepTimerSec: 0.4,
      ledVisible: true,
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
    const id = `strike_marker_${++this.strikeMarkerSeq}`;
    this.visualPresenter?.addStrikeMarker(id, pos.x, pos.y, pos.z, scope);
    this.strikeMarkers.push({ id, remainingSec: durationSec });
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
          // The charge keeps its last attached transform; the presenter is left untouched.
          c.attachedVehicle = null;
        } else {
          this._scratchVec.copy(c.localOffset).applyAxisAngle(this._upAxis, c.attachedVehicle.yaw);
          c.worldPos.copy(c.attachedVehicle.position).add(this._scratchVec);
          this.visualPresenter?.syncPlantedC4Transform(
            c.id,
            c.worldPos.x,
            c.worldPos.y,
            c.worldPos.z,
            c.attachedVehicle.yaw
          );
        }
      }
      c.beepTimerSec -= dt;
      if (c.beepTimerSec <= 0) {
        c.beepTimerSec = 1.15;
        c.ledVisible = !c.ledVisible;
        this.visualPresenter?.setPlantedC4LedVisible(c.id, c.ledVisible);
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
        this.visualPresenter?.removePlantedC4(c.id);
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
      this.visualPresenter?.pulseStrikeMarker(m.id, m.remainingSec);
      if (m.remainingSec <= 0) {
        this.visualPresenter?.removeStrikeMarker(m.id);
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
        // The detonation's fireball and cue are presentation: the presenter owns them (and no-ops
        // when headless). Gameplay below still owns the fallout zone, its radius and its lifetime.
        this.visualPresenter?.spawnStrategicNukeBlast(
          ev.x,
          ev.y,
          ev.z,
          ExplosiveManager.FALLOUT_RADIUS_METERS,
          reducedMotion
        );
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
