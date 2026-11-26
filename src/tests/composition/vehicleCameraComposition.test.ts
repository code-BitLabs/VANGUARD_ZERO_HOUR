import { describe, expect, it } from 'vitest';
import { buildComposedWorld } from './SimulationCompositionHarness';
import { applyMissionDeployment } from '@/src/engine/composition/applyMissionDeployment';
import { applyCameraPose } from '@/src/engine/frame/applyCameraPose';
import { probeWorldData } from './fixtures/probeWorldData';

describe('vehicle camera reaches the render camera', () => {
  it('changes the rendered pose after mounting', () => {
    const c = buildComposedWorld({ deploymentMode: 'fireteam' });
    applyMissionDeployment({
      world: c.world,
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

    c.world.stepFixedTick(1 / 60);
    applyCameraPose(c.rendererCamera, c.world.prevCameraPose, c.world.cameraPose, 1);
    const onFoot = c.rendererCamera.position.clone();

    const jeep = c.world.vehicles.spawnVehicle(
      'military_jeep',
      { x: c.world.player.position.x, y: 0, z: c.world.player.position.z },
      0,
      false,
      false,
      c.world.collisionWorld,
      'mission:probe'
    );
    expect(c.world.vehicles.togglePlayerVehicle(c.world.player, c.world.collisionWorld)).toBe(true);
    for (let i = 0; i < 10; i++) c.world.stepFixedTick(1 / 60);
    applyCameraPose(c.rendererCamera, c.world.prevCameraPose, c.world.cameraPose, 1);

    expect(c.rendererCamera.position.distanceTo(onFoot)).toBeGreaterThan(1);
    expect(c.rendererCamera.position.distanceTo(jeep.position)).toBeLessThan(30);
    c.dispose();
  });
});
