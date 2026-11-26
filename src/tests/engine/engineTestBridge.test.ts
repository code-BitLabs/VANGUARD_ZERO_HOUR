import { describe, expect, it } from 'vitest';
import {
  createEngineTestBridge,
  shouldExposeEngineTestBridge,
  type EngineProbeWorldPort,
} from '@/src/engine/diagnostics/EngineTestBridge';

interface FakeWorldOptions {
  proximityCount?: number;
}

function createFakeWorld(options: FakeWorldOptions = {}) {
  const steppedDt: number[] = [];
  const proximityCount = options.proximityCount ?? 3;
  const counters = { soloDirectorTicks: 0, droneSpawns: 0 };

  const world = {
    clock: { tickIndex: 0, elapsedSec: 0 },
    config: { deploymentMode: 'solo' as const },
    camera: { position: { x: 10, y: 1.7, z: -2 } },
    player: { alive: true },
    enemies: { getActiveCount: () => 7 },
    projectiles: { getActiveCount: () => 2 },
    combatDamage: {
      collectProximityPositions: () =>
        Array.from({ length: proximityCount }, () => null),
    },
    probeCounters: counters,
    computeStateHash: () => 4_242,
  } satisfies EngineProbeWorldPort;

  return { world, counters, steppedDt };
}

describe('EngineTestBridge', () => {
  it('steps the frame orchestrator fixed step the requested number of times', () => {
    const { world, counters, steppedDt } = createFakeWorld();
    const bridge = createEngineTestBridge({
      world,
      renderCameraPosition: { x: 0, y: 0, z: 0 },
      fixedDt: 1 / 60,
      stepFixedTick: (dt) => {
        steppedDt.push(dt);
        counters.soloDirectorTicks++;
      },
      getScreen: () => 'playing',
      startMission: async () => {},
    });

    bridge.stepTicks(120);

    expect(steppedDt).toHaveLength(120);
    expect(steppedDt.every((dt) => dt === 1 / 60)).toBe(true);
    expect(bridge.probe().soloDirectorTickCount).toBe(120);
  });

  it('ignores negative, fractional and non-finite step counts', () => {
    const { world, steppedDt } = createFakeWorld();
    const bridge = createEngineTestBridge({
      world,
      renderCameraPosition: { x: 0, y: 0, z: 0 },
      fixedDt: 1 / 60,
      stepFixedTick: (dt) => steppedDt.push(dt),
      getScreen: () => 'playing',
      startMission: async () => {},
    });

    bridge.stepTicks(-5);
    bridge.stepTicks(Number.NaN);
    bridge.stepTicks(Number.POSITIVE_INFINITY);
    bridge.stepTicks(2.9);

    expect(steppedDt).toHaveLength(2);
  });

  it('reports live simulation counters, cameras and entity counts', () => {
    const { world, counters } = createFakeWorld({ proximityCount: 5 });
    counters.droneSpawns = 3;
    const bridge = createEngineTestBridge({
      world,
      renderCameraPosition: { x: 1, y: 2, z: 3 },
      fixedDt: 1 / 60,
      stepFixedTick: () => {},
      getScreen: () => 'playing',
      startMission: async () => {},
    });

    expect(bridge.probe()).toEqual({
      screen: 'playing',
      tickIndex: 0,
      elapsedSec: 0,
      deploymentMode: 'solo',
      soloDirectorTickCount: 0,
      droneSpawnCount: 3,
      proximityEntityCount: 5,
      activeProjectiles: 2,
      aliveEnemies: 7,
      playerAlive: true,
      renderCamera: { x: 1, y: 2, z: 3 },
      simCamera: { x: 10, y: 1.7, z: -2 },
    });
    expect(bridge.hash()).toBe(4_242);
  });

  it('forwards startMission with the requested mode', async () => {
    const { world } = createFakeWorld();
    const calls: Array<[number, string, string]> = [];
    const bridge = createEngineTestBridge({
      world,
      renderCameraPosition: { x: 0, y: 0, z: 0 },
      fixedDt: 1 / 60,
      stepFixedTick: () => {},
      getScreen: () => 'playing',
      startMission: async (missionId, difficulty, mode) => {
        calls.push([missionId, difficulty, mode]);
      },
    });

    await bridge.startMission(1, 'normal', 'solo');

    expect(calls).toEqual([[1, 'normal', 'solo']]);
  });
});

describe('shouldExposeEngineTestBridge', () => {
  it('requires the e2e query flag even on a loopback dev server', () => {
    expect(
      shouldExposeEngineTestBridge({ search: '', hostname: 'localhost', devModeAllowed: true })
    ).toBe(false);
    expect(
      shouldExposeEngineTestBridge({ search: '?e2e=0', hostname: 'localhost', devModeAllowed: true })
    ).toBe(false);
  });

  it('allows a loopback origin in a production build (the vite preview case)', () => {
    expect(
      shouldExposeEngineTestBridge({
        search: '?e2e=1',
        hostname: '127.0.0.1',
        devModeAllowed: false,
      })
    ).toBe(true);
    expect(
      shouldExposeEngineTestBridge({ search: '?e2e=1', hostname: 'localhost', devModeAllowed: false })
    ).toBe(true);
  });

  it('allows a developer build served from any origin', () => {
    expect(
      shouldExposeEngineTestBridge({
        search: '?e2e=1',
        hostname: 'vanguard.example.com',
        devModeAllowed: true,
      })
    ).toBe(true);
  });

  it('never exposes the bridge to a player session on a deployed origin', () => {
    expect(
      shouldExposeEngineTestBridge({
        search: '?e2e=1',
        hostname: 'vanguard.example.com',
        devModeAllowed: false,
      })
    ).toBe(false);
    expect(
      shouldExposeEngineTestBridge({ search: '?e2e=1', hostname: undefined, devModeAllowed: false })
    ).toBe(false);
  });
});
