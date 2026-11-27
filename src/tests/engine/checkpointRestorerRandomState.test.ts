import { describe, expect, it } from 'vitest';
import type { AudioManager } from '@/src/audio/AudioManager';
import { getMissionById } from '@/src/data/missions';
import { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import { SurfaceDecalManager } from '@/src/effects/SurfaceDecalManager';
import type { DebugTelemetryPublisher } from '@/src/engine/adapters/DebugTelemetryPublisher';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { CheckpointRestorer } from '@/src/engine/missions/CheckpointRestorer';
import type { CheckpointRestorerDeps } from '@/src/engine/missions/CheckpointRestorer';
import { MissionRuntimeState } from '@/src/engine/missions/MissionRuntimeState';
import type { GameLoop } from '@/src/engine/GameLoop';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { PointerLockPausePolicy } from '@/src/engine/input/PointerLockPausePolicy';
import { MissionLoadCoordinator } from '@/src/engine/lifecycle/MissionLoadCoordinator';
import { MissionSession } from '@/src/engine/lifecycle/MissionSession';
import type { PlayerDownedCoordinator } from '@/src/engine/lifecycle/PlayerDownedCoordinator';
import type { EngineRenderer } from '@/src/rendering/Renderer';
import { DiagnosticRulesEngine } from '@/src/gameplay/diagnostics/DiagnosticRulesEngine';
import type { PlaytestExperienceTracker } from '@/src/gameplay/diagnostics/PlaytestTelemetrySummary';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { MissionCheckpointSnapshot } from '@/src/gameplay/missions/MissionCheckpoint';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';

/**
 * Full-rebuild checkpoint fidelity for the five simulation random streams.
 *
 * `MissionSession.resetDynamicStateInPlace` restores the checkpoint random position on the in-place
 * path. The full-rebuild path tears the world down and redeploys it, which rewinds the four child
 * streams to their construction seeds (and leaves the world stream wherever it stopped) and then
 * consumes draws while deploying. Without re-applying the snapshot afterwards, a checkpoint restart
 * produces different AI/world draws from the run that reached the checkpoint.
 *
 * The test drives the real `CheckpointRestorer` through its full-rebuild branch with a real world, so
 * a green result means the production call site — not a test-local reimplementation — restores the
 * state. `computeStateHash()` pins the world stream and all four children plus dynamic state.
 */

const DEPLOYMENT_DRAWS = 13;
const CHECKPOINT_DRAWS = 5;
const POST_CHECKPOINT_DRAWS = 7;

const noop = (): void => undefined;

/**
 * Structural stub for collaborators the full-rebuild branch only pokes for side effects this test
 * does not observe. The deps are concrete classes with private state, so `unknown` is required to
 * stand a structural fake in for them.
 */
function castStub<T>(members: Record<string, unknown> = {}): T {
  return members as unknown as T;
}

function makeWorld(): SimulationWorld {
  return createTestWorld({
    fixedDt: 1 / 60,
    seed: 20261127,
    difficulty: 'normal',
    deploymentMode: 'solo',
  });
}

function advanceEveryStream(world: SimulationWorld, draws: number): void {
  for (let i = 0; i < draws; i++) {
    world.rng.next();
    world.ballistics.rng.next();
    world.weapons.rng.next();
    world.enemies.rng.next();
    world.airCombat.rng.next();
  }
}

function captureCheckpoint(world: SimulationWorld): MissionCheckpointSnapshot {
  const mission = getMissionById(1);
  const session = new MissionSession();
  const snapshot = session.captureSnapshot({
    mission,
    difficulty: 'normal',
    missionDirector: new MissionDirector(mission, 'normal'),
    player: world.player,
    weapons: world.weapons,
    explosives: world.explosives,
    sustainment: world.sustainment,
    disableCheckpoints: false,
    simClock: world.clock,
    rng: world.rng,
    ballistics: world.ballistics,
    enemies: world.enemies,
    airCombat: world.airCombat,
  });
  if (!snapshot) {
    throw new Error('checkpoint capture must succeed when checkpoints are enabled');
  }
  return snapshot;
}

function makeRestorer(
  world: SimulationWorld,
  snapshot: MissionCheckpointSnapshot
): { restorer: CheckpointRestorer; rebuildCount: () => number } {
  const mission = getMissionById(1);
  let rebuilds = 0;

  const deps: CheckpointRestorerDeps = {
    systems: world,
    state: new MissionRuntimeState(),
    mission: {
      getActiveMission: () => mission,
      getAttemptContext: () => ({
        missionId: mission.id,
        difficulty: 'normal',
        cumulativeElapsedSec: 0,
        checkpointDeathsCount: 0,
      }),
      getCheckpointSnapshot: () => snapshot,
      getActiveScope: () => `mission:${mission.id}`,
      getActiveEntityScope: () => `mission:${mission.id}:entities`,
      restoreMissionState: noop,
      clearPendingDefeatPayload: noop,
      clearSquadHudSummary: noop,
    },
    session: new MissionSession(),
    loadCoordinator: new MissionLoadCoordinator(world.resourceManager),
    audio: castStub<AudioManager>({
      resume: noop,
      unlock: noop,
      stopMissionLoops: noop,
      startMissionAmbienceAndMusic: noop,
    }),
    input: castStub<InputManager>({ clearAllInputs: noop }),
    loop: castStub<GameLoop>({ setPaused: noop, start: noop }),
    pointerLockPolicy: castStub<PointerLockPausePolicy>({ setSuppressNextAutoPause: noop }),
    renderer: castStub<EngineRenderer>({ scene: world.scene }),
    resources: world.resourceManager,
    vfx: world.vfx,
    battlefieldVfx: new BattlefieldVfxSystem(world.scene, false, world.resourceManager),
    surfaceDecals: new SurfaceDecalManager(world.scene, 16),
    rulesEngine: new DiagnosticRulesEngine(),
    simClock: world.clock,
    rng: world.rng,
    telemetry: world.telemetry,
    telemetryPublisher: castStub<DebugTelemetryPublisher>({ reset: noop }),
    hudPublisher: new HudSnapshotPublisher(),
    downedCoordinator: castStub<PlayerDownedCoordinator>({ reset: noop }),
    playtestTracker: castStub<PlaytestExperienceTracker>({ recordCheckpointRestart: noop }),
    getDifficulty: () => 'normal',
    // A non-resident world forces the full-rebuild branch.
    getWorldData: () => null,
    resetSessionStore: noop,
    sendRestartLifecycle: noop,
    setDebugSimPaused: noop,
    setScreen: noop,
    isCombatDebugExpanded: () => false,
    requestPointerLock: noop,
    publishHudSnapshot: noop,
    repopulateEntitiesAndPlayer: noop,
    finalizeMissionLoad: noop,
    clearWorldState: () => {
      world.reset();
    },
    rebuildMissionWorld: () => {
      rebuilds += 1;
      // Deployment consumes draws from the freshly seeded streams before play resumes.
      advanceEveryStream(world, DEPLOYMENT_DRAWS);
    },
  };

  return { restorer: new CheckpointRestorer(deps), rebuildCount: () => rebuilds };
}

describe('CheckpointRestorer full-rebuild random-state fidelity', () => {
  it('restores the checkpoint random position after rebuilding the world', () => {
    const world = makeWorld();
    // Establish the canonical dynamic baseline the rebuild also produces, so the only difference
    // between capture and restore is the random position under test.
    world.reset();

    advanceEveryStream(world, CHECKPOINT_DRAWS);
    const snapshot = captureCheckpoint(world);
    if (snapshot.rngState === undefined) {
      throw new Error('checkpoint capture must store the world stream state');
    }
    const checkpointHash = world.computeStateHash();

    advanceEveryStream(world, POST_CHECKPOINT_DRAWS);
    expect(world.computeStateHash()).not.toBe(checkpointHash);

    const { restorer, rebuildCount } = makeRestorer(world, snapshot);
    restorer.restart();

    expect(rebuildCount()).toBe(1);
    expect(world.computeStateHash()).toBe(checkpointHash);
    expect(world.rng.getState() >>> 0).toBe(snapshot.rngState >>> 0);
    expect({
      ballistics: world.ballistics.rng.getState() >>> 0,
      weapons: world.weapons.rng.getState() >>> 0,
      enemies: world.enemies.rng.getState() >>> 0,
      airCombat: world.airCombat.rng.getState() >>> 0,
    }).toEqual(snapshot.randomStreams);
  });

  it('leaves the deployed streams untouched for a snapshot without random-state fields', () => {
    const world = makeWorld();
    world.reset();

    advanceEveryStream(world, CHECKPOINT_DRAWS);
    const snapshot = captureCheckpoint(world);
    const legacySnapshot: MissionCheckpointSnapshot = { ...snapshot };
    delete legacySnapshot.rngState;
    delete legacySnapshot.randomStreams;
    const checkpointHash = world.computeStateHash();

    advanceEveryStream(world, POST_CHECKPOINT_DRAWS);

    const { restorer } = makeRestorer(world, legacySnapshot);
    expect(() => restorer.restart()).not.toThrow();

    // Nothing was rewound: the world keeps the state deployment produced for the new world.
    expect(world.computeStateHash()).not.toBe(checkpointHash);
  });
});
