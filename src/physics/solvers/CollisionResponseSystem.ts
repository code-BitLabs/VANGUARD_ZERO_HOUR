import * as THREE from 'three';
import {
  evaluateOrientedSlopeAt,
  OrientedSlopeEvaluation,
  OrientedSlopeHorizontalBlock,
  OrientedSlopeRegion,
  resolveOrientedSlopeHorizontalBlock,
} from '@/src/physics/OrientedSlope';
import { SpatialAABB, SpatialHash, type CollisionTag } from '@/src/physics/SpatialHash';
import { CircleBoxContact2D, CollisionSystem } from './CollisionSystem';
import { PhysicsDebugSystem } from '@/src/physics/debug/PhysicsDebugSystem';
import {
  BlockedMovementVector,
  CharacterMoveResult,
  PhysicsContactPoint,
  VehicleMoveResult,
} from '@/src/physics/contracts/PhysicsTypes';
import { VehicleCollisionSolver } from './VehicleCollisionSolver';
import {
  createCircleBoxContact2D,
  createOrientedSlopeBlockScratch,
} from './contactScratchFactories';

/**
 * Handles iterative collide-and-slide character capsule resolution, horizontal-verified step climbing,
 * generalized multi-orientation slope traversal, headroom-aware underside/side-rail blocking,
 * terrain gradient enforcement, and bridge-aware vehicle OBB deflection.
 */

/** Per-call environment for the iterative contact passes. Reused; never allocated per tick. */
/** Support/ground state shared by the post-contact phases. Reused; never allocated per tick. */
interface CapsuleSupportState {
  surfaceY: number;
  slopeSupported: boolean;
  activeSlope: OrientedSlopeRegion | null;
  slabSupported: boolean;
  groundNx: number;
  groundNy: number;
  groundNz: number;
  slopeDeg: number;
}

interface CapsulePassContext {
  radius: number;
  height: number;
  stepHeight: number;
  preSlopeActive: OrientedSlopeRegion | null;
  preSlopeTopY: number;
}

export class CollisionResponseSystem {
  private readonly queryScratch: SpatialAABB[] = [];
  private readonly supportScratch: CapsuleSupportState = {
    surfaceY: 0,
    slopeSupported: false,
    activeSlope: null,
    slabSupported: false,
    groundNx: 0,
    groundNy: 1,
    groundNz: 0,
    slopeDeg: 0,
  };
  private readonly passCtx: CapsulePassContext = {
    radius: 0,
    height: 0,
    stepHeight: 0,
    preSlopeActive: null,
    preSlopeTopY: 0,
  };
  private readonly nearbySlopesScratch: OrientedSlopeRegion[] = [];
  private readonly contact2D: CircleBoxContact2D = createCircleBoxContact2D();
  private readonly slopeEvalScratch: OrientedSlopeEvaluation = {
    withinFootprint: false,
    topY: 0,
    bottomY: 0,
    u: 0,
    v: 0,
    t: 0,
    slopeDeg: 0,
    supportsFeet: false,
    hitsUndersideCeiling: false,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
  };
  private readonly slopeBlockScratch: OrientedSlopeHorizontalBlock =
    createOrientedSlopeBlockScratch();
  private readonly contactRecordScratch: Omit<PhysicsContactPoint, 'id' | 'timestampSec'> = {
    entityId: '',
    colliderId: '',
    colliderTag: 'world',
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    penetrationDepth: 0,
    impactSpeed: 0,
  };
  private readonly blockedMoveScratch: Omit<BlockedMovementVector, 'timestampSec'> = {
    entityId: '',
    originX: 0,
    originY: 0,
    originZ: 0,
    desiredDx: 0,
    desiredDz: 0,
    resolvedDx: 0,
    resolvedDz: 0,
    blockerId: '',
    normalX: 0,
    normalY: 0,
    normalZ: 0,
  };

  constructor(
    private readonly collisionSystem: CollisionSystem,
    private readonly debugSystem: PhysicsDebugSystem
  ) {
    this.vehicleSolver = new VehicleCollisionSolver(collisionSystem, debugSystem);
  }

  private readonly vehicleSolver: VehicleCollisionSolver;
  private readonly _terrainNormalScratch = { nx: 0, ny: 1, nz: 0, slopeDeg: 0 };

