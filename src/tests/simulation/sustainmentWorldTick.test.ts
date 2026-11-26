import { describe, expect, it, vi } from 'vitest';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import type { SustainmentContext } from '@/src/gameplay/interactables/SustainmentTypes';

describe('sustainment tick context', () => {
  it('keeps every required field defined without a provider', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60, difficulty: 'hard' });
    const jeep = world.vehicles.spawnVehicle(
      'military_jeep',
      { x: 6, y: 0, z: 0 },
      0,
      false,
      false,
      world.collisionWorld,
      'mission:test'
    );
    world.player.position.set(6, 0, 0);
    expect(world.vehicles.togglePlayerVehicle(world.player, world.collisionWorld)).toBe(true);
    jeep.health = 100;
    const update = vi.spyOn(world.sustainment, 'update');

    world.stepFixedTick(1 / 60);

    const ctx = update.mock.calls[0][1];
    expect(ctx.explosives).toBeDefined();
    expect(ctx.nearbyFriendlyVehicle).toBeDefined();
    expect(ctx.difficulty).toBe('hard');
    expect(Number.isFinite(ctx.nowSec)).toBe(true);
    expect(ctx.playerVehicle?.id).toBe(jeep.id);
    expect(ctx.playerVehicle?.repairAndRearm).toBeTypeOf('function');
    ctx.playerVehicle?.repairAndRearm(0.5, 0.5);
    expect(jeep.health).toBeGreaterThan(100);
  });

  it('prefers the injected provider when one is configured', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const update = vi.spyOn(world.sustainment, 'update');
    const provided: SustainmentContext = {
      player: world.player,
      weapons: world.weapons,
      explosives: world.explosives,
      playerVehicle: null,
      nearbyFriendlyVehicle: null,
      difficulty: 'extreme',
      nowSec: 999,
    };

    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'extreme',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: () => provided,
    });

    world.stepFixedTick(1 / 60);

    expect(update.mock.calls[0][1]).toBe(provided);
    expect(update.mock.calls[0][1].nowSec).toBe(999);
  });
});
