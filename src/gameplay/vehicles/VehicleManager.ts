import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { getOrCreateSharedCharredMaterial } from '@/src/core/materials/materialUtils';
import type { IResettable } from '@/src/core/contracts/IResettable';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import type { InputQueryPort } from '@/src/gameplay/contracts/GameplayPorts';
import { formatCollisionLayer, PHYSICS_MASKS } from '@/src/physics/contracts/PhysicsLayers';
import type { PhysicsBodyInspectorRow } from '@/src/physics/contracts/PhysicsTypes';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER, SpatialAABB } from '@/src/physics/SpatialHash';
import {
  DIFFICULTY_COMBAT_PROFILES,
  ENEMY_WEAPON_PROFILES,
} from '@/src/schemas/combat.schema';
import { Difficulty, MapId } from '@/src/schemas/common.schema';
import { MiniMapBlip, VehicleCameraMode } from '@/src/schemas/events.schema';
import { VehicleType } from '@/src/schemas/mission.schema';
import { buildVehicleRig, type BuiltVehicleRig } from '@/src/world/rigs/VehicleRigBuilder';
import type { IMaterialPrewarmProbe } from '@/src/gameplay/contracts/MaterialPrewarmContracts';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import type { EnemyDebugInspectorRow } from '@/src/core/contracts/telemetry';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { CameraSpringDebugRay, VehicleCameraRig } from './VehicleCameraRig';
import { getVehicleHandlingSpec, stepVehicleHandling } from './VehicleHandlingProfile';
import {
  computeRadialDamageFalloff,
  formatSpreadDeg,
} from './VehicleAirCombatHelpers';
import { HitscanTarget } from '@/src/gameplay/weapons/WeaponSystem';
import type { SquadVehicleSeatView } from '@/src/gameplay/squad/FriendlySquadManager';
import { VehicleEntity } from './VehicleTypes';
import { VehicleMountService } from './VehicleMountService';
import { VehicleCombatAi } from './VehicleCombatAi';
import { VehicleWheelContact } from './VehicleWheelContact';
import { VehicleEgressResolver, type EgressPoint } from './VehicleEgressResolver';
import { LockSlot, LockSlotPool } from './LockSlotPool';

export type { VehicleEntity } from './VehicleTypes';

export const VEHICLE_REVERSE_ENTER_SPEED = 0.45;
export const VEHICLE_REVERSE_EXIT_SPEED = 0.85;
export const VEHICLE_REVERSE_CONFIRM_SEC = 0.16;

const VEHICLE_DISPLAY_NAMES: Record<VehicleType, string> = {
  military_jeep: 'Strike Jeep',
  armored_truck: 'Armored Extraction Truck',
  enemy_technical: 'Hostile Technical',
  enemy_apc: 'Hostile APC',
};

const VEHICLE_MAX_HEALTH: Record<VehicleType, number> = {
  military_jeep: 380,
  armored_truck: 620,
  enemy_technical: 280,
  enemy_apc: 460,
};

const VEHICLE_MAX_SPEED: Record<VehicleType, number> = {
  military_jeep: 28,
  armored_truck: 23,
  enemy_technical: 16,
  enemy_apc: 13,
};

/** Un-projected collision box of an archetype; the collider projects it against yaw. */
interface VehicleDimensions {
  readonly isHeavy: boolean;
  readonly halfWidth: number;
  readonly halfLength: number;
}

function getVehicleDimensions(type: VehicleType): VehicleDimensions {
  const isHeavy = type === 'armored_truck' || type === 'enemy_apc';
  return {
    isHeavy,
    halfWidth: isHeavy ? 1.48 : 1.25,
    halfLength: isHeavy ? 2.75 : 2.25,
  };
}

/** Yaw-projected static AABB; `halfExtX/Z` keep the un-projected box for OBB tests. */
function createVehicleCollider(
  id: string,
  pos: { x: number; y: number; z: number },
  groundY: number,
  yaw: number,
  dimensions: VehicleDimensions
): SpatialAABB {
  const { halfWidth, halfLength } = dimensions;
  const cosY = Math.abs(Math.cos(yaw));
  const sinY = Math.abs(Math.sin(yaw));
  const worldHalfX = halfWidth * cosY + halfLength * sinY;
  const worldHalfZ = halfWidth * sinY + halfLength * cosY;

  return {
    id: `collider_${id}`,
    minX: pos.x - worldHalfX,
    minY: groundY,
    minZ: pos.z - worldHalfZ,
    maxX: pos.x + worldHalfX,
    maxY: groundY + 2.4,
    maxZ: pos.z + worldHalfZ,
    layer: COLLISION_LAYER.VEHICLE,
    tag: 'vehicle',
    entityId: id,
    yaw,
    centerX: pos.x,
    centerZ: pos.z,
    halfExtX: halfWidth,
    halfExtZ: halfLength,
  };
}

/**
 * Everything `buildVehicleEntity` reads, resolved by `spawnVehicle` in its original evaluation order.
 * Carried as one object because the entity literal needs ~15 spawn locals; passing them positionally
 * would re-introduce the long parameter list this split exists to remove.
 */
interface VehicleConstructionContext {
  readonly id: string;
  readonly squadId: string;
  readonly type: VehicleType;
  readonly hostile: boolean;
  readonly isConvoyTarget: boolean;
  readonly difficulty: Difficulty;
  /** `this.seq` *after* the id increment — several fields derive from its low bits. */
  readonly spawnSeq: number;
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  readonly yaw: number;
  readonly dimensions: VehicleDimensions;
  readonly collider: SpatialAABB;
  readonly rig: BuiltVehicleRig;
}

