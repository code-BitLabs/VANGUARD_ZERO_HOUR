import * as THREE from 'three';
import { PHYSICS_MASKS } from '@/src/physics/contracts/PhysicsLayers';
import type { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import type { PlayerController } from '@/src/gameplay/player/PlayerController';
import type { VehicleEntity } from './VehicleTypes';
import type { VehicleCameraRig } from './VehicleCameraRig';

export class VehicleMountService {
  private readonly exitRayHit: RayHit = {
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

  ejectPlayerFromVehicle(
    veh: VehicleEntity,
    player: PlayerController,
    cameraRig: VehicleCameraRig,
    onResetSuspension: (v: VehicleEntity) => void,
    collision?: CollisionWorld
  ): void {
    veh.occupiedByPlayer = false;
    // Moving exit safety: damp speed progressively so vehicle never runs over the dismounting player
    veh.speed = Math.sign(veh.speed) * Math.min(Math.abs(veh.speed) * 0.25, 2.4);
    veh.steerAngle = 0;
    veh.driveGear = 'NEUTRAL_HOLD';
    veh.reverseConfirmTimer = 0;
    veh.handbrakeActive = false;
    onResetSuspension(veh);
    player.setOccupiedVehicleShield(null, null);
    cameraRig.onVehicleExit(veh);

    // Test exit candidates (left door, right door, rear, front-left) so player never exits into/through a solid wall
    const sideDist = veh.halfWidth + 1.35;
    const rearDist = veh.halfLength + 1.45;
    const candidates = [
      [-Math.cos(veh.yaw) * sideDist, Math.sin(veh.yaw) * sideDist],
      [Math.cos(veh.yaw) * sideDist, -Math.sin(veh.yaw) * sideDist],
      [Math.sin(veh.yaw) * rearDist, Math.cos(veh.yaw) * rearDist],
      [-Math.sin(veh.yaw) * rearDist, -Math.cos(veh.yaw) * rearDist],
    ];
    let chosenX = veh.position.x + candidates[0][0];
    let chosenZ = veh.position.z + candidates[0][1];
    let chosenY = veh.position.y;
    let foundValidEgress = false;

    if (collision) {
      const testPos = new THREE.Vector3();
      const bound = collision.getWorldBoundLimit() - 1;
      for (const [ox, oz] of candidates) {
        const tx = THREE.MathUtils.clamp(veh.position.x + ox, -bound, bound);
        const tz = THREE.MathUtils.clamp(veh.position.z + oz, -bound, bound);
        const ty =
          veh.position.y > 0.35
            ? collision.getSupportHeightAt(tx, veh.position.y + 1.2, tz, 1.8, 0.5)
            : collision.getGroundHeightAt(tx, tz);
        testPos.set(tx, ty, tz);

        const dx = tx - veh.position.x;
        const dz = tz - veh.position.z;
        const dist = Math.hypot(dx, dz);
        const pathBlocked =
          dist > 0.1 &&
          collision.sweptSegmentTest(
            veh.position.x,
            veh.position.y + 1.1,
            veh.position.z,
            dx / dist,
            0,
            dz / dist,
            dist + 0.35,
            PHYSICS_MASKS.CHARACTER_SOLID,
            this.exitRayHit,
            veh.collider.id
          );

        if (!pathBlocked && collision.canStandUp(testPos, 0.45, 1.8, 'player')) {
          chosenX = tx;
          chosenY = ty;
          chosenZ = tz;
          foundValidEgress = true;
          break;
        }
      }

      // Safe fallback: if all side/rear doors are obstructed by walls, place on top of vehicle deck
      if (!foundValidEgress) {
        const roofY = veh.position.y + 1.6;
        testPos.set(veh.position.x, roofY, veh.position.z);
        if (collision.canStandUp(testPos, 0.45, 1.8, 'player')) {
          chosenX = veh.position.x;
          chosenY = roofY;
          chosenZ = veh.position.z;
        }
      }
    }

    player.position.set(chosenX, chosenY, chosenZ);
    player.velocity.set(0, 0, 0);
    player.pitch = THREE.MathUtils.clamp(player.pitch, -0.45, 0.45);
  }
}
