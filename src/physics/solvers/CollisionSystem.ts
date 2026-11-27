import {
  intersectRayOrientedSlope,
  OrientedSlopeRayHit,
  OrientedSlopeRegion,
  sampleSlopeTopAt,
} from '@/src/physics/OrientedSlope';
import { COLLISION_LAYER, SpatialAABB, SpatialHash } from '@/src/physics/SpatialHash';
import {
  intersectRayBoxSlabs,
  RAY_BOX_PARALLEL_EPSILON_STRICT,
} from '@/src/physics/broadphase/rayMath';

import {
  VaultParkourSolver,
  VAULT_MIN_HEIGHT,
  VAULT_MAX_HEIGHT,
  VAULT_CAPSULE_HEIGHT,
  VAULT_MAX_OVER_SPAN,
  VAULT_MAX_DROP_HEIGHT,
  VAULT_MAX_PROBE_DISTANCE,
  VAULT_PROBE_LAYER_MASK,
  type VaultMode,
  type VaultProbeResult,
  type VaultSolverContext,
} from './VaultParkourSolver';

export {
  VAULT_MIN_HEIGHT,
  VAULT_MAX_HEIGHT,
  VAULT_CAPSULE_HEIGHT,
  VAULT_MAX_OVER_SPAN,
  VAULT_MAX_DROP_HEIGHT,
  VAULT_MAX_PROBE_DISTANCE,
  VAULT_PROBE_LAYER_MASK,
  type VaultMode,
  type VaultProbeResult,
};

import type {
  RaycastHitResult,
  CircleBoxContact2D,
} from '@/src/physics/contracts/CollisionGeometryTypes';

export type {
  RaycastHitResult,
  CircleBoxContact2D,
};

/**
 * Vertical margin used when testing a slope slab underside as a stand-up ceiling:
 * a soffit this close to the feet is the floor deck the capsule stands on, not a ceiling.
 */
const SLOPE_CEILING_PROBE_MARGIN = 0.05;

/**
 * Centralized collision-query and narrow-phase geometry system.
 * Separates collision detection from collision response and computes exact 3D surface normals.
 */
export class CollisionSystem {
  private readonly queryScratch: SpatialAABB[] = [];
  private readonly vaultParkourSolver = new VaultParkourSolver();
  /** Bound once so vault probing adds no per-call adapter allocation. */
  private readonly vaultSolverContext: VaultSolverContext = {
    testCircleBox2D: (px, pz, pr, pb, po) => this.testCircleBox2D(px, pz, pr, pb, po),
    intersectRayBox: (ox, oy, oz, dx, dy, dz, md, b, pad, po) =>
      this.intersectRayBox(ox, oy, oz, dx, dy, dz, md, b, pad, po),
    hasVerticalCapsuleClearanceFast: (sh, px, fy, pz, pr, h, lm) =>
      this.hasVerticalCapsuleClearanceFast(sh, px, fy, pz, pr, h, lm),
    sweptCast: (sh, sx, sy, sz, dx, dy, dz, md, pr, lm, po, ic, sl, gt) =>
      this.sweptCast(sh, sx, sy, sz, dx, dy, dz, md, pr, lm, po, ic, sl, gt),
    incrementRaycasts: () => {
      this.raycastsThisFrame++;
    },
  };
  private readonly vaultContact2D: CircleBoxContact2D = {
    overlaps: false,
    penetration: 0,
    normalX: 0,
    normalZ: 0,
    contactX: 0,
    contactZ: 0,
  };
  private readonly sweptScratchHit: RaycastHitResult = {
    hit: false,
    distance: 0,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    collider: null,
  };
  private readonly _clearanceContact2D: CircleBoxContact2D = {
    overlaps: false,
    penetration: 0,
    normalX: 0,
    normalZ: 0,
    contactX: 0,
    contactZ: 0,
  };
  private readonly _clearanceResultScratch: { clear: boolean; blocker: SpatialAABB | null } = {
    clear: true,
    blocker: null,
  };
  private readonly slopeRayScratch: OrientedSlopeRayHit = {
    hit: false,
    distance: 0,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
  };

  public raycastsThisFrame = 0;
  public shapeCastsThisFrame = 0;
  public narrowPhaseChecksThisFrame = 0;

