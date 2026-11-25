import * as THREE from 'three';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import { SurfaceDecalManager } from '@/src/effects/SurfaceDecalManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { AirCombatManager } from '@/src/gameplay/vehicles/AirCombatManager';
import { CargoLiftManager } from '@/src/gameplay/interactables/CargoLiftManager';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { DiagnosticRulesEngine } from '@/src/gameplay/diagnostics/DiagnosticRulesEngine';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import { ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import { HealthPickupManager } from '@/src/gameplay/interactables/HealthPickupManager';
import {
  MissionAttemptContext,
  MissionCheckpointSnapshot,
  selectMissionCheckpointAnchor,
} from '@/src/gameplay/missions/MissionCheckpoint';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { SustainmentEconomyManager } from '@/src/gameplay/interactables/SustainmentEconomyManager';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { Difficulty } from '@/src/schemas/common.schema';
import { DeploymentMode } from '@/src/schemas/campaign.schema';
import { MissionConfig } from '@/src/schemas/mission.schema';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import { BuiltWorldData } from '@/src/world/MapBuilderAsync';
import { DebugTelemetryPublisher } from '@/src/engine/adapters/DebugTelemetryPublisher';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { SimulationClock } from '@/src/gameplay/simulation/SimulationClock';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import type { WorkerBridge } from '@/src/workers/WorkerBridge';

export interface CheckpointCaptureContext {
  readonly mission: MissionConfig;
  readonly difficulty: Difficulty;
  readonly missionDirector: MissionDirector;
  readonly player: PlayerController;
  readonly weapons: WeaponSystem;
  readonly explosives: ExplosiveManager;
  readonly sustainment: SustainmentEconomyManager;
  readonly disableCheckpoints: boolean;
  readonly simClock?: SimulationClock;
  readonly rng?: SimulationRng;
}

export interface InPlaceCheckpointResetContext {
  readonly scene: THREE.Scene;
  readonly resourceManager: ResourceManager;
  readonly entityScope: ResourceScope;
  readonly vfx: VFXPool;
  readonly battlefieldVfx: BattlefieldVfxSystem;
  readonly surfaceDecals: SurfaceDecalManager;
  readonly projectiles: ProjectileManager;
  readonly explosives: ExplosiveManager;
  readonly enemies: EnemyManager;
  readonly vehicles: VehicleManager;
  readonly airCombat: AirCombatManager;
  readonly healthPickups: HealthPickupManager;
  readonly sustainment: SustainmentEconomyManager;
  readonly friendlySquad: FriendlySquadManager;
  readonly destruction: DestructionSystem;
  readonly cargoLiftManager: CargoLiftManager;
  readonly player: PlayerController;
  readonly collisionWorld: CollisionWorld;
  readonly coordinator: CombatEngagementCoordinator;
  readonly telemetry: CombatTelemetryRecorder;
  readonly rulesEngine: DiagnosticRulesEngine;
  readonly hudPublisher: HudSnapshotPublisher;
  readonly telemetryPublisher: DebugTelemetryPublisher;
  readonly simClock?: SimulationClock;
  readonly rng?: SimulationRng;
  readonly snapshot?: MissionCheckpointSnapshot | null;
}

/**
 * Phase R2 Batch R2B: Authoritative mission lifecycle session manager.
 * Unifies active mission state, checkpoint snapshots, sub-8ms in-place resets,
 * worker task cancellation, and uniform world state clearing.
 */
export class MissionSession {
  public activeMission: MissionConfig | null = null;
  public difficulty: Difficulty = 'normal';
  public activeDeploymentMode: DeploymentMode = 'fireteam';
  public activeScope: ResourceScope | null = null;
  public activeEntityScope: ResourceScope | null = null;
  public activeCheckpointSnapshot: MissionCheckpointSnapshot | null = null;
  public attemptContext: MissionAttemptContext | null = null;
  public activeOperationRunId: string | null = null;
  public worldData: BuiltWorldData | null = null;
  public downedActive = false;
  public downedTimerSec = 0;

  public beginMission(
    mission: MissionConfig,
    difficulty: Difficulty,
    deploymentMode: DeploymentMode,
    scope: ResourceScope,
    entityScope: ResourceScope,
    operationRunId: string
  ): void {
    this.activeMission = mission;
    this.difficulty = difficulty;
    this.activeDeploymentMode = deploymentMode;
    this.activeScope = scope;
    this.activeEntityScope = entityScope;
    this.activeOperationRunId = operationRunId;
    this.activeCheckpointSnapshot = null;
    this.downedActive = false;
    this.downedTimerSec = 0;
    this.attemptContext = {
      missionId: mission.id,
      difficulty,
      cumulativeElapsedSec: 0,
      checkpointDeathsCount: 0,
    };
  }

  public invalidatePendingTasks(workerBridge: WorkerBridge | null): void {
    if (workerBridge) {
      workerBridge.invalidatePending?.();
    }
  }

  public captureSnapshot(ctx: CheckpointCaptureContext): MissionCheckpointSnapshot | null {
    if (ctx.disableCheckpoints) {
      return null;
    }
    const activeObjIdx = ctx.missionDirector.getActiveObjectiveIndex();
    const completedIds = ctx.missionDirector.getCompletedObjectiveIds();
    const bypassedIds = ctx.missionDirector.getBypassedObjectiveIds();
    const destroyedTargetIds = ctx.missionDirector.getDestroyedTargetIds();
    const ammoSnap = ctx.weapons.captureAmmoSnapshot();
    const anchor = selectMissionCheckpointAnchor(ctx.mission, activeObjIdx);

    const snapshot: MissionCheckpointSnapshot = {
      missionId: ctx.mission.id,
      difficulty: ctx.difficulty,
      checkpointSequence: ctx.missionDirector.getCheckpointSequence(),
      activeObjectiveIndex: activeObjIdx,
      activeStageIndex: ctx.missionDirector.getActiveStageIndex(),
      completedObjectiveIds: completedIds,
      bypassedObjectiveIds: bypassedIds,
      destroyedTargetIds,
      sustainmentSnapshot: ctx.sustainment.captureSnapshot(),
      playerSpawn: anchor,
      healthAtCheckpoint: ctx.player.health,
      armorAtCheckpoint: ctx.player.armor,
      grenadesAtCheckpoint: ctx.player.grenades,
      c4AtCheckpoint: ctx.explosives.getC4Inventory(),
      activeWeaponId: ammoSnap.activeWeaponId,
      weaponAmmoState: ammoSnap.weaponAmmoState,
      scoreAtCheckpoint: ctx.missionDirector.score,
      killsAtCheckpoint: ctx.missionDirector.kills,
      headshotsAtCheckpoint: ctx.missionDirector.headshots,
      airKillsAtCheckpoint: ctx.missionDirector.airKills,
      simulationTick: ctx.simClock?.tickIndex,
      rngState: ctx.rng?.getState(),
    };
    this.activeCheckpointSnapshot = snapshot;
    return snapshot;
  }

  public canResetInPlace(
    activeMission: MissionConfig | null,
    worldData: BuiltWorldData | null,
    worldScope: ResourceScope | null,
    entityScope: ResourceScope | null
  ): boolean {
    return Boolean(activeMission && worldData && worldScope && entityScope);
  }

  /**
   * Resets all dynamic combat actors, transient VFX/decals, and destructible states in place
   * while preserving the entire static world (WorldChunkManager, merged geometry, BVHs, lights).
   */
  public resetDynamicStateInPlace(ctx: InPlaceCheckpointResetContext): number {
    ctx.vfx.resetAll();
    ctx.battlefieldVfx.clearAll();
    ctx.surfaceDecals.clearMissionDecals();
    ctx.projectiles.resetAll();
    ctx.explosives.reset();
    ctx.enemies.clear();
    ctx.vehicles.forceExitIfOccupied(ctx.player, ctx.collisionWorld);
    ctx.vehicles.clear();
    ctx.airCombat.clear();
    ctx.healthPickups.clear();
    ctx.sustainment.clear();
    ctx.friendlySquad.dispose(ctx.scene);
    ctx.coordinator.reset();
    ctx.telemetry.reset();
    ctx.rulesEngine.reset();
    ctx.hudPublisher.reset();
    ctx.telemetryPublisher.reset();

    // Dispose only the dynamic entity scope; static world geometry & BVHs stay resident
    ctx.resourceManager.unloadScope(ctx.entityScope);

    // Restore every destructible entity (crates, relays, fuel tanks) cleanly back to intact state
    const restoredCount = ctx.destruction.restoreAllIntact();
    ctx.cargoLiftManager.normalizeForCheckpoint();
    ctx.player.resetAcousticState();
    if (ctx.simClock && ctx.snapshot?.simulationTick !== undefined) {
      ctx.simClock.reset(ctx.snapshot.simulationTick);
    }
    if (ctx.rng && ctx.snapshot?.rngState !== undefined) {
      ctx.rng.setState(ctx.snapshot.rngState);
    }
    ctx.player.snapInterpolation();

    return restoredCount;
  }

  /**
   * Clears active mission state and resets simulation and presentation systems.
   */
  public clearSession(
    world?: SimulationWorld,
    extraReset?: () => void
  ): void {
    if (world) {
      world.reset();
    }
    extraReset?.();
    this.activeMission = null;
    this.activeScope = null;
    this.activeEntityScope = null;
    this.activeCheckpointSnapshot = null;
    this.attemptContext = null;
    this.activeOperationRunId = null;
    this.worldData = null;
    this.downedActive = false;
    this.downedTimerSec = 0;
  }
}
