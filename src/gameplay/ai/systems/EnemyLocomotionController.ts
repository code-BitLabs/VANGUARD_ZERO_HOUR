import * as THREE from 'three';
import { EnemyUnit } from '@/src/gameplay/ai/EnemyTypes';
import { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { WorkerBridge } from '@/src/workers/WorkerBridge';
import { CargoLiftManager } from '@/src/gameplay/interactables/CargoLiftManager';
import { ENEMY_BY_ARCHETYPE } from '@/src/data/enemies';
import { EnemySeparationGrid, stepEnemyLocomotion } from '@/src/gameplay/ai/EnemyLocomotionSolver';
import type { CharacterMoveResult } from '@/src/physics/contracts/PhysicsTypes';

export class EnemyLocomotionController {
  private readonly _whiskerRayHit: RayHit = {
    hit: false,
    distance: 0,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 0,
    normalZ: 0,
    collider: null,
  };

  private readonly _moveResultScratch: CharacterMoveResult = {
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

  public normalizeAngle(a: number): number {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  public stepYawTowards(current: number, target: number, maxStep: number): number {
    let diff = this.normalizeAngle(target - current);
    if (Math.abs(diff) <= maxStep) return target;
    return this.normalizeAngle(current + Math.sign(diff) * maxStep);
  }

  public stepUnitLocomotion(
    u: EnemyUnit,
    cfg: (typeof ENEMY_BY_ARCHETYPE)[EnemyUnit['archetype']],
    dt: number,
    dist: number,
    rawLos: boolean,
    exposedTargetPoint: THREE.Vector3,
    collision: CollisionWorld,
    enemies: EnemyUnit[],
    separationGrid: EnemySeparationGrid,
    cargoLiftManager: CargoLiftManager | null,
    workerBridge: WorkerBridge | null,
    toPlayerX: number,
    toPlayerZ: number,
    rngVal: number
  ): void {
    // 1. Orientation
    let lookTargetX = u.position.x + Math.sin(u.patrolYaw);
    let lookTargetZ = u.position.z + Math.cos(u.patrolYaw);

    if (rawLos) {
      lookTargetX = exposedTargetPoint.x;
      lookTargetZ = exposedTargetPoint.z;
      u.aimDurationSec += dt;
    } else if (u.lastKnownPosition && u.state !== 'UNAWARE') {
      lookTargetX = u.lastKnownPosition.x;
      lookTargetZ = u.lastKnownPosition.z;
      u.aimDurationSec = Math.max(0, u.aimDurationSec - dt * 2);
    } else {
      u.aimDurationSec = 0;
    }

    const desiredYaw = Math.atan2(lookTargetX - u.position.x, lookTargetZ - u.position.z);
    const turnSpeedRadPerSec = u.state === 'UNAWARE' ? 2.2 : dist < 7.0 ? 9.5 : 5.5;
    const maxTurnRad = turnSpeedRadPerSec * dt;
    u.yaw = this.stepYawTowards(u.yaw, desiredYaw, maxTurnRad);

    // 2. Navigation & Lift Coordination
    let moveX = 0;
    let moveZ = 0;
    let holdForLift = false;
    let preferredRange =
      u.archetype === 'sniper'
        ? 52
        : u.archetype === 'rocket_trooper'
          ? 40
          : u.archetype === 'drone_operator'
            ? 34
            : 22;
    if (u.squadOrder?.order === 'ANTI_ARMOR_FLUSH') {
      preferredRange = Math.max(preferredRange, 44);
    } else if (u.squadOrder?.order === 'BACKLINE_DRONE_SUPPORT') {
      preferredRange = Math.max(preferredRange, 36);
    } else if (u.squadOrder?.order === 'FLANK_LEFT' || u.squadOrder?.order === 'FLANK_RIGHT') {
      preferredRange = Math.min(preferredRange, 16);
    }
    const wpDist = Math.hypot(u.waypoint.x - u.position.x, u.waypoint.z - u.position.z);
    if (u.hasValidWaypoint && wpDist <= 0.6 && !u.targetLiftId) {
      u.hasValidWaypoint = false;
    }
    const hasWaypoint = u.hasValidWaypoint && (wpDist > 0.6 || u.targetLiftId !== null);

    if (u.targetLiftId && cargoLiftManager) {
      const portal =
        u.activePortalId >= 0 ? workerBridge?.getPortalById(u.activePortalId) ?? null : null;
      const fromFloor = portal?.fromFloorIndex ?? 0;
      const toFloor = u.targetFloorIndex >= 0 ? u.targetFloorIndex : (portal?.toFloorIndex ?? 1);
      const liftInfo = cargoLiftManager.getLiftRuntimeInfo(u.targetLiftId);

      if (portal && Math.abs(u.position.y - portal.toY) < 0.75) {
        u.isRidingLift = false;
        u.targetLiftId = null;
        u.activePortalId = -1;
        u.activePortalKind = null;
        u.waypoint.set(portal.toX, portal.toY, portal.toZ);
        u.hasValidWaypoint = true;
      } else if (liftInfo) {
        cargoLiftManager.requestLiftForAI(u.targetLiftId, u.id, fromFloor, toFloor);
        const distToWait = portal
          ? Math.hypot(portal.fromX - u.position.x, portal.fromZ - u.position.z)
          : 99;
        const canBoard = cargoLiftManager.canAiBoardLift(u.targetLiftId, u.id, fromFloor);
        if (
          u.isRidingLift ||
          liftInfo.state === 'traveling' ||
          liftInfo.state === 'doors_closing' ||
          liftInfo.state === 'docking'
        ) {
          if (wpDist < 2.2) {
            u.isRidingLift = true;
            holdForLift = true;
          } else if (distToWait < 1.6 && !canBoard) {
            holdForLift = true;
          }
        } else if (!canBoard && distToWait < 1.6) {
          holdForLift = true;
        }
      }
    } else {
      u.isRidingLift = false;
    }

    if (u.state === 'UNAWARE') {
      u.patrolTimer -= dt;
      if (u.patrolTimer <= 0) {
        u.patrolTimer = 3.5 + rngVal * 2.5;
        u.patrolYaw = this.normalizeAngle(u.patrolYaw + Math.PI * 0.65);
      }
    } else if (holdForLift) {
      moveX = 0;
      moveZ = 0;
    } else if (u.state === 'RETREATING' && u.coverTarget) {
      moveX = (hasWaypoint ? u.waypoint.x : u.coverTarget.x) - u.position.x;
      moveZ = (hasWaypoint ? u.waypoint.z : u.coverTarget.z) - u.position.z;
    } else if (u.state === 'REPOSITIONING') {
      if (dist < 6.0 && rawLos && !u.targetLiftId) {
        const side = u.flankParity;
        moveX = -toPlayerZ * side * 0.85 - toPlayerX * 0.25;
        moveZ = toPlayerX * side * 0.85 - toPlayerZ * 0.25;
      } else if (
        (u.role === 'flanker' ||
          u.squadOrder?.order === 'FLANK_LEFT' ||
          u.squadOrder?.order === 'FLANK_RIGHT') &&
        u.lastKnownPosition &&
        !u.targetLiftId
      ) {
        const flankAngle = u.squadOrder?.flankAngleOffsetRad ?? 0;
        const side = flankAngle !== 0 ? Math.sign(flankAngle) : u.flankParity;
        const dx = u.lastKnownPosition.x - u.position.x;
        const dz = u.lastKnownPosition.z - u.position.z;
        moveX = dx * 0.35 - dz * side * 0.85;
        moveZ = dz * 0.35 + dx * side * 0.85;
      } else if (u.coverTarget) {
        moveX = (hasWaypoint ? u.waypoint.x : u.coverTarget.x) - u.position.x;
        moveZ = (hasWaypoint ? u.waypoint.z : u.coverTarget.z) - u.position.z;
      }
    } else if (
      (u.state === 'INVESTIGATING' || u.state === 'SEARCHING') &&
      u.lastKnownPosition
    ) {
      const distToLkp = Math.hypot(
        u.lastKnownPosition.x - u.position.x,
        u.lastKnownPosition.z - u.position.z
      );
      if (distToLkp > 4.5 || u.targetLiftId !== null) {
        moveX = (hasWaypoint ? u.waypoint.x : u.lastKnownPosition.x) - u.position.x;
        moveZ = (hasWaypoint ? u.waypoint.z : u.lastKnownPosition.z) - u.position.z;
      }
    } else if (u.state === 'ENGAGING' && dist > preferredRange && u.lastKnownPosition) {
      moveX = (hasWaypoint ? u.waypoint.x : u.lastKnownPosition.x) - u.position.x;
      moveZ = (hasWaypoint ? u.waypoint.z : u.lastKnownPosition.z) - u.position.z;
    }

    const desiredSpeed =
      cfg.moveSpeed *
      (u.state === 'RETREATING' ? 1.15 : u.state === 'INVESTIGATING' ? 0.65 : 0.9);
    const shouldMove = u.state !== 'SUPPRESSING' && !holdForLift;
    const locoRes = stepEnemyLocomotion(
      u,
      moveX,
      moveZ,
      desiredSpeed,
      shouldMove,
      dt,
      collision,
      enemies,
      this._whiskerRayHit,
      this._moveResultScratch,
      separationGrid
    );
    if (locoRes.stuckTriggered) {
      u.hasValidWaypoint = false;
    }
  }
}
