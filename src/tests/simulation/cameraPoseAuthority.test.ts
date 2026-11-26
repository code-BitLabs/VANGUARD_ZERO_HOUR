import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

describe('simulation camera pose authority', () => {
  it('captures the camera pose every tick and keeps the previous one', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });

    world.stepFixedTick(1 / 60);
    const first = world.cameraPose.position.clone();

    world.stepFixedTick(1 / 60);

    expect(world.cameraPose.position.equals(world.camera.position)).toBe(true);
    expect(world.prevCameraPose.position.equals(first)).toBe(true);
  });

  it('uses the configured base FOV instead of a hard-coded 75', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60, difficulty: 'normal' });
    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 96,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      onSpawnDrone: null,
      sustainmentContext: null,
    });

    world.stepFixedTick(1 / 60);

    expect(world.camera.fov).toBeCloseTo(96, 1);
    expect(world.cameraPose.fov).toBeCloseTo(world.camera.fov, 5);
  });
});
