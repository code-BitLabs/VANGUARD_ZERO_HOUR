import { describe, expect, it, vi } from 'vitest';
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
    },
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
  });

  it('returns no snapshot when checkpoints are disabled by modifiers', () => {
    const session = new MissionSession();
    const snapshot = session.captureSnapshot(
      makeCaptureContext({ disableCheckpoints: true })
    );
    expect(snapshot).toBeNull();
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