  resetFrameCounters(): void {
    this.raycastsThisFrame = 0;
    this.shapeCastsThisFrame = 0;
    this.narrowPhaseChecksThisFrame = 0;
  }

  /**
   * Exact 3D slab ray-vs-AABB / ray-vs-OBB intersection that computes the true hit face normal.
   */
  intersectRayBox(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    b: SpatialAABB,
    radius: number,
    out: RaycastHitResult
  ): boolean {
    this.narrowPhaseChecksThisFrame++;

    // Handle oriented bounding box (OBB) in local space if yaw is non-zero
    if (b.yaw && Math.abs(b.yaw) > 1e-4 && b.centerX !== undefined && b.centerZ !== undefined && b.halfExtX !== undefined && b.halfExtZ !== undefined) {
      const cos = Math.cos(-b.yaw);
      const sin = Math.sin(-b.yaw);
      const relX = ox - b.centerX;
      const relZ = oz - b.centerZ;
      const lox = relX * cos - relZ * sin;
      const loz = relX * sin + relZ * cos;
      const ldx = dx * cos - dz * sin;
      const ldz = dx * sin + dz * cos;

      const localHit = intersectRayBoxSlabs(
        lox,
        oy,
        loz,
        ldx,
        dy,
        ldz,
        maxDist,
        -b.halfExtX - radius,
        b.minY - radius,
        -b.halfExtZ - radius,
        b.halfExtX + radius,
        b.maxY + radius,
        b.halfExtZ + radius,
        RAY_BOX_PARALLEL_EPSILON_STRICT,
        out
      );
      if (!localHit) return false;
      out.hit = true;

      // Rotate normal and contact point back to world space
      const wCos = Math.cos(b.yaw);
      const wSin = Math.sin(b.yaw);
      const wnx = out.normalX * wCos - out.normalZ * wSin;
      const wnz = out.normalX * wSin + out.normalZ * wCos;
      out.normalX = wnx;
      out.normalZ = wnz;
      out.pointX = ox + dx * out.distance;
      out.pointY = oy + dy * out.distance;
      out.pointZ = oz + dz * out.distance;
      out.collider = b;
      return true;
    }

    const hit = intersectRayBoxSlabs(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      maxDist,
      b.minX - radius,
      b.minY - radius,
      b.minZ - radius,
      b.maxX + radius,
      b.maxY + radius,
      b.maxZ + radius,
      RAY_BOX_PARALLEL_EPSILON_STRICT,
      out
    );
    if (!hit) return false;
    out.hit = true;
    out.pointX = ox + dx * out.distance;
    out.pointY = oy + dy * out.distance;
    out.pointZ = oz + dz * out.distance;
    out.collider = b;
    return true;
  }