  private recordContact(
    entityId: string,
    colliderId: string,
    colliderTag: CollisionTag | 'world',
    pointX: number,
    pointY: number,
    pointZ: number,
    normalX: number,
    normalY: number,
    normalZ: number,
    penetrationDepth: number,
    impactSpeed: number
  ): void {
    const c = this.contactRecordScratch;
    c.entityId = entityId;
    c.colliderId = colliderId;
    c.colliderTag = colliderTag;
    c.pointX = pointX;
    c.pointY = pointY;
    c.pointZ = pointZ;
    c.normalX = normalX;
    c.normalY = normalY;
    c.normalZ = normalZ;
    c.penetrationDepth = penetrationDepth;
    c.impactSpeed = impactSpeed;
    this.debugSystem.recordContact(c);
  }

  private recordBlockedMovement(
    entityId: string,
    originX: number,
    originY: number,
    originZ: number,
    desiredDx: number,
    desiredDz: number,
    resolvedDx: number,
    resolvedDz: number,
    blockerId: string,
    normalX: number,
    normalY: number,
    normalZ: number
  ): void {
    const v = this.blockedMoveScratch;
    v.entityId = entityId;
    v.originX = originX;
    v.originY = originY;
    v.originZ = originZ;
    v.desiredDx = desiredDx;
    v.desiredDz = desiredDz;
    v.resolvedDx = resolvedDx;
    v.resolvedDz = resolvedDz;
    v.blockerId = blockerId;
    v.normalX = normalX;
    v.normalY = normalY;
    v.normalZ = normalZ;
    this.debugSystem.recordBlockedMovement(v);
  }

  /**
   * Computes terrain heightfield upward unit normal via central finite differences.
   */
  private sampleTerrainNormal(
    getTerrainHeightAt: (x: number, z: number) => number,
    x: number,
    z: number
  ): { nx: number; ny: number; nz: number; slopeDeg: number } {
    const eps = 0.35;
    const hL = getTerrainHeightAt(x - eps, z);
    const hR = getTerrainHeightAt(x + eps, z);
    const hD = getTerrainHeightAt(x, z - eps);
    const hU = getTerrainHeightAt(x, z + eps);
    const dHx = (hR - hL) / (2 * eps);
    const dHz = (hU - hD) / (2 * eps);
    const nx = -dHx;
    const ny = 1;
    const nz = -dHz;
    const invLen = 1 / Math.hypot(nx, ny, nz);
    const uny = ny * invLen;
    const slopeDeg = (Math.acos(Math.max(-1, Math.min(1, uny))) * 180) / Math.PI;
    this._terrainNormalScratch.nx = nx * invLen;
    this._terrainNormalScratch.ny = uny;
    this._terrainNormalScratch.nz = nz * invLen;
    this._terrainNormalScratch.slopeDeg = slopeDeg;
    return this._terrainNormalScratch;
  }

