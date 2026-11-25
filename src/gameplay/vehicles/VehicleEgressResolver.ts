import * as THREE from 'three';
import type { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { PHYSICS_MASKS } from '@/src/physics/contracts/PhysicsLayers';
import type { VehicleEntity } from './VehicleTypes';

export interface EgressPoint {
  x: number;
  y: number;
  z: number;
}

const EGRESS_RADIUS = 0.45;
const EGRESS_HEIGHT = 1.8;
const RING_HEADING_COUNT = 8;
const RING_ATTEMPTS = 3;
const RING_STEP_METERS = 1.1;

/**
 * Resolves a collision-validated dismount point so players and friendly passengers never
 * materialize inside walls, cover, or their own vehicle hull.
 *
 * Ladder: door/rear/front lanes with swept path clearance -> radial ring where only the
 * endpoint must be standable (a sealed exit lane means no walkable route exists) ->
 * vehicle deck -> capsule depenetration as the final deterministic rescue.
 *
 * `preferredSideSign` is +1 for the right-hand door lane and -1 for the left-hand lane.
 */
export class VehicleEgressResolver {
  private readonly probePoint = new THREE.Vector3();
  private readonly sweepHit: RayHit = {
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
  private readonly depenetrationVelocity = new THREE.Vector3();

  resolve(
    collision: CollisionWorld | undefined,
    veh: VehicleEntity,
    preferredSideSign: 1 | -1,
    out: EgressPoint
  ): boolean {
    const sideDist = veh.halfWidth + 1.35;
    const rearDist = veh.halfLength + 1.45;

    if (!collision) {
      this.writeDoorPoint(veh, sideDist, preferredSideSign, out);
      return false;
    }

    for (let candidate = 0; candidate < 4; candidate++) {
      this.writeLanePoint(veh, sideDist, rearDist, preferredSideSign, candidate, collision, out);
      if (this.isLaneClear(veh, collision, out)) {
        return true;
      }
    }

    const bound = collision.getWorldBoundLimit() - 1;
    const baseRadius = Math.max(veh.halfWidth, veh.halfLength) + 1.2;
    for (let ring = 0; ring < RING_ATTEMPTS; ring++) {
      const radius = baseRadius + ring * RING_STEP_METERS;
      for (let heading = 0; heading < RING_HEADING_COUNT; heading++) {
        const angle = (heading / RING_HEADING_COUNT) * Math.PI * 2;
        out.x = THREE.MathUtils.clamp(veh.position.x + Math.cos(angle) * radius, -bound, bound);
        out.z = THREE.MathUtils.clamp(veh.position.z + Math.sin(angle) * radius, -bound, bound);
        out.y = this.supportHeightAt(collision, veh, out.x, out.z);
        if (this.isStandable(collision, out)) {
          return true;
        }
      }
    }

    out.x = veh.position.x;
    out.z = veh.position.z;
    out.y = Math.max(veh.position.y, veh.collider.maxY + 0.05);
    if (this.isStandable(collision, out)) {
      return true;
    }

    this.writeDoorPoint(veh, sideDist, preferredSideSign, out);
    this.probePoint.set(out.x, out.y, out.z);
    this.depenetrationVelocity.set(0, 0, 0);
    collision.resolveCapsule(
      this.probePoint,
      this.depenetrationVelocity,
      EGRESS_RADIUS,
      EGRESS_HEIGHT,
      0.45,
      'player'
    );
    out.x = this.probePoint.x;
    out.y = this.probePoint.y;
    out.z = this.probePoint.z;
    return this.isStandable(collision, out);
  }

  private writeDoorPoint(
    veh: VehicleEntity,
    sideDist: number,
    sideSign: 1 | -1,
    out: EgressPoint
  ): void {
    out.x = veh.position.x + Math.cos(veh.yaw) * sideDist * sideSign;
    out.y = veh.position.y;
    out.z = veh.position.z - Math.sin(veh.yaw) * sideDist * sideSign;
  }

  private writeLanePoint(
    veh: VehicleEntity,
    sideDist: number,
    rearDist: number,
    preferredSideSign: 1 | -1,
    candidate: number,
    collision: CollisionWorld,
    out: EgressPoint
  ): void {
    const cosY = Math.cos(veh.yaw);
    const sinY = Math.sin(veh.yaw);
    let offsetX: number;
    let offsetZ: number;
    switch (candidate) {
      case 0:
        offsetX = cosY * sideDist * preferredSideSign;
        offsetZ = -sinY * sideDist * preferredSideSign;
        break;
      case 1:
        offsetX = -cosY * sideDist * preferredSideSign;
        offsetZ = sinY * sideDist * preferredSideSign;
        break;
      case 2:
        offsetX = sinY * rearDist;
        offsetZ = cosY * rearDist;
        break;
      default:
        offsetX = -sinY * rearDist;
        offsetZ = -cosY * rearDist;
        break;
    }
    const bound = collision.getWorldBoundLimit() - 1;
    out.x = THREE.MathUtils.clamp(veh.position.x + offsetX, -bound, bound);
    out.z = THREE.MathUtils.clamp(veh.position.z + offsetZ, -bound, bound);
    out.y = this.supportHeightAt(collision, veh, out.x, out.z);
  }

  private supportHeightAt(
    collision: CollisionWorld,
    veh: VehicleEntity,
    x: number,
    z: number
  ): number {
    return veh.position.y > 0.35
      ? collision.getSupportHeightAt(x, veh.position.y + 1.2, z, EGRESS_HEIGHT, 0.5)
      : collision.getGroundHeightAt(x, z);
  }

  private isStandable(collision: CollisionWorld, point: EgressPoint): boolean {
    this.probePoint.set(point.x, point.y, point.z);
    return collision.canStandUp(this.probePoint, EGRESS_RADIUS, EGRESS_HEIGHT, 'player');
  }

  private isLaneClear(veh: VehicleEntity, collision: CollisionWorld, point: EgressPoint): boolean {
    const dx = point.x - veh.position.x;
    const dz = point.z - veh.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.1) {
      const blocked = collision.sweptSegmentTest(
        veh.position.x,
        veh.position.y + 1.1,
        veh.position.z,
        dx / dist,
        0,
        dz / dist,
        dist + 0.35,
        PHYSICS_MASKS.CHARACTER_SOLID,
        this.sweepHit,
        veh.collider.id
      );
      if (blocked) return false;
    }
    return this.isStandable(collision, point);
  }
}
