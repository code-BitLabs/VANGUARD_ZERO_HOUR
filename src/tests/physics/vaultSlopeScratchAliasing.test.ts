import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CollisionWorld, createOrientedSlopeRegion } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { CollisionSystem } from '@/src/physics/solvers/CollisionSystem';
import type { VaultProbeResult } from '@/src/physics/solvers/VaultParkourSolver';

function createVaultProbeResult(): VaultProbeResult {
  return {
    canVault: false,
    mode: 'vault_over',
    obstacleId: null,
    obstacleTopY: 0,
    entryX: 0,
    entryZ: 0,
    entryDistance: 0,
    exitX: 0,
    exitZ: 0,
    landX: 0,
    landY: 0,
    landZ: 0,
    landCrouched: false,
    thickness: 0,
    obstacleHeight: 0,
  };
}

/**
 * PHY-01: `PhysicsWorld.probeVaultObstacle` used to hand the vault solver the same
 * `_slopeQueryScratch` array that `getGroundHeightAt` refills for the landing point.
 * The landing lookup ran first (inside `computeVaultSupportY`), so the vault's swept
 * casts tested the landing point's slopes instead of the slopes along the vault arc.
 */
describe('PHY-01: vault swept casts see the slopes along the arc, not the landing point', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the arc overhang in the slope set handed to the vault solver', () => {
    const world = new CollisionWorld();

    // Low cover the player vaults over, 0.92m tall, centred on z = 0.
    world.addStaticBox({
      id: 'vault_crate',
      minX: -1.0,
      minY: 0,
      minZ: -0.54,
      maxX: 1.0,
      maxY: 0.92,
      maxZ: 0.54,
      layer: COLLISION_LAYER.COVER,
      tag: 'supply_crate',
    });

    // Ascending stair flight alongside the approach: its flank crosses the vault apex sweep.
    // It sits at z 0.95..1.75, well away from the landing point (~z -1.26), and its slope-index
    // footprint never reaches the landing point's cell, so only the vault-arc query can supply it.
    world.addSlope(
      createOrientedSlopeRegion({
        id: 'vault_arc_stair',
        surfaceId: 7,
        startX: 0.65,
        startZ: 0.95,
        endX: 0.65,
        endZ: 1.75,
        width: 0.8,
        startY: 1.2,
        endY: 1.5,
        thickness: 0.45,
      })
    );

    const spy = vi.spyOn(CollisionSystem.prototype, 'probeVaultObstacle');
    const out = createVaultProbeResult();
    world.probeVaultObstacle(new THREE.Vector3(0, 0, 1.5), 0, -1, 0.35, 1.75, out);

    expect(spy).toHaveBeenCalledTimes(1);
    const slopesArg = spy.mock.calls[0]?.[13];
    expect(slopesArg).toBeDefined();
    const slopeIds = (slopesArg ?? []).map((slope) => slope.id);
    expect(slopeIds).toContain('vault_arc_stair');

    // And the overhang must therefore reject the vault instead of letting the player clip through it.
    expect(out.canVault).toBe(false);
  });
});
