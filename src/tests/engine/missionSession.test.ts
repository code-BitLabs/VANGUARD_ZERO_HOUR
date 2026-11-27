import { describe, expect, it, vi } from 'vitest';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import { MissionSession } from '@/src/engine/lifecycle/MissionSession';
import type { CheckpointCaptureContext } from '@/src/engine/lifecycle/MissionSession';

function makeCaptureContext(overrides: Partial<CheckpointCaptureContext> = {}) {
  return {
    mission: {
      id: 3,
      playerSpawn: { x: 1, y: 0, z: 2 },
      playerYaw: 0,
      checkpoints: [{ id: 'cp1', atObjectiveIndex: 0, position: { x: 4, y: 0, z: 5 } }],
      objectives: [],
    },
    difficulty: 'normal',
    missionDirector: {
      getActiveObjectiveIndex: () => 0,
      getCompletedObjectiveIds: () => ['obj_a'],
      getBypassedObjectiveIds: () => [],
      getDestroyedTargetIds: () => ['tgt_1'],
      getCheckpointSequence: () => 2,
      getActiveStageIndex: () => 1,
      score: 500,
      kills: 4,
      headshots: 1,
      airKills: 0,
    },
    player: { health: 80, armor: 20, grenades: 2 },
    weapons: {
      captureAmmoSnapshot: () => ({
        activeWeaponId: 'rifle',
        weaponAmmoState: {},
      }),
      rng: { getState: () => 5555 },
    },
    enemies: { rng: { getState: () => 6666 }, getSpawnSequence: () => 9 },
    airCombat: { rng: { getState: () => 7777 } },
    ballistics: { rng: { getState: () => 8888 } },
    explosives: { getC4Inventory: () => 1 },
    sustainment: { captureSnapshot: () => ({ stations: [] }) },
    disableCheckpoints: false,
    simClock: { tickIndex: 42 },
    rng: { getState: () => 1234 },
    ...overrides,
  } as unknown as CheckpointCaptureContext;
}

describe('MissionSession', () => {
  it('captures a checkpoint snapshot carrying objective, ammo and determinism state', () => {
    const session = new MissionSession();
    const snapshot = session.captureSnapshot(makeCaptureContext());

    expect(snapshot).not.toBeNull();
    expect(snapshot?.missionId).toBe(3);
    expect(snapshot?.completedObjectiveIds).toEqual(['obj_a']);
    expect(snapshot?.destroyedTargetIds).toEqual(['tgt_1']);
    expect(snapshot?.scoreAtCheckpoint).toBe(500);
    expect(snapshot?.simulationTick).toBe(42);
    expect(snapshot?.rngState).toBe(1234);
    expect(snapshot?.randomStreams).toEqual({
      ballistics: 8888,
      weapons: 5555,
      enemies: 6666,
      airCombat: 7777,
    });
    expect(snapshot?.enemySpawnSequence).toBe(9);
  });

  it('returns no snapshot when checkpoints are disabled by modifiers', () => {
    const session = new MissionSession();
    const snapshot = session.captureSnapshot(
      makeCaptureContext({ disableCheckpoints: true })
    );
    expect(snapshot).toBeNull();
  });

  it('captures fireteam state into the snapshot and omits it when no squad is deployed (solo)', () => {
    const squad = new FriendlySquadManager();
    squad.initializeForMission({
      scene: null,
      resourceManager: null,
      scope: null,
      roster: createDefaultCoreRoster(),
      preferredSquadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
      spawnOrigin: { x: 0, y: 0, z: 0 },
      difficulty: 'normal',
    });
    const wounded = squad.getOperators()[0];
    wounded.health = 41;
    wounded.armor = 3;

    const session = new MissionSession();
    const withSquad = session.captureSnapshot(makeCaptureContext({ friendlySquad: squad }));
    const squadRecord = withSquad?.squadOperators?.find((r) => r.id === wounded.id);
    expect(squadRecord?.health).toBe(41);
    expect(squadRecord?.armor).toBe(3);
    expect(withSquad?.squadOperators).toHaveLength(squad.getOperators().length);

    const solo = session.captureSnapshot(makeCaptureContext());
    expect(solo?.squadOperators).toBeUndefined();
    // Everything else the snapshot carries is unchanged by the absence of a fireteam.
    expect(solo?.healthAtCheckpoint).toBe(80);
  });

  it('refuses an in-place reset without a complete mission context', () => {
    const session = new MissionSession();
    const mission = { id: 1 } as never;
    const worldData = {} as never;
    const scope = {} as never;

    expect(session.canResetInPlace(null, worldData, scope, scope)).toBe(false);
    expect(session.canResetInPlace(mission, null, scope, scope)).toBe(false);
    expect(session.canResetInPlace(mission, worldData, null, scope)).toBe(false);
    expect(session.canResetInPlace(mission, worldData, scope, null)).toBe(false);
    expect(session.canResetInPlace(mission, worldData, scope, scope)).toBe(true);
  });

  it('clears the simulation world and runs the caller reset hook', () => {
    const session = new MissionSession();
    const world = { reset: vi.fn() } as never;
    const hook = vi.fn();

    session.clearSession(world, hook);

    expect((world as unknown as { reset: ReturnType<typeof vi.fn> }).reset).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledTimes(1);
  });

  it('clears the world even without a reset hook', () => {
    const session = new MissionSession();
    const world = { reset: vi.fn() } as never;
    session.clearSession(world);
    expect((world as unknown as { reset: ReturnType<typeof vi.fn> }).reset).toHaveBeenCalledTimes(1);
  });
});