  /**
   * Resolves a character capsule (Player or Enemy) against static and dynamic world geometry.
   * Uses iterative collide-and-slide (up to 4 passes) with slope-first seam handoff,
   * headroom-aware underside/exterior side-rail blocking, verified step climbing,
   * overhead ceiling checks, terrain slope enforcement, and world boundary clamping.
   */
  resolveCharacterCapsule(
    entityId: string,
    spatialHash: SpatialHash,
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    radius: number,
    height: number,
    stepHeight: number,
    worldBoundLimit: number,
    layerMask: number,
    getTerrainHeightAt: (x: number, z: number) => number,
    outResult?: CharacterMoveResult,
    slopes: readonly OrientedSlopeRegion[] = [],
    maxSlopeDeg = 45
  ): boolean {
    const res: CharacterMoveResult = outResult ?? {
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

    res.grounded = false;
    res.hitCeiling = false;
    res.hitWall = false;
    res.steppedUp = false;
    res.clampedWorldBounds = false;
    res.lastBlockerId = null;
    res.wallNormalX = 0;
    res.wallNormalY = 0;
    res.wallNormalZ = 0;
    res.groundNormalX = 0;
    res.groundNormalY = 1;
    res.groundNormalZ = 0;
    res.activeSlopeId = null;
    res.penetrationCorrected = 0;

    this.clampToWorldBounds(entityId, pos, vel, worldBoundLimit, res);

    const startX = pos.x;
    const startZ = pos.z;

    const nearbySlopes = this.collectNearbySlopes(slopes, pos, radius);

    // 1.25 Slope-first pre-evaluation so ascending/descending agents cleanly hand off onto
    // stair landings and rooftop decks instead of snagging on landing AABB lips.
    let preSlopeTopY = -Infinity;
    let preSlopeActive: OrientedSlopeRegion | null = null;
    for (let i = 0; i < nearbySlopes.length; i++) {
      const s = nearbySlopes[i];
      if (s.maxSlopeDeg > maxSlopeDeg) continue;
      if (evaluateOrientedSlopeAt(s, pos.x, pos.y, pos.z, radius, height, stepHeight, this.slopeEvalScratch)) {
        if (this.slopeEvalScratch.supportsFeet && this.slopeEvalScratch.topY > preSlopeTopY) {
          preSlopeTopY = this.slopeEvalScratch.topY;
          preSlopeActive = s;
        }
      }
    }

    const localTerrainYPre = getTerrainHeightAt(pos.x, pos.z);

    this.applySlopeCeilingPrePass(
      entityId,
      nearbySlopes,
      pos,
      vel,
      res,
      radius,
      height,
      stepHeight,
      localTerrainYPre
    );

    // 2. Iterative horizontal & vertical capsule resolution (4 iterations prevent corner seam pushing)
    const maxIterations = 4;
    const passCtx = this.passCtx;
    passCtx.radius = radius;
    passCtx.height = height;
    passCtx.stepHeight = stepHeight;
    passCtx.preSlopeActive = preSlopeActive;
    passCtx.preSlopeTopY = preSlopeTopY;
    for (let iter = 0; iter < maxIterations; iter++) {
      const slopeCorrected = this.applySlopeHorizontalBlockPass(
        entityId,
        iter,
        nearbySlopes,
        pos,
        vel,
        res,
        radius,
        height,
        stepHeight
      );
      const boxCorrected = this.applyBoxCollisionPass(
        entityId,
        iter,
        spatialHash,
        layerMask,
        nearbySlopes,
        getTerrainHeightAt,
        pos,
        vel,
        res
      );
      if (!slopeCorrected && !boxCorrected) break;
    }

    this.recordWallBlock(entityId, startX, startZ, pos, vel, res);

    const localTerrainY = getTerrainHeightAt(pos.x, pos.z);
    this.applySlopeCeilingClamp(
      entityId,
      nearbySlopes,
      pos,
      vel,
      res,
      radius,
      height,
      stepHeight,
      localTerrainY
    );

    // 3. Support standing on terrain, generalized oriented slopes, and headroom-verified elevated surfaces
    const state = this.supportScratch;
    state.surfaceY = localTerrainY;
    state.slopeSupported = false;
    state.activeSlope = null;
    state.slabSupported = false;
    const terrainNormal = this.sampleTerrainNormal(getTerrainHeightAt, pos.x, pos.z);
    state.groundNx = terrainNormal.nx;
    state.groundNy = terrainNormal.ny;
    state.groundNz = terrainNormal.nz;
    state.slopeDeg = terrainNormal.slopeDeg;

    this.resolveSlopeSupport(
      nearbySlopes,
      pos,
      maxSlopeDeg,
      spatialHash,
      layerMask,
      radius,
      height,
      stepHeight,
      state
    );
    this.applySideRailPhase(
      nearbySlopes,
      startX,
      startZ,
      pos,
      vel,
      res,
      radius,
      height,
      stepHeight,
      maxSlopeDeg,
      state
    );
    this.resolveSlabSupport(spatialHash, nearbySlopes, pos, radius, height, stepHeight, layerMask, state);
    this.applySteepSlopeRejection(
      pos,
      vel,
      res,
      startX,
      startZ,
      maxSlopeDeg,
      getTerrainHeightAt,
      state
    );

    this.applyGroundingSnap(pos, vel, res, state);

    return res.grounded;
  }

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
    return this.vehicleSolver.resolveVehicleMovement(
      vehicleId,
      spatialHash,
      pos,
      yaw,
      speed,
      halfWidth,
      halfLength,
      massKg,
      dt,
      worldBoundLimit,
      selfCollider,
      getVehicleSupportHeightAt,
      slopes
    );
  }

