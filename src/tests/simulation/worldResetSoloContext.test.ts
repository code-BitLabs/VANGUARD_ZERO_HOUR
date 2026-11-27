import { describe, expect, it } from 'vitest';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';
import { getMissionById } from '@/src/data/missions';

function configureSoloExtremeWorld(missionId: number): SimulationWorld {
  const world = createTestWorld({ fixedDt: 1 / 60 });
  world.configureMission({
    deploymentMode: 'solo',
    difficulty: 'extreme',
    baseFov: 75,
    coverNodes: [],
    roadWaypoints: [],
    workerBridge: null,
    onSpawnDrone: null,
    reinforcementSpawner: null,
    sustainmentContext: null,
  });
  world.activeMissionConfig = getMissionById(missionId);
  return world;
}

describe('SimulationWorld.reset solo director context', () => {
  it('restores the live solo deployment context instead of hard-coded defaults', () => {
    const world = configureSoloExtremeWorld(3);

    world.reset();

    // Observable director state, not the reset() arguments: a live solo deployment keeps its
    // adaptation, its difficulty-derived attacker budget and its mission-specific supply caches.
    expect(world.soloDirector.isActive()).toBe(true);
    const constraints = world.soloDirector.getEngagementConstraints();
    expect(constraints).not.toBeNull();
    // extreme caps simultaneous focus squads at 2; 'normal' caps at 1.
    expect(constraints?.maxSimultaneousFocusSquads).toBe(2);
    const stationIds = world.soloDirector.getSoloBonusSupplyStations().map((s) => s.id);
    expect(stationIds.length).toBeGreaterThan(0);
    expect(stationIds.every((id) => id.startsWith('solo_m3_'))).toBe(true);
  });

  it('falls back to an inactive default context when no mission is configured', () => {
    const world = createTestWorld({ fixedDt: 1 / 60 });
    world.configureMission({
      deploymentMode: 'solo',
      difficulty: 'extreme',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });

    world.reset();

    expect(world.soloDirector.isActive()).toBe(false);
    expect(world.soloDirector.getEngagementConstraints()).toBeNull();
    expect(world.soloDirector.getSoloBonusSupplyStations()).toEqual([]);
  });

  it('drops the mission context on a second reset so an unloaded world cannot keep solo adaptation', () => {
    const world = configureSoloExtremeWorld(3);

    world.reset();
    world.reset();

    expect(world.soloDirector.isActive()).toBe(false);
    expect(world.soloDirector.getEngagementConstraints()).toBeNull();
  });
});
