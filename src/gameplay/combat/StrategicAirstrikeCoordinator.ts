import * as THREE from 'three';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import type { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import {
  EXPLOSIVE_BY_ID,
  type ConventionalBombId,
} from '@/src/schemas/explosive.schema';
import type { ProjectileManager } from './ProjectileManager';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { CombatTelemetryRecorder } from './CombatTelemetryRecorder';

export interface ActiveStrikeMarker {
  mesh: THREE.Mesh;
  resourceId: string | null;
  remainingSec: number;
}

export class StrategicAirstrikeCoordinator {
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  private readonly groundTargetScratch = new THREE.Vector3();
  private readonly strikeLaunchOriginScratch = new THREE.Vector3();
  private readonly strikeDirScratch = new THREE.Vector3();

  public acquireGroundTarget(
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    rayHit: RayHit
  ): THREE.Vector3 {
    this.rayOrigin.copy(camera.position);
    camera.getWorldDirection(this.rayDir);
    const hit = collision.sweptSegmentTest(
      this.rayOrigin.x,
      this.rayOrigin.y,
      this.rayOrigin.z,
      this.rayDir.x,
      this.rayDir.y,
      this.rayDir.z,
      140,
      COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER | COLLISION_LAYER.DESTRUCTIBLE | COLLISION_LAYER.VEHICLE,
      rayHit
    );
    if (hit) {
      return this.groundTargetScratch.set(
        rayHit.pointX,
        rayHit.pointY,
        rayHit.pointZ
      );
    }
    const tx = THREE.MathUtils.clamp(camera.position.x + this.rayDir.x * 55, -96, 96);
    const tz = THREE.MathUtils.clamp(camera.position.z + this.rayDir.z * 55, -96, 96);
    return this.groundTargetScratch.set(tx, collision.getGroundHeightAt(tx, tz), tz);
  }

  public launchConventionalStrike(
    bombId: ConventionalBombId,
    target: THREE.Vector3,
    projectiles: ProjectileManager,
    audio: AudioManager,
    telemetry?: CombatTelemetryRecorder,
    onAlert?: (text: string, durationSec?: number) => void
  ): void {
    const prof = EXPLOSIVE_BY_ID[bombId];
    const dirX = Math.cos(0.45);
    const dirZ = Math.sin(0.45);
    this.strikeLaunchOriginScratch.set(target.x - dirX * 22, target.y + 82, target.z - dirZ * 22);
    this.strikeDirScratch.copy(target).sub(this.strikeLaunchOriginScratch).normalize();

    projectiles.spawn({
      kind: bombId,
      fromPlayer: true,
      origin: this.strikeLaunchOriginScratch,
      direction: this.strikeDirScratch,
      targetPoint: target,
      sourceUnitId: 'air_support',
      sourceSquadId: 'player',
      sourceDomain: 'air',
    });

    audio.play2D('bomb_whistle', 7, 0.72);
    onAlert?.(`INBOUND ${prof.shortName} STRIKE ON TARGET`, 2.6);
    telemetry?.recordEvent(
      'STRIKE_CALLED',
      bombId,
      'ordnance',
      'air',
      `${prof.shortName} strike designated at (${target.x.toFixed(1)}, ${target.z.toFixed(1)})`
    );
  }

  /**
   * Deterministic time-to-impact estimate for the TRIDENT-X descent, used so the
   * ground warning marker survives until the warhead actually lands.
   */
  public estimateStrategicNukeDescentSec(target: THREE.Vector3): number {
    const kin = EXPLOSIVE_BY_ID.strategic_nuclear_weapon.kinematics;
    const originX = target.x - 16;
    const originY = target.y + 92;
    const originZ = target.z - 16;
    const distance = Math.hypot(target.x - originX, target.y - originY, target.z - originZ);
    const v0 = kin.initialSpeed;
    const accel = kin.acceleration;
    const boostSec = kin.boostDurationSec;
    const maxSpeed = kin.maxSpeed;

    if (accel <= 0 || boostSec <= 0) {
      return distance / Math.max(1, v0);
    }

    const timeToMax = Math.max(0, (maxSpeed - v0) / accel);
    const accelPhaseSec = Math.min(boostSec, timeToMax);
    const accelDistance = v0 * accelPhaseSec + 0.5 * accel * accelPhaseSec * accelPhaseSec;
    const boostDistance =
      accelDistance + maxSpeed * Math.max(0, boostSec - accelPhaseSec);

    if (distance <= accelDistance) {
      const disc = v0 * v0 + 2 * accel * distance;
      return (-v0 + Math.sqrt(Math.max(0, disc))) / accel;
    }
    if (distance <= boostDistance) {
      return accelPhaseSec + (distance - accelDistance) / Math.max(1, maxSpeed);
    }
    return boostSec + (distance - boostDistance) / Math.max(1, maxSpeed);
  }

  public launchStrategicNuke(
    target: THREE.Vector3,
    projectiles: ProjectileManager
  ): void {
    this.strikeLaunchOriginScratch.set(
      target.x - 16,
      target.y + 92,
      target.z - 16
    );
    this.strikeDirScratch.copy(target).sub(this.strikeLaunchOriginScratch).normalize();
    projectiles.spawn({
      kind: 'strategic_nuclear_weapon',
      fromPlayer: true,
      origin: this.strikeLaunchOriginScratch,
      direction: this.strikeDirScratch,
      targetPoint: target,
      sourceUnitId: 'strategic_command',
      sourceSquadId: 'player',
      sourceDomain: 'air',
    });
  }
}
