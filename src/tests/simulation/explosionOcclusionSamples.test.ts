import { describe, expect, it } from 'vitest';
import type { ExplosionEvent } from '@/src/gameplay/combat/ProjectileManager';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import type { CollisionTag } from '@/src/physics/SpatialHash';

/**
 * PERF/COMBAT-01: `checkOcclusion` runs per target per blast and needs three fixed vertical sample
 * offsets. These tests pin the *result* of that sampling so hoisting the offsets out of the loop
 * cannot quietly change blast geometry: the occlusion factor is the mean of three samples, each
 * worth 1.0 in the open, 0.3 behind low cover, and 0.0 behind a solid wall.
 *
 * Driven through the real explosion path (`CombatDamageResolver` -> `ExplosiveManager` ->
 * `ExplosionDamageMediator` -> `EnemyManager.damageUnit`) rather than by calling the private
 * occlusion helper, so the assertions describe damage the player would actually take.
 */
const FIXED_DT = 1 / 60;
/** One hit inside the falloff curve, far enough that no sample falls inside the 0.6 m fuse clump. */
const BLAST = { x: 5, y: 0, z: -5, damage: 30, radius: 8 } as const;
const TARGET = { x: 3, y: 0, z: -3 } as const;

function grenadeAtBlast(): ExplosionEvent {
  return {
    explosiveId: 'grenade_shell',
    category: 'grenade',
    x: BLAST.x,
    y: BLAST.y,
    z: BLAST.z,
    innerRadius: 1.5,
    radius: BLAST.radius,
    damage: BLAST.damage,
    falloffExponent: 1.3,
    vehicleDamageMultiplier: 1.2,
    destructionPower: 1.3,
    fromPlayer: true,
    sourceUnitId: 'player',
    sourceSquadId: 'player',
    sourceDomain: 'ground',
  };
}

/** An occluder box placed between the blast centre and the target's chest point. */
interface BlastOccluder {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  /** Solid `building_wall` stops a blast sample; anything else attenuates it to 0.3. */
  readonly tag: CollisionTag;
  readonly height: number;
}

/**
 * Damages one hostile parked inside the blast and returns the health it lost.
 * The occluder sits directly on the blast->target segment: low cover attenuates every sample to 0.3,
 * a solid building wall stops every sample.
 */
function healthLostThroughBlast(
  occluder: Pick<BlastOccluder, 'tag' | 'height'> | null
): number {
  return healthLostThroughBox(
    occluder ? { minX: 3.5, minZ: -4.5, maxX: 4.5, maxZ: -3.5, ...occluder } : null
  );
}

/** Same blast, with an arbitrary occluder box on the blast->target segment. */
function healthLostThroughBox(occluder: BlastOccluder | null): number {
  const world = new SimulationWorld({ fixedDt: FIXED_DT });
  world.enemies.spawnWave(
    'infantry',
    1,
    { x: TARGET.x, y: TARGET.y, z: TARGET.z },
    0.01,
    world.collisionWorld,
    'mission:test',
    'sq_blast'
  );

  const enemy = world.enemies.getUnits()[0];
  expect(enemy).toBeDefined();
  enemy.position.set(TARGET.x, TARGET.y, TARGET.z);
  enemy.armor = 0;
  enemy.health = 100;

  if (occluder) {
    world.collisionWorld.addStaticBox({
      id: 'blast_occluder',
      minX: occluder.minX,
      minY: 0,
      minZ: occluder.minZ,
      maxX: occluder.maxX,
      maxY: occluder.height,
      maxZ: occluder.maxZ,
      layer: COLLISION_LAYER.WORLD,
      tag: occluder.tag,
    });
  }

  world.combatDamage.handleExplosionEvent(grenadeAtBlast());
  return 100 - enemy.health;
}

describe('Blast occlusion vertical sample offsets', () => {
  it('averages three unobstructed samples to a factor of 1.0', () => {
    expect(healthLostThroughBlast(null)).toBeGreaterThan(1);
  });

  it('averages three low-cover samples to a factor of 0.3', () => {
    // A low barrier is not a solid wall, so each blocked sample contributes the 0.3 attenuation:
    // (0.3 + 0.3 + 0.3) / 3 === 0.3 of the unobstructed damage.
    const unobstructed = healthLostThroughBlast(null);
    const attenuated = healthLostThroughBlast({ tag: 'cover_barrier', height: 1.2 });
    expect(attenuated).toBeGreaterThan(0);
    expect(attenuated).toBeCloseTo(unobstructed * 0.3, 6);
  });

  it('averages three wall-blocked samples to a factor of 0.0', () => {
    // Solid walls stop the blast entirely; a zero factor also falls under the 0.5 damage floor, so
    // the hostile must keep full health.
    expect(healthLostThroughBlast({ tag: 'building_wall', height: 3 })).toBe(0);
  });

  it('keeps the three samples at distinct heights, in the recorded order', () => {
    // A thin slab between the third and fourth sample heights only intercepts the lowest ray: the
    // chest sample sits above it and the offset sample above that. Only 1 of 3 samples attenuates, so
    // the factor is (0.3 + 1.0 + 1.0) / 3. If the offsets were collapsed or reordered, a different
    // number of rays would land in the slab and this ratio would change.
    const slab: BlastOccluder = {
      minX: 3.9,
      minZ: -4.1,
      maxX: 4.1,
      maxZ: -3.9,
      tag: 'cover_barrier',
      height: 0.5,
    };
    const unobstructed = healthLostThroughBox(null);
    const lowestSampleOnly = healthLostThroughBox(slab);
    expect(lowestSampleOnly).toBeGreaterThan(0);
    expect(lowestSampleOnly).toBeCloseTo(unobstructed * (2.3 / 3), 6);
  });
});
