import * as THREE from 'three';
import { PhysicsWorld } from '@/src/physics/PhysicsWorld';
import { PHYSICS_MASKS } from '@/src/physics/contracts/PhysicsLayers';
import {
  VAULT_MAX_PROBE_DISTANCE,
  VAULT_PROBE_LAYER_MASK,
  VaultProbeResult,
} from '@/src/physics/solvers/CollisionSystem';
import {
  CharacterMoveResult,
  PhysicsBodyInspectorRow,
  PhysicsWorldDiagnosticsSnapshot,
  TraversalIntegrityFlag,
  VehicleMoveResult,
} from '@/src/physics/contracts/PhysicsTypes';
import type { IColliderRegistry } from '@/src/physics/contracts/IColliderRegistry';
import {
  createOrientedSlopeRegion,
  OrientedSlopeRegion,
} from '@/src/physics/OrientedSlope';
import {
  createLadderVolume,
  LadderMountCandidate,
  LadderVolume,
} from '@/src/physics/LadderVolume';
import {
  COLLISION_LAYER,
  SpatialAABB,
  type SpatialBroadphasePort,
} from './SpatialHash';

export { createOrientedSlopeRegion, createLadderVolume };
export type { OrientedSlopeRegion, LadderVolume, LadderMountCandidate };

export interface RayHit {
  hit: boolean;
  distance: number;
  pointX: number;
  pointY: number;
  pointZ: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  collider: SpatialAABB | null;
}

export type SlopeRegion = OrientedSlopeRegion;

/**
 * Authoritative CollisionWorld facade backed by the unified PhysicsWorld.
 * Preserves full compatibility with all gameplay systems while routing every movement,
 * capsule, vehicle, ceiling, and swept-ray query through PhysicsWorld.
 */
export interface VehicleMovementResolution {
  newYaw: number;
  newSpeed: number;
  hitObstacle: boolean;
  impactSpeed: number;
  hullDamageApplied: number;
  lastBlockerId: string | null;
  blockerCollider: SpatialAABB | null;
  clampedBoundary: boolean;
  result: VehicleMoveResult;
}

export class CollisionWorld implements IColliderRegistry {
  private readonly _physicsWorld = new PhysicsWorld();
  private readonly _vehicleResolutionScratch: VehicleMovementResolution = {
    newYaw: 0,
    newSpeed: 0,
    hitObstacle: false,
    impactSpeed: 0,
    hullDamageApplied: 0,
    lastBlockerId: null,
    blockerCollider: null,
    clampedBoundary: false,
    result: {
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
    },
  };
  private readonly _vehicleMoveFacadeScratch: SpatialAABB = {
    id: '',
    minX: 0,
    minY: 0,
    minZ: 0,
    maxX: 0,
    maxY: 0,
    maxZ: 0,
    layer: COLLISION_LAYER.VEHICLE,
  };

  public get physicsWorld(): PhysicsWorld {
    return this._physicsWorld;
  }

  public get broadphase(): SpatialBroadphasePort {
    return this._physicsWorld.broadphase;
  }

  registerStaticCollider(box: SpatialAABB): void {
    this._physicsWorld.registerStaticCollider(box);
  }

  updateCollider(box: SpatialAABB): void {
    this._physicsWorld.updateCollider(box);
  }

  removeCollider(boxOrId: SpatialAABB | string): boolean {
    return this._physicsWorld.removeCollider(boxOrId);
  }

  getStaticCollider(id: string): SpatialAABB | undefined {
    return this._physicsWorld.getStaticCollider(id);
  }

  getStaticColliderIds(): string[] {
    return this._physicsWorld.getStaticColliderIds();
  }

  getWorldBoundLimit(): number {
    return this._physicsWorld.getWorldBoundLimit();
  }

  beginFrame(dt: number): void {
    this._physicsWorld.beginFrame(dt);
  }

  buildDiagnosticsSnapshot(
    dynamicBodies: PhysicsBodyInspectorRow[] = []
  ): PhysicsWorldDiagnosticsSnapshot {
    return this._physicsWorld.buildDiagnosticsSnapshot(dynamicBodies);
  }

  registerBvhMesh(mesh: THREE.Mesh): void {
    this._physicsWorld.registerBvhMesh(mesh);
  }

  setTraversalIntegrityFlags(flags: TraversalIntegrityFlag[]): void {
    this._physicsWorld.setTraversalIntegrityFlags(flags);
  }

  getBvhGeometryCount(): number {
    return this._physicsWorld.getBvhGeometryCount();
  }

  setDetailedRecordingEnabled(enabled: boolean): void {
    this._physicsWorld.setDetailedRecordingEnabled(enabled);
  }

