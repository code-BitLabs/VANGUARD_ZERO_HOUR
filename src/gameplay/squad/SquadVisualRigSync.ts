import * as THREE from 'three';
import {
  FriendlyOperatorRuntime,
  SquadEnemyReadView,
} from './SquadTypes';
import type { SquadCommandBeacon } from '@/src/gameplay/contracts/SquadVisualContracts';

export class SquadVisualRigSync {
  public syncOperatorRig(
    op: FriendlyOperatorRuntime,
    dt: number,
    nowSec: number,
    enemies?: readonly SquadEnemyReadView[],
    enemyByIdMap?: ReadonlyMap<string, SquadEnemyReadView>
  ): void {
    if (!op.rig) return;
    op.rig.root.visible = op.state !== 'MIA' && op.state !== 'IN_VEHICLE';
    if (!op.rig.root.visible) return;

    op.rig.root.position.copy(op.position);

    if (op.state === 'DOWNED') {
      op.rig.bodyGroup.rotation.x = THREE.MathUtils.damp(
        op.rig.bodyGroup.rotation.x,
        Math.PI * 0.44,
        10,
        dt
      );
      op.rig.bodyGroup.position.y = THREE.MathUtils.damp(
        op.rig.bodyGroup.position.y,
        -0.35,
        10,
        dt
      );
      op.rig.statusHaloMat.color.setHex(0xef4444);
      const pulse = 1 + Math.sin(nowSec * 7.5) * 0.16;
      op.rig.statusHalo.scale.set(pulse, pulse, 1);
      op.rig.statusHaloMat.opacity = 0.82;
      op.rig.muzzleFlash.visible = false;
      return;
    }

    // Target combat stance posture (crouch in cover/suppression, kneel in triage)
    let targetBodyY = 0;
    let targetBodyPitch = 0;
    if (op.state === 'RESCUE_ALLY' || op.state === 'STABILIZE_ALLY') {
      targetBodyY = -0.32;
      targetBodyPitch = 0.24;
    } else if (op.state === 'HOLD_COVER' || op.state === 'SUPPRESS_SECTOR') {
      targetBodyY = -0.22;
      targetBodyPitch = 0.08;
    }

    op.stanceOffsetY = THREE.MathUtils.damp(op.stanceOffsetY, targetBodyY, 9, dt);
    op.rig.bodyGroup.position.y = op.stanceOffsetY;
    op.rig.bodyGroup.rotation.x = THREE.MathUtils.damp(
      op.rig.bodyGroup.rotation.x,
      targetBodyPitch,
      9,
      dt
    );

    // Command acknowledgement pulse on tactical floor halo
    if (op.ackPulseTimerSec > 0) {
      const t = 1 - op.ackPulseTimerSec / 1.15;
      const pulseScale = 1.0 + Math.sin(t * Math.PI) * 0.48;
      op.rig.statusHalo.scale.set(pulseScale, pulseScale, 1);
      op.rig.statusHaloMat.color.setHex(0x38bdf8);
      op.rig.statusHaloMat.opacity = 0.92;
    } else {
      op.rig.statusHalo.scale.set(1, 1, 1);
      op.rig.statusHaloMat.color.setHex(
        op.morale === 'SHAKEN' ? 0xf59e0b : op.rig.baseHaloColorHex
      );
      op.rig.statusHaloMat.opacity = 0.65;
    }

    // Muzzle flash & damped rifle recoil kick
    op.rig.muzzleFlash.visible = op.muzzleFlashTimerSec > 0;
    const targetRecoil = op.muzzleFlashTimerSec > 0 ? -0.11 : 0;
    op.recoilOffsetZ = THREE.MathUtils.damp(op.recoilOffsetZ, targetRecoil, 20, dt);
    op.rig.rifle.position.z = 0.36 + op.recoilOffsetZ;

    // Stride cycle & smooth combat facing toward threat or movement heading
    const speed = op.actualHorizSpeed ?? 0;
    if (speed > 0.25) {
      const phase = nowSec * 9.5;
      const swing = Math.sin(phase) * 0.42;
      op.rig.leftLeg.rotation.x = swing;
      op.rig.rightLeg.rotation.x = -swing;
      op.rig.leftArm.rotation.x = -swing * 0.35;
      op.rig.root.rotation.y = Math.atan2(op.velocity.x, op.velocity.z);
    } else {
      op.rig.leftLeg.rotation.x = THREE.MathUtils.damp(op.rig.leftLeg.rotation.x, 0, 12, dt);
      op.rig.rightLeg.rotation.x = THREE.MathUtils.damp(op.rig.rightLeg.rotation.x, 0, 12, dt);
      op.rig.leftArm.rotation.x = THREE.MathUtils.damp(op.rig.leftArm.rotation.x, 0, 12, dt);
      // Aim smoothly toward active focus threat when stationary in cover or suppressing
      const focusId = op.lastDirective?.focusEnemyId;
      if (focusId && enemies && enemyByIdMap) {
        const mapped = enemyByIdMap.get(focusId);
        const threat = mapped && mapped.alive ? mapped : enemies.find((e) => e.id === focusId && e.alive);
        if (threat && threat.alive) {
          const aimYaw = Math.atan2(
            threat.position.x - op.position.x,
            threat.position.z - op.position.z
          );
          op.rig.root.rotation.y = aimYaw;
        }
      }
    }
  }

  public updateBeacons(
    beacons: SquadCommandBeacon[],
    safeDt: number
  ): void {
    for (let i = 0; i < beacons.length; i++) {
      const b = beacons[i];
      if (!b.active) continue;
      b.ttlSec -= safeDt;
      b.ring.rotation.z += safeDt * 1.8;
      if (b.ttlSec <= 0) {
        b.active = false;
        b.root.visible = false;
      } else if (b.ttlSec < 1.0) {
        b.material.opacity = Math.max(0, b.ttlSec * 0.78);
      }
    }
  }
}
