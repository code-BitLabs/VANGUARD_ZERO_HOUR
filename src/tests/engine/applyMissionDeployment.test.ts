import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { applyMissionDeployment } from '@/src/engine/composition/applyMissionDeployment';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

describe('applyMissionDeployment', () => {
  it('configures the world exactly once from one wiring object', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const configure = vi.spyOn(world, 'configureMission');
    const cover = [new THREE.Vector3(2, 0, 2)];

    applyMissionDeployment({
      world,
      deploymentMode: 'solo',
      difficulty: 'hard',
      baseFov: 88,
      coverNodes: cover,
      roadWaypoints: [],
      workerBridge: null,
      scope: 'mission:1',
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });

    expect(configure).toHaveBeenCalledTimes(1);
    expect(world.config.deploymentMode).toBe('solo');
    expect(world.getMissionWiringSnapshot().coverNodes).toBe(cover);
  });

  it('routes the drone callback into air combat with the mission scope', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const spawn = vi.spyOn(world.airCombat, 'spawnDynamicDrone');

    applyMissionDeployment({
      world,
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      scope: 'mission:7',
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });

    world.getMissionWiringSnapshot().onSpawnDrone?.(1, 2, 3);

    expect(spawn).toHaveBeenCalledWith(1, 2, 3, 'mission:7');
  });

  it('prefers an explicitly supplied drone callback over the default', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const explicit = vi.fn();

    applyMissionDeployment({
      world,
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      scope: 'mission:7',
      onSpawnDrone: explicit,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });

    world.getMissionWiringSnapshot().onSpawnDrone?.(9, 9, 9);

    expect(explicit).toHaveBeenCalledWith(9, 9, 9);
  });
});
