import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildComposedWorld, type ComposedWorld } from './SimulationCompositionHarness';
import { applyMissionDeployment } from '@/src/engine/composition/applyMissionDeployment';
import { probeWorldData } from './fixtures/probeWorldData';
import { getMissionById } from '@/src/data/missions';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { MissionAttemptContext } from '@/src/gameplay/missions/MissionCheckpoint';
import type { EnemyArchetype } from '@/src/schemas/enemy.schema';

const probeMission = getMissionById(1);
const probeScope = 'mission:probe';

function makeAttemptContext(): MissionAttemptContext {
  return {
    missionId: probeMission.id,
    difficulty: 'normal',
    cumulativeElapsedSec: 0,
    checkpointDeathsCount: 0,
  };
}

function deploy(c: ComposedWorld, mode: 'solo' | 'fireteam'): void {
  applyMissionDeployment({
    world: c.world,
    deploymentMode: mode,
    difficulty: 'normal',
    baseFov: 75,
    coverNodes: probeWorldData.coverNodes,
    roadWaypoints: probeWorldData.roadWaypoints,
    workerBridge: null,
    scope: probeScope,
    onSpawnDrone: null,
    reinforcementSpawner: null,
    sustainmentContext: null,
  });

  c.world.activeMissionConfig = probeMission;
  c.world.missionDirector = new MissionDirector(probeMission, 'normal', makeAttemptContext());
}

describe('mission composition (seams are live)', () => {
  let composed: ComposedWorld;

  beforeEach(() => {
    composed = buildComposedWorld({ deploymentMode: 'fireteam' });
  });

  it('1. deployment mode reaches the world and the solo director ticks', () => {
    deploy(composed, 'solo');
    const spy = vi.spyOn(composed.world.soloDirector, 'update');

    for (let i = 0; i < 30; i++) composed.world.stepFixedTick(1 / 60);

    expect(composed.world.config.deploymentMode).toBe('solo');
    expect(spy).toHaveBeenCalled();
    composed.dispose();
  });

  it('2. proximity positions are non-empty when an enemy is alive', () => {
    deploy(composed, 'fireteam');
    const archetype: EnemyArchetype = 'infantry';

    composed.world.enemies.spawnWave(
      archetype,
      1,
      { x: 3, y: 0, z: 0 },
      0.5,
      composed.world.collisionWorld,
      probeScope
    );

    const prox = composed.world.combatDamage.collectProximityPositions();

    expect(prox.length).toBeGreaterThan(0);
    composed.dispose();
  });

  it('3. cover nodes and road waypoints reach their owners', () => {
    deploy(composed, 'fireteam');

    const snap = composed.world.getMissionWiringSnapshot();
    expect(snap.coverNodes).toBe(probeWorldData.coverNodes);
    expect(snap.roadWaypoints).toBe(probeWorldData.roadWaypoints);
    composed.dispose();
  });

  it('4. the drone callback resolves to air combat with the mission scope', () => {
    deploy(composed, 'fireteam');
    const spawn = vi.spyOn(composed.world.airCombat, 'spawnDynamicDrone');

    composed.world.getMissionWiringSnapshot().onSpawnDrone?.(4, 2, 4);

    expect(spawn).toHaveBeenCalledWith(4, 2, 4, probeScope);
    composed.dispose();
  });

  it('5. the default reinforcement spawner is installed and populates the enemy registry', () => {
    deploy(composed, 'fireteam');
    const spawner = composed.world.getMissionWiringSnapshot().reinforcementSpawner;
    expect(spawner).not.toBeNull();
    if (spawner === null) throw new Error('default reinforcement spawner must be installed');

    const before = composed.world.enemies.getActiveCount();
    spawner({
      archetype: 'infantry',
      count: 2,
      spawnPos: { x: 6, y: 0, z: -4 },
      radius: 2,
      radioCallout: 'Reinforcements inbound.',
    });

    expect(composed.world.enemies.getActiveCount()).toBe(before + 2);
    composed.dispose();
  });
});
