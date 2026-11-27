import { describe, expect, it, vi } from 'vitest';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';

function makeBridgeStub() {
  return {
    isHealthy: () => true,
    requestPaths3D: vi.fn(() => Promise.resolve(null)),
  } as unknown as never;
}

function configure(world: SimulationWorld, bridge: never): void {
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
}

describe('worker bridge wiring', () => {
  it('keeps the bridge installed by configureMission across ticks', () => {
    const world = createTestWorld({ fixedDt: 1 / 60 });
    const bridge = makeBridgeStub();
    configure(world, bridge);

    const setSpy = vi.spyOn(world.enemies, 'setWorkerBridge');

    world.stepFixedTick(1 / 60);
    world.stepFixedTick(1 / 60);

    expect(setSpy).not.toHaveBeenCalled();
    expect(world.getMissionWiringSnapshot().workerBridge).toBe(bridge);
  });

  it('passes null rather than a fabricated stub when no bridge is configured', () => {
    const world = createTestWorld({ fixedDt: 1 / 60 });
    const update = vi.spyOn(world.enemies, 'update');

    world.stepFixedTick(1 / 60);

    const passedBridge = update.mock.calls[0][4];
    expect(passedBridge).toBeNull();
  });
});