  private clampToWorldBounds(entityId: string, pos: THREE.Vector3, vel: THREE.Vector3, worldBoundLimit: number, res: CharacterMoveResult): void {
    if (pos.x < -worldBoundLimit) {
      pos.x = -worldBoundLimit;
      if (vel.x < 0) vel.x = 0;
      res.clampedWorldBounds = true;
    } else if (pos.x > worldBoundLimit) {
      pos.x = worldBoundLimit;
      if (vel.x > 0) vel.x = 0;
      res.clampedWorldBounds = true;
    }
    if (pos.z < -worldBoundLimit) {
      pos.z = -worldBoundLimit;
      if (vel.z < 0) vel.z = 0;
      res.clampedWorldBounds = true;
    } else if (pos.z > worldBoundLimit) {
      pos.z = worldBoundLimit;
      if (vel.z > 0) vel.z = 0;
      res.clampedWorldBounds = true;
    }
    if (res.clampedWorldBounds) {
      this.debugSystem.recordWorldBoundaryClamp(entityId, pos.x, pos.y, pos.z);
    }

  }

  private collectNearbySlopes(slopes: readonly OrientedSlopeRegion[], pos: THREE.Vector3, radius: number): OrientedSlopeRegion[] {
    const nearbySlopes = this.nearbySlopesScratch;
    nearbySlopes.length = 0;
    const slopeBroadPad = radius + 2.5;
    for (let i = 0; i < slopes.length; i++) {
      const s = slopes[i];
      const reachSpan = s.halfLength + s.halfWidth + slopeBroadPad;
      if (
        Math.abs(s.centerX - pos.x) <= reachSpan &&
        Math.abs(s.centerZ - pos.z) <= reachSpan
      ) {
        nearbySlopes.push(s);
      }
    }

    return nearbySlopes;
  }

  private applySlopeCeilingPrePass(entityId: string, nearbySlopes: readonly OrientedSlopeRegion[], pos: THREE.Vector3, vel: THREE.Vector3, res: CharacterMoveResult, radius: number, height: number, stepHeight: number, localTerrainYPre: number): void {
    // 1.5 Pre-pass: Generalized OrientedSlopeRegion underside ceiling clamp when jumping under a walkable span
    // Runs BEFORE horizontal ejection so jumping straight up under a tall-enough ramp hits the ceiling cleanly
    // (hitCeiling = true, vel.y = 0) instead of being pushed sideways out from beneath the ramp.
    for (let i = 0; i < nearbySlopes.length; i++) {
      const s = nearbySlopes[i];
      if (!evaluateOrientedSlopeAt(s, pos.x, pos.y, pos.z, radius, height, stepHeight, this.slopeEvalScratch)) {
        continue;
      }
      if (this.slopeEvalScratch.hitsUndersideCeiling) {
        const ceilingY = this.slopeEvalScratch.bottomY;
        const clampedY = ceilingY - height - 0.005;
        if (clampedY >= localTerrainYPre - 0.02) {
          const pen = pos.y + height - ceilingY;
          pos.y = clampedY;
          if (vel.y > 0) vel.y = 0;
          res.hitCeiling = true;
          res.lastBlockerId = s.id;
          this.recordContact(
            entityId,
            s.id,
            'stair_ramp',
            pos.x,
            ceilingY,
            pos.z,
            -this.slopeEvalScratch.normalX,
            -this.slopeEvalScratch.normalY,
            -this.slopeEvalScratch.normalZ,
            Math.max(0.01, pen),
            Math.abs(vel.y)
          );
        }
      }
    }

  }

  private recordWallBlock(entityId: string, startX: number, startZ: number, pos: THREE.Vector3, vel: THREE.Vector3, res: CharacterMoveResult): void {
    if (res.hitWall && res.lastBlockerId) {
      this.recordBlockedMovement(
        entityId,
        startX,
        pos.y,
        startZ,
        vel.x * (1 / 60),
        vel.z * (1 / 60),
        pos.x - startX,
        pos.z - startZ,
        res.lastBlockerId,
        res.wallNormalX,
        0,
        res.wallNormalZ
      );
    }

  }

