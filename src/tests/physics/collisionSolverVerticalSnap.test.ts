import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COLLISION_LAYER, SpatialAABB, SpatialHash } from '@/src/physics/SpatialHash';
import { CollisionSystem, type CircleBoxContact2D } from '@/src/physics/solvers/CollisionSystem';
import { CollisionResponseSystem } from '@/src/physics/solvers/CollisionResponseSystem';
import { PhysicsDebugSystem } from '@/src/physics/debug/PhysicsDebugSystem';
import { createCircleBoxContact2D } from '@/src/physics/solvers/contactScratchFactories';
import type { CharacterMoveResult } from '@/src/physics/contracts/PhysicsTypes';

const RADIUS = 0.35;
const HEIGHT = 1.75;
const STEP_HEIGHT = 0.55;

function createMoveResult(): CharacterMoveResult {
  return {
    grounded: false,
    hitCeiling: false,
    hitWall: false,
    steppedUp: false,
    clampedWorldBounds: false,
    lastBlockerId: null,
    wallNormalX: 0,
    wallNormalY: 0,
    wallNormalZ: 0,
    groundNormalX: 0,
    groundNormalY: 1,
    groundNormalZ: 0,
    activeSlopeId: null,
    penetrationCorrected: 0,
  };
}

/** True when the capsule volume intersects the box volume (touching faces are not penetration). */
function capsulePenetratesBox(
  pos: THREE.Vector3,
  radius: number,
  height: number,
  box: SpatialAABB,
  collisionSystem: CollisionSystem,
  contact: CircleBoxContact2D
): boolean {
  const feetY = pos.y;
  const headY = pos.y + height;
  if (headY <= box.minY + 1e-6 || feetY >= box.maxY - 1e-6) return false;
  return collisionSystem.testCircleBox2D(pos.x, pos.z, radius, box, contact);
}

/**
 * PHY-03: a purely vertical snap (landing, step-up, ceiling push) must not end the 4-pass
 * contact solve. Before the fix only horizontal wall pushes set `anyCorrectionThisPass`, so a
 * step-up under a lintel let the solve exit with the lintel still overlapping the capsule —
 * one tick of penetration until the next resolve call.
 */
describe('PHY-03: the contact solver keeps resolving after a vertical snap', () => {
  it('resolves a lintel that the step-up pushed the capsule into, within one call', () => {
    const hash = new SpatialHash(8);
    const collisionSystem = new CollisionSystem();
    const responseSystem = new CollisionResponseSystem(collisionSystem, new PhysicsDebugSystem());

    // Inserted first so pass 0 reaches it before the step (broadphase iteration order).
    // At ground level the capsule's head (1.75m) is below the lintel underside (1.9m), so
    // pass 0 skips it; after the step-up the head reaches 2.2m and it overlaps.
    const lintel: SpatialAABB = {
      id: 'low_lintel',
      minX: -6,
      minY: 1.9,
      minZ: -1.5,
      maxX: -0.33,
      maxY: 2.6,
      maxZ: 1.5,
      layer: COLLISION_LAYER.WORLD,
      tag: 'building_door_lintel',
    };
    hash.insert(lintel);

    // 0.45m kerb the capsule is walking into, well inside the step height.
    const step: SpatialAABB = {
      id: 'kerb',
      minX: -2,
      minY: 0,
      minZ: -1.2,
      maxX: 2,
      maxY: 0.45,
      maxZ: -0.1,
      layer: COLLISION_LAYER.WORLD,
      tag: 'building_floor',
    };
    hash.insert(step);

    const pos = new THREE.Vector3(0, 0, 0);
    const vel = new THREE.Vector3(0, 0, -2);
    const result = createMoveResult();

    responseSystem.resolveCharacterCapsule(
      'test_character',
      hash,
      pos,
      vel,
      RADIUS,
      HEIGHT,
      STEP_HEIGHT,
      106,
      COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER,
      () => 0,
      result,
      []
    );

    // The step-up happened, so the scenario is the one under test.
    expect(result.steppedUp).toBe(true);
    expect(pos.y).toBeCloseTo(0.45, 5);

    const contact = createCircleBoxContact2D();
    expect(capsulePenetratesBox(pos, RADIUS, HEIGHT, step, collisionSystem, contact)).toBe(false);
    expect(capsulePenetratesBox(pos, RADIUS, HEIGHT, lintel, collisionSystem, contact)).toBe(false);
    expect(result.hitWall).toBe(true);
  });
});
