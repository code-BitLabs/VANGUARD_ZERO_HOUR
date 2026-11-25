import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import { resetSuspensionState, stepVehicleSuspension } from './VehicleKinematics';
import type { VehicleEntity } from './VehicleTypes';

/**
 * Owns the vehicle's ground-contact presentation: terrain slope sampling, wheel spin/steer
 * animation, chassis collider pose sync, and the suspension step boundary.
 */
export class VehicleWheelContact {
  measureSlopePitchRad(veh: VehicleEntity, collision: CollisionWorld): number {
    const fwdX = -Math.sin(veh.yaw);
    const fwdZ = -Math.cos(veh.yaw);
    const probeHalf = Math.max(1.2, veh.halfLength * 0.78);
    const frontY = collision.getGroundHeightAt(
      veh.position.x + fwdX * probeHalf,
      veh.position.z + fwdZ * probeHalf
    );
    const rearY = collision.getGroundHeightAt(
      veh.position.x - fwdX * probeHalf,
      veh.position.z - fwdZ * probeHalf
    );
    return Math.atan2(frontY - rearY, probeHalf * 2);
  }

  animateWheels(veh: VehicleEntity, dt: number, steerFrontWheels: boolean): void {
    for (let wi = 0; wi < veh.wheels.length; wi++) {
      const wheel = veh.wheels[wi];
      wheel.rotation.x -= veh.speed * dt * 1.4;
      if (steerFrontWheels && wi < 2) {
        wheel.rotation.y = -veh.steerAngle * 0.52;
      }
    }
  }

  resetSuspension(veh: VehicleEntity): void {
    resetSuspensionState(veh);
  }

  stepSuspension(
    veh: VehicleEntity,
    dt: number,
    collision: CollisionWorld,
    netLongitudinalInput: number,
    impactImpulse = 0
  ): void {
    stepVehicleSuspension(veh, dt, collision, netLongitudinalInput, impactImpulse);
  }

  syncCollider(veh: VehicleEntity, collision: CollisionWorld): void {
    const halfW = veh.halfWidth;
    const halfL = veh.halfLength;
    const cosY = Math.abs(Math.cos(veh.yaw));
    const sinY = Math.abs(Math.sin(veh.yaw));
    const worldHalfX = halfW * cosY + halfL * sinY;
    const worldHalfZ = halfW * sinY + halfL * cosY;

    veh.collider.minX = veh.position.x - worldHalfX;
    veh.collider.maxX = veh.position.x + worldHalfX;
    veh.collider.minY = veh.position.y;
    veh.collider.maxY = veh.position.y + 2.4;
    veh.collider.minZ = veh.position.z - worldHalfZ;
    veh.collider.maxZ = veh.position.z + worldHalfZ;
    veh.collider.yaw = veh.yaw;
    veh.collider.centerX = veh.position.x;
    veh.collider.centerZ = veh.position.z;
    veh.collider.halfExtX = halfW;
    veh.collider.halfExtZ = halfL;
    collision.updateCollider(veh.collider);
  }
}