  private applySlopeCeilingClamp(entityId: string, nearbySlopes: readonly OrientedSlopeRegion[], pos: THREE.Vector3, vel: THREE.Vector3, res: CharacterMoveResult, radius: number, height: number, stepHeight: number, localTerrainY: number): void {
    for (let i = 0; i < nearbySlopes.length; i++) {
      const s = nearbySlopes[i];
      if (!evaluateOrientedSlopeAt(s, pos.x, pos.y, pos.z, radius, height, stepHeight, this.slopeEvalScratch)) {
        continue;
      }
      if (this.slopeEvalScratch.hitsUndersideCeiling) {
        const ceilingY = this.slopeEvalScratch.bottomY;
        const clampedY = ceilingY - height - 0.005;
        if (clampedY >= localTerrainY - 0.02) {
          const pen = pos.y + height - ceilingY;
          pos.y = clampedY;
          if (vel.y > 0) vel.y = 0;
          res.hitCeiling = true;
          res.lastBlockerId = s.id;
          this.recordContact(
            entityId,
            s.id,
            'stair_ramp',
            pos.x,
            ceilingY,
            pos.z,
            -this.slopeEvalScratch.normalX,
            -this.slopeEvalScratch.normalY,
            -this.slopeEvalScratch.normalZ,
            Math.max(0.01, pen),
            Math.abs(vel.y)
          );
        }
      }
    }

  }

  private applyGroundingSnap(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    res: CharacterMoveResult,
    state: CapsuleSupportState
  ): void {
    let snapStickTolerance = 0.08;
    if (state.slopeSupported && state.activeSlope && vel.y <= 0 && vel.y > -7.5) {
      const hSpeed = Math.hypot(vel.x, vel.z);
      const tanSlope = Math.tan((Math.min(55, state.activeSlope.maxSlopeDeg) * Math.PI) / 180);
      snapStickTolerance = Math.max(0.32, Math.min(0.68, hSpeed * (1 / 60) * tanSlope + 0.28));
    }

    if (pos.y <= state.surfaceY + snapStickTolerance && vel.y <= 0) {
      pos.y = state.surfaceY;
      vel.y = 0;
      res.grounded = true;
      res.groundNormalX = state.groundNx;
      res.groundNormalY = state.groundNy;
      res.groundNormalZ = state.groundNz;
      res.activeSlopeId = state.activeSlope ? state.activeSlope.id : null;
    }
  }

  private applySlopeHorizontalBlockPass(
    entityId: string,
    iter: number,
    nearbySlopes: readonly OrientedSlopeRegion[],
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    res: CharacterMoveResult,
    radius: number,
    height: number,
    stepHeight: number
  ): boolean {
    let anyCorrectionThisPass = false;
    for (let i = 0; i < nearbySlopes.length; i++) {
      const s = nearbySlopes[i];
      if (
        resolveOrientedSlopeHorizontalBlock(
          s,
          pos.x,
          pos.y,
          pos.z,
          radius,
          height,
          stepHeight,
          this.slopeBlockScratch
        )
      ) {
        pos.x += this.slopeBlockScratch.pushX;
        pos.z += this.slopeBlockScratch.pushZ;

        const nx = this.slopeBlockScratch.normalX;
        const nz = this.slopeBlockScratch.normalZ;
        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) {
          vel.x -= vn * nx;
          vel.z -= vn * nz;
        }

        res.hitWall = true;
        res.lastBlockerId = `${s.id}_${this.slopeBlockScratch.reason}`;
        res.wallNormalX = nx;
        res.wallNormalY = 0;
        res.wallNormalZ = nz;
        res.penetrationCorrected += this.slopeBlockScratch.penetration;
        anyCorrectionThisPass = true;

        if (iter === 0) {
          this.recordContact(
            entityId,
            res.lastBlockerId,
            'stair_ramp',
            pos.x - nx * radius,
            pos.y + height * 0.5,
            pos.z - nz * radius,
            nx,
            0,
            nz,
            this.slopeBlockScratch.penetration,
            Math.abs(vn)
          );
        }
      }
    }

