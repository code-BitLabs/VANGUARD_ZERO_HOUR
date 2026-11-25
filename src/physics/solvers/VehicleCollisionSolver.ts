import * as THREE from 'three';
import { COLLISION_LAYER, SpatialAABB, SpatialHash } from '@/src/physics/SpatialHash';
import type { OrientedSlopeRegion, OrientedSlopeHorizontalBlock } from '@/src/physics/OrientedSlope';
import { resolveOrientedSlopeHorizontalBlock } from '@/src/physics/OrientedSlope';
import type { CircleBoxContact2D, CollisionSystem } from './CollisionSystem';
import type { PhysicsDebugSystem } from '@/src/physics/debug/PhysicsDebugSystem';
import type { VehicleMoveResult } from '@/src/physics/contracts/PhysicsTypes';

/**
 * Ground-vehicle collision response: multi-disc OBB approximation, world-bound clamping,
 * slope/underside blocking, impulse deflection, scrape retention, yaw kick and hull damage.
 *
 * Owns its own scratch state so it never aliases the character capsule solver's buffers.
 */
export class VehicleCollisionSolver {
  private readonly queryScratch: SpatialAABB[] = [];
  private readonly nearbySlopesScratch: OrientedSlopeRegion[] = [];
  private readonly contact2D: CircleBoxContact2D = {
    overlaps: false,
    penetration: 0,
    normalX: 0,
    normalZ: 0,
    contactX: 0,
    contactZ: 0,
  };
  private readonly slopeBlockScratch: OrientedSlopeHorizontalBlock = {
    blocked: false,
    pushX: 0,
    pushZ: 0,
    normalX: 0,
    normalZ: 0,
    penetration: 0,
    reason: 'exterior_side',
  };
  private readonly vehicleMoveResultScratch: VehicleMoveResult = {
    collidedBuilding: false,
    collidedBarrier: false,
    collidedVehicleId: null,
    clampedWorldBounds: false,
    impactSpeed: 0,
    hullDamageApplied: 0,
    normalX: 0,
    normalY: 0,
    normalZ: 0,
    blockerId: null,
    blockerCollider: null,
  };
  private readonly vehicleMoveReturnScratch: {
    newYaw: number;
    newSpeed: number;
    result: VehicleMoveResult;
  } = {
    newYaw: 0,
    newSpeed: 0,
    result: this.vehicleMoveResultScratch,
  };

  constructor(
    private readonly collisionSystem: CollisionSystem,
    private readonly debugSystem: PhysicsDebugSystem
  ) {}

