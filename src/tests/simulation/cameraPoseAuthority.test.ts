import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';
import { applyCameraPose } from '@/src/engine/frame/applyCameraPose';

function configureMissionAt(world: SimulationWorld, baseFov: number): void {
  world.configureMission({
    deploymentMode: 'fireteam',
    difficulty: 'normal',
    baseFov,
    coverNodes: [],
    roadWaypoints: [],
    workerBridge: null,
    onSpawnDrone: null,
    reinforcementSpawner: null,
    sustainmentContext: null,
  });
}

describe('simulation camera pose authority', () => {
  it('seeds both poses before the first frame so Frame 0 is not the origin', () => {
    const world = createTestWorld({ fixedDt: 1 / 60 });
    world.player.spawn(12, 0, -8, 0);
    world.player.syncCamera(world.camera, world.baseFov, 60, false, 0);
    world.seedCameraPose();

    expect(world.prevCameraPose.position.distanceTo(world.cameraPose.position)).toBeLessThan(1e-6);
    expect(world.cameraPose.position.lengthSq()).toBeGreaterThan(0);

    // A render at alpha = 0 draws `prevCameraPose`; it must be the spawn eye, never the origin.
    const renderCamera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
    applyCameraPose(renderCamera, world.prevCameraPose, world.cameraPose, 0);
    expect(renderCamera.position.lengthSq()).toBeGreaterThan(0);
  });

  it('clears mission-scoped pose on reset so a restart cannot flash the old camera', () => {
    const world = createTestWorld({ fixedDt: 1 / 60 });
    world.player.spawn(12, 0, -8, 0);
    world.player.syncCamera(world.camera, world.baseFov, 60, false, 0);
    world.seedCameraPose();

    world.reset();

    expect(world.cameraPose.position.lengthSq()).toBe(0);
    expect(world.prevCameraPose.position.lengthSq()).toBe(0);
    expect(world.cameraPose.quaternion.equals(new THREE.Quaternion())).toBe(true);
    expect(world.prevCameraPose.quaternion.equals(new THREE.Quaternion())).toBe(true);
    expect(world.cameraPose.fov).toBe(world.baseFov);
    expect(world.prevCameraPose.fov).toBe(world.baseFov);
  });

  it('captures the camera pose every tick and keeps the previous one', () => {
    const world = createTestWorld({ fixedDt: 1 / 60 });

    world.stepFixedTick(1 / 60);
    const first = world.cameraPose.position.clone();

    world.stepFixedTick(1 / 60);

    expect(world.cameraPose.position.equals(world.camera.position)).toBe(true);
    expect(world.prevCameraPose.position.equals(first)).toBe(true);
  });

  it('uses the configured base FOV instead of a hard-coded 75', () => {
    const world = createTestWorld({ fixedDt: 1 / 60, difficulty: 'normal' });
    configureMissionAt(world, 96);

    world.stepFixedTick(1 / 60);

    expect(world.camera.fov).toBeCloseTo(96, 1);
    expect(world.cameraPose.fov).toBeCloseTo(world.camera.fov, 5);
  });

  it('adopts a mid-mission base FOV change on the next tick instead of waiting for a reload', () => {
    const world = createTestWorld({ fixedDt: 1 / 60, difficulty: 'normal' });
    configureMissionAt(world, 75);
    world.player.spawn(0, 0, 0, 0);
    for (let i = 0; i < 30; i++) world.stepFixedTick(1 / 60);
    expect(world.camera.fov).toBeCloseTo(75, 0);

    world.setBaseFov(101);

    // One tick proves the change is live, not frozen until the next mission load.
    world.stepFixedTick(1 / 60);
    expect(world.camera.fov).toBeGreaterThan(76);
    expect(world.cameraPose.fov).toBeCloseTo(world.camera.fov, 5);

    // The rig eases toward the new base FOV; it must converge, not stall part-way. The rig stops
    // writing inside a 0.04deg dead zone, so the residual is sub-degree rather than exact.
    for (let i = 0; i < 90; i++) world.stepFixedTick(1 / 60);
    expect(world.camera.fov).toBeGreaterThan(100.5);
    expect(world.camera.fov).toBeCloseTo(101, 0);
    expect(world.cameraPose.fov).toBeCloseTo(world.camera.fov, 5);
  });
});
