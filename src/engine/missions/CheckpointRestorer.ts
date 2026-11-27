import type { AudioManager } from '@/src/audio/AudioManager';
import type { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { GameLoop } from '@/src/engine/GameLoop';
import type { PointerLockPausePolicy } from '@/src/engine/input/PointerLockPausePolicy';
import type { MissionSession } from '@/src/engine/lifecycle/MissionSession';
import type { MissionLoadCoordinator } from '@/src/engine/lifecycle/MissionLoadCoordinator';
import type { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import type { DebugTelemetryPublisher } from '@/src/engine/adapters/DebugTelemetryPublisher';
import type { PlayerDownedCoordinator } from '@/src/engine/lifecycle/PlayerDownedCoordinator';
import type { EngineRenderer } from '@/src/rendering/Renderer';
import type { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import type { DiagnosticRulesEngine } from '@/src/gameplay/diagnostics/DiagnosticRulesEngine';
import type { PlaytestExperienceTracker } from '@/src/gameplay/diagnostics/PlaytestTelemetrySummary';
import type { SimulationClock } from '@/src/gameplay/simulation/SimulationClock';
import type { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import type {
  MissionAttemptContext,
  MissionCheckpointSnapshot,
} from '@/src/gameplay/missions/MissionCheckpoint';
import {
  applyCheckpointRandomState,
  applyCheckpointSpawnSequence,
} from '@/src/gameplay/missions/MissionCheckpoint';
import type { MissionConfig } from '@/src/schemas/mission.schema';
import type { BuiltWorldData } from '@/src/world/MapBuilderAsync';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { WeaponId } from '@/src/schemas/weapon.schema';
import type { SimulationSystems } from '@/src/engine/composition/SimulationSystems';
import type { MissionRuntimeState } from './MissionRuntimeState';
import type { PresentationResources } from '@/src/engine/contracts/PresentationResources';

/**
 * Mission identity and attempt state the restorer reads and rewrites.
 *
 * A single port so the restorer does not need six separate getters and six setters. The engine owns
 * these fields; this is a boundary adapter over them, not a second copy.
 */
export interface CheckpointMissionContext {
  getActiveMission(): MissionConfig | null;
  getAttemptContext(): MissionAttemptContext | null;
  getCheckpointSnapshot(): MissionCheckpointSnapshot | null;
  getActiveScope(): ResourceScope | null;
  getActiveEntityScope(): ResourceScope | null;
  restoreMissionState(input: {
    mission: MissionConfig;
    attemptContext: MissionAttemptContext | null;
    checkpointSnapshot: MissionCheckpointSnapshot | null;
    scope: ResourceScope;
    entityScope: ResourceScope;
  }): void;
  clearPendingDefeatPayload(): void;
  clearSquadHudSummary(): void;
}

export interface CheckpointRestorerDeps extends PresentationResources {
  systems: SimulationSystems;
  state: MissionRuntimeState;
  mission: CheckpointMissionContext;

  session: MissionSession;
  loadCoordinator: MissionLoadCoordinator;
  audio: AudioManager;
  input: InputManager;
  loop: GameLoop;
  pointerLockPolicy: PointerLockPausePolicy;
  renderer: EngineRenderer;
  resources: ResourceManager;
  rulesEngine: DiagnosticRulesEngine;
  simClock: SimulationClock;
  rng: SimulationRng;
  telemetry: CombatTelemetryRecorder;
  telemetryPublisher: DebugTelemetryPublisher;
  hudPublisher: HudSnapshotPublisher;
  downedCoordinator: PlayerDownedCoordinator;
  playtestTracker: PlaytestExperienceTracker;

  getDifficulty(): Difficulty;
  getWorldData(): BuiltWorldData | null;
  resetSessionStore(): void;
  sendRestartLifecycle(): void;
  setDebugSimPaused(paused: boolean): void;
  setScreen(screen: 'playing'): void;
  isCombatDebugExpanded(): boolean;
  requestPointerLock(): void;
  publishHudSnapshot(): void;

  repopulateEntitiesAndPlayer(
    mission: MissionConfig,
    difficulty: Difficulty,
    entityScope: ResourceScope,
    preferredWeapon: WeaponId,
    snapshot: MissionCheckpointSnapshot | undefined
  ): void;
  finalizeMissionLoad(
    mission: MissionConfig,
    difficulty: Difficulty,
    snapshot: MissionCheckpointSnapshot | undefined
  ): void;
  rebuildMissionWorld(
    mission: MissionConfig,
    difficulty: Difficulty,
    scope: ResourceScope,
    preferredWeapon: WeaponId,
    snapshot: MissionCheckpointSnapshot | undefined
  ): void;
  clearWorldState(): void;
}

/**
 * Restarts the active mission from the last checkpoint.
 *
 * Two strategies, chosen by whether the static world is still resident:
 * - in-place: keeps chunks/BVH/lighting/nav resident and only resets dynamic actors (fast path),
 * - full rebuild: disposes the nav worker and re-populates the world when it is not resident.
 *
 * Extracted from the facade because it is recovery orchestration, not engine API: it touches
 * session, audio, input, telemetry, lifecycle, pointer lock and the store screen in one sequence.
 */
export class CheckpointRestorer {
  constructor(private readonly deps: CheckpointRestorerDeps) {}

  restart(): void {
    const { deps } = this;
    const mission = deps.mission.getActiveMission();
    if (!mission) return;

    const difficulty = deps.getDifficulty();
    const currentWeaponId = deps.systems.weapons.getActiveState().config.id;
    const scope: ResourceScope = `mission:${mission.id}`;
    const entityScope: ResourceScope = `mission:${mission.id}:entities`;

    // Choosing checkpoint recovery means the failed attempt is not abandoned.
    deps.mission.clearPendingDefeatPayload();
    const attemptContext = deps.mission.getAttemptContext();
    if (attemptContext) {
      attemptContext.checkpointDeathsCount += 1;
    }
    const preservedAttempt = attemptContext;
    const snapshotToRestore = deps.mission.getCheckpointSnapshot();

    deps.loadCoordinator.invalidateActiveLoad();
    deps.audio.resume();
    deps.audio.unlock();
    deps.audio.stopMissionLoops();
    deps.input.clearAllInputs();
    deps.telemetry.recordMissionRestart();
    deps.playtestTracker.recordCheckpointRestart();

    const activeEntityScope = deps.mission.getActiveEntityScope();
    const canInPlace = deps.session.canResetInPlace(
      mission,
      deps.getWorldData(),
      deps.mission.getActiveScope(),
      activeEntityScope
    );

    if (canInPlace && activeEntityScope) {
      this.resetInPlace(snapshotToRestore, activeEntityScope);
      deps.mission.restoreMissionState({
        mission,
        attemptContext: preservedAttempt,
        checkpointSnapshot: snapshotToRestore,
        scope,
        entityScope,
      });
      deps.mission.clearSquadHudSummary();
      deps.downedCoordinator.reset();
      deps.resetSessionStore();

      deps.repopulateEntitiesAndPlayer(
        mission,
        difficulty,
        entityScope,
        currentWeaponId,
        snapshotToRestore ?? undefined
      );
      // The counter is only meaningful relative to the units that exist: deployment re-spawned them
      // with the same ids a fresh deployment gives, and the counter now resumes at the checkpoint's
      // value so later reinforcements continue the recorded numbering without reusing a live id.
      applyCheckpointSpawnSequence(deps.systems.enemies, snapshotToRestore);
      deps.finalizeMissionLoad(mission, difficulty, snapshotToRestore ?? undefined);
    } else {
      deps.state.workerBridge?.dispose();
      deps.state.workerBridge = null;
      deps.clearWorldState();

      deps.mission.restoreMissionState({
        mission,
        attemptContext: preservedAttempt,
        checkpointSnapshot: snapshotToRestore,
        scope,
        entityScope,
      });
      deps.resetSessionStore();

      deps.rebuildMissionWorld(
        mission,
        difficulty,
        scope,
        currentWeaponId,
        snapshotToRestore ?? undefined
      );

      // Deployment has finished: it rewinds the child streams to their construction seeds, rewinds
      // the spawn counter to 0 and draws from the redeployed world. Apply the checkpoint's random
      // position *after* that and *before* any tick can run — `restart()` is synchronous and
      // `deps.loop.start()` below is the only way back into `stepFixedTick`, so the restored position
      // is authoritative for the first tick.
      applyCheckpointRandomState(
        {
          world: deps.rng,
          ballistics: deps.systems.ballistics.rng,
          weapons: deps.systems.weapons.rng,
          enemies: deps.systems.enemies.rng,
          airCombat: deps.systems.airCombat.rng,
        },
        snapshotToRestore
      );
      // Same ordering rule as the in-place path: the rebuilt deployment already spawned its units, so
      // the restore resumes the counter above them instead of renumbering them.
      applyCheckpointSpawnSequence(deps.systems.enemies, snapshotToRestore);
    }

    deps.sendRestartLifecycle();
    deps.audio.startMissionAmbienceAndMusic();
    deps.pointerLockPolicy.setSuppressNextAutoPause(false);
    deps.setDebugSimPaused(false);
    deps.loop.setPaused(false);
    deps.loop.start();
    deps.setScreen('playing');
    if (!deps.isCombatDebugExpanded()) {
      deps.requestPointerLock();
    }
    deps.publishHudSnapshot();
  }

  private resetInPlace(
    snapshot: MissionCheckpointSnapshot | null,
    entityScope: ResourceScope
  ): void {
    const { deps } = this;
    deps.session.resetDynamicStateInPlace({
      scene: deps.renderer.scene,
      resourceManager: deps.resources,
      entityScope,
      vfx: deps.vfx,
      battlefieldVfx: deps.battlefieldVfx,
      surfaceDecals: deps.surfaceDecals,
      projectiles: deps.systems.projectiles,
      explosives: deps.systems.explosives,
      enemies: deps.systems.enemies,
      weapons: deps.systems.weapons,
      ballistics: deps.systems.ballistics,
      vehicles: deps.systems.vehicles,
      airCombat: deps.systems.airCombat,
      healthPickups: deps.systems.healthPickups,
      sustainment: deps.systems.sustainment,
      friendlySquad: deps.systems.friendlySquad,
      destruction: deps.systems.destruction,
      cargoLiftManager: deps.systems.cargoLifts,
      player: deps.systems.player,
      collisionWorld: deps.systems.collisionWorld,
      coordinator: deps.systems.coordinator,
      telemetry: deps.systems.telemetry,
      rulesEngine: deps.rulesEngine,
      hudPublisher: deps.hudPublisher,
      telemetryPublisher: deps.telemetryPublisher,
      simClock: deps.simClock,
      rng: deps.rng,
      snapshot,
    });
  }
}