  /**
   * Resolves ground vehicle movement against buildings, barriers, low stair undersides,
   * world boundaries, and other vehicles, with bridge-aware ground support so vehicles
   * traverse bridges cleanly and never snap onto overhead staircases.
   */
  resolveVehicleMovement(
    vehicleId: string,
    spatialHash: SpatialHash,
    pos: THREE.Vector3,
    yaw: number,
    speed: number,
    halfWidth: number,
    halfLength: number,
    massKg: number,
    dt: number,
    worldBoundLimit: number,
    selfCollider: SpatialAABB,
    getVehicleSupportHeightAt: (x: number, refY: number, z: number) => number,
    slopes: readonly OrientedSlopeRegion[] = []
  ): { newYaw: number; newSpeed: number; result: VehicleMoveResult } {
    const result = this.vehicleMoveResultScratch;
    result.collidedBuilding = false;
    result.collidedBarrier = false;
    result.collidedVehicleId = null;
    result.clampedWorldBounds = false;
    result.impactSpeed = 0;
    result.hullDamageApplied = 0;
    result.normalX = 0;
    result.normalY = 0;
    result.normalZ = 0;
    result.blockerId = null;
    result.blockerCollider = null;

    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    let vx = fwdX * speed;
    let vz = fwdZ * speed;

    // Advance candidate position
    pos.x += vx * dt;
    pos.z += vz * dt;

    // 1. World boundary enforcement
    if (pos.x < -worldBoundLimit) {
      pos.x = -worldBoundLimit;
      vx = Math.max(0, vx);
      result.clampedWorldBounds = true;
    } else if (pos.x > worldBoundLimit) {
      pos.x = worldBoundLimit;
      vx = Math.min(0, vx);
      result.clampedWorldBounds = true;
    }
    if (pos.z < -worldBoundLimit) {
      pos.z = -worldBoundLimit;
      vz = Math.max(0, vz);
      result.clampedWorldBounds = true;
    } else if (pos.z > worldBoundLimit) {
      pos.z = worldBoundLimit;
      vz = Math.min(0, vz);
      result.clampedWorldBounds = true;
    }
    if (result.clampedWorldBounds) {
      speed *= 0.45;
      this.debugSystem.recordWorldBoundaryClamp(vehicleId, pos.x, pos.y, pos.z);
    }

    // 2. Multi-disc OBB approximation (front axle disc, center hull disc, rear axle disc)
    const discRadius = halfWidth * 0.96;
    const axleOffset = Math.max(0.4, halfLength - discRadius * 0.85);

    const queryMask =
      COLLISION_LAYER.WORLD |
      COLLISION_LAYER.COVER |
      COLLISION_LAYER.DESTRUCTIBLE |
      COLLISION_LAYER.WINDOW_SILL |
      COLLISION_LAYER.VEHICLE;

    let newYaw = yaw;
    let newSpeed = speed;
    const vehicleHeight = 2.35;

    const vehSlopes = this.nearbySlopesScratch;
    vehSlopes.length = 0;
    const vehSlopePad = halfLength + discRadius + 2.5;
    for (let sIdx = 0; sIdx < slopes.length; sIdx++) {
      const s = slopes[sIdx];
      const reach = s.halfLength + s.halfWidth + vehSlopePad;
      if (Math.abs(s.centerX - pos.x) <= reach && Math.abs(s.centerZ - pos.z) <= reach) {
        vehSlopes.push(s);
      }
    }

    for (let iter = 0; iter < 3; iter++) {
      const boundR = halfLength + 1.5;
      const candidates = spatialHash.queryAABB(
        pos.x - boundR,
        pos.z - boundR,
        pos.x + boundR,
        pos.z + boundR,
        queryMask,
        this.queryScratch
      );

      let hadCollision = false;

      for (let dIdx = 0; dIdx < 3; dIdx++) {
        const dOff = dIdx === 0 ? axleOffset : dIdx === 1 ? 0 : -axleOffset;
        const curFwdX = -Math.sin(newYaw);
        const curFwdZ = -Math.cos(newYaw);
        const discX = pos.x + curFwdX * dOff;
        const discZ = pos.z + curFwdZ * dOff;

        // 2a. Block vehicles from driving through low stair/ramp flanks or low undersides
        for (let sIdx = 0; sIdx < vehSlopes.length; sIdx++) {
          const s = vehSlopes[sIdx];
          if (
            resolveOrientedSlopeHorizontalBlock(
              s,
              discX,
              pos.y,
              discZ,
              discRadius,
              vehicleHeight,
              0.35,
              this.slopeBlockScratch
            )
          ) {
            const nx = this.slopeBlockScratch.normalX;
            const nz = this.slopeBlockScratch.normalZ;
            const pen = this.slopeBlockScratch.penetration;
            pos.x += nx * (pen + 0.004);
            pos.z += nz * (pen + 0.004);
            const vn = vx * nx + vz * nz;
            if (vn < 0) {
              vx -= 1.06 * vn * nx;
              vz -= 1.06 * vn * nz;
              vx *= 0.65;
              vz *= 0.65;
              newSpeed = vx * curFwdX + vz * curFwdZ;
            }
            result.collidedBuilding = true;
            if (Math.abs(vn) > result.impactSpeed) {
              result.impactSpeed = Math.abs(vn);
              result.normalX = nx;
              result.normalY = 0;
              result.normalZ = nz;
              result.blockerId = `${s.id}_${this.slopeBlockScratch.reason}`;
            }
            hadCollision = true;
          }
        }

        // 2b. Static & dynamic AABBs
        for (let i = 0; i < candidates.length; i++) {
          const box = candidates[i];
          if (box.id === selfCollider.id) continue;
          // Ignore overhead decks/lintels above vehicle roof and walkable bridge/road slabs beneath tires
          if (box.minY >= pos.y + vehicleHeight || box.maxY <= pos.y + 0.45) continue;

          if (!this.collisionSystem.testCircleBox2D(discX, discZ, discRadius, box, this.contact2D)) {
            continue;
          }

          const pen = this.contact2D.penetration;
          if (pen <= 1e-5) continue;

          const nx = this.contact2D.normalX;
          const nz = this.contact2D.normalZ;

          pos.x += nx * (pen + 0.004);
          pos.z += nz * (pen + 0.004);

          const vn = vx * nx + vz * nz;
          const impactMag = Math.abs(vn);

          if (impactMag > result.impactSpeed) {
            result.impactSpeed = impactMag;
            result.normalX = nx;
            result.normalY = 0;
            result.normalZ = nz;
            result.blockerId = box.id;
            result.blockerCollider = box;
          }

          if ((box.layer & COLLISION_LAYER.WORLD) !== 0 || (box.layer & COLLISION_LAYER.WINDOW_SILL) !== 0) {
            result.collidedBuilding = true;
          } else if ((box.layer & (COLLISION_LAYER.COVER | COLLISION_LAYER.DESTRUCTIBLE)) !== 0) {
            result.collidedBarrier = true;
          } else if ((box.layer & COLLISION_LAYER.VEHICLE) !== 0) {
            result.collidedVehicleId = box.entityId ?? box.id;
          }

          if (vn < 0) {
            const restitution = 0.06;
            vx -= (1 + restitution) * vn * nx;
            vz -= (1 + restitution) * vn * nz;
            const headOnRatio = Math.min(1, impactMag / Math.max(1, Math.abs(newSpeed)));
            const scrapeRetention = Math.max(0.18, 1 - headOnRatio * 0.72);
            vx *= scrapeRetention;
            vz *= scrapeRetention;

            if (dOff !== 0 && headOnRatio < 0.82 && Math.abs(newSpeed) > 2.5) {
              const cross = curFwdX * nz - curFwdZ * nx;
              newYaw += Math.sign(cross) * Math.min(0.08, impactMag * 0.008);
            }
          }

          const nextFwdX = -Math.sin(newYaw);
          const nextFwdZ = -Math.cos(newYaw);
          newSpeed = vx * nextFwdX + vz * nextFwdZ;

          if (impactMag > 7.5 && iter === 0) {
            const massFactor = massKg / 1800;
            const dmg = (impactMag - 7.0) * 3.8 * massFactor;
            result.hullDamageApplied = Math.max(result.hullDamageApplied, dmg);
          }

          if (iter === 0) {
            this.debugSystem.recordVehicleImpact(
              vehicleId,
              box.id,
              box.tag ?? 'world',
              this.contact2D.contactX,
              pos.y + 1.0,
              this.contact2D.contactZ,
              nx,
              0,
              nz,
              pen,
              impactMag
            );
          }

          hadCollision = true;
        }
      }

      if (!hadCollision) break;
    }

    // Bridge-aware, overhead-stair-safe vehicle ground support
    pos.y = getVehicleSupportHeightAt(pos.x, pos.y, pos.z);
    this.vehicleMoveReturnScratch.newYaw = newYaw;
    this.vehicleMoveReturnScratch.newSpeed = newSpeed;
    this.vehicleMoveReturnScratch.result = result;
    return this.vehicleMoveReturnScratch;
  }
}