  /**
   * Swept ray or sphere cast against SpatialHash AABBs/OBBs, OrientedSlopeRegions,
   * and the true terrain heightfield (no hardcoded flat y=0 plane when terrainHeightFn is provided).
   */
  sweptCast(
    spatialHash: SpatialHash,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    radius: number,
    layerMask: number,
    outHit: RaycastHitResult,
    ignoreColliderId?: string | null,
    slopes?: readonly OrientedSlopeRegion[],
    getTerrainHeightAt?: (x: number, z: number) => number
  ): boolean {
    if (radius > 0) {
      this.shapeCastsThisFrame++;
    } else {
      this.raycastsThisFrame++;
    }

    // PHY-02 hardening: a non-finite origin/direction/budget makes every slab comparison false and
    // turns the terrain march into an unbounded loop (`t <= Infinity`). Report a defined miss rather
    // than a phantom contact; the non-finite value is still an upstream bug, not an accepted input.
    if (
      !Number.isFinite(ox) ||
      !Number.isFinite(oy) ||
      !Number.isFinite(oz) ||
      !Number.isFinite(dx) ||
      !Number.isFinite(dy) ||
      !Number.isFinite(dz) ||
      !Number.isFinite(maxDist) ||
      !Number.isFinite(radius)
    ) {
      outHit.hit = false;
      outHit.distance = Number.isFinite(maxDist) ? maxDist : 0;
      outHit.collider = null;
      return false;
    }

    outHit.hit = false;
    outHit.distance = maxDist;
    outHit.collider = null;

    const endX = ox + dx * maxDist;
    const endZ = oz + dz * maxDist;
    const minX = Math.min(ox, endX) - radius - 0.5;
    const maxX = Math.max(ox, endX) + radius + 0.5;
    const minZ = Math.min(oz, endZ) - radius - 0.5;
    const maxZ = Math.max(oz, endZ) + radius + 0.5;

    const candidates = spatialHash.queryAABB(minX, minZ, maxX, maxZ, layerMask, this.queryScratch);
    const scratchHit = this.sweptScratchHit;

    for (let i = 0; i < candidates.length; i++) {
      const box = candidates[i];
      if (ignoreColliderId && box.id === ignoreColliderId) continue;

      if (this.intersectRayBox(ox, oy, oz, dx, dy, dz, outHit.distance, box, radius, scratchHit)) {
        if (scratchHit.distance < outHit.distance) {
          outHit.hit = true;
          outHit.distance = scratchHit.distance;
          outHit.pointX = scratchHit.pointX;
          outHit.pointY = scratchHit.pointY;
          outHit.pointZ = scratchHit.pointZ;
          outHit.normalX = scratchHit.normalX;
          outHit.normalY = scratchHit.normalY;
          outHit.normalZ = scratchHit.normalZ;
          outHit.collider = box;
        }
      }
    }

    // Test OrientedSlopeRegions (stairs & ramps) when WORLD layer is included
    if (slopes && slopes.length > 0 && (layerMask & COLLISION_LAYER.WORLD) !== 0) {
      for (let i = 0; i < slopes.length; i++) {
        const slope = slopes[i];
        if (ignoreColliderId && slope.id === ignoreColliderId) continue;
        // Quick 2D bounding rejection
        const pad = slope.halfLength + slope.halfWidth + radius + 0.5;
        if (
          slope.centerX + pad < minX ||
          slope.centerX - pad > maxX ||
          slope.centerZ + pad < minZ ||
          slope.centerZ - pad > maxZ
        ) {
          continue;
        }
        this.narrowPhaseChecksThisFrame++;
        if (
          intersectRayOrientedSlope(
            ox,
            oy,
            oz,
            dx,
            dy,
            dz,
            outHit.distance,
            slope,
            radius,
            this.slopeRayScratch
          )
        ) {
          if (this.slopeRayScratch.distance < outHit.distance) {
            outHit.hit = true;
            outHit.distance = this.slopeRayScratch.distance;
            outHit.pointX = this.slopeRayScratch.pointX;
            outHit.pointY = this.slopeRayScratch.pointY;
            outHit.pointZ = this.slopeRayScratch.pointZ;
            outHit.normalX = this.slopeRayScratch.normalX;
            outHit.normalY = this.slopeRayScratch.normalY;
            outHit.normalZ = this.slopeRayScratch.normalZ;
            outHit.collider = null;
          }
        }
      }
    }

    // Test terrain heightfield (or fallback flat plane only if no heightfield callback supplied)
    if ((layerMask & COLLISION_LAYER.WORLD) !== 0) {
      if (getTerrainHeightAt) {
        const tLimit = outHit.distance;
        const endY = oy + dy * tLimit;
        const minRayClearY = Math.min(oy, endY) - radius;
        // Max terrain height within 320x320 playfield & perimeter ridges is < 18m; skip march cleanly for high rays
        const maxTerrainEnvelopeY = 18.0;
        if (tLimit > 1e-4 && minRayClearY <= maxTerrainEnvelopeY) {
          const baseStep = tLimit <= 6 ? 0.25 : 0.6;
          let prevT = 0;
          let prevClear = oy - radius - getTerrainHeightAt(ox, oz);
          // Only report immediate terrain hit at origin if moving downward into ground
          if (prevClear <= 0 && dy < -1e-4) {
            const eps = 0.3;
            const dHx = (getTerrainHeightAt(ox + eps, oz) - getTerrainHeightAt(ox - eps, oz)) / (2 * eps);
            const dHz = (getTerrainHeightAt(ox, oz + eps) - getTerrainHeightAt(ox, oz - eps)) / (2 * eps);
            const invN = 1 / Math.hypot(-dHx, 1, -dHz);
            outHit.hit = true;
            outHit.distance = 0;
            outHit.pointX = ox;
            outHit.pointY = oy;
            outHit.pointZ = oz;
            outHit.normalX = -dHx * invN;
            outHit.normalY = invN;
            outHit.normalZ = -dHz * invN;
            outHit.collider = null;
          } else {
            let t = baseStep;
            while (t <= tLimit + baseStep) {
              const sampleT = t > tLimit ? tLimit : t;
              const sx = ox + dx * sampleT;
              const sy = oy + dy * sampleT;
              const sz = oz + dz * sampleT;
              const clear = sy - radius - getTerrainHeightAt(sx, sz);
              if (clear <= 0 && prevClear > 0) {
                // Binary search refinement (5 iterations -> ~0.015m-0.05m accuracy)
                let lo = prevT;
                let hi = sampleT;
                for (let b = 0; b < 5; b++) {
                  const mid = (lo + hi) * 0.5;
                  const mx = ox + dx * mid;
                  const my = oy + dy * mid;
                  const mz = oz + dz * mid;
                  if (my - radius - getTerrainHeightAt(mx, mz) > 0) {
                    lo = mid;
                  } else {
                    hi = mid;
                  }
                }
                const hitT = hi;
                const hx = ox + dx * hitT;
                const hy = oy + dy * hitT;
                const hz = oz + dz * hitT;
                const eps = 0.3;
                const dHx = (getTerrainHeightAt(hx + eps, hz) - getTerrainHeightAt(hx - eps, hz)) / (2 * eps);
                const dHz = (getTerrainHeightAt(hx, hz + eps) - getTerrainHeightAt(hx, hz - eps)) / (2 * eps);
                const invN = 1 / Math.hypot(-dHx, 1, -dHz);
                outHit.hit = true;
                outHit.distance = hitT;
                outHit.pointX = hx;
                outHit.pointY = hy;
                outHit.pointZ = hz;
                outHit.normalX = -dHx * invN;
                outHit.normalY = invN;
                outHit.normalZ = -dHz * invN;
                outHit.collider = null;
                break;
              }
              prevT = sampleT;
              prevClear = clear;
              if (sampleT >= tLimit) break;
              t = sampleT + (sampleT >= 12 ? 1.6 : baseStep);
            }
          }
        }
      } else if (dy < -1e-5) {
        const tGround = (radius - oy) / dy;
        if (tGround >= 0 && tGround < outHit.distance) {
          outHit.hit = true;
          outHit.distance = tGround;
          outHit.pointX = ox + dx * tGround;
          outHit.pointY = radius;
          outHit.pointZ = oz + dz * tGround;
          outHit.normalX = 0;
          outHit.normalY = 1;
          outHit.normalZ = 0;
          outHit.collider = null;
        }
      }
    }

    return outHit.hit;
  }

