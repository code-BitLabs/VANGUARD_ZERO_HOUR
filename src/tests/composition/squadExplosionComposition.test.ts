import { beforeEach, describe, expect, it } from 'vitest';
import { buildComposedWorld, type ComposedWorld } from './SimulationCompositionHarness';
import { applyMissionDeployment } from '@/src/engine/composition/applyMissionDeployment';
import { probeWorldData } from './fixtures/probeWorldData';
import { getMissionById } from '@/src/data/missions';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { MissionAttemptContext } from '@/src/gameplay/missions/MissionCheckpoint';
import type { ExplosionEvent } from '@/src/gameplay/combat/ProjectileManager';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';

/**
 * SQD-01 at composition level.
 *
 * `squadExplosionDamage.test.ts` drives the same chain from a bare `SimulationWorld`. This test
 * instead builds the assembled stack and *deploys* it, then fires a blast through the public
 * explosion entry point. That is the difference between "the mediator has a loop" and "the world a
 * player actually gets routes blast damage into squad state".
 */

const probeMission = getMissionById(1);

function makeAttemptContext(): MissionAttemptContext {
  return {
    missionId: probeMission.id,
    difficulty: 'normal',
    cumulativeElapsedSec: 0,
    checkpointDeathsCount: 0,
  };
}

function grenadeAt(x: number, y: number, z: number, damage: number, radius: number): ExplosionEvent {
  return {
    explosiveId: 'grenade_shell',
    category: 'grenade',
    x,
    y,
    z,
    innerRadius: 1.5,
    radius,
    damage,
    falloffExponent: 1.3,
    vehicleDamageMultiplier: 1.2,
    destructionPower: 1.3,
    fromPlayer: true,
    sourceUnitId: 'player',
    sourceSquadId: 'player',
    sourceDomain: 'ground',
  };
}

describe('deployed world routes blast damage into squad state', () => {
  let composed: ComposedWorld;

  beforeEach(() => {
    composed = buildComposedWorld({ deploymentMode: 'fireteam' });

    applyMissionDeployment({
      world: composed.world,
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: probeWorldData.coverNodes,
      roadWaypoints: probeWorldData.roadWaypoints,
      workerBridge: null,
      scope: 'mission:probe',
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });

    composed.world.activeMissionConfig = probeMission;
    composed.world.missionDirector = new MissionDirector(
      probeMission,
      'normal',
      makeAttemptContext()
    );

    composed.world.friendlySquad.initializeForMission({
      scene: null,
      resourceManager: null,
      scope: null,
      roster: createDefaultCoreRoster(),
      preferredSquadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
      spawnOrigin: { x: 0, y: 0, z: 0 },
      difficulty: 'normal',
    });
  });

  it('deployed operators take damage from an explosion resolved by the world', () => {
    const operators = composed.world.friendlySquad.getOperators();
    expect(operators.length).toBeGreaterThanOrEqual(2);

    const [inside, outside] = operators;
    for (const op of operators) {
      op.position.set(200, 0, 200);
    }
    inside.position.set(0, 0, 0);
    outside.position.set(40, 0, 40);

    composed.world.combatDamage.handleExplosionEvent(grenadeAt(0, 0, 0, 120, 8));

    expect(inside.health).toBeLessThan(inside.maxHealth);
    expect(outside.health).toBe(outside.maxHealth);
  });

  it('a blast in an empty part of the map leaves the fireteam untouched', () => {
    const operators = composed.world.friendlySquad.getOperators();
    const before = operators.map((op) => op.health);
    for (const op of operators) {
      op.position.set(200, 0, 200);
    }

    composed.world.combatDamage.handleExplosionEvent(grenadeAt(-120, 0, -120, 120, 8));

    expect(operators.map((op) => op.health)).toEqual(before);
  });
});
