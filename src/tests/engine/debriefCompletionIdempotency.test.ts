import { describe, expect, it, vi } from 'vitest';
import {
  GameEngineDebriefCoordinator,
  type DebriefCoordinatorDeps,
} from '@/src/engine/adapters/GameEngineDebriefCoordinator';
import { getMissionById } from '@/src/data/missions';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { MissionAttemptContext } from '@/src/gameplay/missions/MissionCheckpoint';
import type { PlaytestExperienceReport } from '@/src/core/contracts/playtest';

function emptyPlaytestReport(): PlaytestExperienceReport {
  return {
    schemaVersion: 'stage8_local_playtest_v2',
    privacyNotice: 'Local-only anonymous gameplay metrics; never transmitted externally.',
    missionId: 1,
    difficulty: 'normal',
    activeModifiers: [],
    outcome: 'defeat',
    grade: 'F',
    durationSec: 0,
    timeFirstDetectionSec: null,
    timeFirstDamageSec: null,
    timeFirstKillSec: null,
    kills: 0,
    headshots: 0,
    playerAccuracyPct: 0,
    deathsCount: 1,
    deathLocations: [],
    ammoExhaustionEvents: 0,
    resupplyStationsUsed: 0,
    healthPickupsCollected: 0,
    vehicleUsageSec: 0,
    extractionAttempts: 0,
    optionalObjectivesCompleted: 0,
    checkpointRestarts: 0,
    objectiveCompletedAtSec: {},
    killsByWeapon: {},
    damageByDomain: { ground: 0, air: 0, vehicle: 0 },
    squadCommandsIssued: 0,
    squadCommandBreakdown: {},
    avgCommandLatencyMs: 0,
    maxCommandLatencyMs: 0,
    squadDownedEvents: 0,
    squadMiaEvents: 0,
    operatorRescuesByMedic: 0,
    operatorRescuesByPlayer: 0,
    formationTimeSec: {},
    encounterStageDurationsSec: {},
  };
}

function makeCoordinator() {
  const attempt: MissionAttemptContext = {
    missionId: 1,
    difficulty: 'normal',
    cumulativeElapsedSec: 0,
    checkpointDeathsCount: 0,
  };
  const director = new MissionDirector(getMissionById(1), 'normal', attempt);
  const stop = vi.fn();
  const setPendingDefeatPayload = vi.fn();
  const onMissionEndedLifecycle = vi.fn();
  // The debrief coordinator's dependency surface is the whole engine; only these members are read
  // by `completeMission`, so the rest is a structural stand-in rather than hand-built collaborators.
  const deps = {
    getActiveMission: () => getMissionById(1),
    getMissionDirector: () => director,
    getAttemptContext: () => attempt,
    getDeploymentMode: () => 'fireteam',
    getActiveOperationRunId: () => null,
    getWeaponKillsMap: () => ({}),
    getActiveModifiers: () => [],
    getActiveModifierEffects: () => ({ disableCheckpoints: false }),
    getActiveCheckpointSnapshot: () => null,
    setDownedActive: vi.fn(),
    setDownedTimerSec: vi.fn(),
    setPendingDefeatPayload,
    telemetry: {
      getTotalDamageReceived: () => 0,
      getElapsedSec: () => 0,
      buildSnapshot: () => ({ metrics: {} }),
      getFatalDamageAttribution: () => null,
      getLastFiveDamageEvents: () => [],
    },
    weapons: { shotsFired: 0, shotsHit: 0 },
    encounterDirector: {
      getOptionalObjectivesCompletedCount: () => 0,
      getCompletedOptionalObjectiveIds: () => [],
      areAllSearchlightsDisabled: () => true,
    },
    friendlySquad: { buildMissionReports: () => [] },
    playtestTracker: { buildReport: () => emptyPlaytestReport() },
    audio: { applyAdaptiveMusicMood: vi.fn() },
    loop: { setPaused: vi.fn(), stop },
    input: { exitPointerLock: vi.fn(), clearAllInputs: vi.fn() },
    hudPublisher: { publishDownedState: vi.fn() },
    coordinator: { getSnapshot: () => ({}) },
    onMissionEndedLifecycle,
  } as unknown as DebriefCoordinatorDeps;
  return { deps, stop, setPendingDefeatPayload, onMissionEndedLifecycle };
}

describe('GameEngineDebriefCoordinator completion idempotency', () => {
  it('applies the debrief effects once when completion is dispatched twice', () => {
    const fakes = makeCoordinator();
    const coordinator = new GameEngineDebriefCoordinator(fakes.deps);

    coordinator.completeMission(false);
    coordinator.completeMission(false);

    expect(fakes.stop).toHaveBeenCalledTimes(1);
    expect(fakes.setPendingDefeatPayload).toHaveBeenCalledTimes(1);
    expect(fakes.onMissionEndedLifecycle).toHaveBeenCalledTimes(1);
  });

  it('allows the next mission to complete after the per-mission reset', () => {
    const fakes = makeCoordinator();
    const coordinator = new GameEngineDebriefCoordinator(fakes.deps);

    coordinator.completeMission(false);
    coordinator.resetCompletionState();
    coordinator.completeMission(false);

    expect(fakes.onMissionEndedLifecycle).toHaveBeenCalledTimes(2);
  });
});