  recordTunnelingPrevented(
    projectileId: string,
    x: number,
    y: number,
    z: number,
    speed: number,
    blockerId: string
  ): void {
    this._physicsWorld.recordTunnelingPrevented(projectileId, x, y, z, speed, blockerId);
  }

  addStaticBox(box: SpatialAABB): void {
    this._physicsWorld.addStaticCollider(box);
  }

  getStaticBoxes(): readonly SpatialAABB[] {
    return this._physicsWorld.broadphase.getAllBoxes();
  }

  addSlope(slope: SlopeRegion): void {
    this._physicsWorld.addSlope(slope);
  }

  getSlopes(): readonly OrientedSlopeRegion[] {
    return this._physicsWorld.getSlopes();
  }

  addLadder(ladder: LadderVolume): void {
    this._physicsWorld.addLadder(ladder);
  }

  getLadders(): readonly LadderVolume[] {
    return this._physicsWorld.getLadders();
  }

  findMountableLadder(
    x: number,
    feetY: number,
    z: number,
    lookX: number,
    lookZ: number,
    maxDist = 1.25
  ): LadderMountCandidate | null {
    return this._physicsWorld.findMountableLadder(x, feetY, z, lookX, lookZ, maxDist);
  }

  setTerrainHeightFn(fn: (x: number, z: number) => number): void {
    this._physicsWorld.setTerrainHeightFn(fn);
  }

  getTerrainHeightOnly = (x: number, z: number): number => {
    return this._physicsWorld.getTerrainHeightOnly(x, z);
  };

  getGroundHeightAt = (x: number, z: number, referenceFeetY?: number): number => {
    return this._physicsWorld.getGroundHeightAt(x, z, referenceFeetY);
  };

  getVehicleSupportHeightAt = (x: number, refY: number, z: number): number => {
    return this._physicsWorld.getVehicleSupportHeightAt(x, refY, z);
  };

  getSupportHeightAt(
    x: number,
    feetY: number,
    z: number,
    capsuleHeight = 1.75,
    stepHeight = 0.55,
    maxSlopeDeg = 45
  ): number {
    return this._physicsWorld.getSupportHeightAt(x, feetY, z, capsuleHeight, stepHeight, maxSlopeDeg);
  }

  getMaxObstacleHeightInArea(x: number, z: number, radius: number): number {
    return this._physicsWorld.getMaxObstacleHeightInArea(x, z, radius);
  }

  /**
   * Resolves a vertical capsule (center X/Z, bottom Y, radius, height) against static and dynamic colliders.
   * Returns true if the capsule is grounded after resolution.
   */
  resolveCapsule(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    radius: number,
    height: number,
    stepHeight = 0.45,
    entityId = 'player',
    layerMask: number = PHYSICS_MASKS.CHARACTER_SOLID,
    outResult?: CharacterMoveResult,
    maxSlopeDeg = 45
  ): boolean {
    return this._physicsWorld.resolveCharacterCapsule(
      entityId,
      pos,
      vel,
      radius,
      height,
      stepHeight,
      layerMask,
      outResult,
      maxSlopeDeg
    );
  }

  /**
   * Integrates character velocity for step `dt` and resolves capsule against all solid world, cover,
   * window-sill, vehicle, and destructible colliders. Returns full CharacterMoveResult.
   */
  resolvePlayerCapsule(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    radius: number,
    height: number,
    stepHeight = 0.45,
    dt = 1 / 60,
    entityId = 'player',
    layerMask: number = PHYSICS_MASKS.CHARACTER_SOLID,
    outResult?: CharacterMoveResult,
    maxSlopeDeg = 45
  ): CharacterMoveResult {
    pos.x += vel.x * dt;
    pos.y += vel.y * dt;
    pos.z += vel.z * dt;
    const out: CharacterMoveResult = outResult ?? {
      grounded: false,
      hitCeiling: false,
      hitWall: false,
      hitHorizontal: false,
      steppedUp: false,
      clampedWorldBounds: false,
      lastBlockerId: null,
      wallNormalX: 0,
      wallNormalY: 0,
      wallNormalZ: 0,
      penetrationCorrected: 0,
      activeContacts: 0,
      maxPenetrationDepth: 0,
    };
    out.grounded = false;
    out.hitCeiling = false;
    out.hitWall = false;
    out.hitHorizontal = false;
    out.steppedUp = false;
    out.clampedWorldBounds = false;
    out.lastBlockerId = null;
    out.wallNormalX = 0;
    out.wallNormalY = 0;
    out.wallNormalZ = 0;
    out.penetrationCorrected = 0;
    out.activeContacts = 0;
    out.maxPenetrationDepth = 0;
    this._physicsWorld.resolveCharacterCapsule(
      entityId,
      pos,
      vel,
      radius,
      height,
      stepHeight,
      layerMask,
      out,
      maxSlopeDeg
    );
    out.hitHorizontal = out.hitWall;
    out.activeContacts = (out.hitWall ? 1 : 0) + (out.hitCeiling ? 1 : 0) + (out.grounded ? 1 : 0);
    out.maxPenetrationDepth = out.penetrationCorrected;
    return out;
  }