export class VehicleManager implements IResettable {
  public reset(): void {
    this.clear();
  }
  private vehicles: VehicleEntity[] = [];
  private collisionRef: CollisionWorld | null = null;
  private mountedPlayer: PlayerController | null = null;
  private seq = 0;
  private difficulty: Difficulty = 'normal';
  private mapId: MapId = 'warzone_city';
  private simTimeSec = 0;
  private readonly cameraRig = new VehicleCameraRig();
  private readonly mountService = new VehicleMountService();
  private readonly combatAi = new VehicleCombatAi();
  private readonly wheelContact = new VehicleWheelContact();
  private readonly egressResolver = new VehicleEgressResolver();
  private readonly seatExitPoint: EgressPoint = { x: 0, y: 0, z: 0 };
  private readonly _muzzlePos = new THREE.Vector3();
  private readonly _turretDir = new THREE.Vector3();
  private prewarmProbe: IMaterialPrewarmProbe | null = null;
  private readonly _hitscanPool: Array<{
    target: HitscanTarget;
    veh: VehicleEntity | null;
    cb: ((veh: VehicleEntity, killed: boolean) => void) | null;
  }> = [];
  private readonly _lockSlots = new LockSlotPool();
  private readonly _blipPool: MiniMapBlip[] = [];
  private readonly vehicleById = new Map<string, VehicleEntity>();
  private readonly _seatViewById = new Map<string, SquadVehicleSeatView>();
  private readonly _seatViewsScratch: SquadVehicleSeatView[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly resourceManager: ResourceManager,
    private readonly vfx: VFXPool,
    private readonly audio: AudioManager,
    private readonly coordinator?: CombatEngagementCoordinator,
    private readonly ballistics?: BallisticSolver,
    private readonly telemetry?: CombatTelemetryRecorder
  ) {}

  getCameraMode(): VehicleCameraMode {
    return this.cameraRig.getMode();
  }

  setCameraMode(mode: VehicleCameraMode): void {
    this.cameraRig.setMode(mode);
  }

  cycleCameraMode(): VehicleCameraMode {
    return this.cameraRig.cycleMode();
  }

  private ensureCharredMaterial(): THREE.MeshStandardMaterial {
    return getOrCreateSharedCharredMaterial();
  }

  /**
   * Attaches the render-side probe that makes the renderer compile the material's shader program.
   * The composition root owns it; with no probe attached `prewarm()` still returns the material and
   * the program builds lazily on first use (the headless path).
   */
  public setPrewarmProbe(probe: IMaterialPrewarmProbe | null): void {
    this.prewarmProbe = probe;
  }

  public prewarm(): THREE.MeshStandardMaterial {
    const mat = this.ensureCharredMaterial();
    this.prewarmProbe?.ensure(mat);
    return mat;
  }

  private removePrewarmProbe(): void {
    this.prewarmProbe?.dispose();
  }

  getCameraDebugRay(): CameraSpringDebugRay {
    return this.cameraRig.getDebugRay();
  }

  getCameraRig(): VehicleCameraRig {
    return this.cameraRig;
  }

  setMapId(mapId: MapId): void {
    this.mapId = mapId;
  }

  getMapId(): MapId {
    return this.mapId;
  }

  notifyManualLookInput(): void {
    this.cameraRig.notifyManualLookInput();
  }

  setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
  }

  getVehicles(): readonly VehicleEntity[] {
    return this.vehicles;
  }

  getVehicleById(id: string): VehicleEntity | undefined {
    return this.vehicleById.get(id);
  }

  /**
   * TRN-37: Exposes friendly vehicle passenger seat occupancy views to FriendlySquadManager
   * with atomic seat reservation and safe lateral egress points (reuses cached wrappers).
   */
  getFriendlySeatViews(): SquadVehicleSeatView[] {
    this._seatViewsScratch.length = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.hostile) continue;
      let view = this._seatViewById.get(v.id);
      if (!view) {
        view = {
          id: v.id,
          alive: v.alive,
          hostile: v.hostile,
          position: v.position,
          yaw: v.yaw,
          healthRatio: v.maxHealth > 0 ? v.health / v.maxHealth : 0,
          maxPassengerSeats: v.maxPassengerSeats,
          occupantIds: v.passengerOccupantIds,
          tryBoardSeat: (operatorId: string) => {
            if (!v.alive || v.hostile) return false;
            if (v.passengerOccupantIds.includes(operatorId)) return true;
            if (v.passengerOccupantIds.length >= v.maxPassengerSeats) return false;
            v.passengerOccupantIds.push(operatorId);
            return true;
          },
          releaseSeat: (operatorId: string, collision?: CollisionWorld) => {
            const idx = v.passengerOccupantIds.indexOf(operatorId);
            if (idx >= 0) {
              v.passengerOccupantIds.splice(idx, 1);
            }
            const sideSign = idx % 2 === 0 ? 1 : -1;
            if (collision) {
              this.egressResolver.resolve(collision, v, sideSign, this.seatExitPoint);
              return {
                x: this.seatExitPoint.x,
                y: this.seatExitPoint.y,
                z: this.seatExitPoint.z,
              };
            }
            const exitDist = v.halfWidth + 1.5;
            return {
              x: v.position.x + Math.cos(v.yaw) * exitDist * sideSign,
              y: v.position.y,
              z: v.position.z - Math.sin(v.yaw) * exitDist * sideSign,
            };
          },
        };
        this._seatViewById.set(v.id, view);
      } else {
        view.alive = v.alive;
        view.yaw = v.yaw;
        view.healthRatio = v.maxHealth > 0 ? v.health / v.maxHealth : 0;
      }
      this._seatViewsScratch.push(view);
    }
    return this._seatViewsScratch;
  }

  spawnVehicle(
    type: VehicleType,
    pos: { x: number; y: number; z: number },
    yaw: number,
    hostile: boolean,
    isConvoyTarget: boolean,
    collision: CollisionWorld,
    scope: ResourceScope
  ): VehicleEntity {
    this.collisionRef = collision;

    // Ground height, rig construction and `this.seq` must stay in this order: the id is derived from
    // the post-increment sequence, and several entity fields read its low bits.
    const groundY = collision.getGroundHeightAt(pos.x, pos.z);
    const rig = this.buildAndRegisterVehicleRig(type, pos, groundY, yaw, hostile, scope);

    const id = `veh_${++this.seq}`;
    const squadId = hostile ? 'squad_armor_convoy' : 'squad_friendly';
    if (hostile) {
      this.coordinator?.registerUnit(id, squadId);
    }

    const dimensions = getVehicleDimensions(type);
    const collider = createVehicleCollider(id, pos, groundY, yaw, dimensions);
    collision.registerStaticCollider(collider);

    const entity = this.buildVehicleEntity({
      id,
      squadId,
      type,
      hostile,
      isConvoyTarget,
      difficulty: this.difficulty,
      spawnSeq: this.seq,
      posX: pos.x,
      posY: groundY,
      posZ: pos.z,
      yaw,
      dimensions,
      collider,
      rig,
    });
    this.vehicles.push(entity);
    this.vehicleById.set(entity.id, entity);
    return entity;
  }

  /** Builds the visual rig, places it in the world and ties its removal to the resource scope. */
  private buildAndRegisterVehicleRig(
    type: VehicleType,
    pos: { x: number; y: number; z: number },
    groundY: number,
    yaw: number,
    hostile: boolean,
    scope: ResourceScope
  ): BuiltVehicleRig {
    const rig = buildVehicleRig(type, hostile, scope, this.resourceManager);
    rig.root.position.set(pos.x, groundY, pos.z);
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.y = yaw;
    this.scene.add(rig.root);
    this.resourceManager.register('object3d', scope, () => this.scene.remove(rig.root));
    return rig;
  }

  /** Initialises the authoritative entity record for a freshly spawned vehicle. */
  private buildVehicleEntity(ctx: VehicleConstructionContext): VehicleEntity {
    const { dimensions, rig, hostile } = ctx;
    const handlingSpec = getVehicleHandlingSpec(ctx.type);
    const weaponProf =
      ENEMY_WEAPON_PROFILES[ctx.type === 'enemy_apc' ? 'enemy_autocannon' : 'enemy_lmg'];
    const diffProf = DIFFICULTY_COMBAT_PROFILES[ctx.difficulty];

    return {
      id: ctx.id,
      squadId: ctx.squadId,
      type: ctx.type,
      displayName: VEHICLE_DISPLAY_NAMES[ctx.type],
      hostile,
      isConvoyTarget: ctx.isConvoyTarget,
      alive: true,
      occupiedByPlayer: false,
      health: VEHICLE_MAX_HEALTH[ctx.type],
      maxHealth: VEHICLE_MAX_HEALTH[ctx.type],
      turretAmmo: handlingSpec.maxTurretAmmo,
      maxTurretAmmo: handlingSpec.maxTurretAmmo,
      lastDamagedAtSec: -999,
      position: new THREE.Vector3(ctx.posX, ctx.posY, ctx.posZ),
      centerPos: new THREE.Vector3(ctx.posX, ctx.posY + 1.2, ctx.posZ),
      yaw: ctx.yaw,
      speed: 0,
      maxSpeed: VEHICLE_MAX_SPEED[ctx.type],
      steerAngle: 0,
      driveGear: 'NEUTRAL_HOLD',
      reverseConfirmTimer: 0,
      handbrakeActive: false,
      chassisPitch: 0,
      chassisPitchVel: 0,
      chassisRoll: 0,
      chassisRollVel: 0,
      chassisHeave: 0,
      chassisHeaveVel: 0,
      prevSpeed: 0,
      prevTerrainY: ctx.posY,
      wheelRestY: rig.wheelRestY,
      wheelLocalPositions: rig.wheelLocalPositions,
      wheelCompression: [0, 0, 0, 0],
      wheelVelocity: [0, 0, 0, 0],
      halfWidth: dimensions.halfWidth,
      halfLength: dimensions.halfLength,
      state: 'UNAWARE',
      hasLos: false,
      losBlockerId: null,
      losLostDurationSec: 0,
      obstructionStartSec: null,
      blockedShotAttempts: 0,
      lastLosRecoverySec: null,
      detectedPlayer: false,
      lastKnownPosition: null,
      lkpTimestampSec: -999,
      initialGraceTimerSec: hostile
        ? diffProf.airInitialGraceSec * 0.55 + (ctx.spawnSeq % 3) * 0.35
        : 0,
      reactionTimerSec: 0,
      turretFireCooldown: 1.0 + (ctx.spawnSeq % 3) * 0.4,
      burstShotsRemaining: 0,
      burstShotIndex: 0,
      ammoInMag: weaponProf.magazineSize,
      magSize: weaponProf.magazineSize,
      isReloading: false,
      reloadTimerSec: 0,
      lastSpreadRad: weaponProf.baseSpreadRad,
      lastDamageDealt: 0,
      lastDamageTimeSec: null,
      lastColliderHit: null,
      activeContacts: 0,
      waypointIndex: -1,
      stuckTimerSec: 0,
      avoidanceTimerSec: 0,
      avoidanceSteerDir: ctx.spawnSeq % 2 === 0 ? 1 : -1,
      collider: ctx.collider,
      meshRoot: rig.root,
      chassisGroup: rig.chassisGroup,
      wheels: rig.wheels,
      suspensionStruts: rig.suspensionStruts,
      turret: rig.turret,
      turretGun: rig.turretGun,
      driverSeatLocal: rig.driverSeatLocal,
      turretOpticLocal: rig.turretOpticLocal,
      fpvHiddenMeshes: rig.fpvHiddenMeshes,
      passengerOccupantIds: [],
      maxPassengerSeats: hostile ? 0 : dimensions.isHeavy ? 3 : 2,
    };
  }

  public resetVehicleSuspension(veh: VehicleEntity): void {
    this.wheelContact.resetSuspension(veh);
  }

  public updateVehicleSuspension(
    veh: VehicleEntity,
    dt: number,
    collision: CollisionWorld,
    netLongitudinalInput: number,
    impactImpulse = 0
  ): void {
    this.wheelContact.stepSuspension(veh, dt, collision, netLongitudinalInput, impactImpulse);
  }

  getPlayerVehicle(): VehicleEntity | null {
    return this.vehicles.find((v) => v.occupiedByPlayer && v.alive) ?? null;
  }

  getNearestInteractableVehicle(playerPos: THREE.Vector3): VehicleEntity | null {
    let best: VehicleEntity | null = null;
    let bestDist = 5.0;
    for (const v of this.vehicles) {
      if (!v.alive || v.hostile || v.occupiedByPlayer) continue;
      const d = v.position.distanceTo(playerPos);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  getNearestFriendlyVehicle(pos: THREE.Vector3, maxDist = 7.5): VehicleEntity | null {
    let best: VehicleEntity | null = null;
    let bestDist = maxDist;
    for (const v of this.vehicles) {
      if (!v.alive || v.hostile) continue;
      const d = v.position.distanceTo(pos);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  repairAndRearmVehicle(
    veh: VehicleEntity,
    hullFraction: number,
    turretAmmoFraction: number
  ): { hullAdded: number; turretAmmoAdded: number; alreadyFull: boolean } {
    if (!veh.alive) {
      return { hullAdded: 0, turretAmmoAdded: 0, alreadyFull: true };
    }
    const beforeHp = veh.health;
    const beforeAmmo = veh.turretAmmo;
    const hpGrant = Math.ceil(veh.maxHealth * Math.max(0.05, hullFraction));
    const ammoGrant = Math.ceil(veh.maxTurretAmmo * Math.max(0.05, turretAmmoFraction));
    veh.health = Math.min(veh.maxHealth, veh.health + hpGrant);
    veh.turretAmmo = Math.min(veh.maxTurretAmmo, veh.turretAmmo + ammoGrant);
    const hullAdded = Math.max(0, Math.round(veh.health - beforeHp));
    const turretAmmoAdded = Math.max(0, Math.round(veh.turretAmmo - beforeAmmo));
    return {
      hullAdded,
      turretAmmoAdded,
      alreadyFull: hullAdded === 0 && turretAmmoAdded === 0,
    };
  }

  forceExitIfOccupied(player: PlayerController, collision?: CollisionWorld): void {
    const current = this.getPlayerVehicle();
    if (current) {
      this.mountService.ejectPlayerFromVehicle(
        current,
        player,
        this.cameraRig,
        (v) => this.resetVehicleSuspension(v),
        collision
      );
    } else {
      player.setOccupiedVehicleShield(null, null);
      this.mountedPlayer = null;
    }
  }

  private ejectPlayerFromVehicle(
    veh: VehicleEntity,
    player: PlayerController,
    collision?: CollisionWorld
  ): void {
    this.mountService.ejectPlayerFromVehicle(
      veh,
      player,
      this.cameraRig,
      (v) => this.resetVehicleSuspension(v),
      collision
    );
    this.mountedPlayer = null;
  }

  togglePlayerVehicle(player: PlayerController, collision?: CollisionWorld): boolean {
    const current = this.getPlayerVehicle();
    if (current) {
      this.ejectPlayerFromVehicle(current, player, collision);
      this.audio.play2D('ui_click', 4, 0.45);
      return false;
    }

    // Downed/dead actors may still bail out of a vehicle above, but can never board one.
    if (!player.alive) return false;

    const near = this.getNearestInteractableVehicle(player.position);
    if (near) {
      this.collisionRef = collision ?? this.collisionRef;
      near.occupiedByPlayer = true;
      this.mountedPlayer = player;
      this.resetVehicleSuspension(near);
      player.setOccupiedVehicleShield(near.collider.id, (amount) => {
        const destroyed = this.damageVehicle(near, amount, undefined, player, collision);
        return {
          hullDestroyed: destroyed,
          residualPlayerDamage: destroyed ? Math.min(24, amount * 0.35) : 0,
        };
      });
      this.cameraRig.resetForVehicleEntry(near, player);
      this.audio.play2D('engine', 5, 0.55);
      return true;
    }
    return false;
  }

  damageVehicle(
    veh: VehicleEntity,
    damage: number,
    onConvoyDestroyed?: (v: VehicleEntity) => void,
    player?: PlayerController,
    collision?: CollisionWorld
  ): boolean {
    if (!veh.alive) return false;
    veh.health -= damage;
    veh.lastDamagedAtSec = this.telemetry?.getElapsedSec() ?? this.simTimeSec;
    if (veh.health <= 0) {
      const prevState = veh.state;
      const wasOccupied = veh.occupiedByPlayer;
      veh.health = 0;
      veh.alive = false;
      veh.occupiedByPlayer = false;
      veh.state = 'DEAD';
      if (wasOccupied) {
        const occupant = player ?? this.mountedPlayer;
        if (occupant) {
          this.ejectPlayerFromVehicle(veh, occupant, collision);
        } else {
          this.cameraRig.onVehicleExit(veh);
        }
      }
      if (veh.hostile) {
        this.telemetry?.recordStateTransition(veh.id, veh.squadId, 'vehicle', prevState, 'DEAD');
      }
      this.coordinator?.notifyUnitDisabled(veh.id, veh.squadId, 'vehicle', 'death');
      this.vfx.spawnExplosion(veh.position.x, veh.position.y + 1.2, veh.position.z, 1.8);
      this.audio.playSpatial('explosion', veh.position.x, veh.position.y + 1, veh.position.z, 9, 0.95);
      const charredMat = this.ensureCharredMaterial();
      veh.meshRoot.traverse((c) => {
        if (
          c instanceof THREE.Mesh &&
          c.material instanceof THREE.MeshStandardMaterial &&
          !c.material.transparent
        ) {
          c.material = charredMat;
        }
      });
      if (veh.hostile && veh.isConvoyTarget) {
        onConvoyDestroyed?.(veh);
      }
      return true;
    }
    return false;
  }

  applyRadialExplosion(
    x: number,
    y: number,
    z: number,
    radius: number,
    damage: number,
    onConvoyDestroyed?: (v: VehicleEntity) => void,
    player?: PlayerController,
    collision?: CollisionWorld
  ): void {
    this.collisionRef = collision ?? this.collisionRef;
    for (const v of this.vehicles) {
      if (!v.alive) continue;
      const dist = Math.hypot(v.position.x - x, v.position.y + 1 - y, v.position.z - z);
      if (dist <= radius + 1.8) {
        const falloff = computeRadialDamageFalloff(dist, radius, 2, 0.25);
        this.damageVehicle(v, damage * falloff, onConvoyDestroyed, player, collision);
      }
    }
  }

  fillHitscanTargets(
    out: HitscanTarget[],
    onHitCallback: (veh: VehicleEntity, killed: boolean) => void
  ): void {
    let slotIdx = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.alive || !v.hostile) continue;
      let slot = this._hitscanPool[slotIdx];
      if (!slot) {
        const newSlot: {
          target: HitscanTarget;
          veh: VehicleEntity | null;
          cb: ((veh: VehicleEntity, killed: boolean) => void) | null;
        } = {
          veh: null,
          cb: null,
          target: {
            id: v.id,
            kind: 'vehicle',
            name: v.displayName,
            alive: true,
            position: v.centerPos,
            hitRadius: 2.35,
            onHit: (damage) => {
              const cur = newSlot.veh;
              if (!cur) return;
              const killed = this.damageVehicle(cur, damage * 0.65);
              newSlot.cb?.(cur, killed);
            },
          },
        };
        this._hitscanPool.push(newSlot);
        slot = newSlot;
      }
      slot.veh = v;
      slot.cb = onHitCallback;
      slot.target.id = v.id;
      slot.target.name = v.displayName;
      slot.target.alive = v.alive;
      slot.target.position = v.centerPos;
      out.push(slot.target);
      slotIdx++;
    }
  }

  fillLockCandidates(out: LockSlot[]): void {
    this._lockSlots.beginFrame();
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.alive || !v.hostile) continue;
      out.push(
        this._lockSlots.slotFor(v.id, v.alive, v.centerPos, v.displayName.toUpperCase())
      );
    }
    this._lockSlots.endFrame();
  }

  update(
    dt: number,
    input: InputQueryPort,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    roadWaypoints: THREE.Vector3[],
    onTurretHitEnemyCheck: (origin: THREE.Vector3, dir: THREE.Vector3) => void,
    onConvoyDestroyed?: (v: VehicleEntity) => void,
    baseFov = 78,
    hasManualLookInput = false
  ): void {
    this.simTimeSec += dt;
    const nowSec = this.telemetry?.getElapsedSec() ?? this.simTimeSec;

    // Invariant: `mountedPlayer` is only a secondary index over the vehicle flagged
    // `occupiedByPlayer`. A teardown path that clears occupancy without ejecting would otherwise
    // leave this pointing at a previous mission's player object, which the destruction path uses
    // as an ejection target. Clear the stale index without touching that object: it may no longer
    // belong to this world, so even clearing its shield would be a cross-mission write.
    if (this.mountedPlayer !== null && !this.vehicles.some((v) => v.occupiedByPlayer)) {
      this.mountedPlayer = null;
    }

    for (const v of this.vehicles) {
      if (!v.alive) continue;

      if (v.occupiedByPlayer) {
        const destroyedThisTick = this.drivePlayerVehicle(
          v,
          dt,
          input,
          player,
          camera,
          collision,
          onTurretHitEnemyCheck,
          onConvoyDestroyed,
          baseFov,
          hasManualLookInput
        );
        if (destroyedThisTick) continue;
      } else if (v.hostile) {
        this.stepHostileVehicle(v, dt, nowSec, player, collision, roadWaypoints);
      }

      if (!v.occupiedByPlayer) {
        this.wheelContact.animateWheels(v, dt, false);
      }
      v.centerPos.set(v.position.x, v.position.y + 1.2, v.position.z);
    }
  }

  /** Player-driven chassis, collision, suspension, camera and turret. Returns true if destroyed. */
  private drivePlayerVehicle(
    v: VehicleEntity,
    dt: number,
    input: InputQueryPort,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    onTurretHitEnemyCheck: (origin: THREE.Vector3, dir: THREE.Vector3) => void,
    onConvoyDestroyed: ((v: VehicleEntity) => void) | undefined,
    baseFov: number,
    hasManualLookInput: boolean
  ): boolean {
    const halfW = v.halfWidth;
    const halfL = v.halfLength;
    const ctrl = input.getVehicleControls();
    v.handbrakeActive = ctrl.handbrake;

    const slopePitchRad = this.wheelContact.measureSlopePitchRad(v, collision);

    const step = stepVehicleHandling({
      type: v.type,
      mapId: this.mapId,
      dt,
      gas: ctrl.gas,
      brakeReverse: ctrl.brakeReverse,
      steer: ctrl.steer,
      handbrake: ctrl.handbrake,
      speed: v.speed,
      maxSpeed: v.maxSpeed,
      steerAngle: v.steerAngle,
      driveGear: v.driveGear,
      reverseConfirmTimer: v.reverseConfirmTimer,
      slopePitchRad,
      reverseEnterSpeed: VEHICLE_REVERSE_ENTER_SPEED,
      reverseExitSpeed: VEHICLE_REVERSE_EXIT_SPEED,
      reverseConfirmSec: VEHICLE_REVERSE_CONFIRM_SEC,
    });

    v.speed = step.speed;
    v.steerAngle = step.steerAngle;
    v.driveGear = step.driveGear;
    v.reverseConfirmTimer = step.reverseConfirmTimer;
    v.yaw += step.yawDeltaRad;

    // Visual front wheel steer & rolling wheel spin
    this.wheelContact.animateWheels(v, dt, true);

    const moveRes = collision.resolveVehicleMovement(
      v.position,
      v.yaw,
      v.speed,
      halfW,
      halfL,
      dt,
      v.id,
      v.collider.id
    );
    v.speed = moveRes.newSpeed;
    v.yaw = moveRes.newYaw;
    v.lastColliderHit = moveRes.lastBlockerId;
    v.activeContacts = moveRes.hitObstacle ? 1 : 0;

    if (moveRes.hitObstacle && moveRes.impactSpeed > 4.0) {
      this.vfx.spawnImpact(
        v.position.x - Math.sin(v.yaw) * halfL,
        v.position.y + 0.9,
        v.position.z - Math.cos(v.yaw) * halfL,
        'metal'
      );
      if (moveRes.hullDamageApplied > 0) {
        const destroyedByImpact = this.damageVehicle(
          v,
          moveRes.hullDamageApplied,
          onConvoyDestroyed,
          player,
          collision
        );
        player.addCameraShake(Math.min(0.45, moveRes.impactSpeed * 0.02));
        if (destroyedByImpact) return true;
      }
      // If rammed another vehicle, apply momentum transfer & hull damage to the struck vehicle
      if (moveRes.blockerCollider?.layer === COLLISION_LAYER.VEHICLE) {
        const otherVeh = this.vehicles.find(
          (o) => o.alive && o.collider.id === moveRes.blockerCollider?.id
        );
        if (otherVeh) {
          const ramDmg = Math.max(18, moveRes.impactSpeed * 5.2);
          this.damageVehicle(otherVeh, ramDmg, onConvoyDestroyed, player, collision);
        }
      }
    }

    this.wheelContact.syncCollider(v, collision);
    player.position.copy(v.position);

    const netLongitudinal = ctrl.gas - ctrl.brakeReverse;
    const impactImpulse = moveRes.hitObstacle ? moveRes.impactSpeed : 0;
    this.updateVehicleSuspension(v, dt, collision, netLongitudinal, impactImpulse);

    // Synchronize visual turret orientation and world matrix BEFORE camera rig update
    const gunPitch = THREE.MathUtils.clamp(player.pitch, -0.35, 0.65);
    v.turret.rotation.y = player.yaw - v.yaw;
    v.turretGun.rotation.x = gunPitch;
    v.meshRoot.updateMatrixWorld(true);

    // Multi-mode VehicleCameraRig (Chase, Driver FPV, Gunner Turret, Tactical Orbit)
    this.cameraRig.updateCamera(dt, v, player, camera, collision, baseFov, hasManualLookInput);

    // The turret ships with a spawn cooldown and the hostile AI ticks its own; the player-driven
    // path must advance it too or the roof turret can never reach zero and never fires.
    v.turretFireCooldown = Math.max(0, v.turretFireCooldown - dt);

    this.tryPlayerTurretFire(v, input, player, camera, gunPitch, onTurretHitEnemyCheck);
    return false;
  }

  /** Turret trigger, ammo, muzzle VFX and hit raycast. */
  private tryPlayerTurretFire(
    v: VehicleEntity,
    input: InputQueryPort,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    gunPitch: number,
    onTurretHitEnemyCheck: (origin: THREE.Vector3, dir: THREE.Vector3) => void
  ): void {
    if (input.isActionHeld('fire') && v.turretFireCooldown <= 0) {
      if (v.turretAmmo <= 0) {
        v.turretFireCooldown = 0.38;
        this.audio.play2D('empty_click', 4, 0.5);
      } else {
        v.turretAmmo = Math.max(0, v.turretAmmo - 1);
        v.turretFireCooldown = 0.12;
        camera.getWorldDirection(this._turretDir);
        // Authoritative turret raycast origin is anchored to un-tilted vehicle root + turret mount
        // so visual chassis suspension pitch/roll/heave never skews ballistic raycast origin or aim.
        const isHeavy = v.type === 'armored_truck' || v.type === 'enemy_apc';
        const turretBaseY = 0.9 + (isHeavy ? 1.35 : 1.05) + 0.6 + 0.12;
        const cosP = Math.cos(gunPitch);
        this._muzzlePos.set(
          v.position.x - Math.sin(player.yaw) * cosP * 1.55,
          v.position.y + turretBaseY + Math.sin(gunPitch) * 1.55,
          v.position.z - Math.cos(player.yaw) * cosP * 1.55
        );
        this.audio.play2D('shot_lmg', 7, 0.55);
        this.vfx.spawnMuzzleLight(this._muzzlePos.x, this._muzzlePos.y, this._muzzlePos.z);
        this.vfx.spawnTracer(
          this._muzzlePos.x,
          this._muzzlePos.y,
          this._muzzlePos.z,
          this._muzzlePos.x + this._turretDir.x * 95,
          this._muzzlePos.y + this._turretDir.y * 95,
          this._muzzlePos.z + this._turretDir.z * 95
        );
        onTurretHitEnemyCheck(this._muzzlePos, this._turretDir);
      }
    }
  }

  /** Hostile convoy AI tick. */
  private stepHostileVehicle(
    v: VehicleEntity,
    dt: number,
    nowSec: number,
    player: PlayerController,
    collision: CollisionWorld,
    roadWaypoints: THREE.Vector3[]
  ): void {
    this.combatAi.stepHostileConvoyAndCombat(
      v,
      dt,
      nowSec,
      this.difficulty,
      roadWaypoints,
      player,
      collision,
      this.ballistics ?? null,
      this.coordinator ?? null,
      this.telemetry ?? null,
      this.audio,
      (veh, col) => this.wheelContact.syncCollider(veh, col),
      (veh, deltaT, col, long, imp) => this.updateVehicleSuspension(veh, deltaT, col, long, imp)
    );
  }

  getDebugInspectorRows(player: PlayerController): EnemyDebugInspectorRow[] {
    const nowSec = this.telemetry?.getElapsedSec() ?? 0;
    const rows: EnemyDebugInspectorRow[] = [];

    for (const v of this.vehicles) {
      if (!v.alive || !v.hostile) continue;
      const dist = v.position.distanceTo(player.position);
      const lease = this.coordinator?.getUnitLease(v.id) ?? null;
      const waiting = this.coordinator?.isUnitWaiting(v.id) ?? false;
      const stats = this.telemetry?.getEnemyStats(v.id) ?? { damage: 0, hits: 0, shots: 0 };

      rows.push({
        id: v.id,
        displayName: v.displayName,
        squadId: v.squadId,
        domain: 'vehicle',
        role: 'vehicle_turret',
        state: v.state,
        detectedPlayer: v.detectedPlayer,
        hasLos: v.hasLos,
        losBlockerId: v.losBlockerId,
        distanceMeters: Number(dist.toFixed(1)),
        x: Number(v.position.x.toFixed(1)),
        y: Number(v.position.y.toFixed(1)),
        z: Number(v.position.z.toFixed(1)),
        yaw: v.yaw,
        fovDeg: 120,
        detectionRange: 68,
        hearingRange: 0,
        lkpX: v.lastKnownPosition ? Number(v.lastKnownPosition.x.toFixed(1)) : null,
        lkpY: v.lastKnownPosition ? Number(v.lastKnownPosition.y.toFixed(1)) : null,
        lkpZ: v.lastKnownPosition ? Number(v.lastKnownPosition.z.toFixed(1)) : null,
        lkpAgeSec: v.lastKnownPosition ? Number(Math.max(0, nowSec - v.lkpTimestampSec).toFixed(1)) : 0,
        reactionTimerSec: Number(v.reactionTimerSec.toFixed(2)),
        fireCooldownSec: Number(v.turretFireCooldown.toFixed(2)),
        ammoInMag: v.ammoInMag,
        magSize: v.magSize,
        isReloading: v.isReloading,
        currentSpreadDeg: formatSpreadDeg(v.lastSpreadRad),
        accuracyPct: stats.shots > 0 ? Number(((stats.hits / stats.shots) * 100).toFixed(0)) : 52,
        tokenStatus: lease ? lease.kind : waiting ? 'WAITING' : 'NONE',
        allowedToFire: Boolean(lease) && v.hasLos && !v.isReloading,
        blockedByCover: !v.hasLos && v.losBlockerId !== null,
        shotsFired: stats.shots,
        shotsHit: stats.hits,
        totalDamageDealt: Number(stats.damage.toFixed(1)),
        lastDamageAmount: Number(v.lastDamageDealt.toFixed(1)),
        lastDamageTimeSec: v.lastDamageTimeSec !== null ? Number(v.lastDamageTimeSec.toFixed(1)) : null,
        obstructionDurationSec:
          v.obstructionStartSec !== null ? Number(Math.max(0, nowSec - v.obstructionStartSec).toFixed(2)) : 0,
        blockedShotAttempts: v.blockedShotAttempts,
        lastLosRecoverySec: v.lastLosRecoverySec,
      });
    }

    return rows;
  }

  hasAnyHostileWithLos(): boolean {
    for (const v of this.vehicles) {
      if (v.alive && v.hostile && v.hasLos) return true;
    }
    return false;
  }

  getHostileVehicles(): VehicleEntity[] {
    return this.vehicles.filter((v) => v.alive && v.hostile);
  }

  /**
   * Returns the world position (elevated above roof turret for clean 3D marker visibility)
   * of the nearest alive convoy target vehicle, or null when all convoy targets are destroyed.
   */
  getNearestConvoyTargetPosition(
    fromPos: THREE.Vector3,
    out: THREE.Vector3 = new THREE.Vector3()
  ): THREE.Vector3 | null {
    let best: VehicleEntity | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.alive || !v.isConvoyTarget) continue;
      const dx = v.position.x - fromPos.x;
      const dy = v.position.y - fromPos.y;
      const dz = v.position.z - fromPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = v;
      }
    }
    if (!best) return null;
    return out.set(best.position.x, best.position.y + 2.4, best.position.z);
  }

  fillMiniMapBlips(out: MiniMapBlip[]): void {
    let slotIdx = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.alive) continue;
      let slot = this._blipPool[slotIdx];
      const kind = v.hostile ? 'vehicle' : 'friendly_vehicle';
      if (!slot) {
        slot = { id: v.id, x: v.position.x, z: v.position.z, kind };
        this._blipPool.push(slot);
      } else {
        slot.id = v.id;
        slot.x = v.position.x;
        slot.z = v.position.z;
        slot.kind = kind;
      }
      out.push(slot);
      slotIdx++;
    }
  }

  clear(): void {
    this.removePrewarmProbe();
    this.cameraRig.onVehicleExit(this.getPlayerVehicle());
    this.mountedPlayer?.setOccupiedVehicleShield(null, null);
    this.mountedPlayer = null;
    const collision = this.collisionRef;
    if (collision) {
      for (const v of this.vehicles) {
        collision.removeCollider(v.collider);
      }
    }
    this.vehicles = [];
    this.vehicleById.clear();
    this._seatViewById.clear();
    this._seatViewsScratch.length = 0;
    for (let i = 0; i < this._hitscanPool.length; i++) {
      this._hitscanPool[i].veh = null;
      this._hitscanPool[i].cb = null;
      this._hitscanPool[i].target.alive = false;
      this._hitscanPool[i].target.position = this._muzzlePos;
    }
    this._lockSlots.clear();
    this._blipPool.length = 0;
    // Per-mission counter, not application state: `spawnSeq` derives each hostile vehicle's initial
    // grace, turret cooldown and avoidance steer direction, so leaving it monotonic made a second
    // deployment's vehicles behave differently on the same mission and seed.
    this.seq = 0;
  }

  getPhysicsInspectorRows(): PhysicsBodyInspectorRow[] {
    const out: PhysicsBodyInspectorRow[] = [];
    for (const v of this.vehicles) {
      if (!v.alive) continue;
      const isHeavy = v.type === 'armored_truck' || v.type === 'enemy_apc';
      const w = Number((v.halfWidth * 2).toFixed(2));
      const l = Number((v.halfLength * 2).toFixed(2));
      const vx = -Math.sin(v.yaw) * v.speed;
      const vz = -Math.cos(v.yaw) * v.speed;
      out.push({
        id: v.id,
        entityType: 'vehicle',
        classification: 'dynamic',
        shape: 'obb',
        dimensions: `${w}m × 2.4m × ${l}m`,
        x: Number(v.position.x.toFixed(2)),
        y: Number(v.position.y.toFixed(2)),
        z: Number(v.position.z.toFixed(2)),
        yaw: Number(v.yaw.toFixed(2)),
        vx: Number(vx.toFixed(2)),
        vy: 0,
        vz: Number(vz.toFixed(2)),
        ax: 0,
        ay: 0,
        az: 0,
        speed: Number(Math.abs(v.speed).toFixed(2)),
        massKg: isHeavy ? 6800 : 3800,
        layer: COLLISION_LAYER.VEHICLE,
        layerLabel: formatCollisionLayer(COLLISION_LAYER.VEHICLE),
        mask: PHYSICS_MASKS.VEHICLE_SOLID,
        maskLabel: formatCollisionLayer(PHYSICS_MASKS.VEHICLE_SOLID),
        physicalState: v.activeContacts > 0 ? 'DEFLECTING' : Math.abs(v.speed) > 0.25 ? 'CRUISING' : 'GROUNDED',
        lastCollisionId: v.lastColliderHit,
        lastNormalX: 0,
        lastNormalY: 1,
        lastNormalZ: 0,
        contactCount: v.activeContacts,
      });
    }
    return out;
  }

  dispose(): void {
    this.removePrewarmProbe();
    this.clear();
  }
}
