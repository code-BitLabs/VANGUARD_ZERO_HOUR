import { describe, expect, it, vi } from 'vitest';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

describe('proximity detonation through the world tick', () => {
  it("passes the resolver's proximity array to the projectile update", () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const spy = vi.spyOn(world.projectiles, 'update');

    world.stepFixedTick(1 / 60);

    const proxArgument = spy.mock.calls[0][3];
    expect(Array.isArray(proxArgument)).toBe(true);
    // The world must not pass its own empty scratch: the argument must be the resolver's array.
    // `collectProximityPositions` returns the resolver's persistent scratch by reference, so identity
    // proves pass-through without adding a test-only accessor to gameplay.
    expect(proxArgument).toBe(world.combatDamage.collectProximityPositions());
  });
});
