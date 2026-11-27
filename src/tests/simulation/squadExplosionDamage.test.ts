import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import type { ExplosionEvent } from '@/src/gameplay/combat/ProjectileManager';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';

/**
 * SQD-01: a fireteam standing in a grenade blast must take radial damage. These tests drive the
 * real explosion path (`CombatDamageResolver` -> `ExplosiveManager` -> `ExplosionDamageMediator` ->
 * `FriendlySquadManager`) and assert squad state, not that a callback fired.
 */

function grenadeAt(x: number, y: number, z: number, damage: number, radius: number): ExplosionEvent {
  return {
    explosiveId: 'grenade_shell',
    category: 'grenade',
    x,
    y,
    z,
    innerRadius: 1.5,
    radius,
    damage,
    falloffExponent: 1.3,
    vehicleDamageMultiplier: 1.2,
    destructionPower: 1.3,
    fromPlayer: true,
    sourceUnitId: 'player',
    sourceSquadId: 'player',
    sourceDomain: 'ground',
  };
}

describe('Squad vulnerability to radial explosions', () => {
  let world: SimulationWorld;

  beforeEach(() => {
    world = createTestWorld({ fixedDt: 1 / 60 });
    world.friendlySquad.initializeForMission({
      scene: null,
      resourceManager: null,
      scope: null,
      roster: createDefaultCoreRoster(),
      preferredSquadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
      spawnOrigin: { x: 0, y: 0, z: 0 },
      difficulty: 'normal',
    });
    const operators = world.friendlySquad.getOperators();
    expect(operators.length).toBeGreaterThanOrEqual(2);
    for (const op of operators) {
      // Park every operator far away so each test places only the ones it means to expose.
      op.position.set(200, 0, 200);
    }
  });

  it('damages an operator inside the blast radius and leaves one outside untouched', () => {
    const [inside, outside] = world.friendlySquad.getOperators();
    inside.position.set(0, 0, 0);
    outside.position.set(40, 0, 40);

    world.combatDamage.handleExplosionEvent(grenadeAt(0, 0, 0, 120, 8));

    expect(inside.health).toBeLessThan(inside.maxHealth);
    expect(inside.health).toBeGreaterThanOrEqual(0);
    expect(outside.health).toBe(outside.maxHealth);
  });

  it('applies the same falloff expression the ground-enemy loop uses', () => {
    // Same position, same occlusion samples, both without armour: any difference in the health
    // lost would mean the operators had been given a second damage curve.
    world.enemies.spawnWave(
      'infantry',
      1,
      { x: 3, y: 0, z: -3 },
      0.01,
      world.collisionWorld,
      'mission:test',
      'sq_1'
    );
    const enemy = world.enemies.getUnits()[0];
    expect(enemy).toBeDefined();
    enemy.position.set(3, 0, -3);
    enemy.armor = 0;
    enemy.health = 100;

    const operator = world.friendlySquad.getOperators()[0];
    operator.position.set(3, 0, -3);
    operator.armor = 0;
    operator.health = 100;

    world.combatDamage.handleExplosionEvent(grenadeAt(5, 0, -5, 30, 8));

    const operatorHealthLost = 100 - operator.health;
    const enemyHealthLost = 100 - enemy.health;
    expect(operatorHealthLost).toBeGreaterThan(0);
    expect(operatorHealthLost).toBeCloseTo(enemyHealthLost, 5);
  });

  it('skips an operator who is already MIA', () => {
    const gone = world.friendlySquad.getOperators()[0];
    gone.position.set(0, 0, 0);
    gone.state = 'MIA';
    gone.health = 42;

    world.combatDamage.handleExplosionEvent(grenadeAt(0, 0, 0, 500, 10));

    expect(gone.health).toBe(42);
    expect(gone.state).toBe('MIA');
  });

  it('drives an operator into the squad DOWNED state so triage becomes reachable', () => {
    const operator = world.friendlySquad.getOperators()[0];
    operator.position.set(0, 0, 0);

    world.combatDamage.handleExplosionEvent(grenadeAt(0, 0, 0, 500, 10));

    expect(operator.state).toBe('DOWNED');
    expect(operator.health).toBe(0);
    expect(operator.alive).toBe(false);
    // Explosive downing marks a severe injury; that flag only arrives if isExplosive was true.
    expect(operator.severeInjury).toBe(true);
    expect(operator.bleedoutRemainingSec).toBeGreaterThan(0);
  });
});
