import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

function makeBridgeStub() {
  return {
    isHealthy: () => true,
    requestPaths3D: () => Promise.resolve(null),
  } as unknown as never;
}

describe('SimulationWorld.configureMission', () => {
  it('writes deployment mode and difficulty so the solo path becomes reachable', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    expect(world.config.deploymentMode).toBeUndefined();

    world.configureMission({
      deploymentMode: 'solo',
      difficulty: 'hard',
      baseFov: 82,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });

    expect(world.config.deploymentMode).toBe('solo');
    expect(world.config.difficulty).toBe('hard');
    expect(world.baseFov).toBe(82);
  });

  it('forwards cover nodes, waypoints, bridge and drone callback to their owners', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const cover = [new THREE.Vector3(1, 0, 1)];
    const waypoints = [new THREE.Vector3(5, 0, 5)];
    const bridge = makeBridgeStub();
    const onSpawnDrone = vi.fn();
    const setBridge = vi.spyOn(world.enemies, 'setWorkerBridge');

    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: cover,
      roadWaypoints: waypoints,
      workerBridge: bridge,
      onSpawnDrone,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });

    const snap = world.getMissionWiringSnapshot();
    expect(setBridge).toHaveBeenCalledWith(bridge);
    expect(snap.coverNodes).toBe(cover);
    expect(snap.roadWaypoints).toBe(waypoints);
    expect(snap.workerBridge).toBe(bridge);
    expect(snap.onSpawnDrone).toBe(onSpawnDrone);
    expect(snap.deploymentMode).toBe('fireteam');
    expect(snap.hasSustainmentContext).toBe(false);
  });

  it('keeps the previous worker bridge when configureMission is given null', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const bridge = makeBridgeStub();

    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: bridge,
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });
    const first = world.getMissionWiringSnapshot().workerBridge;

    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });

    expect(world.getMissionWiringSnapshot().workerBridge).toBe(first);
  });

  it('clears the worker bridge on reset so a disposed bridge cannot be reintroduced', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: makeBridgeStub(),
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: null,
    });
    expect(world.getMissionWiringSnapshot().workerBridge).not.toBeNull();

    world.reset();

    expect(world.getMissionWiringSnapshot().workerBridge).toBeNull();
  });

  it('clears mission-scoped spawn callbacks on reset so a stale one cannot fire after unload', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const onSpawnDrone = vi.fn();
    const reinforcementSpawner = vi.fn();
    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      onSpawnDrone,
      reinforcementSpawner,
      sustainmentContext: null,
    });
    const before = world.getMissionWiringSnapshot();
    expect(before.onSpawnDrone).toBe(onSpawnDrone);
    expect(before.reinforcementSpawner).toBe(reinforcementSpawner);

    world.reset();

    const after = world.getMissionWiringSnapshot();
    expect(after.onSpawnDrone).toBeNull();
    expect(after.reinforcementSpawner).toBeNull();
  });

  it('records that a sustainment context provider was supplied', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: () => ({}) as never,
    });

    expect(world.getMissionWiringSnapshot().hasSustainmentContext).toBe(true);
  });
});
