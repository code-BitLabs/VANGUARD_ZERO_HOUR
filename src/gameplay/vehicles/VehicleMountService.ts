import * as THREE from 'three';
import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import type { PlayerController } from '@/src/gameplay/player/PlayerController';
import type { VehicleEntity } from './VehicleTypes';
import type { VehicleCameraRig } from './VehicleCameraRig';
import { VehicleEgressResolver, type EgressPoint } from './VehicleEgressResolver';

export class VehicleMountService {
  private readonly egressResolver = new VehicleEgressResolver();
  private readonly egressPoint: EgressPoint = { x: 0, y: 0, z: 0 };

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

    this.egressResolver.resolve(collision, veh, -1, this.egressPoint);
    player.position.set(this.egressPoint.x, this.egressPoint.y, this.egressPoint.z);
    player.velocity.set(0, 0, 0);
    player.pitch = THREE.MathUtils.clamp(player.pitch, -0.45, 0.45);
  }
}
