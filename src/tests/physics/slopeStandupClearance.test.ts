import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld, createOrientedSlopeRegion } from '@/src/physics/CollisionWorld';
import type { OrientedSlopeRegion } from '@/src/physics/OrientedSlope';
import { COLLISION_LAYER, SpatialHash } from '@/src/physics/SpatialHash';
import { CollisionSystem } from '@/src/physics/solvers/CollisionSystem';

const STANDING_HEIGHT = 1.8;
const PLAYER_RADIUS = 0.4;

/**
 * PHY-03 remainder: `hasVerticalCapsuleClearance` must treat an inclined slope slab as a
 * potential ceiling. Before this lane only AABBs were queried, so standing up underneath an
 * inclined overhang (ramp underside, stair soffit) passed the check and the capsule clipped
 * through the slab.
 */
function createSlope(
  id: string,
  startY: number,
  endY: number,
  thickness = 0.4
): OrientedSlopeRegion {
  // 4m run along +X, 3m wide, centred on the origin.
  return createOrientedSlopeRegion({
    id,
    startX: -2,
    startZ: 0,
    endX: 2,
    endZ: 0,
    width: 3,
    startY,
    endY,
    thickness,
  });
}

function createSystem(): { system: CollisionSystem; hash: SpatialHash } {
  return { system: new CollisionSystem(), hash: new SpatialHash() };
}

describe('PHY-03: stand-up clearance considers inclined slope slabs as ceilings', () => {
  it('blocks stand-up under a sloped overhang that crosses head height', () => {
    const { system, hash } = createSystem();
    // Slab descends 2.6m -> 1.2m over the 4m run: inside the capsule footprint the underside
    // sits at ~1.36..1.64m, well under the 1.8m standing head.
    const slopes = [createSlope('sloped_soffit', 2.6, 1.2)];

    const clearance = system.hasVerticalCapsuleClearance(
      hash,
      0,
      0,
      0,
      PLAYER_RADIUS,
      STANDING_HEIGHT,
      COLLISION_LAYER.WORLD,
      slopes
    );

    expect(clearance.clear).toBe(false);
    // A slope is not a SpatialAABB, so no box blocker is reported.
    expect(clearance.blocker).toBe(null);
  });

  it('stays AABB-only when no slope set is supplied (documented fallback)', () => {
    const { system, hash } = createSystem();
    const slopes = [createSlope('sloped_soffit', 2.6, 1.2)];

    // The clearance query returns a shared scratch object, so read each result before the next call.
    const clearWithSlopes = system.hasVerticalCapsuleClearance(
      hash,
      0,
      0,
      0,
      PLAYER_RADIUS,
      STANDING_HEIGHT,
      COLLISION_LAYER.WORLD,
      slopes
    ).clear;
    const clearWithoutSlopes = system.hasVerticalCapsuleClearance(
      hash,
      0,
      0,
      0,
      PLAYER_RADIUS,
      STANDING_HEIGHT,
      COLLISION_LAYER.WORLD
    ).clear;

    expect(clearWithSlopes).toBe(false);
    expect(clearWithoutSlopes).toBe(true);
  });

  it('allows stand-up under a slope that clears the head', () => {
    const { system, hash } = createSystem();
    // Underside of the slab stays above 2.7m across the whole footprint.
    const slopes = [createSlope('high_soffit', 4.0, 2.6)];

    const clearance = system.hasVerticalCapsuleClearance(
      hash,
      0,
      0,
      0,
      PLAYER_RADIUS,
      STANDING_HEIGHT,
      COLLISION_LAYER.WORLD,
      slopes
    );

    expect(clearance.clear).toBe(true);
  });

  it('still blocks stand-up under a flat AABB ceiling (AABB path preserved)', () => {
    const { system, hash } = createSystem();
    hash.insert({
      id: 'low_duct',
      minX: -2,
      minY: 1.25,
      minZ: -2,
      maxX: 2,
      maxY: 1.95,
      maxZ: 2,
      layer: COLLISION_LAYER.WORLD,
      tag: 'building_ceiling',
    });

    const clearance = system.hasVerticalCapsuleClearance(
      hash,
      0,
      0,
      0,
      PLAYER_RADIUS,
      STANDING_HEIGHT,
      COLLISION_LAYER.WORLD,
      []
    );

    expect(clearance.clear).toBe(false);
    expect(clearance.blocker?.id).toBe('low_duct');
  });

  it('allows stand-up on a ramp deck with no overhang (no floor-slope false positive)', () => {
    const { system, hash } = createSystem();
    // 1.5m rise over a 4m run; the capsule stands on the deck, feet at the mid-span height.
    const slopes = [createSlope('walkable_ramp', 0, 1.5)];
    const deckYAtCentre = 0.75;

    const clearance = system.hasVerticalCapsuleClearance(
      hash,
      0,
      deckYAtCentre,
      0,
      PLAYER_RADIUS,
      STANDING_HEIGHT,
      COLLISION_LAYER.WORLD,
      slopes
    );

    expect(clearance.clear).toBe(true);
  });
});

/**
 * The player stand-up path is `CollisionWorld.canStandUp` -> `PhysicsWorld.canStandUp`, which owns
 * the slope registry. These cases exercise that path so the fix cannot silently regress to AABB-only.
 */
describe('PHY-03: canStandUp (player path) consults the world slope registry', () => {
  function createWorld(withSoffit: boolean): CollisionWorld {
    const world = new CollisionWorld();
    if (withSoffit) {
      // Inclined soffit descending 2.6m -> 1.2m over a 4m run (3m wide), centred on the origin:
      // the underside crosses the 1.8m standing head above a crouched player at (0, 0, 0).
      world.addSlope(
        createOrientedSlopeRegion({
          id: 'soffit',
          startX: -2,
          startZ: 0,
          endX: 2,
          endZ: 0,
          width: 3,
          startY: 2.6,
          endY: 1.2,
          thickness: 0.4,
        })
      );
    }
    return world;
  }

  it('refuses stand-up under an inclined soffit', () => {
    const world = createWorld(true);
    expect(world.canStandUp(new THREE.Vector3(0, 0, 0), 0.45, STANDING_HEIGHT, 'player')).toBe(false);
  });

  it('allows stand-up with no slope overhead (control)', () => {
    expect(createWorld(false).canStandUp(new THREE.Vector3(0, 0, 0), 0.45, STANDING_HEIGHT, 'player')).toBe(true);
    // Same registry, but the player is well clear of the soffit footprint.
    expect(createWorld(true).canStandUp(new THREE.Vector3(10, 0, 10), 0.45, STANDING_HEIGHT, 'player')).toBe(true);
  });
});
