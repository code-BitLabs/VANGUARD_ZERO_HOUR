import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import type { SquadFrameOutput, FriendlyFireRequest } from '@/src/gameplay/squad/SquadTypes';

/**
 * SQDKILL-01: squad operators genuinely kill enemies (`SimulationWorld.dispatchSquadFireRequests` applies
 * their damage), but the `killed` result used to be discarded, so `killsThisOp` never moved and the
 * after-action panel reported 0 KILLS for every operator.
 *
 * These tests drive the world's dispatch path with a controlled squad frame output, so the assertion is about
 * the credit that follows a kill, not about squad AI reaching a firing state.
 */

function fireRequest(
  operatorId: string,
  enemyId: string,
  damage: number
): FriendlyFireRequest {
  return {
    operatorId,
    role: 'assault',
    enemyId,
    originX: 0,
    originY: 1.4,
    originZ: 0,
    damage,
    isAntiArmor: false,
    suppressionPower: 0,
  };
}

function frameOutput(fireRequests: FriendlyFireRequest[]): SquadFrameOutput {
  return {
    fireRequests,
    radioCallout: null,
    friendlySuppressorActive: false,
    navSolvesThisTick: 0,
    maxDisplacementThisTick: 0,
    hudSummary: {
      activeOrderLabel: 'FOLLOW',
      activeFormation: 'WEDGE',
      squadMedCharges: 0,
      operators: [],
      downedCount: 0,
      nearestDownedOperatorId: null,
      nearestDownedDistanceM: 0,
      playerRevivingOperatorId: null,
      playerReviveProgress: 0,
    },
    telemetryEvents: {
      commandLatencySamplesMs: [],
      medicRevivesThisTick: 0,
      playerRevivesThisTick: 0,
      downedEventsThisTick: [],
      miaEventsThisTick: [],
      revivedEventsThisTick: [],
    },
  };
}

function makeWorld(): SimulationWorld {
  const world = createTestWorld({ fixedDt: 1 / 60 });
  world.friendlySquad.initializeForMission({
    scene: null,
    resourceManager: null,
    scope: null,
    roster: createDefaultCoreRoster(),
    preferredSquadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
    spawnOrigin: { x: 0, y: 0, z: 0 },
    difficulty: 'normal',
  });
  return world;
}

describe('squad kill credit (SQDKILL-01)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('credits the operator when their fire request kills the enemy', () => {
    const world = makeWorld();
    const operator = world.friendlySquad.getOperators()[0];
    world.enemies.spawnWave(
      'infantry',
      1,
      { x: 6, y: 0, z: 0 },
      0.5,
      world.collisionWorld,
      'mission:test'
    );
    const enemy = world.enemies.getUnits()[0];

    vi.spyOn(world.friendlySquad, 'update').mockReturnValue(
      frameOutput([fireRequest(operator.id, enemy.id, 9999)])
    );
    const credit = vi.spyOn(world.friendlySquad, 'recordOperatorKill');

    world.stepFixedTick(1 / 60);

    expect(enemy.alive).toBe(false);
    expect(credit).toHaveBeenCalledTimes(1);
    expect(credit).toHaveBeenCalledWith(operator.id, false);
  });

  it('credits nothing when the shot does not kill', () => {
    const world = makeWorld();
    const operator = world.friendlySquad.getOperators()[0];
    world.enemies.spawnWave(
      'infantry',
      1,
      { x: 6, y: 0, z: 0 },
      0.5,
      world.collisionWorld,
      'mission:test'
    );
    const enemy = world.enemies.getUnits()[0];

    vi.spyOn(world.friendlySquad, 'update').mockReturnValue(
      frameOutput([fireRequest(operator.id, enemy.id, 1)])
    );
    const credit = vi.spyOn(world.friendlySquad, 'recordOperatorKill');

    world.stepFixedTick(1 / 60);

    expect(enemy.alive).toBe(true);
    expect(credit).not.toHaveBeenCalled();
  });

  it('flags an armored kill so the vehicle-disable tally moves', () => {
    const world = makeWorld();
    const operator = world.friendlySquad.getOperators()[0];
    world.enemies.spawnWave(
      'heavy_armor',
      1,
      { x: 6, y: 0, z: 0 },
      0.5,
      world.collisionWorld,
      'mission:test'
    );
    const enemy = world.enemies.getUnits()[0];

    vi.spyOn(world.friendlySquad, 'update').mockReturnValue(
      frameOutput([fireRequest(operator.id, enemy.id, 99999)])
    );
    const credit = vi.spyOn(world.friendlySquad, 'recordOperatorKill');

    world.stepFixedTick(1 / 60);

    expect(credit).toHaveBeenCalledWith(operator.id, true);
  });
});
