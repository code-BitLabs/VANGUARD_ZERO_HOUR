import { describe, expect, it, vi } from 'vitest';
import { CheckpointRestorer } from '@/src/engine/missions/CheckpointRestorer';
import { MissionRuntimeState } from '@/src/engine/missions/MissionRuntimeState';

function makeRestorer(overrides: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const mission = { id: 4, mapId: 'map4' };
  const snapshot = { missionId: 4, playerSpawn: { x: 0, y: 0, z: 0 } };
  const workerBridge = { dispose: vi.fn(() => calls.push('disposeWorker')) };

  const d = {
    restartLifecycle: vi.fn(() => calls.push('lifecycle')),
    ambience: vi.fn(() => calls.push('ambience')),
    loopStart: vi.fn(() => calls.push('loopStart')),
    setScreen: vi.fn((s: string) => calls.push(`screen:${s}`)),
    requestPointerLock: vi.fn(() => calls.push('lock')),
    publishHud: vi.fn(() => calls.push('hud')),
    resetSessionStore: vi.fn(() => calls.push('resetSession')),
    clearWorldState: vi.fn(() => calls.push('clearWorld')),
    resetInPlace: vi.fn(() => calls.push('resetInPlace')),
    repopulate: vi.fn(() => calls.push('repopulate')),
    finalize: vi.fn(() => calls.push('finalize')),
    rebuild: vi.fn(() => calls.push('rebuild')),
    restoreMissionState: vi.fn(() => calls.push('restoreState')),
    invalidateLoad: vi.fn(() => calls.push('invalidateLoad')),
    clearPendingDefeat: vi.fn(() => calls.push('clearDefeat')),
  };

  const deps = {
    systems: {
      weapons: {
        getActiveState: () => ({ config: { id: 'rifle' } }),
        rng: { setState: vi.fn() },
      },
      collisionWorld: {},
      projectiles: {},
      explosives: {},
      enemies: { rng: { setState: vi.fn() } },
      vehicles: {},
      airCombat: { rng: { setState: vi.fn() } },
      healthPickups: {},
      sustainment: {},
      friendlySquad: {},
      destruction: {},
      cargoLifts: {},
      player: {},
      coordinator: {},
      telemetry: {},
      ballistics: { rng: { setState: vi.fn() } },
    },
    state: Object.assign(new MissionRuntimeState(), { workerBridge }),
    mission: {
      getActiveMission: () => mission,
      getAttemptContext: () => ({ checkpointDeathsCount: 0 }),
      getCheckpointSnapshot: () => snapshot,
      getActiveScope: () => 'mission:4',
      getActiveEntityScope: () => 'mission:4:entities',
      restoreMissionState: d.restoreMissionState,
      clearPendingDefeatPayload: d.clearPendingDefeat,
      clearSquadHudSummary: vi.fn(),
    },
    session: {
      canResetInPlace: () => true,
      resetDynamicStateInPlace: d.resetInPlace,
    },
    loadCoordinator: { invalidateActiveLoad: d.invalidateLoad },
    audio: {
      resume: vi.fn(),
      unlock: vi.fn(),
      stopMissionLoops: vi.fn(),
      startMissionAmbienceAndMusic: d.ambience,
    },
    input: { clearAllInputs: vi.fn() },
    loop: { setPaused: vi.fn(), start: d.loopStart },
    pointerLockPolicy: { setSuppressNextAutoPause: vi.fn() },
    renderer: { scene: {} },
    resources: {},
    vfx: {},
    battlefieldVfx: {},
    surfaceDecals: {},
    rulesEngine: {},
    simClock: {},
    rng: { setState: vi.fn() },
    telemetry: { recordMissionRestart: vi.fn() },
    telemetryPublisher: {},
    hudPublisher: {},
    downedCoordinator: { reset: vi.fn() },
    playtestTracker: { recordCheckpointRestart: vi.fn() },
    getDifficulty: () => 'normal',
    getWorldData: () => ({}),
    resetSessionStore: d.resetSessionStore,
    sendRestartLifecycle: d.restartLifecycle,
    setDebugSimPaused: vi.fn(),
    setScreen: d.setScreen,
    isCombatDebugExpanded: () => false,
    requestPointerLock: d.requestPointerLock,
    publishHudSnapshot: d.publishHud,
    repopulateEntitiesAndPlayer: d.repopulate,
    finalizeMissionLoad: d.finalize,
    rebuildMissionWorld: d.rebuild,
    clearWorldState: d.clearWorldState,
    ...overrides,
  };

  return { restorer: new CheckpointRestorer(deps as never), calls, d, deps, workerBridge };
}

describe('CheckpointRestorer', () => {
  it('does nothing without an active mission', () => {
    const f = makeRestorer({ mission: { getActiveMission: () => null } as never });
    f.restorer.restart();
    expect(f.calls).toEqual([]);
  });

  it('takes the in-place path when the static world is still resident', () => {
    const f = makeRestorer();
    f.restorer.restart();

    expect(f.d.resetInPlace).toHaveBeenCalledTimes(1);
    expect(f.d.clearWorldState).not.toHaveBeenCalled();
    expect(f.d.repopulate).toHaveBeenCalledTimes(1);
    expect(f.d.finalize).toHaveBeenCalledTimes(1);
    expect(f.d.rebuild).not.toHaveBeenCalled();
    expect(f.calls).toContain('restoreState');
  });

  it('falls back to a full rebuild when the world is not resident', () => {
    const f = makeRestorer({
      session: { canResetInPlace: () => false, resetDynamicStateInPlace: vi.fn() },
    });
    f.restorer.restart();

    expect(f.d.resetInPlace).not.toHaveBeenCalled();
    expect(f.workerBridge.dispose).toHaveBeenCalledTimes(1);
    expect(f.d.clearWorldState).toHaveBeenCalledTimes(1);
    expect(f.d.rebuild).toHaveBeenCalledTimes(1);
    expect(f.d.repopulate).not.toHaveBeenCalled();
  });

  it('counts the checkpoint death and clears the pending defeat payload', () => {
    const f = makeRestorer();
    const attempt = { checkpointDeathsCount: 2 };
    const deps = f.deps as { mission: { getAttemptContext: () => unknown } };
    deps.mission.getAttemptContext = () => attempt;

    f.restorer.restart();

    expect(attempt.checkpointDeathsCount).toBe(3);
    expect(f.d.clearPendingDefeat).toHaveBeenCalledTimes(1);
    expect(f.d.invalidateLoad).toHaveBeenCalledTimes(1);
  });

  it('resumes play in order after a successful reset', () => {
    const f = makeRestorer();
    f.restorer.restart();

    const tail = f.calls.slice(-6);
    expect(tail).toEqual(['lifecycle', 'ambience', 'loopStart', 'screen:playing', 'lock', 'hud']);
  });

  it('skips pointer lock while the combat debug overlay is expanded', () => {
    const f = makeRestorer({ isCombatDebugExpanded: () => true });
    f.restorer.restart();
    expect(f.d.requestPointerLock).not.toHaveBeenCalled();
    expect(f.d.publishHud).toHaveBeenCalledTimes(1);
  });
});
