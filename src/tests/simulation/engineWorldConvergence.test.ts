import { describe, expect, it, vi } from 'vitest';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';
import type { ResourceScope } from '@/src/core/ResourceManager';
import type { EnemyUnit } from '@/src/gameplay/ai/EnemyTypes';
import type { InputQueryPort } from '@/src/gameplay/contracts/GameplayPorts';

function createWorld(): SimulationWorld {
  return createTestWorld({ difficulty: 'normal', deploymentMode: 'solo', seed: 4242 });
}

const idleInput: InputQueryPort = {
  isActionHeld: () => false,
  wasActionPressed: () => false,
  hasPendingLookDelta: () => false,
  consumeLookDelta: () => ({ yawDelta: 0, pitchDelta: 0 }),
  getMoveAxes: () => ({ forward: 0, right: 0 }),
  getVehicleControls: () => ({ gas: 0, brakeReverse: 0, steer: 0, handbrake: false }),
  consumeWheelDelta: () => 0,
  consumeQueuedWeaponSlot: () => null,
};

function fakeEnemy(): EnemyUnit {
  return {
    id: 'enemy_probe',
    displayName: 'Hostile',
    alive: false,
    position: { x: 0, y: 0, z: 0 },
  } as unknown as EnemyUnit;
}

describe('SimulationWorld single-authority wiring', () => {
  it('applies host callbacks to the resolver the world ticks', () => {
    const world = createWorld();
    const dropSpy = vi.spyOn(world.healthPickups, 'tryEvaluateEnemyDrop');
    world.combatDamage.configure({
      getActiveScope: () => 'mission:probe' as ResourceScope,
      getDifficulty: () => 'hard',
    });

    world.combatDamage.getExplosiveCallbacks().onEnemyKilled(fakeEnemy(), 'Assault Rifle');

    expect(dropSpy).toHaveBeenCalledTimes(1);
    expect(dropSpy.mock.calls[0][3]).toBe('mission:probe');
    expect(dropSpy.mock.calls[0][5]).toBe('hard');
  });

  it('keeps the configured difficulty resolver live for later calls', () => {
    const world = createWorld();
    let difficulty: 'normal' | 'hard' = 'normal';
    const dropSpy = vi.spyOn(world.healthPickups, 'tryEvaluateEnemyDrop');
    world.combatDamage.configure({
      getActiveScope: () => 'mission:probe' as ResourceScope,
      getDifficulty: () => difficulty,
    });

    world.combatDamage.getExplosiveCallbacks().onEnemyKilled(fakeEnemy(), 'Assault Rifle');
    difficulty = 'hard';
    world.combatDamage.getExplosiveCallbacks().onEnemyKilled(fakeEnemy(), 'Assault Rifle');

    expect(dropSpy.mock.calls[0][5]).toBe('normal');
    expect(dropSpy.mock.calls[1][5]).toBe('hard');
  });

  it('forwards the live friendly-suppressor flag into encounter evaluation', () => {
    const world = createWorld();
    world.activeMissionConfig = {
      id: 1,
      objectives: [{ id: 'o1' }, { id: 'o2' }],
    } as never;
    world.missionDirector = {
      elapsedSec: 0,
      getActiveStageIndex: () => 1,
      getTotalStages: () => 2,
      getExtractionStatus: () => 'locked',
      getActiveObjectiveIndex: () => 0,
      update: () => ({ finished: false }),
      forEachAirTrackedObjective: () => undefined,
      showAlert: () => undefined,
      showSubtitle: () => undefined,
      onEnemyKilled: () => undefined,
    } as never;
    const updateSpy = vi
      .spyOn(world.encounterDirector, 'update')
      .mockReturnValue({} as never);

    world.friendlySuppressorActiveThisTick = true;
    world.stepFixedTick(1 / 60, idleInput);

    expect(updateSpy).toHaveBeenCalled();
    expect(updateSpy.mock.calls[0][0].friendlySuppressorActive).toBe(true);

    world.friendlySuppressorActiveThisTick = false;
    world.stepFixedTick(1 / 60, idleInput);
    expect(updateSpy.mock.calls[1][0].friendlySuppressorActive).toBe(false);
  });
});
