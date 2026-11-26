import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

describe('SimulationWorld.stepFixedTick dt contract', () => {
  it('advances exactly one tick per call regardless of the delta supplied', () => {
    const world = new SimulationWorld();
    const before = world.clock.tickIndex;
    world.stepFixedTick(Number.NaN);
    expect(world.clock.tickIndex).toBe(before + 1);
  });

  it('clamps a huge delta instead of simulating a giant step', () => {
    const world = new SimulationWorld();
    world.stepFixedTick(10);
    const t1 = world.clock.tickIndex;
    world.stepFixedTick(10);
    expect(world.clock.tickIndex).toBe(t1 + 1);
    expect(Number.isFinite(world.player.position.x)).toBe(true);
    expect(Number.isFinite(world.player.position.z)).toBe(true);
  });

  it('stays finite for zero and negative deltas', () => {
    const world = new SimulationWorld();
    world.stepFixedTick(0);
    world.stepFixedTick(-1);
    expect(Number.isFinite(world.clock.elapsedSec)).toBe(true);
    expect(Number.isFinite(world.player.position.y)).toBe(true);
  });
});
