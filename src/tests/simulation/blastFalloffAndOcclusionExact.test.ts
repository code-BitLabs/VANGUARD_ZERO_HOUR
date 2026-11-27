import { describe, expect, it } from 'vitest';
import type { ExplosionEvent } from '@/src/gameplay/combat/ProjectileManager';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import type { CollisionTag } from '@/src/physics/SpatialHash';

/**
 * R34 part 2: `ExplosionDamageMediator` used to build `computeFalloff` and `checkOcclusion` closures
 * per explosion. They are now private methods that take the captured values as arguments, which is a
 * pure refactor only if the numbers leaving them are bit-identical.
 *
 * `explosionOcclusionSamples.test.ts` pins occlusion *ratios* with `toBeCloseTo`. This suite pins the
 * absolute values: every expected number below is written out as the hand derivation of the blast
 * geometry, and asserted with `toBe`, so a changed sample order, a changed attenuation weight, or an
 * extra rounding step fails here instead of showing up as silently different splash damage.
 *
 * Driven through the real path (`CombatDamageResolver` -> `ExplosiveManager` ->
 * `ExplosionDamageMediator` -> `EnemyManager.damageUnit`) so the assertions describe damage a target
 * actually takes.
 */

const FIXED_DT = 1 / 60;
const BLAST = { x: 5, y: 0, z: -5, damage: 30, radius: 8 } as const;
const INNER_RADIUS = 1.5;
const FALLOFF_EXPONENT = 1.3;
const TARGET = { x: 3, y: 0, z: -3 } as const;

/**
 * Hand-computed falloff for the target above: chest point is (3, 1, -3), so
 * `dist = hypot(3 - 5, 1 - 0, -3 + 5) = hypot(-2, 1, 2) = 3`. That is outside the 1.5 m inner
 * radius and inside the 8 m outer radius, so `t = (3 - 1.5) / (8 - 1.5)`.
 */
const HAND_FALLOFF = Math.pow(1 - (3 - INNER_RADIUS) / Math.max(0.5, BLAST.radius - INNER_RADIUS), FALLOFF_EXPONENT);

function grenadeAtBlast(): ExplosionEvent {
  return {
    explosiveId: 'grenade_shell',
    category: 'grenade',
    x: BLAST.x,
    y: BLAST.y,
    z: BLAST.z,
    innerRadius: INNER_RADIUS,
    radius: BLAST.radius,
    damage: BLAST.damage,
    falloffExponent: FALLOFF_EXPONENT,
    vehicleDamageMultiplier: 1.2,
    destructionPower: 1.3,
    fromPlayer: true,
    sourceUnitId: 'player',
    sourceSquadId: 'player',
    sourceDomain: 'ground',
  };
}

interface BlastOccluder {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly tag: CollisionTag;
  readonly height: number;
}

/**
 * Damages one hostile parked at the known target point and returns its remaining health.
 * `armor` is zeroed so `EnemyDamageResolver` subtracts the blast damage unmodified, which makes the
 * remaining health a direct read-out of `damage * falloff * occlusion`.
 */
function healthAfterBlast(occluder: BlastOccluder | null): number {
  const world = new SimulationWorld({ fixedDt: FIXED_DT });
  world.enemies.spawnWave(
    'infantry',
    1,
    { x: TARGET.x, y: TARGET.y, z: TARGET.z },
    0.01,
    world.collisionWorld,
    'mission:test',
    'sq_blast_exact'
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
  return enemy.health;
}

const FULL_BARRIER: BlastOccluder = {
  minX: 3.5,
  minZ: -4.5,
  maxX: 4.5,
  maxZ: -3.5,
  tag: 'cover_barrier',
  height: 1.2,
};

describe('Blast falloff and occlusion are bit-identical to the hand-computed geometry', () => {
  it('deals damage * handFalloff * 1.0 when all three samples are clear', () => {
    // Three clear samples contribute exactly 1.0 each, so the mean is exactly 1.0.
    const occ = (1.0 + 1.0 + 1.0) / 3;
    expect(healthAfterBlast(null)).toBe(100 - BLAST.damage * HAND_FALLOFF * occ);
  });

  it('attenuates every sample to 0.3 behind low cover', () => {
    // Samples are summed lowest-first, so the hand expression must add in that same order:
    // 0.3 + 0.3 + 0.3 is not the same double as 0.9 / 3 written as a literal.
    const occ = (0.3 + 0.3 + 0.3) / 3;
    expect(healthAfterBlast(FULL_BARRIER)).toBe(100 - BLAST.damage * HAND_FALLOFF * occ);
  });

  it('attenuates only the lowest sample behind a 0.5 m slab', () => {
    // The slab sits between the -0.45 m and 0.0 m samples: 0.3 + 1.0 + 1.0.
    const slab: BlastOccluder = {
      minX: 3.9,
      minZ: -4.1,
      maxX: 4.1,
      maxZ: -3.9,
      tag: 'cover_barrier',
      height: 0.5,
    };
    const occ = (0.3 + 1.0 + 1.0) / 3;
    expect(healthAfterBlast(slab)).toBe(100 - BLAST.damage * HAND_FALLOFF * occ);
  });

  it('transmits nothing through a solid building wall', () => {
    const occ = (0.0 + 0.0 + 0.0) / 3;
    // A zero occlusion factor also falls under the 0.5 damage floor, so nothing is applied.
    expect(healthAfterBlast({ ...FULL_BARRIER, tag: 'building_wall', height: 3 })).toBe(
      100 - BLAST.damage * HAND_FALLOFF * occ
    );
  });
});