    return anyCorrectionThisPass;
  }

  private applyBoxCollisionPass(
    entityId: string,
    iter: number,
    spatialHash: SpatialHash,
    layerMask: number,
    nearbySlopes: readonly OrientedSlopeRegion[],
    getTerrainHeightAt: (x: number, z: number) => number,
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    res: CharacterMoveResult
  ): boolean {
    const ctx = this.passCtx;
    let anyCorrectionThisPass = false;
    const candidates = spatialHash.queryAABB(
      pos.x - ctx.radius - 0.8,
      pos.z - ctx.radius - 0.8,
      pos.x + ctx.radius + 0.8,
      pos.z + ctx.radius + 0.8,
      layerMask,
      this.queryScratch
    );

    for (let i = 0; i < candidates.length; i++) {
      const box = candidates[i];
      const feetY = pos.y;
      const headY = pos.y + ctx.height;

      // First test horizontal 2D circle-vs-box/OBB intersection!
      const overlapsHoriz = this.collisionSystem.testCircleBox2D(
        pos.x,
        pos.z,
        ctx.radius,
        box,
        this.contact2D
      );
      if (!overlapsHoriz) continue;

      // Upward jump / head hitting underside of overhang, bridge, or door lintel
      if (
        vel.y > 0 &&
        headY > box.minY &&
        feetY < box.minY &&
        headY - box.minY <= Math.max(0.65, vel.y * 0.05 + 0.35)
      ) {
        const clampedY = box.minY - ctx.height - 0.005;
        const terrainFloorY = getTerrainHeightAt(pos.x, pos.z);
        if (clampedY >= terrainFloorY - 0.02) {
          pos.y = clampedY;
          vel.y = 0;
          res.hitCeiling = true;
          res.lastBlockerId = box.id;
          res.wallNormalX = 0;
          res.wallNormalY = -1;
          res.wallNormalZ = 0;
          // A vertical snap is still a correction: the solve must re-test the moved capsule.
          anyCorrectionThisPass = true;
          this.recordContact(
            entityId,
            box.id,
            box.tag ?? 'world',
            pos.x,
            box.minY,
            pos.z,
            0,
            -1,
            0,
            headY - box.minY,
            Math.abs(vel.y)
          );
          continue;
        }
      }

      // Ignore boxes completely above head or completely below feet
      if (headY <= box.minY + 0.005 || feetY >= box.maxY - 0.005) {
        continue;
      }

      // Slope-to-landing seam handoff: if agent is actively ascending an OrientedSlopeRegion
      // whose top surface meets this landing/roof slab, step seamlessly onto the slab instead of wall-rejecting.
      const effectiveFeetY = ctx.preSlopeActive ? Math.max(feetY, ctx.preSlopeTopY) : feetY;
      const topPenetration = box.maxY - effectiveFeetY;
      const rawTopPenetration = box.maxY - feetY;

      // Landing on top of a platform / roof / crate when descending onto its top surface
      const footSupportRadius = Math.max(0.14, ctx.radius * 0.48);
      const minFootPen = Math.max(0.04, ctx.radius - footSupportRadius);
      if (vel.y <= 0.05 && rawTopPenetration >= 0 && rawTopPenetration <= 0.18 && this.contact2D.penetration > minFootPen) {
        const clearance = this.collisionSystem.hasVerticalCapsuleClearance(
          spatialHash,
          pos.x,
          box.maxY,
          pos.z,
          ctx.radius * 0.9,
          ctx.height,
          layerMask,
          nearbySlopes
        );
        if (clearance.clear) {
          pos.y = box.maxY;
          if (vel.y < 0) vel.y = 0;
          res.grounded = true;
          anyCorrectionThisPass = true;
          continue;
        }
      }

      // Step-up check: ONLY when actively moving horizontally into the step (or transitioning off an active slope)
      // AND obstacle top is within stepHeight AND vertical clearance exists.
      // Prevents stationary/retreating agents cantilevered off a cliff edge from snapping back up onto the ledge!
      const allowedStep = ctx.preSlopeActive ? Math.max(ctx.stepHeight, 0.52) : ctx.stepHeight;
      const movingIntoStep =
        vel.x * this.contact2D.normalX + vel.z * this.contact2D.normalZ < -0.05;
      if (
        allowedStep > 0 &&
        vel.y <= 0.25 &&
        (ctx.preSlopeActive !== null || movingIntoStep) &&
        topPenetration > (ctx.preSlopeActive !== null ? -0.05 : 0.01) &&
        topPenetration <= allowedStep
      ) {
        const clearance = this.collisionSystem.hasVerticalCapsuleClearance(
          spatialHash,
          pos.x,
          box.maxY,
          pos.z,
          ctx.radius * 0.9,
          ctx.height,
          layerMask,
          nearbySlopes
        );
        if (clearance.clear) {
          pos.y = box.maxY;
          if (vel.y < 0) vel.y = 0;
          res.grounded = true;
          res.steppedUp = true;
          anyCorrectionThisPass = true;
          continue;
        }
      }

      // Solid wall / barrier horizontal collision response: push out + slide along tangent plane
      const pen = this.contact2D.penetration;
      if (pen > 1e-5) {
        const nx = this.contact2D.normalX;
        const nz = this.contact2D.normalZ;
        pos.x += nx * (pen + 0.0015);
        pos.z += nz * (pen + 0.0015);

        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) {
          vel.x -= vn * nx;
          vel.z -= vn * nz;
        }

        res.hitWall = true;
        res.lastBlockerId = box.id;
        res.wallNormalX = nx;
        res.wallNormalY = 0;
        res.wallNormalZ = nz;
        res.penetrationCorrected += pen;
        anyCorrectionThisPass = true;

        if (iter === 0) {
          this.recordContact(
            entityId,
            box.id,
            box.tag ?? 'world',
            this.contact2D.contactX,
            pos.y + ctx.height * 0.5,
            this.contact2D.contactZ,
            nx,
            0,
            nz,
            pen,
            Math.abs(vn)
          );
        }
      }
    }

    return anyCorrectionThisPass;
  }

  private resolveSlopeSupport(
    nearbySlopes: readonly OrientedSlopeRegion[],
    pos: THREE.Vector3,
    maxSlopeDeg: number,
    spatialHash: SpatialHash,
    layerMask: number,
    radius: number,
    height: number,
    stepHeight: number,
    state: CapsuleSupportState
  ): void {

    for (let i = 0; i < nearbySlopes.length; i++) {
      const s = nearbySlopes[i];
      if (s.maxSlopeDeg > maxSlopeDeg) continue;
      if (!evaluateOrientedSlopeAt(s, pos.x, pos.y, pos.z, radius, height, stepHeight, this.slopeEvalScratch)) {
        continue;
      }
      if (this.slopeEvalScratch.supportsFeet && this.slopeEvalScratch.topY > state.surfaceY) {
        const clearance = this.collisionSystem.hasVerticalCapsuleClearance(
          spatialHash,
          pos.x,
          this.slopeEvalScratch.topY,
          pos.z,
          radius * 0.85,
          height,
          layerMask,
          nearbySlopes
        );
        if (clearance.clear) {
          state.surfaceY = this.slopeEvalScratch.topY;
          state.slopeSupported = true;
          state.activeSlope = s;
          state.groundNx = this.slopeEvalScratch.normalX;
          state.groundNy = this.slopeEvalScratch.normalY;
          state.groundNz = this.slopeEvalScratch.normalZ;
        }
      }
    }

  }

  private applySideRailPhase(
    nearbySlopes: readonly OrientedSlopeRegion[],
    startX: number,
    startZ: number,
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    res: CharacterMoveResult,
    radius: number,
    height: number,
    stepHeight: number,
    maxSlopeDeg: number,
    state: CapsuleSupportState
  ): void {
    // 3.25 Slanted lateral side-rail containment on railed stairs/ramps so walking characters
    // cannot clip or tunnel horizontally through side rails and hover off the side of a staircase
    if (!state.activeSlope && nearbySlopes.length > 0) {
      for (let i = 0; i < nearbySlopes.length; i++) {
        const s = nearbySlopes[i];
        if (!s.hasSideRails || s.maxSlopeDeg > maxSlopeDeg) continue;
        if (evaluateOrientedSlopeAt(s, startX, pos.y, startZ, radius, height, stepHeight, this.slopeEvalScratch)) {
          if (this.slopeEvalScratch.supportsFeet && Math.abs(this.slopeEvalScratch.u) < s.halfLength - 0.16) {
            state.activeSlope = s;
            if (this.slopeEvalScratch.topY > state.surfaceY) {
              state.surfaceY = this.slopeEvalScratch.topY;
              state.slopeSupported = true;
              state.groundNx = this.slopeEvalScratch.normalX;
              state.groundNy = this.slopeEvalScratch.normalY;
              state.groundNz = this.slopeEvalScratch.normalZ;
            }
            break;
          }
        }
      }
    }
    if (state.activeSlope && state.activeSlope.hasSideRails && pos.y < state.surfaceY + 0.85) {
      const relX = pos.x - state.activeSlope.centerX;
      const relZ = pos.z - state.activeSlope.centerZ;
      const u = relX * state.activeSlope.dirX + relZ * state.activeSlope.dirZ;
      const v = -relX * state.activeSlope.dirZ + relZ * state.activeSlope.dirX;
      // Leave entry and exit ends open for seamless landing transitions
      if (Math.abs(u) < state.activeSlope.halfLength - 0.16) {
        const maxSafeV = Math.max(0.12, state.activeSlope.halfWidth - radius * 0.78 - 0.06);
        if (Math.abs(v) > maxSafeV) {
          const latNx = -state.activeSlope.dirZ;
          const latNz = state.activeSlope.dirX;
          const clampedV = Math.sign(v) * maxSafeV;
          const corr = clampedV - v;
          pos.x += latNx * corr;
          pos.z += latNz * corr;
          // Cancel outward velocity normal to rail
          const pushSign = Math.sign(corr);
          const rnx = latNx * pushSign;
          const rnz = latNz * pushSign;
          const vn = vel.x * rnx + vel.z * rnz;
          if (vn < 0) {
            vel.x -= vn * rnx;
            vel.z -= vn * rnz;
          }
          res.hitWall = true;
          res.lastBlockerId = `${state.activeSlope.id}_rail`;
          res.wallNormalX = rnx;
          res.wallNormalY = 0;
          res.wallNormalZ = rnz;
        }
      }
    }

  }

  private resolveSlabSupport(
    spatialHash: SpatialHash,
    nearbySlopes: readonly OrientedSlopeRegion[],
    pos: THREE.Vector3,
    radius: number,
    height: number,
    stepHeight: number,
    layerMask: number,
    state: CapsuleSupportState
  ): void {
    // 3.5 Elevated horizontal slab support: require foot-base overlap (radius * 0.48) rather than
    // outer shoulder scrape so capsules cantilevered off platform edges fall cleanly under gravity
    const footSupportRadius = Math.max(0.14, radius * 0.48);
    const boxStepTol = Math.max(0.28, Math.min(0.48, stepHeight));
    const supportCandidates = spatialHash.queryAABB(
      pos.x - footSupportRadius,
      pos.z - footSupportRadius,
      pos.x + footSupportRadius,
      pos.z + footSupportRadius,
      layerMask,
      this.queryScratch
    );
    for (let i = 0; i < supportCandidates.length; i++) {
      const box = supportCandidates[i];
      if (pos.y + boxStepTol >= box.maxY && box.maxY > state.surfaceY) {
        if (this.collisionSystem.testCircleBox2D(pos.x, pos.z, footSupportRadius, box, this.contact2D)) {
          const clearance = this.collisionSystem.hasVerticalCapsuleClearance(
            spatialHash,
            pos.x,
            box.maxY,
            pos.z,
            radius * 0.85,
            height,
            layerMask,
            nearbySlopes
          );
          if (clearance.clear) {
            state.surfaceY = box.maxY;
            state.slopeSupported = false;
            state.slabSupported = true;
            state.activeSlope = null;
            state.groundNx = 0;
            state.groundNy = 1;
            state.groundNz = 0;
          }
        }
      }
    }

  }

  private applySteepSlopeRejection(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    res: CharacterMoveResult,
    startX: number,
    startZ: number,
    maxSlopeDeg: number,
    getTerrainHeightAt: (x: number, z: number) => number,
    state: CapsuleSupportState
  ): void {
    // 3.75 Enforce maxSlopeDeg on steep natural terrain cliffs (when standing on bare terrain)
    if (!state.slopeSupported && !state.slabSupported && state.slopeDeg > maxSlopeDeg && pos.y <= state.surfaceY + 0.15) {
      const moveDx = pos.x - startX;
      const moveDz = pos.z - startZ;
      const horizNormalLen = Math.hypot(state.groundNx, state.groundNz);
      if (horizNormalLen > 1e-4) {
        const downX = state.groundNx / horizNormalLen;
        const downZ = state.groundNz / horizNormalLen;
        const moveDotDown = moveDx * downX + moveDz * downZ;
        if (moveDotDown < 0) {
          // Reject uphill movement component on too-steep terrain
          pos.x -= moveDotDown * downX;
          pos.z -= moveDotDown * downZ;
          const velDotDown = vel.x * downX + vel.z * downZ;
          if (velDotDown < 0) {
            vel.x -= velDotDown * downX;
            vel.z -= velDotDown * downZ;
          }
          state.surfaceY = getTerrainHeightAt(pos.x, pos.z);
          res.hitWall = true;
          res.lastBlockerId = 'terrain_steep_slope';
          res.wallNormalX = downX;
          res.wallNormalY = state.groundNy;
          res.wallNormalZ = downZ;
        }
      }
    }

  }
}