  /**
   * 2D horizontal circle vs AABB / OBB overlap test.
   * Returns exact penetration depth and outward push normal in world XZ plane.
   */
  testCircleBox2D(
    cx: number,
    cz: number,
    radius: number,
    box: SpatialAABB,
    out: CircleBoxContact2D
  ): boolean {
    this.narrowPhaseChecksThisFrame++;
    out.overlaps = false;

    if (
      box.yaw &&
      Math.abs(box.yaw) > 1e-4 &&
      box.centerX !== undefined &&
      box.centerZ !== undefined &&
      box.halfExtX !== undefined &&
      box.halfExtZ !== undefined
    ) {
      const cos = Math.cos(-box.yaw);
      const sin = Math.sin(-box.yaw);
      const relX = cx - box.centerX;
      const relZ = cz - box.centerZ;
      const lx = relX * cos - relZ * sin;
      const lz = relX * sin + relZ * cos;

      const hitLocal = this.testCircleAxisAligned2D(
        lx,
        lz,
        radius,
        -box.halfExtX,
        -box.halfExtZ,
        box.halfExtX,
        box.halfExtZ,
        out
      );
      if (!hitLocal) return false;

      const wCos = Math.cos(box.yaw);
      const wSin = Math.sin(box.yaw);
      const wnx = out.normalX * wCos - out.normalZ * wSin;
      const wnz = out.normalX * wSin + out.normalZ * wCos;
      const wcx = box.centerX + out.contactX * wCos - out.contactZ * wSin;
      const wcz = box.centerZ + out.contactX * wSin + out.contactZ * wCos;
      out.normalX = wnx;
      out.normalZ = wnz;
      out.contactX = wcx;
      out.contactZ = wcz;
      return true;
    }

    return this.testCircleAxisAligned2D(cx, cz, radius, box.minX, box.minZ, box.maxX, box.maxZ, out);
  }