  /**
   * Checks whether a crouched/sliding character at `pos` has enough vertical overhead clearance
   * to stand up to `targetHeight` without clipping into a ceiling, overhang, bridge, or door lintel.
   */
  canStandUp(
    pos: THREE.Vector3,
    radius: number,
    targetHeight: number,
    entityId = 'player',
    layerMask: number = PHYSICS_MASKS.CHARACTER_SOLID
  ): boolean {
    return this._physicsWorld.canStandUp(entityId, pos, radius, targetHeight, layerMask);
  }

  /**
   * Probes whether a character at `pos` moving along `(dirX, dirZ)` can vault over or mantle onto
   * a low obstacle (`0.46m–1.15m`) through the authoritative PhysicsWorld.
   */
  probeVaultObstacle(
    pos: THREE.Vector3,
    dirX: number,
    dirZ: number,
    radius: number,
    standingHeight: number,
    out: VaultProbeResult,
    maxReach = VAULT_MAX_PROBE_DISTANCE,
    layerMask = VAULT_PROBE_LAYER_MASK
  ): boolean {
    return this._physicsWorld.probeVaultObstacle(
      pos,
      dirX,
      dirZ,
      radius,
      standingHeight,
      out,
      maxReach,
      layerMask
    );
  }

  /**
   * Resolves ground vehicle OBB movement with sliding impulse deflection, speed loss, and high-speed hull damage.
   */
  resolveVehicleMovement(
    pos: THREE.Vector3,
    yaw: number,
    speed: number,
    halfWidth: number,
    halfLength: number,
    dt: number,
    vehicleId: string,
    selfColliderOrId: SpatialAABB | string
  ): VehicleMovementResolution {
    let selfCol: SpatialAABB;
    if (typeof selfColliderOrId === 'string') {
      selfCol = this._vehicleMoveFacadeScratch;
      selfCol.id = selfColliderOrId;
      selfCol.minX = pos.x - halfWidth;
      selfCol.minY = pos.y;
      selfCol.minZ = pos.z - halfLength;
      selfCol.maxX = pos.x + halfWidth;
      selfCol.maxY = pos.y + 2.35;
      selfCol.maxZ = pos.z + halfLength;
      selfCol.layer = COLLISION_LAYER.VEHICLE;
    } else {
      selfCol = selfColliderOrId;
    }
    const res = this._physicsWorld.resolveVehicleMovement(
      vehicleId,
      pos,
      yaw,
      speed,
      halfWidth,
      halfLength,
      4500,
      dt,
      selfCol
    );
    const r = res.result;
    const out = this._vehicleResolutionScratch;
    out.newYaw = res.newYaw;
    out.newSpeed = res.newSpeed;
    out.hitObstacle = r.collidedBuilding || r.collidedBarrier || r.collidedVehicleId !== null;
    out.impactSpeed = r.impactSpeed;
    out.hullDamageApplied = r.hullDamageApplied;
    out.lastBlockerId = r.blockerId;
    out.blockerCollider = r.blockerCollider;
    out.clampedBoundary = r.clampedWorldBounds;
    out.result = r;
    return out;
  }

  /**
   * Swept segment / raycast test against SpatialHash AABBs & OBBs + ground plane y=0.
   * Computes true 3D surface normals (±X, ±Y, ±Z and rotated OBB normals).
   */
  sweptSegmentTest(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    layerMask: number,
    outHit: RayHit,
    ignoreColliderId?: string | null
  ): boolean {
    return this._physicsWorld.raycast(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      maxDist,
      layerMask,
      outHit,
      ignoreColliderId
    );
  }

  /**
   * Swept sphere continuous collision detection (CCD) for projectiles and camera spring-arms.
   */
  sweptSphereTest(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    radius: number,
    layerMask: number,
    outHit: RayHit,
    ignoreColliderId?: string | null
  ): boolean {
    return this._physicsWorld.sphereCast(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      maxDist,
      radius,
      layerMask,
      outHit,
      ignoreColliderId
    );
  }

  clear(): void {
    this._physicsWorld.clear();
  }
}
