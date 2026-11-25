import * as THREE from 'three';
import { normalizeAngleRad } from '../VehicleAirCombatHelpers';
import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import type { PlayerController } from '@/src/gameplay/player/PlayerController';
import type { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import type { AirUnit } from './AirCombatTypes';

function wrapAngle(a: number): number {
  return normalizeAngleRad(a);
}

export class HelicopterFlightPhysics {
  private readonly toWaypoint = new THREE.Vector3();
  private readonly desiredVel = new THREE.Vector3();

  stepKinematics(
    u: AirUnit,
    dt: number,
    player: PlayerController,
    rng: SimulationRng,
    collision?: CollisionWorld
  ): void {
    const prof = u.profile;
    u.phaseTimerSec -= dt;

    let targetSpeed = prof.cruiseSpeed;
    let aimYawAtPlayer = false;

    if (u.type === 'attack_drone') {
      if (u.flightPhase === 'CRUISE') {
        targetSpeed = prof.cruiseSpeed;
        if (u.position.distanceTo(u.waypoint) < 8 || u.phaseTimerSec <= 0) {
          u.flightPhase = 'DECELERATE';
          u.phaseTimerSec = 0.9;
        }
      } else if (u.flightPhase === 'DECELERATE') {
        targetSpeed = 0.8;
        if (u.phaseTimerSec <= 0 || u.velocity.length() < 1.6) {
          u.flightPhase = 'HOVER_LOITER';
          u.phaseTimerSec =
            prof.hoverDurationMinSec +
            rng.next() * (prof.hoverDurationMaxSec - prof.hoverDurationMinSec);
        }
      } else if (u.flightPhase === 'HOVER_LOITER') {
        targetSpeed = 0.4;
        aimYawAtPlayer = true;
        if (u.phaseTimerSec <= 0) {
          u.flightPhase = 'REPOSITION';
          u.phaseTimerSec = 4.2;
          u.orbitAngle += 0.9 + rng.next() * 0.7;
          u.waypoint.set(
            Math.cos(u.orbitAngle) * u.orbitRadius,
            u.altitude + (rng.next() - 0.5) * 3.0,
            Math.sin(u.orbitAngle) * u.orbitRadius
          );
        }
      } else {
        targetSpeed = prof.maxSpeed * 0.88;
        if (u.position.distanceTo(u.waypoint) < 9 || u.phaseTimerSec <= 0) {
          u.flightPhase = 'CRUISE';
          u.phaseTimerSec = 2.6;
        }
      }
    } else if (u.type === 'helicopter' || u.type === 'gunship') {
      if (u.flightPhase === 'APPROACH') {
        targetSpeed = prof.maxSpeed * 0.86;
        if (u.position.distanceTo(u.waypoint) < 14 || u.phaseTimerSec <= 0) {
          u.flightPhase = 'STRAFE_PASS';
          u.phaseTimerSec = 4.4;
          u.orbitAngle += 0.72;
          u.waypoint.set(
            Math.cos(u.orbitAngle) * u.orbitRadius,
            u.altitude,
            Math.sin(u.orbitAngle) * u.orbitRadius
          );
        }
      } else if (u.flightPhase === 'STRAFE_PASS') {
        targetSpeed = prof.cruiseSpeed;
        aimYawAtPlayer = true;
        if (u.phaseTimerSec <= 0 || u.position.distanceTo(u.waypoint) < 12) {
          u.flightPhase = 'STANDOFF_HOVER';
          u.phaseTimerSec =
            prof.hoverDurationMinSec +
            rng.next() * (prof.hoverDurationMaxSec - prof.hoverDurationMinSec);
        }
      } else {
        targetSpeed = 1.2;
        aimYawAtPlayer = true;
        if (u.phaseTimerSec <= 0) {
          u.flightPhase = 'APPROACH';
          u.phaseTimerSec = 5.0;
          u.orbitAngle += 0.85;
          u.waypoint.set(
            Math.cos(u.orbitAngle) * u.orbitRadius,
            u.altitude + (rng.next() - 0.5) * 4.0,
            Math.sin(u.orbitAngle) * u.orbitRadius
          );
        }
      }
    } else {
      // Fighter Jets & Cargo Transports: wide approach -> attack pass -> climb egress -> wide turn
      const wideRadius = Math.max(u.orbitRadius, prof.minTurnRadiusMeters);
      if (u.flightPhase === 'INBOUND_APPROACH') {
        targetSpeed = prof.cruiseSpeed;
        if (u.position.distanceTo(u.waypoint) < 22 || u.phaseTimerSec <= 0) {
          u.flightPhase = 'ATTACK_PASS';
          u.phaseTimerSec = 3.2;
          // Pass across battle zone toward opposite side
          u.waypoint.set(
            player.position.x + Math.sin(u.headingYaw) * 95,
            Math.max(22, u.altitude - 4),
            player.position.z + Math.cos(u.headingYaw) * 95
          );
        }
      } else if (u.flightPhase === 'ATTACK_PASS') {
        targetSpeed = prof.maxSpeed;
        if (u.phaseTimerSec <= 0) {
          u.flightPhase = 'CLIMB_EGRESS';
          u.phaseTimerSec = 3.4;
          u.waypoint.set(
            Math.cos(u.orbitAngle + 1.4) * wideRadius,
            u.altitude + 12,
            Math.sin(u.orbitAngle + 1.4) * wideRadius
          );
        }
      } else if (u.flightPhase === 'CLIMB_EGRESS') {
        targetSpeed = prof.cruiseSpeed * 0.94;
        if (u.phaseTimerSec <= 0) {
          u.flightPhase = 'WIDE_TURN';
          u.phaseTimerSec = 5.5;
          u.orbitAngle += 2.1;
          u.waypoint.set(
            Math.cos(u.orbitAngle) * wideRadius,
            u.altitude,
            Math.sin(u.orbitAngle) * wideRadius
          );
        }
      } else {
        targetSpeed = prof.cruiseSpeed * 0.86;
        if (u.phaseTimerSec <= 0 || u.position.distanceTo(u.waypoint) < 28) {
          u.flightPhase = 'INBOUND_APPROACH';
          u.phaseTimerSec = 4.6;
          u.orbitAngle += 0.9;
          u.waypoint.set(
            player.position.x * 0.4 + Math.cos(u.orbitAngle) * (wideRadius * 0.55),
            u.altitude,
            player.position.z * 0.4 + Math.sin(u.orbitAngle) * (wideRadius * 0.55)
          );
        }
      }
    }

    // Steering direction & bounded angular turn rate
    this.toWaypoint.subVectors(u.waypoint, u.position);
    const desiredYaw =
      aimYawAtPlayer
        ? Math.atan2(player.position.x - u.position.x, player.position.z - u.position.z)
        : this.toWaypoint.lengthSq() > 1
          ? Math.atan2(this.toWaypoint.x, this.toWaypoint.z)
          : u.headingYaw;

    const yawDiff = wrapAngle(desiredYaw - u.headingYaw);
    const maxYawStep = THREE.MathUtils.degToRad(prof.maxTurnRateDegPerSec) * dt;
    const appliedYawStep = THREE.MathUtils.clamp(yawDiff, -maxYawStep, maxYawStep);
    u.headingYaw = wrapAngle(u.headingYaw + appliedYawStep);
    u.lastTurnRateDegPerSec = Math.abs(THREE.MathUtils.radToDeg(appliedYawStep / Math.max(dt, 0.0001)));

    // Desired velocity along movement vector (fixed-wing flies forward; VTOL flies toward waypoint)
    if (u.type === 'fighter_jet' || u.type === 'transport') {
      const distWp = Math.max(1, this.toWaypoint.length());
      const vyDesired = THREE.MathUtils.clamp((this.toWaypoint.y / distWp) * targetSpeed, -10, 10);
      const horizSpeed = Math.sqrt(Math.max(1, targetSpeed * targetSpeed - vyDesired * vyDesired));
      this.desiredVel.set(
        Math.sin(u.headingYaw) * horizSpeed,
        vyDesired,
        Math.cos(u.headingYaw) * horizSpeed
      );
    } else if (this.toWaypoint.lengthSq() > 0.25) {
      this.desiredVel.copy(this.toWaypoint).normalize().multiplyScalar(targetSpeed);
    } else {
      this.desiredVel.set(0, 0, 0);
    }

    // Smooth acceleration / deceleration toward desired velocity
    const curSpeed = u.velocity.length();
    const rate = targetSpeed >= curSpeed ? prof.acceleration : prof.deceleration;
    const dvX = this.desiredVel.x - u.velocity.x;
    const dvY = this.desiredVel.y - u.velocity.y;
    const dvZ = this.desiredVel.z - u.velocity.z;
    const dvLen = Math.hypot(dvX, dvY, dvZ);
    const maxDv = rate * dt;
    if (dvLen > maxDv && dvLen > 0.0001) {
      const scale = maxDv / dvLen;
      u.velocity.x += dvX * scale;
      u.velocity.y += dvY * scale;
      u.velocity.z += dvZ * scale;
      u.lastAccelMag = rate;
    } else {
      u.velocity.copy(this.desiredVel);
      u.lastAccelMag = dvLen / Math.max(dt, 0.0001);
    }

    // Enforce maxSpeed cap
    const postSpeed = u.velocity.length();
    if (postSpeed > prof.maxSpeed) {
      u.velocity.multiplyScalar(prof.maxSpeed / postSpeed);
    }

    u.position.addScaledVector(u.velocity, dt);
    const hoverBob =
      u.flightPhase === 'HOVER_LOITER' || u.flightPhase === 'STANDOFF_HOVER'
        ? Math.sin(u.flightTimeSec * 2.2) * 0.22 * dt
        : 0;

    let minSafeY = 8;
    if (collision) {
      const localRoofY = collision.getMaxObstacleHeightInArea(u.position.x, u.position.z, 6);
      const lookaheadRoofY = collision.getMaxObstacleHeightInArea(
        u.position.x + u.velocity.x * 1.2,
        u.position.z + u.velocity.z * 1.2,
        6
      );
      minSafeY = Math.max(8, Math.max(localRoofY, lookaheadRoofY) + 5.5);
      if (u.waypoint.y < minSafeY) {
        u.waypoint.y = minSafeY + 1.5;
      }
    }
    if (u.position.y + hoverBob < minSafeY) {
      u.position.y = THREE.MathUtils.lerp(u.position.y, minSafeY, Math.min(1, dt * 6));
      if (u.velocity.y < 0) u.velocity.y = 0;
    } else {
      u.position.y = u.position.y + hoverBob;
    }

    // Smooth roll banking & nose pitch based on turn rate and forward speed
    const turnSign = Math.sign(yawDiff);
    const turnRatio = Math.min(1, Math.abs(yawDiff) / 0.55);
    const targetBank = -turnSign * turnRatio * THREE.MathUtils.degToRad(prof.maxBankDeg);
    const targetPitch =
      u.type === 'fighter_jet' || u.type === 'transport'
        ? THREE.MathUtils.clamp(-u.velocity.y / Math.max(8, postSpeed), -0.35, 0.35)
        : (postSpeed / prof.maxSpeed) * THREE.MathUtils.degToRad(prof.maxPitchDeg);

    u.rollBankRad = THREE.MathUtils.lerp(u.rollBankRad, targetBank, Math.min(1, dt * 4.5));
    u.pitchRad = THREE.MathUtils.lerp(u.pitchRad, targetPitch, Math.min(1, dt * 4.5));

    u.meshRoot.position.copy(u.position);
    u.meshRoot.rotation.set(u.pitchRad, u.headingYaw, u.rollBankRad, 'YXZ');
  }
}