  private testCircleAxisAligned2D(
    cx: number,
    cz: number,
    radius: number,
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    out: CircleBoxContact2D
  ): boolean {
    const closestX = Math.max(minX, Math.min(cx, maxX));
    const closestZ = Math.max(minZ, Math.min(cz, maxZ));
    const dx = cx - closestX;
    const dz = cz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq >= radius * radius) {
      return false;
    }

    out.overlaps = true;
    const dist = Math.sqrt(distSq);
    if (dist > 1e-5) {
      out.penetration = radius - dist;
      out.normalX = dx / dist;
      out.normalZ = dz / dist;
      out.contactX = closestX;
      out.contactZ = closestZ;
    } else {
      // Circle center is inside the box: push out along the shallowest face axis
      const dLeft = cx - minX;
      const dRight = maxX - cx;
      const dBack = cz - minZ;
      const dFront = maxZ - cz;
      const minEdge = Math.min(dLeft, dRight, dBack, dFront);
      if (minEdge === dLeft) {
        out.normalX = -1;
        out.normalZ = 0;
        out.penetration = dLeft + radius;
        out.contactX = minX;
        out.contactZ = cz;
      } else if (minEdge === dRight) {
        out.normalX = 1;
        out.normalZ = 0;
        out.penetration = dRight + radius;
        out.contactX = maxX;
        out.contactZ = cz;
      } else if (minEdge === dBack) {
        out.normalX = 0;
        out.normalZ = -1;
        out.penetration = dBack + radius;
        out.contactX = cx;
        out.contactZ = minZ;
      } else {
        out.normalX = 0;
        out.normalZ = 1;
        out.penetration = dFront + radius;
        out.contactX = cx;
        out.contactZ = maxZ;
      }
    }
    return true;
  }

  /**
   * Checks whether a vertical capsule volume at (x, feetY..feetY+targetHeight, z) is free of solid obstacles.
   * Used to prevent standing up from crouch/slide under low ceilings, overhangs, or door lintels,
   * and to verify step-up destination clearance.
   *
   * `slopes` is optional and appended so existing AABB-only call order stays valid: when supplied,
   * inclined slope slabs count as potential ceilings too (ramp undersides, stair soffits).
   */
  hasVerticalCapsuleClearance(
    spatialHash: SpatialHash,
    x: number,
    feetY: number,
    z: number,
    radius: number,
    targetHeight: number,
    layerMask: number,
    slopes: readonly OrientedSlopeRegion[] = []
  ): { clear: boolean; blocker: SpatialAABB | null } {
    this.shapeCastsThisFrame++;
    const checkRadius = Math.max(0.1, radius - 0.03);
    const candidates = spatialHash.queryAABB(
      x - checkRadius - 0.2,
      z - checkRadius - 0.2,
      x + checkRadius + 0.2,
      z + checkRadius + 0.2,
      layerMask,
      this.queryScratch
    );

    const headY = feetY + targetHeight;
    const minCheckY = feetY + 0.15;
    const contact2D = this._clearanceContact2D;
    const out = this._clearanceResultScratch;

    for (let i = 0; i < candidates.length; i++) {
      const box = candidates[i];
      if (headY <= box.minY + 0.01 || minCheckY >= box.maxY - 0.01) continue;
      if (this.testCircleBox2D(x, z, checkRadius, box, contact2D)) {
        out.clear = false;
        out.blocker = box;
        return out;
      }
    }
    if (
      slopes.length > 0 &&
      this.slopeSlabBlocksCapsule(slopes, x, feetY, z, checkRadius, headY)
    ) {
      // A slope region is not a SpatialAABB, so there is no box blocker to report.
      out.clear = false;
      out.blocker = null;
      return out;
    }
    out.clear = true;
    out.blocker = null;
    return out;
  }

  /**
   * True when an inclined slope slab crosses the capsule's head band from below, i.e. the capsule
   * would enter the slab while standing up. The capsule footprint is sampled at its centre and
   * four radius extremes along the slope basis; the lowest deck height across those samples is the
   * tightest soffit overhead. A deck at or below the feet is the floor the capsule stands on and is
   * deliberately not treated as a ceiling.
   */
  private slopeSlabBlocksCapsule(
    slopes: readonly OrientedSlopeRegion[],
    x: number,
    feetY: number,
    z: number,
    radius: number,
    headY: number
  ): boolean {
    for (let i = 0; i < slopes.length; i++) {
      const slope = slopes[i];
      // Offsets along the slope run (direction of height change) and its lateral axis.
      const alongX = slope.dirX * radius;
      const alongZ = slope.dirZ * radius;
      const latX = -slope.dirZ * radius;
      const latZ = slope.dirX * radius;

      let minTopY = Infinity;
      const centreTopY = sampleSlopeTopAt(slope, x, z);
      if (centreTopY !== null && centreTopY < minTopY) minTopY = centreTopY;
      const downhillTopY = sampleSlopeTopAt(slope, x - alongX, z - alongZ);
      if (downhillTopY !== null && downhillTopY < minTopY) minTopY = downhillTopY;
      const uphillTopY = sampleSlopeTopAt(slope, x + alongX, z + alongZ);
      if (uphillTopY !== null && uphillTopY < minTopY) minTopY = uphillTopY;
      const latLeftTopY = sampleSlopeTopAt(slope, x + latX, z + latZ);
      if (latLeftTopY !== null && latLeftTopY < minTopY) minTopY = latLeftTopY;
      const latRightTopY = sampleSlopeTopAt(slope, x - latX, z - latZ);
      if (latRightTopY !== null && latRightTopY < minTopY) minTopY = latRightTopY;

      if (minTopY === Infinity) continue;

      const undersideY = minTopY - slope.thickness;
      // Feet at or above the soffit: this is the deck underfoot, not an overhead barrier.
      if (undersideY <= feetY + SLOPE_CEILING_PROBE_MARGIN) continue;
      // Head clears the soffit.
      if (undersideY >= headY - SLOPE_CEILING_PROBE_MARGIN) continue;
      return true;
    }
    return false;
  }

  public hasVerticalCapsuleClearanceFast(
    spatialHash: SpatialHash,
    x: number,
    feetY: number,
    z: number,
    radius: number,
    targetHeight: number,
    layerMask: number
  ): boolean {
    this.shapeCastsThisFrame++;
    const checkRadius = Math.max(0.1, radius - 0.03);
    const candidates = spatialHash.queryAABB(
      x - checkRadius - 0.2,
      z - checkRadius - 0.2,
      x + checkRadius + 0.2,
      z + checkRadius + 0.2,
      layerMask,
      this.queryScratch
    );

    const headY = feetY + targetHeight;
    const minCheckY = feetY + 0.15;

    for (let i = 0; i < candidates.length; i++) {
      const box = candidates[i];
      if (headY <= box.minY + 0.01 || minCheckY >= box.maxY - 0.01) continue;
      if (this.testCircleBox2D(x, z, checkRadius, box, this.vaultContact2D)) {
        return false;
      }
    }
    return true;
  }

  probeVaultObstacle(
    spatialHash: SpatialHash,
    x: number,
    feetY: number,
    z: number,
    dirX: number,
    dirZ: number,
    radius: number,
    standingHeight: number,
    worldBoundLimit: number,
    getGroundHeightAt: (x: number, z: number, referenceFeetY?: number) => number,
    out: VaultProbeResult,
    maxReach = VAULT_MAX_PROBE_DISTANCE,
    layerMask = VAULT_PROBE_LAYER_MASK,
    slopes?: readonly OrientedSlopeRegion[],
    getTerrainHeightAt?: (x: number, z: number) => number
  ): boolean {
    return this.vaultParkourSolver.probeVaultObstacle(
      this.vaultSolverContext,
      spatialHash,
      x,
      feetY,
      z,
      dirX,
      dirZ,
      radius,
      standingHeight,
      worldBoundLimit,
      getGroundHeightAt,
      out,
      maxReach,
      layerMask,
      slopes,
      getTerrainHeightAt
    );
  }
}
