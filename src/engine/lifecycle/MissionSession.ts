import * as THREE from 'three';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { AirCombatManager } from '@/src/gameplay/vehicles/AirCombatManager';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { CargoLiftManager } from '@/src/gameplay/interactables/CargoLiftManager';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { DiagnosticRulesEngine } from '@/src/gameplay/diagnostics/DiagnosticRulesEngine';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import { ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import { HealthPickupManager } from '@/src/gameplay/interactables/HealthPickupManager';
import {
  MissionCheckpointSnapshot,
  MissionRandomStreamStates,
  applyCheckpointRandomState,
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
import { MissionConfig } from '@/src/schemas/mission.schema';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import { BuiltWorldData } from '@/src/world/MapBuilderAsync';
import { DebugTelemetryPublisher } from '@/src/engine/adapters/DebugTelemetryPublisher';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { SimulationClock } from '@/src/gameplay/simulation/SimulationClock';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import type { PresentationResources } from '@/src/engine/contracts/PresentationResources';

export interface CheckpointCaptureContext {
  readonly mission: MissionConfig;
  readonly difficulty: Difficulty;
  readonly missionDirector: MissionDirector;
  readonly player: PlayerController;
  readonly weapons: WeaponSystem;
  readonly enemies: EnemyManager;
  readonly airCombat: AirCombatManager;
  readonly ballistics: BallisticSolver;
  readonly explosives: ExplosiveManager;
  readonly sustainment: SustainmentEconomyManager;
  /** Present in fireteam mode; absent in solo mode, which deploys no fireteam. */
  readonly friendlySquad?: FriendlySquadManager;
  readonly disableCheckpoints: boolean;
  readonly simClock?: SimulationClock;
  readonly rng?: SimulationRng;
}

export interface InPlaceCheckpointResetContext extends Readonly<PresentationResources> {
  readonly scene: THREE.Scene;
  readonly resourceManager: ResourceManager;
  readonly entityScope: ResourceScope;
  readonly projectiles: ProjectileManager;
  readonly explosives: ExplosiveManager;
  readonly enemies: EnemyManager;
  readonly weapons: WeaponSystem;
  readonly ballistics: BallisticSolver;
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
  /** The reset surface these adapters expose here; narrowed so the operation is testable headless. */
  readonly rulesEngine: Pick<DiagnosticRulesEngine, 'reset'>;
  readonly hudPublisher: Pick<HudSnapshotPublisher, 'reset'>;
  readonly telemetryPublisher: Pick<DebugTelemetryPublisher, 'reset'>;
  readonly simClock?: SimulationClock;
  readonly rng?: SimulationRng;
  readonly snapshot?: MissionCheckpointSnapshot | null;
}

/**
 * Phase R2 Batch R2B: Authoritative mission lifecycle session manager.
 * Unifies active mission state, checkpoint snapshots, sub-8ms in-place resets,
 * worker task cancellation, and uniform world state clearing.
 */
/**
 * Mission-session operations: checkpoint capture, in-place reset and teardown.
 *
 * This class deliberately holds no mission state. `GameEngine` owns the authoritative mission
 * fields; an earlier version declared a parallel copy here that nothing ever populated, which made
 * `clearSession` look like it reset mission state when it did not.
 */
export class MissionSession {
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
      squadOperators: ctx.friendlySquad?.captureCheckpointState(),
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
      randomStreams: this.captureRandomStreams(ctx),
      enemySpawnSequence: ctx.enemies.getSpawnSequence(),
    };
    return snapshot;
  }

  /**
   * Snapshot of the four manager-owned streams. `setState` normalises to uint32, so the snapshot
   * stores the same canonical value a restore would produce; the sequence is unaffected because
   * every Mulberry32 operation is modulo 2^32.
   */
  private captureRandomStreams(ctx: CheckpointCaptureContext): MissionRandomStreamStates {
    return {
      ballistics: ctx.ballistics.rng.getState() >>> 0,
      weapons: ctx.weapons.rng.getState() >>> 0,
      enemies: ctx.enemies.rng.getState() >>> 0,
      airCombat: ctx.airCombat.rng.getState() >>> 0,
    };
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
    // The shared restore helper keeps this path and the full-rebuild path on the same rule. The
    // spawn counter is *not* restored here: it is only meaningful once the attempt has been
    // repopulated, so `CheckpointRestorer` applies it after the deployment has spawned.
    applyCheckpointRandomState(
      {
        world: ctx.rng,
        ballistics: ctx.ballistics.rng,
        weapons: ctx.weapons.rng,
        enemies: ctx.enemies.rng,
        airCombat: ctx.airCombat.rng,
      },
      ctx.snapshot
    );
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
  }
}
